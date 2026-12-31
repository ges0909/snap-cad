import { describe, expect, it } from 'vitest';
import type { GeometryEntityData } from '../storage/DocumentSchema';
import { closedEntityAreaPerimeter } from './area';

const base = { id: 'entity', layerId: 'layer-0' };
const entity = (data: Partial<GeometryEntityData>): GeometryEntityData =>
  ({ ...base, ...data }) as GeometryEntityData;

describe('closed entity area and perimeter', () => {
  it('measures rotated rectangles without changing their size', () => {
    const result = closedEntityAreaPerimeter(
      entity({
        type: 'rectangle',
        origin: { x: 10, y: 20 },
        width: 4,
        height: 2,
        rotation: Math.PI / 3,
      }),
    );
    expect(result?.area).toBeCloseTo(8, 10);
    expect(result?.perimeter).toBeCloseTo(12, 10);
  });

  it('measures circles and ellipses, independent of ellipse rotation', () => {
    const circle = closedEntityAreaPerimeter(
      entity({ type: 'circle', center: { x: 0, y: 0 }, radius: 3 }),
    );
    expect(circle?.area).toBeCloseTo(9 * Math.PI, 10);
    expect(circle?.perimeter).toBeCloseTo(6 * Math.PI, 10);

    const ellipse = closedEntityAreaPerimeter(
      entity({
        type: 'ellipse',
        center: { x: 4, y: 5 },
        radiusX: 2,
        radiusY: 1,
        rotation: Math.PI / 5,
      }),
    );
    expect(ellipse?.area).toBeCloseTo(2 * Math.PI, 10);
    expect(ellipse?.perimeter).toBeCloseTo(9.688448220375, 7);
  });

  it('measures concave closed polylines and normalizes repeated vertices', () => {
    const vertices = [
      { x: 0, y: 0 },
      { x: 4, y: 0 },
      { x: 4, y: 4 },
      { x: 2, y: 2 },
      { x: 0, y: 4 },
    ];
    const result = closedEntityAreaPerimeter(
      entity({
        type: 'polyline',
        vertices: [...vertices, vertices[0]!, vertices[0]!],
        closed: true,
      }),
    );
    expect(result?.area).toBeCloseTo(12, 10);
    expect(result?.perimeter).toBeCloseTo(12 + 4 * Math.SQRT2, 10);
  });

  it('handles large simple polygons through the spatial candidate index', () => {
    const count = 1000;
    const radius = 10;
    const vertices = Array.from({ length: count }, (_, index) => {
      const angle = (2 * Math.PI * index) / count;
      return { x: radius * Math.cos(angle), y: radius * Math.sin(angle) };
    });
    const result = closedEntityAreaPerimeter(
      entity({ type: 'polyline', vertices, closed: true }),
    );
    expect(result?.area).toBeCloseTo(
      (count * radius * radius * Math.sin((2 * Math.PI) / count)) / 2,
      8,
    );
    expect(result?.perimeter).toBeCloseTo(
      2 * count * radius * Math.sin(Math.PI / count),
      8,
    );
  });

  it('rejects open, degenerate and smart-wall geometry', () => {
    const rejected: GeometryEntityData[] = [
      entity({
        type: 'line',
        start: { x: 0, y: 0 },
        end: { x: 1, y: 0 },
      }),
      entity({
        type: 'arc',
        center: { x: 0, y: 0 },
        radius: 2,
        startAngle: 0,
        endAngle: Math.PI,
      }),
      entity({
        type: 'polyline',
        vertices: [
          { x: 0, y: 0 },
          { x: 1, y: 0 },
          { x: 1, y: 1 },
        ],
        closed: false,
      }),
      entity({
        type: 'polyline',
        vertices: [
          { x: 0, y: 0 },
          { x: 1, y: 0 },
          { x: 1, y: 1 },
        ],
        closed: true,
        wallThickness: 1,
      }),
      entity({
        type: 'polyline',
        vertices: [
          { x: 0, y: 0 },
          { x: 2, y: 2 },
          { x: 0, y: 2 },
          { x: 2, y: 0 },
        ],
        closed: true,
      }),
      entity({
        type: 'rectangle',
        origin: { x: 0, y: 0 },
        width: 0,
        height: 2,
      }),
      entity({ type: 'circle', center: { x: 0, y: 0 }, radius: 0 }),
    ];
    for (const candidate of rejected)
      expect(closedEntityAreaPerimeter(candidate)).toBeNull();
  });
});
