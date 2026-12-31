import { describe, expect, it } from 'vitest';
import { createSymbolEntities, SYMBOL_KINDS, type SymbolKind } from './symbols';

const idFactory = () => {
  let next = 0;
  return () => `id-${next++}`;
};

describe('createSymbolEntities', () => {
  it('creates every curated kind as ordinary geometry with one shared group', () => {
    const expectedCounts: Record<SymbolKind, number> = {
      door: 3,
      windowSymbol: 2,
      plant: 3,
      gardenBed: 3,
      diyMarker: 3,
    };
    for (const kind of SYMBOL_KINDS) {
      const entities = createSymbolEntities(
        kind,
        { x: 10, y: 20 },
        100,
        0,
        'layer-0',
        idFactory(),
      );
      if (!entities) throw new Error(`expected ${kind} entities`);
      expect(entities).toHaveLength(expectedCounts[kind]);
      expect(new Set(entities.map((entity) => entity.id)).size).toBe(
        entities.length,
      );
      expect(
        entities.every(
          (entity) => entity.groupId === 'id-0' && entity.layerId === 'layer-0',
        ),
      ).toBe(true);
    }
  });

  it('builds a door from two leaves and a quarter-circle arc', () => {
    const entities = createSymbolEntities(
      'door',
      { x: 0, y: 0 },
      100,
      0,
      'layer-0',
      idFactory(),
    );
    if (!entities) throw new Error('expected door entities');
    expect(entities[0]).toMatchObject({
      type: 'line',
      start: { x: -50, y: -50 },
      end: { x: 50, y: -50 },
    });
    expect(entities[1]).toMatchObject({
      type: 'line',
      start: { x: -50, y: -50 },
      end: { x: -50, y: 50 },
    });
    expect(entities[2]).toMatchObject({
      type: 'arc',
      center: { x: -50, y: -50 },
      radius: 100,
      startAngle: 0,
      endAngle: Math.PI / 2,
      counterClockwise: true,
    });
  });

  it('rotates the complete symbol around its insertion center', () => {
    const entities = createSymbolEntities(
      'door',
      { x: 10, y: 20 },
      100,
      Math.PI / 2,
      'layer-0',
      idFactory(),
    );
    if (!entities) throw new Error('expected door entities');
    const first = entities[0]!;
    if (first.type !== 'line') throw new Error('expected door leaf');
    expect(first.start.x).toBeCloseTo(60, 6);
    expect(first.start.y).toBeCloseTo(-30, 6);
    const arc = entities[2]!;
    if (arc.type !== 'arc') throw new Error('expected door arc');
    expect(arc.startAngle).toBeCloseTo(Math.PI / 2, 6);
    expect(arc.endAngle).toBeCloseTo(Math.PI, 6);
  });

  it('rejects invalid inputs and non-finite generated geometry atomically', () => {
    expect(
      createSymbolEntities(
        'plant',
        { x: 0, y: 0 },
        0,
        0,
        'layer-0',
        idFactory(),
      ),
    ).toBeNull();
    expect(
      createSymbolEntities(
        'plant',
        { x: Number.NaN, y: 0 },
        100,
        0,
        'layer-0',
        idFactory(),
      ),
    ).toBeNull();
    expect(
      createSymbolEntities(
        'plant',
        { x: 0, y: 0 },
        100,
        Number.POSITIVE_INFINITY,
        'layer-0',
        idFactory(),
      ),
    ).toBeNull();
    expect(
      createSymbolEntities(
        'plant',
        { x: Number.MAX_VALUE, y: 0 },
        Number.MAX_VALUE,
        0,
        'layer-0',
        idFactory(),
      ),
    ).toBeNull();
    expect(
      createSymbolEntities(
        'unknown' as SymbolKind,
        { x: 0, y: 0 },
        100,
        0,
        'layer-0',
        idFactory(),
      ),
    ).toBeNull();
  });
});
