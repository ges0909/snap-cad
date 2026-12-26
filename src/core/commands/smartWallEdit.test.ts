import { describe, expect, it } from 'vitest';
import type {
  GeometryEntityData,
  PolylineEntityData,
  SnapCadDocument,
} from '../storage/DocumentSchema';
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
import { applySmartWallEdit } from './smartWallEdit';
import { move, remove } from './edit';

let idCounter = 0;
const createId = () => `new-${++idCounter}`;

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

function makeDoc(entities: GeometryEntityData[]): SnapCadDocument {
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
    format: 'snapcad',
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
  doc: SnapCadDocument,
  newWall: PolylineEntityData,
): SnapCadDocument {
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

const walls = (doc: SnapCadDocument) =>
  doc.entities.filter(
    (entity): entity is PolylineEntityData => entity.type === 'polyline',
  );

const xs = (entity: PolylineEntityData) => entity.vertices.map((v) => v.x);
const ys = (entity: PolylineEntityData) => entity.vertices.map((v) => v.y);
const spanX = (entity: PolylineEntityData) => [
  Math.min(...xs(entity)),
  Math.max(...xs(entity)),
];

/** Ids of walls carrying the source with the given id. */
function carrierIds(doc: SnapCadDocument, sourceId: string): string[] {
  return walls(doc)
    .filter((entity) =>
      (entity.wallSources ?? []).some((source) => source.id === sourceId),
    )
    .map((entity) => entity.id);
}

function translate(
  doc: SnapCadDocument,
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

function removeEntities(doc: SnapCadDocument, entityIds: string[]) {
  const outcome = applySmartWallEdit(
    doc,
    { kind: 'delete', entityIds },
    createId,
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

    const geometry = (d: SnapCadDocument) =>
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
    const reversed: SnapCadDocument = {
      ...doc,
      entities: [...doc.entities].reverse(),
    };
    const second = translate(reversed, ids, { x: 5, y: 5 });
    const geometry = (d: SnapCadDocument) =>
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
    const legacy: SnapCadDocument = {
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
    const docWithRefs: SnapCadDocument = {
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
    // The dimension on the surviving 'a' piece still resolves.
    expect(result.dimensions).toHaveLength(1);
    const dimension = result.dimensions[0]!;
    expect(dimension.type).toBe('dimension_aligned');
    if (dimension.type === 'dimension_aligned') {
      expect(dimension.anchor1.entityId).toBe('a');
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

describe('provenance through storage and transforms', () => {
  it('round-trips wallSources through .snap serialization', () => {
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
    const withClones: SnapCadDocument = {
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
});
