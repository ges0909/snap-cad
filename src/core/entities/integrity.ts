import type {
  DimensionAnchorRef,
  DimensionEntityData,
  GeometryEntityData,
  HatchEntityData,
  Point2D,
  PolylineEntityData,
} from '../storage/DocumentSchema';
import { makeLineParameterAnchor, resolveAnchor } from './dimensions';
import { arcContainsAngle } from './geometry';
import { validHatchBoundaryIds } from './hatch';
import { distance, projectPointToSegment } from '../math/Vector2';

/**
 * Hatches whose boundary entities still exist and assemble into closed loops.
 * A boundary that was opened (e.g. a trimmed rectangle turned into an open
 * chain, or one line removed from a line loop) no longer bounds anything, so
 * the hatch is pruned instead of lingering invisibly in the document.
 */
export function hatchesWithBoundaries(
  hatches: readonly HatchEntityData[],
  entities: readonly GeometryEntityData[],
): HatchEntityData[] {
  return hatches.filter((hatch) =>
    validHatchBoundaryIds(hatch.boundaries, entities),
  );
}

/**
 * Dimensions whose referenced entities still exist. Linear and aligned
 * dimensions always stay: their anchors fall back to stored points. Anchors
 * on entities that existed in `entitiesBefore` but are gone now are frozen at
 * the position they had, so the dimension stays where its geometry was.
 */
export function dimensionsWithTargets(
  dimensions: readonly DimensionEntityData[],
  entities: readonly GeometryEntityData[],
  entitiesBefore: readonly GeometryEntityData[] = entities,
): DimensionEntityData[] {
  const entityIds = new Set(entities.map((entity) => entity.id));
  const freeze = (anchor: DimensionAnchorRef): DimensionAnchorRef =>
    anchor.entityId === '' || entityIds.has(anchor.entityId)
      ? anchor
      : {
          ...anchor,
          entityId: '',
          fallbackPoint: { ...resolveAnchor(anchor, entitiesBefore) },
        };
  return dimensions.flatMap((dimension): DimensionEntityData[] => {
    if (dimension.type === 'dimension_perpendicularBaseline') {
      const baseline = entities.find(
        (entity) =>
          entity.id === dimension.baselineEntityId && entity.type === 'line',
      );
      if (!baseline || dimension.anchor1.entityId !== baseline.id) return [];
      const anchor1 = freeze(dimension.anchor1),
        anchor2 = freeze(dimension.anchor2);
      return anchor1 === dimension.anchor1 && anchor2 === dimension.anchor2
        ? [dimension]
        : [{ ...dimension, anchor1, anchor2 }];
    }
    if (dimension.type === 'dimension_perpendicularChain') {
      // The baseline must remain one independent line; anchor1 of later
      // segments is the previous target, not a point on the baseline.
      const baseline = entities.find(
        (entity) =>
          entity.id === dimension.baselineEntityId && entity.type === 'line',
      );
      if (!baseline) return [];
      const anchor1 = freeze(dimension.anchor1),
        anchor2 = freeze(dimension.anchor2);
      return anchor1 === dimension.anchor1 && anchor2 === dimension.anchor2
        ? [dimension]
        : [{ ...dimension, anchor1, anchor2 }];
    }
    if (dimension.type === 'dimension_radial')
      return entityIds.has(dimension.targetEntityId) ? [dimension] : [];
    if (dimension.type === 'dimension_arcLength')
      return entityIds.has(dimension.targetEntityId) ? [dimension] : [];
    if (dimension.type === 'dimension_centerLine')
      return entityIds.has(dimension.targetEntityId) ? [dimension] : [];
    if (dimension.type === 'dimension_balloon') {
      const anchor = freeze(dimension.anchor);
      return anchor === dimension.anchor
        ? [dimension]
        : [{ ...dimension, anchor }];
    }
    if (dimension.type === 'dimension_angular')
      return entityIds.has(dimension.line1EntityId) &&
        entityIds.has(dimension.line2EntityId)
        ? [dimension]
        : [];
    const anchor1 = freeze(dimension.anchor1),
      anchor2 = freeze(dimension.anchor2);
    return anchor1 === dimension.anchor1 && anchor2 === dimension.anchor2
      ? [dimension]
      : [{ ...dimension, anchor1, anchor2 }];
  });
}

const REMAP_EPSILON = 1e-7;

function remapTolerance(a: Point2D, b: Point2D): number {
  const magnitude = Math.max(
    1,
    Math.abs(a.x),
    Math.abs(a.y),
    Math.abs(b.x),
    Math.abs(b.y),
  );
  return Math.max(REMAP_EPSILON, 16 * Number.EPSILON * magnitude);
}

function supportsAnchor(
  entity: GeometryEntityData,
  anchorType: DimensionAnchorRef['anchorType'],
): boolean {
  switch (anchorType) {
    case 'line_parameter':
      return entity.type === 'line';
    case 'endpoint_start':
    case 'endpoint_end':
      return (
        entity.type === 'line' ||
        entity.type === 'arc' ||
        entity.type === 'polyline'
      );
    case 'midpoint':
      return (
        entity.type === 'line' ||
        entity.type === 'arc' ||
        entity.type === 'polyline' ||
        entity.type === 'rectangle'
      );
    case 'center':
      return (
        entity.type === 'circle' ||
        entity.type === 'arc' ||
        entity.type === 'rectangle'
      );
    case 'quadrant':
      return entity.type === 'circle' || entity.type === 'arc';
    case 'corner':
      return entity.type === 'rectangle';
    case 'vertex':
      return entity.type === 'polyline' || entity.type === 'rectangle';
  }
}

/** Possible references with the same meaning on one replacement fragment. */
function anchorCandidates(
  anchor: DimensionAnchorRef,
  fragment: GeometryEntityData,
): DimensionAnchorRef[] {
  // A dissolved rectangle's corner or vertex lives on as a line endpoint or
  // a polyline vertex of the fragments.
  if (anchor.anchorType === 'corner' || anchor.anchorType === 'vertex') {
    if (fragment.type === 'line')
      return [
        { ...anchor, entityId: fragment.id, anchorType: 'endpoint_start' },
        { ...anchor, entityId: fragment.id, anchorType: 'endpoint_end' },
      ];
    if (fragment.type === 'polyline')
      return fragment.vertices.map((_, vertexIndex) => ({
        ...anchor,
        entityId: fragment.id,
        anchorType: 'vertex',
        vertexIndex,
      }));
  }
  if (!supportsAnchor(fragment, anchor.anchorType)) return [];
  const base = { ...anchor, entityId: fragment.id };
  // An endpoint anchor's point can sit at any vertex of a split chain: a
  // filleted closed polyline opens into one chain whose ends are tangent
  // points, so match per vertex instead of assuming the fragment's ends.
  if (
    fragment.type === 'polyline' &&
    (anchor.anchorType === 'endpoint_start' ||
      anchor.anchorType === 'endpoint_end')
  ) {
    return fragment.vertices.map((_, vertexIndex) => ({
      ...base,
      anchorType: 'vertex',
      vertexIndex,
    }));
  }
  if (anchor.anchorType === 'midpoint' && fragment.type === 'polyline') {
    const count = fragment.vertices.length - 1 + (fragment.closed ? 1 : 0);
    return Array.from({ length: count }, (_, segmentIndex) => ({
      ...base,
      segmentIndex,
    }));
  }
  if (anchor.anchorType === 'vertex') {
    if (fragment.type === 'polyline')
      return fragment.vertices.map((_, vertexIndex) => ({
        ...base,
        vertexIndex,
      }));
    if (fragment.type === 'rectangle')
      return [0, 1, 2, 3].map((cornerIndex) => ({ ...base, cornerIndex }));
  }
  if (
    anchor.anchorType === 'quadrant' &&
    (fragment.type === 'arc' || fragment.type === 'circle')
  )
    return [0, 1, 2, 3].map((quadrantIndex) => ({
      ...base,
      quadrantIndex,
    }));
  if (anchor.anchorType === 'corner' && fragment.type === 'rectangle')
    return [0, 1, 2, 3].map((cornerIndex) => ({ ...base, cornerIndex }));
  return [base];
}

/**
 * Remap an anchor only when the same point and meaning still exist. In
 * particular, a midpoint of a removed segment must not silently become the
 * midpoint of a different fragment.
 */
function remapAnchor(
  anchor: DimensionAnchorRef,
  original: GeometryEntityData,
  fragments: readonly GeometryEntityData[],
): DimensionAnchorRef {
  if (anchor.entityId !== original.id || fragments.length === 0) return anchor;
  const originalPoint = resolveAnchor(anchor, [original]);
  let best: { anchor: DimensionAnchorRef; distance: number } | null = null;
  const consider = (
    candidate: DimensionAnchorRef,
    point: Point2D,
    current: { anchor: DimensionAnchorRef; distance: number } | null,
  ) => {
    const currentDistance = distance(originalPoint, point);
    return currentDistance <= remapTolerance(originalPoint, point) &&
      (!current || currentDistance < current.distance)
      ? { anchor: candidate, distance: currentDistance }
      : current;
  };
  if (anchor.anchorType === 'line_parameter' && original.type === 'line') {
    for (const fragment of fragments) {
      if (fragment.type !== 'line') continue;
      const candidate = makeLineParameterAnchor(originalPoint, fragment);
      if (candidate)
        best = consider(candidate, resolveAnchor(candidate, [fragment]), best);
    }
  } else {
    for (const fragment of fragments) {
      for (const candidate of anchorCandidates(anchor, fragment)) {
        best = consider(candidate, resolveAnchor(candidate, [fragment]), best);
      }
    }
  }
  return (
    best?.anchor ?? {
      ...anchor,
      entityId: '',
      fallbackPoint: { ...originalPoint },
    }
  );
}

function lineFragment(
  original: GeometryEntityData,
  fragments: readonly GeometryEntityData[],
): GeometryEntityData | null {
  if (original.type !== 'line') return null;
  const middle = {
    x: (original.start.x + original.end.x) / 2,
    y: (original.start.y + original.end.y) / 2,
  };
  return (
    fragments.find((fragment) => {
      if (fragment.type !== 'line') return false;
      const projected = projectPointToSegment(
        middle,
        fragment.start,
        fragment.end,
      );
      return distance(middle, projected) <= remapTolerance(middle, projected);
    }) ??
    fragments[0] ??
    null
  );
}

function radialFragment(
  original: GeometryEntityData,
  fragments: readonly GeometryEntityData[],
  leaderAngle: number,
): GeometryEntityData | null {
  // Arcs keep their sweep; a divided circle becomes arcs starting at angle 0.
  if (original.type !== 'arc' && original.type !== 'circle') return null;
  return (
    fragments.find(
      (fragment) =>
        fragment.type === 'arc' &&
        arcContainsAngle(
          fragment.startAngle,
          fragment.endAngle,
          leaderAngle,
          fragment.counterClockwise,
        ),
    ) ??
    fragments[0] ??
    null
  );
}

/** Keep dimensions linked to the appropriate fragments after a one-to-two split. */
export function remapDimensionsForSplit(
  dimensions: readonly DimensionEntityData[],
  original: GeometryEntityData,
  fragments: readonly GeometryEntityData[],
): DimensionEntityData[] {
  return dimensions.flatMap((dimension): DimensionEntityData[] => {
    if (dimension.type === 'dimension_perpendicularBaseline') {
      // A perpendicular baseline must remain one independent line. Splitting
      // it removes the dimension instead of leaving a stale or phantom reference.
      if (dimension.baselineEntityId === original.id) return [];
      const anchor2 = remapAnchor(dimension.anchor2, original, fragments);
      return [
        anchor2 === dimension.anchor2 ? dimension : { ...dimension, anchor2 },
      ];
    }
    if (dimension.type === 'dimension_perpendicularChain') {
      // Like the perpendicular baseline, the baseline must remain one
      // independent line; both chain anchors may reference the split entity.
      if (dimension.baselineEntityId === original.id) return [];
      const anchor1 = remapAnchor(dimension.anchor1, original, fragments);
      const anchor2 = remapAnchor(dimension.anchor2, original, fragments);
      return anchor1 === dimension.anchor1 && anchor2 === dimension.anchor2
        ? [dimension]
        : [{ ...dimension, anchor1, anchor2 }];
    }
    if (dimension.type === 'dimension_radial') {
      if (dimension.targetEntityId !== original.id) return [dimension];
      const fragment = radialFragment(
        original,
        fragments,
        dimension.leaderAngle,
      );
      return [
        fragment ? { ...dimension, targetEntityId: fragment.id } : dimension,
      ];
    }
    if (dimension.type === 'dimension_angular') {
      const first =
        dimension.line1EntityId === original.id
          ? lineFragment(original, fragments)
          : null;
      const second =
        dimension.line2EntityId === original.id
          ? lineFragment(original, fragments)
          : null;
      if (!first && !second) return [dimension];
      return [
        {
          ...dimension,
          ...(first ? { line1EntityId: first.id } : {}),
          ...(second ? { line2EntityId: second.id } : {}),
        },
      ];
    }
    if (dimension.type === 'dimension_balloon') {
      const anchor = remapAnchor(dimension.anchor, original, fragments);
      return [
        anchor === dimension.anchor ? dimension : { ...dimension, anchor },
      ];
    }
    if (
      dimension.type === 'dimension_arcLength' ||
      dimension.type === 'dimension_centerLine'
    ) {
      // No fragment carries the original full sweep (arcLength) or keeps the
      // original circle/arc id (centerLine), so the dimension cannot
      // re-target; it stays unchanged and the orphan prune downstream removes
      // it when its target was the split original.
      return [dimension];
    }
    const anchor1 = remapAnchor(dimension.anchor1, original, fragments);
    const anchor2 = remapAnchor(dimension.anchor2, original, fragments);
    return [
      anchor1 === dimension.anchor1 && anchor2 === dimension.anchor2
        ? dimension
        : { ...dimension, anchor1, anchor2 },
    ];
  });
}

/**
 * Remaps anchors after a polyline vertex chamfer or fillet. Matching is geometric, so
 * index shifts work for open and closed chains alike: vertices and segment
 * midpoints that still exist follow their new index; anchors whose point was
 * removed (the chamfered corner, shortened segments) freeze at the old position.
 */
export function remapDimensionsForPolylineChamfer(
  dimensions: readonly DimensionEntityData[],
  original: PolylineEntityData,
  updated: PolylineEntityData,
): DimensionEntityData[] {
  const vertexIndexAt = (point: Point2D): number | null => {
    const index = updated.vertices.findIndex(
      (vertex) => distance(vertex, point) <= remapTolerance(vertex, point),
    );
    return index < 0 ? null : index;
  };
  const segmentIndexAt = (point: Point2D): number | null => {
    const count = updated.vertices.length - 1 + (updated.closed ? 1 : 0);
    for (let index = 0; index < count; index++) {
      const start = updated.vertices[index]!;
      const end = updated.vertices[(index + 1) % updated.vertices.length]!;
      const middle = { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 };
      if (distance(middle, point) <= remapTolerance(middle, point))
        return index;
    }
    return null;
  };
  const remap = (anchor: DimensionAnchorRef): DimensionAnchorRef => {
    if (anchor.entityId !== original.id) return anchor;
    const originalPoint = resolveAnchor(anchor, [original]);
    const freeze = (): DimensionAnchorRef => ({
      ...anchor,
      entityId: '',
      fallbackPoint: { ...originalPoint },
    });
    if (anchor.anchorType === 'vertex') {
      const index = vertexIndexAt(originalPoint);
      return index === null ? freeze() : { ...anchor, vertexIndex: index };
    }
    if (anchor.anchorType === 'midpoint' && anchor.segmentIndex !== undefined) {
      const index = segmentIndexAt(originalPoint);
      return index === null ? freeze() : { ...anchor, segmentIndex: index };
    }
    if (
      anchor.anchorType === 'endpoint_start' ||
      anchor.anchorType === 'endpoint_end'
    ) {
      const expected =
        anchor.anchorType === 'endpoint_start'
          ? 0
          : updated.vertices.length - 1;
      return vertexIndexAt(originalPoint) === expected ? anchor : freeze();
    }
    return anchor;
  };
  return dimensions.map((dimension) => {
    if (dimension.type === 'dimension_balloon') {
      const anchor = remap(dimension.anchor);
      return anchor === dimension.anchor ? dimension : { ...dimension, anchor };
    }
    if (
      dimension.type === 'dimension_radial' ||
      dimension.type === 'dimension_angular' ||
      dimension.type === 'dimension_arcLength' ||
      dimension.type === 'dimension_centerLine'
    )
      return dimension;
    const anchor1 = remap(dimension.anchor1);
    const anchor2 = remap(dimension.anchor2);
    return anchor1 === dimension.anchor1 && anchor2 === dimension.anchor2
      ? dimension
      : { ...dimension, anchor1, anchor2 };
  });
}

/**
 * Remaps dimension anchors of polylines whose id survives with a changed
 * vertex list (smart-wall splits, merges and trims during re-resolution).
 * `before` must hold the geometry the anchors currently reference — for
 * edited walls that is their post-edit geometry, so anchors follow the edit
 * itself and only re-resolution changes remap or freeze. Matching is by
 * point (like remapDimensionsForPolylineChamfer); anchors whose point no
 * longer exists freeze at their old position instead of jumping to wrong
 * geometry.
 */
export function remapChangedPolylineAnchors(
  dimensions: readonly DimensionEntityData[],
  before: readonly GeometryEntityData[],
  after: readonly GeometryEntityData[],
): readonly DimensionEntityData[] {
  const beforeById = new Map(before.map((entity) => [entity.id, entity]));
  let result: readonly DimensionEntityData[] = dimensions;
  for (const entity of after) {
    if (entity.type !== 'polyline') continue;
    const prior = beforeById.get(entity.id);
    if (!prior || prior.type !== 'polyline') continue;
    if (sameVertices(prior.vertices, entity.vertices)) continue;
    result = remapDimensionsForPolylineChamfer(result, prior, entity);
  }
  return result;
}

function sameVertices(a: readonly Point2D[], b: readonly Point2D[]): boolean {
  return (
    a.length === b.length &&
    a.every(
      (point, index) => point.x === b[index]!.x && point.y === b[index]!.y,
    )
  );
}
