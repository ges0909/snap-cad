import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import type {
  PerpendicularBaselineDimensionData,
  ScattoCadDocument,
} from '../../src/core/storage/DocumentSchema';
import { resolveDimension } from '../../src/core/entities/dimensions';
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

function dimensions(
  drawing: ScattoCadDocument,
): PerpendicularBaselineDimensionData[] {
  return drawing.dimensions.filter(
    (dimension): dimension is PerpendicularBaselineDimensionData =>
      dimension.type === 'dimension_perpendicularBaseline',
  );
}

function screen(origin: Point, point: Point): Point {
  return { x: origin.x + point.x, y: origin.y - point.y };
}

async function clickWorld(page: Page, origin: Point, point: Point) {
  const at = screen(origin, point);
  await page.mouse.click(at.x, at.y);
}

async function drawBaseline(page: Page, origin: Point) {
  await page.keyboard.press('l');
  await clickWorld(page, origin, { x: -200, y: 0 });
  await clickWorld(page, origin, { x: 200, y: 0 });
  await selectRailTool(page, 'dimension', 'dimensionPerpendicularOrdinate');
}

test('perpendicular ordinate dimensions share the base anchor and one fixed offset', async ({
  page,
}) => {
  const origin = await openApp(page);
  await drawBaseline(page, origin);
  const base = { x: 10, y: 0 };
  const first = { x: 30, y: 40 };
  const second = { x: 60, y: -20 };
  // Projection before the base: a fresh pick would fix the opposite side.
  const third = { x: -20, y: 30 };

  await clickWorld(page, origin, base);
  await clickWorld(page, origin, first);
  await clickWorld(page, origin, second);
  await clickWorld(page, origin, third);

  const drawing = await savedDrawing(page);
  const created = dimensions(drawing);
  expect(created).toHaveLength(3);
  // No stacking: every dimension keeps the first pick's offset.
  expect(created.map((dimension) => dimension.offsetDistance)).toEqual([
    10, 10, 10,
  ]);
  expect(
    created.every((dimension) => dimension.layerId === 'layer-dimensions'),
  ).toBe(true);
  expect(created[0]!.baselineEntityId).toBe(created[1]!.baselineEntityId);
  expect(created[0]!.anchor1).toEqual(created[1]!.anchor1);
  expect(created[0]!.anchor1).toEqual(created[2]!.anchor1);
  expect(created[0]!.anchor1.anchorType).toBe('line_parameter');

  const geometries = created.map((dimension) =>
    resolveDimension(dimension, drawing),
  );
  expect(geometries.map((geometry) => geometry.text)).toEqual([
    '40.00',
    '20.00',
    '30.00',
  ]);
  // One shared offset: dimension lines at projection.x + 10.
  expect(geometries[0]!.segments[2]![0].x).toBeCloseTo(40);
  expect(geometries[1]!.segments[2]![0].x).toBeCloseTo(70);
  expect(geometries[2]!.segments[2]![0].x).toBeCloseTo(-10);
  expect(geometries[2]!.segments[2]![1].y).toBeCloseTo(30);

  // Each dimension is one undo step.
  for (const expected of [2, 1, 0]) {
    await page.keyboard.press('Control+z');
    expect(dimensions(await savedDrawing(page))).toHaveLength(expected);
  }
});

test('a target on the baseline is rejected without dimension or history', async ({
  page,
}) => {
  const origin = await openApp(page);
  await drawBaseline(page, origin);

  await clickWorld(page, origin, { x: 10, y: 0 });
  await clickWorld(page, origin, { x: 30, y: 40 });
  await clickWorld(page, origin, { x: 50, y: 0 });
  await expect(page.locator('.statusbar')).toContainText(
    'target off the baseline',
  );
  expect(dimensions(await savedDrawing(page))).toHaveLength(1);

  // The rejected click recorded nothing: one undo removes the real dimension.
  await page.keyboard.press('Control+z');
  expect(dimensions(await savedDrawing(page))).toHaveLength(0);
});

test('Esc and double-click end the chain and reset base and offset', async ({
  page,
}) => {
  const origin = await openApp(page);
  await drawBaseline(page, origin);

  await clickWorld(page, origin, { x: 10, y: 0 });
  await clickWorld(page, origin, { x: 30, y: 40 });
  await page.keyboard.press('Escape');

  // Esc keeps the tool active; the next chain re-fixes base and offset from
  // its own first pick (projection before the new base, so negative).
  await clickWorld(page, origin, { x: 50, y: 0 });
  await clickWorld(page, origin, { x: -20, y: 30 });
  let created = dimensions(await savedDrawing(page));
  expect(created).toHaveLength(2);
  expect(created[1]!.offsetDistance).toBe(-10);
  expect(created[1]!.anchor1.lineParameter).toBeCloseTo(0.625);

  // One undo removes the second dimension, not an additional Esc history entry.
  await page.keyboard.press('Control+z');
  expect(dimensions(await savedDrawing(page))).toHaveLength(1);

  await clickWorld(page, origin, { x: 50, y: 0 });
  // Target projects after the base and stays clear of the alignment guides.
  const last = screen(origin, { x: 80, y: 60 });
  await page.mouse.dblclick(last.x, last.y);
  created = dimensions(await savedDrawing(page));
  expect(created).toHaveLength(2);
  expect(created[1]!.offsetDistance).toBe(10);

  // Double-click adds no history entry of its own.
  await page.keyboard.press('Control+z');
  expect(dimensions(await savedDrawing(page))).toHaveLength(1);
});
