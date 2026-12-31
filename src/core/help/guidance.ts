import type { TranslationKey } from '../i18n';
import {
  hintFor,
  stepHint,
  type HelpItem,
  type HelpStep,
  type HoverContext,
} from './gestures';

export type BasicDrawingTool = 'line' | 'polyline' | 'rectangle';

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

export type GuidanceTool = 'select' | BasicDrawingTool | 'stretch';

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
 * Initial Home-Core coverage slice. Rows reference the live gesture lists, so
 * changing a hint updates both the UI and this matrix. Further tools and error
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
    state: 'unsupported area measurement',
    message: 'statusMessage.areaUnsupported',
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
    state: 'ending reference',
    hint: step('stretchRefEnd'),
  },
  {
    tools: ['select', 'line', 'polyline', 'rectangle', 'stretch'],
    state: 'invalid numeric input',
    message: 'statusMessage.invalidInput',
  },
  {
    tools: ['select', 'stretch'],
    state: 'locked edit attempt',
    message: 'statusMessage.entityLocked',
  },
  {
    tools: ['select', 'line', 'polyline', 'rectangle', 'stretch'],
    state: 'recovery offer',
    exception:
      'RecoveryDialog intentionally provides modal Restore/Discard guidance instead of a canvas hint.',
  },
];
