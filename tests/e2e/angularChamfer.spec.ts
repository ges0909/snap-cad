import { expect, test, type Page } from '@playwright/test';
import {
  TestBridge,
  canvasCenter,
  openAppWithAgent,
  selectRailTool,
} from './helpers';

const field = (page: Page, name: string) =>
  page.locator('.statusbar').getByLabel(name, { exact: true });

interface LineEntity {
  id: string;
  layerId: string;
  type: 'line';
  start: { x: number; y: number };
  end: { x: number; y: number };
}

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

test('angular chamfer uses the second line and undoes as one step', async ({
  page,
}) => {
  const bridge = new TestBridge();
  await bridge.start();
  try {
    await openAppWithAgent(page, bridge);
    const origin = await canvasCenter(page);
    await drawCorner(page, origin);
    const listEntities = async () =>
      (await bridge.send('query.listEntities', {})) as {
        entities: LineEntity[];
      };
    const before = await listEntities();
    expect(before.entities).toHaveLength(2);

    await selectRailTool(page, 'filletChamfer', 'chamferAngular');
    await expect(field(page, 'Distance')).toHaveValue('6.35');
    await expect(field(page, 'Angle')).toHaveValue('45.00');
    await field(page, 'Distance').fill('1cm');
    await page.keyboard.press('Enter');
    await expect(field(page, 'Distance')).toHaveValue('10.00');
    await field(page, 'Angle').fill('60/2');
    await page.keyboard.press('Enter');
    await expect(field(page, 'Angle')).toHaveValue('30.00');

    // Horizontal line first, vertical line second. Distance and angle therefore
    // belong to the vertical line: B=(0,10), A=(-10*tan(30°),0).
    await page.mouse.click(origin.x - 50, origin.y);
    await page.mouse.click(origin.x, origin.y - 50);
    const after = await listEntities();
    expect(after.entities).toHaveLength(3);
    const first = after.entities.find(
      (entity) => entity.id === before.entities[0]!.id,
    );
    const second = after.entities.find(
      (entity) => entity.id === before.entities[1]!.id,
    );
    const beforeIds = new Set(before.entities.map((entity) => entity.id));
    const chamfer = after.entities.find((entity) => !beforeIds.has(entity.id));
    expect(first).toBeDefined();
    expect(second).toBeDefined();
    expect(chamfer).toBeDefined();
    expect(first!.start).toEqual({ x: -100, y: 0 });
    expect(first!.end.x).toBeCloseTo(-10 * Math.tan(Math.PI / 6));
    expect(first!.end.y).toBeCloseTo(0);
    expect(second!.start.x).toBeCloseTo(0);
    expect(second!.start.y).toBeCloseTo(10);
    expect(second!.end.x).toBeCloseTo(0);
    expect(second!.end.y).toBeCloseTo(100);
    expect(chamfer!.start.x).toBeCloseTo(first!.end.x);
    expect(chamfer!.start.y).toBeCloseTo(first!.end.y);
    expect(chamfer!.end.x).toBeCloseTo(second!.start.x);
    expect(chamfer!.end.y).toBeCloseTo(second!.start.y);
    expect(chamfer!.layerId).toBe(before.entities[0]!.layerId);

    const chamferVector = {
      x: chamfer!.start.x - chamfer!.end.x,
      y: chamfer!.start.y - chamfer!.end.y,
    };
    const secondVector = { x: -chamfer!.end.x, y: -chamfer!.end.y };
    const angle =
      (Math.acos(
        (chamferVector.x * secondVector.x + chamferVector.y * secondVector.y) /
          (Math.hypot(chamferVector.x, chamferVector.y) *
            Math.hypot(secondVector.x, secondVector.y)),
      ) *
        180) /
      Math.PI;
    expect(angle).toBeCloseTo(30);

    await page.keyboard.press('Control+z');
    expect((await listEntities()).entities).toEqual(before.entities);
  } finally {
    await bridge.stop();
  }
});

test('angular chamfer noTrim keeps both lines at full length', async ({
  page,
}) => {
  const bridge = new TestBridge();
  await bridge.start();
  try {
    await openAppWithAgent(page, bridge);
    const origin = await canvasCenter(page);
    await drawCorner(page, origin);
    const listEntities = async () =>
      (await bridge.send('query.listEntities', {})) as {
        entities: LineEntity[];
      };

    await selectRailTool(page, 'filletChamfer', 'chamferAngular');
    await field(page, 'Distance').fill('10');
    await page.keyboard.press('Enter');
    await page.mouse.click(origin.x - 50, origin.y);
    // Ctrl held at the second pick: the lines are not trimmed.
    await page.keyboard.down('Control');
    await page.mouse.click(origin.x, origin.y - 50);
    await page.keyboard.up('Control');

    const after = await listEntities();
    expect(after.entities).toHaveLength(3);
    const lengths = after.entities
      .map((line) =>
        Math.hypot(line.end.x - line.start.x, line.end.y - line.start.y),
      )
      .sort((a, b) => a - b);
    expect(lengths[2]).toBeCloseTo(100);
    expect(lengths[1]).toBeCloseTo(100);
    expect(lengths[0]).toBeCloseTo(Math.hypot(10, 10));

    await page.keyboard.press('Control+z');
    expect((await listEntities()).entities).toHaveLength(2);
  } finally {
    await bridge.stop();
  }
});
