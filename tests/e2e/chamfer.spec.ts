import { expect, test, type Page } from '@playwright/test';
import {
  TestBridge,
  documentInfo,
  openApp,
  openAppWithAgent,
  overlayInk,
  selectRailTool,
} from './helpers';

const field = (page: Page, name: string) =>
  page.locator('.statusbar').getByLabel(name, { exact: true });

/** Draws an L corner at the origin: horizontal line in, vertical line up. */
async function drawCorner(
  page: Page,
  origin: { x: number; y: number },
): Promise<void> {
  await page.keyboard.press('l');
  await page.mouse.click(origin.x - 100, origin.y);
  await page.mouse.click(origin.x, origin.y);
  await page.mouse.click(origin.x, origin.y);
  await page.mouse.click(origin.x, origin.y - 100);
  await page.keyboard.press('Escape');
}

test.describe('2-entity chamfer', () => {
  test('cuts a corner in one undo step', async ({ page }) => {
    const bridge = new TestBridge();
    await bridge.start();
    try {
      await openAppWithAgent(page, bridge);
      const box = await page.locator('canvas.scene').boundingBox();
      if (!box) throw new Error('canvas not visible');
      const origin = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
      await drawCorner(page, origin);
      expect((await documentInfo(bridge)).entityCount).toBe(2);

      await selectRailTool(page, 'filletChamfer', 'chamfer');
      // Graphite default distance: 0.25 inch = 6.35 mm.
      await expect(field(page, 'Distance')).toHaveValue('6.35');
      await field(page, 'Distance').fill('10');
      await page.keyboard.press('Enter');
      await expect(field(page, 'Distance')).toHaveValue('10.00');

      // First line, then second line; the picks choose the corner side.
      await page.mouse.click(origin.x - 50, origin.y);
      await page.mouse.click(origin.x, origin.y - 50);
      expect((await documentInfo(bridge)).entityCount).toBe(3);

      // Both lines are trimmed to 90, the chamfer line measures sqrt(200).
      await page.keyboard.press('v');
      await page.mouse.click(origin.x - 50, origin.y);
      await expect(field(page, 'Length')).toHaveValue('90.00');
      await page.mouse.click(origin.x, origin.y - 50);
      await expect(field(page, 'Length')).toHaveValue('90.00');

      // One undo restores both lines and removes the chamfer line.
      await page.keyboard.press('Control+z');
      expect((await documentInfo(bridge)).entityCount).toBe(2);
      await page.mouse.click(origin.x - 50, origin.y);
      await expect(field(page, 'Length')).toHaveValue('100.00');
    } finally {
      await bridge.stop();
    }
  });

  test('accepts clicks at the corner where the lines meet', async ({
    page,
  }) => {
    const origin = await openApp(page);
    await drawCorner(page, origin);

    await selectRailTool(page, 'filletChamfer', 'chamfer');
    // 9 px from the corner: outside the 8 px hit tolerance of the other line,
    // inside the 12 px endpoint snap — the pick lands exactly on the corner.
    await page.mouse.click(origin.x - 9, origin.y);
    await page.mouse.click(origin.x, origin.y - 9);

    // Default distance 6.35 mm: the horizontal line keeps 100 - 6.35.
    await page.keyboard.press('v');
    await page.mouse.click(origin.x - 50, origin.y);
    await expect(field(page, 'Length')).toHaveValue('93.65');
  });

  test('chambers a rectangle corner Graphite-style: the rectangle dissolves into lines', async ({
    page,
  }) => {
    const bridge = new TestBridge();
    await bridge.start();
    try {
      await openAppWithAgent(page, bridge);
      const box = await page.locator('canvas.scene').boundingBox();
      if (!box) throw new Error('canvas not visible');
      const origin = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
      // Rectangle over world (-100,-50) to (100,50).
      await page.keyboard.press('r');
      await page.mouse.click(origin.x - 100, origin.y + 50);
      await page.mouse.click(origin.x + 100, origin.y - 50);
      await page.keyboard.press('Escape');
      expect((await documentInfo(bridge)).entityCount).toBe(1);

      await selectRailTool(page, 'filletChamfer', 'chamfer');
      // Bottom edge near the bottom-right corner, then the right edge.
      await page.mouse.click(origin.x + 80, origin.y + 50);
      await page.mouse.click(origin.x + 100, origin.y + 30);
      // Four edge lines plus the chamfer line.
      expect((await documentInfo(bridge)).entityCount).toBe(5);

      // The bottom edge kept everything but the chamfered corner (default 6.35).
      await page.keyboard.press('v');
      await page.mouse.click(origin.x, origin.y + 50);
      await expect(field(page, 'Length')).toHaveValue('193.65');

      // One undo restores the rectangle.
      await page.keyboard.press('Control+z');
      expect((await documentInfo(bridge)).entityCount).toBe(1);
    } finally {
      await bridge.stop();
    }
  });

  test('chambers a polyline corner inside the chain', async ({ page }) => {
    const bridge = new TestBridge();
    await bridge.start();
    try {
      await openAppWithAgent(page, bridge);
      const box = await page.locator('canvas.scene').boundingBox();
      if (!box) throw new Error('canvas not visible');
      const origin = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
      // Open polyline over world (-100,0), (0,0), (0,100).
      await page.keyboard.press('p');
      await page.mouse.click(origin.x - 100, origin.y);
      await page.mouse.click(origin.x, origin.y);
      await page.mouse.dblclick(origin.x, origin.y - 100);

      await selectRailTool(page, 'filletChamfer', 'chamfer');
      // The two segments adjacent to their shared corner at the origin.
      await page.mouse.click(origin.x - 20, origin.y);
      await page.mouse.click(origin.x, origin.y - 20);

      const result = (await bridge.send('query.listEntities', {})) as {
        entities: Array<{
          type: string;
          vertices?: Array<{ x: number; y: number }>;
        }>;
      };
      const entities = result.entities;
      expect(entities).toHaveLength(1);
      expect(entities[0]!.type).toBe('polyline');
      const vertices = entities[0]!.vertices!;
      // The corner (0,0) became two points at the default distance 6.35.
      expect(vertices).toHaveLength(4);
      expect(vertices[1]!.x).toBeCloseTo(-6.35);
      expect(vertices[1]!.y).toBeCloseTo(0);
      expect(vertices[2]!.x).toBeCloseTo(0);
      expect(vertices[2]!.y).toBeCloseTo(6.35);

      // One undo restores the original chain.
      await page.keyboard.press('Control+z');
      const afterUndo = (await bridge.send('query.listEntities', {})) as {
        entities: Array<{ vertices?: unknown[] }>;
      };
      expect(afterUndo.entities[0]!.vertices).toHaveLength(3);
    } finally {
      await bridge.stop();
    }
  });

  test('highlights the side under the cursor and keeps the first pick marked', async ({
    page,
  }) => {
    const origin = await openApp(page);
    // Horizontal line into the origin, vertical line up from it.
    await page.keyboard.press('l');
    await page.mouse.click(origin.x - 200, origin.y);
    await page.mouse.click(origin.x, origin.y);
    await page.mouse.click(origin.x, origin.y);
    await page.mouse.click(origin.x, origin.y - 200);
    await page.keyboard.press('Escape');
    await selectRailTool(page, 'filletChamfer', 'chamfer');

    const onFirst = { x: origin.x - 150, y: origin.y };
    const onSecond = { x: origin.x, y: origin.y - 150 };
    const empty = { x: origin.x - 150, y: origin.y - 150 };

    // Hovering a side highlights it; empty space draws nothing.
    await page.mouse.move(empty.x, empty.y);
    expect(await overlayInk(page, onFirst)).toBe(false);
    await page.mouse.move(onFirst.x, onFirst.y);
    await expect.poll(() => overlayInk(page, onFirst)).toBe(true);
    expect(await overlayInk(page, onSecond)).toBe(false);

    // The first pick stays marked when the cursor moves away.
    await page.mouse.click(onFirst.x, onFirst.y);
    // Immediately after the click, without any mouse move: the pointer-up
    // redraw must already show the mark (regression: it was cleared instead).
    await expect.poll(() => overlayInk(page, onFirst)).toBe(true);
    await page.mouse.move(empty.x, empty.y);
    await expect.poll(() => overlayInk(page, onFirst)).toBe(true);
    expect(await overlayInk(page, onSecond)).toBe(false);

    // Hovering the second side highlights it as well.
    await page.mouse.move(onSecond.x, onSecond.y);
    await expect.poll(() => overlayInk(page, onSecond)).toBe(true);
  });

  test('reports parallel lines without changing the document', async ({
    page,
  }) => {
    const origin = await openApp(page);
    await page.keyboard.press('l');
    await page.mouse.click(origin.x - 100, origin.y);
    await page.mouse.click(origin.x, origin.y);
    await page.mouse.click(origin.x - 100, origin.y - 50);
    await page.mouse.click(origin.x, origin.y - 50);
    await page.keyboard.press('Escape');

    await selectRailTool(page, 'filletChamfer', 'chamfer');
    await page.mouse.click(origin.x - 50, origin.y);
    await page.mouse.click(origin.x - 50, origin.y - 50);
    await expect(page.locator('.status-message')).toHaveText(
      'Chamfer needs two non-parallel lines.',
    );

    // Nothing was trimmed or added: both lines still measure 100.
    await page.keyboard.press('v');
    await page.mouse.click(origin.x - 50, origin.y);
    await expect(field(page, 'Length')).toHaveValue('100.00');
    await page.mouse.click(origin.x - 50, origin.y - 50);
    await expect(field(page, 'Length')).toHaveValue('100.00');
  });

  test('is locked while an agent session runs', async ({ page }) => {
    const bridge = new TestBridge();
    await bridge.start();
    try {
      await openAppWithAgent(page, bridge);
      await bridge.send('entity.addLine', {
        start: { x: 0, y: 0 },
        end: { x: 100, y: 0 },
      });
      await bridge.send('entity.addLine', {
        start: { x: 100, y: 0 },
        end: { x: 100, y: 100 },
      });
      const before = await documentInfo(bridge);
      expect(before.entityCount).toBe(2);
      const box = await page.locator('canvas.scene').boundingBox();
      if (!box) throw new Error('canvas not visible');
      const center = { x: box.x + box.width / 2, y: box.y + box.height / 2 };

      await bridge.send('agent.beginSession');
      await expect(page.locator('.agent-dot-active')).toBeVisible();
      await expect(
        page.locator('[data-group="filletChamfer"] .group-tool'),
      ).toBeDisabled();

      // Clicks on the canvas only select; the document stays untouched.
      await page.mouse.click(center.x + 50, center.y);
      await page.mouse.click(center.x + 100, center.y - 50);
      expect(await documentInfo(bridge)).toEqual(before);

      // Control: after the session ends the same clicks chamfer the corner.
      await bridge.send('agent.endSession');
      await selectRailTool(page, 'filletChamfer', 'chamfer');
      await page.mouse.click(center.x + 50, center.y);
      await page.mouse.click(center.x + 100, center.y - 50);
      expect((await documentInfo(bridge)).entityCount).toBe(3);
    } finally {
      await bridge.stop();
    }
  });
  test('replaces a previous chamfer at the same corner', async ({ page }) => {
    const bridge = new TestBridge();
    await bridge.start();
    try {
      await openAppWithAgent(page, bridge);
      const box = await page.locator('canvas.scene').boundingBox();
      if (!box) throw new Error('canvas not visible');
      const origin = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
      await drawCorner(page, origin);

      // First chamfer with the default distance (6.35 mm).
      await selectRailTool(page, 'filletChamfer', 'chamfer');
      await page.mouse.click(origin.x - 50, origin.y);
      await page.mouse.click(origin.x, origin.y - 50);
      expect((await documentInfo(bridge)).entityCount).toBe(3);

      // Second chamfer with distance 10: the old chamfer line is replaced.
      await field(page, 'Distance').fill('10');
      await page.keyboard.press('Enter');
      await page.mouse.click(origin.x - 50, origin.y);
      await page.mouse.click(origin.x, origin.y - 50);
      expect((await documentInfo(bridge)).entityCount).toBe(3);

      // Both lines are trimmed to 90.
      await page.keyboard.press('v');
      await page.mouse.click(origin.x - 50, origin.y);
      await expect(field(page, 'Length')).toHaveValue('90.00');
      await page.mouse.click(origin.x, origin.y - 50);
      await expect(field(page, 'Length')).toHaveValue('90.00');

      // One undo restores the first chamfer (lines of 93.65).
      await page.keyboard.press('Control+z');
      expect((await documentInfo(bridge)).entityCount).toBe(3);
      await page.mouse.click(origin.x - 50, origin.y);
      await expect(field(page, 'Length')).toHaveValue('93.65');
    } finally {
      await bridge.stop();
    }
  });

  test('replaces a previous fillet arc at the same corner', async ({
    page,
  }) => {
    const bridge = new TestBridge();
    await bridge.start();
    try {
      await openAppWithAgent(page, bridge);
      const box = await page.locator('canvas.scene').boundingBox();
      if (!box) throw new Error('canvas not visible');
      const origin = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
      await drawCorner(page, origin);

      // Fillet the corner with the default radius (6.35 mm).
      await selectRailTool(page, 'filletChamfer', 'fillet');
      await page.mouse.click(origin.x - 50, origin.y);
      await page.mouse.click(origin.x, origin.y - 50);
      expect((await documentInfo(bridge)).entityCount).toBe(3);

      // Chamfer the same two lines: the arc is replaced by the chamfer line.
      await selectRailTool(page, 'filletChamfer', 'chamfer');
      await page.mouse.click(origin.x - 50, origin.y);
      await page.mouse.click(origin.x, origin.y - 50);
      expect((await documentInfo(bridge)).entityCount).toBe(3);
      const result = (await bridge.send('query.listEntities', {})) as {
        entities: Array<{ type: string }>;
      };
      expect(
        result.entities.filter((entity) => entity.type === 'arc'),
      ).toHaveLength(0);
      expect(
        result.entities.filter((entity) => entity.type === 'line'),
      ).toHaveLength(3);
    } finally {
      await bridge.stop();
    }
  });
});

test.describe('chamfer noTrim (Graphite Ctrl/Option = No trim)', () => {
  test('keeps both lines at full length and adds only the chamfer line', async ({
    page,
  }) => {
    const bridge = new TestBridge();
    await bridge.start();
    try {
      await openAppWithAgent(page, bridge);
      const box = await page.locator('canvas.scene').boundingBox();
      if (!box) throw new Error('canvas not visible');
      const origin = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
      await drawCorner(page, origin);

      await selectRailTool(page, 'filletChamfer', 'chamfer');
      await field(page, 'Distance').fill('10');
      await page.keyboard.press('Enter');
      await page.mouse.click(origin.x - 50, origin.y);
      // Ctrl held at the second pick: the lines are not trimmed.
      await page.keyboard.down('Control');
      await page.mouse.click(origin.x, origin.y - 50);
      await page.keyboard.up('Control');
      expect((await documentInfo(bridge)).entityCount).toBe(3);

      const result = (await bridge.send('query.listEntities', {})) as {
        entities: Array<{
          type: string;
          start?: { x: number; y: number };
          end?: { x: number; y: number };
        }>;
      };
      const lengths = result.entities
        .filter((entity) => entity.type === 'line')
        .map((line) =>
          Math.hypot(line.end!.x - line.start!.x, line.end!.y - line.start!.y),
        )
        .sort((a, b) => a - b);
      // Two full-length lines plus the short chamfer line.
      expect(lengths).toHaveLength(3);
      expect(lengths[2]).toBeCloseTo(100);
      expect(lengths[1]).toBeCloseTo(100);
      expect(lengths[0]).toBeCloseTo(Math.hypot(10, 10));

      // One undo removes the chamfer line; the lines were never modified.
      await page.keyboard.press('Control+z');
      expect((await documentInfo(bridge)).entityCount).toBe(2);
    } finally {
      await bridge.stop();
    }
  });
});

test.describe('chamfer Shift=Corner (Graphite one-click workflow)', () => {
  test('one Shift+click inside the corner chamfers both lines', async ({
    page,
  }) => {
    const bridge = new TestBridge();
    await bridge.start();
    try {
      await openAppWithAgent(page, bridge);
      const box = await page.locator('canvas.scene').boundingBox();
      if (!box) throw new Error('canvas not visible');
      const origin = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
      await drawCorner(page, origin);

      await selectRailTool(page, 'filletChamfer', 'chamfer');
      await field(page, 'Distance').fill('10');
      await page.keyboard.press('Enter');
      // Shift+click just inside the corner where the endpoints meet.
      await page.keyboard.down('Shift');
      await page.mouse.click(origin.x - 5, origin.y - 5);
      await page.keyboard.up('Shift');
      expect((await documentInfo(bridge)).entityCount).toBe(3);

      const result = (await bridge.send('query.listEntities', {})) as {
        entities: Array<{
          type: string;
          start?: { x: number; y: number };
          end?: { x: number; y: number };
        }>;
      };
      const lengths = result.entities
        .filter((entity) => entity.type === 'line')
        .map((line) =>
          Math.hypot(line.end!.x - line.start!.x, line.end!.y - line.start!.y),
        )
        .sort((a, b) => a - b);
      // Two lines trimmed to 90 plus the chamfer line of length sqrt(200).
      expect(lengths).toHaveLength(3);
      expect(lengths[2]).toBeCloseTo(90);
      expect(lengths[1]).toBeCloseTo(90);
      expect(lengths[0]).toBeCloseTo(Math.hypot(10, 10));

      // Shift+click away from any corner changes nothing and reports it.
      await page.keyboard.down('Shift');
      await page.mouse.click(origin.x - 80, origin.y - 80);
      await page.keyboard.up('Shift');
      expect((await documentInfo(bridge)).entityCount).toBe(3);
      await expect(page.locator('.status-message')).toContainText('Chamfer');

      // One undo restores both lines and removes the chamfer line.
      await page.keyboard.press('Control+z');
      expect((await documentInfo(bridge)).entityCount).toBe(2);
    } finally {
      await bridge.stop();
    }
  });
});
