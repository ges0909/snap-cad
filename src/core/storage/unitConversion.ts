import type {
  DimensionAnchorRef,
  GeometryEntityData,
  Point2D,
  ScattoCadDocument,
  UnitSystem,
} from './DocumentSchema';
import { MM_PER_UNIT } from '../math/units';

/**
 * Converts a document to a new unit system, scaling all lengths so real-world
 * sizes stay constant. Angles, rotations and entity references stay unchanged.
 */
export function convertDocumentUnits(
  document: ScattoCadDocument,
  target: UnitSystem,
): ScattoCadDocument {
  const source = document.units;
  if (source === target) return document;
  const factor = MM_PER_UNIT[source] / MM_PER_UNIT[target];
  const point = (p: Point2D): Point2D => ({
    x: p.x * factor,
    y: p.y * factor,
  });
  const anchor = (ref: DimensionAnchorRef): DimensionAnchorRef => ({
    ...ref,
    fallbackPoint: point(ref.fallbackPoint),
  });
  const scaleLineWidth = <T extends { lineWidth?: number }>(item: T): T =>
    item.lineWidth === undefined
      ? item
      : { ...item, lineWidth: item.lineWidth * factor };
  const scaleArrowWidth = <T extends { arrowWidth?: number }>(item: T): T =>
    item.arrowWidth === undefined
      ? item
      : { ...item, arrowWidth: item.arrowWidth * factor };
  const scaledTolerances = (dimension: {
    toleranceUpper?: number;
    toleranceLower?: number;
  }) => ({
    ...(dimension.toleranceUpper === undefined
      ? {}
      : { toleranceUpper: dimension.toleranceUpper * factor }),
    ...(dimension.toleranceLower === undefined
      ? {}
      : { toleranceLower: dimension.toleranceLower * factor }),
  });
  const entities = document.entities.map((entity): GeometryEntityData => {
    switch (entity.type) {
      case 'line':
        return {
          ...scaleArrowWidth(scaleLineWidth(entity)),
          start: point(entity.start),
          end: point(entity.end),
        };
      case 'circle':
        return {
          ...scaleLineWidth(entity),
          center: point(entity.center),
          radius: entity.radius * factor,
        };
      case 'arc':
        return {
          ...scaleArrowWidth(scaleLineWidth(entity)),
          center: point(entity.center),
          radius: entity.radius * factor,
        };
      case 'rectangle':
        return {
          ...scaleLineWidth(entity),
          origin: point(entity.origin),
          width: entity.width * factor,
          height: entity.height * factor,
        };
      case 'polyline':
        return {
          ...scaleLineWidth(entity),
          vertices: entity.vertices.map(point),
          ...(entity.wallThickness === undefined
            ? {}
            : { wallThickness: entity.wallThickness * factor }),
          ...(entity.wallSources
            ? {
                wallSources: entity.wallSources.map((source) => ({
                  ...source,
                  axisStart: point(source.axisStart),
                  axisEnd: point(source.axisEnd),
                  offset: point(source.offset),
                })),
              }
            : {}),
        };
      case 'ellipse':
        return {
          ...scaleLineWidth(entity),
          center: point(entity.center),
          radiusX: entity.radiusX * factor,
          radiusY: entity.radiusY * factor,
        };
    }
  });
  const dimensions = document.dimensions.map((dimension) => {
    switch (dimension.type) {
      case 'dimension_linear':
      case 'dimension_aligned':
        return {
          ...scaleLineWidth(dimension),
          ...scaledTolerances(dimension),
          offsetDistance: dimension.offsetDistance * factor,
          anchor1: anchor(dimension.anchor1),
          anchor2: anchor(dimension.anchor2),
        };
      case 'dimension_perpendicularBaseline':
      case 'dimension_perpendicularChain':
        return {
          ...scaleLineWidth(dimension),
          ...scaledTolerances(dimension),
          offsetDistance: dimension.offsetDistance * factor,
          anchor1: anchor(dimension.anchor1),
          anchor2: anchor(dimension.anchor2),
        };
      case 'dimension_radial':
        return {
          ...scaleLineWidth(dimension),
          ...scaledTolerances(dimension),
          leaderLength: dimension.leaderLength * factor,
        };
      case 'dimension_angular':
        return {
          ...scaleLineWidth(dimension),
          ...scaledTolerances(dimension),
          arcRadius: dimension.arcRadius * factor,
        };
      case 'dimension_arcLength':
        return {
          ...scaleLineWidth(dimension),
          ...scaledTolerances(dimension),
          arcOffset: dimension.arcOffset * factor,
        };
      case 'dimension_centerLine':
        return {
          ...scaleLineWidth(dimension),
          overlap: dimension.overlap * factor,
        };
      case 'dimension_balloon':
        return {
          ...scaleLineWidth(dimension),
          anchor: anchor(dimension.anchor),
          balloonPoint: point(dimension.balloonPoint),
          width: dimension.width * factor,
        };
    }
  });
  return {
    ...document,
    units: target,
    layers: document.layers.map((layer) => ({
      ...layer,
      lineWidth: layer.lineWidth * factor,
    })),
    entities,
    dimensions,
    hatches: document.hatches?.map((hatch) => ({
      ...scaleLineWidth(hatch),
      spacing: hatch.spacing * factor,
    })),
    texts: document.texts?.map((text) => ({
      ...scaleLineWidth(text),
      position: point(text.position),
      height: text.height * factor,
    })),
    drawingSettings: document.drawingSettings
      ? {
          ...document.drawingSettings,
          gridSpacing: document.drawingSettings.gridSpacing * factor,
          ...(document.drawingSettings.nudgeDistance !== undefined
            ? {
                nudgeDistance: document.drawingSettings.nudgeDistance * factor,
              }
            : {}),
          defaultLayerStyle: {
            ...document.drawingSettings.defaultLayerStyle,
            lineWidth:
              document.drawingSettings.defaultLayerStyle.lineWidth * factor,
          },
        }
      : undefined,
  };
}
