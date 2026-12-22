import { describe, expect, it } from 'vitest';
import { DrawingToolMachine, type DrawingTool } from './DrawingToolMachine';

// Characterization tests for typed input and previews of the drawing tools.

function started(tool: DrawingTool, first = { x: 10, y: 10 }) {
  const machine = new DrawingToolMachine();
  machine.setTool(tool);
  machine.click(first, 'layer', 'id');
  return machine;
}

describe('DrawingToolMachine typed input', () => {
  it('offers the status-line fields of each tool once it has a first point', () => {
    const fields = (tool: DrawingTool) => started(tool).inputFields;
    expect(new DrawingToolMachine().inputFields).toEqual([]);
    expect(fields('line')).toEqual(['length', 'angle']);
    expect(fields('polyline')).toEqual(['length', 'angle']);
    expect(fields('rectangle')).toEqual(['width', 'height']);
    expect(fields('circle')).toEqual(['radius', 'diameter']);
    expect(fields('arc')).toEqual(['radius', 'angle']);
  });

  it('builds a rectangle from typed width and height towards the cursor', () => {
    const machine = started('rectangle');
    machine.updateCursor({ x: 0, y: 0 }); // cursor left of and below the first corner
    expect(machine.commitExact({ width: 4, height: 3 }, 'layer', 'r')).toEqual({
      id: 'r',
      layerId: 'layer',
      type: 'rectangle',
      origin: { x: 6, y: 7 },
      width: 4,
      height: 3,
    });
    expect(machine.isActive).toBe(false);
  });

  it('keeps the cursor size for the field that was not typed', () => {
    const machine = started('rectangle');
    machine.updateCursor({ x: 15, y: 12 });
    expect(machine.commitExact({ width: 8 }, 'layer', 'r')).toMatchObject({
      origin: { x: 10, y: 10 },
      width: 8,
      height: 2,
    });
  });

  it('refuses a rectangle without area and keeps the first point', () => {
    const machine = started('rectangle');
    machine.updateCursor({ x: 15, y: 10 });
    expect(machine.commitExact({}, 'layer', 'r')).toBeNull();
    expect(
      machine.commitExact({ width: 0, height: 2 }, 'layer', 'r'),
    ).toBeNull();
    expect(machine.isActive).toBe(true);
  });

  it('refuses a circle with zero radius', () => {
    const machine = started('circle');
    machine.updateCursor({ x: 10, y: 10 });
    expect(machine.commitExact({}, 'layer', 'c')).toBeNull();
    expect(machine.commitExact({ radius: 2 }, 'layer', 'c')).toMatchObject({
      type: 'circle',
      center: { x: 10, y: 10 },
      radius: 2,
    });
  });

  it('ignores a first point that is not finite', () => {
    const machine = new DrawingToolMachine();
    machine.commitExact({ x: Number.NaN, y: 1 }, 'layer', 'id');
    expect(machine.isActive).toBe(false);
  });
});

describe('DrawingToolMachine previews', () => {
  it('shows the arc radius as a circle while the start point is open', () => {
    const machine = started('arc');
    machine.updateCursor({ x: 13, y: 14 });
    expect(machine.preview('layer')).toMatchObject({
      type: 'circle',
      center: { x: 10, y: 10 },
      radius: 5,
    });
    machine.updateCursor({ x: 10, y: 10 });
    expect(machine.preview('layer')).toBeNull();
  });

  it('shows nothing for a line or circle of zero length', () => {
    for (const tool of ['line', 'circle'] as const) {
      const machine = started(tool);
      machine.updateCursor({ x: 10, y: 10 });
      expect(machine.preview('layer'), tool).toBeNull();
    }
  });

  it('shows the whole polyline up to the cursor', () => {
    const machine = started('polyline');
    machine.click({ x: 20, y: 10 }, 'layer', 'p');
    machine.updateCursor({ x: 20, y: 20 });
    expect(machine.preview('layer')).toMatchObject({
      type: 'polyline',
      vertices: [
        { x: 10, y: 10 },
        { x: 20, y: 10 },
        { x: 20, y: 20 },
      ],
    });
  });

  it('shows no preview before the first point', () => {
    expect(new DrawingToolMachine().preview('layer')).toBeNull();
  });
});
