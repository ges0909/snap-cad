import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import type {
  LineEntityData,
  SnapCadDocument,
} from '../../src/core/storage/DocumentSchema';
import { helpLine, openApp, selectRailTool, type Point } from './helpers';

test.beforeEach(async ({ page }) => {
  // Without the File System Access API, saving falls back to a download.
  await page.addInitScript(() => {
    delete (window as { showSaveFilePicker?: unknown }).showSaveFilePicker;
    delete (window as { showOpenFilePicker?: unknown }).showOpenFilePicker;
  });
});

async function savedDrawing(page: Page): Promise<SnapCadDocument> {
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.keyboard.press('Control+s'),
  ]);
  return JSON.parse(readFileSync((await download.path())!, 'utf8'));
}

/** Draws two horizontal lines on y=0: A at world x -150..-50, B at 50..150. */
async function drawTwoLines(page: Page, origin: Point): Promise<void> {
  await page.keyboard.press('l');
  await page.mouse.click(origin.x - 150, origin.y);
  await page.mouse.click(origin.x - 50, origin.y);
  await page.mouse.click(origin.x + 50, origin.y);
  await page.mouse.click(origin.x + 150, origin.y);
}

async function shiftClick(page: Page, point: Point): Promise<void> {
  await page.keyboard.down('Shift');
  await page.mouse.click(point.x, point.y);
  await page.keyboard.up('Shift');
}

const linesOf = (drawing: SnapCadDocument): LineEntityData[] =>
  drawing.entities.filter(
    (entity): entity is LineEntityData => entity.type === 'line',
  );

const xsOf = (line: LineEntityData): number[] =>
  [line.start.x, line.end.x].sort((a, b) => a - b);

test('rotate: Shift+click adds to the selection without starting the operation', async ({
  page,
}) => {
  const origin = await openApp(page);
  await drawTwoLines(page, origin);
  await page.keyboard.press('v');
  await page.mouse.click(origin.x - 100, origin.y); // select line A
  await selectRailTool(page, 'transform', 'rotate');
  await expect(helpLine(page)).toContainText('set base point');
  await expect(helpLine(page)).toContainText('select objects');

  await shiftClick(page, { x: origin.x + 100, y: origin.y }); // add line B
  // The tool still waits for the base point: no operation was started.
  await expect(helpLine(page)).toContainText('set base point');

  await page.mouse.click(origin.x, origin.y); // base point at the origin
  await expect(helpLine(page)).toContainText('set direction');
  await expect(helpLine(page)).toContainText('enter angle');
  await expect(helpLine(page)).toContainText('copy');
  await page.keyboard.type('90');
  await page.keyboard.press('Enter');

  const lines = linesOf(await savedDrawing(page));
  expect(lines).toHaveLength(2);
  // Both lines rotated 90° about the origin: all endpoints on x=0 with
  // |y| 50 and 150 (direction-agnostic assertion).
  for (const line of lines) {
    expect(Math.abs(line.start.x)).toBeLessThan(1e-6);
    expect(Math.abs(line.end.x)).toBeLessThan(1e-6);
  }
  const absYs = lines
    .flatMap((line) => [Math.abs(line.start.y), Math.abs(line.end.y)])
    .sort((a, b) => a - b);
  expect(absYs[0]).toBeCloseTo(50);
  expect(absYs[1]).toBeCloseTo(50);
  expect(absYs[2]).toBeCloseTo(150);
  expect(absYs[3]).toBeCloseTo(150);
});

test('mirror: Shift+click removes a selected line from the selection', async ({
  page,
}) => {
  const origin = await openApp(page);
  await drawTwoLines(page, origin);
  await page.keyboard.press('v');
  await page.mouse.click(origin.x - 100, origin.y); // select A
  await shiftClick(page, { x: origin.x + 100, y: origin.y }); // extend: B too
  await selectRailTool(page, 'transform', 'mirror');
  await expect(helpLine(page)).toContainText('set first axis point');
  await expect(helpLine(page)).toContainText('select objects');

  await shiftClick(page, { x: origin.x + 100, y: origin.y }); // remove B again
  // Mirror only A about the vertical axis at world x=-200.
  await page.mouse.click(origin.x - 200, origin.y - 100);
  await expect(helpLine(page)).toContainText('set second axis point');
  await expect(helpLine(page)).toContainText('copy');
  await page.mouse.click(origin.x - 200, origin.y + 100);

  const lines = linesOf(await savedDrawing(page));
  expect(lines).toHaveLength(2);
  const ranges = lines.map(xsOf).sort((a, b) => a[0]! - b[0]!);
  // A (-150..-50) mirrored about x=-200 -> -350..-250; B stays at 50..150.
  expect(ranges[0]![0]).toBeCloseTo(-350);
  expect(ranges[0]![1]).toBeCloseTo(-250);
  expect(ranges[1]![0]).toBeCloseTo(50);
  expect(ranges[1]![1]).toBeCloseTo(150);
});

test('scale: Shift+click adds to the selection', async ({ page }) => {
  const origin = await openApp(page);
  await drawTwoLines(page, origin);
  await page.keyboard.press('v');
  await page.mouse.click(origin.x - 100, origin.y); // select A
  await selectRailTool(page, 'transform', 'scale');
  await expect(helpLine(page)).toContainText('set anchor point');
  await expect(helpLine(page)).toContainText('select objects');

  await shiftClick(page, { x: origin.x + 100, y: origin.y }); // add B
  await page.mouse.click(origin.x, origin.y); // anchor at the origin
  await expect(helpLine(page)).toContainText('enter factor');
  await expect(helpLine(page)).toContainText('start reference point');
  await page.keyboard.type('2');
  await page.keyboard.press('Enter');

  const lines = linesOf(await savedDrawing(page));
  expect(lines).toHaveLength(2);
  const ranges = lines.map(xsOf).sort((a, b) => a[0]! - b[0]!);
  // A (-150..-50) -> -300..-100; B (50..150) -> 100..300, both on y=0.
  expect(ranges[0]![0]).toBeCloseTo(-300);
  expect(ranges[0]![1]).toBeCloseTo(-100);
  expect(ranges[1]![0]).toBeCloseTo(100);
  expect(ranges[1]![1]).toBeCloseTo(300);
  for (const line of lines) {
    expect(line.start.y).toBeCloseTo(0);
    expect(line.end.y).toBeCloseTo(0);
  }
});

test('stretch: Shift+click adds to the selection without setting the fixed point', async ({
  page,
}) => {
  const origin = await openApp(page);
  await drawTwoLines(page, origin);
  await page.keyboard.press('v');
  await page.mouse.click(origin.x - 100, origin.y); // select line A
  await selectRailTool(page, 'transform', 'stretch');

  await shiftClick(page, { x: origin.x + 100, y: origin.y }); // add line B
  await expect(helpLine(page)).toContainText('set anchor point');
  await expect(helpLine(page)).toContainText('select objects');

  // Fixed point at A's left endpoint; factor 2 along the horizontal axis.
  await page.mouse.click(origin.x - 150, origin.y);
  await page.keyboard.type('2');
  await page.keyboard.press('Tab');
  await page.keyboard.type('0');
  await page.keyboard.press('Enter');

  const ranges = linesOf(await savedDrawing(page))
    .map(xsOf)
    .sort((a, b) => a[0]! - b[0]!);
  expect(ranges).toHaveLength(2);
  // A (-150..-50) -> -150..50; B (50..150) -> 250..450.
  expect(ranges[0]![0]).toBeCloseTo(-150);
  expect(ranges[0]![1]).toBeCloseTo(50);
  expect(ranges[1]![0]).toBeCloseTo(250);
  expect(ranges[1]![1]).toBeCloseTo(450);
});

test('move: Shift+click still toggles the selection', async ({ page }) => {
  const origin = await openApp(page);
  await drawTwoLines(page, origin);
  await page.keyboard.press('v');
  await page.mouse.click(origin.x - 100, origin.y); // select A
  await selectRailTool(page, 'transform', 'move');

  await shiftClick(page, { x: origin.x + 100, y: origin.y }); // add B
  await page.mouse.click(origin.x, origin.y); // base point
  await page.mouse.click(origin.x, origin.y - 50); // destination

  const lines = linesOf(await savedDrawing(page));
  expect(lines).toHaveLength(2);
  const ranges = lines.map(xsOf).sort((a, b) => a[0]! - b[0]!);
  expect(ranges[0]![0]).toBeCloseTo(-150);
  expect(ranges[0]![1]).toBeCloseTo(-50);
  expect(ranges[1]![0]).toBeCloseTo(50);
  expect(ranges[1]![1]).toBeCloseTo(150);
  // Screen y-50 is world y+50: both lines moved up together.
  for (const line of lines) {
    expect(line.start.y).toBeCloseTo(50);
    expect(line.end.y).toBeCloseTo(50);
  }
});
