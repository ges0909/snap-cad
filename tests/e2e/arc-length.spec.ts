import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import type { ScattoCadDocument } from '../../src/core/storage/DocumentSchema';
import { resolveDimension } from '../../src/core/entities/dimensions';
import { helpLine, openApp, selectRailTool, type Point } from './helpers';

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

/**
 * Draws a semicircle arc with radius 100 around the world origin (screen
 * center) through the 3-point mode: world (100,0) -> (0,100) -> (-100,0).
 */
async function drawSemicircleArc(page: Page, origin: Point): Promise<void> {
  await selectRailTool(page, 'arc', 'arc-threePoint');
  await page.mouse.click(origin.x + 100, origin.y);
  await page.mouse.click(origin.x, origin.y - 100);
  await page.mouse.click(origin.x - 100, origin.y);
  await page.keyboard.press('v');
}

const onlyArc = (drawing: ScattoCadDocument) => {
  const arc = drawing.entities.find((entity) => entity.type === 'arc');
  if (!arc || arc.type !== 'arc') throw new Error('expected arc');
  return arc;
};

function expectSemicircleWitnessLines(drawing: ScattoCadDocument): void {
  const arc = onlyArc(drawing);
  const dimension = drawing.dimensions[0]!;
  if (dimension.type !== 'dimension_arcLength')
    throw new Error('expected arc length dimension');
  const geometry = resolveDimension(dimension, drawing);
  expect(geometry.segments).toHaveLength(2);
  for (const [start, end] of geometry.segments) {
    expect(
      Math.hypot(start.x - arc.center.x, start.y - arc.center.y),
    ).toBeCloseTo(arc.radius + 2);
    expect(Math.hypot(end.x - arc.center.x, end.y - arc.center.y)).toBeCloseTo(
      arc.radius + dimension.arcOffset + 2,
    );
  }
}

test('arc length dimension picks an arc and places an offset dimension arc', async ({
  page,
}) => {
  const origin = await openApp(page);
  await drawSemicircleArc(page, origin);
  const arc = onlyArc(await savedDrawing(page));
  expect(arc.radius).toBeCloseTo(100);

  await selectRailTool(page, 'dimension', 'dimensionArcLength');
  await expect(helpLine(page)).toContainText('pick start point on arc');
  // Pick the arc at its top point (world (0, 100)).
  await page.mouse.click(origin.x, origin.y - 100);
  await expect(helpLine(page)).toContainText('pick mid point on arc');
  await expect(helpLine(page)).toContainText('click outside for full arc');
  // Place the dimension arc at world (0, 160): offset 60 outside the arc.
  await page.mouse.click(origin.x, origin.y - 160);

  const drawing = await savedDrawing(page);
  expect(drawing.dimensions).toHaveLength(1);
  const dimension = drawing.dimensions[0]!;
  if (dimension.type !== 'dimension_arcLength')
    throw new Error('expected arc length dimension');
  expect(dimension.targetEntityId).toBe(arc.id);
  expect(dimension.arcOffset).toBeCloseTo(60);
  // Full-arc workflow: no sub-arc angles are stored.
  expect(dimension.startAngle).toBeUndefined();
  expect(dimension.midAngle).toBeUndefined();
  expect(dimension.endAngle).toBeUndefined();
  expectSemicircleWitnessLines(drawing);

  // One undo step removes the dimension.
  await page.keyboard.press('Control+z');
  expect((await savedDrawing(page)).dimensions).toHaveLength(0);
});

test('arc length dimension measures a three-point sub-arc', async ({
  page,
}) => {
  const origin = await openApp(page);
  await drawSemicircleArc(page, origin);
  const arc = onlyArc(await savedDrawing(page));

  await selectRailTool(page, 'dimension', 'dimensionArcLength');
  // Start point at world (100, 0), mid point at (0, 100), opposite end at
  // (-100, 0): the upper semicircle section.
  await page.mouse.click(origin.x + 100, origin.y);
  await expect(helpLine(page)).toContainText('click outside for full arc');
  await page.mouse.click(origin.x, origin.y - 100);
  await expect(helpLine(page)).toContainText('pick opposite end on arc');
  await page.mouse.click(origin.x - 100, origin.y);
  await expect(helpLine(page)).toContainText('place dimension arc');
  // Place the dimension arc outside at world (0, 160): offset 60.
  await page.mouse.click(origin.x, origin.y - 160);

  const drawing = await savedDrawing(page);
  expect(drawing.dimensions).toHaveLength(1);
  const dimension = drawing.dimensions[0]!;
  if (dimension.type !== 'dimension_arcLength')
    throw new Error('expected arc length dimension');
  expect(dimension.targetEntityId).toBe(arc.id);
  expect(dimension.arcOffset).toBeCloseTo(60);
  expect(dimension.startAngle).toBeCloseTo(0);
  expect(dimension.midAngle).toBeCloseTo(Math.PI / 2);
  expect(dimension.endAngle).toBeCloseTo(Math.PI);
  expectSemicircleWitnessLines(drawing);

  // One undo step removes the dimension.
  await page.keyboard.press('Control+z');
  expect((await savedDrawing(page)).dimensions).toHaveLength(0);
});

test('arc length dimension Esc clears the picks but keeps the tool', async ({
  page,
}) => {
  const origin = await openApp(page);
  await drawSemicircleArc(page, origin);

  await selectRailTool(page, 'dimension', 'dimensionArcLength');
  await page.mouse.click(origin.x + 100, origin.y);
  await page.mouse.click(origin.x, origin.y - 100);
  await page.keyboard.press('Escape');

  // Picks are cleared: an off-arc click places nothing.
  await page.mouse.click(origin.x, origin.y - 160);
  expect((await savedDrawing(page)).dimensions).toHaveLength(0);

  // The tool is still active: a fresh pick-and-place measures the full arc.
  await page.mouse.click(origin.x + 100, origin.y);
  await page.mouse.click(origin.x, origin.y - 160);
  const drawing = await savedDrawing(page);
  expect(drawing.dimensions).toHaveLength(1);
  const dimension = drawing.dimensions[0]!;
  if (dimension.type !== 'dimension_arcLength')
    throw new Error('expected arc length dimension');
  expect(dimension.startAngle).toBeUndefined();
});

test('arc length dimension accepts a typed distance as the offset', async ({
  page,
}) => {
  const origin = await openApp(page);
  await drawSemicircleArc(page, origin);
  const arc = onlyArc(await savedDrawing(page));

  await selectRailTool(page, 'dimension', 'dimensionArcLength');
  await page.mouse.click(origin.x, origin.y - 100);
  await page.keyboard.type('25');
  await page.keyboard.press('Enter');

  const drawing = await savedDrawing(page);
  expect(drawing.dimensions).toHaveLength(1);
  const dimension = drawing.dimensions[0]!;
  if (dimension.type !== 'dimension_arcLength')
    throw new Error('expected arc length dimension');
  expect(dimension.targetEntityId).toBe(arc.id);
  expect(dimension.arcOffset).toBeCloseTo(25);
});

test('arc length dimension ignores circles', async ({ page }) => {
  const origin = await openApp(page);
  await page.keyboard.press('c');
  await page.mouse.click(origin.x, origin.y);
  await page.mouse.click(origin.x + 80, origin.y);
  await page.keyboard.press('v');

  await selectRailTool(page, 'dimension', 'dimensionArcLength');
  await page.mouse.click(origin.x + 80, origin.y);
  await page.mouse.click(origin.x, origin.y - 160);

  expect((await savedDrawing(page)).dimensions).toHaveLength(0);
});
