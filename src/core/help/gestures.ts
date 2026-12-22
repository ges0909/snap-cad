import type { TranslationKey } from '../i18n';

// Single source of truth for pointer gestures shown by the message line and the
// shortcuts dialog. Pure data and helpers: no DOM, no UI imports.

/**
 * `copy` stands for Ctrl or Alt, which both mean "copy" throughout the app.
 * `ctrl` is for the few places where only Ctrl has a meaning (trim: relimit).
 */
export type HelpModifier = 'shift' | 'copy' | 'ctrl';
export type HelpGesture =
  | 'click'
  | 'dblClick'
  | 'drag'
  | 'dragLeft'
  | 'type'
  | 'delete'
  | 'enter'
  | 'tab';
/** What is under the pointer in the select tool. */
export type HoverContext =
  'empty' | 'object' | 'selectedObject' | 'grip' | 'dimension';

export interface HelpItem {
  modifiers: readonly HelpModifier[];
  gesture: HelpGesture;
  action: TranslationKey;
  /** Only offered while a single object with typeable size fields is selected. */
  needsEditable?: true;
}

export interface HeldModifiers {
  shift: boolean;
  ctrl: boolean;
  alt: boolean;
}

/** Next step of a drawing, dimension, edit or transform tool. */
export type HelpStep =
  | 'lineStart'
  | 'lineNext'
  | 'polylineNext'
  | 'rectStart'
  | 'rectEnd'
  | 'circleCenter'
  | 'circleRadius'
  | 'arcCenter'
  | 'arcStart'
  | 'arcEnd'
  | 'trim'
  | 'relimit'
  | 'moveBase'
  | 'moveTarget'
  | 'copyBase'
  | 'copyTarget'
  | 'rotateBase'
  | 'rotateAngle'
  | 'mirrorFirst'
  | 'mirrorSecond'
  | 'scaleBase'
  | 'scaleFactor'
  | 'dimAutoFirst'
  | 'dimAutoSecond'
  | 'dimFirst'
  | 'dimSecond'
  | 'dimPlace'
  | 'dimRadial'
  | 'dimRadialPlace'
  | 'dimAngularFirst'
  | 'dimAngularSecond'
  | 'dimAngularPlace';

export const HELP_CONTEXTS: readonly HoverContext[] = [
  'empty',
  'object',
  'selectedObject',
  'grip',
  'dimension',
];

const ITEMS: Record<HoverContext, readonly HelpItem[]> = {
  empty: [
    { modifiers: [], gesture: 'drag', action: 'help.action.box' },
    { modifiers: [], gesture: 'dragLeft', action: 'help.action.crossing' },
    { modifiers: [], gesture: 'click', action: 'help.action.deselect' },
  ],
  object: [
    { modifiers: [], gesture: 'click', action: 'help.action.select' },
    {
      modifiers: ['shift'],
      gesture: 'click',
      action: 'help.action.addToSelection',
    },
  ],
  selectedObject: [
    { modifiers: [], gesture: 'drag', action: 'help.action.move' },
    { modifiers: ['copy'], gesture: 'drag', action: 'help.action.copy' },
    {
      modifiers: [],
      gesture: 'type',
      action: 'help.action.enterSize',
      needsEditable: true,
    },
  ],
  grip: [
    { modifiers: [], gesture: 'drag', action: 'help.action.reshape' },
    { modifiers: ['shift'], gesture: 'drag', action: 'help.action.moveWhole' },
    {
      modifiers: [],
      gesture: 'type',
      action: 'help.action.enterSize',
      needsEditable: true,
    },
  ],
  dimension: [
    { modifiers: [], gesture: 'click', action: 'help.action.select' },
    {
      modifiers: ['shift'],
      gesture: 'click',
      action: 'help.action.addToSelection',
    },
    { modifiers: [], gesture: 'delete', action: 'help.action.remove' },
  ],
};

const click = (action: TranslationKey): HelpItem => ({
  modifiers: [],
  gesture: 'click',
  action,
});
const type = (action: TranslationKey): HelpItem => ({
  modifiers: [],
  gesture: 'type',
  action,
});
const copyClick = (action: TranslationKey = 'help.action.copy'): HelpItem => ({
  modifiers: ['copy'],
  gesture: 'click',
  action,
});

const STEP_ITEMS: Record<HelpStep, readonly HelpItem[]> = {
  lineStart: [click('help.action.setStart'), type('help.action.enterXY')],
  lineNext: [
    click('help.action.setNext'),
    type('help.action.enterLengthAngle'),
  ],
  polylineNext: [
    click('help.action.setNext'),
    type('help.action.enterLengthAngle'),
    { modifiers: [], gesture: 'dblClick', action: 'help.action.finishChain' },
  ],
  rectStart: [click('help.action.firstCorner'), type('help.action.enterXY')],
  rectEnd: [
    click('help.action.oppositeCorner'),
    type('help.action.enterWidthHeight'),
  ],
  circleCenter: [click('help.action.centerPoint'), type('help.action.enterXY')],
  circleRadius: [
    click('help.action.radiusPoint'),
    type('help.action.enterRadiusDiameter'),
  ],
  arcCenter: [click('help.action.centerPoint'), type('help.action.enterXY')],
  arcStart: [click('help.action.setStart'), type('help.action.enterXY')],
  arcEnd: [click('help.action.endPoint'), type('help.action.enterRadiusAngle')],
  trim: [
    click('help.action.removeInterval'),
    {
      modifiers: ['ctrl'],
      gesture: 'click',
      action: 'help.action.keepInterval',
    },
  ],
  relimit: [
    click('help.action.keepInterval'),
    {
      modifiers: ['ctrl'],
      gesture: 'click',
      action: 'help.action.removeInterval',
    },
  ],
  moveBase: [
    click('help.action.setBase'),
    {
      modifiers: ['shift'],
      gesture: 'click',
      action: 'help.action.selectObjects',
    },
  ],
  moveTarget: [
    click('help.action.setDestination'),
    type('help.action.enterXY'),
    copyClick(),
  ],
  copyBase: [click('help.action.setBase')],
  copyTarget: [click('help.action.placeCopy'), type('help.action.enterXY')],
  rotateBase: [click('help.action.setBase')],
  rotateAngle: [
    click('help.action.setDirection'),
    type('help.action.enterAngle'),
    copyClick(),
  ],
  mirrorFirst: [click('help.action.setAxisStart')],
  mirrorSecond: [click('help.action.setAxisEnd'), copyClick()],
  scaleBase: [click('help.action.setAnchor')],
  scaleFactor: [
    type('help.action.enterFactor'),
    { modifiers: ['copy'], gesture: 'enter', action: 'help.action.copy' },
  ],
  dimAutoFirst: [click('help.action.pickObject')],
  dimAutoSecond: [click('help.action.pickSecondLine')],
  dimFirst: [click('help.action.firstPoint')],
  dimSecond: [click('help.action.secondPoint')],
  dimPlace: [
    click('help.action.placeDimension'),
    type('help.action.enterDistance'),
  ],
  dimRadial: [
    click('help.action.pickCircle'),
    { modifiers: [], gesture: 'tab', action: 'shortcuts.radialMode' },
  ],
  dimRadialPlace: [
    click('help.action.placeLeader'),
    { modifiers: [], gesture: 'tab', action: 'shortcuts.radialMode' },
  ],
  dimAngularFirst: [click('help.action.pickFirstLine')],
  dimAngularSecond: [click('help.action.pickSecondLine')],
  dimAngularPlace: [click('help.action.placeArc')],
};

export const HELP_STEPS = Object.keys(STEP_ITEMS) as HelpStep[];

/** Items for the message line while a tool waits for its next step. */
export function stepHint(step: HelpStep): readonly HelpItem[] {
  return STEP_ITEMS[step];
}

/** Items for the message line (at most three) in the given pointer context. */
export function hintFor(
  context: HoverContext,
  options: { editable: boolean },
): HelpItem[] {
  return ITEMS[context].filter(
    (item) => !item.needsEditable || options.editable,
  );
}

/** Every item of a context, for the reference dialog. */
export function allHelpItems(context: HoverContext): readonly HelpItem[] {
  return ITEMS[context];
}

/** Key labels of the modifiers, in the same English spelling as the shortcuts dialog. */
export function modifierKeys(item: HelpItem): string[] {
  const labels = { shift: 'Shift', copy: 'Ctrl/Alt', ctrl: 'Ctrl' } as const;
  return item.modifiers.map((modifier) => labels[modifier]);
}

/** Gestures that are keys and therefore shown as a key cap. */
export function isKeyGesture(gesture: HelpGesture): boolean {
  return gesture === 'delete' || gesture === 'enter' || gesture === 'tab';
}

/**
 * Highlight state per item: the items matching exactly the held modifiers are
 * `active`, the others `dim`. Without held modifiers, or when nothing matches,
 * everything stays `normal`.
 */
export function highlightStates(
  items: readonly HelpItem[],
  held: HeldModifiers,
): Array<'active' | 'dim' | 'normal'> {
  const copy = held.ctrl || held.alt;
  const matches = items.map((item) => {
    const copyMatches = item.modifiers.includes('ctrl')
      ? held.ctrl
      : item.modifiers.includes('copy') === copy;
    return item.modifiers.includes('shift') === held.shift && copyMatches;
  });
  if ((!held.shift && !copy) || !matches.some(Boolean))
    return items.map(() => 'normal');
  return matches.map((match) => (match ? 'active' : 'dim'));
}

/** Plain text of a hint, for tests and assistive text. */
export function formatHint(
  items: readonly HelpItem[],
  translate: (key: TranslationKey) => string,
): string {
  return items
    .map((item) => {
      const gesture = translate(
        `help.gesture.${item.gesture}` as TranslationKey,
      );
      const keys = [...modifierKeys(item), gesture].join('+');
      return `${keys}: ${translate(item.action)}`;
    })
    .join(' · ');
}
