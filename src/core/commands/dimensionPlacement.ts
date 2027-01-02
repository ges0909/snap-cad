import type {
  DimensionAnchorRef,
  DimensionEntityData,
  LinearDimensionData,
  Point2D,
  ScattoCadDocument,
} from '../storage/DocumentSchema';
import { MM_PER_UNIT } from '../math/units';
import {
  EPSILON,
  distance,
  dot,
  fromAngle,
  normalize,
  rotate,
  subtract,
} from '../math/Vector2';
import {
  lineIntersection,
  resolveAnchor,
} from '../entities/dimensions/resolve';
import type { CommandErrorCode, CommandFailure } from './types';

export type DimensionPlacementKind =
  | 'linear'
  | 'aligned'
  | 'chain'
  | 'baseline'
  | 'radial'
  | 'angular'
  | 'arcLength';

export interface DimensionPlacementInfo {
  dimensionId: string;
  groupIds: string[];
  kind: DimensionPlacementKind;
  /** Non-negative value shown and edited by the distance HUD. */
  value: number;
  /** Fixed side for signed linear offsets; always 1 for the other types. */
  sign: 1 | -1;
}

export type DimensionPlacementOutcome =
  | {
      ok: true;
      document: ScattoCadDocument;
      changedIds: string[];
      data: DimensionPlacementInfo;
    }
  | CommandFailure;

interface ResolvedPlacement {
  info: DimensionPlacementInfo;
  members: DimensionEntityData[];
}

type ResolveResult =
  | { ok: true; placement: ResolvedPlacement }
  | { ok: false; code: CommandErrorCode; message: string };

const GROUP_EPSILON = 1e-7;

function nearlyEqual(a: number, b: number): boolean {
  return (
    Math.abs(a - b) <= GROUP_EPSILON * Math.max(1, Math.abs(a), Math.abs(b))
  );
}

function sameAnchor(a: DimensionAnchorRef, b: DimensionAnchorRef): boolean {
  return (
    a.entityId === b.entityId &&
    a.anchorType === b.anchorType &&
    a.cornerIndex === b.cornerIndex &&
    a.vertexIndex === b.vertexIndex &&
    a.segmentIndex === b.segmentIndex &&
    a.quadrantIndex === b.quadrantIndex &&
    (a.lineParameter === undefined || b.lineParameter === undefined
      ? a.lineParameter === b.lineParameter
      : nearlyEqual(a.lineParameter, b.lineParameter)) &&
    (a.entityId !== '' ||
      (nearlyEqual(a.fallbackPoint.x, b.fallbackPoint.x) &&
        nearlyEqual(a.fallbackPoint.y, b.fallbackPoint.y)))
  );
}

function signOf(value: number): 1 | -1 {
  return value < 0 ? -1 : 1;
}

function linearPeers(
  document: ScattoCadDocument,
  selected: LinearDimensionData,
): LinearDimensionData[] {
  return document.dimensions.filter(
    (dimension): dimension is LinearDimensionData =>
      dimension.type === 'dimension_linear' &&
      dimension.orientation === selected.orientation &&
      dimension.layerId === selected.layerId,
  );
}

function resolveChain(
  document: ScattoCadDocument,
  selected: LinearDimensionData,
  peers: LinearDimensionData[],
): ResolveResult | null {
  const links = (from: LinearDimensionData, to: LinearDimensionData) =>
    from.id !== to.id && sameAnchor(from.anchor2, to.anchor1);
  if (!peers.some((peer) => links(selected, peer) || links(peer, selected)))
    return null;

  const component = new Set<string>([selected.id]);
  const queue = [selected];
  for (let index = 0; index < queue.length; index++) {
    const current = queue[index]!;
    const next = peers.filter((peer) => links(current, peer));
    const previous = peers.filter((peer) => links(peer, current));
    if (next.length > 1 || previous.length > 1) {
      return {
        ok: false,
        code: 'DIMENSION_GROUP_AMBIGUOUS',
        message: 'Dimension chain branches at a shared anchor',
      };
    }
    for (const peer of [...next, ...previous]) {
      if (!component.has(peer.id)) {
        component.add(peer.id);
        queue.push(peer);
      }
    }
  }

  const members = document.dimensions.filter(
    (dimension): dimension is LinearDimensionData =>
      dimension.type === 'dimension_linear' && component.has(dimension.id),
  );
  if (
    members.some(
      (member) => !nearlyEqual(member.offsetDistance, selected.offsetDistance),
    )
  ) {
    return {
      ok: false,
      code: 'DIMENSION_GROUP_AMBIGUOUS',
      message: 'Dimension chain offsets are not shared',
    };
  }

  const state = new Map<string, 'visiting' | 'done'>();
  const visit = (dimension: LinearDimensionData): boolean => {
    const currentState = state.get(dimension.id);
    if (currentState === 'visiting') return true;
    if (currentState === 'done') return false;
    state.set(dimension.id, 'visiting');
    const next = peers.find((peer) => links(dimension, peer));
    if (next && component.has(next.id) && visit(next)) return true;
    state.set(dimension.id, 'done');
    return false;
  };
  if (members.some((member) => visit(member))) {
    return {
      ok: false,
      code: 'DIMENSION_GROUP_AMBIGUOUS',
      message: 'Dimension chain contains a cycle',
    };
  }

  return {
    ok: true,
    placement: {
      info: {
        dimensionId: selected.id,
        groupIds: members.map((member) => member.id),
        kind: 'chain',
        value: Math.abs(selected.offsetDistance),
        sign: signOf(selected.offsetDistance),
      },
      members,
    },
  };
}

function validBaselineStack(
  members: LinearDimensionData[],
  spacing: number,
): boolean {
  if (members.length < 2) return false;
  const magnitudes = members
    .map((member) => Math.abs(member.offsetDistance))
    .sort((a, b) => a - b);
  return magnitudes
    .slice(1)
    .every((value, index) => nearlyEqual(value - magnitudes[index]!, spacing));
}

function baselineSide(members: LinearDimensionData[]): 1 | -1 | null {
  if (members.some((member) => member.offsetDistance > GROUP_EPSILON)) return 1;
  if (members.some((member) => member.offsetDistance < -GROUP_EPSILON))
    return -1;
  return null;
}

function resolveBaseline(
  document: ScattoCadDocument,
  selected: LinearDimensionData,
  peers: LinearDimensionData[],
): ResolveResult {
  const candidates = peers.filter((peer) =>
    sameAnchor(peer.anchor1, selected.anchor1),
  );
  const singleResult = (): ResolveResult => ({
    ok: true,
    placement: {
      info: {
        dimensionId: selected.id,
        groupIds: [selected.id],
        kind: 'linear',
        value: Math.abs(selected.offsetDistance),
        sign: signOf(selected.offsetDistance),
      },
      members: [selected],
    },
  });
  if (candidates.length === 1) return singleResult();

  const spacing = 10 / MM_PER_UNIT[document.units];
  const sideCandidates = (sign: 1 | -1) =>
    candidates.filter((candidate) =>
      sign === 1 ? candidate.offsetDistance >= 0 : candidate.offsetDistance < 0,
    );
  const validStack = (sign: 1 | -1) => {
    const members = sideCandidates(sign);
    return members.length > 1 &&
      baselineSide(members) === sign &&
      validBaselineStack(members, spacing)
      ? members
      : null;
  };

  if (sideCandidates(signOf(selected.offsetDistance)).length === 1)
    return singleResult();

  const possibleSides: Array<1 | -1> =
    selected.offsetDistance === 0 ? [1] : [signOf(selected.offsetDistance)];
  const stacks = possibleSides
    .map((sign) => ({ sign, members: validStack(sign) }))
    .filter(
      (stack): stack is { sign: 1 | -1; members: LinearDimensionData[] } =>
        stack.members !== null,
    );
  if (stacks.length === 1) {
    const stack = stacks[0]!;
    const members = document.dimensions.filter(
      (dimension): dimension is LinearDimensionData =>
        dimension.type === 'dimension_linear' &&
        stack.members.some((member) => member.id === dimension.id),
    );
    return {
      ok: true,
      placement: {
        info: {
          dimensionId: selected.id,
          groupIds: members.map((member) => member.id),
          kind: 'baseline',
          value: Math.abs(selected.offsetDistance),
          sign: stack.sign,
        },
        members,
      },
    };
  }

  return {
    ok: false,
    code: 'DIMENSION_GROUP_AMBIGUOUS',
    message: 'Baseline stack is ambiguous or has no constant stack spacing',
  };
}

function validateMembers(
  document: ScattoCadDocument,
  members: DimensionEntityData[],
): ResolveResult | null {
  for (const member of members) {
    const layer = document.layers.find(
      (candidate) => candidate.id === member.layerId,
    );
    if (!layer) {
      return {
        ok: false,
        code: 'LAYER_NOT_FOUND',
        message: `Layer not found: ${member.layerId}`,
      };
    }
    if (layer.locked) {
      return {
        ok: false,
        code: 'LAYER_LOCKED',
        message: `Layer is locked: ${member.layerId}`,
      };
    }
    if (!layer.visible) {
      return {
        ok: false,
        code: 'LAYER_HIDDEN',
        message: `Layer is hidden: ${member.layerId}`,
      };
    }
    if (member.locked) {
      return {
        ok: false,
        code: 'ENTITY_LOCKED',
        message: `Dimension is locked: ${member.id}`,
      };
    }
  }
  return null;
}

function resolvePlacement(
  document: ScattoCadDocument,
  dimensionId: string,
): ResolveResult {
  const selected = document.dimensions.find(
    (dimension) => dimension.id === dimensionId,
  );
  if (!selected) {
    return {
      ok: false,
      code: 'DIMENSION_NOT_FOUND',
      message: `Dimension not found: ${dimensionId}`,
    };
  }

  let result: ResolveResult;
  if (selected.type === 'dimension_linear') {
    const peers = linearPeers(document, selected);
    const chain = resolveChain(document, selected, peers);
    if (chain?.ok) {
      const baseline = resolveBaseline(document, selected, peers);
      result =
        !baseline.ok || baseline.placement.info.kind === 'baseline'
          ? {
              ok: false,
              code: 'DIMENSION_GROUP_AMBIGUOUS',
              message: 'Dimension matches both chain and baseline patterns',
            }
          : chain;
    } else {
      result = chain ?? resolveBaseline(document, selected, peers);
    }
  } else if (selected.type === 'dimension_aligned') {
    result = {
      ok: true,
      placement: {
        info: {
          dimensionId: selected.id,
          groupIds: [selected.id],
          kind: 'aligned',
          value: Math.abs(selected.offsetDistance),
          sign: signOf(selected.offsetDistance),
        },
        members: [selected],
      },
    };
  } else if (selected.type === 'dimension_radial' && !selected.arrowInside) {
    result = {
      ok: true,
      placement: {
        info: {
          dimensionId: selected.id,
          groupIds: [selected.id],
          kind: 'radial',
          value: selected.leaderLength,
          sign: 1,
        },
        members: [selected],
      },
    };
  } else if (selected.type === 'dimension_angular') {
    result = {
      ok: true,
      placement: {
        info: {
          dimensionId: selected.id,
          groupIds: [selected.id],
          kind: 'angular',
          value: selected.arcRadius,
          sign: 1,
        },
        members: [selected],
      },
    };
  } else if (selected.type === 'dimension_arcLength') {
    result = {
      ok: true,
      placement: {
        info: {
          dimensionId: selected.id,
          groupIds: [selected.id],
          kind: 'arcLength',
          value: selected.arcOffset,
          sign: 1,
        },
        members: [selected],
      },
    };
  } else {
    return {
      ok: false,
      code: 'DIMENSION_PLACEMENT_UNSUPPORTED',
      message: `Dimension type does not support placement editing: ${selected.type}`,
    };
  }

  if (!result.ok) return result;
  const lockFailure = validateMembers(document, result.placement.members);
  return lockFailure ?? result;
}

function failure(
  document: ScattoCadDocument,
  code: CommandErrorCode,
  message: string,
  dimensionId: string,
): CommandFailure {
  return {
    ok: false,
    error: { code, message, entityId: dimensionId },
    document,
  };
}

function success(
  document: ScattoCadDocument,
  changedIds: string[],
  info: DimensionPlacementInfo,
): DimensionPlacementOutcome {
  return { ok: true, document, changedIds, data: info };
}

export function getDimensionPlacement(
  document: ScattoCadDocument,
  dimensionId: string,
): DimensionPlacementOutcome {
  const result = resolvePlacement(document, dimensionId);
  if (!result.ok)
    return failure(document, result.code, result.message, dimensionId);
  return success(document, [], result.placement.info);
}

function updatedInfo(
  info: DimensionPlacementInfo,
  value: number,
): DimensionPlacementInfo {
  return { ...info, value: Math.abs(value) };
}

function applyAbsoluteValue(
  document: ScattoCadDocument,
  placement: ResolvedPlacement,
  value: number,
  clampSide: boolean,
): DimensionPlacementOutcome {
  const { info, members } = placement;
  const selected = members.find((member) => member.id === info.dimensionId)!;
  let updates: Array<{ member: DimensionEntityData; value: number }> = [];

  if (info.kind === 'radial' && selected.type === 'dimension_radial') {
    updates = [{ member: selected, value }];
  } else if (info.kind === 'angular' && selected.type === 'dimension_angular') {
    updates = [{ member: selected, value }];
  } else if (
    info.kind === 'arcLength' &&
    selected.type === 'dimension_arcLength'
  ) {
    updates = [{ member: selected, value }];
  } else if (
    (info.kind === 'linear' || info.kind === 'aligned') &&
    (selected.type === 'dimension_linear' ||
      selected.type === 'dimension_aligned')
  ) {
    updates = [
      { member: selected, value: value === 0 ? 0 : info.sign * value },
    ];
  } else if (info.kind === 'chain' && selected.type === 'dimension_linear') {
    updates = members.map((member) => ({
      member,
      value: value === 0 ? 0 : info.sign * value,
    }));
  } else if (info.kind === 'baseline' && selected.type === 'dimension_linear') {
    const linearMembers = members as LinearDimensionData[];
    const selectedLinear = selected as LinearDimensionData;
    const desired = value === 0 ? 0 : info.sign * value;
    let delta = desired - selectedLinear.offsetDistance;
    if (clampSide) {
      if (info.sign === 1) {
        const minimum = Math.max(
          ...linearMembers.map((member) => -member.offsetDistance),
        );
        delta = Math.max(minimum, delta);
      } else {
        const maximum = Math.min(
          ...linearMembers.map((member) => -member.offsetDistance),
        );
        delta = Math.min(maximum, delta);
      }
    }
    updates = linearMembers.map((member) => ({
      member,
      value: member.offsetDistance + delta,
    }));
    if (
      !clampSide &&
      updates.some(({ value: next }) =>
        info.sign === 1 ? next < -GROUP_EPSILON : next > GROUP_EPSILON,
      )
    ) {
      return failure(
        document,
        'DIMENSION_SIDE_FIXED',
        'Baseline edit would move a member across its fixed side',
        info.dimensionId,
      );
    }
  } else {
    return failure(
      document,
      'DIMENSION_PLACEMENT_UNSUPPORTED',
      'Dimension placement kind and entity type do not match',
      info.dimensionId,
    );
  }

  const changed = updates.filter(({ member, value: next }) => {
    const current =
      member.type === 'dimension_linear' || member.type === 'dimension_aligned'
        ? member.offsetDistance
        : member.type === 'dimension_radial'
          ? member.leaderLength
          : member.type === 'dimension_angular'
            ? member.arcRadius
            : member.type === 'dimension_arcLength'
              ? member.arcOffset
              : Number.NaN;
    return !nearlyEqual(current, next);
  });
  if (changed.length === 0) return success(document, [], info);

  const changedIds = new Set(changed.map(({ member }) => member.id));
  const dimensions = document.dimensions.map((dimension) => {
    if (!changedIds.has(dimension.id)) return dimension;
    const next = changed.find(
      ({ member }) => member.id === dimension.id,
    )!.value;
    if (
      dimension.type === 'dimension_linear' ||
      dimension.type === 'dimension_aligned'
    )
      return {
        ...dimension,
        offsetDistance: Math.abs(next) <= GROUP_EPSILON ? 0 : next,
      };
    if (dimension.type === 'dimension_radial')
      return { ...dimension, leaderLength: next };
    if (dimension.type === 'dimension_angular')
      return { ...dimension, arcRadius: next };
    if (dimension.type === 'dimension_arcLength')
      return { ...dimension, arcOffset: next };
    return dimension;
  });
  const nextDocument = { ...document, dimensions };
  const nextSelected = dimensions.find(
    (dimension) => dimension.id === info.dimensionId,
  )!;
  const nextValue =
    nextSelected.type === 'dimension_linear' ||
    nextSelected.type === 'dimension_aligned'
      ? nextSelected.offsetDistance
      : nextSelected.type === 'dimension_radial'
        ? nextSelected.leaderLength
        : nextSelected.type === 'dimension_angular'
          ? nextSelected.arcRadius
          : nextSelected.type === 'dimension_arcLength'
            ? nextSelected.arcOffset
            : info.value;
  return success(
    nextDocument,
    document.dimensions
      .filter((dimension) => changedIds.has(dimension.id))
      .map((dimension) => dimension.id),
    updatedInfo(info, nextValue),
  );
}

function validateAbsoluteValue(
  info: DimensionPlacementInfo,
  value: number,
): CommandErrorCode | null {
  if (!Number.isFinite(value)) return 'NON_FINITE_NUMBER';
  if (info.kind === 'angular' ? value <= 0 : value < 0) return 'INVALID_INPUT';
  return null;
}

export function setDimensionPlacement(
  document: ScattoCadDocument,
  dimensionId: string,
  value: number,
): DimensionPlacementOutcome {
  const result = resolvePlacement(document, dimensionId);
  if (!result.ok)
    return failure(document, result.code, result.message, dimensionId);
  const invalid = validateAbsoluteValue(result.placement.info, value);
  if (invalid)
    return failure(
      document,
      invalid,
      'Invalid dimension placement value',
      dimensionId,
    );
  return applyAbsoluteValue(document, result.placement, value, false);
}

function dragValue(
  document: ScattoCadDocument,
  placement: ResolvedPlacement,
  point: Point2D,
  startPoint?: Point2D,
):
  | { ok: true; value: number }
  | { ok: false; code: CommandErrorCode; message: string } {
  const { info, members } = placement;
  const selected = members.find((member) => member.id === info.dimensionId)!;
  if (
    (info.kind === 'linear' ||
      info.kind === 'chain' ||
      info.kind === 'baseline') &&
    selected.type === 'dimension_linear'
  ) {
    const first = resolveAnchor(selected.anchor1, document.entities);
    const raw = startPoint
      ? info.sign * info.value +
        (selected.orientation === 'horizontal'
          ? point.y - startPoint.y
          : point.x - startPoint.x)
      : selected.orientation === 'horizontal'
        ? point.y - first.y
        : point.x - first.x;
    return { ok: true, value: Math.max(0, info.sign * raw) };
  }
  if (info.kind === 'aligned' && selected.type === 'dimension_aligned') {
    const first = resolveAnchor(selected.anchor1, document.entities);
    const second = resolveAnchor(selected.anchor2, document.entities);
    const direction = normalize(subtract(second, first));
    if (distance(first, second) <= EPSILON) {
      return {
        ok: false,
        code: 'INVALID_REFERENCE',
        message: 'Aligned dimension anchors are coincident',
      };
    }
    const perpendicular = rotate(direction, Math.PI / 2);
    const raw = startPoint
      ? info.sign * info.value + dot(subtract(point, startPoint), perpendicular)
      : dot(subtract(point, first), perpendicular);
    return { ok: true, value: Math.max(0, info.sign * raw) };
  }
  if (info.kind === 'radial' && selected.type === 'dimension_radial') {
    const target = document.entities.find(
      (entity) => entity.id === selected.targetEntityId,
    );
    if (!target || (target.type !== 'circle' && target.type !== 'arc')) {
      return {
        ok: false,
        code: 'INVALID_REFERENCE',
        message: 'Radial dimension target is missing or invalid',
      };
    }
    const direction = fromAngle(selected.leaderAngle);
    const projection = startPoint
      ? info.value + dot(subtract(point, startPoint), direction)
      : dot(subtract(point, target.center), direction) - target.radius;
    return { ok: true, value: Math.max(0, projection) };
  }
  if (info.kind === 'angular' && selected.type === 'dimension_angular') {
    const first = document.entities.find(
      (entity) => entity.id === selected.line1EntityId,
    );
    const second = document.entities.find(
      (entity) => entity.id === selected.line2EntityId,
    );
    if (!first || first.type !== 'line' || !second || second.type !== 'line') {
      return {
        ok: false,
        code: 'INVALID_REFERENCE',
        message: 'Angular dimension lines are missing or invalid',
      };
    }
    const center = lineIntersection(
      first.start,
      first.end,
      second.start,
      second.end,
    );
    if (!center) {
      return {
        ok: false,
        code: 'INVALID_REFERENCE',
        message: 'Angular dimension lines are parallel or degenerate',
      };
    }
    const radius = startPoint
      ? info.value + distance(point, center) - distance(startPoint, center)
      : distance(point, center);
    return { ok: true, value: Math.max(EPSILON, radius) };
  }
  if (info.kind === 'arcLength' && selected.type === 'dimension_arcLength') {
    const target = document.entities.find(
      (entity) => entity.id === selected.targetEntityId,
    );
    if (!target || target.type !== 'arc') {
      return {
        ok: false,
        code: 'INVALID_REFERENCE',
        message: 'Arc length dimension target is missing or invalid',
      };
    }
    const offset = startPoint
      ? info.value +
        distance(point, target.center) -
        distance(startPoint, target.center)
      : distance(point, target.center) - target.radius;
    return { ok: true, value: Math.max(0, offset) };
  }
  return {
    ok: false,
    code: 'DIMENSION_PLACEMENT_UNSUPPORTED',
    message: 'Dimension placement kind and entity type do not match',
  };
}

export function dragDimensionPlacement(
  document: ScattoCadDocument,
  dimensionId: string,
  point: Point2D,
  startPoint?: Point2D,
): DimensionPlacementOutcome {
  if (
    !Number.isFinite(point.x) ||
    !Number.isFinite(point.y) ||
    (startPoint &&
      (!Number.isFinite(startPoint.x) || !Number.isFinite(startPoint.y)))
  )
    return failure(
      document,
      'NON_FINITE_NUMBER',
      'Drag point must be finite',
      dimensionId,
    );
  const result = resolvePlacement(document, dimensionId);
  if (!result.ok)
    return failure(document, result.code, result.message, dimensionId);
  const value = dragValue(document, result.placement, point, startPoint);
  if (!value.ok)
    return failure(document, value.code, value.message, dimensionId);
  return applyAbsoluteValue(document, result.placement, value.value, true);
}
