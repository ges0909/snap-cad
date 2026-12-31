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

function verticalPoints(origin: Point): Point[] {
  return [150, 50, -50, -150].map((y) => ({
    x: origin.x,
    y: origin.y + y,
  }));
}

test('vertical baseline dimensions share their base anchor, stack and undo separately', async ({
  page,
}) => {
  const origin = await openApp(page);
  const points = verticalPoints(origin);
  await drawVertexChain(page, points);
  await selectRailTool(page, 'dimension', 'dimensionVerticalBaseline');

  for (const point of points) await page.mouse.click(point.x, point.y);

  const drawing = await savedDrawing(page);
  const dimensions = linearDimensions(drawing);
  expect(dimensions).toHaveLength(3);
  expect(dimensions.map((dimension) => dimension.offsetDistance)).toEqual([
    10, 20, 30,
  ]);
  expect(
    dimensions.every(
      (dimension) =>
        dimension.orientation === 'vertical' &&
        dimension.layerId === 'layer-dimensions',
    ),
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

  for (const expected of [2, 1, 0]) {
    await page.keyboard.press('Control+z');
    expect(linearDimensions(await savedDrawing(page))).toHaveLength(expected);
  }
});

test('reverse picks stack left, zero length adds no history and the chain stays usable', async ({
  page,
}) => {
  const origin = await openApp(page);
  const points = verticalPoints(origin);
  await drawVertexChain(page, points);
  await selectRailTool(page, 'dimension', 'dimensionVerticalBaseline');

  for (const point of [...points].reverse()) {
    await page.mouse.click(point.x, point.y);
  }
  expect(
    linearDimensions(await savedDrawing(page)).map(
      (dimension) => dimension.offsetDistance,
    ),
  ).toEqual([-10, -20, -30]);

  const base = points.at(-1)!;
  await page.mouse.click(base.x, base.y);
  await expect(page.locator('.statusbar')).toContainText(
    'two distinct Y positions',
  );
  expect(linearDimensions(await savedDrawing(page))).toHaveLength(3);

  // A valid pick after the rejection uses the next stack index without a gap.
  await page.mouse.click(base.x, base.y + 50);
  expect(
    linearDimensions(await savedDrawing(page)).map(
      (dimension) => dimension.offsetDistance,
    ),
  ).toEqual([-10, -20, -30, -40]);

  // Two undos remove two real dimensions: the rejected click recorded nothing.
  await page.keyboard.press('Control+z');
  expect(linearDimensions(await savedDrawing(page))).toHaveLength(3);
  await page.keyboard.press('Control+z');
  expect(linearDimensions(await savedDrawing(page))).toHaveLength(2);
});

test('Esc and double-click end vertical chains without history and reset the next base', async ({
  page,
}) => {
  const origin = await openApp(page);
  const points = verticalPoints(origin);
  await drawVertexChain(page, points);
  await selectRailTool(page, 'dimension', 'dimensionVerticalBaseline');

  await page.mouse.click(points[0]!.x, points[0]!.y);
  await page.mouse.click(points[1]!.x, points[1]!.y);
  await page.keyboard.press('Escape');

  // Esc keeps the tool active but the next chain starts at a new base and offset.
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

  // Double-click adds no history entry of its own.
  await page.keyboard.press('Control+z');
  expect(linearDimensions(await savedDrawing(page))).toHaveLength(1);

  // The next click starts a fresh base after the double-click as well.
  await page.mouse.click(points[0]!.x, points[0]!.y);
  await page.mouse.click(points[1]!.x, points[1]!.y);
  dimensions = linearDimensions(await savedDrawing(page));
  expect(dimensions).toHaveLength(2);
  expect(dimensions[1]!.offsetDistance).toBe(10);
  expect(dimensions[1]!.anchor1.fallbackPoint.y).toBeCloseTo(-150);
});
