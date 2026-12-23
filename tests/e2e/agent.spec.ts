import { expect, test, type Page } from '@playwright/test';
import { WebSocketServer, WebSocket } from 'ws';

// E2E for the agent drawing flow (docs/tasks/10-agent-drawing.md, Phase 4):
// the test acts as the MCP bridge — a WebSocket server the PWA connects to
// via the pairing URL. It sends commands to the PWA and receives results,
// then the user accepts the proposal in the UI.

const TOKEN = 'e2e-test-token';

interface PendingRequest {
  resolve: (value: unknown) => void;
  reject: (error: Error) => void;
}

class TestBridge {
  private server!: WebSocketServer;
  private socket: WebSocket | null = null;
  private pending = new Map<string, PendingRequest>();
  private requestId = 0;
  port = 0;

  async start(): Promise<void> {
    this.server = new WebSocketServer({ host: '127.0.0.1', port: 0 });
    this.server.on('connection', (ws, req) => {
      const url = new URL(req.url ?? '/', 'ws://127.0.0.1');
      if (url.searchParams.get('token') !== TOKEN) {
        ws.close(4001, 'Invalid token');
        return;
      }
      this.socket = ws;
      ws.on('message', (data) => this.onMessage(data.toString()));
      ws.on('close', () => {
        this.socket = null;
      });
    });
    await new Promise<void>((resolve) => this.server.on('listening', resolve));
    const address = this.server.address();
    this.port = address && typeof address === 'object' ? address.port : 0;
    if (!this.port) throw new Error('Failed to determine bridge port');
  }

  get connected(): boolean {
    return this.socket !== null && this.socket.readyState === WebSocket.OPEN;
  }

  private onMessage(data: string): void {
    let message: { id?: string; result?: unknown; error?: unknown };
    try {
      message = JSON.parse(data);
    } catch {
      return;
    }
    if (message.id && this.pending.has(message.id)) {
      const req = this.pending.get(message.id)!;
      this.pending.delete(message.id);
      if (message.error) req.reject(new Error(JSON.stringify(message.error)));
      else req.resolve(message.result);
    }
  }

  /** Send a command to the PWA and wait for its result. */
  send(method: string, params: Record<string, unknown> = {}): Promise<unknown> {
    return new Promise((resolve, reject) => {
      if (!this.connected || !this.socket) {
        reject(new Error('PWA not connected'));
        return;
      }
      const id = `e2e-${++this.requestId}`;
      this.pending.set(id, { resolve, reject });
      this.socket.send(JSON.stringify({ version: 1, id, method, params }));
      setTimeout(() => {
        if (this.pending.has(id)) {
          this.pending.delete(id);
          reject(new Error(`Timeout: ${method}`));
        }
      }, 10_000);
    });
  }

  async stop(): Promise<void> {
    this.socket?.close();
    await new Promise<void>((resolve) => this.server.close(() => resolve()));
  }
}

async function openAppWithAgent(page: Page, bridge: TestBridge): Promise<void> {
  await page.addInitScript(() => {
    const key = 'snapcad.preferences';
    const stored = JSON.parse(localStorage.getItem(key) ?? '{}');
    localStorage.setItem(key, JSON.stringify({ introSeen: true, ...stored }));
  });
  await page.goto(`/?agent=ws://127.0.0.1:${bridge.port}&token=${TOKEN}`);
  await expect(page.locator('canvas.scene')).toBeVisible();
  // The pairing params are removed from the address bar after connecting.
  await expect(page).toHaveURL(/\/$/);
  await expect.poll(() => bridge.connected).toBe(true);
}

test.describe('agent drawing flow', () => {
  test('agent draws a line with dimension, user accepts', async ({ page }) => {
    const bridge = new TestBridge();
    await bridge.start();
    try {
      await openAppWithAgent(page, bridge);

      // Agent draws a line (first modifying command auto-begins the session).
      const lineResult = (await bridge.send('entity.addLine', {
        start: { x: 0, y: 0 },
        end: { x: 100, y: 0 },
      })) as { ok: boolean; changedIds: string[] };
      expect(lineResult.ok).toBe(true);
      const lineId = lineResult.changedIds[0]!;

      // Agent adds an automatic (aligned) dimension to the line.
      const dimResult = (await bridge.send('dimension.addAuto', {
        entityId: lineId,
      })) as { ok: boolean };
      expect(dimResult.ok).toBe(true);

      // Proposal is pending: the user sees the Accept button.
      const acceptButton = page.getByRole('button', { name: 'Accept' });
      await expect(acceptButton).toBeVisible();

      // User accepts: proposal becomes the drawing (one undo step).
      await acceptButton.click();
      await expect(acceptButton).not.toBeVisible();

      // Verify via queries: one line and one dimension in the document.
      const info = (await bridge.send('query.getDocumentInfo')) as {
        entityCount: number;
        dimensionCount: number;
      };
      expect(info.entityCount).toBe(1);
      expect(info.dimensionCount).toBe(1);
    } finally {
      await bridge.stop();
    }
  });

  test('user rejects the proposal', async ({ page }) => {
    const bridge = new TestBridge();
    await bridge.start();
    try {
      await openAppWithAgent(page, bridge);

      const result = (await bridge.send('entity.addCircle', {
        center: { x: 0, y: 0 },
        radius: 25,
      })) as { ok: boolean };
      expect(result.ok).toBe(true);

      const rejectButton = page.getByRole('button', { name: 'Reject' });
      await expect(rejectButton).toBeVisible();
      await rejectButton.click();
      await expect(rejectButton).not.toBeVisible();

      // Rejected: the document stays empty.
      const info = (await bridge.send('query.getDocumentInfo')) as {
        entityCount: number;
      };
      expect(info.entityCount).toBe(0);
    } finally {
      await bridge.stop();
    }
  });
});
