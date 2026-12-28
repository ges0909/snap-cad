import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import type { SnapCadDocument } from '../../src/core/storage/DocumentSchema';
import { openApp, type Point } from './helpers';

test.beforeEach(async ({ page }) => {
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
