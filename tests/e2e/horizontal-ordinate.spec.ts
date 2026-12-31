import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import type {
  LinearDimensionData,
  ScattoCadDocument,
} from '../../src/core/storage/DocumentSchema';
import { openApp, selectRailTool, type Point } from './helpers';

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

function linearDimensions(drawing: ScattoCadDocument): LinearDimensionData[] {
  return drawing.dimensions.filter(
    (dimension): dimension is LinearDimensionData =>
      dimension.type === 'dimension_linear',
  );
}

async function drawVertexChain(
  page: Page,
  points: readonly Point[],
): Promise<void> {
  await page.keyboard.press('p');
  for (const point of points.slice(0, -1)) {
    await page.mouse.click(point.x, point.y);
  }
  const last = points.at(-1)!;
  await page.mouse.dblclick(last.x, last.y);
}

function horizontalPoints(origin: Point): Point[] {
  return [-150, -50, 50, 150].map((x) => ({
    x: origin.x + x,
    y: origin.y,
  }));
}

test('horizontal ordinate dimensions share the base anchor and one fixed offset', async ({
  page,
}) => {
  const origin = await openApp(page);
  const points = horizontalPoints(origin);
  await drawVertexChain(page, points);
  await selectRailTool(page, 'dimension', 'dimensionHorizontalOrdinate');

  for (const point of points) await page.mouse.click(point.x, point.y);

  const drawing = await savedDrawing(page);
  const dimensions = linearDimensions(drawing);
  expect(dimensions).toHaveLength(3);
  // No stacking: every dimension keeps the first pick's offset.
  expect(dimensions.map((dimension) => dimension.offsetDistance)).toEqual([
    10, 10, 10,
  ]);
  expect(
    dimensions.every(
      (dimension) =>
        dimension.orientation === 'horizontal' &&
        dimension.layerId === 'layer-dimensions',
    ),
  ).toBe(true);

  const base = dimensions[0]!.anchor1;
  expect(base.entityId).toBe(drawing.entities[0]!.id);
  expect(base.anchorType).toBe('vertex');
  expect(base.vertexIndex).toBe(0);
  for (const [index, dimension] of dimensions.entries()) {
    expect(dimension.anchor1).toEqual(base);
    expect(dimension.anchor2.anchorType).toBe('vertex');
    expect(dimension.anchor2.vertexIndex).toBe(index + 1);
  }

  // Each dimension is one undo step.
  for (const expected of [2, 1, 0]) {
    await page.keyboard.press('Control+z');
    expect(linearDimensions(await savedDrawing(page))).toHaveLength(expected);
  }
});

test('the first pick fixes the side; later opposite-side picks keep it', async ({
  page,
}) => {
  const origin = await openApp(page);
  const points = horizontalPoints(origin);
  await drawVertexChain(page, points);
  await selectRailTool(page, 'dimension', 'dimensionHorizontalOrdinate');

  // Base at -50; first target at -150 (left) fixes the offset below (-10).
  await page.mouse.click(points[1]!.x, points[1]!.y);
  await page.mouse.click(points[0]!.x, points[0]!.y);
  // Targets right of the base must not flip the fixed side.
  await page.mouse.click(points[2]!.x, points[2]!.y);
  await page.mouse.click(points[3]!.x, points[3]!.y);

  const dimensions = linearDimensions(await savedDrawing(page));
  expect(dimensions.map((dimension) => dimension.offsetDistance)).toEqual([
    -10, -10, -10,
  ]);
  for (const dimension of dimensions) {
    expect(dimension.anchor1.fallbackPoint.x).toBeCloseTo(-50);
  }
});

test('a repeated base point is rejected without dimension or history', async ({
  page,
}) => {
  const origin = await openApp(page);
  const points = horizontalPoints(origin);
  await drawVertexChain(page, points);
  await selectRailTool(page, 'dimension', 'dimensionHorizontalOrdinate');

  await page.mouse.click(points[0]!.x, points[0]!.y);
  await page.mouse.click(points[1]!.x, points[1]!.y);
  await page.mouse.click(points[2]!.x, points[2]!.y);
  // Clicking the base again measures zero distance: rejected (Graphite shows
  // a 0 dimension there; ScattoCAD rejects zero-length dimensions like every
  // other dimension tool).
  await page.mouse.click(points[0]!.x, points[0]!.y);
  await expect(page.locator('.statusbar')).toContainText(
    'two distinct X positions',
  );
  expect(linearDimensions(await savedDrawing(page))).toHaveLength(2);

  // The rejected click recorded nothing: one undo removes the last real dimension.
  await page.keyboard.press('Control+z');
  expect(linearDimensions(await savedDrawing(page))).toHaveLength(1);
});

test('Esc and double-click end the chain and reset base and offset', async ({
  page,
}) => {
  const origin = await openApp(page);
  const points = horizontalPoints(origin);
  await drawVertexChain(page, points);
  await selectRailTool(page, 'dimension', 'dimensionHorizontalOrdinate');

  await page.mouse.click(points[0]!.x, points[0]!.y);
  await page.mouse.click(points[1]!.x, points[1]!.y);
  await page.keyboard.press('Escape');

  // Esc keeps the tool active; the next chain re-fixes base and offset from
  // its own first pick (here right-to-left, so below).
  await page.mouse.click(points[1]!.x, points[1]!.y);
  await page.mouse.click(points[0]!.x, points[0]!.y);
  let dimensions = linearDimensions(await savedDrawing(page));
  expect(dimensions).toHaveLength(2);
  expect(dimensions[1]!.offsetDistance).toBe(-10);
  expect(dimensions[1]!.anchor1.fallbackPoint.x).toBeCloseTo(-50);

  // One undo removes the second dimension, not an additional Esc history entry.
  await page.keyboard.press('Control+z');
  expect(linearDimensions(await savedDrawing(page))).toHaveLength(1);

  await page.mouse.click(points[1]!.x, points[1]!.y);
  await page.mouse.dblclick(points[3]!.x, points[3]!.y);
  dimensions = linearDimensions(await savedDrawing(page));
  expect(dimensions).toHaveLength(2);
  expect(dimensions[1]!.offsetDistance).toBe(10);

  // Double-click adds no history entry of its own.
  await page.keyboard.press('Control+z');
  expect(linearDimensions(await savedDrawing(page))).toHaveLength(1);
});
