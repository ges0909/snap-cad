import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import type { SnapCadDocument } from '../../src/core/storage/DocumentSchema';
import { openApp } from './helpers';

// Smart wall merge/trim through the real UI (mouse input, saved .snap file).

test.beforeEach(async ({ page }) => {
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

async function selectSmartWall(page: Page) {
  await page.locator('[data-group="line"] .subpalette-arrow').click();
  await page.locator('[data-tool="smartWall"]').click();
}

const xs = (drawing: SnapCadDocument) =>
  drawing.entities.flatMap((e) =>
    e.type === 'polyline' ? e.vertices.map((v) => v.x) : [],
  );

test('chained collinear walls merge into one entity', async ({ page }) => {
  const origin = await openApp(page);
  await selectSmartWall(page);
  // Three clicks on exactly the same screen row: world y is identical.
  await page.mouse.click(origin.x - 150, origin.y);
  await page.mouse.click(origin.x, origin.y);
  await page.mouse.click(origin.x + 150, origin.y);
  await page.keyboard.press('Escape');

  const drawing = await savedDrawing(page);
  expect(drawing.entities).toHaveLength(1);
  expect(Math.min(...xs(drawing))).toBeCloseTo(-150);
  expect(Math.max(...xs(drawing))).toBeCloseTo(150);
});

test('chained L-corner trims flush without splitting off a sliver', async ({
  page,
}) => {
  const origin = await openApp(page);
  await selectSmartWall(page);
  // Horizontal wall, then the chain continues up at its right end.
  await page.mouse.click(origin.x - 60, origin.y + 60);
  await page.mouse.click(origin.x + 100, origin.y + 60);
  await page.mouse.click(origin.x + 100, origin.y - 60);
  await page.keyboard.press('Escape');

  const drawing = await savedDrawing(page);
  // Horizontal wall stays whole, vertical wall butts flush at its edge:
  // two entities, no sliver piece at the corner.
  expect(drawing.entities).toHaveLength(2);
  expect(Math.min(...xs(drawing))).toBeCloseTo(-60);
  expect(Math.max(...xs(drawing))).toBeCloseTo(100);
});

test('hand-drawn walls within the pixel tolerance merge', async ({ page }) => {
  const origin = await openApp(page);
  // Turn object snapping off so the clicks land where the mouse puts them.
  const snapToggle = page.getByRole('button', { name: /snap/i }).first();
  if ((await snapToggle.getAttribute('aria-pressed')) === 'true')
    await snapToggle.click();
  await selectSmartWall(page);
  await page.mouse.click(origin.x - 150, origin.y);
  await page.mouse.click(origin.x, origin.y);
  await page.keyboard.press('Escape');
  // Second wall starts at the same point but drifts one pixel off the row.
  await page.mouse.click(origin.x, origin.y);
  await page.mouse.click(origin.x + 150, origin.y + 1);
  await page.keyboard.press('Escape');

  const drawing = await savedDrawing(page);
  expect(drawing.entities).toHaveLength(1);
  expect(Math.min(...xs(drawing))).toBeCloseTo(-150);
  expect(Math.max(...xs(drawing))).toBeGreaterThan(149);
});

/** Draws a horizontal wall (-100..100 on the origin row) and a crossing vertical wall. */
async function drawCrossingWalls(page: Page, origin: { x: number; y: number }) {
  await selectSmartWall(page);
  await page.mouse.click(origin.x - 100, origin.y);
  await page.mouse.click(origin.x + 100, origin.y);
  await page.keyboard.press('Escape');
  await page.mouse.click(origin.x, origin.y - 80);
  await page.mouse.click(origin.x, origin.y + 80);
  await page.keyboard.press('Escape');
}

/** Turns object snapping off so mouse positions land exactly. */
async function disableSnap(page: Page) {
  const snapToggle = page.getByRole('button', { name: /snap/i }).first();
  if ((await snapToggle.getAttribute('aria-pressed')) === 'true')
    await snapToggle.click();
}

const wallSpans = (drawing: SnapCadDocument) =>
  drawing.entities
    .filter((e) => e.type === 'polyline')
    .map((e) => ({
      minX: Math.min(...e.vertices.map((v) => v.x)),
      maxX: Math.max(...e.vertices.map((v) => v.x)),
      minY: Math.min(...e.vertices.map((v) => v.y)),
      maxY: Math.max(...e.vertices.map((v) => v.y)),
    }));

test('moving a crossing wall away re-closes the neighbor and regrows the wall, one undo restores all', async ({
  page,
}) => {
  const origin = await openApp(page);
  await disableSnap(page);
  await drawCrossingWalls(page, origin);

  let drawing = await savedDrawing(page);
  expect(drawing.entities).toHaveLength(4);

  // Select both stubs of the crossing wall (body sits right of the drag line).
  await page.keyboard.press('v');
  await page.mouse.click(origin.x + 2, origin.y - 40);
  await page.keyboard.down('Shift');
  await page.mouse.click(origin.x + 2, origin.y + 40);
  await page.keyboard.up('Shift');

  // Drag the selection 150 units to the right.
  await page.mouse.move(origin.x + 2, origin.y - 40);
  await page.mouse.down();
  await page.mouse.move(origin.x + 152, origin.y - 40, { steps: 5 });
  await page.mouse.up();

  drawing = await savedDrawing(page);
  expect(drawing.entities).toHaveLength(2);
  const spans = wallSpans(drawing);
  const horizontal = spans.find((s) => s.maxX - s.minX > 150)!;
  expect(horizontal.minX).toBeCloseTo(-100, 0);
  expect(horizontal.maxX).toBeCloseTo(100, 0);
  // The moved wall regrows to its full source length at the new position.
  const vertical = spans.find((s) => s.maxY - s.minY > 100)!;
  expect(vertical.minY).toBeCloseTo(-80, 0);
  expect(vertical.maxY).toBeCloseTo(80, 0);
  expect(vertical.minX).toBeCloseTo(150, 0);

  // Exactly one undo step restores the whole prior state (4 entities).
  await page.keyboard.press('Control+z');
  drawing = await savedDrawing(page);
  expect(drawing.entities).toHaveLength(4);
});

test('deleting a crossing wall re-closes the remaining wall pieces', async ({
  page,
}) => {
  const origin = await openApp(page);
  await disableSnap(page);
  await drawCrossingWalls(page, origin);
  expect((await savedDrawing(page)).entities).toHaveLength(4);

  await page.keyboard.press('v');
  await page.mouse.click(origin.x + 2, origin.y - 40);
  await page.keyboard.down('Shift');
  await page.mouse.click(origin.x + 2, origin.y + 40);
  await page.keyboard.up('Shift');
  await page.keyboard.press('Delete');

  const drawing = await savedDrawing(page);
  expect(drawing.entities).toHaveLength(1);
  const spans = wallSpans(drawing);
  expect(spans[0]!.minX).toBeCloseTo(-100, 0);
  expect(spans[0]!.maxX).toBeCloseTo(100, 0);
});

test('grip-dragging a single wall vertex is rejected with a message and leaves the document unchanged', async ({
  page,
}) => {
  const origin = await openApp(page);
  await disableSnap(page);
  await selectSmartWall(page);
  await page.mouse.click(origin.x - 100, origin.y);
  await page.mouse.click(origin.x + 100, origin.y);
  await page.keyboard.press('Escape');

  await page.keyboard.press('v');
  await page.mouse.click(origin.x, origin.y - 2);
  // Drag the right-end grip (vertex on the drag line) 50 units right.
  await page.mouse.move(origin.x + 100, origin.y);
  await page.mouse.down();
  await page.mouse.move(origin.x + 150, origin.y, { steps: 5 });
  await page.mouse.up();

  // Rejected: localized status message, document unchanged.
  await expect(page.getByText(/canonical wall shape/i).first()).toBeVisible();
  const drawing = await savedDrawing(page);
  expect(drawing.entities).toHaveLength(1);
  const spans = wallSpans(drawing);
  expect(spans[0]!.minX).toBeCloseTo(-100, 0);
  expect(spans[0]!.maxX).toBeCloseTo(100, 0);
});
