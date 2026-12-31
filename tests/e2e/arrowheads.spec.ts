import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import type { ScattoCadDocument } from '../../src/core/storage/DocumentSchema';
import { openApp, selectRailTool, type Point } from './helpers';

test.beforeEach(async ({ page }) => {
  // Without the File System Access API, saving falls back to a download.
  await page.addInitScript(() => {
    delete (window as { showSaveFilePicker?: unknown }).showSaveFilePicker;
    delete (window as { showOpenFilePicker?: unknown }).showOpenFilePicker;
  });
});

async function savedDrawing(page: Page): Promise<ScattoCadDocument> {
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.keyboard.press('Control+s'),
  ]);
  return JSON.parse(readFileSync((await download.path())!, 'utf8'));
}

/** Whether the persistent scene canvas has any drawn pixel around `at`. */
async function sceneInk(page: Page, at: Point, halfSpan = 2): Promise<boolean> {
  return page.locator('canvas.scene').evaluate(
    (canvas: HTMLCanvasElement, { at, halfSpan }) => {
      const box = canvas.getBoundingClientRect();
      const ratio = canvas.width / box.width;
      const context = canvas.getContext('2d')!;
      const data = context.getImageData(
        Math.round((at.x - box.left - halfSpan) * ratio),
        Math.round((at.y - box.top - halfSpan) * ratio),
        Math.round(2 * halfSpan * ratio),
        Math.round(2 * halfSpan * ratio),
      ).data;
      for (let index = 3; index < data.length; index += 4)
        if (data[index]! > 0) return true;
      return false;
    },
    { at, halfSpan },
  );
}

/** Horizontal line left of the origin, clear of the origin marker. */
async function drawLine(
  page: Page,
  origin: Point,
  offsetX: number,
  y: number,
): Promise<{ start: Point; end: Point }> {
  const start = { x: origin.x + offsetX, y: origin.y + y };
  const end = { x: origin.x + offsetX + 100, y: origin.y + y };
  await page.keyboard.press('l');
  await page.mouse.click(start.x, start.y);
  await page.mouse.click(end.x, end.y);
  await page.keyboard.press('v');
  return { start, end };
}

test('line arrowheads are set in Edit Objects, rendered, saved and undone in one step', async ({
  page,
}) => {
  const origin = await openApp(page);
  const { start, end } = await drawLine(page, origin, -200, 50);
  // Select the line by clicking its midpoint.
  await page.mouse.click((start.x + end.x) / 2, start.y);

  // No arrowhead ink above the line near its end before editing.
  const probe = { x: end.x - 20, y: end.y - 4 };
  expect(await sceneInk(page, probe)).toBe(false);

  await page.keyboard.press('Control+i');
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Arrow at end').check();
  await dialog.getByLabel('Arrowhead width').fill('20');
  await dialog.getByRole('button', { name: 'Apply' }).click();
  await page.keyboard.press('Escape');

  const drawing = await savedDrawing(page);
  const line = drawing.entities[0]!;
  if (line.type !== 'line') throw new Error('expected line');
  expect(line.arrowEnd).toBe(true);
  expect(line.arrowStart).toBeUndefined();
  expect(line.arrowWidth).toBe(20);

  // The filled triangle now covers the probe point above the line.
  expect(await sceneInk(page, probe)).toBe(true);

  // Re-applying unchanged values creates no history entry: a single undo
  // removes the arrowheads again.
  await page.keyboard.press('Control+i');
  await page.getByRole('dialog').getByRole('button', { name: 'Apply' }).click();
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+z');
  const undone = await savedDrawing(page);
  expect(undone.entities[0]).not.toHaveProperty('arrowEnd');
  expect(undone.entities[0]).not.toHaveProperty('arrowWidth');
});

test('arc arrowheads are stored and mixed selections are rejected atomically', async ({
  page,
}) => {
  const origin = await openApp(page);
  // Semicircle arc with radius 100 around the world origin (screen center).
  await selectRailTool(page, 'arc', 'arc-threePoint');
  await page.mouse.click(origin.x + 100, origin.y);
  await page.mouse.click(origin.x, origin.y - 100);
  await page.mouse.click(origin.x - 100, origin.y);
  await page.keyboard.press('v');
  // Select the arc at its top point.
  await page.mouse.click(origin.x, origin.y - 100);

  await page.keyboard.press('Control+i');
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Arrow at start').check();
  await dialog.getByLabel('Arrow at end').check();
  await dialog.getByLabel('Arrowhead width').fill('10');
  await dialog.getByRole('button', { name: 'Apply' }).click();
  await page.keyboard.press('Escape');

  const drawing = await savedDrawing(page);
  const arc = drawing.entities.find((entity) => entity.type === 'arc');
  expect(arc).toMatchObject({
    arrowStart: true,
    arrowEnd: true,
    arrowWidth: 10,
  });

  // A circle next to the arc: mixed selections reject arrowhead edits atomically.
  await page.keyboard.press('c');
  await page.mouse.click(origin.x + 200, origin.y + 100);
  await page.mouse.click(origin.x + 260, origin.y + 100);
  await page.keyboard.press('v');
  await page.mouse.click(origin.x, origin.y - 100);
  await page.keyboard.down('Shift');
  await page.mouse.click(origin.x + 260, origin.y + 100);
  await page.keyboard.up('Shift');

  await page.keyboard.press('Control+i');
  const mixed = page.getByRole('dialog');
  await mixed.getByLabel('Arrowhead width').fill('99');
  await mixed.getByRole('button', { name: 'Apply' }).click();
  await expect(page.locator('.status-message')).toHaveText(
    'Arrowheads support only lines and arcs; nothing was changed.',
  );
  await page.keyboard.press('Escape');

  const rejected = await savedDrawing(page);
  expect(
    rejected.entities.find((entity) => entity.type === 'arc'),
  ).toMatchObject({ arrowWidth: 10 });
  expect(
    rejected.entities.find((entity) => entity.type === 'circle'),
  ).not.toHaveProperty('arrowStart');
});

test('locked entities reject arrowhead edits atomically', async ({ page }) => {
  const origin = await openApp(page);
  const first = await drawLine(page, origin, -200, -100);
  // Lock the first line through its context menu.
  await page.mouse.click((first.start.x + first.end.x) / 2, first.start.y, {
    button: 'right',
  });
  await page.getByRole('menuitem', { name: 'Lock', exact: true }).click();
  const second = await drawLine(page, origin, -200, 100);

  // Select both lines.
  await page.mouse.click((first.start.x + first.end.x) / 2, first.start.y);
  await page.keyboard.down('Shift');
  await page.mouse.click((second.start.x + second.end.x) / 2, second.start.y);
  await page.keyboard.up('Shift');

  await page.keyboard.press('Control+i');
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Arrow at end').check();
  await dialog.getByRole('button', { name: 'Apply' }).click();
  await expect(page.locator('.status-message')).toHaveText(
    'Locked objects cannot be changed; unlock them first.',
  );
  await page.keyboard.press('Escape');

  const drawing = await savedDrawing(page);
  expect(drawing.entities).toHaveLength(2);
  for (const entity of drawing.entities) {
    expect(entity).not.toHaveProperty('arrowEnd');
    expect(entity).not.toHaveProperty('arrowWidth');
  }
});
