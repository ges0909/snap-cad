// Dimension geometry: resolving, hit testing, anchoring and building dimensions.
export {
  lineIntersection,
  resolveAnchor,
  resolveDimension,
  selectArcLengthSubArc,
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
  obliqueBaselineOffset,
  obliqueChainOffset,
} from './build';
