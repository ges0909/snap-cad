import { expect, test, type Page } from '@playwright/test';
import {
  TestBridge,
  canvasCenter,
  drawAndSelectRectangle,
  helpLine,
  openApp,
  openAppWithAgent,
  overlayInk,
  type Point,
} from './helpers';

test('scale previews the typed factor before Enter', async ({ page }) => {
  const origin = await openApp(page);
  const corners = await drawAndSelectRectangle(page, origin);
  await page.keyboard.press('Shift+S');
  await page.mouse.click(corners.bl.x, corners.bl.y); // anchor: bottom-left corner
  // With factor 2 the top edge moves from y-50 to y-150 above the anchor's row.
  // Probe off the 45° construction guide through the anchor (x+100 would lie on it).
  const newTop = { x: origin.x + 200, y: corners.bl.y - 200 };
  await page.mouse.move(origin.x - 300, origin.y + 200);
  expect(await overlayInk(page, newTop)).toBe(false);
  await page.keyboard.type('2');
  await expect.poll(() => overlayInk(page, newTop)).toBe(true);
});

test('trim highlights the part a click would remove', async ({ page }) => {
  const origin = await openApp(page);
  // A horizontal line from x-200 to x+200, cut by a vertical line at x.
  await page.keyboard.press('l');
  await page.mouse.click(origin.x - 200, origin.y);
  await page.mouse.click(origin.x + 200, origin.y);
  await page.mouse.click(origin.x, origin.y - 100);
  await page.mouse.click(origin.x, origin.y + 100);
  await page.keyboard.press('t');

  const leftPart = { x: origin.x - 100, y: origin.y };
  const rightPart = { x: origin.x + 100, y: origin.y };
  await page.mouse.move(leftPart.x, leftPart.y);
  await expect
    .poll(() => overlayInk(page, { x: origin.x - 150, y: origin.y }))
    .toBe(true);
  expect(await overlayInk(page, rightPart)).toBe(false);

  // Ctrl and Alt switch to relimit: now the other side would go.
  for (const modifier of ['Control', 'Alt'] as const) {
    await page.keyboard.down(modifier);
    await expect.poll(() => overlayInk(page, rightPart)).toBe(true);
    expect(await overlayInk(page, { x: origin.x - 150, y: origin.y })).toBe(
      false,
    );
    await page.keyboard.up(modifier);
  }
});

test('Arrange menu shows the Graphite zoom shortcuts', async ({ page }) => {
  await openApp(page);
  await page.getByRole('button', { name: 'Arrange', exact: true }).click();
  await expect(page.getByRole('menuitem', { name: /Zoom All/ })).toContainText(
    'Ctrl+F',
  );
  await expect(page.getByRole('menuitem', { name: /Zoom in/ })).toContainText(
    'Ctrl+]',
  );
  await expect(page.getByRole('menuitem', { name: /Zoom out/ })).toContainText(
    'Ctrl+[',
  );
});

test.describe('scale reference points (Graphite 10-7 Expand/Shrink)', () => {
  interface RectEntity {
    type: string;
    origin?: { x: number; y: number };
    width?: number;
    height?: number;
  }

  async function setup(page: Page, bridge: TestBridge) {
    await openAppWithAgent(page, bridge);
    const origin = await canvasCenter(page);
    const corners = await drawAndSelectRectangle(page, origin);
    const listEntities = async () =>
      (await bridge.send('query.listEntities', {})) as {
        entities: RectEntity[];
      };
    const before = await listEntities();
    const rect = before.entities[0]!;
    expect(rect.type).toBe('rectangle');
    return { corners, listEntities, rect };
  }

  test('two reference clicks scale so the beginning reference meets the end', async ({
    page,
  }) => {
    const bridge = new TestBridge();
    await bridge.start();
    try {
      const { corners, listEntities, rect } = await setup(page, bridge);
      await page.keyboard.press('Shift+S');
      await page.mouse.click(corners.bl.x, corners.bl.y); // anchor
      await expect(helpLine(page)).toContainText('start reference point');
      await page.mouse.click(corners.br.x, corners.br.y); // beginning reference
      await expect(helpLine(page)).toContainText('end reference point');
      await expect(helpLine(page)).toContainText('copy');
      // Ending reference twice as far from the anchor: factor 2.
      await page.mouse.click(corners.bl.x + 400, corners.bl.y);

      const after = await listEntities();
      expect(after.entities).toHaveLength(1);
      const scaled = after.entities[0]!;
      expect(scaled.width!).toBeGreaterThan(rect.width! * 1.9);
      expect(scaled.width!).toBeLessThan(rect.width! * 2.1);
      // The anchor corner stays fixed.
      expect(scaled.origin!.x).toBeCloseTo(rect.origin!.x, 6);
      expect(scaled.origin!.y).toBeCloseTo(rect.origin!.y, 6);

      // One undo restores the original size.
      await page.keyboard.press('Control+z');
      const undone = await listEntities();
      expect(undone.entities[0]!.width).toBeCloseTo(rect.width!, 6);
    } finally {
      await bridge.stop();
    }
  });

  test('Ctrl at the ending reference creates a scaled copy', async ({
    page,
  }) => {
    const bridge = new TestBridge();
    await bridge.start();
    try {
      const { corners, listEntities, rect } = await setup(page, bridge);
      await page.keyboard.press('Shift+S');
      await page.mouse.click(corners.bl.x, corners.bl.y);
      await page.mouse.click(corners.br.x, corners.br.y);
      await page.keyboard.down('Control');
      await page.mouse.click(corners.bl.x + 400, corners.bl.y);
      await page.keyboard.up('Control');

      const after = await listEntities();
      expect(after.entities).toHaveLength(2);
      const widths = after.entities
        .map((entity) => entity.width!)
        .sort((a, b) => a - b);
      expect(widths[0]).toBeCloseTo(rect.width!, 6);
      expect(widths[1]).toBeGreaterThan(rect.width! * 1.9);
    } finally {
      await bridge.stop();
    }
  });

  test('a beginning reference on the anchor is rejected and re-picked', async ({
    page,
  }) => {
    const bridge = new TestBridge();
    await bridge.start();
    try {
      const { corners, listEntities, rect } = await setup(page, bridge);
      await page.keyboard.press('Shift+S');
      await page.mouse.click(corners.bl.x, corners.bl.y); // anchor
      await page.mouse.click(corners.bl.x, corners.bl.y); // beginning reference on the anchor
      await page.mouse.click(corners.bl.x + 400, corners.bl.y); // degenerate factor
      await expect(page.locator('.status-message')).toContainText(
        'Invalid values or path.',
      );
      expect((await listEntities()).entities[0]!.width).toBeCloseTo(
        rect.width!,
        6,
      );

      // The next click re-picks the beginning reference, then the end commits.
      await page.mouse.click(corners.br.x, corners.br.y);
      await page.mouse.click(corners.bl.x + 400, corners.bl.y);
      const after = await listEntities();
      expect(after.entities[0]!.width!).toBeGreaterThan(rect.width! * 1.9);
    } finally {
      await bridge.stop();
    }
  });
});
