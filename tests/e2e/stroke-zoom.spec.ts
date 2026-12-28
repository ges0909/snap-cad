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

/** Shift+Ctrl+Alt+drag: stroke zoom (Graphite 13-3, SnapCAD modifier). */
async function strokeDrag(page: Page, from: Point, to: Point): Promise<void> {
  await page.keyboard.down('Shift');
  await page.keyboard.down('Control');
  await page.keyboard.down('Alt');
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 6 });
  await page.mouse.up();
  await page.keyboard.up('Alt');
  await page.keyboard.up('Control');
  await page.keyboard.up('Shift');
}

const readout = (page: Page) => page.locator('.zoom-readout');

test('stroke zoom in fits the dragged box and the reverse stroke restores the magnification', async ({
  page,
}) => {
  const origin = await openApp(page);
  await expect(readout(page)).toHaveText('100%');

  // Upper left → lower right zooms into the stroked area.
  await strokeDrag(
    page,
    { x: origin.x - 100, y: origin.y - 50 },
    { x: origin.x + 100, y: origin.y + 50 },
  );
  await expect(readout(page)).not.toHaveText('100%');

  // The document itself is untouched.
  const drawing = await savedDrawing(page);
  expect(drawing.entities).toHaveLength(0);

  // Lower right → upper left restores the previous magnification.
  await strokeDrag(
    page,
    { x: origin.x + 100, y: origin.y + 50 },
    { x: origin.x - 100, y: origin.y - 50 },
  );
  await expect(readout(page)).toHaveText('100%');
});

test('stroke zoom out shrinks the screen and the reverse stroke restores it', async ({
  page,
}) => {
  const origin = await openApp(page);
  await expect(readout(page)).toHaveText('100%');

  // Upper right → lower left zooms out.
  await strokeDrag(
    page,
    { x: origin.x + 100, y: origin.y - 50 },
    { x: origin.x - 100, y: origin.y + 50 },
  );
  const zoomedOut = parseInt((await readout(page).textContent()) ?? '0', 10);
  expect(zoomedOut).toBeGreaterThan(0);
  expect(zoomedOut).toBeLessThan(100);

  // Lower left → upper right restores the previous magnification.
  await strokeDrag(
    page,
    { x: origin.x - 100, y: origin.y + 50 },
    { x: origin.x + 100, y: origin.y - 50 },
  );
  await expect(readout(page)).toHaveText('100%');
});

test('stroke zoom during a line operation places no points and shows a hint', async ({
  page,
}) => {
  const origin = await openApp(page);
  await page.keyboard.press('l');
  await page.mouse.click(origin.x - 100, origin.y - 50);

  await page.keyboard.down('Shift');
  await page.keyboard.down('Control');
  await page.keyboard.down('Alt');
  await expect(helpLine(page)).toContainText('stroke zoom');
  await page.mouse.move(origin.x, origin.y);
  await page.mouse.down();
  await page.mouse.move(origin.x + 120, origin.y + 60, { steps: 6 });
  await page.mouse.up();
  await page.keyboard.up('Alt');
  await page.keyboard.up('Control');
  await page.keyboard.up('Shift');

  await page.mouse.click(origin.x + 100, origin.y + 50);
  const drawing = await savedDrawing(page);
  expect(drawing.entities).toHaveLength(1);
  expect(drawing.entities[0]!.type).toBe('line');

  // One undo removes the line: the zoom created no history entry.
  await page.keyboard.press('Control+z');
  const undone = await savedDrawing(page);
  expect(undone.entities).toHaveLength(0);
});
