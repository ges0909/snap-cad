import { expect, test } from '@playwright/test';
import { drawAndSelectRectangle, openApp } from './helpers';

test.describe('status bar', () => {
  test('toggles origin marker and resets the zoom', async ({ page }) => {
    await openApp(page);
    const bar = page.locator('.statusbar');
    const origin = bar.getByRole('button', { name: 'Origin', exact: true });
    await expect(origin).toHaveAttribute('aria-pressed', 'true');
    await origin.click();
    await expect(origin).toHaveAttribute('aria-pressed', 'false');

    const reset = bar.getByRole('button', { name: 'Reset zoom to 100%' });
    await expect(reset).toHaveText('100%');
    await bar.getByRole('button', { name: 'Zoom in' }).click();
    await expect(reset).not.toHaveText('100%');
    await reset.click();
    await expect(reset).toHaveText('100%');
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
