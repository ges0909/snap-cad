import { describe, expect, it } from 'vitest';
import type {
  DimensionAnchorRef,
  DimensionEntityData,
  GeometryEntityData,
  LinearDimensionData,
  ScattoCadDocument,
} from '../storage/DocumentSchema';
import { createEmptyDocument } from '../layers/LayerManager';
import {
  dragDimensionPlacement,
  getDimensionPlacement,
  setDimensionPlacement,
} from './dimensionPlacement';

const layerId = 'layer-dimensions';

function anchor(x: number, y: number, id = ''): DimensionAnchorRef {
  return {
    entityId: id,
    anchorType: 'endpoint_start',
    fallbackPoint: { x, y },
  };
}

function linear(
  id: string,
  first: DimensionAnchorRef,
  second: DimensionAnchorRef,
  offsetDistance: number,
  orientation: 'horizontal' | 'vertical' = 'horizontal',
): LinearDimensionData {
  return {
    id,
    layerId,
    type: 'dimension_linear',
    orientation,
    anchor1: first,
    anchor2: second,
    offsetDistance,
  };
}

function documentWith(
  dimensions: DimensionEntityData[],
  entities: GeometryEntityData[] = [],
): ScattoCadDocument {
  return {
    ...createEmptyDocument({ geometry: 'Geometry', dimensions: 'Dimensions' }),
    entities,
    dimensions,
  };
}

function line(id: string, start = { x: 0, y: 0 }, end = { x: 100, y: 0 }) {
  return { id, layerId: 'layer-0', type: 'line' as const, start, end };
}

function circle(id: string) {
  return {
    id,
    layerId: 'layer-0',
    type: 'circle' as const,
    center: { x: 0, y: 0 },
    radius: 10,
  };
}

function arc(id: string) {
  return {
    id,
    layerId: 'layer-0',
    type: 'arc' as const,
    center: { x: 0, y: 0 },
    radius: 10,
    startAngle: 0,
    endAngle: Math.PI,
  };
}

function offsets(document: ScattoCadDocument): number[] {
  return document.dimensions.map((dimension) =>
    dimension.type === 'dimension_linear' ||
    dimension.type === 'dimension_aligned'
      ? dimension.offsetDistance
      : Number.NaN,
  );
}

describe('dimension placement editing', () => {
  it('edits linear magnitude without changing its fixed side or anchors', () => {
    const first = anchor(0, 0, 'line');
    const second = anchor(100, 0, 'line');
    const dimension = linear('dimension', first, second, -10);
    const document = documentWith([dimension], [line('line')]);

    const result = setDimensionPlacement(document, dimension.id, 25);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(offsets(result.document)).toEqual([-25]);
    expect(result.document.dimensions[0]).toMatchObject({
      anchor1: first,
      anchor2: second,
    });
    expect(result.changedIds).toEqual([dimension.id]);

    const dragged = dragDimensionPlacement(result.document, dimension.id, {
      x: 50,
      y: -50,
    });
    expect(dragged.ok).toBe(true);
    if (dragged.ok) expect(offsets(dragged.document)).toEqual([-50]);

    const across = dragDimensionPlacement(result.document, dimension.id, {
      x: 50,
      y: 50,
    });
    expect(across.ok).toBe(true);
    if (across.ok) expect(offsets(across.document)).toEqual([0]);
  });

  it('drags relative to the grab point without jumping from the label', () => {
    const dimension = linear('dimension', anchor(0, 0), anchor(100, 0), -10);
    const document = documentWith([dimension]);
    const start = { x: 50, y: 100 };
    const unchanged = dragDimensionPlacement(
      document,
      dimension.id,
      start,
      start,
    );
    expect(unchanged.ok).toBe(true);
    if (unchanged.ok) {
      expect(unchanged.document).toBe(document);
      expect(unchanged.changedIds).toEqual([]);
    }
    const dragged = dragDimensionPlacement(
      document,
      dimension.id,
      { x: 50, y: 90 },
      start,
    );
    expect(dragged.ok).toBe(true);
    if (dragged.ok) expect(offsets(dragged.document)).toEqual([-20]);
  });

  it('clamps a linear drag at zero and treats zero as the positive side on later edits', () => {
    const dimension = linear('dimension', anchor(0, 0), anchor(100, 0), -10);
    const document = documentWith([dimension]);
    const dragged = dragDimensionPlacement(document, dimension.id, {
      x: 0,
      y: 50,
    });
    expect(dragged.ok).toBe(true);
    if (!dragged.ok) return;
    expect(offsets(dragged.document)).toEqual([0]);
    const info = getDimensionPlacement(dragged.document, dimension.id);
    expect(info.ok).toBe(true);
    if (info.ok) expect(info.data.sign).toBe(1);
  });

  it('rejects negative HUD magnitudes and no-ops without changes', () => {
    const dimension = linear('dimension', anchor(0, 0), anchor(100, 0), 10);
    const document = documentWith([dimension]);
    const invalid = setDimensionPlacement(document, dimension.id, -1);
    expect(invalid.ok).toBe(false);
    if (!invalid.ok) expect(invalid.error.code).toBe('INVALID_INPUT');
    const noop = setDimensionPlacement(document, dimension.id, 10);
    expect(noop.ok).toBe(true);
    if (noop.ok) {
      expect(noop.document).toBe(document);
      expect(noop.changedIds).toEqual([]);
    }
  });

  it('updates an unbranched anchor-linked chain atomically', () => {
    const a = anchor(0, 0);
    const b = anchor(10, 0);
    const c = anchor(20, 0);
    const dimensions = [
      linear('a', a, b, 10),
      linear('b', b, c, 10),
      linear('c', c, anchor(30, 0), 10),
    ];
    const document = documentWith(dimensions);
    const result = setDimensionPlacement(document, 'b', 20);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(offsets(result.document)).toEqual([20, 20, 20]);
    expect(result.changedIds).toEqual(['a', 'b', 'c']);
    expect(result.data.groupIds).toEqual(['a', 'b', 'c']);
    const noop = setDimensionPlacement(document, 'b', 10);
    expect(noop.ok).toBe(true);
    if (noop.ok) {
      expect(noop.document).toBe(document);
      expect(noop.changedIds).toEqual([]);
    }
  });

  it('drags every chain member relative to the grab point', () => {
    const a = anchor(0, 0);
    const b = anchor(10, 0);
    const c = anchor(20, 0);
    const document = documentWith([
      linear('a', a, b, 10),
      linear('b', b, c, 10),
      linear('c', c, anchor(30, 0), 10),
    ]);
    const start = { x: 15, y: 10 };
    const dragged = dragDimensionPlacement(
      document,
      'b',
      { x: 15, y: 25 },
      start,
    );
    expect(dragged.ok).toBe(true);
    if (!dragged.ok) return;
    expect(offsets(dragged.document)).toEqual([25, 25, 25]);
    expect(dragged.changedIds).toEqual(['a', 'b', 'c']);
    const clamped = dragDimensionPlacement(
      document,
      'b',
      { x: 15, y: -5 },
      start,
    );
    expect(clamped.ok).toBe(true);
    if (clamped.ok) expect(offsets(clamped.document)).toEqual([0, 0, 0]);
  });

  it('rejects branching chains and conflicting chain offsets atomically', () => {
    const a = anchor(0, 0);
    const b = anchor(10, 0);
    const c = anchor(20, 0);
    const branch = documentWith([
      linear('a', a, b, 10),
      linear('b', b, c, 10),
      linear('c', b, anchor(30, 0), 10),
    ]);
    const branched = setDimensionPlacement(branch, 'a', 20);
    expect(branched.ok).toBe(false);
    if (!branched.ok)
      expect(branched.error.code).toBe('DIMENSION_GROUP_AMBIGUOUS');
    expect(offsets(branch)).toEqual([10, 10, 10]);

    const conflicting = documentWith([
      linear('a', a, b, 10),
      linear('b', b, c, 20),
    ]);
    const result = setDimensionPlacement(conflicting, 'a', 30);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('DIMENSION_GROUP_AMBIGUOUS');
  });

  it('rejects a cyclic anchor-linked chain', () => {
    const a = anchor(0, 0);
    const b = anchor(10, 0);
    const document = documentWith([
      linear('a', a, b, 10),
      linear('b', b, a, 10),
    ]);
    const result = setDimensionPlacement(document, 'a', 20);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('DIMENSION_GROUP_AMBIGUOUS');
    expect(offsets(document)).toEqual([10, 10]);
  });

  it('moves a baseline stack by one delta and preserves relative distances', () => {
    const base = anchor(0, 0);
    const document = documentWith([
      linear('a', base, anchor(10, 0), 10),
      linear('b', base, anchor(20, 0), 20),
      linear('c', base, anchor(30, 0), 30),
    ]);
    const dragged = dragDimensionPlacement(document, 'c', { x: 0, y: 45 });
    expect(dragged.ok).toBe(true);
    if (!dragged.ok) return;
    expect(offsets(dragged.document)).toEqual([25, 35, 45]);
    expect(dragged.changedIds).toEqual(['a', 'b', 'c']);

    const hud = setDimensionPlacement(dragged.document, 'b', 50);
    expect(hud.ok).toBe(true);
    if (hud.ok) expect(offsets(hud.document)).toEqual([40, 50, 60]);
  });

  it('clamps baseline drags at the nearest zero and rejects HUD side crossings', () => {
    const base = anchor(0, 0);
    const document = documentWith([
      linear('a', base, anchor(10, 0), 10),
      linear('b', base, anchor(20, 0), 20),
      linear('c', base, anchor(30, 0), 30),
    ]);
    const dragged = dragDimensionPlacement(document, 'c', { x: 0, y: -100 });
    expect(dragged.ok).toBe(true);
    if (!dragged.ok) return;
    expect(offsets(dragged.document)).toEqual([0, 10, 20]);

    const accepted = setDimensionPlacement(document, 'a', 0);
    expect(accepted.ok).toBe(true);
    if (accepted.ok) expect(offsets(accepted.document)).toEqual([0, 10, 20]);

    const rejected = setDimensionPlacement(document, 'c', 0);
    expect(rejected.ok).toBe(false);
    if (!rejected.ok) expect(rejected.error.code).toBe('DIMENSION_SIDE_FIXED');
    expect(offsets(document)).toEqual([10, 20, 30]);
  });

  it('keeps opposite-side baseline candidates independent', () => {
    const base = anchor(0, 0);
    const document = documentWith([
      linear('positive', base, anchor(10, 0), 10),
      linear('negative-a', base, anchor(20, 0), -10),
      linear('negative-b', base, anchor(30, 0), -20),
    ]);
    const info = getDimensionPlacement(document, 'positive');
    expect(info.ok).toBe(true);
    if (info.ok) {
      expect(info.data.kind).toBe('linear');
      expect(info.data.groupIds).toEqual(['positive']);
    }
    const result = setDimensionPlacement(document, 'positive', 15);
    expect(result.ok).toBe(true);
    if (result.ok) expect(offsets(result.document)).toEqual([15, -10, -20]);
  });

  it('keeps a zero offset on the positive side of a negative stack', () => {
    const base = anchor(0, 0);
    const original = documentWith([
      linear('zero', base, anchor(5, 0), -10),
      linear('negative-a', base, anchor(10, 0), -20),
      linear('negative-b', base, anchor(20, 0), -30),
    ]);
    const dragged = dragDimensionPlacement(original, 'zero', { x: 0, y: 50 });
    expect(dragged.ok).toBe(true);
    if (!dragged.ok) return;
    expect(offsets(dragged.document)).toEqual([0, -10, -20]);
    const info = getDimensionPlacement(dragged.document, 'zero');
    expect(info.ok).toBe(true);
    if (info.ok) {
      expect(info.data.kind).toBe('linear');
      expect(info.data.sign).toBe(1);
      expect(info.data.groupIds).toEqual(['zero']);
    }
    const result = setDimensionPlacement(dragged.document, 'negative-a', 15);
    expect(result.ok).toBe(true);
    if (result.ok) expect(offsets(result.document)).toEqual([0, -15, -25]);
  });

  it('joins only the positive stack when both sides have a zero candidate', () => {
    const base = anchor(0, 0);
    const document = documentWith([
      linear('zero', base, anchor(5, 0), 0),
      linear('positive-a', base, anchor(10, 0), 10),
      linear('positive-b', base, anchor(20, 0), 20),
      linear('negative-a', base, anchor(30, 0), -10),
      linear('negative-b', base, anchor(40, 0), -20),
    ]);
    const info = getDimensionPlacement(document, 'zero');
    expect(info.ok).toBe(true);
    if (info.ok) {
      expect(info.data.kind).toBe('baseline');
      expect(info.data.sign).toBe(1);
      expect(info.data.groupIds).toEqual(['zero', 'positive-a', 'positive-b']);
    }
    const result = setDimensionPlacement(document, 'zero', 5);
    expect(result.ok).toBe(true);
    if (result.ok)
      expect(offsets(result.document)).toEqual([5, 15, 25, -10, -20]);
  });

  it('rejects a partial non-arithmetic baseline candidate group', () => {
    const base = anchor(0, 0);
    const document = documentWith([
      linear('a', base, anchor(10, 0), 10),
      linear('b', base, anchor(20, 0), 25),
    ]);
    const result = setDimensionPlacement(document, 'a', 15);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('DIMENSION_GROUP_AMBIGUOUS');
  });

  it('rejects a dimension that matches both chain and baseline patterns', () => {
    const base = anchor(0, 0);
    const joint = anchor(10, 0);
    const document = documentWith([
      linear('chain-a', base, joint, 10),
      linear('chain-b', joint, anchor(20, 0), 10),
      linear('baseline-b', base, anchor(30, 0), 20),
      linear('baseline-c', base, anchor(40, 0), 30),
    ]);
    const result = setDimensionPlacement(document, 'chain-a', 15);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('DIMENSION_GROUP_AMBIGUOUS');
    expect(offsets(document)).toEqual([10, 10, 20, 30]);
  });

  it('edits aligned offset along its fixed perpendicular', () => {
    const dimension: DimensionEntityData = {
      id: 'aligned',
      layerId,
      type: 'dimension_aligned',
      anchor1: anchor(0, 0),
      anchor2: anchor(10, 0),
      offsetDistance: -5,
    };
    const document = documentWith([dimension]);
    const result = dragDimensionPlacement(document, dimension.id, {
      x: 5,
      y: -20,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.document.dimensions[0]).toMatchObject({
      offsetDistance: -20,
    });
  });

  it('drags an aligned dimension relative to the grab point along its perpendicular', () => {
    const dimension: DimensionEntityData = {
      id: 'aligned',
      layerId,
      type: 'dimension_aligned',
      anchor1: anchor(0, 0),
      anchor2: anchor(10, 0),
      offsetDistance: -5,
    };
    const document = documentWith([dimension]);
    const start = { x: 5, y: -5 };
    const unchanged = dragDimensionPlacement(
      document,
      dimension.id,
      start,
      start,
    );
    expect(unchanged.ok).toBe(true);
    if (unchanged.ok) {
      expect(unchanged.document).toBe(document);
      expect(unchanged.changedIds).toEqual([]);
    }
    const dragged = dragDimensionPlacement(
      document,
      dimension.id,
      { x: 5, y: -15 },
      start,
    );
    expect(dragged.ok).toBe(true);
    if (dragged.ok)
      expect(dragged.document.dimensions[0]).toMatchObject({
        offsetDistance: -15,
      });
    const clamped = dragDimensionPlacement(
      document,
      dimension.id,
      { x: 5, y: 5 },
      start,
    );
    expect(clamped.ok).toBe(true);
    if (clamped.ok)
      expect(clamped.document.dimensions[0]).toMatchObject({
        offsetDistance: 0,
      });
  });

  it('edits radial Arrow out length but rejects Arrow in as an intentional exception', () => {
    const radial: DimensionEntityData = {
      id: 'radial',
      layerId,
      type: 'dimension_radial',
      mode: 'radius',
      targetEntityId: 'circle',
      leaderAngle: 0,
      leaderLength: 5,
    };
    const document = documentWith([radial], [circle('circle')]);
    const result = dragDimensionPlacement(document, radial.id, { x: 30, y: 0 });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.document.dimensions[0]).toMatchObject({
      leaderLength: 20,
      leaderAngle: 0,
    });
    const relative = dragDimensionPlacement(
      document,
      radial.id,
      { x: 20, y: 0 },
      { x: 15, y: 0 },
    );
    expect(relative.ok).toBe(true);
    if (relative.ok)
      expect(relative.document.dimensions[0]).toMatchObject({
        leaderLength: 10,
      });

    const inside = documentWith(
      [{ ...radial, arrowInside: true }],
      [circle('circle')],
    );
    const exception = getDimensionPlacement(inside, radial.id);
    expect(exception.ok).toBe(false);
    if (!exception.ok)
      expect(exception.error.code).toBe('DIMENSION_PLACEMENT_UNSUPPORTED');
  });

  it('rejects placement drags for parallel angular references', () => {
    const angular: DimensionEntityData = {
      id: 'angular-parallel',
      layerId,
      type: 'dimension_angular',
      line1EntityId: 'line-a',
      line2EntityId: 'line-b',
      arcRadius: 10,
    };
    const document = documentWith(
      [angular],
      [line('line-a'), line('line-b', { x: 0, y: 50 }, { x: 100, y: 50 })],
    );
    const result = dragDimensionPlacement(document, angular.id, {
      x: 30,
      y: 40,
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe('INVALID_REFERENCE');
      expect(result.document).toBe(document);
    }
  });

  it('edits angular radius and arc-length offset without changing references', () => {
    const angular: DimensionEntityData = {
      id: 'angular',
      layerId,
      type: 'dimension_angular',
      line1EntityId: 'line-a',
      line2EntityId: 'line-b',
      arcRadius: 10,
    };
    const angularDocument = documentWith(
      [angular],
      [line('line-a'), line('line-b', { x: 0, y: 0 }, { x: 0, y: 100 })],
    );
    const angularResult = dragDimensionPlacement(angularDocument, angular.id, {
      x: 30,
      y: 40,
    });
    expect(angularResult.ok).toBe(true);
    if (angularResult.ok) {
      expect(angularResult.document.dimensions[0]).toMatchObject({
        arcRadius: 50,
        line1EntityId: 'line-a',
        line2EntityId: 'line-b',
      });
    }
    const relativeAngular = dragDimensionPlacement(
      angularDocument,
      angular.id,
      { x: 25, y: 0 },
      { x: 20, y: 0 },
    );
    expect(relativeAngular.ok).toBe(true);
    if (relativeAngular.ok)
      expect(relativeAngular.document.dimensions[0]).toMatchObject({
        arcRadius: 15,
      });
    const invalidAngular = setDimensionPlacement(
      angularDocument,
      angular.id,
      0,
    );
    expect(invalidAngular.ok).toBe(false);

    const arcLength: DimensionEntityData = {
      id: 'arc-length',
      layerId,
      type: 'dimension_arcLength',
      targetEntityId: 'arc',
      arcOffset: 5,
    };
    const arcDocument = documentWith([arcLength], [arc('arc')]);
    const arcResult = dragDimensionPlacement(arcDocument, arcLength.id, {
      x: 25,
      y: 0,
    });
    expect(arcResult.ok).toBe(true);
    if (arcResult.ok) {
      expect(arcResult.document.dimensions[0]).toMatchObject({
        arcOffset: 15,
        targetEntityId: 'arc',
      });
    }
    const relativeArc = dragDimensionPlacement(
      arcDocument,
      arcLength.id,
      { x: 25, y: 0 },
      { x: 20, y: 0 },
    );
    expect(relativeArc.ok).toBe(true);
    if (relativeArc.ok)
      expect(relativeArc.document.dimensions[0]).toMatchObject({
        arcOffset: 10,
      });
  });

  it('rejects locked members and locked layers without partial group edits', () => {
    const base = anchor(0, 0);
    const dimensions = [
      linear('a', base, anchor(10, 0), 10),
      { ...linear('b', base, anchor(20, 0), 20), locked: true },
    ];
    const document = documentWith(dimensions);
    const locked = setDimensionPlacement(document, 'a', 15);
    expect(locked.ok).toBe(false);
    if (!locked.ok) expect(locked.error.code).toBe('ENTITY_LOCKED');
    expect(offsets(document)).toEqual([10, 20]);

    const layerLocked = documentWith(dimensions);
    layerLocked.layers = layerLocked.layers.map((layer) =>
      layer.id === layerId ? { ...layer, locked: true } : layer,
    );
    const layerResult = setDimensionPlacement(layerLocked, 'a', 15);
    expect(layerResult.ok).toBe(false);
    if (!layerResult.ok) expect(layerResult.error.code).toBe('LAYER_LOCKED');
  });
});
