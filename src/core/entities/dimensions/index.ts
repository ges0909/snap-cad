// Dimension geometry: resolving, hit testing, anchoring and building dimensions.
export {
  lineIntersection,
  resolveAnchor,
  resolveDimension,
  selectArcLengthSubArc,
  type ArcLengthSubArc,
  type DimensionGeometry,
  type DimensionTerminator,
} from './resolve';
export {
  dimensionBounds,
  dimensionHitAt,
  dimensionTextHitAt,
  dimensionsIntersectingSegment,
  dimensionsEnclosedByPolygon,
  dimensionsInArea,
  isOnDimensionText,
  selectableDimensionIds,
  type DimensionTextMeasure,
} from './hit';
export { makeDimensionAnchor, makeLineParameterAnchor } from './anchors';
export {
  measurePerpendicularBaseline,
  perpendicularBaselineOffset,
  type PerpendicularBaselineMeasurement,
} from './perpendicularBaseline';
export {
  measurePerpendicularChain,
  perpendicularChainOffset,
  type PerpendicularChainMeasurement,
} from './perpendicularChain';
export {
  alignedOffsetDistance,
  baselineOffset,
  buildActiveDimension,
  chainOffset,
  linearOrientationForPlacement,
  obliqueBaselineOffset,
  obliqueChainOffset,
} from './build';
