import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import type { ScattoCadDocument } from '../../src/core/storage/DocumentSchema';
import { helpLine, openApp } from './helpers';

// Smart wall merge/trim through the real UI (mouse input, saved .scatto file).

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

async function selectSmartWall(page: Page) {
  await page.locator('[data-group="line"] .subpalette-arrow').click();
  await page.locator('[data-tool="smartWall"]').click();
}

const xs = (drawing: ScattoCadDocument) =>
  drawing.entities.flatMap((e) =>
    e.type === 'polyline' ? e.vertices.map((v) => v.x) : [],
  );

test('chained collinear walls merge into one entity', async ({ page }) => {
  const origin = await openApp(page);
  await selectSmartWall(page);
  await expect(helpLine(page)).toContainText('choose the first point');
  await expect(helpLine(page)).toContainText('enter thickness');
  // Three clicks on exactly the same screen row: world y is identical.
  await page.mouse.click(origin.x - 150, origin.y);
  await expect(helpLine(page)).toContainText('choose the next point');
  await expect(helpLine(page)).toContainText('flip wall side');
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

const wallSpans = (drawing: ScattoCadDocument) =>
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

/** Selects both stubs of the crossing vertical wall (body sits right of the drag line). */
async function selectCrossingWallStubs(
  page: Page,
  origin: { x: number; y: number },
) {
  await page.keyboard.press('v');
  await page.mouse.click(origin.x + 2, origin.y - 40);
  await page.keyboard.down('Shift');
  await page.mouse.click(origin.x + 2, origin.y + 40);
  await page.keyboard.up('Shift');
}

test('deleting the crossed wall regrows the trimmed neighbor without a gap, one undo restores all', async ({
  page,
}) => {
  const origin = await openApp(page);
  await disableSnap(page);
  await drawCrossingWalls(page, origin);
  expect((await savedDrawing(page)).entities).toHaveLength(4);

  // Select both pieces of the horizontal (crossed) wall, then delete them.
  await page.keyboard.press('v');
  await page.mouse.click(origin.x - 50, origin.y - 2);
  await page.keyboard.down('Shift');
  await page.mouse.click(origin.x + 50, origin.y - 2);
  await page.keyboard.up('Shift');
  await page.keyboard.press('Delete');

  // The vertical wall regrows to its full source: one wall, no gap.
  let drawing = await savedDrawing(page);
  expect(drawing.entities).toHaveLength(1);
  const spans = wallSpans(drawing);
  expect(spans[0]!.minX).toBeCloseTo(0, 0);
  expect(spans[0]!.maxX).toBeCloseTo(5, 0);
  expect(spans[0]!.minY).toBeCloseTo(-80, 0);
  expect(spans[0]!.maxY).toBeCloseTo(80, 0);

  // Exactly one undo step restores the whole prior state (4 entities).
  await page.keyboard.press('Control+z');
  drawing = await savedDrawing(page);
  expect(drawing.entities).toHaveLength(4);
});

test('rotating a trimmed wall away regrows the full source, one undo restores all', async ({
  page,
}) => {
  const origin = await openApp(page);
  await disableSnap(page);
  await drawCrossingWalls(page, origin);
  await selectCrossingWallStubs(page, origin);

  // Rotate 180° around world (300, 0): base click, then direction click.
  await page.keyboard.press('Shift+R');
  await page.mouse.click(origin.x + 300, origin.y);
  await page.mouse.click(origin.x + 200, origin.y);

  let drawing = await savedDrawing(page);
  expect(drawing.entities).toHaveLength(2);
  const spans = wallSpans(drawing);
  // The crossed wall re-merges into one piece.
  const horizontal = spans.find((s) => s.maxX - s.minX > 150)!;
  expect(horizontal.minX).toBeCloseTo(-100, 0);
  expect(horizontal.maxX).toBeCloseTo(100, 0);
  // The rotated wall regrows to its full source at the new position.
  const vertical = spans.find((s) => s !== horizontal)!;
  expect(vertical.minX).toBeCloseTo(595, 0);
  expect(vertical.maxX).toBeCloseTo(600, 0);
  expect(vertical.minY).toBeCloseTo(-80, 0);
  expect(vertical.maxY).toBeCloseTo(80, 0);

  await page.keyboard.press('Control+z');
  drawing = await savedDrawing(page);
  expect(drawing.entities).toHaveLength(4);
});

test('mirroring a trimmed wall away regrows the full source with flipped offset and unchanged thickness', async ({
  page,
}) => {
  const origin = await openApp(page);
  await disableSnap(page);
  await drawCrossingWalls(page, origin);
  await selectCrossingWallStubs(page, origin);

  // Mirror across the vertical line x=300 (two axis clicks).
  await page.keyboard.press('Shift+M');
  await page.mouse.click(origin.x + 300, origin.y - 100);
  await page.mouse.click(origin.x + 300, origin.y + 100);

  const drawing = await savedDrawing(page);
  expect(drawing.entities).toHaveLength(2);
  const spans = wallSpans(drawing);
  const horizontal = spans.find((s) => s.maxX - s.minX > 150)!;
  expect(horizontal.minX).toBeCloseTo(-100, 0);
  expect(horizontal.maxX).toBeCloseTo(100, 0);
  const vertical = spans.find((s) => s !== horizontal)!;
  expect(vertical.minX).toBeCloseTo(595, 0);
  expect(vertical.maxX).toBeCloseTo(600, 0);
  expect(vertical.minY).toBeCloseTo(-80, 0);
  expect(vertical.maxY).toBeCloseTo(80, 0);
  // Thickness unchanged, offset flipped to the other side of the axis.
  const wall = drawing.entities.find(
    (e) =>
      e.type === 'polyline' &&
      e.wallThickness !== undefined &&
      Math.min(...e.vertices.map((v) => v.x)) > 500,
  )!;
  if (wall.type === 'polyline') {
    expect(wall.wallThickness).toBeCloseTo(5, 0);
    expect(wall.wallSources?.[0]!.offset.x).toBeCloseTo(-5, 0);
  }
});

test('Ctrl+rotate copies the wall: originals stay, copies resolve like new walls, one undo removes them', async ({
  page,
}) => {
  const origin = await openApp(page);
  await disableSnap(page);
  await drawCrossingWalls(page, origin);
  await selectCrossingWallStubs(page, origin);

  // Rotate 180° around world (300, 0) with Ctrl held: copy mode.
  await page.keyboard.press('Shift+R');
  await page.mouse.click(origin.x + 300, origin.y);
  await page.keyboard.down('Control');
  await page.mouse.click(origin.x + 200, origin.y);
  await page.keyboard.up('Control');

  let drawing = await savedDrawing(page);
  // 4 original walls untouched + the copies resolved like new walls: at this
  // zoom the 6 px merge tolerance bridges the thickness-sized gap between the
  // two collinear copies, so they fuse into one wall (draw-commit semantics).
  expect(drawing.entities).toHaveLength(5);
  const spans = wallSpans(drawing);
  // Originals keep their positions (crossing still resolved): two horizontal
  // pieces and two vertical stubs at the old location.
  expect(
    spans.filter((s) => s.minY >= 0 && s.maxY <= 5 && s.maxX - s.minX > 50),
  ).toHaveLength(2);
  expect(
    spans.filter((s) => s.minX >= 0 && s.maxX <= 5 && s.minX < 500),
  ).toHaveLength(2);
  // The fused copy sits at the rotated position, full source height.
  const copies = spans.filter((s) => s.minX > 500);
  expect(copies).toHaveLength(1);
  expect(copies[0]!.minX).toBeCloseTo(595, 0);
  expect(copies[0]!.maxX).toBeCloseTo(600, 0);
  expect(copies[0]!.minY).toBeCloseTo(-80, 0);
  expect(copies[0]!.maxY).toBeCloseTo(80, 0);
  const copy = drawing.entities.find(
    (e) =>
      e.type === 'polyline' && Math.min(...e.vertices.map((v) => v.x)) > 500,
  )!;
  if (copy.type === 'polyline') {
    // Both copies keep their own fresh sources through the merge.
    expect(copy.wallSources).toHaveLength(2);
  }

  await page.keyboard.press('Control+z');
  drawing = await savedDrawing(page);
  expect(drawing.entities).toHaveLength(4);
});

test('Ctrl+move copies a wall into a crossing like a new wall, one undo restores all', async ({
  page,
}) => {
  const origin = await openApp(page);
  await disableSnap(page);
  await selectSmartWall(page);
  await page.mouse.click(origin.x - 100, origin.y);
  await page.mouse.click(origin.x + 100, origin.y);
  await page.keyboard.press('Escape');
  await page.mouse.click(origin.x + 300, origin.y - 80);
  await page.mouse.click(origin.x + 300, origin.y + 80);
  await page.keyboard.press('Escape');

  const before = await savedDrawing(page);
  expect(before.entities).toHaveLength(2);
  const sourceBefore = before.entities.find(
    (entity) =>
      entity.type === 'polyline' &&
      Math.min(...entity.vertices.map((vertex) => vertex.x)) > 250,
  )!;

  await page.keyboard.press('v');
  await page.mouse.click(origin.x + 302, origin.y);
  await page.keyboard.press('m');
  await page.mouse.click(origin.x + 302, origin.y);
  await page.keyboard.down('Control');
  await page.mouse.click(origin.x + 2, origin.y);
  await page.keyboard.up('Control');

  let drawing = await savedDrawing(page);
  expect(drawing.entities).toHaveLength(5);
  expect(
    drawing.entities.find((entity) => entity.id === sourceBefore.id),
  ).toEqual(sourceBefore);
  const spans = wallSpans(drawing);
  expect(spans.filter((span) => span.minX > 250)).toHaveLength(1);
  expect(
    spans.filter(
      (span) => span.minX >= -5 && span.maxX <= 5 && span.maxY - span.minY > 20,
    ),
  ).toHaveLength(2);

  await page.keyboard.press('Control+z');
  drawing = await savedDrawing(page);
  expect(drawing.entities).toEqual(before.entities);
});

test('Esc before a move-copy commit creates neither copy nor history', async ({
  page,
}) => {
  const origin = await openApp(page);
  await disableSnap(page);
  await selectSmartWall(page);
  await page.mouse.click(origin.x - 100, origin.y);
  await page.mouse.click(origin.x + 100, origin.y);
  await page.keyboard.press('Escape');
  const before = await savedDrawing(page);

  await page.keyboard.press('v');
  await page.mouse.click(origin.x, origin.y - 2);
  await page.keyboard.press('m');
  await page.mouse.click(origin.x, origin.y - 2);
  await page.keyboard.press('Escape');

  const after = await savedDrawing(page);
  expect(after.entities).toEqual(before.entities);
  await page.keyboard.press('Control+z');
  const undone = await savedDrawing(page);
  expect(undone.entities).toHaveLength(0);
});

test('deleting a layer containing a smart wall is rejected without changes', async ({
  page,
}) => {
  const origin = await openApp(page);
  await disableSnap(page);
  await page.getByRole('button', { name: 'Layers', exact: true }).click();
  await page.getByRole('button', { name: 'New Layer', exact: true }).click();
  const layerId = await page
    .locator('.layer-row.active-layer')
    .getAttribute('data-layer-id');
  expect(layerId).toBeTruthy();
  await page.keyboard.press('Escape');

  await selectSmartWall(page);
  await page.mouse.click(origin.x - 100, origin.y);
  await page.mouse.click(origin.x + 100, origin.y);
  await page.keyboard.press('Escape');

  await page.getByRole('button', { name: 'Layers', exact: true }).click();
  const row = page.locator(`.layer-row[data-layer-id="${layerId}"]`);
  await row.hover();
  await row.locator('.layer-remove').click();
  await expect(page.locator('.status-message')).toHaveText(
    'A layer containing Smart Walls cannot be deleted; nothing was changed.',
  );
  await expect(row).toBeVisible();

  const drawing = await savedDrawing(page);
  expect(drawing.layers.some((layer) => layer.id === layerId)).toBe(true);
  expect(drawing.entities).toHaveLength(1);
  expect(drawing.entities[0]!.layerId).toBe(layerId);
});

test('a fully absorbed wall creates no document change or undo step', async ({
  page,
}) => {
  const origin = await openApp(page);
  await disableSnap(page);
  await selectSmartWall(page);
  for (let index = 0; index < 2; index++) {
    await page.mouse.click(origin.x - 100, origin.y);
    await page.mouse.click(origin.x + 100, origin.y);
    await page.keyboard.press('Escape');
  }
  await expect(page.locator('.status-message')).toHaveText(
    'Wall lies entirely within an existing wall - nothing added',
  );
  expect((await savedDrawing(page)).entities).toHaveLength(1);

  // One undo removes the original wall. The absorbed duplicate added no step.
  await page.keyboard.press('Control+z');
  expect((await savedDrawing(page)).entities).toHaveLength(0);
});
