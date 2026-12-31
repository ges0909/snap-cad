import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import type { SnapCadDocument } from '../../src/core/storage/DocumentSchema';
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

/** Draws a horizontal line through the origin and selects it at its midpoint. */
async function drawAndSelectLine(page: Page, origin: Point): Promise<void> {
  await page.keyboard.press('l');
  await page.mouse.click(origin.x - 120, origin.y);
  await page.mouse.click(origin.x + 120, origin.y);
  await page.keyboard.press('v');
  await page.mouse.click(origin.x, origin.y);
}

/** Activates Stretch, clicks the fixed point and commits factor/angle via HUD. */
async function stretchSelected(
  page: Page,
  fixed: Point,
  factor: string,
  angle: string,
  copy = false,
): Promise<void> {
  await selectRailTool(page, 'transform', 'stretch');
  await page.mouse.click(fixed.x, fixed.y);
  await page.keyboard.type(factor);
  await page.keyboard.press('Tab');
  await page.keyboard.type(angle);
  if (copy) await page.keyboard.down('Control');
  await page.keyboard.press('Enter');
  if (copy) await page.keyboard.up('Control');
}

const onlyLine = (drawing: SnapCadDocument) => {
  const line = drawing.entities.find((entity) => entity.type === 'line');
  if (!line || line.type !== 'line') throw new Error('expected line');
  return line;
};

test('stretch scales a line along the typed axis around the fixed point', async ({
  page,
}) => {
  const origin = await openApp(page);
  await drawAndSelectLine(page, origin);
  // Fixed point on the left endpoint; factor 2 at 0° doubles the distance.
  await stretchSelected(page, { x: origin.x - 120, y: origin.y }, '2', '0');
  const line = onlyLine(await savedDrawing(page));
  expect(line.start.x).toBeCloseTo(-120);
  expect(line.start.y).toBeCloseTo(0);
  expect(line.end.x).toBeCloseTo(360);
  expect(line.end.y).toBeCloseTo(0);

  // One undo step restores the drawn line.
  await page.keyboard.press('Control+z');
  const restored = onlyLine(await savedDrawing(page));
  expect(restored.start.x).toBeCloseTo(-120);
  expect(restored.end.x).toBeCloseTo(120);
});

test('stretch with Ctrl commits a stretched copy and keeps the original', async ({
  page,
}) => {
  const origin = await openApp(page);
  await drawAndSelectLine(page, origin);
  await stretchSelected(
    page,
    { x: origin.x - 120, y: origin.y },
    '2',
    '0',
    true,
  );
  const drawing = await savedDrawing(page);
  expect(drawing.entities).toHaveLength(2);
  const lines = drawing.entities.filter((entity) => entity.type === 'line');
  const ends = lines
    .map((line) => (line.type === 'line' ? line.end.x : NaN))
    .sort((a, b) => a - b);
  expect(ends[0]).toBeCloseTo(120);
  expect(ends[1]).toBeCloseTo(360);
});

test('stretch rejects a circle with a localized message and changes nothing', async ({
  page,
}) => {
  const origin = await openApp(page);
  await page.keyboard.press('c');
  await page.mouse.click(origin.x, origin.y);
  await page.mouse.click(origin.x + 80, origin.y);
  await page.keyboard.press('v');
  await page.mouse.click(origin.x + 80, origin.y);
  await stretchSelected(page, { x: origin.x, y: origin.y }, '2', '0');
  await expect(page.locator('.status-message')).toHaveText(
    'Stretch supports only lines and plain polylines; nothing was changed.',
  );
  const drawing = await savedDrawing(page);
  expect(drawing.entities).toHaveLength(1);
  const circle = drawing.entities[0]!;
  if (circle.type !== 'circle') throw new Error('expected circle');
  expect(circle.radius).toBeCloseTo(80);
});

test.describe('stretch reference points (Graphite 10-7 Stretch)', () => {
  test('two reference clicks stretch along the axis they define', async ({
    page,
  }) => {
    const origin = await openApp(page);
    await drawAndSelectLine(page, origin);
    await selectRailTool(page, 'transform', 'stretch');
    // Fixed point on the left endpoint, beginning reference on the right
    // endpoint (axis 0°), ending reference twice as far: factor 2.
    await page.mouse.click(origin.x - 120, origin.y);
    await expect(helpLine(page)).toContainText('enter factor / angle');
    await expect(helpLine(page)).toContainText('start reference point');
    await page.mouse.click(origin.x + 120, origin.y);
    await expect(helpLine(page)).toContainText('end reference point');
    await expect(helpLine(page)).toContainText('copy');
    await page.mouse.click(origin.x + 360, origin.y);
    const line = onlyLine(await savedDrawing(page));
    expect(line.start.x).toBeCloseTo(-120);
    expect(line.start.y).toBeCloseTo(0);
    expect(line.end.x).toBeCloseTo(360);
    expect(line.end.y).toBeCloseTo(0);

    // One undo restores the drawn line.
    await page.keyboard.press('Control+z');
    const restored = onlyLine(await savedDrawing(page));
    expect(restored.start.x).toBeCloseTo(-120);
    expect(restored.end.x).toBeCloseTo(120);
  });

  test('the beginning reference defines an angled axis', async ({ page }) => {
    const origin = await openApp(page);
    await drawAndSelectLine(page, origin);
    await selectRailTool(page, 'transform', 'stretch');
    // Fixed point on the left endpoint; beginning reference at world (0,120)
    // defines a 45° axis; ending reference at world (120,240) projects to
    // factor 2 along that axis.
    await page.mouse.click(origin.x - 120, origin.y);
    await page.mouse.click(origin.x, origin.y - 120);
    await page.mouse.click(origin.x + 120, origin.y - 240);
    const line = onlyLine(await savedDrawing(page));
    expect(line.start.x).toBeCloseTo(-120);
    expect(line.start.y).toBeCloseTo(0);
    expect(line.end.x).toBeCloseTo(240);
    expect(line.end.y).toBeCloseTo(120);
  });

  test('Ctrl at the ending reference commits a stretched copy', async ({
    page,
  }) => {
    const origin = await openApp(page);
    await drawAndSelectLine(page, origin);
    await selectRailTool(page, 'transform', 'stretch');
    await page.mouse.click(origin.x - 120, origin.y);
    await page.mouse.click(origin.x + 120, origin.y);
    await page.keyboard.down('Control');
    await page.mouse.click(origin.x + 360, origin.y);
    await page.keyboard.up('Control');
    const drawing = await savedDrawing(page);
    const lines = drawing.entities.filter((entity) => entity.type === 'line');
    expect(lines).toHaveLength(2);
    const ends = lines
      .map((line) => (line.type === 'line' ? line.end.x : 0))
      .sort((a, b) => a - b);
    expect(ends[0]).toBeCloseTo(120);
    expect(ends[1]).toBeCloseTo(360);
  });

  test('a beginning reference on the fixed point is rejected and re-picked', async ({
    page,
  }) => {
    const origin = await openApp(page);
    await drawAndSelectLine(page, origin);
    await selectRailTool(page, 'transform', 'stretch');
    await page.mouse.click(origin.x - 120, origin.y); // fixed point
    await page.mouse.click(origin.x - 120, origin.y); // beginning reference on it
    await page.mouse.click(origin.x + 360, origin.y); // degenerate axis
    await expect(page.locator('.status-message')).toContainText(
      'Invalid values or path.',
    );
    expect(onlyLine(await savedDrawing(page)).end.x).toBeCloseTo(120);

    // The next click re-picks the beginning reference, then the end commits.
    await page.mouse.click(origin.x + 120, origin.y);
    await page.mouse.click(origin.x + 360, origin.y);
    expect(onlyLine(await savedDrawing(page)).end.x).toBeCloseTo(360);
  });

  test('unsupported selections reject the reference workflow atomically', async ({
    page,
  }) => {
    const origin = await openApp(page);
    // Draw and select a circle (not stretchable).
    await page.keyboard.press('c');
    await page.mouse.click(origin.x, origin.y);
    await page.mouse.click(origin.x + 60, origin.y);
    await page.keyboard.press('v');
    await page.mouse.click(origin.x + 60, origin.y);
    await selectRailTool(page, 'transform', 'stretch');
    await page.mouse.click(origin.x - 120, origin.y);
    await page.mouse.click(origin.x + 120, origin.y);
    await page.mouse.click(origin.x + 360, origin.y);
    await expect(page.locator('.status-message')).toContainText('Stretch');
    const drawing = await savedDrawing(page);
    expect(drawing.entities).toHaveLength(1);
    expect(drawing.entities[0]!.type).toBe('circle');
  });
});
