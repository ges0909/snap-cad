import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import type { ScattoCadDocument } from '../../src/core/storage/DocumentSchema';
import { openApp, type Point } from './helpers';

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

/** Whether the scene canvas has any drawn pixel around `at`. */
async function sceneInk(page: Page, at: Point, halfSpan = 3): Promise<boolean> {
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

test('clicking the line tool twice in the same spot creates a point with a + marker', async ({
  page,
}) => {
  const origin = await openApp(page);
  await page.keyboard.press('l');
  await page.mouse.click(origin.x + 60, origin.y - 40);
  await page.mouse.click(origin.x + 60, origin.y - 40);

  const drawing = await savedDrawing(page);
  expect(drawing.entities).toHaveLength(1);
  const line = drawing.entities[0]!;
  expect(line.type).toBe('line');
  if (line.type === 'line') {
    expect(line.start).toEqual(line.end);
  }

  // The point displays a + marker on the scene canvas.
  expect(await sceneInk(page, { x: origin.x + 60, y: origin.y - 40 })).toBe(
    true,
  );
});

test('typing length 0 creates a point and the selection HUD regrows it', async ({
  page,
}) => {
  const origin = await openApp(page);
  await page.keyboard.press('l');
  await page.mouse.click(origin.x - 80, origin.y + 30);
  await page.keyboard.type('0');
  await page.keyboard.press('Enter');

  const drawing = await savedDrawing(page);
  expect(drawing.entities).toHaveLength(1);
  const line = drawing.entities[0]!;
  expect(line.type).toBe('line');
  if (line.type === 'line') {
    expect(line.start).toEqual(line.end);
  }

  // The point is selectable and shows a length of 0 in the selection HUD.
  await page.keyboard.press('v');
  await page.mouse.click(origin.x - 80, origin.y + 30);
  const length = page.locator('.statusbar').getByLabel('Length', {
    exact: true,
  });
  await expect(length).toHaveValue('0.00');

  // Typing a length regrows the point into a normal line.
  await length.fill('25');
  await length.press('Enter');
  await expect(length).toHaveValue('25.00');
  const regrown = await savedDrawing(page);
  const regrownLine = regrown.entities[0]!;
  if (regrownLine.type === 'line') {
    expect(regrownLine.start).not.toEqual(regrownLine.end);
  } else {
    throw new Error('expected a line');
  }
});
