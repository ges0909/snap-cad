import type { TranslationKey } from '../i18n';

// Single source of truth for pointer gestures shown by the message line and the
// shortcuts dialog. Pure data and helpers: no DOM, no UI imports.

/** `copy` stands for Ctrl or Alt, which both mean "copy" throughout the app. */
export type HelpModifier = 'shift' | 'copy';
export type HelpGesture =
  'click' | 'drag' | 'dragLeft' | 'type' | 'delete' | 'enter';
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
  copy: boolean;
}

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
  return item.modifiers.map((modifier) =>
    modifier === 'shift' ? 'Shift' : 'Ctrl/Alt',
  );
}

/** Gestures that are keys and therefore shown as a key cap. */
export function isKeyGesture(gesture: HelpGesture): boolean {
  return gesture === 'delete' || gesture === 'enter';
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
  const matches = items.map(
    (item) =>
      item.modifiers.includes('shift') === held.shift &&
      item.modifiers.includes('copy') === held.copy,
  );
  if ((!held.shift && !held.copy) || !matches.some(Boolean))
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
