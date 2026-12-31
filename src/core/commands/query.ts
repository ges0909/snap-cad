import type {
  GeometryEntityData,
  ScattoCadDocument,
} from '../storage/DocumentSchema';
import { entityBounds, unionBounds } from '../entities/geometry';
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

export function getAnchors(
  document: ScattoCadDocument,
  entityId: string,
): Array<{ anchorType: string; point: { x: number; y: number } }> {
  const entity = document.entities.find((e) => e.id === entityId);
  if (!entity) return [];
  const anchors: Array<{
    anchorType: string;
    point: { x: number; y: number };
  }> = [];

  // Create a dummy anchor ref to resolve each anchor type
  const makeRef = (
    anchorType: Parameters<typeof resolveAnchor>[0]['anchorType'],
  ) => ({
    entityId,
    anchorType,
    fallbackPoint: { x: 0, y: 0 },
  });

  const types: Parameters<typeof resolveAnchor>[0]['anchorType'][] = [
    'endpoint_start',
    'endpoint_end',
    'midpoint',
    'center',
  ];
  for (const t of types) {
    try {
      const p = resolveAnchor(makeRef(t), document.entities);
      anchors.push({ anchorType: t, point: { x: p.x, y: p.y } });
    } catch {
      // Anchor type not applicable to this entity
    }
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
      // Quadrant points
      for (let q = 0; q < 4; q++) {
        const angle = (q * Math.PI) / 2;
        candidates.push({
          point: {
            x: entity.center.x + Math.cos(angle) * entity.radius,
            y: entity.center.y + Math.sin(angle) * entity.radius,
          },
          anchorType: 'quadrant',
        });
      }
    } else if (entity.type === 'rectangle') {
      // Corners (simplified: without rotation)
      const { origin, width, height } = entity;
      candidates.push(
        { point: origin, anchorType: 'corner' },
        { point: { x: origin.x + width, y: origin.y }, anchorType: 'corner' },
        {
          point: { x: origin.x + width, y: origin.y + height },
          anchorType: 'corner',
        },
        { point: { x: origin.x, y: origin.y + height }, anchorType: 'corner' },
      );
    } else if (entity.type === 'polyline') {
      entity.vertices.forEach((v, i) => {
        candidates.push({ point: v, anchorType: 'vertex' });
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
