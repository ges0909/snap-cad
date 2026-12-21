import type { DrawingTool } from '../core/tools/DrawingToolMachine';

export type DimensionTool =
  | 'dimensionAuto'
  | 'dimensionLinear'
  | 'dimensionAligned'
  | 'dimensionRadial'
  | 'dimensionAngular';
export type ActiveTool =
  | 'select'
  | DrawingTool
  | 'trim'
  | DimensionTool
  | 'move'
  | 'copy'
  | 'rotate'
  | 'mirror'
  | 'scale';

export type { DimensionOption } from '../core/entities/dimensionAuto';

export const DIMENSION_TOOLS = [
  'dimensionAuto',
  'dimensionLinear',
  'dimensionAligned',
  'dimensionRadial',
  'dimensionAngular',
] as const satisfies readonly DimensionTool[];
