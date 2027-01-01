import { describe, expect, it } from 'vitest';
import type {
  DimensionEntityData,
  GeometryEntityData,
  LayerData,
  LinearDimensionData,
  ScattoCadDocument,
} from '../../storage/DocumentSchema';
import {
  dimensionsEnclosedByPolygon,
  dimensionsIntersectingSegment,
  dimensionHitAt,
  dimensionPlacementHandleHitAt,
  dimensionTextHitAt,
} from './hit';
import { resolveDimension } from './resolve';

const layer: LayerData = {
  id: 'layer-0',
  name: 'Layer 0',
  color: '#000000',
  lineWidth: 1,
  lineStyle: 'solid',
  visible: true,
  locked: false,
};

function documentWith(
  dimensions: DimensionEntityData[],
  entities: GeometryEntityData[] = [],
  layers: LayerData[] = [layer],
): ScattoCadDocument {
  return {
    format: 'scattocad',
    version: 1,
    units: 'mm',
    precision: 2,
    activeLayerId: layer.id,
    layers,
    entities,
    dimensions,
  };
}

function linearDimension(): LinearDimensionData {
  return {
    id: 'dimension',
    layerId: layer.id,
    type: 'dimension_linear',
    orientation: 'horizontal',
    offsetDistance: 5,
    anchor1: {
      entityId: '',
      anchorType: 'endpoint_start',
      fallbackPoint: { x: 0, y: 0 },
    },
    anchor2: {
      entityId: '',
      anchorType: 'endpoint_start',
      fallbackPoint: { x: 10, y: 0 },
    },
  };
}

function arcLengthDimension(): DimensionEntityData {
  return {
    id: 'arc-length',
    layerId: layer.id,
    type: 'dimension_arcLength',
    targetEntityId: 'arc',
    arcOffset: 5,
  };
}

/** Balloon with anchor (0,0), frame center (100,0) and radius 5 (width 10). */
function balloonDimension(): DimensionEntityData {
  return {
    id: 'balloon',
    layerId: layer.id,
    type: 'dimension_balloon',
    anchor: {
      entityId: '',
      anchorType: 'endpoint_start',
      fallbackPoint: { x: 0, y: 0 },
    },
    balloonPoint: { x: 100, y: 0 },
    text: '1',
    width: 10,
  };
}

function hits(
  document: ScattoCadDocument,
  start: { x: number; y: number },
  end: { x: number; y: number },
  worldPerPixel = 0.001,
): string[] {
  return dimensionsIntersectingSegment(
    document.dimensions,
    document,
    start,
    end,
    worldPerPixel,
  );
}

describe('dimensionsIntersectingSegment', () => {
  it('selects exact line hits and collinear overlaps, not bounding-box near misses', () => {
    const document = documentWith([linearDimension()]);
    expect(hits(document, { x: 2, y: 0 }, { x: 2, y: 6 })).toEqual([
      'dimension',
    ]);
    expect(hits(document, { x: 0, y: 0 }, { x: 0, y: 10 })).toEqual([
      'dimension',
    ]);
    expect(hits(document, { x: 2, y: 2 }, { x: 8, y: 4 })).toEqual([]);
  });

  it('checks the actual dimension arc sweep', () => {
    const arc: GeometryEntityData = {
      id: 'arc',
      type: 'arc',
      layerId: layer.id,
      center: { x: 0, y: 0 },
      radius: 10,
      startAngle: 0,
      endAngle: Math.PI / 2,
    };
    const document = documentWith([arcLengthDimension()], [arc]);
    const angle = 0.2;
    expect(
      hits(
        document,
        { x: 0, y: 0 },
        { x: 20 * Math.cos(angle), y: 20 * Math.sin(angle) },
      ),
    ).toEqual(['arc-length']);
    expect(hits(document, { x: -20, y: 0 }, { x: -5, y: 0 })).toEqual([]);
  });

  it('includes resolved arc endpoints when angles wrap', () => {
    const arc: GeometryEntityData = {
      id: 'arc',
      type: 'arc',
      layerId: layer.id,
      center: { x: 0, y: 0 },
      radius: 10,
      startAngle: 5.8,
      endAngle: 0.2,
    };
    const document = documentWith([arcLengthDimension()], [arc]);
    const geometry = resolveDimension(document.dimensions[0]!, document);
    for (const angle of [geometry.arc!.startAngle, geometry.arc!.endAngle]) {
      const endpoint = {
        x: geometry.arc!.radius * Math.cos(angle),
        y: geometry.arc!.radius * Math.sin(angle),
      };
      expect(hits(document, { x: 0, y: 0 }, endpoint)).toEqual(['arc-length']);
    }
  });

  it('checks the drawn label box', () => {
    const document = documentWith([linearDimension()]);
    expect(hits(document, { x: 5, y: 5.5 }, { x: 5, y: 6.5 }, 1)).toEqual([
      'dimension',
    ]);
    expect(hits(document, { x: 30, y: 5.5 }, { x: 30, y: 6.5 }, 1)).toEqual([]);
  });

  it('hit-tests vertical labels beside their centered position', () => {
    const dimension: LinearDimensionData = {
      ...linearDimension(),
      orientation: 'vertical',
      offsetDistance: 5,
      anchor1: {
        entityId: '',
        anchorType: 'endpoint_start',
        fallbackPoint: { x: 0, y: 0 },
      },
      anchor2: {
        entityId: '',
        anchorType: 'endpoint_end',
        fallbackPoint: { x: 0, y: 10 },
      },
    };
    const document = documentWith([dimension]);
    expect(
      dimensionTextHitAt(document.dimensions, document, { x: 20, y: 5 }, 1),
    ).toBe('dimension');
    expect(
      dimensionTextHitAt(document.dimensions, document, { x: 5, y: 14 }, 1),
    ).toBeNull();
  });

  it('uses rendered text metrics at zoom and font scales', () => {
    const labelHit = (
      document: ScattoCadDocument,
      offset: number,
      worldPerPixel: number,
      fontScale: number,
      measuredWidth: number,
    ) =>
      dimensionsIntersectingSegment(
        document.dimensions,
        document,
        {
          x: 5 + offset,
          y: 5 + 0.5 * fontScale * worldPerPixel,
        },
        {
          x: 5 + offset,
          y: 5 + 18 * fontScale * worldPerPixel,
        },
        worldPerPixel,
        fontScale,
        () => measuredWidth,
      );
    const document = documentWith([linearDimension()]);
    expect(labelHit(document, 22, 1, 1, 47.46)).toEqual(['dimension']);
    expect(labelHit(document, 22, 0.5, 2, 94.92)).toEqual(['dimension']);
    expect(labelHit(document, 12, 1, 1, 10)).toEqual([]);
  });

  it('skips unavailable layers, hidden styles and missing targets', () => {
    const dimension = linearDimension();
    expect(
      hits(
        documentWith([dimension], [], [{ ...layer, locked: true }]),
        { x: 2, y: 0 },
        { x: 2, y: 6 },
      ),
    ).toEqual([]);
    expect(
      hits(
        documentWith([dimension], [], [{ ...layer, visible: false }]),
        { x: 2, y: 0 },
        { x: 2, y: 6 },
      ),
    ).toEqual([]);
    expect(
      hits(
        documentWith([{ ...dimension, lineStyle: 'hidden' }]),
        { x: 2, y: 0 },
        { x: 2, y: 6 },
      ),
    ).toEqual([]);
    expect(
      hits(
        documentWith([arcLengthDimension()]),
        { x: 0, y: 0 },
        { x: 20, y: 0 },
      ),
    ).toEqual([]);
  });

  it('hits the full-circle balloon frame away from angle 0', () => {
    const document = documentWith([balloonDimension()]);
    // Crosses the frame ring at (96,3) and (104,3), away from angle 0 and
    // clear of the leader (y=0) and the label box.
    expect(hits(document, { x: 90, y: 3 }, { x: 110, y: 3 })).toEqual([
      'balloon',
    ]);
    // A segment missing the ring entirely stays a miss.
    expect(hits(document, { x: 90, y: 8 }, { x: 110, y: 8 })).toEqual([]);
  });
});

describe('dimensionHitAt', () => {
  it('hits the balloon frame ring away from angle 0', () => {
    const document = documentWith([balloonDimension()]);
    // Top of the frame ring (angle pi/2): only the full-circle arc is near.
    expect(
      dimensionHitAt(document.dimensions, document, { x: 100, y: 5 }, 1),
    ).toBe('balloon');
    // Control: near angle 0 the ring already hit before the full-circle fix.
    expect(
      dimensionHitAt(document.dimensions, document, { x: 105, y: 0 }, 1),
    ).toBe('balloon');
    // Clearly outside the frame stays a miss.
    expect(
      dimensionHitAt(document.dimensions, document, { x: 100, y: 8 }, 1),
    ).toBeNull();
  });
});

describe('dimensionPlacementHandleHitAt', () => {
  it('hits the label and main line but not extension lines', () => {
    const document = documentWith([linearDimension()]);
    const hit = (point: { x: number; y: number }) =>
      dimensionPlacementHandleHitAt(
        document.dimensions,
        document,
        point,
        0.1,
        1,
      );
    expect(hit({ x: 5, y: 5 })).toBe('dimension');
    expect(hit({ x: 5, y: 10 })).toBe('dimension');
    expect(hit({ x: 0, y: 2 })).toBeNull();
    expect(hit({ x: 10, y: 2 })).toBeNull();
  });

  it('chooses the nearest main line in a stacked baseline', () => {
    const base = linearDimension();
    const dimensions = [10, 20, 30].map((offsetDistance, index) => ({
      ...base,
      id: `dimension-${index}`,
      offsetDistance,
      anchor2: {
        ...base.anchor2,
        fallbackPoint: { x: (index + 1) * 10, y: 0 },
      },
    }));
    const document = documentWith(dimensions);
    expect(
      dimensionPlacementHandleHitAt(
        document.dimensions,
        document,
        { x: 20, y: 20 },
        12,
        0.001,
      ),
    ).toBe('dimension-1');
  });

  it('hits a radial Arrow out leader but skips Arrow in', () => {
    const circle: GeometryEntityData = {
      id: 'circle',
      type: 'circle',
      layerId: layer.id,
      center: { x: 0, y: 0 },
      radius: 10,
    };
    const radial: DimensionEntityData = {
      id: 'radial',
      layerId: layer.id,
      type: 'dimension_radial',
      mode: 'radius',
      targetEntityId: 'circle',
      leaderAngle: 0,
      leaderLength: 5,
    };
    const hitAt = (
      document: ScattoCadDocument,
      point: { x: number; y: number },
    ) =>
      dimensionPlacementHandleHitAt(
        document.dimensions,
        document,
        point,
        0.1,
        0.001,
      );
    expect(hitAt(documentWith([radial], [circle]), { x: 12, y: 0 })).toBe(
      'radial',
    );
    expect(
      hitAt(documentWith([{ ...radial, arrowInside: true }], [circle]), {
        x: 12,
        y: 0,
      }),
    ).toBeNull();

    const zeroLeader = documentWith([{ ...radial, leaderLength: 0 }], [circle]);
    expect(hitAt(zeroLeader, { x: 5, y: 0 })).toBeNull();
    expect(hitAt(zeroLeader, { x: 10, y: 0 })).toBeNull();
    expect(hitAt(zeroLeader, { x: 10, y: 0.005 })).toBe('radial');
  });

  it('hits an arc-length dimension arc but not its radial witness lines', () => {
    const arc: GeometryEntityData = {
      id: 'arc',
      type: 'arc',
      layerId: layer.id,
      center: { x: 0, y: 0 },
      radius: 10,
      startAngle: 0,
      endAngle: Math.PI,
    };
    const document = documentWith([arcLengthDimension()], [arc]);
    const hit = (point: { x: number; y: number }) =>
      dimensionPlacementHandleHitAt(
        document.dimensions,
        document,
        point,
        0.1,
        0.001,
      );
    expect(hit({ x: 0, y: 15 })).toBe('arc-length');
    expect(hit({ x: 12, y: 0 })).toBeNull();
  });
});

describe('dimensionsEnclosedByPolygon', () => {
  const enclosed = (
    document: ScattoCadDocument,
    polygon: { x: number; y: number }[],
    worldPerPixel = 0.001,
  ): string[] =>
    dimensionsEnclosedByPolygon(
      document.dimensions,
      document,
      polygon,
      worldPerPixel,
    );

  it('selects only dimensions fully inside or on the polygon', () => {
    const document = documentWith([linearDimension()]);
    expect(
      enclosed(document, [
        { x: -5, y: -5 },
        { x: 15, y: -5 },
        { x: 15, y: 20 },
        { x: -5, y: 20 },
      ]),
    ).toEqual(['dimension']);
    // The left half only: the dimension line leaves the polygon.
    expect(
      enclosed(document, [
        { x: -5, y: -5 },
        { x: 5, y: -5 },
        { x: 5, y: 20 },
        { x: -5, y: 20 },
      ]),
    ).toEqual([]);
  });

  it('rejects a concave polygon whose notch crosses the dimension line', () => {
    const document = documentWith([linearDimension()]);
    // Both dimension-line endpoints (0,5) and (10,5) sit in the side columns,
    // but the middle (5,5) lies in the open notch between them.
    expect(
      enclosed(document, [
        { x: -5, y: -5 },
        { x: 15, y: -5 },
        { x: 15, y: 15 },
        { x: 9, y: 15 },
        { x: 9, y: 4 },
        { x: 1, y: 4 },
        { x: 1, y: 15 },
        { x: -5, y: 15 },
      ]),
    ).toEqual([]);
  });

  it('checks the label box even when every line is inside', () => {
    const document = documentWith([linearDimension()]);
    // At worldPerPixel 1 the label box (y 6..22) rises above all lines (y <= 7).
    const worldPerPixel = 1;
    const geometry = resolveDimension(document.dimensions[0]!, document);
    const segmentMaxY = Math.max(
      ...geometry.segments.flatMap(([start, end]) => [start.y, end.y]),
    );
    // TEXT_TOP_PX of the drawn label box above its anchor.
    const labelTop = geometry.textPosition.y + 17 * worldPerPixel;
    expect(labelTop).toBeGreaterThan(segmentMaxY);
    const box = (maxY: number) => [
      { x: -20, y: -20 },
      { x: 30, y: -20 },
      { x: 30, y: maxY },
      { x: -20, y: maxY },
    ];
    // The polygon top cuts through the label box but stays above all lines.
    expect(
      enclosed(document, box((segmentMaxY + labelTop) / 2), worldPerPixel),
    ).toEqual([]);
    expect(enclosed(document, box(labelTop + 1), worldPerPixel)).toEqual([
      'dimension',
    ]);
  });

  it('checks the resolved arc sweep', () => {
    const arc: GeometryEntityData = {
      id: 'arc',
      type: 'arc',
      layerId: layer.id,
      center: { x: 0, y: 0 },
      radius: 10,
      startAngle: 0,
      endAngle: Math.PI / 2,
    };
    const document = documentWith([arcLengthDimension()], [arc]);
    expect(
      enclosed(document, [
        { x: -5, y: -5 },
        { x: 25, y: -5 },
        { x: 25, y: 25 },
        { x: -5, y: 25 },
      ]),
    ).toEqual(['arc-length']);
    // Cuts off the dimension arc and extension line near the Y axis.
    expect(
      enclosed(document, [
        { x: 2, y: -5 },
        { x: 25, y: -5 },
        { x: 25, y: 25 },
        { x: 2, y: 25 },
      ]),
    ).toEqual([]);
  });

  it('skips locked or hidden layers', () => {
    const polygon = [
      { x: -5, y: -5 },
      { x: 15, y: -5 },
      { x: 15, y: 20 },
      { x: -5, y: 20 },
    ];
    expect(
      enclosed(
        documentWith([linearDimension()], [], [{ ...layer, locked: true }]),
        polygon,
      ),
    ).toEqual([]);
    expect(
      enclosed(
        documentWith([linearDimension()], [], [{ ...layer, visible: false }]),
        polygon,
      ),
    ).toEqual([]);
  });

  it('selects a balloon whose full-circle frame lies inside the polygon', () => {
    const document = documentWith([balloonDimension()]);
    expect(
      enclosed(document, [
        { x: -10, y: -10 },
        { x: 120, y: -10 },
        { x: 120, y: 10 },
        { x: -10, y: 10 },
      ]),
    ).toEqual(['balloon']);
    // The polygon edge x=102 cuts the frame ring (center (100,0), radius 5),
    // so the balloon is not fully enclosed even though leader and label are.
    expect(
      enclosed(document, [
        { x: -10, y: -10 },
        { x: 102, y: -10 },
        { x: 102, y: 10 },
        { x: -10, y: 10 },
      ]),
    ).toEqual([]);
  });
});
