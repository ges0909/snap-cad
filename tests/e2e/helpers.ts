import { expect, type Page } from '@playwright/test';

export interface Point {
  x: number;
  y: number;
}

/** Page coordinates of the world origin: the canvas centre in a fresh drawing. */
export async function canvasCenter(page: Page): Promise<Point> {
  const box = await page.locator('canvas.scene').boundingBox();
  if (!box) throw new Error('canvas not visible');
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

export async function openApp(page: Page): Promise<Point> {
  // Skip the first-start card; keeps preferences other init scripts have set.
  await page.addInitScript(() => {
    const key = 'snapcad.preferences';
    const stored = JSON.parse(localStorage.getItem(key) ?? '{}');
    localStorage.setItem(key, JSON.stringify({ introSeen: true, ...stored }));
  });
  await page.goto('/');
  await expect(page.locator('canvas.scene')).toBeVisible();
  return canvasCenter(page);
}

export async function fileMenu(page: Page, item: string): Promise<void> {
  await page.getByRole('button', { name: 'File', exact: true }).click();
  await page.getByRole('menuitem', { name: item, exact: true }).click();
}

/**
 * Draws a rectangle with two clicks at multiples of the 10 px grid around the
 * origin, then switches to the select tool and selects it with a click on an edge.
 * Returns the page coordinates of the four corners (bottom-left first, counter-clockwise).
 */
export async function drawAndSelectRectangle(
  page: Page,
  origin: Point,
  halfWidth = 100,
  halfHeight = 50,
): Promise<{ bl: Point; br: Point; tr: Point; tl: Point }> {
  const bl = { x: origin.x - halfWidth, y: origin.y + halfHeight };
  const tr = { x: origin.x + halfWidth, y: origin.y - halfHeight };
  await page.keyboard.press('r');
  await page.mouse.click(bl.x, bl.y);
  await page.mouse.click(tr.x, tr.y);
  await page.keyboard.press('v');
  // A click on the bottom edge selects the rectangle.
  await page.mouse.click(origin.x, bl.y);
  return {
    bl,
    br: { x: tr.x, y: bl.y },
    tr,
    tl: { x: bl.x, y: tr.y },
  };
}

export const helpLine = (page: Page) => page.locator('.help-line');
