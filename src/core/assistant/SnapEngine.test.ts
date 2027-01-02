import { describe, expect, it } from 'vitest';
import { SnapEngine } from './SnapEngine';
import type { GeometryEntityData } from '../storage/DocumentSchema';

const line = (
  id: string,
  start: { x: number; y: number },
  end: { x: number; y: number },
): GeometryEntityData => ({ id, layerId: 'layer-0', type: 'line', start, end });

describe('SnapEngine', () => {
  it('uses the priority hierarchy and supports snap filters', () => {
    const engine = new SnapEngine();
    const entities = [
      line('horizontal', { x: -10, y: 0 }, { x: 10, y: 0 }),
      line('vertical', { x: 0, y: -10 }, { x: 0, y: 10 }),
    ];
    expect(engine.solve({ x: 0, y: 0 }, entities, 1, 0)?.type).toBe(
      'intersection',
    );
    expect(
      engine.solve({ x: 0, y: 0 }, entities, 1, 1, {
        filter: { intersection: false },
      })?.type,
    ).toBe('endpoint');
  });

  it('prefers the closer of grid and alignment snaps, including after retention', () => {
    const engine = new SnapEngine();
    const options = {
      anchor: { x: 0, y: 0 },
      gridSpacing: 10,
      filter: { origin: false },
    };
    expect(engine.solve({ x: 15, y: 15 }, [], 1, 0, options)?.type).toBe(
      'align',
    );
    // The same diagonal projection stays within release range, but the exact
    // grid point must win when the pointer moves perpendicular to that guide.
    expect(engine.solve({ x: 10, y: 20 }, [], 1, 1, options)).toMatchObject({
      type: 'grid',
      point: { x: 10, y: 20 },
    });
    expect(engine.solve({ x: 14, y: 14 }, [], 1, 2, options)?.type).toBe(
      'align',
    );
    expect(engine.solve({ x: 10, y: 0 }, [], 1, 3, options)).toMatchObject({
      type: 'grid',
      point: { x: 10, y: 0 },
    });

    const shiftEngine = new SnapEngine();
    expect(
      shiftEngine.solve({ x: 10, y: 20 }, [], 1, 0, {
        ...options,
        shiftHeld: true,
      })?.type,
    ).toBe('align');
    expect(
      new SnapEngine().solve({ x: 1, y: 1 }, [], 1, 0, { gridSpacing: 10 })
        ?.type,
    ).toBe('origin');
  });

  it('prefers grid over active X and Y anchor guides', () => {
    const options = {
      anchor: { x: 0, y: 0 },
      gridSpacing: 10,
      filter: { origin: false },
    };
    const drawingOptions = { ...options, preferGridOnAxisGuide: true };
    const solve = (point: { x: number; y: number }, now: number) =>
      new SnapEngine().solve(point, [], 1, now, drawingOptions);

    expect(solve({ x: 13, y: 0 }, 0)).toMatchObject({
      type: 'grid',
      point: { x: 10, y: 0 },
    });
    expect(solve({ x: 0, y: 13 }, 1)).toMatchObject({
      type: 'grid',
      point: { x: 0, y: 10 },
    });
    expect(
      new SnapEngine().solve({ x: 113, y: 103 }, [], 1, 2, {
        ...drawingOptions,
        anchor: { x: 103, y: 103 },
      }),
    ).toMatchObject({
      type: 'grid',
      point: { x: 110, y: 100 },
    });
    expect(solve({ x: 14, y: 14 }, 3)?.type).toBe('align');
    expect(
      new SnapEngine().solve({ x: 13, y: 0 }, [], 1, 3, options)?.type,
    ).toBe('align');
    expect(
      new SnapEngine().solve({ x: 13, y: 0 }, [], 1, 4, {
        ...drawingOptions,
        shiftHeld: true,
      })?.type,
    ).toBe('align');
  });

  it('does not let a retained alignment hide a current endpoint snap', () => {
    const engine = new SnapEngine();
    const target = line('target', { x: 10, y: 20 }, { x: 10, y: 20 });
    const options = {
      anchor: { x: 0, y: 0 },
      gridSpacing: 0,
      filter: { origin: false },
    };
    expect(engine.solve({ x: 20, y: 10 }, [target], 1, 0, options)?.type).toBe(
      'align',
    );
    expect(
      engine.solve({ x: 10, y: 20 }, [target], 1, 1, options),
    ).toMatchObject({
      type: 'endpoint',
      point: { x: 10, y: 20 },
      entityIds: ['target'],
    });
  });

  it('uses 12px capture and 14px release by default', () => {
    const engine = new SnapEngine();
    const pointEntity = [line('point', { x: 0, y: 0 }, { x: 0, y: 0 })];
    const options = { filter: { grid: false, origin: false } };
    expect(engine.solve({ x: 0, y: 0 }, pointEntity, 1, 0, options)?.type).toBe(
      'endpoint',
    );
    expect(
      engine.solve({ x: 13, y: 0 }, pointEntity, 1, 1, options)?.type,
    ).toBe('endpoint');
    expect(
      engine.solve({ x: 15, y: 0 }, pointEntity, 1, 2, options),
    ).toBeNull();

    const fresh = new SnapEngine();
    expect(fresh.solve({ x: 13, y: 0 }, pointEntity, 1, 0, options)).toBeNull();
  });

  it('derives capture 4 and release 6 from a custom hit radius', () => {
    const pointEntity = [line('point', { x: 0, y: 0 }, { x: 0, y: 0 })];
    const options = {
      hitRadiusPx: 4,
      filter: { grid: false, origin: false },
    };
    const engine = new SnapEngine();
    expect(engine.solve({ x: 0, y: 0 }, pointEntity, 1, 0, options)?.type).toBe(
      'endpoint',
    );
    expect(engine.solve({ x: 5, y: 0 }, pointEntity, 1, 1, options)?.type).toBe(
      'endpoint',
    );
    expect(engine.solve({ x: 7, y: 0 }, pointEntity, 1, 2, options)).toBeNull();

    const fresh = new SnapEngine();
    expect(fresh.solve({ x: 5, y: 0 }, pointEntity, 1, 0, options)).toBeNull();
    expect(fresh.solve({ x: 4, y: 0 }, pointEntity, 1, 1, options)?.type).toBe(
      'endpoint',
    );
  });

  it('keeps the configured radius in screen pixels when zoom changes', () => {
    const pointEntity = [line('point', { x: 0, y: 0 }, { x: 0, y: 0 })];
    const options = {
      hitRadiusPx: 4,
      filter: { grid: false, origin: false },
    };
    expect(
      new SnapEngine().solve({ x: 2, y: 0 }, pointEntity, 2, 0, options)?.type,
    ).toBe('endpoint');
    expect(
      new SnapEngine().solve({ x: 2.01, y: 0 }, pointEntity, 2, 0, options),
    ).toBeNull();
  });

  it('uses the configured radius for wake points and align release', () => {
    const pointEntity = [line('point', { x: 0, y: 0 }, { x: 0, y: 0 })];
    const options = {
      hitRadiusPx: 4,
      filter: { grid: false, origin: false },
    };
    const wakeEngine = new SnapEngine();
    wakeEngine.solve({ x: 5, y: 0 }, pointEntity, 1, 0, options);
    wakeEngine.solve({ x: 5, y: 0 }, pointEntity, 1, 400, options);
    expect(wakeEngine.getWakePoints()).toHaveLength(0);
    wakeEngine.solve({ x: 4, y: 0 }, pointEntity, 1, 500, options);
    wakeEngine.solve({ x: 4, y: 0 }, pointEntity, 1, 900, options);
    expect(wakeEngine.getWakePoints()).toHaveLength(1);

    const alignEngine = new SnapEngine();
    alignEngine.solve({ x: 0, y: 0 }, pointEntity, 1, 0, options);
    alignEngine.solve({ x: 0, y: 0 }, pointEntity, 1, 300, options);
    const alignOptions = {
      ...options,
      filter: { ...options.filter, endpoint: false },
    };
    expect(
      alignEngine.solve({ x: 100, y: 5 }, pointEntity, 1, 301, alignOptions),
    ).toBeNull();
    expect(
      alignEngine.solve({ x: 100, y: 5 }, pointEntity, 1, 302, {
        ...alignOptions,
        shiftHeld: true,
      }),
    ).toMatchObject({ type: 'align', point: { x: 100, y: 0 } });
  });

  it('disables proximity snapping at zero and clears transient state', () => {
    const engine = new SnapEngine();
    const pointEntity = [line('point', { x: 0, y: 0 }, { x: 0, y: 0 })];
    const options = { filter: { grid: false, origin: false } };
    engine.solve({ x: 0, y: 0 }, pointEntity, 1, 0, options);
    engine.solve({ x: 0, y: 0 }, pointEntity, 1, 300, options);
    expect(engine.getWakePoints()).toHaveLength(1);

    expect(
      engine.solve({ x: 0, y: 0 }, pointEntity, 1, 301, {
        ...options,
        hitRadiusPx: 0,
      }),
    ).toBeNull();
    expect(engine.getWakePoints()).toHaveLength(0);
    expect(engine.getConstructionLines()).toHaveLength(0);
    // The cleared previous snap must not survive through the default release radius.
    expect(
      engine.solve({ x: 13, y: 0 }, pointEntity, 1, 302, options),
    ).toBeNull();

    expect(
      engine.solve({ x: 5, y: 3 }, [], 1, 303, {
        hitRadiusPx: 0,
        lockedConstraint: {
          type: 'perpendicular',
          origin: { x: 0, y: 0 },
          direction: { x: 1, y: 0 },
          entityId: 'base',
        },
      }),
    ).toMatchObject({
      type: 'perpendicular',
      point: { x: 5, y: 0 },
      screenDistance: 3,
    });
    expect(
      engine.solve({ x: 0, y: 0 }, pointEntity, 1, 304, {
        hitRadiusPx: 0,
        snapOverride: 'endpoint',
      }),
    ).toMatchObject({ type: 'endpoint', point: { x: 0, y: 0 } });
    expect(
      engine.solve({ x: 1, y: 0 }, pointEntity, 1, 305, {
        hitRadiusPx: 0,
        snapOverride: 'endpoint',
      }),
    ).toBeNull();
    expect(engine.getWakePoints()).toHaveLength(0);
    // Explicit constraints at zero do not become retained proximity snaps.
    expect(
      engine.solve({ x: 13, y: 0 }, pointEntity, 1, 306, options),
    ).toBeNull();
  });

  it('wakes hovered snap points after 300ms and keeps the last eight', () => {
    const engine = new SnapEngine();
    const entities = Array.from({ length: 11 }, (_, index) =>
      line(`point-${index}`, { x: index * 10, y: 0 }, { x: index * 10, y: 0 }),
    );
    engine.solve({ x: 0, y: 0 }, entities, 1, 100);
    expect(engine.getWakePoints()).toHaveLength(0);
    engine.solve({ x: 0, y: 0 }, entities, 1, 399);
    expect(engine.getWakePoints()).toHaveLength(0);
    engine.solve({ x: 0, y: 0 }, entities, 1, 400);
    expect(engine.getWakePoints()).toHaveLength(1);
    expect(engine.getConstructionLines()).toHaveLength(2);

    for (const [index, x] of [10, 20, 30, 40, 50, 60, 70, 80, 90].entries()) {
      engine.solve({ x, y: 0 }, entities, 1, 500 + index * 400);
      engine.solve({ x, y: 0 }, entities, 1, 800 + index * 400);
    }
    expect(engine.getWakePoints()).toHaveLength(8);
    expect(engine.getWakePoints()[0]?.point.x).not.toBe(0);
  });

  it('generates virtual intersections between active construction lines', () => {
    const engine = new SnapEngine();
    const entities = [
      line('first', { x: 0, y: 0 }, { x: 1, y: 0 }),
      line('second', { x: 10, y: 10 }, { x: 11, y: 10 }),
    ];
    engine.solve({ x: 0, y: 0 }, entities, 1, 0);
    engine.solve({ x: 0, y: 0 }, entities, 1, 300);
    engine.solve({ x: 10, y: 10 }, entities, 1, 400);
    engine.solve({ x: 10, y: 10 }, entities, 1, 700);
    expect(engine.solve({ x: 10, y: 0 }, entities, 2, 800)).toMatchObject({
      type: 'intersection',
      point: { x: 10, y: 0 },
    });
  });

  it('adds alignment and creation guides through the active tool anchor', () => {
    const lines = new SnapEngine().getConstructionLines({ x: 3, y: 4 });
    expect(lines).toHaveLength(4);
    expect(lines.map((line) => line.angle)).toEqual([
      0,
      Math.PI / 2,
      Math.PI / 4,
      -Math.PI / 4,
    ]);
    expect(
      lines.every((line) => line.origin.x === 3 && line.origin.y === 4),
    ).toBe(true);
  });

  it('extends the inferred-line capture range while shift lock is held', () => {
    const engine = new SnapEngine();
    const entities = [line('reference', { x: 0, y: 0 }, { x: 1, y: 0 })];
    engine.solve({ x: 0, y: 0 }, entities, 1, 0);
    engine.solve({ x: 0, y: 0 }, entities, 1, 300);
    expect(
      engine.solve({ x: 100, y: 13 }, entities, 1, 301, {
        filter: { grid: false },
      })?.type,
    ).toBeUndefined();
    expect(
      engine.solve({ x: 100, y: 13 }, entities, 1, 302, {
        shiftHeld: true,
        filter: { grid: false },
      }),
    ).toMatchObject({ type: 'align', point: { x: 100, y: 0 } });
  });

  it('snaps to the origin when the cursor is near it', () => {
    const engine = new SnapEngine();
    const entities = [line('far', { x: 100, y: 100 }, { x: 110, y: 110 })];
    expect(
      engine.solve({ x: 1, y: 1 }, entities, 1, 0, { filter: { grid: false } }),
    ).toMatchObject({ type: 'origin', point: { x: 0, y: 0 } });
  });

  it('accepts custom base and anchor angles for construction lines', () => {
    const engine = new SnapEngine();
    const lines = engine.getConstructionLines(
      { x: 3, y: 4 },
      [0, Math.PI / 3],
      [Math.PI / 6],
    );
    expect(lines.map((line) => line.angle)).toEqual([
      0,
      Math.PI / 3,
      Math.PI / 6,
    ]);
    expect(
      lines.every((line) => line.origin.x === 3 && line.origin.y === 4),
    ).toBe(true);
  });

  it('keeps edge-inferred guides when custom base angles are given', () => {
    const engine = new SnapEngine();
    const entities = [line('diag', { x: 0, y: 0 }, { x: 10, y: 10 })];
    engine.solve({ x: 0, y: 0 }, entities, 1, 0);
    engine.solve({ x: 0, y: 0 }, entities, 1, 300);
    const lines = engine.getConstructionLines(undefined, [Math.PI / 6]);
    expect(lines.map((line) => line.angle)).toEqual([
      Math.PI / 6,
      Math.PI / 4,
      Math.PI / 4 + Math.PI / 2,
    ]);
  });

  it('passes custom angles from solve options into construction candidates', () => {
    const engine = new SnapEngine();
    const entities = [line('diag', { x: 0, y: 0 }, { x: 10, y: 10 })];
    engine.solve({ x: 0, y: 0 }, entities, 1, 0);
    engine.solve({ x: 0, y: 0 }, entities, 1, 300);
    const cursor = { x: 100, y: 100 * Math.tan(Math.PI / 6) };
    const result = engine.solve(cursor, entities, 1, 301, {
      baseAngles: [Math.PI / 6],
      filter: {
        grid: false,
        intersection: false,
        endpoint: false,
        midpoint: false,
      },
    });
    expect(result?.type).toBe('align');
    expect(result?.point.x).toBeCloseTo(cursor.x, 5);
    expect(result?.point.y).toBeCloseTo(cursor.y, 5);
  });

  it('infers parallel and perpendicular guides from the hovered edge', () => {
    const engine = new SnapEngine();
    const entities = [line('diag', { x: 0, y: 0 }, { x: 10, y: 10 })];
    engine.solve({ x: 0, y: 0 }, entities, 1, 0);
    engine.solve({ x: 0, y: 0 }, entities, 1, 300);
    const lines = engine.getConstructionLines();
    expect(lines).toHaveLength(4);
    expect(lines.map((line) => line.angle)).toEqual([
      0,
      Math.PI / 2,
      Math.PI / 4,
      Math.PI / 4 + Math.PI / 2,
    ]);
  });

  it('offers on-segment and percent snaps along rectangle edges', () => {
    const engine = new SnapEngine();
    const entities: GeometryEntityData[] = [
      {
        id: 'rect',
        layerId: 'layer-0',
        type: 'rectangle',
        origin: { x: 0, y: 0 },
        width: 10,
        height: 10,
        rotation: 0,
      },
    ];
    // Bottom edge (0,0)-(10,0): 25% point is (2.5, 0), projection of (5, 3) is (5, 0).
    expect(
      engine.solve({ x: 2.5, y: 0.5 }, entities, 1, 0, {
        snapOverride: 'percent',
        percentPoint: 0.25,
      }),
    ).toMatchObject({
      type: 'percent',
      point: { x: 2.5, y: 0 },
      entityIds: ['rect'],
    });
    expect(
      engine.solve({ x: 5, y: 3 }, entities, 1, 0, { snapOverride: 'on' }),
    ).toMatchObject({ type: 'on', point: { x: 5, y: 0 }, entityIds: ['rect'] });
  });

  it('caps pairwise tests to the nearest entities when many are in range', () => {
    const engine = new SnapEngine();
    const entities: GeometryEntityData[] = [
      line('tall', { x: 0.5, y: -0.5 }, { x: 0.5, y: 11.5 }),
      ...Array.from({ length: 99 }, (_, index) =>
        line(
          `short-${index}`,
          { x: 2 + index * 0.08, y: -0.5 },
          { x: 2 + index * 0.08, y: 0.5 },
        ),
      ),
      // 101st nearest by bounds distance; crosses 'tall' at (0.5, 11), inside the snap radius.
      line('far', { x: -1, y: 11 }, { x: 1, y: 11 }),
    ];
    const result = engine.solve({ x: 0, y: 0 }, entities, 1, 0, {
      showConstructionLines: false,
      filter: {
        vertex: false,
        midpoint: false,
        center: false,
        quadrant: false,
        perpendicular: false,
        tangent: false,
        align: false,
        on: false,
        percent: false,
        origin: false,
        grid: false,
      },
    });
    // Without the cap, 'far' would add an intersection snap (highest priority) at (0.5, 11).
    expect(result?.type).toBe('endpoint');
    expect(result?.entityIds).toEqual(['tall']);
    expect(result?.point).toEqual({ x: 0.5, y: -0.5 });
  });

  it('caps pairwise segment tests for a huge polyline', () => {
    const vertices = Array.from({ length: 502 }, (_, index) => ({
      x: index % 2 === 0 ? -1 : 1,
      y: 0,
    }));
    vertices[501] = { x: -1, y: 1 };
    const polyline: GeometryEntityData = {
      id: 'huge',
      layerId: 'layer-0',
      type: 'polyline',
      vertices,
      closed: false,
    };
    const reference = line('reference', { x: -2, y: 0 }, { x: 2, y: 0 });
    const result = new SnapEngine().solve(
      { x: -1, y: 0 },
      [reference, polyline],
      1,
      0,
      {
        showConstructionLines: false,
        filter: {
          vertex: false,
          midpoint: false,
          center: false,
          quadrant: false,
          endpoint: false,
          perpendicular: false,
          tangent: false,
          align: false,
          on: false,
          percent: false,
          origin: false,
          grid: false,
        },
      },
    );
    // The crossing segment is segment 501 and falls outside the 500-segment cap.
    expect(result).toBeNull();
  });

  it('finds perpendicular and tangent references from an active anchor', () => {
    const engine = new SnapEngine();
    const entities: GeometryEntityData[] = [
      line('base', { x: -20, y: 5 }, { x: 10, y: 5 }),
      {
        id: 'circle',
        layerId: 'layer-0',
        type: 'circle',
        center: { x: 10, y: 0 },
        radius: 5,
      },
    ];
    expect(
      engine.solve({ x: 0, y: 0 }, entities, 1, 0, {
        anchor: { x: 0, y: 0 },
        filter: {
          intersection: false,
          endpoint: false,
          midpoint: false,
          center: false,
          quadrant: false,
        },
      }),
    ).toMatchObject({
      type: 'perpendicular',
      point: { x: 0, y: 5 },
    });
    expect(
      engine.solve({ x: 7.5, y: 4.3301270189 }, entities, 1, 1, {
        anchor: { x: 0, y: 0 },
        filter: {
          intersection: false,
          endpoint: false,
          midpoint: false,
          center: false,
          quadrant: false,
          perpendicular: false,
        },
      })?.type,
    ).toBe('tangent');
  });

  it('finds intersections among many segments and ignores crossing lines outside the segments', () => {
    const engine = new SnapEngine();
    const onlyIntersections = {
      endpoint: false,
      vertex: false,
      midpoint: false,
      center: false,
      quadrant: false,
      perpendicular: false,
      tangent: false,
      align: false,
      on: false,
      percent: false,
      origin: false,
      grid: false,
    } as const;
    // A vertical line crossing a grid of horizontal lines.
    const horizontals = Array.from({ length: 20 }, (_, index) =>
      line(`h-${index}`, { x: -10, y: index * 10 }, { x: 10, y: index * 10 }),
    );
    const vertical = line('v', { x: 0, y: -10 }, { x: 0, y: 200 });
    const hit = engine.solve(
      { x: 0, y: 50 },
      [vertical, ...horizontals],
      1,
      0,
      { filter: onlyIntersections, showConstructionLines: false },
    );
    expect(hit?.type).toBe('intersection');
    expect(hit?.point).toEqual({ x: 0, y: 50 });

    // The lines cross at (2, 0), but both finite segments end before that.
    const disjoint = engine.solve(
      { x: 2, y: 0 },
      [
        line('a', { x: 0, y: 0 }, { x: 1, y: 0 }),
        line('b', { x: 2, y: -1 }, { x: 2, y: 1 }),
      ],
      1,
      0,
      { filter: onlyIntersections, showConstructionLines: false },
    );
    expect(disjoint).toBeNull();
  });

  it('finds intersection snaps on guides whose wake point is far from the cursor', () => {
    const engine = new SnapEngine();
    const entities = [
      // Horizontal edge far from the world origin; hovering its endpoint
      // wakes guides through (200000, 10), including one along y=10.
      line('far', { x: 200000, y: 10 }, { x: 200001, y: 10 }),
      // Vertical segment near the world origin crossing that guide at (5, 10).
      line('cross', { x: 5, y: -10 }, { x: 5, y: 20 }),
    ];
    const onlyIntersections = {
      endpoint: false,
      vertex: false,
      midpoint: false,
      center: false,
      quadrant: false,
      perpendicular: false,
      tangent: false,
      align: false,
      on: false,
      percent: false,
      origin: false,
      grid: false,
    } as const;
    engine.solve({ x: 200000, y: 10 }, entities, 1, 0, {
      filter: onlyIntersections,
    });
    engine.solve({ x: 200000, y: 10 }, entities, 1, 300, {
      filter: onlyIntersections,
    });
    expect(engine.getWakePoints()).toHaveLength(1);
    // The guide through (200000, 10) must still reach the segment at x=5.
    const result = engine.solve({ x: 5, y: 0 }, entities, 1, 301, {
      filter: onlyIntersections,
    });
    expect(result).toMatchObject({
      type: 'intersection',
      point: { x: 5, y: 10 },
    });
  });
});
