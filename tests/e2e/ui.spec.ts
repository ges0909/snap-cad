import { expect, test } from '@playwright/test';
import {
  canvasCenter,
  drawAndSelectRectangle,
  openApp,
  selectRailTool,
} from './helpers';

test.describe('toolbar and status bar', () => {
  test('toggles origin marker and edits the zoom scale', async ({ page }) => {
    await openApp(page);
    const origin = page.getByRole('button', { name: 'Origin', exact: true });
    await expect(origin).toHaveAttribute('aria-pressed', 'true');
    await origin.click();
    await expect(origin).toHaveAttribute('aria-pressed', 'false');

    const zoom = page.getByRole('textbox', {
      name: 'Zoom scale',
      exact: true,
    });
    await expect(zoom).toHaveValue('100%');
    await page.locator('canvas.scene').hover();
    await page.mouse.wheel(0, -300);
    await expect(zoom).not.toHaveValue('100%');
    await zoom.fill('250%');
    await zoom.press('Enter');
    await expect(zoom).toHaveValue('250%');
    await zoom.fill('0');
    await zoom.press('Enter');
    await expect(zoom).toHaveValue('250%');
    await expect(page.locator('.status-message')).toContainText(
      'Enter a positive zoom percentage.',
    );
  });

  test('wheel zoom preserves an unfinished zoom scale draft', async ({
    page,
  }) => {
    await openApp(page);
    const zoom = page.locator('.zoom-scale');
    await zoom.fill('250%');
    await zoom.press('Enter');
    await zoom.fill('375');
    await page.locator('canvas.scene').hover();
    await page.mouse.wheel(0, -300);
    await expect(zoom).toHaveValue('375');
    await zoom.press('Escape');
    const applied = parseInt(await zoom.inputValue(), 10);
    expect(applied).toBeGreaterThan(250);
    expect(applied).not.toBe(375);
  });

  test('Mouse Scroll Invert reverses wheel zoom', async ({ page }) => {
    const origin = await openApp(page);
    const zoom = page.locator('.zoom-scale');
    await page.mouse.move(origin.x, origin.y);
    await page.mouse.wheel(0, -300);
    expect(parseInt(await zoom.inputValue(), 10)).toBeGreaterThan(100);
    await zoom.fill('100%');
    await zoom.press('Enter');

    await page.getByRole('button', { name: 'File', exact: true }).click();
    await page
      .getByRole('menuitem', { name: 'Options...', exact: true })
      .click();
    await page
      .getByRole('checkbox', { name: 'Mouse Scroll Invert', exact: true })
      .check();
    await page.keyboard.press('Escape');
    await page.mouse.move(origin.x, origin.y);
    await page.mouse.wheel(0, -300);
    expect(parseInt(await zoom.inputValue(), 10)).toBeLessThan(100);

    await expect
      .poll(() =>
        page.evaluate(
          () =>
            JSON.parse(localStorage.getItem('snapcad.preferences') ?? '{}')
              .mouseScrollInvert,
        ),
      )
      .toBe(true);
    await page.reload();
    await expect(page.locator('canvas.scene')).toBeVisible();
    const reloadedOrigin = await canvasCenter(page);
    await page.getByRole('button', { name: 'File', exact: true }).click();
    await page
      .getByRole('menuitem', { name: 'Options...', exact: true })
      .click();
    await expect(
      page.getByRole('checkbox', { name: 'Mouse Scroll Invert', exact: true }),
    ).toBeChecked();
    await page.keyboard.press('Escape');
    await page.mouse.move(reloadedOrigin.x, reloadedOrigin.y);
    await page.mouse.wheel(0, -300);
    expect(parseInt(await zoom.inputValue(), 10)).toBeLessThan(100);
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

test.describe('header menus', () => {
  test('uses filled header triangles and rotates them when open', async ({
    page,
  }) => {
    await openApp(page);
    for (const selector of [
      '.file-menu-wrap',
      '.help-menu-wrap',
      '.layer-menu-wrap',
    ]) {
      const arrow = page.locator(`${selector} .menu-chevron path`);
      await expect(arrow).toHaveAttribute('d', 'M5 8 19 8 12 18Z');
      await expect(arrow).toHaveAttribute('fill', 'currentColor');
    }

    const file = page.getByRole('button', { name: 'File', exact: true });
    await file.click();
    await expect(file.locator('.menu-chevron')).toHaveCSS(
      'transform',
      'matrix(-1, 0, 0, -1, 0, 0)',
    );

    await page.getByRole('menuitem', { name: 'Options...' }).click();
    await expect(file.locator('.menu-chevron')).toHaveCSS('transform', 'none');
  });

  test('keeps one menu open and exposes menu semantics', async ({ page }) => {
    await openApp(page);
    const file = page.getByRole('button', { name: 'File', exact: true });
    const help = page.getByRole('button', { name: 'Help', exact: true });
    await expect(file).toHaveAttribute('aria-haspopup', 'menu');
    await expect(help).toHaveAttribute('aria-haspopup', 'menu');

    await file.click();
    await expect(page.locator('.file-menu')).toBeVisible();
    await help.focus();
    await page.keyboard.press('Enter');

    await expect(page.locator('.help-menu')).toBeVisible();
    await expect(page.locator('.file-menu')).toHaveCount(0);
    await expect(file).toHaveAttribute('aria-expanded', 'false');
    await expect(help).toHaveAttribute('aria-expanded', 'true');
  });

  test('returns focus to the trigger after Escape', async ({ page }) => {
    await openApp(page);
    const file = page.getByRole('button', { name: 'File', exact: true });
    await file.click();
    await page.keyboard.press('Escape');
    await expect(file).toBeFocused();
    await expect(page.locator('.file-menu')).toHaveCount(0);
  });

  test('keeps header controls inside narrow viewports', async ({ page }) => {
    await openApp(page);
    for (const width of [760, 700, 640, 480, 360]) {
      await page.setViewportSize({ width, height: 700 });
      const layout = await page.locator('.topbar').evaluate((header) => ({
        clientWidth: header.clientWidth,
        scrollWidth: header.scrollWidth,
        outside: [...header.querySelectorAll('button')]
          .filter((button) => {
            const rect = button.getBoundingClientRect();
            return (
              rect.width > 0 &&
              rect.height > 0 &&
              (rect.left < -1 || rect.right > innerWidth + 1)
            );
          })
          .map((button) => button.getAttribute('aria-label')),
      }));
      expect(
        layout.scrollWidth,
        `header overflow at ${width}px`,
      ).toBeLessThanOrEqual(layout.clientWidth + 1);
      expect(layout.outside, `controls outside at ${width}px`).toEqual([]);
    }
  });
});

test('canvas context menu leaves drawing tools to the rail', async ({
  page,
}) => {
  const center = await openApp(page);
  const openMenu = async () => {
    await page.mouse.click(center.x, center.y, { button: 'right' });
    return page.getByRole('menu');
  };

  let menu = await openMenu();
  await expect(menu.getByRole('menuitem')).toHaveCount(3);
  await expect(
    menu.getByRole('menuitem', { name: 'Select', exact: true }),
  ).toHaveCount(0);
  await expect(
    menu.getByRole('menuitem', { name: 'Line', exact: true }),
  ).toHaveCount(0);

  await page.mouse.click(center.x, center.y);
  await page.keyboard.press('l');
  menu = await openMenu();
  const select = menu.getByRole('menuitem', { name: 'Select', exact: true });
  await expect(select).toBeVisible();
  await expect(
    menu.getByRole('menuitem', { name: 'Line', exact: true }),
  ).toHaveCount(0);

  await select.click();
  await expect(
    page.locator('[data-group="select"] .group-tool'),
  ).toHaveAttribute('aria-pressed', 'true');
  menu = await openMenu();
  await expect(
    menu.getByRole('menuitem', { name: 'Select', exact: true }),
  ).toHaveCount(0);
});

test('selection context menu keeps object commands without transform duplicates', async ({
  page,
}) => {
  const center = await openApp(page);
  const rectangle = await drawAndSelectRectangle(page, center);
  await page.mouse.click(center.x, rectangle.bl.y, { button: 'right' });
  const menu = page.getByRole('menu');

  for (const name of [
    'Move',
    'Copy',
    'Rotate',
    'Mirror',
    'Scale',
    'Linear Duplicate',
    'Polar Duplicate',
    'Copy by Path',
    'Offset',
  ]) {
    await expect(
      menu.getByRole('menuitem', { name: new RegExp(`^${name}`) }),
    ).toHaveCount(0);
  }
  for (const name of [
    'Group',
    'Lock',
    'Divide into equal parts…',
    'Delete selection',
    'Bring to front',
    'Fill',
    'Hatch…',
  ]) {
    await expect(
      menu.getByRole('menuitem', { name: new RegExp(`^${name}`) }),
    ).toBeVisible();
  }
});

test('context menu stays inside a tall drawing area', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 1000 });
  await page.addInitScript(() => {
    const key = 'snapcad.preferences';
    const stored = JSON.parse(localStorage.getItem(key) ?? '{}');
    localStorage.setItem(key, JSON.stringify({ ...stored, fontSize: 'large' }));
  });
  const center = await openApp(page);
  const canvas = await page.locator('canvas.scene').boundingBox();
  const br = {
    x: canvas!.x + canvas!.width - 100,
    y: canvas!.y + canvas!.height - 100,
  };
  const bl = { x: br.x - 200, y: br.y };
  const tr = { x: br.x, y: br.y - 100 };
  await page.keyboard.press('r');
  await page.mouse.click(bl.x, bl.y);
  await page.mouse.click(tr.x, tr.y);
  await page.keyboard.press('v');
  await page.mouse.click((bl.x + br.x) / 2, br.y);

  const menu = page.getByRole('menu');
  const area = page.locator('.drawing-area');
  const expectInside = async () => {
    await expect
      .poll(async () => {
        const menuBox = await menu.boundingBox();
        const areaBox = await area.boundingBox();
        return (
          menuBox !== null &&
          areaBox !== null &&
          menuBox.x >= areaBox.x - 1 &&
          menuBox.y >= areaBox.y - 1 &&
          menuBox.x + menuBox.width <= areaBox.x + areaBox.width + 1 &&
          menuBox.y + menuBox.height <= areaBox.y + areaBox.height + 1
        );
      })
      .toBe(true);
  };

  await page.mouse.click(br.x, br.y, { button: 'right' });
  await expect(menu).toBeVisible();
  await expectInside();

  await page.keyboard.press('Escape');
  await page.keyboard.press('l');
  await page.mouse.click(br.x, br.y, { button: 'right' });
  await expect(menu).toBeVisible();
  await expectInside();
});

test('groups related tools and opens duplicate operations from the rail', async ({
  page,
}) => {
  const center = await openApp(page);
  const lineGroup = page.locator('[data-group="line"]');
  await lineGroup.locator('.subpalette-arrow').click();
  await page.getByRole('menuitem', { name: /Polyline/ }).click();
  await expect(lineGroup.locator('.group-tool')).toHaveAttribute(
    'data-tool',
    'polyline',
  );

  await drawAndSelectRectangle(page, center);
  const transformGroup = page.locator('[data-group="transform"]');
  await transformGroup.locator('.subpalette-arrow').click();
  await page
    .getByRole('menuitem', { name: 'Linear Duplicate', exact: true })
    .click();
  await expect(page.locator('dialog[open]')).toContainText('Linear Duplicate');
});

for (const [
  language,
  groupName,
  moveName,
  transformationName,
  duplicationName,
  copyName,
] of [
  [
    'en',
    'Transform and Duplicate',
    'Move (M)',
    'Transformation Tools',
    'Duplication Tools',
    'Copy (SnapCAD extension)',
  ],
  [
    'de',
    'Transformieren und Duplizieren',
    'Verschieben (M)',
    'Transformationswerkzeuge',
    'Duplikationswerkzeuge',
    'Kopieren (SnapCAD-Erweiterung)',
  ],
] as const) {
  test(`shows Graphite group and section names in the transform subpalette (${language})`, async ({
    page,
  }) => {
    await page.addInitScript(
      (locale) =>
        localStorage.setItem(
          'snapcad.preferences',
          JSON.stringify({ language: locale }),
        ),
      language,
    );
    const center = await openApp(page);
    await drawAndSelectRectangle(page, center);
    const transformGroup = page.locator('[data-group="transform"]');
    const button = transformGroup.locator('.group-tool');
    await expect(button).toHaveAttribute('title', `${groupName}: ${moveName}`);
    await expect(button).toHaveAttribute(
      'aria-label',
      `${groupName}: ${moveName}`,
    );
    await transformGroup.locator('.subpalette-arrow').click();
    const menu = page.getByRole('menu', { name: groupName, exact: true });
    await expect(menu.locator('.subpalette-title')).toHaveText(groupName);
    await expect(menu.locator('.subpalette-section')).toHaveText([
      transformationName,
      duplicationName,
    ]);
    await expect(
      menu.locator('.subpalette-item[data-tool="move"]'),
    ).toBeVisible();
    await expect(
      menu.locator('.subpalette-item[data-tool="copy"]'),
    ).toContainText(copyName);
  });
}

test('keeps Graphite line order and exposes subpalette state', async ({
  page,
}) => {
  await openApp(page);
  const group = page.locator('[data-group="line"]');
  const button = group.locator('.group-tool');
  await expect(button).toHaveAttribute('aria-haspopup', 'menu');
  await expect(button).toHaveAttribute('aria-expanded', 'false');

  await group.locator('.subpalette-arrow').click();
  await expect(button).toHaveAttribute('aria-expanded', 'true');
  expect(
    await group
      .locator('.subpalette-item')
      .evaluateAll((items) =>
        items.map((item) => item.getAttribute('data-tool')),
      ),
  ).toEqual([
    'line',
    'midPointLine',
    'polyline',
    'constructionLine',
    'parallelLine',
    'smartWall',
  ]);

  await page.keyboard.press('Escape');
  await expect(button).toHaveAttribute('aria-expanded', 'false');
  await expect(button).toBeFocused();
});

test('groups corner and trim tools like Graphite', async ({ page }) => {
  await openApp(page);
  const cornerGroup = page.locator('[data-group="filletChamfer"]');
  await expect(
    page.locator('[data-group="fillet"], [data-group="chamfer"]'),
  ).toHaveCount(0);
  await cornerGroup.locator('.subpalette-arrow').click();
  expect(
    await cornerGroup
      .locator('.subpalette-item')
      .evaluateAll((items) =>
        items.map((item) => item.getAttribute('data-tool')),
      ),
  ).toEqual(['fillet', 'chamfer', 'chamferAngular']);
  await page.keyboard.press('Escape');

  await selectRailTool(page, 'filletChamfer', 'chamfer');
  await expect(cornerGroup.locator('.group-tool')).toHaveAttribute(
    'data-tool',
    'chamfer',
  );
  await expect(cornerGroup.locator('.group-tool')).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await selectRailTool(page, 'filletChamfer', 'fillet');
  await expect(cornerGroup.locator('.group-tool')).toHaveAttribute(
    'data-tool',
    'fillet',
  );

  const trimGroup = page.locator('[data-group="trim"]');
  await expect(
    page.locator('[data-group="split"], [data-group="extend"]'),
  ).toHaveCount(0);
  await trimGroup.locator('.subpalette-arrow').click();
  expect(
    await trimGroup
      .locator('.subpalette-item')
      .evaluateAll((items) =>
        items.map((item) => item.getAttribute('data-tool')),
      ),
  ).toEqual(['trim', 'cornerTrim', 'split', 'extend']);
  await page.keyboard.press('Escape');

  await selectRailTool(page, 'trim', 'split');
  await expect(trimGroup.locator('.group-tool')).toHaveAttribute(
    'data-tool',
    'split',
  );
  await selectRailTool(page, 'trim', 'extend');
  await expect(trimGroup.locator('.group-tool')).toHaveAttribute(
    'data-tool',
    'extend',
  );
});

test('offers Graphite arc methods in the rail instead of the canvas HUD', async ({
  page,
}) => {
  await openApp(page);
  const arcGroup = page.locator('[data-group="arc"]');
  const arcButton = arcGroup.locator('.group-tool');
  await expect(arcButton).toHaveAttribute('data-tool', 'arc');
  await expect(arcButton).toHaveAttribute('title', 'Center-Point Arc');
  await page.keyboard.press('a');
  await expect(arcButton).toHaveAttribute('aria-pressed', 'false');

  await arcGroup.locator('.subpalette-arrow').click();
  const menu = page.getByRole('menu', { name: 'Arc', exact: true });
  await expect(menu.getByRole('menuitem')).toHaveCount(3);
  const center = menu.locator('[data-tool="arc-center"]');
  const threePoint = menu.locator('[data-tool="arc-threePoint"]');
  const tangent = menu.locator('[data-tool="arc-tangent"]');
  await expect(center).toHaveText('Center-Point Arc');
  await expect(threePoint).toHaveText('3-Point Arc');
  await expect(tangent).toHaveText('Tangent-Point Arc');
  const icons = await Promise.all(
    [center, threePoint, tangent].map((entry) =>
      entry.locator('svg').innerHTML(),
    ),
  );
  expect(new Set(icons).size).toBe(3);
  await threePoint.click();
  await expect(arcButton).toHaveAttribute('aria-pressed', 'true');
  await expect(arcButton).toHaveAttribute('title', '3-Point Arc');
  expect(await arcButton.locator('svg').first().innerHTML()).toBe(icons[1]!);
  await expect(page.locator('.context-hud')).toHaveCount(0);

  await arcGroup.locator('.subpalette-arrow').click();
  await expect(threePoint).toHaveClass(/active/);
  await expect(arcButton).toHaveAttribute('title', '3-Point Arc');
  await page.locator('[data-group="select"] .group-tool').click();
  await expect(page.locator('.context-hud')).toHaveCount(0);
});

test('restores rail focus after Escape and entry selection', async ({
  page,
}) => {
  await openApp(page);
  const arcGroup = page.locator('[data-group="arc"]');
  const arcButton = arcGroup.locator('.group-tool');
  const menu = page.getByRole('menu', { name: 'Arc', exact: true });

  await arcButton.focus();
  await page.keyboard.press('ArrowDown');
  await expect(menu).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(arcButton).toBeFocused();

  await page.keyboard.press('ArrowDown');
  await expect(menu).toBeVisible();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(arcButton).toBeFocused();
  await expect(arcButton).toHaveAttribute('title', '3-Point Arc');
});

test('closes rail subpalette when a hotkey changes tool', async ({ page }) => {
  await openApp(page);
  const lineGroup = page.locator('[data-group="line"]');
  await lineGroup.locator('.subpalette-arrow').click();
  await expect(lineGroup.locator('.subpalette')).toBeVisible();

  await page.keyboard.press('c');
  await expect(lineGroup.locator('.subpalette')).toHaveCount(0);
  await expect(
    page.locator('[data-group="circle"] .group-tool'),
  ).toHaveAttribute('aria-pressed', 'true');
});

test('keeps rail triangle static with subpalette state', async ({ page }) => {
  await openApp(page);
  const arcGroup = page.locator('[data-group="arc"]');
  const arcButton = arcGroup.locator('.group-tool');
  const arrow = arcGroup.locator('.subpalette-arrow');
  const path = arcGroup.locator('.subpalette-arrow path');
  const before = await path.boundingBox();
  if (!before) throw new Error('rail arrow not visible');

  await arrow.click();
  await expect(arrow).toHaveCSS('transform', 'none');
  expect(await path.boundingBox()).toEqual(before);

  await page.locator('[data-tool="arc-threePoint"]').click();
  await expect(arrow).toHaveCSS('transform', 'none');
  expect(await path.boundingBox()).toEqual(before);
});

test('rail group click activates the displayed tool, arrow opens the subpalette', async ({
  page,
}) => {
  await openApp(page);
  const lineGroup = page.locator('[data-group="line"]');
  const button = lineGroup.locator('.group-tool');
  await button.click();
  await expect(button).toHaveAttribute('aria-pressed', 'true');
  await expect(lineGroup.locator('.subpalette')).toHaveCount(0);
  await lineGroup.locator('.subpalette-arrow').click();
  await expect(lineGroup.locator('.subpalette')).toBeVisible();
  // The icon activates the displayed entry, not just the first one.
  await page.getByRole('menuitem', { name: /Polyline/ }).click();
  await page.keyboard.press('v');
  await button.click();
  await lineGroup.locator('.subpalette-arrow').click();
  await expect(
    lineGroup.locator('.subpalette-item[data-tool="polyline"]'),
  ).toHaveClass(/active/);
});

test('rail submenu highlights only the running state', async ({ page }) => {
  const center = await openApp(page);
  // Inactive groups highlight nothing: not the first entry (line), not the
  // current mode (arc).
  for (const groupId of ['line', 'arc']) {
    const group = page.locator(`[data-group="${groupId}"]`);
    await group.locator('.subpalette-arrow').click();
    await expect(group.locator('.subpalette')).toBeVisible();
    await expect(group.locator('.subpalette-item.active')).toHaveCount(0);
    await page.keyboard.press('Escape');
  }
  // Same for the transform group once a selection enables it.
  await drawAndSelectRectangle(page, center);
  const transformGroup = page.locator('[data-group="transform"]');
  await transformGroup.locator('.subpalette-arrow').click();
  await expect(transformGroup.locator('.subpalette')).toBeVisible();
  await expect(transformGroup.locator('.subpalette-item.active')).toHaveCount(
    0,
  );
  await page.keyboard.press('Escape');
  // Running tool: exactly that entry is highlighted, operations never.
  await page.keyboard.press('m');
  await transformGroup.locator('.subpalette-arrow').click();
  await expect(transformGroup.locator('.subpalette-item.active')).toHaveCount(
    1,
  );
  await expect(
    transformGroup.locator('.subpalette-item[data-tool="move"]'),
  ).toHaveClass(/active/);
});

test('allows Tab to leave canvas when arc mode has no HUD fields', async ({
  page,
}) => {
  for (const mode of ['threePoint', 'tangent'] as const) {
    const origin = await openApp(page);
    const arcGroup = page.locator('[data-group="arc"]');
    await arcGroup.locator('.subpalette-arrow').click();
    await page.locator(`[data-tool="arc-${mode}"]`).click();
    await page.mouse.click(origin.x + 100, origin.y);
    await expect(page.locator('.hud-field input')).toHaveCount(0);
    await page.evaluate(() =>
      (document.activeElement as HTMLElement | null)?.blur(),
    );

    await page.keyboard.press('Tab');
    expect(
      await page.evaluate(() => document.activeElement !== document.body),
    ).toBe(true);
  }
});

test.describe('theme settings', () => {
  test('groups and sorts themes by localized name', async ({ page }) => {
    await openApp(page);
    await page.getByRole('button', { name: 'File', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Options...' }).click();

    const theme = page.getByRole('combobox', { name: 'Theme', exact: true });
    const groups = theme.locator('optgroup');
    await expect(groups).toHaveCount(2);
    await expect(groups.nth(0)).toHaveAttribute('label', 'Light');
    await expect(groups.nth(0).locator('option')).toHaveText([
      'Atomic Light',
      'GitHub Light',
      'One Light',
      'SnapCAD Light',
      'Solarized Light',
    ]);
    await expect(groups.nth(1)).toHaveAttribute('label', 'Dark');
    await expect(groups.nth(1).locator('option')).toHaveText([
      'Atomic Dark',
      'Dracula',
      'Monokai',
      'Nord',
      'One Dark',
      'SnapCAD Dark',
    ]);

    await page.getByRole('combobox', { name: 'Language' }).selectOption('de');
    const germanGroups = page
      .getByRole('combobox', { name: 'Design', exact: true })
      .locator('optgroup');
    await expect(germanGroups.nth(0)).toHaveAttribute('label', 'Hell');
    await expect(germanGroups.nth(0).locator('option')).toHaveText([
      'Atomic Light',
      'GitHub Light',
      'One Light',
      'SnapCAD Light',
      'Solarized Light',
    ]);
    await expect(germanGroups.nth(1)).toHaveAttribute('label', 'Dunkel');
    await expect(germanGroups.nth(1).locator('option')).toHaveText([
      'Atomic Dark',
      'Dracula',
      'Monokai',
      'Nord',
      'One Dark',
      'SnapCAD Dark',
    ]);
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
    await expect(dialog).toContainText('Ctrl/Alt+Click');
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
