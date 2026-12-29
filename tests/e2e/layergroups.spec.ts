import { expect, test, type Locator, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import type { SnapCadDocument } from '../../src/core/storage/DocumentSchema';
import { openApp } from './helpers';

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

async function openLayerPanel(page: Page) {
  const panel = page.getByRole('complementary', { name: 'Layers' });
  // Clicking inside a modal dialog closes the panel (window pointerdown
  // handler), so reopen it when needed.
  if (!(await panel.isVisible()))
    await page.getByRole('button', { name: 'Toggle layer sidebar' }).click();
  return panel;
}

async function openLayerGroupsDialog(page: Page) {
  await openLayerPanel(page);
  await page.getByRole('button', { name: 'Layer Groups' }).click();
  const dialog = page.getByRole('dialog', { name: 'Layer Groups' });
  await expect(dialog).toBeVisible();
  return dialog;
}

function groupRow(dialog: Locator, name: string) {
  return dialog.locator('.layer-group-row', { hasText: name });
}

test('new group captures the current layer settings', async ({ page }) => {
  await openApp(page);
  const dialog = await openLayerGroupsDialog(page);
  await expect(dialog.locator('.layer-groups-empty')).toBeVisible();
  await dialog.getByRole('button', { name: 'New', exact: true }).click();

  const row = groupRow(dialog, 'Group 1');
  await expect(row).toHaveAttribute('aria-pressed', 'true');
  await expect(dialog.getByLabel('Name', { exact: true })).toHaveValue(
    'Group 1',
  );
  await expect(
    dialog.getByRole('button', { name: 'Visible: Geometry' }),
  ).toHaveAttribute('aria-pressed', 'true');
  await expect(
    dialog.getByRole('button', { name: 'Visible: Dimensions' }),
  ).toHaveAttribute('aria-pressed', 'true');
  await expect(
    dialog.getByRole('radio', { name: 'Work layer: Geometry' }),
  ).toBeChecked();
  // The fresh group matches the model, so the check mark shows.
  await expect(row.locator('.layer-group-check svg')).toBeVisible();

  await page.keyboard.press('Escape');
  await expect(dialog).not.toBeVisible();
  const drawing = await savedDrawing(page);
  expect(drawing.layerGroups).toHaveLength(1);
  expect(drawing.layerGroups![0]).toMatchObject({
    name: 'Group 1',
    workLayerId: drawing.activeLayerId,
  });
  const visible = drawing.layerGroups![0]!.visible;
  for (const layer of drawing.layers) expect(visible[layer.id]).toBe(true);
});

test('Set Group restores the recorded visibility and work layer', async ({
  page,
}) => {
  await openApp(page);
  let dialog = await openLayerGroupsDialog(page);
  await dialog.getByRole('button', { name: 'New', exact: true }).click();
  await page.keyboard.press('Escape');

  // Change the model: hide the Dimensions layer in the sidebar.
  const panel = await openLayerPanel(page);
  await panel.getByRole('button', { name: 'Visible: Dimensions' }).click();
  let drawing = await savedDrawing(page);
  const dimensionsLayer = drawing.layers.find(
    (layer) => layer.name === 'Dimensions',
  )!;
  expect(dimensionsLayer.visible).toBe(false);

  // The model no longer matches the group: no check mark.
  dialog = await openLayerGroupsDialog(page);
  const row = groupRow(dialog, 'Group 1');
  await expect(row.locator('.layer-group-check svg')).not.toBeVisible();
  await dialog.getByRole('button', { name: 'Set Group' }).click();
  await expect(row.locator('.layer-group-check svg')).toBeVisible();
  await page.keyboard.press('Escape');

  drawing = await savedDrawing(page);
  expect(
    drawing.layers.find((layer) => layer.id === dimensionsLayer.id)!.visible,
  ).toBe(true);

  // One undo step restores the hidden layer.
  await page.keyboard.press('Control+z');
  drawing = await savedDrawing(page);
  expect(
    drawing.layers.find((layer) => layer.id === dimensionsLayer.id)!.visible,
  ).toBe(false);
});

test('dialog eye toggles edit the group record, not the model', async ({
  page,
}) => {
  await openApp(page);
  const dialog = await openLayerGroupsDialog(page);
  await dialog.getByRole('button', { name: 'New', exact: true }).click();
  await dialog.getByRole('button', { name: 'Visible: Dimensions' }).click();
  await expect(
    dialog.getByRole('button', { name: 'Visible: Dimensions' }),
  ).toHaveAttribute('aria-pressed', 'false');
  await page.keyboard.press('Escape');

  const drawing = await savedDrawing(page);
  const dimensionsLayer = drawing.layers.find(
    (layer) => layer.name === 'Dimensions',
  )!;
  // Model untouched...
  expect(dimensionsLayer.visible).toBe(true);
  // ...but the group record changed.
  expect(drawing.layerGroups![0]!.visible[dimensionsLayer.id]).toBe(false);
});

test('work layer radio edits the group record only', async ({ page }) => {
  await openApp(page);
  const dialog = await openLayerGroupsDialog(page);
  await dialog.getByRole('button', { name: 'New', exact: true }).click();
  await dialog.getByRole('radio', { name: 'Work layer: Dimensions' }).check();
  await page.keyboard.press('Escape');

  const drawing = await savedDrawing(page);
  const dimensionsLayer = drawing.layers.find(
    (layer) => layer.name === 'Dimensions',
  )!;
  expect(drawing.layerGroups![0]!.workLayerId).toBe(dimensionsLayer.id);
  expect(drawing.activeLayerId).not.toBe(dimensionsLayer.id);
});

test('rename and delete act on the selected group', async ({ page }) => {
  await openApp(page);
  const dialog = await openLayerGroupsDialog(page);
  await dialog.getByRole('button', { name: 'New', exact: true }).click();
  await dialog.getByLabel('Name', { exact: true }).fill('Plumbing');
  await dialog.getByRole('button', { name: 'Rename' }).click();
  await expect(groupRow(dialog, 'Plumbing')).toBeVisible();
  await page.keyboard.press('Escape');

  let drawing = await savedDrawing(page);
  expect(drawing.layerGroups![0]!.name).toBe('Plumbing');

  const reopened = await openLayerGroupsDialog(page);
  await reopened.getByRole('button', { name: 'Delete' }).click();
  await expect(reopened.locator('.layer-groups-empty')).toBeVisible();
  await page.keyboard.press('Escape');
  drawing = await savedDrawing(page);
  expect(drawing.layerGroups).toHaveLength(0);
});

test('layers created after the group are hidden on apply', async ({ page }) => {
  await openApp(page);
  let dialog = await openLayerGroupsDialog(page);
  await dialog.getByRole('button', { name: 'New', exact: true }).click();
  await page.keyboard.press('Escape');

  // Add a layer after the group was defined; it becomes the active layer.
  const panel = await openLayerPanel(page);
  await panel.getByRole('button', { name: 'New Layer' }).click();
  let drawing = await savedDrawing(page);
  const added = drawing.layers.find((layer) => layer.name === 'Layer 3')!;
  expect(drawing.activeLayerId).toBe(added.id);

  dialog = await openLayerGroupsDialog(page);
  await dialog.getByRole('button', { name: 'Set Group' }).click();
  await page.keyboard.press('Escape');

  drawing = await savedDrawing(page);
  expect(drawing.layers.find((layer) => layer.id === added.id)!.visible).toBe(
    false,
  );
  // The recorded work layer (Geometry) becomes active again.
  expect(drawing.activeLayerId).not.toBe(added.id);
  expect(
    drawing.layers.find((layer) => layer.id === drawing.activeLayerId)!.name,
  ).toBe('Geometry');
});

test('Escape closes the dialog without changing the document', async ({
  page,
}) => {
  await openApp(page);
  const before = await savedDrawing(page);
  const dialog = await openLayerGroupsDialog(page);
  await page.keyboard.press('Escape');
  await expect(dialog).not.toBeVisible();
  const after = await savedDrawing(page);
  expect(after).toEqual(before);
});
