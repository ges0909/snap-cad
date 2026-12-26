import { describe, expect, it } from 'vitest';
import type {
  ArcEntityData,
  GeometryEntityData,
  LineEntityData,
  PolylineEntityData,
  SnapCadDocument,
} from '../storage/DocumentSchema';
import { resolveAnchor } from '../entities/dimensions';
import { applyDivide, planDivide } from './divide';

const ids = () => {
  let next = 0;
  return () => `div-${++next}`;
};

const line = (
  id: string,
  start: { x: number; y: number },
  end: { x: number; y: number },
  extra: Partial<LineEntityData> = {},
): LineEntityData => ({
  id,
  layerId: 'layer-0',
  type: 'line',
  start,
  end,
  ...extra,
});

const openPolyline = (
  id: string,
  vertices: { x: number; y: number }[],
  extra: Partial<PolylineEntityData> = {},
): PolylineEntityData => ({
  id,
  layerId: 'layer-0',
  type: 'polyline',
  vertices,
  closed: false,
  ...extra,
});

const arc = (
  id: string,
  startAngle: number,
  endAngle: number,
  counterClockwise: boolean,
  extra: Partial<ArcEntityData> = {},
): ArcEntityData => ({
  id,
  layerId: 'layer-0',
  type: 'arc',
  center: { x: 0, y: 0 },
  radius: 10,
  startAngle,
  endAngle,
  counterClockwise,
  ...extra,
});

const document = (
  entities: GeometryEntityData[],
  extra: Partial<SnapCadDocument> = {},
): SnapCadDocument => ({
  format: 'snapcad',
  version: 1,
  units: 'mm',
  precision: 2,
  activeLayerId: 'layer-0',
  layers: [
    {
      id: 'layer-0',
      name: 'Geometry',
      visible: true,
      locked: false,
      color: '#ffffff',
      lineWidth: 0.25,
      lineStyle: 'solid',
    },
  ],
  entities,
  dimensions: [],
  ...extra,
});

const norm = (value: number) => {
  const TAU = Math.PI * 2;
  return ((value % TAU) + TAU) % TAU;
};

const arcSweep = (entity: ArcEntityData) =>
  entity.counterClockwise === false
    ? norm(entity.startAngle - entity.endAngle)
    : norm(entity.endAngle - entity.startAngle);

describe('planDivide', () => {
  it('divides a line into N=2 equal parts with fresh ids', () => {
    const target = line('l', { x: 0, y: 0 }, { x: 10, y: 0 });
    const plan = planDivide([target], 2, ids());
    expect(plan.ok).toBe(true);
    if (!plan.ok) return;
    expect(plan.parts).toHaveLength(1);
    const fragments = plan.parts[0]!.fragments as LineEntityData[];
    expect(fragments).toHaveLength(2);
    expect(fragments[0]).toMatchObject({
      type: 'line',
      start: { x: 0, y: 0 },
      end: { x: 5, y: 0 },
    });
    expect(fragments[1]).toMatchObject({
      type: 'line',
      start: { x: 5, y: 0 },
      end: { x: 10, y: 0 },
    });
    expect(fragments.map((fragment) => fragment.id)).toEqual([
      'div-1',
      'div-2',
    ]);
    expect(fragments.some((fragment) => fragment.id === 'l')).toBe(false);
  });

  it('divides a line into N>2 equal parts', () => {
    const target = line('l', { x: 0, y: 0 }, { x: 0, y: 9 });
    const plan = planDivide([target], 4, ids());
    expect(plan.ok).toBe(true);
    if (!plan.ok) return;
    const fragments = plan.parts[0]!.fragments as LineEntityData[];
    expect(fragments).toHaveLength(4);
    const lengths = fragments.map((fragment) =>
      Math.hypot(
        fragment.end.x - fragment.start.x,
        fragment.end.y - fragment.start.y,
      ),
    );
    for (const length of lengths) expect(length).toBeCloseTo(2.25, 9);
    expect(fragments[0]!.start).toEqual({ x: 0, y: 0 });
    expect(fragments[3]!.end).toEqual({ x: 0, y: 9 });
  });

  it('divides an open polyline by total arc length, keeping existing vertices', () => {
    // Segments of unequal length: 3 + 4 = 7 total.
    const target = openPolyline('p', [
      { x: 0, y: 0 },
      { x: 3, y: 0 },
      { x: 3, y: 4 },
    ]);
    const plan = planDivide([target], 2, ids());
    expect(plan.ok).toBe(true);
    if (!plan.ok) return;
    const fragments = plan.parts[0]!.fragments as PolylineEntityData[];
    expect(fragments).toHaveLength(2);
    // Division at arc length 3.5 lies inside the second segment.
    expect(fragments[0]!.vertices).toEqual([
      { x: 0, y: 0 },
      { x: 3, y: 0 },
      { x: 3, y: 0.5 },
    ]);
    expect(fragments[1]!.vertices).toEqual([
      { x: 3, y: 0.5 },
      { x: 3, y: 4 },
    ]);
    expect(fragments.every((fragment) => fragment.closed === false)).toBe(true);
  });

  it('snaps a division point onto an existing vertex', () => {
    const target = openPolyline('p', [
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 10, y: 10 },
    ]);
    const plan = planDivide([target], 2, ids());
    expect(plan.ok).toBe(true);
    if (!plan.ok) return;
    const fragments = plan.parts[0]!.fragments as PolylineEntityData[];
    expect(fragments[0]!.vertices).toEqual([
      { x: 0, y: 0 },
      { x: 10, y: 0 },
    ]);
    expect(fragments[1]!.vertices).toEqual([
      { x: 10, y: 0 },
      { x: 10, y: 10 },
    ]);
  });

  it('divides a counter-clockwise arc into equal sweeps', () => {
    const target = arc('a', 0, Math.PI / 2, true);
    const plan = planDivide([target], 2, ids());
    expect(plan.ok).toBe(true);
    if (!plan.ok) return;
    const fragments = plan.parts[0]!.fragments as ArcEntityData[];
    expect(fragments).toHaveLength(2);
    expect(fragments[0]!.startAngle).toBeCloseTo(0, 9);
    expect(fragments[0]!.endAngle).toBeCloseTo(Math.PI / 4, 9);
    expect(fragments[1]!.startAngle).toBeCloseTo(Math.PI / 4, 9);
    expect(fragments[1]!.endAngle).toBeCloseTo(Math.PI / 2, 9);
    for (const fragment of fragments) {
      expect(arcSweep(fragment)).toBeCloseTo(Math.PI / 4, 9);
      expect(fragment.counterClockwise).toBe(true);
      expect(fragment.center).toEqual({ x: 0, y: 0 });
      expect(fragment.radius).toBe(10);
    }
  });

  it('divides a clockwise arc into equal sweeps, keeping the direction', () => {
    const target = arc('a', Math.PI / 2, 0, false);
    const plan = planDivide([target], 2, ids());
    expect(plan.ok).toBe(true);
    if (!plan.ok) return;
    const fragments = plan.parts[0]!.fragments as ArcEntityData[];
    expect(fragments).toHaveLength(2);
    expect(fragments[0]!.startAngle).toBeCloseTo(Math.PI / 2, 9);
    expect(fragments[0]!.endAngle).toBeCloseTo(Math.PI / 4, 9);
    expect(fragments[1]!.startAngle).toBeCloseTo(Math.PI / 4, 9);
    expect(fragments[1]!.endAngle).toBeCloseTo(0, 9);
    for (const fragment of fragments) {
      expect(arcSweep(fragment)).toBeCloseTo(Math.PI / 4, 9);
      expect(fragment.counterClockwise).toBe(false);
    }
  });

  it('divides every entity of a multi-selection', () => {
    const targets = [
      line('l', { x: 0, y: 0 }, { x: 6, y: 0 }),
      arc('a', 0, Math.PI, true),
    ];
    const plan = planDivide(targets, 3, ids());
    expect(plan.ok).toBe(true);
    if (!plan.ok) return;
    expect(plan.parts).toHaveLength(2);
    expect(plan.parts[0]!.fragments).toHaveLength(3);
    expect(plan.parts[1]!.fragments).toHaveLength(3);
    const fragmentIds = plan.parts.flatMap((part) =>
      part.fragments.map((fragment) => fragment.id),
    );
    expect(new Set(fragmentIds).size).toBe(6);
    expect(fragmentIds).not.toContain('l');
    expect(fragmentIds).not.toContain('a');
  });

  it('rejects invalid part counts', () => {
    const target = line('l', { x: 0, y: 0 }, { x: 10, y: 0 });
    for (const count of [1, 0, -2, 2.5, Number.NaN]) {
      expect(planDivide([target], count, ids())).toEqual({
        ok: false,
        reason: 'invalidCount',
      });
    }
  });

  it('rejects closed polylines, smart walls and unsupported types', () => {
    const closed = openPolyline(
      'c',
      [
        { x: 0, y: 0 },
        { x: 10, y: 0 },
        { x: 10, y: 10 },
      ],
      { closed: true },
    );
    expect(planDivide([closed], 2, ids())).toEqual({
      ok: false,
      reason: 'closedPolyline',
    });
    const wall = openPolyline(
      'w',
      [
        { x: 0, y: 0 },
        { x: 10, y: 0 },
        { x: 10, y: 10 },
        { x: 0, y: 10 },
      ],
      { closed: true, wallThickness: 2 },
    );
    expect(planDivide([wall], 2, ids())).toEqual({
      ok: false,
      reason: 'smartWall',
    });
    const rectangle: GeometryEntityData = {
      id: 'r',
      layerId: 'layer-0',
      type: 'rectangle',
      origin: { x: 0, y: 0 },
      width: 10,
      height: 5,
    };
    const circle: GeometryEntityData = {
      id: 'ci',
      layerId: 'layer-0',
      type: 'circle',
      center: { x: 0, y: 0 },
      radius: 5,
    };
    const ellipse: GeometryEntityData = {
      id: 'e',
      layerId: 'layer-0',
      type: 'ellipse',
      center: { x: 0, y: 0 },
      radiusX: 5,
      radiusY: 3,
    };
    for (const target of [rectangle, circle, ellipse]) {
      expect(planDivide([target], 2, ids())).toEqual({
        ok: false,
        reason: 'unsupported',
      });
    }
  });

  it('rejects degenerate geometry', () => {
    const zeroLine = line('l', { x: 1, y: 1 }, { x: 1, y: 1 });
    expect(planDivide([zeroLine], 2, ids())).toEqual({
      ok: false,
      reason: 'degenerate',
    });
    const zeroArc = arc('a', 0, Math.PI, true, { radius: 0 });
    expect(planDivide([zeroArc], 2, ids())).toEqual({
      ok: false,
      reason: 'degenerate',
    });
    const zeroPolyline = openPolyline('p', [
      { x: 2, y: 2 },
      { x: 2, y: 2 },
    ]);
    expect(planDivide([zeroPolyline], 2, ids())).toEqual({
      ok: false,
      reason: 'degenerate',
    });
  });

  it('keeps layer, style and group on every fragment', () => {
    const target = line(
      'l',
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      {
        layerId: 'layer-1',
        groupId: 'g1',
        color: '#ff0000',
        lineWidth: 0.5,
        lineStyle: 'dashed',
      },
    );
    const plan = planDivide([target], 3, ids());
    expect(plan.ok).toBe(true);
    if (!plan.ok) return;
    for (const fragment of plan.parts[0]!.fragments) {
      expect(fragment).toMatchObject({
        layerId: 'layer-1',
        groupId: 'g1',
        color: '#ff0000',
        lineWidth: 0.5,
        lineStyle: 'dashed',
      });
    }
  });

  it('does not mutate the input entities', () => {
    const target = line('l', { x: 0, y: 0 }, { x: 10, y: 0 });
    const before = JSON.stringify(target);
    planDivide([target], 3, ids());
    expect(JSON.stringify(target)).toBe(before);
  });
});

describe('applyDivide', () => {
  it('remaps dimension anchors to the fragments', () => {
    const target = line('l', { x: 0, y: 0 }, { x: 10, y: 0 });
    const doc = document([target], {
      dimensions: [
        {
          id: 'd1',
          layerId: 'layer-0',
          type: 'dimension_linear',
          orientation: 'horizontal',
          anchor1: {
            entityId: 'l',
            anchorType: 'endpoint_start',
            fallbackPoint: { x: 0, y: 0 },
          },
          anchor2: {
            entityId: 'l',
            anchorType: 'endpoint_end',
            fallbackPoint: { x: 10, y: 0 },
          },
          offsetDistance: 5,
        },
      ],
    });
    const outcome = applyDivide(doc, ['l'], 2, ids());
    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;
    expect(outcome.document.entities).toHaveLength(2);
    const dimension = outcome.document.dimensions[0]!;
    if (dimension.type !== 'dimension_linear')
      throw new Error('unexpected dimension type');
    const entityIds = new Set(
      outcome.document.entities.map((entity) => entity.id),
    );
    // No dangling reference to the removed original id.
    expect(entityIds.has(dimension.anchor1.entityId)).toBe(true);
    expect(entityIds.has(dimension.anchor2.entityId)).toBe(true);
    expect(dimension.anchor1.entityId).not.toBe('l');
    expect(dimension.anchor2.entityId).not.toBe('l');
    // The anchors still resolve to the original points.
    expect(resolveAnchor(dimension.anchor1, outcome.document.entities)).toEqual(
      { x: 0, y: 0 },
    );
    expect(resolveAnchor(dimension.anchor2, outcome.document.entities)).toEqual(
      { x: 10, y: 0 },
    );
  });

  it('freezes anchors whose point no longer exists instead of dangling', () => {
    const target = line('l', { x: 0, y: 0 }, { x: 10, y: 0 });
    const doc = document([target], {
      dimensions: [
        {
          id: 'd1',
          layerId: 'layer-0',
          type: 'dimension_aligned',
          anchor1: {
            entityId: 'l',
            anchorType: 'midpoint',
            fallbackPoint: { x: 5, y: 0 },
          },
          anchor2: {
            entityId: 'l',
            anchorType: 'endpoint_end',
            fallbackPoint: { x: 10, y: 0 },
          },
          offsetDistance: 5,
        },
      ],
    });
    const outcome = applyDivide(doc, ['l'], 2, ids());
    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;
    const dimension = outcome.document.dimensions[0]!;
    if (dimension.type !== 'dimension_aligned')
      throw new Error('unexpected dimension type');
    // The original midpoint is a fragment boundary, not a fragment midpoint:
    // the anchor freezes at its old position rather than dangling.
    expect(dimension.anchor1.entityId).toBe('');
    expect(dimension.anchor1.fallbackPoint).toEqual({ x: 5, y: 0 });
    expect(dimension.anchor2.entityId).not.toBe('l');
  });

  it('remaps a radial dimension to the fragment under its leader', () => {
    const target = arc('a', 0, Math.PI, true);
    const doc = document([target], {
      dimensions: [
        {
          id: 'd1',
          layerId: 'layer-0',
          type: 'dimension_radial',
          mode: 'radius',
          targetEntityId: 'a',
          leaderAngle: Math.PI / 4,
          leaderLength: 5,
        },
      ],
    });
    const outcome = applyDivide(doc, ['a'], 2, ids());
    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;
    const dimension = outcome.document.dimensions[0]!;
    if (dimension.type !== 'dimension_radial')
      throw new Error('unexpected dimension type');
    expect(dimension.targetEntityId).not.toBe('a');
    const target2 = outcome.document.entities.find(
      (entity) => entity.id === dimension.targetEntityId,
    );
    expect(target2?.type).toBe('arc');
  });

  it('keeps hatches whose boundaries are untouched', () => {
    const circle: GeometryEntityData = {
      id: 'ci',
      layerId: 'layer-0',
      type: 'circle',
      center: { x: 50, y: 50 },
      radius: 10,
    };
    const target = line('l', { x: 0, y: 0 }, { x: 10, y: 0 });
    const doc = document([circle, target], {
      hatches: [
        {
          id: 'h1',
          layerId: 'layer-0',
          type: 'hatch',
          kind: 'solid',
          pattern: 'solid',
          spacing: 1,
          angle: 0,
          boundaries: ['ci'],
        },
      ],
    });
    const outcome = applyDivide(doc, ['l'], 3, ids());
    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;
    expect(outcome.document.hatches).toHaveLength(1);
    expect(outcome.document.hatches![0]!.boundaries).toEqual(['ci']);
    expect(outcome.document.entities).toHaveLength(4);
  });

  it('leaves the document untouched on rejection', () => {
    const closed = openPolyline(
      'c',
      [
        { x: 0, y: 0 },
        { x: 10, y: 0 },
        { x: 10, y: 10 },
      ],
      { closed: true },
    );
    const target = line('l', { x: 0, y: 0 }, { x: 10, y: 0 });
    const doc = document([closed, target]);
    const before = JSON.stringify(doc);
    // Mixed selection: one unsupported member rejects the whole command.
    const outcome = applyDivide(doc, ['c', 'l'], 2, ids());
    expect(outcome).toEqual({ ok: false, reason: 'closedPolyline' });
    expect(JSON.stringify(doc)).toBe(before);

    const invalid = applyDivide(doc, ['l'], 1, ids());
    expect(invalid).toEqual({ ok: false, reason: 'invalidCount' });
    expect(JSON.stringify(doc)).toBe(before);
  });
});
