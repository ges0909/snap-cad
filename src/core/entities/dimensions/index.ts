// Dimension geometry: resolving, hit testing, anchoring and building dimensions.
export { lineIntersection } from '../../math/Vector2';
export {
  dimensionTextLayout,
  resolveAnchor,
  resolveDimension,
  selectArcLengthSubArc,
  type DimensionGeometry,
  type DimensionTerminator,
  type DimensionTextLayout,
  type DimensionTextMeasure,
} from './resolve';
export {
  dimensionBounds,
  dimensionHitAt,
  dimensionPlacementHandleHitAt,
  dimensionTextHitAt,
  dimensionsIntersectingSegment,
  dimensionsEnclosedByPolygon,
  dimensionsInArea,
  selectableDimensionIds,
} from './hit';
export { makeDimensionAnchor, makeLineParameterAnchor } from './anchors';
export { measurePerpendicularBaseline } from './perpendicularBaseline';
export {
  measurePerpendicularChain,
  perpendicularChainOffset,
} from './perpendicularChain';
export {
  alignedOffsetDistance,
  baselineOffset,
  buildActiveDimension,
  chainOffset,
  linearOrientationForPlacement,
} from './build';
