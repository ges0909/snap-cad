import { expect, test, type Page } from '@playwright/test';
import {
  drawAndSelectRectangle,
  helpLine,
  openApp,
  selectRailTool,
} from './helpers';

const field = (page: Page, name: string) =>
  page.locator('.statusbar').getByLabel(name, { exact: true });

async function drag(
  page: Page,
  from: { x: number; y: number },
  to: { x: number; y: number },
) {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2, { steps: 4 });
  await page.mouse.move(to.x, to.y, { steps: 4 });
  await page.mouse.up();
}

test.describe('editing a selected rectangle', () => {
  test('offers its size in the status bar and applies typed values', async ({
    page,
  }) => {
    const origin = await openApp(page);
    await drawAndSelectRectangle(page, origin);

    await expect(field(page, 'Width')).toHaveValue('200.00');
    await expect(field(page, 'Height')).toHaveValue('100.00');

    await page.keyboard.type('300');
    await expect(field(page, 'Width')).toHaveValue('300');
    await page.keyboard.press('Enter');

    await expect(field(page, 'Width')).toHaveValue('300.00');
    await expect(field(page, 'Height')).toHaveValue('100.00');

    // One undo step restores the drawn size; undo clears the selection.
    await page.keyboard.press('Control+z');
    await page.mouse.click(origin.x, origin.y + 50);
    await expect(field(page, 'Width')).toHaveValue('200.00');
  });

  test('a plain drag on a corner resizes the rectangle', async ({ page }) => {
    const origin = await openApp(page);
    const corners = await drawAndSelectRectangle(page, origin);

    await drag(page, corners.tr, { x: corners.tr.x + 40, y: corners.tr.y });

    await expect(field(page, 'Width')).toHaveValue('240.00');
    await expect(field(page, 'Height')).toHaveValue('100.00');
  });

  test('Shift+drag on a corner moves the whole rectangle', async ({ page }) => {
    const origin = await openApp(page);
    const corners = await drawAndSelectRectangle(page, origin);

    await page.keyboard.down('Shift');
    await drag(page, corners.tr, {
      x: corners.tr.x + 50,
      y: corners.tr.y + 30,
    });
    await page.keyboard.up('Shift');

    // Size is unchanged ...
    await expect(field(page, 'Width')).toHaveValue('200.00');
    await expect(field(page, 'Height')).toHaveValue('100.00');

    // ... and the corner grip is now at the new place, not at the old one.
    await page.mouse.move(corners.tr.x + 50, corners.tr.y + 30);
    await expect(helpLine(page)).toContainText('change shape');
    await page.mouse.move(corners.tr.x, corners.tr.y - 20);
    await expect(helpLine(page)).not.toContainText('change shape');
  });

  for (const copyKey of ['Alt', 'Control'] as const) {
    test(`${copyKey}+Shift+drag on a corner copies instead of moving`, async ({
      page,
    }) => {
      const origin = await openApp(page);
      const corners = await drawAndSelectRectangle(page, origin);
      const target = { x: corners.tr.x + 80, y: corners.tr.y + 60 };

      await page.keyboard.down('Shift');
      await page.keyboard.down(copyKey);
      await drag(page, corners.tr, target);
      await page.keyboard.up(copyKey);
      await page.keyboard.up('Shift');

      // The copy is selected at the new place ...
      await page.mouse.move(target.x, target.y);
      await expect(helpLine(page)).toContainText('change shape');
      // ... and the original stays where it was as an unselected object.
      await page.mouse.move(corners.tr.x, corners.tr.y - 20);
      await page.mouse.move(origin.x, corners.tl.y);
      await expect(helpLine(page)).toContainText('add to selection');
    });
  }
  test('Ctrl+Shift+drag on an empty area still draws a construction line', async ({
    page,
  }) => {
    const origin = await openApp(page);
    await page.keyboard.down('Control');
    await page.keyboard.down('Shift');
    await drag(page, origin, { x: origin.x + 120, y: origin.y + 5 });
    await page.keyboard.up('Shift');
    await page.keyboard.up('Control');
    await page.getByRole('button', { name: 'Layers', exact: true }).click();
    await expect(
      page.locator('.layer-row', { hasText: 'Permanent construction lines' }),
    ).toBeVisible();
  });
});

test('arrow keys move by the nudge distance of the drawing', async ({
  page,
}) => {
  const origin = await openApp(page);
  await page.getByRole('button', { name: 'File', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Drawing...' }).click();
  const field = page.getByLabel('Nudge distance (arrow keys)');
  await field.fill('20');
  await field.press('Enter');
  await page.keyboard.press('Escape');

  const corners = await drawAndSelectRectangle(page, origin);
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Control+ArrowUp');

  // 20 right, 40 up (Ctrl doubles); world y points up, screen y down.
  await page.mouse.move(corners.tr.x + 20, corners.tr.y - 40);
  await expect(helpLine(page)).toContainText('change shape');
  await expect(
    page.locator('.statusbar').getByLabel('Width', { exact: true }),
  ).toHaveValue('200.00');
});

test('Select by Line selects crossed geometry and Shift extends the selection', async ({
  page,
}) => {
  const origin = await openApp(page);
  await drawAndSelectRectangle(page, origin);
  const second = { x: origin.x + 300, y: origin.y };
  await drawAndSelectRectangle(page, second, 50, 25);

  await selectRailTool(page, 'select', 'selectLine');
  await expect(helpLine(page)).toContainText('draw line across objects');
  await drag(
    page,
    { x: origin.x, y: origin.y - 100 },
    { x: origin.x, y: origin.y + 100 },
  );
  await page.keyboard.press('v');
  await expect(field(page, 'Width')).toHaveValue('200.00');
  await expect(field(page, 'Height')).toHaveValue('100.00');

  await selectRailTool(page, 'select', 'selectLine');
  await page.keyboard.down('Shift');
  await drag(
    page,
    { x: second.x, y: second.y - 75 },
    { x: second.x, y: second.y + 75 },
  );
  await page.keyboard.up('Shift');
  await page.keyboard.press('v');

  await page.mouse.move(origin.x, origin.y + 50);
  await expect(helpLine(page)).toContainText('Drag: move');
  await page.mouse.move(second.x, second.y + 25);
  await expect(helpLine(page)).toContainText('Drag: move');
});

test('Select by Line expands a hit entity to its whole group', async ({
  page,
}) => {
  const origin = await openApp(page);
  await drawAndSelectRectangle(page, origin);
  const second = { x: origin.x + 300, y: origin.y };
  await drawAndSelectRectangle(page, second, 50, 25);
  await page.keyboard.down('Shift');
  await page.mouse.click(origin.x, origin.y + 50);
  await page.keyboard.up('Shift');
  await page.keyboard.press('Control+g');
  await page.mouse.click(origin.x - 200, origin.y - 150);

  await selectRailTool(page, 'select', 'selectLine');
  await drag(
    page,
    { x: origin.x, y: origin.y - 100 },
    { x: origin.x, y: origin.y + 100 },
  );
  await page.keyboard.press('v');
  await page.mouse.move(origin.x, origin.y + 50);
  await expect(helpLine(page)).toContainText('Drag: move');
  await page.mouse.move(second.x, second.y + 25);
  await expect(helpLine(page)).toContainText('Drag: move');
});

test('Select by Line applies the active selection mask', async ({ page }) => {
  const origin = await openApp(page);
  await drawAndSelectRectangle(page, origin);
  const second = { x: origin.x + 300, y: origin.y };
  await page.keyboard.press('c');
  await page.mouse.click(second.x, second.y);
  await page.mouse.click(second.x + 50, second.y);
  await page.keyboard.press('v');

  await page.mouse.click(origin.x - 200, origin.y - 150, {
    button: 'right',
  });
  await page.getByRole('menuitem', { name: 'Selection Mask' }).click();
  await page.getByLabel('Circle', { exact: true }).uncheck();
  await page.getByRole('button', { name: 'Apply', exact: true }).click();

  await selectRailTool(page, 'select', 'selectLine');
  await drag(
    page,
    { x: origin.x - 150, y: origin.y },
    { x: second.x + 100, y: second.y },
  );
  await page.keyboard.press('v');
  await expect(field(page, 'Width')).toHaveValue('200.00');
  await expect(field(page, 'Height')).toHaveValue('100.00');
});

test.describe('rectangle point stretch', () => {
  /** Fence (left-to-right marquee) around a single corner point. */
  const fenceCorner = (page: Page, corner: { x: number; y: number }) =>
    drag(
      page,
      { x: corner.x - 15, y: corner.y - 15 },
      { x: corner.x + 15, y: corner.y + 15 },
    );

  test('a fence around one corner selects only the point and dragging resizes', async ({
    page,
  }) => {
    const origin = await openApp(page);
    const corners = await drawAndSelectRectangle(page, origin);

    await fenceCorner(page, corners.tr);

    // No entity is selected, so no size fields show.
    await expect(field(page, 'Width')).toHaveCount(0);

    // Dragging the selected corner resizes around the opposite corner.
    await drag(page, corners.tr, { x: corners.tr.x + 40, y: corners.tr.y });

    await page.mouse.click(origin.x, corners.bl.y);
    await expect(field(page, 'Width')).toHaveValue('240.00');
    await expect(field(page, 'Height')).toHaveValue('100.00');
  });

  test('Escape during a corner point-drag restores the geometry', async ({
    page,
  }) => {
    const origin = await openApp(page);
    const corners = await drawAndSelectRectangle(page, origin);
    await fenceCorner(page, corners.tr);

    await page.mouse.move(corners.tr.x, corners.tr.y);
    await page.mouse.down();
    await page.mouse.move(corners.tr.x + 40, corners.tr.y, { steps: 4 });
    await page.keyboard.press('Escape');
    await page.mouse.up();

    await page.mouse.click(origin.x, corners.bl.y);
    await expect(field(page, 'Width')).toHaveValue('200.00');
    await expect(field(page, 'Height')).toHaveValue('100.00');
  });

  test('a completed corner point-drag is exactly one undo step', async ({
    page,
  }) => {
    const origin = await openApp(page);
    const corners = await drawAndSelectRectangle(page, origin);
    await fenceCorner(page, corners.tr);
    await drag(page, corners.tr, { x: corners.tr.x + 40, y: corners.tr.y });

    await page.keyboard.press('Control+z');

    // One undo restores the drawn size; the rectangle still exists.
    await page.mouse.click(origin.x, corners.bl.y);
    await expect(field(page, 'Width')).toHaveValue('200.00');
    await expect(field(page, 'Height')).toHaveValue('100.00');
  });

  test('all four corners selected translate the whole rectangle', async ({
    page,
  }) => {
    const origin = await openApp(page);
    const corners = await drawAndSelectRectangle(page, origin);

    // A fence around the whole rectangle selects it and all four corners.
    await drag(
      page,
      { x: corners.tl.x - 20, y: corners.tl.y - 20 },
      { x: corners.br.x + 20, y: corners.br.y + 20 },
    );
    await drag(page, corners.tr, {
      x: corners.tr.x + 50,
      y: corners.tr.y + 30,
    });

    // Size is unchanged ...
    await page.mouse.click(origin.x + 50, corners.bl.y + 30);
    await expect(field(page, 'Width')).toHaveValue('200.00');
    await expect(field(page, 'Height')).toHaveValue('100.00');
    // ... and the old place is empty now.
    await page.mouse.click(origin.x, corners.bl.y);
    await expect(field(page, 'Width')).toHaveCount(0);
  });

  test('two selected corners are rejected without changing the document', async ({
    page,
  }) => {
    const origin = await openApp(page);
    const corners = await drawAndSelectRectangle(page, origin);
    await fenceCorner(page, corners.tr);
    await page.keyboard.down('Shift');
    await fenceCorner(page, corners.tl);
    await page.keyboard.up('Shift');

    await drag(page, corners.tr, {
      x: corners.tr.x + 40,
      y: corners.tr.y + 30,
    });

    await expect(page.locator('.status-message')).toContainText(
      'Unsupported point selection',
    );
    await page.mouse.click(origin.x, corners.bl.y);
    await expect(field(page, 'Width')).toHaveValue('200.00');
    await expect(field(page, 'Height')).toHaveValue('100.00');
  });

  test('a mixed selection with an invalid rectangle point set moves nothing', async ({
    page,
  }) => {
    const origin = await openApp(page);
    // A horizontal line above the rectangle.
    const lineStart = { x: origin.x - 150, y: origin.y - 150 };
    const lineEnd = { x: origin.x - 50, y: origin.y - 150 };
    await page.keyboard.press('l');
    await page.mouse.click(lineStart.x, lineStart.y);
    await page.mouse.click(lineEnd.x, lineEnd.y);
    await page.keyboard.press('v');
    const corners = await drawAndSelectRectangle(page, origin);

    // Line endpoint plus two rectangle corners: the rectangle set is invalid.
    await fenceCorner(page, lineEnd);
    await page.keyboard.down('Shift');
    await fenceCorner(page, corners.tr);
    await fenceCorner(page, corners.tl);
    await page.keyboard.up('Shift');

    await drag(page, lineEnd, { x: lineEnd.x + 30, y: lineEnd.y + 20 });

    await expect(page.locator('.status-message')).toContainText(
      'Unsupported point selection',
    );
    // Neither the line nor the rectangle moved.
    await page.mouse.click((lineStart.x + lineEnd.x) / 2, lineStart.y);
    await expect(field(page, 'Length')).toHaveValue('100.00');
    await page.mouse.click(origin.x, corners.bl.y);
    await expect(field(page, 'Width')).toHaveValue('200.00');
  });
});
