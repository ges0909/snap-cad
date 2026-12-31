import { describe, expect, it } from 'vitest';
import type { GeometryEntityData, Point2D } from '../storage/DocumentSchema';
import { closedEntityAreaPerimeter, selectedAreaPerimeter } from './area';

const base = { id: 'entity', layerId: 'layer-0' };
const entity = (data: Partial<GeometryEntityData>): GeometryEntityData =>
  ({ ...base, ...data }) as GeometryEntityData;
const line = (id: string, start: Point2D, end: Point2D) =>
  entity({ id, type: 'line', start, end });
const arc = (
  id: string,
  center: Point2D,
  radius: number,
  startAngle: number,
  endAngle: number,
) =>
  entity({
    id,
    type: 'arc',
    center,
    radius,
    startAngle,
    endAngle,
    counterClockwise: true,
  });
const rectangleLines = (
  prefix: string,
  x = 0,
  y = 0,
  width = 4,
  height = 3,
) => [
  line(`${prefix}-bottom`, { x, y }, { x: x + width, y }),
  line(`${prefix}-right`, { x: x + width, y }, { x: x + width, y: y + height }),
  line(`${prefix}-top`, { x: x + width, y: y + height }, { x, y: y + height }),
  line(`${prefix}-left`, { x, y: y + height }, { x, y }),
];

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

describe('selected area and perimeter', () => {
  it('measures one loop assembled from lines in any direction', () => {
    const lines = rectangleLines('room');
    const result = selectedAreaPerimeter([
      lines[2]!,
      lines[0]!,
      lines[3]!,
      lines[1]!,
    ]);
    expect(result?.area).toBeCloseTo(12, 10);
    expect(result?.perimeter).toBeCloseTo(14, 10);
  });

  it('joins an open polyline with lines and preserves exact single-entity results', () => {
    const chain = entity({
      id: 'chain',
      type: 'polyline',
      vertices: [
        { x: 0, y: 0 },
        { x: 4, y: 0 },
        { x: 4, y: 3 },
      ],
      closed: false,
    });
    const result = selectedAreaPerimeter([
      chain,
      line('top', { x: 4, y: 3 }, { x: 0, y: 3 }),
      line('left', { x: 0, y: 3 }, { x: 0, y: 0 }),
    ]);
    expect(result?.area).toBeCloseTo(12, 10);
    expect(result?.perimeter).toBeCloseTo(14, 10);

    const circle = entity({
      type: 'circle',
      center: { x: 0, y: 0 },
      radius: 3,
    });
    expect(selectedAreaPerimeter([circle])).toEqual(
      closedEntityAreaPerimeter(circle),
    );
  });

  it('sums disjoint loops', () => {
    const result = selectedAreaPerimeter([
      ...rectangleLines('first'),
      ...rectangleLines('second', 10, 0),
    ]);
    expect(result?.area).toBeCloseTo(24, 10);
    expect(result?.perimeter).toBeCloseTo(28, 10);
  });

  it('subtracts nested holes with even-odd depth and sums their perimeters', () => {
    const result = selectedAreaPerimeter([
      ...rectangleLines('outer'),
      ...rectangleLines('hole', 1, 1, 1, 1),
    ]);
    expect(result?.area).toBeCloseTo(11, 10);
    expect(result?.perimeter).toBeCloseTo(18, 10);

    const island = selectedAreaPerimeter([
      ...rectangleLines('outer'),
      ...rectangleLines('middle', 1, 1, 2, 1),
      ...rectangleLines('island', 1.5, 1.25, 0.5, 0.5),
    ]);
    expect(island?.area).toBeCloseTo(10.25, 10);
    expect(island?.perimeter).toBeCloseTo(22, 10);
  });

  it('measures a circle assembled from four quarter arcs', () => {
    const arcs = [0, 1, 2, 3].map((index) =>
      arc(
        `arc-${index}`,
        { x: 0, y: 0 },
        2,
        (index * Math.PI) / 2,
        ((index + 1) * Math.PI) / 2,
      ),
    );
    const result = selectedAreaPerimeter(arcs);
    expect(result?.area).toBeCloseTo(4 * Math.PI, 2);
    expect(result?.perimeter).toBeCloseTo(4 * Math.PI, 3);
    expect(result!.area).toBeLessThan(4 * Math.PI);
  });

  it('measures a semicircle closed by its diameter', () => {
    const result = selectedAreaPerimeter([
      arc('semicircle', { x: 0, y: 0 }, 2, 0, Math.PI),
      line('diameter', { x: -2, y: 0 }, { x: 2, y: 0 }),
    ]);
    expect(result?.area).toBeCloseTo(2 * Math.PI, 2);
    expect(result?.perimeter).toBeCloseTo(2 * Math.PI + 4, 3);
  });

  it('subtracts a sampled circular hole from a straight outer loop', () => {
    const result = selectedAreaPerimeter([
      ...rectangleLines('outer'),
      entity({
        id: 'circular-hole',
        type: 'circle',
        center: { x: 2, y: 1.5 },
        radius: 0.5,
      }),
    ]);
    expect(result?.area).toBeCloseTo(12 - Math.PI / 4, 3);
    expect(result?.perimeter).toBeCloseTo(14 + Math.PI, 3);
  });

  it('sums disjoint native closed entities with sampled curves', () => {
    const result = selectedAreaPerimeter([
      entity({
        id: 'rectangle',
        type: 'rectangle',
        origin: { x: 0, y: 0 },
        width: 4,
        height: 3,
      }),
      entity({
        id: 'circle',
        type: 'circle',
        center: { x: 10, y: 0 },
        radius: 2,
      }),
    ]);
    expect(result?.area).toBeCloseTo(12 + 4 * Math.PI, 2);
    expect(result?.perimeter).toBeCloseTo(14 + 4 * Math.PI, 3);
  });

  it('rejects open, self-crossing and contacting loops', () => {
    const crossed = [
      line('cross-1', { x: 0, y: 0 }, { x: 2, y: 2 }),
      line('cross-2', { x: 2, y: 2 }, { x: 0, y: 2 }),
      line('cross-3', { x: 0, y: 2 }, { x: 2, y: 0 }),
      line('cross-4', { x: 2, y: 0 }, { x: 0, y: 0 }),
    ];
    expect(
      selectedAreaPerimeter(rectangleLines('open').slice(0, 2)),
    ).toBeNull();
    expect(selectedAreaPerimeter(crossed)).toBeNull();
    expect(
      selectedAreaPerimeter([
        ...rectangleLines('left'),
        ...rectangleLines('touching', 4, 0),
      ]),
    ).toBeNull();
    expect(
      selectedAreaPerimeter([
        ...rectangleLines('outer'),
        ...rectangleLines('crossing', 2, 1),
      ]),
    ).toBeNull();
  });

  it('rejects smart-wall provenance in a multi-entity selection', () => {
    const wall = entity({
      id: 'wall',
      type: 'polyline',
      vertices: [
        { x: 0, y: 0 },
        { x: 4, y: 0 },
        { x: 4, y: 3 },
      ],
      closed: false,
      wallThickness: 1,
    });
    expect(
      selectedAreaPerimeter([
        wall,
        line('top', { x: 4, y: 3 }, { x: 0, y: 3 }),
        line('left', { x: 0, y: 3 }, { x: 0, y: 0 }),
      ]),
    ).toBeNull();
  });
});
