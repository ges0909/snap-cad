import { expect, test, type Page } from '@playwright/test';
import { WebSocketServer, WebSocket } from 'ws';
import { createEmptyDocument } from '../../src/core/layers/LayerManager';
import { exportDxf } from '../../src/core/storage/dxf';
import { serializeDocument } from '../../src/core/storage/serialization';
import { canvasCenter, fileMenu } from './helpers';

// E2E for the agent drawing flow: the test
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

function replacementDocument() {
  const document = createEmptyDocument({
    geometry: 'Replacement',
    dimensions: 'Dimensions',
  });
  document.entities.push({
    id: 'replacement-line',
    type: 'line',
    layerId: 'layer-0',
    start: { x: 0, y: 0 },
    end: { x: 25, y: 0 },
  });
  return document;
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

  test('explicit session blocks file and layer edits', async ({ page }) => {
    const bridge = new TestBridge();
    await bridge.start();
    try {
      // Force the <input type="file"> fallback so a picker is observable.
      await page.addInitScript(() => {
        delete (window as { showOpenFilePicker?: unknown }).showOpenFilePicker;
        delete (window as { showSaveFilePicker?: unknown }).showSaveFilePicker;
      });
      await openAppWithAgent(page, bridge);
      // Accept confirms so an unguarded New would actually clear the document.
      page.on('dialog', (dialog) => dialog.accept());

      await bridge.send('entity.addLine', {
        start: { x: 0, y: 0 },
        end: { x: 100, y: 0 },
      });
      const snapshot = () => bridge.send('query.getDocumentInfo');
      const before = await snapshot();
      expect(before).toMatchObject({ entityCount: 1 });

      await bridge.send('agent.beginSession');
      await expect(page.locator('.agent-dot-active')).toBeVisible();

      await fileMenu(page, 'New');
      await page.keyboard.press('Escape');
      expect(await snapshot()).toEqual(before);

      const [openChooser] = await Promise.all([
        page.waitForEvent('filechooser', { timeout: 800 }).catch(() => null),
        fileMenu(page, 'Open...'),
      ]);
      expect(openChooser).toBeNull();
      expect(await snapshot()).toEqual(before);

      await page.getByRole('button', { name: 'Layers', exact: true }).click();
      const firstRow = page.locator('.layer-row').first();
      await firstRow.hover();
      await firstRow.locator('.layer-move-down').click();
      expect(await snapshot()).toEqual(before);

      await page
        .getByRole('button', { name: 'New Layer', exact: true })
        .click();
      expect(await snapshot()).toEqual(before);
      await page.keyboard.press('Escape');

      const [importChooser] = await Promise.all([
        page.waitForEvent('filechooser', { timeout: 800 }).catch(() => null),
        fileMenu(page, 'Import DXF...'),
      ]);
      expect(importChooser).toBeNull();
      expect(await snapshot()).toEqual(before);

      await bridge.send('agent.endSession');
    } finally {
      await bridge.stop();
    }
  });

  test('explicit session blocks the grouping shortcut', async ({ page }) => {
    const bridge = new TestBridge();
    await bridge.start();
    try {
      await openAppWithAgent(page, bridge);
      await bridge.send('entity.addLine', {
        start: { x: 0, y: 0 },
        end: { x: 100, y: 0 },
      });
      await bridge.send('entity.addLine', {
        start: { x: 0, y: 20 },
        end: { x: 100, y: 20 },
      });
      await page.keyboard.press('Control+a');

      const snapshot = () => bridge.send('query.listEntities');
      const before = await snapshot();
      await bridge.send('agent.beginSession');
      await page.keyboard.press('Control+g');
      expect(await snapshot()).toEqual(before);

      // Control: the same selection and shortcut work after unlocking.
      await bridge.send('agent.endSession');
      await page.keyboard.press('Control+g');
      const grouped = (await snapshot()) as {
        entities: { groupId?: string }[];
      };
      expect(grouped.entities).toHaveLength(2);
      expect(grouped.entities.every((entity) => Boolean(entity.groupId))).toBe(
        true,
      );
      expect(
        new Set(grouped.entities.map((entity) => entity.groupId)).size,
      ).toBe(1);
    } finally {
      await bridge.stop();
    }
  });

  test('explicit session allows pan and marquee selection without edits', async ({
    page,
  }) => {
    const bridge = new TestBridge();
    await bridge.start();
    try {
      await openAppWithAgent(page, bridge);
      await bridge.send('entity.addLine', {
        start: { x: 0, y: 0 },
        end: { x: 100, y: 0 },
      });
      const origin = await canvasCenter(page);
      const before = await bridge.send('query.getDocumentInfo');
      await bridge.send('agent.beginSession');

      const beforeSelection = await bridge.send('render.png');
      await page.mouse.move(origin.x - 20, origin.y - 20);
      await page.mouse.down();
      await page.mouse.move(origin.x + 120, origin.y + 20, { steps: 5 });
      await page.mouse.up();
      await expect(page.locator('.hud-field input').first()).toBeVisible();
      expect(await bridge.send('render.png')).not.toEqual(beforeSelection);
      expect(await bridge.send('query.getDocumentInfo')).toEqual(before);

      const beforePan = await bridge.send('render.png');
      await page.mouse.move(origin.x + 200, origin.y + 150);
      await page.mouse.down({ button: 'middle' });
      await page.mouse.move(origin.x + 240, origin.y + 180, { steps: 5 });
      await page.mouse.up({ button: 'middle' });
      expect(await bridge.send('render.png')).not.toEqual(beforePan);
      expect(await bridge.send('query.getDocumentInfo')).toEqual(before);

      await bridge.send('agent.endSession');
    } finally {
      await bridge.stop();
    }
  });

  test('locked pointer release clears an in-flight grip drag', async ({
    page,
  }) => {
    const bridge = new TestBridge();
    await bridge.start();
    try {
      await openAppWithAgent(page, bridge);
      await bridge.send('entity.addLine', {
        start: { x: 0, y: 0 },
        end: { x: 100, y: 0 },
      });
      await page.keyboard.press('Control+a');
      const origin = await canvasCenter(page);
      const listed = (await bridge.send('query.listEntities')) as {
        entities: { id: string }[];
      };
      const entityId = listed.entities[0]!.id;
      const beforeDrag = await bridge.send('query.getEntity', { entityId });

      await page.mouse.move(origin.x + 100, origin.y);
      await page.mouse.down();
      await page.mouse.move(origin.x + 120, origin.y + 20, { steps: 5 });
      expect(await bridge.send('query.getEntity', { entityId })).not.toEqual(
        beforeDrag,
      );

      await bridge.send('agent.beginSession');
      await page.mouse.up();
      await bridge.send('agent.endSession');
      const beforeClick = await bridge.send('query.getDocumentInfo');
      await page.mouse.click(origin.x - 200, origin.y - 200);
      expect(await bridge.send('query.getDocumentInfo')).toEqual(beforeClick);
    } finally {
      await bridge.stop();
    }
  });

  for (const action of ['Open...', 'Import DXF...'] as const) {
    test(`explicit session blocks ${action} after the picker opens`, async ({
      page,
    }) => {
      const bridge = new TestBridge();
      await bridge.start();
      try {
        await page.addInitScript(() => {
          delete (window as { showOpenFilePicker?: unknown })
            .showOpenFilePicker;
          delete (window as { showSaveFilePicker?: unknown })
            .showSaveFilePicker;
        });
        await openAppWithAgent(page, bridge);
        page.on('dialog', (dialog) => dialog.accept());
        await bridge.send('entity.addLine', {
          start: { x: 0, y: 0 },
          end: { x: 100, y: 0 },
        });
        const before = await bridge.send('query.getDocumentInfo');

        const chooserPromise = page.waitForEvent('filechooser');
        await fileMenu(page, action);
        const chooser = await chooserPromise;
        await bridge.send('agent.beginSession');
        await expect(page.locator('.agent-dot-active')).toBeVisible();

        const replacement = replacementDocument();
        await chooser.setFiles({
          name: action === 'Open...' ? 'replacement.snap' : 'replacement.dxf',
          mimeType: 'application/octet-stream',
          buffer: Buffer.from(
            action === 'Open...'
              ? serializeDocument(replacement)
              : exportDxf(replacement),
          ),
        });
        await expect(page.locator('input[type="file"]')).toHaveCount(0);
        await page.evaluate(
          () =>
            new Promise<void>((resolve) =>
              requestAnimationFrame(() => resolve()),
            ),
        );
        expect(await bridge.send('query.getDocumentInfo')).toEqual(before);

        await bridge.send('agent.endSession');
      } finally {
        await bridge.stop();
      }
    });
  }
});
