import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import type { ScattoCadDocument } from '../../src/core/storage/DocumentSchema';
import { fileMenu, openApp } from './helpers';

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

test('fractional display setting persists in the drawing file', async ({
  page,
}) => {
  await openApp(page);
  // Fresh drawings use decimal display.
  expect((await savedDrawing(page)).drawingSettings).not.toHaveProperty(
    'dimensionFractionDenominator',
  );

  await fileMenu(page, 'Drawing...');
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await dialog
    .getByLabel('Fractional display', { exact: true })
    .selectOption('16');
  await page.keyboard.press('Escape');
  await expect(dialog).not.toBeVisible();

  const drawing = await savedDrawing(page);
  expect(drawing.drawingSettings?.dimensionFractionDenominator).toBe(16);

  // Back to decimal removes the setting again.
  await fileMenu(page, 'Drawing...');
  await page
    .getByRole('dialog')
    .getByLabel('Fractional display', { exact: true })
    .selectOption('');
  await page.keyboard.press('Escape');
  expect((await savedDrawing(page)).drawingSettings).not.toHaveProperty(
    'dimensionFractionDenominator',
  );
});
