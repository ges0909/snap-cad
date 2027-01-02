/**
 * Protocol tests for AgentBridge: version checking, request-ID idempotency,
 * and command dispatch. WebSocket is mocked.
 */

import { describe, expect, it, vi, beforeEach } from 'vitest';
import {
  AGENT_STORAGE_KEY,
  AgentBridge,
  INVALID_BRIDGE_URL_CODE,
} from '../adapters/AgentBridge';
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

// The bridge persists the confirmed pairing on ready; tests need a working
// localStorage to assert when it is kept or cleared.
const storageStore = new Map<string, string>();
vi.stubGlobal('localStorage', {
  getItem: (key: string) => storageStore.get(key) ?? null,
  setItem: (key: string, value: string) => void storageStore.set(key, value),
  removeItem: (key: string) => void storageStore.delete(key),
  clear: () => storageStore.clear(),
});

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
    storageStore.clear();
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

  it.each([
    'ftp://localhost:8765',
    'http://localhost:8765',
    'https://localhost:8765',
  ])('rejects %s before opening a socket', async (url) => {
    const bridge = new AgentBridge();
    const error = await bridge.connect(url, 'token').then(
      () => null,
      (reason: unknown) => reason,
    );
    expect(error).toBeInstanceOf(Error);
    expect((error as { code?: string }).code).toBe(INVALID_BRIDGE_URL_CODE);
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

  it('tags WebSocket constructor failures and stops retrying', async () => {
    vi.useFakeTimers();
    let attempts = 0;
    vi.stubGlobal(
      'WebSocket',
      class {
        constructor() {
          attempts += 1;
          throw new Error('blocked by browser');
        }
      },
    );
    try {
      const url = 'ws://localhost:8765';
      const token = 'token';
      storageStore.set(AGENT_STORAGE_KEY, JSON.stringify({ url, token }));
      const bridge = new AgentBridge();
      const states: { connected: boolean; error?: string }[] = [];
      bridge.onConnectionChange((connected, error) =>
        states.push({ connected, error }),
      );

      const error = await bridge.connect(url, token).then(
        () => null,
        (reason: unknown) => reason,
      );
      expect(error).toBeInstanceOf(Error);
      expect((error as Error).message).toContain('blocked by browser');
      expect((error as { code?: string }).code).toBe(INVALID_BRIDGE_URL_CODE);
      expect(bridge.connected).toBe(false);
      expect(states).toEqual([
        { connected: false, error: undefined },
        { connected: false, error: 'connection' },
      ]);
      expect(storageStore.has(AGENT_STORAGE_KEY)).toBe(false);

      await vi.advanceTimersByTimeAsync(60_000);
      expect(attempts).toBe(1);
    } finally {
      vi.stubGlobal('WebSocket', MockWebSocket);
      vi.useRealTimers();
    }
  });

  it('accepts ws and wss on every loopback hostname', async () => {
    for (const url of [
      'ws://127.0.0.1:8765',
      'ws://[::1]:8765',
      'wss://localhost:8765',
    ]) {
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

// ---------------------------------------------------------------------------
// Connection robustness regressions (audit findings 8, 9, 11, 20)
// ---------------------------------------------------------------------------

describe('AgentBridge connection robustness', () => {
  beforeEach(() => {
    MockWebSocket.instances = [];
    storageStore.clear();
  });

  it('keeps a different stored pairing when a drive-by token is auth-rejected', async () => {
    const stored = JSON.stringify({
      url: 'ws://localhost:8765',
      token: 'good-token',
    });
    storageStore.set(AGENT_STORAGE_KEY, stored);
    const bridge = new AgentBridge();
    const promise = bridge.connect('ws://localhost:8765', 'wrong-token');
    const rejection = expect(promise).rejects.toThrow('Invalid token');
    MockWebSocket.instances[0]!.simulateClose(4001, 'Invalid token');
    await rejection;
    expect(storageStore.get(AGENT_STORAGE_KEY)).toBe(stored);
  });

  it('clears the stored pairing when it matches the rejected credentials', async () => {
    storageStore.set(
      AGENT_STORAGE_KEY,
      JSON.stringify({ url: 'ws://localhost:8765', token: 'wrong-token' }),
    );
    const bridge = new AgentBridge();
    const promise = bridge.connect('ws://localhost:8765', 'wrong-token');
    const rejection = expect(promise).rejects.toThrow('Invalid token');
    MockWebSocket.instances[0]!.simulateClose(4002, 'Invalid token');
    await rejection;
    expect(storageStore.has(AGENT_STORAGE_KEY)).toBe(false);
  });

  it('settles a superseded connect promise and ignores its stale socket', async () => {
    vi.useFakeTimers();
    try {
      const bridge = new AgentBridge();
      const states: boolean[] = [];
      bridge.onConnectionChange((c) => states.push(c));
      const first = bridge.connect('ws://localhost:8765', 'token-a');
      const firstRejection = expect(first).rejects.toThrow('superseded');
      const stale = MockWebSocket.instances[0]!;
      const second = bridge.connect('ws://localhost:8765', 'token-b');
      const current = MockWebSocket.instances[1]!;
      await firstRejection;

      // Late events on the superseded socket must not change any state.
      stale.simulateReady();
      stale.simulateClose(1006);
      expect(bridge.connected).toBe(false);

      current.simulateReady();
      await second;
      expect(bridge.connected).toBe(true);
      // No reconnect timer from the stale close may open extra sockets.
      await vi.advanceTimersByTimeAsync(60_000);
      expect(MockWebSocket.instances).toHaveLength(2);
      expect(states).toEqual([false, true]);
    } finally {
      vi.useRealTimers();
    }
  });

  it('marks a manual reconnect as disconnected during the new handshake', async () => {
    const bridge = new AgentBridge();
    await connectBridge(bridge);
    const states: boolean[] = [];
    bridge.onConnectionChange((connected) => states.push(connected));

    const promise = bridge.connect('ws://localhost:8765', 'token');
    expect(bridge.connected).toBe(false);
    expect(states).toEqual([true, false]);
    MockWebSocket.instances[1]!.simulateReady();
    await promise;
    expect(bridge.connected).toBe(true);
    expect(states).toEqual([true, false, true]);
  });

  it('connect() clears a pending reconnect and ignores a stale close during backoff', async () => {
    vi.useFakeTimers();
    try {
      const bridge = new AgentBridge();
      const ws1 = await connectBridge(bridge);
      ws1.simulateClose(1006); // reconnect scheduled with 2s backoff

      const promise = bridge.connect('ws://localhost:8765', 'token');
      const ws2 = MockWebSocket.instances[1]!;
      // A late close event from the old socket during the new attempt.
      ws1.simulateClose(1006);
      ws2.simulateReady();
      await promise;
      expect(bridge.connected).toBe(true);

      // Neither the cleared backoff timer nor the stale close opens sockets.
      await vi.advanceTimersByTimeAsync(60_000);
      expect(MockWebSocket.instances).toHaveLength(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it('ignores late command completions from a superseded socket', async () => {
    const bridge = new AgentBridge();
    let resolveFirst: (value: unknown) => void = () => {};
    const handler = vi
      .fn()
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveFirst = resolve;
          }),
      )
      .mockResolvedValue({ ok: 'second' });
    bridge.setCommandHandler(handler);
    const ws1 = await connectBridge(bridge);
    const message = {
      version: PROTOCOL_VERSION,
      id: 'req-1',
      method: 'entity.addLine',
      params: {},
    };
    ws1.simulateMessage(message);
    expect(handler).toHaveBeenCalledTimes(1);

    // Supersede while the first command is still running.
    const ws2 = await connectBridge(bridge);
    resolveFirst({ ok: 'first' });
    await new Promise((r) => setTimeout(r, 0));

    // The late completion must not answer on the new socket...
    expect(ws2.sent).toHaveLength(0);
    // ...or populate its cache: replaying the ID executes the command again.
    ws2.simulateMessage(message);
    await new Promise((r) => setTimeout(r, 0));
    expect(handler).toHaveBeenCalledTimes(2);
    expect(JSON.parse(ws2.sent[0]!).result).toEqual({ ok: 'second' });
  });

  it('rejects connect after the 10s handshake timeout and ignores a late ready', async () => {
    vi.useFakeTimers();
    try {
      const bridge = new AgentBridge();
      const promise = bridge.connect('ws://localhost:8765', 'token');
      const rejection = expect(promise).rejects.toThrow('timed out');
      const ws = MockWebSocket.instances[0]!;
      await vi.advanceTimersByTimeAsync(10_000);
      await rejection;
      expect(bridge.connected).toBe(false);

      // The timed-out socket is stale: a late ready changes nothing.
      ws.simulateReady();
      expect(bridge.connected).toBe(false);

      // The timeout counts as a connection failure: reconnect with backoff.
      await vi.advanceTimersByTimeAsync(2000);
      expect(MockWebSocket.instances).toHaveLength(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it('clears the handshake timeout when ready arrives', async () => {
    vi.useFakeTimers();
    try {
      const bridge = new AgentBridge();
      const states: boolean[] = [];
      bridge.onConnectionChange((c) => states.push(c));
      const promise = bridge.connect('ws://localhost:8765', 'token');
      const ws = MockWebSocket.instances[0]!;
      ws.simulateReady();
      await promise;
      // A duplicate ready must not re-notify.
      ws.simulateReady();
      expect(states).toEqual([false, true]);
      await vi.advanceTimersByTimeAsync(60_000);
      expect(bridge.connected).toBe(true);
      expect(MockWebSocket.instances).toHaveLength(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('reports the same auth failure on separate manual attempts', async () => {
    const bridge = new AgentBridge();
    const states: { connected: boolean; error?: string }[] = [];
    bridge.onConnectionChange((connected, error) =>
      states.push({ connected, error }),
    );

    for (let attempt = 0; attempt < 2; attempt++) {
      const promise = bridge.connect('ws://localhost:8765', 'wrong');
      const rejection = expect(promise).rejects.toThrow('Invalid token');
      MockWebSocket.instances[attempt]!.simulateClose(4001, 'Invalid token');
      await rejection;
    }

    expect(
      states.filter((state) => !state.connected && state.error === 'auth'),
    ).toHaveLength(2);
  });

  it('deduplicates identical connection notifications', async () => {
    vi.useFakeTimers();
    try {
      const bridge = new AgentBridge();
      const states: { connected: boolean; error?: string }[] = [];
      bridge.onConnectionChange((connected, error) =>
        states.push({ connected, error }),
      );
      const promise = bridge.connect('ws://localhost:8765', 'token');
      const rejection = expect(promise).rejects.toThrow();
      const ws = MockWebSocket.instances[0]!;
      // error + close report the same state; handlers see it only once.
      ws.emit('error', {});
      ws.simulateClose(1006);
      await rejection;
      expect(states).toEqual([
        { connected: false, error: undefined },
        { connected: false, error: 'connection' },
      ]);
    } finally {
      vi.useRealTimers();
    }
  });

  it('reconnects with capped exponential backoff (2s to 30s), reset by ready', async () => {
    vi.useFakeTimers();
    try {
      const bridge = new AgentBridge();
      const ws1 = await connectBridge(bridge);
      ws1.simulateClose(1006);
      for (const delay of [2000, 4000, 8000, 16000, 30000, 30000]) {
        const count = MockWebSocket.instances.length;
        await vi.advanceTimersByTimeAsync(delay - 1);
        expect(MockWebSocket.instances).toHaveLength(count);
        await vi.advanceTimersByTimeAsync(1);
        expect(MockWebSocket.instances).toHaveLength(count + 1);
        MockWebSocket.instances[count]!.simulateClose(1006);
      }
      // A confirmed handshake resets the backoff to 2s.
      await vi.advanceTimersByTimeAsync(30000);
      const count = MockWebSocket.instances.length;
      const ws = MockWebSocket.instances[count - 1]!;
      ws.simulateReady();
      ws.simulateClose(1006);
      await vi.advanceTimersByTimeAsync(1999);
      expect(MockWebSocket.instances).toHaveLength(count);
      await vi.advanceTimersByTimeAsync(1);
      expect(MockWebSocket.instances).toHaveLength(count + 1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('resets the reconnect backoff on manual connect', async () => {
    vi.useFakeTimers();
    try {
      const bridge = new AgentBridge();
      const ws1 = await connectBridge(bridge);
      ws1.simulateClose(1006); // 2s backoff pending
      await vi.advanceTimersByTimeAsync(2000);
      MockWebSocket.instances[1]!.simulateClose(1006); // 4s backoff pending

      // Manual connect supersedes the pending timer and resets the backoff.
      const promise = bridge.connect('ws://localhost:8765', 'token');
      const ws3 = MockWebSocket.instances[2]!;
      ws3.simulateReady();
      await promise;
      ws3.simulateClose(1006);
      await vi.advanceTimersByTimeAsync(1999);
      expect(MockWebSocket.instances).toHaveLength(3);
      await vi.advanceTimersByTimeAsync(1);
      expect(MockWebSocket.instances).toHaveLength(4);
    } finally {
      vi.useRealTimers();
    }
  });
});
