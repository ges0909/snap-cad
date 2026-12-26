import type {
  GeometryEntityData,
  Point2D,
  PolylineEntityData,
  SnapCadDocument,
  WallSource,
} from '../storage/DocumentSchema';
import { translateEntity } from '../entities/geometry';
import {
  dimensionsWithTargets,
  hatchesWithBoundaries,
} from '../entities/integrity';
import {
  applySmartWall,
  DEFAULT_WALL_TOUCH_TOLERANCE,
  isCanonicalSmartWall,
  isSmartWall,
  sourcesOf,
  wallSourceFromGeometry,
  wallSourceFromWall,
  wallVerticesFromSource,
} from '../entities/smartWall';
import type { CommandErrorCode, IdGenerator } from './types';
import { defaultIdGenerator } from './types';

/**
 * Document-level smart wall edit with re-resolution. UI drags, nudge, delete
 * and the agent commands all run through this function so both paths resolve
 * identically. Pure TypeScript: no DOM, no host globals.
 *
 * Resolution model: every wall fragment carries its canonical source walls
 * (`wallSources`). Sources shared by all their carriers being edited together
 * regrow to their full geometry (a trimmed wall moved away becomes whole
 * again); sources whose carriers are only partially edited or deleted break
 * apart and their fragments become independent walls with their current
 * geometry. The affected layer is then re-resolved with the same
 * trim/merge/split rules as the draw commit: unedited walls keep priority,
 * edited walls yield like the previously drawn wall.
 */
export type SmartWallEdit =
  | { kind: 'translate'; entityIds: string[]; delta: Point2D }
  | { kind: 'delete'; entityIds: string[] }
  | {
      kind: 'replace';
      replacements: { entityId: string; entity: GeometryEntityData }[];
    };

export type SmartWallEditOutcome =
  | { ok: true; document: SnapCadDocument; changedIds: string[] }
  | {
      ok: false;
      error: { code: CommandErrorCode; message: string; entityId?: string };
    };

function fail(
  code: CommandErrorCode,
  message: string,
  entityId?: string,
): SmartWallEditOutcome {
  return { ok: false, error: { code, message, entityId } };
}

interface WallInput {
  wall: PolylineEntityData;
  edited: boolean;
}

function boundsKey(wall: PolylineEntityData): number[] {
  let minX = Infinity,
    minY = Infinity,
    maxX = -Infinity,
    maxY = -Infinity;
  for (const v of wall.vertices) {
    minX = Math.min(minX, v.x);
    minY = Math.min(minY, v.y);
    maxX = Math.max(maxX, v.x);
    maxY = Math.max(maxY, v.y);
  }
  return [minX, minY, maxX, maxY];
}

/**
 * Deterministic, geometry-based order (never array or random id order).
 * Unedited walls go first (edited walls yield like the drawn wall at commit);
 * among unedited walls the largest fragment goes first so a re-merge keeps
 * the id the original split assigned to the largest piece.
 */
function compareInputs(a: WallInput, b: WallInput): number {
  if (a.edited !== b.edited) return a.edited ? 1 : -1;
  if (!a.edited) {
    const area = polygonArea(b.wall.vertices) - polygonArea(a.wall.vertices);
    if (area !== 0) return area;
  }
  const ka = boundsKey(a.wall),
    kb = boundsKey(b.wall);
  for (let i = 0; i < ka.length; i++) {
    if (ka[i]! !== kb[i]!) return ka[i]! - kb[i]!;
  }
  return a.wall.id < b.wall.id ? -1 : a.wall.id > b.wall.id ? 1 : 0;
}

function polygonArea(vertices: readonly Point2D[]): number {
  let sum = 0;
  for (let i = 0; i < vertices.length; i++) {
    const p = vertices[i]!,
      q = vertices[(i + 1) % vertices.length]!;
    sum += p.x * q.y - q.x * p.y;
  }
  return Math.abs(sum) / 2;
}

function translateSource(source: WallSource, delta: Point2D): WallSource {
  return {
    ...source,
    axisStart: {
      x: source.axisStart.x + delta.x,
      y: source.axisStart.y + delta.y,
    },
    axisEnd: { x: source.axisEnd.x + delta.x, y: source.axisEnd.y + delta.y },
  };
}

export function applySmartWallEdit(
  document: SnapCadDocument,
  edit: SmartWallEdit,
  createId: IdGenerator = defaultIdGenerator,
  touchTolerance: number = DEFAULT_WALL_TOUCH_TOLERANCE,
): SmartWallEditOutcome {
  const targetIds =
    edit.kind === 'replace'
      ? edit.replacements.map((replacement) => replacement.entityId)
      : edit.entityIds;
  for (const id of targetIds) {
    const entity = document.entities.find((candidate) => candidate.id === id);
    if (!entity) return fail('ENTITY_NOT_FOUND', `Entity not found: ${id}`, id);
    const layer = document.layers.find((l) => l.id === entity.layerId);
    if (layer?.locked)
      return fail('LAYER_LOCKED', `Layer is locked: ${entity.layerId}`, id);
    if (layer && !layer.visible)
      return fail('LAYER_HIDDEN', `Layer is hidden: ${entity.layerId}`, id);
  }

  const deletedIds = new Set(edit.kind === 'delete' ? edit.entityIds : []);
  const movedIds = new Set(edit.kind === 'translate' ? edit.entityIds : []);
  const replaced = new Map(
    edit.kind === 'replace'
      ? edit.replacements.map((replacement) => [
          replacement.entityId,
          replacement.entity,
        ])
      : [],
  );
  const editedIds = new Set([...movedIds, ...replaced.keys()]);
  const delta = edit.kind === 'translate' ? edit.delta : { x: 0, y: 0 };

  // Replace (grip/point drag) validation: a wall edit needs one unambiguous
  // source and a canonical result; anything else is rejected, not guessed.
  if (edit.kind === 'replace') {
    for (const replacement of edit.replacements) {
      const original = document.entities.find(
        (candidate) => candidate.id === replacement.entityId,
      )!;
      if (!isSmartWall(original)) continue;
      const updated = replacement.entity;
      if (!isSmartWall(updated) || updated.id !== original.id) {
        return fail(
          'INVALID_INPUT',
          `Wall replacement must keep id and wall marker: ${original.id}`,
          original.id,
        );
      }
      const sources = sourcesOf(original);
      if (sources.length === 0) {
        return fail(
          'WALL_NON_CANONICAL',
          `Smart wall is not canonical: ${original.id}`,
          original.id,
        );
      }
      const shared =
        sources.length === 1 &&
        document.entities.some(
          (candidate) =>
            candidate.id !== original.id &&
            isSmartWall(candidate) &&
            sourcesOf(candidate).some((source) => source.id === sources[0]!.id),
        );
      if (sources.length > 1 || shared) {
        return fail(
          'WALL_AMBIGUOUS_SOURCE',
          `Smart wall has no unique source assignment: ${original.id}`,
          original.id,
        );
      }
      if (
        !wallSourceFromGeometry(
          updated.vertices,
          updated.wallThickness!,
          sources[0]!.id,
        )
      ) {
        return fail(
          'WALL_NON_CANONICAL',
          `Smart wall edit leaves the canonical wall shape: ${original.id}`,
          original.id,
        );
      }
    }
  }

  // Layers that contain edited or deleted walls are re-resolved.
  const affectedLayers = new Set<string>();
  for (const entity of document.entities) {
    if (!isSmartWall(entity)) continue;
    if (deletedIds.has(entity.id) || editedIds.has(entity.id))
      affectedLayers.add(entity.layerId);
  }

  const layerResults = new Map<string, GeometryEntityData[]>();
  for (const layerId of [...affectedLayers].sort()) {
    // Carrier analysis sees all pre-edit walls, including deleted ones, so a
    // source whose carriers are only partially deleted breaks apart.
    const allLayerWalls = document.entities.filter(
      (entity): entity is PolylineEntityData =>
        isSmartWall(entity) && entity.layerId === layerId,
    );
    const layerWalls = allLayerWalls.filter((wall) => !deletedIds.has(wall.id));

    // Carrier map: source id -> walls on this layer currently carrying it.
    const carriers = new Map<string, PolylineEntityData[]>();
    for (const wall of allLayerWalls) {
      for (const source of sourcesOf(wall)) {
        const list = carriers.get(source.id) ?? [];
        list.push(wall);
        carriers.set(source.id, list);
      }
    }

    // Broken seeds: sources whose carriers are only partially affected.
    // Retirement propagates through entities carrying a retired source so a
    // fragment never double-represents a regrown source.
    const affected = new Set([...editedIds, ...deletedIds]);
    const retired = new Set<string>();
    for (const [sourceId, walls] of carriers) {
      const hit = walls.filter((wall) => affected.has(wall.id));
      if (hit.length > 0 && hit.length < walls.length) retired.add(sourceId);
    }
    let propagated = true;
    while (propagated) {
      propagated = false;
      for (const wall of layerWalls) {
        const wallSources = sourcesOf(wall);
        if (
          wallSources.some((source) => retired.has(source.id)) &&
          wallSources.some((source) => !retired.has(source.id))
        ) {
          for (const source of wallSources) {
            if (!retired.has(source.id)) {
              retired.add(source.id);
              propagated = true;
            }
          }
        }
      }
    }

    let placed: GeometryEntityData[] = [];
    const inputs: WallInput[] = [];
    const usedInputIds = new Set<string>();
    // Non-canonical walls stay cutters only: never merged, split or trimmed
    // themselves. Moved cutters act at their new position.
    for (const wall of layerWalls) {
      if (isCanonicalSmartWall(wall)) continue;
      if (movedIds.has(wall.id)) {
        const moved = translateEntity(wall, delta) as PolylineEntityData;
        placed.push({ ...moved, wallSources: undefined });
      } else {
        placed.push({ ...wall, wallSources: undefined });
      }
    }

    // Regrown inputs: sources whose carriers are all edited together regrow
    // to their full geometry (translate kind only).
    const regrownCarrierIds = new Set<string>();
    if (edit.kind === 'translate') {
      for (const [sourceId, walls] of carriers) {
        if (retired.has(sourceId)) continue;
        if (walls.length === 0 || !walls.every((wall) => movedIds.has(wall.id)))
          continue;
        const source = sourcesOf(walls[0]!).find((s) => s.id === sourceId)!;
        const movedSource = translateSource(source, delta);
        // Representative for id/style: largest current fragment, then id.
        const representative = [...walls].sort((a, b) => {
          const area = polygonArea(b.vertices) - polygonArea(a.vertices);
          return area !== 0 ? area : a.id < b.id ? -1 : 1;
        })[0]!;
        for (const wall of walls) regrownCarrierIds.add(wall.id);
        const id = usedInputIds.has(representative.id)
          ? createId()
          : representative.id;
        usedInputIds.add(id);
        inputs.push({
          wall: {
            ...representative,
            id,
            vertices: wallVerticesFromSource(movedSource),
            wallSources: [movedSource],
          },
          edited: true,
        });
      }
    }

    for (const wall of layerWalls) {
      if (!isCanonicalSmartWall(wall)) continue;
      const wallSources = sourcesOf(wall);
      if (editedIds.has(wall.id)) {
        if (edit.kind === 'replace') {
          // Validated above: single source, sole carrier, canonical result.
          const updated = replaced.get(wall.id)! as PolylineEntityData;
          const source = wallSourceFromGeometry(
            updated.vertices,
            updated.wallThickness!,
            wallSources[0]!.id,
          )!;
          inputs.push({
            wall: { ...updated, wallSources: [source] },
            edited: true,
          });
        } else if (!regrownCarrierIds.has(wall.id)) {
          // Partial move: the wall breaks away with its current geometry.
          const moved = translateEntity(wall, delta) as PolylineEntityData;
          const source = wallSourceFromWall(moved);
          inputs.push({
            wall: {
              ...moved,
              wallSources: source ? [source] : undefined,
            },
            edited: true,
          });
        }
        // Fully regrown walls are represented by their regrown inputs.
      } else {
        // Unedited wall: current geometry; fresh provenance when its source
        // broke apart, otherwise the shared source travels along.
        const broken = wallSources.some((source) => retired.has(source.id));
        const source = broken ? wallSourceFromWall(wall) : null;
        inputs.push({
          wall: {
            ...wall,
            wallSources: broken ? (source ? [source] : undefined) : wallSources,
          },
          edited: false,
        });
      }
    }

    inputs.sort(compareInputs);
    for (const input of inputs) {
      const update = applySmartWall(
        placed,
        input.wall,
        createId,
        touchTolerance,
      );
      if (!update) continue;
      const replacements = new Map(
        update.replacements.map((replacement) => [replacement.id, replacement]),
      );
      placed = placed
        .filter((candidate) => !update.removedIds.includes(candidate.id))
        .map((candidate) => replacements.get(candidate.id) ?? candidate)
        .concat(update.additions);
    }
    layerResults.set(layerId, placed);
  }

  // Assemble the next entity array, keeping the original order and z-position
  // of untouched entities; each affected layer's walls are emitted as a block
  // at the position of their first wall.
  const emittedLayers = new Set<string>();
  const nextEntities: GeometryEntityData[] = [];
  for (const entity of document.entities) {
    if (deletedIds.has(entity.id)) continue;
    if (isSmartWall(entity) && affectedLayers.has(entity.layerId)) {
      if (!emittedLayers.has(entity.layerId)) {
        emittedLayers.add(entity.layerId);
        nextEntities.push(...(layerResults.get(entity.layerId) ?? []));
      }
      continue;
    }
    if (movedIds.has(entity.id)) {
      nextEntities.push(translateEntity(entity, delta));
    } else if (replaced.has(entity.id)) {
      nextEntities.push(replaced.get(entity.id)!);
    } else {
      nextEntities.push(entity);
    }
  }

  const dimensions = dimensionsWithTargets(
    document.dimensions,
    nextEntities,
    document.entities,
  );
  const hatches = document.hatches
    ? hatchesWithBoundaries(document.hatches, nextEntities)
    : undefined;

  const beforeIds = new Set(document.entities.map((entity) => entity.id));
  const afterIds = new Set(nextEntities.map((entity) => entity.id));
  const changedIds = [
    ...new Set([
      ...targetIds,
      ...[...beforeIds].filter((id) => !afterIds.has(id)),
      ...[...afterIds].filter((id) => !beforeIds.has(id)),
    ]),
  ];

  return {
    ok: true,
    document: {
      ...document,
      entities: nextEntities,
      dimensions,
      ...(document.hatches ? { hatches } : {}),
    },
    changedIds,
  };
}
