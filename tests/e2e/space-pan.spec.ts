import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import type { ScattoCadDocument } from '../../src/core/storage/DocumentSchema';
import { helpLine, openApp, type Point } from './helpers';

test.beforeEach(async ({ page }) => {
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

/** World coordinates the status bar shows for a hovered screen point. */
async function coordinateAt(
  page: Page,
  at: Point,
): Promise<{ x: number; y: number }> {
  await page.mouse.move(at.x, at.y);
  const texts = await page
    .locator('.status-right .coordinate')
    .allTextContents();
  const value = (text: string) => Number(text.replace(/[^-\d.]/g, ''));
  return { x: value(texts[0]!), y: value(texts[1]!) };
}

async function spaceDrag(
  page: Page,
  from: Point,
  dx: number,
  dy: number,
): Promise<void> {
  await page.keyboard.down('Space');
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + dx, from.y + dy, { steps: 5 });
  await page.mouse.up();
  await page.keyboard.up('Space');
}

test('space+drag pans the view and leaves the document untouched', async ({
  page,
}) => {
  const origin = await openApp(page);
  await page.keyboard.press('l');
  await page.mouse.click(origin.x - 100, origin.y);
  await page.mouse.click(origin.x + 100, origin.y);
  // The select tool shows the status-bar coordinates instead of HUD fields.
  await page.keyboard.press('v');
  const before = await savedDrawing(page);
  expect(before.entities).toHaveLength(1);

  const probe = { x: origin.x + 40, y: origin.y + 30 };
  const worldBefore = await coordinateAt(page, probe);

  await page.keyboard.down('Space');
  await expect(page.locator('canvas.scene')).toHaveClass(/cursor-pan/);
  await expect(helpLine(page)).toContainText('pan view');
  await page.mouse.move(probe.x, probe.y);
  await page.mouse.down();
  await page.mouse.move(probe.x + 120, probe.y + 80, { steps: 5 });
  await page.mouse.up();
  await page.keyboard.up('Space');
  await expect(page.locator('canvas.scene')).not.toHaveClass(/cursor-pan/);

  // The same screen point now shows different world coordinates.
  const worldAfter = await coordinateAt(page, probe);
  expect(worldAfter.x).not.toBeCloseTo(worldBefore.x, 5);
  expect(worldAfter.y).not.toBeCloseTo(worldBefore.y, 5);

  const after = await savedDrawing(page);
  expect(after.entities).toEqual(before.entities);
  expect(after.dimensions).toEqual(before.dimensions);
});

test('space+drag during a line operation places no points and no history', async ({
  page,
}) => {
  const origin = await openApp(page);
  await page.keyboard.press('l');
  await page.mouse.click(origin.x - 100, origin.y - 50);

  await spaceDrag(page, { x: origin.x, y: origin.y }, 150, 90);

  await page.mouse.click(origin.x + 100, origin.y + 50);
  const drawing = await savedDrawing(page);
  expect(drawing.entities).toHaveLength(1);
  expect(drawing.entities[0]!.type).toBe('line');

  // One undo removes the line: the pan itself created no history entry.
  await page.keyboard.press('Control+z');
  const undone = await savedDrawing(page);
  expect(undone.entities).toHaveLength(0);
});
