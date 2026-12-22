#!/usr/bin/env node
/**
 * SnapCAD Agent Bridge MCP Server
 *
 * Exposes SnapCAD commands as MCP tools and relays them to the PWA
 * over a WebSocket connection on localhost.
 *
 * Usage: node dist/index.js
 * Prints a pairing URL like: http://localhost:5173/?agent=ws://localhost:PORT&token=...
 */

import { randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import { WebSocketServer, WebSocket } from 'ws';

const PROTOCOL_VERSION = 1;
const PORT = 8765;
const HOST = '127.0.0.1';

// Generate a token for this server run
const token = randomBytes(32).toString('hex');

// Track connected PWA clients
const clients = new Map<string, WebSocket>();
let pwaSocket: WebSocket | null = null;

// Pending requests waiting for PWA response
interface PendingRequest {
  resolve: (value: unknown) => void;
  reject: (error: Error) => void;
  method: string;
}
const pending = new Map<string, PendingRequest>();
let requestId = 0;

// ---------------------------------------------------------------------------
// HTTP server for pairing
// ---------------------------------------------------------------------------

const httpServer = createServer((req, res) => {
  res.writeHead(200, { 'Content-Type': 'text/plain' });
  res.end(
    `SnapCAD Agent Bridge\n\n` +
      `Pairing URL:\n` +
      `  http://localhost:5173/?agent=ws://${HOST}:${PORT}&token=${token}\n\n` +
      `Or connect the PWA to: ws://${HOST}:${PORT}?token=${token}\n`,
  );
});

// ---------------------------------------------------------------------------
// WebSocket server
// ---------------------------------------------------------------------------

const wss = new WebSocketServer({ host: HOST, port: PORT });

wss.on('connection', (ws: WebSocket, req) => {
  const url = new URL(req.url ?? '/', `ws://${HOST}:${PORT}`);
  const providedToken = url.searchParams.get('token');

  if (providedToken !== token) {
    ws.close(4001, 'Invalid token');
    return;
  }

  const clientId = randomBytes(8).toString('hex');
  clients.set(clientId, ws);
  pwaSocket = ws;
  console.log(`PWA connected: ${clientId}`);

  ws.on('message', (data: Buffer) => {
    handleMessage(ws, data.toString());
  });

  ws.on('close', () => {
    clients.delete(clientId);
    if (pwaSocket === ws) pwaSocket = null;
    console.log(`PWA disconnected: ${clientId}`);
    // Reject all pending requests
    for (const [id, req] of pending) {
      req.reject(new Error('PWA disconnected'));
      pending.delete(id);
    }
  });

  ws.on('error', (err) => {
    console.error(`WebSocket error: ${err.message}`);
  });
});

// ---------------------------------------------------------------------------
// Message handling
// ---------------------------------------------------------------------------

function handleMessage(ws: WebSocket, data: string): void {
  let message: {
    version: number;
    id?: string;
    method?: string;
    params?: Record<string, unknown>;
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

  // Response from PWA to a request we sent
  if (message.id && (message.result !== undefined || message.error)) {
    const req = pending.get(message.id);
    if (!req) return;
    pending.delete(message.id);
    if (message.error) {
      req.reject(new Error(message.error.message));
    } else {
      req.resolve(message.result);
    }
    return;
  }

  // Event from PWA
  if (message.type === 'event' && message.event) {
    console.log(`Event from PWA:`, JSON.stringify(message.event));
    // Forward to MCP clients if needed
    return;
  }
}

// ---------------------------------------------------------------------------
// Send a command to the PWA
// ---------------------------------------------------------------------------

function sendToPwa(
  method: string,
  params: Record<string, unknown>,
): Promise<unknown> {
  return new Promise((resolve, reject) => {
    if (!pwaSocket || pwaSocket.readyState !== WebSocket.OPEN) {
      reject(new Error('PWA not connected'));
      return;
    }
    const id = `req-${++requestId}`;
    const message = {
      version: PROTOCOL_VERSION,
      id,
      method,
      params,
    };
    pending.set(id, { resolve, reject, method });
    pwaSocket.send(JSON.stringify(message));
    // Timeout after 30 seconds
    setTimeout(() => {
      if (pending.has(id)) {
        pending.delete(id);
        reject(new Error(`Timeout: ${method}`));
      }
    }, 30000);
  });
}

// ---------------------------------------------------------------------------
// Start servers
// ---------------------------------------------------------------------------

httpServer.listen(PORT + 1, HOST, () => {
  console.log(`SnapCAD Agent Bridge`);
  console.log(`WebSocket: ws://${HOST}:${PORT}`);
  console.log(`HTTP:      http://${HOST}:${PORT + 1}`);
  console.log(`\nPairing URL:`);
  console.log(
    `  http://localhost:5173/?agent=ws://${HOST}:${PORT}&token=${token}`,
  );
  console.log(`\nToken: ${token}`);
});

// Graceful shutdown
process.on('SIGINT', () => {
  console.log('\nShutting down...');
  wss.close();
  httpServer.close();
  process.exit(0);
});
