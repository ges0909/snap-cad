import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import type { SnapCadDocument } from '../../src/core/storage/DocumentSchema';
import { openApp } from './helpers';

// Smart wall merge/trim through the real UI (mouse input, saved .snap file).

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

async function selectSmartWall(page: Page) {
  await page.locator('[data-group="line"] .subpalette-arrow').click();
  await page.locator('[data-tool="smartWall"]').click();
}

const xs = (drawing: SnapCadDocument) =>
  drawing.entities.flatMap((e) =>
    e.type === 'polyline' ? e.vertices.map((v) => v.x) : [],
  );

test('chained collinear walls merge into one entity', async ({ page }) => {
  const origin = await openApp(page);
  await selectSmartWall(page);
  // Three clicks on exactly the same screen row: world y is identical.
  await page.mouse.click(origin.x - 150, origin.y);
  await page.mouse.click(origin.x, origin.y);
  await page.mouse.click(origin.x + 150, origin.y);
  await page.keyboard.press('Escape');

  const drawing = await savedDrawing(page);
  expect(drawing.entities).toHaveLength(1);
  expect(Math.min(...xs(drawing))).toBeCloseTo(-150);
  expect(Math.max(...xs(drawing))).toBeCloseTo(150);
});

test('chained L-corner trims flush without splitting off a sliver', async ({
  page,
}) => {
  const origin = await openApp(page);
  await selectSmartWall(page);
  // Horizontal wall, then the chain continues up at its right end.
  await page.mouse.click(origin.x - 60, origin.y + 60);
  await page.mouse.click(origin.x + 100, origin.y + 60);
  await page.mouse.click(origin.x + 100, origin.y - 60);
  await page.keyboard.press('Escape');

  const drawing = await savedDrawing(page);
  // Horizontal wall stays whole, vertical wall butts flush at its edge:
  // two entities, no sliver piece at the corner.
  expect(drawing.entities).toHaveLength(2);
  expect(Math.min(...xs(drawing))).toBeCloseTo(-60);
  expect(Math.max(...xs(drawing))).toBeCloseTo(100);
});

test('hand-drawn walls within the pixel tolerance merge', async ({ page }) => {
  const origin = await openApp(page);
  // Turn object snapping off so the clicks land where the mouse puts them.
  const snapToggle = page.getByRole('button', { name: /snap/i }).first();
  if ((await snapToggle.getAttribute('aria-pressed')) === 'true')
    await snapToggle.click();
  await selectSmartWall(page);
  await page.mouse.click(origin.x - 150, origin.y);
  await page.mouse.click(origin.x, origin.y);
  await page.keyboard.press('Escape');
  // Second wall starts at the same point but drifts one pixel off the row.
  await page.mouse.click(origin.x, origin.y);
  await page.mouse.click(origin.x + 150, origin.y + 1);
  await page.keyboard.press('Escape');

  const drawing = await savedDrawing(page);
  expect(drawing.entities).toHaveLength(1);
  expect(Math.min(...xs(drawing))).toBeCloseTo(-150);
  expect(Math.max(...xs(drawing))).toBeGreaterThan(149);
});
