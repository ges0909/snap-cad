import type {
  GeometryEntityData,
  ScattoCadDocument,
} from '../storage/DocumentSchema';
import {
  arcContainsAngle,
  entityBounds,
  entityGrips,
  rectangleCorners,
  unionBounds,
} from '../entities/geometry';
import { resolveAnchor } from '../entities/dimensions/resolve';
import type {
  BoundsResult,
  GetBoundsParams,
  GetDocumentInfoResult,
  IntersectionResult,
  IntersectionsParams,
  ListEntitiesParams,
  MeasureParams,
  MeasureResult,
  SnapPointResult,
  SnapPointsParams,
} from './types';

export function listEntities(
  document: ScattoCadDocument,
  params: ListEntitiesParams = {},
): GeometryEntityData[] {
  return document.entities.filter((e) => {
    if (params.layerId !== undefined && e.layerId !== params.layerId)
      return false;
    if (params.type !== undefined && e.type !== params.type) return false;
    return true;
  });
}

export function getEntity(
  document: ScattoCadDocument,
  entityId: string,
): GeometryEntityData | undefined {
  return document.entities.find((e) => e.id === entityId);
}

export function getBounds(
  document: ScattoCadDocument,
  params: GetBoundsParams = {},
): BoundsResult | null {
  const ids = params.entityIds ? new Set(params.entityIds) : null;
  const entities = document.entities.filter((e) => !ids || ids.has(e.id));
  if (entities.length === 0) return null;
  let bounds: ReturnType<typeof entityBounds> | null = null;
  for (const e of entities) {
    bounds = unionBounds(bounds, entityBounds(e));
  }
  if (!bounds) return null;
  return {
    minX: bounds.minX,
    minY: bounds.minY,
    maxX: bounds.maxX,
    maxY: bounds.maxY,
  };
}

type AnchorType = Parameters<typeof resolveAnchor>[0]['anchorType'];

/**
 * Anchor types that resolve to a real point on each entity type. resolveAnchor
 * returns the reference fallbackPoint instead of throwing for unsupported
 * combos, so only combos whose resolver returns real geometry are listed:
 * rectangle/polyline midpoints need a segment index and would otherwise pick
 * an arbitrary side through the fallback point. Ellipse is absent because
 * resolveAnchor has no ellipse resolvers; getAnchors handles it directly.
 */
const APPLICABLE_ANCHOR_TYPES: Record<
  Exclude<GeometryEntityData['type'], 'ellipse'>,
  AnchorType[]
> = {
  line: ['endpoint_start', 'endpoint_end', 'midpoint'],
  arc: ['endpoint_start', 'endpoint_end', 'midpoint', 'center'],
  circle: ['center'],
  rectangle: ['center'],
  polyline: ['endpoint_start', 'endpoint_end'],
};

export function getAnchors(
  document: ScattoCadDocument,
  entityId: string,
): Array<{ anchorType: string; point: { x: number; y: number } }> {
  const entity = document.entities.find((e) => e.id === entityId);
  if (!entity) return [];
  // resolveAnchor has no ellipse resolvers; the center is the one real anchor.
  if (entity.type === 'ellipse') {
    return [
      {
        anchorType: 'center',
        point: { x: entity.center.x, y: entity.center.y },
      },
    ];
  }
  // An empty polyline has no real endpoints; its resolver would fall back.
  if (entity.type === 'polyline' && entity.vertices.length === 0) return [];
  const anchors: Array<{
    anchorType: string;
    point: { x: number; y: number };
  }> = [];
  for (const anchorType of APPLICABLE_ANCHOR_TYPES[entity.type]) {
    const p = resolveAnchor(
      { entityId, anchorType, fallbackPoint: { x: 0, y: 0 } },
      document.entities,
    );
    anchors.push({ anchorType, point: { x: p.x, y: p.y } });
  }
  return anchors;
}

export function measure(
  _document: ScattoCadDocument,
  params: MeasureParams,
): MeasureResult {
  const dx = params.point2.x - params.point1.x;
  const dy = params.point2.y - params.point1.y;
  return {
    distance: Math.hypot(dx, dy),
    angleRadians: Math.atan2(dy, dx),
  };
}

export function intersections(
  document: ScattoCadDocument,
  params: IntersectionsParams = {},
): IntersectionResult[] {
  const ids = params.entityIds ? new Set(params.entityIds) : null;
  const entities = document.entities.filter((e) => !ids || ids.has(e.id));
  const results: IntersectionResult[] = [];

  // Line-line intersections
  const lines = entities.filter(
    (e): e is Extract<GeometryEntityData, { type: 'line' }> =>
      e.type === 'line',
  );
  for (let i = 0; i < lines.length; i++) {
    for (let j = i + 1; j < lines.length; j++) {
      const a = lines[i]!;
      const b = lines[j]!;
      const p = lineIntersection(a.start, a.end, b.start, b.end);
      if (p) {
        results.push({
          point: p,
          entityIds: [a.id, b.id],
        });
      }
    }
  }
  return results;
}

function lineIntersection(
  a1: { x: number; y: number },
  a2: { x: number; y: number },
  b1: { x: number; y: number },
  b2: { x: number; y: number },
): { x: number; y: number } | null {
  const denom = (a1.x - a2.x) * (b1.y - b2.y) - (a1.y - a2.y) * (b1.x - b2.x);
  if (Math.abs(denom) < 1e-10) return null;
  const t =
    ((a1.x - b1.x) * (b1.y - b2.y) - (a1.y - b1.y) * (b1.x - b2.x)) / denom;
  const u =
    -((a1.x - a2.x) * (a1.y - b1.y) - (a1.y - a2.y) * (a1.x - b1.x)) / denom;
  if (t < 0 || t > 1 || u < 0 || u > 1) return null;
  return {
    x: a1.x + t * (a2.x - a1.x),
    y: a1.y + t * (a2.y - a1.y),
  };
}

export function snapPoints(
  document: ScattoCadDocument,
  params: SnapPointsParams,
): SnapPointResult[] {
  const results: SnapPointResult[] = [];
  const r2 = params.radius * params.radius;

  for (const entity of document.entities) {
    const layer = document.layers.find((l) => l.id === entity.layerId);
    if (layer && !layer.visible) continue;

    const candidates: Array<{
      point: { x: number; y: number };
      anchorType: string;
    }> = [];

    if (entity.type === 'line') {
      candidates.push(
        { point: entity.start, anchorType: 'endpoint_start' },
        { point: entity.end, anchorType: 'endpoint_end' },
        {
          point: {
            x: (entity.start.x + entity.end.x) / 2,
            y: (entity.start.y + entity.end.y) / 2,
          },
          anchorType: 'midpoint',
        },
      );
    } else if (entity.type === 'circle' || entity.type === 'arc') {
      candidates.push({
        point: entity.center,
        anchorType: 'center',
      });
      // Quadrant points. Arcs only contribute the quadrants inside their
      // actual sweep (same arcContainsAngle check as the SnapEngine), so
      // every returned point lies on the entity.
      for (let q = 0; q < 4; q++) {
        const angle = (q * Math.PI) / 2;
        if (
          entity.type === 'arc' &&
          !arcContainsAngle(
            entity.startAngle,
            entity.endAngle,
            angle,
            entity.counterClockwise,
          )
        ) {
          continue;
        }
        candidates.push({
          point: {
            x: entity.center.x + Math.cos(angle) * entity.radius,
            y: entity.center.y + Math.sin(angle) * entity.radius,
          },
          anchorType: 'quadrant',
        });
      }
    } else if (entity.type === 'rectangle') {
      // Corners carry the rectangle rotation (same helper as the UI/core).
      for (const corner of rectangleCorners(
        entity.origin,
        entity.width,
        entity.height,
        entity.rotation,
      )) {
        candidates.push({ point: corner, anchorType: 'corner' });
      }
    } else if (entity.type === 'polyline') {
      entity.vertices.forEach((v, i) => {
        candidates.push({ point: v, anchorType: 'vertex' });
      });
    } else if (entity.type === 'ellipse') {
      // Center plus the four semi-axis endpoints: the same rotation-aware
      // points as the control-point grips, so every point lies on the ellipse.
      entityGrips(entity).forEach((p, index) => {
        candidates.push({
          point: p,
          anchorType: index === 0 ? 'center' : 'quadrant',
        });
      });
    }

    for (const c of candidates) {
      const dx = c.point.x - params.near.x;
      const dy = c.point.y - params.near.y;
      if (dx * dx + dy * dy <= r2) {
        results.push({
          point: c.point,
          entityId: entity.id,
          anchorType: c.anchorType,
        });
      }
    }
  }

  // Sort by distance to near point
  results.sort((a, b) => {
    const da =
      (a.point.x - params.near.x) ** 2 + (a.point.y - params.near.y) ** 2;
    const db =
      (b.point.x - params.near.x) ** 2 + (b.point.y - params.near.y) ** 2;
    return da - db;
  });
  return results;
}

export function getDocumentInfo(
  document: ScattoCadDocument,
): GetDocumentInfoResult {
  const layerCounts: Record<string, number> = {};
  for (const e of document.entities) {
    layerCounts[e.layerId] = (layerCounts[e.layerId] ?? 0) + 1;
  }
  for (const d of document.dimensions) {
    layerCounts[d.layerId] = (layerCounts[d.layerId] ?? 0) + 1;
  }

  const bounds = getBounds(document);

  return {
    units: document.units,
    precision: document.precision,
    entityCount: document.entities.length,
    dimensionCount: document.dimensions.length,
    layerCount: document.layers.length,
    layers: document.layers.map((l) => ({
      id: l.id,
      name: l.name,
      entityCount: layerCounts[l.id] ?? 0,
      visible: l.visible,
      locked: l.locked,
    })),
    bounds,
  };
}
