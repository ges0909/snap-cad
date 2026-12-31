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
 * axis: cross(axis, dimensionLineMidpoint - firstVertex). Positive and
 * negative runs prove the geometric side flip of reversed picks.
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

test('oblique baseline dimensions share their base anchor, stack and undo separately', async ({
  page,
}) => {
  const origin = await openApp(page);
  const points = diagonalPoints(origin);
  await drawVertexChain(page, points);
  await selectRailTool(page, 'dimension', 'dimensionObliqueBaseline');

  for (const point of points) await page.mouse.click(point.x, point.y);

  const drawing = await savedDrawing(page);
  const dimensions = alignedDimensions(drawing);
  expect(dimensions).toHaveLength(3);
  expect(dimensions.map((dimension) => dimension.offsetDistance)).toEqual([
    10, 20, 30,
  ]);
  expect(
    dimensions.every((dimension) => dimension.layerId === 'layer-dimensions'),
  ).toBe(true);
  expect(new Set(dimensions.map((dimension) => dimension.id)).size).toBe(3);

  const base = dimensions[0]!.anchor1;
  expect(base.entityId).toBe(drawing.entities[0]!.id);
  expect(base.anchorType).toBe('vertex');
  expect(base.vertexIndex).toBe(0);
  for (const [index, dimension] of dimensions.entries()) {
    expect(dimension.anchor1).toEqual(base);
    expect(dimension.anchor2.entityId).toBe(base.entityId);
    expect(dimension.anchor2.anchorType).toBe('vertex');
    expect(dimension.anchor2.vertexIndex).toBe(index + 1);
  }

  // Collinear targets stack on one side of the fixed geometry.
  const sides = dimensionLineSides(drawing);
  expect(sides[0]!).toBeGreaterThan(0);
  expect(sides[1]!).toBeCloseTo(2 * sides[0]!, 5);
  expect(sides[2]!).toBeCloseTo(3 * sides[0]!, 5);

  for (const expected of [2, 1, 0]) {
    await page.keyboard.press('Control+z');
    expect(alignedDimensions(await savedDrawing(page))).toHaveLength(expected);
  }
});

test('reverse picks flip the resolved side and a repeated base point adds nothing', async ({
  page,
}) => {
  const origin = await openApp(page);
  const points = diagonalPoints(origin);
  await drawVertexChain(page, points);
  await selectRailTool(page, 'dimension', 'dimensionObliqueBaseline');

  for (const point of [...points].reverse()) {
    await page.mouse.click(point.x, point.y);
  }
  const drawing = await savedDrawing(page);
  const dimensions = alignedDimensions(drawing);
  expect(dimensions.map((dimension) => dimension.offsetDistance)).toEqual([
    10, 20, 30,
  ]);
  // Same base → target magnitudes, but the resolved dimension lines sit on
  // the opposite side of the polyline axis.
  const sides = dimensionLineSides(drawing);
  expect(sides[0]!).toBeLessThan(0);
  expect(sides[1]!).toBeCloseTo(2 * sides[0]!, 5);
  expect(sides[2]!).toBeCloseTo(3 * sides[0]!, 5);

  const base = points.at(-1)!;
  await page.mouse.click(base.x, base.y);
  await expect(page.locator('.statusbar')).toContainText('two distinct points');
  expect(alignedDimensions(await savedDrawing(page))).toHaveLength(3);

  // The rejected click recorded nothing: one undo removes the last dimension.
  await page.keyboard.press('Control+z');
  expect(alignedDimensions(await savedDrawing(page))).toHaveLength(2);
});

test('preview shows the next aligned dimension with the current stack index', async ({
  page,
}) => {
  const origin = await openApp(page);
  const points = diagonalPoints(origin);
  await drawVertexChain(page, points);
  await selectRailTool(page, 'dimension', 'dimensionObliqueBaseline');

  await page.mouse.click(points[0]!.x, points[0]!.y);
  // Hover the second point: preview dimension line offset 10 units along the
  // perpendicular of base → target (screen offset (+7, -7) at zoom 1).
  await page.mouse.move(points[1]!.x, points[1]!.y);
  const firstSide = { x: origin.x - 93, y: origin.y - 107 };
  const firstOpposite = { x: origin.x - 107, y: origin.y - 93 };
  await expect.poll(() => overlayInk(page, firstSide)).toBe(true);
  expect(await overlayInk(page, firstOpposite)).toBe(false);
  expect(alignedDimensions(await savedDrawing(page))).toHaveLength(0);

  // First dimension created; the next preview stacks at offset 20.
  await page.mouse.click(points[1]!.x, points[1]!.y);
  await page.mouse.move(points[2]!.x, points[2]!.y);
  const secondSide = { x: origin.x - 36, y: origin.y - 64 };
  const secondOpposite = { x: origin.x - 64, y: origin.y - 36 };
  await expect.poll(() => overlayInk(page, secondSide)).toBe(true);
  expect(await overlayInk(page, secondOpposite)).toBe(false);
});

test('Esc and double-click end chains without history and reset the next base', async ({
  page,
}) => {
  const origin = await openApp(page);
  const points = diagonalPoints(origin);
  await drawVertexChain(page, points);
  await selectRailTool(page, 'dimension', 'dimensionObliqueBaseline');

  await page.mouse.click(points[0]!.x, points[0]!.y);
  await page.mouse.click(points[1]!.x, points[1]!.y);
  await page.keyboard.press('Escape');

  // Esc keeps the tool active but the next chain starts at a new base and offset.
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

  // The next click starts a fresh base after the double-click as well.
  await page.mouse.click(points[0]!.x, points[0]!.y);
  await page.mouse.click(points[1]!.x, points[1]!.y);
  dimensions = alignedDimensions(await savedDrawing(page));
  expect(dimensions).toHaveLength(2);
  expect(dimensions[1]!.offsetDistance).toBe(10);
  expect(dimensions[1]!.anchor1.fallbackPoint.x).toBeCloseTo(-150);
});
