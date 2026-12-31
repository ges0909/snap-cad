import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import type { ScattoCadDocument } from '../../src/core/storage/DocumentSchema';
import { resolveDimension } from '../../src/core/entities/dimensions';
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

/** Draws a circle with radius 50 around the origin and returns to select. */
async function drawCircle(page: Page, origin: Point): Promise<void> {
  await page.keyboard.press('c');
  await page.mouse.click(origin.x, origin.y);
  await page.mouse.click(origin.x + 50, origin.y);
  await page.keyboard.press('v');
}

const radialDimensions = (drawing: ScattoCadDocument) =>
  drawing.dimensions.filter(
    (dimension) => dimension.type === 'dimension_radial',
  );

test('the modes HUD switches between arrow-out and arrow-in placement', async ({
  page,
}) => {
  const origin = await openApp(page);
  await drawCircle(page, origin);

  await selectRailTool(page, 'dimension', 'dimensionRadial');
  // Default is arrow out: pick the circle, then place the leader.
  await page.mouse.click(origin.x + 50, origin.y);
  await page.mouse.click(origin.x + 80, origin.y);

  // Arrow in via the modes HUD, then a second dimension.
  await page.getByRole('button', { name: 'Arrow in', exact: true }).click();
  await page.mouse.click(origin.x + 50, origin.y);
  await page.mouse.click(origin.x + 80, origin.y);

  const drawing = await savedDrawing(page);
  const dimensions = radialDimensions(drawing);
  expect(dimensions).toHaveLength(2);
  const out = dimensions[0]!;
  const inside = dimensions[1]!;
  expect(out).not.toHaveProperty('arrowInside');
  expect(inside).toMatchObject({ arrowInside: true, mode: 'radius' });

  // Arrow out keeps the leader reaching outside; arrow in keeps leader and
  // text inside the circle (radius 50 around the origin).
  const outGeometry = resolveDimension(out, drawing);
  expect(outGeometry.segments).toHaveLength(2);
  const inGeometry = resolveDimension(inside, drawing);
  expect(inGeometry.segments).toEqual([
    [
      { x: 0, y: 0 },
      { x: 50, y: 0 },
    ],
  ]);
  expect(inGeometry.textPosition).toEqual({ x: 25, y: 0 });

  // Back to arrow out for the next dimension.
  await page.getByRole('button', { name: 'Arrow out', exact: true }).click();
  await page.mouse.click(origin.x + 50, origin.y);
  await page.mouse.click(origin.x + 80, origin.y);
  const final = radialDimensions(await savedDrawing(page));
  expect(final).toHaveLength(3);
  expect(final[2]).not.toHaveProperty('arrowInside');
});
