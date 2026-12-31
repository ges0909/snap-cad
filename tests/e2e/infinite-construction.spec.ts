import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import type { ScattoCadDocument } from '../../src/core/storage/DocumentSchema';
import { openApp, selectRailTool, type Point } from './helpers';

test.beforeEach(async ({ page }) => {
  // Without the File System Access API, saving falls back to a download.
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

/** Whether the persistent scene canvas has any drawn pixel around `at`. */
async function sceneInk(page: Page, at: Point, halfSpan = 2): Promise<boolean> {
  return page.locator('canvas.scene').evaluate(
    (canvas: HTMLCanvasElement, { at, halfSpan }) => {
      const box = canvas.getBoundingClientRect();
      const ratio = canvas.width / box.width;
      const context = canvas.getContext('2d')!;
      const data = context.getImageData(
        Math.round((at.x - box.left - halfSpan) * ratio),
        Math.round((at.y - box.top - halfSpan) * ratio),
        Math.round(2 * halfSpan * ratio),
        Math.round(2 * halfSpan * ratio),
      ).data;
      for (let index = 3; index < data.length; index += 4)
        if (data[index]! > 0) return true;
      return false;
    },
    { at, halfSpan },
  );
}

/** Samples several points; center line styles have dash gaps. */
async function sceneInkAny(
  page: Page,
  points: readonly Point[],
): Promise<boolean> {
  for (const point of points) {
    if (await sceneInk(page, point)) return true;
  }
  return false;
}

/** Horizontal construction line above the origin; returns far sample points
 *  on its supporting line, well outside the stored segment. */
async function drawConstructionLine(
  page: Page,
  origin: Point,
): Promise<{ start: Point; end: Point; far: Point[] }> {
  const start = { x: origin.x - 40, y: origin.y - 60 };
  const end = { x: origin.x + 40, y: origin.y - 60 };
  await page.mouse.click(start.x, start.y);
  await page.mouse.click(end.x, end.y);
  const far = [150, 200, 250, 300, 350].map((dx) => ({
    x: origin.x + dx,
    y: origin.y - 60,
  }));
  return { start, end, far };
}

test('infinite construction lines render across the viewport, hit along the supporting line and persist the flag', async ({
  page,
}) => {
  const origin = await openApp(page);
  await selectRailTool(page, 'line', 'constructionLine');
  await page.getByRole('button', { name: 'Infinite', exact: true }).click();
  const { far } = await drawConstructionLine(page, origin);

  // The stored segment is 80 px wide; the rendered line reaches far beyond it.
  expect(await sceneInkAny(page, far)).toBe(true);

  const drawing = await savedDrawing(page);
  const line = drawing.entities.find((entity) => entity.type === 'line');
  expect(line).toMatchObject({
    infiniteConstruction: true,
    lineStyle: 'center',
  });

  // A click far outside the stored segment but on the supporting line
  // selects the line; Delete removes it.
  await page.keyboard.press('v');
  await page.mouse.click(far[3]!.x, far[3]!.y);
  await page.keyboard.press('Delete');
  const afterDelete = await savedDrawing(page);
  expect(afterDelete.entities).toHaveLength(0);
});

test('without the Infinite mode construction lines keep the plain segment behavior', async ({
  page,
}) => {
  const origin = await openApp(page);
  await selectRailTool(page, 'line', 'constructionLine');
  const { far } = await drawConstructionLine(page, origin);

  expect(await sceneInkAny(page, far)).toBe(false);

  const drawing = await savedDrawing(page);
  const line = drawing.entities.find((entity) => entity.type === 'line');
  expect(line).toBeDefined();
  expect(line).not.toHaveProperty('infiniteConstruction');

  // A click outside the stored segment selects nothing.
  await page.keyboard.press('v');
  await page.mouse.click(far[3]!.x, far[3]!.y);
  await page.keyboard.press('Delete');
  const afterDelete = await savedDrawing(page);
  expect(afterDelete.entities).toHaveLength(1);
});
