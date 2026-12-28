import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import type { SnapCadDocument } from '../../src/core/storage/DocumentSchema';
import {
  drawAndSelectRectangle,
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

async function setLock(page: Page, at: Point, locked: boolean) {
  await page.mouse.click(at.x, at.y, { button: 'right' });
  await page
    .getByRole('menuitem', { name: locked ? 'Lock' : 'Unlock', exact: true })
    .click();
}

async function drawCorner(page: Page, origin: Point): Promise<void> {
  await page.keyboard.press('l');
  await page.mouse.click(origin.x - 100, origin.y);
  await page.mouse.click(origin.x, origin.y);
  await page.mouse.click(origin.x, origin.y);
  await page.mouse.click(origin.x, origin.y - 100);
  await page.keyboard.press('Escape');
}

test('locked geometry stays selectable and copyable but rejects edits', async ({
  page,
}) => {
  const origin = await openApp(page);
  const corners = await drawAndSelectRectangle(page, origin);
  const bottom = { x: origin.x, y: corners.bl.y };
  await setLock(page, bottom, true);
  expect((await savedDrawing(page)).entities[0]).toMatchObject({
    locked: true,
  });

  await page.keyboard.press('Delete');
  await expect(page.locator('.status-message')).toHaveText(
    'Locked objects cannot be changed; unlock them first.',
  );
  expect((await savedDrawing(page)).entities).toHaveLength(1);

  await page.keyboard.press('o');
  const copyTool = page.locator('.group-tool[data-tool="copy"]');
  await expect(copyTool).toHaveAttribute('aria-pressed', 'true');
  await expect(copyTool).not.toBeDisabled();
  await page.keyboard.press('v');

  await page.mouse.move(bottom.x, bottom.y);
  await page.mouse.down();
  await page.mouse.move(bottom.x + 40, bottom.y + 20, { steps: 5 });
  await page.mouse.up();
  expect((await savedDrawing(page)).entities).toHaveLength(1);

  await page.mouse.click(bottom.x, bottom.y);
  await page.keyboard.down('Control');
  await page.mouse.move(bottom.x, bottom.y);
  await page.mouse.down();
  await page.mouse.move(bottom.x + 120, bottom.y + 60, { steps: 5 });
  await page.mouse.up();
  await page.keyboard.up('Control');

  const copied = await savedDrawing(page);
  expect(copied.entities).toHaveLength(2);
  expect(copied.entities[0]).toMatchObject({ locked: true });
  expect(copied.entities[1]).toMatchObject({ locked: true });
  if (
    copied.entities[0]!.type !== 'rectangle' ||
    copied.entities[1]!.type !== 'rectangle'
  )
    throw new Error('expected rectangles');
  expect(copied.entities[1]!.origin).not.toEqual(copied.entities[0]!.origin);

  const copiedBottom = { x: bottom.x + 120, y: bottom.y + 60 };
  await setLock(page, copiedBottom, false);
  const unlocked = await savedDrawing(page);
  expect(unlocked.entities[0]).toMatchObject({ locked: true });
  expect(unlocked.entities[1]).toMatchObject({ locked: false });
  await page.keyboard.press('Delete');
  const remaining = await savedDrawing(page);
  expect(remaining.entities).toHaveLength(1);
  expect(remaining.entities[0]).toMatchObject({ locked: true });
});

test('Edit Objects locks and unlocks without editing a locked style', async ({
  page,
}) => {
  const origin = await openApp(page);
  await drawAndSelectRectangle(page, origin);
  await page.keyboard.press('Control+i');
  const dialog = page.getByRole('dialog');
  const locked = dialog.getByRole('checkbox', { name: 'Locked', exact: true });
  await locked.check();
  await dialog.getByRole('button', { name: 'Apply' }).click();
  await page.keyboard.press('Escape');
  expect((await savedDrawing(page)).entities[0]).toMatchObject({
    locked: true,
  });

  await page.keyboard.press('Control+i');
  await expect(locked).toBeChecked();
  await expect(dialog.getByLabel('Line Weight')).toBeDisabled();
  await expect(dialog.getByLabel('Line Style')).toBeDisabled();
  await locked.uncheck();
  await dialog.getByLabel('Line Weight').fill('0.5');
  await dialog.getByRole('button', { name: 'Apply' }).click();
  await page.keyboard.press('Escape');
  expect((await savedDrawing(page)).entities[0]).toMatchObject({
    locked: false,
    lineWidth: 0.5,
  });
});

test('trim rejects a locked target without changing the drawing', async ({
  page,
}) => {
  const origin = await openApp(page);
  await page.keyboard.press('l');
  await page.mouse.click(origin.x - 100, origin.y);
  await page.mouse.click(origin.x + 100, origin.y);
  await page.mouse.click(origin.x, origin.y - 80);
  await page.mouse.click(origin.x, origin.y + 80);
  await page.keyboard.press('v');

  const firstLine = { x: origin.x - 50, y: origin.y };
  await page.mouse.click(firstLine.x, firstLine.y);
  await setLock(page, firstLine, true);
  const before = await savedDrawing(page);
  await page.keyboard.press('t');
  await page.mouse.click(firstLine.x, firstLine.y);
  await expect(page.locator('.status-message')).toHaveText(
    'Locked objects cannot be changed; unlock them first.',
  );
  expect((await savedDrawing(page)).entities).toEqual(before.entities);
});

test('Edit Objects preserves lock state in a mixed selection', async ({
  page,
}) => {
  const origin = await openApp(page);
  const firstCenter = { x: origin.x - 180, y: origin.y };
  const secondCenter = { x: origin.x + 180, y: origin.y };
  const first = await drawAndSelectRectangle(page, firstCenter, 60, 40);
  const second = await drawAndSelectRectangle(page, secondCenter, 60, 40);
  const firstBottom = { x: firstCenter.x, y: first.bl.y };
  const secondBottom = { x: secondCenter.x, y: second.bl.y };
  await setLock(page, secondBottom, true);
  const before = await savedDrawing(page);

  await page.mouse.click(firstBottom.x, firstBottom.y);
  await page.keyboard.down('Shift');
  await page.mouse.click(secondBottom.x, secondBottom.y);
  await page.keyboard.up('Shift');
  await page.keyboard.press('Control+i');
  const dialog = page.getByRole('dialog');
  await expect(
    dialog.getByRole('checkbox', { name: 'Locked', exact: true }),
  ).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Apply' }).click();
  await expect(page.locator('.status-message')).toHaveText(
    'Locked objects cannot be changed; unlock them first.',
  );
  await page.keyboard.press('Escape');

  const after = await savedDrawing(page);
  expect(after.entities).toEqual(before.entities);
});

test('corner trim cannot extend a locked line', async ({ page }) => {
  const origin = await openApp(page);
  await page.keyboard.press('l');
  await page.mouse.click(origin.x + 2, origin.y - 2);
  await page.mouse.click(origin.x + 2, origin.y - 100);
  await page.mouse.click(origin.x - 100, origin.y);
  await page.mouse.click(origin.x - 2, origin.y);
  await page.keyboard.press('v');

  const lockedLine = { x: origin.x + 2, y: origin.y - 50 };
  await page.mouse.click(lockedLine.x, lockedLine.y);
  await setLock(page, lockedLine, true);
  const before = await savedDrawing(page);
  // Clear the selection: a non-empty selection means boundary mode, where
  // the corner-trim fallback does not run.
  await page.mouse.click(origin.x - 200, origin.y + 150);
  await page.keyboard.press('t');
  await page.mouse.click(origin.x, origin.y);

  await expect(page.locator('.status-message')).toHaveText(
    'Locked objects cannot be changed; unlock them first.',
  );
  expect((await savedDrawing(page)).entities).toEqual(before.entities);
});

test('re-chamfering keeps a locked corner connector', async ({ page }) => {
  const origin = await openApp(page);
  await drawCorner(page, origin);
  await selectRailTool(page, 'filletChamfer', 'chamfer');
  await page.mouse.click(origin.x - 50, origin.y);
  await page.mouse.click(origin.x, origin.y - 50);

  await page.keyboard.press('v');
  const connector = { x: origin.x - 3, y: origin.y - 3 };
  await page.mouse.click(connector.x, connector.y);
  await setLock(page, connector, true);
  const before = await savedDrawing(page);
  const connectorId = before.entities.find(
    (entity) =>
      (entity.type === 'line' || entity.type === 'arc') &&
      entity.cornerConnector,
  )?.id;
  expect(connectorId).toBeDefined();

  await selectRailTool(page, 'filletChamfer', 'chamfer');
  await page.mouse.click(origin.x - 50, origin.y);
  await page.mouse.click(origin.x, origin.y - 50);
  const after = await savedDrawing(page);
  expect(after.entities).toHaveLength(4);
  expect(
    after.entities.some(
      (entity) => entity.id === connectorId && entity.locked === true,
    ),
  ).toBe(true);
});

test('eye dropper explains a locked target', async ({ page }) => {
  const origin = await openApp(page);
  await drawAndSelectRectangle(
    page,
    { x: origin.x - 180, y: origin.y },
    60,
    40,
  );
  const second = await drawAndSelectRectangle(
    page,
    { x: origin.x + 180, y: origin.y },
    60,
    40,
  );
  const secondBottom = { x: origin.x + 180, y: second.bl.y };
  await setLock(page, secondBottom, true);

  await selectRailTool(page, 'select', 'eyeDropper');
  await page.mouse.click(origin.x - 180, origin.y + 40);
  await page.mouse.click(secondBottom.x, secondBottom.y);
  await expect(page.locator('.status-message')).toHaveText(
    'Locked objects cannot be changed; unlock them first.',
  );
});

test('dimension lock rejects delete and text edits but allows copy', async ({
  page,
}) => {
  const origin = await openApp(page);
  const rect = await drawAndSelectRectangle(page, origin);
  // Linear dimension of the bottom edge, placed well below the rectangle.
  await page.keyboard.press('d');
  await page.keyboard.press('d');
  await page.mouse.click(rect.bl.x, rect.bl.y);
  await page.mouse.click(rect.br.x, rect.br.y);
  const dimLine = { x: origin.x, y: rect.bl.y + 120 };
  // Snapping off, so the placement lands exactly on dimLine.
  const snap = page
    .locator('.topbar')
    .getByRole('button', { name: 'Snap', exact: true });
  await snap.click();
  await page.mouse.click(dimLine.x, dimLine.y);
  await snap.click();
  await page.keyboard.press('v');
  expect((await savedDrawing(page)).dimensions).toHaveLength(1);

  // Right-click on the dimension line opens the dimension menu.
  await page.mouse.click(dimLine.x, dimLine.y, { button: 'right' });
  await page.getByRole('menuitem', { name: 'Lock', exact: true }).click();
  expect((await savedDrawing(page)).dimensions[0]).toMatchObject({
    locked: true,
  });

  // Delete is rejected without changes.
  await page.keyboard.press('Delete');
  await expect(page.locator('.status-message')).toHaveText(
    'Locked objects cannot be changed; unlock them first.',
  );
  expect((await savedDrawing(page)).dimensions).toHaveLength(1);

  // The text HUD opens, but applying rejects the edit.
  await page.mouse.click(dimLine.x, dimLine.y);
  const textField = page.getByLabel('Text', { exact: true });
  await expect(textField).toBeVisible();
  await textField.fill('XX');
  await textField.press('Enter');
  await expect(page.locator('.status-message')).toHaveText(
    'Locked objects cannot be changed; unlock them first.',
  );
  // Blur the HUD field so Ctrl+S reaches the app shortcut again.
  await textField.blur();
  const savedDimension = (await savedDrawing(page)).dimensions[0]!;
  expect(
    'textOverride' in savedDimension ? savedDimension.textOverride : undefined,
  ).toBeUndefined();
  await page.keyboard.press('Escape');

  // Copy and paste keep the lock.
  await page.keyboard.press('Control+c');
  await page.keyboard.press('Control+v');
  const copied = await savedDrawing(page);
  expect(copied.dimensions).toHaveLength(2);
  expect(
    copied.dimensions.every((dimension) => dimension.locked === true),
  ).toBe(true);
  await page.keyboard.press('Control+z');
  expect((await savedDrawing(page)).dimensions).toHaveLength(1);

  // Unlock makes Delete work again; Undo restores the dimension.
  await page.mouse.click(dimLine.x, dimLine.y, { button: 'right' });
  await page.getByRole('menuitem', { name: 'Unlock', exact: true }).click();
  expect((await savedDrawing(page)).dimensions[0]).toMatchObject({
    locked: false,
  });
  await page.mouse.click(dimLine.x, dimLine.y);
  await page.keyboard.press('Delete');
  expect((await savedDrawing(page)).dimensions).toHaveLength(0);
  await page.keyboard.press('Control+z');
  expect((await savedDrawing(page)).dimensions).toHaveLength(1);
});

test('hatch lock rejects delete, fill and hatch editing but allows copy', async ({
  page,
}) => {
  const origin = await openApp(page);
  await drawAndSelectRectangle(page, origin, 40, 20);
  await page.keyboard.press('Control+b');
  expect((await savedDrawing(page)).hatches).toHaveLength(1);

  // Right-click inside the hatch area opens the hatch menu.
  await page.mouse.click(origin.x, origin.y, { button: 'right' });
  await page.getByRole('menuitem', { name: 'Lock', exact: true }).click();
  expect((await savedDrawing(page)).hatches![0]).toMatchObject({
    locked: true,
  });

  // Delete is rejected without changes.
  await page.keyboard.press('Delete');
  await expect(page.locator('.status-message')).toHaveText(
    'Locked objects cannot be changed; unlock them first.',
  );
  expect((await savedDrawing(page)).hatches).toHaveLength(1);

  // Fill and Hatch… reject the locked hatch without opening the dialog.
  await page.keyboard.press('Control+b');
  await expect(page.locator('.status-message')).toHaveText(
    'Locked objects cannot be changed; unlock them first.',
  );
  expect((await savedDrawing(page)).hatches![0]).toMatchObject({
    kind: 'solid',
  });
  await page.keyboard.press('Control+h');
  await expect(page.locator('.status-message')).toHaveText(
    'Locked objects cannot be changed; unlock them first.',
  );
  await expect(page.getByRole('dialog')).toHaveCount(0);

  // Copy and paste keep the lock.
  await page.keyboard.press('Control+c');
  await page.keyboard.press('Control+v');
  const copied = await savedDrawing(page);
  expect(copied.hatches).toHaveLength(2);
  expect(copied.hatches!.every((hatch) => hatch.locked === true)).toBe(true);
  await page.keyboard.press('Control+z');
  expect((await savedDrawing(page)).hatches).toHaveLength(1);

  // Unlock, delete, undo.
  await page.mouse.click(origin.x, origin.y, { button: 'right' });
  await page.getByRole('menuitem', { name: 'Unlock', exact: true }).click();
  expect((await savedDrawing(page)).hatches![0]).toMatchObject({
    locked: false,
  });
  await page.mouse.click(origin.x, origin.y);
  await page.keyboard.press('Delete');
  expect((await savedDrawing(page)).hatches ?? []).toEqual([]);
  await page.keyboard.press('Control+z');
  expect((await savedDrawing(page)).hatches).toHaveLength(1);
});
