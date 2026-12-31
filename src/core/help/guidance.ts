import type { TranslationKey } from '../i18n';
import type {
  ArcMode,
  CircleMode,
  EllipseMode,
} from '../tools/DrawingToolMachine';
import {
  hintFor,
  stepHint,
  type HelpItem,
  type HelpStep,
  type HoverContext,
} from './gestures';

type BasicDrawingTool = 'line' | 'polyline' | 'rectangle';

export interface BasicDrawingGuidanceState {
  tool: BasicDrawingTool;
  pointCount: number;
  copyModifier?: boolean;
}

/** Maps the basic drawing UI state to the hint shown in the message line. */
export function basicDrawingHelpStep({
  tool,
  pointCount,
  copyModifier = false,
}: BasicDrawingGuidanceState): HelpStep {
  if (tool === 'line') return pointCount === 0 ? 'lineStart' : 'lineNext';
  if (tool === 'rectangle') return pointCount === 0 ? 'rectStart' : 'rectEnd';
  if (pointCount === 0) return 'lineStart';
  return copyModifier && pointCount >= 2 ? 'polylineTangent' : 'polylineNext';
}

export type LineVariantGuidanceTool = 'midPointLine' | 'constructionLine';

/** Maps line variants and their pick progress to the next message-line step. */
export function lineVariantHelpStep(
  tool: LineVariantGuidanceTool,
  pointCount: number,
): HelpStep {
  const first = pointCount === 0;
  if (tool === 'midPointLine') return first ? 'midPointCenter' : 'midPointEnd';
  return first ? 'lineStart' : 'lineNext';
}

/** Maps the parallel-line source pick to the next message-line step. */
export function parallelLineHelpStep(sourcePicked: boolean): HelpStep {
  return sourcePicked ? 'parallelSecond' : 'parallelFirst';
}

export interface CircleGuidanceState {
  mode: CircleMode;
  pointCount: number;
  tangentSourcePicked: boolean;
}

/** Maps the circle mode and pick progress to the next message-line step. */
export function circleHelpStep({
  mode,
  pointCount,
  tangentSourcePicked,
}: CircleGuidanceState): HelpStep {
  if (mode === 'center')
    return pointCount === 0 ? 'circleCenter' : 'circleRadius';
  if (mode === 'opposite')
    return pointCount === 0 ? 'circleOppositeFirst' : 'circleOppositeSecond';
  if (mode === 'tangent')
    return tangentSourcePicked ? 'circleTangentSecond' : 'circleTangentFirst';
  return pointCount === 0
    ? 'circleThreeFirst'
    : pointCount === 1
      ? 'circleThreeSecond'
      : 'circleThreeThird';
}

export interface ArcGuidanceState {
  mode: ArcMode;
  pointCount: number;
}

/** Maps the arc mode and pick progress to the next message-line step. */
export function arcHelpStep({ mode, pointCount }: ArcGuidanceState): HelpStep {
  if (mode === 'threePoint')
    return pointCount === 0
      ? 'arcThreeFirst'
      : pointCount === 1
        ? 'arcThreeSecond'
        : 'arcThreeThird';
  if (mode === 'tangent')
    return pointCount === 0
      ? 'arcTangentStart'
      : pointCount === 1
        ? 'arcTangentDirection'
        : 'arcTangentEnd';
  return pointCount === 0
    ? 'arcCenter'
    : pointCount === 1
      ? 'arcStart'
      : 'arcEnd';
}

export interface EllipseGuidanceState {
  mode: EllipseMode;
  pointCount: number;
}

/** Maps the ellipse mode and pick progress to the next message-line step. */
export function ellipseHelpStep({
  mode,
  pointCount,
}: EllipseGuidanceState): HelpStep {
  const first = pointCount === 0;
  if (mode === 'center2Point')
    return first ? 'ellipseCenterFirst' : 'ellipseCenterSecond';
  if (mode === 'oppositeCorner')
    return first ? 'ellipseCornerFirst' : 'ellipseCornerSecond';
  if (mode === 'center3Point')
    return first
      ? 'ellipseCenter3First'
      : pointCount === 1
        ? 'ellipseCenter3Second'
        : 'ellipseCenter3Third';
  return first
    ? 'ellipseCorner3First'
    : pointCount === 1
      ? 'ellipseCorner3Second'
      : 'ellipseCorner3Third';
}

export type PolygonGuidanceTool =
  'polygonInscribed' | 'polygonCircumscribed' | 'parallelogram';

/** Maps polygon tools and their pick progress to the next message-line step. */
export function polygonHelpStep(
  tool: PolygonGuidanceTool,
  pointCount: number,
): HelpStep {
  const first = pointCount === 0;
  if (tool === 'parallelogram')
    return first
      ? 'parallelogramFirst'
      : pointCount === 1
        ? 'parallelogramSecond'
        : 'parallelogramThird';
  if (tool === 'polygonInscribed')
    return first ? 'polygonInscribedFirst' : 'polygonInscribedSecond';
  return first ? 'polygonCircumscribedFirst' : 'polygonCircumscribedSecond';
}

/** Maps polygon vertex count and the additive modifier to the next hint. */
export function selectPolygonHelpStep(
  pointCount: number,
  additive: boolean,
): HelpStep {
  if (pointCount < 3) return 'selectPolygon';
  return additive ? 'selectPolygonAdditive' : 'selectPolygonReady';
}

/** Maps the eye-dropper source pick to the next message-line step. */
export function eyeDropperHelpStep(sourcePicked: boolean): HelpStep {
  return sourcePicked ? 'eyeDropperTarget' : 'eyeDropperSource';
}

type HomeCoreDimensionTool =
  | 'dimensionAuto'
  | 'dimensionLinear'
  | 'dimensionAligned'
  | 'dimensionRadial'
  | 'dimensionAngular'
  | 'dimensionHorizontalBaseline'
  | 'dimensionVerticalBaseline'
  | 'dimensionHorizontalChain'
  | 'dimensionVerticalChain'
  | 'dimensionArcLength';

export type GuidanceTool =
  | 'select'
  | 'selectLine'
  | 'selectPolygon'
  | 'tracer'
  | 'eyeDropper'
  | 'text'
  | 'symbol'
  | 'smartWall'
  | 'measure'
  | 'zoom'
  | HomeCoreDimensionTool
  | BasicDrawingTool
  | LineVariantGuidanceTool
  | 'parallelLine'
  | 'circle'
  | 'arc'
  | 'ellipse'
  | PolygonGuidanceTool
  | 'move'
  | 'copy'
  | 'rotate'
  | 'mirror'
  | 'scale'
  | 'stretch'
  | 'trim';

/** One tool/state/pointer/modifier row in the situational-guidance matrix. */
export interface GuidanceRow {
  tools: readonly GuidanceTool[];
  state: string;
  pointer?: string;
  modifier?: string;
  hint?: readonly HelpItem[];
  message?: TranslationKey;
  /** Intentional exception, with the reason shown by the existing UI. */
  exception?: string;
}

const step = (name: HelpStep, hasLastEntity = false): readonly HelpItem[] =>
  stepHint(name, { hasLastEntity });
const context = (name: HoverContext, editable = false): readonly HelpItem[] =>
  hintFor(name, { editable });

/**
 * Home-Core coverage matrix. Rows reference the live gesture lists, so changing
 * a hint updates both the UI and this matrix. Further tools and error
 * states remain backlog work until they have a row here or an exception.
 */
export const HOME_CORE_GUIDANCE_MATRIX: readonly GuidanceRow[] = [
  {
    tools: ['select'],
    state: 'idle',
    pointer: 'empty',
    hint: context('empty'),
  },
  {
    tools: ['select'],
    state: 'idle',
    pointer: 'object',
    hint: context('object'),
  },
  {
    tools: ['select'],
    state: 'selected',
    pointer: 'selectedObject',
    hint: context('selectedObject'),
  },
  {
    tools: ['select'],
    state: 'selected with size fields',
    pointer: 'selectedObject',
    hint: context('selectedObject', true),
  },
  {
    tools: ['select'],
    state: 'selected',
    pointer: 'grip',
    hint: context('grip'),
  },
  {
    tools: ['select'],
    state: 'idle',
    pointer: 'dimension',
    hint: context('dimension'),
  },
  {
    tools: ['select'],
    state: 'closed entity context menu',
    message: 'menu.measureArea',
  },
  {
    tools: ['select'],
    state: 'multi-entity closed loops context menu',
    message: 'menu.measureArea',
  },
  {
    tools: ['select'],
    state: 'unsupported area measurement',
    message: 'statusMessage.areaUnsupported',
  },
  {
    tools: ['select'],
    state: 'single rectangle context menu',
    message: 'menu.flooringGrid',
  },
  {
    tools: ['select'],
    state: 'flooring dialog',
    exception:
      'FlooringDialog provides labeled tile width, height, joint and alternate-row offset fields with formula/unit input plus Apply/Cancel, and explains the rectangle-only/L-shaped workaround and independent one-shot tiles.',
  },
  {
    tools: ['select'],
    state: 'unsupported flooring selection',
    message: 'flooringDialog.unsupported',
  },
  {
    tools: ['select'],
    state: 'invalid flooring values',
    message: 'flooringDialog.invalidValues',
  },
  {
    tools: ['select'],
    state: 'degenerate flooring parent',
    message: 'flooringDialog.degenerate',
  },
  {
    tools: ['select'],
    state: 'flooring grid too large',
    message: 'flooringDialog.tooManyTiles',
  },
  {
    tools: ['select'],
    state: 'flooring result',
    message: 'statusMessage.flooringDone',
  },
  {
    tools: ['select'],
    state: 'closed boundary context menu Fill',
    message: 'menu.fill',
  },
  {
    tools: ['select'],
    state: 'closed boundary context menu Hatch',
    message: 'menu.hatch',
  },
  {
    tools: ['select'],
    state: 'missing closed hatch boundaries',
    message: 'statusMessage.selectClosedBoundaries',
  },
  {
    tools: ['select'],
    state: 'hatch dialog',
    exception:
      'HatchDialog provides labeled pattern, spacing and angle fields with Apply/Cancel.',
  },
  {
    tools: ['select'],
    state: 'invalid hatch values',
    message: 'hatch.invalidValues',
  },
  {
    tools: ['select'],
    state: 'fill result',
    message: 'statusMessage.fillDone',
  },
  {
    tools: ['select'],
    state: 'hatch result',
    message: 'statusMessage.hatchDone',
  },
  {
    tools: ['selectLine'],
    state: 'drag selection line',
    hint: step('selectLine'),
  },
  {
    tools: ['selectLine'],
    state: 'additive drag selection line',
    modifier: 'Shift',
    hint: step('selectLine'),
  },
  {
    tools: ['selectPolygon'],
    state: 'fewer than three vertices',
    hint: step('selectPolygon'),
  },
  {
    tools: ['selectPolygon'],
    state: 'ready to apply',
    hint: step('selectPolygonReady'),
  },
  {
    tools: ['selectPolygon'],
    state: 'additive apply',
    modifier: 'Shift',
    hint: step('selectPolygonAdditive'),
  },
  {
    tools: ['selectPolygon'],
    state: 'degenerate polygon',
    message: 'statusMessage.selectionPolygonDegenerate',
  },
  {
    tools: ['tracer'],
    state: 'boundary edge pick',
    hint: step('tracer'),
  },
  {
    tools: ['tracer'],
    state: 'additive boundary pick',
    modifier: 'Shift',
    hint: step('tracer'),
  },
  {
    tools: ['tracer'],
    state: 'empty click',
    message: 'statusMessage.tracerPickBoundary',
  },
  {
    tools: ['tracer'],
    state: 'open network',
    message: 'statusMessage.tracerNoLoop',
  },
  {
    tools: ['tracer'],
    state: 'whole objects do not close',
    message: 'statusMessage.tracerInvalidBoundary',
  },
  {
    tools: ['tracer'],
    state: 'closed loop selected',
    message: 'statusMessage.tracerLoopSelected',
  },
  {
    tools: ['eyeDropper'],
    state: 'source pick',
    hint: step('eyeDropperSource'),
  },
  {
    tools: ['eyeDropper'],
    state: 'target pick',
    hint: step('eyeDropperTarget'),
  },
  {
    tools: ['eyeDropper'],
    state: 'unsupported target',
    message: 'statusMessage.eyeDropperUnsupported',
  },
  { tools: ['text'], state: 'placement', hint: step('textStep') },
  {
    tools: ['text'],
    state: 'edit dialog',
    exception:
      'TextDialog provides labeled text, height and rotation fields plus Apply/Cancel.',
  },
  { tools: ['symbol'], state: 'placement', hint: step('symbolStep') },
  {
    tools: ['symbol'],
    state: 'ready to place',
    message: 'statusMessage.symbolPlace',
  },
  {
    tools: ['symbol'],
    state: 'dialog',
    exception:
      'SymbolDialog provides five curated kinds plus labeled width and rotation fields with formula/unit input and Apply/Cancel.',
  },
  {
    tools: ['symbol'],
    state: 'invalid values',
    message: 'symbolDialog.invalidValues',
  },
  {
    tools: ['symbol'],
    state: 'result',
    message: 'statusMessage.symbolDone',
  },
  {
    tools: ['select'],
    state: 'text Edit Objects attempt',
    message: 'statusMessage.textEditObjectsUnsupported',
  },
  {
    tools: ['rotate', 'mirror', 'scale', 'stretch'],
    state: 'text annotation transform',
    message: 'statusMessage.textTransformUnsupported',
  },
  { tools: ['smartWall'], state: 'first point', hint: step('smartWallStart') },
  { tools: ['smartWall'], state: 'next point', hint: step('smartWallNext') },
  {
    tools: ['smartWall'],
    state: 'next point flip side',
    modifier: 'Shift',
    hint: step('smartWallNext'),
  },
  {
    tools: ['select', 'move'],
    state: 'ambiguous smart wall edit',
    message: 'statusMessage.wallEditAmbiguous',
  },
  {
    tools: ['select', 'move'],
    state: 'non-canonical smart wall edit',
    message: 'statusMessage.wallEditNonCanonical',
  },
  { tools: ['measure'], state: 'first point', hint: step('measureFirst') },
  { tools: ['measure'], state: 'end point', hint: step('measureSecond') },
  {
    tools: ['measure'],
    state: 'result',
    message: 'statusMessage.measuredDistance',
  },
  { tools: ['zoom'], state: 'active', hint: step('zoomTool') },
  {
    tools: ['zoom'],
    state: 'reverse click or drag',
    modifier: 'Ctrl/Alt',
    hint: step('zoomTool'),
  },
  { tools: ['line'], state: 'first point', hint: step('lineStart') },
  { tools: ['line'], state: 'next point', hint: step('lineNext') },
  {
    tools: ['line'],
    state: 'first point with last object',
    modifier: 'Ctrl/Alt',
    hint: step('lineStart', true),
  },
  { tools: ['polyline'], state: 'first point', hint: step('lineStart') },
  { tools: ['polyline'], state: 'chain', hint: step('polylineNext') },
  {
    tools: ['polyline'],
    state: 'chain',
    modifier: 'Ctrl/Alt',
    hint: step('polylineTangent'),
  },
  { tools: ['rectangle'], state: 'first corner', hint: step('rectStart') },
  { tools: ['rectangle'], state: 'opposite corner', hint: step('rectEnd') },
  {
    tools: ['rectangle'],
    state: 'first corner with last object',
    modifier: 'Ctrl/Alt',
    hint: step('rectStart', true),
  },
  {
    tools: ['midPointLine'],
    state: 'center',
    hint: step('midPointCenter'),
  },
  {
    tools: ['midPointLine'],
    state: 'center',
    modifier: 'Ctrl/Alt',
    hint: step('midPointCenter', true),
  },
  {
    tools: ['midPointLine'],
    state: 'end point',
    hint: step('midPointEnd'),
  },
  {
    tools: ['constructionLine'],
    state: 'first point',
    hint: step('lineStart'),
  },
  {
    tools: ['constructionLine'],
    state: 'first point',
    modifier: 'Ctrl/Alt',
    hint: step('lineStart', true),
  },
  {
    tools: ['constructionLine'],
    state: 'next point',
    hint: step('lineNext'),
  },
  {
    tools: ['parallelLine'],
    state: 'source line',
    hint: step('parallelFirst'),
  },
  {
    tools: ['parallelLine'],
    state: 'source line',
    modifier: 'Ctrl/Alt',
    hint: step('parallelFirst', true),
  },
  {
    tools: ['parallelLine'],
    state: 'parallel position',
    hint: step('parallelSecond'),
  },
  {
    tools: ['circle'],
    state: 'center mode first point',
    hint: step('circleCenter'),
  },
  {
    tools: ['circle'],
    state: 'center mode radius',
    hint: step('circleRadius'),
  },
  {
    tools: ['circle'],
    state: 'opposite mode first point',
    hint: step('circleOppositeFirst'),
  },
  {
    tools: ['circle'],
    state: 'opposite mode second point',
    hint: step('circleOppositeSecond'),
  },
  {
    tools: ['circle'],
    state: 'three-point mode first point',
    hint: step('circleThreeFirst'),
  },
  {
    tools: ['circle'],
    state: 'three-point mode second point',
    hint: step('circleThreeSecond'),
  },
  {
    tools: ['circle'],
    state: 'three-point mode third point',
    hint: step('circleThreeThird'),
  },
  {
    tools: ['circle'],
    state: 'tangent mode first object',
    hint: step('circleTangentFirst'),
  },
  {
    tools: ['circle'],
    state: 'tangent mode second object',
    hint: step('circleTangentSecond'),
  },
  {
    tools: ['circle'],
    state: 'center mode first point with last object',
    modifier: 'Ctrl/Alt',
    hint: step('circleCenter', true),
  },
  { tools: ['arc'], state: 'center mode center', hint: step('arcCenter') },
  { tools: ['arc'], state: 'center mode start', hint: step('arcStart') },
  { tools: ['arc'], state: 'center mode end', hint: step('arcEnd') },
  {
    tools: ['arc'],
    state: 'three-point mode first point',
    hint: step('arcThreeFirst'),
  },
  {
    tools: ['arc'],
    state: 'three-point mode second point',
    hint: step('arcThreeSecond'),
  },
  {
    tools: ['arc'],
    state: 'three-point mode third point',
    hint: step('arcThreeThird'),
  },
  {
    tools: ['arc'],
    state: 'tangent mode start',
    hint: step('arcTangentStart'),
  },
  {
    tools: ['arc'],
    state: 'tangent mode direction',
    hint: step('arcTangentDirection'),
  },
  {
    tools: ['arc'],
    state: 'tangent mode end',
    hint: step('arcTangentEnd'),
  },
  {
    tools: ['arc'],
    state: 'center mode center with last object',
    modifier: 'Ctrl/Alt',
    hint: step('arcCenter', true),
  },
  {
    tools: ['ellipse'],
    state: 'center mode first point',
    hint: step('ellipseCenterFirst'),
  },
  {
    tools: ['ellipse'],
    state: 'center mode first point',
    modifier: 'Ctrl/Alt',
    hint: step('ellipseCenterFirst', true),
  },
  {
    tools: ['ellipse'],
    state: 'center mode corner',
    hint: step('ellipseCenterSecond'),
  },
  {
    tools: ['ellipse'],
    state: 'opposite-corner mode first point',
    hint: step('ellipseCornerFirst'),
  },
  {
    tools: ['ellipse'],
    state: 'opposite-corner mode first point',
    modifier: 'Ctrl/Alt',
    hint: step('ellipseCornerFirst', true),
  },
  {
    tools: ['ellipse'],
    state: 'opposite-corner mode second point',
    hint: step('ellipseCornerSecond'),
  },
  {
    tools: ['ellipse'],
    state: 'center three-point mode center',
    hint: step('ellipseCenter3First'),
  },
  {
    tools: ['ellipse'],
    state: 'center three-point mode center',
    modifier: 'Ctrl/Alt',
    hint: step('ellipseCenter3First', true),
  },
  {
    tools: ['ellipse'],
    state: 'center three-point mode side midpoint',
    hint: step('ellipseCenter3Second'),
  },
  {
    tools: ['ellipse'],
    state: 'center three-point mode corner',
    hint: step('ellipseCenter3Third'),
  },
  {
    tools: ['ellipse'],
    state: 'corner three-point mode first corner',
    hint: step('ellipseCorner3First'),
  },
  {
    tools: ['ellipse'],
    state: 'corner three-point mode first corner',
    modifier: 'Ctrl/Alt',
    hint: step('ellipseCorner3First', true),
  },
  {
    tools: ['ellipse'],
    state: 'corner three-point mode second corner',
    hint: step('ellipseCorner3Second'),
  },
  {
    tools: ['ellipse'],
    state: 'corner three-point mode third corner',
    hint: step('ellipseCorner3Third'),
  },
  {
    tools: ['polygonInscribed'],
    state: 'center',
    hint: step('polygonInscribedFirst'),
  },
  {
    tools: ['polygonInscribed'],
    state: 'center',
    modifier: 'Ctrl/Alt',
    hint: step('polygonInscribedFirst', true),
  },
  {
    tools: ['polygonInscribed'],
    state: 'circumference point',
    hint: step('polygonInscribedSecond'),
  },
  {
    tools: ['polygonCircumscribed'],
    state: 'center',
    hint: step('polygonCircumscribedFirst'),
  },
  {
    tools: ['polygonCircumscribed'],
    state: 'center',
    modifier: 'Ctrl/Alt',
    hint: step('polygonCircumscribedFirst', true),
  },
  {
    tools: ['polygonCircumscribed'],
    state: 'side midpoint',
    hint: step('polygonCircumscribedSecond'),
  },
  {
    tools: ['parallelogram'],
    state: 'first corner',
    hint: step('parallelogramFirst'),
  },
  {
    tools: ['parallelogram'],
    state: 'first corner',
    modifier: 'Ctrl/Alt',
    hint: step('parallelogramFirst', true),
  },
  {
    tools: ['parallelogram'],
    state: 'second corner',
    hint: step('parallelogramSecond'),
  },
  {
    tools: ['parallelogram'],
    state: 'third corner',
    hint: step('parallelogramThird'),
  },
  { tools: ['move'], state: 'base point', hint: step('moveBase') },
  {
    tools: ['move'],
    state: 'base point selection',
    modifier: 'Shift',
    hint: step('moveBase'),
  },
  { tools: ['move'], state: 'target point', hint: step('moveTarget') },
  {
    tools: ['move'],
    state: 'target point copy',
    modifier: 'Ctrl/Alt',
    hint: step('moveTarget'),
  },
  {
    tools: ['move'],
    state: 'points-only typed delta',
    hint: step('movePointDelta'),
  },
  {
    tools: ['move'],
    state: 'points-only target point',
    hint: step('movePointTarget'),
  },
  { tools: ['copy'], state: 'base point', hint: step('copyBase') },
  { tools: ['copy'], state: 'target point', hint: step('copyTarget') },
  { tools: ['rotate'], state: 'base point', hint: step('rotateBase') },
  {
    tools: ['rotate'],
    state: 'base point selection',
    modifier: 'Shift',
    hint: step('rotateBase'),
  },
  { tools: ['rotate'], state: 'direction or angle', hint: step('rotateAngle') },
  {
    tools: ['rotate'],
    state: 'direction or angle copy',
    modifier: 'Ctrl/Alt',
    hint: step('rotateAngle'),
  },
  { tools: ['mirror'], state: 'first axis point', hint: step('mirrorFirst') },
  {
    tools: ['mirror'],
    state: 'first axis point selection',
    modifier: 'Shift',
    hint: step('mirrorFirst'),
  },
  {
    tools: ['mirror'],
    state: 'second axis point',
    hint: step('mirrorSecond'),
  },
  {
    tools: ['mirror'],
    state: 'second axis point copy',
    modifier: 'Ctrl/Alt',
    hint: step('mirrorSecond'),
  },
  { tools: ['scale'], state: 'anchor point', hint: step('scaleBase') },
  {
    tools: ['scale'],
    state: 'anchor point selection',
    modifier: 'Shift',
    hint: step('scaleBase'),
  },
  {
    tools: ['scale'],
    state: 'factor or starting reference',
    hint: step('scaleFactor'),
  },
  {
    tools: ['scale'],
    state: 'typed factor copy',
    modifier: 'Ctrl/Alt',
    hint: step('scaleFactor'),
  },
  {
    tools: ['scale'],
    state: 'ending reference',
    hint: step('scaleRefEnd'),
  },
  {
    tools: ['scale'],
    state: 'ending reference copy',
    modifier: 'Ctrl/Alt',
    hint: step('scaleRefEnd'),
  },
  { tools: ['stretch'], state: 'fixed point', hint: step('stretchBase') },
  {
    tools: ['stretch'],
    state: 'fixed point selection',
    modifier: 'Shift',
    hint: step('stretchBase'),
  },
  {
    tools: ['stretch'],
    state: 'factor and angle',
    hint: step('stretchValues'),
  },
  {
    tools: ['stretch'],
    state: 'typed factor and angle copy',
    modifier: 'Ctrl/Alt',
    hint: step('stretchValues'),
  },
  {
    tools: ['stretch'],
    state: 'ending reference',
    hint: step('stretchRefEnd'),
  },
  {
    tools: ['stretch'],
    state: 'ending reference copy',
    modifier: 'Ctrl/Alt',
    hint: step('stretchRefEnd'),
  },
  { tools: ['trim'], state: 'trim mode', hint: step('trim') },
  {
    tools: ['trim'],
    state: 'trim mode relimit modifier',
    modifier: 'Ctrl/Alt',
    hint: step('trim'),
  },
  {
    tools: ['trim'],
    state: 'trim mode boundary selection',
    modifier: 'Shift',
    hint: step('trim'),
  },
  { tools: ['trim'], state: 'relimit mode', hint: step('relimit') },
  {
    tools: ['trim'],
    state: 'relimit mode trim modifier',
    modifier: 'Ctrl/Alt',
    hint: step('relimit'),
  },
  {
    tools: ['trim'],
    state: 'relimit mode boundary selection',
    modifier: 'Shift',
    hint: step('relimit'),
  },
  {
    tools: ['trim'],
    state: 'unsupported target',
    message: 'statusMessage.trimUnsupported',
  },
  {
    tools: ['trim'],
    state: 'no cutting intersection',
    message: 'statusMessage.trimNoIntersection',
  },
  {
    tools: ['trim'],
    state: 'smart wall target',
    message: 'statusMessage.trimSmartWall',
  },
  {
    tools: ['trim'],
    state: 'hatch boundary target',
    message: 'statusMessage.trimHatchBoundary',
  },
  {
    tools: ['dimensionAuto'],
    state: 'first object',
    hint: step('dimAutoFirst'),
  },
  {
    tools: ['dimensionAuto'],
    state: 'second line',
    hint: step('dimAutoSecond'),
  },
  {
    tools: ['dimensionAuto'],
    state: 'linear or aligned placement',
    hint: step('dimPlace'),
  },
  {
    tools: ['dimensionAuto'],
    state: 'radial placement',
    hint: step('dimRadialPlace'),
  },
  {
    tools: ['dimensionAuto'],
    state: 'angular placement',
    hint: step('dimAngularPlace'),
  },
  {
    tools: ['dimensionLinear', 'dimensionAligned'],
    state: 'first point',
    hint: step('dimFirst'),
  },
  {
    tools: ['dimensionLinear', 'dimensionAligned'],
    state: 'second point',
    hint: step('dimSecond'),
  },
  {
    tools: ['dimensionLinear', 'dimensionAligned'],
    state: 'placement',
    hint: step('dimPlace'),
  },
  {
    tools: ['dimensionRadial'],
    state: 'target pick',
    hint: step('dimRadial'),
  },
  {
    tools: ['dimensionRadial'],
    state: 'leader placement',
    hint: step('dimRadialPlace'),
  },
  {
    tools: ['dimensionAngular'],
    state: 'first line',
    hint: step('dimAngularFirst'),
  },
  {
    tools: ['dimensionAngular'],
    state: 'second line',
    hint: step('dimAngularSecond'),
  },
  {
    tools: ['dimensionAngular'],
    state: 'placement',
    hint: step('dimAngularPlace'),
  },
  {
    tools: ['dimensionHorizontalBaseline'],
    state: 'base point',
    hint: step('dimHorizontalBaselineBase'),
  },
  {
    tools: ['dimensionHorizontalBaseline'],
    state: 'next target',
    hint: step('dimHorizontalBaselineNext'),
  },
  {
    tools: ['dimensionHorizontalBaseline'],
    state: 'repeated X position',
    message: 'statusMessage.horizontalBaselineZeroLength',
  },
  {
    tools: ['dimensionVerticalBaseline'],
    state: 'base point',
    hint: step('dimVerticalBaselineBase'),
  },
  {
    tools: ['dimensionVerticalBaseline'],
    state: 'next target',
    hint: step('dimVerticalBaselineNext'),
  },
  {
    tools: ['dimensionVerticalBaseline'],
    state: 'repeated Y position',
    message: 'statusMessage.verticalBaselineZeroLength',
  },
  {
    tools: ['dimensionHorizontalChain'],
    state: 'first point',
    hint: step('dimHorizontalChainBase'),
  },
  {
    tools: ['dimensionHorizontalChain'],
    state: 'next target',
    hint: step('dimHorizontalChainNext'),
  },
  {
    tools: ['dimensionHorizontalChain'],
    state: 'repeated X position',
    message: 'statusMessage.horizontalChainZeroLength',
  },
  {
    tools: ['dimensionVerticalChain'],
    state: 'first point',
    hint: step('dimVerticalChainBase'),
  },
  {
    tools: ['dimensionVerticalChain'],
    state: 'next target',
    hint: step('dimVerticalChainNext'),
  },
  {
    tools: ['dimensionVerticalChain'],
    state: 'repeated Y position',
    message: 'statusMessage.verticalChainZeroLength',
  },
  {
    tools: ['dimensionArcLength'],
    state: 'first arc point',
    hint: step('dimArcLength'),
  },
  {
    tools: ['dimensionArcLength'],
    state: 'start point picked',
    hint: step('dimArcLengthMid'),
  },
  {
    tools: ['dimensionArcLength'],
    state: 'mid point picked',
    hint: step('dimArcLengthEnd'),
  },
  {
    tools: ['dimensionArcLength'],
    state: 'end point picked',
    hint: step('dimArcLengthPlace'),
  },
  {
    tools: ['dimensionArcLength'],
    state: 'off-arc end pick',
    message: 'statusMessage.arcLengthPickOnArc',
  },
  {
    tools: ['dimensionArcLength'],
    state: 'degenerate arc picks',
    message: 'statusMessage.arcLengthInvalidPick',
  },
  {
    tools: ['circle'],
    state: 'tangent object pick missed',
    message: 'statusMessage.pickTangentObject',
  },
  {
    tools: ['circle'],
    state: 'tangent circle has no solution',
    message: 'statusMessage.noTangentCircle',
  },
  {
    tools: ['polyline'],
    state: 'degenerate tangent arc pick',
    message: 'statusMessage.degenerateTangentArc',
  },
  {
    tools: ['move'],
    state: 'unsupported point selection',
    message: 'statusMessage.pointsUnsupported',
  },
  {
    tools: ['scale', 'stretch'],
    state: 'invalid factor or reference',
    message: 'operations.invalid',
  },
  {
    tools: [
      'select',
      'line',
      'polyline',
      'rectangle',
      'circle',
      'arc',
      'smartWall',
      'move',
      'copy',
      'rotate',
      'scale',
      'stretch',
    ],
    state: 'invalid numeric input',
    message: 'statusMessage.invalidInput',
  },
  {
    tools: [
      'dimensionAuto',
      'dimensionLinear',
      'dimensionAligned',
      'dimensionRadial',
      'dimensionAngular',
      'dimensionArcLength',
    ],
    state: 'invalid distance input',
    message: 'statusMessage.invalidInput',
  },
  {
    tools: [
      'select',
      'eyeDropper',
      'move',
      'rotate',
      'mirror',
      'scale',
      'stretch',
      'trim',
    ],
    state: 'locked edit attempt',
    message: 'statusMessage.entityLocked',
  },
  {
    tools: [
      'select',
      'selectLine',
      'selectPolygon',
      'line',
      'polyline',
      'rectangle',
      'circle',
      'arc',
      'move',
      'copy',
      'rotate',
      'mirror',
      'scale',
      'stretch',
      'trim',
    ],
    state: 'recovery offer',
    exception:
      'RecoveryDialog intentionally provides modal Restore/Discard guidance instead of a canvas hint.',
  },
];
