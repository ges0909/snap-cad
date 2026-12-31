import { describe, expect, it } from 'vitest';
import type { ScattoCadDocument } from '../storage/DocumentSchema';
import { createEmptyDocument } from '../layers/LayerManager';
import {
  addLine,
  addMidpointLine,
  addParallelLine,
  addParallelogram,
  addPolygon,
  addRectangle,
} from './create';
import { createHatch, editHatch, fillHatch } from './annotations';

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

describe('polygon command', () => {
  it('addPolygon builds an inscribed regular polygon', () => {
    const doc = makeDocument();
    const result = addPolygon(
      doc,
      { center: { x: 0, y: 0 }, radius: 10, sides: 6 },
      testId,
    );
    expect(result.ok).toBe(true);
    if (result.ok) {
      const entity = result.document.entities[0]!;
      expect(entity.type).toBe('polyline');
      if (entity.type === 'polyline') {
        expect(entity.closed).toBe(true);
        expect(entity.vertices).toHaveLength(6);
        // First vertex at baseAngle 0: (radius, 0).
        expect(entity.vertices[0]!.x).toBeCloseTo(10);
        expect(entity.vertices[0]!.y).toBeCloseTo(0);
        // All vertices on the circle.
        for (const v of entity.vertices) {
          expect(Math.hypot(v.x, v.y)).toBeCloseTo(10);
        }
      }
    }
  });

  it('addPolygon builds a circumscribed polygon with larger circumradius', () => {
    const doc = makeDocument();
    const result = addPolygon(
      doc,
      { center: { x: 0, y: 0 }, radius: 10, sides: 4, inscribed: false },
      testId,
    );
    expect(result.ok).toBe(true);
    if (result.ok) {
      const entity = result.document.entities[0]!;
      if (entity.type === 'polyline') {
        // Circumradius = 10 / cos(pi/4) = 10 * sqrt(2).
        for (const v of entity.vertices) {
          expect(Math.hypot(v.x, v.y)).toBeCloseTo(10 * Math.SQRT2);
        }
      }
    }
  });

  it('addPolygon rejects invalid side counts and radii', () => {
    const doc = makeDocument();
    const fewSides = addPolygon(
      doc,
      { center: { x: 0, y: 0 }, radius: 10, sides: 2 },
      testId,
    );
    expect(fewSides.ok).toBe(false);
    const tooMany = addPolygon(
      doc,
      { center: { x: 0, y: 0 }, radius: 10, sides: 1001 },
      testId,
    );
    expect(tooMany.ok).toBe(false);
    const badRadius = addPolygon(
      doc,
      { center: { x: 0, y: 0 }, radius: 0, sides: 6 },
      testId,
    );
    expect(badRadius.ok).toBe(false);
  });
});

describe('parallelogram command', () => {
  it('addParallelogram computes the fourth corner as A + C - B', () => {
    const doc = makeDocument();
    const result = addParallelogram(
      doc,
      { a: { x: 0, y: 0 }, b: { x: 10, y: 0 }, c: { x: 12, y: 5 } },
      testId,
    );
    expect(result.ok).toBe(true);
    if (result.ok) {
      const entity = result.document.entities[0]!;
      if (entity.type === 'polyline') {
        expect(entity.vertices).toHaveLength(4);
        expect(entity.vertices[3]).toEqual({ x: 2, y: 5 });
        expect(entity.closed).toBe(true);
      }
    }
  });

  it('addParallelogram rejects collinear corners', () => {
    const doc = makeDocument();
    const result = addParallelogram(
      doc,
      { a: { x: 0, y: 0 }, b: { x: 5, y: 0 }, c: { x: 10, y: 0 } },
      testId,
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('INVALID_INPUT');
  });
});

describe('midpoint line command', () => {
  it('addMidpointLine mirrors the line around the center', () => {
    const doc = makeDocument();
    const result = addMidpointLine(
      doc,
      { center: { x: 5, y: 5 }, end: { x: 8, y: 5 } },
      testId,
    );
    expect(result.ok).toBe(true);
    if (result.ok) {
      const entity = result.document.entities[0]!;
      if (entity.type === 'line') {
        expect(entity.start).toEqual({ x: 2, y: 5 });
        expect(entity.end).toEqual({ x: 8, y: 5 });
      }
    }
  });

  it('addMidpointLine rejects coincident center and end', () => {
    const doc = makeDocument();
    const result = addMidpointLine(
      doc,
      { center: { x: 5, y: 5 }, end: { x: 5, y: 5 } },
      testId,
    );
    expect(result.ok).toBe(false);
  });
});

describe('parallel line command', () => {
  it('addParallelLine offsets a source line to the click point side', () => {
    const doc = makeDocument();
    const source = addLine(
      doc,
      { start: { x: 0, y: 0 }, end: { x: 10, y: 0 } },
      testId,
    );
    if (!source.ok) throw new Error('Failed to create source');
    const sourceId = source.document.entities[0]!.id;
    const result = addParallelLine(
      source.document,
      { sourceId, point: { x: 5, y: 3 } },
      testId,
    );
    expect(result.ok).toBe(true);
    if (result.ok) {
      const line = result.document.entities[1]!;
      if (line.type === 'line') {
        expect(line.start.y).toBeCloseTo(3);
        expect(line.end.y).toBeCloseTo(3);
        expect(line.start.x).toBeCloseTo(0);
        expect(line.end.x).toBeCloseTo(10);
      }
    }
  });

  it('addParallelLine rejects points on the source line and non-line sources', () => {
    const doc = makeDocument();
    const source = addLine(
      doc,
      { start: { x: 0, y: 0 }, end: { x: 10, y: 0 } },
      testId,
    );
    if (!source.ok) throw new Error('Failed to create source');
    const sourceId = source.document.entities[0]!.id;
    const onLine = addParallelLine(
      source.document,
      { sourceId, point: { x: 5, y: 0 } },
      testId,
    );
    expect(onLine.ok).toBe(false);

    const rectDoc = makeDocument();
    const rect = addRectangle(
      rectDoc,
      { origin: { x: 0, y: 0 }, width: 10, height: 10 },
      testId,
    );
    if (!rect.ok) throw new Error('Failed to create rectangle');
    const notLine = addParallelLine(
      rect.document,
      { sourceId: rect.document.entities[0]!.id, point: { x: 5, y: 20 } },
      testId,
    );
    expect(notLine.ok).toBe(false);
    if (!notLine.ok) expect(notLine.error.code).toBe('INVALID_REFERENCE');
  });
});

describe('hatch edit command', () => {
  function docWithHatch(
    kind: 'pattern' | 'solid' = 'pattern',
  ): ScattoCadDocument {
    const doc = makeDocument();
    const rect = addRectangle(
      doc,
      { origin: { x: 0, y: 0 }, width: 10, height: 10 },
      testId,
    );
    if (!rect.ok) throw new Error('Failed to create rectangle');
    const hatch = createHatch(
      rect.document,
      { boundaryIds: [rect.document.entities[0]!.id], kind },
      testId,
    );
    if (!hatch.ok) throw new Error('Failed to create hatch');
    return hatch.document;
  }

  it('editHatch updates spacing and angle', () => {
    const doc = docWithHatch();
    const hatchId = doc.hatches![0]!.id;
    const result = editHatch(doc, { hatchId, spacing: 5, angle: Math.PI / 2 });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.document.hatches![0]!.spacing).toBe(5);
      expect(result.document.hatches![0]!.angle).toBeCloseTo(Math.PI / 2);
    }
  });

  it('editHatch keeps solid only while the pattern is unchanged', () => {
    const doc = docWithHatch('solid');
    const hatchId = doc.hatches![0]!.id;
    // Same pattern: stays solid.
    const same = editHatch(doc, { hatchId, spacing: 4 });
    expect(same.ok).toBe(true);
    if (same.ok) expect(same.document.hatches![0]!.kind).toBe('solid');
    // Different pattern: converts to pattern fill.
    const changed = editHatch(doc, { hatchId, patternId: 'cross-45' });
    expect(changed.ok).toBe(true);
    if (changed.ok) {
      expect(changed.document.hatches![0]!.kind).toBe('pattern');
      expect(changed.document.hatches![0]!.pattern).toBe('cross-45');
    }
  });

  it('editHatch no-ops on identical values and rejects unknown patterns', () => {
    const doc = docWithHatch();
    const hatchId = doc.hatches![0]!.id;
    const current = doc.hatches![0]!;
    const noop = editHatch(doc, {
      hatchId,
      spacing: current.spacing,
      angle: current.angle,
    });
    expect(noop.ok).toBe(true);
    if (noop.ok) expect(noop.changedIds).toEqual([]);

    const unknown = editHatch(doc, { hatchId, patternId: 'nope' });
    expect(unknown.ok).toBe(false);
    if (!unknown.ok) expect(unknown.error.code).toBe('INVALID_INPUT');
  });
});
