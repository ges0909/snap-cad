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

const onlyCenterLine = (drawing: ScattoCadDocument) => {
  const dimension = drawing.dimensions[0];
  if (!dimension || dimension.type !== 'dimension_centerLine')
    throw new Error('expected center line dimension');
  return dimension;
};

test('center line dimension picks a circle and commits with the default overlap', async ({
  page,
}) => {
  const origin = await openApp(page);
  await drawCircle(page, origin);

  await selectRailTool(page, 'dimension', 'dimensionCenterLine');
  // First click picks the circle body.
  await page.mouse.click(origin.x + 50, origin.y);
  // The HUD offers the overlap field once the target is picked.
  await expect(page.getByLabel('Overlap', { exact: true })).toBeVisible();
  // Second click commits the dimension.
  await page.mouse.click(origin.x + 200, origin.y + 200);

  const drawing = await savedDrawing(page);
  expect(drawing.dimensions).toHaveLength(1);
  const dimension = onlyCenterLine(drawing);
  const circle = drawing.entities.find((entity) => entity.type === 'circle');
  expect(dimension.targetEntityId).toBe(circle!.id);
  expect(dimension.overlap).toBeCloseTo(3, 6);
  expect(dimension.lineStyle).toBe('center');
  expect(dimension).not.toHaveProperty('threadSymbol');

  // The resolved geometry is a cross through the center, reaching the
  // overlap past the outline, and it carries no measurement text.
  const geometry = resolveDimension(dimension, drawing);
  expect(geometry.text).toBe('');
  expect(geometry.segments).toHaveLength(2);
  for (const [start, end] of geometry.segments) {
    expect(Math.hypot(start.x - 0, start.y - 0)).toBeCloseTo(53, 6);
    expect(Math.hypot(end.x - 0, end.y - 0)).toBeCloseTo(53, 6);
  }
});

test('Ctrl+click on a circle adds the thread symbol', async ({ page }) => {
  const origin = await openApp(page);
  await drawCircle(page, origin);

  await selectRailTool(page, 'dimension', 'dimensionCenterLine');
  await page.keyboard.down('Control');
  await page.mouse.click(origin.x + 50, origin.y);
  await page.keyboard.up('Control');
  await page.mouse.click(origin.x + 200, origin.y + 200);

  const drawing = await savedDrawing(page);
  const dimension = onlyCenterLine(drawing);
  expect(dimension.threadSymbol).toBe(true);
  // The resolved geometry carries the 270 degree arc at 75% of the radius.
  const geometry = resolveDimension(dimension, drawing);
  expect(geometry.arc?.radius).toBeCloseTo(37.5, 6);
  expect(geometry.arc?.startAngle).toBe(0);
  expect(geometry.arc?.endAngle).toBeCloseTo((3 * Math.PI) / 2, 6);
});

test('the HUD overlap field overrides the default and Escape resets the pick', async ({
  page,
}) => {
  const origin = await openApp(page);
  await drawCircle(page, origin);

  await selectRailTool(page, 'dimension', 'dimensionCenterLine');
  await page.mouse.click(origin.x + 50, origin.y);
  const overlap = page.getByLabel('Overlap', { exact: true });
  await overlap.fill('10');
  await overlap.press('Enter');

  const drawing = await savedDrawing(page);
  expect(drawing.dimensions).toHaveLength(1);
  expect(onlyCenterLine(drawing).overlap).toBeCloseTo(10, 6);

  // Escape after a fresh pick clears the target without creating anything.
  await page.mouse.click(origin.x + 50, origin.y);
  await page.keyboard.press('Escape');
  await page.mouse.click(origin.x + 200, origin.y + 200);
  expect((await savedDrawing(page)).dimensions).toHaveLength(1);

  // Undo removes the dimension as one step.
  await page.keyboard.press('Control+z');
  expect((await savedDrawing(page)).dimensions).toHaveLength(0);
});

test('deleting the target circle prunes the center line dimension', async ({
  page,
}) => {
  const origin = await openApp(page);
  await drawCircle(page, origin);

  await selectRailTool(page, 'dimension', 'dimensionCenterLine');
  await page.mouse.click(origin.x + 50, origin.y);
  await page.mouse.click(origin.x + 200, origin.y + 200);
  expect((await savedDrawing(page)).dimensions).toHaveLength(1);

  // Select the circle on its outline and delete it.
  await page.keyboard.press('v');
  await page.mouse.click(origin.x + 50, origin.y);
  await page.keyboard.press('Delete');
  const drawing = await savedDrawing(page);
  expect(drawing.entities).toHaveLength(0);
  expect(drawing.dimensions).toHaveLength(0);
});
