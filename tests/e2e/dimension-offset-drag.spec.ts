import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import type {
  LinearDimensionData,
  ScattoCadDocument,
} from '../../src/core/storage/DocumentSchema';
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

async function savedDrawing(page: Page): Promise<ScattoCadDocument> {
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.keyboard.press('Control+s'),
  ]);
  return JSON.parse(readFileSync((await download.path())!, 'utf8'));
}

function linearDimensions(drawing: ScattoCadDocument): LinearDimensionData[] {
  return drawing.dimensions.filter(
    (dimension): dimension is LinearDimensionData =>
      dimension.type === 'dimension_linear',
  );
}

async function drawLinearDimension(page: Page): Promise<{
  before: ScattoCadDocument;
  label: Point;
  main: Point;
  rectangleEdge: Point;
}> {
  const center = await openApp(page);
  const rect = await drawAndSelectRectangle(page, center);
  await page.keyboard.press('Escape');
  await selectRailTool(page, 'dimension', 'dimensionLinear');
  await page.mouse.click(rect.bl.x, rect.bl.y);
  await page.mouse.click(rect.br.x, rect.br.y);
  const main = { x: center.x, y: rect.bl.y + 40 };
  await page.mouse.click(main.x, main.y);
  await page.keyboard.press('v');
  await page.mouse.click(main.x, main.y);
  const offset = page.getByLabel('Dimension offset', { exact: true });
  await expect(offset).toHaveValue('40.00');
  return {
    before: await savedDrawing(page),
    label: { x: main.x, y: main.y - 8 },
    main,
    rectangleEdge: { x: rect.bl.x + 20, y: rect.bl.y },
  };
}

async function drawVertexChain(
  page: Page,
  points: readonly Point[],
): Promise<void> {
  await page.keyboard.press('p');
  for (const point of points.slice(0, -1)) {
    await page.mouse.click(point.x, point.y);
  }
  const last = points.at(-1)!;
  await page.mouse.dblclick(last.x, last.y);
}

function horizontalPoints(origin: Point): Point[] {
  return [-150, -50, 50, 150].map((x) => ({
    x: origin.x + x,
    y: origin.y,
  }));
}

test('drags a selected linear dimension from its label as one undo step', async ({
  page,
}) => {
  const { before, label } = await drawLinearDimension(page);
  const offset = page.getByLabel('Dimension offset', { exact: true });
  await page.mouse.move(label.x, label.y);
  await page.mouse.down();
  await page.mouse.move(label.x, label.y + 20, { steps: 6 });
  await expect(offset).toHaveValue('60.00');
  await page.mouse.up();

  const dragged = await savedDrawing(page);
  expect(linearDimensions(dragged)[0]!.offsetDistance).toBe(-60);
  expect(linearDimensions(dragged)[0]!.anchor1).toEqual(
    linearDimensions(before)[0]!.anchor1,
  );
  expect(linearDimensions(dragged)[0]!.anchor2).toEqual(
    linearDimensions(before)[0]!.anchor2,
  );
  expect(dragged.entities).toEqual(before.entities);

  await page.keyboard.press('Control+z');
  const undone = await savedDrawing(page);
  expect(linearDimensions(undone)[0]!.offsetDistance).toBe(-40);
});

test('snaps a placement drag to the grid outside construction guides', async ({
  page,
}) => {
  const { label } = await drawLinearDimension(page);
  const offset = page.getByLabel('Dimension offset', { exact: true });
  await expect(
    page.getByRole('button', { name: 'Snap', exact: true }),
  ).toHaveAttribute('aria-pressed', 'true');
  await expect(
    page.getByRole('button', { name: 'Grid', exact: true }),
  ).toHaveAttribute('aria-pressed', 'true');
  await page.mouse.move(label.x, label.y);
  await page.mouse.down();
  await page.mouse.move(label.x + 40, label.y + 20, { steps: 4 });
  await expect(offset).toHaveValue('58.00');
  await page.mouse.up();
  expect(linearDimensions(await savedDrawing(page))[0]!.offsetDistance).toBe(
    -58,
  );
});

test('commits a formula and unit suffix in the dimension offset HUD', async ({
  page,
}) => {
  await drawLinearDimension(page);
  const offset = page.getByLabel('Dimension offset', { exact: true });
  await offset.fill('2cm');
  await page.keyboard.press('Enter');
  await expect(offset).toHaveValue('20.00');
  const changed = await savedDrawing(page);
  expect(linearDimensions(changed)[0]!.offsetDistance).toBe(-20);

  await page.keyboard.press('Control+z');
  const undone = await savedDrawing(page);
  expect(linearDimensions(undone)[0]!.offsetDistance).toBe(-40);
});

test('Escape restores a dimension drag without adding an undo step', async ({
  page,
}) => {
  const { label } = await drawLinearDimension(page);
  const offset = page.getByLabel('Dimension offset', { exact: true });
  await page.mouse.move(label.x, label.y);
  await page.mouse.down();
  await page.mouse.move(label.x, label.y + 20, { steps: 6 });
  await expect(offset).toHaveValue('60.00');
  await page.keyboard.press('Escape');
  await expect(offset).toHaveValue('40.00');
  await page.mouse.up();
  expect(linearDimensions(await savedDrawing(page))[0]!.offsetDistance).toBe(
    -40,
  );

  await page.keyboard.press('Control+z');
  expect((await savedDrawing(page)).dimensions).toHaveLength(0);
});

test('pointer cancel commits a typed HUD draft like pointer-up', async ({
  page,
}) => {
  const { label } = await drawLinearDimension(page);
  const offset = page.getByLabel('Dimension offset', { exact: true });
  await page.mouse.move(label.x, label.y);
  await page.mouse.down();
  await page.mouse.move(label.x, label.y + 20, { steps: 6 });
  await expect(offset).toHaveValue('60.00');
  await offset.evaluate((element: HTMLInputElement) => {
    element.value = '25';
    element.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await expect(offset).toHaveValue('25');
  await page.locator('canvas.scene').dispatchEvent('pointercancel', {
    pointerId: 1,
    bubbles: true,
  });
  await page.mouse.up();
  await expect(offset).toHaveValue('25.00');
  expect(linearDimensions(await savedDrawing(page))[0]!.offsetDistance).toBe(
    -25,
  );

  await page.keyboard.press('Control+z');
  expect(linearDimensions(await savedDrawing(page))[0]!.offsetDistance).toBe(
    -40,
  );
});

test('does not start a placement drag for a mixed selection', async ({
  page,
}) => {
  const { label, rectangleEdge } = await drawLinearDimension(page);
  const offset = page.getByLabel('Dimension offset', { exact: true });
  await page.keyboard.down('Shift');
  await page.mouse.click(rectangleEdge.x, rectangleEdge.y);
  await page.keyboard.up('Shift');
  await expect(offset).toHaveCount(0);

  await page.mouse.move(label.x, label.y);
  await page.mouse.down();
  await page.mouse.move(label.x, label.y + 20, { steps: 4 });
  await page.mouse.up();
  expect(linearDimensions(await savedDrawing(page))[0]!.offsetDistance).toBe(
    -40,
  );
});

test('edits every member of an anchor-linked chain together', async ({
  page,
}) => {
  const origin = await openApp(page);
  const points = horizontalPoints(origin);
  await drawVertexChain(page, points);
  await selectRailTool(page, 'dimension', 'dimensionHorizontalChain');
  for (const point of points) await page.mouse.click(point.x, point.y);
  await page.keyboard.press('v');
  // The label wins over the nearby polyline, which is inside the body hit radius.
  await page.mouse.click(origin.x - 100, origin.y - 18);

  const offset = page.getByLabel('Dimension offset', { exact: true });
  await expect(offset).toHaveValue('10.00');
  await offset.fill('25');
  await page.keyboard.press('Enter');
  expect(
    linearDimensions(await savedDrawing(page)).map(
      (dimension) => dimension.offsetDistance,
    ),
  ).toEqual([25, 25, 25]);

  await page.keyboard.press('Control+z');
  expect(
    linearDimensions(await savedDrawing(page)).map(
      (dimension) => dimension.offsetDistance,
    ),
  ).toEqual([10, 10, 10]);
});

test('drags a baseline stack by one delta and preserves its spacing', async ({
  page,
}) => {
  const origin = await openApp(page);
  const points = horizontalPoints(origin);
  await drawVertexChain(page, points);
  await selectRailTool(page, 'dimension', 'dimensionHorizontalBaseline');
  await page.mouse.click(points[0]!.x, points[0]!.y);
  for (const point of points.slice(1)) {
    await page.mouse.click(point.x, point.y);
  }
  await page.keyboard.press('v');
  const main = { x: origin.x - 50, y: origin.y - 20 };
  await page.mouse.click(main.x, main.y);

  const offset = page.getByLabel('Dimension offset', { exact: true });
  await expect(offset).toHaveValue('20.00');
  const snap = page.getByRole('button', { name: 'Snap', exact: true });
  await snap.click();
  await expect(snap).toHaveAttribute('aria-pressed', 'false');
  await page.mouse.move(main.x, main.y);
  await page.mouse.down();
  await page.mouse.move(main.x, main.y - 5, { steps: 4 });
  await expect(offset).toHaveValue('25.00');
  await page.mouse.up();
  expect(
    linearDimensions(await savedDrawing(page)).map(
      (dimension) => dimension.offsetDistance,
    ),
  ).toEqual([15, 25, 35]);

  await page.keyboard.press('Control+z');
  expect(
    linearDimensions(await savedDrawing(page)).map(
      (dimension) => dimension.offsetDistance,
    ),
  ).toEqual([10, 20, 30]);
});
