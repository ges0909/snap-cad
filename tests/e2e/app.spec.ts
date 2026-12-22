import { expect, test } from '@playwright/test';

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
