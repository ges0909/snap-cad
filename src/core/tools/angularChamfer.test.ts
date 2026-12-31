import { describe, expect, it } from 'vitest';
import type {
  DimensionAnchorRef,
  DimensionEntityData,
  LineEntityData,
} from '../storage/DocumentSchema';
import { expectPoint, makeIdFactory, makeLineFactory } from '../testHelpers';
import { resolveAnchor } from '../entities/dimensions';
import { dimensionsWithTargets } from '../entities/integrity';
import { DocumentHistory } from '../history/DocumentHistory';
import { distance, subtract, type Vector2 } from '../math/Vector2';
import { defaultChamferDistance } from './chamfer';
import { cornerConnector } from './cornerConnector';
import {
  DEFAULT_ANGULAR_CHAMFER_ANGLE,
  angularChamferLinePair,
} from './angularChamfer';

const ids = () => makeIdFactory('angular-chamfer');
const line = makeLineFactory('layer-0');

const angleBetween = (a: Vector2, b: Vector2): number =>
  (Math.acos(
    Math.max(
      -1,
      Math.min(
        1,
        (a.x * b.x + a.y * b.y) / (Math.hypot(a.x, a.y) * Math.hypot(b.x, b.y)),
      ),
    ),
  ) *
    180) /
  Math.PI;

const cornerLines = () => ({
  first: line('a', { x: -100, y: 0 }, { x: 0, y: 0 }),
  second: line('b', { x: 0, y: 0 }, { x: 0, y: 100 }),
});

const chamferCorner = (
  first: LineEntityData,
  second: LineEntityData,
  chamferDistance = 10,
  angle = 30,
) =>
  angularChamferLinePair(
    first,
    { x: -50, y: 0 },
    second,
    { x: 0, y: 50 },
    chamferDistance,
    angle,
    'layer-active',
    ids(),
  );

describe('angularChamferLinePair defaults', () => {
  it('uses the Graphite distance and 45 degree angle', () => {
    const { first, second } = cornerLines();
    const chamferDistance = defaultChamferDistance('mm');
    expect(chamferDistance).toBeCloseTo(6.35);
    expect(DEFAULT_ANGULAR_CHAMFER_ANGLE).toBe(45);
    const result = chamferCorner(
      first,
      second,
      chamferDistance,
      DEFAULT_ANGULAR_CHAMFER_ANGLE,
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(distance({ x: 0, y: 0 }, result.chamfer.end)).toBeCloseTo(6.35);
    expect(distance({ x: 0, y: 0 }, result.chamfer.start)).toBeCloseTo(6.35);
    // Tagged as a corner treatment so re-chamfering replaces it (F7).
    expect(result.chamfer.cornerConnector).toBe(true);
  });
});

describe('angularChamferLinePair', () => {
  it('measures distance and angle on the second picked line', () => {
    const { first, second } = cornerLines();
    const result = chamferCorner(first, second, 10, 30);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    // Second line: B=(0,10), so |CB|=10. First line: A=(-10*tan(30°),0).
    expectPoint(result.chamfer.end, 0, 10);
    expectPoint(result.chamfer.start, -10 * Math.tan(Math.PI / 6), 0);
    expect(distance({ x: 0, y: 0 }, result.chamfer.end)).toBeCloseTo(10);
    expect(distance({ x: 0, y: 0 }, result.chamfer.start)).toBeCloseTo(
      10 * Math.tan(Math.PI / 6),
    );
    const angle = angleBetween(
      subtract(result.chamfer.start, result.chamfer.end),
      subtract({ x: 0, y: 0 }, result.chamfer.end),
    );
    expect(angle).toBeCloseTo(30);
    expectPoint(result.first.end, result.chamfer.start.x, 0);
    expectPoint(result.second.start, 0, 10);
  });

  it('changes the result when the pick order changes', () => {
    const { first, second } = cornerLines();
    const result = angularChamferLinePair(
      second,
      { x: 0, y: 50 },
      first,
      { x: -50, y: 0 },
      10,
      30,
      'layer-active',
      ids(),
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    // The horizontal line is now second: distance 10 ends at (-10,0).
    expectPoint(result.chamfer.end, -10, 0);
    expectPoint(result.chamfer.start, 0, 10 * Math.tan(Math.PI / 6));
  });

  it('lets both picks choose among the four corner sides', () => {
    const first = line('a', { x: -10, y: 0 }, { x: 10, y: 0 });
    const second = line('b', { x: 0, y: -10 }, { x: 0, y: 10 });
    for (const [firstX, secondY] of [
      [5, 5],
      [-5, 5],
      [-5, -5],
      [5, -5],
    ] as [number, number][]) {
      const result = angularChamferLinePair(
        first,
        { x: firstX, y: 0 },
        second,
        { x: 0, y: secondY },
        2,
        45,
        'layer-active',
        ids(),
      );
      expect(result.ok).toBe(true);
      if (!result.ok) continue;
      expectPoint(result.chamfer.start, Math.sign(firstX) * 2, 0);
      expectPoint(result.chamfer.end, 0, Math.sign(secondY) * 2);
    }
  });

  it('takes the line body side for picks exactly on the corner', () => {
    const { first, second } = cornerLines();
    const result = angularChamferLinePair(
      first,
      { x: 0, y: 0 },
      second,
      { x: 0, y: 0 },
      10,
      30,
      'layer-active',
      ids(),
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expectPoint(result.chamfer.start, -10 * Math.tan(Math.PI / 6), 0);
    expectPoint(result.chamfer.end, 0, 10);
  });

  it('trims and extends beyond the finite input segments', () => {
    const first = line('a', { x: 0, y: 0 }, { x: 4, y: 0 });
    const second = line('b', { x: 10, y: 3 }, { x: 10, y: 8 });
    const result = angularChamferLinePair(
      first,
      { x: 2, y: 0 },
      second,
      { x: 10, y: 5 },
      2,
      45,
      'layer-active',
      ids(),
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    // Supporting lines cross at (10,0), outside both finite segments.
    expectPoint(result.first.start, 0, 0);
    expectPoint(result.first.end, 8, 0);
    expectPoint(result.second.start, 10, 2);
    expectPoint(result.second.end, 10, 8);
    expectPoint(result.chamfer.start, 8, 0);
    expectPoint(result.chamfer.end, 10, 2);
  });

  it('preserves ids, layers, styles and the input objects', () => {
    const first = line(
      'a',
      { x: -100, y: 0 },
      { x: 0, y: 0 },
      {
        layerId: 'layer-7',
        color: '#ff0000',
        lineWidth: 3,
        lineStyle: 'dashed',
        groupId: 'group-1',
      },
    );
    const second = line(
      'b',
      { x: 0, y: 0 },
      { x: 0, y: 100 },
      { layerId: 'layer-8', color: '#00ff00' },
    );
    const snapshot = JSON.stringify([first, second]);
    const result = chamferCorner(first, second);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.first).toMatchObject({
      id: 'a',
      layerId: 'layer-7',
      color: '#ff0000',
      lineWidth: 3,
      lineStyle: 'dashed',
      groupId: 'group-1',
    });
    expect(result.second).toMatchObject({
      id: 'b',
      layerId: 'layer-8',
      color: '#00ff00',
    });
    expect(result.chamfer).toMatchObject({
      id: 'angular-chamfer-1',
      layerId: 'layer-active',
      type: 'line',
    });
    expect(JSON.stringify([first, second])).toBe(snapshot);
  });

  it.each([0, -1, Number.NaN, Number.POSITIVE_INFINITY])(
    'rejects invalid distance %s',
    (chamferDistance) => {
      const { first, second } = cornerLines();
      expect(chamferCorner(first, second, chamferDistance)).toEqual({
        ok: false,
        reason: 'invalidDistance',
      });
    },
  );

  it.each([0, -10, 180, Number.NaN, Number.POSITIVE_INFINITY])(
    'rejects invalid angle %s',
    (angle) => {
      const { first, second } = cornerLines();
      expect(chamferCorner(first, second, 10, angle)).toEqual({
        ok: false,
        reason: 'invalidAngle',
      });
    },
  );

  it('rejects an angle that cannot close the picked corner triangle', () => {
    const { first, second } = cornerLines();
    // The picked rays form 90 degrees, so the second-line angle must be < 90.
    expect(chamferCorner(first, second, 10, 90)).toEqual({
      ok: false,
      reason: 'invalidAngle',
    });
    expect(chamferCorner(first, second, 10, 120)).toEqual({
      ok: false,
      reason: 'invalidAngle',
    });
  });

  it('rejects parallel, coincident and degenerate lines', () => {
    const first = line('a', { x: 0, y: 0 }, { x: 10, y: 0 });
    const parallel = line('b', { x: 0, y: 5 }, { x: 10, y: 5 });
    const coincident = line('c', { x: 2, y: 0 }, { x: 8, y: 0 });
    const zero = line('d', { x: 5, y: 5 }, { x: 5, y: 5 });
    const pick = { x: 5, y: 0 };
    for (const second of [parallel, coincident])
      expect(
        angularChamferLinePair(
          first,
          pick,
          second,
          pick,
          2,
          45,
          'layer-active',
          ids(),
        ),
      ).toEqual({ ok: false, reason: 'parallel' });
    expect(
      angularChamferLinePair(
        first,
        pick,
        zero,
        { x: 5, y: 5 },
        2,
        45,
        'layer-active',
        ids(),
      ),
    ).toEqual({ ok: false, reason: 'degenerate' });
  });

  it('rejects distances reaching past the far endpoint as tooLarge', () => {
    // Corner at (20,0); both chamfer points would cross the stationary
    // endpoints and flip the lines without the guard.
    const first = line('a', { x: 0, y: 0 }, { x: 10, y: 0 });
    const second = line('b', { x: 20, y: -10 }, { x: 20, y: 10 });
    const tooLarge = angularChamferLinePair(
      first,
      { x: 5, y: 0 },
      second,
      { x: 20, y: 5 },
      25,
      45,
      'layer-active',
      ids(),
    );
    expect(tooLarge).toEqual({ ok: false, reason: 'tooLarge' });
    // Same corner with a distance that stays inside both segments still works.
    const ok = angularChamferLinePair(
      first,
      { x: 5, y: 0 },
      second,
      { x: 20, y: 5 },
      5,
      45,
      'layer-active',
      ids(),
    );
    expect(ok.ok).toBe(true);
  });

  it('keeps dimension anchors attached to the moved line endpoints', () => {
    const { first, second } = cornerLines();
    const result = chamferCorner(first, second);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const anchor: DimensionAnchorRef = {
      entityId: first.id,
      anchorType: 'endpoint_end',
      fallbackPoint: { x: 0, y: 0 },
    };
    const dimension: DimensionEntityData = {
      id: 'dimension',
      layerId: 'layer-dimensions',
      type: 'dimension_aligned',
      anchor1: anchor,
      anchor2: {
        entityId: '',
        anchorType: 'endpoint_start',
        fallbackPoint: { x: -100, y: 0 },
      },
      offsetDistance: 5,
    };
    const entities = [result.first, result.second, result.chamfer];
    const [kept] = dimensionsWithTargets([dimension], entities, [
      first,
      second,
    ]);
    expect(kept).toMatchObject({ anchor1: anchor });
    expectPoint(resolveAnchor(anchor, entities), result.chamfer.start.x, 0);
  });

  it('reports corner ends that replace an existing connector', () => {
    const first = line('a', { x: -100, y: 0 }, { x: -6, y: 0 });
    const second = line('b', { x: 0, y: 8 }, { x: 0, y: 100 });
    const oldConnector = line(
      'old',
      { x: -6, y: 0 },
      { x: 0, y: 8 },
      {
        cornerConnector: true,
      },
    );
    const result = chamferCorner(first, second);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expectPoint(result.cornerEnds[0], -6, 0);
    expectPoint(result.cornerEnds[1], 0, 8);
    const connector = cornerConnector(
      [first, second, oldConnector],
      result.cornerEnds[0],
      result.cornerEnds[1],
      [first.id, second.id],
    );
    expect(connector?.id).toBe('old');
    const updated = new Map([
      [result.first.id, result.first],
      [result.second.id, result.second],
    ]);
    const next = [first, second, oldConnector]
      .filter((entity) => entity.id !== connector?.id)
      .map((entity) => updated.get(entity.id) ?? entity)
      .concat(result.chamfer);
    expect(next.map((entity) => entity.id)).toEqual([
      'a',
      'b',
      'angular-chamfer-1',
    ]);
  });

  it('restores the complete initial state with one undo', () => {
    const { first, second } = cornerLines();
    const beforeEntities = [first, second];
    const before = JSON.stringify(beforeEntities);
    const history = new DocumentHistory();
    history.record(before);
    const result = chamferCorner(first, second);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const after = JSON.stringify([result.first, result.second, result.chamfer]);
    const restored = history.undo(after);
    expect(restored).toBe(before);
    expect(JSON.parse(restored!)).toEqual(beforeEntities);
    expect(history.canUndo).toBe(false);
  });
});

describe('angularChamferLinePair noTrim (Graphite Ctrl/Option = No trim)', () => {
  it('keeps both lines at full length and only creates the chamfer line', () => {
    const first = line('a', { x: 0, y: 0 }, { x: 10, y: 0 });
    const second = line('b', { x: 10, y: 0 }, { x: 10, y: 10 });
    const result = angularChamferLinePair(
      first,
      { x: 5, y: 0 },
      second,
      { x: 10, y: 5 },
      2,
      45,
      'layer-0',
      ids(),
      true,
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.first).toEqual(first);
    expect(result.second).toEqual(second);
    expect(result.chamfer.cornerConnector).toBe(true);
    // 45° at a right-angle corner: both chamfer points are 2 from (10,0).
    expectPoint(result.chamfer.start, 8, 0);
    expectPoint(result.chamfer.end, 10, 2);
    expect(result.cornerEnds).toEqual([
      { x: 8, y: 0 },
      { x: 10, y: 2 },
    ]);
  });
});
