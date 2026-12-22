import { expect, test, type Page } from '@playwright/test';
import { drawAndSelectRectangle, helpLine, openApp } from './helpers';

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
