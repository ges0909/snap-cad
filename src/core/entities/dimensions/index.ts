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
  dimensionsInArea,
  isOnDimensionText,
  selectableDimensionIds,
} from './hit';
export { makeDimensionAnchor } from './anchors';
export {
  alignedOffsetDistance,
  buildActiveDimension,
  horizontalBaselineOffset,
  linearOrientationForPlacement,
} from './build';
