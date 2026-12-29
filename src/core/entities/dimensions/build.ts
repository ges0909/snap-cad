// Builds the dimension a dimension tool would place.
import type {
  DimensionAnchorRef,
  DimensionEntityData,
  GeometryEntityData,
  LayerData,
  Point2D,
} from '../../storage/DocumentSchema';
import {
  normalize,
  rotate,
  subtract,
  EPSILON,
  type Vector2,
} from '../../math/Vector2';
import { dimensionLayerId } from '../../layers/LayerManager';
import {
  isBaselineDimensionTool,
  isChainDimensionTool,
  isOrdinateDimensionTool,
} from '../../tools/ToolTypes';
import {
  asVector,
  lineIntersection,
  resolveAnchor,
  selectArcLengthSubArc,
} from './resolve';
import {
  measurePerpendicularBaseline,
  perpendicularBaselineOffset,
} from './perpendicularBaseline';
import {
  measurePerpendicularChain,
  perpendicularChainOffset,
} from './perpendicularChain';

export function linearOrientationForPlacement(
  first: Point2D,
  second: Point2D,
  place: Point2D,
): 'horizontal' | 'vertical' {
  const minX = Math.min(first.x, second.x),
    maxX = Math.max(first.x, second.x);
  const minY = Math.min(first.y, second.y),
    maxY = Math.max(first.y, second.y);
  const inX = place.x >= minX && place.x <= maxX;
  const inY = place.y >= minY && place.y <= maxY;
  if (inX && !inY) return 'horizontal';
  if (inY && !inX) return 'vertical';
  if (maxX === minX && maxY !== minY) return 'vertical';
  if (maxY === minY && maxX !== minX) return 'horizontal';
  const midX = (minX + maxX) / 2,
    midY = (minY + maxY) / 2;
  return Math.abs(place.y - midY) >= Math.abs(place.x - midX)
    ? 'horizontal'
    : 'vertical';
}
export function alignedOffsetDistance(
  first: Point2D,
  second: Point2D,
  place: Point2D,
): number {
  const direction = normalize(subtract(asVector(second), asVector(first)));
  const perpendicular = rotate(direction, Math.PI / 2);
  const delta = subtract(asVector(place), asVector(first));
  return delta.x * perpendicular.x + delta.y * perpendicular.y;
}

/** Signed stack offset for a baseline dimension from an unchanged base point. */
export function baselineOffset(
  base: Point2D,
  target: Point2D,
  stackIndex: number,
  spacing: number,
  axis: 'horizontal' | 'vertical',
): number | null {
  const delta = axis === 'horizontal' ? target.x - base.x : target.y - base.y;
  if (Math.abs(delta) <= 1e-9) return null;
  return Math.sign(delta) * spacing * (stackIndex + 1);
}

/**
 * Stack offset for an oblique baseline dimension from an unchanged base point.
 * The magnitude grows with the stack index; the side follows the base → target
 * direction through the aligned resolution, so reversed picks flip the side.
 */
export function obliqueBaselineOffset(
  base: Point2D,
  target: Point2D,
  stackIndex: number,
  spacing: number,
): number | null {
  const dx = target.x - base.x,
    dy = target.y - base.y;
  if (Math.hypot(dx, dy) <= 1e-9) return null;
  return spacing * (stackIndex + 1);
}

/**
 * Signed offset for one chain segment. The first segment fixes the side from
 * its pick direction; later segments keep that offset even when the pick
 * direction reverses. Collinear segments share one resolved dimension line;
 * non-collinear segments resolve from their own anchors with the same offset.
 */
export function chainOffset(
  first: Point2D,
  second: Point2D,
  spacing: number,
  fixedOffset: number | null,
  axis: 'horizontal' | 'vertical',
): number | null {
  const delta = axis === 'horizontal' ? second.x - first.x : second.y - first.y;
  if (Math.abs(delta) <= 1e-9) return null;
  return fixedOffset ?? Math.sign(delta) * spacing;
}

/**
 * Signed offset for one oblique chain segment. The first segment fixes the
 * reference direction with a positive offset. The aligned resolution rotates
 * the perpendicular with the segment direction, so an unchanged sign would
 * flip the geometric side on a direction reversal: every later segment flips
 * the sign when its direction opposes the reference, which keeps collinear
 * segments on the same dimension line and side. Non-collinear segments follow
 * their own direction; the sign rule stays deterministic (the resolved offset
 * vector never points against the reference perpendicular).
 */
export function obliqueChainOffset(
  first: Point2D,
  second: Point2D,
  spacing: number,
  referenceDirection: Vector2 | null,
): number | null {
  const dx = second.x - first.x,
    dy = second.y - first.y;
  const length = Math.hypot(dx, dy);
  if (length <= 1e-9) return null;
  if (referenceDirection === null) return spacing;
  const alignment =
    (dx * referenceDirection.x + dy * referenceDirection.y) / length;
  return alignment >= 0 ? spacing : -spacing;
}

/**
 * Builds a dimension entity for the currently active dimension tool.
 * Pure function: no DOM, no UI dependencies.
 */
export function buildActiveDimension(input: {
  activeTool: string;
  dimensionPoints: Vector2[];
  dimensionAnchors: DimensionAnchorRef[];
  dimensionRadialTargetId?: string | null;
  dimensionRadialMode?: 'radius' | 'diameter';
  /** Graphite Arrow In variant (ToolModesHud toggle). */
  dimensionRadialInside?: boolean;
  dimensionArcLengthTargetId?: string | null;
  dimensionArcLengthStartAngle?: number | null;
  dimensionArcLengthMidAngle?: number | null;
  dimensionArcLengthEndAngle?: number | null;
  dimensionCenterLineTargetId?: string | null;
  /** Default arm overlap in document units (HUD distance overrides it). */
  dimensionCenterLineOverlap?: number;
  /** Ctrl/Option+click on a circle adds the thread symbol (Graphite 12-19). */
  dimensionCenterLineThread?: boolean;
  dimensionBalloonAnchor?: DimensionAnchorRef | null;
  dimensionBalloonText?: string;
  /** Frame diameter in document units. */
  dimensionBalloonWidth?: number;
  dimensionAngularLines?: string[];
  dimensionPerpendicularBaselineId?: string | null;
  dimensionBaselineIndex?: number;
  dimensionBaselineSpacing?: number;
  /** Fixed signed offset shared by every ordinate dimension (null until the first). */
  dimensionOrdinateOffset?: number | null;
  dimensionChainOffset?: number | null;
  dimensionChainIndex?: number;
  dimensionChainDirection?: Vector2 | null;
  layers: readonly LayerData[];
  activeLayerId: string;
  entities: readonly GeometryEntityData[];
  place: Vector2;
  id?: string;
  distanceOverride?: number;
}): DimensionEntityData | null {
  const {
    activeTool,
    dimensionPoints,
    dimensionAnchors,
    dimensionRadialTargetId,
    dimensionRadialMode = 'radius',
    dimensionRadialInside = false,
    dimensionArcLengthTargetId,
    dimensionArcLengthStartAngle,
    dimensionArcLengthMidAngle,
    dimensionArcLengthEndAngle,
    dimensionCenterLineTargetId = null,
    dimensionCenterLineOverlap = 3,
    dimensionCenterLineThread = false,
    dimensionBalloonAnchor = null,
    dimensionBalloonText = '1',
    dimensionBalloonWidth = 10,
    dimensionAngularLines = [],
    dimensionPerpendicularBaselineId = null,
    dimensionBaselineIndex = 0,
    dimensionBaselineSpacing = 10,
    dimensionOrdinateOffset = null,
    dimensionChainOffset = null,
    dimensionChainIndex,
    dimensionChainDirection = null,
    layers,
    activeLayerId,
    entities,
    place,
    id = 'dim-preview',
    distanceOverride,
  } = input;
  const layerId = dimensionLayerId(layers, activeLayerId);
  if (
    activeTool === 'dimensionLinear' &&
    dimensionPoints.length === 2 &&
    dimensionAnchors.length === 2
  ) {
    const first = dimensionPoints[0]!,
      second = dimensionPoints[1]!;
    const orientation = linearOrientationForPlacement(first, second, place);
    return {
      id,
      type: 'dimension_linear',
      layerId,
      orientation,
      anchor1: dimensionAnchors[0]!,
      anchor2: dimensionAnchors[1]!,
      offsetDistance:
        distanceOverride ??
        (orientation === 'horizontal' ? place.y - first.y : place.x - first.x),
    };
  }
  if (
    (activeTool === 'dimensionPerpendicularBaseline' ||
      activeTool === 'dimensionPerpendicularOrdinate') &&
    dimensionPoints.length === 2 &&
    dimensionAnchors.length === 2
  ) {
    const baselineId =
      dimensionPerpendicularBaselineId ?? dimensionAnchors[0]!.entityId;
    const baseline = entities.find(
      (entity): entity is Extract<GeometryEntityData, { type: 'line' }> =>
        entity.id === baselineId && entity.type === 'line',
    );
    if (
      !baseline ||
      dimensionAnchors[0]!.entityId !== baseline.id ||
      dimensionAnchors[0]!.anchorType !== 'line_parameter'
    )
      return null;
    const base = resolveAnchor(dimensionAnchors[0]!, entities);
    const target = resolveAnchor(dimensionAnchors[1]!, entities);
    const measurement = measurePerpendicularBaseline(baseline, target);
    if (!measurement || measurement.distance <= 1e-9) return null;
    // Ordinate keeps one fixed offset (first target fixes the side) instead of
    // stacking like the baseline tool.
    const offset =
      activeTool === 'dimensionPerpendicularOrdinate'
        ? perpendicularChainOffset(
            base,
            measurement.projection,
            dimensionBaselineSpacing,
            measurement.direction,
            dimensionOrdinateOffset,
          )
        : perpendicularBaselineOffset(
            base,
            measurement.projection,
            dimensionBaselineIndex,
            dimensionBaselineSpacing,
            measurement.direction,
          );
    return {
      id,
      type: 'dimension_perpendicularBaseline',
      layerId,
      baselineEntityId: baseline.id,
      anchor1: dimensionAnchors[0]!,
      anchor2: dimensionAnchors[1]!,
      offsetDistance: distanceOverride ?? offset,
    };
  }
  if (
    activeTool === 'dimensionObliqueBaseline' &&
    dimensionPoints.length === 2 &&
    dimensionAnchors.length === 2
  ) {
    const stackedOffset = obliqueBaselineOffset(
      dimensionPoints[0]!,
      dimensionPoints[1]!,
      dimensionBaselineIndex,
      dimensionBaselineSpacing,
    );
    if (stackedOffset === null) return null;
    return {
      id,
      type: 'dimension_aligned',
      layerId,
      anchor1: dimensionAnchors[0]!,
      anchor2: dimensionAnchors[1]!,
      offsetDistance: distanceOverride ?? stackedOffset,
    };
  }
  if (
    isOrdinateDimensionTool(activeTool) &&
    dimensionPoints.length === 2 &&
    dimensionAnchors.length === 2
  ) {
    // Ordinate dimensions measure from the unchanged base point like baseline
    // dimensions, but every dimension shares one fixed offset instead of
    // stacking (Graphite 12-8): the first target fixes the side, later picks
    // never flip it.
    const first = dimensionPoints[0]!,
      second = dimensionPoints[1]!;
    const orientation =
      activeTool === 'dimensionVerticalOrdinate' ? 'vertical' : 'horizontal';
    const offset = chainOffset(
      first,
      second,
      dimensionBaselineSpacing,
      dimensionOrdinateOffset,
      orientation,
    );
    if (offset === null) return null;
    return {
      id,
      type: 'dimension_linear',
      layerId,
      orientation,
      anchor1: dimensionAnchors[0]!,
      anchor2: dimensionAnchors[1]!,
      offsetDistance: distanceOverride ?? offset,
    };
  }
  if (
    isBaselineDimensionTool(activeTool) &&
    activeTool !== 'dimensionObliqueBaseline' &&
    activeTool !== 'dimensionPerpendicularBaseline' &&
    dimensionPoints.length === 2 &&
    dimensionAnchors.length === 2
  ) {
    const first = dimensionPoints[0]!,
      second = dimensionPoints[1]!;
    const orientation =
      activeTool === 'dimensionVerticalBaseline' ? 'vertical' : 'horizontal';
    const stackedOffset = baselineOffset(
      first,
      second,
      dimensionBaselineIndex,
      dimensionBaselineSpacing,
      orientation,
    );
    if (stackedOffset === null) return null;
    return {
      id,
      type: 'dimension_linear',
      layerId,
      orientation,
      anchor1: dimensionAnchors[0]!,
      anchor2: dimensionAnchors[1]!,
      offsetDistance: distanceOverride ?? stackedOffset,
    };
  }
  if (
    isChainDimensionTool(activeTool) &&
    dimensionPoints.length === 2 &&
    dimensionAnchors.length === 2
  ) {
    const first = dimensionPoints[0]!,
      second = dimensionPoints[1]!;
    if (activeTool === 'dimensionPerpendicularChain') {
      const baseline = entities.find(
        (entity): entity is Extract<GeometryEntityData, { type: 'line' }> =>
          entity.id === dimensionPerpendicularBaselineId &&
          entity.type === 'line',
      );
      if (!baseline) return null;
      const anchorA = resolveAnchor(dimensionAnchors[0]!, entities);
      const anchorB = resolveAnchor(dimensionAnchors[1]!, entities);
      const measurement = measurePerpendicularChain(baseline, anchorA, anchorB);
      // Zero-lot segments (equal perpendicular coordinates) are rejected.
      if (!measurement || measurement.value <= EPSILON) return null;
      const offset = perpendicularChainOffset(
        anchorA,
        measurement.projection,
        dimensionBaselineSpacing,
        measurement.direction,
        dimensionChainOffset,
      );
      return {
        id,
        type: 'dimension_perpendicularChain',
        layerId,
        baselineEntityId: baseline.id,
        anchor1: dimensionAnchors[0]!,
        anchor2: dimensionAnchors[1]!,
        chainSegmentIndex: dimensionChainIndex ?? 0,
        offsetDistance: offset,
      };
    }
    if (activeTool === 'dimensionObliqueChain') {
      const offset = obliqueChainOffset(
        first,
        second,
        dimensionBaselineSpacing,
        dimensionChainDirection,
      );
      if (offset === null) return null;
      return {
        id,
        type: 'dimension_aligned',
        layerId,
        anchor1: dimensionAnchors[0]!,
        anchor2: dimensionAnchors[1]!,
        offsetDistance: offset,
      };
    }
    const orientation =
      activeTool === 'dimensionVerticalChain' ? 'vertical' : 'horizontal';
    const offset = chainOffset(
      first,
      second,
      dimensionBaselineSpacing,
      dimensionChainOffset,
      orientation,
    );
    if (offset === null) return null;
    return {
      id,
      type: 'dimension_linear',
      layerId,
      orientation,
      anchor1: dimensionAnchors[0]!,
      anchor2: dimensionAnchors[1]!,
      offsetDistance: offset,
    };
  }
  if (
    activeTool === 'dimensionAligned' &&
    dimensionPoints.length === 2 &&
    dimensionAnchors.length === 2
  ) {
    return {
      id,
      type: 'dimension_aligned',
      layerId,
      anchor1: dimensionAnchors[0]!,
      anchor2: dimensionAnchors[1]!,
      offsetDistance:
        distanceOverride ??
        alignedOffsetDistance(dimensionPoints[0]!, dimensionPoints[1]!, place),
    };
  }
  if (activeTool === 'dimensionRadial' && dimensionRadialTargetId) {
    const entity = entities.find(
      (candidate) => candidate.id === dimensionRadialTargetId,
    );
    if (!entity || (entity.type !== 'circle' && entity.type !== 'arc'))
      return null;
    const dx = place.x - entity.center.x,
      dy = place.y - entity.center.y;
    return {
      id,
      type: 'dimension_radial',
      layerId,
      mode: dimensionRadialMode,
      targetEntityId: entity.id,
      leaderAngle: Math.atan2(dy, dx),
      leaderLength:
        distanceOverride ?? Math.max(0, Math.hypot(dx, dy) - entity.radius),
      ...(dimensionRadialInside ? { arrowInside: true } : {}),
    };
  }
  if (activeTool === 'dimensionArcLength' && dimensionArcLengthTargetId) {
    const entity = entities.find(
      (candidate) => candidate.id === dimensionArcLengthTargetId,
    );
    if (!entity || entity.type !== 'arc') return null;
    const dx = place.x - entity.center.x,
      dy = place.y - entity.center.y;
    const dimension = {
      id,
      type: 'dimension_arcLength' as const,
      layerId,
      targetEntityId: entity.id,
      arcOffset:
        distanceOverride ?? Math.max(0, Math.hypot(dx, dy) - entity.radius),
    };
    if (
      dimensionArcLengthStartAngle != null &&
      dimensionArcLengthMidAngle != null &&
      dimensionArcLengthEndAngle != null
    ) {
      // All three picks landed on the arc: measure the sub-arc they select.
      if (
        !selectArcLengthSubArc(
          dimensionArcLengthStartAngle,
          dimensionArcLengthMidAngle,
          dimensionArcLengthEndAngle,
        )
      )
        return null;
      return {
        ...dimension,
        startAngle: dimensionArcLengthStartAngle,
        midAngle: dimensionArcLengthMidAngle,
        endAngle: dimensionArcLengthEndAngle,
      };
    }
    return dimension;
  }
  if (activeTool === 'dimensionBalloon' && dimensionBalloonAnchor) {
    if (dimensionBalloonWidth <= 0) return null;
    const dx = place.x - dimensionBalloonAnchor.fallbackPoint.x,
      dy = place.y - dimensionBalloonAnchor.fallbackPoint.y;
    if (Math.hypot(dx, dy) <= EPSILON) return null;
    return {
      id,
      type: 'dimension_balloon',
      layerId,
      anchor: dimensionBalloonAnchor,
      balloonPoint: { x: place.x, y: place.y },
      text: dimensionBalloonText,
      width: dimensionBalloonWidth,
    };
  }
  if (activeTool === 'dimensionCenterLine' && dimensionCenterLineTargetId) {
    const entity = entities.find(
      (candidate) => candidate.id === dimensionCenterLineTargetId,
    );
    if (!entity || (entity.type !== 'circle' && entity.type !== 'arc'))
      return null;
    return {
      id,
      type: 'dimension_centerLine',
      layerId,
      targetEntityId: entity.id,
      overlap: distanceOverride ?? dimensionCenterLineOverlap,
      lineStyle: 'center',
      ...(entity.type === 'circle' && dimensionCenterLineThread
        ? { threadSymbol: true }
        : {}),
    };
  }
  if (activeTool === 'dimensionAngular' && dimensionAngularLines.length === 2) {
    const first = entities.find(
      (entity): entity is Extract<GeometryEntityData, { type: 'line' }> =>
        entity.id === dimensionAngularLines[0] && entity.type === 'line',
    );
    const second = entities.find(
      (entity): entity is Extract<GeometryEntityData, { type: 'line' }> =>
        entity.id === dimensionAngularLines[1] && entity.type === 'line',
    );
    if (!first || !second) return null;
    const center = lineIntersection(
      first.start,
      first.end,
      second.start,
      second.end,
    );
    if (!center) return null;
    return {
      id,
      type: 'dimension_angular',
      layerId,
      line1EntityId: first.id,
      line2EntityId: second.id,
      arcRadius: Math.max(
        1,
        distanceOverride ?? Math.hypot(place.x - center.x, place.y - center.y),
      ),
    };
  }
  return null;
}
