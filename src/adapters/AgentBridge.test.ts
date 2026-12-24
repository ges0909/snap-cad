/**
 * Protocol tests for AgentBridge: version checking, request-ID idempotency,
 * and command dispatch. WebSocket is mocked.
 */

import { describe, expect, it, vi, beforeEach } from 'vitest';
import { AgentBridge } from '../adapters/AgentBridge';
import { PROTOCOL_VERSION } from '../core/commands/AgentPort';

// ---------------------------------------------------------------------------
// Mock WebSocket
// ---------------------------------------------------------------------------

type Listener = (event: unknown) => void;

class MockWebSocket {
  static instances: MockWebSocket[] = [];
  listeners = new Map<string, Listener[]>();
  sent: string[] = [];
  readyState = 1; // OPEN

  constructor(public url: string) {
    MockWebSocket.instances.push(this);
  }

  addEventListener(type: string, listener: Listener) {
    const arr = this.listeners.get(type) ?? [];
    arr.push(listener);
    this.listeners.set(type, arr);
  }

  send(data: string) {
    this.sent.push(data);
  }

  close() {}

  // Test helpers
  emit(type: string, event: unknown = {}) {
    for (const l of this.listeners.get(type) ?? []) l(event);
  }
  simulateOpen() {
    this.emit('open');
  }
  simulateReady() {
    this.simulateMessage({ version: PROTOCOL_VERSION, type: 'ready' });
  }
  simulateClose(code = 1006, reason = '') {
    this.emit('close', { code, reason });
  }
  simulateMessage(data: unknown) {
    this.emit('message', { data: JSON.stringify(data) });
  }
}

vi.stubGlobal('WebSocket', MockWebSocket);

/** Connect a bridge and resolve once the mock server confirms readiness. */
async function connectBridge(bridge: AgentBridge): Promise<MockWebSocket> {
  const promise = bridge.connect('ws://localhost:8765', 'token');
  const ws = MockWebSocket.instances[MockWebSocket.instances.length - 1];
  ws.simulateOpen();
  ws.simulateReady();
  await promise;
  return ws;
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('AgentBridge protocol', () => {
  beforeEach(() => {
    MockWebSocket.instances = [];
  });

  it('connects and reports connected state', async () => {
    const bridge = new AgentBridge();
    const promise = bridge.connect('ws://localhost:8765', 'test-token');
    const ws = MockWebSocket.instances[0];
    expect(ws.url).toBe('ws://localhost:8765?token=test-token');
    ws.simulateOpen();
    expect(bridge.connected).toBe(false);
    ws.simulateReady();
    await promise;
    expect(bridge.connected).toBe(true);
  });

  it('ignores messages with wrong protocol version', async () => {
    const bridge = new AgentBridge();
    const handler = vi.fn();
    bridge.setCommandHandler(handler);
    const ws = await connectBridge(bridge);

    ws.simulateMessage({
      version: 999,
      id: 'req-1',
      method: 'entity.addLine',
      params: {},
    });
    await new Promise((r) => setTimeout(r, 0));
    expect(handler).not.toHaveBeenCalled();
  });

  it('dispatches incoming commands to the handler', async () => {
    const bridge = new AgentBridge();
    const handler = vi
      .fn()
      .mockResolvedValue({ ok: true, entity: { id: 'e1' } });
    bridge.setCommandHandler(handler);
    const ws = await connectBridge(bridge);

    ws.simulateMessage({
      version: PROTOCOL_VERSION,
      id: 'req-1',
      method: 'entity.addLine',
      params: { start: { x: 0, y: 0 }, end: { x: 10, y: 10 } },
    });
    await new Promise((r) => setTimeout(r, 0));

    expect(handler).toHaveBeenCalledWith('entity.addLine', {
      start: { x: 0, y: 0 },
      end: { x: 10, y: 10 },
    });
    const response = JSON.parse(ws.sent[0]);
    expect(response.id).toBe('req-1');
    expect(response.result).toEqual({ ok: true, entity: { id: 'e1' } });
  });

  it('request-ID idempotency: repeated ID returns cached result', async () => {
    const bridge = new AgentBridge();
    const handler = vi.fn().mockResolvedValue({ ok: true, count: 1 });
    bridge.setCommandHandler(handler);
    const ws = await connectBridge(bridge);

    const msg = {
      version: PROTOCOL_VERSION,
      id: 'req-42',
      method: 'entity.addCircle',
      params: { center: { x: 5, y: 5 }, radius: 3 },
    };
    ws.simulateMessage(msg);
    await new Promise((r) => setTimeout(r, 0));
    expect(handler).toHaveBeenCalledTimes(1);

    // Replay the same request ID
    ws.simulateMessage(msg);
    await new Promise((r) => setTimeout(r, 0));
    expect(handler).toHaveBeenCalledTimes(1); // still only once

    // Two responses sent: original + cached replay
    expect(ws.sent).toHaveLength(2);
    const replay = JSON.parse(ws.sent[1]);
    expect(replay.id).toBe('req-42');
    expect(replay.result).toEqual({ ok: true, count: 1 });
  });

  it('sends error response when handler throws', async () => {
    const bridge = new AgentBridge();
    const handler = vi.fn().mockRejectedValue(new Error('boom'));
    bridge.setCommandHandler(handler);
    const ws = await connectBridge(bridge);

    ws.simulateMessage({
      version: PROTOCOL_VERSION,
      id: 'req-err',
      method: 'entity.addLine',
      params: {},
    });
    await new Promise((r) => setTimeout(r, 0));

    const response = JSON.parse(ws.sent[0]);
    expect(response.id).toBe('req-err');
    expect(response.error).toBeDefined();
    expect(response.error.code).toBe('COMMAND_ERROR');
  });

  it('notifies connection change handlers', async () => {
    const bridge = new AgentBridge();
    const states: boolean[] = [];
    bridge.onConnectionChange((c) => states.push(c));
    await connectBridge(bridge);
    expect(states).toEqual([false, true]);
  });

  it('immediately reports the current state to late subscribers', async () => {
    const bridge = new AgentBridge();
    await connectBridge(bridge);
    const states: boolean[] = [];
    bridge.onConnectionChange((c) => states.push(c));
    expect(states).toEqual([true]);
  });

  it('reports auth failures without reconnecting', async () => {
    vi.useFakeTimers();
    try {
      const bridge = new AgentBridge();
      const states: { connected: boolean; error?: string }[] = [];
      bridge.onConnectionChange((connected, error) => {
        states.push({ connected, error });
      });
      const promise = bridge.connect('ws://localhost:8765', 'wrong');
      const rejection = expect(promise).rejects.toThrow('Invalid token');
      const ws = MockWebSocket.instances[0];
      ws.simulateOpen();
      ws.simulateClose(4001, 'Invalid token');
      await rejection;

      expect(states[states.length - 1]).toEqual({
        connected: false,
        error: 'auth',
      });
      await vi.advanceTimersByTimeAsync(5000);
      expect(MockWebSocket.instances).toHaveLength(1);

      const lateStates: { connected: boolean; error?: string }[] = [];
      bridge.onConnectionChange((connected, error) => {
        lateStates.push({ connected, error });
      });
      expect(lateStates).toEqual([{ connected: false, error: 'auth' }]);
    } finally {
      vi.useRealTimers();
    }
  });

  it('reports connection failures and reconnects', async () => {
    vi.useFakeTimers();
    try {
      const bridge = new AgentBridge();
      const states: { connected: boolean; error?: string }[] = [];
      bridge.onConnectionChange((connected, error) => {
        states.push({ connected, error });
      });
      const promise = bridge.connect('ws://localhost:8765', 'token');
      const ws = MockWebSocket.instances[0];
      ws.simulateOpen();
      ws.simulateReady();
      await promise;
      ws.simulateClose(1006);

      expect(states[states.length - 1]).toEqual({
        connected: false,
        error: 'connection',
      });
      await vi.advanceTimersByTimeAsync(2000);
      expect(MockWebSocket.instances).toHaveLength(2);
    } finally {
      vi.useRealTimers();
    }
  });
});
