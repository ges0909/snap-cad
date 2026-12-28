import { expect, test } from '@playwright/test';
import { openApp } from './helpers';

test('loads the drawing workspace', async ({ page }) => {
  await page.goto('/');

  await expect(page.locator('canvas.scene')).toBeVisible();
  await expect(page.locator('.statusbar')).toBeVisible();
});

test('toggles grid visibility', async ({ page }) => {
  await page.goto('/');

  const toggle = page.getByRole('button', { name: 'Grid', exact: true });
  const drawingArea = page.locator('.drawing-area');

  await expect(toggle).toHaveAttribute('aria-pressed', 'true');
  await expect(drawingArea).toHaveClass(/grid-visible/);

  await toggle.click();

  await expect(toggle).toHaveAttribute('aria-pressed', 'false');
  await expect(drawingArea).not.toHaveClass(/grid-visible/);

  await toggle.click();

  await expect(toggle).toHaveAttribute('aria-pressed', 'true');
  await expect(drawingArea).toHaveClass(/grid-visible/);
});

test('zoom previous walks back five steps and resets for a new drawing', async ({
  page,
}) => {
  await openApp(page);
  const previous = page.getByRole('button', {
    name: 'Zoom Previous',
    exact: true,
  });
  const zoomIn = page.getByRole('button', { name: 'Zoom in', exact: true });
  const readout = page.locator('.zoom-readout');
  await expect(previous).toBeDisabled();

  for (let index = 0; index < 6; index++) await zoomIn.click();
  await expect(readout).toHaveText('299%');
  await expect(previous).toBeEnabled();
  for (const expected of ['249%', '207%', '173%', '144%', '120%']) {
    await previous.click();
    await expect(readout).toHaveText(expected);
  }
  await expect(previous).toBeDisabled();

  await zoomIn.click();
  await expect(previous).toBeEnabled();
  await page.keyboard.press('l');
  await page.mouse.click(100, 100);
  await page.mouse.click(200, 200);
  await page.keyboard.press('Control+z');
  await expect(previous).toBeEnabled();

  await page.getByRole('button', { name: 'File', exact: true }).click();
  await page.getByRole('menuitem', { name: 'New', exact: true }).click();
  await expect(previous).toBeDisabled();
});
