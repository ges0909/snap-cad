import { describe, expect, it } from 'vitest';
import type { ScattoCadDocument } from '../storage/DocumentSchema';
import { createEmptyDocument } from '../layers/LayerManager';
import { addLine, addRectangle } from './create';
import { createHatch } from './annotations';
import {
  addSmartWall,
  areaPerimeter,
  copyProperties,
  divideEntities,
  flooringGrid,
  setDrawOrder,
} from './tools';

let idCounter = 0;
function testId(): string {
  return `test-${++idCounter}`;
}

function makeDocument(): ScattoCadDocument {
  idCounter = 0;
  return createEmptyDocument({
    geometry: 'Layer 1',
    dimensions: 'Dimensions',
  });
}

function docWithLine(): ScattoCadDocument {
  const doc = makeDocument();
  const result = addLine(
    doc,
    { start: { x: 0, y: 0 }, end: { x: 10, y: 0 } },
    testId,
  );
  if (!result.ok) throw new Error('Failed to create test line');
  return result.document;
}

describe('divide command', () => {
  it('divideEntities splits a line into equal fragments', () => {
    const doc = docWithLine();
    const lineId = doc.entities[0]!.id;
    const result = divideEntities(
      doc,
      { entityIds: [lineId], count: 3 },
      testId,
    );
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.document.entities).toHaveLength(3);
      expect(result.document.entities.some((e) => e.id === lineId)).toBe(false);
      expect(result.data?.fragmentIds).toHaveLength(3);
      // Equal thirds of a 10-unit line.
      const xs = result.document.entities
        .map((e) => (e.type === 'line' ? e.start.x : NaN))
        .sort((a, b) => a - b);
      expect(xs[0]).toBeCloseTo(0);
      expect(xs[1]).toBeCloseTo(10 / 3);
      expect(xs[2]).toBeCloseTo(20 / 3);
    }
  });

  it('divideEntities rejects invalid counts and locked entities', () => {
    const doc = docWithLine();
    const lineId = doc.entities[0]!.id;
    const badCount = divideEntities(
      doc,
      { entityIds: [lineId], count: 1 },
      testId,
    );
    expect(badCount.ok).toBe(false);
    if (!badCount.ok) expect(badCount.error.code).toBe('INVALID_INPUT');

    const lockedDoc: ScattoCadDocument = {
      ...doc,
      entities: doc.entities.map((e) => ({ ...e, locked: true })),
    };
    const locked = divideEntities(
      lockedDoc,
      { entityIds: [lineId], count: 2 },
      testId,
    );
    expect(locked.ok).toBe(false);
    if (!locked.ok) expect(locked.error.code).toBe('ENTITY_LOCKED');
  });

  it('divideEntities rejects entities bounding a hatch', () => {
    const doc = makeDocument();
    const rect = addRectangle(
      doc,
      { origin: { x: 0, y: 0 }, width: 10, height: 10 },
      testId,
    );
    if (!rect.ok) throw new Error('Failed to create rectangle');
    const rectId = rect.document.entities[0]!.id;
    const hatch = createHatch(rect.document, { boundaryIds: [rectId] }, testId);
    if (!hatch.ok) throw new Error('Failed to create hatch');
    const result = divideEntities(
      hatch.document,
      { entityIds: [rectId], count: 2 },
      testId,
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('INVALID_INPUT');
  });
});

describe('flooring grid command', () => {
  it('flooringGrid tiles a parent rectangle and keeps the parent', () => {
    const doc = makeDocument();
    const rect = addRectangle(
      doc,
      { origin: { x: 0, y: 0 }, width: 100, height: 50 },
      testId,
    );
    if (!rect.ok) throw new Error('Failed to create rectangle');
    const rectId = rect.document.entities[0]!.id;
    const result = flooringGrid(
      rect.document,
      {
        rectangleId: rectId,
        tileWidth: 30,
        tileHeight: 30,
        joint: 0,
        stagger: 0,
      },
      testId,
    );
    expect(result.ok).toBe(true);
    if (result.ok) {
      // Parent stays, tiles are added: ceil(100/30)=4 columns x ceil(50/30)=2 rows.
      expect(result.document.entities).toHaveLength(1 + 8);
      expect(result.document.entities[0]!.id).toBe(rectId);
      expect(result.data?.tileIds).toHaveLength(8);
    }
  });

  it('flooringGrid rejects non-rectangles and excessive tile counts', () => {
    const doc = docWithLine();
    const lineId = doc.entities[0]!.id;
    const notRect = flooringGrid(
      doc,
      {
        rectangleId: lineId,
        tileWidth: 30,
        tileHeight: 30,
        joint: 0,
        stagger: 0,
      },
      testId,
    );
    expect(notRect.ok).toBe(false);
    if (!notRect.ok) expect(notRect.error.code).toBe('INVALID_INPUT');

    const rectDoc = makeDocument();
    const rect = addRectangle(
      rectDoc,
      { origin: { x: 0, y: 0 }, width: 100, height: 100 },
      testId,
    );
    if (!rect.ok) throw new Error('Failed to create rectangle');
    const tooMany = flooringGrid(
      rect.document,
      {
        rectangleId: rect.document.entities[0]!.id,
        tileWidth: 0.001,
        tileHeight: 0.001,
        joint: 0,
        stagger: 0,
      },
      testId,
    );
    expect(tooMany.ok).toBe(false);
    if (!tooMany.ok) expect(tooMany.error.code).toBe('LIMIT_EXCEEDED');
  });
});

describe('area perimeter query', () => {
  it('areaPerimeter measures a single rectangle exactly', () => {
    const doc = makeDocument();
    const rect = addRectangle(
      doc,
      { origin: { x: 0, y: 0 }, width: 10, height: 20 },
      testId,
    );
    if (!rect.ok) throw new Error('Failed to create rectangle');
    const result = areaPerimeter(rect.document, {
      entityIds: [rect.document.entities[0]!.id],
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data?.area).toBeCloseTo(200);
      expect(result.data?.perimeter).toBeCloseTo(60);
      expect(result.changedIds).toEqual([]);
    }
  });

  it('areaPerimeter rejects open geometry and unknown ids', () => {
    const doc = docWithLine();
    const lineId = doc.entities[0]!.id;
    const open = areaPerimeter(doc, { entityIds: [lineId] });
    expect(open.ok).toBe(false);
    if (!open.ok) expect(open.error.code).toBe('INVALID_INPUT');

    const missing = areaPerimeter(doc, { entityIds: ['nope'] });
    expect(missing.ok).toBe(false);
    if (!missing.ok) expect(missing.error.code).toBe('ENTITY_NOT_FOUND');
  });
});

describe('draw order command', () => {
  function docWithThreeLines(): ScattoCadDocument {
    let doc = makeDocument();
    for (let i = 0; i < 3; i++) {
      const result = addLine(
        doc,
        { start: { x: i * 10, y: 0 }, end: { x: i * 10 + 5, y: 0 } },
        testId,
      );
      if (!result.ok) throw new Error('Failed to create line');
      doc = result.document;
    }
    return doc;
  }

  it('setDrawOrder moves the selection to the front preserving order', () => {
    const doc = docWithThreeLines();
    const [first, second, third] = doc.entities.map((e) => e.id);
    const result = setDrawOrder(doc, {
      entityIds: [first!, second!],
      operation: 'front',
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.document.entities.map((e) => e.id)).toEqual([
        third,
        first,
        second,
      ]);
    }
  });

  it('setDrawOrder forward swaps one step and no-ops at the boundary', () => {
    const doc = docWithThreeLines();
    const [first, second, third] = doc.entities.map((e) => e.id);
    const forward = setDrawOrder(doc, {
      entityIds: [first!],
      operation: 'forward',
    });
    expect(forward.ok).toBe(true);
    if (forward.ok) {
      expect(forward.document.entities.map((e) => e.id)).toEqual([
        second,
        first,
        third,
      ]);
    }
    // The first entity is already at the back: sendToBack is a no-op.
    const noop = setDrawOrder(doc, { entityIds: [first!], operation: 'back' });
    expect(noop.ok).toBe(true);
    if (noop.ok) {
      expect(noop.changedIds).toEqual([]);
      expect(noop.document).toBe(doc);
    }
  });

  it('setDrawOrder rejects locked entities and invalid operations', () => {
    const doc = docWithThreeLines();
    const firstId = doc.entities[0]!.id;
    const lockedDoc: ScattoCadDocument = {
      ...doc,
      entities: doc.entities.map((e, i) =>
        i === 0 ? { ...e, locked: true } : e,
      ),
    };
    const locked = setDrawOrder(lockedDoc, {
      entityIds: [firstId],
      operation: 'front',
    });
    expect(locked.ok).toBe(false);
    if (!locked.ok) expect(locked.error.code).toBe('ENTITY_LOCKED');

    const badOp = setDrawOrder(doc, {
      entityIds: [firstId],
      operation: 'sideways' as never,
    });
    expect(badOp.ok).toBe(false);
    if (!badOp.ok) expect(badOp.error.code).toBe('INVALID_INPUT');
  });
});

describe('copy properties command', () => {
  function docWithStyledLines(): ScattoCadDocument {
    const doc = docWithLine();
    const second = addLine(
      doc,
      { start: { x: 0, y: 10 }, end: { x: 10, y: 10 } },
      testId,
    );
    if (!second.ok) throw new Error('Failed to create line');
    // Give the source an explicit red color override.
    return {
      ...second.document,
      entities: second.document.entities.map((e, i) =>
        i === 0 ? { ...e, color: '#ff0000' } : e,
      ),
    };
  }

  it('copyProperties copies resolved style from source to target', () => {
    const doc = docWithStyledLines();
    const [sourceId, targetId] = doc.entities.map((e) => e.id);
    const result = copyProperties(doc, {
      source: { kind: 'entity', id: sourceId! },
      targets: [{ kind: 'entity', id: targetId! }],
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.document.entities[1]!.color).toBe('#ff0000');
      expect(result.changedIds).toEqual([targetId]);
    }
  });

  it('copyProperties rejects locked targets and no-ops on equal values', () => {
    const doc = docWithStyledLines();
    const [sourceId, targetId] = doc.entities.map((e) => e.id);
    const lockedDoc: ScattoCadDocument = {
      ...doc,
      entities: doc.entities.map((e, i) =>
        i === 1 ? { ...e, locked: true } : e,
      ),
    };
    const locked = copyProperties(lockedDoc, {
      source: { kind: 'entity', id: sourceId! },
      targets: [{ kind: 'entity', id: targetId! }],
    });
    expect(locked.ok).toBe(false);
    if (!locked.ok) expect(locked.error.code).toBe('ENTITY_LOCKED');

    // Source copies onto itself is filtered; a target with identical effective
    // values keeps its inheritance and creates no change.
    const sameDoc: ScattoCadDocument = {
      ...doc,
      entities: doc.entities.map((e) => ({ ...e, color: '#ff0000' })),
    };
    const noop = copyProperties(sameDoc, {
      source: { kind: 'entity', id: sourceId! },
      targets: [{ kind: 'entity', id: targetId! }],
    });
    expect(noop.ok).toBe(true);
    if (noop.ok) expect(noop.changedIds).toEqual([]);
  });

  it('reports only targets whose values actually changed', () => {
    const base = docWithStyledLines();
    const [sourceId, targetId] = base.entities.map((entity) => entity.id);
    const third = addLine(
      base,
      { start: { x: 0, y: 20 }, end: { x: 10, y: 20 } },
      testId,
    );
    if (!third.ok) throw new Error('Failed to create third line');
    const thirdId = third.document.entities[2]!.id;
    const doc: ScattoCadDocument = {
      ...third.document,
      entities: third.document.entities.map((entity) =>
        entity.id === thirdId ? { ...entity, color: '#ff0000' } : entity,
      ),
    };

    const result = copyProperties(doc, {
      source: { kind: 'entity', id: sourceId! },
      targets: [
        { kind: 'entity', id: targetId! },
        { kind: 'entity', id: thirdId },
      ],
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.changedIds).toEqual([targetId]);
    expect(result.document.entities[2]).toBe(doc.entities[2]);
  });
});

describe('smart wall command', () => {
  it('addSmartWall draws a double-line wall with provenance', () => {
    const doc = makeDocument();
    const result = addSmartWall(
      doc,
      {
        axisStart: { x: 0, y: 0 },
        axisEnd: { x: 100, y: 0 },
        thickness: 10,
      },
      testId,
    );
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.document.entities).toHaveLength(1);
      const wall = result.document.entities[0]!;
      expect(wall.type).toBe('polyline');
      if (wall.type === 'polyline') {
        expect(wall.closed).toBe(true);
        expect(wall.wallThickness).toBe(10);
        expect(wall.vertices).toHaveLength(4);
      }
      expect(result.data?.absorbed).toBe(false);
    }
  });

  it('addSmartWall resolves a crossing wall against the existing one', () => {
    const doc = makeDocument();
    const first = addSmartWall(
      doc,
      { axisStart: { x: 0, y: 0 }, axisEnd: { x: 100, y: 0 }, thickness: 10 },
      testId,
    );
    if (!first.ok) throw new Error('Failed to draw first wall');
    const second = addSmartWall(
      first.document,
      {
        axisStart: { x: 50, y: -50 },
        axisEnd: { x: 50, y: 50 },
        thickness: 10,
      },
      testId,
    );
    expect(second.ok).toBe(true);
    if (second.ok) {
      // The crossing splits both walls: more entities than the two drawn.
      expect(second.document.entities.length).toBeGreaterThan(2);
      // Every fragment still carries wall provenance.
      for (const entity of second.document.entities) {
        expect(entity.type).toBe('polyline');
        if (entity.type === 'polyline') {
          expect(entity.wallThickness).toBe(10);
        }
      }
    }
  });

  it('addSmartWall rejects degenerate axes and non-positive thickness', () => {
    const doc = makeDocument();
    const zeroLength = addSmartWall(
      doc,
      { axisStart: { x: 0, y: 0 }, axisEnd: { x: 0, y: 0 }, thickness: 10 },
      testId,
    );
    expect(zeroLength.ok).toBe(false);
    if (!zeroLength.ok) expect(zeroLength.error.code).toBe('INVALID_INPUT');

    const zeroThickness = addSmartWall(
      doc,
      { axisStart: { x: 0, y: 0 }, axisEnd: { x: 10, y: 0 }, thickness: 0 },
      testId,
    );
    expect(zeroThickness.ok).toBe(false);
    if (!zeroThickness.ok)
      expect(zeroThickness.error.code).toBe('INVALID_INPUT');
  });
});

describe('infinite construction line command', () => {
  it('addLine stamps the infinite construction marker', () => {
    const doc = makeDocument();
    const result = addLine(
      doc,
      {
        start: { x: 0, y: 0 },
        end: { x: 10, y: 0 },
        infiniteConstruction: true,
      },
      testId,
    );
    expect(result.ok).toBe(true);
    if (result.ok) {
      const line = result.document.entities[0]!;
      if (line.type === 'line') expect(line.infiniteConstruction).toBe(true);
    }
  });

  it('addLine rejects a non-boolean marker', () => {
    const doc = makeDocument();
    const result = addLine(
      doc,
      {
        start: { x: 0, y: 0 },
        end: { x: 10, y: 0 },
        infiniteConstruction: 'yes' as unknown as boolean,
      },
      testId,
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('INVALID_INPUT');
  });
});
