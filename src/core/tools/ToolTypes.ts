import type { DrawingTool } from './DrawingToolMachine';

export type BaselineDimensionTool =
  | 'dimensionHorizontalBaseline'
  | 'dimensionVerticalBaseline'
  | 'dimensionObliqueBaseline'
  | 'dimensionPerpendicularBaseline';
export type ChainDimensionTool =
  | 'dimensionHorizontalChain'
  | 'dimensionVerticalChain'
  | 'dimensionObliqueChain'
  | 'dimensionPerpendicularChain';
export type DimensionTool =
  | 'dimensionAuto'
  | 'dimensionLinear'
  | BaselineDimensionTool
  | ChainDimensionTool
  | 'dimensionAligned'
  | 'dimensionRadial'
  | 'dimensionAngular'
  | 'dimensionArcLength'
  | 'dimensionCenterLine'
  | 'dimensionBalloon';
export type ActiveTool =
  | 'select'
  | 'selectLine'
  | 'selectPolygon'
  | 'tracer'
  | 'eyeDropper'
  | 'measure'
  | 'zoom'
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
  'dimensionVerticalBaseline',
  'dimensionHorizontalChain',
  'dimensionVerticalChain',
  'dimensionObliqueBaseline',
  'dimensionObliqueChain',
  'dimensionPerpendicularBaseline',
  'dimensionPerpendicularChain',
  'dimensionCenterLine',
  'dimensionBalloon',
] as const satisfies readonly DimensionTool[];

export function isBaselineDimensionTool(
  tool: string,
): tool is BaselineDimensionTool {
  return (
    tool === 'dimensionHorizontalBaseline' ||
    tool === 'dimensionVerticalBaseline' ||
    tool === 'dimensionObliqueBaseline' ||
    tool === 'dimensionPerpendicularBaseline'
  );
}

export function isChainDimensionTool(tool: string): tool is ChainDimensionTool {
  return (
    tool === 'dimensionHorizontalChain' ||
    tool === 'dimensionVerticalChain' ||
    tool === 'dimensionObliqueChain' ||
    tool === 'dimensionPerpendicularChain'
  );
}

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
