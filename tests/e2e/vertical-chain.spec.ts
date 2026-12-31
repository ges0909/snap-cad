import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import type {
  LinearDimensionData,
  ScattoCadDocument,
} from '../../src/core/storage/DocumentSchema';
import { openApp, overlayInk, selectRailTool, type Point } from './helpers';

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

function verticalPoints(origin: Point): Point[] {
  return [150, 50, -50, -150].map((y) => ({
    x: origin.x,
    y: origin.y + y,
  }));
}

test('four points create three vertical chained dimensions with one shared offset and per-segment undo', async ({
  page,
}) => {
  const origin = await openApp(page);
  const points = verticalPoints(origin);
  await drawVertexChain(page, points);
  await selectRailTool(page, 'dimension', 'dimensionVerticalChain');

  for (const point of points) await page.mouse.click(point.x, point.y);

  const drawing = await savedDrawing(page);
  const dimensions = linearDimensions(drawing);
  expect(dimensions).toHaveLength(3);
  expect(dimensions.map((dimension) => dimension.offsetDistance)).toEqual([
    10, 10, 10,
  ]);
  expect(
    dimensions.every(
      (dimension) =>
        dimension.orientation === 'vertical' &&
        dimension.layerId === 'layer-dimensions',
    ),
  ).toBe(true);

  // anchor1 of every segment is the previous segment's anchor2.
  for (const [index, dimension] of dimensions.entries()) {
    expect(dimension.anchor1.entityId).toBe(drawing.entities[0]!.id);
    expect(dimension.anchor1.anchorType).toBe('vertex');
    expect(dimension.anchor1.vertexIndex).toBe(index);
    expect(dimension.anchor2.anchorType).toBe('vertex');
    expect(dimension.anchor2.vertexIndex).toBe(index + 1);
    if (index > 0)
      expect(dimension.anchor1).toEqual(dimensions[index - 1]!.anchor2);
  }

  for (const expected of [2, 1, 0]) {
    await page.keyboard.press('Control+z');
    expect(linearDimensions(await savedDrawing(page))).toHaveLength(expected);
  }
});

test('reverse picks and mid-chain direction changes keep the fixed vertical side', async ({
  page,
}) => {
  const origin = await openApp(page);
  const points = verticalPoints(origin);
  await drawVertexChain(page, points);
  await selectRailTool(page, 'dimension', 'dimensionVerticalChain');

  // Bottom-to-top, then back to the previous point: the offset must not flip.
  for (const point of [...points, points[2]!])
    await page.mouse.click(point.x, point.y);
  let dimensions = linearDimensions(await savedDrawing(page));
  expect(dimensions.map((dimension) => dimension.offsetDistance)).toEqual([
    10, 10, 10, 10,
  ]);
  expect(dimensions[3]!.anchor1).toEqual(dimensions[2]!.anchor2);
  expect(dimensions[3]!.anchor2.vertexIndex).toBe(2);

  // A fresh top-to-bottom chain fixes the negative side for all segments.
  await page.keyboard.press('Escape');
  for (const point of [...points].reverse())
    await page.mouse.click(point.x, point.y);
  dimensions = linearDimensions(await savedDrawing(page));
  expect(dimensions.map((dimension) => dimension.offsetDistance)).toEqual([
    10, 10, 10, 10, -10, -10, -10,
  ]);
});

test('a zero-length vertical segment is rejected and keeps the previous chain point', async ({
  page,
}) => {
  const origin = await openApp(page);
  const points = verticalPoints(origin);
  await drawVertexChain(page, points);
  await selectRailTool(page, 'dimension', 'dimensionVerticalChain');

  await page.mouse.click(points[0]!.x, points[0]!.y);
  await page.mouse.click(points[1]!.x, points[1]!.y);
  expect(linearDimensions(await savedDrawing(page))).toHaveLength(1);

  // Same clientY as the chain end (deltaY stays zero under any snap), but a
  // different position so the double-click window cannot reset the chain.
  await page.mouse.click(points[1]!.x - 200, points[1]!.y);
  await expect(page.locator('.statusbar')).toContainText(
    'two distinct Y positions',
  );
  expect(linearDimensions(await savedDrawing(page))).toHaveLength(1);

  // The chain end is still the second point: the next click continues from it.
  await page.mouse.click(points[2]!.x, points[2]!.y);
  const dimensions = linearDimensions(await savedDrawing(page));
  expect(dimensions).toHaveLength(2);
  expect(dimensions[1]!.anchor1).toEqual(dimensions[0]!.anchor2);
  expect(dimensions[1]!.offsetDistance).toBe(10);

  // The rejected click recorded nothing: one undo removes the last dimension.
  await page.keyboard.press('Control+z');
  expect(linearDimensions(await savedDrawing(page))).toHaveLength(1);
});

test('preview shows the next vertical segment on the fixed side, including reversal', async ({
  page,
}) => {
  const origin = await openApp(page);
  const points = verticalPoints(origin);
  await drawVertexChain(page, points);
  await selectRailTool(page, 'dimension', 'dimensionVerticalChain');

  await page.mouse.click(points[0]!.x, points[0]!.y);
  // Hover the second point: preview dimension line 10 px right of the column.
  await page.mouse.move(points[1]!.x, points[1]!.y);
  const right = { x: origin.x + 10, y: origin.y + 120 };
  const left = { x: origin.x - 10, y: origin.y + 120 };
  await expect.poll(() => overlayInk(page, right, 4)).toBe(true);
  expect(await overlayInk(page, left, 4)).toBe(false);

  // First segment created; hover back over the first point (reversal).
  await page.mouse.click(points[1]!.x, points[1]!.y);
  await page.mouse.move(points[0]!.x, points[0]!.y);
  await expect.poll(() => overlayInk(page, right, 4)).toBe(true);
  expect(await overlayInk(page, left, 4)).toBe(false);

  // A fresh top-to-bottom chain previews on the left instead.
  await page.keyboard.press('Escape');
  await page.mouse.click(points[3]!.x, points[3]!.y);
  await page.mouse.move(points[2]!.x, points[2]!.y);
  const reverseRight = { x: origin.x + 10, y: origin.y - 120 };
  const reverseLeft = { x: origin.x - 10, y: origin.y - 120 };
  await expect.poll(() => overlayInk(page, reverseLeft, 4)).toBe(true);
  expect(await overlayInk(page, reverseRight, 4)).toBe(false);
});

test('Esc and double-click end the vertical chain without history and reset the next start', async ({
  page,
}) => {
  const origin = await openApp(page);
  const points = verticalPoints(origin);
  await drawVertexChain(page, points);
  await selectRailTool(page, 'dimension', 'dimensionVerticalChain');

  await page.mouse.click(points[0]!.x, points[0]!.y);
  await page.mouse.click(points[1]!.x, points[1]!.y);
  await page.keyboard.press('Escape');

  // Esc keeps the tool active; the next chain starts at a new first point.
  await page.mouse.click(points[1]!.x, points[1]!.y);
  await page.mouse.click(points[2]!.x, points[2]!.y);
  let dimensions = linearDimensions(await savedDrawing(page));
  expect(dimensions).toHaveLength(2);
  expect(dimensions[1]!.offsetDistance).toBe(10);
  expect(dimensions[1]!.anchor1.fallbackPoint.y).toBeCloseTo(-50);

  // One undo removes the second dimension, not an additional Esc history entry.
  await page.keyboard.press('Control+z');
  expect(linearDimensions(await savedDrawing(page))).toHaveLength(1);

  await page.mouse.click(points[1]!.x, points[1]!.y);
  await page.mouse.dblclick(points[3]!.x, points[3]!.y);
  dimensions = linearDimensions(await savedDrawing(page));
  expect(dimensions).toHaveLength(2);
  expect(dimensions[1]!.offsetDistance).toBe(10);
  expect(dimensions[1]!.anchor1.fallbackPoint.y).toBeCloseTo(-50);

  // Double-click adds no history entry of its own.
  await page.keyboard.press('Control+z');
  expect(linearDimensions(await savedDrawing(page))).toHaveLength(1);

  // The next click starts a fresh chain after the double-click as well.
  await page.mouse.click(points[0]!.x, points[0]!.y);
  await page.mouse.click(points[1]!.x, points[1]!.y);
  dimensions = linearDimensions(await savedDrawing(page));
  expect(dimensions).toHaveLength(2);
  expect(dimensions[1]!.offsetDistance).toBe(10);
  expect(dimensions[1]!.anchor1.fallbackPoint.y).toBeCloseTo(-150);
});
