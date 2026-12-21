import type { DrawingTool } from '../core/tools/DrawingToolMachine';

export type DimensionTool =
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

export const DIMENSION_TOOLS = [
  'dimensionLinear',
  'dimensionAligned',
  'dimensionRadial',
  'dimensionAngular',
] as const satisfies readonly DimensionTool[];
