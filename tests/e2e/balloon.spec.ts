import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import type { SnapCadDocument } from '../../src/core/storage/DocumentSchema';
import { resolveDimension } from '../../src/core/entities/dimensions';
import { openApp, selectRailTool, type Point } from './helpers';

test.beforeEach(async ({ page }) => {
  // Without the File System Access API, saving falls back to a download.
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

/** Draws a horizontal line through the origin and returns to select. */
async function drawLine(page: Page, origin: Point): Promise<void> {
  await page.keyboard.press('l');
  await page.mouse.click(origin.x - 100, origin.y);
  await page.mouse.click(origin.x + 100, origin.y);
  await page.keyboard.press('v');
}

const onlyBalloon = (drawing: SnapCadDocument) => {
  const dimension = drawing.dimensions[0];
  if (!dimension || dimension.type !== 'dimension_balloon')
    throw new Error('expected balloon dimension');
  return dimension;
};

test('balloon dimension anchors on geometry and commits with defaults', async ({
  page,
}) => {
  const origin = await openApp(page);
  await drawLine(page, origin);

  await selectRailTool(page, 'dimension', 'dimensionBalloon');
  // First click on the line body sets the associative anchor.
  await page.mouse.click(origin.x, origin.y);
  await expect(page.getByLabel('Text', { exact: true })).toBeVisible();
  await expect(page.getByLabel('Width', { exact: true })).toBeVisible();
  // Second click places the balloon frame.
  const place = { x: origin.x + 150, y: origin.y - 150 };
  await page.mouse.click(place.x, place.y);

  const drawing = await savedDrawing(page);
  expect(drawing.dimensions).toHaveLength(1);
  const balloon = onlyBalloon(drawing);
  const line = drawing.entities.find((entity) => entity.type === 'line');
  expect(balloon.anchor.entityId).toBe(line!.id);
  expect(balloon.text).toBe('1');
  expect(balloon.width).toBeCloseTo(10, 6);

  // Resolved geometry: leader from the anchor to the frame edge plus a
  // full-circle frame around the balloon point.
  const geometry = resolveDimension(balloon, drawing);
  expect(geometry.text).toBe('1');
  expect(geometry.textBackground).toBe(false);
  expect(geometry.segments).toHaveLength(1);
  const [anchor, leaderEnd] = geometry.segments[0]!;
  const leaderLength = Math.hypot(
    leaderEnd.x - anchor.x,
    leaderEnd.y - anchor.y,
  );
  const frameDistance = Math.hypot(
    balloon.balloonPoint.x - anchor.x,
    balloon.balloonPoint.y - anchor.y,
  );
  expect(frameDistance).toBeCloseTo(Math.hypot(150, 150), 0);
  expect(leaderLength).toBeCloseTo(frameDistance - 5, 6);
  expect(geometry.arc?.radius).toBeCloseTo(5, 6);
});

test('HUD text and width override the defaults and the text HUD edits later', async ({
  page,
}) => {
  const origin = await openApp(page);
  await drawLine(page, origin);

  await selectRailTool(page, 'dimension', 'dimensionBalloon');
  await page.mouse.click(origin.x, origin.y);
  // Enter commits at the cursor position: move to the balloon place first.
  await page.mouse.move(origin.x + 150, origin.y - 150);
  await page.getByLabel('Text', { exact: true }).fill('A7');
  const width = page.getByLabel('Width', { exact: true });
  await width.fill('20');
  await width.press('Enter');

  const drawing = await savedDrawing(page);
  expect(drawing.dimensions).toHaveLength(1);
  const balloon = onlyBalloon(drawing);
  expect(balloon.text).toBe('A7');
  expect(balloon.width).toBeCloseTo(20, 6);

  // Selecting the balloon opens the text HUD without tolerance fields.
  await page.keyboard.press('v');
  await page.mouse.click(origin.x + 150, origin.y - 150);
  const textField = page.getByLabel('Text', { exact: true });
  await expect(textField).toBeVisible();
  await expect(
    page.getByLabel('Tolerance +', { exact: true }),
  ).not.toBeVisible();
  await textField.fill('B3');
  await textField.press('Enter');
  // Blur the HUD field so Ctrl+S reaches the app shortcut again.
  await textField.blur();
  expect(onlyBalloon(await savedDrawing(page)).text).toBe('B3');
});

test('Escape clears the anchor, undo removes the balloon, a deleted line freezes it', async ({
  page,
}) => {
  const origin = await openApp(page);
  await drawLine(page, origin);

  await selectRailTool(page, 'dimension', 'dimensionBalloon');
  // Escape after the anchor pick clears it: the next click starts over.
  await page.mouse.click(origin.x, origin.y);
  await page.keyboard.press('Escape');
  await page.mouse.click(origin.x + 150, origin.y - 150);
  expect((await savedDrawing(page)).dimensions).toHaveLength(0);

  // Create a balloon and undo it as one step.
  await page.mouse.click(origin.x, origin.y);
  await page.mouse.click(origin.x + 150, origin.y - 150);
  expect((await savedDrawing(page)).dimensions).toHaveLength(1);
  await page.keyboard.press('Control+z');
  expect((await savedDrawing(page)).dimensions).toHaveLength(0);

  // Deleting the anchored line keeps the balloon at its frozen anchor.
  await page.mouse.click(origin.x, origin.y);
  await page.mouse.click(origin.x + 150, origin.y - 150);
  await page.keyboard.press('v');
  await page.mouse.click(origin.x + 50, origin.y);
  await page.keyboard.press('Delete');
  const drawing = await savedDrawing(page);
  expect(drawing.entities).toHaveLength(0);
  expect(drawing.dimensions).toHaveLength(1);
  const geometry = resolveDimension(onlyBalloon(drawing), drawing);
  expect(geometry.segments).toHaveLength(1);
});
