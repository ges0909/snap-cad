import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import type {
  AlignedDimensionData,
  ScattoCadDocument,
} from '../../src/core/storage/DocumentSchema';
import { resolveDimension } from '../../src/core/entities/dimensions';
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

function alignedDimensions(drawing: ScattoCadDocument): AlignedDimensionData[] {
  return drawing.dimensions.filter(
    (dimension): dimension is AlignedDimensionData =>
      dimension.type === 'dimension_aligned',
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

/** Collinear points on a 45° diagonal through the origin. */
function diagonalPoints(origin: Point): Point[] {
  return [-150, -50, 50, 150].map((offset) => ({
    x: origin.x + offset,
    y: origin.y + offset,
  }));
}

/**
 * Signed side of each resolved dimension line against the fixed polyline
 * axis: cross(axis, dimensionLineMidpoint - firstVertex). Equal signs prove
 * one geometric side, a sign flip proves the reversed chain's other side.
 */
function dimensionLineSides(drawing: ScattoCadDocument): number[] {
  const polyline = drawing.entities[0]!;
  if (polyline.type !== 'polyline') throw new Error('polyline expected');
  const first = polyline.vertices[0]!;
  const second = polyline.vertices[1]!;
  const axis = {
    x: second.x - first.x,
    y: second.y - first.y,
  };
  const length = Math.hypot(axis.x, axis.y);
  return alignedDimensions(drawing).map((dimension) => {
    const geometry = resolveDimension(dimension, drawing);
    const [a, b] = geometry.segments[2]!;
    const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    return (axis.x * (mid.y - first.y) - axis.y * (mid.x - first.x)) / length;
  });
}

test('four collinear points create three chained aligned dimensions with one offset magnitude and per-segment undo', async ({
  page,
}) => {
  const origin = await openApp(page);
  const points = diagonalPoints(origin);
  await drawVertexChain(page, points);
  await selectRailTool(page, 'dimension', 'dimensionObliqueChain');

  for (const point of points) await page.mouse.click(point.x, point.y);

  const drawing = await savedDrawing(page);
  const dimensions = alignedDimensions(drawing);
  expect(dimensions).toHaveLength(3);
  // No baseline stacking: every segment keeps the 10 mm spacing magnitude.
  expect(dimensions.map((dimension) => dimension.offsetDistance)).toEqual([
    10, 10, 10,
  ]);
  expect(
    dimensions.every((dimension) => dimension.layerId === 'layer-dimensions'),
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

  // Collinear segments resolve onto one dimension line on one side.
  const sides = dimensionLineSides(drawing);
  expect(sides[0]!).not.toBe(0);
  for (const side of sides) expect(Math.sign(side)).toBe(Math.sign(sides[0]!));

  for (const expected of [2, 1, 0]) {
    await page.keyboard.press('Control+z');
    expect(alignedDimensions(await savedDrawing(page))).toHaveLength(expected);
  }
});

test('a mid-chain reversal keeps the resolved side and a fresh reversed chain flips it', async ({
  page,
}) => {
  const origin = await openApp(page);
  const points = diagonalPoints(origin);
  await drawVertexChain(page, points);
  await selectRailTool(page, 'dimension', 'dimensionObliqueChain');

  // Forward chain, then back to the second point: the stored sign flips,
  // the resolved dimension line stays on the same side.
  for (const point of [...points, points[1]!])
    await page.mouse.click(point.x, point.y);
  let drawing = await savedDrawing(page);
  let dimensions = alignedDimensions(drawing);
  expect(dimensions.map((dimension) => dimension.offsetDistance)).toEqual([
    10, 10, 10, -10,
  ]);
  expect(dimensions[3]!.anchor1).toEqual(dimensions[2]!.anchor2);
  expect(dimensions[3]!.anchor2.vertexIndex).toBe(1);
  let sides = dimensionLineSides(drawing);
  for (const side of sides) expect(Math.sign(side)).toBe(Math.sign(sides[0]!));

  // A fresh chain in reverse order resolves to the opposite side while the
  // stored offsets stay positive.
  await page.keyboard.press('Escape');
  for (const point of [...points].reverse())
    await page.mouse.click(point.x, point.y);
  drawing = await savedDrawing(page);
  dimensions = alignedDimensions(drawing);
  expect(dimensions.map((dimension) => dimension.offsetDistance)).toEqual([
    10, 10, 10, -10, 10, 10, 10,
  ]);
  sides = dimensionLineSides(drawing);
  for (const side of sides.slice(0, 4))
    expect(Math.sign(side)).toBe(Math.sign(sides[0]!));
  for (const side of sides.slice(4))
    expect(Math.sign(side)).toBe(-Math.sign(sides[0]!));
});

test('a zero-length segment is rejected and keeps the previous chain point', async ({
  page,
}) => {
  const origin = await openApp(page);
  const points = diagonalPoints(origin);
  await drawVertexChain(page, points);
  await selectRailTool(page, 'dimension', 'dimensionObliqueChain');

  await page.mouse.click(points[0]!.x, points[0]!.y);
  await page.mouse.click(points[1]!.x, points[1]!.y);
  expect(alignedDimensions(await savedDrawing(page))).toHaveLength(1);

  // Click the chain end again; wait out the double-click window that would
  // end the chain instead of rejecting the zero-length segment.
  await page.waitForTimeout(400);
  await page.mouse.click(points[1]!.x, points[1]!.y);
  await expect(page.locator('.statusbar')).toContainText('two distinct points');
  expect(alignedDimensions(await savedDrawing(page))).toHaveLength(1);

  // The chain end is still the second point: the next click continues from it.
  await page.mouse.click(points[2]!.x, points[2]!.y);
  const dimensions = alignedDimensions(await savedDrawing(page));
  expect(dimensions).toHaveLength(2);
  expect(dimensions[1]!.anchor1).toEqual(dimensions[0]!.anchor2);
  expect(dimensions[1]!.offsetDistance).toBe(10);

  // The rejected click recorded nothing: one undo removes the last dimension.
  await page.keyboard.press('Control+z');
  expect(alignedDimensions(await savedDrawing(page))).toHaveLength(1);
});

test('preview shows the next segment on the fixed side, also on reversal', async ({
  page,
}) => {
  const origin = await openApp(page);
  const points = diagonalPoints(origin);
  await drawVertexChain(page, points);
  await selectRailTool(page, 'dimension', 'dimensionObliqueChain');

  await page.mouse.click(points[0]!.x, points[0]!.y);
  // Hover the second point: preview dimension line offset 10 units along the
  // perpendicular of point 1 → point 2 (screen offset (+7, -7) at zoom 1).
  await page.mouse.move(points[1]!.x, points[1]!.y);
  const firstSide = { x: origin.x - 93, y: origin.y - 107 };
  const firstOpposite = { x: origin.x - 107, y: origin.y - 93 };
  await expect.poll(() => overlayInk(page, firstSide)).toBe(true);
  expect(await overlayInk(page, firstOpposite)).toBe(false);
  expect(alignedDimensions(await savedDrawing(page))).toHaveLength(0);

  // First segment created; hover back over the first point (reversal). The
  // flipped sign keeps the preview on the same geometric side.
  await page.mouse.click(points[1]!.x, points[1]!.y);
  await page.mouse.move(points[0]!.x, points[0]!.y);
  await expect.poll(() => overlayInk(page, firstSide)).toBe(true);
  expect(await overlayInk(page, firstOpposite)).toBe(false);
});

test('Esc and double-click end the chain without history and reset the next start', async ({
  page,
}) => {
  const origin = await openApp(page);
  const points = diagonalPoints(origin);
  await drawVertexChain(page, points);
  await selectRailTool(page, 'dimension', 'dimensionObliqueChain');

  await page.mouse.click(points[0]!.x, points[0]!.y);
  await page.mouse.click(points[1]!.x, points[1]!.y);
  await page.keyboard.press('Escape');

  // Esc keeps the tool active; the next chain starts at a new first point
  // with a fresh reference direction.
  await page.mouse.click(points[1]!.x, points[1]!.y);
  await page.mouse.click(points[2]!.x, points[2]!.y);
  let dimensions = alignedDimensions(await savedDrawing(page));
  expect(dimensions).toHaveLength(2);
  expect(dimensions[1]!.offsetDistance).toBe(10);
  expect(dimensions[1]!.anchor1.fallbackPoint.x).toBeCloseTo(-50);

  // One undo removes the second dimension, not an additional Esc history entry.
  await page.keyboard.press('Control+z');
  expect(alignedDimensions(await savedDrawing(page))).toHaveLength(1);

  await page.mouse.click(points[1]!.x, points[1]!.y);
  await page.mouse.dblclick(points[3]!.x, points[3]!.y);
  dimensions = alignedDimensions(await savedDrawing(page));
  expect(dimensions).toHaveLength(2);
  expect(dimensions[1]!.offsetDistance).toBe(10);

  // Double-click adds no history entry of its own.
  await page.keyboard.press('Control+z');
  expect(alignedDimensions(await savedDrawing(page))).toHaveLength(1);

  // The next click starts a fresh chain after the double-click as well.
  await page.mouse.click(points[0]!.x, points[0]!.y);
  await page.mouse.click(points[1]!.x, points[1]!.y);
  dimensions = alignedDimensions(await savedDrawing(page));
  expect(dimensions).toHaveLength(2);
  expect(dimensions[1]!.offsetDistance).toBe(10);
  expect(dimensions[1]!.anchor1.fallbackPoint.x).toBeCloseTo(-150);
});
