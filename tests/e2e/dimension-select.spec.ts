import { expect, test, type Page } from '@playwright/test';
import {
  drawAndSelectRectangle,
  drawSelectionPolygon,
  helpLine,
  openApp,
  selectRailTool,
  type Point,
} from './helpers';

async function drag(page: Page, from: Point, to: Point): Promise<void> {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 6 });
  await page.mouse.up();
}

test.beforeEach(async ({ context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], {
    origin: 'http://127.0.0.1:4173',
  });
});

async function copiedDimensions(page: Page): Promise<Array<{ id: string }>> {
  await page.evaluate(() => navigator.clipboard.writeText(''));
  await page.keyboard.press('Control+c');
  await expect
    .poll(() => page.evaluate(() => navigator.clipboard.readText()))
    .toContain('scattocad-clipboard');
  const envelope = JSON.parse(
    await page.evaluate(() => navigator.clipboard.readText()),
  ) as { dimensions?: Array<{ id: string }> };
  return envelope.dimensions ?? [];
}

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
    .locator('.topbar')
    .getByRole('button', { name: 'Snap', exact: true });
  await snap.click();
  await page.mouse.click(center.x + 60, rect.tl.y + 10);
  await snap.click();
  await page.keyboard.press('v');

  const onLabel = { x: center.x, y: rect.tl.y };
  await page.mouse.move(onLabel.x, onLabel.y);
  await expect(helpLine(page)).toContainText('Delete');

  await page.mouse.click(onLabel.x, onLabel.y);
  await expect(page.getByLabel('Text', { exact: true })).toHaveCount(0);
  expect(await copiedDimensions(page)).toHaveLength(1);

  // Away from the label the same edge still selects the rectangle.
  await page.mouse.click(rect.tl.x + 20, rect.tl.y);
  expect(await copiedDimensions(page)).toHaveLength(0);
  await expect(
    page.locator('.statusbar').getByLabel('Width', { exact: true }),
  ).toHaveValue('200.00');
});

test('Select by Line selects dimensions, preserves Shift selection and honors the geometry mask', async ({
  page,
}) => {
  const center = await openApp(page);
  const rect = await drawAndSelectRectangle(page, center);
  await page.keyboard.press('Escape');

  await page.keyboard.press('d');
  await page.keyboard.press('d');
  await page.mouse.click(rect.bl.x, rect.bl.y);
  await page.mouse.click(rect.br.x, rect.br.y);
  await page.mouse.click(center.x, rect.bl.y + 40);
  await page.keyboard.press('v');

  const crossDimension = async (additive = false) => {
    await selectRailTool(page, 'select', 'selectLine');
    if (additive) await page.keyboard.down('Shift');
    await drag(
      page,
      { x: center.x + 60, y: rect.bl.y + 20 },
      { x: center.x + 60, y: rect.bl.y + 60 },
    );
    if (additive) await page.keyboard.up('Shift');
    await page.keyboard.press('v');
  };

  await crossDimension();
  await expect(page.getByLabel('Text', { exact: true })).toHaveCount(0);
  expect(await copiedDimensions(page)).toHaveLength(1);

  // A plain click replaces the dimension with the rectangle. Shift+drag across
  // the same dimension must then keep both selections active.
  await page.mouse.click(rect.bl.x + 20, rect.bl.y);
  expect(await copiedDimensions(page)).toHaveLength(0);
  await expect(
    page.locator('.statusbar').getByLabel('Width', { exact: true }),
  ).toHaveValue('200.00');

  await crossDimension(true);
  await expect(page.getByLabel('Text', { exact: true })).toHaveCount(0);
  expect(await copiedDimensions(page)).toHaveLength(1);
  await page.mouse.move(rect.bl.x + 20, rect.bl.y);
  await expect(helpLine(page)).toContainText('Drag: move');

  await page.mouse.click(center.x - 250, center.y - 150, { button: 'right' });
  await page.getByRole('menuitem', { name: 'Selection Mask' }).click();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Apply', exact: true })
    .click();
  await crossDimension();
  await expect(page.getByLabel('Text', { exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  await expect(page.getByRole('menuitem', { name: /Copy/ })).toBeDisabled();
  await page.keyboard.press('Escape');
});

test('Select by Line changes the selected dimension without a text HUD', async ({
  page,
}) => {
  const center = await openApp(page);
  const rect = await drawAndSelectRectangle(page, center);
  await page.keyboard.press('Escape');

  await page.keyboard.press('d');
  await page.keyboard.press('d');
  await page.mouse.click(rect.bl.x, rect.bl.y);
  await page.mouse.click(rect.br.x, rect.br.y);
  await page.mouse.click(center.x, rect.bl.y + 40);
  await page.mouse.click(rect.bl.x, rect.bl.y);
  await page.mouse.click(rect.tl.x, rect.tl.y);
  await page.mouse.click(rect.bl.x - 40, center.y);
  await page.keyboard.press('v');

  await selectRailTool(page, 'select', 'selectLine');
  await drag(
    page,
    { x: center.x + 60, y: rect.bl.y + 20 },
    { x: center.x + 60, y: rect.bl.y + 60 },
  );
  await page.keyboard.press('v');
  await expect(page.getByLabel('Text', { exact: true })).toHaveCount(0);
  const first = await copiedDimensions(page);
  expect(first).toHaveLength(1);

  await selectRailTool(page, 'select', 'selectLine');
  await drag(
    page,
    { x: rect.bl.x - 60, y: center.y },
    { x: rect.bl.x - 20, y: center.y },
  );
  await page.keyboard.press('v');
  await expect(page.getByLabel('Text', { exact: true })).toHaveCount(0);
  const second = await copiedDimensions(page);
  expect(second).toHaveLength(1);
  expect(second[0]!.id).not.toBe(first[0]!.id);
});

test('Select by Polygon selects fully enclosed dimensions and skips crossing ones', async ({
  page,
}) => {
  const center = await openApp(page);
  const rect = await drawAndSelectRectangle(page, center);
  await page.keyboard.press('Escape');

  // Horizontal dimension of the bottom edge, placed below the rectangle.
  await page.keyboard.press('d');
  await page.keyboard.press('d');
  await page.mouse.click(rect.bl.x, rect.bl.y);
  await page.mouse.click(rect.br.x, rect.br.y);
  await page.mouse.click(center.x, rect.bl.y + 40);
  await page.keyboard.press('v');

  // A fence around rectangle and dimension selects both.
  await selectRailTool(page, 'select', 'selectPolygon');
  await drawSelectionPolygon(page, [
    { x: center.x - 150, y: center.y - 100 },
    { x: center.x + 150, y: center.y - 100 },
    { x: center.x + 150, y: center.y + 150 },
    { x: center.x - 150, y: center.y + 150 },
  ]);
  await page.keyboard.press('v');
  await expect(page.getByLabel('Text', { exact: true })).toHaveCount(0);
  expect(await copiedDimensions(page)).toHaveLength(1);

  // A fence ending just below the bottom edge contains the rectangle but cuts
  // the dimension's extension lines: only the rectangle stays selected.
  await selectRailTool(page, 'select', 'selectPolygon');
  await drawSelectionPolygon(page, [
    { x: center.x - 150, y: center.y - 100 },
    { x: center.x + 150, y: center.y - 100 },
    { x: center.x + 150, y: rect.bl.y + 5 },
    { x: center.x - 150, y: rect.bl.y + 5 },
  ]);
  await page.keyboard.press('v');
  await expect(page.getByLabel('Text', { exact: true })).toHaveCount(0);
  expect(await copiedDimensions(page)).toHaveLength(0);
  await expect(
    page.locator('.statusbar').getByLabel('Width', { exact: true }),
  ).toHaveValue('200.00');
});
