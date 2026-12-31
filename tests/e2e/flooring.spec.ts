import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import type { ScattoCadDocument } from '../../src/core/storage/DocumentSchema';
import { drawAndSelectRectangle, openApp, type Point } from './helpers';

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

async function openFlooringDialog(page: Page, at: Point) {
  await page.mouse.click(at.x, at.y, { button: 'right' });
  await page.getByRole('menuitem', { name: /Flooring grid/ }).click();
  const dialog = page.getByRole('dialog', { name: 'Flooring grid' });
  await expect(dialog).toBeVisible();
  return dialog;
}

test('rectangle -> Flooring grid creates clipped, jointed and staggered tiles in one undo step', async ({
  page,
}) => {
  const origin = await openApp(page);
  const corners = await drawAndSelectRectangle(page, origin);
  const dialog = await openFlooringDialog(page, {
    x: origin.x,
    y: corners.bl.y,
  });
  await expect(dialog).toContainText(
    'One editable rectangle per grid. For L-shaped rooms, floor each rectangular part separately.',
  );
  await expect(dialog).toContainText(
    'Tiles are independent. After changing the boundary, delete the old grid and create it again.',
  );
  await dialog.getByLabel('Tile / panel width').fill('50mm');
  await dialog.getByLabel('Tile / panel height').fill('25mm');
  await dialog.getByLabel('Joint width').fill('2mm');
  await dialog.getByLabel('Alternate row offset').fill('25mm');
  await dialog.getByRole('button', { name: 'Apply' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.locator('.status-message')).toHaveText(
    'Flooring grid created; the boundary and tiles are selected together.',
  );

  const drawing = await savedDrawing(page);
  expect(drawing.entities).toHaveLength(19);
  const parent = drawing.entities[0]!;
  if (parent.type !== 'rectangle') throw new Error('expected parent rectangle');
  expect(parent.width).toBeCloseTo(200, 6);
  expect(parent.height).toBeCloseTo(100, 6);
  const tiles = drawing.entities.slice(1);
  expect(tiles.every((entity) => entity.type === 'rectangle')).toBe(true);
  const expectedWidths = [
    50, 50, 50, 44, 25, 50, 50, 50, 17, 50, 50, 50, 44, 25, 50, 50, 50, 17,
  ];
  const rowStarts = [0, 4, 9, 13];
  const rowEnds = [4, 9, 13, 18];
  const rowHeights = [25, 25, 25, 19];
  tiles.forEach((entity, index) => {
    if (entity.type !== 'rectangle') throw new Error('expected tile rectangle');
    expect(entity.width).toBeCloseTo(expectedWidths[index]!, 6);
    expect(entity.layerId).toBe(parent.layerId);
    expect(entity.groupId).toBeUndefined();
    expect(entity.locked).toBeUndefined();
    const row = rowStarts.findIndex(
      (start, rowIndex) => index >= start && index < rowEnds[rowIndex]!,
    );
    expect(entity.height).toBeCloseTo(rowHeights[row]!, 6);
    expect(entity.origin.y).toBeCloseTo(parent.origin.y + row * 27, 6);
  });

  await page.keyboard.press('Control+z');
  expect((await savedDrawing(page)).entities).toHaveLength(1);
  await page.keyboard.press('Control+Shift+z');
  expect((await savedDrawing(page)).entities).toHaveLength(19);
});

test('invalid flooring values keep the dialog open and leave the document unchanged', async ({
  page,
}) => {
  const origin = await openApp(page);
  const corners = await drawAndSelectRectangle(page, origin);
  const before = await savedDrawing(page);
  const dialog = await openFlooringDialog(page, {
    x: origin.x,
    y: corners.bl.y,
  });
  await dialog.getByLabel('Tile / panel width').fill('0');
  await dialog.getByRole('button', { name: 'Apply' }).click();
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('alert')).toHaveText(
    'Enter positive tile dimensions and non-negative joint and offset values.',
  );
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  expect((await savedDrawing(page)).entities).toEqual(before.entities);
});

test('a locked rectangle disables the flooring command', async ({ page }) => {
  const origin = await openApp(page);
  const corners = await drawAndSelectRectangle(page, origin);
  const bottom = { x: origin.x, y: corners.bl.y };
  await page.mouse.click(bottom.x, bottom.y, { button: 'right' });
  await page.getByRole('menuitem', { name: 'Lock', exact: true }).click();
  await page.mouse.click(bottom.x, bottom.y, { button: 'right' });
  await expect(
    page.getByRole('menuitem', { name: /Flooring grid/ }),
  ).toBeDisabled();
});
