import { expect, test } from '@playwright/test';

test('shows the getting-started card once and again from the help menu', async ({
  page,
}) => {
  await page.goto('/');
  const card = page.getByRole('dialog', { name: 'Getting started' });
  await expect(card).toBeVisible();
  await expect(card).toContainText('Tab switches the field');

  // The drawing stays usable while the card is open.
  await page.keyboard.press('r');
  await expect(page.locator('.help-line')).toContainText('set first corner');

  await card.getByRole('button', { name: 'Got it' }).click();
  await expect(card).toHaveCount(0);
  // Preferences are saved shortly after the change.
  await page.waitForTimeout(500);
  await page.reload();
  await expect(page.locator('canvas.scene')).toBeVisible();
  await expect(card).toHaveCount(0);

  await page.getByRole('button', { name: 'Help', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Getting started' }).click();
  await expect(card).toBeVisible();
});
