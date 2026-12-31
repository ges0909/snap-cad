import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import type { SnapCadDocument } from '../../src/core/storage/DocumentSchema';
import { openApp } from './helpers';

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

async function openSymbolDialog(page: Page) {
  await page.locator('.group-tool[data-tool="symbol"]').click();
  const dialog = page.getByRole('dialog', { name: 'Insert symbol' });
  await expect(dialog).toBeVisible();
  return dialog;
}

test('symbol tool places repeated grouped geometry with rotation and one undo per placement', async ({
  page,
}) => {
  const origin = await openApp(page);
  const dialog = await openSymbolDialog(page);
  await dialog.getByLabel('Symbol type', { exact: true }).selectOption('door');
  await dialog.getByLabel('Symbol width', { exact: true }).fill('100mm');
  await dialog.getByLabel('Symbol rotation (deg)').fill('90');
  await dialog.getByRole('button', { name: 'Apply' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.locator('.status-message')).toHaveText(
    'Click in the drawing to place the symbol; further clicks place copies.',
  );

  await page.mouse.click(origin.x, origin.y);
  await page.mouse.click(origin.x + 200, origin.y);
  const drawing = await savedDrawing(page);
  expect(drawing.entities).toHaveLength(6);
  const groupIds = new Set(drawing.entities.map((entity) => entity.groupId));
  expect(groupIds.size).toBe(2);
  for (const groupId of groupIds) {
    expect(
      drawing.entities.filter((entity) => entity.groupId === groupId),
    ).toHaveLength(3);
  }
  const arcs = drawing.entities.filter((entity) => entity.type === 'arc');
  expect(arcs).toHaveLength(2);
  for (const arc of arcs) {
    expect(arc.radius).toBeCloseTo(100, 6);
    expect(arc.startAngle).toBeCloseTo(Math.PI / 2, 6);
    expect(arc.endAngle).toBeCloseTo(Math.PI, 6);
  }

  await page.keyboard.press('Control+z');
  expect((await savedDrawing(page)).entities).toHaveLength(3);
  await page.keyboard.press('Control+z');
  expect((await savedDrawing(page)).entities).toHaveLength(0);
});

test('invalid symbol values keep the dialog open and create no document changes', async ({
  page,
}) => {
  await openApp(page);
  const dialog = await openSymbolDialog(page);
  await dialog.getByLabel('Symbol width', { exact: true }).fill('0');
  await dialog.getByRole('button', { name: 'Apply' }).click();
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('alert')).toHaveText(
    'Enter a positive width and a valid angle.',
  );
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  expect((await savedDrawing(page)).entities).toHaveLength(0);
});
