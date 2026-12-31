import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import type {
  LinearDimensionData,
  ScattoCadDocument,
} from '../../src/core/storage/DocumentSchema';
import { helpLine, openApp, selectRailTool, type Point } from './helpers';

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

test('horizontal baseline dimensions share their base anchor, stack and undo separately', async ({
  page,
}) => {
  const origin = await openApp(page);
  const points = horizontalPoints(origin);
  await drawVertexChain(page, points);
  await selectRailTool(page, 'dimension', 'dimensionHorizontalBaseline');
  await expect(helpLine(page)).toContainText('set base point');

  await page.mouse.click(points[0]!.x, points[0]!.y);
  await expect(helpLine(page)).toContainText('choose the next point');
  await expect(helpLine(page)).toContainText('end dimension chain');
  for (const point of points.slice(1)) await page.mouse.click(point.x, point.y);

  const drawing = await savedDrawing(page);
  const dimensions = linearDimensions(drawing);
  expect(dimensions).toHaveLength(3);
  expect(dimensions.map((dimension) => dimension.offsetDistance)).toEqual([
    10, 20, 30,
  ]);
  expect(
    dimensions.every(
      (dimension) =>
        dimension.orientation === 'horizontal' &&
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

test('reverse picks stack below and a repeated base point adds no dimension or history', async ({
  page,
}) => {
  const origin = await openApp(page);
  const points = horizontalPoints(origin);
  await drawVertexChain(page, points);
  await selectRailTool(page, 'dimension', 'dimensionHorizontalBaseline');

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
    'two distinct X positions',
  );
  expect(linearDimensions(await savedDrawing(page))).toHaveLength(3);

  // The rejected click recorded nothing: one undo removes the last real dimension.
  await page.keyboard.press('Control+z');
  expect(linearDimensions(await savedDrawing(page))).toHaveLength(2);
});

test('Esc and double-click end chains without history and reset the next base', async ({
  page,
}) => {
  const origin = await openApp(page);
  const points = horizontalPoints(origin);
  await drawVertexChain(page, points);
  await selectRailTool(page, 'dimension', 'dimensionHorizontalBaseline');

  await page.mouse.click(points[0]!.x, points[0]!.y);
  await page.mouse.click(points[1]!.x, points[1]!.y);
  await page.keyboard.press('Escape');

  // Esc keeps the tool active but the next chain starts at a new base and offset.
  await page.mouse.click(points[1]!.x, points[1]!.y);
  await page.mouse.click(points[2]!.x, points[2]!.y);
  let dimensions = linearDimensions(await savedDrawing(page));
  expect(dimensions).toHaveLength(2);
  expect(dimensions[1]!.offsetDistance).toBe(10);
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

  // The next click starts a fresh base after the double-click as well.
  await page.mouse.click(points[0]!.x, points[0]!.y);
  await page.mouse.click(points[1]!.x, points[1]!.y);
  dimensions = linearDimensions(await savedDrawing(page));
  expect(dimensions).toHaveLength(2);
  expect(dimensions[1]!.offsetDistance).toBe(10);
  expect(dimensions[1]!.anchor1.fallbackPoint.x).toBeCloseTo(-150);
});

test('D cycles through the expanded dimension tool order', async ({ page }) => {
  await openApp(page);
  const group = page.locator('[data-group="dimension"] .group-tool');
  const order = [
    'dimensionAuto',
    'dimensionLinear',
    'dimensionAligned',
    'dimensionRadial',
    'dimensionAngular',
    'dimensionArcLength',
    'dimensionHorizontalBaseline',
    'dimensionVerticalBaseline',
    'dimensionHorizontalChain',
    'dimensionVerticalChain',
    'dimensionObliqueBaseline',
    'dimensionObliqueChain',
    'dimensionPerpendicularBaseline',
    'dimensionPerpendicularChain',
    'dimensionCenterLine',
    'dimensionBalloon',
    'dimensionHorizontalOrdinate',
    'dimensionVerticalOrdinate',
    'dimensionPerpendicularOrdinate',
  ];

  for (const tool of order) {
    await page.keyboard.press('d');
    await expect(group).toHaveAttribute('data-tool', tool);
  }
  await page.keyboard.press('d');
  await expect(group).toHaveAttribute('data-tool', 'dimensionAuto');
});
