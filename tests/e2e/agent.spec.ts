import { expect, test, type Page } from '@playwright/test';
import {
  AGENT_TOKEN,
  TestBridge,
  canvasCenter,
  documentInfo,
  drawAndSelectRectangle,
  drawSelectionPolygon,
  fileMenu,
  openAppWithAgent,
  selectRailTool,
} from './helpers';
import { createEmptyDocument } from '../../src/core/layers/LayerManager';
import { exportDxf } from '../../src/core/storage/dxf';
import { serializeDocument } from '../../src/core/storage/serialization';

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

// E2E for the agent drawing flow: the test
// acts as the MCP bridge — a WebSocket server the PWA connects to via the
// pairing URL. Modifying commands apply directly without a persistent
// session; only an explicit agent.beginSession keeps the session banner.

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

  test('entity.addEllipse creates a native ellipse and supports undo', async ({
    page,
  }) => {
    const bridge = new TestBridge();
    await bridge.start();
    try {
      await openAppWithAgent(page, bridge);

      const result = (await bridge.send('entity.addEllipse', {
        center: { x: 20, y: 30 },
        radiusX: 80,
        radiusY: 40,
        rotation: Math.PI / 6,
      })) as { ok: boolean; changedIds: string[] };
      expect(result.ok).toBe(true);

      const listed = (await bridge.send('query.listEntities', {
        type: 'ellipse',
      })) as {
        entities: {
          id: string;
          type: string;
          center: { x: number; y: number };
          radiusX: number;
          radiusY: number;
          rotation: number;
        }[];
      };
      expect(listed.entities).toHaveLength(1);
      expect(listed.entities[0]).toMatchObject({
        id: result.changedIds[0],
        type: 'ellipse',
        center: { x: 20, y: 30 },
        radiusX: 80,
        radiusY: 40,
        rotation: Math.PI / 6,
      });

      await page.keyboard.press('Control+z');
      expect((await documentInfo(bridge)).entityCount).toBe(0);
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

      await fileMenu(page, 'Connect Agent...');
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

      // Missing params are rejected with INVALID_INPUT at the core boundary;
      // the error must not leave the auto session (and the edit lock) behind.
      const failed = (await bridge.send('entity.addLine', {})) as {
        ok: boolean;
        error: { code: string };
        document?: unknown;
      };
      expect(failed.ok).toBe(false);
      expect(failed.error.code).toBe('INVALID_INPUT');
      expect(failed).not.toHaveProperty('document');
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

      await page.getByLabel('Token').fill(AGENT_TOKEN);
      await page.getByRole('button', { name: 'Connect', exact: true }).click();

      await expect.poll(() => bridge.connected).toBe(true);
      await expect(page.getByText('Agent Connection')).not.toBeVisible();
      await expect(page.getByRole('alert')).toHaveCount(0);

      await fileMenu(page, 'Connect Agent...');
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
    await page.goto('/');
    await expect(page.locator('canvas.scene')).toBeVisible();
    await expect(page.locator('.agent-dot-disconnected')).toBeVisible();

    // File menu entry opens the agent connect dialog.
    await fileMenu(page, 'Connect Agent...');
    await expect(page.getByText('Agent Connection')).toBeVisible();
  });

  test('agent connect dialog explains the localhost-only policy before connecting', async ({
    page,
  }) => {
    await page.goto('/');
    await expect(page.locator('canvas.scene')).toBeVisible();

    await fileMenu(page, 'Connect Agent...');
    await expect(page.getByText('Agent Connection')).toBeVisible();

    // Non-localhost URL: the dialog shows the policy reason itself instead of
    // the generic connection failure; no socket is opened.
    await page.getByLabel('WebSocket URL').fill('ws://example.com:8765');
    await page.getByLabel('Token').fill('secret');
    await page.getByRole('button', { name: 'Connect', exact: true }).click();
    await expect(page.getByRole('alert')).toHaveText(
      'The agent bridge accepts localhost URLs only (ws://localhost, ws://127.0.0.1 or ws://[::1]).',
    );
    await expect(page.getByText('Agent Connection')).toBeVisible();

    // Editing the URL clears the policy message.
    await page.getByLabel('WebSocket URL').fill('ws://localhost:8765');
    await expect(page.getByRole('alert')).toHaveCount(0);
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

  test('explicit session keeps Select by Line as a selection tool', async ({
    page,
  }) => {
    const bridge = new TestBridge();
    await bridge.start();
    try {
      await openAppWithAgent(page, bridge);
      const origin = await canvasCenter(page);
      await drawAndSelectRectangle(page, origin);
      await selectRailTool(page, 'select', 'selectLine');
      await bridge.send('agent.beginSession');
      await expect(page.locator('.agent-dot-active')).toBeVisible();
      await expect(
        page.getByRole('button', { name: 'Select by Line', exact: true }),
      ).toHaveAttribute('aria-pressed', 'true');

      await page.mouse.move(origin.x, origin.y - 100);
      await page.mouse.down();
      await page.mouse.move(origin.x, origin.y + 100, { steps: 6 });
      await page.mouse.up();
      await expect(
        page.getByRole('button', { name: 'Select by Line', exact: true }),
      ).toHaveAttribute('aria-pressed', 'true');
      await bridge.send('agent.endSession');
      await page.keyboard.press('v');

      await expect(
        page.locator('.statusbar').getByLabel('Width', { exact: true }),
      ).toHaveValue('200.00');
    } finally {
      await bridge.stop();
    }
  });

  test('explicit session keeps Select by Polygon as a selection-only tool', async ({
    page,
  }) => {
    const bridge = new TestBridge();
    await bridge.start();
    try {
      await openAppWithAgent(page, bridge);
      const origin = await canvasCenter(page);
      await drawAndSelectRectangle(page, origin);
      await page.mouse.click(origin.x - 250, origin.y - 180);
      await selectRailTool(page, 'select', 'selectPolygon');
      const before = await documentInfo(bridge);
      await bridge.send('agent.beginSession');
      await expect(page.locator('.agent-dot-active')).toBeVisible();

      await drawSelectionPolygon(page, [
        { x: origin.x - 150, y: origin.y + 100 },
        { x: origin.x + 150, y: origin.y + 100 },
        { x: origin.x + 150, y: origin.y - 100 },
        { x: origin.x - 150, y: origin.y - 100 },
      ]);
      await expect(
        page.getByRole('button', { name: 'Select by Polygon', exact: true }),
      ).toHaveAttribute('aria-pressed', 'true');
      expect(await documentInfo(bridge)).toEqual(before);

      await bridge.send('agent.endSession');
      await page.keyboard.press('v');
      await expect(
        page.locator('.statusbar').getByLabel('Width', { exact: true }),
      ).toHaveValue('200.00');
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
          name: action === 'Open...' ? 'replacement.scatto' : 'replacement.dxf',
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

  test('clipboard.copy preserves an in-flight grip drag', async ({ page }) => {
    const bridge = new TestBridge();
    await bridge.start();
    try {
      await openAppWithAgent(page, bridge);
      const lineResult = (await bridge.send('entity.addLine', {
        start: { x: 0, y: 0 },
        end: { x: 100, y: 0 },
      })) as { ok: boolean; changedIds: string[] };
      const lineId = lineResult.changedIds[0]!;
      await page.keyboard.press('Control+a');
      const origin = await canvasCenter(page);
      const entityOf = async () =>
        (
          (await bridge.send('query.getEntity', { entityId: lineId })) as {
            entity: unknown;
          }
        ).entity;
      const beforeDrag = await entityOf();

      await page.mouse.move(origin.x + 100, origin.y);
      await page.mouse.down();
      await page.mouse.move(origin.x + 120, origin.y + 20, { steps: 5 });
      const duringDrag = await entityOf();
      expect(duringDrag).not.toEqual(beforeDrag);

      const copied = (await bridge.send('clipboard.copy', {
        entityIds: [lineId],
      })) as { ok: boolean };
      expect(copied.ok).toBe(true);
      expect(await entityOf()).toEqual(duringDrag);
      await expect(page.locator('.agent-dot-active')).not.toBeVisible();

      await page.mouse.up();
      expect(await entityOf()).toEqual(duringDrag);
    } finally {
      await bridge.stop();
    }
  });

  test('repeated beginSession refreshes the silence timeout', async ({
    page,
  }) => {
    const bridge = new TestBridge();
    await bridge.start();
    try {
      await page.clock.install();
      await openAppWithAgent(page, bridge);
      await bridge.send('agent.beginSession');
      await expect(page.locator('.agent-dot-active')).toBeVisible();

      await page.clock.fastForward('00:20');
      await bridge.send('agent.beginSession');
      await page.clock.fastForward('00:11');
      await expect(page.locator('.agent-dot-active')).toBeVisible();

      await page.clock.fastForward('00:20');
      await expect(page.locator('.agent-dot-connected')).toBeVisible();
    } finally {
      await bridge.stop();
    }
  });

  test('layer.setActive preserves selection and adds no undo step', async ({
    page,
  }) => {
    const bridge = new TestBridge();
    await bridge.start();
    try {
      await openAppWithAgent(page, bridge);
      await bridge.send('layer.add', { name: 'Second' });
      await bridge.send('entity.addLine', {
        start: { x: 0, y: 0 },
        end: { x: 100, y: 0 },
      });
      await page.keyboard.press('Control+a');
      const length = page
        .locator('.statusbar')
        .getByLabel('Length', { exact: true });
      await expect(length).toBeVisible();

      const changed = (await bridge.send('layer.setActive', {
        layerId: 'layer-0',
      })) as { ok: boolean };
      expect(changed.ok).toBe(true);
      await expect(length).toBeVisible();
      await page.getByRole('button', { name: 'Layers', exact: true }).click();
      await expect(
        page.locator('.layer-row[data-layer-id="layer-0"] .layer-name'),
      ).toHaveAttribute('aria-pressed', 'true');
      await page.keyboard.press('Escape');

      // The only undoable change is the line creation, not the layer switch.
      await page.keyboard.press('Control+z');
      expect((await documentInfo(bridge)).entityCount).toBe(0);
    } finally {
      await bridge.stop();
    }
  });

  test('selection made during an agent session activates its layer afterward', async ({
    page,
  }) => {
    const bridge = new TestBridge();
    await bridge.start();
    try {
      await openAppWithAgent(page, bridge);
      const added = (await bridge.send('layer.add', {
        name: 'Second',
      })) as { changedIds: string[] };
      const secondLayerId = added.changedIds[0]!;
      await bridge.send('entity.addLine', {
        start: { x: 0, y: 0 },
        end: { x: 100, y: 0 },
      });
      await bridge.send('layer.setActive', { layerId: 'layer-0' });
      await bridge.send('agent.beginSession');

      await page.keyboard.press('Control+a');
      await expect(
        page.locator('.statusbar').getByLabel('Length', { exact: true }),
      ).toBeVisible();
      await bridge.send('agent.endSession');

      await page.getByRole('button', { name: 'Layers', exact: true }).click();
      await expect(
        page.locator(
          `.layer-row[data-layer-id="${secondLayerId}"] .layer-name`,
        ),
      ).toHaveAttribute('aria-pressed', 'true');
    } finally {
      await bridge.stop();
    }
  });

  test('Ctrl+Z works while a pointer drag is held', async ({ page }) => {
    const bridge = new TestBridge();
    await bridge.start();
    try {
      await openAppWithAgent(page, bridge);
      const lineResult = (await bridge.send('entity.addLine', {
        start: { x: 0, y: 0 },
        end: { x: 100, y: 0 },
      })) as { changedIds: string[] };
      const lineId = lineResult.changedIds[0]!;
      await page.keyboard.press('Control+a');
      const origin = await canvasCenter(page);

      await page.mouse.move(origin.x + 100, origin.y);
      await page.mouse.down();
      await page.mouse.move(origin.x + 120, origin.y + 20, { steps: 5 });
      await page.keyboard.press('Control+z');
      await page.mouse.up();

      expect((await documentInfo(bridge)).entityCount).toBe(0);
      const missing = (await bridge.send('query.getEntity', {
        entityId: lineId,
      })) as { ok: boolean };
      expect(missing.ok).toBe(false);
    } finally {
      await bridge.stop();
    }
  });
});
