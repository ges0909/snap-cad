import { describe, expect, it } from 'vitest';
import { DrawingToolMachine } from './DrawingToolMachine';

describe('DrawingToolMachine', () => {
  it('creates line entities from two clicks and clears the operation', () => {
    const machine = new DrawingToolMachine();
    expect(machine.click({ x: 1, y: 2 }, 'layer-0', 'line-1')).toBeNull();
    expect(machine.click({ x: 4, y: 6 }, 'layer-0', 'line-1')).toEqual({
      id: 'line-1', layerId: 'layer-0', type: 'line', start: { x: 1, y: 2 }, end: { x: 4, y: 6 },
    });
    expect(machine.isActive).toBe(false);
  });

  it('previews rectangles and builds their positive dimensions in any drag direction', () => {
    const machine = new DrawingToolMachine();
    machine.setTool('rectangle');
    machine.click({ x: 5, y: 5 }, 'layer-0', 'rect-1');
    machine.updateCursor({ x: -5, y: -2 });
    expect(machine.preview('layer-0')).toMatchObject({ type: 'rectangle', origin: { x: -5, y: -2 }, width: 10, height: 7 });
  });

  it('commits exact line length and angle', () => {
    const machine = new DrawingToolMachine();
    machine.click({ x: 0, y: 0 }, 'layer-0', 'line-1');
    machine.updateCursor({ x: 0, y: 5 });
    expect(machine.commitExact({ length: 10, angle: 0 }, 'layer-0', 'line-1')).toMatchObject({ end: { x: 10, y: 0 } });
  });

  it('commits exact circle diameter and supports three point arcs', () => {
    const machine = new DrawingToolMachine();
    machine.setTool('circle');
    machine.click({ x: 0, y: 0 }, 'layer-0', 'circle-1');
    expect(machine.commitExact({ diameter: 20 }, 'layer-0', 'circle-1')).toMatchObject({ type: 'circle', radius: 10 });
    machine.setTool('arc');
    machine.click({ x: 0, y: 0 }, 'layer-0', 'arc-1');
    machine.click({ x: 10, y: 0 }, 'layer-0', 'arc-1');
    expect(machine.click({ x: 0, y: 10 }, 'layer-0', 'arc-1')).toMatchObject({ type: 'arc', radius: 10, startAngle: 0, endAngle: Math.PI / 2 });
  });

  it('extends one polyline entity across successive clicks', () => {
    const machine = new DrawingToolMachine();
    machine.setTool('polyline');
    machine.click({ x: 0, y: 0 }, 'layer-0', 'poly-1');
    expect(machine.click({ x: 5, y: 0 }, 'layer-0', 'poly-ignored')).toMatchObject({ id: 'poly-1', vertices: [{ x: 0, y: 0 }, { x: 5, y: 0 }] });
    expect(machine.click({ x: 5, y: 5 }, 'layer-0', 'poly-ignored')).toMatchObject({ id: 'poly-1', vertices: [{ x: 0, y: 0 }, { x: 5, y: 0 }, { x: 5, y: 5 }] });
  });
});
