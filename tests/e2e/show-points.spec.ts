import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import type { ScattoCadDocument } from '../../src/core/storage/DocumentSchema';
import {
  drawAndSelectRectangle,
  openApp,
  overlayInk,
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

const showPointsButton = (page: Page) =>
  page.getByRole('button', { name: 'Show points', exact: true });

/** Two selected rectangles; returns their bottom-left corners. */
async function twoSelectedRectangles(page: Page, origin: Point) {
  const first = await drawAndSelectRectangle(page, origin);
  const secondOrigin = { x: origin.x + 300, y: origin.y };
  await drawAndSelectRectangle(page, secondOrigin, 50, 25);
  await page.keyboard.press('Control+a');
  // Park the cursor away from the corners so no snap markers pollute probes.
  await page.mouse.move(origin.x, origin.y - 250);
  return { first, secondOrigin };
}

test('Show points displays control points of all selected entities', async ({
  page,
}) => {
  const origin = await openApp(page);
  const { first, secondOrigin } = await twoSelectedRectangles(page, origin);

  // Multi-selection without the toggle shows no point markers.
  expect(await overlayInk(page, first.bl)).toBe(false);
  expect(
    await overlayInk(page, { x: secondOrigin.x - 50, y: secondOrigin.y + 25 }),
  ).toBe(false);

  await showPointsButton(page).click();
  await expect(showPointsButton(page)).toHaveAttribute('aria-pressed', 'true');
  expect(await overlayInk(page, first.bl)).toBe(true);
  expect(
    await overlayInk(page, { x: secondOrigin.x - 50, y: secondOrigin.y + 25 }),
  ).toBe(true);

  await showPointsButton(page).click();
  expect(await overlayInk(page, first.bl)).toBe(false);
});

test('dragging a displayed point moves only that point', async ({ page }) => {
  const origin = await openApp(page);
  const { first } = await twoSelectedRectangles(page, origin);
  await showPointsButton(page).click();
  const before = await savedDrawing(page);

  // Drag the bottom-left corner of the first rectangle 30 px to the right.
  await page.mouse.move(first.bl.x, first.bl.y);
  await page.mouse.down();
  await page.mouse.move(first.bl.x + 30, first.bl.y, { steps: 6 });
  await page.mouse.up();

  const after = await savedDrawing(page);
  expect(after.entities[1]).toEqual(before.entities[1]);
  expect(after.entities[0]).not.toEqual(before.entities[0]);

  // One undo restores the pre-drag geometry.
  await page.keyboard.press('Control+z');
  const undone = await savedDrawing(page);
  expect(undone.entities).toEqual(before.entities);
});
