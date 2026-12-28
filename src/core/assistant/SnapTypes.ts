import type { Vector2 } from '../math/Vector2';

export type SnapType =
  | 'intersection'
  | 'endpoint'
  | 'vertex'
  | 'midpoint'
  | 'center'
  | 'quadrant'
  | 'perpendicular'
  | 'tangent'
  | 'align'
  | 'on'
  | 'percent'
  | 'origin'
  | 'grid';

export interface SnapCandidate {
  type: SnapType;
  point: Vector2;
  entityIds?: string[];
  constructionLineId?: string;
  angle?: number;
}

export interface SnapResult extends SnapCandidate {
  screenDistance: number;
}

export interface WakePoint {
  id: string;
  point: Vector2;
  type: SnapType;
  entityIds: string[];
  activatedAt: number;
  /** Direction of the hovered edge; enables parallel/perpendicular guide inference. */
  angle?: number;
}

export interface ConstructionLine {
  id: string;
  origin: Vector2;
  direction: Vector2;
  angle: number;
  wakePointId: string;
}

export type SnapFilter = Partial<Record<SnapType, boolean>>;

export const SNAP_PRIORITY: readonly SnapType[] = [
  'intersection',
  'endpoint',
  'vertex',
  'midpoint',
  'center',
  'quadrant',
  'perpendicular',
  'tangent',
  'align',
  'on',
  'percent',
  'origin',
  'grid',
];

export const SNAP_RADIUS_PX = 12;
export function snapReleaseRadiusPx(hitRadiusPx: number): number {
  return hitRadiusPx === 0 ? 0 : hitRadiusPx + 2;
}
export const WAKE_DWELL_MS = 300;
export const MAX_WAKE_POINTS = 8;
// Default guide directions through awakened points.
export const SNAP_ANGLES = [0, Math.PI / 2] as const;
// Diagonal guides through the current construction point.
export const ADDITIONAL_SNAP_ANGLES = [Math.PI / 4, -Math.PI / 4] as const;
