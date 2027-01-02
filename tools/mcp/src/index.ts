#!/usr/bin/env node
/**
 * ScattoCAD Agent Bridge MCP Server
 *
 * Exposes ScattoCAD commands as MCP tools via stdio, and relays them
 * to the running PWA over a WebSocket connection on localhost.
 *
 * Usage: scattocad-agent
 *
 * The server:
 * 1. Starts a WebSocket server on localhost:8765
 * 2. Generates a token and prints a pairing URL to stderr
 * 3. Exposes ScattoCAD commands as MCP tools via stdio
 * 4. Relays tool calls to the PWA and returns results
 */

import { randomBytes, timingSafeEqual } from 'node:crypto';
import { createServer } from 'node:http';
import { WebSocketServer, WebSocket } from 'ws';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} from '@modelcontextprotocol/sdk/types.js';
import { TOOLS } from './tools.js';

const PROTOCOL_VERSION = 1;
// Ports can be overridden so tests can run an isolated instance alongside a
// live bridge (test/index.test.ts).
const WS_PORT = Number(process.env.SCATTOCAD_AGENT_WS_PORT ?? 8765);
const HTTP_PORT = Number(process.env.SCATTOCAD_AGENT_HTTP_PORT ?? 8766);
const HOST = '127.0.0.1';
// Origin of the PWA used in the pairing URL. Override when the app is
// served elsewhere (e.g. vite preview on port 4173).
const APP_URL = process.env.SCATTOCAD_AGENT_APP_URL ?? 'http://localhost:5173/';

// Generate a token for this server run
const token = randomBytes(32).toString('hex');
const pairingUrl = `${APP_URL}?agent=ws://${HOST}:${WS_PORT}&token=${token}`;

// ---------------------------------------------------------------------------
// WebSocket connection to PWA
// ---------------------------------------------------------------------------

let pwaSocket: WebSocket | null = null;

interface PendingRequest {
  resolve: (value: unknown) => void;
  reject: (error: Error) => void;
  method: string;
  /** Socket the request was sent on, so its close can reject the orphans. */
  socket: WebSocket;
}
const pending = new Map<string, PendingRequest>();
let requestId = 0;

const wss = new WebSocketServer({ host: HOST, port: WS_PORT });

function handleServerError(server: string, error: Error): void {
  // Server errors are fatal: report the cause without an unhandled stack and
  // do not leave a half-started bridge running.
  console.error(`[bridge] ${server} server error: ${error.message}`);
  process.exit(1);
}

wss.on('error', (error) => handleServerError('WebSocket', error));

wss.on('connection', (ws: WebSocket, req) => {
  // Origin check: only allow connections from localhost origins
  // (defense in depth alongside the token check).
  const origin = req.headers.origin;
  if (origin) {
    try {
      const originUrl = new URL(origin);
      const isLocalhost =
        originUrl.hostname === 'localhost' ||
        originUrl.hostname === '127.0.0.1' ||
        originUrl.hostname === '[::1]';
      if (!isLocalhost) {
        ws.close(4002, 'Origin not allowed');
        return;
      }
    } catch {
      ws.close(4002, 'Invalid origin');
      return;
    }
  }

  const url = new URL(req.url ?? '/', `ws://${HOST}:${WS_PORT}`);
  const providedToken = url.searchParams.get('token');

  // S5: timing-safe comparison; the length guard comes first because
  // timingSafeEqual throws on buffers of different lengths.
  if (
    providedToken === null ||
    providedToken.length !== token.length ||
    !timingSafeEqual(Buffer.from(providedToken), Buffer.from(token))
  ) {
    ws.close(4001, 'Invalid token');
    return;
  }

  pwaSocket = ws;

  ws.on('message', (data: Buffer) => {
    handlePwaMessage(ws, data.toString());
  });

  ws.on('close', () => {
    // Reject this socket's orphaned in-flight requests whether it is the
    // current connection or a stale one (e.g. a second tab took over): its
    // PWA will never answer, so the MCP client must not wait out the 30 s
    // timeout. Requests of other, still-open sockets stay pending — those
    // PWAs can still answer them.
    for (const [id, req] of pending) {
      if (req.socket !== ws) continue;
      req.reject(new Error('PWA disconnected'));
      pending.delete(id);
    }
    // A stale socket (replaced by a newer connection) must not drop the
    // current PWA connection.
    if (pwaSocket !== ws) return;
    // Deliberately no re-promotion: when the current socket closes while an
    // older paired socket is still open, pwaSocket stays null. Re-promoting
    // could command a background tab and edit a document the user is not
    // looking at.
    pwaSocket = null;
    console.error(`[bridge] PWA disconnected`);
  });

  ws.on('error', (err) => {
    console.error(`[bridge] WebSocket error: ${err.message}`);
  });

  ws.send(JSON.stringify({ version: PROTOCOL_VERSION, type: 'ready' }));
  console.error(`[bridge] PWA connected`);
});

function handlePwaMessage(ws: WebSocket, data: string): void {
  let message: {
    version: number;
    id?: string;
    result?: unknown;
    error?: { code: string; message: string };
    type?: string;
    event?: unknown;
  };
  try {
    message = JSON.parse(data);
  } catch {
    return;
  }
  if (message.version !== PROTOCOL_VERSION) return;

  if (message.id && (message.result !== undefined || message.error)) {
    const req = pending.get(message.id);
    // F18: only the socket the request was sent on may resolve it. Sequential
    // ids are forgeable, so a stale tab must not answer another tab's request.
    if (!req || req.socket !== ws) return;
    pending.delete(message.id);
    if (message.error) {
      req.reject(new Error(message.error.message));
    } else {
      req.resolve(message.result);
    }
    return;
  }

  if (message.type === 'event' && message.event) {
    console.error(`[bridge] Event:`, JSON.stringify(message.event));
  }
}

function sendToPwa(
  method: string,
  params: Record<string, unknown>,
): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const socket = pwaSocket;
    if (!socket || socket.readyState !== WebSocket.OPEN) {
      reject(
        new Error('PWA not connected. Open the pairing URL in your browser.'),
      );
      return;
    }
    const id = `req-${++requestId}`;
    const timer = setTimeout(() => {
      if (pending.has(id)) {
        pending.delete(id);
        reject(new Error(`Timeout: ${method}`));
      }
    }, 30000);
    pending.set(id, {
      resolve: (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      reject: (error) => {
        clearTimeout(timer);
        reject(error);
      },
      method,
      socket,
    });
    socket.send(
      JSON.stringify({ version: PROTOCOL_VERSION, id, method, params }),
    );
  });
}

// ---------------------------------------------------------------------------
// HTTP server for pairing info
// ---------------------------------------------------------------------------

const httpServer = createServer((req, res) => {
  // The response carries the pairing token. Serve it only to requests that
  // name the loopback host, so a DNS-rebinding page cannot read it.
  let hostname = '';
  try {
    hostname = new URL(`http://${req.headers.host ?? ''}`).hostname;
  } catch {
    // Missing or invalid Host header.
  }
  if (hostname !== HOST && hostname !== 'localhost' && hostname !== '[::1]') {
    res.writeHead(403, { 'Content-Type': 'text/plain' });
    res.end('Forbidden\n');
    return;
  }
  res.writeHead(200, { 'Content-Type': 'text/plain' });
  res.end(`ScattoCAD Agent Bridge\n\nPairing URL:\n  ${pairingUrl}\n`);
});

httpServer.on('error', (error) => handleServerError('HTTP', error));

// ---------------------------------------------------------------------------
// MCP Server
// ---------------------------------------------------------------------------

const server = new Server(
  { name: 'scattocad-agent-bridge', version: '0.1.0' },
  { capabilities: { tools: {} } },
);

server.setRequestHandler(ListToolsRequestSchema, async () => ({
  tools: TOOLS.map((tool) => ({
    name: tool.name,
    description: tool.description,
    inputSchema: tool.inputSchema,
  })),
}));

server.setRequestHandler(CallToolRequestSchema, async (request) => {
  const { name, arguments: args } = request.params;
  const tool = TOOLS.find((t) => t.name === name);
  if (!tool) {
    return {
      content: [{ type: 'text', text: `Unknown tool: ${name}` }],
      isError: true,
    };
  }

  try {
    const result = (await sendToPwa(tool.method, args ?? {})) as {
      ok?: boolean;
      imageData?: string;
      [key: string]: unknown;
    };

    // render.png returns a base64 PNG from the PWA canvas -> MCP image content
    if (tool.method === 'render.png' && result.imageData) {
      return {
        content: [
          {
            type: 'image',
            data: result.imageData,
            mimeType: 'image/png',
          },
        ],
      };
    }

    return {
      content: [
        {
          type: 'text',
          text: JSON.stringify(result, null, 2),
        },
      ],
    };
  } catch (error) {
    return {
      content: [
        {
          type: 'text',
          text: `Error: ${error instanceof Error ? error.message : String(error)}`,
        },
      ],
      isError: true,
    };
  }
});

// ---------------------------------------------------------------------------
// Start everything
// ---------------------------------------------------------------------------

async function main() {
  httpServer.listen(HTTP_PORT, HOST);

  const transport = new StdioServerTransport();
  await server.connect(transport);

  console.error(`ScattoCAD Agent Bridge MCP Server`);
  console.error(`WebSocket: ws://${HOST}:${WS_PORT}`);
  console.error(`HTTP:      http://${HOST}:${HTTP_PORT}`);
  console.error(``);
  console.error(`Pairing URL (open in ScattoCAD PWA):`);
  console.error(`  ${pairingUrl}`);
  console.error(``);
  console.error(`Token: ${token}`);
  console.error(`Tools: ${TOOLS.length} commands available`);
}

main().catch((err) => {
  console.error('Fatal error:', err);
  process.exit(1);
});

process.on('SIGINT', () => {
  wss.close();
  httpServer.close();
  process.exit(0);
});
