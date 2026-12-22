import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { drawAndSelectRectangle, openApp } from './helpers';

test('exports the drawing as an SVG file', async ({ page }) => {
  // Without the File System Access API the app falls back to a download.
  await page.addInitScript(() => {
    delete (window as { showSaveFilePicker?: unknown }).showSaveFilePicker;
  });
  const origin = await openApp(page);
  const rect = await drawAndSelectRectangle(page, origin);
  await page.keyboard.press('Escape');
  // A linear dimension of the bottom edge, below the rectangle.
  await page.keyboard.press('d');
  await page.keyboard.press('d');
  await page.mouse.click(rect.bl.x, rect.bl.y);
  await page.mouse.click(rect.br.x, rect.br.y);
  await page.mouse.click(origin.x, rect.bl.y + 40);

  await page.getByRole('button', { name: 'File', exact: true }).click();
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('menuitem', { name: 'Export SVG...' }).click(),
  ]);
  expect(download.suggestedFilename()).toBe('drawing.svg');
  const svg = readFileSync((await download.path())!, 'utf8');
  expect(svg).toContain('<svg xmlns="http://www.w3.org/2000/svg"');
  expect(svg).toContain('<polygon');
  expect(svg).toContain('>200.00</text>');

  // The file renders on its own; keep a picture for a visual check.
  await page.setContent(svg);
  await expect(page.locator('svg')).toBeVisible();
  await page.locator('svg').screenshot({ path: 'test-results/export.svg.png' });
});
