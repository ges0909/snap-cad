import { expect, test, type Page } from '@playwright/test';
import {
  TestBridge,
  documentInfo,
  openApp,
  openAppWithAgent,
  overlayColorCount,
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

test.describe('2-entity fillet', () => {
  test('rounds a corner in one undo step', async ({ page }) => {
    const bridge = new TestBridge();
    await bridge.start();
    try {
      await openAppWithAgent(page, bridge);
      const box = await page.locator('canvas.scene').boundingBox();
      if (!box) throw new Error('canvas not visible');
      const origin = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
      await drawCorner(page, origin);
      expect((await documentInfo(bridge)).entityCount).toBe(2);

      await selectRailTool(page, 'filletChamfer', 'fillet');
      // Graphite default radius: 0.25 inch = 6.35 mm.
      await expect(field(page, 'Radius')).toHaveValue('6.35');
      // Unit suffixes convert into the document units (1 cm = 10 mm).
      await field(page, 'Radius').fill('1cm');
      await page.keyboard.press('Enter');
      await expect(field(page, 'Radius')).toHaveValue('10.00');

      // First line, then second line; the picks choose the corner side.
      await page.mouse.click(origin.x - 50, origin.y);
      await page.mouse.click(origin.x, origin.y - 50);
      expect((await documentInfo(bridge)).entityCount).toBe(3);

      // World origin sits at the canvas center, y up: the corner is (0,0),
      // the tangent points (-10,0) and (0,10), the center (-10,10).
      const result = (await bridge.send('query.listEntities', {})) as {
        entities: Array<{
          type: string;
          start?: { x: number; y: number };
          end?: { x: number; y: number };
          center?: { x: number; y: number };
          radius?: number;
          startAngle?: number;
          endAngle?: number;
        }>;
      };
      const arc = result.entities.find((entity) => entity.type === 'arc');
      expect(arc).toBeDefined();
      expect(arc!.radius).toBeCloseTo(10);
      expect(arc!.center!.x).toBeCloseTo(-10);
      expect(arc!.center!.y).toBeCloseTo(10);
      // The arc endpoints coincide with the trimmed line endpoints.
      const arcPoint = (angle: number) => ({
        x: arc!.center!.x + Math.cos(angle) * arc!.radius!,
        y: arc!.center!.y + Math.sin(angle) * arc!.radius!,
      });
      const lineEndpoints = result.entities
        .filter((entity) => entity.type === 'line')
        .flatMap((entity) => [entity.start!, entity.end!]);
      for (const point of [
        arcPoint(arc!.startAngle!),
        arcPoint(arc!.endAngle!),
      ]) {
        expect(
          lineEndpoints.some(
            (endpoint) =>
              Math.hypot(endpoint.x - point.x, endpoint.y - point.y) < 1e-6,
          ),
        ).toBe(true);
      }

      // Both lines are trimmed to 90.
      await page.keyboard.press('v');
      await page.mouse.click(origin.x - 50, origin.y);
      await expect(field(page, 'Length')).toHaveValue('90.00');
      await page.mouse.click(origin.x, origin.y - 50);
      await expect(field(page, 'Length')).toHaveValue('90.00');

      // One undo restores both lines and removes the arc.
      await page.keyboard.press('Control+z');
      expect((await documentInfo(bridge)).entityCount).toBe(2);
      await page.mouse.click(origin.x - 50, origin.y);
      await expect(field(page, 'Length')).toHaveValue('100.00');
    } finally {
      await bridge.stop();
    }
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

    await selectRailTool(page, 'filletChamfer', 'fillet');
    await page.mouse.click(origin.x - 50, origin.y);
    await page.mouse.click(origin.x - 50, origin.y - 50);
    await expect(page.locator('.status-message')).toHaveText(
      'Fillet needs two non-parallel lines that cross.',
    );

    // Nothing was trimmed or added: both lines still measure 100.
    await page.keyboard.press('v');
    await page.mouse.click(origin.x - 50, origin.y);
    await expect(field(page, 'Length')).toHaveValue('100.00');
    await page.mouse.click(origin.x - 50, origin.y - 50);
    await expect(field(page, 'Length')).toHaveValue('100.00');
  });

  test('rejects a non-positive radius without changing the document', async ({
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

      await selectRailTool(page, 'filletChamfer', 'fillet');
      await field(page, 'Radius').fill('0');
      await page.keyboard.press('Enter');
      await expect(page.locator('.status-message')).toHaveText(
        'Fillet radius must be greater than zero.',
      );

      // The invalid draft blocks the picks; the document stays untouched.
      await page.mouse.click(origin.x - 50, origin.y);
      await page.mouse.click(origin.x, origin.y - 50);
      expect((await documentInfo(bridge)).entityCount).toBe(2);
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

      // Chamfer the corner with the default distance (6.35 mm).
      await selectRailTool(page, 'filletChamfer', 'chamfer');
      await page.mouse.click(origin.x - 50, origin.y);
      await page.mouse.click(origin.x, origin.y - 50);
      expect((await documentInfo(bridge)).entityCount).toBe(3);

      // Fillet the same two lines: the chamfer line is replaced by the arc.
      await selectRailTool(page, 'filletChamfer', 'fillet');
      await page.mouse.click(origin.x - 50, origin.y);
      await page.mouse.click(origin.x, origin.y - 50);
      expect((await documentInfo(bridge)).entityCount).toBe(3);
      const result = (await bridge.send('query.listEntities', {})) as {
        entities: Array<{ type: string }>;
      };
      expect(
        result.entities.filter((entity) => entity.type === 'arc'),
      ).toHaveLength(1);
      expect(
        result.entities.filter((entity) => entity.type === 'line'),
      ).toHaveLength(2);

      // One undo restores the chamfered state.
      await page.keyboard.press('Control+z');
      expect((await documentInfo(bridge)).entityCount).toBe(3);
      const undone = (await bridge.send('query.listEntities', {})) as {
        entities: Array<{ type: string }>;
      };
      expect(
        undone.entities.filter((entity) => entity.type === 'line'),
      ).toHaveLength(3);
      expect(
        undone.entities.filter((entity) => entity.type === 'arc'),
      ).toHaveLength(0);
    } finally {
      await bridge.stop();
    }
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

      // Control: after the session ends the same clicks fillet the corner.
      await bridge.send('agent.endSession');
      await selectRailTool(page, 'filletChamfer', 'fillet');
      await page.mouse.click(center.x + 50, center.y);
      await page.mouse.click(center.x + 100, center.y - 50);
      expect((await documentInfo(bridge)).entityCount).toBe(3);
    } finally {
      await bridge.stop();
    }
  });
  test('rounds a polyline corner inside the chain', async ({ page }) => {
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
      expect((await documentInfo(bridge)).entityCount).toBe(1);

      await selectRailTool(page, 'filletChamfer', 'fillet');
      // The two segments adjacent to their shared corner at the origin.
      await page.mouse.click(origin.x - 20, origin.y);
      await page.mouse.click(origin.x, origin.y - 20);
      // The chain splits at the tangent points: two open chains plus the arc.
      expect((await documentInfo(bridge)).entityCount).toBe(3);

      const result = (await bridge.send('query.listEntities', {})) as {
        entities: Array<{
          type: string;
          vertices?: Array<{ x: number; y: number }>;
          center?: { x: number; y: number };
          radius?: number;
        }>;
      };
      const chains = result.entities.filter(
        (entity) => entity.type === 'polyline',
      );
      const arc = result.entities.find((entity) => entity.type === 'arc');
      expect(chains).toHaveLength(2);
      expect(arc).toBeDefined();
      // The corner (0,0) became the tangent points (-6.35,0), (0,6.35); no
      // straight chord may remain across the rounded corner.
      const left = chains.find((chain) => chain.vertices![0]!.x < -50)!;
      const right = chains.find((chain) => chain !== left)!;
      expect(left.vertices).toHaveLength(2);
      expect(left.vertices![1]!.x).toBeCloseTo(-6.35);
      expect(left.vertices![1]!.y).toBeCloseTo(0);
      expect(right.vertices).toHaveLength(2);
      expect(right.vertices![0]!.x).toBeCloseTo(0);
      expect(right.vertices![0]!.y).toBeCloseTo(6.35);
      expect(right.vertices![1]!.x).toBeCloseTo(0);
      expect(right.vertices![1]!.y).toBeCloseTo(100);
      // The arc bridges the gap with the default radius 6.35.
      expect(arc!.radius).toBeCloseTo(6.35);
      expect(arc!.center!.x).toBeCloseTo(-6.35);
      expect(arc!.center!.y).toBeCloseTo(6.35);

      // One undo restores the original chain and removes the arc.
      await page.keyboard.press('Control+z');
      expect((await documentInfo(bridge)).entityCount).toBe(1);
      const undone = (await bridge.send('query.listEntities', {})) as {
        entities: Array<{ vertices?: unknown[] }>;
      };
      expect(undone.entities[0]!.vertices).toHaveLength(3);
    } finally {
      await bridge.stop();
    }
  });

  test('rejects a radius reaching past the neighbouring vertex', async ({
    page,
  }) => {
    const bridge = new TestBridge();
    await bridge.start();
    try {
      await openAppWithAgent(page, bridge);
      const box = await page.locator('canvas.scene').boundingBox();
      if (!box) throw new Error('canvas not visible');
      const origin = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
      // Open polyline over world (-100,0), (0,0), (0,50).
      await page.keyboard.press('p');
      await page.mouse.click(origin.x - 100, origin.y);
      await page.mouse.click(origin.x, origin.y);
      await page.mouse.dblclick(origin.x, origin.y - 50);

      await selectRailTool(page, 'filletChamfer', 'fillet');
      // Radius 60 exceeds the 50 mm second segment (d = r at 90°).
      await field(page, 'Radius').fill('60');
      await page.keyboard.press('Enter');
      await page.mouse.click(origin.x - 20, origin.y);
      await page.mouse.click(origin.x, origin.y - 20);
      await expect(page.locator('.status-message')).toHaveText(
        'Fillet radius too large for this corner.',
      );

      // Nothing changed: one polyline with its three vertices.
      expect((await documentInfo(bridge)).entityCount).toBe(1);
      const result = (await bridge.send('query.listEntities', {})) as {
        entities: Array<{ vertices?: unknown[] }>;
      };
      expect(result.entities[0]!.vertices).toHaveLength(3);
    } finally {
      await bridge.stop();
    }
  });
  test('rounds a rectangle corner Graphite-style', async ({ page }) => {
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

      await selectRailTool(page, 'filletChamfer', 'fillet');
      await field(page, 'Radius').fill('10');
      await page.keyboard.press('Enter');
      // Bottom edge near the bottom-right corner, then the right edge.
      await page.mouse.click(origin.x + 80, origin.y + 50);
      await page.mouse.click(origin.x + 100, origin.y + 30);
      // The rectangle dissolves into four edge lines plus the arc.
      expect((await documentInfo(bridge)).entityCount).toBe(5);
      const result = (await bridge.send('query.listEntities', {})) as {
        entities: Array<{
          type: string;
          center?: { x: number; y: number };
          radius?: number;
        }>;
      };
      expect(
        result.entities.filter((entity) => entity.type === 'line'),
      ).toHaveLength(4);
      const arc = result.entities.find((entity) => entity.type === 'arc');
      expect(arc).toBeDefined();
      expect(arc!.radius).toBeCloseTo(10);
      // d = 10 at 90°: tangent points (90,-50), (100,-40), center (90,-40).
      expect(arc!.center!.x).toBeCloseTo(90);
      expect(arc!.center!.y).toBeCloseTo(-40);

      // One undo restores the rectangle.
      await page.keyboard.press('Control+z');
      expect((await documentInfo(bridge)).entityCount).toBe(1);
      const undone = (await bridge.send('query.listEntities', {})) as {
        entities: Array<{ type: string }>;
      };
      expect(undone.entities[0]!.type).toBe('rectangle');
    } finally {
      await bridge.stop();
    }
  });

  test('refillets a chamfered rectangle corner with clicks near the corner', async ({
    page,
  }) => {
    const bridge = new TestBridge();
    await bridge.start();
    try {
      await openAppWithAgent(page, bridge);
      const box = await page.locator('canvas.scene').boundingBox();
      if (!box) throw new Error('canvas not visible');
      const origin = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
      await page.keyboard.press('r');
      await page.mouse.click(origin.x - 100, origin.y + 50);
      await page.mouse.click(origin.x + 100, origin.y - 50);
      await page.keyboard.press('Escape');

      // Chamfer the bottom-right corner (default distance 6.35).
      await selectRailTool(page, 'filletChamfer', 'chamfer');
      await page.mouse.click(origin.x + 80, origin.y + 50);
      await page.mouse.click(origin.x + 100, origin.y + 30);
      expect((await documentInfo(bridge)).entityCount).toBe(5);

      // Fillet with clicks NEAR the treated corner: the chamfer line lies on
      // top there and must yield to the edges under it.
      await selectRailTool(page, 'filletChamfer', 'fillet');
      await page.mouse.click(origin.x + 90, origin.y + 50);
      await page.mouse.click(origin.x + 100, origin.y + 40);
      expect((await documentInfo(bridge)).entityCount).toBe(5);
      const result = (await bridge.send('query.listEntities', {})) as {
        entities: Array<{ type: string }>;
      };
      expect(
        result.entities.filter((entity) => entity.type === 'line'),
      ).toHaveLength(4);
      expect(
        result.entities.filter((entity) => entity.type === 'arc'),
      ).toHaveLength(1);
    } finally {
      await bridge.stop();
    }
  });

  test('rechamfers a filleted rectangle corner with clicks near the corner', async ({
    page,
  }) => {
    const bridge = new TestBridge();
    await bridge.start();
    try {
      await openAppWithAgent(page, bridge);
      const box = await page.locator('canvas.scene').boundingBox();
      if (!box) throw new Error('canvas not visible');
      const origin = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
      await page.keyboard.press('r');
      await page.mouse.click(origin.x - 100, origin.y + 50);
      await page.mouse.click(origin.x + 100, origin.y - 50);
      await page.keyboard.press('Escape');

      // Fillet the bottom-right corner (default radius 6.35).
      await selectRailTool(page, 'filletChamfer', 'fillet');
      await page.mouse.click(origin.x + 80, origin.y + 50);
      await page.mouse.click(origin.x + 100, origin.y + 30);
      expect((await documentInfo(bridge)).entityCount).toBe(5);

      // Chamfer with clicks NEAR the treated corner: the arc must not block.
      await selectRailTool(page, 'filletChamfer', 'chamfer');
      await page.mouse.click(origin.x + 90, origin.y + 50);
      await page.mouse.click(origin.x + 100, origin.y + 40);
      expect((await documentInfo(bridge)).entityCount).toBe(5);
      const result = (await bridge.send('query.listEntities', {})) as {
        entities: Array<{ type: string }>;
      };
      expect(
        result.entities.filter((entity) => entity.type === 'line'),
      ).toHaveLength(5);
      expect(
        result.entities.filter((entity) => entity.type === 'arc'),
      ).toHaveLength(0);
    } finally {
      await bridge.stop();
    }
  });
  test('shows strong pick feedback with a marker at the first pick', async ({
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
    await selectRailTool(page, 'filletChamfer', 'fillet');

    const onFirst = { x: origin.x - 150, y: origin.y };
    const onSecond = { x: origin.x, y: origin.y - 150 };
    const empty = { x: origin.x - 150, y: origin.y - 150 };

    // Hovering an edge highlights it; empty space draws nothing.
    await page.mouse.move(empty.x, empty.y);
    expect(await overlayInk(page, onFirst)).toBe(false);
    await page.mouse.move(onFirst.x, onFirst.y);
    await expect.poll(() => overlayInk(page, onFirst)).toBe(true);
    expect(await overlayInk(page, onSecond)).toBe(false);

    // First click: the pick stays marked (highlight plus marker dot) when the
    // cursor moves away.
    await page.mouse.click(onFirst.x, onFirst.y);
    await expect.poll(() => overlayInk(page, onFirst)).toBe(true);
    await page.mouse.move(empty.x, empty.y);
    await expect.poll(() => overlayInk(page, onFirst)).toBe(true);
    expect(await overlayInk(page, onSecond)).toBe(false);

    // Hovering the second edge highlights it as well.
    await page.mouse.move(onSecond.x, onSecond.y);
    await expect.poll(() => overlayInk(page, onSecond)).toBe(true);
  });
  test('draws a marker dot with a contrasting ring at the first pick', async ({
    page,
  }) => {
    const origin = await openApp(page);
    await page.keyboard.press('l');
    await page.mouse.click(origin.x - 200, origin.y);
    await page.mouse.click(origin.x, origin.y);
    await page.mouse.click(origin.x, origin.y);
    await page.mouse.click(origin.x, origin.y - 200);
    await page.keyboard.press('Escape');
    await selectRailTool(page, 'filletChamfer', 'fillet');

    const onFirst = { x: origin.x - 150, y: origin.y };
    const empty = { x: origin.x - 150, y: origin.y - 150 };
    await page.mouse.click(onFirst.x, onFirst.y);
    await page.mouse.move(empty.x, empty.y);
    await expect.poll(() => overlayInk(page, onFirst)).toBe(true);

    // The marker ring uses the theme's accent-contrast color, which no other
    // overlay ink uses; counting those pixels isolates the dot from the
    // highlight line it sits on.
    const ring = await page.evaluate(() =>
      getComputedStyle(document.documentElement)
        .getPropertyValue('--sl-accent-contrast')
        .trim(),
    );
    expect(ring).toMatch(/^#[0-9a-f]{6}$/i);
    await expect
      .poll(() => overlayColorCount(page, onFirst, ring))
      .toBeGreaterThan(10);
    // Control: away from the dot no pixel matches the ring color.
    expect(
      await overlayColorCount(page, { x: onFirst.x, y: onFirst.y - 30 }, ring),
    ).toBe(0);
  });
});

test.describe('fillet noTrim (Graphite Ctrl/Option = No trim)', () => {
  test('keeps both lines at full length and adds only the arc', async ({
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

      await selectRailTool(page, 'filletChamfer', 'fillet');
      await field(page, 'Radius').fill('10');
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
      const lines = result.entities.filter((entity) => entity.type === 'line');
      expect(lines).toHaveLength(2);
      for (const line of lines) {
        expect(
          Math.hypot(line.end!.x - line.start!.x, line.end!.y - line.start!.y),
        ).toBeCloseTo(100);
      }
      expect(result.entities.some((entity) => entity.type === 'arc')).toBe(
        true,
      );

      // One undo removes the arc; the lines were never modified.
      await page.keyboard.press('Control+z');
      expect((await documentInfo(bridge)).entityCount).toBe(2);
    } finally {
      await bridge.stop();
    }
  });
});

test.describe('fillet Shift=Corner (Graphite one-click workflow)', () => {
  test('one Shift+click inside the corner fillets both lines', async ({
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

      await selectRailTool(page, 'filletChamfer', 'fillet');
      await field(page, 'Radius').fill('10');
      await page.keyboard.press('Enter');
      // Shift+click just inside the corner where the endpoints meet.
      await page.keyboard.down('Shift');
      await page.mouse.click(origin.x - 5, origin.y - 5);
      await page.keyboard.up('Shift');
      expect((await documentInfo(bridge)).entityCount).toBe(3);

      const result = (await bridge.send('query.listEntities', {})) as {
        entities: Array<{
          type: string;
          radius?: number;
          start?: { x: number; y: number };
          end?: { x: number; y: number };
        }>;
      };
      const lines = result.entities.filter((entity) => entity.type === 'line');
      expect(lines).toHaveLength(2);
      for (const line of lines) {
        expect(
          Math.hypot(line.end!.x - line.start!.x, line.end!.y - line.start!.y),
        ).toBeCloseTo(90);
      }
      const arc = result.entities.find((entity) => entity.type === 'arc');
      expect(arc?.radius).toBeCloseTo(10);

      // Shift+click away from any corner changes nothing and reports it.
      await page.keyboard.down('Shift');
      await page.mouse.click(origin.x - 80, origin.y - 80);
      await page.keyboard.up('Shift');
      expect((await documentInfo(bridge)).entityCount).toBe(3);
      await expect(page.locator('.status-message')).toContainText('Fillet');

      // One undo restores both lines and removes the arc.
      await page.keyboard.press('Control+z');
      expect((await documentInfo(bridge)).entityCount).toBe(2);
    } finally {
      await bridge.stop();
    }
  });
});
