import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import type {
  PerpendicularBaselineDimensionData,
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

async function moveWorld(page: Page, origin: Point, point: Point) {
  const at = screen(origin, point);
  await page.mouse.move(at.x, at.y);
}

async function drawBaseline(page: Page, origin: Point) {
  await page.keyboard.press('l');
  await clickWorld(page, origin, { x: -200, y: 0 });
  await clickWorld(page, origin, { x: 200, y: 0 });
  await selectRailTool(page, 'dimension', 'dimensionPerpendicularBaseline');
}

test('dimensions two targets with associative values, stacking, preview and separate undo', async ({
  page,
}) => {
  const origin = await openApp(page);
  await drawBaseline(page, origin);
  const base = { x: 10, y: 0 };
  const first = { x: 30, y: 40 };
  const second = { x: 60, y: -20 };

  await clickWorld(page, origin, base);
  await moveWorld(page, origin, first);
  const firstPreview = screen(origin, { x: 40, y: 20 });
  await expect.poll(() => overlayInk(page, firstPreview)).toBe(true);
  expect(dimensions(await savedDrawing(page))).toHaveLength(0);

  await clickWorld(page, origin, first);
  await moveWorld(page, origin, second);
  const secondPreview = screen(origin, { x: 80, y: -10 });
  await expect.poll(() => overlayInk(page, secondPreview)).toBe(true);
  await clickWorld(page, origin, second);

  const drawing = await savedDrawing(page);
  const created = dimensions(drawing);
  expect(created).toHaveLength(2);
  expect(created.map((dimension) => dimension.offsetDistance)).toEqual([
    10, 20,
  ]);
  expect(
    created.every((dimension) => dimension.layerId === 'layer-dimensions'),
  ).toBe(true);
  expect(created[0]!.baselineEntityId).toBe(created[1]!.baselineEntityId);
  expect(created[0]!.anchor1).toEqual(created[1]!.anchor1);
  expect(created[0]!.anchor1.anchorType).toBe('line_parameter');
  expect(created[0]!.anchor1.lineParameter).toBeGreaterThan(0);
  expect(created[0]!.anchor1.lineParameter).toBeLessThan(1);

  const firstGeometry = resolveDimension(created[0]!, drawing);
  const secondGeometry = resolveDimension(created[1]!, drawing);
  expect(firstGeometry.text).toBe('40.00');
  expect(secondGeometry.text).toBe('20.00');
  expect(firstGeometry.perpendicular?.projection.x).toBeCloseTo(30);
  expect(firstGeometry.perpendicular?.projection.y).toBeCloseTo(0);
  expect(secondGeometry.perpendicular?.projection.x).toBeCloseTo(60);
  expect(secondGeometry.perpendicular?.projection.y).toBeCloseTo(0);
  expect(firstGeometry.segments[2]![0].x).toBeCloseTo(40);
  expect(firstGeometry.segments[2]![0].y).toBeCloseTo(0);
  expect(firstGeometry.segments[2]![1].x).toBeCloseTo(40);
  expect(firstGeometry.segments[2]![1].y).toBeCloseTo(40);
  expect(secondGeometry.segments[2]![0].x).toBeCloseTo(80);
  expect(secondGeometry.segments[2]![1].y).toBeCloseTo(-20);

  await page.keyboard.press('Control+z');
  expect(dimensions(await savedDrawing(page))).toHaveLength(1);
  await page.keyboard.press('Control+z');
  expect(dimensions(await savedDrawing(page))).toHaveLength(0);
});

test('rejects endpoints and zero-length targets without advancing the stack', async ({
  page,
}) => {
  const origin = await openApp(page);
  await drawBaseline(page, origin);

  await clickWorld(page, origin, { x: -200, y: 0 });
  await expect(page.locator('.statusbar')).toContainText('not an endpoint');
  expect(dimensions(await savedDrawing(page))).toHaveLength(0);

  await clickWorld(page, origin, { x: 10, y: 0 });
  await clickWorld(page, origin, { x: 30, y: 0 });
  await expect(page.locator('.statusbar')).toContainText('off the baseline');
  expect(dimensions(await savedDrawing(page))).toHaveLength(0);

  await clickWorld(page, origin, { x: 30, y: 40 });
  await clickWorld(page, origin, { x: 60, y: -20 });
  expect(
    dimensions(await savedDrawing(page)).map(
      (dimension) => dimension.offsetDistance,
    ),
  ).toEqual([10, 20]);
});

test('Esc and double-click end the chain without adding history', async ({
  page,
}) => {
  const origin = await openApp(page);
  await drawBaseline(page, origin);
  const base = { x: 10, y: 0 };
  const first = { x: 30, y: 40 };
  const second = { x: 60, y: -20 };

  await clickWorld(page, origin, base);
  await clickWorld(page, origin, first);
  await page.keyboard.press('Escape');
  await clickWorld(page, origin, base);
  await clickWorld(page, origin, second);
  expect(
    dimensions(await savedDrawing(page)).map(
      (dimension) => dimension.offsetDistance,
    ),
  ).toEqual([10, 10]);

  await page.keyboard.press('Escape');
  await clickWorld(page, origin, base);
  const at = screen(origin, first);
  await page.mouse.dblclick(at.x, at.y);
  expect(dimensions(await savedDrawing(page))).toHaveLength(3);
  await clickWorld(page, origin, base);
  await clickWorld(page, origin, second);
  const created = dimensions(await savedDrawing(page));
  expect(created).toHaveLength(4);
  expect(created.map((dimension) => dimension.offsetDistance)).toEqual([
    10, 10, 10, 10,
  ]);

  await page.keyboard.press('Control+z');
  expect(dimensions(await savedDrawing(page))).toHaveLength(3);
});
