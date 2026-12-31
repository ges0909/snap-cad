import type {
  ArcEntityData,
  CircleEntityData,
  LineEntityData,
  Point2D,
  PolylineEntityData,
  RectangleEntityData,
} from '../storage/DocumentSchema';
import { EPSILON } from '../math/Vector2';

export const SYMBOL_KINDS = [
  'door',
  'windowSymbol',
  'plant',
  'gardenBed',
  'diyMarker',
] as const;
export type SymbolKind = (typeof SYMBOL_KINDS)[number];

export const DEFAULT_SYMBOL_WIDTH_MM: Record<SymbolKind, number> = {
  door: 900,
  windowSymbol: 1200,
  plant: 400,
  gardenBed: 1000,
  diyMarker: 300,
};

type SymbolEntity =
  | LineEntityData
  | CircleEntityData
  | ArcEntityData
  | RectangleEntityData
  | PolylineEntityData;

const finitePoint = (point: Point2D): boolean =>
  Number.isFinite(point.x) && Number.isFinite(point.y);

function finiteEntity(entity: SymbolEntity): boolean {
  switch (entity.type) {
    case 'line':
      return finitePoint(entity.start) && finitePoint(entity.end);
    case 'circle':
      return finitePoint(entity.center) && Number.isFinite(entity.radius);
    case 'arc':
      return (
        finitePoint(entity.center) &&
        Number.isFinite(entity.radius) &&
        Number.isFinite(entity.startAngle) &&
        Number.isFinite(entity.endAngle)
      );
    case 'rectangle':
      return (
        finitePoint(entity.origin) &&
        Number.isFinite(entity.width) &&
        Number.isFinite(entity.height) &&
        Number.isFinite(entity.rotation ?? 0)
      );
    case 'polyline':
      return entity.vertices.every(finitePoint);
    default:
      return false;
  }
}

/**
 * Creates a small curated symbol from ordinary grouped geometry. The insertion
 * point is the symbol center, width is its overall local width, and rotation is
 * in radians. No symbol-specific document data is introduced.
 */
export function createSymbolEntities(
  kind: SymbolKind,
  position: Point2D,
  width: number,
  rotation: number,
  layerId: string,
  createId: () => string,
): SymbolEntity[] | null {
  if (
    !SYMBOL_KINDS.includes(kind) ||
    !finitePoint(position) ||
    !Number.isFinite(width) ||
    width <= EPSILON ||
    !Number.isFinite(rotation) ||
    !layerId
  )
    return null;

  const groupId = createId();
  const cos = Math.cos(rotation);
  const sin = Math.sin(rotation);
  const point = (x: number, y: number): Point2D => ({
    x: position.x + x * width * cos - y * width * sin,
    y: position.y + x * width * sin + y * width * cos,
  });
  const line = (start: Point2D, end: Point2D): LineEntityData => ({
    id: createId(),
    type: 'line',
    layerId,
    groupId,
    start,
    end,
  });
  const circle = (center: Point2D, radius: number): CircleEntityData => ({
    id: createId(),
    type: 'circle',
    layerId,
    groupId,
    center,
    radius: radius * width,
  });
  const arc = (
    center: Point2D,
    radius: number,
    startAngle: number,
    endAngle: number,
  ): ArcEntityData => ({
    id: createId(),
    type: 'arc',
    layerId,
    groupId,
    center,
    radius: radius * width,
    startAngle: rotation + startAngle,
    endAngle: rotation + endAngle,
    counterClockwise: true,
  });
  const rectangle = (
    origin: Point2D,
    widthFraction: number,
    heightFraction: number,
  ): RectangleEntityData => ({
    id: createId(),
    type: 'rectangle',
    layerId,
    groupId,
    origin,
    width: widthFraction * width,
    height: heightFraction * width,
    rotation,
  });
  const polyline = (
    vertices: Point2D[],
    closed: boolean,
  ): PolylineEntityData => ({
    id: createId(),
    type: 'polyline',
    layerId,
    groupId,
    vertices,
    closed,
  });

  let entities: SymbolEntity[];
  switch (kind) {
    case 'door': {
      const hinge = point(-0.5, -0.5);
      entities = [
        line(hinge, point(0.5, -0.5)),
        line(hinge, point(-0.5, 0.5)),
        arc(hinge, 1, 0, Math.PI / 2),
      ];
      break;
    }
    case 'windowSymbol': {
      const height = 0.25;
      entities = [
        rectangle(point(-0.5, -height / 2), 1, height),
        line(point(-0.5, 0), point(0.5, 0)),
      ];
      break;
    }
    case 'plant':
      entities = [
        circle(point(0, 0), 0.35),
        line(point(-0.5, 0), point(0.5, 0)),
        line(point(0, -0.5), point(0, 0.5)),
      ];
      break;
    case 'gardenBed': {
      const height = 0.6;
      entities = [
        rectangle(point(-0.5, -height / 2), 1, height),
        line(point(-0.5, -height / 2), point(0.5, height / 2)),
        line(point(-0.5, height / 2), point(0.5, -height / 2)),
      ];
      break;
    }
    case 'diyMarker':
      entities = [
        polyline([point(0, 0.5), point(-0.5, -0.4), point(0.5, -0.4)], true),
        line(point(0, 0.2), point(0, -0.1)),
        circle(point(0, -0.25), 0.035),
      ];
      break;
    default:
      return null;
  }
  return entities.every(finiteEntity) ? entities : null;
}
