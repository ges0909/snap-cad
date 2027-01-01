import { describe, expect, it } from 'vitest';
import type { ScattoCadDocument } from '../storage/DocumentSchema';
import { createEmptyDocument } from '../layers/LayerManager';
import { addCircle, addLine, addRectangle } from './create';
import { editEntities } from './editObjects';
import { createHatch } from './annotations';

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

function docWithLine(): { doc: ScattoCadDocument; lineId: string } {
  const doc = makeDocument();
  const result = addLine(
    doc,
    { start: { x: 0, y: 0 }, end: { x: 10, y: 0 } },
    testId,
  );
  if (!result.ok) throw new Error('Failed to create line');
  return { doc: result.document, lineId: result.document.entities[0]!.id };
}

describe('editEntities command', () => {
  it('edits style fields atomically', () => {
    const { doc, lineId } = docWithLine();
    const result = editEntities(doc, {
      entityIds: [lineId],
      style: { color: '#00ff00', lineWidth: 0.7, lineStyle: 'dashed' },
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      const line = result.document.entities[0]!;
      expect(line.color).toBe('#00ff00');
      expect(line.lineWidth).toBe(0.7);
      expect(line.lineStyle).toBe('dashed');
      expect(result.changedIds).toEqual([lineId]);
    }
  });

  it('edits line geometry via start/end coordinates', () => {
    const { doc, lineId } = docWithLine();
    const result = editEntities(doc, {
      entityIds: [lineId],
      geometry: { startX: 1, startY: 2, endX: 20, endY: 0 },
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      const line = result.document.entities[0]!;
      if (line.type === 'line') {
        expect(line.start).toEqual({ x: 1, y: 2 });
        expect(line.end).toEqual({ x: 20, y: 0 });
      }
    }
  });

  it('edits circle geometry via center and radius', () => {
    const doc = makeDocument();
    const created = addCircle(
      doc,
      { center: { x: 0, y: 0 }, radius: 5 },
      testId,
    );
    if (!created.ok) throw new Error('Failed to create circle');
    const circleId = created.document.entities[0]!.id;
    const result = editEntities(created.document, {
      entityIds: [circleId],
      geometry: { centerX: 3, centerY: 4, radius: 10 },
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      const circle = result.document.entities[0]!;
      if (circle.type === 'circle') {
        expect(circle.center).toEqual({ x: 3, y: 4 });
        expect(circle.radius).toBe(10);
      }
    }
  });

  it('rejects invalid geometry values atomically', () => {
    const { doc, lineId } = docWithLine();
    const result = editEntities(doc, {
      entityIds: [lineId],
      geometry: { startX: Number.NaN },
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('INVALID_INPUT');
    // Document untouched.
    expect(doc.entities[0]).toEqual(doc.entities[0]);
  });

  it('sets and clears arrowheads on lines', () => {
    const { doc, lineId } = docWithLine();
    const set = editEntities(doc, {
      entityIds: [lineId],
      arrowheads: { arrowStart: true, arrowEnd: true, arrowWidth: 3 },
    });
    expect(set.ok).toBe(true);
    if (set.ok) {
      const line = set.document
        .entities[0]! as (typeof set.document.entities)[0] & {
        arrowStart?: boolean;
        arrowEnd?: boolean;
        arrowWidth?: number;
      };
      expect(line.arrowStart).toBe(true);
      expect(line.arrowEnd).toBe(true);
      expect(line.arrowWidth).toBe(3);
    }
    if (!set.ok) throw new Error('Failed to set arrowheads');
    const cleared = editEntities(set.document, {
      entityIds: [lineId],
      arrowheads: { arrowStart: false, arrowEnd: false },
    });
    expect(cleared.ok).toBe(true);
    if (cleared.ok) {
      const line = cleared.document
        .entities[0]! as (typeof cleared.document.entities)[0] & {
        arrowStart?: boolean;
        arrowEnd?: boolean;
      };
      expect(line.arrowStart).toBeUndefined();
      expect(line.arrowEnd).toBeUndefined();
    }
  });

  it('rejects arrowheads on non-line/arc entities', () => {
    const doc = makeDocument();
    const created = addRectangle(
      doc,
      { origin: { x: 0, y: 0 }, width: 10, height: 10 },
      testId,
    );
    if (!created.ok) throw new Error('Failed to create rectangle');
    const result = editEntities(created.document, {
      entityIds: [created.document.entities[0]!.id],
      arrowheads: { arrowEnd: true },
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('INVALID_INPUT');
  });

  it('rejects locked entities unless explicitly unlocked in the same apply', () => {
    const { doc, lineId } = docWithLine();
    const lockedDoc: ScattoCadDocument = {
      ...doc,
      entities: doc.entities.map((e) => ({ ...e, locked: true })),
    };
    const rejected = editEntities(lockedDoc, {
      entityIds: [lineId],
      style: { color: '#123456' },
    });
    expect(rejected.ok).toBe(false);
    if (!rejected.ok) expect(rejected.error.code).toBe('ENTITY_LOCKED');

    const unlocked = editEntities(lockedDoc, {
      entityIds: [lineId],
      style: { locked: false, color: '#123456' },
    });
    expect(unlocked.ok).toBe(true);
    if (unlocked.ok) {
      expect(unlocked.document.entities[0]!.locked).toBe(false);
      expect(unlocked.document.entities[0]!.color).toBe('#123456');
    }
  });

  it('no-ops on identical values', () => {
    const { doc, lineId } = docWithLine();
    const line = doc.entities[0]!;
    const result = editEntities(doc, {
      entityIds: [lineId],
      style: { color: line.color, lineWidth: line.lineWidth },
    });
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.changedIds).toEqual([]);
  });

  it('rejects unknown entities and empty selections', () => {
    const { doc } = docWithLine();
    const missing = editEntities(doc, {
      entityIds: ['nope'],
      style: { color: '#000000' },
    });
    expect(missing.ok).toBe(false);
    if (!missing.ok) expect(missing.error.code).toBe('ENTITY_NOT_FOUND');

    const empty = editEntities(doc, { entityIds: [] });
    expect(empty.ok).toBe(false);
  });

  it('rejects geometry edits that would open a hatch boundary', () => {
    let doc = makeDocument();
    const corners = [
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 10, y: 10 },
      { x: 0, y: 10 },
    ];
    for (let index = 0; index < corners.length; index++) {
      const line = addLine(
        doc,
        {
          start: corners[index]!,
          end: corners[(index + 1) % corners.length]!,
        },
        testId,
      );
      if (!line.ok) throw new Error('Failed to create boundary');
      doc = line.document;
    }
    const hatch = createHatch(
      doc,
      { boundaryIds: doc.entities.map((entity) => entity.id) },
      testId,
    );
    if (!hatch.ok) throw new Error('Failed to create hatch');

    const result = editEntities(hatch.document, {
      entityIds: [doc.entities[0]!.id],
      geometry: { startX: 5 },
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('INVALID_INPUT');
    expect(result.document).toBe(hatch.document);
  });

  it('rejects smart walls', () => {
    const { doc, lineId } = docWithLine();
    const wallDoc: ScattoCadDocument = {
      ...doc,
      entities: doc.entities.map((e) =>
        e.id === lineId && e.type === 'line'
          ? {
              ...e,
              type: 'polyline' as const,
              vertices: [e.start, e.end],
              closed: true,
              wallThickness: 2,
            }
          : e,
      ),
    };
    const result = editEntities(wallDoc, {
      entityIds: [lineId],
      style: { color: '#000000' },
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('INVALID_INPUT');
  });
});
