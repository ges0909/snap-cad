import type { GeometryEntityData } from '../storage/DocumentSchema';

export type EntityParameterField =
  'width' | 'height' | 'radius' | 'diameter' | 'length' | 'angle';
export type EntityParameterValues = Partial<
  Record<EntityParameterField, number>
>;

const TAU = 2 * Math.PI;
const mod = (value: number) => ((value % TAU) + TAU) % TAU;
const toDegrees = (radians: number) => (radians * 180) / Math.PI;

/** Numeric fields offered for one selected entity; polylines have none. */
export function entityParameterFields(
  entity: GeometryEntityData,
): readonly EntityParameterField[] {
  switch (entity.type) {
    case 'rectangle':
      return ['width', 'height'];
    case 'circle':
      return ['radius', 'diameter'];
    case 'line':
      return ['length', 'angle'];
    case 'arc':
      return ['radius', 'angle'];
    default:
      return [];
  }
}

/** Current value of a field; line angle and arc sweep are in degrees. */
export function entityParameterValue(
  entity: GeometryEntityData,
  field: EntityParameterField,
): number | undefined {
  switch (entity.type) {
    case 'rectangle':
      if (field === 'width') return entity.width;
      if (field === 'height') return entity.height;
      return undefined;
    case 'circle':
      if (field === 'radius') return entity.radius;
      if (field === 'diameter') return entity.radius * 2;
      return undefined;
    case 'line': {
      const dx = entity.end.x - entity.start.x;
      const dy = entity.end.y - entity.start.y;
      if (field === 'length') return Math.hypot(dx, dy);
      if (field === 'angle') return toDegrees(Math.atan2(dy, dx));
      return undefined;
    }
    case 'arc':
      if (field === 'radius') return entity.radius;
      if (field === 'angle')
        return toDegrees(
          mod(
            entity.counterClockwise === false
              ? entity.startAngle - entity.endAngle
              : entity.endAngle - entity.startAngle,
          ),
        );
      return undefined;
    default:
      return undefined;
  }
}

/**
 * Resizes an entity from typed values. The first corner (rectangle), center (circle, arc)
 * or start point (line) stays fixed. Returns null for non-finite, non-positive or unusable values.
 */
export function applyEntityParameters(
  entity: GeometryEntityData,
  values: EntityParameterValues,
): GeometryEntityData | null {
  if (!Object.values(values).every(Number.isFinite)) return null;
  const { width, height, radius, diameter, length, angle } = values;
  switch (entity.type) {
    case 'rectangle': {
      const next = {
        ...entity,
        width: width ?? entity.width,
        height: height ?? entity.height,
      };
      return next.width > 0 && next.height > 0 ? next : null;
    }
    case 'circle': {
      const next =
        radius ?? (diameter !== undefined ? diameter / 2 : entity.radius);
      return next > 0 ? { ...entity, radius: next } : null;
    }
    case 'line': {
      const nextLength = length ?? entityParameterValue(entity, 'length')!;
      const radians =
        ((angle ?? entityParameterValue(entity, 'angle')!) * Math.PI) / 180;
      // Length 0 turns the line into a point (Graphite Ch. 7, Creating a Point).
      if (nextLength < 0) return null;
      return {
        ...entity,
        end: {
          x: entity.start.x + nextLength * Math.cos(radians),
          y: entity.start.y + nextLength * Math.sin(radians),
        },
      };
    }
    case 'arc': {
      const nextRadius = radius ?? entity.radius;
      if (nextRadius <= 0) return null;
      if (angle === undefined) return { ...entity, radius: nextRadius };
      if (angle <= 0 || angle >= 360) return null;
      const sweep = (angle * Math.PI) / 180;
      return {
        ...entity,
        radius: nextRadius,
        endAngle:
          entity.startAngle +
          (entity.counterClockwise === false ? -sweep : sweep),
      };
    }
    default:
      return null;
  }
}
