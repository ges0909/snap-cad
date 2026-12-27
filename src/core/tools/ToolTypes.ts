import type { DrawingTool } from './DrawingToolMachine';

export type DimensionTool =
  | 'dimensionAuto'
  | 'dimensionLinear'
  | 'dimensionHorizontalBaseline'
  | 'dimensionAligned'
  | 'dimensionRadial'
  | 'dimensionAngular'
  | 'dimensionArcLength';
export type ActiveTool =
  | 'select'
  | 'selectLine'
  | 'selectPolygon'
  | 'eyeDropper'
  | DrawingTool
  | 'parallelLine'
  | 'trim'
  | 'cornerTrim'
  | 'split'
  | 'extend'
  | 'fillet'
  | 'chamfer'
  | 'chamferAngular'
  | DimensionTool
  | 'move'
  | 'copy'
  | 'rotate'
  | 'mirror'
  | 'scale'
  | 'stretch';

// Append variants so existing D-cycle pick counts keep their meaning.
export const DIMENSION_TOOLS = [
  'dimensionAuto',
  'dimensionLinear',
  'dimensionAligned',
  'dimensionRadial',
  'dimensionAngular',
  'dimensionArcLength',
  'dimensionHorizontalBaseline',
] as const satisfies readonly DimensionTool[];

const TRANSFORM_TOOLS: readonly ActiveTool[] = [
  'move',
  'copy',
  'rotate',
  'mirror',
  'scale',
  'stretch',
];
const DRAWING_TOOLS: readonly DrawingTool[] = [
  'line',
  'polyline',
  'rectangle',
  'circle',
  'arc',
  'ellipse',
  'polygonInscribed',
  'polygonCircumscribed',
  'parallelogram',
  'midPointLine',
  'constructionLine',
  'smartWall',
];
export const isTransformTool = (tool: ActiveTool): boolean =>
  TRANSFORM_TOOLS.includes(tool);
export const isDimensionTool = (tool: ActiveTool): tool is DimensionTool =>
  DIMENSION_TOOLS.includes(tool as DimensionTool);
export const isDrawingTool = (tool: ActiveTool): tool is DrawingTool =>
  DRAWING_TOOLS.includes(tool as DrawingTool);
