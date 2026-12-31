import { expect, test } from '@playwright/test';
import { openApp } from './helpers';

test('loads the drawing workspace', async ({ page }) => {
  await page.goto('/');

  await expect(page.locator('canvas.scene')).toBeVisible();
  await expect(page.locator('.statusbar')).toBeVisible();
  await expect(page.locator('[data-group="measure"]')).toHaveCount(0);
  await expect(page.locator('[data-group="symbol"]')).toHaveCount(0);
  await expect(page.locator('[data-group="zoom"]')).toHaveCount(0);
  await expect(page.locator('.group-tool[data-tool="move"]')).toHaveCount(0);
  await expect(page.locator('[data-group="transform"]')).toHaveCount(0);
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

test('Arrange menu and shortcuts zoom by the Graphite factor two', async ({
  page,
}) => {
  await openApp(page);
  const readout = page.locator('.zoom-scale');
  const arrange = page.getByRole('button', { name: 'Arrange', exact: true });
  await expect(readout).toHaveValue('100%');

  await page.keyboard.press('Control+]');
  await expect(readout).toHaveValue('200%');
  await page.keyboard.press('Control+[');
  await expect(readout).toHaveValue('100%');

  await arrange.click();
  await page.getByRole('menuitem', { name: /Zoom in/ }).click();
  await expect(readout).toHaveValue('200%');
  await arrange.click();
  await page.getByRole('menuitem', { name: /Zoom out/ }).click();
  await expect(readout).toHaveValue('100%');
});

test('zoom previous walks back five steps and resets for a new drawing', async ({
  page,
}) => {
  await openApp(page);
  const arrange = page.getByRole('button', { name: 'Arrange', exact: true });
  const previous = page.getByRole('menuitem', {
    name: 'Zoom Previous',
    exact: true,
  });
  const readout = page.locator('.zoom-scale');
  await arrange.click();
  await expect(previous).toBeDisabled();
  await page.keyboard.press('Escape');

  for (let index = 0; index < 6; index++)
    await page.keyboard.press('Control+]');
  await expect(readout).toHaveValue('6400%');
  for (const expected of ['3200%', '1600%', '800%', '400%', '200%']) {
    await arrange.click();
    await expect(previous).toBeEnabled();
    await previous.click();
    await expect(readout).toHaveValue(expected);
  }
  await arrange.click();
  await expect(previous).toBeDisabled();
  await page.keyboard.press('Escape');

  await page.keyboard.press('Control+]');
  await page.keyboard.press('l');
  await page.mouse.click(100, 100);
  await page.mouse.click(200, 200);
  await page.keyboard.press('Control+z');
  await arrange.click();
  await expect(previous).toBeEnabled();
  await page.keyboard.press('Escape');

  await page.getByRole('button', { name: 'File', exact: true }).click();
  await page.getByRole('menuitem', { name: 'New', exact: true }).click();
  await arrange.click();
  await expect(previous).toBeDisabled();
});
