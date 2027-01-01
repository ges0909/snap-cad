// Resolves dimensions and their anchors to drawable geometry.
import type {
  DimensionAnchorRef,
  DimensionEntityData,
  GeometryEntityData,
  Point2D,
  ScattoCadDocument,
} from '../../storage/DocumentSchema';
import { rectangleCorners, type Bounds } from '../geometry';
import {
  EPSILON,
  angle,
  distance,
  fromAngle,
  length,
  normalize,
  rotate,
  subtract,
  type Vector2,
} from '../../math/Vector2';
import { MM_PER_UNIT } from '../../math/units';
import { dimensionNumberFormat, formatDimensionValue } from './format';
import { measurePerpendicularBaseline } from './perpendicularBaseline';
import { measurePerpendicularChain } from './perpendicularChain';

/** End mark on a dimension line: its position and the unit direction of the line it terminates. */
export interface DimensionTerminator {
  point: Vector2;
  direction: Vector2;
}
export interface DimensionGeometry {
  dimensionId: string;
  segments: Array<[Vector2, Vector2]>;
  terminators: DimensionTerminator[];
  arc?: {
    center: Vector2;
    radius: number;
    startAngle: number;
    endAngle: number;
  };
  text: string;
  textPosition: Vector2;
  /** Horizontal label beside a vertical dimension line, centered along it. */
  textSide?: 'left' | 'right';
  /** False for balloons: the label sits inside the frame, no background box. */
  textBackground?: boolean;
  /** Original points shown only by the perpendicular-baseline overlay preview. */
  perpendicular?: { target: Vector2; projection: Vector2 };
}

const TEXT_PAD_PX = 4;
const TEXT_TOP_PX = 17;
const TEXT_BOTTOM_PX = 1;
const TEXT_BASELINE_PX = 3;
const TEXT_BOX_HEIGHT_PX = 16;

export type DimensionTextMeasure = (text: string) => number;
export interface DimensionTextLayout {
  bounds: Bounds;
  /** World-space baseline anchor used by the canvas renderer. */
  textPosition: Vector2;
}

/** Shared measurement-label layout for canvas rendering and hit testing. */
export function dimensionTextLayout(
  geometry: DimensionGeometry,
  worldPerPixel: number,
  fontScale: number,
  measureText: DimensionTextMeasure,
): DimensionTextLayout | null {
  if (!geometry.text) return null;
  const anchor = geometry.textPosition;
  const scale = fontScale * worldPerPixel;
  const width = measureText(geometry.text) * worldPerPixel;
  const padding = TEXT_PAD_PX * scale;
  if (geometry.textSide) {
    const direction = geometry.textSide === 'right' ? 1 : -1;
    const nearX = anchor.x + direction * TEXT_BOTTOM_PX * scale;
    const farX = nearX + direction * (width + 2 * padding);
    const halfHeight = (TEXT_BOX_HEIGHT_PX / 2) * scale;
    return {
      bounds: {
        minX: Math.min(nearX, farX),
        maxX: Math.max(nearX, farX),
        minY: anchor.y - halfHeight,
        maxY: anchor.y + halfHeight,
      },
      textPosition: {
        x: (nearX + farX) / 2,
        y:
          anchor.y -
          (TEXT_BOX_HEIGHT_PX / 2 - (TEXT_BASELINE_PX - TEXT_BOTTOM_PX)) *
            scale,
      },
    };
  }
  const halfWidth = width / 2 + padding;
  return {
    bounds: {
      minX: anchor.x - halfWidth,
      maxX: anchor.x + halfWidth,
      minY: anchor.y + TEXT_BOTTOM_PX * scale,
      maxY: anchor.y + TEXT_TOP_PX * scale,
    },
    textPosition: {
      x: anchor.x,
      y: anchor.y + TEXT_BASELINE_PX * scale,
    },
  };
}

export const asVector = (value: Point2D): Vector2 => ({
  x: value.x,
  y: value.y,
});
function resolveLineParameter(
  reference: DimensionAnchorRef,
  entity: GeometryEntityData,
): Vector2 | null {
  if (entity.type === 'line' && reference.lineParameter !== undefined) {
    const t = reference.lineParameter;
    return {
      x: entity.start.x + (entity.end.x - entity.start.x) * t,
      y: entity.start.y + (entity.end.y - entity.start.y) * t,
    };
  }
  if (
    (entity.type === 'polyline' || entity.type === 'rectangle') &&
    reference.lineParameter !== undefined &&
    reference.segmentIndex !== undefined
  ) {
    const vertices =
      entity.type === 'rectangle'
        ? rectangleCorners(
            entity.origin,
            entity.width,
            entity.height,
            entity.rotation,
          )
        : entity.vertices;
    const segmentCount =
      entity.type === 'rectangle'
        ? 4
        : vertices.length - 1 + (entity.closed ? 1 : 0);
    if (segmentCount > 0) {
      const index = Math.max(
        0,
        Math.min(segmentCount - 1, reference.segmentIndex),
      );
      const start = vertices[index]!;
      const end = vertices[(index + 1) % vertices.length]!;
      const t = reference.lineParameter;
      return {
        x: start.x + (end.x - start.x) * t,
        y: start.y + (end.y - start.y) * t,
      };
    }
  }
  return null;
}

function resolveEndpointStart(
  reference: DimensionAnchorRef,
  entity: GeometryEntityData,
): Vector2 | null {
  if (entity.type === 'line') return asVector(entity.start);
  if (entity.type === 'arc')
    return pointAt(entity.center, entity.radius, entity.startAngle);
  if (entity.type === 'polyline')
    return asVector(entity.vertices[0] ?? reference.fallbackPoint);
  return null;
}

function resolveEndpointEnd(
  reference: DimensionAnchorRef,
  entity: GeometryEntityData,
): Vector2 | null {
  if (entity.type === 'line') return asVector(entity.end);
  if (entity.type === 'arc')
    return pointAt(entity.center, entity.radius, entity.endAngle);
  if (entity.type === 'polyline')
    return asVector(entity.vertices.at(-1) ?? reference.fallbackPoint);
  return null;
}

function resolveMidpoint(
  reference: DimensionAnchorRef,
  entity: GeometryEntityData,
): Vector2 | null {
  if (entity.type === 'line') return midpoint(entity.start, entity.end);
  if (entity.type === 'arc') {
    const sweep =
      entity.counterClockwise === false
        ? -(
            (((entity.startAngle - entity.endAngle) % (2 * Math.PI)) +
              2 * Math.PI) %
            (2 * Math.PI)
          )
        : (((entity.endAngle - entity.startAngle) % (2 * Math.PI)) +
            2 * Math.PI) %
          (2 * Math.PI);
    return pointAt(entity.center, entity.radius, entity.startAngle + sweep / 2);
  }
  if (entity.type === 'rectangle') {
    const corners = rectangleCorners(
      entity.origin,
      entity.width,
      entity.height,
      entity.rotation,
    );
    const index = Math.max(
      0,
      Math.min(
        3,
        reference.segmentIndex ??
          nearestMidpointIndex(corners, reference.fallbackPoint),
      ),
    );
    return midpoint(corners[index]!, corners[(index + 1) % 4]!);
  }
  if (entity.type === 'polyline' && entity.vertices.length > 1) {
    const segmentCount = entity.vertices.length - 1 + (entity.closed ? 1 : 0);
    const index = Math.max(
      0,
      Math.min(
        segmentCount - 1,
        reference.segmentIndex ??
          nearestPolylineMidpointIndex(
            entity.vertices,
            reference.fallbackPoint,
            entity.closed,
          ),
      ),
    );
    return midpoint(
      entity.vertices[index]!,
      entity.vertices[(index + 1) % entity.vertices.length]!,
    );
  }
  return null;
}

function resolveCenter(
  _reference: DimensionAnchorRef,
  entity: GeometryEntityData,
): Vector2 | null {
  if (entity.type === 'circle' || entity.type === 'arc')
    return asVector(entity.center);
  if (entity.type === 'rectangle') {
    const corners = rectangleCorners(
      entity.origin,
      entity.width,
      entity.height,
      entity.rotation,
    );
    return midpoint(corners[0]!, corners[2]!);
  }
  return null;
}

function resolveQuadrant(
  reference: DimensionAnchorRef,
  entity: GeometryEntityData,
): Vector2 | null {
  if (entity.type === 'circle' || entity.type === 'arc') {
    if (reference.quadrantIndex !== undefined)
      return pointAt(
        entity.center,
        entity.radius,
        (reference.quadrantIndex * Math.PI) / 2,
      );
    const direction = angle({
      x: reference.fallbackPoint.x - entity.center.x,
      y: reference.fallbackPoint.y - entity.center.y,
    });
    return pointAt(entity.center, entity.radius, direction);
  }
  return null;
}

function resolveCorner(
  reference: DimensionAnchorRef,
  entity: GeometryEntityData,
): Vector2 | null {
  if (entity.type === 'rectangle')
    return (
      rectangleCorners(
        entity.origin,
        entity.width,
        entity.height,
        entity.rotation,
      )[reference.cornerIndex ?? 0] ?? asVector(reference.fallbackPoint)
    );
  return null;
}

function resolveVertex(
  reference: DimensionAnchorRef,
  entity: GeometryEntityData,
): Vector2 | null {
  if (entity.type === 'polyline')
    return asVector(
      entity.vertices[reference.vertexIndex ?? 0] ?? reference.fallbackPoint,
    );
  if (entity.type === 'rectangle')
    return (
      rectangleCorners(
        entity.origin,
        entity.width,
        entity.height,
        entity.rotation,
      )[reference.cornerIndex ?? 0] ?? asVector(reference.fallbackPoint)
    );
  return null;
}

const ANCHOR_RESOLVERS: Record<
  DimensionAnchorRef['anchorType'],
  (reference: DimensionAnchorRef, entity: GeometryEntityData) => Vector2 | null
> = {
  line_parameter: resolveLineParameter,
  endpoint_start: resolveEndpointStart,
  endpoint_end: resolveEndpointEnd,
  midpoint: resolveMidpoint,
  center: resolveCenter,
  quadrant: resolveQuadrant,
  corner: resolveCorner,
  vertex: resolveVertex,
};

export function resolveAnchor(
  reference: DimensionAnchorRef,
  entities: readonly GeometryEntityData[],
): Vector2 {
  const entity = entities.find(
    (candidate) => candidate.id === reference.entityId,
  );
  if (!entity) return asVector(reference.fallbackPoint);
  const resolver = ANCHOR_RESOLVERS[reference.anchorType];
  return resolver(reference, entity) ?? asVector(reference.fallbackPoint);
}
interface ResolveCacheEntry {
  entities: readonly GeometryEntityData[];
  precision: number;
  units: ScattoCadDocument['units'];
  formatKey: string;
  geometry: DimensionGeometry;
}

// Memoized per dimension object. Dimension edits always replace the dimension
// object (a new WeakMap key); entity edits replace the document.entities array
// and precision edits bump document.precision — both are checked per call, so
// replaced inputs invalidate correctly. The returned geometry is shared between
// callers: treat it as read-only.
let resolveCache = new WeakMap<DimensionEntityData, ResolveCacheEntry>();

/** Drops all memoized geometry. Required after mutating entities or dimensions
 *  in place: identity-based invalidation cannot see in-place edits. */
export function invalidateDimensionResolveCache(): void {
  resolveCache = new WeakMap();
}

interface ArcLengthSubArc {
  startAngle: number;
  endAngle: number;
  /** Signed sweep in radians: positive counterclockwise, negative clockwise. */
  sweep: number;
}

/**
 * Picks the sub-arc from startAngle to endAngle that passes through midAngle.
 * The mid angle disambiguates the two possible arc directions between the
 * start and end angles. Returns null for degenerate picks (coincident
 * angles), where no unique sub-arc exists.
 */
export function selectArcLengthSubArc(
  startAngle: number,
  midAngle: number,
  endAngle: number,
): ArcLengthSubArc | null {
  const tau = Math.PI * 2;
  const norm = (value: number) => ((value % tau) + tau) % tau;
  const eps = 1e-9;
  const ccwSweep = norm(endAngle - startAngle);
  const cwSweep = norm(startAngle - endAngle);
  const midCcwt = norm(midAngle - startAngle);
  const midCwt = norm(startAngle - midAngle);
  if (midCcwt > eps && midCcwt < ccwSweep - eps)
    return { startAngle, endAngle, sweep: ccwSweep };
  if (midCwt > eps && midCwt < cwSweep - eps)
    return { startAngle, endAngle, sweep: -cwSweep };
  return null;
}

export function resolveDimension(
  dimension: DimensionEntityData,
  document: Pick<
    ScattoCadDocument,
    'entities' | 'precision' | 'drawingSettings' | 'units'
  >,
): DimensionGeometry {
  const format = dimensionNumberFormat(document);
  const formatKey = `${format.leadingZeros}|${format.trailingZeros}|${format.fractionDenominator}`;
  const cached = resolveCache.get(dimension);
  if (
    cached &&
    cached.entities === document.entities &&
    cached.precision === document.precision &&
    cached.units === document.units &&
    cached.formatKey === formatKey
  ) {
    return cached.geometry;
  }
  const geometry = computeDimensionGeometry(dimension, document);
  resolveCache.set(dimension, {
    entities: document.entities,
    precision: document.precision,
    units: document.units,
    formatKey,
    geometry,
  });
  return geometry;
}

function computeDimensionGeometry(
  dimension: DimensionEntityData,
  document: Pick<
    ScattoCadDocument,
    'entities' | 'precision' | 'drawingSettings' | 'units'
  >,
): DimensionGeometry {
  const numberFormat = dimensionNumberFormat(document);
  const fmt = (value: number) =>
    formatDimensionValue(value, document.precision, numberFormat);
  switch (dimension.type) {
    case 'dimension_linear':
      return computeLinearGeometry(dimension, document, fmt);
    case 'dimension_aligned':
      return computeAlignedGeometry(dimension, document, fmt);
    case 'dimension_perpendicularBaseline':
      return computePerpendicularBaselineGeometry(dimension, document, fmt);
    case 'dimension_perpendicularChain':
      return computePerpendicularChainGeometry(dimension, document, fmt);
    case 'dimension_radial':
      return computeRadialGeometry(dimension, document, fmt);
    case 'dimension_arcLength':
      return computeArcLengthGeometry(dimension, document, fmt);
    case 'dimension_balloon':
      return computeBalloonGeometry(dimension, document);
    case 'dimension_centerLine':
      return computeCenterLineGeometry(dimension, document);
    case 'dimension_angular':
      return computeAngularGeometry(dimension, document, fmt);
  }
}

type DimensionDocument = Pick<
  ScattoCadDocument,
  'entities' | 'precision' | 'drawingSettings' | 'units'
>;
type Fmt = (value: number) => string;

function emptyGeometry(
  dimension: DimensionEntityData,
  text = '',
): DimensionGeometry {
  return {
    dimensionId: dimension.id,
    segments: [],
    terminators: [],
    text,
    textPosition: { x: 0, y: 0 },
  };
}

function computeLinearGeometry(
  dimension: Extract<DimensionEntityData, { type: 'dimension_linear' }>,
  document: DimensionDocument,
  fmt: Fmt,
): DimensionGeometry {
  const first = resolveAnchor(dimension.anchor1, document.entities);
  const second = resolveAnchor(dimension.anchor2, document.entities);
  const horizontal = dimension.orientation === 'horizontal';
  const dimY = first.y + dimension.offsetDistance;
  const dimX = first.x + dimension.offsetDistance;
  const offsetA = horizontal
    ? { x: first.x, y: dimY }
    : { x: dimX, y: first.y };
  const offsetB = horizontal
    ? { x: second.x, y: dimY }
    : { x: dimX, y: second.y };
  const measured = horizontal
    ? Math.abs(second.x - first.x)
    : Math.abs(second.y - first.y);
  const gap = extensionGap(document);
  return {
    dimensionId: dimension.id,
    segments: [
      [extensionStart(first, offsetA, gap), extensionEnd(first, offsetA, gap)],
      [
        extensionStart(second, offsetB, gap),
        extensionEnd(second, offsetB, gap),
      ],
      [offsetA, offsetB],
    ],
    terminators: lineTerminators(offsetA, offsetB),
    text: fmt(measured),
    textPosition: midpoint(offsetA, offsetB),
    ...(horizontal
      ? {}
      : { textSide: dimension.offsetDistance >= 0 ? 'right' : 'left' }),
  };
}

function computeAlignedGeometry(
  dimension: Extract<DimensionEntityData, { type: 'dimension_aligned' }>,
  document: DimensionDocument,
  fmt: Fmt,
): DimensionGeometry {
  const first = resolveAnchor(dimension.anchor1, document.entities);
  const second = resolveAnchor(dimension.anchor2, document.entities);
  const direction = normalize(subtract(second, first));
  const perpendicular = rotate(direction, Math.PI / 2);
  const offset = {
    x: perpendicular.x * dimension.offsetDistance,
    y: perpendicular.y * dimension.offsetDistance,
  };
  const offsetA = { x: first.x + offset.x, y: first.y + offset.y };
  const offsetB = { x: second.x + offset.x, y: second.y + offset.y };
  const gap = extensionGap(document);
  const vertical =
    Math.abs(offsetA.x - offsetB.x) <= EPSILON &&
    Math.abs(offsetA.y - offsetB.y) > EPSILON;
  return {
    dimensionId: dimension.id,
    segments: [
      [extensionStart(first, offsetA, gap), extensionEnd(first, offsetA, gap)],
      [
        extensionStart(second, offsetB, gap),
        extensionEnd(second, offsetB, gap),
      ],
      [offsetA, offsetB],
    ],
    terminators: lineTerminators(offsetA, offsetB),
    text: fmt(distance(first, second)),
    textPosition: midpoint(offsetA, offsetB),
    ...(vertical ? { textSide: offset.x >= 0 ? 'right' : 'left' } : {}),
  };
}

function computePerpendicularBaselineGeometry(
  dimension: Extract<
    DimensionEntityData,
    { type: 'dimension_perpendicularBaseline' }
  >,
  document: DimensionDocument,
  fmt: Fmt,
): DimensionGeometry {
  const baseline = document.entities.find(
    (entity): entity is Extract<GeometryEntityData, { type: 'line' }> =>
      entity.id === dimension.baselineEntityId && entity.type === 'line',
  );
  if (!baseline) return emptyGeometry(dimension);
  const target = resolveAnchor(dimension.anchor2, document.entities);
  const measurement = measurePerpendicularBaseline(baseline, target);
  if (!measurement) return emptyGeometry(dimension);
  const offset = {
    x: measurement.direction.x * dimension.offsetDistance,
    y: measurement.direction.y * dimension.offsetDistance,
  };
  const dimensionStart = {
    x: measurement.projection.x + offset.x,
    y: measurement.projection.y + offset.y,
  };
  const dimensionEnd = { x: target.x + offset.x, y: target.y + offset.y };
  const gap = extensionGap(document);
  return {
    dimensionId: dimension.id,
    segments: [
      [
        extensionStart(measurement.projection, dimensionStart, gap),
        extensionEnd(measurement.projection, dimensionStart, gap),
      ],
      [
        extensionStart(target, dimensionEnd, gap),
        extensionEnd(target, dimensionEnd, gap),
      ],
      [dimensionStart, dimensionEnd],
    ],
    terminators: lineTerminators(dimensionStart, dimensionEnd),
    text: fmt(measurement.distance),
    textPosition: midpoint(dimensionStart, dimensionEnd),
    perpendicular: {
      target,
      projection: measurement.projection,
    },
  };
}

function computePerpendicularChainGeometry(
  dimension: Extract<
    DimensionEntityData,
    { type: 'dimension_perpendicularChain' }
  >,
  document: DimensionDocument,
  fmt: Fmt,
): DimensionGeometry {
  const baseline = document.entities.find(
    (entity): entity is Extract<GeometryEntityData, { type: 'line' }> =>
      entity.id === dimension.baselineEntityId && entity.type === 'line',
  );
  if (!baseline) return emptyGeometry(dimension);
  const first = resolveAnchor(dimension.anchor1, document.entities);
  const second = resolveAnchor(dimension.anchor2, document.entities);
  const measurement = measurePerpendicularChain(baseline, first, second);
  if (!measurement) return emptyGeometry(dimension);
  const offset = {
    x: measurement.direction.x * dimension.offsetDistance,
    y: measurement.direction.y * dimension.offsetDistance,
  };
  const lineBase = {
    x: measurement.projection.x + offset.x,
    y: measurement.projection.y + offset.y,
  };
  // endB equals second + offset; the dimension line is perpendicular to
  // the baseline and the extension lines run parallel to it.
  const endA = {
    x: lineBase.x + measurement.normal.x * measurement.hA,
    y: lineBase.y + measurement.normal.y * measurement.hA,
  };
  const endB = {
    x: lineBase.x + measurement.normal.x * measurement.hB,
    y: lineBase.y + measurement.normal.y * measurement.hB,
  };
  const gap = extensionGap(document);
  return {
    dimensionId: dimension.id,
    segments: [
      [extensionStart(first, endA, gap), extensionEnd(first, endA, gap)],
      [extensionStart(second, endB, gap), extensionEnd(second, endB, gap)],
      [endA, endB],
    ],
    terminators: lineTerminators(endA, endB),
    text: fmt(measurement.value),
    textPosition: midpoint(endA, endB),
    perpendicular: {
      target: second,
      projection: measurement.projection,
    },
  };
}

function computeRadialGeometry(
  dimension: Extract<DimensionEntityData, { type: 'dimension_radial' }>,
  document: DimensionDocument,
  fmt: Fmt,
): DimensionGeometry {
  const entity = document.entities.find(
    (candidate) => candidate.id === dimension.targetEntityId,
  );
  if (!entity || (entity.type !== 'circle' && entity.type !== 'arc')) {
    // Missing target: no phantom leader geometry at the origin, mirroring the angular fallback.
    return emptyGeometry(dimension);
  }
  const center = asVector(entity.center);
  const radius = entity.radius;
  const radial = fromAngle(dimension.leaderAngle, radius);
  const circlePoint = { x: center.x + radial.x, y: center.y + radial.y };
  const leaderEnd = {
    x:
      center.x +
      fromAngle(dimension.leaderAngle, radius + dimension.leaderLength).x,
    y:
      center.y +
      fromAngle(dimension.leaderAngle, radius + dimension.leaderLength).y,
  };
  const value =
    dimension.mode === 'radius' ? `R${fmt(radius)}` : `Ø${fmt(radius * 2)}`;
  const isDiameter = dimension.mode === 'diameter';
  const leaderDirection = fromAngle(dimension.leaderAngle, 1);
  const oppositePoint = {
    x: center.x - radial.x,
    y: center.y - radial.y,
  };
  const text = value;
  if (dimension.arrowInside) {
    // Graphite Arrow In variants: leader and text stay inside the
    // geometry. ScattoCAD keeps its 45 degree tick terminators (DIN
    // convention) instead of Graphite's arrowheads; the ticks sit on the
    // outline (product-fixed interpretation of the four Graphite tools).
    return {
      dimensionId: dimension.id,
      terminators: isDiameter
        ? [
            { point: circlePoint, direction: leaderDirection },
            { point: oppositePoint, direction: leaderDirection },
          ]
        : [{ point: circlePoint, direction: leaderDirection }],
      segments: isDiameter
        ? [[oppositePoint, circlePoint]]
        : [[center, circlePoint]],
      text,
      textPosition: isDiameter
        ? center
        : { x: center.x + radial.x / 2, y: center.y + radial.y / 2 },
    };
  }
  return {
    dimensionId: dimension.id,
    terminators: isDiameter
      ? [
          { point: circlePoint, direction: leaderDirection },
          {
            point: oppositePoint,
            direction: leaderDirection,
          },
        ]
      : [{ point: circlePoint, direction: leaderDirection }],
    segments: isDiameter
      ? [
          [circlePoint, leaderEnd],
          [oppositePoint, circlePoint],
        ]
      : [
          [center, circlePoint],
          [circlePoint, leaderEnd],
        ],
    text,
    textPosition: leaderEnd,
  };
}

function computeArcLengthGeometry(
  dimension: Extract<DimensionEntityData, { type: 'dimension_arcLength' }>,
  document: DimensionDocument,
  fmt: Fmt,
): DimensionGeometry {
  const entity = document.entities.find(
    (candidate) => candidate.id === dimension.targetEntityId,
  );
  if (!entity || entity.type !== 'arc') {
    // Missing target: no phantom geometry, mirroring the radial fallback.
    return emptyGeometry(dimension);
  }
  const center = asVector(entity.center);
  const tau = Math.PI * 2;
  const norm = (value: number) => ((value % tau) + tau) % tau;
  // Optional three-point sub-arc: the mid angle picks one of the two arc
  // directions between the picked start and end angles.
  const subArc =
    dimension.startAngle !== undefined &&
    dimension.midAngle !== undefined &&
    dimension.endAngle !== undefined
      ? selectArcLengthSubArc(
          dimension.startAngle,
          dimension.midAngle,
          dimension.endAngle,
        )
      : null;
  // The measured sweep follows the arc direction (or the picked sub-arc);
  // the dimension arc itself is always drawn counterclockwise from
  // startAngle to endAngle.
  let sweep: number;
  let startAngle: number;
  let endAngle: number;
  let terminatorAngles: number[];
  let textAngle: number;
  if (subArc) {
    sweep = Math.abs(subArc.sweep);
    const counterClockwise = subArc.sweep > 0;
    // A clockwise sub-arc covers the same points as the counterclockwise
    // arc from the end angle to the start angle.
    startAngle = counterClockwise ? subArc.startAngle : subArc.endAngle;
    endAngle = startAngle + sweep;
    terminatorAngles = [subArc.startAngle, subArc.endAngle];
    textAngle = counterClockwise
      ? subArc.startAngle + sweep / 2
      : subArc.startAngle - sweep / 2;
  } else {
    const clockwise = entity.counterClockwise === false;
    sweep = clockwise
      ? norm(entity.startAngle - entity.endAngle)
      : norm(entity.endAngle - entity.startAngle);
    startAngle = clockwise ? entity.endAngle : entity.startAngle;
    endAngle = clockwise ? entity.startAngle : entity.endAngle;
    while (endAngle < startAngle) endAngle += tau;
    terminatorAngles = [startAngle, endAngle];
    textAngle = (startAngle + endAngle) / 2;
  }
  const radius = entity.radius + dimension.arcOffset;
  const measured = entity.radius * sweep;
  // Graphite omits radial witness lines below 180°. From 180° onward they
  // connect the measured arc to the offset dimension arc with the usual
  // gap and overshoot. A zero offset has no witness-line span.
  const witnessSegments: Array<[Vector2, Vector2]> =
    sweep >= Math.PI - EPSILON && radius > entity.radius
      ? terminatorAngles.map((arcAngle): [Vector2, Vector2] => {
          const origin = pointAt(center, entity.radius, arcAngle);
          const dimensionPoint = pointAt(center, radius, arcAngle);
          const gap = extensionGap(document);
          return [
            extensionStart(origin, dimensionPoint, gap),
            extensionEnd(origin, dimensionPoint, gap),
          ];
        })
      : [];
  return {
    dimensionId: dimension.id,
    segments: witnessSegments,
    terminators: terminatorAngles.map((arcAngle) => ({
      point: pointAt(center, radius, arcAngle),
      direction: fromAngle(arcAngle + Math.PI / 2, 1),
    })),
    arc: { center, radius, startAngle, endAngle },
    text: fmt(measured),
    textPosition: pointAt(center, radius, textAngle),
  };
}

function computeBalloonGeometry(
  dimension: Extract<DimensionEntityData, { type: 'dimension_balloon' }>,
  document: DimensionDocument,
): DimensionGeometry {
  const first = resolveAnchor(dimension.anchor, document.entities);
  const balloon = asVector(dimension.balloonPoint);
  const dx = balloon.x - first.x,
    dy = balloon.y - first.y;
  const leaderLength = Math.hypot(dx, dy);
  const radius = dimension.width / 2;
  if (leaderLength <= EPSILON || radius <= EPSILON) {
    // Degenerate pick: no phantom geometry.
    return {
      dimensionId: dimension.id,
      segments: [],
      terminators: [],
      text: '',
      textPosition: { x: 0, y: 0 },
    };
  }
  const direction = { x: dx / leaderLength, y: dy / leaderLength };
  // Leader from the anchor to the frame edge, tick at the anchor, full
  // circle frame around the balloon point, label centered inside it.
  return {
    dimensionId: dimension.id,
    segments: [
      [
        first,
        {
          x: balloon.x - direction.x * radius,
          y: balloon.y - direction.y * radius,
        },
      ],
    ],
    terminators: [{ point: first, direction }],
    arc: {
      center: balloon,
      radius,
      startAngle: 0,
      endAngle: Math.PI * 2,
    },
    text: dimension.text,
    textPosition: balloon,
    textBackground: false,
  };
}

function computeCenterLineGeometry(
  dimension: Extract<DimensionEntityData, { type: 'dimension_centerLine' }>,
  document: DimensionDocument,
): DimensionGeometry {
  const entity = document.entities.find(
    (candidate) => candidate.id === dimension.targetEntityId,
  );
  if (!entity || (entity.type !== 'circle' && entity.type !== 'arc')) {
    // Missing target: no phantom geometry, mirroring the radial fallback.
    return {
      dimensionId: dimension.id,
      segments: [],
      terminators: [],
      text: '',
      textPosition: { x: 0, y: 0 },
    };
  }
  const center = asVector(entity.center);
  const reach = entity.radius + dimension.overlap;
  // Two perpendicular center lines through the center; each arm reaches
  // `overlap` past the target outline. No measurement text. A thread
  // symbol adds an ISO-style 270° arc at 75% of the radius with the gap
  // in the lower right (product-fixed ratio; the guide gives no geometry).
  return {
    dimensionId: dimension.id,
    segments: [
      [
        { x: center.x - reach, y: center.y },
        { x: center.x + reach, y: center.y },
      ],
      [
        { x: center.x, y: center.y - reach },
        { x: center.x, y: center.y + reach },
      ],
    ],
    terminators: [],
    text: '',
    textPosition: center,
    ...(dimension.threadSymbol && entity.type === 'circle'
      ? {
          arc: {
            center,
            radius: entity.radius * 0.75,
            startAngle: 0,
            endAngle: (3 * Math.PI) / 2,
          },
        }
      : {}),
  };
}

function computeAngularGeometry(
  dimension: Extract<DimensionEntityData, { type: 'dimension_angular' }>,
  document: DimensionDocument,
  fmt: Fmt,
): DimensionGeometry {
  const first = document.entities.find(
    (entity): entity is Extract<GeometryEntityData, { type: 'line' }> =>
      entity.id === dimension.line1EntityId && entity.type === 'line',
  );
  const second = document.entities.find(
    (entity): entity is Extract<GeometryEntityData, { type: 'line' }> =>
      entity.id === dimension.line2EntityId && entity.type === 'line',
  );
  if (!first || !second) return emptyGeometry(dimension, '0°');
  const directionA = subtract(asVector(first.end), asVector(first.start));
  const directionB = subtract(asVector(second.end), asVector(second.start));
  let startAngle = angle(directionA),
    endAngle = angle(directionB);
  while (endAngle < startAngle) endAngle += 2 * Math.PI;
  if (endAngle - startAngle > Math.PI)
    [startAngle, endAngle] = [endAngle, startAngle + 2 * Math.PI];
  const center =
    lineIntersection(
      asVector(first.start),
      asVector(first.end),
      asVector(second.start),
      asVector(second.end),
    ) ?? asVector(first.start);
  const textPosition = pointAt(
    center,
    dimension.arcRadius,
    (startAngle + endAngle) / 2,
  );
  const degrees =
    (Math.min(endAngle - startAngle, 2 * Math.PI - (endAngle - startAngle)) *
      180) /
    Math.PI;
  return {
    dimensionId: dimension.id,
    segments: [],
    terminators: [startAngle, endAngle].map((arcAngle) => ({
      point: pointAt(center, dimension.arcRadius, arcAngle),
      direction: fromAngle(arcAngle + Math.PI / 2, 1),
    })),
    arc: { center, radius: dimension.arcRadius, startAngle, endAngle },
    text: `${fmt(degrees)}°`,
    textPosition,
  };
}

function lineTerminators(a: Vector2, b: Vector2): DimensionTerminator[] {
  const direction =
    length(subtract(b, a)) > 0 ? normalize(subtract(b, a)) : { x: 1, y: 0 };
  return [
    { point: a, direction },
    { point: b, direction },
  ];
}
function midpoint(a: Point2D, b: Point2D): Vector2 {
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
}
function nearestMidpointIndex(
  corners: readonly Point2D[],
  target: Point2D,
): number {
  return corners.reduce((best, corner, index) => {
    const next = corners[(index + 1) % corners.length]!;
    const currentDistance = Math.hypot(
      (corner.x + next.x) / 2 - target.x,
      (corner.y + next.y) / 2 - target.y,
    );
    const bestStart = corners[best]!,
      bestEnd = corners[(best + 1) % corners.length]!;
    const bestDistance = Math.hypot(
      (bestStart.x + bestEnd.x) / 2 - target.x,
      (bestStart.y + bestEnd.y) / 2 - target.y,
    );
    return currentDistance < bestDistance ? index : best;
  }, 0);
}
function nearestPolylineMidpointIndex(
  vertices: readonly Point2D[],
  target: Point2D,
  closed: boolean,
): number {
  const segmentCount = vertices.length - 1 + (closed ? 1 : 0);
  return Array.from({ length: segmentCount }, (_, index) => index).reduce(
    (best, index) => {
      const vertex = vertices[index]!;
      const end = vertices[(index + 1) % vertices.length]!;
      const currentDistance = Math.hypot(
        (vertex.x + end.x) / 2 - target.x,
        (vertex.y + end.y) / 2 - target.y,
      );
      const bestStart = vertices[best]!,
        bestEnd = vertices[(best + 1) % vertices.length]!;
      const bestDistance = Math.hypot(
        (bestStart.x + bestEnd.x) / 2 - target.x,
        (bestStart.y + bestEnd.y) / 2 - target.y,
      );
      return currentDistance < bestDistance ? index : best;
    },
    0,
  );
}
export function pointAt(
  center: Point2D,
  radius: number,
  radians: number,
): Vector2 {
  return {
    x: center.x + radius * Math.cos(radians),
    y: center.y + radius * Math.sin(radians),
  };
}
/** Extension-line gap and overshoot: a constant real-world 2 mm, in document units. */
function extensionGap(document: DimensionDocument): number {
  return 2 / MM_PER_UNIT[document.units];
}
function extensionStart(
  origin: Vector2,
  dimensionPoint: Vector2,
  gap: number,
): Vector2 {
  const direction = normalize(subtract(dimensionPoint, origin));
  return { x: origin.x + direction.x * gap, y: origin.y + direction.y * gap };
}
function extensionEnd(
  origin: Vector2,
  dimensionPoint: Vector2,
  gap: number,
): Vector2 {
  const direction = normalize(subtract(dimensionPoint, origin));
  return {
    x: dimensionPoint.x + direction.x * gap,
    y: dimensionPoint.y + direction.y * gap,
  };
}
export function lineIntersection(
  a1: Vector2,
  a2: Vector2,
  b1: Vector2,
  b2: Vector2,
): Vector2 | null {
  const r = subtract(a2, a1),
    s = subtract(b2, b1);
  const denominator = r.x * s.y - r.y * s.x;
  if (Math.abs(denominator) < 1e-9) return null;
  const t = ((b1.x - a1.x) * s.y - (b1.y - a1.y) * s.x) / denominator;
  return { x: a1.x + t * r.x, y: a1.y + t * r.y };
}
