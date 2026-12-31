import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import type { SnapCadDocument } from '../../src/core/storage/DocumentSchema';
import { helpLine, openApp, type Point } from './helpers';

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

const readout = (page: Page) => page.locator('.zoom-scale');

async function activateZoom(page: Page): Promise<void> {
  await page.locator('[data-group="zoom"] .group-tool').click();
}

/** World coordinates the status bar shows for a hovered screen point. */
async function coordinateAt(
  page: Page,
  at: Point,
): Promise<{ x: number; y: number }> {
  await page.mouse.move(at.x, at.y);
  const texts = await page
    .locator('.status-right .coordinate')
    .allTextContents();
  const value = (text: string) => Number(text.replace(/[^-\d.]/g, ''));
  return { x: value(texts[0]!), y: value(texts[1]!) };
}

test('click zooms by factor 2 centered on the click point, Ctrl/Alt reverses', async ({
  page,
}) => {
  const origin = await openApp(page);
  await activateZoom(page);
  await expect(helpLine(page)).toContainText('zoom in');
  await expect(helpLine(page)).toContainText('zoom to box');
  await expect(readout(page)).toHaveValue('100%');

  // The clicked world point (200, 0) moves to the viewport center at 200%.
  const click = { x: origin.x + 200, y: origin.y };
  expect(await coordinateAt(page, click)).toEqual({ x: 200, y: 0 });
  await page.mouse.click(click.x, click.y);
  await expect(readout(page)).toHaveValue('200%');
  const center = await coordinateAt(page, origin);
  expect(center.x).toBeCloseTo(200, 5);
  expect(center.y).toBeCloseTo(0, 5);

  // Ctrl+click zooms back out by factor 1/2.
  await page.keyboard.down('Control');
  await page.mouse.click(origin.x, origin.y);
  await page.keyboard.up('Control');
  await expect(readout(page)).toHaveValue('100%');

  // Zooming never touches the document.
  const drawing = await savedDrawing(page);
  expect(drawing.entities).toHaveLength(0);
});

test('dragging a box fits the area, Ctrl/Alt+drag shrinks the screen to it', async ({
  page,
}) => {
  const origin = await openApp(page);
  await activateZoom(page);
  const from = { x: origin.x - 100, y: origin.y - 50 };
  const to = { x: origin.x + 100, y: origin.y + 50 };

  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 6 });
  await page.mouse.up();
  const zoomedIn = parseInt(await readout(page).inputValue(), 10);
  expect(zoomedIn).toBeGreaterThan(100);

  await page.keyboard.down('Control');
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 6 });
  await page.mouse.up();
  await page.keyboard.up('Control');
  const zoomedOut = parseInt(await readout(page).inputValue(), 10);
  expect(zoomedOut).toBeLessThan(zoomedIn);
});

test('Escape leaves the zoom tool for the select tool', async ({ page }) => {
  await openApp(page);
  await activateZoom(page);
  const button = page.locator('[data-group="zoom"] .group-tool');
  await expect(button).toHaveClass(/active/);
  await page.keyboard.press('Escape');
  await expect(button).not.toHaveClass(/active/);
});
