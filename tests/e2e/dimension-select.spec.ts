import { expect, test } from '@playwright/test';
import { drawAndSelectRectangle, helpLine, openApp } from './helpers';

test('a click on a dimension label selects the dimension, not the object under it', async ({
  page,
}) => {
  const center = await openApp(page);
  const rect = await drawAndSelectRectangle(page, center);
  await page.keyboard.press('Escape');

  // Linear dimension of the bottom edge, placed inside the rectangle just below
  // the top edge, so its label covers the top edge.
  await page.keyboard.press('d');
  await page.keyboard.press('d');
  await page.mouse.click(rect.bl.x, rect.bl.y);
  await page.mouse.click(rect.br.x, rect.br.y);
  // Snapping off, otherwise the placement would jump onto the top edge.
  const snap = page
    .locator('.statusbar')
    .getByRole('button', { name: 'Snap', exact: true });
  await snap.click();
  await page.mouse.click(center.x + 60, rect.tl.y + 10);
  await snap.click();
  await page.keyboard.press('v');

  const onLabel = { x: center.x, y: rect.tl.y };
  await page.mouse.move(onLabel.x, onLabel.y);
  await expect(helpLine(page)).toContainText('Delete');

  await page.mouse.click(onLabel.x, onLabel.y);
  await expect(page.getByLabel('Text', { exact: true })).toBeVisible();

  // Away from the label the same edge still selects the rectangle.
  await page.mouse.click(rect.tl.x + 20, rect.tl.y);
  await expect(page.getByLabel('Text', { exact: true })).toHaveCount(0);
  await expect(
    page.locator('.statusbar').getByLabel('Width', { exact: true }),
  ).toHaveValue('200.00');
});
