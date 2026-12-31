import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import type { ScattoCadDocument } from '../../src/core/storage/DocumentSchema';
import {
  drawAndSelectRectangle,
  openApp,
  selectRailTool,
  type Point,
} from './helpers';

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

/** Draws a square from four independent lines and returns the corners. */
async function drawLineSquare(
  page: Page,
  origin: Point,
  half = 50,
): Promise<{ bl: Point; br: Point; tr: Point; tl: Point }> {
  const bl = { x: origin.x - half, y: origin.y + half };
  const br = { x: origin.x + half, y: origin.y + half };
  const tr = { x: origin.x + half, y: origin.y - half };
  const tl = { x: origin.x - half, y: origin.y - half };
  await page.keyboard.press('l');
  for (const [from, to] of [
    [bl, br],
    [br, tr],
    [tr, tl],
    [tl, bl],
  ] as const) {
    await page.mouse.click(from.x, from.y);
    await page.mouse.click(to.x, to.y);
  }
  await page.keyboard.press('v');
  return { bl, br, tr, tl };
}

test('four lines forming a closed loop bound a hatch', async ({ page }) => {
  const origin = await openApp(page);
  const { bl } = await drawLineSquare(page, origin);
  await page.keyboard.press('Control+a');
  await page.keyboard.press('Control+b');

  const drawing = await savedDrawing(page);
  expect(drawing.entities).toHaveLength(4);
  expect(drawing.hatches).toHaveLength(1);
  expect(drawing.hatches![0]!.boundaries).toHaveLength(4);

  // Clicking the area selects the hatch; Delete removes only the hatch.
  await page.mouse.click(origin.x, origin.y);
  await page.keyboard.press('Delete');
  const afterDelete = await savedDrawing(page);
  expect(afterDelete.hatches ?? []).toEqual([]);
  expect(afterDelete.entities).toHaveLength(4);

  // A new hatch is pruned when one boundary line is deleted.
  await page.keyboard.press('Control+a');
  await page.keyboard.press('Control+b');
  expect((await savedDrawing(page)).hatches).toHaveLength(1);
  await page.mouse.click(bl.x + 25, bl.y);
  await page.keyboard.press('Delete');
  const pruned = await savedDrawing(page);
  expect(pruned.entities).toHaveLength(3);
  expect(pruned.hatches ?? []).toEqual([]);
});

test('an open line chain is rejected with a localized message', async ({
  page,
}) => {
  const origin = await openApp(page);
  await page.keyboard.press('l');
  // Three sides of a square: the loop stays open.
  await page.mouse.click(origin.x - 50, origin.y + 50);
  await page.mouse.click(origin.x + 50, origin.y + 50);
  await page.mouse.click(origin.x + 50, origin.y - 50);
  await page.mouse.click(origin.x - 50, origin.y - 50);
  await page.keyboard.press('v');
  await page.keyboard.press('Control+a');
  await page.keyboard.press('Control+b');

  await expect(page.locator('.status-message')).toHaveText(
    'Select entities forming a closed loop first.',
  );
  expect((await savedDrawing(page)).hatches ?? []).toEqual([]);
});

async function drag(page: Page, from: Point, to: Point): Promise<void> {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 5 });
  await page.mouse.up();
}

test('Select by Line selects hatches by area and by boundary crossing', async ({
  page,
}) => {
  const origin = await openApp(page);
  await drawAndSelectRectangle(page, origin);
  await page.keyboard.press('Control+b');
  expect((await savedDrawing(page)).hatches).toHaveLength(1);
  // Deselect everything.
  await page.mouse.click(origin.x - 300, origin.y - 200);

  // A segment fully inside the rectangle touches no entity outline, only the
  // hatch area: exactly the hatch is selected.
  await selectRailTool(page, 'select', 'selectLine');
  await drag(
    page,
    { x: origin.x - 40, y: origin.y },
    { x: origin.x + 40, y: origin.y },
  );
  await page.keyboard.press('Delete');
  const afterInside = await savedDrawing(page);
  expect(afterInside.hatches ?? []).toEqual([]);
  expect(afterInside.entities).toHaveLength(1);

  // Recreate the hatch; a segment crossing the rectangle edge selects both
  // rectangle and hatch. Copy/paste proves it: the paste contains a hatch
  // only when the hatch was part of the selection.
  await page.keyboard.press('Control+a');
  await page.keyboard.press('Control+b');
  expect((await savedDrawing(page)).hatches).toHaveLength(1);
  await page.mouse.click(origin.x - 300, origin.y - 200);
  await selectRailTool(page, 'select', 'selectLine');
  await drag(
    page,
    { x: origin.x, y: origin.y - 150 },
    { x: origin.x, y: origin.y + 150 },
  );
  await page.keyboard.press('Control+c');
  await page.keyboard.press('Control+v');
  const afterCrossing = await savedDrawing(page);
  expect(afterCrossing.entities).toHaveLength(2);
  expect(afterCrossing.hatches).toHaveLength(2);
});

test('an ellipse bounds a hatch', async ({ page }) => {
  const origin = await openApp(page);
  // Ellipse via the tool rail subpalette (no hotkey): center, then corner.
  await page.locator('[data-group="ellipse"] .subpalette-arrow').click();
  await page.locator('[data-tool="ellipse-center2Point"]').click();
  await page.mouse.click(origin.x, origin.y);
  await page.mouse.click(origin.x + 80, origin.y + 50);
  await page.keyboard.press('v');
  // Select the ellipse on its rightmost point.
  await page.mouse.click(origin.x + 80, origin.y);
  await page.keyboard.press('Control+b');

  const drawing = await savedDrawing(page);
  expect(drawing.entities).toHaveLength(1);
  expect(drawing.hatches).toHaveLength(1);
  expect(drawing.hatches![0]!.boundaries).toEqual([drawing.entities[0]!.id]);

  // Clicking the area away from the center/quadrant grips selects the hatch;
  // Delete removes only the hatch.
  await page.mouse.click(origin.x + 40, origin.y + 20);
  await page.keyboard.press('Delete');
  const afterDelete = await savedDrawing(page);
  expect(afterDelete.hatches ?? []).toEqual([]);
  expect(afterDelete.entities).toHaveLength(1);
});
