import { describe, expect, it } from 'vitest';
import type { GeometryEntityData, LayerData } from '../storage/DocumentSchema';
import { copyEntityProperties } from './eyeDropper';

const layers: LayerData[] = [
  {
    id: 'source-layer',
    name: 'Source',
    color: '#ff0000',
    lineWidth: 2.5,
    lineStyle: 'dashed',
    visible: true,
    locked: false,
  },
  {
    id: 'target-layer',
    name: 'Target',
    color: '#0000ff',
    lineWidth: 1,
    lineStyle: 'solid',
    visible: true,
    locked: false,
  },
];

function line(
  id: string,
  layerId = 'target-layer',
  extra: Partial<GeometryEntityData> = {},
): GeometryEntityData {
  return {
    id,
    type: 'line',
    layerId,
    start: { x: 0, y: 0 },
    end: { x: 10, y: 0 },
    ...extra,
  } as GeometryEntityData;
}

describe('copyEntityProperties', () => {
  it('copies resolved layer styles to multiple targets only', () => {
    const source = line('source', 'source-layer', { groupId: 'source-group' });
    const first = line('first', 'target-layer', { groupId: 'target-group' });
    const second = line('second');
    const unrelated = line('unrelated');
    const result = copyEntityProperties(
      [source, first, second, unrelated],
      layers,
      'source',
      ['first', 'second'],
    );

    expect(result).not.toBeNull();
    expect(result?.[0]).toBe(source);
    expect(result?.[1]).toMatchObject({
      layerId: 'source-layer',
      color: '#ff0000',
      lineWidth: 2.5,
      lineStyle: 'dashed',
      groupId: 'target-group',
    });
    expect(result?.[2]).toMatchObject({
      layerId: 'source-layer',
      color: '#ff0000',
      lineWidth: 2.5,
      lineStyle: 'dashed',
    });
    expect(result?.[3]).toBe(unrelated);
    expect(result?.[1]).toMatchObject({
      start: { x: 0, y: 0 },
      end: { x: 10, y: 0 },
    });
  });

  it('prefers explicit source overrides over layer values', () => {
    const source = line('source', 'source-layer', {
      color: '#00ff00',
      lineWidth: 4,
      lineStyle: 'center',
    });
    const result = copyEntityProperties(
      [source, line('target')],
      layers,
      'source',
      ['target'],
    );
    expect(result?.[1]).toMatchObject({
      color: '#00ff00',
      lineWidth: 4,
      lineStyle: 'center',
    });
  });

  it('keeps explicit and inherited identical targets unchanged', () => {
    const properties = {
      color: '#ff0000',
      lineWidth: 2.5,
      lineStyle: 'dashed',
    } as const;
    const source = line('source', 'source-layer', properties);
    const target = line('target', 'source-layer', properties);
    const result = copyEntityProperties([source, target], layers, 'source', [
      'target',
    ]);
    expect(result?.[1]).toBe(target);

    const inheritingSource = line('inheriting-source', 'source-layer');
    const inheritingTarget = line('inheriting-target', 'source-layer');
    const inheritedResult = copyEntityProperties(
      [inheritingSource, inheritingTarget],
      layers,
      'inheriting-source',
      ['inheriting-target'],
    );
    expect(inheritedResult?.[1]).toBe(inheritingTarget);
  });

  it('rejects locked, hidden and missing participants atomically', () => {
    const source = line('source', 'source-layer');
    const target = line('target');
    const lockedLayers = layers.map((layer) =>
      layer.id === 'target-layer' ? { ...layer, locked: true } : layer,
    );
    expect(
      copyEntityProperties([source, target], lockedLayers, 'source', [
        'target',
      ]),
    ).toBeNull();
    expect(
      copyEntityProperties([source, target], layers, 'source', ['missing']),
    ).toBeNull();
    expect(
      copyEntityProperties([source, target], layers, 'missing', ['target']),
    ).toBeNull();
    const hiddenLayers = layers.map((layer) =>
      layer.id === 'source-layer' ? { ...layer, visible: false } : layer,
    );
    expect(
      copyEntityProperties([source, target], hiddenLayers, 'source', [
        'target',
      ]),
    ).toBeNull();
  });

  it('rejects locked targets but allows reading a locked source', () => {
    const source = line('source', 'source-layer', { locked: true });
    const target = line('target', 'target-layer', { locked: true });
    expect(
      copyEntityProperties([source, target], layers, 'source', ['target']),
    ).toBeNull();
    const unlockedTarget = line('unlocked');
    expect(
      copyEntityProperties([source, unlockedTarget], layers, 'source', [
        'unlocked',
      ])?.[1],
    ).toMatchObject({ layerId: 'source-layer', color: '#ff0000' });
  });

  it('rejects smart walls and source-only targets', () => {
    const wall = line('wall', 'source-layer', {
      type: 'polyline',
      vertices: [
        { x: 0, y: 0 },
        { x: 10, y: 0 },
      ],
      closed: true,
      wallThickness: 2,
    } as Partial<GeometryEntityData>);
    const source = line('source', 'source-layer');
    expect(
      copyEntityProperties([wall, line('target')], layers, 'wall', ['target']),
    ).toBeNull();
    expect(
      copyEntityProperties([source, wall], layers, 'source', ['wall']),
    ).toBeNull();
    expect(
      copyEntityProperties([source], layers, 'source', ['source']),
    ).toBeNull();
  });
});
