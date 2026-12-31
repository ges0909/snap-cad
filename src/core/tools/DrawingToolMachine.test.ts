import { describe, expect, it } from 'vitest';
import { DrawingToolMachine, MAX_POLYGON_SIDES } from './DrawingToolMachine';

describe('DrawingToolMachine', () => {
  it('creates independent line entities from successive clicks', () => {
    const machine = new DrawingToolMachine();
    expect(machine.click({ x: 1, y: 2 }, 'layer-0', 'line-1')).toBeNull();
    expect(machine.click({ x: 4, y: 6 }, 'layer-0', 'line-1')).toEqual({
      id: 'line-1',
      layerId: 'layer-0',
      type: 'line',
      start: { x: 1, y: 2 },
      end: { x: 4, y: 6 },
    });
    expect(machine.isActive).toBe(false);
    expect(machine.click({ x: 8, y: 6 }, 'layer-0', 'line-2')).toBeNull();
    expect(machine.click({ x: 12, y: 6 }, 'layer-0', 'line-2')).toEqual({
      id: 'line-2',
      layerId: 'layer-0',
      type: 'line',
      start: { x: 8, y: 6 },
      end: { x: 12, y: 6 },
    });
  });

  it('creates a point (zero-length line) when the line tool is clicked twice in the same spot', () => {
    const machine = new DrawingToolMachine();
    machine.click({ x: 5, y: 5 }, 'layer-0', 'line-1');
    expect(machine.click({ x: 5, y: 5 }, 'layer-0', 'line-1')).toEqual({
      id: 'line-1',
      layerId: 'layer-0',
      type: 'line',
      start: { x: 5, y: 5 },
      end: { x: 5, y: 5 },
    });
    expect(machine.isActive).toBe(false);
  });

  it('still ignores repeated clicks for chains instead of zero-length segments', () => {
    const machine = new DrawingToolMachine();
    machine.setTool('polyline');
    machine.click({ x: 5, y: 5 }, 'layer-0', 'poly-1');
    expect(machine.click({ x: 5, y: 5 }, 'layer-0', 'poly-1')).toBeNull();
    expect(machine.pointCount).toBe(1);
    expect(machine.click({ x: 8, y: 5 }, 'layer-0', 'poly-1')).toMatchObject({
      type: 'polyline',
    });
  });

  it('rejects three-click arcs with zero sweep', () => {
    const machine = new DrawingToolMachine();
    machine.setTool('arc');
    machine.click({ x: 0, y: 0 }, 'layer-0', 'arc-1');
    machine.click({ x: 10, y: 0 }, 'layer-0', 'arc-1');
    expect(machine.click({ x: 20, y: 0 }, 'layer-0', 'arc-1')).toBeNull();
  });

  it('previews rectangles and builds their positive dimensions in any drag direction', () => {
    const machine = new DrawingToolMachine();
    machine.setTool('rectangle');
    machine.click({ x: 5, y: 5 }, 'layer-0', 'rect-1');
    machine.updateCursor({ x: -5, y: -2 });
    expect(machine.preview('layer-0')).toMatchObject({
      type: 'rectangle',
      origin: { x: -5, y: -2 },
      width: 10,
      height: 7,
    });
  });

  it('commits exact line length and angle', () => {
    const machine = new DrawingToolMachine();
    machine.click({ x: 0, y: 0 }, 'layer-0', 'line-1');
    machine.updateCursor({ x: 0, y: 5 });
    expect(
      machine.commitExact({ length: 10, angle: 0 }, 'layer-0', 'line-1'),
    ).toMatchObject({ end: { x: 10, y: 0 } });
    expect(machine.isActive).toBe(false);
  });

  it('commits a typed length of 0 as a point (Graphite Ch. 7)', () => {
    const machine = new DrawingToolMachine();
    machine.click({ x: 3, y: 4 }, 'layer-0', 'line-1');
    machine.updateCursor({ x: 3, y: 9 });
    expect(
      machine.commitExact({ length: 0 }, 'layer-0', 'line-1'),
    ).toMatchObject({
      type: 'line',
      start: { x: 3, y: 4 },
      end: { x: 3, y: 4 },
    });
  });

  it('commits exact circle diameter and supports three point arcs', () => {
    const machine = new DrawingToolMachine();
    machine.setTool('circle');
    machine.click({ x: 0, y: 0 }, 'layer-0', 'circle-1');
    expect(
      machine.commitExact({ diameter: 20 }, 'layer-0', 'circle-1'),
    ).toMatchObject({ type: 'circle', radius: 10 });
    machine.setTool('arc');
    machine.click({ x: 0, y: 0 }, 'layer-0', 'arc-1');
    machine.click({ x: 10, y: 0 }, 'layer-0', 'arc-1');
    expect(machine.click({ x: 0, y: 10 }, 'layer-0', 'arc-1')).toMatchObject({
      type: 'arc',
      radius: 10,
      startAngle: 0,
      endAngle: Math.PI / 2,
    });
  });

  it('extends one polyline entity across successive clicks', () => {
    const machine = new DrawingToolMachine();
    machine.setTool('polyline');
    machine.click({ x: 0, y: 0 }, 'layer-0', 'poly-1');
    expect(
      machine.click({ x: 5, y: 0 }, 'layer-0', 'poly-ignored'),
    ).toMatchObject({
      id: 'poly-1',
      vertices: [
        { x: 0, y: 0 },
        { x: 5, y: 0 },
      ],
    });
    expect(
      machine.click({ x: 5, y: 5 }, 'layer-0', 'poly-ignored'),
    ).toMatchObject({
      id: 'poly-1',
      vertices: [
        { x: 0, y: 0 },
        { x: 5, y: 0 },
        { x: 5, y: 5 },
      ],
    });
  });

  it('removes the last segment of a polyline chain and keeps the history', () => {
    const machine = new DrawingToolMachine();
    machine.setTool('polyline');
    machine.click({ x: 0, y: 0 }, 'layer-0', 'p1');
    machine.click({ x: 10, y: 0 }, 'layer-0', 'p1');
    machine.click({ x: 10, y: 10 }, 'layer-0', 'p1');
    expect(machine.pointCount).toBe(3);
    expect(machine.removeLastSegment()).toBe(true);
    expect(machine.getPoints()).toEqual([
      { x: 0, y: 0 },
      { x: 10, y: 0 },
    ]);
    expect(machine.removeLastSegment()).toBe(true);
    expect(machine.pointCount).toBe(1);
    expect(machine.removeLastSegment()).toBe(false);
  });

  it('previews a single line from the first point', () => {
    const machine = new DrawingToolMachine();
    machine.click({ x: 0, y: 0 }, 'layer-0', 'l1');
    machine.updateCursor({ x: 10, y: 10 });
    expect(machine.preview('layer-0')).toMatchObject({
      type: 'line',
      start: { x: 0, y: 0 },
      end: { x: 10, y: 10 },
    });
  });

  it('commits polyline segments relative to the last vertex', () => {
    const machine = new DrawingToolMachine();
    machine.setTool('polyline');
    machine.click({ x: 0, y: 0 }, 'layer-0', 'p1');
    machine.click({ x: 10, y: 0 }, 'layer-0', 'p1');
    machine.updateCursor({ x: 20, y: 0 });
    expect(
      machine.commitExact({ length: 10, angle: 0 }, 'layer-0', 'p1'),
    ).toMatchObject({
      vertices: [
        { x: 0, y: 0 },
        { x: 10, y: 0 },
        { x: 20, y: 0 },
      ],
    });
  });

  it('sets the first point from exact x/y input', () => {
    const machine = new DrawingToolMachine();
    expect(machine.commitExact({ x: 3, y: 4 }, 'layer-0', 'line-1')).toBeNull();
    expect(machine.isActive).toBe(true);
    machine.updateCursor({ x: 13, y: 4 });
    expect(
      machine.commitExact({ length: 10, angle: 0 }, 'layer-0', 'line-1'),
    ).toMatchObject({
      start: { x: 3, y: 4 },
      end: { x: 13, y: 4 },
    });
  });

  it('flips the arc direction for negative exact angles instead of the complementary arc', () => {
    const machine = new DrawingToolMachine();
    machine.setTool('arc');
    machine.click({ x: 0, y: 0 }, 'layer-0', 'arc-1');
    machine.updateCursor({ x: 10, y: 0 });
    expect(
      machine.commitExact({ radius: 10, angle: -90 }, 'layer-0', 'arc-1'),
    ).toMatchObject({
      type: 'arc',
      startAngle: 0,
      endAngle: -Math.PI / 2,
      counterClockwise: false,
    });
    machine.setTool('arc');
    machine.setArcDirection(false);
    machine.click({ x: 0, y: 0 }, 'layer-0', 'arc-2');
    machine.updateCursor({ x: 10, y: 0 });
    expect(
      machine.commitExact({ radius: 10, angle: -90 }, 'layer-0', 'arc-2'),
    ).toMatchObject({
      type: 'arc',
      startAngle: 0,
      endAngle: Math.PI / 2,
      counterClockwise: true,
    });
    machine.setTool('arc');
    machine.click({ x: 0, y: 0 }, 'layer-0', 'arc-3');
    machine.updateCursor({ x: 10, y: 0 });
    expect(
      machine.commitExact({ radius: 10, angle: 0 }, 'layer-0', 'arc-3'),
    ).toBeNull();
  });

  it('builds arcs clockwise when the direction is set', () => {
    const machine = new DrawingToolMachine();
    machine.setTool('arc');
    machine.setArcDirection(false);
    machine.click({ x: 0, y: 0 }, 'layer-0', 'arc-1');
    machine.click({ x: 10, y: 0 }, 'layer-0', 'arc-1');
    expect(machine.click({ x: 0, y: -10 }, 'layer-0', 'arc-1')).toMatchObject({
      type: 'arc',
      startAngle: 0,
      endAngle: -Math.PI / 2,
      counterClockwise: false,
    });
    machine.setTool('arc');
    machine.click({ x: 0, y: 0 }, 'layer-0', 'arc-2');
    machine.updateCursor({ x: 10, y: 0 });
    expect(
      machine.commitExact({ radius: 10, angle: 90 }, 'layer-0', 'arc-2'),
    ).toMatchObject({
      startAngle: 0,
      endAngle: -Math.PI / 2,
      counterClockwise: false,
    });
  });

  it('clamps arc sweeps of a full circle or more instead of an invisible arc', () => {
    const machine = new DrawingToolMachine();
    machine.setTool('arc');
    machine.click({ x: 0, y: 0 }, 'layer-0', 'arc-1');
    machine.updateCursor({ x: 10, y: 0 });
    const arc = machine.commitExact(
      { radius: 10, angle: 360 },
      'layer-0',
      'arc-1',
    );
    expect(arc).toMatchObject({ type: 'arc', startAngle: 0 });
    if (arc?.type !== 'arc') throw new Error('expected arc');
    const sweep = arc.endAngle - arc.startAngle;
    // Clamped just below a full circle so endAngle never coincides with startAngle.
    expect(sweep).toBeLessThan(2 * Math.PI);
    expect(sweep).toBeGreaterThan(2 * Math.PI - 0.001);

    machine.setTool('arc');
    machine.click({ x: 0, y: 0 }, 'layer-0', 'arc-2');
    machine.updateCursor({ x: 10, y: 0 });
    const wrapped = machine.commitExact(
      { radius: 10, angle: 720 },
      'layer-0',
      'arc-2',
    );
    if (wrapped?.type !== 'arc') throw new Error('expected arc');
    expect(wrapped.endAngle - wrapped.startAngle).toBeLessThan(2 * Math.PI);

    machine.setTool('arc');
    machine.click({ x: 0, y: 0 }, 'layer-0', 'arc-3');
    machine.updateCursor({ x: 10, y: 0 });
    const negative = machine.commitExact(
      { radius: 10, angle: -360 },
      'layer-0',
      'arc-3',
    );
    if (negative?.type !== 'arc') throw new Error('expected arc');
    expect(negative.counterClockwise).toBe(false);
    expect(negative.startAngle - negative.endAngle).toBeLessThan(2 * Math.PI);
  });
});

describe('Graphite arc modes', () => {
  it('builds a 3-point arc through the second point in either direction', () => {
    const machine = new DrawingToolMachine();
    machine.setTool('arc');
    machine.setArcMode('threePoint');
    machine.click({ x: 10, y: 0 }, 'layer-0', 'arc-1');
    machine.click({ x: 0, y: 10 }, 'layer-0', 'arc-1');
    expect(machine.click({ x: -10, y: 0 }, 'layer-0', 'arc-1')).toMatchObject({
      type: 'arc',
      center: { x: 0, y: 0 },
      radius: 10,
      startAngle: 0,
      endAngle: Math.PI,
      counterClockwise: true,
    });

    machine.setArcMode('threePoint');
    machine.click({ x: 10, y: 0 }, 'layer-0', 'arc-2');
    machine.click({ x: 0, y: -10 }, 'layer-0', 'arc-2');
    expect(machine.click({ x: -10, y: 0 }, 'layer-0', 'arc-2')).toMatchObject({
      type: 'arc',
      center: { x: 0, y: 0 },
      radius: 10,
      startAngle: 0,
      endAngle: Math.PI,
      counterClockwise: false,
    });

    machine.setArcMode('threePoint');
    machine.click({ x: 10, y: 0 }, 'layer-0', 'arc-3');
    machine.click({ x: 0, y: 10 }, 'layer-0', 'arc-3');
    expect(machine.click({ x: 0, y: -10 }, 'layer-0', 'arc-3')).toMatchObject({
      type: 'arc',
      startAngle: 0,
      endAngle: -Math.PI / 2,
      counterClockwise: true,
    });
  });

  it('rejects collinear and repeated-endpoint 3-point arcs', () => {
    const machine = new DrawingToolMachine();
    machine.setTool('arc');
    machine.setArcMode('threePoint');
    machine.click({ x: 0, y: 0 }, 'layer-0', 'arc-1');
    machine.click({ x: 1, y: 1 }, 'layer-0', 'arc-1');
    expect(machine.click({ x: 2, y: 2 }, 'layer-0', 'arc-1')).toBeNull();
    expect(machine.pointCount).toBe(2);
    expect(machine.click({ x: 2, y: 0 }, 'layer-0', 'arc-1')).toMatchObject({
      type: 'arc',
    });

    machine.setArcMode('threePoint');
    machine.click({ x: 1, y: 0 }, 'layer-0', 'arc-2');
    machine.click({ x: 0, y: 1 }, 'layer-0', 'arc-2');
    expect(machine.click({ x: 1, y: 0 }, 'layer-0', 'arc-2')).toBeNull();
    expect(machine.pointCount).toBe(2);
  });

  it('builds tangent arcs with the requested tangent direction', () => {
    const machine = new DrawingToolMachine();
    machine.setTool('arc');
    machine.setArcMode('tangent');
    machine.click({ x: 0, y: 0 }, 'layer-0', 'arc-1');
    machine.click({ x: 10, y: 0 }, 'layer-0', 'arc-1');
    expect(machine.click({ x: 0, y: 10 }, 'layer-0', 'arc-1')).toMatchObject({
      type: 'arc',
      center: { x: 0, y: 5 },
      radius: 5,
      startAngle: -Math.PI / 2,
      endAngle: Math.PI / 2,
      counterClockwise: true,
    });

    machine.setArcMode('tangent');
    machine.click({ x: 0, y: 0 }, 'layer-0', 'arc-2');
    machine.click({ x: 10, y: 0 }, 'layer-0', 'arc-2');
    expect(machine.click({ x: -10, y: 10 }, 'layer-0', 'arc-2')).toMatchObject({
      type: 'arc',
      center: { x: 0, y: 10 },
      radius: 10,
      startAngle: -Math.PI / 2,
      endAngle: Math.PI,
      counterClockwise: true,
    });

    machine.setArcMode('tangent');
    machine.click({ x: 0, y: 0 }, 'layer-0', 'arc-3');
    machine.click({ x: -10, y: 0 }, 'layer-0', 'arc-3');
    expect(machine.click({ x: 0, y: 10 }, 'layer-0', 'arc-3')).toMatchObject({
      type: 'arc',
      center: { x: 0, y: 5 },
      radius: 5,
      counterClockwise: false,
    });
  });

  it('rejects degenerate tangent arcs', () => {
    const machine = new DrawingToolMachine();
    machine.setTool('arc');
    machine.setArcMode('tangent');
    machine.click({ x: 0, y: 0 }, 'layer-0', 'arc-1');
    expect(machine.click({ x: 0, y: 0 }, 'layer-0', 'arc-1')).toBeNull();

    machine.setArcMode('tangent');
    machine.click({ x: 0, y: 0 }, 'layer-0', 'arc-2');
    machine.click({ x: 10, y: 0 }, 'layer-0', 'arc-2');
    expect(machine.click({ x: 0, y: 0 }, 'layer-0', 'arc-2')).toBeNull();
    expect(machine.pointCount).toBe(2);
    expect(machine.click({ x: 0, y: 10 }, 'layer-0', 'arc-2')).toMatchObject({
      type: 'arc',
    });

    machine.setArcMode('tangent');
    machine.click({ x: 0, y: 0 }, 'layer-0', 'arc-3');
    machine.click({ x: 10, y: 0 }, 'layer-0', 'arc-3');
    expect(machine.click({ x: 20, y: 0 }, 'layer-0', 'arc-3')).toBeNull();
  });

  it('cancels on mode changes and follows center-arc drag direction', () => {
    const machine = new DrawingToolMachine();
    machine.setTool('arc');
    machine.click({ x: 0, y: 0 }, 'layer-0', 'arc-1');
    machine.setArcMode('threePoint');
    expect(machine.pointCount).toBe(0);
    expect(machine.arcMode).toBe('threePoint');
    machine.click({ x: 0, y: 0 }, 'layer-0', 'arc-2');
    expect(machine.inputFields).toEqual([]);

    machine.setArcMode('center');
    machine.click({ x: 0, y: 0 }, 'layer-0', 'arc-3');
    machine.click({ x: 10, y: 0 }, 'layer-0', 'arc-3');
    machine.updateCursor({ x: 0, y: -10 });
    expect(machine.preview('layer-0')).toMatchObject({
      type: 'arc',
      counterClockwise: false,
    });
  });

  it('creates a mid-point line symmetric around the center', () => {
    const machine = new DrawingToolMachine();
    machine.setTool('midPointLine');
    machine.click({ x: 5, y: 5 }, 'layer-0', 'mpl-1');
    expect(machine.click({ x: 10, y: 5 }, 'layer-0', 'mpl-1')).toEqual({
      id: 'mpl-1',
      layerId: 'layer-0',
      type: 'line',
      start: { x: 0, y: 5 },
      end: { x: 10, y: 5 },
    });
    expect(machine.isActive).toBe(false);
  });

  it('previews a mid-point line growing in both directions', () => {
    const machine = new DrawingToolMachine();
    machine.setTool('midPointLine');
    machine.click({ x: 5, y: 5 }, 'layer-0', 'mpl-1');
    machine.updateCursor({ x: 10, y: 5 });
    expect(machine.preview('layer-0')).toMatchObject({
      type: 'line',
      start: { x: 0, y: 5 },
      end: { x: 10, y: 5 },
    });
  });

  it('creates a construction line with center line style', () => {
    const machine = new DrawingToolMachine();
    machine.setTool('constructionLine');
    machine.click({ x: 0, y: 0 }, 'layer-0', 'cl-1');
    expect(machine.click({ x: 10, y: 10 }, 'layer-0', 'cl-1')).toEqual({
      id: 'cl-1',
      layerId: 'layer-0',
      type: 'line',
      start: { x: 0, y: 0 },
      end: { x: 10, y: 10 },
      lineStyle: 'center',
    });
  });

  it('creates a smart wall as a closed polyline outline', () => {
    const machine = new DrawingToolMachine();
    machine.setTool('smartWall');
    machine.click({ x: 0, y: 0 }, 'layer-0', 'sw-1');
    const result = machine.click({ x: 10, y: 0 }, 'layer-0', 'sw-1');
    expect(result).toMatchObject({
      id: 'sw-1',
      layerId: 'layer-0',
      type: 'polyline',
      closed: true,
      wallThickness: 5,
    });
    expect(result?.type === 'polyline' && result.vertices).toHaveLength(4);
    // Chaining: the tool stays active with the wall's end as the next start.
    expect(machine.isActive).toBe(true);
    expect(machine.pointCount).toBe(1);
    expect(machine.activeAnchor).toEqual({ x: 10, y: 0 });
  });

  it('chains smart walls from the previous end point', () => {
    const machine = new DrawingToolMachine();
    machine.setTool('smartWall');
    machine.setWallThickness(2);
    machine.click({ x: 0, y: 0 }, 'layer-0', 'sw-1');
    machine.click({ x: 10, y: 0 }, 'layer-0', 'sw-1');
    const second = machine.click({ x: 10, y: 10 }, 'layer-0', 'sw-2');
    expect(second).toMatchObject({
      id: 'sw-2',
      type: 'polyline',
      wallThickness: 2,
    });
    if (second?.type === 'polyline') {
      // Second wall starts where the first one ended.
      expect(second.vertices[0]).toEqual({ x: 10, y: 0 });
      expect(second.vertices[1]).toEqual({ x: 10, y: 10 });
    }
    expect(machine.activeAnchor).toEqual({ x: 10, y: 10 });
  });

  it('chains smart walls committed with exact input', () => {
    const machine = new DrawingToolMachine();
    machine.setTool('smartWall');
    machine.setWallThickness(2);
    machine.click({ x: 0, y: 0 }, 'layer-0', 'sw-1');
    const first = machine.commitExact(
      { length: 10, angle: 0 },
      'layer-0',
      'sw-1',
    );
    expect(first).toMatchObject({ type: 'polyline', wallThickness: 2 });
    expect(machine.isActive).toBe(true);
    const second = machine.commitExact(
      { length: 5, angle: 90 },
      'layer-0',
      'sw-2',
    );
    expect(second).toMatchObject({ type: 'polyline' });
    if (second?.type === 'polyline') {
      expect(second.vertices[0]).toEqual({ x: 10, y: 0 });
      expect(second.vertices[1]!.x).toBeCloseTo(10);
      expect(second.vertices[1]!.y).toBeCloseTo(5);
    }
  });

  it('commits exact length and angle for mid-point line', () => {
    const machine = new DrawingToolMachine();
    machine.setTool('midPointLine');
    machine.click({ x: 0, y: 0 }, 'layer-0', 'mpl-1');
    machine.updateCursor({ x: 5, y: 0 });
    const result = machine.commitExact(
      { length: 5, angle: 0 },
      'layer-0',
      'mpl-1',
    );
    expect(result).toMatchObject({
      type: 'line',
      start: { x: -5, y: 0 },
      end: { x: 5, y: 0 },
    });
    expect(machine.isActive).toBe(false);
  });

  it('commits exact length and angle for construction line', () => {
    const machine = new DrawingToolMachine();
    machine.setTool('constructionLine');
    machine.click({ x: 0, y: 0 }, 'layer-0', 'cl-1');
    machine.updateCursor({ x: 5, y: 0 });
    const result = machine.commitExact(
      { length: 10, angle: 0 },
      'layer-0',
      'cl-1',
    );
    expect(result).toMatchObject({
      type: 'line',
      start: { x: 0, y: 0 },
      end: { x: 10, y: 0 },
      lineStyle: 'center',
    });
  });

  it('creates a smart wall with user-defined thickness on one side', () => {
    const machine = new DrawingToolMachine();
    machine.setTool('smartWall');
    machine.setWallThickness(4);
    machine.click({ x: 0, y: 0 }, 'layer-0', 'sw-1');
    const result = machine.click({ x: 10, y: 0 }, 'layer-0', 'sw-1');
    expect(result).toMatchObject({
      type: 'polyline',
      closed: true,
    });
    if (result?.type === 'polyline') {
      expect(result.vertices).toHaveLength(4);
      // One side on the dragged line (y=0), other side offset by thickness.
      expect(result.vertices[0]).toEqual({ x: 0, y: 0 });
      expect(result.vertices[1]).toEqual({ x: 10, y: 0 });
      // Perpendicular is (0, 1) for a horizontal line, so offset is in y.
      expect(result.vertices[2]!.y).toBeCloseTo(4);
      expect(result.vertices[3]!.y).toBeCloseTo(4);
    }
  });

  it('flips the smart wall side with setWallFlip', () => {
    const machine = new DrawingToolMachine();
    machine.setTool('smartWall');
    machine.setWallThickness(4);
    machine.setWallFlip(true);
    machine.click({ x: 0, y: 0 }, 'layer-0', 'sw-1');
    const result = machine.click({ x: 10, y: 0 }, 'layer-0', 'sw-1');
    if (result?.type === 'polyline') {
      // Flipped: offset is in negative y direction.
      expect(result.vertices[2]!.y).toBeCloseTo(-4);
      expect(result.vertices[3]!.y).toBeCloseTo(-4);
    }
  });

  it('creates a single line when smart wall thickness is 0', () => {
    const machine = new DrawingToolMachine();
    machine.setTool('smartWall');
    machine.setWallThickness(0);
    machine.click({ x: 0, y: 0 }, 'layer-0', 'sw-1');
    const result = machine.click({ x: 10, y: 0 }, 'layer-0', 'sw-1');
    expect(result).toMatchObject({
      type: 'line',
      start: { x: 0, y: 0 },
      end: { x: 10, y: 0 },
    });
  });

  it('updates wall thickness via commitExact without creating entity', () => {
    const machine = new DrawingToolMachine();
    machine.setTool('smartWall');
    machine.click({ x: 0, y: 0 }, 'layer-0', 'sw-1');
    const result = machine.commitExact({ thickness: 8 }, 'layer-0', 'sw-1');
    expect(result).toBeNull();
    expect(machine.wallThicknessValue).toBe(8);
    expect(machine.isActive).toBe(true);
  });

  it('creates a circle from two opposite points (diameter ends)', () => {
    const machine = new DrawingToolMachine();
    machine.setTool('circle');
    machine.setCircleMode('opposite');
    machine.click({ x: 0, y: 0 }, 'layer-0', 'circle-1');
    const result = machine.click({ x: 10, y: 0 }, 'layer-0', 'circle-1');
    expect(result).toMatchObject({
      type: 'circle',
      center: { x: 5, y: 0 },
      radius: 5,
    });
    expect(machine.isActive).toBe(false);
  });

  it('creates a circle through three points (circumcircle)', () => {
    const machine = new DrawingToolMachine();
    machine.setTool('circle');
    machine.setCircleMode('threePoint');
    machine.click({ x: 0, y: 0 }, 'layer-0', 'circle-1');
    machine.click({ x: 10, y: 0 }, 'layer-0', 'circle-1');
    const result = machine.click({ x: 5, y: 10 }, 'layer-0', 'circle-1');
    expect(result).toMatchObject({ type: 'circle' });
    if (result?.type === 'circle') {
      // Circumcenter of (0,0), (10,0), (5,10) is (5, 3.75)
      expect(result.center.x).toBeCloseTo(5);
      expect(result.center.y).toBeCloseTo(3.75);
      // Radius = distance from center to any point
      const dx = result.center.x - 0;
      const dy = result.center.y - 0;
      expect(result.radius).toBeCloseTo(Math.sqrt(dx * dx + dy * dy));
    }
  });

  it('switches circle modes and resets point count', () => {
    const machine = new DrawingToolMachine();
    machine.setTool('circle');
    expect(machine.circleMode).toBe('center');
    machine.setCircleMode('opposite');
    expect(machine.circleMode).toBe('opposite');
    machine.click({ x: 0, y: 0 }, 'layer-0', 'circle-1');
    expect(machine.pointCount).toBe(1);
    machine.setCircleMode('threePoint');
    expect(machine.circleMode).toBe('threePoint');
    expect(machine.pointCount).toBe(0);
  });

  it('commits exact diameter for opposite-point circle mode', () => {
    const machine = new DrawingToolMachine();
    machine.setTool('circle');
    machine.setCircleMode('opposite');
    machine.click({ x: 0, y: 0 }, 'layer-0', 'circle-1');
    expect(
      machine.commitExact({ diameter: 20 }, 'layer-0', 'circle-1'),
    ).toMatchObject({
      type: 'circle',
      center: { x: 10, y: 0 },
      radius: 10,
    });
  });

  it('creates a 2-point center ellipse (center + corner)', () => {
    const machine = new DrawingToolMachine();
    machine.setTool('ellipse');
    machine.setEllipseMode('center2Point');
    machine.click({ x: 0, y: 0 }, 'layer-0', 'ellipse-1');
    const result = machine.click({ x: 10, y: 5 }, 'layer-0', 'ellipse-1');
    expect(result).toMatchObject({
      type: 'ellipse',
      center: { x: 0, y: 0 },
      radiusX: 10,
      radiusY: 5,
    });
    expect(machine.isActive).toBe(false);
  });

  it('creates an opposite-corner ellipse', () => {
    const machine = new DrawingToolMachine();
    machine.setTool('ellipse');
    machine.setEllipseMode('oppositeCorner');
    machine.click({ x: 0, y: 0 }, 'layer-0', 'ellipse-1');
    const result = machine.click({ x: 10, y: 6 }, 'layer-0', 'ellipse-1');
    expect(result).toMatchObject({
      type: 'ellipse',
      center: { x: 5, y: 3 },
      radiusX: 5,
      radiusY: 3,
    });
    expect(machine.isActive).toBe(false);
  });

  it('rejects degenerate ellipse (zero dimension)', () => {
    const machine = new DrawingToolMachine();
    machine.setTool('ellipse');
    machine.setEllipseMode('center2Point');
    machine.click({ x: 0, y: 0 }, 'layer-0', 'ellipse-1');
    expect(machine.click({ x: 0, y: 5 }, 'layer-0', 'ellipse-1')).toBeNull();
    expect(machine.isActive).toBe(true);
  });

  it('switches ellipse modes and resets point count', () => {
    const machine = new DrawingToolMachine();
    machine.setTool('ellipse');
    expect(machine.ellipseMode).toBe('center2Point');
    machine.setEllipseMode('oppositeCorner');
    expect(machine.ellipseMode).toBe('oppositeCorner');
    machine.click({ x: 0, y: 0 }, 'layer-0', 'ellipse-1');
    expect(machine.pointCount).toBe(1);
    machine.setEllipseMode('center2Point');
    expect(machine.ellipseMode).toBe('center2Point');
    expect(machine.pointCount).toBe(0);
  });

  it('creates a 3-point center ellipse (center + side midpoint + corner)', () => {
    const machine = new DrawingToolMachine();
    machine.setTool('ellipse');
    machine.setEllipseMode('center3Point');
    machine.click({ x: 0, y: 0 }, 'layer-0', 'ellipse-1'); // center
    machine.click({ x: 5, y: 0 }, 'layer-0', 'ellipse-1'); // side midpoint
    const result = machine.click({ x: 5, y: 3 }, 'layer-0', 'ellipse-1'); // corner
    expect(result).toMatchObject({
      type: 'ellipse',
      center: { x: 0, y: 0 },
      radiusX: 5,
      radiusY: 3,
    });
    expect(machine.isActive).toBe(false);
  });

  it('creates a 3-corner ellipse', () => {
    const machine = new DrawingToolMachine();
    machine.setTool('ellipse');
    machine.setEllipseMode('corner3Point');
    machine.click({ x: 0, y: 0 }, 'layer-0', 'ellipse-1');
    machine.click({ x: 10, y: 0 }, 'layer-0', 'ellipse-1');
    const result = machine.click({ x: 10, y: 6 }, 'layer-0', 'ellipse-1');
    expect(result).toMatchObject({
      type: 'ellipse',
      center: { x: 5, y: 3 },
      radiusX: 5,
      radiusY: 3,
    });
    expect(machine.isActive).toBe(false);
  });

  it('creates an inscribed hexagon (default 6 sides)', () => {
    const machine = new DrawingToolMachine();
    machine.setTool('polygonInscribed');
    machine.click({ x: 0, y: 0 }, 'layer-0', 'poly-1');
    const result = machine.click({ x: 10, y: 0 }, 'layer-0', 'poly-1');
    expect(result).toMatchObject({
      type: 'polyline',
      closed: true,
    });
    if (result?.type === 'polyline') {
      expect(result.vertices.length).toBe(6);
      // First vertex at (10, 0) — on the circle at angle 0
      expect(result.vertices[0]!.x).toBeCloseTo(10);
      expect(result.vertices[0]!.y).toBeCloseTo(0);
      // All vertices at distance 10 from center
      for (const v of result.vertices) {
        expect(Math.hypot(v.x, v.y)).toBeCloseTo(10);
      }
    }
  });

  it('creates a circumscribed hexagon', () => {
    const machine = new DrawingToolMachine();
    machine.setTool('polygonCircumscribed');
    machine.click({ x: 0, y: 0 }, 'layer-0', 'poly-1');
    const result = machine.click({ x: 10, y: 0 }, 'layer-0', 'poly-1');
    expect(result).toMatchObject({
      type: 'polyline',
      closed: true,
    });
    if (result?.type === 'polyline') {
      expect(result.vertices.length).toBe(6);
      // Circumradius = apothem / cos(π/6) = 10 / (√3/2) ≈ 11.547
      const expectedCircumRadius = 10 / Math.cos(Math.PI / 6);
      for (const v of result.vertices) {
        expect(Math.hypot(v.x, v.y)).toBeCloseTo(expectedCircumRadius);
      }
    }
  });

  it('creates a polygon with custom number of sides', () => {
    const machine = new DrawingToolMachine();
    machine.setTool('polygonInscribed');
    machine.setSidesCount(4);
    machine.click({ x: 0, y: 0 }, 'layer-0', 'poly-1');
    const result = machine.click({ x: 10, y: 0 }, 'layer-0', 'poly-1');
    if (result?.type === 'polyline') {
      expect(result.vertices.length).toBe(4);
    }
  });

  it('caps the polygon side count at MAX_POLYGON_SIDES', () => {
    const machine = new DrawingToolMachine();
    expect(machine.setSidesCount(MAX_POLYGON_SIDES)).toBe(true);
    expect(machine.sidesCountValue).toBe(MAX_POLYGON_SIDES);
    expect(machine.setSidesCount(MAX_POLYGON_SIDES + 1)).toBe(false);
    expect(machine.setSidesCount(1e9)).toBe(false);
    // Rejected counts leave the previous value untouched.
    expect(machine.sidesCountValue).toBe(MAX_POLYGON_SIDES);
    expect(machine.setSidesCount(3)).toBe(true);
    expect(machine.setSidesCount(2)).toBe(false);
    expect(machine.setSidesCount(Number.NaN)).toBe(false);
    expect(machine.setSidesCount(Number.POSITIVE_INFINITY)).toBe(false);
    expect(machine.sidesCountValue).toBe(3);
  });

  it('commits exact diameter and sides for polygon', () => {
    const machine = new DrawingToolMachine();
    machine.setTool('polygonInscribed');
    machine.click({ x: 0, y: 0 }, 'layer-0', 'poly-1');
    const result = machine.commitExact(
      { diameter: 20, sides: 8 },
      'layer-0',
      'poly-1',
    );
    expect(result).toMatchObject({
      type: 'polyline',
      closed: true,
    });
    if (result?.type === 'polyline') {
      expect(result.vertices.length).toBe(8);
      // All vertices at distance 10 from center
      for (const v of result.vertices) {
        expect(Math.hypot(v.x, v.y)).toBeCloseTo(10);
      }
    }
  });

  it('creates a parallelogram from three corners', () => {
    const machine = new DrawingToolMachine();
    machine.setTool('parallelogram');
    machine.click({ x: 0, y: 0 }, 'layer-0', 'para-1'); // A
    machine.click({ x: 10, y: 0 }, 'layer-0', 'para-1'); // B
    const result = machine.click({ x: 12, y: 6 }, 'layer-0', 'para-1'); // C
    expect(result).toMatchObject({
      type: 'polyline',
      closed: true,
    });
    if (result?.type === 'polyline') {
      expect(result.vertices.length).toBe(4);
      // D = A + C - B = (0+12-10, 0+6-0) = (2, 6)
      expect(result.vertices[3]!.x).toBeCloseTo(2);
      expect(result.vertices[3]!.y).toBeCloseTo(6);
      // Opposite sides are parallel: A→B and D→C
      const abx = result.vertices[1]!.x - result.vertices[0]!.x;
      const aby = result.vertices[1]!.y - result.vertices[0]!.y;
      const dcx = result.vertices[2]!.x - result.vertices[3]!.x;
      const dcy = result.vertices[2]!.y - result.vertices[3]!.y;
      expect(abx).toBeCloseTo(dcx);
      expect(aby).toBeCloseTo(dcy);
    }
  });

  it('rejects collinear parallelogram points', () => {
    const machine = new DrawingToolMachine();
    machine.setTool('parallelogram');
    machine.click({ x: 0, y: 0 }, 'layer-0', 'para-1');
    machine.click({ x: 5, y: 0 }, 'layer-0', 'para-1');
    // Third point collinear with first two
    expect(machine.click({ x: 10, y: 0 }, 'layer-0', 'para-1')).toBeNull();
  });

  it('retries the third point of a 3-point circle after a collinear triple', () => {
    const machine = new DrawingToolMachine();
    machine.setTool('circle');
    machine.setCircleMode('threePoint');
    machine.click({ x: 0, y: 0 }, 'layer-0', 'circle-1');
    machine.click({ x: 10, y: 0 }, 'layer-0', 'circle-1');
    // Collinear third point: rejected and dropped, not kept forever.
    expect(machine.click({ x: 20, y: 0 }, 'layer-0', 'circle-1')).toBeNull();
    expect(machine.pointCount).toBe(2);
    // The next click retries as the third point and builds the circumcircle.
    const result = machine.click({ x: 0, y: 10 }, 'layer-0', 'circle-1');
    expect(result).toMatchObject({ type: 'circle' });
    if (result?.type === 'circle') {
      // Circumcenter of (0,0), (10,0), (0,10) is (5,5), radius sqrt(50).
      expect(result.center.x).toBeCloseTo(5);
      expect(result.center.y).toBeCloseTo(5);
      expect(result.radius).toBeCloseTo(Math.sqrt(50));
    }
    expect(machine.isActive).toBe(false);
  });

  it('restarts and restores polyline chains across tangent arc splits', () => {
    const machine = new DrawingToolMachine();
    machine.setTool('polyline');
    machine.click({ x: 0, y: 0 }, 'layer-0', 'poly-1');
    machine.click({ x: 10, y: 0 }, 'layer-0', 'poly-1');
    // A tangent arc split restarts the chain at the arc end.
    machine.restartChainAt({ x: 10, y: 10 });
    expect(machine.pointCount).toBe(1);
    expect(machine.isActive).toBe(true);
    // The next segment starts a fresh polyline entity.
    const fresh = machine.click({ x: 20, y: 10 }, 'layer-0', 'poly-2');
    expect(fresh).toMatchObject({ id: 'poly-2', type: 'polyline' });
    if (fresh?.type === 'polyline') {
      expect(fresh.vertices).toHaveLength(2);
      expect(fresh.vertices[0]).toEqual({ x: 10, y: 10 });
    }
    // Esc stepping back over the arc restores the earlier part and its id.
    machine.restoreChain(
      [
        { x: 0, y: 0 },
        { x: 10, y: 0 },
      ],
      'poly-1',
    );
    expect(machine.pointCount).toBe(2);
    const extended = machine.click({ x: 10, y: -10 }, 'layer-0', 'poly-9');
    expect(extended).toMatchObject({ id: 'poly-1', type: 'polyline' });
    if (extended?.type === 'polyline') {
      expect(extended.vertices).toHaveLength(3);
    }
  });

  it('retries the third corner of a parallelogram after a collinear triple', () => {
    const machine = new DrawingToolMachine();
    machine.setTool('parallelogram');
    machine.click({ x: 0, y: 0 }, 'layer-0', 'para-1');
    machine.click({ x: 5, y: 0 }, 'layer-0', 'para-1');
    expect(machine.click({ x: 10, y: 0 }, 'layer-0', 'para-1')).toBeNull();
    expect(machine.pointCount).toBe(2);
    const result = machine.click({ x: 5, y: 5 }, 'layer-0', 'para-1');
    expect(result).toMatchObject({ type: 'polyline', closed: true });
    if (result?.type === 'polyline') {
      // D = A + C - B = (0,0) + (5,5) - (5,0) = (0,5)
      expect(result.vertices[3]!.x).toBeCloseTo(0);
      expect(result.vertices[3]!.y).toBeCloseTo(5);
    }
  });
});
