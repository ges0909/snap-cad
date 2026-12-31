import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import type {
  ArcEntityData,
  PolylineEntityData,
  ScattoCadDocument,
} from '../../src/core/storage/DocumentSchema';
import { openApp, type Point } from './helpers';

test.beforeEach(async ({ page }) => {
  // Without the File System Access API, saving falls back to a download.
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

async function ctrlClick(page: Page, at: Point): Promise<void> {
  await page.keyboard.down('Control');
  await page.mouse.click(at.x, at.y);
  await page.keyboard.up('Control');
}

const arcStart = (arc: ArcEntityData): Point => ({
  x: arc.center.x + arc.radius * Math.cos(arc.startAngle),
  y: arc.center.y + arc.radius * Math.sin(arc.startAngle),
});

const arcEnd = (arc: ArcEntityData): Point => ({
  x: arc.center.x + arc.radius * Math.cos(arc.endAngle),
  y: arc.center.y + arc.radius * Math.sin(arc.endAngle),
});

const near = (a: Point, b: Point): boolean =>
  Math.hypot(a.x - b.x, a.y - b.y) < 1e-6;

test('Ctrl+click continues a polyline chain with a tangent arc and the chain goes on from the arc end', async ({
  page,
}) => {
  const origin = await openApp(page);
  const a = { x: origin.x - 160, y: origin.y + 80 };
  const b = { x: origin.x - 60, y: origin.y + 80 };
  const c = { x: origin.x + 40, y: origin.y + 80 };
  const d = { x: origin.x + 40, y: origin.y - 40 };
  const e = { x: origin.x + 140, y: origin.y - 40 };

  await page.keyboard.press('p');
  await page.mouse.click(a.x, a.y);
  await page.mouse.click(b.x, b.y);
  await page.mouse.click(c.x, c.y);
  await ctrlClick(page, d);
  await page.mouse.click(e.x, e.y);
  await page.keyboard.press('v');

  const drawing = await savedDrawing(page);
  const polylines = drawing.entities.filter(
    (entity): entity is PolylineEntityData => entity.type === 'polyline',
  );
  const arcs = drawing.entities.filter(
    (entity): entity is ArcEntityData => entity.type === 'arc',
  );
  expect(polylines).toHaveLength(2);
  expect(arcs).toHaveLength(1);

  const [first, second] = polylines;
  const arc = arcs[0]!;
  // The arc starts at the first polyline's last vertex and ends where the
  // second polyline begins.
  const firstEnd = first!.vertices.at(-1)!;
  expect(near(arcStart(arc), firstEnd)).toBe(true);
  expect(near(arcEnd(arc), second!.vertices[0]!)).toBe(true);

  // Tangent continuity: the arc travel direction at its start equals the
  // direction of the first polyline's last segment.
  const segment = {
    x: firstEnd.x - first!.vertices.at(-2)!.x,
    y: firstEnd.y - first!.vertices.at(-2)!.y,
  };
  const segmentLength = Math.hypot(segment.x, segment.y);
  const radius = {
    x: Math.cos(arc.startAngle),
    y: Math.sin(arc.startAngle),
  };
  const travel = arc.counterClockwise
    ? { x: -radius.y, y: radius.x }
    : { x: radius.y, y: -radius.x };
  expect(travel.x * segmentLength).toBeCloseTo(segment.x, 5);
  expect(travel.y * segmentLength).toBeCloseTo(segment.y, 5);
});

test('Esc steps back over a tangent arc and resumes the previous polyline part', async ({
  page,
}) => {
  const origin = await openApp(page);
  const a = { x: origin.x - 160, y: origin.y + 80 };
  const b = { x: origin.x - 60, y: origin.y + 80 };
  const c = { x: origin.x + 40, y: origin.y + 80 };
  const d = { x: origin.x + 40, y: origin.y - 40 };
  const g = { x: origin.x + 140, y: origin.y + 160 };

  await page.keyboard.press('p');
  await page.mouse.click(a.x, a.y);
  await page.mouse.click(b.x, b.y);
  await page.mouse.click(c.x, c.y);
  await ctrlClick(page, d);
  await page.keyboard.press('Escape');

  // The arc is gone and the chain resumed at the first polyline.
  let drawing = await savedDrawing(page);
  expect(
    drawing.entities.filter((entity) => entity.type === 'arc'),
  ).toHaveLength(0);
  let polylines = drawing.entities.filter(
    (entity): entity is PolylineEntityData => entity.type === 'polyline',
  );
  expect(polylines).toHaveLength(1);
  expect(polylines[0]!.vertices).toHaveLength(3);

  // The next click extends the same polyline entity.
  await page.mouse.click(g.x, g.y);
  await page.keyboard.press('v');
  drawing = await savedDrawing(page);
  polylines = drawing.entities.filter(
    (entity): entity is PolylineEntityData => entity.type === 'polyline',
  );
  expect(polylines).toHaveLength(1);
  expect(polylines[0]!.vertices).toHaveLength(4);
});

test('Delete removes all chain parts including tangent arcs', async ({
  page,
}) => {
  const origin = await openApp(page);
  const a = { x: origin.x - 160, y: origin.y + 80 };
  const b = { x: origin.x - 60, y: origin.y + 80 };
  const d = { x: origin.x - 60, y: origin.y - 40 };
  const e = { x: origin.x + 40, y: origin.y - 40 };

  await page.keyboard.press('p');
  await page.mouse.click(a.x, a.y);
  await page.mouse.click(b.x, b.y);
  await ctrlClick(page, d);
  await page.mouse.click(e.x, e.y);
  await page.keyboard.press('Delete');
  await page.keyboard.press('v');

  const drawing = await savedDrawing(page);
  expect(drawing.entities).toHaveLength(0);
});

test('a degenerate Ctrl+click target is rejected and leaves the chain unchanged', async ({
  page,
}) => {
  const origin = await openApp(page);
  const a = { x: origin.x - 160, y: origin.y + 80 };
  const b = { x: origin.x - 60, y: origin.y + 80 };
  // Collinear with the segment: the tangent arc would have infinite radius.
  const collinear = { x: origin.x + 40, y: origin.y + 80 };
  const h = { x: origin.x + 40, y: origin.y + 160 };

  await page.keyboard.press('p');
  await page.mouse.click(a.x, a.y);
  await page.mouse.click(b.x, b.y);
  await ctrlClick(page, collinear);
  await expect(page.getByText(/No tangent arc/)).toBeVisible();

  // The chain is unchanged: a normal click extends the same polyline.
  await page.mouse.click(h.x, h.y);
  await page.keyboard.press('v');
  const drawing = await savedDrawing(page);
  expect(
    drawing.entities.filter((entity) => entity.type === 'arc'),
  ).toHaveLength(0);
  const polylines = drawing.entities.filter(
    (entity): entity is PolylineEntityData => entity.type === 'polyline',
  );
  expect(polylines).toHaveLength(1);
  expect(polylines[0]!.vertices).toHaveLength(3);
});
