import { describe, expect, it } from 'vitest';
import type { GeometryEntityData } from '../storage/DocumentSchema';
import {
  applyEntityParameters,
  entityParameterFields,
  entityParameterValue,
} from './parameters';

const base = { id: 'e', layerId: 'layer-0' };
const rect: GeometryEntityData = {
  ...base,
  type: 'rectangle',
  origin: { x: 1, y: 2 },
  width: 4,
  height: 3,
};
const circle: GeometryEntityData = {
  ...base,
  type: 'circle',
  center: { x: 5, y: 5 },
  radius: 2,
};
const line: GeometryEntityData = {
  ...base,
  type: 'line',
  start: { x: 1, y: 1 },
  end: { x: 4, y: 5 },
};
const arc: GeometryEntityData = {
  ...base,
  type: 'arc',
  center: { x: 0, y: 0 },
  radius: 3,
  startAngle: 0,
  endAngle: Math.PI / 2,
};

describe('entity parameters', () => {
  it('offers fields per type and none for polylines', () => {
    expect(entityParameterFields(rect)).toEqual(['width', 'height']);
    expect(entityParameterFields(circle)).toEqual(['radius', 'diameter']);
    expect(entityParameterFields(line)).toEqual(['length', 'angle']);
    expect(entityParameterFields(arc)).toEqual(['radius', 'angle']);
    expect(
      entityParameterFields({
        ...base,
        type: 'polyline',
        vertices: [],
        closed: false,
      }),
    ).toEqual([]);
  });

  it('reads current values', () => {
    expect(entityParameterValue(circle, 'diameter')).toBe(4);
    expect(entityParameterValue(line, 'length')).toBeCloseTo(5);
    expect(entityParameterValue(arc, 'angle')).toBeCloseTo(90);
    expect(entityParameterValue(rect, 'radius')).toBeUndefined();
  });

  it('keeps the rectangle origin and resizes', () => {
    expect(applyEntityParameters(rect, { width: 10 })).toMatchObject({
      origin: { x: 1, y: 2 },
      width: 10,
      height: 3,
    });
    expect(applyEntityParameters(rect, { height: 0 })).toBeNull();
  });

  it('sets circle radius or diameter around the center', () => {
    expect(applyEntityParameters(circle, { diameter: 10 })).toMatchObject({
      center: { x: 5, y: 5 },
      radius: 5,
    });
    expect(applyEntityParameters(circle, { radius: -1 })).toBeNull();
  });

  it('keeps line start and angle when only the length changes', () => {
    const next = applyEntityParameters(line, { length: 10 })!;
    expect(next).toMatchObject({ start: { x: 1, y: 1 } });
    expect(entityParameterValue(next, 'length')).toBeCloseTo(10);
    expect(entityParameterValue(next, 'angle')).toBeCloseTo(
      entityParameterValue(line, 'angle')!,
    );
    // Length 0 turns the line into a point (Graphite Ch. 7).
    const point = applyEntityParameters(line, { length: 0 })!;
    expect(entityParameterValue(point, 'length')).toBeCloseTo(0);
    expect(point).toMatchObject({ start: { x: 1, y: 1 }, end: { x: 1, y: 1 } });
    expect(applyEntityParameters(line, { length: -1 })).toBeNull();
  });

  it('sets the arc sweep in its drawing direction', () => {
    const ccw = applyEntityParameters(arc, { angle: 180 })!;
    expect(entityParameterValue(ccw, 'angle')).toBeCloseTo(180);
    const cw = applyEntityParameters(
      { ...arc, counterClockwise: false, endAngle: -Math.PI / 2 },
      { angle: 45 },
    )!;
    expect(entityParameterValue(cw, 'angle')).toBeCloseTo(45);
    expect(applyEntityParameters(arc, { angle: 360 })).toBeNull();
  });

  it('rejects non-finite input', () => {
    expect(applyEntityParameters(rect, { width: Number.NaN })).toBeNull();
  });
});
