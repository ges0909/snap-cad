import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import type { SnapCadDocument } from '../../src/core/storage/DocumentSchema';
import { fileMenu, openApp } from './helpers';

const area = (page: Page) => page.locator('.drawing-area');

async function savedDrawing(page: Page): Promise<SnapCadDocument> {
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.keyboard.press('Control+s'),
  ]);
  return JSON.parse(readFileSync((await download.path())!, 'utf8'));
}

async function openFile(
  page: Page,
  name: string,
  contents: string,
): Promise<void> {
  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    fileMenu(page, 'Open...'),
  ]);
  await chooser.setFiles({
    name,
    mimeType: 'application/octet-stream',
    buffer: Buffer.from(contents),
  });
}

async function openDrawingSettings(page: Page): Promise<void> {
  await fileMenu(page, 'Drawing...');
  await expect(page.getByRole('dialog')).toBeVisible();
}

async function setGridSubdivisions(page: Page, value: number): Promise<void> {
  const field = page.getByLabel('Grid subdivisions', { exact: true });
  await field.fill(String(value));
  await field.press('Enter');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).not.toBeVisible();
}

async function cssValue(page: Page, property: string): Promise<string> {
  return area(page).evaluate(
    (element, name) => getComputedStyle(element).getPropertyValue(name).trim(),
    property,
  );
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    delete (window as { showSaveFilePicker?: unknown }).showSaveFilePicker;
    delete (window as { showOpenFilePicker?: unknown }).showOpenFilePicker;
  });
});

test('shows minor dots only at a screen spacing of at least 5px', async ({
  page,
}) => {
  await openApp(page);
  await expect(area(page)).toHaveClass(/grid-visible/);
  await expect(area(page)).not.toHaveClass(/grid-subdivided/);
  await expect.poll(() => cssValue(page, 'background-size')).toBe('10px 10px');

  await openDrawingSettings(page);
  const field = page.getByLabel('Grid subdivisions', { exact: true });
  await expect(field).toHaveValue('1');
  await expect(field).toHaveAttribute('min', '1');
  await expect(field).toHaveAttribute('step', '1');
  await page.keyboard.press('Escape');

  await openDrawingSettings(page);
  await setGridSubdivisions(page, 2);
  await expect(area(page)).toHaveClass(/grid-subdivided/);
  await expect
    .poll(() => cssValue(page, '--grid-subdivision-step'))
    .toBe('5px');
  await expect
    .poll(() => cssValue(page, 'background-size'))
    .toBe('10px 10px, 5px 5px');

  await openDrawingSettings(page);
  await setGridSubdivisions(page, 4);
  await expect(area(page)).not.toHaveClass(/grid-subdivided/);
  await expect
    .poll(() => cssValue(page, '--grid-subdivision-step'))
    .toBe('2.5px');

  const zoomIn = page.getByRole('button', { name: 'Zoom in', exact: true });
  for (let index = 0; index < 4; index += 1) await zoomIn.click();
  await expect(area(page)).toHaveClass(/grid-subdivided/);
  expect(
    Number.parseFloat(await cssValue(page, '--grid-subdivision-step')),
  ).toBeGreaterThanOrEqual(5);

  const gridToggle = page.getByRole('button', { name: 'Grid', exact: true });
  await gridToggle.click();
  await expect(area(page)).not.toHaveClass(/grid-visible|grid-subdivided/);
  await gridToggle.click();
  await expect(area(page)).toHaveClass(/grid-visible/);
  await expect(area(page)).toHaveClass(/grid-subdivided/);
});

test('persists subdivisions through save, open, undo, redo and unit conversion', async ({
  page,
}) => {
  await openApp(page);
  await openDrawingSettings(page);
  await setGridSubdivisions(page, 4);
  expect((await savedDrawing(page)).drawingSettings?.gridSubdivisions).toBe(4);

  await page.keyboard.press('Control+z');
  expect((await savedDrawing(page)).drawingSettings?.gridSubdivisions).toBe(1);
  await page.keyboard.press('Control+y');
  expect((await savedDrawing(page)).drawingSettings?.gridSubdivisions).toBe(4);

  const saved = await savedDrawing(page);
  await openDrawingSettings(page);
  await setGridSubdivisions(page, 9);
  page.once('dialog', (dialog) => void dialog.accept());
  await openFile(page, 'drawing.snap', JSON.stringify(saved));
  expect((await savedDrawing(page)).drawingSettings?.gridSubdivisions).toBe(4);

  await openDrawingSettings(page);
  await page.getByLabel('Units', { exact: true }).selectOption('cm');
  await page.keyboard.press('Escape');
  const converted = await savedDrawing(page);
  expect(converted.units).toBe('cm');
  expect(converted.drawingSettings?.gridSpacing).toBe(1);
  expect(converted.drawingSettings?.gridSubdivisions).toBe(4);
});

test('opens legacy files with one subdivision and snaps only to major grid points', async ({
  page,
}) => {
  await page.addInitScript(() => {
    localStorage.setItem(
      'snapcad.preferences',
      JSON.stringify({
        introSeen: true,
        snapFilter: {
          intersection: false,
          endpoint: false,
          vertex: false,
          midpoint: false,
          center: false,
          quadrant: false,
          perpendicular: false,
          tangent: false,
          align: false,
          on: false,
          percent: false,
          origin: false,
          grid: true,
        },
      }),
    );
  });
  const origin = await openApp(page);
  const initial = await savedDrawing(page);
  delete initial.drawingSettings?.gridSubdivisions;
  await openFile(page, 'legacy.snap', JSON.stringify(initial));
  expect((await savedDrawing(page)).drawingSettings?.gridSubdivisions).toBe(1);

  await openDrawingSettings(page);
  await setGridSubdivisions(page, 2);
  await page.keyboard.press('l');
  await page.mouse.click(origin.x + 5, origin.y + 105);
  await page.mouse.click(origin.x + 105, origin.y + 105);

  const line = (await savedDrawing(page)).entities[0];
  if (line?.type !== 'line') throw new Error('expected a line');
  for (const coordinate of [
    line.start.x,
    line.start.y,
    line.end.x,
    line.end.y,
  ]) {
    expect(
      Math.abs(coordinate / 10 - Math.round(coordinate / 10)),
    ).toBeLessThan(1e-9);
  }
});
