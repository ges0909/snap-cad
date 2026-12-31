import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import type {
  LineEntityData,
  ScattoCadDocument,
} from '../../src/core/storage/DocumentSchema';
import { helpLine, openApp, selectRailTool, type Point } from './helpers';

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
  await page.keyboard.press('v');
}

const linesOf = (drawing: ScattoCadDocument): LineEntityData[] =>
  drawing.entities.flatMap((entity) =>
    entity.type === 'line' ? [entity] : [],
  );

const spanX = (line: LineEntityData): [number, number] =>
  [line.start.x, line.end.x].sort((a, b) => a - b) as [number, number];

/** Horizontal target rows at world y = 0 and y = -60 plus vertical cutters
 *  at world x = -50 and x = +50 (screen y is flipped). */
async function drawTargetsAndCutters(
  page: Page,
  origin: Point,
  secondTarget = false,
): Promise<void> {
  await drawLine(
    page,
    { x: origin.x - 150, y: origin.y },
    { x: origin.x + 150, y: origin.y },
  );
  if (secondTarget) {
    await drawLine(
      page,
      { x: origin.x - 150, y: origin.y + 60 },
      { x: origin.x + 150, y: origin.y + 60 },
    );
  }
  await drawLine(
    page,
    { x: origin.x - 50, y: origin.y + 100 },
    { x: origin.x - 50, y: origin.y - 100 },
  );
  await drawLine(
    page,
    { x: origin.x + 50, y: origin.y + 100 },
    { x: origin.x + 50, y: origin.y - 100 },
  );
}

/** Spans of the horizontal lines on one world-y row, sorted by x. */
function rowSpans(
  drawing: ScattoCadDocument,
  worldY: number,
): [number, number][] {
  return linesOf(drawing)
    .filter(
      (line) =>
        Math.abs(line.start.y - line.end.y) < 1e-9 &&
        Math.abs(line.start.y - worldY) < 1e-6,
    )
    .map(spanX)
    .sort((a, b) => a[0] - b[0]);
}

test('boundary mode trims only at the selected boundary', async ({ page }) => {
  const origin = await openApp(page);
  await drawTargetsAndCutters(page, origin);

  // Preselect only the right cutter (world x = +50).
  await page.mouse.click(origin.x + 50, origin.y - 50);
  await selectRailTool(page, 'trim', 'trim');
  // Click the target between the cutters (world x = 0).
  await page.mouse.click(origin.x, origin.y);

  const drawing = await savedDrawing(page);
  expect(linesOf(drawing)).toHaveLength(3); // 2 cutters + 1 fragment
  // Only the selected cutter cut: the picked interval [-150, 50] is gone.
  const spans = rowSpans(drawing, 0);
  expect(spans).toHaveLength(1);
  expect(spans[0]![0]).toBeCloseTo(50);
  expect(spans[0]![1]).toBeCloseTo(150);
});

test('without a selection every visible entity cuts like before', async ({
  page,
}) => {
  const origin = await openApp(page);
  await drawTargetsAndCutters(page, origin);

  await selectRailTool(page, 'trim', 'trim');
  await page.mouse.click(origin.x, origin.y);

  const drawing = await savedDrawing(page);
  expect(linesOf(drawing)).toHaveLength(4); // 2 cutters + 2 fragments
  // Both cutters cut: the picked interval [-50, 50] is gone.
  const spans = rowSpans(drawing, 0);
  expect(spans).toHaveLength(2);
  expect(spans[0]![0]).toBeCloseTo(-150);
  expect(spans[0]![1]).toBeCloseTo(-50);
  expect(spans[1]![0]).toBeCloseTo(50);
  expect(spans[1]![1]).toBeCloseTo(150);
});

test('Shift+click adds boundaries and they stay selected across targets', async ({
  page,
}) => {
  const origin = await openApp(page);
  await drawTargetsAndCutters(page, origin, true);

  // Preselect the right cutter, then Shift+click the left one.
  await page.mouse.click(origin.x + 50, origin.y - 50);
  await page.keyboard.down('Shift');
  await page.mouse.click(origin.x - 50, origin.y - 50);
  await page.keyboard.up('Shift');
  await selectRailTool(page, 'trim', 'trim');

  // First target between the cutters: both boundaries cut.
  await page.mouse.click(origin.x, origin.y);
  // The boundaries stay selected, so the second target trims too.
  await page.mouse.click(origin.x, origin.y + 60);

  const drawing = await savedDrawing(page);
  expect(linesOf(drawing)).toHaveLength(6); // 2 cutters + 2 + 2 fragments
  for (const worldY of [0, -60]) {
    const spans = rowSpans(drawing, worldY);
    expect(spans).toHaveLength(2);
    expect(spans[0]![0]).toBeCloseTo(-150);
    expect(spans[0]![1]).toBeCloseTo(-50);
    expect(spans[1]![0]).toBeCloseTo(50);
    expect(spans[1]![1]).toBeCloseTo(150);
  }
});

test('Ctrl+click (relimit) in boundary mode keeps only the picked interval', async ({
  page,
}) => {
  const origin = await openApp(page);
  await drawTargetsAndCutters(page, origin);

  await page.mouse.click(origin.x + 50, origin.y - 50);
  await selectRailTool(page, 'trim', 'trim');
  await page.keyboard.down('Control');
  await page.mouse.click(origin.x, origin.y);
  await page.keyboard.up('Control');

  const drawing = await savedDrawing(page);
  expect(linesOf(drawing)).toHaveLength(3); // 2 cutters + 1 fragment
  // Only the picked interval [-150, 50] remains.
  const spans = rowSpans(drawing, 0);
  expect(spans).toHaveLength(1);
  expect(spans[0]![0]).toBeCloseTo(-150);
  expect(spans[0]![1]).toBeCloseTo(50);
});

test('trim and relimit modes show their current action and modifier', async ({
  page,
}) => {
  await openApp(page);
  await selectRailTool(page, 'trim', 'trim');
  const firstHint = helpLine(page).locator('.help-item').first();
  await expect(firstHint).toContainText('remove interval');
  await expect(helpLine(page)).toContainText('select boundary');
  await expect(helpLine(page)).toContainText('keep interval');

  await page.getByRole('button', { name: 'Relimit', exact: true }).click();
  await expect(firstHint).toContainText('keep interval');
  await page.keyboard.down('Control');
  await expect(helpLine(page).locator('.help-item.active')).toContainText(
    'remove interval',
  );
  await page.keyboard.up('Control');
});

test('trim explains when a supported target has no cutting intersection', async ({
  page,
}) => {
  const origin = await openApp(page);
  await drawLine(
    page,
    { x: origin.x - 100, y: origin.y },
    { x: origin.x + 100, y: origin.y },
  );
  await selectRailTool(page, 'trim', 'trim');
  await page.mouse.click(origin.x, origin.y);

  await expect(page.locator('.status-message')).toHaveText(
    'Nothing to trim here — click a part that crosses another object or a selected boundary.',
  );
  const lines = linesOf(await savedDrawing(page));
  expect(lines).toHaveLength(1);
  expect(lines[0]!.start.x).toBeCloseTo(-100);
  expect(lines[0]!.end.x).toBeCloseTo(100);
});

test('trim names the supported types for an unsupported target', async ({
  page,
}) => {
  const origin = await openApp(page);
  await selectRailTool(page, 'ellipse', 'ellipse-center2Point');
  await page.mouse.click(origin.x, origin.y);
  await page.mouse.click(origin.x + 80, origin.y + 40);
  await page.keyboard.press('v');
  await selectRailTool(page, 'trim', 'trim');
  await page.mouse.click(origin.x + 80, origin.y);

  await expect(page.locator('.status-message')).toHaveText(
    'Trim works on lines, polylines, rectangles, arcs and circles; nothing was changed.',
  );
  const drawing = await savedDrawing(page);
  expect(drawing.entities).toHaveLength(1);
  expect(drawing.entities[0]!.type).toBe('ellipse');
});
