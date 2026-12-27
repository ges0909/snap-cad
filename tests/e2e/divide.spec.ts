import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import type { SnapCadDocument } from '../../src/core/storage/DocumentSchema';
import { openApp, type Point } from './helpers';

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

async function openDivideDialog(page: Page, at: Point) {
  await page.mouse.click(at.x, at.y, { button: 'right' });
  await page.getByRole('menuitem', { name: /Divide into equal parts/ }).click();
  const dialog = page.getByRole('dialog', {
    name: 'Divide into equal parts',
  });
  await expect(dialog).toBeVisible();
  return dialog;
}

const lineLengths = (drawing: SnapCadDocument): number[] =>
  drawing.entities.flatMap((entity) =>
    entity.type === 'line'
      ? [
          Math.hypot(
            entity.end.x - entity.start.x,
            entity.end.y - entity.start.y,
          ),
        ]
      : [],
  );

test('selection -> Divide… -> count -> OK splits a line into equal parts', async ({
  page,
}) => {
  const origin = await openApp(page);
  await drawAndSelectLine(page, origin);
  const originalLength = lineLengths(await savedDrawing(page))[0]!;

  const dialog = await openDivideDialog(page, origin);
  await dialog.getByRole('spinbutton').fill('3');
  await dialog.getByRole('button', { name: 'OK' }).click();
  await expect(dialog).toBeHidden();
  // Equal parts can render pixel-identical to the original line, so the
  // command confirms itself in the message line.
  await expect(page.locator('.status-message')).toHaveText(
    'Selection divided into equal parts.',
  );

  const divided = await savedDrawing(page);
  expect(divided.entities).toHaveLength(3);
  const lengths = lineLengths(divided);
  expect(lengths).toHaveLength(3);
  for (const length of lengths) expect(length).toBeCloseTo(lengths[0]!, 6);
  // Equal parts keep the total length.
  expect(lengths.reduce((sum, length) => sum + length, 0)).toBeCloseTo(
    originalLength,
    6,
  );

  // The fragments are contiguous.
  const lines = divided.entities.filter((entity) => entity.type === 'line');
  const sorted = [...lines].sort((a, b) => a.start.x - b.start.x);
  for (let index = 0; index < sorted.length - 1; index++) {
    expect(sorted[index]!.end.x).toBeCloseTo(sorted[index + 1]!.start.x, 6);
    expect(sorted[index]!.end.y).toBeCloseTo(sorted[index + 1]!.start.y, 6);
  }

  // Exactly one undo step restores the original line; redo re-applies.
  await page.keyboard.press('Control+z');
  expect((await savedDrawing(page)).entities).toHaveLength(1);
  await page.keyboard.press('Control+Shift+z');
  expect((await savedDrawing(page)).entities).toHaveLength(3);
});

test('Enter in the count field confirms like OK', async ({ page }) => {
  const origin = await openApp(page);
  await drawAndSelectLine(page, origin);
  const dialog = await openDivideDialog(page, origin);
  await dialog.getByRole('spinbutton').fill('2');
  await page.keyboard.press('Enter');
  await expect(dialog).toBeHidden();
  expect((await savedDrawing(page)).entities).toHaveLength(2);
});

test('Enter on Cancel closes without applying', async ({ page }) => {
  const origin = await openApp(page);
  await drawAndSelectLine(page, origin);
  const before = await savedDrawing(page);
  const dialog = await openDivideDialog(page, origin);
  await dialog.getByRole('spinbutton').fill('3');
  await dialog.getByRole('button', { name: 'Cancel' }).focus();
  await page.keyboard.press('Enter');
  await expect(dialog).toBeHidden();
  expect((await savedDrawing(page)).entities).toEqual(before.entities);
});

test('Cancel and Escape close the dialog without changing the document', async ({
  page,
}) => {
  const origin = await openApp(page);
  await drawAndSelectLine(page, origin);
  const before = await savedDrawing(page);

  const dialog = await openDivideDialog(page, origin);
  await dialog.getByRole('spinbutton').fill('4');
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(dialog).toBeHidden();
  expect((await savedDrawing(page)).entities).toEqual(before.entities);

  const reopened = await openDivideDialog(page, origin);
  await reopened.getByRole('spinbutton').fill('5');
  await page.keyboard.press('Escape');
  await expect(reopened).toBeHidden();
  expect((await savedDrawing(page)).entities).toEqual(before.entities);
});

test('an invalid count shows an error and leaves the document unchanged', async ({
  page,
}) => {
  const origin = await openApp(page);
  await drawAndSelectLine(page, origin);
  const dialog = await openDivideDialog(page, origin);
  await dialog.getByRole('spinbutton').fill('1');
  await dialog.getByRole('button', { name: 'OK' }).click();
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText(/whole number/)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  expect((await savedDrawing(page)).entities).toHaveLength(1);
});

test('an unsupported type is rejected with a localized message', async ({
  page,
}) => {
  const origin = await openApp(page);
  // Ellipse via the tool rail subpalette (no hotkey): center, then the
  // bounding-rectangle corner.
  await page.locator('[data-group="ellipse"] .subpalette-arrow').click();
  await page.locator('[data-tool="ellipse-center2Point"]').click();
  await page.mouse.click(origin.x, origin.y);
  await page.mouse.click(origin.x + 80, origin.y + 50);
  await page.keyboard.press('v');
  // Select the ellipse on its rightmost point, then right-click the same spot.
  const edge = { x: origin.x + 80, y: origin.y };
  await page.mouse.click(edge.x, edge.y);

  const dialog = await openDivideDialog(page, edge);
  await dialog.getByRole('spinbutton').fill('2');
  await dialog.getByRole('button', { name: 'OK' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.locator('.status-message')).toHaveText(
    'Divide supports lines, polylines, arcs, rectangles and circles. Ellipses cannot be divided.',
  );
  const drawing = await savedDrawing(page);
  expect(drawing.entities).toHaveLength(1);
  expect(drawing.entities[0]!.type).toBe('ellipse');
});

test('selection -> Divide… splits a rectangle along its perimeter', async ({
  page,
}) => {
  const origin = await openApp(page);
  await page.keyboard.press('r');
  await page.mouse.click(origin.x - 60, origin.y + 40);
  await page.mouse.click(origin.x + 60, origin.y - 40);
  await page.keyboard.press('v');
  const edge = { x: origin.x - 60, y: origin.y };
  await page.mouse.click(edge.x, edge.y);

  const before = await savedDrawing(page);
  const original = before.entities[0]!;
  if (original.type !== 'rectangle') throw new Error('expected a rectangle');
  const perimeter = 2 * (original.width + original.height);

  const dialog = await openDivideDialog(page, edge);
  await dialog.getByRole('spinbutton').fill('4');
  await dialog.getByRole('button', { name: 'OK' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.locator('.status-message')).toHaveText(
    'Selection divided into equal parts.',
  );

  const divided = await savedDrawing(page);
  expect(divided.entities).toHaveLength(4);
  for (const entity of divided.entities) {
    expect(['line', 'polyline']).toContain(entity.type);
  }
  // Equal arc lengths along the perimeter, covering it exactly once.
  const lengths = divided.entities.map((entity) =>
    entity.type === 'line'
      ? Math.hypot(entity.end.x - entity.start.x, entity.end.y - entity.start.y)
      : entity.type === 'polyline'
        ? entity.vertices.reduce(
            (sum, vertex, index) =>
              index === 0
                ? 0
                : sum +
                  Math.hypot(
                    vertex.x - entity.vertices[index - 1]!.x,
                    vertex.y - entity.vertices[index - 1]!.y,
                  ),
            0,
          )
        : Number.NaN,
  );
  for (const length of lengths) expect(length).toBeCloseTo(perimeter / 4, 6);
  expect(lengths.reduce((sum, length) => sum + length, 0)).toBeCloseTo(
    perimeter,
    6,
  );
  // Contiguous fragments in order.
  const ends = divided.entities.map((entity) =>
    entity.type === 'line'
      ? { start: entity.start, end: entity.end }
      : entity.type === 'polyline'
        ? {
            start: entity.vertices[0]!,
            end: entity.vertices[entity.vertices.length - 1]!,
          }
        : { start: { x: NaN, y: NaN }, end: { x: NaN, y: NaN } },
  );
  for (let index = 0; index < ends.length; index++) {
    const next = ends[(index + 1) % ends.length]!;
    expect(ends[index]!.end.x).toBeCloseTo(next.start.x, 6);
    expect(ends[index]!.end.y).toBeCloseTo(next.start.y, 6);
  }

  // Exactly one undo step restores the rectangle; redo re-applies.
  await page.keyboard.press('Control+z');
  const undone = await savedDrawing(page);
  expect(undone.entities).toHaveLength(1);
  expect(undone.entities[0]!.type).toBe('rectangle');
  await page.keyboard.press('Control+Shift+z');
  expect((await savedDrawing(page)).entities).toHaveLength(4);
});

test('selection -> Divide… splits a circle into equal arcs', async ({
  page,
}) => {
  const origin = await openApp(page);
  await page.keyboard.press('c');
  await page.mouse.click(origin.x, origin.y);
  await page.mouse.click(origin.x + 100, origin.y);
  await page.keyboard.press('v');
  const edge = { x: origin.x + 100, y: origin.y };
  await page.mouse.click(edge.x, edge.y);

  const before = await savedDrawing(page);
  const original = before.entities[0]!;
  if (original.type !== 'circle') throw new Error('expected a circle');

  const dialog = await openDivideDialog(page, edge);
  await dialog.getByRole('spinbutton').fill('2');
  await dialog.getByRole('button', { name: 'OK' }).click();
  await expect(dialog).toBeHidden();

  const divided = await savedDrawing(page);
  expect(divided.entities).toHaveLength(2);
  const TAU = Math.PI * 2;
  const norm = (value: number) => ((value % TAU) + TAU) % TAU;
  let covered = 0;
  for (const entity of divided.entities) {
    if (entity.type !== 'arc') throw new Error('expected arc fragments');
    expect(entity.center).toEqual(original.center);
    expect(entity.radius).toBeCloseTo(original.radius, 6);
    expect(entity.counterClockwise).toBe(true);
    const sweep = norm(entity.endAngle - entity.startAngle);
    expect(sweep).toBeCloseTo(Math.PI, 6);
    expect(sweep).toBeGreaterThan(0);
    covered += sweep;
  }
  expect(covered).toBeCloseTo(TAU, 6);

  // Exactly one undo step restores the circle; redo re-applies.
  await page.keyboard.press('Control+z');
  const undone = await savedDrawing(page);
  expect(undone.entities).toHaveLength(1);
  expect(undone.entities[0]!.type).toBe('circle');
  await page.keyboard.press('Control+Shift+z');
  expect((await savedDrawing(page)).entities).toHaveLength(2);
});

test('selection -> Divide… splits a closed polyline along its perimeter', async ({
  page,
}) => {
  const origin = await openApp(page);
  // Parallelogram via the tool rail subpalette: three corners make a closed
  // four-vertex polyline.
  await page.locator('[data-group="polygon"] .subpalette-arrow').click();
  await page.locator('[data-tool="parallelogram"]').click();
  const a = { x: origin.x - 100, y: origin.y + 60 };
  const b = { x: origin.x + 100, y: origin.y + 60 };
  const c = { x: origin.x + 140, y: origin.y - 60 };
  await page.mouse.click(a.x, a.y);
  await page.mouse.click(b.x, b.y);
  await page.mouse.click(c.x, c.y);
  await page.keyboard.press('v');
  const edge = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  await page.mouse.click(edge.x, edge.y);

  const before = await savedDrawing(page);
  const original = before.entities[0]!;
  if (original.type !== 'polyline' || !original.closed)
    throw new Error('expected a closed polyline');
  const perimeter = original.vertices.reduce(
    (sum, vertex, index) =>
      sum +
      Math.hypot(
        vertex.x - original.vertices[(index + 1) % original.vertices.length]!.x,
        vertex.y - original.vertices[(index + 1) % original.vertices.length]!.y,
      ),
    0,
  );

  const dialog = await openDivideDialog(page, edge);
  await dialog.getByRole('spinbutton').fill('2');
  await dialog.getByRole('button', { name: 'OK' }).click();
  await expect(dialog).toBeHidden();

  const divided = await savedDrawing(page);
  expect(divided.entities).toHaveLength(2);
  let total = 0;
  for (const entity of divided.entities) {
    if (entity.type !== 'polyline') throw new Error('expected polylines');
    expect(entity.closed).toBe(false);
    total += entity.vertices.reduce(
      (sum, vertex, index) =>
        index === 0
          ? 0
          : sum +
            Math.hypot(
              vertex.x - entity.vertices[index - 1]!.x,
              vertex.y - entity.vertices[index - 1]!.y,
            ),
      0,
    );
  }
  expect(total).toBeCloseTo(perimeter, 6);
  // Contiguous: the second fragment starts where the first ends, and the
  // last one ends back at the original first vertex.
  const first = divided.entities[0]!;
  const second = divided.entities[1]!;
  if (first.type !== 'polyline' || second.type !== 'polyline')
    throw new Error('expected polylines');
  const firstEnd = first.vertices[first.vertices.length - 1]!;
  expect(second.vertices[0]!.x).toBeCloseTo(firstEnd.x, 6);
  expect(second.vertices[0]!.y).toBeCloseTo(firstEnd.y, 6);
  const lastEnd = second.vertices[second.vertices.length - 1]!;
  expect(lastEnd.x).toBeCloseTo(original.vertices[0]!.x, 6);
  expect(lastEnd.y).toBeCloseTo(original.vertices[0]!.y, 6);

  // Exactly one undo step restores the closed polyline; redo re-applies.
  await page.keyboard.press('Control+z');
  const undone = await savedDrawing(page);
  expect(undone.entities).toHaveLength(1);
  expect(undone.entities[0]!.type).toBe('polyline');
  await page.keyboard.press('Control+Shift+z');
  expect((await savedDrawing(page)).entities).toHaveLength(2);
});
