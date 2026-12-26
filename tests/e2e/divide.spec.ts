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
  await page.keyboard.press('r');
  await page.mouse.click(origin.x - 60, origin.y + 40);
  await page.mouse.click(origin.x + 60, origin.y - 40);
  await page.keyboard.press('v');
  // Select the rectangle on its left edge, then right-click the same edge.
  const edge = { x: origin.x - 60, y: origin.y };
  await page.mouse.click(edge.x, edge.y);

  const dialog = await openDivideDialog(page, edge);
  await dialog.getByRole('spinbutton').fill('2');
  await dialog.getByRole('button', { name: 'OK' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.locator('.status-message')).toHaveText(
    'Divide supports lines, open polylines and arcs only.',
  );
  const drawing = await savedDrawing(page);
  expect(drawing.entities).toHaveLength(1);
  expect(drawing.entities[0]!.type).toBe('rectangle');
});
