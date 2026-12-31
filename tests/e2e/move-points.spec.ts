import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import type { ScattoCadDocument } from '../../src/core/storage/DocumentSchema';
import { helpLine, openApp, type Point } from './helpers';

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

/** Draws a rectangle spanning world x -100..100, y -50..50 (screen y flipped). */
async function drawRectangle(page: Page, origin: Point): Promise<void> {
  await page.keyboard.press('r');
  await page.mouse.click(origin.x - 100, origin.y + 50);
  await page.mouse.click(origin.x + 100, origin.y - 50);
  await page.keyboard.press('v');
}

/** Left-to-right fence; encloses nothing unless it covers a whole entity. */
async function fence(page: Page, from: Point, to: Point): Promise<void> {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 5 });
  await page.mouse.up();
}

const onlyRectangle = (drawing: ScattoCadDocument) => {
  const rectangle = drawing.entities.find(
    (entity) => entity.type === 'rectangle',
  );
  if (!rectangle || rectangle.type !== 'rectangle')
    throw new Error('expected rectangle');
  return rectangle;
};

const onlyLine = (drawing: ScattoCadDocument) => {
  const line = drawing.entities.find((entity) => entity.type === 'line');
  if (!line || line.type !== 'line') throw new Error('expected line');
  return line;
};

test('move tool sizes a fence-selected rectangle corner by typed X/Y values', async ({
  page,
}) => {
  const origin = await openApp(page);
  await drawRectangle(page, origin);
  // Fence only the bottom-right corner (world 100,-50); the rectangle itself
  // is not enclosed, so the selection is points-only.
  await fence(
    page,
    { x: origin.x + 90, y: origin.y + 40 },
    { x: origin.x + 110, y: origin.y + 60 },
  );
  await page.keyboard.press('m');
  await expect(helpLine(page)).toContainText('type X and Y');
  await expect(helpLine(page)).toContainText('set base point');
  // The X/Y fields offer themselves without a reference-point pick.
  await expect(
    page.locator('.statusbar').getByLabel('X', { exact: true }).first(),
  ).toBeVisible();
  await page.keyboard.type('+10');
  await page.keyboard.press('Tab');
  await page.keyboard.type('-10');
  await page.keyboard.press('Enter');

  // The corner moved +10/-10 in world units; the opposite corner stays fixed,
  // so width and height each grow by 10.
  const sized = onlyRectangle(await savedDrawing(page));
  expect(sized.width).toBeCloseTo(210);
  expect(sized.height).toBeCloseTo(110);

  // One undo restores the original rectangle.
  await page.keyboard.press('Control+z');
  const restored = onlyRectangle(await savedDrawing(page));
  expect(restored.width).toBeCloseTo(200);
  expect(restored.height).toBeCloseTo(100);
});

test('move tool sizes a fence-selected line endpoint numerically', async ({
  page,
}) => {
  const origin = await openApp(page);
  await page.keyboard.press('l');
  await page.mouse.click(origin.x - 120, origin.y);
  await page.mouse.click(origin.x + 120, origin.y);
  await page.keyboard.press('v');
  await fence(
    page,
    { x: origin.x + 110, y: origin.y - 10 },
    { x: origin.x + 130, y: origin.y + 10 },
  );
  await page.keyboard.press('m');
  await page.keyboard.type('25');
  await page.keyboard.press('Enter');

  const line = onlyLine(await savedDrawing(page));
  expect(line.start.x).toBeCloseTo(-120);
  expect(line.end.x).toBeCloseTo(145);
  expect(line.end.y).toBeCloseTo(0);

  await page.keyboard.press('Control+z');
  expect(onlyLine(await savedDrawing(page)).end.x).toBeCloseTo(120);
});

test('move tool rejects an unsupported point set without changes', async ({
  page,
}) => {
  const origin = await openApp(page);
  await drawRectangle(page, origin);
  // Fence the right edge: two corners (bottom-right and top-right) are
  // collected, which moveEntityPoints rejects atomically.
  await fence(
    page,
    { x: origin.x + 90, y: origin.y - 60 },
    { x: origin.x + 110, y: origin.y + 60 },
  );
  await page.keyboard.press('m');
  await page.keyboard.type('5');
  await page.keyboard.press('Enter');

  await expect(page.locator('.status-message')).toHaveText(
    'Unsupported point selection — only one rectangle corner or all four can move.',
  );
  const rectangle = onlyRectangle(await savedDrawing(page));
  expect(rectangle.width).toBeCloseTo(200);
  expect(rectangle.height).toBeCloseTo(100);
});

test('move tool still moves whole entities when entities are selected', async ({
  page,
}) => {
  const origin = await openApp(page);
  await drawRectangle(page, origin);
  const before = onlyRectangle(await savedDrawing(page));
  // Right-to-left fence across the right edge: intersection selects the
  // rectangle entity and collects only its two right corners. The entity
  // selection must win over the point selection.
  await fence(
    page,
    { x: origin.x + 150, y: origin.y + 100 },
    { x: origin.x + 50, y: origin.y - 100 },
  );
  await page.keyboard.press('m');
  await page.mouse.click(origin.x, origin.y);
  await page.keyboard.type('30');
  await page.keyboard.press('Tab');
  await page.keyboard.type('40');
  await page.keyboard.press('Enter');

  const after = onlyRectangle(await savedDrawing(page));
  expect(after.width).toBeCloseTo(before.width);
  expect(after.height).toBeCloseTo(before.height);
  expect(after.origin.x - before.origin.x).toBeCloseTo(30);
  expect(after.origin.y - before.origin.y).toBeCloseTo(40);
});

test('move tool moves fence-selected points by click base and target', async ({
  page,
}) => {
  const origin = await openApp(page);
  await page.keyboard.press('l');
  await page.mouse.click(origin.x - 120, origin.y);
  await page.mouse.click(origin.x + 120, origin.y);
  await page.keyboard.press('v');
  await fence(
    page,
    { x: origin.x + 110, y: origin.y - 10 },
    { x: origin.x + 130, y: origin.y + 10 },
  );
  await page.keyboard.press('m');
  await expect(helpLine(page)).toContainText('type X and Y');
  // First click sets the reference point, second click commits the delta.
  // The target stays clear of the alignment guides through the base point.
  await page.mouse.click(origin.x + 120, origin.y);
  await expect(helpLine(page)).toContainText('set destination');
  await expect(helpLine(page)).toContainText('type X and Y');
  await expect(helpLine(page)).not.toContainText('copy');
  await page.mouse.click(origin.x + 150, origin.y + 30);

  const line = onlyLine(await savedDrawing(page));
  expect(line.start.x).toBeCloseTo(-120);
  expect(line.end.x).toBeCloseTo(150);
  expect(line.end.y).toBeCloseTo(-30);
});
