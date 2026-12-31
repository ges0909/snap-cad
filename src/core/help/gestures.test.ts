import { describe, expect, it } from 'vitest';
import type { TranslationKey } from '../i18n';
import {
  HELP_CONTEXTS,
  HELP_STEPS,
  allHelpItems,
  formatHint,
  globalHelpItems,
  highlightStates,
  hintFor,
  modifierKeys,
  stepHint,
  strokeZoomHelpItems,
  toolReferenceItems,
  type HelpItem,
} from './gestures';

// Every dictionary in locales/, so a new language is checked without editing tests.
const dictionaries = import.meta.glob<{ default: unknown }>(
  '../i18n/locales/*.json',
  { eager: true },
);
const LOCALES = Object.fromEntries(
  Object.entries(dictionaries).map(([path, module]) => [
    path.replace(/^.*\/(.*)\.json$/, '$1'),
    module.default,
  ]),
);
const MAX_HINT_LENGTH = 90;

function translator(dictionary: unknown) {
  return (key: TranslationKey): string => {
    let value: unknown = dictionary;
    for (const part of key.split('.'))
      value = (value as Record<string, unknown> | undefined)?.[part];
    if (typeof value !== 'string') throw new Error(`Missing text: ${key}`);
    return value;
  };
}

const none = { shift: false, ctrl: false, alt: false };

function combos(items: readonly HelpItem[]): string[] {
  return items.map(
    (item) => `${[...item.modifiers].sort().join('+')}|${item.gesture}`,
  );
}

describe('help gestures', () => {
  it('never use the same modifier and gesture twice in one context', () => {
    for (const context of HELP_CONTEXTS) {
      const seen = combos(allHelpItems(context));
      expect(new Set(seen).size, context).toBe(seen.length);
    }
    for (const step of HELP_STEPS) {
      const seen = combos(stepHint(step));
      expect(new Set(seen).size, step).toBe(seen.length);
    }
  });

  it('give every tool step one to three items', () => {
    for (const step of HELP_STEPS)
      expect(stepHint(step).length, step).toBeGreaterThan(0);
    for (const step of HELP_STEPS)
      expect(stepHint(step).length, step).toBeLessThanOrEqual(3);
  });

  it('offer at most three items and a typed-size item only when editable', () => {
    for (const context of HELP_CONTEXTS) {
      expect(hintFor(context, { editable: true }).length).toBeLessThanOrEqual(
        3,
      );
      expect(
        hintFor(context, { editable: false }).some(
          (item) => item.needsEditable,
        ),
      ).toBe(false);
    }
  });

  it('have texts in every language and stay short', () => {
    for (const [locale, dictionary] of Object.entries(LOCALES)) {
      const translate = translator(dictionary);
      for (const context of HELP_CONTEXTS) {
        translate(`help.context.${context}` as TranslationKey);
        for (const editable of [false, true]) {
          const text = formatHint(hintFor(context, { editable }), translate);
          expect(text.length, `${locale}/${context}`).toBeLessThanOrEqual(
            MAX_HINT_LENGTH,
          );
        }
      }
      for (const step of HELP_STEPS) {
        const text = formatHint(stepHint(step), translate);
        expect(text.length, `${locale}/${step}`).toBeLessThanOrEqual(
          MAX_HINT_LENGTH,
        );
      }
    }
  });

  it('highlights the item that matches the held modifiers', () => {
    const items = hintFor('grip', { editable: false });
    expect(highlightStates(items, none)).toEqual(['normal', 'normal']);
    expect(highlightStates(items, { ...none, shift: true })).toEqual([
      'dim',
      'active',
    ]);
    // Nothing matches Ctrl here, so nothing is dimmed.
    expect(highlightStates(items, { ...none, ctrl: true })).toEqual([
      'normal',
      'normal',
    ]);
  });

  it('lists double-click Select All on the Selection tool', () => {
    const entry = toolReferenceItems().find(
      ({ tool, item }) =>
        tool === 'tools.select' && item.action === 'help.action.selectAll',
    );
    expect(entry?.item.gesture).toBe('dblClick');
  });

  it('keeps tool reference ids unique for the dialog each key', () => {
    // The shortcuts dialog keys its tool-reference each block by entry.id;
    // a duplicate id crashes the whole app at runtime (each_key_duplicate).
    const ids = toolReferenceItems().map((entry) => entry.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('offers duplicating only once the tool has drawn something', () => {
    const actions = (hasLastEntity: boolean) =>
      stepHint('rectStart', { hasLastEntity }).map((item) => item.action);
    expect(actions(true)).toContain('help.action.duplicateLast');
    expect(actions(false)).not.toContain('help.action.duplicateLast');
  });

  it('keeps additional copy-last hints out of the full reference dialog', () => {
    for (const step of [
      'ellipseCenterFirst',
      'ellipseCornerFirst',
      'ellipseCenter3First',
      'ellipseCorner3First',
      'polygonInscribedFirst',
      'polygonCircumscribedFirst',
      'parallelogramFirst',
      'midPointCenter',
      'parallelFirst',
    ] as const) {
      const item = stepHint(step).find(
        (candidate) => candidate.action === 'help.action.duplicateLast',
      );
      expect(item?.contextual, step).toBe(true);
    }
  });

  it('lists spacebar pan once as a global gesture', () => {
    const items = globalHelpItems();
    expect(items).toHaveLength(1);
    expect(items[0]!.modifiers).toEqual(['space']);
    expect(items[0]!.gesture).toBe('drag');
    expect(items[0]!.action).toBe('help.action.pan');
    expect(modifierKeys(items[0]!)).toEqual(['Space']);
    for (const dictionary of Object.values(LOCALES)) {
      expect(() => formatHint(items, translator(dictionary))).not.toThrow();
    }
  });

  it('uses the ScattoCAD stroke-zoom modifier', () => {
    const items = strokeZoomHelpItems();
    expect(items).toHaveLength(1);
    expect(items[0]!.modifiers).toEqual(['shift', 'ctrl']);
    expect(items[0]!.gesture).toBe('drag');
    expect(modifierKeys(items[0]!)).toEqual(['Shift', 'Ctrl/Cmd']);
  });

  it('treats Ctrl and Alt alike for copy and relimit', () => {
    const move = stepHint('moveTarget');
    expect(highlightStates(move, { ...none, alt: true })).toEqual([
      'dim',
      'dim',
      'active',
    ]);
    const trim = stepHint('trim');
    expect(highlightStates(trim, { ...none, ctrl: true })).toEqual([
      'dim',
      'dim',
      'active',
    ]);
    expect(highlightStates(trim, { ...none, alt: true })).toEqual([
      'dim',
      'dim',
      'active',
    ]);
  });
});
