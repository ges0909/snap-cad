import { describe, expect, it } from 'vitest';
import type {
  DimensionEntityData,
  GeometryEntityData,
  HatchEntityData,
  LayerData,
  LinearDimensionData,
} from '../storage/DocumentSchema';
import { copyEntityProperties, type EyeDropperRef } from './eyeDropper';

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

function dimension(
  id: string,
  layerId = 'target-layer',
  extra: Record<string, unknown> = {},
): LinearDimensionData {
  return {
    id,
    type: 'dimension_linear',
    layerId,
    orientation: 'horizontal',
    anchor1: {
      entityId: 'entity-1',
      anchorType: 'endpoint_start',
      fallbackPoint: { x: 0, y: 0 },
    },
    anchor2: {
      entityId: 'entity-1',
      anchorType: 'endpoint_end',
      fallbackPoint: { x: 10, y: 0 },
    },
    offsetDistance: 5,
    ...extra,
  } as LinearDimensionData;
}

function hatch(
  id: string,
  layerId = 'target-layer',
  extra: Partial<HatchEntityData> = {},
): HatchEntityData {
  return {
    id,
    type: 'hatch',
    layerId,
    kind: 'pattern',
    pattern: 'ansi31',
    spacing: 2,
    angle: 0.5,
    boundaries: ['boundary-1'],
    ...extra,
  } as HatchEntityData;
}

function doc(
  entities: readonly GeometryEntityData[] = [],
  dimensions: readonly DimensionEntityData[] = [],
  hatches: readonly HatchEntityData[] = [],
  layerData: readonly LayerData[] = layers,
) {
  return { entities, dimensions, hatches, layers: layerData };
}

const ref = (kind: EyeDropperRef['kind'], id: string): EyeDropperRef => ({
  kind,
  id,
});

describe('copyEntityProperties', () => {
  it('copies resolved layer styles to multiple targets only', () => {
    const source = line('source', 'source-layer', { groupId: 'source-group' });
    const first = line('first', 'target-layer', { groupId: 'target-group' });
    const second = line('second');
    const unrelated = line('unrelated');
    const entities = [source, first, second, unrelated];
    const result = copyEntityProperties(
      doc(entities),
      ref('entity', 'source'),
      [ref('entity', 'first'), ref('entity', 'second')],
    );

    expect(result).not.toBeNull();
    expect(result?.entities[0]).toBe(source);
    expect(result?.entities[1]).toMatchObject({
      layerId: 'source-layer',
      color: '#ff0000',
      lineWidth: 2.5,
      lineStyle: 'dashed',
      groupId: 'target-group',
    });
    expect(result?.entities[2]).toMatchObject({
      layerId: 'source-layer',
      color: '#ff0000',
      lineWidth: 2.5,
      lineStyle: 'dashed',
    });
    expect(result?.entities[3]).toBe(unrelated);
    expect(result?.entities[1]).toMatchObject({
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
      doc([source, line('target')]),
      ref('entity', 'source'),
      [ref('entity', 'target')],
    );
    expect(result?.entities[1]).toMatchObject({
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
    const entities = [source, target];
    const result = copyEntityProperties(
      doc(entities),
      ref('entity', 'source'),
      [ref('entity', 'target')],
    );
    expect(result?.entities).toBe(entities);
    expect(result?.entities[1]).toBe(target);

    const inheritingSource = line('inheriting-source', 'source-layer');
    const inheritingTarget = line('inheriting-target', 'source-layer');
    const inheriting = [inheritingSource, inheritingTarget];
    const inheritedResult = copyEntityProperties(
      doc(inheriting),
      ref('entity', 'inheriting-source'),
      [ref('entity', 'inheriting-target')],
    );
    expect(inheritedResult?.entities).toBe(inheriting);
    expect(inheritedResult?.entities[1]).toBe(inheritingTarget);
  });

  it('rejects locked, hidden and missing participants atomically', () => {
    const source = line('source', 'source-layer');
    const target = line('target');
    const lockedLayers = layers.map((layer) =>
      layer.id === 'target-layer' ? { ...layer, locked: true } : layer,
    );
    expect(
      copyEntityProperties(
        doc([source, target], [], [], lockedLayers),
        ref('entity', 'source'),
        [ref('entity', 'target')],
      ),
    ).toBeNull();
    expect(
      copyEntityProperties(doc([source, target]), ref('entity', 'source'), [
        ref('entity', 'missing'),
      ]),
    ).toBeNull();
    expect(
      copyEntityProperties(doc([source, target]), ref('entity', 'missing'), [
        ref('entity', 'target'),
      ]),
    ).toBeNull();
    const hiddenLayers = layers.map((layer) =>
      layer.id === 'source-layer' ? { ...layer, visible: false } : layer,
    );
    expect(
      copyEntityProperties(
        doc([source, target], [], [], hiddenLayers),
        ref('entity', 'source'),
        [ref('entity', 'target')],
      ),
    ).toBeNull();
  });

  it('rejects locked targets but allows reading a locked source', () => {
    const source = line('source', 'source-layer', { locked: true });
    const target = line('target', 'target-layer', { locked: true });
    expect(
      copyEntityProperties(doc([source, target]), ref('entity', 'source'), [
        ref('entity', 'target'),
      ]),
    ).toBeNull();
    const unlockedTarget = line('unlocked');
    expect(
      copyEntityProperties(
        doc([source, unlockedTarget]),
        ref('entity', 'source'),
        [ref('entity', 'unlocked')],
      )?.entities[1],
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
      copyEntityProperties(doc([wall, line('target')]), ref('entity', 'wall'), [
        ref('entity', 'target'),
      ]),
    ).toBeNull();
    expect(
      copyEntityProperties(doc([source, wall]), ref('entity', 'source'), [
        ref('entity', 'wall'),
      ]),
    ).toBeNull();
    expect(
      copyEntityProperties(doc([source]), ref('entity', 'source'), [
        ref('entity', 'source'),
      ]),
    ).toBeNull();
  });

  it('copies resolved values from a dimension source to a hatch target', () => {
    const source = dimension('dim-source', 'source-layer', {
      textOverride: '12,5',
      toleranceUpper: 0.1,
    });
    const target = hatch('hatch-target');
    const dimensions = [source];
    const hatches = [target];
    const result = copyEntityProperties(
      doc([], dimensions, hatches),
      ref('dimension', 'dim-source'),
      [ref('hatch', 'hatch-target')],
    );
    expect(result).not.toBeNull();
    expect(result?.dimensions).toBe(dimensions);
    expect(result?.hatches?.[0]).toMatchObject({
      layerId: 'source-layer',
      color: '#ff0000',
      lineWidth: 2.5,
      lineStyle: 'dashed',
    });
    // Type-specific hatch data stays untouched.
    expect(result?.hatches?.[0]).toMatchObject({
      kind: 'pattern',
      pattern: 'ansi31',
      spacing: 2,
      angle: 0.5,
      boundaries: ['boundary-1'],
    });
    // Type-specific dimension data stays untouched.
    expect(result?.dimensions[0]).toBe(source);
    expect(result?.dimensions[0]).toMatchObject({
      textOverride: '12,5',
      toleranceUpper: 0.1,
    });
  });

  it('copies from geometry to a dimension and keeps anchors and text data', () => {
    const source = line('source', 'source-layer', {
      arrowStart: true,
      arrowEnd: true,
      arrowWidth: 3,
    });
    const target = dimension('dim-target', 'target-layer', {
      textOverride: '#',
      toleranceLower: -0.2,
    });
    const anchor1 = target.anchor1;
    const result = copyEntityProperties(
      doc([source], [target]),
      ref('entity', 'source'),
      [ref('dimension', 'dim-target')],
    );
    expect(result?.dimensions[0]).toMatchObject({
      layerId: 'source-layer',
      color: '#ff0000',
      lineWidth: 2.5,
      lineStyle: 'dashed',
      textOverride: '#',
      toleranceLower: -0.2,
      offsetDistance: 5,
    });
    expect((result?.dimensions[0] as LinearDimensionData).anchor1).toBe(
      anchor1,
    );
    // Arrowheads on the source stay untouched.
    expect(result?.entities[0]).toBe(source);
  });

  it('copies from a hatch source to geometry and dimension targets', () => {
    const source = hatch('hatch-source', 'source-layer', {
      color: '#00ff00',
    });
    const lineTarget = line('line-target');
    const dimTarget = dimension('dim-target');
    const result = copyEntityProperties(
      doc([lineTarget], [dimTarget], [source]),
      ref('hatch', 'hatch-source'),
      [ref('entity', 'line-target'), ref('dimension', 'dim-target')],
    );
    expect(result?.entities[0]).toMatchObject({
      layerId: 'source-layer',
      color: '#00ff00',
      lineWidth: 2.5,
      lineStyle: 'dashed',
    });
    expect(result?.dimensions[0]).toMatchObject({
      layerId: 'source-layer',
      color: '#00ff00',
      lineWidth: 2.5,
      lineStyle: 'dashed',
    });
    expect(result?.hatches[0]).toBe(source);
  });

  it('keeps BY_LAYER inheritance on no-op targets of every kind', () => {
    const source = dimension('dim-source', 'source-layer');
    const sameLayerHatch = hatch('hatch-same', 'source-layer');
    const hatches = [sameLayerHatch];
    const result = copyEntityProperties(
      doc([], [source], hatches),
      ref('dimension', 'dim-source'),
      [ref('hatch', 'hatch-same')],
    );
    expect(result?.hatches).toBe(hatches);
    expect(result?.hatches[0]).toBe(sameLayerHatch);
    expect(result?.hatches[0]).not.toHaveProperty('color');
  });

  it('rejects locked dimension and hatch targets atomically', () => {
    const source = line('source', 'source-layer');
    const lockedDim = dimension('dim-locked', 'target-layer', {
      locked: true,
    });
    const lockedHatch = hatch('hatch-locked', 'target-layer', {
      locked: true,
    });
    const openTarget = line('open-target');
    expect(
      copyEntityProperties(
        doc([source, openTarget], [lockedDim], [lockedHatch]),
        ref('entity', 'source'),
        [
          ref('entity', 'open-target'),
          ref('dimension', 'dim-locked'),
          ref('hatch', 'hatch-locked'),
        ],
      ),
    ).toBeNull();
  });

  it('reads locked dimension and hatch sources', () => {
    const dimSource = dimension('dim-source', 'source-layer', {
      locked: true,
    });
    const hatchSource = hatch('hatch-source', 'source-layer', {
      locked: true,
    });
    const target = line('target');
    const fromDim = copyEntityProperties(
      doc([target], [dimSource]),
      ref('dimension', 'dim-source'),
      [ref('entity', 'target')],
    );
    expect(fromDim?.entities[0]).toMatchObject({
      layerId: 'source-layer',
      color: '#ff0000',
    });
    const fromHatch = copyEntityProperties(
      doc([target], [], [hatchSource]),
      ref('hatch', 'hatch-source'),
      [ref('entity', 'target')],
    );
    expect(fromHatch?.entities[0]).toMatchObject({
      layerId: 'source-layer',
      color: '#ff0000',
    });
  });

  it('distinguishes equal ids across document arrays by kind', () => {
    const shared = 'shared-id';
    const entity = line(shared, 'target-layer');
    const dim = dimension(shared, 'source-layer');
    const other = line('other');
    // Dimension source must not resolve to the geometry entity with the same id.
    const result = copyEntityProperties(
      doc([entity, other], [dim]),
      ref('dimension', shared),
      [ref('entity', 'other')],
    );
    expect(result?.entities[1]).toMatchObject({
      layerId: 'source-layer',
      color: '#ff0000',
    });
    expect(result?.entities[0]).toBe(entity);
    expect(result?.dimensions[0]).toBe(dim);
    // A target ref only resolves inside its own array.
    expect(
      copyEntityProperties(doc([entity], [dim]), ref('dimension', shared), [
        ref('hatch', shared),
      ]),
    ).toBeNull();
    // The source itself is excluded only for the same kind.
    expect(
      copyEntityProperties(doc([entity], [dim]), ref('dimension', shared), [
        ref('dimension', shared),
      ]),
    ).toBeNull();
    const crossKind = copyEntityProperties(
      doc([entity], [dim]),
      ref('dimension', shared),
      [ref('entity', shared)],
    );
    expect(crossKind?.entities[0]).toMatchObject({
      layerId: 'source-layer',
      color: '#ff0000',
    });
  });
});
