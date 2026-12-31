import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import type { SnapCadDocument } from '../../src/core/storage/DocumentSchema';
import {
  drawAndSelectRectangle,
  fileMenu,
  openApp,
  selectRailTool,
  type Point,
} from './helpers';

// Characterization tests: they pin today's observable behaviour of App.svelte
// (via the saved .snap file) before it is split up.

test.beforeEach(async ({ page }) => {
  // Without the File System Access API, saving falls back to a download and
  // opening to <input type="file">, both observable from Playwright.
  await page.addInitScript(() => {
    delete (window as { showSaveFilePicker?: unknown }).showSaveFilePicker;
    delete (window as { showOpenFilePicker?: unknown }).showOpenFilePicker;
  });
});

async function savedDrawing(page: Page): Promise<SnapCadDocument> {
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.keyboard.press('Control+s'),
  ]);
  return JSON.parse(readFileSync((await download.path())!, 'utf8'));
}

async function openFile(
  page: Page,
  item: string,
  name: string,
  contents: string,
) {
  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    fileMenu(page, item),
  ]);
  await chooser.setFiles({
    name,
    mimeType: 'application/octet-stream',
    buffer: Buffer.from(contents),
  });
}

async function drawCircle(page: Page, center: Point, radius: number) {
  await page.keyboard.press('c');
  await page.mouse.click(center.x, center.y);
  await page.mouse.click(center.x + radius, center.y);
  await page.keyboard.press('v');
}

async function selectArcMode(
  page: Page,
  mode: 'center' | 'threePoint' | 'tangent',
) {
  const group = page.locator('[data-group="arc"]');
  await group.locator('.subpalette-arrow').click();
  await page.locator(`[data-tool="arc-${mode}"]`).click();
}

const types = (drawing: SnapCadDocument) =>
  drawing.entities.map((entity) => entity.type);

test('undo and redo step through the drawing history', async ({ page }) => {
  const origin = await openApp(page);
  await drawAndSelectRectangle(page, origin);
  await page.keyboard.press('Escape');
  await drawCircle(page, { x: origin.x + 200, y: origin.y }, 30);
  expect(types(await savedDrawing(page))).toEqual(['rectangle', 'circle']);

  await page.keyboard.press('Control+z');
  expect(types(await savedDrawing(page))).toEqual(['rectangle']);
  await page.keyboard.press('Control+z');
  expect(types(await savedDrawing(page))).toEqual([]);

  await page.keyboard.press('Control+y');
  expect(types(await savedDrawing(page))).toEqual(['rectangle']);
  await page.keyboard.press('Control+Shift+z');
  expect(types(await savedDrawing(page))).toEqual(['rectangle', 'circle']);

  // A new change after undo drops the redo branch.
  await page.keyboard.press('Control+z');
  await drawCircle(page, { x: origin.x - 200, y: origin.y }, 20);
  await page.keyboard.press('Control+y');
  const drawing = await savedDrawing(page);
  expect(types(drawing)).toEqual(['rectangle', 'circle']);
  expect(drawing.entities[1]).toMatchObject({ radius: 20 });
});

test('a saved drawing opens again unchanged', async ({ page }) => {
  const origin = await openApp(page);
  await drawAndSelectRectangle(page, origin);
  await page.keyboard.press('Escape');
  await drawCircle(page, { x: origin.x + 200, y: origin.y }, 30);
  const saved = await savedDrawing(page);
  expect(saved).toMatchObject({ format: 'snapcad', version: 1, units: 'mm' });

  // A download is not a confirmed save: New still asks before discarding.
  const confirms: string[] = [];
  page.on('dialog', (dialog) => {
    confirms.push(dialog.type());
    void dialog.accept();
  });
  await fileMenu(page, 'New');
  expect(confirms).toEqual(['confirm']);
  expect(types(await savedDrawing(page))).toEqual([]);

  await openFile(page, 'Open...', 'drawing.snap', JSON.stringify(saved));
  const reopened = await savedDrawing(page);
  expect(reopened.entities).toEqual(saved.entities);
  expect(reopened.layers).toEqual(saved.layers);

  // Opening replaces the history: there is nothing to undo.
  await page.keyboard.press('Control+z');
  expect((await savedDrawing(page)).entities).toEqual(saved.entities);
});

test('draws a 3-point arc from the rail', async ({ page }) => {
  const origin = await openApp(page);
  await selectArcMode(page, 'threePoint');
  await page.mouse.click(origin.x + 100, origin.y);
  await page.mouse.click(origin.x, origin.y - 100);
  await page.mouse.click(origin.x - 100, origin.y);

  const drawing = await savedDrawing(page);
  expect(drawing.entities).toHaveLength(1);
  const arc = drawing.entities[0]!;
  expect(arc).toMatchObject({ type: 'arc', counterClockwise: true });
  if (arc.type !== 'arc') throw new Error('expected arc');
  expect(arc.radius).toBeCloseTo(100);
});

test('draws a tangent arc from the rail', async ({ page }) => {
  const origin = await openApp(page);
  await selectArcMode(page, 'tangent');
  await page.mouse.click(origin.x + 200, origin.y + 150);
  await page.mouse.click(origin.x + 300, origin.y + 150);
  await page.mouse.click(origin.x + 200, origin.y + 50);

  const drawing = await savedDrawing(page);
  expect(drawing.entities).toHaveLength(1);
  const arc = drawing.entities[0]!;
  expect(arc).toMatchObject({ type: 'arc', counterClockwise: true });
  if (arc.type !== 'arc') throw new Error('expected arc');
  expect(arc.radius).toBeCloseTo(50);
});

test.describe('replacing the drawing resets the running operation', () => {
  async function startMove(page: Page) {
    const origin = await openApp(page);
    const corners = await drawAndSelectRectangle(page, origin);
    await page.keyboard.press('m');
    await page.mouse.click(corners.bl.x, corners.bl.y);
    await expect(
      page.locator('[data-group="transform"] .group-tool'),
    ).toHaveAttribute('aria-pressed', 'true');
  }
  async function expectReset(page: Page) {
    await expect(
      page.getByRole('button', { name: 'Select (V)' }),
    ).toHaveAttribute('aria-pressed', 'true');
    await expect(
      page.locator('.statusbar').getByLabel('Width', { exact: true }),
    ).toHaveCount(0);
  }

  test('on undo', async ({ page }) => {
    await startMove(page);
    await page.keyboard.press('Control+z');
    await expectReset(page);
  });

  test('on New', async ({ page }) => {
    await startMove(page);
    page.on('dialog', (dialog) => void dialog.accept());
    await fileMenu(page, 'New');
    await expectReset(page);
  });
});

test('DXF import adds geometry, associative dimensions and text', async ({
  page,
}) => {
  await openApp(page);
  const dxf = [
    ...['0', 'SECTION', '2', 'HEADER', '9', '$INSUNITS', '70', '4'],
    ...['0', 'ENDSEC', '0', 'SECTION', '2', 'ENTITIES'],
    ...['0', 'LINE', '8', 'walls', '10', '0', '20', '0', '11', '50', '21', '0'],
    ...['0', 'CIRCLE', '8', 'walls', '10', '20', '20', '20', '40', '5'],
    ...['0', 'DIMENSION', '8', 'walls', '70', '4'],
    ...['10', '20', '20', '20', '15', '25', '25', '20', '40', '3', '1', ''],
    ...[
      '0',
      'TEXT',
      '8',
      'walls',
      '10',
      '1',
      '20',
      '2',
      '40',
      '3',
      '1',
      'Room',
      '50',
      '90',
    ],
    ...['0', 'ENDSEC', '0', 'EOF'],
  ].join('\n');
  await openFile(page, 'Import DXF...', 'plan.dxf', dxf);

  const drawing = await savedDrawing(page);
  expect(types(drawing)).toEqual(['line', 'circle']);
  expect(drawing.layers.map((layer) => layer.name)).toContain('walls');
  expect(drawing.dimensions).toHaveLength(1);
  expect(drawing.dimensions[0]).toMatchObject({
    type: 'dimension_radial',
    mode: 'radius',
    targetEntityId: drawing.entities[1]!.id,
  });
  expect(drawing.texts).toHaveLength(1);
  expect(drawing.texts![0]).toMatchObject({
    type: 'text',
    text: 'Room',
    height: 3,
    position: { x: 1, y: 2 },
    layerId: drawing.layers.find((layer) => layer.name === 'walls')!.id,
  });
  expect(drawing.texts![0]!.rotation).toBeCloseTo(Math.PI / 2);

  // The import is one undo step.
  await page.keyboard.press('Control+z');
  const undone = await savedDrawing(page);
  expect(undone.entities).toEqual([]);
  expect(undone.dimensions).toEqual([]);
  expect(undone.texts ?? []).toEqual([]);
});

test('DXF export shows a localized reason for the first warning', async ({
  page,
}) => {
  const origin = await openApp(page);
  await drawAndSelectRectangle(page, origin);
  const downloaded = page.waitForEvent('download');
  await fileMenu(page, 'Export DXF...');
  await downloaded;
  await expect(page.locator('.status-message')).toHaveText(
    'DXF export: rectangles were flattened into closed polylines.',
  );
});

test.describe('draw ordering', () => {
  async function drawThreeRectangles(page: Page, origin: Point) {
    const centers = [-250, 0, 250].map((offset) => ({
      x: origin.x + offset,
      y: origin.y,
    }));
    for (const center of centers)
      await drawAndSelectRectangle(page, center, 80, 40);
    const drawing = await savedDrawing(page);
    return {
      centers,
      ids: drawing.entities.map((entity) => entity.id),
    };
  }

  async function chooseOrder(page: Page, center: Point, item: string) {
    await page.mouse.click(center.x, center.y + 40, { button: 'right' });
    await page.getByRole('menuitem', { name: item, exact: true }).click();
  }

  async function entityOrder(page: Page) {
    return (await savedDrawing(page)).entities.map((entity) => entity.id);
  }

  test('orders a selected entity to front, forward, backward and back', async ({
    page,
  }) => {
    const origin = await openApp(page);
    const { centers, ids } = await drawThreeRectangles(page, origin);
    const [a, b, c] = ids as [string, string, string];

    await page.mouse.click(centers[0]!.x, centers[0]!.y + 40, {
      button: 'right',
    });
    for (const label of [
      'Bring to front',
      'Bring forward',
      'Send backward',
      'Send to back',
    ])
      await expect(
        page.getByRole('menuitem', { name: label, exact: true }),
      ).toBeVisible();
    await page
      .getByRole('menuitem', { name: 'Bring forward', exact: true })
      .click();
    expect(await entityOrder(page)).toEqual([b, a, c]);

    await chooseOrder(page, centers[0]!, 'Bring to front');
    expect(await entityOrder(page)).toEqual([b, c, a]);
    await chooseOrder(page, centers[0]!, 'Send backward');
    expect(await entityOrder(page)).toEqual([b, a, c]);
    await chooseOrder(page, centers[0]!, 'Send to back');
    expect(await entityOrder(page)).toEqual([a, b, c]);
  });

  test('a boundary no-op creates no undo step', async ({ page }) => {
    const origin = await openApp(page);
    const { centers, ids } = await drawThreeRectangles(page, origin);

    await chooseOrder(page, centers[2]!, 'Bring forward');
    expect(await entityOrder(page)).toEqual(ids);
    await page.keyboard.press('Control+z');
    expect(await entityOrder(page)).toEqual(ids.slice(0, 2));
  });
  test('a hatch-only selection disables draw-order actions', async ({
    page,
  }) => {
    const origin = await openApp(page);
    await drawAndSelectRectangle(page, origin, 40, 20);
    await page.keyboard.press('Control+b');
    await page.mouse.click(origin.x, origin.y);
    await page.mouse.click(origin.x + 300, origin.y + 200, {
      button: 'right',
    });

    for (const label of [
      'Bring to front',
      'Bring forward',
      'Send backward',
      'Send to back',
    ])
      await expect(
        page.getByRole('menuitem', { name: label, exact: true }),
      ).toBeDisabled();
  });
});

test.describe('operations on a selected rectangle', () => {
  async function operation(page: Page, origin: Point, item: string) {
    await drawAndSelectRectangle(page, origin, 40, 20);
    await page.locator('[data-group="transform"] .subpalette-arrow').click();
    await page.getByRole('menuitem', { name: item, exact: true }).click();
    return page.getByRole('dialog');
  }

  async function contextOperation(page: Page, origin: Point, item: string) {
    const corners = await drawAndSelectRectangle(page, origin, 40, 20);
    await page.mouse.click(origin.x, corners.bl.y, { button: 'right' });
    await page.getByRole('menuitem', { name: item }).click();
    return page.getByRole('dialog');
  }

  for (const item of [
    'Linear Duplicate',
    'Polar Duplicate',
    'Offset',
  ] as const) {
    test(`Edit menu opens ${item} only with a usable selection`, async ({
      page,
    }) => {
      const origin = await openApp(page);
      const edit = page.getByRole('button', { name: 'Edit', exact: true });
      await edit.click();
      const itemButton = page.getByRole('menuitem', {
        name: item,
        exact: true,
      });
      await expect(itemButton).toBeDisabled();
      await page.keyboard.press('Escape');

      await drawAndSelectRectangle(page, origin, 40, 20);
      await edit.click();
      await expect(itemButton).toBeEnabled();
      await itemButton.click();
      await expect(page.getByRole('dialog')).toBeVisible();
      await expect(edit).toHaveAttribute('aria-expanded', 'false');
    });
  }

  test('linear duplicate creates the copies as one undo step', async ({
    page,
  }) => {
    const origin = await openApp(page);
    const dialog = await operation(page, origin, 'Linear Duplicate');
    await dialog.getByLabel('Columns').fill('3');
    await dialog.getByLabel('Rows').fill('1');
    await dialog.getByLabel('Step X').fill('100');
    await dialog.getByRole('button', { name: 'Apply' }).click();

    const drawing = await savedDrawing(page);
    expect(types(drawing)).toEqual(['rectangle', 'rectangle', 'rectangle']);
    const xs = drawing.entities.map((entity) =>
      entity.type === 'rectangle' ? entity.origin.x : NaN,
    );
    expect(xs[1]! - xs[0]!).toBeCloseTo(100);
    expect(xs[2]! - xs[0]!).toBeCloseTo(200);

    await page.keyboard.press('Control+z');
    expect(types(await savedDrawing(page))).toEqual(['rectangle']);
  });

  test('linear duplicate over the copy cap is rejected and leaves the drawing untouched', async ({
    page,
  }) => {
    const origin = await openApp(page);
    const dialog = await operation(page, origin, 'Linear Duplicate');
    await dialog.getByLabel('Columns').fill('101');
    await dialog.getByLabel('Rows').fill('100');
    await dialog.getByLabel('Step X').fill('100');
    await dialog.getByRole('button', { name: 'Apply' }).click();
    await expect(page.locator('.dialog-error')).toHaveText(
      'Too many copies: duplicate creates at most 10000 copies per run.',
    );
    await page.keyboard.press('Escape');
    expect(types(await savedDrawing(page))).toEqual(['rectangle']);
  });

  test('polar duplicate proposes the selection centre', async ({ page }) => {
    const origin = await openApp(page);
    const dialog = await operation(
      page,
      { x: origin.x + 100, y: origin.y - 30 },
      'Polar Duplicate',
    );
    await expect(dialog.getByLabel('Center X')).toHaveValue('100');
    await expect(dialog.getByLabel('Center Y')).toHaveValue('30');
  });

  test('paste centres the clipboard in the viewport', async ({ page }) => {
    const origin = await openApp(page);
    await drawAndSelectRectangle(page, { x: origin.x + 100, y: origin.y });
    await page.keyboard.press('Control+c');
    await page.keyboard.press('Control+v');
    const drawing = await savedDrawing(page);
    expect(drawing.entities.map((entity) => entity.type)).toEqual([
      'rectangle',
      'rectangle',
    ]);
    expect(drawing.entities[1]).toMatchObject({
      origin: { x: -100, y: -50 },
      width: 200,
      height: 100,
    });
  });

  test('system clipboard survives reload and the Edit menu pastes it', async ({
    page,
    context,
  }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write'], {
      origin: 'http://127.0.0.1:4173',
    });
    const origin = await openApp(page);
    await drawAndSelectRectangle(page, origin);
    await page.getByRole('button', { name: 'Edit', exact: true }).click();
    await page.getByRole('menuitem', { name: /Copy/ }).click();
    await expect
      .poll(() => page.evaluate(() => navigator.clipboard.readText()))
      .toContain('snapcad-clipboard');

    page.on('dialog', (dialog) => void dialog.accept());
    await page.reload();
    await openApp(page);
    await page.getByRole('button', { name: 'Edit', exact: true }).click();
    await page.getByRole('menuitem', { name: /Paste/ }).click();
    await expect(
      page.locator('.statusbar').getByLabel('Width', { exact: true }),
    ).toHaveValue('200.00');

    const drawing = await savedDrawing(page);
    expect(drawing.entities).toHaveLength(1);
    expect(drawing.entities[0]).toMatchObject({
      type: 'rectangle',
      origin: { x: -100, y: -50 },
      width: 200,
      height: 100,
    });
  });

  test('a failed system write cannot replace a newer local copy on paste', async ({
    page,
    context,
  }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write'], {
      origin: 'http://127.0.0.1:4173',
    });
    const origin = await openApp(page);
    await drawAndSelectRectangle(page, origin);
    await page.keyboard.press('Control+c');
    await expect
      .poll(() => page.evaluate(() => navigator.clipboard.readText()))
      .toContain('snapcad-clipboard');

    await drawAndSelectRectangle(
      page,
      { x: origin.x + 300, y: origin.y },
      50,
      25,
    );
    await page.evaluate(() => {
      Object.defineProperty(navigator.clipboard, 'writeText', {
        configurable: true,
        value: () => Promise.reject(new Error('clipboard busy')),
      });
    });
    await page.keyboard.press('Control+c');
    await page.keyboard.press('Control+v');

    const drawing = await savedDrawing(page);
    expect(drawing.entities).toHaveLength(3);
    expect(drawing.entities[2]).toMatchObject({
      type: 'rectangle',
      width: 100,
      height: 50,
    });
  });

  test('paste does not block a pending write from re-enabling system reads', async ({
    page,
  }) => {
    const origin = await openApp(page);
    await page.evaluate(() => {
      const target = window as unknown as {
        clipboardText: string;
        finishClipboardWrite?: () => void;
      };
      target.clipboardText = '';
      Object.defineProperty(navigator.clipboard, 'writeText', {
        configurable: true,
        value: (text: string) =>
          new Promise<void>((resolve) => {
            target.finishClipboardWrite = () => {
              target.clipboardText = text;
              resolve();
            };
          }),
      });
      Object.defineProperty(navigator.clipboard, 'readText', {
        configurable: true,
        value: () => Promise.resolve(target.clipboardText),
      });
    });
    await drawAndSelectRectangle(page, origin);
    await page.keyboard.press('Control+c');
    await page.keyboard.press('Control+v');
    await page.evaluate(
      () =>
        new Promise<void>((resolve) => {
          const target = window as unknown as {
            finishClipboardWrite?: () => void;
          };
          target.finishClipboardWrite?.();
          requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
        }),
    );

    // Simulate another window putting a different valid clipboard on the OS.
    await page.evaluate(() => {
      const target = window as unknown as { clipboardText: string };
      const envelope = JSON.parse(target.clipboardText);
      envelope.entities[0].width = 100;
      envelope.entities[0].height = 50;
      target.clipboardText = JSON.stringify(envelope);
    });
    await page.keyboard.press('Control+v');
    await page.evaluate(
      () =>
        new Promise<void>((resolve) => {
          requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
        }),
    );

    const drawing = await savedDrawing(page);
    expect(drawing.entities).toHaveLength(3);
    expect(drawing.entities[2]).toMatchObject({
      type: 'rectangle',
      width: 100,
      height: 50,
    });
  });

  test('local clipboard paste converts after the document units change', async ({
    page,
  }) => {
    await page.addInitScript(() => {
      Object.defineProperty(navigator.clipboard, 'writeText', {
        configurable: true,
        value: () => Promise.reject(new Error('write denied')),
      });
      Object.defineProperty(navigator.clipboard, 'readText', {
        configurable: true,
        value: () => Promise.reject(new Error('read denied')),
      });
    });
    const origin = await openApp(page);
    await drawAndSelectRectangle(page, origin);
    await page.keyboard.press('Control+c');
    await fileMenu(page, 'Drawing...');
    await page.getByLabel('Units', { exact: true }).selectOption('inch');
    await page.keyboard.press('Escape');
    await page.keyboard.press('Control+v');
    await expect(page.locator('.statusbar')).toContainText(
      'pasted from SnapCAD',
    );

    const drawing = await savedDrawing(page);
    expect(drawing.units).toBe('inch');
    expect(drawing.entities).toHaveLength(2);
    for (const entity of drawing.entities) {
      if (entity.type !== 'rectangle') throw new Error('expected rectangle');
      expect(entity.width).toBeCloseTo(200 / 25.4);
      expect(entity.height).toBeCloseTo(100 / 25.4);
    }
  });

  test('a pending paste aborts when the document changes', async ({
    page,
    context,
  }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write'], {
      origin: 'http://127.0.0.1:4173',
    });
    const origin = await openApp(page);
    await drawAndSelectRectangle(page, origin);
    await page.keyboard.press('Control+c');
    await expect
      .poll(() => page.evaluate(() => navigator.clipboard.readText()))
      .toContain('snapcad-clipboard');
    const systemText = await page.evaluate(() =>
      navigator.clipboard.readText(),
    );
    await drawCircle(page, { x: origin.x + 200, y: origin.y }, 30);
    await page.evaluate((text) => {
      const target = window as unknown as {
        finishClipboardRead?: () => void;
      };
      Object.defineProperty(navigator.clipboard, 'readText', {
        configurable: true,
        value: () =>
          new Promise<string>((resolve) => {
            target.finishClipboardRead = () => resolve(text);
          }),
      });
    }, systemText);

    await page.keyboard.press('Control+v');
    await page.keyboard.press('Control+z');
    await page.evaluate(
      () =>
        new Promise<void>((resolve) => {
          const target = window as unknown as {
            finishClipboardRead?: () => void;
          };
          target.finishClipboardRead?.();
          requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
        }),
    );

    expect(types(await savedDrawing(page))).toEqual(['rectangle']);
  });

  test('Edit Objects prefills from the selection and applies the style', async ({
    page,
  }) => {
    const origin = await openApp(page);
    await drawAndSelectRectangle(page, origin);
    await page.keyboard.press('Control+i');
    const dialog = page.getByRole('dialog');
    // Prefilled from the layer style of the selected rectangle.
    await expect(dialog.getByLabel('Line Weight')).toHaveValue('1.2');
    await dialog.getByLabel('Line Weight').fill('0.5');
    await dialog.getByLabel('Line Style').selectOption('dashed');
    await dialog.getByRole('button', { name: 'Apply' }).click();
    // Apply keeps this dialog open for further changes.
    await expect(dialog).toBeVisible();
    await page.keyboard.press('Escape');

    const drawing = await savedDrawing(page);
    expect(drawing.entities[0]).toMatchObject({
      lineWidth: 0.5,
      lineStyle: 'dashed',
    });
  });

  test('Edit Objects edits line geometry with absolute coordinates', async ({
    page,
  }) => {
    const origin = await openApp(page);
    await page.keyboard.press('l');
    await page.mouse.click(origin.x - 100, origin.y);
    await page.mouse.click(origin.x + 100, origin.y);
    await page.keyboard.press('v');
    await page.mouse.click(origin.x, origin.y);
    const before = await savedDrawing(page);
    const line = before.entities.find((entity) => entity.type === 'line');
    if (!line || line.type !== 'line') throw new Error('expected line');
    const fmt = (value: number) => String(parseFloat(value.toFixed(6)));

    await page.keyboard.press('Control+i');
    const dialog = page.getByRole('dialog');
    // Prefilled with the absolute world coordinates (Graphite 10-24).
    await expect(dialog.getByLabel('Start X', { exact: true })).toHaveValue(
      fmt(line.start.x),
    );
    await expect(dialog.getByLabel('End Y', { exact: true })).toHaveValue(
      fmt(line.end.y),
    );
    await dialog
      .getByLabel('Start X', { exact: true })
      .fill(fmt(line.start.x + 25));
    await dialog
      .getByLabel('End X', { exact: true })
      .fill(fmt(line.end.x - 25));
    // Formulas work like in the HUD (Graphite 10-24 Tech Note).
    await dialog
      .getByLabel('Start Y', { exact: true })
      .fill(`${fmt(line.start.y)}+5`);
    await dialog.getByRole('button', { name: 'Apply' }).click();
    await page.keyboard.press('Escape');

    const after = await savedDrawing(page);
    const moved = after.entities.find((entity) => entity.type === 'line');
    if (!moved || moved.type !== 'line') throw new Error('expected line');
    expect(moved.start.x).toBeCloseTo(line.start.x + 25, 6);
    expect(moved.start.y).toBeCloseTo(line.start.y + 5, 6);
    expect(moved.end.x).toBeCloseTo(line.end.x - 25, 6);
    expect(moved.end.y).toBeCloseTo(line.end.y, 6);

    // The whole apply is one undo step.
    await page.keyboard.press('Control+z');
    const undone = await savedDrawing(page);
    const restored = undone.entities.find((entity) => entity.type === 'line');
    if (!restored || restored.type !== 'line') throw new Error('expected line');
    expect(restored.start).toEqual(line.start);
    expect(restored.end).toEqual(line.end);
  });

  test('Edit Objects edits circle geometry and rejects invalid input', async ({
    page,
  }) => {
    const origin = await openApp(page);
    await page.keyboard.press('c');
    await page.mouse.click(origin.x, origin.y);
    await page.mouse.click(origin.x + 60, origin.y);
    await page.keyboard.press('v');
    await page.mouse.click(origin.x + 60, origin.y);
    const before = await savedDrawing(page);
    const circle = before.entities.find((entity) => entity.type === 'circle');
    if (!circle || circle.type !== 'circle') throw new Error('expected circle');
    const fmt = (value: number) => String(parseFloat(value.toFixed(6)));

    await page.keyboard.press('Control+i');
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByLabel('Center X', { exact: true })).toHaveValue(
      fmt(circle.center.x),
    );
    const radius = dialog.getByLabel('Radius', { exact: true });
    await expect(radius).toHaveValue(fmt(circle.radius));
    await radius.fill(fmt(circle.radius * 2));
    await dialog
      .getByLabel('Center X', { exact: true })
      .fill(fmt(circle.center.x + 10));
    await dialog.getByRole('button', { name: 'Apply' }).click();
    await page.keyboard.press('Escape');

    const after = await savedDrawing(page);
    const moved = after.entities.find((entity) => entity.type === 'circle');
    if (!moved || moved.type !== 'circle') throw new Error('expected circle');
    expect(moved.radius).toBeCloseTo(circle.radius * 2, 6);
    expect(moved.center.x).toBeCloseTo(circle.center.x + 10, 6);

    // A non-positive radius rejects the apply without document changes.
    await page.keyboard.press('Control+i');
    await dialog.getByLabel('Radius', { exact: true }).fill('0');
    await dialog.getByRole('button', { name: 'Apply' }).click();
    await expect(dialog.locator('.dialog-error')).toHaveText(
      'Invalid input — check the expression and units.',
    );
    await page.keyboard.press('Escape');
    const rejected = await savedDrawing(page);
    const unchanged = rejected.entities.find(
      (entity) => entity.type === 'circle',
    );
    if (!unchanged || unchanged.type !== 'circle')
      throw new Error('expected circle');
    expect(unchanged.radius).toBeCloseTo(circle.radius * 2, 6);
  });

  test('Edit Objects edits arc angles in degrees and rejects coincident angles', async ({
    page,
  }) => {
    const origin = await openApp(page);
    // Upper semicircle, radius 100 around the world origin (3-point mode).
    await selectRailTool(page, 'arc', 'arc-threePoint');
    await page.mouse.click(origin.x + 100, origin.y);
    await page.mouse.click(origin.x, origin.y - 100);
    await page.mouse.click(origin.x - 100, origin.y);
    await page.keyboard.press('v');
    await page.mouse.click(origin.x, origin.y - 100); // select the arc at its top

    const before = await savedDrawing(page);
    const arcBefore = before.entities.find((entity) => entity.type === 'arc');
    if (!arcBefore || arcBefore.type !== 'arc') throw new Error('expected arc');
    const fmt = (value: number) => String(parseFloat(value.toFixed(6)));
    const deg = (radians: number) => fmt((radians * 180) / Math.PI);

    await page.keyboard.press('Control+i');
    const dialog = page.getByRole('dialog');
    // Prefilled in degrees (Graphite 10-24 absolute specifications).
    await expect(dialog.getByLabel('Start angle', { exact: true })).toHaveValue(
      deg(arcBefore.startAngle),
    );
    await expect(dialog.getByLabel('End angle', { exact: true })).toHaveValue(
      deg(arcBefore.endAngle),
    );
    await dialog.getByLabel('Start angle', { exact: true }).fill('90');
    await dialog.getByLabel('End angle', { exact: true }).fill('270');
    await dialog.getByRole('button', { name: 'Apply' }).click();
    await page.keyboard.press('Escape');

    const after = await savedDrawing(page);
    const moved = after.entities.find((entity) => entity.type === 'arc');
    if (!moved || moved.type !== 'arc') throw new Error('expected arc');
    expect(moved.startAngle).toBeCloseTo(Math.PI / 2, 6);
    expect(moved.endAngle).toBeCloseTo((3 * Math.PI) / 2, 6);

    // Coincident angles (zero sweep) reject the apply without changes.
    await page.keyboard.press('Control+i');
    await dialog.getByLabel('End angle', { exact: true }).fill('90');
    await dialog.getByRole('button', { name: 'Apply' }).click();
    await expect(dialog.locator('.dialog-error')).toHaveText(
      'Invalid input — check the expression and units.',
    );
    await page.keyboard.press('Escape');
    const rejected = await savedDrawing(page);
    const unchanged = rejected.entities.find((entity) => entity.type === 'arc');
    if (!unchanged || unchanged.type !== 'arc') throw new Error('expected arc');
    expect(unchanged.endAngle).toBeCloseTo((3 * Math.PI) / 2, 6);
  });

  test('Edit Objects edits ellipse radii and rotation', async ({ page }) => {
    const origin = await openApp(page);
    await selectRailTool(page, 'ellipse', 'ellipse-center2Point');
    await page.mouse.click(origin.x, origin.y);
    await page.mouse.click(origin.x + 80, origin.y - 40); // bounding corner
    await page.keyboard.press('v');
    await page.mouse.click(origin.x + 80, origin.y); // select at the outline

    const before = await savedDrawing(page);
    const ellipseBefore = before.entities.find(
      (entity) => entity.type === 'ellipse',
    );
    if (!ellipseBefore || ellipseBefore.type !== 'ellipse')
      throw new Error('expected ellipse');
    const fmt = (value: number) => String(parseFloat(value.toFixed(6)));

    await page.keyboard.press('Control+i');
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByLabel('Radius X', { exact: true })).toHaveValue(
      fmt(ellipseBefore.radiusX),
    );
    await expect(dialog.getByLabel('Radius Y', { exact: true })).toHaveValue(
      fmt(ellipseBefore.radiusY),
    );
    await dialog.getByLabel('Radius X', { exact: true }).fill('120');
    await dialog.getByLabel('Radius Y', { exact: true }).fill('40');
    await dialog.getByLabel('Rotation', { exact: true }).fill('30');
    await dialog.getByRole('button', { name: 'Apply' }).click();
    await page.keyboard.press('Escape');

    const after = await savedDrawing(page);
    const moved = after.entities.find((entity) => entity.type === 'ellipse');
    if (!moved || moved.type !== 'ellipse') throw new Error('expected ellipse');
    expect(moved.radiusX).toBeCloseTo(120, 6);
    expect(moved.radiusY).toBeCloseTo(40, 6);
    expect(moved.rotation).toBeCloseTo(Math.PI / 6, 6);
  });

  test('Edit Objects shows common geometry for multi-selections and applies to all', async ({
    page,
  }) => {
    const origin = await openApp(page);
    // Two concentric circles, radii 60 and 30.
    await page.keyboard.press('c');
    await page.mouse.click(origin.x, origin.y);
    await page.mouse.click(origin.x + 60, origin.y);
    await page.keyboard.press('c');
    await page.mouse.click(origin.x, origin.y);
    await page.mouse.click(origin.x + 30, origin.y);
    await page.keyboard.press('v');
    await page.mouse.click(origin.x + 60, origin.y); // select the outer circle
    await page.keyboard.down('Shift');
    await page.mouse.click(origin.x + 30, origin.y); // add the inner circle
    await page.keyboard.up('Shift');

    await page.keyboard.press('Control+i');
    const dialog = page.getByRole('dialog');
    // Guide 10-25: the common center shows, the differing radius stays blank.
    await expect(dialog.getByLabel('Center X', { exact: true })).toHaveValue(
      '0',
    );
    await expect(dialog.getByLabel('Radius', { exact: true })).toHaveValue('');
    await dialog.getByLabel('Center X', { exact: true }).fill('10');
    await dialog.getByRole('button', { name: 'Apply' }).click();
    await page.keyboard.press('Escape');

    let drawing = await savedDrawing(page);
    let circles = drawing.entities.filter((entity) => entity.type === 'circle');
    expect(circles).toHaveLength(2);
    for (const circle of circles) {
      if (circle.type !== 'circle') throw new Error('expected circle');
      expect(circle.center.x).toBeCloseTo(10, 6);
    }
    expect(
      circles
        .map((circle) => (circle.type === 'circle' ? circle.radius : 0))
        .sort((a, b) => a - b),
    ).toEqual([30, 60]);

    // The radius is still not common; filling it applies to both circles.
    await page.keyboard.press('Control+i');
    await expect(dialog.getByLabel('Radius', { exact: true })).toHaveValue('');
    await dialog.getByLabel('Radius', { exact: true }).fill('50');
    await dialog.getByRole('button', { name: 'Apply' }).click();
    await page.keyboard.press('Escape');

    drawing = await savedDrawing(page);
    circles = drawing.entities.filter((entity) => entity.type === 'circle');
    expect(circles).toHaveLength(2);
    for (const circle of circles) {
      if (circle.type !== 'circle') throw new Error('expected circle');
      expect(circle.radius).toBeCloseTo(50, 6);
      expect(circle.center.x).toBeCloseTo(10, 6);
    }
  });

  test('Edit Objects shows no geometry fields for mixed selections', async ({
    page,
  }) => {
    const origin = await openApp(page);
    await page.keyboard.press('l');
    await page.mouse.click(origin.x - 100, origin.y);
    await page.mouse.click(origin.x - 20, origin.y);
    await page.keyboard.press('c');
    await page.mouse.click(origin.x + 60, origin.y);
    await page.mouse.click(origin.x + 100, origin.y);
    await page.keyboard.press('v');
    await page.mouse.click(origin.x - 60, origin.y); // select the line
    await page.keyboard.down('Shift');
    await page.mouse.click(origin.x + 100, origin.y); // add the circle
    await page.keyboard.up('Shift');

    await page.keyboard.press('Control+i');
    const dialog = page.getByRole('dialog');
    await expect(
      dialog.getByLabel('Start X', { exact: true }),
    ).not.toBeVisible();
    await expect(
      dialog.getByLabel('Center X', { exact: true }),
    ).not.toBeVisible();
    await page.keyboard.press('Escape');
  });

  test('Edit Objects shows no geometry fields for a rectangle', async ({
    page,
  }) => {
    const origin = await openApp(page);
    await drawAndSelectRectangle(page, origin);
    await page.keyboard.press('Control+i');
    const dialog = page.getByRole('dialog');
    // Graphite 10-24: rectangle width/height are not editable in Edit Objects.
    await expect(
      dialog.getByLabel('Start X', { exact: true }),
    ).not.toBeVisible();
    await expect(
      dialog.getByLabel('Center X', { exact: true }),
    ).not.toBeVisible();
    await page.keyboard.press('Escape');
  });

  test('offset adds a parallel outline', async ({ page }) => {
    const origin = await openApp(page);
    const dialog = await operation(page, origin, 'Offset');
    await dialog.getByLabel('Offset distance').fill('10');
    await dialog.getByRole('button', { name: 'Apply' }).click();

    const drawing = await savedDrawing(page);
    expect(drawing.entities).toHaveLength(2);
  });

  test('Enter on Close closes an operation without applying', async ({
    page,
  }) => {
    const origin = await openApp(page);
    const dialog = await operation(page, origin, 'Offset');
    await dialog.getByLabel('Offset distance').fill('10');
    await dialog
      .getByRole('button', { name: 'Close', exact: true })
      .last()
      .focus();
    await page.keyboard.press('Enter');
    await expect(dialog).toBeHidden();
    expect((await savedDrawing(page)).entities).toHaveLength(1);
  });

  test('hatch fills the closed outline', async ({ page }) => {
    const origin = await openApp(page);
    const dialog = await contextOperation(page, origin, 'Hatch…');
    await dialog.getByRole('button', { name: 'Apply' }).click();

    const drawing = await savedDrawing(page);
    expect(drawing.hatches).toHaveLength(1);
    expect(drawing.hatches![0]).toMatchObject({ kind: 'pattern' });

    // Deleting the outline also removes its hatch.
    await page.keyboard.press('v');
    await page.mouse.click(origin.x, origin.y + 20);
    await page.keyboard.press('Delete');
    const deleted = await savedDrawing(page);
    expect(deleted.entities).toEqual([]);
    expect(deleted.hatches ?? []).toEqual([]);
  });

  test('hatch rejects invalid values without changing the document', async ({
    page,
  }) => {
    const origin = await openApp(page);
    const dialog = await contextOperation(page, origin, 'Hatch…');
    await dialog.getByLabel('Spacing').fill('0');
    await dialog.getByRole('button', { name: 'Apply' }).click();
    await expect(dialog).toBeVisible();
    await expect(dialog.locator('.dialog-error')).toHaveText(
      'Enter a positive spacing and a valid angle.',
    );
    await page.keyboard.press('Escape');
    expect((await savedDrawing(page)).hatches ?? []).toHaveLength(0);
  });

  test('hatch and fill commands are available from the context menu', async ({
    page,
  }) => {
    const origin = await openApp(page);
    await drawAndSelectRectangle(page, origin, 40, 20);

    // Right-click on the selected rectangle's edge opens the entity menu.
    await page.mouse.click(origin.x, origin.y + 20, { button: 'right' });
    await page.getByRole('menuitem', { name: /Fill/ }).click();
    await expect(page.locator('.status-message')).toHaveText(
      'Solid fill created or updated.',
    );
    expect((await savedDrawing(page)).hatches).toMatchObject([
      { kind: 'solid' },
    ]);

    await page.mouse.click(origin.x, origin.y + 20, { button: 'right' });
    await page.getByRole('menuitem', { name: /Hatch/ }).click();
    const dialog = page.getByRole('dialog', { name: 'Crosshatch' });
    await expect(dialog).toBeVisible();
    await dialog.getByRole('button', { name: 'Apply' }).click();
    await expect(page.locator('.status-message')).toHaveText(
      'Hatch created or updated.',
    );
    expect((await savedDrawing(page)).hatches).toMatchObject([
      { kind: 'solid' },
      { kind: 'pattern' },
    ]);
  });
});

test.describe('hatch selection and editing', () => {
  test('clicking the hatch area selects it and Delete removes only the hatch', async ({
    page,
  }) => {
    const origin = await openApp(page);
    await drawAndSelectRectangle(page, origin, 40, 20);
    await page.keyboard.press('Control+b');
    expect((await savedDrawing(page)).hatches).toHaveLength(1);

    // An interior click with the select tool hits the hatch, not the edges.
    await page.mouse.click(origin.x, origin.y);
    await page.keyboard.press('Delete');
    const afterDelete = await savedDrawing(page);
    expect(afterDelete.hatches ?? []).toEqual([]);
    expect(afterDelete.entities).toHaveLength(1);

    await page.keyboard.press('Control+z');
    expect((await savedDrawing(page)).hatches).toHaveLength(1);
  });

  test('cut and paste moves a hatch together with its boundary', async ({
    page,
  }) => {
    const origin = await openApp(page);
    await drawAndSelectRectangle(page, origin, 40, 20);
    await page.keyboard.press('Control+b');
    await page.keyboard.press('Control+a');
    await page.keyboard.press('Control+x');

    const afterCut = await savedDrawing(page);
    expect(afterCut.entities).toEqual([]);
    expect(afterCut.hatches ?? []).toEqual([]);

    await page.keyboard.press('Control+v');
    const afterPaste = await savedDrawing(page);
    expect(afterPaste.entities).toHaveLength(1);
    expect(afterPaste.hatches).toHaveLength(1);
    expect(afterPaste.hatches![0]!.boundaries).toEqual([
      afterPaste.entities[0]!.id,
    ]);

    await page.keyboard.press('Control+z');
    const afterUndo = await savedDrawing(page);
    expect(afterUndo.entities).toEqual([]);
    expect(afterUndo.hatches ?? []).toEqual([]);
  });

  test('cut rejects a hatch without its boundary in the selection', async ({
    page,
  }) => {
    const origin = await openApp(page);
    await drawAndSelectRectangle(page, origin, 40, 20);
    await page.keyboard.press('Control+b');
    await page.mouse.click(origin.x, origin.y);
    await page.keyboard.press('Control+x');

    await expect(page.locator('.status-message')).toHaveText(
      'Cut needs all referenced geometry in the selection; nothing was cut.',
    );
    const drawing = await savedDrawing(page);
    expect(drawing.entities).toHaveLength(1);
    expect(drawing.hatches).toHaveLength(1);
  });

  test('Hatch… on a selected hatch edits it instead of creating a new one', async ({
    page,
  }) => {
    const origin = await openApp(page);
    await drawAndSelectRectangle(page, origin, 40, 20);
    await page.keyboard.press('Control+h');
    const dialog = page.getByRole('dialog', { name: 'Crosshatch' });
    await dialog.getByRole('button', { name: 'Apply' }).click();
    expect((await savedDrawing(page)).hatches).toHaveLength(1);

    await page.mouse.click(origin.x, origin.y);
    await page.keyboard.press('Control+h');
    const editDialog = page.getByRole('dialog', { name: 'Crosshatch' });
    await expect(editDialog).toBeVisible();
    await editDialog.getByLabel('Spacing').fill('5');
    await editDialog.getByRole('button', { name: 'Apply' }).click();
    const drawing = await savedDrawing(page);
    expect(drawing.hatches).toHaveLength(1);
    expect(drawing.hatches![0]).toMatchObject({
      kind: 'pattern',
      spacing: 5,
    });
  });

  test('right-click on a hatch opens the hatch menu', async ({ page }) => {
    const origin = await openApp(page);
    await drawAndSelectRectangle(page, origin, 40, 20);
    await page.keyboard.press('Control+b');
    expect((await savedDrawing(page)).hatches).toHaveLength(1);

    // Right-click inside the hatched area opens the hatch menu.
    await page.mouse.click(origin.x, origin.y, { button: 'right' });
    const menu = page.getByRole('menu');
    await expect(menu.getByRole('menuitem', { name: /Hatch/ })).toBeVisible();
    await expect(menu.getByRole('menuitem', { name: /Fill/ })).toBeVisible();
    await expect(menu.getByRole('menuitem', { name: /Delete/ })).toBeVisible();

    // Hatch… opens the edit dialog for the selected hatch.
    await menu.getByRole('menuitem', { name: /Hatch/ }).click();
    await expect(
      page.getByRole('dialog', { name: 'Crosshatch' }),
    ).toBeVisible();
    await page.keyboard.press('Escape');

    // The Delete entry removes the hatch; the rectangle stays.
    await page.mouse.click(origin.x, origin.y, { button: 'right' });
    await page.getByRole('menuitem', { name: /Delete/ }).click();
    const drawing = await savedDrawing(page);
    expect(drawing.hatches ?? []).toEqual([]);
    expect(drawing.entities).toHaveLength(1);
  });

  test('applying the dialog unchanged keeps a solid fill solid', async ({
    page,
  }) => {
    const origin = await openApp(page);
    await drawAndSelectRectangle(page, origin, 40, 20);
    await page.keyboard.press('Control+b');
    await page.mouse.click(origin.x, origin.y);
    await page.keyboard.press('Control+h');
    const dialog = page.getByRole('dialog', { name: 'Crosshatch' });
    await dialog.getByRole('button', { name: 'Apply' }).click();
    expect((await savedDrawing(page)).hatches).toMatchObject([
      { kind: 'solid' },
    ]);

    // Picking a different pattern converts it to a crosshatch.
    await page.mouse.click(origin.x, origin.y);
    await page.keyboard.press('Control+h');
    const editDialog = page.getByRole('dialog', { name: 'Crosshatch' });
    await editDialog.getByLabel('Pattern').selectOption('cross-45');
    await editDialog.getByRole('button', { name: 'Apply' }).click();
    expect((await savedDrawing(page)).hatches).toMatchObject([
      { kind: 'pattern', pattern: 'cross-45' },
    ]);
  });

  test('Select All includes hatches', async ({ page }) => {
    const origin = await openApp(page);
    await drawAndSelectRectangle(page, origin, 40, 20);
    await page.keyboard.press('Control+b');
    expect((await savedDrawing(page)).hatches).toHaveLength(1);

    // Clear the selection on empty canvas, then select everything.
    await page.mouse.click(origin.x + 200, origin.y + 200);
    await page.keyboard.press('Control+a');
    await page.keyboard.press('Delete');
    const drawing = await savedDrawing(page);
    expect(drawing.entities).toEqual([]);
    expect(drawing.hatches ?? []).toEqual([]);
  });

  test('layer sidebar moves a selected hatch to another layer', async ({
    page,
  }) => {
    const origin = await openApp(page);
    await drawAndSelectRectangle(page, origin, 40, 20);
    await page.keyboard.press('Control+b');
    await page.mouse.click(origin.x, origin.y);

    const toggle = page.getByRole('button', { name: 'Toggle layer sidebar' });
    await toggle.click();
    const sidebar = page.getByRole('complementary', { name: 'Layers' });
    await sidebar.getByRole('button', { name: 'New Layer' }).click();
    const withLayer = await savedDrawing(page);
    const target = withLayer.layers.at(-1)!;

    await sidebar.getByLabel('Move to layer…').selectOption(target.id);
    const drawing = await savedDrawing(page);
    expect(drawing.hatches![0]!.layerId).toBe(target.id);
  });
});

test.describe('split and extend tools', () => {
  async function drawLine(page: Page, start: Point, end: Point) {
    await page.keyboard.press('l');
    await page.mouse.click(start.x, start.y);
    await page.mouse.click(end.x, end.y);
  }

  test('split divides a line at a snapped intersection and undoes as one step', async ({
    page,
  }) => {
    const origin = await openApp(page);
    await drawLine(
      page,
      { x: origin.x - 100, y: origin.y },
      { x: origin.x + 100, y: origin.y },
    );
    await drawLine(
      page,
      { x: origin.x, y: origin.y - 100 },
      { x: origin.x, y: origin.y + 100 },
    );

    await selectRailTool(page, 'trim', 'split');
    await page.mouse.click(origin.x, origin.y);
    const drawing = await savedDrawing(page);
    expect(drawing.entities).toHaveLength(3);
    const lines = drawing.entities.flatMap((entity) =>
      entity.type === 'line' ? [entity] : [],
    );
    const atOrigin = lines.filter(
      (line) =>
        (Math.abs(line.start.x) < 1e-6 && Math.abs(line.start.y) < 1e-6) ||
        (Math.abs(line.end.x) < 1e-6 && Math.abs(line.end.y) < 1e-6),
    );
    expect(atOrigin).toHaveLength(2);

    await page.keyboard.press('Control+z');
    expect((await savedDrawing(page)).entities).toHaveLength(2);
  });

  test('extend moves an open line end to the nearest boundary', async ({
    page,
  }) => {
    const origin = await openApp(page);
    await drawLine(
      page,
      { x: origin.x - 100, y: origin.y },
      { x: origin.x, y: origin.y },
    );
    await drawLine(
      page,
      { x: origin.x + 50, y: origin.y - 50 },
      { x: origin.x + 50, y: origin.y + 50 },
    );

    await selectRailTool(page, 'trim', 'extend');
    await page.mouse.click(origin.x, origin.y);
    const drawing = await savedDrawing(page);
    const target = drawing.entities.find(
      (entity) => entity.type === 'line' && entity.start.y === entity.end.y,
    );
    if (!target || target.type !== 'line') throw new Error('expected a line');
    expect(target.start.x).toBeCloseTo(-100);
    expect(target.end.x).toBeCloseTo(50);

    await page.keyboard.press('Control+z');
    const undone = await savedDrawing(page);
    const restored = undone.entities.find(
      (entity) => entity.type === 'line' && entity.start.y === entity.end.y,
    );
    if (!restored || restored.type !== 'line')
      throw new Error('expected a line');
    expect(restored.end.x).toBeCloseTo(0);
  });

  test('extend supports a modified click to a theoretical intersection', async ({
    page,
  }) => {
    const origin = await openApp(page);
    await drawLine(
      page,
      { x: origin.x - 100, y: origin.y },
      { x: origin.x, y: origin.y },
    );
    await drawLine(
      page,
      { x: origin.x + 50, y: origin.y + 20 },
      { x: origin.x + 50, y: origin.y + 30 },
    );
    const before = await savedDrawing(page);
    const horizontal = (drawing: SnapCadDocument) => {
      const line = drawing.entities.find(
        (entity) => entity.type === 'line' && entity.start.y === entity.end.y,
      );
      if (!line || line.type !== 'line') throw new Error('expected a line');
      return line;
    };

    await selectRailTool(page, 'trim', 'extend');
    await page.mouse.click(origin.x - 25, origin.y);
    await expect(page.locator('.help-line')).toContainText(
      'Theoretical intersection',
    );
    await page.mouse.click(origin.x + 50, origin.y + 25);
    await expect(page.locator('.status-message')).toHaveText(
      'Ctrl/Alt+click a different line to extend to its theoretical intersection.',
    );
    expect((await savedDrawing(page)).entities).toEqual(before.entities);

    await page.keyboard.down('Control');
    await page.mouse.click(origin.x + 50, origin.y + 25);
    await page.keyboard.up('Control');
    const extended = await savedDrawing(page);
    expect(horizontal(extended).start.x).toBeCloseTo(-100);
    expect(horizontal(extended).end.x).toBeCloseTo(50);
    expect(extended.entities[1]).toEqual(before.entities[1]);

    await page.keyboard.press('Control+z');
    expect(horizontal(await savedDrawing(page)).end.x).toBeCloseTo(0);
    await page.keyboard.press('Control+y');
    expect(horizontal(await savedDrawing(page)).end.x).toBeCloseTo(50);
  });

  test('Esc clears a theoretical Extend target without changing the drawing', async ({
    page,
  }) => {
    const origin = await openApp(page);
    await drawLine(
      page,
      { x: origin.x - 100, y: origin.y },
      { x: origin.x, y: origin.y },
    );
    const before = await savedDrawing(page);
    await selectRailTool(page, 'trim', 'extend');
    await page.mouse.click(origin.x - 25, origin.y);
    await expect(page.locator('.help-line')).toContainText(
      'Theoretical intersection',
    );

    await page.keyboard.press('Escape');
    await expect(page.locator('.help-line')).toContainText(
      'open end or target line',
    );
    expect((await savedDrawing(page)).entities).toEqual(before.entities);
  });

  test('corner trim shortens or extends picked ends and Ctrl only suppresses shortening', async ({
    page,
  }) => {
    const origin = await openApp(page);
    await drawLine(page, origin, { x: origin.x + 100, y: origin.y });
    await drawLine(
      page,
      { x: origin.x + 50, y: origin.y - 20 },
      { x: origin.x + 50, y: origin.y - 30 },
    );
    const horizontal = async () => {
      const drawing = await savedDrawing(page);
      const line = drawing.entities.find(
        (entity) =>
          entity.type === 'line' &&
          Math.abs(entity.start.y - entity.end.y) < 1e-6,
      );
      if (!line || line.type !== 'line') throw new Error('expected horizontal');
      return line;
    };
    const vertical = async () => {
      const drawing = await savedDrawing(page);
      const line = drawing.entities.find(
        (entity) =>
          entity.type === 'line' &&
          Math.abs(entity.start.x - entity.end.x) < 1e-6,
      );
      if (!line || line.type !== 'line') throw new Error('expected vertical');
      return line;
    };

    await selectRailTool(page, 'trim', 'cornerTrim');
    await page.mouse.click(origin.x + 100, origin.y);
    await page.keyboard.down('Control');
    await page.mouse.click(origin.x + 50, origin.y - 20);
    await page.keyboard.up('Control');
    expect((await horizontal()).end.x).toBeCloseTo(100);
    let verticalStart = (await vertical()).start;
    expect(verticalStart.x).toBeCloseTo(50);
    expect(verticalStart.y).toBeCloseTo(0);

    await page.keyboard.press('Control+z');
    expect((await horizontal()).end.x).toBeCloseTo(100);
    verticalStart = (await vertical()).start;
    expect(verticalStart.x).toBeCloseTo(50);
    expect(verticalStart.y).toBeCloseTo(20);

    await page.mouse.click(origin.x + 100, origin.y);
    await page.mouse.click(origin.x + 50, origin.y - 20);
    expect((await horizontal()).end.x).toBeCloseTo(50);
    verticalStart = (await vertical()).start;
    expect(verticalStart.x).toBeCloseTo(50);
    expect(verticalStart.y).toBeCloseTo(0);
  });

  test('corner trim Shift click creates a corner in one step', async ({
    page,
  }) => {
    const origin = await openApp(page);
    await drawLine(page, { x: origin.x - 100, y: origin.y }, origin);
    await drawLine(
      page,
      { x: origin.x + 10, y: origin.y - 10 },
      { x: origin.x + 10, y: origin.y - 20 },
    );

    await selectRailTool(page, 'trim', 'cornerTrim');
    await page.keyboard.down('Shift');
    await page.mouse.click(origin.x + 5, origin.y - 5);
    await page.keyboard.up('Shift');

    const drawing = await savedDrawing(page);
    const horizontal = drawing.entities.find(
      (entity) =>
        entity.type === 'line' &&
        Math.abs(entity.start.y - entity.end.y) < 1e-6,
    );
    const vertical = drawing.entities.find(
      (entity) =>
        entity.type === 'line' &&
        Math.abs(entity.start.x - entity.end.x) < 1e-6,
    );
    if (!horizontal || horizontal.type !== 'line') {
      throw new Error('expected horizontal');
    }
    if (!vertical || vertical.type !== 'line') {
      throw new Error('expected vertical');
    }
    expect(horizontal.end.x).toBeCloseTo(10);
    expect(horizontal.end.y).toBeCloseTo(0);
    expect(vertical.start.x).toBeCloseTo(10);
    expect(vertical.start.y).toBeCloseTo(0);
  });

  test('split keeps dimensions attached to the correct fragments', async ({
    page,
  }) => {
    const origin = await openApp(page);
    await drawLine(
      page,
      { x: origin.x - 100, y: origin.y },
      { x: origin.x + 100, y: origin.y },
    );
    await drawLine(
      page,
      { x: origin.x, y: origin.y - 100 },
      { x: origin.x, y: origin.y + 100 },
    );
    const dimensionTool = async (presses: number) => {
      await page.keyboard.press('v');
      for (let index = 0; index < presses; index++)
        await page.keyboard.press('d');
    };

    await dimensionTool(2);
    await page.mouse.click(origin.x - 100, origin.y);
    await page.mouse.click(origin.x + 100, origin.y);
    await page.mouse.click(origin.x, origin.y + 40);
    await dimensionTool(5);
    await page.mouse.click(origin.x + 50, origin.y);
    await page.mouse.click(origin.x, origin.y - 50);
    await page.mouse.click(origin.x + 50, origin.y - 50);

    await selectRailTool(page, 'trim', 'split');
    await page.mouse.click(origin.x + 50, origin.y);
    const drawing = await savedDrawing(page);
    expect(drawing.entities).toHaveLength(3);
    expect(drawing.dimensions).toHaveLength(2);
    const linear = drawing.dimensions.find(
      (dimension) => dimension.type === 'dimension_linear',
    );
    const angular = drawing.dimensions.find(
      (dimension) => dimension.type === 'dimension_angular',
    );
    if (!linear || linear.type !== 'dimension_linear')
      throw new Error('expected a linear dimension');
    if (!angular || angular.type !== 'dimension_angular')
      throw new Error('expected an angular dimension');
    const entityIds = new Set(drawing.entities.map((entity) => entity.id));
    expect(linear.anchor1.entityId).not.toBe('');
    expect(linear.anchor2.entityId).not.toBe('');
    expect(entityIds.has(linear.anchor1.entityId)).toBe(true);
    expect(entityIds.has(linear.anchor2.entityId)).toBe(true);
    expect(linear.anchor1.entityId).not.toBe(linear.anchor2.entityId);
    expect(entityIds.has(angular.line1EntityId)).toBe(true);
    expect(angular.line1EntityId).toBe(linear.anchor1.entityId);
    expect(entityIds.has(angular.line2EntityId)).toBe(true);
  });

  test('extend uses a visible locked layer as a reference', async ({
    page,
  }) => {
    const origin = await openApp(page);
    const initial = await savedDrawing(page);
    const geometry = initial.layers[0]!;
    const toggle = page.getByRole('button', { name: 'Toggle layer sidebar' });
    const sidebar = page.getByRole('complementary', { name: 'Layers' });

    await toggle.click();
    await sidebar.getByRole('button', { name: 'New Layer' }).click();
    const withReference = await savedDrawing(page);
    const reference = withReference.layers.at(-1)!;
    await toggle.click();
    await drawLine(
      page,
      { x: origin.x + 50, y: origin.y - 50 },
      { x: origin.x + 50, y: origin.y + 50 },
    );

    await toggle.click();
    await sidebar
      .getByRole('button', { name: geometry.name, exact: true })
      .click();
    await toggle.click();
    await drawLine(
      page,
      { x: origin.x - 50, y: origin.y },
      { x: origin.x, y: origin.y },
    );

    await toggle.click();
    await sidebar
      .getByRole('button', { name: `Locked: ${reference.name}`, exact: true })
      .click();
    await toggle.click();
    await selectRailTool(page, 'trim', 'extend');
    await page.mouse.click(origin.x, origin.y);

    const drawing = await savedDrawing(page);
    const target = drawing.entities.find(
      (entity) => entity.type === 'line' && entity.start.y === entity.end.y,
    );
    if (!target || target.type !== 'line') throw new Error('expected a line');
    expect(target.end.x).toBeCloseTo(50);
    expect(
      drawing.layers.find((layer) => layer.id === reference.id),
    ).toMatchObject({ visible: true, locked: true });

    await page.keyboard.press('Control+z');
    await page.mouse.click(origin.x - 20, origin.y);
    await expect(page.locator('.help-line')).toContainText(
      'Theoretical intersection',
    );
    await page.keyboard.down('Control');
    await page.mouse.click(origin.x + 50, origin.y);
    await page.keyboard.up('Control');
    await expect(page.locator('.help-line')).toContainText(
      'open end or target line',
    );
    const theoretical = await savedDrawing(page);
    const extended = theoretical.entities.find(
      (entity) => entity.type === 'line' && entity.start.y === entity.end.y,
    );
    if (!extended || extended.type !== 'line')
      throw new Error('expected a line');
    expect(extended.end.x).toBeCloseTo(50);
    expect(
      theoretical.layers.find((layer) => layer.id === reference.id),
    ).toMatchObject({ visible: true, locked: true });
  });

  test('unsupported split and extend clicks explain the failure', async ({
    page,
  }) => {
    const origin = await openApp(page);
    await drawAndSelectRectangle(page, origin, 40, 20);
    const edge = { x: origin.x, y: origin.y + 20 };

    await selectRailTool(page, 'trim', 'split');
    await page.mouse.click(edge.x, edge.y);
    await expect(page.locator('.status-message')).toHaveText(
      'Split needs an interior point on an open line, polyline, or arc.',
    );

    await selectRailTool(page, 'trim', 'extend');
    await page.mouse.click(edge.x, edge.y);
    await expect(page.locator('.status-message')).toHaveText(
      'Extend needs an open end and a visible boundary in its path.',
    );
    expect((await savedDrawing(page)).entities).toHaveLength(1);
  });
});

test('layer actions are saved with the drawing', async ({ page }) => {
  const origin = await openApp(page);
  const before = await savedDrawing(page);
  const sidebar = page.getByRole('complementary', { name: 'Layers' });
  if (!(await sidebar.isVisible()))
    await page.getByRole('button', { name: 'Toggle layer sidebar' }).click();

  await sidebar.getByRole('button', { name: 'New Layer' }).click();
  const added = await savedDrawing(page);
  expect(added.layers).toHaveLength(before.layers.length + 1);
  const layer = added.layers.at(-1)!;
  // The new layer becomes the active layer and receives new geometry.
  expect(added.activeLayerId).toBe(layer.id);
  await drawCircle(page, origin, 30);
  expect((await savedDrawing(page)).entities[0]!.layerId).toBe(layer.id);

  // A click on the canvas closes the panel.
  await expect(sidebar).toBeHidden();
  await page.getByRole('button', { name: 'Toggle layer sidebar' }).click();
  await sidebar
    .getByRole('button', { name: `Visible: ${layer.name}`, exact: true })
    .click();
  await sidebar
    .getByRole('button', { name: `Locked: ${layer.name}`, exact: true })
    .click();
  const toggled = await savedDrawing(page);
  expect(toggled.layers.at(-1)).toMatchObject({
    visible: false,
    locked: true,
  });

  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+z');
  expect((await savedDrawing(page)).layers.at(-1)).toMatchObject({
    visible: true,
    locked: false,
  });
});

test('Ctrl shortcuts run their commands', async ({ page }) => {
  const origin = await openApp(page);
  await drawAndSelectRectangle(page, origin);

  // Ctrl+B fills the selected outline, Ctrl+H opens the hatch dialog.
  await page.keyboard.press('Control+b');
  expect((await savedDrawing(page)).hatches).toMatchObject([{ kind: 'solid' }]);
  await page.keyboard.press('Control+h');
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+z');
  // Undo clears the selection; select the rectangle again.
  await page.mouse.click(origin.x, origin.y + 50);

  // Ctrl+X cuts, Ctrl+V pastes back.
  await page.keyboard.press('Control+x');
  expect((await savedDrawing(page)).entities).toEqual([]);
  await page.keyboard.press('Control+v');
  expect(types(await savedDrawing(page))).toEqual(['rectangle']);

  // Ctrl+G groups, Ctrl+Shift+G ungroups.
  await drawCircle(page, { x: origin.x + 200, y: origin.y }, 30);
  await page.keyboard.press('Control+a');
  await page.keyboard.press('Control+g');
  const grouped = await savedDrawing(page);
  expect(grouped.entities.every((entity) => entity.groupId)).toBe(true);
  await page.keyboard.press('Control+Shift+g');
  const ungrouped = await savedDrawing(page);
  expect(ungrouped.entities.some((entity) => entity.groupId)).toBe(false);

  // Ctrl+K adds construction lines through the cursor.
  await page.mouse.move(origin.x - 150, origin.y - 80);
  const before = (await savedDrawing(page)).entities.length;
  await page.keyboard.press('Control+k');
  expect((await savedDrawing(page)).entities.length).toBeGreaterThan(before);

  // Ctrl+F zooms to the drawing, Ctrl+L toggles the layer sidebar.
  const zoom = page.locator('.zoom-scale');
  await expect(zoom).toHaveValue('100%');
  await page.keyboard.press('Control+f');
  await expect(zoom).not.toHaveValue('100%');
  const sidebar = page.getByRole('complementary', { name: 'Layers' });
  const wasOpen = await sidebar.isVisible();
  await page.keyboard.press('Control+l');
  await expect(sidebar).toBeVisible({ visible: !wasOpen });

  // Ctrl+O asks for a file, Ctrl+N starts a new drawing after confirming.
  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    page.keyboard.press('Control+o'),
  ]);
  expect(chooser).toBeTruthy();
  page.on('dialog', (dialog) => void dialog.accept());
  await page.keyboard.press('Control+n');
  expect((await savedDrawing(page)).entities).toEqual([]);
});

test.describe('clicks that finish a tool step', () => {
  async function drawLine(page: Page, from: Point, to: Point) {
    await page.keyboard.press('l');
    await page.mouse.click(from.x, from.y);
    await page.mouse.click(to.x, to.y);
    await page.keyboard.press('Escape');
  }
  async function dimensionTool(page: Page, presses: number) {
    await page.keyboard.press('v');
    for (let index = 0; index < presses; index++)
      await page.keyboard.press('d');
  }

  test('trim removes the clicked part of a line', async ({ page }) => {
    const origin = await openApp(page);
    await drawLine(
      page,
      { x: origin.x - 200, y: origin.y },
      { x: origin.x + 200, y: origin.y },
    );
    await drawLine(
      page,
      { x: origin.x, y: origin.y - 100 },
      { x: origin.x, y: origin.y + 100 },
    );
    await page.keyboard.press('t');
    await page.mouse.click(origin.x - 100, origin.y);

    const drawing = await savedDrawing(page);
    const horizontal = drawing.entities.filter(
      (entity) => entity.type === 'line' && entity.start.y === entity.end.y,
    );
    expect(horizontal).toHaveLength(1);
    const [line] = horizontal;
    if (line?.type !== 'line') throw new Error('expected a line');
    expect(Math.min(line.start.x, line.end.x)).toBeCloseTo(0);
    expect(Math.max(line.start.x, line.end.x)).toBeCloseTo(200);
  });

  test('the radial tool dimensions a picked circle', async ({ page }) => {
    const origin = await openApp(page);
    await drawCircle(page, origin, 50);
    await dimensionTool(page, 4);
    await page.mouse.click(origin.x + 50, origin.y);
    await page.mouse.click(origin.x + 100, origin.y - 60);

    const drawing = await savedDrawing(page);
    expect(drawing.dimensions).toMatchObject([
      { type: 'dimension_radial', targetEntityId: drawing.entities[0]!.id },
    ]);
  });

  test('copy and paste keeps a radial dimension attached to its copied circle', async ({
    page,
  }) => {
    const origin = await openApp(page);
    await drawCircle(page, origin, 50);
    await dimensionTool(page, 4);
    await page.mouse.click(origin.x + 50, origin.y);
    await page.mouse.click(origin.x + 100, origin.y - 60);
    await page.keyboard.press('v');

    await page.mouse.move(origin.x - 100, origin.y - 100);
    await page.mouse.down();
    await page.mouse.move(origin.x + 180, origin.y + 100, { steps: 4 });
    await page.mouse.up();
    await page.keyboard.press('Control+c');
    await page.keyboard.press('Control+v');

    const drawing = await savedDrawing(page);
    expect(drawing.entities).toHaveLength(2);
    expect(drawing.dimensions).toHaveLength(2);
    const pasted = drawing.dimensions[1]!;
    if (pasted.type !== 'dimension_radial') throw new Error('wrong type');
    expect(pasted.targetEntityId).toBe(drawing.entities[1]!.id);
    expect(pasted.targetEntityId).not.toBe(drawing.entities[0]!.id);

    await page.keyboard.press('Control+z');
    const undone = await savedDrawing(page);
    expect(undone.entities).toHaveLength(1);
    expect(undone.dimensions).toHaveLength(1);
  });

  test('the angular tool dimensions two picked lines', async ({ page }) => {
    const origin = await openApp(page);
    await drawLine(page, origin, { x: origin.x + 150, y: origin.y });
    await drawLine(page, origin, { x: origin.x, y: origin.y - 150 });
    await dimensionTool(page, 5);
    await page.mouse.click(origin.x + 100, origin.y);
    await page.mouse.click(origin.x, origin.y - 100);
    await page.mouse.click(origin.x + 50, origin.y - 50);

    const drawing = await savedDrawing(page);
    expect(drawing.dimensions).toMatchObject([
      {
        type: 'dimension_angular',
        line1EntityId: drawing.entities[0]!.id,
        line2EntityId: drawing.entities[1]!.id,
      },
    ]);
  });

  test('the guided tool offers goals and places the chosen dimension', async ({
    page,
  }) => {
    const origin = await openApp(page);
    await drawCircle(page, origin, 50);
    await dimensionTool(page, 1);
    await page.mouse.click(origin.x + 50, origin.y);
    await page.getByRole('menuitem', { name: 'Dimension diameter' }).click();
    await page.mouse.click(origin.x + 100, origin.y - 60);

    const drawing = await savedDrawing(page);
    expect(drawing.dimensions).toMatchObject([
      { type: 'dimension_radial', mode: 'diameter' },
    ]);
  });

  test('a marquee selects geometry and dimensions inside it', async ({
    page,
  }) => {
    const origin = await openApp(page);
    const rect = await drawAndSelectRectangle(page, origin);
    await page.keyboard.press('Escape');
    await dimensionTool(page, 2);
    await page.mouse.click(rect.bl.x, rect.bl.y);
    await page.mouse.click(rect.br.x, rect.br.y);
    await page.mouse.click(origin.x, rect.bl.y + 40);
    await page.keyboard.press('v');

    // Drag from top left to bottom right around everything, then delete.
    await page.mouse.move(rect.tl.x - 30, rect.tl.y - 30);
    await page.mouse.down();
    await page.mouse.move(origin.x, origin.y, { steps: 4 });
    await page.mouse.move(rect.br.x + 30, rect.br.y + 80, { steps: 4 });
    await page.mouse.up();
    await page.keyboard.press('Delete');

    const drawing = await savedDrawing(page);
    expect(drawing.entities).toEqual([]);
    expect(drawing.dimensions).toEqual([]);
  });
});

test.describe('gestures that start on pointer down', () => {
  test('a double-click ends the polyline chain', async ({ page }) => {
    const origin = await openApp(page);
    await page.keyboard.press('p');
    await page.mouse.click(origin.x - 100, origin.y);
    await page.mouse.click(origin.x, origin.y - 100);
    await page.mouse.dblclick(origin.x + 100, origin.y);
    // The next clicks start a new chain instead of extending the first one;
    // Esc removes that new chain's only segment.
    await page.mouse.click(origin.x + 100, origin.y + 100);
    await page.mouse.click(origin.x + 200, origin.y + 100);
    await page.keyboard.press('Escape');

    const drawing = await savedDrawing(page);
    const [first] = drawing.entities;
    if (first?.type !== 'polyline') throw new Error('expected a polyline');
    const expected = [
      { x: -100, y: 0 },
      { x: 0, y: 100 },
      { x: 100, y: 0 },
    ];
    expect(first.vertices).toHaveLength(expected.length);
    first.vertices.forEach((vertex, index) => {
      expect(vertex.x).toBeCloseTo(expected[index]!.x);
      expect(vertex.y).toBeCloseTo(expected[index]!.y);
    });
    expect(drawing.entities).toHaveLength(1);
  });

  test('a rail icon click on the running tool keeps the chain going', async ({
    page,
  }) => {
    const origin = await openApp(page);
    await page.keyboard.press('p');
    await page.mouse.click(origin.x - 100, origin.y);
    await page.mouse.click(origin.x, origin.y - 100);
    // Mid-chain click on the displayed tool icon must not reset the operation.
    await page.locator('[data-group="line"] .group-tool').click();
    await page.mouse.dblclick(origin.x + 100, origin.y);
    const drawing = await savedDrawing(page);
    expect(drawing.entities).toHaveLength(1);
    const [first] = drawing.entities;
    if (first?.type !== 'polyline') throw new Error('expected a polyline');
    expect(first.vertices).toHaveLength(3);
  });

  test('dragging marquee-selected points stretches the geometry', async ({
    page,
  }) => {
    const origin = await openApp(page);
    await page.keyboard.press('l');
    await page.mouse.click(origin.x - 100, origin.y);
    await page.mouse.click(origin.x + 100, origin.y);
    await page.keyboard.press('Escape');
    await page.keyboard.press('v');
    // A marquee around the right endpoint only.
    await page.mouse.move(origin.x + 80, origin.y - 20);
    await page.mouse.down();
    await page.mouse.move(origin.x + 100, origin.y, { steps: 4 });
    await page.mouse.move(origin.x + 120, origin.y + 20, { steps: 4 });
    await page.mouse.up();
    // Drag that point 50 px up.
    await page.mouse.move(origin.x + 100, origin.y);
    await page.mouse.down();
    await page.mouse.move(origin.x + 100, origin.y - 25, { steps: 4 });
    await page.mouse.move(origin.x + 100, origin.y - 50, { steps: 4 });
    await page.mouse.up();

    const drawing = await savedDrawing(page);
    expect(drawing.entities[0]).toMatchObject({
      type: 'line',
      start: { x: -100, y: 0 },
      end: { x: 100, y: 50 },
    });
  });

  test('a line dragged from a circle edge becomes tangent', async ({
    page,
  }) => {
    const origin = await openApp(page);
    await drawCircle(page, origin, 50);
    await page.keyboard.press('l');
    // Start on the circle away from its quadrant points (at 30 degrees).
    await page.mouse.move(origin.x + 43.3, origin.y - 25);
    await page.mouse.down();
    await page.mouse.move(origin.x + 20, origin.y - 80, { steps: 4 });
    await page.mouse.move(origin.x - 20, origin.y - 160, { steps: 4 });
    await page.mouse.up();
    await page.keyboard.press('Escape');

    const drawing = await savedDrawing(page);
    const line = drawing.entities.find((entity) => entity.type === 'line');
    if (line?.type !== 'line') throw new Error('expected a line');
    // The line touches the circle: its distance from the centre is the radius.
    const dx = line.end.x - line.start.x,
      dy = line.end.y - line.start.y;
    const distance =
      Math.abs(line.start.x * dy - line.start.y * dx) / Math.hypot(dx, dy);
    expect(distance).toBeCloseTo(50, 0);
  });
});

test('dialogs are named by their title and close via button or backdrop', async ({
  page,
}) => {
  const origin = await openApp(page);
  await drawAndSelectRectangle(page, origin);

  await page.keyboard.press('Control+h');
  const hatch = page.getByRole('dialog', { name: 'Crosshatch' });
  await expect(hatch).toBeVisible();
  // The footer close button and the × in the title row both close it.
  await hatch
    .getByRole('button', { name: 'Close', exact: true })
    .last()
    .click();
  await expect(hatch).toBeHidden();
  await page.keyboard.press('Control+h');
  await hatch
    .getByRole('button', { name: 'Close', exact: true })
    .first()
    .click();
  await expect(hatch).toBeHidden();

  // Options closes on a click outside the dialog box.
  await page.getByRole('button', { name: 'File', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Options...' }).click();
  const options = page.getByRole('dialog', { name: 'Options' });
  await expect(options).toBeVisible();
  await page.mouse.click(5, 5);
  await expect(options).toBeHidden();
});

test('a dimension stays where its moved and then deleted line was', async ({
  page,
}) => {
  const origin = await openApp(page);
  await page.keyboard.press('l');
  await page.mouse.click(origin.x - 100, origin.y);
  await page.mouse.click(origin.x + 100, origin.y);
  await page.keyboard.press('Escape');
  // Linear dimension of the line, placed below it.
  await page.keyboard.press('v');
  await page.keyboard.press('d');
  await page.keyboard.press('d');
  await page.mouse.click(origin.x - 100, origin.y);
  await page.mouse.click(origin.x + 100, origin.y);
  await page.mouse.click(origin.x, origin.y + 40);
  await page.keyboard.press('v');
  // Select the line and nudge it 100 units up, then delete it.
  await page.mouse.click(origin.x - 50, origin.y);
  for (let step = 0; step < 50; step++)
    await page.keyboard.press('Control+ArrowUp');
  await page.keyboard.press('Delete');

  const drawing = await savedDrawing(page);
  expect(drawing.entities).toEqual([]);
  expect(drawing.dimensions[0]).toMatchObject({
    anchor1: { entityId: '', fallbackPoint: { x: -100, y: 100 } },
    anchor2: { entityId: '', fallbackPoint: { x: 100, y: 100 } },
  });
});

test('deleting the construction layer removes its lines', async ({ page }) => {
  const origin = await openApp(page);
  await page.mouse.move(origin.x + 50, origin.y + 50);
  await page.keyboard.press('Control+k');
  expect((await savedDrawing(page)).entities.length).toBeGreaterThan(0);

  const sidebar = page.getByRole('complementary', { name: 'Layers' });
  if (!(await sidebar.isVisible()))
    await page.getByRole('button', { name: 'Toggle layer sidebar' }).click();
  await sidebar
    .getByRole('button', {
      name: 'Delete Layer: Permanent construction lines',
    })
    .click({ force: true });

  const drawing = await savedDrawing(page);
  expect(drawing.entities).toEqual([]);
  expect(drawing.layers.map((layer) => layer.name)).not.toContain(
    'Permanent construction lines',
  );
});

test('a status bar field turns red only after Enter rejects it', async ({
  page,
}) => {
  const origin = await openApp(page);
  await drawAndSelectRectangle(page, origin);
  const width = page.locator('.statusbar').getByLabel('Width', { exact: true });

  // Half-typed input stays neutral.
  await page.keyboard.type('8*');
  await expect(width).toHaveAttribute('aria-invalid', 'false');
  await page.keyboard.press('Enter');
  await expect(width).toHaveAttribute('aria-invalid', 'true');
  // Typing on clears the mark; "8*5" applies.
  await page.keyboard.type('5');
  await expect(width).toHaveAttribute('aria-invalid', 'false');
  await page.keyboard.press('Enter');
  await expect(width).toHaveValue('40.00');
});
