/**
 * Protocol tests for AgentBridge: version checking, request-ID idempotency,
 * and command dispatch. WebSocket is mocked.
 */

import { describe, expect, it, vi, beforeEach } from 'vitest';
import { AgentBridge, INVALID_BRIDGE_URL_CODE } from '../adapters/AgentBridge';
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
  const ws = MockWebSocket.instances[MockWebSocket.instances.length - 1]!;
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
    const ws = MockWebSocket.instances[0]!;
    expect(ws.url).toBe('ws://localhost:8765?token=test-token');
    ws.simulateOpen();
    expect(bridge.connected).toBe(false);
    ws.simulateReady();
    await promise;
    expect(bridge.connected).toBe(true);
  });

  it('rejects non-localhost bridge URLs before opening a socket', async () => {
    const bridge = new AgentBridge();
    await expect(
      bridge.connect('ws://attacker.example:8765', 'token'),
    ).rejects.toThrow('localhost');
    await expect(
      bridge.connect('ws://localhost.evil.com:8765', 'token'),
    ).rejects.toThrow('localhost');
    await expect(bridge.connect('not a url', 'token')).rejects.toThrow(
      'Invalid agent bridge URL',
    );
    expect(MockWebSocket.instances).toHaveLength(0);
    expect(bridge.connected).toBe(false);
  });

  it('tags URL-validation rejections with the INVALID_BRIDGE_URL code', async () => {
    const bridge = new AgentBridge();
    const nonLocal = await bridge
      .connect('ws://attacker.example:8765', 'token')
      .then(
        () => null,
        (error: unknown) => error,
      );
    expect(nonLocal).toBeInstanceOf(Error);
    // Message text unchanged: the dialog path keys off it.
    expect((nonLocal as Error).message).toBe(
      'Agent bridge URL must be localhost: ws://attacker.example:8765',
    );
    expect((nonLocal as { code?: string }).code).toBe(INVALID_BRIDGE_URL_CODE);

    const unparseable = await bridge.connect('not a url', 'token').then(
      () => null,
      (error: unknown) => error,
    );
    expect((unparseable as Error).message).toBe(
      'Invalid agent bridge URL: not a url',
    );
    expect((unparseable as { code?: string }).code).toBe(
      INVALID_BRIDGE_URL_CODE,
    );
    expect(MockWebSocket.instances).toHaveLength(0);
  });

  it('does not tag network rejections with the INVALID_BRIDGE_URL code', async () => {
    vi.useFakeTimers();
    try {
      const bridge = new AgentBridge();
      const promise = bridge.connect('ws://localhost:8765', 'token');
      const ws = MockWebSocket.instances[0]!;
      ws.simulateOpen();
      ws.simulateClose(1006);
      const error = await promise.then(
        () => null,
        (e: unknown) => e,
      );
      expect(error).toBeInstanceOf(Error);
      // Network failures are retryable: main.ts must keep the stored pairing.
      expect((error as { code?: string }).code).toBeUndefined();
    } finally {
      vi.useRealTimers();
    }
  });

  it('accepts every loopback hostname', async () => {
    for (const url of ['ws://127.0.0.1:8765', 'ws://[::1]:8765']) {
      MockWebSocket.instances = [];
      const bridge = new AgentBridge();
      const promise = bridge.connect(url, 'token');
      MockWebSocket.instances[0]!.simulateReady();
      await promise;
      expect(bridge.connected).toBe(true);
    }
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
    const response = JSON.parse(ws.sent[0]!);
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
    const replay = JSON.parse(ws.sent[1]!);
    expect(replay.id).toBe('req-42');
    expect(replay.result).toEqual({ ok: true, count: 1 });
  });

  it('executes a repeated request ID again after re-pairing', async () => {
    const bridge = new AgentBridge();
    const handler = vi.fn().mockResolvedValue({ ok: true });
    bridge.setCommandHandler(handler);
    const ws1 = await connectBridge(bridge);
    const msg = {
      version: PROTOCOL_VERSION,
      id: 'req-1',
      method: 'entity.addLine',
      params: {},
    };
    ws1.simulateMessage(msg);
    await new Promise((r) => setTimeout(r, 0));
    expect(handler).toHaveBeenCalledTimes(1);

    // Bridge restarted: the old socket dies with an auth error and the user
    // re-pairs; the new run's request IDs start over at req-1.
    ws1.simulateClose(4001, 'Invalid token');
    const ws2 = await connectBridge(bridge);
    ws2.simulateMessage(msg);
    await new Promise((r) => setTimeout(r, 0));
    expect(handler).toHaveBeenCalledTimes(2);
    const response = JSON.parse(ws2.sent[0]!);
    expect(response.id).toBe('req-1');
    expect(response.result).toEqual({ ok: true });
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

    const response = JSON.parse(ws.sent[0]!);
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
      const ws = MockWebSocket.instances[0]!;
      ws.simulateOpen();
      ws.simulateClose(4001, 'Invalid token');
      await rejection;

      expect(states[states.length - 1]!).toEqual({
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
      const ws = MockWebSocket.instances[0]!;
      ws.simulateOpen();
      ws.simulateReady();
      await promise;
      ws.simulateClose(1006);

      expect(states[states.length - 1]!).toEqual({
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
