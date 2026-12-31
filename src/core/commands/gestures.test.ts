import { describe, expect, it } from 'vitest';
import type { ScattoCadDocument } from '../storage/DocumentSchema';
import { createEmptyDocument } from '../layers/LayerManager';
import { addLine, addRectangle } from './create';
import {
  chamfer,
  chamferAngular,
  cornerTrim,
  extendEntity,
  fillet,
  splitEntity,
  trimEntity,
} from './gestures';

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

function addTestLine(
  doc: ScattoCadDocument,
  start: { x: number; y: number },
  end: { x: number; y: number },
): ScattoCadDocument {
  const result = addLine(doc, { start, end }, testId);
  if (!result.ok) throw new Error('Failed to create test line');
  return result.document;
}

describe('trim command', () => {
  it('trimEntity cuts a line at a crossing boundary', () => {
    let doc = makeDocument();
    doc = addTestLine(doc, { x: 0, y: 0 }, { x: 10, y: 0 });
    doc = addTestLine(doc, { x: 5, y: -5 }, { x: 5, y: 5 });
    const targetId = doc.entities[0]!.id;
    const result = trimEntity(
      doc,
      { entityId: targetId, point: { x: 7, y: 0 } },
      testId,
    );
    expect(result.ok).toBe(true);
    if (result.ok) {
      // The picked interval (5..10) is removed: one fragment 0..5 remains.
      expect(result.document.entities).toHaveLength(2);
      const remaining = result.document.entities.find((e) => e.id === targetId);
      expect(remaining?.type).toBe('line');
      if (remaining?.type === 'line') {
        expect(remaining.end.x).toBeCloseTo(5);
      }
    }
  });

  it('trimEntity relimit keeps only the picked interval', () => {
    let doc = makeDocument();
    doc = addTestLine(doc, { x: 0, y: 0 }, { x: 10, y: 0 });
    doc = addTestLine(doc, { x: 5, y: -5 }, { x: 5, y: 5 });
    const targetId = doc.entities[0]!.id;
    const result = trimEntity(
      doc,
      { entityId: targetId, point: { x: 7, y: 0 }, mode: 'relimit' },
      testId,
    );
    expect(result.ok).toBe(true);
    if (result.ok) {
      const remaining = result.document.entities.find((e) => e.id === targetId);
      expect(remaining?.type).toBe('line');
      if (remaining?.type === 'line') {
        expect(remaining.start.x).toBeCloseTo(5);
        expect(remaining.end.x).toBeCloseTo(10);
      }
    }
  });

  it('trimEntity rejects locked targets and picks without intersection', () => {
    let doc = makeDocument();
    doc = addTestLine(doc, { x: 0, y: 0 }, { x: 10, y: 0 });
    const targetId = doc.entities[0]!.id;
    const noCut = trimEntity(
      doc,
      { entityId: targetId, point: { x: 5, y: 0 } },
      testId,
    );
    expect(noCut.ok).toBe(false);
    if (!noCut.ok) expect(noCut.error.code).toBe('INVALID_INPUT');

    const lockedDoc: ScattoCadDocument = {
      ...doc,
      entities: doc.entities.map((e) => ({ ...e, locked: true })),
    };
    const locked = trimEntity(
      lockedDoc,
      { entityId: targetId, point: { x: 5, y: 0 } },
      testId,
    );
    expect(locked.ok).toBe(false);
    if (!locked.ok) expect(locked.error.code).toBe('ENTITY_LOCKED');
  });
});

describe('split command', () => {
  it('splitEntity splits a line at a point with fresh ids', () => {
    const doc = addTestLine(makeDocument(), { x: 0, y: 0 }, { x: 10, y: 0 });
    const targetId = doc.entities[0]!.id;
    const result = splitEntity(
      doc,
      { entityId: targetId, point: { x: 4, y: 0 } },
      testId,
    );
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.document.entities).toHaveLength(2);
      expect(result.document.entities.some((e) => e.id === targetId)).toBe(
        false,
      );
      expect(result.data?.fragmentIds).toHaveLength(2);
    }
  });

  it('splitEntity boundary mode splits at all boundary intersections', () => {
    let doc = makeDocument();
    doc = addTestLine(doc, { x: 0, y: 0 }, { x: 10, y: 0 });
    doc = addTestLine(doc, { x: 3, y: -5 }, { x: 3, y: 5 });
    doc = addTestLine(doc, { x: 7, y: -5 }, { x: 7, y: 5 });
    const targetId = doc.entities[0]!.id;
    const boundaryIds = [doc.entities[1]!.id, doc.entities[2]!.id];
    const result = splitEntity(
      doc,
      { entityId: targetId, boundaryIds },
      testId,
    );
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.document.entities).toHaveLength(5);
    }
  });
});

describe('extend command', () => {
  it('extendEntity extends a line end to the nearest boundary', () => {
    let doc = makeDocument();
    doc = addTestLine(doc, { x: 0, y: 0 }, { x: 5, y: 0 });
    doc = addTestLine(doc, { x: 10, y: -5 }, { x: 10, y: 5 });
    const targetId = doc.entities[0]!.id;
    const result = extendEntity(doc, {
      entityId: targetId,
      point: { x: 5, y: 0 },
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      const extended = result.document.entities.find((e) => e.id === targetId);
      expect(extended?.type).toBe('line');
      if (extended?.type === 'line') {
        expect(extended.end.x).toBeCloseTo(10);
      }
    }
  });

  it('extendEntity theoretical mode extends to a reference supporting line', () => {
    let doc = makeDocument();
    doc = addTestLine(doc, { x: 0, y: 0 }, { x: 5, y: 0 });
    doc = addTestLine(doc, { x: 10, y: 2 }, { x: 10, y: 8 });
    const targetId = doc.entities[0]!.id;
    const referenceId = doc.entities[1]!.id;
    const result = extendEntity(doc, {
      entityId: targetId,
      point: { x: 5, y: 0 },
      referenceEntityId: referenceId,
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      const extended = result.document.entities.find((e) => e.id === targetId);
      if (extended?.type === 'line') {
        expect(extended.end.x).toBeCloseTo(10);
      }
      // The reference line is never modified.
      const reference = result.document.entities.find(
        (e) => e.id === referenceId,
      );
      if (reference?.type === 'line') {
        expect(reference.start).toEqual({ x: 10, y: 2 });
      }
    }
  });
});

describe('corner trim command', () => {
  it('cornerTrim moves picked endpoints to the supporting-line intersection', () => {
    let doc = makeDocument();
    doc = addTestLine(doc, { x: 0, y: 0 }, { x: 8, y: 0 });
    doc = addTestLine(doc, { x: 10, y: 2 }, { x: 10, y: 10 });
    const [firstId, secondId] = doc.entities.map((e) => e.id);
    const result = cornerTrim(doc, {
      line1Id: firstId!,
      pick1: { x: 8, y: 0 },
      line2Id: secondId!,
      pick2: { x: 10, y: 2 },
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      const first = result.document.entities.find((e) => e.id === firstId);
      const second = result.document.entities.find((e) => e.id === secondId);
      if (first?.type === 'line' && second?.type === 'line') {
        expect(first.end.x).toBeCloseTo(10);
        expect(first.end.y).toBeCloseTo(0);
        expect(second.start.y).toBeCloseTo(0);
      }
    }
  });

  it('cornerTrim rejects parallel lines', () => {
    let doc = makeDocument();
    doc = addTestLine(doc, { x: 0, y: 0 }, { x: 10, y: 0 });
    doc = addTestLine(doc, { x: 0, y: 5 }, { x: 10, y: 5 });
    const [firstId, secondId] = doc.entities.map((e) => e.id);
    const result = cornerTrim(doc, {
      line1Id: firstId!,
      pick1: { x: 10, y: 0 },
      line2Id: secondId!,
      pick2: { x: 10, y: 5 },
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('INVALID_INPUT');
  });
});

describe('fillet command', () => {
  it('fillet rounds a corner of two lines with a tangent arc', () => {
    let doc = makeDocument();
    doc = addTestLine(doc, { x: 0, y: 0 }, { x: 10, y: 0 });
    doc = addTestLine(doc, { x: 10, y: 0 }, { x: 10, y: 10 });
    const [firstId, secondId] = doc.entities.map((e) => e.id);
    const result = fillet(
      doc,
      {
        firstId: firstId!,
        firstPick: { x: 9, y: 0 },
        secondId: secondId!,
        secondPick: { x: 10, y: 1 },
        radius: 2,
      },
      testId,
    );
    expect(result.ok).toBe(true);
    if (result.ok) {
      // Two trimmed lines plus the fillet arc.
      expect(result.document.entities).toHaveLength(3);
      const arc = result.document.entities.find((e) => e.type === 'arc');
      expect(arc).toBeDefined();
      if (arc?.type === 'arc') {
        expect(arc.radius).toBeCloseTo(2);
        expect(arc.cornerConnector).toBe(true);
      }
    }
  });

  it('fillet rejects excessive radii and locked targets', () => {
    let doc = makeDocument();
    doc = addTestLine(doc, { x: 0, y: 0 }, { x: 10, y: 0 });
    doc = addTestLine(doc, { x: 10, y: 0 }, { x: 10, y: 10 });
    const [firstId, secondId] = doc.entities.map((e) => e.id);
    const tooLarge = fillet(
      doc,
      {
        firstId: firstId!,
        firstPick: { x: 9, y: 0 },
        secondId: secondId!,
        secondPick: { x: 10, y: 1 },
        radius: 100,
      },
      testId,
    );
    expect(tooLarge.ok).toBe(false);
    if (!tooLarge.ok) expect(tooLarge.error.code).toBe('INVALID_INPUT');

    const lockedDoc: ScattoCadDocument = {
      ...doc,
      entities: doc.entities.map((e, i) =>
        i === 0 ? { ...e, locked: true } : e,
      ),
    };
    const locked = fillet(
      lockedDoc,
      {
        firstId: firstId!,
        firstPick: { x: 9, y: 0 },
        secondId: secondId!,
        secondPick: { x: 10, y: 1 },
        radius: 2,
      },
      testId,
    );
    expect(locked.ok).toBe(false);
    if (!locked.ok) expect(locked.error.code).toBe('ENTITY_LOCKED');
  });
});

describe('chamfer command', () => {
  it('chamfer cuts a corner of two lines and adds a chamfer line', () => {
    let doc = makeDocument();
    doc = addTestLine(doc, { x: 0, y: 0 }, { x: 10, y: 0 });
    doc = addTestLine(doc, { x: 10, y: 0 }, { x: 10, y: 10 });
    const [firstId, secondId] = doc.entities.map((e) => e.id);
    const result = chamfer(
      doc,
      {
        firstId: firstId!,
        firstPick: { x: 9, y: 0 },
        secondId: secondId!,
        secondPick: { x: 10, y: 1 },
        distance: 2,
      },
      testId,
    );
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.document.entities).toHaveLength(3);
      const chamferLine = result.document.entities.find(
        (e) => e.type === 'line' && e.cornerConnector === true,
      );
      expect(chamferLine).toBeDefined();
    }
  });

  it('chamfer dissolves a picked rectangle side into edge lines', () => {
    const doc = makeDocument();
    const rect = addRectangle(
      doc,
      { origin: { x: 0, y: 0 }, width: 10, height: 10 },
      testId,
    );
    if (!rect.ok) throw new Error('Failed to create rectangle');
    const withLine = addTestLine(
      rect.document,
      { x: 10, y: 0 },
      { x: 10, y: 10 },
    );
    const rectId = withLine.entities[0]!.id;
    const lineId = withLine.entities[1]!.id;
    const result = chamfer(
      withLine,
      {
        firstId: rectId,
        firstPick: { x: 5, y: 0 },
        secondId: lineId,
        secondPick: { x: 10, y: 5 },
        distance: 2,
      },
      testId,
    );
    expect(result.ok).toBe(true);
    if (result.ok) {
      // Rectangle dissolved into 4 edges + separate line + chamfer line = 6.
      expect(result.document.entities).toHaveLength(6);
      expect(result.document.entities.some((e) => e.id === rectId)).toBe(false);
    }
  });
});

describe('angular chamfer command', () => {
  it('chamferAngular cuts two lines at a given angle', () => {
    let doc = makeDocument();
    doc = addTestLine(doc, { x: 0, y: 0 }, { x: 10, y: 0 });
    doc = addTestLine(doc, { x: 10, y: 0 }, { x: 10, y: 10 });
    const [firstId, secondId] = doc.entities.map((e) => e.id);
    const result = chamferAngular(
      doc,
      {
        line1Id: firstId!,
        pick1: { x: 9, y: 0 },
        line2Id: secondId!,
        pick2: { x: 10, y: 1 },
        distance: 2,
        angleDegrees: 45,
      },
      testId,
    );
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.document.entities).toHaveLength(3);
      const chamferLine = result.document.entities.find(
        (e) => e.type === 'line' && e.cornerConnector === true,
      );
      expect(chamferLine).toBeDefined();
    }
  });

  it('chamferAngular rejects non-line targets', () => {
    const doc = makeDocument();
    const rect = addRectangle(
      doc,
      { origin: { x: 0, y: 0 }, width: 10, height: 10 },
      testId,
    );
    if (!rect.ok) throw new Error('Failed to create rectangle');
    const withLine = addTestLine(
      rect.document,
      { x: 0, y: 0 },
      { x: 10, y: 0 },
    );
    const result = chamferAngular(
      withLine,
      {
        line1Id: withLine.entities[0]!.id,
        pick1: { x: 5, y: 0 },
        line2Id: withLine.entities[1]!.id,
        pick2: { x: 5, y: 0 },
        distance: 2,
      },
      testId,
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('INVALID_INPUT');
  });
});
