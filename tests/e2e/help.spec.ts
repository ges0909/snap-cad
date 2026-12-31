import { expect, test } from '@playwright/test';
import {
  drawAndSelectRectangle,
  helpLine,
  openApp,
  selectRailTool,
} from './helpers';

test.describe('message line and pointer shape in the select tool', () => {
  test('names what the pointer can do under the cursor', async ({ page }) => {
    const origin = await openApp(page);
    await page.keyboard.press('v');
    await page.mouse.move(origin.x, origin.y);
    await expect(helpLine(page)).toContainText('selection box');
    await expect(helpLine(page)).toContainText('touched objects');

    const corners = await drawAndSelectRectangle(page, origin);

    await page.mouse.move(corners.br.x, corners.br.y);
    await expect(helpLine(page)).toContainText('change shape');
    await expect(helpLine(page)).toContainText('move object');

    await page.mouse.move(origin.x, corners.bl.y);
    await expect(helpLine(page)).toContainText('copy');
    await expect(helpLine(page)).not.toContainText('change shape');

    await page.mouse.move(origin.x, origin.y);
    await expect(helpLine(page)).toContainText('selection box');
  });

  test('pointer shape follows the pressed keys', async ({ page }) => {
    const origin = await openApp(page);
    const corners = await drawAndSelectRectangle(page, origin);
    const scene = page.locator('canvas.scene');

    await page.mouse.move(corners.br.x, corners.br.y);
    await expect(scene).toHaveClass(/cursor-resize/);

    await page.keyboard.down('Shift');
    await expect(scene).toHaveClass(/cursor-move/);
    await expect(helpLine(page).locator('.help-item.active')).toContainText(
      'move object',
    );
    await page.keyboard.up('Shift');
    await expect(scene).toHaveClass(/cursor-resize/);

    await page.mouse.move(origin.x, corners.bl.y);
    await expect(scene).toHaveClass(/cursor-move/);
    await page.keyboard.down('Control');
    await expect(scene).toHaveClass(/cursor-copy/);
    await page.keyboard.up('Control');
    await expect(scene).toHaveClass(/cursor-move/);
  });

  test('offers stroke zoom away from grips but not over a selection grip', async ({
    page,
  }) => {
    const origin = await openApp(page);
    const corners = await drawAndSelectRectangle(page, origin);
    await page.mouse.move(corners.br.x, corners.br.y);
    await page.keyboard.down('Shift');
    await page.keyboard.down('Control');
    await expect(helpLine(page)).not.toContainText('stroke zoom');
    await page.mouse.move(origin.x, origin.y);
    await expect(helpLine(page)).toContainText('stroke zoom');
    await page.keyboard.up('Control');
    await page.keyboard.up('Shift');
  });

  test('shows the next step of a drawing tool', async ({ page }) => {
    const origin = await openApp(page);
    await page.keyboard.press('r');
    await expect(helpLine(page)).toContainText('choose the first corner');
    await page.mouse.click(origin.x - 100, origin.y + 50);
    await expect(helpLine(page)).toContainText('choose the opposite corner');
    await expect(helpLine(page)).toContainText('type width and height');
    await expect(helpLine(page)).not.toContainText('copy last object');

    // After the first rectangle, the first step offers to duplicate it.
    await page.mouse.click(origin.x + 100, origin.y - 50);
    await expect(helpLine(page)).toContainText('choose the first corner');
    await expect(helpLine(page)).toContainText('copy last object');
    await page.keyboard.down('Alt');
    await expect(helpLine(page).locator('.help-item.active')).toContainText(
      'copy last object',
    );
    await page.keyboard.up('Alt');
  });

  test('shows selection gestures and polygon readiness', async ({ page }) => {
    const origin = await openApp(page);
    await selectRailTool(page, 'select', 'selectLine');
    await expect(helpLine(page)).toContainText('draw line across objects');
    await page.keyboard.down('Shift');
    await expect(helpLine(page).locator('.help-item.active')).toContainText(
      'add to selection',
    );
    await page.keyboard.up('Shift');

    await selectRailTool(page, 'select', 'selectPolygon');
    await expect(helpLine(page)).toContainText('add vertex');
    await expect(helpLine(page)).not.toContainText('apply selection');
    await page.mouse.click(origin.x - 60, origin.y - 40);
    await page.mouse.click(origin.x + 60, origin.y - 40);
    await expect(helpLine(page)).not.toContainText('apply selection');
    await page.mouse.click(origin.x + 60, origin.y + 40);
    await expect(helpLine(page)).toContainText('apply selection');
    await page.keyboard.down('Shift');
    await expect(helpLine(page).locator('.help-item.active')).toContainText(
      'add to selection',
    );
    await expect(helpLine(page)).not.toContainText('apply selection');
    await page.keyboard.up('Shift');
    await expect(helpLine(page)).toContainText('apply selection');
  });

  test('shows move and copy base and target steps', async ({ page }) => {
    const origin = await openApp(page);
    await drawAndSelectRectangle(page, origin);
    await page.keyboard.press('m');
    await expect(helpLine(page)).toContainText('set base point');
    await expect(helpLine(page)).toContainText('select objects');
    await page.mouse.click(origin.x, origin.y);
    await expect(helpLine(page)).toContainText('set destination');
    await expect(helpLine(page)).toContainText('type X and Y');
    await expect(helpLine(page)).toContainText('copy');

    await page.keyboard.press('o');
    await expect(helpLine(page)).toContainText('set base point');
    await page.mouse.click(origin.x, origin.y);
    await expect(helpLine(page)).toContainText('place copy');
    await expect(helpLine(page)).toContainText('type X and Y');
  });

  test('shows the next step for circle and arc modes', async ({ page }) => {
    const origin = await openApp(page);
    await page.keyboard.press('c');
    await expect(helpLine(page)).toContainText('set center');
    await page.mouse.click(origin.x, origin.y);
    await expect(helpLine(page)).toContainText('set radius point');
    await expect(helpLine(page)).toContainText('enter radius / diameter');

    await selectRailTool(page, 'circle', 'circle-threePoint');
    await expect(helpLine(page)).toContainText('set first point');
    await page.mouse.click(origin.x - 40, origin.y);
    await expect(helpLine(page)).toContainText('set second point');

    await selectRailTool(page, 'arc', 'arc-center');
    await expect(helpLine(page)).toContainText('set center');
    await page.mouse.click(origin.x, origin.y);
    await expect(helpLine(page)).toContainText('choose the first point');
    await page.mouse.click(origin.x + 40, origin.y);
    await expect(helpLine(page)).toContainText('set end point');
    await expect(helpLine(page)).toContainText('enter radius / angle');

    await selectRailTool(page, 'arc', 'arc-tangent');
    await expect(helpLine(page)).toContainText('choose the first point');
    await page.mouse.click(origin.x - 40, origin.y + 40);
    await expect(helpLine(page)).toContainText('set direction');
  });

  test('keeps copy-last out of an active tangent object pick', async ({
    page,
  }) => {
    const origin = await openApp(page);
    await page.keyboard.press('l');
    await page.mouse.click(origin.x - 100, origin.y);
    await page.mouse.click(origin.x + 100, origin.y);
    await page.mouse.click(origin.x, origin.y - 100);
    await page.mouse.click(origin.x, origin.y + 100);

    await selectRailTool(page, 'circle', 'circle-tangent');
    await expect(helpLine(page)).toContainText('enter diameter');
    await page.mouse.click(origin.x - 50, origin.y);
    await expect(helpLine(page)).toContainText('pick tangent object');
    await expect(helpLine(page)).not.toContainText('enter diameter');

    await page.keyboard.down('Control');
    await page.mouse.click(origin.x, origin.y + 50);
    await page.keyboard.up('Control');
    await expect(helpLine(page)).toContainText('enter diameter');
    await expect(helpLine(page)).toContainText('pick tangent object');
  });

  test('shows mid-point and construction line steps with copy-last', async ({
    page,
  }) => {
    const origin = await openApp(page);
    await drawAndSelectRectangle(page, origin);

    await selectRailTool(page, 'line', 'midPointLine');
    await expect(helpLine(page)).toContainText('set center');
    await expect(helpLine(page)).toContainText('copy last object');
    await page.mouse.click(origin.x, origin.y);
    await expect(helpLine(page)).toContainText('set end point');
    await expect(helpLine(page)).toContainText('type length and angle');
    await page.mouse.click(origin.x + 80, origin.y + 20);
    await expect(helpLine(page)).toContainText('set center');
    await expect(helpLine(page)).toContainText('copy last object');

    await selectRailTool(page, 'line', 'constructionLine');
    await expect(helpLine(page)).toContainText('choose the first point');
    await expect(helpLine(page)).toContainText('copy last object');
    await page.mouse.click(origin.x - 80, origin.y + 60);
    await expect(helpLine(page)).toContainText('choose the next point');
    await expect(helpLine(page)).toContainText('type length and angle');
    await page.mouse.click(origin.x + 80, origin.y + 60);
    await expect(helpLine(page)).toContainText('choose the first point');
    await expect(helpLine(page)).toContainText('copy last object');
  });

  test('shows parallel source and position steps without a misleading copy hint', async ({
    page,
  }) => {
    const origin = await openApp(page);
    await page.keyboard.press('l');
    await page.mouse.click(origin.x - 100, origin.y);
    await page.mouse.click(origin.x + 100, origin.y);

    await selectRailTool(page, 'line', 'parallelLine');
    await expect(helpLine(page)).toContainText('click a line to duplicate');
    await expect(helpLine(page)).toContainText('copy last object');
    await page.mouse.click(origin.x, origin.y);
    await expect(helpLine(page)).toContainText(
      'click to set parallel position',
    );
    await expect(helpLine(page)).not.toContainText('copy last object');
    await page.keyboard.down('Control');
    await page.mouse.click(origin.x, origin.y + 40);
    await page.keyboard.up('Control');
    await expect(helpLine(page)).toContainText('click a line to duplicate');
    await expect(helpLine(page)).toContainText('copy last object');
  });

  test('shows every ellipse mode and offers copy-last at the first pick', async ({
    page,
  }) => {
    const origin = await openApp(page);
    await drawAndSelectRectangle(page, origin);

    await selectRailTool(page, 'ellipse', 'ellipse-center2Point');
    await expect(helpLine(page)).toContainText('pick ellipse center');
    await expect(helpLine(page)).toContainText('copy last object');
    await page.mouse.click(origin.x, origin.y);
    await expect(helpLine(page)).toContainText('pick ellipse corner');
    await page.mouse.click(origin.x + 40, origin.y + 20);

    await selectRailTool(page, 'ellipse', 'ellipse-oppositeCorner');
    await expect(helpLine(page)).toContainText('set first point');
    await expect(helpLine(page)).toContainText('copy last object');
    await page.mouse.click(origin.x - 60, origin.y + 40);
    await expect(helpLine(page)).toContainText('pick opposite corner');
    await page.mouse.click(origin.x + 60, origin.y - 40);

    await selectRailTool(page, 'ellipse', 'ellipse-center3Point');
    await expect(helpLine(page)).toContainText('pick ellipse center');
    await expect(helpLine(page)).toContainText('copy last object');
    await page.mouse.click(origin.x, origin.y);
    await expect(helpLine(page)).toContainText('pick side midpoint');
    await page.mouse.click(origin.x + 50, origin.y);
    await expect(helpLine(page)).toContainText('pick ellipse corner');
    await page.mouse.click(origin.x + 30, origin.y + 30);

    await selectRailTool(page, 'ellipse', 'ellipse-corner3Point');
    await expect(helpLine(page)).toContainText('set first point');
    await expect(helpLine(page)).toContainText('copy last object');
    await page.mouse.click(origin.x - 60, origin.y + 40);
    await expect(helpLine(page)).toContainText('set second point');
    await page.mouse.click(origin.x + 60, origin.y + 40);
    await expect(helpLine(page)).toContainText('pick third corner');
    await page.mouse.click(origin.x + 60, origin.y - 40);
    await expect(helpLine(page)).toContainText('set first point');
    await expect(helpLine(page)).toContainText('copy last object');
  });

  test('shows polygon steps and names the third parallelogram corner', async ({
    page,
  }) => {
    const origin = await openApp(page);
    await drawAndSelectRectangle(page, origin);

    await selectRailTool(page, 'polygon', 'polygonInscribed');
    await expect(helpLine(page)).toContainText('pick polygon center');
    await expect(helpLine(page)).toContainText('copy last object');
    await page.mouse.click(origin.x, origin.y);
    await expect(helpLine(page)).toContainText('pick point on circle');
    await expect(helpLine(page)).toContainText('enter diameter');
    await page.mouse.click(origin.x + 60, origin.y);

    await selectRailTool(page, 'polygon', 'polygonCircumscribed');
    await expect(helpLine(page)).toContainText('pick polygon center');
    await expect(helpLine(page)).toContainText('copy last object');
    await page.mouse.click(origin.x, origin.y);
    await expect(helpLine(page)).toContainText('pick side midpoint');
    await page.mouse.click(origin.x + 60, origin.y);

    await selectRailTool(page, 'polygon', 'parallelogram');
    await expect(helpLine(page)).toContainText('set first point');
    await expect(helpLine(page)).toContainText('copy last object');
    await page.mouse.click(origin.x - 120, origin.y + 80);
    await expect(helpLine(page)).toContainText('set second point');
    await page.mouse.click(origin.x + 120, origin.y + 80);
    await expect(helpLine(page)).toContainText('pick third corner');
    await expect(helpLine(page)).not.toContainText('pick fourth corner');
    await page.mouse.click(origin.x + 120, origin.y - 80);
    await expect(helpLine(page)).toContainText('set first point');
    await expect(helpLine(page)).toContainText('copy last object');
  });

  test('marks the tool shortcuts in the tool rail tooltips', async ({
    page,
  }) => {
    const origin = await openApp(page);
    await drawAndSelectRectangle(page, origin);
    await expect(page.getByTitle('Rectangle (R)')).toBeVisible();
    await page.locator('[data-group="transform"] .subpalette-arrow').click();
    await expect(page.getByTitle('Rotate (Shift+R)')).toBeVisible();
  });
});
