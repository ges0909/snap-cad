import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import type {
  LineEntityData,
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

async function drawLine(page: Page, start: Point, end: Point): Promise<void> {
  await page.keyboard.press('l');
  await page.mouse.click(start.x, start.y);
  await page.mouse.click(end.x, end.y);
}

const linesOf = (drawing: ScattoCadDocument): LineEntityData[] =>
  drawing.entities.flatMap((entity) =>
    entity.type === 'line' ? [entity] : [],
  );

const spanX = (line: LineEntityData): [number, number] =>
  [line.start.x, line.end.x].sort((a, b) => a - b) as [number, number];

test('boundary mode splits the target at all intersections and keeps the boundaries selected', async ({
  page,
}) => {
  const origin = await openApp(page);
  // Target A: horizontal through the origin.
  await drawLine(
    page,
    { x: origin.x - 150, y: origin.y },
    { x: origin.x + 150, y: origin.y },
  );
  // Boundaries B and C: vertical lines crossing A.
  await drawLine(
    page,
    { x: origin.x, y: origin.y - 100 },
    { x: origin.x, y: origin.y + 100 },
  );
  await drawLine(
    page,
    { x: origin.x + 75, y: origin.y - 100 },
    { x: origin.x + 75, y: origin.y + 100 },
  );
  // Second target D, also crossing both boundaries.
  await drawLine(
    page,
    { x: origin.x - 150, y: origin.y + 50 },
    { x: origin.x + 150, y: origin.y + 50 },
  );

  // Preselect the boundaries, then activate the Segment tool.
  await page.keyboard.press('v');
  await page.mouse.click(origin.x, origin.y - 50);
  await page.keyboard.down('Shift');
  await page.mouse.click(origin.x + 75, origin.y - 50);
  await page.keyboard.up('Shift');
  await selectRailTool(page, 'trim', 'split');

  // Click target A away from the crossings: it splits at both boundaries.
  await page.mouse.click(origin.x - 100, origin.y);
  let drawing = await savedDrawing(page);
  expect(linesOf(drawing)).toHaveLength(6); // 2 boundaries + D + 3 fragments

  // The boundaries stay selected, so clicking target D splits it too.
  await page.mouse.click(origin.x - 100, origin.y + 50);
  drawing = await savedDrawing(page);
  const lines = linesOf(drawing);
  expect(lines).toHaveLength(8); // 2 boundaries + 3 + 3 fragments

  const horizontal = lines.filter(
    (line) => Math.abs(line.start.y - line.end.y) < 1e-9,
  );
  expect(horizontal).toHaveLength(6);
  // Each target became three contiguous fragments covering its full span.
  // Group by the (possibly flipped) world y of the two target rows.
  const rows = new Map<number, [number, number][]>();
  for (const line of horizontal) {
    const key = line.start.y;
    rows.set(key, [...(rows.get(key) ?? []), spanX(line)]);
  }
  expect(rows.size).toBe(2);
  for (const row of rows.values()) {
    const spans = row.sort((a, b) => a[0] - b[0]);
    expect(spans).toHaveLength(3);
    expect(spans[0]![0]).toBeCloseTo(-150);
    expect(spans[2]![1]).toBeCloseTo(150);
    expect(spans[0]![1]).toBeCloseTo(spans[1]![0]);
    expect(spans[1]![1]).toBeCloseTo(spans[2]![0]);
  }
  // The interior split positions are the boundary x positions.
  const verticals = lines.filter(
    (line) => Math.abs(line.start.x - line.end.x) < 1e-9,
  );
  expect(verticals).toHaveLength(2);
  const boundaryXs = verticals
    .map((line) => line.start.x)
    .sort((a, b) => a - b);
  const targetY = [...rows.keys()][0]!;
  const endpointXs = [
    ...new Set(
      horizontal
        .filter((line) => line.start.y === targetY)
        .flatMap((line) => [line.start.x, line.end.x])
        .map((x) => Math.round(x * 1e6) / 1e6),
    ),
  ].sort((a, b) => a - b);
  expect(endpointXs).toHaveLength(4);
  expect(endpointXs[0]).toBeCloseTo(-150);
  expect(endpointXs[3]).toBeCloseTo(150);
  expect(endpointXs[1]).toBeCloseTo(boundaryXs[0]!);
  expect(endpointXs[2]).toBeCloseTo(boundaryXs[1]!);
});

test('Shift+click toggles boundary objects in the selection', async ({
  page,
}) => {
  const origin = await openApp(page);
  await drawLine(
    page,
    { x: origin.x - 150, y: origin.y },
    { x: origin.x + 150, y: origin.y },
  );
  await drawLine(
    page,
    { x: origin.x, y: origin.y - 100 },
    { x: origin.x, y: origin.y + 100 },
  );

  await selectRailTool(page, 'trim', 'split');
  // Shift+click adds the vertical line as a boundary...
  await page.keyboard.down('Shift');
  await page.mouse.click(origin.x, origin.y - 50);
  await page.keyboard.up('Shift');
  // ...and a second Shift+click removes it again, so the next click is a
  // plain point split at the clicked position instead of the crossing.
  await page.keyboard.down('Shift');
  await page.mouse.click(origin.x, origin.y - 50);
  await page.keyboard.up('Shift');
  await page.mouse.click(origin.x - 100, origin.y);

  const drawing = await savedDrawing(page);
  const lines = linesOf(drawing);
  expect(lines).toHaveLength(3); // boundary + 2 fragments
  const horizontal = lines.filter(
    (line) => Math.abs(line.start.y - line.end.y) < 1e-9,
  );
  expect(horizontal).toHaveLength(2);
  const spans = horizontal.map(spanX).sort((a, b) => a[0] - b[0]);
  expect(spans[0]).toEqual([-150, -100]);
  expect(spans[1]).toEqual([-100, 150]);
});

test('boundary mode without intersections reports a message and changes nothing', async ({
  page,
}) => {
  const origin = await openApp(page);
  await drawLine(
    page,
    { x: origin.x - 150, y: origin.y },
    { x: origin.x + 150, y: origin.y },
  );
  // Boundary beyond the target's end: no crossing.
  await drawLine(
    page,
    { x: origin.x + 200, y: origin.y - 100 },
    { x: origin.x + 200, y: origin.y + 100 },
  );

  await page.keyboard.press('v');
  await page.mouse.click(origin.x + 200, origin.y - 50);
  await selectRailTool(page, 'trim', 'split');
  await page.mouse.click(origin.x - 100, origin.y);

  await expect(page.getByText(/No intersections/)).toBeVisible();
  const drawing = await savedDrawing(page);
  expect(linesOf(drawing)).toHaveLength(2);
});

test('an ellipse works as a boundary', async ({ page }) => {
  const origin = await openApp(page);
  await drawLine(
    page,
    { x: origin.x - 150, y: origin.y },
    { x: origin.x + 150, y: origin.y },
  );
  // Ellipse via the tool rail subpalette (no hotkey): center, then the
  // bounding-rectangle corner.
  await page.locator('[data-group="ellipse"] .subpalette-arrow').click();
  await page.locator('[data-tool="ellipse-center2Point"]').click();
  await page.mouse.click(origin.x, origin.y);
  await page.mouse.click(origin.x + 80, origin.y + 50);

  // Select the ellipse on its rightmost point, then segment the line.
  await page.keyboard.press('v');
  await page.mouse.click(origin.x + 80, origin.y);
  await selectRailTool(page, 'trim', 'split');
  await page.mouse.click(origin.x - 100, origin.y);

  const drawing = await savedDrawing(page);
  const ellipse = drawing.entities.find((entity) => entity.type === 'ellipse');
  expect(ellipse).toBeDefined();
  if (ellipse?.type !== 'ellipse') return;
  const lines = linesOf(drawing);
  expect(lines).toHaveLength(3);
  const spans = lines.map(spanX).sort((a, b) => a[0] - b[0]);
  expect(spans[0]![0]).toBeCloseTo(-150);
  expect(spans[2]![1]).toBeCloseTo(150);
  expect(spans[0]![1]).toBeCloseTo(spans[1]![0]);
  expect(spans[1]![1]).toBeCloseTo(spans[2]![0]);
  // The interior splits sit on the ellipse outline.
  expect(Math.abs(spans[0]![1])).toBeCloseTo(ellipse.radiusX);
  expect(Math.abs(spans[2]![0])).toBeCloseTo(ellipse.radiusX);
});

test('Ctrl+click gives the fragments the current pen (active layer, no overrides)', async ({
  page,
}) => {
  const origin = await openApp(page);
  await drawLine(
    page,
    { x: origin.x - 150, y: origin.y },
    { x: origin.x + 150, y: origin.y },
  );
  await drawLine(
    page,
    { x: origin.x, y: origin.y - 100 },
    { x: origin.x, y: origin.y + 100 },
  );

  // Select the boundary first: selecting it would activate its layer again.
  await page.keyboard.press('v');
  await page.mouse.click(origin.x, origin.y - 50);

  // A new layer becomes the active layer.
  const sidebar = page.getByRole('complementary', { name: 'Layers' });
  if (!(await sidebar.isVisible()))
    await page.getByRole('button', { name: 'Toggle layer sidebar' }).click();
  await sidebar.getByRole('button', { name: 'New Layer' }).click();

  await selectRailTool(page, 'trim', 'split');
  await page.keyboard.down('Control');
  await page.mouse.click(origin.x - 100, origin.y);
  await page.keyboard.up('Control');

  const drawing = await savedDrawing(page);
  const lines = linesOf(drawing);
  expect(lines).toHaveLength(3);
  const boundary = lines.find(
    (line) => Math.abs(line.start.x - line.end.x) < 1e-9,
  )!;
  expect(boundary.layerId).toBe('layer-0');
  const fragments = lines.filter((line) => line.id !== boundary.id);
  expect(fragments).toHaveLength(2);
  expect(drawing.activeLayerId).not.toBe('layer-0');
  for (const fragment of fragments) {
    expect(fragment.layerId).toBe(drawing.activeLayerId);
    expect(fragment).not.toHaveProperty('color');
    expect(fragment).not.toHaveProperty('lineWidth');
    expect(fragment).not.toHaveProperty('lineStyle');
  }
});
