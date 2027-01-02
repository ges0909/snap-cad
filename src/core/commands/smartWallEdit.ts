import type {
  GeometryEntityData,
  Point2D,
  PolylineEntityData,
  ScattoCadDocument,
  WallSource,
} from '../storage/DocumentSchema';
import { translateEntity } from '../entities/geometry';
import {
  dimensionsWithTargets,
  hatchesWithBoundaries,
  remapChangedPolylineAnchors,
} from '../entities/integrity';
import {
  applySmartWall,
  DEFAULT_WALL_TOUCH_TOLERANCE,
  isCanonicalSmartWall,
  isSmartWall,
  sourceRegrowsAfterDelete,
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
 * regrow to their full geometry (a trimmed wall moved, rotated or mirrored
 * away becomes whole again); sources whose carriers are only partially edited
 * or deleted break apart and their fragments become independent walls with
 * their current geometry. On delete, surviving sources whose gap the deleted
 * walls covered completely regrow to their full source geometry before
 * re-resolution. The affected layer is then re-resolved with the same
 * trim/merge/split rules as the draw commit: unedited walls keep priority,
 * edited walls yield like the previously drawn wall.
 */
type SmartWallEdit =
  | { kind: 'translate'; entityIds: string[]; delta: Point2D }
  | { kind: 'delete'; entityIds: string[] }
  | {
      kind: 'transform';
      entityIds: string[];
      /** Whole-entity transform (rotate/mirror); keeps wallSources in sync. */
      transform: (entity: GeometryEntityData) => GeometryEntityData;
    }
  | {
      kind: 'replace';
      replacements: { entityId: string; entity: GeometryEntityData }[];
    };

type SmartWallEditOutcome =
  | { ok: true; document: ScattoCadDocument; changedIds: string[] }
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
 * Deterministic, geometry-based order with an id tiebreak for otherwise equal
 * inputs. Unedited walls go first (edited walls yield like the drawn wall at
 * commit); among unedited walls the largest fragment goes first so a re-merge
 * keeps the id the original split assigned to the largest piece.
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

/**
 * Transforms a source wall through the entity transform. Rotate/mirror keep
 * wallSources in sync via transformWallSources, so the transformed source
 * reads back from a synthetic wall — no duplicated transform math. Returns
 * null when the transform drops provenance; callers then treat the source as
 * broken (fragments keep their current geometry).
 */
function transformSource(
  source: WallSource,
  thickness: number,
  transform: (entity: GeometryEntityData) => GeometryEntityData,
): WallSource | null {
  const synthetic: PolylineEntityData = {
    id: source.id,
    layerId: '',
    type: 'polyline',
    closed: true,
    wallThickness: thickness,
    vertices: wallVerticesFromSource(source),
    wallSources: [source],
  };
  const transformed = transform(synthetic);
  if (transformed.type !== 'polyline') return null;
  return transformed.wallSources?.[0] ?? null;
}

export function applySmartWallEdit(
  document: ScattoCadDocument,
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
    if (entity.locked)
      return fail('ENTITY_LOCKED', `Entity is locked: ${id}`, id);
  }

  const deletedIds = new Set(edit.kind === 'delete' ? edit.entityIds : []);
  const movedIds = new Set(edit.kind === 'translate' ? edit.entityIds : []);
  const transformIds = new Set(edit.kind === 'transform' ? edit.entityIds : []);
  const replaced = new Map(
    edit.kind === 'replace'
      ? edit.replacements.map((replacement) => [
          replacement.entityId,
          replacement.entity,
        ])
      : [],
  );
  const editedIds = new Set([...movedIds, ...transformIds, ...replaced.keys()]);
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
    // themselves. Edited cutters act at their new position.
    for (const wall of layerWalls) {
      if (isCanonicalSmartWall(wall)) continue;
      if (movedIds.has(wall.id)) {
        const moved = translateEntity(wall, delta) as PolylineEntityData;
        placed.push({ ...moved, wallSources: undefined });
      } else if (transformIds.has(wall.id) && edit.kind === 'transform') {
        const transformed = edit.transform(wall) as PolylineEntityData;
        placed.push({ ...transformed, wallSources: undefined });
      } else {
        placed.push({ ...wall, wallSources: undefined });
      }
    }

    // Regrown inputs: sources whose carriers are all edited together regrow
    // to their full (transformed) geometry. On delete, surviving sources
    // whose gap the deleted walls covered completely regrow as well.
    const regrownCarrierIds = new Set<string>();
    if (
      edit.kind === 'translate' ||
      edit.kind === 'transform' ||
      edit.kind === 'delete'
    ) {
      const editIds =
        edit.kind === 'translate'
          ? movedIds
          : edit.kind === 'transform'
            ? transformIds
            : null;
      const deletedWalls = allLayerWalls.filter((wall) =>
        deletedIds.has(wall.id),
      );
      for (const [sourceId, walls] of carriers) {
        if (retired.has(sourceId)) continue;
        if (walls.length === 0) continue;
        // Representative for id/style: largest current fragment, then id.
        const representative = [...walls].sort((a, b) => {
          const area = polygonArea(b.vertices) - polygonArea(a.vertices);
          return area !== 0 ? area : a.id < b.id ? -1 : 1;
        })[0]!;
        let regrownSource: WallSource | null = null;
        if (editIds) {
          // Translate/transform: all carriers edited together.
          if (!walls.every((wall) => editIds.has(wall.id))) continue;
          const source = sourcesOf(walls[0]!).find((s) => s.id === sourceId)!;
          regrownSource =
            edit.kind === 'translate'
              ? translateSource(source, delta)
              : edit.kind === 'transform'
                ? transformSource(
                    source,
                    representative.wallThickness!,
                    edit.transform,
                  )
                : null;
        } else {
          // Delete: all carriers survive, none edited, all canonical, and the
          // deleted walls covered one of the source's trim gaps completely.
          if (walls.some((wall) => deletedIds.has(wall.id))) continue;
          if (walls.some((wall) => !isCanonicalSmartWall(wall))) continue;
          const source = sourcesOf(walls[0]!).find((s) => s.id === sourceId)!;
          if (!sourceRegrowsAfterDelete(source, walls, deletedWalls)) continue;
          regrownSource = source;
        }
        if (!regrownSource) continue;
        for (const wall of walls) regrownCarrierIds.add(wall.id);
        const id = usedInputIds.has(representative.id)
          ? createId()
          : representative.id;
        usedInputIds.add(id);
        inputs.push({
          wall: {
            ...representative,
            id,
            vertices: wallVerticesFromSource(regrownSource),
            wallSources: [regrownSource],
          },
          edited: true,
        });
      }
    }

    for (const wall of layerWalls) {
      if (!isCanonicalSmartWall(wall)) continue;
      // Fully regrown walls are represented by their regrown inputs.
      if (regrownCarrierIds.has(wall.id)) continue;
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
        } else {
          // Partial edit: the wall breaks away with its current geometry.
          const moved = (
            edit.kind === 'transform'
              ? edit.transform(wall)
              : translateEntity(wall, delta)
          ) as PolylineEntityData;
          const source = wallSourceFromWall(moved);
          inputs.push({
            wall: {
              ...moved,
              wallSources: source ? [source] : undefined,
            },
            edited: true,
          });
        }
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

  // Reinsert resolved walls at their original entity positions. New fragments
  // inherit their source wall's position, keeping them adjacent without moving
  // untouched entities across an affected-layer block.
  const originalWalls = document.entities.flatMap((entity, index) =>
    isSmartWall(entity)
      ? [
          {
            entity,
            index,
            sourceIds: new Set(sourcesOf(entity).map((source) => source.id)),
          },
        ]
      : [],
  );
  const resultsByPosition = new Map<number, GeometryEntityData[]>();
  for (const [layerId, results] of layerResults) {
    const layerWalls = originalWalls.filter(
      ({ entity }) => entity.layerId === layerId,
    );
    const fallbackPosition = layerWalls[0]?.index ?? 0;
    for (const result of results) {
      const direct = layerWalls.find(({ entity }) => entity.id === result.id);
      const resultSourceIds = isSmartWall(result)
        ? new Set(sourcesOf(result).map((source) => source.id))
        : new Set<string>();
      const source = layerWalls.find(
        ({ entity, sourceIds }) =>
          resultSourceIds.has(entity.id) ||
          [...resultSourceIds].some((id) => sourceIds.has(id)),
      );
      const position = (direct ?? source)?.index ?? fallbackPosition;
      const group = resultsByPosition.get(position) ?? [];
      group.push(result);
      resultsByPosition.set(position, group);
    }
  }

  const nextEntities: GeometryEntityData[] = [];
  for (const [index, entity] of document.entities.entries()) {
    if (isSmartWall(entity) && affectedLayers.has(entity.layerId)) {
      for (const result of resultsByPosition.get(index) ?? []) {
        nextEntities.push(result);
      }
      continue;
    }
    if (deletedIds.has(entity.id)) continue;
    if (movedIds.has(entity.id)) {
      nextEntities.push(translateEntity(entity, delta));
    } else if (transformIds.has(entity.id) && edit.kind === 'transform') {
      nextEntities.push(edit.transform(entity));
    } else if (replaced.has(entity.id)) {
      nextEntities.push(replaced.get(entity.id)!);
    } else {
      nextEntities.push(entity);
    }
  }

  // Anchors follow each wall's own edit transform; only re-resolution
  // changes (splits, merges, trims of walls that keep their id) remap or
  // freeze them. `expectedEntities` is the post-edit, pre-resolution
  // geometry and doubles as the freeze snapshot: an edited wall absorbed by
  // re-resolution freezes at its post-edit position; a deleted wall keeps
  // its pre-delete position because a delete applies no transform.
  const expectedEntities = document.entities.map((entity) => {
    if (movedIds.has(entity.id)) return translateEntity(entity, delta);
    if (transformIds.has(entity.id) && edit.kind === 'transform')
      return edit.transform(entity);
    if (replaced.has(entity.id)) return replaced.get(entity.id)!;
    return entity;
  });
  const dimensions = dimensionsWithTargets(
    remapChangedPolylineAnchors(
      document.dimensions,
      expectedEntities,
      nextEntities,
    ),
    nextEntities,
    expectedEntities,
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

/**
 * Inserts entities like draw commits: smart walls resolve against the
 * same-layer walls (they yield like a freshly drawn wall, sequentially in
 * array order), other entities are appended unchanged. Used by UI and agent
 * copy modes so copies get fresh ids/sources and resolve like newly inserted
 * walls while the originals stay untouched. One call is one atomic operation.
 * Pure TypeScript: no DOM, no host globals.
 */
export function applySmartWallInsert(
  document: ScattoCadDocument,
  entities: GeometryEntityData[],
  createId: IdGenerator = defaultIdGenerator,
  touchTolerance: number = DEFAULT_WALL_TOUCH_TOLERANCE,
): SmartWallEditOutcome {
  for (const entity of entities) {
    const layer = document.layers.find((l) => l.id === entity.layerId);
    if (layer?.locked)
      return fail(
        'LAYER_LOCKED',
        `Layer is locked: ${entity.layerId}`,
        entity.id,
      );
    if (layer && !layer.visible)
      return fail(
        'LAYER_HIDDEN',
        `Layer is hidden: ${entity.layerId}`,
        entity.id,
      );
  }

  const entitiesBefore = document.entities;
  let nextEntities = [...document.entities];
  for (const entity of entities) {
    if (!isSmartWall(entity)) {
      nextEntities.push(entity);
      continue;
    }
    const update = applySmartWall(
      nextEntities,
      entity,
      createId,
      touchTolerance,
    );
    if (!update) {
      nextEntities.push(entity);
      continue;
    }
    const replacements = new Map(
      update.replacements.map((replacement) => [replacement.id, replacement]),
    );
    nextEntities = nextEntities
      .filter((candidate) => !update.removedIds.includes(candidate.id))
      .map((candidate) => replacements.get(candidate.id) ?? candidate)
      .concat(update.additions);
  }

  const dimensions = dimensionsWithTargets(
    remapChangedPolylineAnchors(
      document.dimensions,
      entitiesBefore,
      nextEntities,
    ),
    nextEntities,
    entitiesBefore,
  );
  const hatches = document.hatches
    ? hatchesWithBoundaries(document.hatches, nextEntities)
    : undefined;

  const beforeIds = new Set(document.entities.map((entity) => entity.id));
  const afterIds = new Set(nextEntities.map((entity) => entity.id));
  const changedIds = [
    ...new Set([
      ...entities.map((entity) => entity.id),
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
