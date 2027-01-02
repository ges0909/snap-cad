import { describe, expect, it } from 'vitest';
import type {
  DimensionAnchorRef,
  DimensionEntityData,
  GeometryEntityData,
  PolylineEntityData,
  ScattoCadDocument,
} from '../storage/DocumentSchema';
import { resolveAnchor } from '../entities/dimensions';
import { applySmartWall } from '../entities/smartWall';
import {
  cloneEntities,
  mirrorEntity,
  rotateEntity,
  scaleEntity,
  translateEntity,
} from '../entities/geometry';
import { convertDocumentUnits } from '../storage/unitConversion';
import { parseDocument, serializeDocument } from '../storage/serialization';
import { applySmartWallEdit, applySmartWallInsert } from './smartWallEdit';
import { copy, mirror, move, remove, rotate } from './edit';
import { makeIdFactory } from '../testHelpers';

const createId = makeIdFactory('new');

/** Builds a canonical wall: dragged line (x1,y1)-(x2,y2), body offset to the left of the drag direction. */
function wall(
  id: string,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  thickness = 2,
  layerId = 'L1',
): PolylineEntityData {
  const dx = x2 - x1,
    dy = y2 - y1;
  const len = Math.hypot(dx, dy);
  const ox = (-dy / len) * thickness,
    oy = (dx / len) * thickness;
  return {
    id,
    layerId,
    type: 'polyline',
    closed: true,
    wallThickness: thickness,
    vertices: [
      { x: x1, y: y1 },
      { x: x2, y: y2 },
      { x: x2 + ox, y: y2 + oy },
      { x: x1 + ox, y: y1 + oy },
    ],
  };
}

function plainLine(id: string, x: number): GeometryEntityData {
  return {
    id,
    type: 'line',
    layerId: 'L1',
    start: { x, y: -20 },
    end: { x, y: 20 },
  };
}

function makeDoc(entities: GeometryEntityData[]): ScattoCadDocument {
  const layer = (
    id: string,
    extra: { locked?: boolean; visible?: boolean } = {},
  ) => ({
    id,
    name: id,
    color: '#000000',
    lineWidth: 1,
    lineStyle: 'solid' as const,
    visible: extra.visible ?? true,
    locked: extra.locked ?? false,
  });
  return {
    format: 'scattocad',
    version: 1,
    units: 'mm',
    precision: 2,
    activeLayerId: 'L1',
    layers: [
      layer('L1'),
      layer('L2'),
      layer('L3', { locked: true }),
      layer('L4', { visible: false }),
    ],
    entities,
    dimensions: [],
  };
}

/** Applies a draw commit like finishEntity does. */
function drawWall(
  doc: ScattoCadDocument,
  newWall: PolylineEntityData,
): ScattoCadDocument {
  const update = applySmartWall(doc.entities, newWall, createId)!;
  const replacements = new Map(
    update.replacements.map((replacement) => [replacement.id, replacement]),
  );
  const entities = doc.entities
    .filter((entity) => !update.removedIds.includes(entity.id))
    .map((entity) => replacements.get(entity.id) ?? entity)
    .concat(update.additions);
  return { ...doc, entities };
}

const walls = (doc: ScattoCadDocument) =>
  doc.entities.filter(
    (entity): entity is PolylineEntityData => entity.type === 'polyline',
  );

const xs = (entity: PolylineEntityData) => entity.vertices.map((v) => v.x);
const ys = (entity: PolylineEntityData) => entity.vertices.map((v) => v.y);
const spanX = (entity: PolylineEntityData): [number, number] => [
  Math.min(...xs(entity)),
  Math.max(...xs(entity)),
];

/** Ids of walls carrying the source with the given id. */
function carrierIds(doc: ScattoCadDocument, sourceId: string): string[] {
  return walls(doc)
    .filter((entity) =>
      (entity.wallSources ?? []).some((source) => source.id === sourceId),
    )
    .map((entity) => entity.id);
}

function translate(
  doc: ScattoCadDocument,
  entityIds: string[],
  delta: { x: number; y: number },
  touchTolerance?: number,
) {
  const outcome = applySmartWallEdit(
    doc,
    { kind: 'translate', entityIds, delta },
    createId,
    touchTolerance,
  );
  if (!outcome.ok) throw new Error(outcome.error.message);
  return outcome.document;
}

function removeEntities(doc: ScattoCadDocument, entityIds: string[]) {
  const outcome = applySmartWallEdit(
    doc,
    { kind: 'delete', entityIds },
    createId,
  );
  if (!outcome.ok) throw new Error(outcome.error.message);
  return outcome.document;
}

function transformEntities(
  doc: ScattoCadDocument,
  entityIds: string[],
  transform: (entity: GeometryEntityData) => GeometryEntityData,
  touchTolerance?: number,
) {
  const outcome = applySmartWallEdit(
    doc,
    { kind: 'transform', entityIds, transform },
    createId,
    touchTolerance,
  );
  if (!outcome.ok) throw new Error(outcome.error.message);
  return outcome.document;
}

describe('applySmartWallEdit translate', () => {
  it('moves a crossing wall away: full source regrows and neighbor pieces close', () => {
    let doc = makeDoc([]);
    doc = drawWall(doc, wall('a', 0, 0, 20, 0));
    doc = drawWall(doc, wall('b', 10, -5, 10, 15));
    expect(walls(doc)).toHaveLength(4);

    const moved = translate(doc, carrierIds(doc, 'b'), { x: 50, y: 0 });
    const result = walls(moved);
    // The crossed wall re-merges into one piece keeping the larger fragment's id.
    expect(result).toHaveLength(2);
    const horizontal = result.find(
      (entity) => spanX(entity)[1] - spanX(entity)[0] > 15,
    )!;
    expect(horizontal.id).toBe('a');
    expect(spanX(horizontal)[0]).toBeCloseTo(0);
    expect(spanX(horizontal)[1]).toBeCloseTo(20);
    // The moved wall regrows to its full source at the new position.
    const vertical = result.find((entity) => entity.id !== horizontal.id)!;
    expect(Math.min(...ys(vertical))).toBeCloseTo(-5);
    expect(Math.max(...ys(vertical))).toBeCloseTo(15);
    expect(Math.min(...xs(vertical))).toBeCloseTo(58);
    expect(Math.max(...xs(vertical))).toBeCloseTo(60);
    // Both carry their sources for the next edit.
    expect(vertical.wallSources?.map((source) => source.id)).toEqual(['b']);
    expect(horizontal.wallSources?.map((source) => source.id)).toEqual(['a']);
  });

  it('keeps untouched entities at their original relative z-positions', () => {
    const doc = makeDoc([
      wall('wall-a', 0, 0, 10, 0),
      plainLine('line-x', 15),
      wall('wall-b', 20, 0, 30, 0),
    ]);
    const outcome = applySmartWallEdit(
      doc,
      {
        kind: 'translate',
        entityIds: ['wall-a'],
        delta: { x: 0, y: 5 },
      },
      makeIdFactory('order'),
    );
    expect(outcome.ok).toBe(true);
    if (outcome.ok) {
      expect(outcome.document.entities.map((entity) => entity.id)).toEqual([
        'wall-a',
        'line-x',
        'wall-b',
      ]);
    }
  });

  it('places new fragments next to their source without crossing untouched entities', () => {
    const doc = makeDoc([
      wall('wall-a', 0, 0, 20, 0),
      plainLine('line-x', 25),
      wall('wall-b', 40, -5, 40, 15),
    ]);
    const outcome = applySmartWallEdit(
      doc,
      {
        kind: 'translate',
        entityIds: ['wall-b'],
        delta: { x: -30, y: 0 },
      },
      makeIdFactory('fragment-order'),
    );
    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;
    const entities = outcome.document.entities;
    const ids = entities.map((entity) => entity.id);
    const sourceIndex = ids.indexOf('wall-a');
    const fragmentIndex = entities.findIndex(
      (entity, index) =>
        index !== sourceIndex &&
        entity.type === 'polyline' &&
        entity.wallSources?.some((source) => source.id === 'wall-a'),
    );
    expect(sourceIndex).toBe(0);
    expect(fragmentIndex).toBe(1);
    expect(ids.indexOf('line-x')).toBe(2);
    expect(ids.indexOf('line-x')).toBeLessThan(ids.indexOf('wall-b'));
  });

  it('moving a wall into another resolves trim/split like the draw commit', () => {
    let doc = makeDoc([]);
    doc = drawWall(doc, wall('a', 0, 0, 20, 0));
    doc = drawWall(doc, wall('b', 40, -5, 40, 15));
    expect(walls(doc)).toHaveLength(2);

    const moved = translate(doc, ['b'], { x: -31, y: 0 });
    // Same outcome as drawing the wall at the target position directly.
    let committed = makeDoc([]);
    committed = drawWall(committed, wall('a', 0, 0, 20, 0));
    committed = drawWall(committed, wall('b', 9, -5, 9, 15));

    const geometry = (d: ScattoCadDocument) =>
      walls(d)
        .map((entity) => ({
          xs: spanX(entity).map((v) => Math.round(v * 1e6) / 1e6),
          ys: [Math.min(...ys(entity)), Math.max(...ys(entity))].map(
            (v) => Math.round(v * 1e6) / 1e6,
          ),
        }))
        .sort((p, q) => p.xs[0]! - q.xs[0]! || p.ys[0]! - q.ys[0]!);
    expect(geometry(moved)).toEqual(geometry(committed));
    expect(walls(moved)).toHaveLength(4);
  });

  it('moving a wall onto a collinear neighbor merges like the commit, keeping the unedited id', () => {
    let doc = makeDoc([]);
    doc = drawWall(doc, wall('a', 0, 0, 10, 0));
    doc = drawWall(doc, wall('b', 20, 0, 30, 0));
    const moved = translate(doc, ['b'], { x: -10, y: 0 });
    const result = walls(moved);
    expect(result).toHaveLength(1);
    expect(result[0]!.id).toBe('a');
    expect(spanX(result[0]!)[0]).toBeCloseTo(0);
    expect(spanX(result[0]!)[1]).toBeCloseTo(20);
    expect(result[0]!.wallSources?.map((source) => source.id).sort()).toEqual([
      'a',
      'b',
    ]);
  });

  it('freezes anchors of a moved wall absorbed by a merge at its post-move position', () => {
    let doc = makeDoc([]);
    doc = drawWall(doc, wall('a', 0, 0, 100, 0, 10));
    doc = drawWall(doc, wall('b', 150, 0, 250, 0, 10));
    const docWithRefs: ScattoCadDocument = {
      ...doc,
      dimensions: [
        {
          id: 'd1',
          type: 'dimension_aligned',
          layerId: 'L1',
          anchor1: {
            entityId: 'b',
            anchorType: 'vertex',
            vertexIndex: 0,
            fallbackPoint: { x: 150, y: 0 },
          },
          anchor2: {
            entityId: 'b',
            anchorType: 'vertex',
            vertexIndex: 1,
            fallbackPoint: { x: 250, y: 0 },
          },
          offsetDistance: 5,
        },
      ],
    };
    // Moving B by (-120,0) puts it at (30,0)-(130,0), overlapping A; the
    // merge keeps A's id and B disappears.
    const moved = translate(docWithRefs, ['b'], { x: -120, y: 0 });
    const result = walls(moved);
    expect(result).toHaveLength(1);
    expect(result[0]!.id).toBe('a');
    // B's anchors freeze at its post-move corners (30,0)/(130,0), not at its
    // pre-move corners (150,0)/(250,0).
    expect(moved.dimensions).toHaveLength(1);
    const dimension = moved.dimensions[0]!;
    expect(dimension.type).toBe('dimension_aligned');
    if (dimension.type === 'dimension_aligned') {
      expect(dimension.anchor1.entityId).toBe('');
      expect(dimension.anchor1.fallbackPoint.x).toBeCloseTo(30);
      expect(dimension.anchor1.fallbackPoint.y).toBeCloseTo(0);
      expect(dimension.anchor2.entityId).toBe('');
      expect(dimension.anchor2.fallbackPoint.x).toBeCloseTo(130);
      expect(dimension.anchor2.fallbackPoint.y).toBeCloseTo(0);
    }
  });

  it('moves collinear walls apart after a merge: fragments become independent walls', () => {
    let doc = makeDoc([]);
    doc = drawWall(doc, wall('a', 0, 0, 10, 0));
    doc = drawWall(doc, wall('b', 10, 0, 20, 0));
    // Fused into one entity 'a' (0-20) carrying sources a and b.
    expect(walls(doc)).toHaveLength(1);
    doc = drawWall(doc, wall('c', 15, -5, 15, 15));
    // The crossing wall splits the fused wall into (0-14) id 'a' and (14-20).
    expect(walls(doc)).toHaveLength(4);
    const fused = walls(doc).find((entity) => entity.id === 'a')!;
    expect(spanX(fused)[1]).toBeCloseTo(14);

    // Move only the 'a' fragment away: no regrowth, both parts independent.
    const moved = translate(doc, ['a'], { x: -50, y: 0 });
    const result = walls(moved);
    expect(result).toHaveLength(4);
    const movedFragment = result.find((entity) => entity.id === 'a')!;
    expect(spanX(movedFragment)[0]).toBeCloseTo(-50);
    expect(spanX(movedFragment)[1]).toBeCloseTo(-36);
    const remaining = result.find(
      (entity) =>
        entity.id !== 'a' &&
        spanX(entity)[0]! > 13 &&
        spanX(entity)[1]! < 21 &&
        Math.abs(Math.min(...ys(entity))) < 3,
    )!;
    expect(spanX(remaining)[0]).toBeCloseTo(14);
    expect(spanX(remaining)[1]).toBeCloseTo(20);
    // Independent sources now.
    expect(movedFragment.wallSources?.[0]!.id).toBe('a');
    expect(remaining.wallSources?.[0]!.id).toBe(remaining.id);
    // Moving the remaining fragment later moves only its own extent.
    const movedAgain = translate(moved, [remaining.id], { x: 0, y: 40 });
    const again = walls(movedAgain).find((e) => e.id === remaining.id)!;
    expect(spanX(again)[0]).toBeCloseTo(14);
    expect(spanX(again)[1]).toBeCloseTo(20);
    expect(Math.min(...ys(again))).toBeCloseTo(40);
  });

  it('moves several walls atomically and deterministically regardless of array order', () => {
    let doc = makeDoc([]);
    doc = drawWall(doc, wall('a', 0, 0, 20, 0));
    doc = drawWall(doc, wall('b', 40, 0, 60, 0));
    doc = drawWall(doc, wall('c', 100, -5, 100, 15));
    const ids = ['a', 'b', 'c'];
    const first = translate(doc, ids, { x: 5, y: 5 });
    const reversed: ScattoCadDocument = {
      ...doc,
      entities: [...doc.entities].reverse(),
    };
    const second = translate(reversed, ids, { x: 5, y: 5 });
    const geometry = (d: ScattoCadDocument) =>
      walls(d)
        .map((entity) => [
          ...spanX(entity),
          Math.min(...ys(entity)),
          Math.max(...ys(entity)),
        ])
        .sort((p, q) => p[0]! - q[0]!);
    expect(geometry(first)).toEqual(geometry(second));
    // All three moved by the same delta.
    const before = new Map(walls(doc).map((entity) => [entity.id, entity]));
    for (const entity of walls(first)) {
      const original = before.get(entity.id);
      if (!original) continue;
      expect(Math.min(...xs(entity)) - Math.min(...xs(original))).toBeCloseTo(
        5,
      );
      expect(Math.min(...ys(entity)) - Math.min(...ys(original))).toBeCloseTo(
        5,
      );
    }
  });

  it('keeps other layers, locked layers and hidden layers untouched', () => {
    let doc = makeDoc([]);
    doc = drawWall(doc, wall('a', 0, 0, 20, 0));
    doc = drawWall(doc, wall('x', 10, -5, 10, 15, 2, 'L2'));
    const before = walls(doc).find((entity) => entity.layerId === 'L2')!;
    const moved = translate(doc, ['a'], { x: 3, y: 0 });
    const after = walls(moved).find((entity) => entity.layerId === 'L2')!;
    expect(after.vertices).toEqual(before.vertices);

    const lockedDoc = makeDoc([wall('l', 0, 0, 10, 0, 2, 'L3')]);
    const locked = applySmartWallEdit(
      lockedDoc,
      { kind: 'translate', entityIds: ['l'], delta: { x: 1, y: 0 } },
      createId,
    );
    expect(locked.ok).toBe(false);
    if (!locked.ok) expect(locked.error.code).toBe('LAYER_LOCKED');

    const hiddenDoc = makeDoc([wall('h', 0, 0, 10, 0, 2, 'L4')]);
    const hidden = applySmartWallEdit(
      hiddenDoc,
      { kind: 'translate', entityIds: ['h'], delta: { x: 1, y: 0 } },
      createId,
    );
    expect(hidden.ok).toBe(false);
    if (!hidden.ok) expect(hidden.error.code).toBe('LAYER_HIDDEN');
  });

  it('rejects direct edits to individually locked geometry', () => {
    const doc = makeDoc([
      {
        id: 'plain',
        type: 'line',
        layerId: 'L1',
        start: { x: 0, y: 0 },
        end: { x: 10, y: 0 },
        locked: true,
      },
    ]);
    const result = applySmartWallEdit(
      doc,
      { kind: 'translate', entityIds: ['plain'], delta: { x: 1, y: 0 } },
      createId,
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('ENTITY_LOCKED');
  });

  it('does not merge walls of different thickness when moved together', () => {
    let doc = makeDoc([]);
    doc = drawWall(doc, wall('a', 0, 0, 10, 0, 2));
    doc = drawWall(doc, wall('b', 20, 0, 30, 0, 4));
    const moved = translate(doc, ['b'], { x: -10, y: 0 });
    expect(walls(moved)).toHaveLength(2);
  });

  it('does not merge flipped back-to-back walls when moved together, even with loose tolerance', () => {
    let doc = makeDoc([]);
    doc = drawWall(doc, wall('a', 0, 0, 10, 0));
    const flipped = wall('b', 20, 0, 30, 0);
    flipped.vertices = flipped.vertices.map((v, i) =>
      i < 2 ? v : { x: v.x, y: -v.y },
    );
    doc = drawWall(doc, flipped);
    const moved = translate(doc, ['b'], { x: -10, y: 0 }, 6);
    expect(walls(moved)).toHaveLength(2);
  });

  it('merges hand-drawn walls within the touch tolerance when moved', () => {
    let doc = makeDoc([]);
    doc = drawWall(doc, wall('a', 0, 0, 100, 0, 5));
    doc = drawWall(doc, wall('b', 140, 0.5, 240, 1.5, 5));
    // Moving b next to a (1 unit gap, 0.5 off the line) mirrors the commit case.
    const strict = translate(doc, ['b'], { x: -39, y: 0 });
    expect(walls(strict)).toHaveLength(2);
    const loose = translate(doc, ['b'], { x: -39, y: 0 }, 6);
    expect(walls(loose)).toHaveLength(1);
  });

  it('keeps the sliver rule when a moved wall meets an L-corner', () => {
    let doc = makeDoc([]);
    doc = drawWall(doc, wall('a', 0, 0, 100, 0, 5));
    doc = drawWall(doc, wall('b', 200, 0, 200, 100, 5));
    // Move the vertical wall to chain at the right end of the horizontal one.
    const moved = translate(doc, ['b'], { x: -100, y: 0 });
    const result = walls(moved);
    // Horizontal wall stays whole, vertical wall butts flush: no sliver piece.
    expect(result).toHaveLength(2);
    const horizontal = result.find((entity) => spanX(entity)[1]! > 90)!;
    expect(spanX(horizontal)[0]).toBeCloseTo(0);
    expect(spanX(horizontal)[1]).toBeCloseTo(100);
    const vertical = result.find((entity) => entity !== horizontal)!;
    expect(Math.min(...ys(vertical))).toBeCloseTo(5);
    expect(Math.max(...ys(vertical))).toBeCloseTo(100);
  });

  it('keeps style overrides and groupId on moved walls', () => {
    let doc = makeDoc([]);
    const styled: PolylineEntityData = {
      ...wall('a', 0, 0, 20, 0),
      color: '#ff0000',
      lineWidth: 3,
      groupId: 'g1',
    };
    doc = drawWall(doc, styled);
    const moved = translate(doc, ['a'], { x: 7, y: 0 });
    const result = walls(moved)[0]!;
    expect(result.color).toBe('#ff0000');
    expect(result.lineWidth).toBe(3);
    expect(result.groupId).toBe('g1');
    expect(result.wallSources?.[0]!.axisStart.x).toBeCloseTo(7);
  });

  it('initializes missing provenance from current geometry (legacy files)', () => {
    let doc = makeDoc([]);
    doc = drawWall(doc, wall('a', 0, 0, 20, 0));
    doc = drawWall(doc, wall('b', 10, -5, 10, 15));
    // Simulate a legacy file: strip all provenance.
    const legacy: ScattoCadDocument = {
      ...doc,
      entities: doc.entities.map((entity) => ({
        ...entity,
        wallSources: undefined,
      })),
    };
    const bIds = walls(legacy)
      .filter((entity) => spanX(entity)[1]! - spanX(entity)[0]! < 5)
      .map((entity) => entity.id);
    expect(bIds).toHaveLength(2);
    const moved = translate(legacy, bIds, { x: 50, y: 0 });
    const result = walls(moved);
    // Neighbor closure still works geometrically...
    const horizontal = result.find(
      (entity) => spanX(entity)[1]! - spanX(entity)[0]! > 15,
    )!;
    expect(spanX(horizontal)[0]).toBeCloseTo(0);
    expect(spanX(horizontal)[1]).toBeCloseTo(20);
    // ...but the historically trimmed middle of the moved wall cannot be
    // reconstructed: it moves as its current fragments.
    const verticals = result.filter((entity) => entity !== horizontal);
    expect(verticals).toHaveLength(2);
  });
});

describe('applySmartWallEdit delete', () => {
  it('deleting the crossed wall regrows the trimmed neighbor to its full source', () => {
    let doc = makeDoc([]);
    doc = drawWall(doc, wall('a', 0, 0, 20, 0));
    doc = drawWall(doc, wall('b', 10, -5, 10, 15));
    expect(walls(doc)).toHaveLength(4);
    // Delete both carriers of the crossed horizontal wall 'a'.
    const result = removeEntities(doc, carrierIds(doc, 'a'));
    const remaining = walls(result);
    // B regrows to its full source: one wall, no gap where A was.
    expect(remaining).toHaveLength(1);
    const vertical = remaining[0]!;
    expect(Math.min(...xs(vertical))).toBeCloseTo(8);
    expect(Math.max(...xs(vertical))).toBeCloseTo(10);
    expect(Math.min(...ys(vertical))).toBeCloseTo(-5);
    expect(Math.max(...ys(vertical))).toBeCloseTo(15);
    expect(vertical.wallSources?.map((source) => source.id)).toEqual(['b']);
  });

  it('partially deleting a fragment regrows no intentionally deleted parts', () => {
    let doc = makeDoc([]);
    doc = drawWall(doc, wall('a', 0, 0, 20, 0));
    doc = drawWall(doc, wall('b', 10, -5, 10, 15));
    const bIds = carrierIds(doc, 'b');
    expect(bIds).toHaveLength(2);
    // Delete only the lower stub of B: intentional partial delete.
    const lower = walls(doc).find(
      (entity) => bIds.includes(entity.id) && Math.min(...ys(entity)) < 0,
    )!;
    const result = removeEntities(doc, [lower.id]);
    const remaining = walls(result);
    // No wall regrows into the deleted lower region (y -5..0 at x 8..10).
    expect(
      remaining.some(
        (entity) =>
          Math.min(...ys(entity)) < -1 &&
          Math.max(...xs(entity)) > 7 &&
          Math.min(...xs(entity)) < 11,
      ),
    ).toBe(false);
    // The surviving stub keeps its current geometry with fresh provenance.
    const stub = remaining.find(
      (entity) => Math.min(...ys(entity)) > 1 && Math.max(...ys(entity)) > 10,
    )!;
    expect(Math.min(...ys(stub))).toBeCloseTo(2);
    expect(Math.max(...ys(stub))).toBeCloseTo(15);
    expect(stub.wallSources?.[0]!.id).toBe(stub.id);
  });

  it('multi-delete is deterministic and atomic regardless of id order', () => {
    let doc = makeDoc([]);
    doc = drawWall(doc, wall('a', 0, 0, 20, 0));
    doc = drawWall(doc, wall('b', 10, -5, 10, 15));
    const all = walls(doc).map((entity) => entity.id);
    expect(all).toHaveLength(4);
    const first = removeEntities(doc, all);
    const second = removeEntities(doc, [...all].reverse());
    expect(walls(first)).toHaveLength(0);
    expect(JSON.stringify(second)).toBe(JSON.stringify(first));
    // Deleting both crossing walls at once leaves nothing behind.
    const both = removeEntities(doc, [
      ...carrierIds(doc, 'a'),
      ...carrierIds(doc, 'b'),
    ]);
    expect(walls(both)).toHaveLength(0);
  });

  it('deleting a crossing wall closes the remaining neighbor pieces', () => {
    let doc = makeDoc([]);
    doc = drawWall(doc, wall('a', 0, 0, 20, 0));
    doc = drawWall(doc, wall('b', 10, -5, 10, 15));
    expect(walls(doc)).toHaveLength(4);
    const result = removeEntities(doc, carrierIds(doc, 'b'));
    const remaining = walls(result);
    expect(remaining).toHaveLength(1);
    expect(remaining[0]!.id).toBe('a');
    expect(spanX(remaining[0]!)[0]).toBeCloseTo(0);
    expect(spanX(remaining[0]!)[1]).toBeCloseTo(20);
  });

  it('deleting a merged segment leaves the remaining walls as independent redrawn walls', () => {
    let doc = makeDoc([]);
    doc = drawWall(doc, wall('a', 0, 0, 10, 0));
    doc = drawWall(doc, wall('b', 10, 0, 20, 0));
    doc = drawWall(doc, wall('c', 15, -5, 15, 15));
    expect(walls(doc)).toHaveLength(4);
    // Delete the merged fragment 'a' (0-14).
    const result = removeEntities(doc, ['a']);
    const remaining = walls(result);
    expect(remaining).toHaveLength(3);
    expect(remaining.some((entity) => entity.id === 'a')).toBe(false);
    // The other fragment of the merged wall redraws as an independent wall.
    const fragment = remaining.find(
      (entity) => spanX(entity)[0]! > 13 && spanX(entity)[1]! < 21,
    )!;
    expect(spanX(fragment)[0]).toBeCloseTo(14);
    expect(spanX(fragment)[1]).toBeCloseTo(20);
    expect(fragment.wallSources).toHaveLength(1);
    expect(fragment.wallSources?.[0]!.id).toBe(fragment.id);
    // It resolves on its own afterwards.
    const moved = translate(result, [fragment.id], { x: 0, y: 30 });
    const movedFragment = walls(moved).find((e) => e.id === fragment.id)!;
    expect(Math.min(...ys(movedFragment))).toBeCloseTo(30);
  });

  it('prunes orphaned hatches and freezes dimensions of deleted walls', () => {
    let doc = makeDoc([]);
    doc = drawWall(doc, wall('a', 0, 0, 20, 0));
    doc = drawWall(doc, wall('b', 10, -5, 10, 15));
    const aPiece = walls(doc).find((entity) => entity.id === 'a')!;
    const docWithRefs: ScattoCadDocument = {
      ...doc,
      dimensions: [
        {
          id: 'd1',
          type: 'dimension_aligned',
          layerId: 'L1',
          anchor1: {
            entityId: 'a',
            anchorType: 'endpoint_start',
            fallbackPoint: { x: 0, y: 0 },
          },
          anchor2: {
            entityId: 'a',
            anchorType: 'endpoint_end',
            fallbackPoint: { x: 9, y: 0 },
          },
          offsetDistance: 5,
        },
      ],
      hatches: [
        {
          id: 'h1',
          type: 'hatch',
          kind: 'solid',
          pattern: 'solid',
          spacing: 1,
          angle: 0,
          layerId: 'L1',
          boundaries: [aPiece.id],
        },
        {
          id: 'h2',
          type: 'hatch',
          kind: 'solid',
          pattern: 'solid',
          spacing: 1,
          angle: 0,
          layerId: 'L1',
          boundaries: [carrierIds(doc, 'b')[0]!],
        },
      ],
    };
    const result = removeEntities(docWithRefs, carrierIds(docWithRefs, 'b'));
    // Hatch on the deleted wall is pruned, hatch on the surviving wall stays.
    expect(result.hatches?.map((hatch) => hatch.id)).toEqual(['h1']);
    // The dimension on the surviving 'a' wall is kept. Its anchors pointed at
    // the split piece's corners (9,0) and (9,2), which the re-merge removed,
    // so they freeze at their old positions instead of silently jumping to
    // the merged wall's corners (0,0) and (0,2).
    expect(result.dimensions).toHaveLength(1);
    const dimension = result.dimensions[0]!;
    expect(dimension.type).toBe('dimension_aligned');
    if (dimension.type === 'dimension_aligned') {
      expect(dimension.anchor1.entityId).toBe('');
      expect(dimension.anchor1.fallbackPoint.x).toBeCloseTo(9);
      expect(dimension.anchor1.fallbackPoint.y).toBeCloseTo(0);
      expect(dimension.anchor2.entityId).toBe('');
      expect(dimension.anchor2.fallbackPoint.x).toBeCloseTo(9);
      expect(dimension.anchor2.fallbackPoint.y).toBeCloseTo(2);
    }
  });
});

describe('applySmartWallEdit replace (grip edit)', () => {
  it('updates the source from the grip target and re-resolves', () => {
    let doc = makeDoc([]);
    doc = drawWall(doc, wall('a', 0, 0, 20, 0));
    doc = drawWall(doc, wall('b', 40, 0, 60, 0));
    // Grip-extend wall 'a' to x=45: it reaches into wall 'b' and yields.
    const extended = wall('a', 0, 0, 45, 0);
    const outcome = applySmartWallEdit(
      doc,
      { kind: 'replace', replacements: [{ entityId: 'a', entity: extended }] },
      createId,
    );
    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;
    const result = walls(outcome.document);
    // 'a' is trimmed flush at b's edge and merges into the unedited wall 'b'.
    expect(result).toHaveLength(1);
    expect(result[0]!.id).toBe('b');
    expect(spanX(result[0]!)[0]).toBeCloseTo(0);
    expect(spanX(result[0]!)[1]).toBeCloseTo(60);
  });

  it('rejects grip edits on merged walls (ambiguous source)', () => {
    let doc = makeDoc([]);
    doc = drawWall(doc, wall('a', 0, 0, 10, 0));
    doc = drawWall(doc, wall('b', 10, 0, 20, 0));
    expect(walls(doc)).toHaveLength(1);
    const outcome = applySmartWallEdit(
      doc,
      {
        kind: 'replace',
        replacements: [{ entityId: 'a', entity: wall('a', 0, 0, 25, 0) }],
      },
      createId,
    );
    expect(outcome.ok).toBe(false);
    if (!outcome.ok) expect(outcome.error.code).toBe('WALL_AMBIGUOUS_SOURCE');
  });

  it('rejects grip edits on shared fragments (ambiguous source)', () => {
    let doc = makeDoc([]);
    doc = drawWall(doc, wall('a', 0, 0, 20, 0));
    doc = drawWall(doc, wall('b', 10, -5, 10, 15));
    const fragment = walls(doc).find(
      (entity) =>
        entity.id !== 'a' && spanX(entity)[1]! - spanX(entity)[0]! > 5,
    )!;
    const outcome = applySmartWallEdit(
      doc,
      {
        kind: 'replace',
        replacements: [
          {
            entityId: fragment.id,
            entity: {
              ...fragment,
              vertices: fragment.vertices.map((v) => ({ x: v.x + 1, y: v.y })),
            },
          },
        ],
      },
      createId,
    );
    expect(outcome.ok).toBe(false);
    if (!outcome.ok) expect(outcome.error.code).toBe('WALL_AMBIGUOUS_SOURCE');
  });

  it('rejects grip edits that leave the canonical wall shape', () => {
    let doc = makeDoc([]);
    doc = drawWall(doc, wall('a', 0, 0, 20, 0));
    const deformed = wall('a', 0, 0, 20, 0);
    deformed.vertices[2] = { x: 15, y: 5 };
    const outcome = applySmartWallEdit(
      doc,
      { kind: 'replace', replacements: [{ entityId: 'a', entity: deformed }] },
      createId,
    );
    expect(outcome.ok).toBe(false);
    if (!outcome.ok) expect(outcome.error.code).toBe('WALL_NON_CANONICAL');
  });
});

describe('applySmartWallEdit transform (rotate/mirror)', () => {
  const geometry = (d: ScattoCadDocument) =>
    walls(d)
      .map((entity) => ({
        xs: spanX(entity).map((v) => Math.round(v * 1e6) / 1e6),
        ys: [Math.min(...ys(entity)), Math.max(...ys(entity))].map(
          (v) => Math.round(v * 1e6) / 1e6,
        ),
      }))
      .sort((p, q) => p.xs[0]! - q.xs[0]! || p.ys[0]! - q.ys[0]!);

  it('rotating a wall into another resolves trim/split like the draw commit', () => {
    let doc = makeDoc([]);
    doc = drawWall(doc, wall('a', 0, 0, 20, 0));
    doc = drawWall(doc, wall('b', 0, 5, 40, 5));
    expect(walls(doc)).toHaveLength(2);
    // Rotate b 90° around (10,1): it becomes vertical at x=5 crossing a.
    const base = { x: 10, y: 1 };
    const rotated = transformEntities(doc, ['b'], (entity) =>
      rotateEntity(entity, base, Math.PI / 2),
    );
    // Same outcome as drawing the wall at the target position directly.
    let committed = makeDoc([]);
    committed = drawWall(committed, wall('a', 0, 0, 20, 0));
    committed = drawWall(committed, wall('b', 6, -9, 6, 31));
    expect(geometry(rotated)).toEqual(geometry(committed));
    expect(walls(rotated)).toHaveLength(4);
  });

  it('rotating a trimmed wall away regrows the full source, keeping id, style and group', () => {
    let doc = makeDoc([]);
    doc = drawWall(doc, wall('a', 0, 0, 20, 0));
    const styled: PolylineEntityData = {
      ...wall('b', 10, -5, 10, 15),
      color: '#ff0000',
      lineWidth: 3,
      groupId: 'g1',
    };
    doc = drawWall(doc, styled);
    expect(walls(doc)).toHaveLength(4);
    // Rotate both B carriers 180° around (60,5): B lands at x 110..112.
    const base = { x: 60, y: 5 };
    const rotated = transformEntities(doc, carrierIds(doc, 'b'), (entity) =>
      rotateEntity(entity, base, Math.PI),
    );
    const result = walls(rotated);
    expect(result).toHaveLength(2);
    // The crossed wall re-merges into one piece keeping the larger fragment's id.
    const horizontal = result.find(
      (entity) => spanX(entity)[1]! - spanX(entity)[0]! > 15,
    )!;
    expect(horizontal.id).toBe('a');
    expect(spanX(horizontal)[0]).toBeCloseTo(0);
    expect(spanX(horizontal)[1]).toBeCloseTo(20);
    // The rotated wall regrows to its full source at the new position.
    const vertical = result.find((entity) => entity !== horizontal)!;
    expect(Math.min(...xs(vertical))).toBeCloseTo(110);
    expect(Math.max(...xs(vertical))).toBeCloseTo(112);
    expect(Math.min(...ys(vertical))).toBeCloseTo(-5);
    expect(Math.max(...ys(vertical))).toBeCloseTo(15);
    expect(vertical.wallThickness).toBe(2);
    expect(vertical.color).toBe('#ff0000');
    expect(vertical.lineWidth).toBe(3);
    expect(vertical.groupId).toBe('g1');
    expect(vertical.wallSources?.map((source) => source.id)).toEqual(['b']);
    const source = vertical.wallSources![0]!;
    expect(source.axisStart.x).toBeCloseTo(111);
    expect(source.axisStart.y).toBeCloseTo(15);
    expect(source.axisEnd.x).toBeCloseTo(111);
    expect(source.axisEnd.y).toBeCloseTo(-5);
  });

  it('mirroring a trimmed wall away regrows the full source with flipped offset and unchanged thickness', () => {
    let doc = makeDoc([]);
    doc = drawWall(doc, wall('a', 0, 0, 20, 0));
    doc = drawWall(doc, wall('b', 10, -5, 10, 15));
    // Mirror both B carriers across the vertical line x=60.
    const mirrored = transformEntities(doc, carrierIds(doc, 'b'), (entity) =>
      mirrorEntity(entity, { x: 60, y: 0 }, { x: 60, y: 10 }),
    );
    const result = walls(mirrored);
    expect(result).toHaveLength(2);
    const horizontal = result.find(
      (entity) => spanX(entity)[1]! - spanX(entity)[0]! > 15,
    )!;
    expect(spanX(horizontal)[0]).toBeCloseTo(0);
    expect(spanX(horizontal)[1]).toBeCloseTo(20);
    const vertical = result.find((entity) => entity !== horizontal)!;
    expect(Math.min(...xs(vertical))).toBeCloseTo(110);
    expect(Math.max(...xs(vertical))).toBeCloseTo(112);
    expect(Math.min(...ys(vertical))).toBeCloseTo(-5);
    expect(Math.max(...ys(vertical))).toBeCloseTo(15);
    // Thickness unchanged, offset flipped to the other side of the axis.
    expect(vertical.wallThickness).toBe(2);
    const source = vertical.wallSources![0]!;
    expect(source.id).toBe('b');
    expect(Math.hypot(source.offset.x, source.offset.y)).toBeCloseTo(2);
    expect(source.offset.x).toBeCloseTo(2);
    expect(source.offset.y).toBeCloseTo(0);
  });

  it('transforming a single fragment breaks the source apart without guessed regrow', () => {
    let doc = makeDoc([]);
    doc = drawWall(doc, wall('a', 0, 0, 20, 0));
    doc = drawWall(doc, wall('b', 10, -5, 10, 15));
    const upper = walls(doc).find(
      (entity) =>
        carrierIds(doc, 'b').includes(entity.id) && Math.min(...ys(entity)) > 1,
    )!;
    // Rotate only the upper stub 180° around (60,5).
    const base = { x: 60, y: 5 };
    const rotated = transformEntities(doc, [upper.id], (entity) =>
      rotateEntity(entity, base, Math.PI),
    );
    const result = walls(rotated);
    // The transformed fragment keeps its current extent (no full-source regrow).
    const moved = result.find((entity) => entity.id === upper.id)!;
    expect(Math.min(...xs(moved))).toBeCloseTo(110);
    expect(Math.max(...xs(moved))).toBeCloseTo(112);
    expect(Math.min(...ys(moved))).toBeCloseTo(-5);
    expect(Math.max(...ys(moved))).toBeCloseTo(8);
    expect(moved.wallSources?.[0]!.id).toBe(moved.id);
    // The remaining stub keeps its geometry with fresh provenance.
    const remaining = result.find(
      (entity) =>
        entity.id !== upper.id &&
        entity.id !== 'a' &&
        Math.max(...xs(entity)) < 11 &&
        Math.min(...xs(entity)) > 7,
    )!;
    expect(Math.min(...ys(remaining))).toBeCloseTo(-5);
    expect(Math.max(...ys(remaining))).toBeCloseTo(0);
    expect(remaining.wallSources?.[0]!.id).toBe(remaining.id);
  });

  it('transforms mixed selections of walls and plain entities exactly once', () => {
    let doc = makeDoc([]);
    doc = drawWall(doc, wall('a', 0, 0, 20, 0));
    const line: GeometryEntityData = {
      id: 'l1',
      layerId: 'L1',
      type: 'line',
      start: { x: 0, y: 30 },
      end: { x: 10, y: 30 },
    };
    doc = { ...doc, entities: [...doc.entities, line] };
    const rotated = transformEntities(doc, ['a', 'l1'], (entity) =>
      rotateEntity(entity, { x: 0, y: 0 }, Math.PI / 2),
    );
    expect(rotated.entities).toHaveLength(2);
    // The plain line is transformed exactly once.
    const movedLine = rotated.entities.find((entity) => entity.id === 'l1')!;
    expect(movedLine.type).toBe('line');
    if (movedLine.type === 'line') {
      expect(movedLine.start.x).toBeCloseTo(-30);
      expect(movedLine.start.y).toBeCloseTo(0);
      expect(movedLine.end.x).toBeCloseTo(-30);
      expect(movedLine.end.y).toBeCloseTo(10);
    }
    // The wall regrows as the transformed full source.
    const movedWall = walls(rotated)[0]!;
    expect(Math.min(...xs(movedWall))).toBeCloseTo(-2);
    expect(Math.max(...xs(movedWall))).toBeCloseTo(0);
    expect(Math.min(...ys(movedWall))).toBeCloseTo(0);
    expect(Math.max(...ys(movedWall))).toBeCloseTo(20);
    expect(movedWall.wallSources?.[0]!.id).toBe('a');
  });

  it('keeps dimensions and hatches consistent through a transform', () => {
    let doc = makeDoc([]);
    doc = drawWall(doc, wall('a', 0, 0, 20, 0));
    const withRefs: ScattoCadDocument = {
      ...doc,
      dimensions: [
        {
          id: 'd1',
          type: 'dimension_aligned',
          layerId: 'L1',
          anchor1: {
            entityId: 'a',
            anchorType: 'endpoint_start',
            fallbackPoint: { x: 0, y: 0 },
          },
          anchor2: {
            entityId: 'a',
            anchorType: 'endpoint_end',
            fallbackPoint: { x: 20, y: 0 },
          },
          offsetDistance: 5,
        },
      ],
      hatches: [
        {
          id: 'h1',
          type: 'hatch',
          kind: 'solid',
          pattern: 'solid',
          spacing: 1,
          angle: 0,
          layerId: 'L1',
          boundaries: ['a'],
        },
      ],
    };
    const rotated = transformEntities(withRefs, ['a'], (entity) =>
      rotateEntity(entity, { x: 0, y: 0 }, Math.PI / 2),
    );
    // The wall keeps its id, so dimension anchors and hatch boundaries hold.
    expect(walls(rotated).map((entity) => entity.id)).toEqual(['a']);
    expect(rotated.dimensions).toHaveLength(1);
    expect(rotated.dimensions[0]!.id).toBe('d1');
    expect(rotated.hatches?.map((hatch) => hatch.id)).toEqual(['h1']);
  });
});

describe('applySmartWallInsert (copy mode)', () => {
  it('resolves inserted walls like draw commits', () => {
    let doc = makeDoc([]);
    doc = drawWall(doc, wall('a', 0, 0, 20, 0));
    // Fresh copy of a crossing wall, like the UI copy mode builds it.
    const copy = wall('copy1', 10, -5, 10, 15);
    const outcome = applySmartWallInsert(doc, [copy], createId);
    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;
    // The copy yields like a freshly drawn wall: a splits, the copy trims.
    expect(walls(outcome.document)).toHaveLength(4);
    expect(
      walls(outcome.document).filter((entity) =>
        (entity.wallSources ?? []).some((source) => source.id === 'a'),
      ),
    ).toHaveLength(2);
    expect(
      walls(outcome.document).filter((entity) =>
        (entity.wallSources ?? []).some((source) => source.id === 'copy1'),
      ),
    ).toHaveLength(2);
  });

  it('merges collinear inserted walls like the draw commit', () => {
    let doc = makeDoc([]);
    doc = drawWall(doc, wall('a', 0, 0, 10, 0));
    const outcome = applySmartWallInsert(
      doc,
      [wall('copy1', 10, 0, 20, 0)],
      createId,
    );
    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;
    const result = walls(outcome.document);
    expect(result).toHaveLength(1);
    expect(result[0]!.id).toBe('a');
    expect(spanX(result[0]!)[0]).toBeCloseTo(0);
    expect(spanX(result[0]!)[1]).toBeCloseTo(20);
    expect(result[0]!.wallSources?.map((source) => source.id).sort()).toEqual([
      'a',
      'copy1',
    ]);
  });

  it('appends non-wall entities unchanged', () => {
    const doc = makeDoc([]);
    const line: GeometryEntityData = {
      id: 'l1',
      layerId: 'L1',
      type: 'line',
      start: { x: 0, y: 0 },
      end: { x: 5, y: 5 },
    };
    const outcome = applySmartWallInsert(doc, [line], createId);
    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;
    expect(outcome.document.entities).toEqual([line]);
    expect(outcome.changedIds).toEqual(['l1']);
  });
});

describe('smart wall copy commands', () => {
  it('matches insert resolution and keeps the copied source wall unchanged', () => {
    let doc = makeDoc([]);
    doc = drawWall(doc, wall('a', 0, 0, 20, 0));
    doc = drawWall(doc, wall('b', 40, -5, 40, 15));
    const source = doc.entities.find((entity) => entity.id === 'b')!;
    const directIds = makeIdFactory('copy');
    const directCopies = cloneEntities([source], { x: -31, y: 0 }, directIds);
    const direct = applySmartWallInsert(doc, directCopies, directIds);
    const commandIds = makeIdFactory('copy');
    const viaCommand = copy(
      doc,
      { entityIds: ['b'], delta: { x: -31, y: 0 } },
      commandIds,
    );

    expect(direct.ok).toBe(true);
    expect(viaCommand.ok).toBe(true);
    if (!direct.ok || !viaCommand.ok) return;
    expect(viaCommand.document).toEqual(direct.document);
    expect(
      viaCommand.document.entities.find((entity) => entity.id === 'b'),
    ).toEqual(source);
    expect(walls(viaCommand.document)).toHaveLength(5);
    const ids = viaCommand.document.entities.map((entity) => entity.id);
    expect(new Set(ids).size).toBe(ids.length);
    const copiedWalls = walls(viaCommand.document).filter((entity) =>
      entity.wallSources?.some((source) => source.id.startsWith('copy-')),
    );
    expect(copiedWalls).toHaveLength(2);
    for (const copied of copiedWalls) {
      expect(copied.id).not.toBe('b');
      expect(copied.wallSources?.some((source) => source.id === 'b')).toBe(
        false,
      );
    }
    expect(doc.entities.find((entity) => entity.id === 'b')).toEqual(source);
  });

  it('merges a collinear copy into the existing wall with a deterministic id', () => {
    let doc = makeDoc([]);
    doc = drawWall(doc, wall('a', 0, 0, 10, 0));
    doc = drawWall(doc, wall('b', 100, 0, 110, 0));
    const first = copy(
      doc,
      { entityIds: ['b'], delta: { x: -90, y: 0 } },
      makeIdFactory('copy'),
    );
    const second = copy(
      doc,
      { entityIds: ['b'], delta: { x: -90, y: 0 } },
      makeIdFactory('copy'),
    );

    expect(first.ok).toBe(true);
    expect(second.ok).toBe(true);
    if (!first.ok || !second.ok) return;
    expect(second.document).toEqual(first.document);
    const result = walls(first.document);
    expect(result).toHaveLength(2);
    const merged = result.find((entity) => entity.id === 'a')!;
    expect(spanX(merged)[0]).toBeCloseTo(0);
    expect(spanX(merged)[1]).toBeCloseTo(20);
    expect(merged.wallSources?.map((source) => source.id).sort()).toEqual([
      'a',
      'copy-1',
    ]);
    expect(result.find((entity) => entity.id === 'b')).toEqual(
      doc.entities.find((entity) => entity.id === 'b'),
    );
  });

  it('rejects locked and hidden layer copies without changing the document', () => {
    for (const layerId of ['L3', 'L4']) {
      const doc = makeDoc([wall('a', 0, 0, 10, 0, 2, layerId)]);
      const before = serializeDocument(doc);
      const result = copy(
        doc,
        { entityIds: ['a'], delta: { x: 5, y: 0 } },
        makeIdFactory('copy'),
      );
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.document).toBe(doc);
        expect(serializeDocument(result.document)).toBe(before);
      }
    }
  });

  it('freezes removed dimension anchors when a copy merges into a wall', () => {
    let doc = makeDoc([]);
    doc = drawWall(doc, wall('a', 100, 0, 200, 0, 10));
    doc = drawWall(doc, wall('b', 300, 0, 400, 0, 10));
    doc = {
      ...doc,
      dimensions: [
        {
          id: 'd',
          type: 'dimension_aligned',
          layerId: 'L1',
          anchor1: {
            entityId: 'a',
            anchorType: 'vertex',
            vertexIndex: 0,
            fallbackPoint: { x: 100, y: 0 },
          },
          anchor2: {
            entityId: 'a',
            anchorType: 'vertex',
            vertexIndex: 1,
            fallbackPoint: { x: 200, y: 0 },
          },
          offsetDistance: 1,
        },
      ],
    };
    const result = copy(
      doc,
      { entityIds: ['b'], delta: { x: -300, y: 0 } },
      makeIdFactory('copy'),
    );

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const dimension = result.document.dimensions[0]!;
    if (dimension.type !== 'dimension_aligned')
      throw new Error('expected aligned');
    expect(dimension.anchor1).toMatchObject({
      entityId: '',
      fallbackPoint: { x: 100, y: 0 },
    });
    expect(dimension.anchor2).toMatchObject({
      entityId: 'a',
      vertexIndex: 1,
    });
    for (const anchor of [dimension.anchor1, dimension.anchor2]) {
      if (anchor.entityId) {
        expect(
          result.document.entities.some(
            (entity) => entity.id === anchor.entityId,
          ),
        ).toBe(true);
      }
    }
  });
});

describe('provenance through storage and transforms', () => {
  it('round-trips wallSources through .scatto serialization', () => {
    let doc = makeDoc([]);
    doc = drawWall(doc, wall('a', 0, 0, 20, 0));
    doc = drawWall(doc, wall('b', 10, -5, 10, 15));
    const parsed = parseDocument(serializeDocument(doc));
    expect(walls(parsed).every((entity) => entity.wallSources?.length)).toBe(
      true,
    );
    expect(JSON.stringify(parsed)).toBe(JSON.stringify(doc));
  });

  it('rejects invalid wallSources on parse', () => {
    const doc = makeDoc([wall('a', 0, 0, 10, 0)]);
    const broken = JSON.parse(serializeDocument(doc));
    broken.entities[0].wallSources = [{ id: 'a' }];
    expect(() => parseDocument(JSON.stringify(broken))).toThrow();
  });

  it('scales wallSources on unit conversion', () => {
    let doc = makeDoc([]);
    doc = drawWall(doc, wall('a', 0, 0, 20, 0));
    const converted = convertDocumentUnits(doc, 'inch');
    const factor = 25.4;
    const source = walls(converted)[0]!.wallSources![0]!;
    expect(source.axisEnd.x).toBeCloseTo(20 / factor);
    expect(Math.hypot(source.offset.x, source.offset.y)).toBeCloseTo(
      2 / factor,
    );
    expect(walls(converted)[0]!.wallThickness).toBeCloseTo(2 / factor);
  });

  it('transforms sources on translate/rotate/mirror and strips them on scale', () => {
    const original = wall('a', 0, 0, 20, 0);
    const withSource: PolylineEntityData = {
      ...original,
      wallSources: [
        {
          id: 'a',
          axisStart: { x: 0, y: 1 },
          axisEnd: { x: 20, y: 1 },
          offset: { x: 0, y: -2 },
        },
      ],
    };
    const moved = translateEntity(withSource, {
      x: 5,
      y: 5,
    }) as PolylineEntityData;
    expect(moved.wallSources?.[0]!.axisStart).toEqual({ x: 5, y: 6 });
    // Offset is a free vector: unchanged by translation.
    expect(moved.wallSources?.[0]!.offset).toEqual({ x: 0, y: -2 });

    const rotated = rotateEntity(
      withSource,
      { x: 0, y: 0 },
      Math.PI / 2,
    ) as PolylineEntityData;
    expect(rotated.wallSources?.[0]!.axisEnd.x).toBeCloseTo(-1);
    expect(rotated.wallSources?.[0]!.axisEnd.y).toBeCloseTo(20);

    const mirrored = mirrorEntity(
      withSource,
      {
        x: 0,
        y: 0,
      },
      { x: 0, y: 10 },
    ) as PolylineEntityData;
    expect(mirrored.wallSources?.[0]!.axisEnd.x).toBeCloseTo(-20);
    expect(mirrored.wallSources?.[0]!.axisEnd.y).toBeCloseTo(1);

    const scaled = scaleEntity(withSource, { x: 0, y: 0 }, 2)!;
    expect((scaled as PolylineEntityData).wallSources).toBeUndefined();
  });

  it('gives clones fresh sources instead of the shared originals', () => {
    let doc = makeDoc([]);
    doc = drawWall(doc, wall('a', 0, 0, 20, 0));
    doc = drawWall(doc, wall('b', 10, -5, 10, 15));
    const clones = cloneEntities(walls(doc), { x: 100, y: 0 }, createId);
    for (const clone of clones as PolylineEntityData[]) {
      expect(clone.wallSources).toHaveLength(1);
      expect(clone.wallSources?.[0]!.id).toBe(clone.id);
    }
    // Clone sources are independent: moving a clone regrows only itself.
    const withClones: ScattoCadDocument = {
      ...doc,
      entities: [...doc.entities, ...clones],
    };
    const moved = translate(withClones, [clones[0]!.id], { x: 0, y: 50 });
    expect(walls(moved).some((entity) => entity.id === 'a')).toBe(true);
  });
});

describe('agent path parity', () => {
  it('commands.move resolves exactly like applySmartWallEdit', () => {
    let doc = makeDoc([]);
    doc = drawWall(doc, wall('a', 0, 0, 20, 0));
    doc = drawWall(doc, wall('b', 10, -5, 10, 15));
    const bIds = carrierIds(doc, 'b');
    const direct = applySmartWallEdit(
      doc,
      { kind: 'translate', entityIds: bIds, delta: { x: 50, y: 0 } },
      createId,
    );
    const viaCommand = move(
      doc,
      { entityIds: bIds, delta: { x: 50, y: 0 } },
      createId,
    );
    expect(direct.ok).toBe(true);
    expect(viaCommand.ok).toBe(true);
    if (direct.ok && viaCommand.ok) {
      expect(viaCommand.document.entities).toEqual(direct.document.entities);
    }
  });

  it('commands.remove resolves exactly like applySmartWallEdit', () => {
    let doc = makeDoc([]);
    doc = drawWall(doc, wall('a', 0, 0, 20, 0));
    doc = drawWall(doc, wall('b', 10, -5, 10, 15));
    const bIds = carrierIds(doc, 'b');
    const direct = applySmartWallEdit(
      doc,
      { kind: 'delete', entityIds: bIds },
      createId,
    );
    const viaCommand = remove(doc, { entityIds: bIds }, createId);
    expect(direct.ok).toBe(true);
    expect(viaCommand.ok).toBe(true);
    if (direct.ok && viaCommand.ok) {
      expect(viaCommand.document.entities).toEqual(direct.document.entities);
    }
  });

  it('commands.rotate resolves exactly like applySmartWallEdit', () => {
    let doc = makeDoc([]);
    doc = drawWall(doc, wall('a', 0, 0, 20, 0));
    doc = drawWall(doc, wall('b', 10, -5, 10, 15));
    const bIds = carrierIds(doc, 'b');
    const base = { x: 60, y: 5 };
    const direct = applySmartWallEdit(
      doc,
      {
        kind: 'transform',
        entityIds: bIds,
        transform: (entity) => rotateEntity(entity, base, Math.PI),
      },
      createId,
    );
    const viaCommand = rotate(
      doc,
      { entityIds: bIds, basePoint: base, angleRadians: Math.PI },
      createId,
    );
    expect(direct.ok).toBe(true);
    expect(viaCommand.ok).toBe(true);
    if (direct.ok && viaCommand.ok) {
      expect(viaCommand.document.entities).toEqual(direct.document.entities);
    }
  });

  it('commands.mirror resolves exactly like applySmartWallEdit', () => {
    let doc = makeDoc([]);
    doc = drawWall(doc, wall('a', 0, 0, 20, 0));
    doc = drawWall(doc, wall('b', 10, -5, 10, 15));
    const bIds = carrierIds(doc, 'b');
    const direct = applySmartWallEdit(
      doc,
      {
        kind: 'transform',
        entityIds: bIds,
        transform: (entity) =>
          mirrorEntity(entity, { x: 60, y: 0 }, { x: 60, y: 10 }),
      },
      createId,
    );
    const viaCommand = mirror(
      doc,
      {
        entityIds: bIds,
        axisPoint1: { x: 60, y: 0 },
        axisPoint2: { x: 60, y: 10 },
      },
      createId,
    );
    expect(direct.ok).toBe(true);
    expect(viaCommand.ok).toBe(true);
    if (direct.ok && viaCommand.ok) {
      expect(viaCommand.document.entities).toEqual(direct.document.entities);
    }
  });
});

describe('dimension anchors across wall re-resolution', () => {
  const vertexAnchor = (entityId: string, vertexIndex: number) => ({
    entityId,
    anchorType: 'vertex' as const,
    vertexIndex,
    fallbackPoint: { x: 0, y: 0 },
  });
  const dimension = (
    anchor1: DimensionAnchorRef,
    anchor2: DimensionAnchorRef,
  ): DimensionEntityData => ({
    id: 'd',
    type: 'dimension_aligned',
    layerId: 'L1',
    anchor1,
    anchor2,
    offsetDistance: 1,
  });

  it('delete re-merge: surviving corners follow, removed corners freeze', () => {
    let doc = makeDoc([]);
    doc = drawWall(doc, wall('a', 0, 0, 100, 0, 10));
    doc = drawWall(doc, wall('b', 50, -50, 50, 50, 10));
    // Wall 'a' kept its id on the larger piece (x in [45,100]).
    const piece = walls(doc).find((entity) => entity.id === 'a')!;
    expect(spanX(piece)[0]).toBeCloseTo(45);
    expect(spanX(piece)[1]).toBeCloseTo(100);
    doc = {
      ...doc,
      dimensions: [dimension(vertexAnchor('a', 0), vertexAnchor('a', 1))],
    };

    const result = removeEntities(doc, carrierIds(doc, 'b'));
    // The pieces re-merge into the full wall under id 'a'.
    const merged = walls(result).find((entity) => entity.id === 'a')!;
    expect(spanX(merged)[0]).toBeCloseTo(0);
    expect(spanX(merged)[1]).toBeCloseTo(100);
    const dim = result.dimensions[0]!;
    if (dim.type !== 'dimension_aligned') throw new Error('expected aligned');
    // Anchor on the removed piece corner freezes at its old point...
    expect(dim.anchor1.entityId).toBe('');
    expect(dim.anchor1.fallbackPoint.x).toBeCloseTo(45);
    expect(dim.anchor1.fallbackPoint.y).toBeCloseTo(0);
    // ...while the surviving corner (100,0) keeps following wall 'a'.
    expect(dim.anchor2).toMatchObject({ entityId: 'a', vertexIndex: 1 });
    const point = resolveAnchor(dim.anchor2, result.entities);
    expect(point.x).toBeCloseTo(100);
    expect(point.y).toBeCloseTo(0);
  });

  it('insert merge: extended wall keeps id, absorbed corner freezes', () => {
    let doc = makeDoc([wall('a', 100, 0, 200, 0, 10)]);
    doc = {
      ...doc,
      dimensions: [dimension(vertexAnchor('a', 0), vertexAnchor('a', 1))],
    };
    const outcome = applySmartWallInsert(
      doc,
      [wall('b', 0, 0, 100, 0, 10)],
      createId,
    );
    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;
    const merged = walls(outcome.document).find((entity) => entity.id === 'a')!;
    expect(spanX(merged)[0]).toBeCloseTo(0);
    expect(spanX(merged)[1]).toBeCloseTo(200);
    const dim = outcome.document.dimensions[0]!;
    if (dim.type !== 'dimension_aligned') throw new Error('expected aligned');
    // The absorbed start corner (100,0) no longer exists: freeze there.
    expect(dim.anchor1).toMatchObject({
      entityId: '',
      fallbackPoint: { x: 100, y: 0 },
    });
    // The far corner (200,0) survives and keeps following wall 'a'.
    expect(dim.anchor2).toMatchObject({ entityId: 'a', vertexIndex: 1 });
    const point = resolveAnchor(dim.anchor2, outcome.document.entities);
    expect(point.x).toBeCloseTo(200);
    expect(point.y).toBeCloseTo(0);
  });

  it('plain translate moves anchors with the wall instead of freezing them', () => {
    let doc = makeDoc([wall('a', 0, 0, 100, 0, 10)]);
    doc = {
      ...doc,
      dimensions: [dimension(vertexAnchor('a', 0), vertexAnchor('a', 1))],
    };
    const moved = translate(doc, ['a'], { x: 10, y: 5 });
    const dim = moved.dimensions[0]!;
    if (dim.type !== 'dimension_aligned') throw new Error('expected aligned');
    // No re-resolution change: anchors stay attached and follow the move.
    expect(dim.anchor1).toMatchObject({ entityId: 'a', vertexIndex: 0 });
    expect(dim.anchor2).toMatchObject({ entityId: 'a', vertexIndex: 1 });
    const first = resolveAnchor(dim.anchor1, moved.entities);
    expect(first.x).toBeCloseTo(10);
    expect(first.y).toBeCloseTo(5);
    const second = resolveAnchor(dim.anchor2, moved.entities);
    expect(second.x).toBeCloseTo(110);
    expect(second.y).toBeCloseTo(5);
  });
});
