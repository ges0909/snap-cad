import { afterEach, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { once } from 'node:events';
import http from 'node:http';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocket } from 'ws';

// Auth and connection tests for the agent bridge (src/index.ts). Each test
// spawns the real server as a child process on free ports (tsx is already a
// devDependency, no new dependency) and drives it over real WebSocket
// connections, so the token and Origin checks are exercised exactly as
// production runs them. Each server gets its own stderr buffer, so a dying
// child from an earlier test cannot leak log lines into a later test.
//
// Run from tools/mcp:  npm test   (or: npx tsx --test test/index.test.ts)

const mcpRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
);
const TEST_TIMEOUT = { timeout: 30000 };

interface RunningServer {
  child: ChildProcessWithoutNullStreams;
  log: () => string;
  token: string;
  wsUrl: string;
  httpPort: number;
  stop: () => void;
  /** Next JSON-RPC response with this id from the server's stdout. */
  reply: (id: number, timeoutMs?: number) => Promise<any>;
}

let srv: RunningServer;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function waitFor(
  condition: () => boolean,
  what: string,
  log: () => string,
  timeoutMs = 20000,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const started = Date.now();
    const timer = setInterval(() => {
      if (condition()) {
        clearInterval(timer);
        resolve();
      } else if (Date.now() - started > timeoutMs) {
        clearInterval(timer);
        reject(
          new Error(
            `Timed out waiting for ${what}\n--- server stderr ---\n${log()}`,
          ),
        );
      }
    }, 25);
  });
}

/** A port that is free right now (bound and released by the OS). */
async function freePort(): Promise<number> {
  const probe = net.createServer();
  probe.listen(0, '127.0.0.1');
  await once(probe, 'listening');
  const { port } = probe.address() as net.AddressInfo;
  probe.close();
  await once(probe, 'close');
  return port;
}

/** True when the port accepts a TCP connection right now. */
async function portAccepts(port: number): Promise<boolean> {
  return new Promise<boolean>((resolve) => {
    const socket = net.connect(port, '127.0.0.1');
    socket.once('connect', () => {
      socket.end();
      resolve(true);
    });
    socket.once('error', () => resolve(false));
  });
}

/**
 * Spawns the server once and waits until it prints its token and its WS port
 * accepts connections. Throws quickly when the child dies during startup
 * (e.g. EADDRINUSE after another process grabbed the probed port).
 */
async function startServerOnce(): Promise<RunningServer> {
  let buffer = '';
  const log = () => buffer;
  const replies: any[] = [];
  let stdoutBuffer = '';
  const wsPort = await freePort();
  let httpPort = await freePort();
  while (httpPort === wsPort) httpPort = await freePort();

  const child = spawn(
    path.join(mcpRoot, 'node_modules', '.bin', 'tsx'),
    ['src/index.ts'],
    {
      cwd: mcpRoot,
      stdio: ['pipe', 'pipe', 'pipe'],
      env: {
        ...process.env,
        SCATTOCAD_AGENT_WS_PORT: String(wsPort),
        SCATTOCAD_AGENT_HTTP_PORT: String(httpPort),
      },
    },
  );
  child.stderr.on('data', (chunk: Buffer) => {
    buffer += chunk.toString();
  });
  // MCP responses are newline-delimited JSON on stdout.
  child.stdout.on('data', (chunk: Buffer) => {
    stdoutBuffer += chunk.toString();
    let index = stdoutBuffer.indexOf('\n');
    while (index >= 0) {
      const line = stdoutBuffer.slice(0, index);
      stdoutBuffer = stdoutBuffer.slice(index + 1);
      if (line.trim()) {
        try {
          replies.push(JSON.parse(line));
        } catch {
          // Not JSON (should not happen); ignore.
        }
      }
      index = stdoutBuffer.indexOf('\n');
    }
  });
  child.on('error', (err) => {
    buffer += `\nspawn error: ${err.message}`;
  });

  try {
    const started = Date.now();
    for (;;) {
      if (child.exitCode !== null || child.signalCode !== null)
        throw new Error(
          `server exited during startup (code ${child.exitCode})\n${buffer}`,
        );
      const tokenMatch = /Token: ([0-9a-f]{64})/.exec(buffer);
      if (tokenMatch && (await portAccepts(wsPort))) {
        // Give late bind errors (e.g. on the HTTP port) a moment to surface
        // so a dying child is retried instead of handed to the test.
        await sleep(100);
        if (child.exitCode !== null || child.signalCode !== null)
          throw new Error(`server exited during startup\n${buffer}`);
        return {
          child,
          log,
          token: tokenMatch[1]!,
          wsUrl: `ws://127.0.0.1:${wsPort}/`,
          httpPort,
          stop: () => {
            child.kill('SIGINT');
            setTimeout(() => child.kill('SIGKILL'), 2000).unref();
          },
          reply: (id: number, timeoutMs = 5000) =>
            waitFor(
              () => replies.some((message) => message.id === id),
              `RPC reply ${id}`,
              log,
              timeoutMs,
            ).then(() => replies.find((message) => message.id === id)),
        };
      }
      if (Date.now() - started > 20000)
        throw new Error(`Timed out waiting for server startup\n${buffer}`);
      await sleep(25);
    }
  } catch (error) {
    child.kill('SIGKILL');
    throw error;
  }
}

/**
 * Starts the server, retrying with fresh ports when startup fails: freePort()
 * binds and releases a probe port, so another process can grab it before the
 * child binds (EADDRINUSE) — a bounded retry makes that race harmless instead
 * of failing the test after a 20 s timeout.
 */
async function startServer(): Promise<RunningServer> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      return await startServerOnce();
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError;
}

/** Spawn the real server with one occupied port and assert a clean fatal exit. */
async function expectOccupiedPortExit(
  serverName: 'WebSocket' | 'HTTP',
): Promise<void> {
  const occupied = net.createServer();
  occupied.listen(0, '127.0.0.1');
  await once(occupied, 'listening');
  const occupiedPort = (occupied.address() as net.AddressInfo).port;
  const wsPort = serverName === 'WebSocket' ? occupiedPort : await freePort();
  const httpPort = serverName === 'HTTP' ? occupiedPort : await freePort();
  const child = spawn(
    path.join(mcpRoot, 'node_modules', '.bin', 'tsx'),
    ['src/index.ts'],
    {
      cwd: mcpRoot,
      stdio: ['pipe', 'pipe', 'pipe'],
      env: {
        ...process.env,
        SCATTOCAD_AGENT_WS_PORT: String(wsPort),
        SCATTOCAD_AGENT_HTTP_PORT: String(httpPort),
      },
    },
  );
  const closed = once(child, 'close');
  let stderr = '';
  child.stderr.on('data', (chunk: Buffer) => {
    stderr += chunk.toString();
  });
  child.stdout.resume();
  child.on('error', (error) => {
    stderr += `\nspawn error: ${error.message}`;
  });

  try {
    await waitFor(
      () => child.exitCode !== null || child.signalCode !== null,
      `${serverName} occupied-port shutdown`,
      () => stderr,
      10000,
    );
    await closed;
    assert.equal(child.signalCode, null, `unexpected signal\n${stderr}`);
    assert.equal(
      typeof child.exitCode,
      'number',
      `missing exit code\n${stderr}`,
    );
    assert.notEqual(child.exitCode, 0, `expected nonzero exit\n${stderr}`);
    assert.match(stderr, /EADDRINUSE/);
    assert.match(
      stderr,
      new RegExp(`\\[bridge\\] ${serverName} server error:`),
    );
    assert.doesNotMatch(stderr, /\n\s+at\s/);
  } finally {
    if (child.exitCode === null && child.signalCode === null) {
      child.kill('SIGKILL');
    }
    occupied.close();
    await once(occupied, 'close');
  }
}

/** Resolves with the close code the server sent. */
async function closeCode(ws: WebSocket): Promise<number> {
  const [code] = (await once(ws, 'close')) as [number, Buffer];
  return code;
}

type FirstEvent =
  { kind: 'message'; data: Buffer } | { kind: 'close' } | { kind: 'error' };

/** First of message/close/error, so a rejected pairing fails fast, not by hanging. */
function firstEvent(ws: WebSocket): Promise<FirstEvent> {
  return Promise.race([
    once(ws, 'message').then((args) => ({
      kind: 'message' as const,
      data: (args as [Buffer])[0],
    })),
    once(ws, 'close').then(() => ({ kind: 'close' as const })),
    once(ws, 'error').then(() => ({ kind: 'error' as const })),
  ]);
}

async function expectReady(ws: WebSocket): Promise<void> {
  const event = await firstEvent(ws);
  assert.equal(
    event.kind,
    'message',
    `expected a ready message, got ${event.kind}`,
  );
  assert.deepEqual(JSON.parse((event as { data: Buffer }).data.toString()), {
    version: 1,
    type: 'ready',
  });
}

// ---------------------------------------------------------------------------
// MCP stdio driving: real JSON-RPC over the child's piped stdin/stdout, so
// relay behavior is asserted behaviorally, not via log text.
// ---------------------------------------------------------------------------

let rpcId = 0;

function sendRpc(message: Record<string, unknown>): void {
  srv.child.stdin.write(JSON.stringify(message) + '\n');
}

/** MCP handshake: initialize + initialized notification. */
async function mcpInitialize(): Promise<void> {
  const id = ++rpcId;
  sendRpc({
    jsonrpc: '2.0',
    id,
    method: 'initialize',
    params: {
      protocolVersion: '2025-03-26',
      capabilities: {},
      clientInfo: { name: 'bridge-test', version: '0.0.0' },
    },
  });
  const response = await srv.reply(id);
  assert.ok(
    response.result,
    `initialize failed: ${JSON.stringify(response)}\n${srv.log()}`,
  );
  sendRpc({ jsonrpc: '2.0', method: 'notifications/initialized' });
}

/** Sends tools/call and resolves with the JSON-RPC response. */
async function callTool(
  name: string,
  args: Record<string, unknown> = {},
  timeoutMs = 5000,
): Promise<any> {
  const id = ++rpcId;
  sendRpc({
    jsonrpc: '2.0',
    id,
    method: 'tools/call',
    params: { name, arguments: args },
  });
  return srv.reply(id, timeoutMs);
}

/** Records every message a fake PWA socket receives after this call. */
function recordMessages(ws: WebSocket): any[] {
  const messages: any[] = [];
  ws.on('message', (data: Buffer) =>
    messages.push(JSON.parse(data.toString())),
  );
  return messages;
}

beforeEach(async () => {
  srv = await startServer();
});

afterEach(() => {
  srv.stop();
});

test('rejects a wrong token with close code 4001', TEST_TIMEOUT, async () => {
  const ws = new WebSocket(`${srv.wsUrl}?token=wrong-token`);
  assert.equal(await closeCode(ws), 4001);
});

test(
  'rejects a non-localhost Origin with close code 4002',
  TEST_TIMEOUT,
  async () => {
    const ws = new WebSocket(`${srv.wsUrl}?token=${srv.token}`, {
      origin: 'https://evil.example.com',
    });
    assert.equal(await closeCode(ws), 4002);
  },
);

test(
  'rejects an unparseable Origin with close code 4002',
  TEST_TIMEOUT,
  async () => {
    const ws = new WebSocket(`${srv.wsUrl}?token=${srv.token}`, {
      origin: 'not a url',
    });
    assert.equal(await closeCode(ws), 4002);
  },
);

test(
  'greets a correctly paired client without Origin header with ready',
  TEST_TIMEOUT,
  async () => {
    const ws = new WebSocket(`${srv.wsUrl}?token=${srv.token}`);
    await expectReady(ws);
    ws.close();
    await once(ws, 'close');
  },
);

test(
  'greets a correctly paired client with a localhost Origin with ready',
  TEST_TIMEOUT,
  async () => {
    const ws = new WebSocket(`${srv.wsUrl}?token=${srv.token}`, {
      origin: 'http://localhost:5173',
    });
    await expectReady(ws);
    ws.close();
    await once(ws, 'close');
  },
);

test(
  'a stale socket close does not drop the current PWA connection',
  TEST_TIMEOUT,
  async () => {
    // Two tabs paired with the same stored token: the second connection takes
    // over as pwaSocket. When the first (stale) socket closes, the bridge must
    // keep the current connection instead of nulling pwaSocket and rejecting
    // every pending request (observable here via the disconnect log line).
    const stale = new WebSocket(`${srv.wsUrl}?token=${srv.token}`);
    await expectReady(stale);
    const current = new WebSocket(`${srv.wsUrl}?token=${srv.token}`);
    await expectReady(current);

    stale.close();
    await once(stale, 'close');
    await sleep(300);
    assert.ok(
      !srv.log().includes('PWA disconnected'),
      `stale close must not disconnect the current socket, got:\n${srv.log()}`,
    );

    // The current socket closing is still handled normally.
    current.close();
    await once(current, 'close');
    await waitFor(
      () => srv.log().includes('PWA disconnected'),
      'disconnect log for the current socket',
      srv.log,
    );
  },
);

test(
  'a stale socket close rejects its in-flight requests instead of hanging them',
  TEST_TIMEOUT,
  async () => {
    // F9: tab A has an agent command in flight; tab B pairs (takes over
    // pwaSocket); tab A closes. The orphaned request must be rejected
    // immediately with 'PWA disconnected', not hang until the 30 s timeout.
    await mcpInitialize();
    const stale = new WebSocket(`${srv.wsUrl}?token=${srv.token}`);
    await expectReady(stale);
    const staleMessages = recordMessages(stale);

    // Agent command in flight on the soon-to-be-stale socket; this fake PWA
    // never answers it.
    const inFlight = callTool('get_document_info');
    await waitFor(
      () => staleMessages.some((message) => message.method),
      'request relayed to the first socket',
      srv.log,
    );

    // A second tab pairs (takes over as pwaSocket), then the first closes.
    const current = new WebSocket(`${srv.wsUrl}?token=${srv.token}`);
    await expectReady(current);
    stale.close();
    await once(stale, 'close');

    // Without the fix the reply never arrives and srv.reply times out.
    const response = await inFlight;
    assert.equal(
      response.result?.isError,
      true,
      `expected an error result, got ${JSON.stringify(response)}`,
    );
    assert.match(response.result.content[0].text, /PWA disconnected/);

    current.close();
    await once(current, 'close');
  },
);

test(
  'after a stale close, new tool calls are relayed on the current socket',
  TEST_TIMEOUT,
  async () => {
    // F14: behavioral proof (not log text) that the current connection still
    // works after a stale socket closes: a real MCP tools/call must be
    // relayed on the current socket and its answer returned to the client.
    await mcpInitialize();
    const stale = new WebSocket(`${srv.wsUrl}?token=${srv.token}`);
    await expectReady(stale);
    const current = new WebSocket(`${srv.wsUrl}?token=${srv.token}`);
    await expectReady(current);
    const currentMessages = recordMessages(current);

    stale.close();
    await once(stale, 'close');
    await sleep(300);
    // Secondary check: no false disconnect was logged for the stale socket.
    assert.ok(
      !srv.log().includes('PWA disconnected'),
      `stale close must not disconnect the current socket, got:\n${srv.log()}`,
    );

    const callPromise = callTool('get_document_info');
    await waitFor(
      () => currentMessages.some((message) => message.method),
      'request relayed to the current socket',
      srv.log,
    );
    const request = currentMessages.find((message) => message.method)!;
    // The current PWA answers; the MCP client must get that result back.
    current.send(
      JSON.stringify({
        version: 1,
        id: request.id,
        result: { ok: true, marker: 'answered-by-current' },
      }),
    );
    const response = await callPromise;
    assert.notEqual(
      response.result?.isError,
      true,
      `expected a successful relay, got ${JSON.stringify(response)}\n${srv.log()}`,
    );
    assert.match(response.result.content[0].text, /answered-by-current/);

    current.close();
    await once(current, 'close');
  },
);

test(
  'rejects a wrong token of the correct length with close code 4001',
  TEST_TIMEOUT,
  async () => {
    // S5: equal-length wrong token exercises the timingSafeEqual path, not
    // just the length guard.
    const wrong = (srv.token[0] === '0' ? '1' : '0') + srv.token.slice(1);
    const ws = new WebSocket(`${srv.wsUrl}?token=${wrong}`);
    assert.equal(await closeCode(ws), 4001);
  },
);

test(
  'a response from the wrong socket does not resolve a pending request (F18)',
  TEST_TIMEOUT,
  async () => {
    // Two paired tabs hold the same token; the second is the current
    // pwaSocket. An agent command goes out on it with a sequential id. The
    // stale tab must not be able to answer that request; only the socket the
    // request was sent on may resolve it.
    await mcpInitialize();
    const stale = new WebSocket(`${srv.wsUrl}?token=${srv.token}`);
    await expectReady(stale);
    const current = new WebSocket(`${srv.wsUrl}?token=${srv.token}`);
    await expectReady(current);
    const currentMessages = recordMessages(current);

    const callPromise = callTool('get_document_info');
    await waitFor(
      () => currentMessages.some((message) => message.method),
      'request relayed to the current socket',
      srv.log,
    );
    const request = currentMessages.find((message) => message.method)!;

    // Stale tab forges a response with the same id first.
    stale.send(
      JSON.stringify({
        version: 1,
        id: request.id,
        result: { ok: true, marker: 'forged-by-stale' },
      }),
    );
    // Give the server ample time to (wrongly) resolve it; the MCP reply must
    // not arrive from the forged response.
    const outcome = await Promise.race([
      callPromise.then(() => 'resolved'),
      sleep(500).then(() => 'pending'),
    ]);
    assert.equal(
      outcome,
      'pending',
      `forged response from the wrong socket resolved the request\n${srv.log()}`,
    );

    // The genuine answer from the socket the request was sent on resolves it.
    current.send(
      JSON.stringify({
        version: 1,
        id: request.id,
        result: { ok: true, marker: 'answered-by-current' },
      }),
    );
    const response = await callPromise;
    assert.notEqual(
      response.result?.isError,
      true,
      `expected a successful relay, got ${JSON.stringify(response)}\n${srv.log()}`,
    );
    assert.match(response.result.content[0].text, /answered-by-current/);

    stale.close();
    current.close();
    await once(stale, 'close');
    await once(current, 'close');
  },
);

/** GET the HTTP pairing endpoint with an explicit Host header. */
function httpGet(
  hostHeader: string,
): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        host: '127.0.0.1',
        port: srv.httpPort,
        path: '/',
        headers: { Host: hostHeader },
      },
      (res) => {
        let body = '';
        res.on('data', (chunk: Buffer) => (body += chunk.toString()));
        res.on('end', () => resolve({ status: res.statusCode ?? 0, body }));
      },
    );
    req.on('error', reject);
    req.end();
  });
}

test(
  'HTTP pairing endpoint serves the token only to loopback Host headers',
  TEST_TIMEOUT,
  async () => {
    // The endpoint response carries the token; a DNS-rebinding page must not
    // be able to read it, so non-loopback Host headers are rejected.
    const evil = await httpGet('evil.example.com');
    assert.equal(evil.status, 403);
    assert.ok(!evil.body.includes(srv.token));

    const local = await httpGet(`127.0.0.1:${srv.httpPort}`);
    assert.equal(local.status, 200);
    assert.ok(local.body.includes(srv.token));
    assert.ok(local.body.includes(`token=${srv.token}`));
  },
);

test(
  'exits nonzero with readable stderr when the WebSocket port is occupied',
  TEST_TIMEOUT,
  async () => {
    await expectOccupiedPortExit('WebSocket');
  },
);

test(
  'exits nonzero with readable stderr when the HTTP port is occupied',
  TEST_TIMEOUT,
  async () => {
    await expectOccupiedPortExit('HTTP');
  },
);
