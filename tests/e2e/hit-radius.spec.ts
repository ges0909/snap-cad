import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import type { ScattoCadDocument } from '../../src/core/storage/DocumentSchema';
import {
  drawAndSelectRectangle,
  fileMenu,
  openApp,
  overlayInk,
  selectRailTool,
  type Point,
} from './helpers';

const field = (page: Page, name: string) =>
  page.locator('.statusbar').getByLabel(name, { exact: true });

async function drag(page: Page, from: Point, to: Point): Promise<void> {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2, { steps: 4 });
  await page.mouse.move(to.x, to.y, { steps: 4 });
  await page.mouse.up();
}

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

async function setHitRadius(page: Page, value: number): Promise<void> {
  const field = page.getByLabel('Hit radius (px)', { exact: true });
  await field.fill(String(value));
  await field.press('Enter');
  await page.keyboard.press('Escape');
}

async function useEndpointOnlySnaps(page: Page): Promise<void> {
  await page.addInitScript(() => {
    localStorage.setItem(
      'scattocad.preferences',
      JSON.stringify({
        gridEnabled: false,
        snapFilter: {
          intersection: false,
          endpoint: true,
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
          grid: false,
        },
      }),
    );
  });
}

async function drawReferenceLine(page: Page, origin: Point): Promise<Point> {
  const start = { x: origin.x + 200, y: origin.y + 120 };
  const end = { x: origin.x + 400, y: origin.y + 120 };
  await page.keyboard.press('l');
  await page.mouse.click(start.x, start.y);
  await page.mouse.click(end.x, end.y);
  return start;
}

async function snapText(page: Page): Promise<string> {
  return (await page.locator('.snap-label').allTextContents()).join('');
}

test('keeps the default 12px capture and 14px release behavior', async ({
  page,
}) => {
  const origin = await openApp(page);
  const start = await drawReferenceLine(page, origin);

  await page.mouse.move(start.x + 8, start.y);
  await expect(page.locator('.snap-label')).toHaveText('endpoint');
  await page.mouse.move(start.x + 13, start.y);
  await expect(page.locator('.snap-label')).toHaveText('endpoint');
  await page.mouse.move(start.x + 15, start.y);
  await expect.poll(() => snapText(page)).not.toBe('endpoint');
});

test('current endpoint snap replaces a retained alignment hint', async ({
  page,
}) => {
  await page.addInitScript(() => {
    localStorage.setItem(
      'scattocad.preferences',
      JSON.stringify({
        gridEnabled: false,
        snapFilter: { origin: false, grid: false },
      }),
    );
  });
  const origin = await openApp(page);
  const target = { x: origin.x + 10, y: origin.y - 20 };
  await page.keyboard.press('l');
  await page.mouse.click(target.x, target.y);
  await page.mouse.click(target.x, target.y);
  await page.mouse.click(origin.x, origin.y);

  await page.mouse.move(origin.x + 20, origin.y - 10);
  await expect(page.locator('.snap-label')).toHaveText('align');
  await page.mouse.move(target.x, target.y);
  await expect(page.locator('.snap-label')).toHaveText('endpoint');
});

test('shows current endpoint snaps while dragging horizontally and vertically', async ({
  page,
}) => {
  await page.addInitScript(() => {
    localStorage.setItem(
      'scattocad.preferences',
      JSON.stringify({
        gridEnabled: false,
        snapFilter: { intersection: false, origin: false, grid: false },
      }),
    );
  });
  const origin = await openApp(page);
  const horizontal = { x: origin.x + 20, y: origin.y };
  const vertical = { x: origin.x, y: origin.y - 20 };
  const createPoint = async (point: Point) => {
    await page.mouse.click(point.x, point.y);
    await page.mouse.click(point.x, point.y);
  };
  await page.keyboard.press('l');

  await createPoint(horizontal);
  await page.mouse.move(origin.x, origin.y);
  await page.mouse.down();
  await page.mouse.move(horizontal.x, horizontal.y);
  await expect(page.locator('.snap-label')).toHaveText('endpoint');
  await page.mouse.up();

  await createPoint(vertical);
  await page.mouse.move(origin.x, origin.y);
  await page.mouse.down();
  await page.mouse.move(vertical.x, vertical.y);
  await expect(page.locator('.snap-label')).toHaveText('endpoint');
  await page.mouse.up();
});

test('uses the dialog value for capture and release', async ({ page }) => {
  await useEndpointOnlySnaps(page);
  const origin = await openApp(page);
  const start = await drawReferenceLine(page, origin);
  await openDrawingSettings(page);
  await setHitRadius(page, 4);

  await page.mouse.move(start.x + 5, start.y);
  await expect.poll(() => snapText(page)).toBe('');
  await page.mouse.move(start.x + 4, start.y);
  await expect(page.locator('.snap-label')).toHaveText('endpoint');
  await page.mouse.move(start.x + 5, start.y);
  await expect(page.locator('.snap-label')).toHaveText('endpoint');
  await page.mouse.move(start.x + 7, start.y);
  await expect.poll(() => snapText(page)).not.toBe('endpoint');
});

test('zero disables proximity snaps and guides but not numeric HUD input', async ({
  page,
}) => {
  await useEndpointOnlySnaps(page);
  const origin = await openApp(page);
  const start = await drawReferenceLine(page, origin);
  await openDrawingSettings(page);
  await setHitRadius(page, 0);

  await page.mouse.move(start.x, start.y);
  await expect.poll(() => snapText(page)).toBe('');
  await page.waitForTimeout(400);
  await page.mouse.move(start.x + 1, start.y);
  await expect.poll(() => snapText(page)).toBe('');
  expect(await overlayInk(page, start, 4)).toBe(false);

  const numericStart = { x: origin.x - 300, y: origin.y - 200 };
  await page.mouse.click(numericStart.x, numericStart.y);
  await page.mouse.move(numericStart.x + 100, numericStart.y);
  await page.keyboard.type('25');
  await page.keyboard.press('Enter');

  const drawing = await savedDrawing(page);
  expect(drawing.entities).toHaveLength(2);
  const lengths = drawing.entities.flatMap((entity) =>
    entity.type === 'line'
      ? [
          Math.hypot(
            entity.end.x - entity.start.x,
            entity.end.y - entity.start.y,
          ),
        ]
      : [],
  );
  expect(lengths.some((length) => Math.abs(length - 25) < 1e-6)).toBe(true);
});

test('persists the value through save, open, undo and redo', async ({
  page,
}) => {
  await openApp(page);
  await openDrawingSettings(page);
  const field = page.getByLabel('Hit radius (px)', { exact: true });
  await expect(field).toHaveValue('12');
  await expect(field).toHaveAttribute('min', '0');
  await expect(field).toHaveAttribute('max', '100');
  await expect(field).toHaveAttribute('step', '1');
  await expect(page.locator('#hit-radius-help')).toContainText(
    '0 disables proximity snapping',
  );
  await setHitRadius(page, 4);
  expect((await savedDrawing(page)).drawingSettings?.hitRadiusPx).toBe(4);

  await page.keyboard.press('Control+z');
  expect((await savedDrawing(page)).drawingSettings?.hitRadiusPx).toBe(12);
  await page.keyboard.press('Control+y');
  expect((await savedDrawing(page)).drawingSettings?.hitRadiusPx).toBe(4);

  const saved = await savedDrawing(page);
  await openDrawingSettings(page);
  await setHitRadius(page, 9);
  page.once('dialog', (dialog) => void dialog.accept());
  await openFile(page, 'drawing.scatto', JSON.stringify(saved));
  expect((await savedDrawing(page)).drawingSettings?.hitRadiusPx).toBe(4);
});

test('object picks use the default 12px and the configured radius', async ({
  page,
}) => {
  const origin = await openApp(page);
  await page.keyboard.press('l');
  await page.mouse.click(origin.x - 100, origin.y);
  await page.mouse.click(origin.x + 100, origin.y);
  await page.keyboard.press('v');

  await page.mouse.click(origin.x, origin.y + 10);
  await expect(field(page, 'Length')).toBeVisible();
  await page.mouse.click(origin.x - 250, origin.y - 180);
  await expect(field(page, 'Length')).toHaveCount(0);

  await openDrawingSettings(page);
  await setHitRadius(page, 4);
  await page.mouse.click(origin.x, origin.y + 5);
  await expect(field(page, 'Length')).toHaveCount(0);
  await page.mouse.click(origin.x, origin.y + 4);
  await expect(field(page, 'Length')).toBeVisible();
});

test('zero preserves entity selection and leaves marquee available', async ({
  page,
}) => {
  const origin = await openApp(page);
  const rectangle = await drawAndSelectRectangle(page, origin);
  const lineStart = { x: origin.x + 220, y: origin.y + 120 };
  const lineEnd = { x: origin.x + 320, y: origin.y + 120 };
  await page.keyboard.press('l');
  await page.mouse.click(lineStart.x, lineStart.y);
  await page.mouse.click(lineEnd.x, lineEnd.y);
  await page.keyboard.press('v');
  await page.mouse.click(origin.x, rectangle.bl.y);
  await expect(field(page, 'Width')).toBeVisible();

  await openDrawingSettings(page);
  await setHitRadius(page, 0);
  await drag(
    page,
    { x: lineStart.x - 20, y: lineStart.y - 20 },
    { x: lineEnd.x + 20, y: lineEnd.y + 20 },
  );
  await expect(field(page, 'Width')).toHaveCount(0);
  await expect(field(page, 'Length')).toBeVisible();

  await page.mouse.click(origin.x, rectangle.bl.y);
  await expect(field(page, 'Length')).toBeVisible();
  await expect(field(page, 'Width')).toHaveCount(0);
  await page.mouse.click(origin.x - 250, origin.y - 180);
  await expect(field(page, 'Length')).toBeVisible();
});

test('dimension picks use the radius and zero preserves their selection', async ({
  page,
}) => {
  const origin = await openApp(page);
  await page.keyboard.press('l');
  await page.mouse.click(origin.x - 100, origin.y);
  await page.mouse.click(origin.x + 100, origin.y);
  await page.keyboard.press('v');
  await page.keyboard.press('d');
  await page.keyboard.press('d');
  await page.mouse.click(origin.x - 100, origin.y);
  await page.mouse.click(origin.x + 100, origin.y);
  await page.mouse.click(origin.x, origin.y + 40);
  await page.keyboard.press('v');

  await page.mouse.click(origin.x + 60, origin.y + 50);
  await expect(page.getByLabel('Text', { exact: true })).toHaveCount(0);
  await expect(page.locator('.layer-picker-name')).toHaveText('Dimensions');

  await openDrawingSettings(page);
  await setHitRadius(page, 0);
  await page.mouse.click(origin.x - 50, origin.y);
  await expect(page.getByLabel('Text', { exact: true })).toHaveCount(0);
  await expect(page.locator('.layer-picker-name')).toHaveText('Dimensions');
  await expect(field(page, 'Length')).toHaveCount(0);
  await page.mouse.click(origin.x - 250, origin.y - 180);
  await expect(page.getByLabel('Text', { exact: true })).toHaveCount(0);
  await expect(page.locator('.layer-picker-name')).toHaveText('Dimensions');
});

test('zero preserves a hatch selection through empty, entity and Eye Dropper clicks', async ({
  page,
}) => {
  const origin = await openApp(page);
  const rectangle = await drawAndSelectRectangle(page, origin, 40, 20);
  await page.keyboard.press('Control+b');
  await page.mouse.click(origin.x, origin.y);

  await openDrawingSettings(page);
  await setHitRadius(page, 0);
  await page.mouse.click(origin.x - 250, origin.y - 180);
  await selectRailTool(page, 'select', 'eyeDropper');
  await page.mouse.click(origin.x - 250, origin.y - 180);
  await page.mouse.click(origin.x, rectangle.bl.y);
  await page.keyboard.press('Delete');

  const drawing = await savedDrawing(page);
  expect(drawing.entities).toHaveLength(1);
  expect(drawing.hatches ?? []).toEqual([]);
});

test('grips use the configured radius and zero blocks grip drags', async ({
  page,
}) => {
  const origin = await openApp(page);
  const rectangle = await drawAndSelectRectangle(page, origin);

  await openDrawingSettings(page);
  await setHitRadius(page, 0);
  await drag(page, rectangle.tr, {
    x: rectangle.tr.x + 40,
    y: rectangle.tr.y + 20,
  });
  const unchanged = await savedDrawing(page);
  expect(unchanged.entities[0]).toMatchObject({
    type: 'rectangle',
    width: 200,
    height: 100,
  });

  await openDrawingSettings(page);
  await setHitRadius(page, 12);
  await page.mouse.click(origin.x, rectangle.bl.y);
  await expect(field(page, 'Width')).toHaveValue('200.00');
  await drag(
    page,
    { x: rectangle.tr.x + 10, y: rectangle.tr.y },
    { x: rectangle.tr.x + 40, y: rectangle.tr.y },
  );
  await expect(field(page, 'Width')).toHaveValue('240.00');
  await expect(field(page, 'Height')).toHaveValue('100.00');
});

test('double-clicking the Selection tool selects all at zero with the mask', async ({
  page,
}) => {
  const origin = await openApp(page);
  await drawAndSelectRectangle(page, origin);
  const circle = { x: origin.x + 300, y: origin.y };
  await page.keyboard.press('c');
  await page.mouse.click(circle.x, circle.y);
  await page.mouse.click(circle.x + 50, circle.y);
  await page.keyboard.press('v');

  await page.mouse.click(origin.x - 250, origin.y - 180, {
    button: 'right',
  });
  await page.getByRole('menuitem', { name: 'Selection Mask' }).click();
  await page.getByLabel('Circle', { exact: true }).uncheck();
  await page.getByRole('button', { name: 'Apply', exact: true }).click();
  await page.mouse.click(origin.x - 250, origin.y - 180);
  await expect(field(page, 'Width')).toHaveCount(0);

  await openDrawingSettings(page);
  await setHitRadius(page, 0);
  await page.locator('[data-group="select"] .group-tool').dblclick();
  await expect(field(page, 'Width')).toHaveValue('200.00');
  await expect(field(page, 'Height')).toHaveValue('100.00');
});

test.describe('German dialog', () => {
  test.use({ locale: 'de-DE' });

  test('shows the localized label and help', async ({ page }) => {
    await openApp(page);
    await page.getByRole('button', { name: 'Datei', exact: true }).click();
    await page
      .getByRole('menuitem', { name: 'Zeichnung...', exact: true })
      .click();

    await expect(
      page.getByLabel('Fangradius (px)', { exact: true }),
    ).toHaveValue('12');
    await expect(page.locator('#hit-radius-help')).toContainText(
      '0 deaktiviert nähebasiertes Fangen',
    );
  });
});
