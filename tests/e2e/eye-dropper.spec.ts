import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import type {
  LinearDimensionData,
  ScattoCadDocument,
} from '../../src/core/storage/DocumentSchema';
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

async function savedDrawing(page: Page): Promise<ScattoCadDocument> {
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

/** Linear dimension of the bottom edge, placed at `dimLine` with snapping off. */
async function drawLinearDimension(
  page: Page,
  rect: { bl: Point; br: Point },
  dimLine: Point,
) {
  await page.keyboard.press('d');
  await page.keyboard.press('d');
  await page.mouse.click(rect.bl.x, rect.bl.y);
  await page.mouse.click(rect.br.x, rect.br.y);
  const snap = page
    .locator('.topbar')
    .getByRole('button', { name: 'Snap', exact: true });
  await snap.click();
  await page.mouse.click(dimLine.x, dimLine.y);
  await snap.click();
  await page.keyboard.press('v');
}

test('Eye Dropper copies dimension properties to a hatch and undo restores it', async ({
  page,
}) => {
  const origin = await openApp(page);
  const rect = await drawAndSelectRectangle(page, origin);
  const dimLine = { x: origin.x, y: rect.bl.y + 120 };
  await drawLinearDimension(page, rect, dimLine);
  expect((await savedDrawing(page)).dimensions).toHaveLength(1);
  // Hatch the rectangle on the geometry layer.
  await page.mouse.click(origin.x, rect.bl.y);
  await page.keyboard.press('Control+b');
  const before = await savedDrawing(page);
  expect(before.hatches).toHaveLength(1);

  await selectRailTool(page, 'select', 'eyeDropper');
  // Source: the dimension line below the rectangle.
  await page.mouse.click(dimLine.x, dimLine.y);
  await expect(helpLine(page)).toContainText('apply properties to object');
  // Target: inside the hatch area.
  await page.mouse.click(origin.x, origin.y);

  const copied = await savedDrawing(page);
  expect(copied.hatches![0]).toMatchObject({
    layerId: 'layer-dimensions',
    color: '#7fa8c9',
    lineWidth: 0.8,
    lineStyle: 'solid',
    kind: before.hatches![0]!.kind,
    pattern: before.hatches![0]!.pattern,
    spacing: before.hatches![0]!.spacing,
    angle: before.hatches![0]!.angle,
    boundaries: before.hatches![0]!.boundaries,
  });
  expect(copied.dimensions[0]).toEqual(before.dimensions[0]);

  await undo(page);
  const undone = await savedDrawing(page);
  expect(undone.hatches![0]).toMatchObject({ layerId: 'layer-0' });
  expect(undone.hatches![0]).not.toHaveProperty('color');
});

test('Eye Dropper copies geometry properties to a dimension', async ({
  page,
}) => {
  const origin = await openApp(page);
  const rect = await drawAndSelectRectangle(page, origin);
  await styleSource(page);
  const other = { x: origin.x + 400, y: origin.y };
  const rect2 = await drawAndSelectRectangle(page, other, 60, 30);
  const dimLine = { x: other.x, y: rect2.bl.y + 100 };
  await drawLinearDimension(page, rect2, dimLine);
  const before = await savedDrawing(page);
  expect(before.dimensions).toHaveLength(1);

  await selectRailTool(page, 'select', 'eyeDropper');
  // Source: the styled rectangle's bottom edge.
  await page.mouse.click(origin.x, rect.bl.y);
  await expect(helpLine(page)).toContainText('apply properties to object');
  // Target: the dimension line.
  await page.mouse.click(dimLine.x, dimLine.y);

  const copied = await savedDrawing(page);
  expect(copied.dimensions[0]).toMatchObject({
    layerId: 'layer-0',
    color: '#ff0000',
    lineWidth: 2.5,
    lineStyle: 'dashed',
  });
  // Anchors and offset stay untouched.
  const copiedDim = copied.dimensions[0] as LinearDimensionData;
  const beforeDim = before.dimensions[0] as LinearDimensionData;
  expect(copiedDim.anchor1).toEqual(beforeDim.anchor1);
  expect(copiedDim.anchor2).toEqual(beforeDim.anchor2);
  expect(copiedDim.offsetDistance).toBe(beforeDim.offsetDistance);

  await undo(page);
  const undone = await savedDrawing(page);
  expect(undone.dimensions[0]).toMatchObject({ layerId: 'layer-dimensions' });
  expect(undone.dimensions[0]).not.toHaveProperty('color');
});

test('Eye Dropper rejects a locked hatch target', async ({ page }) => {
  const origin = await openApp(page);
  await drawAndSelectRectangle(page, origin, 40, 20);
  await page.keyboard.press('Control+b');
  expect((await savedDrawing(page)).hatches).toHaveLength(1);
  // Lock the hatch via its context menu.
  await page.mouse.click(origin.x, origin.y, { button: 'right' });
  await page.getByRole('menuitem', { name: 'Lock', exact: true }).click();
  expect((await savedDrawing(page)).hatches![0]).toMatchObject({
    locked: true,
  });
  // Styled second rectangle as source.
  const other = { x: origin.x + 300, y: origin.y };
  await drawAndSelectRectangle(page, other, 40, 20);
  await styleSource(page);

  await selectRailTool(page, 'select', 'eyeDropper');
  await page.mouse.click(other.x, other.y + 20);
  await page.mouse.click(origin.x, origin.y);
  await expect(page.locator('.status-message')).toHaveText(
    'Locked objects cannot be changed; unlock them first.',
  );
  const after = await savedDrawing(page);
  expect(after.hatches![0]).toMatchObject({ locked: true, layerId: 'layer-0' });
  expect(after.hatches![0]).not.toHaveProperty('color');
});

test('Eye Dropper dimension to hatch no-op keeps inheritance and adds no undo step', async ({
  page,
}) => {
  const origin = await openApp(page);
  // Dimension and hatch share the dimensions layer and inherit its style.
  await activateLayer(page, 'Dimensions');
  const rect = await drawAndSelectRectangle(page, origin, 40, 20);
  await page.keyboard.press('Control+b');
  const dimLine = { x: origin.x, y: rect.bl.y + 100 };
  await drawLinearDimension(page, rect, dimLine);
  const before = await savedDrawing(page);
  expect(before.hatches).toHaveLength(1);
  expect(before.dimensions).toHaveLength(1);
  expect(before.hatches![0]!.layerId).toBe('layer-dimensions');

  await selectRailTool(page, 'select', 'eyeDropper');
  await page.mouse.click(dimLine.x, dimLine.y);
  await page.mouse.click(origin.x, origin.y);

  const after = await savedDrawing(page);
  expect(after.hatches![0]).toEqual(before.hatches![0]);
  expect(after.hatches![0]).not.toHaveProperty('color');

  // Undo reverts the dimension creation, not the no-op copy.
  await undo(page);
  const undone = await savedDrawing(page);
  expect(undone.dimensions).toHaveLength(0);
  expect(undone.hatches).toHaveLength(1);
});
