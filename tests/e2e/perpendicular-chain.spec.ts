import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import type {
  PerpendicularChainDimensionData,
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

function dimensions(
  drawing: ScattoCadDocument,
): PerpendicularChainDimensionData[] {
  return drawing.dimensions.filter(
    (dimension): dimension is PerpendicularChainDimensionData =>
      dimension.type === 'dimension_perpendicularChain',
  );
}

function screen(origin: Point, point: Point): Point {
  return { x: origin.x + point.x, y: origin.y - point.y };
}

async function clickWorld(page: Page, origin: Point, point: Point) {
  const at = screen(origin, point);
  await page.mouse.click(at.x, at.y);
}

async function moveWorld(page: Page, origin: Point, point: Point) {
  const at = screen(origin, point);
  await page.mouse.move(at.x, at.y);
}

async function drawBaseline(page: Page, origin: Point) {
  await page.keyboard.press('l');
  await clickWorld(page, origin, { x: -200, y: 0 });
  await clickWorld(page, origin, { x: 200, y: 0 });
  await selectRailTool(page, 'dimension', 'dimensionPerpendicularChain');
}

const A = { x: 10, y: 0 };
const B = { x: 30, y: 40 };
const C = { x: 30, y: 70 };
const D = { x: 60, y: 50 };

test('three acceptance segments measure 40/30/20 with one shared offset, chained anchors, preview and per-segment undo', async ({
  page,
}) => {
  const origin = await openApp(page);
  await drawBaseline(page, origin);

  await clickWorld(page, origin, A);
  await moveWorld(page, origin, B);
  // Preview of the first segment: dimension line x=40 from y=0 to y=40.
  await expect
    .poll(() => overlayInk(page, screen(origin, { x: 40, y: 20 }), 4))
    .toBe(true);
  expect(await overlayInk(page, screen(origin, { x: 40, y: -20 }), 4)).toBe(
    false,
  );
  expect(dimensions(await savedDrawing(page))).toHaveLength(0);

  await clickWorld(page, origin, B);
  await moveWorld(page, origin, C);
  // Preview of the second segment: dimension line x=40 from y=40 to y=70.
  await expect
    .poll(() => overlayInk(page, screen(origin, { x: 40, y: 55 }), 4))
    .toBe(true);
  await clickWorld(page, origin, C);
  await moveWorld(page, origin, D);
  // Preview of the third segment: dimension line x=70 from y=70 to y=50.
  await expect
    .poll(() => overlayInk(page, screen(origin, { x: 70, y: 60 }), 4))
    .toBe(true);
  await clickWorld(page, origin, D);

  const drawing = await savedDrawing(page);
  const created = dimensions(drawing);
  expect(created).toHaveLength(3);
  expect(created.map((dimension) => dimension.chainSegmentIndex)).toEqual([
    0, 1, 2,
  ]);
  // No stacking: every segment reuses the first signed offset.
  expect(created.map((dimension) => dimension.offsetDistance)).toEqual([
    10, 10, 10,
  ]);
  expect(
    created.every(
      (dimension) =>
        dimension.layerId === 'layer-dimensions' &&
        dimension.baselineEntityId === created[0]!.baselineEntityId,
    ),
  ).toBe(true);
  // The first anchor1 is an associative line parameter on the baseline.
  expect(created[0]!.anchor1.anchorType).toBe('line_parameter');
  expect(created[0]!.anchor1.entityId).toBe(created[0]!.baselineEntityId);
  expect(created[0]!.anchor1.lineParameter).toBeGreaterThan(0);
  expect(created[0]!.anchor1.lineParameter).toBeLessThan(1);
  // anchor1 of every later segment is exactly the previous anchor2.
  expect(created[1]!.anchor1).toEqual(created[0]!.anchor2);
  expect(created[2]!.anchor1).toEqual(created[1]!.anchor2);

  const [first, second, third] = created.map((dimension) =>
    resolveDimension(dimension, drawing),
  );
  expect(first!.text).toBe('40.00');
  expect(second!.text).toBe('30.00');
  expect(third!.text).toBe('20.00');
  expect(first!.segments[2]![0].x).toBeCloseTo(40);
  expect(first!.segments[2]![0].y).toBeCloseTo(0);
  expect(first!.segments[2]![1].x).toBeCloseTo(40);
  expect(first!.segments[2]![1].y).toBeCloseTo(40);
  expect(second!.segments[2]![0].x).toBeCloseTo(40);
  expect(second!.segments[2]![0].y).toBeCloseTo(40);
  expect(second!.segments[2]![1].x).toBeCloseTo(40);
  expect(second!.segments[2]![1].y).toBeCloseTo(70);
  expect(third!.perpendicular?.projection.x).toBeCloseTo(60);
  expect(third!.perpendicular?.projection.y).toBeCloseTo(0);
  expect(third!.segments[2]![0].x).toBeCloseTo(70);
  expect(third!.segments[2]![0].y).toBeCloseTo(70);
  expect(third!.segments[2]![1].x).toBeCloseTo(70);
  expect(third!.segments[2]![1].y).toBeCloseTo(50);

  for (const expected of [2, 1, 0]) {
    await page.keyboard.press('Control+z');
    expect(dimensions(await savedDrawing(page))).toHaveLength(expected);
  }
});

test('rejects endpoint picks and zero-lot segments without advancing the chain', async ({
  page,
}) => {
  const origin = await openApp(page);
  await drawBaseline(page, origin);

  await clickWorld(page, origin, { x: -200, y: 0 });
  await expect(page.locator('.statusbar')).toContainText('not an endpoint');
  expect(dimensions(await savedDrawing(page))).toHaveLength(0);

  await clickWorld(page, origin, A);
  // Target on the baseline: both lot coordinates are zero.
  await clickWorld(page, origin, { x: 30, y: 0 });
  await expect(page.locator('.statusbar')).toContainText(
    'different perpendicular coordinates',
  );
  expect(dimensions(await savedDrawing(page))).toHaveLength(0);

  // The chain point is still the base: B creates the first segment.
  await clickWorld(page, origin, B);
  // A distinct point with the same lot coordinate as B is also rejected.
  await clickWorld(page, origin, { x: 50, y: 40 });
  await expect(page.locator('.statusbar')).toContainText(
    'different perpendicular coordinates',
  );
  expect(dimensions(await savedDrawing(page))).toHaveLength(1);

  // The chain continues from B, not from the rejected point.
  await clickWorld(page, origin, C);
  const created = dimensions(await savedDrawing(page));
  expect(created).toHaveLength(2);
  expect(created.map((dimension) => dimension.offsetDistance)).toEqual([
    10, 10,
  ]);
  expect(created[1]!.anchor1).toEqual(created[0]!.anchor2);
  expect(created[1]!.anchor2.fallbackPoint.x).toBeCloseTo(C.x);
  expect(created[1]!.anchor2.fallbackPoint.y).toBeCloseTo(C.y);

  // The rejected clicks recorded nothing: one undo removes the last dimension.
  await page.keyboard.press('Control+z');
  expect(dimensions(await savedDrawing(page))).toHaveLength(1);
});

test('Esc and double-click end the chain without adding history', async ({
  page,
}) => {
  const origin = await openApp(page);
  await drawBaseline(page, origin);

  await clickWorld(page, origin, A);
  await clickWorld(page, origin, B);
  await page.keyboard.press('Escape');

  // Esc keeps the tool active; the next chain starts with a fresh baseline pick.
  await clickWorld(page, origin, A);
  await clickWorld(page, origin, C);
  let created = dimensions(await savedDrawing(page));
  expect(created).toHaveLength(2);
  expect(created.map((dimension) => dimension.offsetDistance)).toEqual([
    10, 10,
  ]);

  // One undo removes the second dimension, not an additional Esc entry.
  await page.keyboard.press('Control+z');
  expect(dimensions(await savedDrawing(page))).toHaveLength(1);

  // Double-click creates its segment and ends the chain without own history.
  await clickWorld(page, origin, A);
  const at = screen(origin, D);
  await page.mouse.dblclick(at.x, at.y);
  created = dimensions(await savedDrawing(page));
  expect(created).toHaveLength(2);
  expect(created[1]!.offsetDistance).toBe(10);
  await page.keyboard.press('Control+z');
  expect(dimensions(await savedDrawing(page))).toHaveLength(1);

  // The next click starts a fresh chain after the double-click as well.
  await clickWorld(page, origin, A);
  await clickWorld(page, origin, B);
  created = dimensions(await savedDrawing(page));
  expect(created).toHaveLength(2);
  expect(created[1]!.offsetDistance).toBe(10);
  expect(created[1]!.anchor1.anchorType).toBe('line_parameter');
  expect(created[1]!.anchor2.fallbackPoint.x).toBeCloseTo(B.x);
  expect(created[1]!.anchor2.fallbackPoint.y).toBeCloseTo(B.y);
});
