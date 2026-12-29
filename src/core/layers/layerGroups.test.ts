import { describe, expect, it } from 'vitest';
import type { LayerData, LayerGroupData } from '../storage/DocumentSchema';
import {
  applyLayerGroup,
  createLayerGroup,
  effectiveGroupVisibility,
  layerGroupMatches,
  MAX_LAYER_GROUPS,
} from './layerGroups';

function layer(id: string, visible = true, locked = false): LayerData {
  return {
    id,
    name: id,
    color: '#ffffff',
    lineWidth: 1,
    lineStyle: 'solid',
    visible,
    locked,
  };
}

function group(partial: Partial<LayerGroupData> = {}): LayerGroupData {
  return {
    id: 'g1',
    name: 'Group 1',
    visible: {},
    workLayerId: 'a',
    ...partial,
  };
}

describe('createLayerGroup', () => {
  it('captures current visibility and the work layer', () => {
    const created = createLayerGroup(
      [layer('a'), layer('b', false)],
      'b',
      [],
      'Group',
      'g1',
    );
    expect(created).toEqual({
      id: 'g1',
      name: 'Group 1',
      visible: { a: true, b: false },
      workLayerId: 'b',
    });
  });

  it('uses the smallest unused default name suffix', () => {
    const groups = [
      group({ id: 'g1', name: 'Group 1' }),
      group({ id: 'g2', name: 'Group 3' }),
      group({ id: 'g3', name: 'Plumbing' }),
    ];
    expect(
      createLayerGroup([layer('a')], 'a', groups, 'Group', 'g4')?.name,
    ).toBe('Group 2');
  });

  it('returns null at the 255-group cap', () => {
    const groups = Array.from({ length: MAX_LAYER_GROUPS }, (_, index) =>
      group({ id: `g${index}`, name: `Group ${index + 1}` }),
    );
    expect(
      createLayerGroup([layer('a')], 'a', groups, 'Group', 'g256'),
    ).toBeNull();
  });
});

describe('effectiveGroupVisibility', () => {
  it('hides layers missing from the map', () => {
    const g = group({ visible: { a: true } });
    expect(effectiveGroupVisibility(g, 'a')).toBe(true);
    expect(effectiveGroupVisibility(g, 'new-layer')).toBe(false);
  });
});

describe('applyLayerGroup', () => {
  it('sets visibility from the map and hides unmapped layers', () => {
    const result = applyLayerGroup(
      group({ visible: { a: false, b: true }, workLayerId: 'b' }),
      [layer('a'), layer('b', false), layer('c')],
      'a',
    );
    expect(result.layers.map((l) => l.visible)).toEqual([false, true, false]);
    expect(result.activeLayerId).toBe('b');
  });

  it('keeps the current active layer when the work layer was deleted', () => {
    const result = applyLayerGroup(
      group({ visible: { a: true }, workLayerId: 'gone' }),
      [layer('a', false)],
      'a',
    );
    expect(result.activeLayerId).toBe('a');
    expect(result.layers[0]!.visible).toBe(true);
  });

  it('moves the active layer off a hidden or locked work layer', () => {
    const hidden = applyLayerGroup(
      group({ visible: { a: false, b: true }, workLayerId: 'a' }),
      [layer('a'), layer('b', false)],
      'a',
    );
    expect(hidden.activeLayerId).toBe('b');
    const locked = applyLayerGroup(
      group({ visible: { a: true, b: true }, workLayerId: 'a' }),
      [layer('a', true, true), layer('b', false)],
      'a',
    );
    expect(locked.activeLayerId).toBe('b');
  });

  it('keeps the active layer when no visible unlocked layer exists', () => {
    const result = applyLayerGroup(
      group({ visible: { a: false }, workLayerId: 'a' }),
      [layer('a')],
      'a',
    );
    expect(result.activeLayerId).toBe('a');
  });

  it('does not mutate the input layers', () => {
    const layers = [layer('a'), layer('b', false)];
    applyLayerGroup(group({ visible: { a: false, b: true } }), layers, 'a');
    expect(layers.map((l) => l.visible)).toEqual([true, false]);
  });
});

describe('layerGroupMatches', () => {
  const layers = [layer('a'), layer('b', false)];

  it('is true when visibility and work layer match', () => {
    expect(
      layerGroupMatches(
        group({ visible: { a: true, b: false }, workLayerId: 'a' }),
        layers,
        'a',
      ),
    ).toBe(true);
  });

  it('is false when any visibility differs', () => {
    expect(
      layerGroupMatches(
        group({ visible: { a: true, b: true }, workLayerId: 'a' }),
        layers,
        'a',
      ),
    ).toBe(false);
  });

  it('is false when applying would switch the work layer', () => {
    expect(
      layerGroupMatches(
        group({ visible: { a: true, b: true }, workLayerId: 'b' }),
        [layer('a'), layer('b')],
        'a',
      ),
    ).toBe(false);
  });

  it('is true when the recorded work layer is hidden in the group', () => {
    // The active-layer fixup keeps the current active layer, so applying
    // this group would change nothing and the model already matches.
    expect(
      layerGroupMatches(
        group({ visible: { a: true, b: false }, workLayerId: 'b' }),
        layers,
        'a',
      ),
    ).toBe(true);
  });

  it('ignores the work layer condition when it no longer exists', () => {
    expect(
      layerGroupMatches(
        group({ visible: { a: true, b: false }, workLayerId: 'gone' }),
        layers,
        'a',
      ),
    ).toBe(true);
  });

  it('is false when applying would move the active layer (hidden work layer)', () => {
    // Group records work layer a as hidden; applying moves the active layer
    // to the first visible unlocked layer, so the model can never match.
    expect(
      layerGroupMatches(
        group({ visible: { a: false, b: true }, workLayerId: 'a' }),
        [layer('a'), layer('b')],
        'b',
      ),
    ).toBe(false);
  });
});
