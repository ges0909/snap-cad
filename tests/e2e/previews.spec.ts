import { expect, test, type Page } from '@playwright/test';
import {
  drawAndSelectRectangle,
  openApp,
  overlayInk,
  type Point,
} from './helpers';

test('scale previews the typed factor before Enter', async ({ page }) => {
  const origin = await openApp(page);
  const corners = await drawAndSelectRectangle(page, origin);
  await page.keyboard.press('Shift+S');
  await page.mouse.click(corners.bl.x, corners.bl.y); // anchor: bottom-left corner
  // With factor 2 the top edge moves from y-50 to y-150 above the anchor's row.
  // Probe off the 45° construction guide through the anchor (x+100 would lie on it).
  const newTop = { x: origin.x + 200, y: corners.bl.y - 200 };
  await page.mouse.move(origin.x - 300, origin.y + 200);
  expect(await overlayInk(page, newTop)).toBe(false);
  await page.keyboard.type('2');
  await expect.poll(() => overlayInk(page, newTop)).toBe(true);
});

test('trim highlights the part a click would remove', async ({ page }) => {
  const origin = await openApp(page);
  // A horizontal line from x-200 to x+200, cut by a vertical line at x.
  await page.keyboard.press('l');
  await page.mouse.click(origin.x - 200, origin.y);
  await page.mouse.click(origin.x + 200, origin.y);
  await page.mouse.click(origin.x, origin.y - 100);
  await page.mouse.click(origin.x, origin.y + 100);
  await page.keyboard.press('t');

  const leftPart = { x: origin.x - 100, y: origin.y };
  const rightPart = { x: origin.x + 100, y: origin.y };
  await page.mouse.move(leftPart.x, leftPart.y);
  await expect
    .poll(() => overlayInk(page, { x: origin.x - 150, y: origin.y }))
    .toBe(true);
  expect(await overlayInk(page, rightPart)).toBe(false);

  // Ctrl and Alt switch to relimit: now the other side would go.
  for (const modifier of ['Control', 'Alt'] as const) {
    await page.keyboard.down(modifier);
    await expect.poll(() => overlayInk(page, rightPart)).toBe(true);
    expect(await overlayInk(page, { x: origin.x - 150, y: origin.y })).toBe(
      false,
    );
    await page.keyboard.up(modifier);
  }
});

test('Arrange menu shows the Graphite zoom shortcuts', async ({ page }) => {
  await openApp(page);
  await page.getByRole('button', { name: 'Arrange', exact: true }).click();
  await expect(page.getByRole('menuitem', { name: /Zoom All/ })).toContainText(
    'Ctrl+F',
  );
  await expect(page.getByRole('menuitem', { name: /Zoom in/ })).toContainText(
    'Ctrl+]',
  );
  await expect(page.getByRole('menuitem', { name: /Zoom out/ })).toContainText(
    'Ctrl+[',
  );
});
