import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import type { ScattoCadDocument } from '../../src/core/storage/DocumentSchema';
import {
  drawAndSelectRectangle,
  drawSelectionPolygon,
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

const fence = (center: Point, halfWidth = 70, halfHeight = 50): Point[] => [
  { x: center.x - halfWidth, y: center.y + halfHeight },
  { x: center.x + halfWidth, y: center.y + halfHeight },
  { x: center.x + halfWidth, y: center.y - halfHeight },
  { x: center.x - halfWidth, y: center.y - halfHeight },
];

async function createHatch(page: Page, center: Point): Promise<void> {
  await drawAndSelectRectangle(page, center, 40, 20);
  await page.keyboard.press('Control+b');
}

async function createTwoHatches(
  page: Page,
  origin: Point,
): Promise<{ first: Point; second: Point; before: ScattoCadDocument }> {
  const first = { x: origin.x - 180, y: origin.y };
  const second = { x: origin.x + 180, y: origin.y };
  for (const center of [first, second]) {
    await createHatch(page, center);
    await page.mouse.click(origin.x + 350, origin.y + 220);
  }
  return { first, second, before: await savedDrawing(page) };
}

async function openSelectionMask(page: Page, origin: Point): Promise<void> {
  await page.mouse.click(origin.x + 350, origin.y + 220, {
    button: 'right',
  });
  await page.getByRole('menuitem', { name: 'Selection Mask' }).click();
}

async function applyHatchOnlyMask(
  page: Page,
  origin: Point,
  hatchEnabled = true,
): Promise<void> {
  await openSelectionMask(page, origin);
  for (const type of ['Line', 'Polyline', 'Rectangle', 'Circle', 'Arc']) {
    await page.getByLabel(type, { exact: true }).uncheck();
  }
  if (!hatchEnabled) await page.getByLabel('Hatch', { exact: true }).uncheck();
  await page.getByRole('button', { name: 'Apply', exact: true }).click();
}

async function applyPolygonAndDelete(
  page: Page,
  points: Point[],
  additive = false,
): Promise<void> {
  await selectRailTool(page, 'select', 'selectPolygon');
  if (additive) await page.keyboard.down('Shift');
  await drawSelectionPolygon(page, points);
  if (additive) await page.keyboard.up('Shift');
  await page.keyboard.press('v');
  await page.keyboard.press('Delete');
}

const hatchIds = (drawing: ScattoCadDocument) =>
  (drawing.hatches ?? []).map((hatch) => hatch.id);

test('Select by Polygon selects an enclosed hatch even when its boundary type is masked', async ({
  page,
}) => {
  const origin = await openApp(page);
  const center = { x: origin.x, y: origin.y };
  await createHatch(page, center);
  await page.mouse.click(origin.x + 350, origin.y + 220);
  const before = await savedDrawing(page);

  await openSelectionMask(page, origin);
  await page.getByLabel('Rectangle', { exact: true }).uncheck();
  await page.getByRole('button', { name: 'Apply', exact: true }).click();
  await applyPolygonAndDelete(page, fence(center));

  const after = await savedDrawing(page);
  expect(after.hatches ?? []).toEqual([]);
  expect(after.entities).toHaveLength(before.entities.length);
});

test('Select by Polygon rejects a partially enclosed hatch', async ({
  page,
}) => {
  const origin = await openApp(page);
  const { first, before } = await createTwoHatches(page, origin);
  await applyHatchOnlyMask(page, origin);
  const partial = [
    { x: first.x - 70, y: first.y + 50 },
    { x: first.x, y: first.y + 50 },
    { x: first.x, y: first.y - 50 },
    { x: first.x - 70, y: first.y - 50 },
  ];
  await applyPolygonAndDelete(page, partial);

  const after = await savedDrawing(page);
  expect(hatchIds(after)).toEqual(hatchIds(before));
  expect(after.entities).toHaveLength(before.entities.length);
});

test('Select by Polygon Shift extends the existing hatch selection', async ({
  page,
}) => {
  const origin = await openApp(page);
  const { first, second } = await createTwoHatches(page, origin);
  await applyHatchOnlyMask(page, origin);
  await page.mouse.click(first.x, first.y);
  await applyPolygonAndDelete(page, fence(second), true);

  const after = await savedDrawing(page);
  expect(after.hatches ?? []).toEqual([]);
  expect(after.entities).toHaveLength(2);
});

test('Select by Polygon non-additive application replaces the hatch selection', async ({
  page,
}) => {
  const origin = await openApp(page);
  const { first, second, before } = await createTwoHatches(page, origin);
  await applyHatchOnlyMask(page, origin);
  await page.mouse.click(first.x, first.y);
  await applyPolygonAndDelete(page, fence(second));

  const after = await savedDrawing(page);
  expect(hatchIds(after)).toEqual([before.hatches![0]!.id]);
  expect(after.entities).toHaveLength(2);
});

test('Select by Polygon applies the hatch type mask', async ({ page }) => {
  const origin = await openApp(page);
  const center = { x: origin.x, y: origin.y };
  await createHatch(page, center);
  await page.mouse.click(origin.x + 350, origin.y + 220);
  const before = await savedDrawing(page);

  await applyHatchOnlyMask(page, origin, false);
  await applyPolygonAndDelete(page, fence(center));

  const after = await savedDrawing(page);
  expect(hatchIds(after)).toEqual(hatchIds(before));
  expect(after.entities).toHaveLength(before.entities.length);
});

test('Select by Polygon applies the selection mask layer to the hatch', async ({
  page,
}) => {
  const origin = await openApp(page);
  const center = { x: origin.x, y: origin.y };
  await createHatch(page, center);
  await page.mouse.click(origin.x + 350, origin.y + 220);
  const before = await savedDrawing(page);
  const hatchLayer = before.layers.find(
    (layer) => layer.id === before.hatches![0]!.layerId,
  )!;

  await openSelectionMask(page, origin);
  await page.getByLabel(hatchLayer.name, { exact: true }).uncheck();
  await page.getByRole('button', { name: 'Apply', exact: true }).click();
  await applyPolygonAndDelete(page, fence(center));

  const after = await savedDrawing(page);
  expect(hatchIds(after)).toEqual(hatchIds(before));
  expect(after.entities).toHaveLength(before.entities.length);
});

test('Select by Polygon excludes hatches on locked layers', async ({
  page,
}) => {
  const origin = await openApp(page);
  const center = { x: origin.x, y: origin.y };
  await createHatch(page, center);
  await page.mouse.click(origin.x + 350, origin.y + 220);
  const before = await savedDrawing(page);
  const hatchLayer = before.layers.find(
    (layer) => layer.id === before.hatches![0]!.layerId,
  )!;

  await page.getByRole('button', { name: 'Toggle layer sidebar' }).click();
  await page
    .getByRole('button', { name: `Locked: ${hatchLayer.name}`, exact: true })
    .click();
  await page.getByRole('button', { name: 'Toggle layer sidebar' }).click();
  await applyHatchOnlyMask(page, origin);
  await applyPolygonAndDelete(page, fence(center));

  const after = await savedDrawing(page);
  expect(hatchIds(after)).toEqual(hatchIds(before));
  expect(after.entities).toHaveLength(before.entities.length);
  expect(after.layers.find((layer) => layer.id === hatchLayer.id)?.locked).toBe(
    true,
  );
});

test('Select by Polygon keeps an individually locked hatch selectable', async ({
  page,
}) => {
  const origin = await openApp(page);
  const center = { x: origin.x, y: origin.y };
  await createHatch(page, center);
  await page.mouse.click(center.x, center.y, { button: 'right' });
  await page.getByRole('menuitem', { name: 'Lock', exact: true }).click();
  await page.mouse.click(origin.x + 350, origin.y + 220);
  const before = await savedDrawing(page);

  await applyPolygonAndDelete(page, fence(center));

  await expect(page.locator('.status-message')).toHaveText(
    'Locked objects cannot be changed; unlock them first.',
  );
  const after = await savedDrawing(page);
  expect(after).toEqual(before);
});
