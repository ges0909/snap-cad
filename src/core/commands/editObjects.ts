import type {
  GeometryEntityData,
  ScattoCadDocument,
} from '../storage/DocumentSchema';
import { LINE_STYLES } from '../storage/DocumentSchema';
import {
  EMPTY_GEOMETRY_DRAFTS,
  applyCommonGeometryDrafts,
  geometryDraftsFor,
  sameGeometry,
  type GeometryEditDrafts,
} from '../entities/editGeometry';
import { DEFAULT_ARROWHEAD_WIDTH } from '../entities/arrowheads';
import { isSmartWall } from '../entities/smartWall';
import { validHatchBoundaryIds } from '../entities/hatch';
import type {
  CommandFailure,
  CommandOutcome,
  EditEntitiesParams,
} from './types';

function fail(
  document: ScattoCadDocument,
  code: CommandFailure['error']['code'],
  message: string,
  entityId?: string,
): CommandFailure {
  return { ok: false, error: { code, message, entityId }, document };
}

/** Value-based comparison for the no-op check (style, lock, arrowheads, geometry). */
function sameEditEntity(a: GeometryEntityData, b: GeometryEntityData): boolean {
  // Arrowhead fields exist on lines and arcs only.
  const aa = a as GeometryEntityData & {
    arrowStart?: boolean;
    arrowEnd?: boolean;
    arrowWidth?: number;
  };
  const bb = b as GeometryEntityData & {
    arrowStart?: boolean;
    arrowEnd?: boolean;
    arrowWidth?: number;
  };
  if (
    a.layerId !== b.layerId ||
    a.color !== b.color ||
    a.lineWidth !== b.lineWidth ||
    a.lineStyle !== b.lineStyle ||
    !!a.locked !== !!b.locked ||
    !!aa.arrowStart !== !!bb.arrowStart ||
    !!aa.arrowEnd !== !!bb.arrowEnd
  ) {
    return false;
  }
  const aHasArrows = !!aa.arrowStart || !!aa.arrowEnd;
  const bHasArrows = !!bb.arrowStart || !!bb.arrowEnd;
  if (aHasArrows || bHasArrows) {
    const aWidth = aa.arrowWidth ?? DEFAULT_ARROWHEAD_WIDTH;
    const bWidth = bb.arrowWidth ?? DEFAULT_ARROWHEAD_WIDTH;
    if (aWidth !== bWidth) return false;
  } else if (aa.arrowWidth !== bb.arrowWidth) {
    return false;
  }
  return sameGeometry(a, b);
}

/** Maps numeric geometry params to the string drafts Edit Objects uses. */
function geometryDrafts(
  params: EditEntitiesParams['geometry'],
): GeometryEditDrafts {
  const g = params ?? {};
  const num = (value: number | undefined): string =>
    value === undefined ? '' : String(value);
  return {
    ...EMPTY_GEOMETRY_DRAFTS,
    startX: num(g.startX),
    startY: num(g.startY),
    endX: num(g.endX),
    endY: num(g.endY),
    centerX: num(g.centerX),
    centerY: num(g.centerY),
    radius: num(g.radius),
    startAngle: num(g.startAngleDeg),
    endAngle: num(g.endAngleDeg),
    radiusX: num(g.radiusX),
    radiusY: num(g.radiusY),
    rotation: num(g.rotationDeg),
  };
}

/**
 * Edit Objects as a headless command: style fields (layer, color, line width,
 * line style, lock), arrowheads (lines/arcs) and geometry (line endpoints,
 * polyline first/last vertex, circle center+radius, arc center+radius+angles
 * in degrees, ellipse center+radii+rotation in degrees). Omitted fields stay
 * unchanged; the whole apply is atomic and a no-op creates no history entry.
 * Smart walls are rejected like in the UI; locked targets are rejected unless
 * a single entity is explicitly unlocked in the same apply.
 */
export function editEntities(
  document: ScattoCadDocument,
  params: EditEntitiesParams,
): CommandOutcome {
  if (!Array.isArray(params.entityIds) || params.entityIds.length === 0) {
    return fail(document, 'INVALID_INPUT', 'Edit requires entity ids');
  }
  const targets: GeometryEntityData[] = [];
  for (const id of params.entityIds) {
    const entity = document.entities.find((e) => e.id === id);
    if (!entity) {
      return fail(document, 'ENTITY_NOT_FOUND', `Entity not found: ${id}`, id);
    }
    const layer = document.layers.find((l) => l.id === entity.layerId);
    if (layer?.locked) {
      return fail(
        document,
        'LAYER_LOCKED',
        `Layer is locked: ${entity.layerId}`,
        id,
      );
    }
    if (layer && !layer.visible) {
      return fail(
        document,
        'LAYER_HIDDEN',
        `Layer is hidden: ${entity.layerId}`,
        id,
      );
    }
    if (isSmartWall(entity)) {
      return fail(
        document,
        'INVALID_INPUT',
        'Edit Objects excludes smart walls',
        id,
      );
    }
    targets.push(entity);
  }
  // Locked targets are only touchable through an explicit single-entity unlock.
  const explicitUnlock = targets.length === 1 && params.style?.locked === false;
  for (const target of targets) {
    if (target.locked && !explicitUnlock) {
      return fail(
        document,
        'ENTITY_LOCKED',
        `Entity is locked: ${target.id}`,
        target.id,
      );
    }
  }

  // Style validation.
  const style = params.style;
  if (style) {
    if (style.layerId !== undefined) {
      const target = document.layers.find((l) => l.id === style.layerId);
      if (!target) {
        return fail(
          document,
          'LAYER_NOT_FOUND',
          `Layer not found: ${style.layerId}`,
        );
      }
      if (target.locked) {
        return fail(
          document,
          'LAYER_LOCKED',
          `Layer is locked: ${style.layerId}`,
        );
      }
      if (!target.visible) {
        return fail(
          document,
          'LAYER_HIDDEN',
          `Layer is hidden: ${style.layerId}`,
        );
      }
    }
    if (style.color !== undefined && typeof style.color !== 'string') {
      return fail(document, 'INVALID_INPUT', 'Color must be a string');
    }
    if (style.lineWidth !== undefined) {
      if (!Number.isFinite(style.lineWidth) || style.lineWidth <= 0) {
        return fail(
          document,
          'INVALID_INPUT',
          'Line width must be a positive finite number',
        );
      }
    }
    if (
      style.lineStyle !== undefined &&
      !LINE_STYLES.includes(style.lineStyle)
    ) {
      return fail(
        document,
        'INVALID_INPUT',
        `Invalid line style: ${style.lineStyle}`,
      );
    }
    if (style.locked !== undefined && typeof style.locked !== 'boolean') {
      return fail(document, 'INVALID_INPUT', 'Locked must be a boolean');
    }
  }

  // Arrowhead validation: lines and arcs only.
  const arrowheads = params.arrowheads;
  if (arrowheads) {
    for (const target of targets) {
      if (target.type !== 'line' && target.type !== 'arc') {
        return fail(
          document,
          'INVALID_INPUT',
          'Arrowheads are supported on lines and arcs only',
          target.id,
        );
      }
    }
    if (
      arrowheads.arrowStart !== undefined &&
      typeof arrowheads.arrowStart !== 'boolean'
    ) {
      return fail(document, 'INVALID_INPUT', 'Arrow start must be a boolean');
    }
    if (
      arrowheads.arrowEnd !== undefined &&
      typeof arrowheads.arrowEnd !== 'boolean'
    ) {
      return fail(document, 'INVALID_INPUT', 'Arrow end must be a boolean');
    }
    if (arrowheads.arrowWidth !== undefined) {
      if (
        !Number.isFinite(arrowheads.arrowWidth) ||
        arrowheads.arrowWidth <= 0
      ) {
        return fail(
          document,
          'INVALID_INPUT',
          'Arrowhead width must be a positive finite number',
        );
      }
    }
  }

  // Geometry validation: every target must support geometry fields, and the
  // drafts must parse (applyCommonGeometryDrafts keeps omitted fields).
  const drafts = params.geometry ? geometryDrafts(params.geometry) : null;
  if (drafts) {
    for (const target of targets) {
      if (!geometryDraftsFor(target)) {
        return fail(
          document,
          'INVALID_INPUT',
          `Geometry editing is not supported for ${target.type}`,
          target.id,
        );
      }
      const result = applyCommonGeometryDrafts(target, drafts, document.units);
      if (!result.ok) {
        return fail(
          document,
          'INVALID_INPUT',
          'Invalid geometry values',
          target.id,
        );
      }
    }
  }

  // Apply atomically.
  const nextById = new Map<string, GeometryEntityData>();
  for (const target of targets) {
    let next = target;
    if (drafts) {
      const result = applyCommonGeometryDrafts(target, drafts, document.units);
      if (!result.ok) {
        return fail(
          document,
          'INVALID_INPUT',
          'Invalid geometry values',
          target.id,
        );
      }
      next = result.entity;
    }
    if (style) {
      next = {
        ...next,
        ...(style.layerId !== undefined ? { layerId: style.layerId } : {}),
        ...(style.color !== undefined ? { color: style.color } : {}),
        ...(style.lineWidth !== undefined
          ? { lineWidth: style.lineWidth }
          : {}),
        ...(style.lineStyle !== undefined
          ? { lineStyle: style.lineStyle }
          : {}),
        ...(style.locked !== undefined ? { locked: style.locked } : {}),
      };
    }
    if (arrowheads) {
      const arrowed = { ...next } as GeometryEntityData & {
        arrowStart?: boolean;
        arrowEnd?: boolean;
        arrowWidth?: number;
      };
      if (arrowheads.arrowStart !== undefined) {
        if (arrowheads.arrowStart) arrowed.arrowStart = true;
        else delete arrowed.arrowStart;
      }
      if (arrowheads.arrowEnd !== undefined) {
        if (arrowheads.arrowEnd) arrowed.arrowEnd = true;
        else delete arrowed.arrowEnd;
      }
      if (arrowheads.arrowWidth !== undefined) {
        arrowed.arrowWidth = arrowheads.arrowWidth;
      }
      next = arrowed;
    }
    nextById.set(target.id, next);
  }

  const changedIds = targets
    .filter((target) => !sameEditEntity(target, nextById.get(target.id)!))
    .map((target) => target.id);
  if (changedIds.length === 0) {
    return { ok: true, document, changedIds: [] };
  }
  const changed = new Set(changedIds);
  const entities = document.entities.map((entity) =>
    changed.has(entity.id) ? nextById.get(entity.id)! : entity,
  );
  if (
    (document.hatches ?? []).some(
      (hatch) => !validHatchBoundaryIds(hatch.boundaries, entities),
    )
  ) {
    return fail(
      document,
      'INVALID_INPUT',
      'Geometry edit would invalidate a hatch boundary',
    );
  }
  return {
    ok: true,
    document: { ...document, entities },
    changedIds,
  };
}
