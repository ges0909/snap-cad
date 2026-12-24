import { expect, test, type Page } from '@playwright/test';
import { WebSocketServer, WebSocket } from 'ws';

// E2E for the agent drawing flow (docs/tasks/10-agent-drawing.md): the test
// acts as the MCP bridge — a WebSocket server the PWA connects to via the
// pairing URL. Modifying commands apply directly without a persistent
// session; only an explicit agent.beginSession keeps the session banner.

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
      ws.send(JSON.stringify({ version: 1, type: 'ready' }));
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

async function documentInfo(
  bridge: TestBridge,
): Promise<{ entityCount: number; dimensionCount: number }> {
  return (await bridge.send('query.getDocumentInfo')) as {
    entityCount: number;
    dimensionCount: number;
  };
}

test.describe('agent drawing flow (direct commands, short-lived sessions)', () => {
  test('commands apply directly without a persistent banner; each is one undo step', async ({
    page,
  }) => {
    const bridge = new TestBridge();
    await bridge.start();
    try {
      await openAppWithAgent(page, bridge);

      // Connected and idle: the status-bar dot is green.
      await expect(page.locator('.agent-dot-connected')).toBeVisible();

      // Modifying command: applies immediately, no session banner.
      const lineResult = (await bridge.send('entity.addLine', {
        start: { x: 0, y: 0 },
        end: { x: 100, y: 0 },
      })) as { ok: boolean; changedIds: string[] };
      expect(lineResult.ok).toBe(true);
      const lineId = lineResult.changedIds[0]!;
      expect((await documentInfo(bridge)).entityCount).toBe(1);

      // Second command: also direct, still no banner.
      const dimResult = (await bridge.send('dimension.addAuto', {
        entityId: lineId,
      })) as { ok: boolean };
      expect(dimResult.ok).toBe(true);
      const info = await documentInfo(bridge);
      expect(info.entityCount).toBe(1);
      expect(info.dimensionCount).toBe(1);

      // Each command is its own undo step.
      await page.keyboard.press('Control+z');
      let afterUndo = await documentInfo(bridge);
      expect(afterUndo.dimensionCount).toBe(0);
      expect(afterUndo.entityCount).toBe(1);
      await page.keyboard.press('Control+z');
      afterUndo = await documentInfo(bridge);
      expect(afterUndo.entityCount).toBe(0);
    } finally {
      await bridge.stop();
    }
  });

  test('explicit session turns the dot red; one undo reverts the session', async ({
    page,
  }) => {
    const bridge = new TestBridge();
    await bridge.start();
    try {
      await openAppWithAgent(page, bridge);

      await bridge.send('agent.beginSession');
      // Locked session: the dot turns red.
      await expect(page.locator('.agent-dot-active')).toBeVisible();

      const lineResult = (await bridge.send('entity.addLine', {
        start: { x: 0, y: 0 },
        end: { x: 100, y: 0 },
      })) as { ok: boolean; changedIds: string[] };
      expect(lineResult.ok).toBe(true);
      const dimResult = (await bridge.send('dimension.addAuto', {
        entityId: lineResult.changedIds[0]!,
      })) as { ok: boolean };
      expect(dimResult.ok).toBe(true);

      await bridge.send('agent.endSession');
      // Session ended: the dot is green again.
      await expect(page.locator('.agent-dot-connected')).toBeVisible();

      // The whole explicit session is a single undo step.
      await page.keyboard.press('Control+z');
      const afterUndo = await documentInfo(bridge);
      expect(afterUndo.entityCount).toBe(0);
      expect(afterUndo.dimensionCount).toBe(0);
    } finally {
      await bridge.stop();
    }
  });

  test('disconnect button ends the agent connection', async ({ page }) => {
    const bridge = new TestBridge();
    await bridge.start();
    try {
      await openAppWithAgent(page, bridge);
      await expect(page.locator('.agent-dot-connected')).toBeVisible();

      await page.getByRole('button', { name: 'Connect Agent' }).click();
      await page.getByRole('button', { name: 'Disconnect' }).click();
      await expect(page.locator('.agent-dot-disconnected')).toBeVisible();
    } finally {
      await bridge.stop();
    }
  });

  test('a failing command does not lock the document', async ({ page }) => {
    const bridge = new TestBridge();
    await bridge.start();
    try {
      await openAppWithAgent(page, bridge);

      // Missing params make the core command throw; the error must not
      // leave the auto session (and the edit lock) behind.
      await expect(bridge.send('entity.addLine', {})).rejects.toThrow();
      await expect(page.locator('.agent-dot-active')).not.toBeVisible();
      await expect(page.locator('.agent-dot-connected')).toBeVisible();
      expect((await documentInfo(bridge)).entityCount).toBe(0);

      // A valid command still works afterwards.
      const result = (await bridge.send('entity.addLine', {
        start: { x: 0, y: 0 },
        end: { x: 10, y: 0 },
      })) as { ok: boolean };
      expect(result.ok).toBe(true);
      expect((await documentInfo(bridge)).entityCount).toBe(1);
    } finally {
      await bridge.stop();
    }
  });

  test('invalid URL pairing reports an error and manual pairing recovers', async ({
    page,
  }) => {
    const bridge = new TestBridge();
    await bridge.start();
    try {
      await page.addInitScript(() => {
        const key = 'snapcad.preferences';
        const stored = JSON.parse(localStorage.getItem(key) ?? '{}');
        localStorage.setItem(
          key,
          JSON.stringify({ introSeen: true, ...stored }),
        );
      });
      await page.goto(`/?agent=ws://127.0.0.1:${bridge.port}&token=wrong`);

      await expect(page.getByRole('alert')).toHaveText(
        'Pairing rejected. Check the token.',
      );
      await expect(page.getByText('Agent Connection')).toBeVisible();

      await page
        .getByLabel('WebSocket URL')
        .fill(`ws://127.0.0.1:${bridge.port}`);
      await page.getByLabel('Token').fill('wrong');
      await page.getByRole('button', { name: 'Connect', exact: true }).click();

      await expect(page.getByRole('alert')).toHaveText(
        'Pairing rejected. Check the token.',
      );
      await expect(page.getByText('Agent Connection')).toBeVisible();

      await page.getByLabel('Token').fill(TOKEN);
      await page.getByRole('button', { name: 'Connect', exact: true }).click();

      await expect.poll(() => bridge.connected).toBe(true);
      await expect(page.getByText('Agent Connection')).not.toBeVisible();
      await expect(page.getByRole('alert')).toHaveCount(0);

      await page.getByRole('button', { name: 'Connect Agent' }).click();
      await expect(
        page.getByRole('button', { name: 'Disconnect' }),
      ).toBeVisible();
      await page.getByRole('button', { name: 'Disconnect' }).click();
      await expect(page.locator('.agent-dot-disconnected')).toBeVisible();
    } finally {
      await bridge.stop();
    }
  });

  test('dot is gray without an agent connection', async ({ page }) => {
    await page.addInitScript(() => {
      const key = 'snapcad.preferences';
      const stored = JSON.parse(localStorage.getItem(key) ?? '{}');
      localStorage.setItem(key, JSON.stringify({ introSeen: true, ...stored }));
    });
    await page.goto('/');
    await expect(page.locator('canvas.scene')).toBeVisible();
    await expect(page.locator('.agent-dot-disconnected')).toBeVisible();

    // Header button opens the agent connect dialog.
    await page.getByRole('button', { name: 'Connect Agent' }).click();
    await expect(page.getByText('Agent Connection')).toBeVisible();
  });
});
