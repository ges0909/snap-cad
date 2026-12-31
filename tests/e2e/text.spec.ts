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

async function createText(
  page: Page,
  at: Point,
  label = 'Room',
  height = '20',
  rotation = '0',
): Promise<void> {
  await page.keyboard.press('x');
  await expect(helpLine(page)).toContainText('choose text position');
  await page.mouse.click(at.x, at.y);
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await dialog.getByLabel('Annotation text', { exact: true }).fill(label);
  await dialog.getByLabel('Text height', { exact: true }).fill(height);
  await dialog.getByLabel('Rotation (deg)', { exact: true }).fill(rotation);
  await dialog.getByRole('button', { name: 'Apply', exact: true }).click();
  await expect(dialog).not.toBeVisible();
}

test('creates and edits a native text annotation with formulas and one undo step', async ({
  page,
}) => {
  const origin = await openApp(page);
  const at = { x: origin.x - 80, y: origin.y - 40 };
  await createText(page, at, 'Room', '10*2', '15+15');

  const created = await savedDrawing(page);
  expect(created.texts).toHaveLength(1);
  expect(created.texts![0]).toMatchObject({
    type: 'text',
    layerId: 'layer-0',
    text: 'Room',
    height: 20,
  });
  expect(created.texts![0]!.position.x).toBeCloseTo(-80);
  expect(created.texts![0]!.position.y).toBeCloseTo(40);
  expect(created.texts![0]!.rotation).toBeCloseTo(Math.PI / 6);

  await page.keyboard.press('v');
  await page.mouse.dblclick(at.x + 1, at.y - 1);
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('heading')).toHaveText('Edit text');
  await dialog
    .getByLabel('Annotation text', { exact: true })
    .fill('Living room');
  await dialog.getByLabel('Text height', { exact: true }).fill('25');
  await dialog.getByLabel('Rotation (deg)', { exact: true }).fill('0');
  await dialog.getByRole('button', { name: 'Apply', exact: true }).click();
  await expect(dialog).not.toBeVisible();

  const edited = await savedDrawing(page);
  expect(edited.texts).toHaveLength(1);
  expect(edited.texts![0]).toMatchObject({
    text: 'Living room',
    height: 25,
    rotation: 0,
  });
  await page.keyboard.press('Control+z');
  const undone = await savedDrawing(page);
  expect(undone.texts![0]).toMatchObject({ text: 'Room', height: 20 });
  expect(undone.texts![0]!.rotation).toBeCloseTo(Math.PI / 6);

  await page.mouse.click(at.x + 1, at.y - 1, { button: 'right' });
  await page.getByRole('menuitem', { name: 'Edit text', exact: true }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).not.toBeVisible();
});

test('applying an unchanged rotation creates no undo step or float noise', async ({
  page,
}) => {
  const origin = await openApp(page);
  const at = { x: origin.x - 60, y: origin.y - 40 };
  await createText(page, at, 'Room', '20', '15');
  await page.keyboard.press('v');
  await page.mouse.dblclick(at.x + 1, at.y - 1);
  const dialog = page.getByRole('dialog');
  await expect(
    dialog.getByLabel('Rotation (deg)', { exact: true }),
  ).toHaveValue('15');
  await dialog.getByRole('button', { name: 'Apply', exact: true }).click();
  await page.keyboard.press('Control+z');
  expect((await savedDrawing(page)).texts ?? []).toEqual([]);
});

test('moves and copies text with the dedicated transform tools', async ({
  page,
}) => {
  const origin = await openApp(page);
  const at = { x: origin.x - 60, y: origin.y + 30 };
  await createText(page, at);
  await page.keyboard.press('v');
  await page.mouse.click(at.x + 1, at.y - 1);
  await page.getByRole('button', { name: 'Snap', exact: true }).click();

  await page.keyboard.press('m');
  await page.mouse.click(at.x + 1, at.y - 1);
  await expect(page.locator('.group-tool[data-tool="move"]')).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await page.keyboard.type('10');
  await page.keyboard.press('Tab');
  await page.keyboard.type('20');
  await page.keyboard.press('Enter');
  const moved = await savedDrawing(page);
  expect(moved.texts).toHaveLength(1);
  expect(moved.texts![0]!.position.x).toBeCloseTo(-50);
  expect(moved.texts![0]!.position.y).toBeCloseTo(-10);

  await page.keyboard.press('o');
  const movedAt = { x: origin.x - 49, y: origin.y + 9 };
  await page.mouse.move(movedAt.x, movedAt.y);
  await page.mouse.down();
  await page.mouse.move(movedAt.x + 40, movedAt.y + 20, { steps: 8 });
  await page.mouse.up();
  const copied = await savedDrawing(page);
  expect(copied.texts).toHaveLength(2);
  expect(copied.texts![0]!.position.x).toBeCloseTo(-50);
  expect(copied.texts![0]!.position.y).toBeCloseTo(-10);
  expect(copied.texts![1]!.position.x).toBeCloseTo(-10);
  expect(copied.texts![1]!.position.y).toBeCloseTo(-30);
});

test('selects, drag-moves and nudges text without changing its content', async ({
  page,
}) => {
  const origin = await openApp(page);
  const at = { x: origin.x - 60, y: origin.y + 30 };
  await createText(page, at);
  await page.keyboard.press('v');
  await page.mouse.click(at.x + 1, at.y - 1);
  await page.getByRole('button', { name: 'Snap', exact: true }).click();

  await page.mouse.move(at.x + 1, at.y - 1);
  await page.mouse.down();
  await page.mouse.move(at.x + 41, at.y + 19, { steps: 8 });
  await page.mouse.up();
  const moved = await savedDrawing(page);
  expect(moved.texts![0]!.position.x).not.toBeCloseTo(-60);
  expect(moved.texts![0]!.position.y).not.toBeCloseTo(-30);
  expect(moved.texts![0]).toMatchObject({ text: 'Room', height: 20 });

  const beforeNudge = moved.texts![0]!.position;
  await page.keyboard.press('ArrowRight');
  const nudged = await savedDrawing(page);
  expect(nudged.texts![0]!.position.x).toBeCloseTo(beforeNudge.x + 1);
  expect(nudged.texts![0]!.position.y).toBeCloseTo(beforeNudge.y);

  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+z');
  const undone = await savedDrawing(page);
  expect(undone.texts![0]!.position.x).toBeCloseTo(-60);
  expect(undone.texts![0]!.position.y).toBeCloseTo(-30);
});

test('locks and unlocks text through its context menu without partial deletes', async ({
  page,
}) => {
  const origin = await openApp(page);
  const at = { x: origin.x - 50, y: origin.y };
  await createText(page, at);
  await page.keyboard.press('v');
  await page.mouse.click(at.x + 1, at.y - 1, { button: 'right' });
  await page.getByRole('menuitem', { name: 'Lock', exact: true }).click();
  expect((await savedDrawing(page)).texts![0]).toMatchObject({ locked: true });

  await page.keyboard.press('Delete');
  await expect(page.locator('.status-message')).toHaveText(
    'Locked objects cannot be changed; unlock them first.',
  );
  expect((await savedDrawing(page)).texts).toHaveLength(1);

  await page.mouse.click(at.x + 1, at.y - 1, { button: 'right' });
  await page.getByRole('menuitem', { name: 'Unlock', exact: true }).click();
  await page.keyboard.press('Delete');
  expect((await savedDrawing(page)).texts).toEqual([]);
});

test('copies, pastes and deletes text through selection and Select All', async ({
  page,
}) => {
  const origin = await openApp(page);
  await createText(page, { x: origin.x - 100, y: origin.y });
  await page.keyboard.press('v');
  await page.mouse.click(origin.x - 99, origin.y - 1);
  await page.keyboard.press('Control+c');
  await page.keyboard.press('Control+v');
  await expect
    .poll(async () => (await savedDrawing(page)).texts?.length)
    .toBe(2);

  const pasted = await savedDrawing(page);
  expect(pasted.texts![0]!.id).not.toBe(pasted.texts![1]!.id);
  expect(pasted.texts![1]).toMatchObject({ text: 'Room', height: 20 });
  await page.keyboard.press('Delete');
  expect((await savedDrawing(page)).texts).toHaveLength(1);

  await page.keyboard.press('Control+a');
  await page.keyboard.press('Delete');
  expect((await savedDrawing(page)).texts).toEqual([]);
});
