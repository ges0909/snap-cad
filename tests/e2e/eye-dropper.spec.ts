import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import type { SnapCadDocument } from '../../src/core/storage/DocumentSchema';
import {
  drawAndSelectRectangle,
  helpLine,
  openApp,
  selectRailTool,
  type Point,
} from './helpers';

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    delete (window as { showSaveFilePicker?: unknown }).showSaveFilePicker;
    delete (window as { showOpenFilePicker?: unknown }).showOpenFilePicker;
  });
});

async function savedDrawing(page: Page): Promise<SnapCadDocument> {
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.keyboard.press('Control+s'),
  ]);
  return JSON.parse(readFileSync((await download.path())!, 'utf8'));
}

async function undo(page: Page) {
  await page.getByRole('button', { name: 'File', exact: true }).click();
  await page.getByRole('menuitem', { name: /Undo/ }).click();
}

async function activateLayer(page: Page, name: string) {
  await page.getByRole('button', { name: /^Layer selection:/ }).click();
  await page.getByRole('menuitemradio', { name, exact: true }).click();
}

async function styleSource(page: Page, layerId = 'layer-0') {
  await page.keyboard.press('Control+i');
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Layers', { exact: true }).selectOption(layerId);
  await dialog.getByLabel('Line Weight').fill('2.5');
  await dialog.getByLabel('Line Style').selectOption('dashed');
  await dialog.getByRole('button', { name: /^Color:/ }).click();
  await dialog.getByRole('option', { name: '#ff0000' }).click();
  await dialog.getByRole('button', { name: 'Apply' }).click();
  await page.keyboard.press('Escape');
}

test('Eye Dropper copies resolved properties to multiple targets with one undo per target', async ({
  page,
}) => {
  const origin = await openApp(page);
  await drawAndSelectRectangle(page, origin);
  await styleSource(page, 'layer-dimensions');
  await expect(
    page.getByRole('button', {
      name: 'Layer selection: Dimensions',
      exact: true,
    }),
  ).toBeVisible();
  await activateLayer(page, 'Geometry');
  const first = { x: origin.x + 300, y: origin.y };
  const second = { x: origin.x - 300, y: origin.y };
  await drawAndSelectRectangle(page, first, 50, 25);
  await drawAndSelectRectangle(page, second, 50, 25);

  await selectRailTool(page, 'select', 'eyeDropper');
  await expect(helpLine(page)).toContainText('choose source object');
  await page.mouse.click(origin.x, origin.y + 50);
  await expect(helpLine(page)).toContainText('apply properties to object');
  await activateLayer(page, 'Geometry');
  await page.mouse.click(first.x, first.y + 25);
  await page.mouse.click(second.x, second.y + 25);
  await expect(
    page.getByRole('button', {
      name: 'Layer selection: Geometry',
      exact: true,
    }),
  ).toBeVisible();
  await page.mouse.click(origin.x, origin.y + 200);

  const copied = await savedDrawing(page);
  expect(copied.entities).toHaveLength(3);
  for (const entity of copied.entities)
    expect(entity).toMatchObject({
      layerId: 'layer-dimensions',
      color: '#ff0000',
      lineWidth: 2.5,
      lineStyle: 'dashed',
    });

  await undo(page);
  const undoSecond = await savedDrawing(page);
  expect(undoSecond.entities[1]).toMatchObject({
    layerId: 'layer-dimensions',
    lineWidth: 2.5,
  });
  expect(undoSecond.entities[2]).toMatchObject({ layerId: 'layer-0' });
  expect(undoSecond.entities[2]).not.toHaveProperty('lineStyle');

  await undo(page);
  const undoFirst = await savedDrawing(page);
  expect(undoFirst.entities[1]).toMatchObject({ layerId: 'layer-0' });
  expect(undoFirst.entities[1]).not.toHaveProperty('lineStyle');
});

test('Eye Dropper Esc and Delete cancel only the source pick', async ({
  page,
}) => {
  const origin = await openApp(page);
  await drawAndSelectRectangle(page, origin);
  await styleSource(page);
  const target: Point = { x: origin.x + 300, y: origin.y };
  await drawAndSelectRectangle(page, target, 50, 25);

  await selectRailTool(page, 'select', 'eyeDropper');
  await page.mouse.click(origin.x, origin.y + 50);
  await page.keyboard.press('Escape');
  await expect(helpLine(page)).toContainText('choose source object');
  await page.mouse.click(target.x, target.y + 25);
  await page.keyboard.press('Delete');
  await page.mouse.click(origin.x, origin.y + 200);

  const drawing = await savedDrawing(page);
  expect(drawing.entities[0]).toMatchObject({ lineStyle: 'dashed' });
  expect(drawing.entities[1]).toMatchObject({ layerId: 'layer-0' });
  expect(drawing.entities[1]).not.toHaveProperty('lineStyle');
});

test('Eye Dropper preserves inherited styles and adds no undo step', async ({
  page,
}) => {
  const origin = await openApp(page);
  await drawAndSelectRectangle(page, origin);
  const target = { x: origin.x + 300, y: origin.y };
  await drawAndSelectRectangle(page, target, 50, 25);

  await selectRailTool(page, 'select', 'eyeDropper');
  await page.mouse.click(origin.x, origin.y + 50);
  await page.mouse.click(target.x, target.y + 25);
  await page.mouse.click(origin.x, origin.y + 200);

  const copied = await savedDrawing(page);
  expect(copied.entities).toHaveLength(2);
  for (const entity of copied.entities) {
    expect(entity).toMatchObject({ layerId: 'layer-0' });
    expect(entity).not.toHaveProperty('color');
    expect(entity).not.toHaveProperty('lineWidth');
    expect(entity).not.toHaveProperty('lineStyle');
  }

  await undo(page);
  const undone = await savedDrawing(page);
  expect(undone.entities).toHaveLength(1);
});

test('Eye Dropper without a source leaves Delete to the selection', async ({
  page,
}) => {
  const origin = await openApp(page);
  await drawAndSelectRectangle(page, origin);
  await selectRailTool(page, 'select', 'eyeDropper');
  await page.keyboard.press('Delete');

  const drawing = await savedDrawing(page);
  expect(drawing.entities).toHaveLength(0);
});
