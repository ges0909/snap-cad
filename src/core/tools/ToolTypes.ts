import type { DrawingTool } from './DrawingToolMachine';

export type BaselineDimensionTool =
  'dimensionHorizontalBaseline' | 'dimensionVerticalBaseline';
export type ChainDimensionTool =
  'dimensionHorizontalChain' | 'dimensionVerticalChain';
export type DimensionTool =
  | 'dimensionAuto'
  | 'dimensionLinear'
  | BaselineDimensionTool
  | ChainDimensionTool
  | 'dimensionAligned'
  | 'dimensionRadial'
  | 'dimensionAngular'
  | 'dimensionArcLength';
export type ActiveTool =
  | 'select'
  | 'selectLine'
  | 'selectPolygon'
  | 'tracer'
  | 'eyeDropper'
  | 'zoom'
  | 'text'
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
  | 'scale';

// Home-Core creation tools only. Legacy variants (oblique/perpendicular
// baseline/chain, ordinate, center line, balloon) stay resolvable in existing
// documents but are no longer offered for creation (backlog decision
// 2026-12-31); Agent/MCP creation commands are unaffected.
export const DIMENSION_TOOLS = [
  'dimensionAuto',
  'dimensionLinear',
  'dimensionAligned',
  'dimensionRadial',
  'dimensionAngular',
  'dimensionArcLength',
  'dimensionHorizontalBaseline',
  'dimensionVerticalBaseline',
  'dimensionHorizontalChain',
  'dimensionVerticalChain',
] as const satisfies readonly DimensionTool[];

export function isBaselineDimensionTool(
  tool: string,
): tool is BaselineDimensionTool {
  return (
    tool === 'dimensionHorizontalBaseline' ||
    tool === 'dimensionVerticalBaseline'
  );
}

export function isChainDimensionTool(tool: string): tool is ChainDimensionTool {
  return (
    tool === 'dimensionHorizontalChain' || tool === 'dimensionVerticalChain'
  );
}

const TRANSFORM_TOOLS: readonly ActiveTool[] = [
  'move',
  'copy',
  'rotate',
  'mirror',
  'scale',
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
