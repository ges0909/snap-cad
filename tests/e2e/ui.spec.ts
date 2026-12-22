import { expect, test } from '@playwright/test';
import { drawAndSelectRectangle, openApp } from './helpers';

test.describe('toolbar and status bar', () => {
  test('toggles origin marker and resets the zoom', async ({ page }) => {
    await openApp(page);
    const origin = page.getByRole('button', { name: 'Origin', exact: true });
    await expect(origin).toHaveAttribute('aria-pressed', 'true');
    await origin.click();
    await expect(origin).toHaveAttribute('aria-pressed', 'false');

    const reset = page.getByRole('button', { name: 'Reset zoom to 100%' });
    await expect(reset).toHaveText('100%');
    await page.locator('canvas.scene').hover();
    await page.mouse.wheel(0, -300);
    await expect(reset).not.toHaveText('100%');
    await reset.click();
    await expect(reset).toHaveText('100%');
  });

  test('marks the grid button when the grid is too fine to draw', async ({
    page,
  }) => {
    await openApp(page);
    const grid = page.getByRole('button', { name: 'Grid', exact: true });
    await expect(grid).toHaveAttribute('title', 'Grid: 10 mm');
    await page.locator('canvas.scene').hover();
    for (let i = 0; i < 6; i++) await page.mouse.wheel(0, 300);
    await expect(page.locator('.drawing-area')).not.toHaveClass(/grid-visible/);
    await expect(grid).toHaveAttribute('title', /too fine at this zoom/);
    await expect(grid).toHaveAttribute('aria-pressed', 'true');
  });

  test('keeps the status bar inside a short window', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 600 });
    await openApp(page);
    const bar = await page.locator('.statusbar').boundingBox();
    expect(bar!.y + bar!.height).toBeLessThanOrEqual(600);
  });

  test('keeps every control inside the bar at 1024 px', async ({ page }) => {
    await page.setViewportSize({ width: 1024, height: 700 });
    const center = await openApp(page);
    await drawAndSelectRectangle(page, center);
    const bar = await page.locator('.statusbar').boundingBox();
    for (const control of await page
      .locator('.statusbar button, .statusbar select, .statusbar input')
      .all()) {
      const box = await control.boundingBox();
      expect(box, 'control is laid out').not.toBeNull();
      expect(box!.x + box!.width).toBeLessThanOrEqual(bar!.x + bar!.width + 1);
      expect(box!.y).toBeGreaterThanOrEqual(bar!.y - 1);
    }
  });
});

test.describe('language', () => {
  test('switches to German and sets the document language', async ({
    page,
  }) => {
    await openApp(page);
    await page.getByRole('button', { name: 'File', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Options...' }).click();
    await page
      .getByRole('combobox', { name: 'Language' })
      .selectOption('Deutsch');
    await expect(page.getByRole('combobox', { name: 'Sprache' })).toHaveValue(
      'de',
    );
    await expect(page.locator('html')).toHaveAttribute('lang', 'de');
  });

  test.describe('in a German browser', () => {
    test.use({ locale: 'de-DE' });

    test('starts in German without a saved language', async ({ page }) => {
      await openApp(page);
      await expect(
        page.getByRole('button', { name: 'Datei', exact: true }),
      ).toBeVisible();
    });

    test('a saved language wins over the browser language', async ({
      page,
    }) => {
      await page.addInitScript(() =>
        localStorage.setItem(
          'snapcad.preferences',
          JSON.stringify({ language: 'en' }),
        ),
      );
      await openApp(page);
      await expect(
        page.getByRole('button', { name: 'File', exact: true }),
      ).toBeVisible();
    });
  });
});

test.describe('colour picker', () => {
  test('sets a layer colour from the palette and stays on screen', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1200, height: 600 });
    await openApp(page);
    await page.getByRole('button', { name: 'Layers', exact: true }).click();
    const field = page
      .locator('.layer-footer')
      .getByRole('button', { name: /^Color: / });
    await field.click();
    const list = page.getByRole('listbox', { name: /^Color: / });
    await expect(list).toBeVisible();
    const box = (await list.boundingBox())!;
    expect(box.y).toBeGreaterThanOrEqual(0);
    expect(box.y + box.height).toBeLessThanOrEqual(600);
    await list.getByRole('option', { name: '#ff0000' }).click();
    await expect(field).toHaveAttribute('aria-label', /#ff0000$/);
  });
});

test.describe('dimensions', () => {
  test('selects all dimensions with Ctrl+A and deletes them together', async ({
    page,
  }) => {
    const center = await openApp(page);
    const rect = await drawAndSelectRectangle(page, center);
    await page.keyboard.press('Escape');
    // Two linear dimensions: bottom and left edge.
    await page.keyboard.press('d');
    await page.keyboard.press('d');
    await page.mouse.click(rect.bl.x, rect.bl.y);
    await page.mouse.click(rect.br.x, rect.br.y);
    await page.mouse.click(center.x, rect.bl.y + 40);
    await page.mouse.click(rect.bl.x, rect.bl.y);
    await page.mouse.click(rect.tl.x, rect.tl.y);
    await page.mouse.click(rect.bl.x - 40, center.y);
    await page.keyboard.press('v');
    await page.mouse.move(center.x, rect.bl.y + 40);
    await expect(page.locator('.help-line')).toContainText('Delete');

    await page.keyboard.press('Control+a');
    await page.keyboard.press('Delete');
    await page.mouse.move(center.x, rect.bl.y + 40);
    await expect(page.locator('.help-line')).toContainText('selection box');
  });
});

test('dragging the layer panel handle resizes it and keeps it open', async ({
  page,
}) => {
  await openApp(page);
  const handle = page.getByRole('button', { name: 'Toggle layer sidebar' });
  const panel = page.getByRole('complementary', { name: 'Layers' });
  if (!(await panel.isVisible())) await handle.click();
  const before = (await panel.boundingBox())!;
  const grip = (await handle.boundingBox())!;
  const x = grip.x + grip.width / 2;
  const y = grip.y + grip.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x - 60, y, { steps: 5 });
  await page.mouse.up();
  await expect(panel).toBeVisible();
  expect((await panel.boundingBox())!.width).toBeGreaterThan(before.width + 20);
});

test.describe('status bar input', () => {
  test('Tab and typing replace the shown value', async ({ page }) => {
    const center = await openApp(page);
    await page.keyboard.press('l');
    await page.mouse.click(center.x, center.y);
    await page.mouse.move(center.x + 120, center.y - 30);
    const bar = page.locator('.statusbar');
    await page.keyboard.type('50');
    await expect(bar.getByLabel('Length', { exact: true })).toHaveValue('50');
    await page.keyboard.press('Tab');
    await page.keyboard.type('30');
    await expect(bar.getByLabel('Angle', { exact: true })).toHaveValue('30');
  });

  test('Enter leaves the field, the next digit goes to the first field', async ({
    page,
  }) => {
    const center = await openApp(page);
    await page.keyboard.press('l');
    await page.mouse.move(center.x, center.y);
    await page.keyboard.type('5');
    await page.keyboard.press('Tab');
    await page.keyboard.press('Enter');
    const bar = page.locator('.statusbar');
    const length = bar.getByLabel('Length', { exact: true });
    await expect(length).toBeVisible();
    await expect(page.locator('.status-inputs input:focus')).toHaveCount(0);
    await page.keyboard.type('7');
    await expect(length).toHaveValue('7');
    await expect(length).toBeFocused();
  });

  test('Esc in a field drops the typed value, the next Esc cancels', async ({
    page,
  }) => {
    const center = await openApp(page);
    await page.keyboard.press('l');
    await page.mouse.click(center.x, center.y);
    await page.mouse.move(center.x + 100, center.y);
    const length = page
      .locator('.statusbar')
      .getByLabel('Length', { exact: true });
    await page.keyboard.type('7');
    await page.keyboard.press('Escape');
    await expect(length).not.toBeFocused();
    await expect(length).not.toHaveValue('7');
    await page.keyboard.press('Escape');
    // The operation is cancelled, the line tool waits for a start point again.
    await expect(
      page.locator('.statusbar').getByLabel('X', { exact: true }),
    ).toBeVisible();
  });
});

test.describe('shortcuts dialog', () => {
  test('lists tools, commands and tool variants from the shared lists', async ({
    page,
  }) => {
    await openApp(page);
    await page.getByRole('button', { name: 'Help', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Keyboard shortcuts' }).click();
    const dialog = page.locator('dialog[open]');
    await expect(dialog.getByRole('heading', { name: 'Tools' })).toBeVisible();
    await expect(
      dialog.getByRole('heading', { name: 'Tool variants' }),
    ).toBeVisible();
    await expect(dialog).toContainText('Trim: keep interval');
    await expect(dialog).toContainText('Ctrl+Click');
    await expect(dialog).toContainText('Polyline: end polyline');
  });

  for (const [language, help, menuItem] of [
    ['en', 'Help', 'Keyboard shortcuts'],
    ['de', 'Hilfe', 'Tastenkürzel'],
  ] as const)
    for (const size of [
      { width: 1280, height: 720 },
      { width: 1920, height: 1080 },
    ]) {
      test(`fits without a scroll bar at ${size.width}x${size.height} (${language})`, async ({
        page,
      }) => {
        await page.setViewportSize(size);
        // Before the app starts: it saves its own preferences shortly after loading.
        await page.addInitScript(
          (value) =>
            localStorage.setItem(
              'snapcad.preferences',
              JSON.stringify({ language: value }),
            ),
          language,
        );
        await openApp(page);
        await page.getByRole('button', { name: help, exact: true }).click();
        await page.getByRole('menuitem', { name: menuItem }).click();
        const dialog = page.locator('dialog[open]');
        await expect(dialog).toBeVisible();
        const overflow = await dialog.evaluate(
          (element) => element.scrollHeight - element.clientHeight,
        );
        expect(overflow).toBeLessThanOrEqual(0);
        await dialog.screenshot({
          path: `test-results/shortcuts-${language}-${size.width}.png`,
        });
      });
    }
});
