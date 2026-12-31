import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import type {
  ArcEntityData,
  ScattoCadDocument,
} from '../../src/core/storage/DocumentSchema';
import { openApp, selectRailTool, type Point } from './helpers';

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

/** Upper semicircle, radius 100 around the world origin (3-point mode). */
async function drawSemicircleArc(page: Page, origin: Point): Promise<void> {
  await selectRailTool(page, 'arc', 'arc-threePoint');
  await page.mouse.click(origin.x + 100, origin.y);
  await page.mouse.click(origin.x, origin.y - 100);
  await page.mouse.click(origin.x - 100, origin.y);
  await page.keyboard.press('v');
}

/** Vertical cutter crossing the upper semicircle at world x = dx. */
async function drawCutter(
  page: Page,
  origin: Point,
  dx: number,
): Promise<void> {
  await page.keyboard.press('l');
  await page.mouse.click(origin.x + dx, origin.y - 150);
  await page.mouse.click(origin.x + dx, origin.y + 150);
  await page.keyboard.press('v');
}

const arcsOf = (drawing: ScattoCadDocument): ArcEntityData[] =>
  drawing.entities.flatMap((entity) => (entity.type === 'arc' ? [entity] : []));

/** Draws the semicircle plus two cutters at world x = -50 and +50. */
async function drawArcWithCutters(page: Page, origin: Point): Promise<void> {
  await drawSemicircleArc(page, origin);
  await drawCutter(page, origin, -50);
  await drawCutter(page, origin, 50);
}

test('trim removes the picked arc interval between two crossings', async ({
  page,
}) => {
  const origin = await openApp(page);
  await drawArcWithCutters(page, origin);

  await selectRailTool(page, 'trim', 'trim');
  // Click the arc top (world angle 90 deg), between the crossings at
  // 60 deg and 120 deg.
  await page.mouse.click(origin.x, origin.y - 100);

  const drawing = await savedDrawing(page);
  const arcs = arcsOf(drawing);
  expect(arcs).toHaveLength(2);
  const byStart = [...arcs].sort((a, b) => a.startAngle - b.startAngle);
  // Remaining fragments: [0, 60 deg] and [120, 180 deg].
  expect(byStart[0]!.startAngle).toBeCloseTo(0);
  expect(byStart[0]!.endAngle).toBeCloseTo(Math.PI / 3);
  expect(byStart[1]!.startAngle).toBeCloseTo((2 * Math.PI) / 3);
  expect(byStart[1]!.endAngle).toBeCloseTo(Math.PI);
  for (const arc of arcs) {
    expect(arc.radius).toBeCloseTo(100);
    expect(arc.center.x).toBeCloseTo(0);
    expect(arc.center.y).toBeCloseTo(0);
  }
  // The cutters are untouched.
  expect(
    drawing.entities.filter((entity) => entity.type === 'line'),
  ).toHaveLength(2);
});

test('Ctrl+click (relimit) keeps only the picked arc interval', async ({
  page,
}) => {
  const origin = await openApp(page);
  await drawArcWithCutters(page, origin);

  await selectRailTool(page, 'trim', 'trim');
  await page.keyboard.down('Control');
  await page.mouse.click(origin.x, origin.y - 100);
  await page.keyboard.up('Control');

  const drawing = await savedDrawing(page);
  const arcs = arcsOf(drawing);
  expect(arcs).toHaveLength(1);
  // Only the picked interval [60, 120 deg] remains.
  expect(arcs[0]!.startAngle).toBeCloseTo(Math.PI / 3);
  expect(arcs[0]!.endAngle).toBeCloseTo((2 * Math.PI) / 3);
});

/** Full circle, radius 100 around the world origin, plus two cutters. */
async function drawCircleWithCutters(page: Page, origin: Point): Promise<void> {
  await page.keyboard.press('c');
  await page.mouse.click(origin.x, origin.y);
  await page.mouse.click(origin.x + 100, origin.y);
  await page.keyboard.press('v');
  await drawCutter(page, origin, -50);
  await drawCutter(page, origin, 50);
}

test('trim turns a circle into one complementary arc', async ({ page }) => {
  const origin = await openApp(page);
  await drawCircleWithCutters(page, origin);

  await selectRailTool(page, 'trim', 'trim');
  // Click the circle top (world angle 90 deg), between the crossings at
  // 60 deg and 120 deg.
  await page.mouse.click(origin.x, origin.y - 100);

  const drawing = await savedDrawing(page);
  // The circle becomes a single arc; the cutters are untouched.
  expect(
    drawing.entities.filter((entity) => entity.type === 'circle'),
  ).toHaveLength(0);
  const arcs = arcsOf(drawing);
  expect(arcs).toHaveLength(1);
  const arc = arcs[0]!;
  expect(arc.radius).toBeCloseTo(100);
  expect(arc.center.x).toBeCloseTo(0);
  expect(arc.center.y).toBeCloseTo(0);
  // Ring minus [60, 120 deg] runs from 120 deg around to 60 deg.
  expect(arc.startAngle).toBeCloseTo((2 * Math.PI) / 3);
  expect(arc.endAngle).toBeCloseTo(Math.PI / 3);
  expect(
    drawing.entities.filter((entity) => entity.type === 'line'),
  ).toHaveLength(2);
});

test('Ctrl+click (relimit) on a circle keeps only the picked interval', async ({
  page,
}) => {
  const origin = await openApp(page);
  await drawCircleWithCutters(page, origin);

  await selectRailTool(page, 'trim', 'trim');
  await page.keyboard.down('Control');
  await page.mouse.click(origin.x, origin.y - 100);
  await page.keyboard.up('Control');

  const drawing = await savedDrawing(page);
  const arcs = arcsOf(drawing);
  expect(arcs).toHaveLength(1);
  // Only the picked interval [60, 120 deg] remains.
  expect(arcs[0]!.startAngle).toBeCloseTo(Math.PI / 3);
  expect(arcs[0]!.endAngle).toBeCloseTo((2 * Math.PI) / 3);
});
