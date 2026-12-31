import { describe, expect, it } from 'vitest';
import type { ScattoCadDocument } from '../storage/DocumentSchema';
import { createEmptyDocument } from '../layers/LayerManager';
import {
  addArc,
  addCircle,
  addEllipse,
  addLayer,
  addLine,
  addPolyline,
  addRectangle,
} from './create';
import {
  copy,
  duplicateWorkPoints,
  linearDuplicate,
  mirror,
  move,
  offset,
  polarDuplicate,
  remove,
  rotate,
  scale,
  setEntityLock,
  setLayer,
} from './edit';
import {
  addDimensionAligned,
  addDimensionAngular,
  addDimensionAuto,
  addDimensionLinear,
  addDimensionRadial,
  setDimensionText,
  setDimensionTolerance,
} from './dimensions';
import {
  getBounds,
  getDocumentInfo,
  listEntities,
  measure,
  snapPoints,
} from './query';
import { validate } from './validate';

// A deterministic ID generator for tests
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

describe('create commands', () => {
  it('addLine creates a line entity', () => {
    const doc = makeDocument();
    const result = addLine(
      doc,
      { start: { x: 0, y: 0 }, end: { x: 10, y: 10 } },
      testId,
    );
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.document.entities).toHaveLength(1);
      expect(result.document.entities[0]!.type).toBe('line');
      expect(result.changedIds).toHaveLength(1);
    }
  });

  it('addLine rejects non-finite coordinates', () => {
    const doc = makeDocument();
    const result = addLine(
      doc,
      { start: { x: NaN, y: 0 }, end: { x: 10, y: 10 } },
      testId,
    );
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe('NON_FINITE_NUMBER');
    }
  });

  it('addLine rejects on locked layer', () => {
    let doc = makeDocument();
    doc.layers[0]!.locked = true;
    const result = addLine(
      doc,
      { start: { x: 0, y: 0 }, end: { x: 10, y: 10 } },
      testId,
    );
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe('LAYER_LOCKED');
    }
  });

  it('addCircle creates a circle entity', () => {
    const doc = makeDocument();
    const result = addCircle(
      doc,
      { center: { x: 5, y: 5 }, radius: 3 },
      testId,
    );
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.document.entities[0]!.type).toBe('circle');
    }
  });

  it('addCircle rejects non-positive radius', () => {
    const doc = makeDocument();
    const result = addCircle(
      doc,
      { center: { x: 0, y: 0 }, radius: 0 },
      testId,
    );
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe('INVALID_INPUT');
    }
  });

  it('addEllipse creates an ellipse with rotation', () => {
    const doc = makeDocument();
    const result = addEllipse(
      doc,
      {
        center: { x: 5, y: 5 },
        radiusX: 8,
        radiusY: 3,
        rotation: Math.PI / 6,
      },
      testId,
    );
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.document.entities[0]).toMatchObject({
        type: 'ellipse',
        center: { x: 5, y: 5 },
        radiusX: 8,
        radiusY: 3,
        rotation: Math.PI / 6,
      });
    }
  });

  it('addEllipse rejects non-positive radii', () => {
    const doc = makeDocument();
    for (const [radiusX, radiusY] of [
      [0, 3],
      [8, 0],
      [-1, 3],
      [8, -1],
    ] as [number, number][]) {
      const result = addEllipse(
        doc,
        { center: { x: 0, y: 0 }, radiusX, radiusY },
        testId,
      );
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe('INVALID_INPUT');
      }
    }
  });

  it('addEllipse rejects a non-finite rotation', () => {
    const doc = makeDocument();
    const result = addEllipse(
      doc,
      {
        center: { x: 0, y: 0 },
        radiusX: 8,
        radiusY: 3,
        rotation: Infinity,
      },
      testId,
    );
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe('NON_FINITE_NUMBER');
    }
  });

  it('addRectangle creates a rectangle entity', () => {
    const doc = makeDocument();
    const result = addRectangle(
      doc,
      { origin: { x: 0, y: 0 }, width: 10, height: 5 },
      testId,
    );
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.document.entities[0]!.type).toBe('rectangle');
    }
  });

  it('addPolyline creates a polyline entity', () => {
    const doc = makeDocument();
    const result = addPolyline(
      doc,
      {
        vertices: [
          { x: 0, y: 0 },
          { x: 10, y: 0 },
          { x: 10, y: 10 },
        ],
        closed: false,
      },
      testId,
    );
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.document.entities[0]!.type).toBe('polyline');
    }
  });

  it('addPolyline rejects fewer than 2 vertices', () => {
    const doc = makeDocument();
    const result = addPolyline(
      doc,
      { vertices: [{ x: 0, y: 0 }], closed: false },
      testId,
    );
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe('INVALID_INPUT');
    }
  });

  it('addArc creates an arc entity', () => {
    const doc = makeDocument();
    const result = addArc(
      doc,
      {
        center: { x: 0, y: 0 },
        radius: 5,
        startAngle: 0,
        endAngle: Math.PI / 2,
      },
      testId,
    );
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.document.entities[0]!.type).toBe('arc');
    }
  });

  it('addLayer creates a new layer', () => {
    const doc = makeDocument();
    const result = addLayer(doc, { name: 'New Layer' }, testId);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.document.layers).toHaveLength(3);
      expect(result.document.activeLayerId).toBe(result.changedIds[0]);
    }
  });

  it('addLayer rejects empty name', () => {
    const doc = makeDocument();
    const result = addLayer(doc, { name: '  ' }, testId);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe('INVALID_INPUT');
    }
  });

  it('addLayer rejects an invalid line style', () => {
    const doc = makeDocument();
    const result = addLayer(
      doc,
      { name: 'L', lineStyle: 'banana' } as never,
      testId,
    );
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe('INVALID_INPUT');
    }
  });

  it('addLayer rejects a non-positive line width', () => {
    const doc = makeDocument();
    const result = addLayer(doc, { name: 'L', lineWidth: 0 }, testId);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe('INVALID_INPUT');
    }
  });

  it('addLayer rejects a non-finite line width', () => {
    const doc = makeDocument();
    const result = addLayer(doc, { name: 'L', lineWidth: Infinity }, testId);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe('NON_FINITE_NUMBER');
    }
  });

  it('addLayer rejects a non-string color', () => {
    const doc = makeDocument();
    const result = addLayer(doc, { name: 'L', color: 123 } as never, testId);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe('INVALID_INPUT');
    }
  });

  it('addPolyline rejects more than 10000 vertices', () => {
    const doc = makeDocument();
    const vertices = Array.from({ length: 10001 }, (_, i) => ({
      x: i,
      y: 0,
    }));
    const result = addPolyline(doc, { vertices, closed: false }, testId);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe('LIMIT_EXCEEDED');
    }
  });

  it('addPolyline rejects a non-boolean closed flag', () => {
    const doc = makeDocument();
    const result = addPolyline(
      doc,
      {
        vertices: [
          { x: 0, y: 0 },
          { x: 10, y: 0 },
        ],
        closed: 'yes',
      } as never,
      testId,
    );
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe('INVALID_INPUT');
    }
  });

  it('addLine rejects missing or malformed points with INVALID_INPUT', () => {
    const doc = makeDocument();
    const missing = addLine(doc, { end: { x: 10, y: 10 } } as never, testId);
    expect(missing.ok).toBe(false);
    if (!missing.ok) expect(missing.error.code).toBe('INVALID_INPUT');
    const malformed = addLine(
      doc,
      { start: 5, end: { x: 10, y: 10 } } as never,
      testId,
    );
    expect(malformed.ok).toBe(false);
    if (!malformed.ok) expect(malformed.error.code).toBe('INVALID_INPUT');
  });

  it('addPolyline rejects a non-array vertices param', () => {
    const doc = makeDocument();
    const result = addPolyline(
      doc,
      { vertices: 5, closed: false } as never,
      testId,
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('INVALID_INPUT');
  });

  it('addPolyline rejects non-point vertices', () => {
    const doc = makeDocument();
    const result = addPolyline(
      doc,
      { vertices: [null, { x: 1, y: 1 }], closed: false } as never,
      testId,
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('INVALID_INPUT');
  });

  it('addCircle rejects a missing center with INVALID_INPUT', () => {
    const doc = makeDocument();
    const result = addCircle(doc, { radius: 3 } as never, testId);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('INVALID_INPUT');
  });

  it('addArc rejects coincident start and end angles', () => {
    const doc = makeDocument();
    for (const endAngle of [0, Math.PI * 2]) {
      const result = addArc(
        doc,
        {
          center: { x: 0, y: 0 },
          radius: 5,
          startAngle: 0,
          endAngle,
        },
        testId,
      );
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe('INVALID_INPUT');
      }
    }
  });

  it('addArc rejects a non-boolean counterClockwise flag', () => {
    const doc = makeDocument();
    const result = addArc(
      doc,
      {
        center: { x: 0, y: 0 },
        radius: 5,
        startAngle: 0,
        endAngle: Math.PI / 2,
        counterClockwise: 'yes',
      } as never,
      testId,
    );
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe('INVALID_INPUT');
    }
  });
});

describe('edit commands', () => {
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

  function docWithHatchedRectangle(): ScattoCadDocument {
    const doc = makeDocument();
    const result = addRectangle(
      doc,
      { origin: { x: 0, y: 0 }, width: 10, height: 10 },
      testId,
    );
    if (!result.ok) throw new Error('Failed to create test rectangle');
    return {
      ...result.document,
      hatches: [
        {
          id: 'hatch-1',
          type: 'hatch',
          kind: 'solid',
          pattern: 'lines-45',
          spacing: 2,
          angle: Math.PI / 4,
          layerId: result.document.activeLayerId,
          boundaries: [result.document.entities[0]!.id],
        },
      ],
    };
  }

  it('move translates entities', () => {
    const doc = docWithLine();
    const lineId = doc.entities[0]!.id;
    const result = move(doc, {
      entityIds: [lineId],
      delta: { x: 5, y: 3 },
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      const line = result.document.entities[0]!;
      expect(line.type).toBe('line');
      if (line.type === 'line') {
        expect(line.start.x).toBe(5);
        expect(line.start.y).toBe(3);
        expect(line.end.x).toBe(15);
        expect(line.end.y).toBe(3);
      }
    }
  });

  it('move rejects non-existent entity', () => {
    const doc = docWithLine();
    const result = move(doc, {
      entityIds: ['non-existent'],
      delta: { x: 5, y: 3 },
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe('ENTITY_NOT_FOUND');
    }
  });

  it('copy duplicates entities with new IDs', () => {
    const doc = docWithLine();
    const lineId = doc.entities[0]!.id;
    const result = copy(
      doc,
      { entityIds: [lineId], delta: { x: 5, y: 0 } },
      testId,
    );
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.document.entities).toHaveLength(2);
      expect(result.changedIds).toHaveLength(1);
      expect(result.changedIds[0]).not.toBe(lineId);
    }
  });

  it('rotate rotates entities around base point', () => {
    const doc = docWithLine();
    const lineId = doc.entities[0]!.id;
    const result = rotate(doc, {
      entityIds: [lineId],
      basePoint: { x: 0, y: 0 },
      angleRadians: Math.PI / 2,
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      const line = result.document.entities[0]!;
      if (line.type === 'line') {
        // (10, 0) rotated 90° around (0, 0) → (0, 10)
        expect(line.end.x).toBeCloseTo(0, 5);
        expect(line.end.y).toBeCloseTo(10, 5);
      }
    }
  });

  it('scale scales entities around anchor', () => {
    const doc = docWithLine();
    const lineId = doc.entities[0]!.id;
    const result = scale(doc, {
      entityIds: [lineId],
      anchorPoint: { x: 0, y: 0 },
      factor: 2,
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      const line = result.document.entities[0]!;
      if (line.type === 'line') {
        expect(line.end.x).toBe(20);
        expect(line.end.y).toBe(0);
      }
    }
  });

  it('scale rejects non-positive factor', () => {
    const doc = docWithLine();
    const lineId = doc.entities[0]!.id;
    const result = scale(doc, {
      entityIds: [lineId],
      anchorPoint: { x: 0, y: 0 },
      factor: 0,
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe('INVALID_INPUT');
    }
  });

  it('mirror mirrors entities across axis', () => {
    const doc = docWithLine();
    const lineId = doc.entities[0]!.id;
    // Mirror across y-axis (x=0 line)
    const result = mirror(doc, {
      entityIds: [lineId],
      axisPoint1: { x: 0, y: 0 },
      axisPoint2: { x: 0, y: 10 },
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      const line = result.document.entities[0]!;
      if (line.type === 'line') {
        expect(line.start.x).toBe(0);
        expect(line.end.x).toBe(-10);
      }
    }
  });

  it('offset creates offset copies', () => {
    const doc = docWithLine();
    const lineId = doc.entities[0]!.id;
    const result = offset(doc, { entityIds: [lineId], distance: 2 }, testId);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.document.entities).toHaveLength(2);
    }
  });

  it('remove deletes entities', () => {
    const doc = docWithLine();
    const lineId = doc.entities[0]!.id;
    const result = remove(doc, { entityIds: [lineId] });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.document.entities).toHaveLength(0);
    }
  });

  it('remove rejects on locked layer', () => {
    let doc = docWithLine();
    doc.layers[0]!.locked = true;
    const lineId = doc.entities[0]!.id;
    const result = remove(doc, { entityIds: [lineId] });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe('LAYER_LOCKED');
    }
  });

  it('rejects edits to locked entities but allows copy operations', () => {
    const doc = docWithLine();
    const lineId = doc.entities[0]!.id;
    const lockedDoc: ScattoCadDocument = {
      ...doc,
      entities: doc.entities.map((entity) => ({ ...entity, locked: true })),
    };
    const edits = [
      move(lockedDoc, { entityIds: [lineId], delta: { x: 1, y: 2 } }),
      rotate(lockedDoc, {
        entityIds: [lineId],
        basePoint: { x: 0, y: 0 },
        angleRadians: 1,
      }),
      mirror(lockedDoc, {
        entityIds: [lineId],
        axisPoint1: { x: 0, y: 0 },
        axisPoint2: { x: 0, y: 1 },
      }),
      scale(lockedDoc, {
        entityIds: [lineId],
        anchorPoint: { x: 0, y: 0 },
        factor: 2,
      }),
      remove(lockedDoc, { entityIds: [lineId] }),
      setLayer(lockedDoc, {
        entityIds: [lineId],
        layerId: lockedDoc.layers[1]!.id,
      }),
    ];
    for (const result of edits) {
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.error.code).toBe('ENTITY_LOCKED');
      expect(result.document).toBe(lockedDoc);
    }

    const copies = [
      copy(lockedDoc, { entityIds: [lineId], delta: { x: 1, y: 2 } }, testId),
      offset(lockedDoc, { entityIds: [lineId], distance: 2 }, testId),
      linearDuplicate(
        lockedDoc,
        {
          entityIds: [lineId],
          countX: 2,
          countY: 1,
          stepX: 2,
          stepY: 0,
        },
        testId,
      ),
      polarDuplicate(
        lockedDoc,
        {
          entityIds: [lineId],
          center: { x: 0, y: 0 },
          count: 2,
          totalAngleRadians: Math.PI,
          rotateObjects: true,
        },
        testId,
      ),
    ];
    for (const result of copies) {
      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.document.entities).toHaveLength(2);
        expect(result.document.entities[1]).toMatchObject({ locked: true });
      }
    }
  });

  it('sets and clears entity locks atomically and ignores no-ops', () => {
    const doc = docWithLine();
    const lineId = doc.entities[0]!.id;
    const locked = setEntityLock(doc, { entityIds: [lineId], locked: true });
    expect(locked.ok).toBe(true);
    if (!locked.ok) return;
    expect(locked.document.entities[0]).toMatchObject({ locked: true });
    expect(locked.changedIds).toEqual([lineId]);
    expect(doc.entities[0]).not.toMatchObject({ locked: true });

    const repeated = setEntityLock(locked.document, {
      entityIds: [lineId],
      locked: true,
    });
    expect(repeated).toEqual({
      ok: true,
      document: locked.document,
      changedIds: [],
    });

    const unlocked = setEntityLock(locked.document, {
      entityIds: [lineId],
      locked: false,
    });
    expect(unlocked.ok).toBe(true);
    if (unlocked.ok)
      expect(unlocked.document.entities[0]).toMatchObject({ locked: false });

    const missing = setEntityLock(doc, {
      entityIds: [lineId, 'missing'],
      locked: true,
    });
    expect(missing.ok).toBe(false);
    if (!missing.ok) expect(missing.error.code).toBe('ENTITY_NOT_FOUND');
    expect(missing.document).toBe(doc);

    const nonBoolean = setEntityLock(doc, {
      entityIds: [lineId],
      locked: 'false',
    } as never);
    expect(nonBoolean.ok).toBe(false);
    if (!nonBoolean.ok) expect(nonBoolean.error.code).toBe('INVALID_INPUT');
    expect(nonBoolean.document).toBe(doc);
  });

  it('rejects individual locks on smart walls', () => {
    const doc = docWithLine();
    const wallDoc: ScattoCadDocument = {
      ...doc,
      entities: [
        {
          id: 'wall',
          type: 'polyline',
          layerId: doc.layers[0]!.id,
          vertices: [
            { x: 0, y: 0 },
            { x: 10, y: 0 },
            { x: 10, y: 2 },
            { x: 0, y: 2 },
          ],
          closed: true,
          wallThickness: 2,
        },
      ],
    };
    const result = setEntityLock(wallDoc, {
      entityIds: ['wall'],
      locked: true,
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('INVALID_INPUT');
    expect(result.document).toBe(wallDoc);
  });

  function docWithDimensionAndHatch(): ScattoCadDocument {
    const doc = docWithHatchedRectangle();
    const rectId = doc.entities[0]!.id;
    const dimResult = addDimensionLinear(
      doc,
      {
        anchor1: {
          entityId: rectId,
          anchorType: 'corner',
          cornerIndex: 0,
          fallbackPoint: { x: 0, y: 0 },
        },
        anchor2: {
          entityId: rectId,
          anchorType: 'corner',
          cornerIndex: 1,
          fallbackPoint: { x: 10, y: 0 },
        },
        orientation: 'horizontal',
        offsetDistance: 5,
      },
      testId,
    );
    if (!dimResult.ok) throw new Error('Failed to create test dimension');
    return dimResult.document;
  }

  it('setEntityLock locks dimensions and hatches atomically and ignores no-ops', () => {
    const doc = docWithDimensionAndHatch();
    const lineId = doc.entities[0]!.id;
    const dimensionId = doc.dimensions[0]!.id;
    const hatchId = doc.hatches![0]!.id;

    const locked = setEntityLock(doc, {
      entityIds: [lineId],
      dimensionIds: [dimensionId],
      hatchIds: [hatchId],
      locked: true,
    });
    expect(locked.ok).toBe(true);
    if (!locked.ok) return;
    expect(locked.document.entities[0]).toMatchObject({ locked: true });
    expect(locked.document.dimensions[0]).toMatchObject({ locked: true });
    expect(locked.document.hatches![0]).toMatchObject({ locked: true });
    expect(locked.changedIds).toEqual([lineId, dimensionId, hatchId]);

    const repeated = setEntityLock(locked.document, {
      entityIds: [lineId],
      dimensionIds: [dimensionId],
      hatchIds: [hatchId],
      locked: true,
    });
    expect(repeated).toEqual({
      ok: true,
      document: locked.document,
      changedIds: [],
    });

    const unlocked = setEntityLock(locked.document, {
      dimensionIds: [dimensionId],
      hatchIds: [hatchId],
      locked: false,
    });
    expect(unlocked.ok).toBe(true);
    if (!unlocked.ok) return;
    expect(unlocked.document.entities[0]).toMatchObject({ locked: true });
    expect(unlocked.document.dimensions[0]).toMatchObject({ locked: false });
    expect(unlocked.document.hatches![0]).toMatchObject({ locked: false });

    const missingDimension = setEntityLock(doc, {
      dimensionIds: ['nope'],
      locked: true,
    });
    expect(missingDimension.ok).toBe(false);
    if (!missingDimension.ok)
      expect(missingDimension.error.code).toBe('DIMENSION_NOT_FOUND');
    expect(missingDimension.document).toBe(doc);

    const missingHatch = setEntityLock(doc, {
      hatchIds: ['nope'],
      locked: true,
    });
    expect(missingHatch.ok).toBe(false);
    if (!missingHatch.ok)
      expect(missingHatch.error.code).toBe('HATCH_NOT_FOUND');
    expect(missingHatch.document).toBe(doc);

    const empty = setEntityLock(doc, { locked: true });
    expect(empty.ok).toBe(false);
    if (!empty.ok) expect(empty.error.code).toBe('INVALID_INPUT');
  });

  it('setEntityLock locks text annotations and rejects missing texts atomically', () => {
    const doc: ScattoCadDocument = {
      ...docWithDimensionAndHatch(),
      texts: [
        {
          id: 'label',
          type: 'text',
          layerId: 'layer-0',
          position: { x: 1, y: 2 },
          text: 'Room',
          height: 5,
        },
      ],
    };
    const locked = setEntityLock(doc, { textIds: ['label'], locked: true });
    expect(locked.ok).toBe(true);
    if (!locked.ok) return;
    expect(locked.document.texts![0]).toMatchObject({ locked: true });
    expect(locked.changedIds).toEqual(['label']);
    expect(
      setEntityLock(locked.document, { textIds: ['label'], locked: true }),
    ).toEqual({ ok: true, document: locked.document, changedIds: [] });

    const missing = setEntityLock(doc, {
      entityIds: [doc.entities[0]!.id],
      textIds: ['missing'],
      locked: true,
    });
    expect(missing.ok).toBe(false);
    expect(missing.document).toBe(doc);
  });

  it('remove rejects locked dimensions and hatches without partial changes', () => {
    const doc = docWithDimensionAndHatch();
    const lineId = doc.entities[0]!.id;
    const dimensionId = doc.dimensions[0]!.id;
    const hatchId = doc.hatches![0]!.id;
    const lockedDoc: ScattoCadDocument = {
      ...doc,
      dimensions: doc.dimensions.map((dimension) => ({
        ...dimension,
        locked: true,
      })),
      hatches: doc.hatches!.map((hatch) => ({ ...hatch, locked: true })),
    };

    const dimResult = remove(lockedDoc, { dimensionIds: [dimensionId] });
    expect(dimResult.ok).toBe(false);
    if (!dimResult.ok) expect(dimResult.error.code).toBe('ENTITY_LOCKED');
    expect(dimResult.document).toBe(lockedDoc);

    const hatchResult = remove(lockedDoc, { hatchIds: [hatchId] });
    expect(hatchResult.ok).toBe(false);
    if (!hatchResult.ok) expect(hatchResult.error.code).toBe('ENTITY_LOCKED');
    expect(hatchResult.document).toBe(lockedDoc);

    // A mixed selection rejects atomically: the unlocked line stays.
    const mixed = remove(lockedDoc, {
      entityIds: [lineId],
      dimensionIds: [dimensionId],
    });
    expect(mixed.ok).toBe(false);
    if (!mixed.ok) expect(mixed.error.code).toBe('ENTITY_LOCKED');
    expect(mixed.document).toBe(lockedDoc);
  });

  it('setLayer rejects locked dimensions and hatches', () => {
    let doc = docWithDimensionAndHatch();
    const layerResult = addLayer(doc, { name: 'Layer 2' }, testId);
    if (!layerResult.ok) throw new Error('Failed to add layer');
    doc = layerResult.document;
    const targetLayerId = doc.layers[doc.layers.length - 1]!.id;
    const lockedDoc: ScattoCadDocument = {
      ...doc,
      dimensions: doc.dimensions.map((dimension) => ({
        ...dimension,
        locked: true,
      })),
      hatches: doc.hatches!.map((hatch) => ({ ...hatch, locked: true })),
    };

    const dimResult = setLayer(lockedDoc, {
      entityIds: [],
      dimensionIds: [doc.dimensions[0]!.id],
      layerId: targetLayerId,
    });
    expect(dimResult.ok).toBe(false);
    if (!dimResult.ok) expect(dimResult.error.code).toBe('ENTITY_LOCKED');
    expect(dimResult.document).toBe(lockedDoc);

    const hatchResult = setLayer(lockedDoc, {
      entityIds: [],
      hatchIds: [doc.hatches![0]!.id],
      layerId: targetLayerId,
    });
    expect(hatchResult.ok).toBe(false);
    if (!hatchResult.ok) expect(hatchResult.error.code).toBe('ENTITY_LOCKED');
    expect(hatchResult.document).toBe(lockedDoc);
  });

  it('setDimensionText and setDimensionTolerance reject locked dimensions', () => {
    const doc = docWithDimensionAndHatch();
    const dimensionId = doc.dimensions[0]!.id;
    const lockedDoc: ScattoCadDocument = {
      ...doc,
      dimensions: doc.dimensions.map((dimension) => ({
        ...dimension,
        locked: true,
      })),
    };

    const text = setDimensionText(lockedDoc, {
      dimensionId,
      textOverride: 'abc',
    });
    expect(text.ok).toBe(false);
    if (!text.ok) expect(text.error.code).toBe('ENTITY_LOCKED');
    expect(text.document).toBe(lockedDoc);

    const tolerance = setDimensionTolerance(lockedDoc, {
      dimensionId,
      toleranceUpper: 0.1,
    });
    expect(tolerance.ok).toBe(false);
    if (!tolerance.ok) expect(tolerance.error.code).toBe('ENTITY_LOCKED');
    expect(tolerance.document).toBe(lockedDoc);

    const unlocked = setDimensionText(doc, {
      dimensionId,
      textOverride: 'abc',
    });
    expect(unlocked.ok).toBe(true);
  });

  it('setLayer moves entities to another layer', () => {
    let doc = docWithLine();
    // Add a second layer (doc already has geometry + dimensions layers)
    const layerResult = addLayer(doc, { name: 'Layer 2' }, testId);
    if (!layerResult.ok) throw new Error('Failed to add layer');
    doc = layerResult.document;
    const lineId = doc.entities[0]!.id;
    // Find the newly added layer (last one)
    const targetLayerId = doc.layers[doc.layers.length - 1]!.id;

    const result = setLayer(doc, {
      entityIds: [lineId],
      layerId: targetLayerId,
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.document.entities[0]!.layerId).toBe(targetLayerId);
    }
  });

  it('remove deletes hatches and prunes hatches orphaned by entity deletion', () => {
    const doc = docWithHatchedRectangle();
    const rectId = doc.entities[0]!.id;

    const direct = remove(doc, { hatchIds: ['hatch-1'] });
    expect(direct.ok).toBe(true);
    if (direct.ok) {
      expect(direct.document.hatches).toEqual([]);
      expect(direct.document.entities).toHaveLength(1);
      expect(direct.changedIds).toContain('hatch-1');
    }

    const orphaned = remove(doc, { entityIds: [rectId] });
    expect(orphaned.ok).toBe(true);
    if (orphaned.ok) {
      expect(orphaned.document.entities).toHaveLength(0);
      expect(orphaned.document.hatches).toEqual([]);
    }
  });

  it('remove rejects unknown or locked-layer hatches', () => {
    const doc = docWithHatchedRectangle();
    const missing = remove(doc, { hatchIds: ['nope'] });
    expect(missing.ok).toBe(false);
    if (!missing.ok) expect(missing.error.code).toBe('HATCH_NOT_FOUND');

    const lockedDoc: ScattoCadDocument = {
      ...doc,
      layers: doc.layers.map((layer, index) =>
        index === 0 ? { ...layer, locked: true } : layer,
      ),
    };
    const locked = remove(lockedDoc, { hatchIds: ['hatch-1'] });
    expect(locked.ok).toBe(false);
    if (!locked.ok) expect(locked.error.code).toBe('LAYER_LOCKED');
  });

  it('setLayer moves hatches to another layer', () => {
    let doc = docWithHatchedRectangle();
    const layerResult = addLayer(doc, { name: 'Layer 2' }, testId);
    if (!layerResult.ok) throw new Error('Failed to add layer');
    doc = layerResult.document;
    const targetLayerId = doc.layers[doc.layers.length - 1]!.id;

    const result = setLayer(doc, {
      entityIds: [],
      hatchIds: ['hatch-1'],
      layerId: targetLayerId,
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.document.hatches![0]!.layerId).toBe(targetLayerId);
      expect(result.changedIds).toContain('hatch-1');
    }
  });

  it('linearDuplicate creates grid copies', () => {
    const doc = docWithLine();
    const lineId = doc.entities[0]!.id;
    const result = linearDuplicate(
      doc,
      {
        entityIds: [lineId],
        countX: 2,
        countY: 2,
        stepX: 10,
        stepY: 10,
      },
      testId,
    );
    expect(result.ok).toBe(true);
    if (result.ok) {
      // 2x2 grid = 4 positions, minus (0,0) = 3 copies
      expect(result.document.entities).toHaveLength(4);
    }
  });

  it('polarDuplicate creates circular copies', () => {
    const doc = docWithLine();
    const lineId = doc.entities[0]!.id;
    const result = polarDuplicate(
      doc,
      {
        entityIds: [lineId],
        center: { x: 0, y: 0 },
        count: 4,
        totalAngleRadians: Math.PI * 2,
        rotateObjects: true,
      },
      testId,
    );
    expect(result.ok).toBe(true);
    if (result.ok) {
      // count=4 means 3 copies + original = 4 total
      expect(result.document.entities).toHaveLength(4);
    }
  });

  it('linearDuplicate rejects grids over 10000 copies', () => {
    const doc = docWithLine();
    const lineId = doc.entities[0]!.id;
    const result = linearDuplicate(
      doc,
      {
        entityIds: [lineId],
        countX: 101,
        countY: 100,
        stepX: 10,
        stepY: 10,
      },
      testId,
    );
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe('LIMIT_EXCEEDED');
    }
  });

  it('linearDuplicate accepts exactly 10000 copies for one entity', () => {
    const doc = docWithLine();
    const lineId = doc.entities[0]!.id;
    const result = linearDuplicate(
      doc,
      {
        entityIds: [lineId],
        countX: 10001,
        countY: 1,
        stepX: 10,
        stepY: 10,
      },
      testId,
    );
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.data?.entities).toHaveLength(10000);
  });

  it('polarDuplicate rejects more than 10000 actual copies', () => {
    const doc = docWithLine();
    const lineId = doc.entities[0]!.id;
    const result = polarDuplicate(
      doc,
      {
        entityIds: [lineId],
        center: { x: 0, y: 0 },
        count: 10002,
        totalAngleRadians: Math.PI * 2,
        rotateObjects: true,
      },
      testId,
    );
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe('LIMIT_EXCEEDED');
    }
  });

  it('polarDuplicate accepts exactly 10000 copies for one entity', () => {
    const doc = docWithLine();
    const lineId = doc.entities[0]!.id;
    const result = polarDuplicate(
      doc,
      {
        entityIds: [lineId],
        center: { x: 0, y: 0 },
        count: 10001,
        totalAngleRadians: Math.PI * 2,
        rotateObjects: true,
      },
      testId,
    );
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.data?.entities).toHaveLength(10000);
  });

  function docWithTwoLines(): ScattoCadDocument {
    let doc = docWithLine();
    const second = addLine(
      doc,
      { start: { x: 0, y: 5 }, end: { x: 10, y: 5 } },
      testId,
    );
    if (!second.ok) throw new Error('Failed to create second line');
    return second.document;
  }

  it('linearDuplicate caps the total copies across the selection', () => {
    const doc = docWithTwoLines();
    const entityIds = doc.entities.map((entity) => entity.id);
    // 2 entities x 100x100 grid = 19998 actual copies: over the cap.
    const over = linearDuplicate(
      doc,
      { entityIds, countX: 100, countY: 100, stepX: 10, stepY: 10 },
      testId,
    );
    expect(over.ok).toBe(false);
    if (!over.ok) {
      expect(over.error.code).toBe('LIMIT_EXCEEDED');
    }
    // 2 entities x 50x100 grid = 9998 actual copies: under the cap, accepted.
    const atCap = linearDuplicate(
      doc,
      { entityIds, countX: 50, countY: 100, stepX: 10, stepY: 10 },
      testId,
    );
    expect(atCap.ok).toBe(true);
  });

  it('polarDuplicate caps the total copies across the selection', () => {
    const doc = docWithTwoLines();
    const entityIds = doc.entities.map((entity) => entity.id);
    // 2 entities x 6000 = 11998 actual copies: over the cap.
    const over = polarDuplicate(
      doc,
      {
        entityIds,
        center: { x: 0, y: 0 },
        count: 6000,
        totalAngleRadians: Math.PI * 2,
        rotateObjects: true,
      },
      testId,
    );
    expect(over.ok).toBe(false);
    if (!over.ok) {
      expect(over.error.code).toBe('LIMIT_EXCEEDED');
    }
    // 2 entities x 5000 = 9998 actual copies: under the cap, accepted.
    const atCap = polarDuplicate(
      doc,
      {
        entityIds,
        center: { x: 0, y: 0 },
        count: 5000,
        totalAngleRadians: Math.PI * 2,
        rotateObjects: true,
      },
      testId,
    );
    expect(atCap.ok).toBe(true);
  });

  it('linearDuplicate accepts exactly 10000 actual copies at the boundary', () => {
    const doc = docWithTwoLines();
    const entityIds = doc.entities.map((entity) => entity.id);
    // (5001 cells - 1) x 2 entities = 10000 copies: exactly at the cap.
    const atCap = linearDuplicate(
      doc,
      { entityIds, countX: 5001, countY: 1, stepX: 10, stepY: 10 },
      testId,
    );
    expect(atCap.ok).toBe(true);
    if (atCap.ok) expect(atCap.data?.entities).toHaveLength(10000);
    // One more cell: 10002 copies, over the cap.
    const over = linearDuplicate(
      doc,
      { entityIds, countX: 5002, countY: 1, stepX: 10, stepY: 10 },
      testId,
    );
    expect(over.ok).toBe(false);
    if (!over.ok) expect(over.error.code).toBe('LIMIT_EXCEEDED');
  });

  it('polarDuplicate accepts exactly 10000 actual copies at the boundary', () => {
    const doc = docWithTwoLines();
    const entityIds = doc.entities.map((entity) => entity.id);
    // (5001 - 1) x 2 entities = 10000 copies: exactly at the cap.
    const atCap = polarDuplicate(
      doc,
      {
        entityIds,
        center: { x: 0, y: 0 },
        count: 5001,
        totalAngleRadians: Math.PI * 2,
        rotateObjects: true,
      },
      testId,
    );
    expect(atCap.ok).toBe(true);
    if (atCap.ok) expect(atCap.data?.entities).toHaveLength(10000);
    // One more: 10002 copies, over the cap.
    const over = polarDuplicate(
      doc,
      {
        entityIds,
        center: { x: 0, y: 0 },
        count: 5002,
        totalAngleRadians: Math.PI * 2,
        rotateObjects: true,
      },
      testId,
    );
    expect(over.ok).toBe(false);
    if (!over.ok) expect(over.error.code).toBe('LIMIT_EXCEEDED');
  });

  it('linearDuplicate reports ENTITY_NOT_FOUND before LIMIT_EXCEEDED for ghost ids', () => {
    const doc = docWithLine();
    // Ghost id + over-cap grid: the missing entity must be reported, not the cap.
    const ghost = linearDuplicate(
      doc,
      { entityIds: ['ghost'], countX: 101, countY: 100, stepX: 10, stepY: 10 },
      testId,
    );
    expect(ghost.ok).toBe(false);
    if (!ghost.ok) expect(ghost.error.code).toBe('ENTITY_NOT_FOUND');
    // Valid id + over-cap grid still reports LIMIT_EXCEEDED.
    const lineId = doc.entities[0]!.id;
    const over = linearDuplicate(
      doc,
      { entityIds: [lineId], countX: 101, countY: 100, stepX: 10, stepY: 10 },
      testId,
    );
    expect(over.ok).toBe(false);
    if (!over.ok) expect(over.error.code).toBe('LIMIT_EXCEEDED');
    // Empty selection + huge grid: the grid-only guard still rejects.
    const empty = linearDuplicate(
      doc,
      { entityIds: [], countX: 101, countY: 100, stepX: 10, stepY: 10 },
      testId,
    );
    expect(empty.ok).toBe(false);
    if (!empty.ok) expect(empty.error.code).toBe('LIMIT_EXCEEDED');
  });

  it('polarDuplicate reports ENTITY_NOT_FOUND before LIMIT_EXCEEDED for ghost ids', () => {
    const doc = docWithLine();
    const ghost = polarDuplicate(
      doc,
      {
        entityIds: ['ghost'],
        center: { x: 0, y: 0 },
        count: 10001,
        totalAngleRadians: Math.PI * 2,
        rotateObjects: true,
      },
      testId,
    );
    expect(ghost.ok).toBe(false);
    if (!ghost.ok) expect(ghost.error.code).toBe('ENTITY_NOT_FOUND');
    // Valid id + over-cap count still reports LIMIT_EXCEEDED.
    const lineId = doc.entities[0]!.id;
    const over = polarDuplicate(
      doc,
      {
        entityIds: [lineId],
        center: { x: 0, y: 0 },
        count: 10002,
        totalAngleRadians: Math.PI * 2,
        rotateObjects: true,
      },
      testId,
    );
    expect(over.ok).toBe(false);
    if (!over.ok) expect(over.error.code).toBe('LIMIT_EXCEEDED');
    // Empty selection + huge count: the count-only guard still rejects.
    const empty = polarDuplicate(
      doc,
      {
        entityIds: [],
        center: { x: 0, y: 0 },
        count: 10001,
        totalAngleRadians: Math.PI * 2,
        rotateObjects: true,
      },
      testId,
    );
    expect(empty.ok).toBe(false);
    if (!empty.ok) expect(empty.error.code).toBe('LIMIT_EXCEEDED');
  });

  function docWithPolyline(vertexCount: number): ScattoCadDocument {
    const doc = makeDocument();
    const vertices = Array.from({ length: vertexCount }, (_, i) => ({
      x: i,
      y: 0,
    }));
    const result = addPolyline(doc, { vertices, closed: false }, testId);
    if (!result.ok) throw new Error('Failed to create test polyline');
    return result.document;
  }

  it('duplicateWorkPoints counts cloned points per entity type', () => {
    let doc = makeDocument();
    const line = addLine(
      doc,
      { start: { x: 0, y: 0 }, end: { x: 1, y: 1 } },
      testId,
    );
    if (!line.ok) throw new Error('Failed to create line');
    doc = line.document;
    const poly = addPolyline(
      doc,
      {
        vertices: [
          { x: 0, y: 0 },
          { x: 1, y: 0 },
          { x: 2, y: 0 },
        ],
        closed: false,
      },
      testId,
    );
    if (!poly.ok) throw new Error('Failed to create polyline');
    doc = poly.document;
    const rect = addRectangle(
      doc,
      { origin: { x: 0, y: 0 }, width: 1, height: 1 },
      testId,
    );
    if (!rect.ok) throw new Error('Failed to create rectangle');
    doc = rect.document;
    const circle = addCircle(
      doc,
      { center: { x: 0, y: 0 }, radius: 1 },
      testId,
    );
    if (!circle.ok) throw new Error('Failed to create circle');
    doc = circle.document;
    // line 2 + polyline 3 + rectangle 4 + circle 1
    expect(duplicateWorkPoints(doc.entities)).toBe(10);
  });

  it('linearDuplicate rejects work over the point cap', () => {
    const doc = docWithPolyline(10000);
    const polylineId = doc.entities[0]!.id;
    // 9999 copies x 10000 vertices ~ 1e8 point objects: over the work cap,
    // although the copy count (9999) is under MAX_DUPLICATE_COPIES.
    const result = linearDuplicate(
      doc,
      {
        entityIds: [polylineId],
        countX: 100,
        countY: 100,
        stepX: 10,
        stepY: 10,
      },
      testId,
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('LIMIT_EXCEEDED');
  });

  it('polarDuplicate rejects work over the point cap', () => {
    const doc = docWithPolyline(10000);
    const polylineId = doc.entities[0]!.id;
    // 999 copies x 10000 vertices: over the work cap, count cap passes.
    const result = polarDuplicate(
      doc,
      {
        entityIds: [polylineId],
        center: { x: 0, y: 0 },
        count: 1000,
        totalAngleRadians: Math.PI * 2,
        rotateObjects: true,
      },
      testId,
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('LIMIT_EXCEEDED');
  });

  it('duplicate work cap rejects just over the boundary and allows small grids', () => {
    // 10000 copies x 101 vertices = 1010000 points: just over the 1e6 cap.
    const doc = docWithPolyline(101);
    const polylineId = doc.entities[0]!.id;
    const over = linearDuplicate(
      doc,
      {
        entityIds: [polylineId],
        countX: 10001,
        countY: 1,
        stepX: 10,
        stepY: 10,
      },
      testId,
    );
    expect(over.ok).toBe(false);
    if (!over.ok) expect(over.error.code).toBe('LIMIT_EXCEEDED');
    // Same polyline with a small grid: 3 copies x 101 vertices, allowed.
    const small = linearDuplicate(
      doc,
      {
        entityIds: [polylineId],
        countX: 2,
        countY: 2,
        stepX: 10,
        stepY: 10,
      },
      testId,
    );
    expect(small.ok).toBe(true);
    if (small.ok) expect(small.data?.entities).toHaveLength(3);
  });

  it('polarDuplicate rejects a non-boolean rotateObjects flag', () => {
    const doc = docWithLine();
    const lineId = doc.entities[0]!.id;
    for (const rotateObjects of ['false', 0, 1]) {
      const result = polarDuplicate(
        doc,
        {
          entityIds: [lineId],
          center: { x: 0, y: 0 },
          count: 4,
          totalAngleRadians: Math.PI * 2,
          rotateObjects,
        } as never,
        testId,
      );
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.error.code).toBe('INVALID_INPUT');
    }
    // Real booleans still work.
    for (const rotateObjects of [true, false]) {
      const result = polarDuplicate(
        doc,
        {
          entityIds: [lineId],
          center: { x: 0, y: 0 },
          count: 4,
          totalAngleRadians: Math.PI * 2,
          rotateObjects,
        },
        testId,
      );
      expect(result.ok).toBe(true);
    }
  });

  it('setLayer rejects smart walls atomically', () => {
    let doc = docWithLine();
    const layerResult = addLayer(doc, { name: 'Layer 2' }, testId);
    if (!layerResult.ok) throw new Error('Failed to add layer');
    doc = layerResult.document;
    const targetLayerId = doc.layers[doc.layers.length - 1]!.id;
    const lineId = doc.entities[0]!.id;
    const wallDoc: ScattoCadDocument = {
      ...doc,
      entities: [
        ...doc.entities,
        {
          id: 'wall',
          type: 'polyline',
          layerId: doc.layers[0]!.id,
          vertices: [
            { x: 0, y: 0 },
            { x: 10, y: 0 },
            { x: 10, y: 2 },
            { x: 0, y: 2 },
          ],
          closed: true,
          wallThickness: 2,
        },
      ],
    };
    // Wall alone: rejected, document untouched.
    const wallOnly = setLayer(wallDoc, {
      entityIds: ['wall'],
      layerId: targetLayerId,
    });
    expect(wallOnly.ok).toBe(false);
    if (!wallOnly.ok) expect(wallOnly.error.code).toBe('INVALID_INPUT');
    expect(wallOnly.document).toBe(wallDoc);
    // Mixed selection: the whole call is rejected, the plain line stays put.
    const mixed = setLayer(wallDoc, {
      entityIds: [lineId, 'wall'],
      layerId: targetLayerId,
    });
    expect(mixed.ok).toBe(false);
    if (!mixed.ok) expect(mixed.error.code).toBe('INVALID_INPUT');
    expect(mixed.document).toBe(wallDoc);
    // Plain entities still move.
    const plain = setLayer(wallDoc, {
      entityIds: [lineId],
      layerId: targetLayerId,
    });
    expect(plain.ok).toBe(true);
  });

  it('move rejects malformed params with INVALID_INPUT instead of throwing', () => {
    const doc = docWithLine();
    const lineId = doc.entities[0]!.id;
    const missingDelta = move(doc, { entityIds: [lineId] } as never, testId);
    expect(missingDelta.ok).toBe(false);
    if (!missingDelta.ok) {
      expect(missingDelta.error.code).toBe('INVALID_INPUT');
    }
    const badIds = move(
      doc,
      { entityIds: 5, delta: { x: 1, y: 1 } } as never,
      testId,
    );
    expect(badIds.ok).toBe(false);
    if (!badIds.ok) expect(badIds.error.code).toBe('INVALID_INPUT');
  });
});

describe('dimension commands', () => {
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

  it('addDimensionLinear creates a linear dimension', () => {
    const doc = docWithLine();
    const lineId = doc.entities[0]!.id;
    const result = addDimensionLinear(
      doc,
      {
        anchor1: {
          entityId: lineId,
          anchorType: 'endpoint_start',
          fallbackPoint: { x: 0, y: 0 },
        },
        anchor2: {
          entityId: lineId,
          anchorType: 'endpoint_end',
          fallbackPoint: { x: 10, y: 0 },
        },
        orientation: 'horizontal',
        offsetDistance: 5,
      },
      testId,
    );
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.document.dimensions).toHaveLength(1);
      expect(result.document.dimensions[0]!.type).toBe('dimension_linear');
    }
  });

  it('addDimensionLinear rejects missing anchor entity', () => {
    const doc = docWithLine();
    const result = addDimensionLinear(
      doc,
      {
        anchor1: {
          entityId: 'non-existent',
          anchorType: 'endpoint_start',
          fallbackPoint: { x: 0, y: 0 },
        },
        anchor2: {
          entityId: 'non-existent',
          anchorType: 'endpoint_end',
          fallbackPoint: { x: 10, y: 0 },
        },
        orientation: 'horizontal',
        offsetDistance: 5,
      },
      testId,
    );
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe('ENTITY_NOT_FOUND');
    }
  });

  it('addDimensionLinear rejects missing or malformed anchors with INVALID_INPUT', () => {
    const doc = docWithLine();
    const lineId = doc.entities[0]!.id;
    const anchor2 = {
      entityId: lineId,
      anchorType: 'endpoint_end',
      fallbackPoint: { x: 10, y: 0 },
    };
    const missing = addDimensionLinear(
      doc,
      {
        anchor2,
        orientation: 'horizontal',
        offsetDistance: 5,
      } as never,
      testId,
    );
    expect(missing.ok).toBe(false);
    if (!missing.ok) expect(missing.error.code).toBe('INVALID_INPUT');
    const malformed = addDimensionLinear(
      doc,
      {
        anchor1: 5,
        anchor2,
        orientation: 'horizontal',
        offsetDistance: 5,
      } as never,
      testId,
    );
    expect(malformed.ok).toBe(false);
    if (!malformed.ok) expect(malformed.error.code).toBe('INVALID_INPUT');
  });

  it('addDimensionRadial creates a radial dimension', () => {
    let doc = makeDocument();
    const circleResult = addCircle(
      doc,
      { center: { x: 0, y: 0 }, radius: 5 },
      testId,
    );
    if (!circleResult.ok) throw new Error('Failed to create circle');
    doc = circleResult.document;
    const circleId = doc.entities[0]!.id;

    const result = addDimensionRadial(
      doc,
      {
        targetEntityId: circleId,
        mode: 'radius',
        leaderAngle: 0,
        leaderLength: 10,
      },
      testId,
    );
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.document.dimensions[0]!.type).toBe('dimension_radial');
    }
  });

  it('addDimensionRadial rejects non-circle/arc target', () => {
    const doc = docWithLine();
    const lineId = doc.entities[0]!.id;
    const result = addDimensionRadial(
      doc,
      {
        targetEntityId: lineId,
        mode: 'radius',
        leaderAngle: 0,
        leaderLength: 10,
      },
      testId,
    );
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe('INVALID_REFERENCE');
    }
  });

  it('addDimensionAngular creates an angular dimension', () => {
    let doc = makeDocument();
    const line1Result = addLine(
      doc,
      { start: { x: 0, y: 0 }, end: { x: 10, y: 0 } },
      testId,
    );
    if (!line1Result.ok) throw new Error('Failed to create line 1');
    doc = line1Result.document;
    const line2Result = addLine(
      doc,
      { start: { x: 0, y: 0 }, end: { x: 0, y: 10 } },
      testId,
    );
    if (!line2Result.ok) throw new Error('Failed to create line 2');
    doc = line2Result.document;
    const line1Id = doc.entities[0]!.id;
    const line2Id = doc.entities[1]!.id;

    const result = addDimensionAngular(
      doc,
      {
        line1EntityId: line1Id,
        line2EntityId: line2Id,
        arcRadius: 5,
      },
      testId,
    );
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.document.dimensions[0]!.type).toBe('dimension_angular');
    }
  });

  it('addDimensionAuto creates an aligned dimension for a line', () => {
    const doc = docWithLine();
    const lineId = doc.entities[0]!.id;
    const result = addDimensionAuto(doc, { entityId: lineId }, testId);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.document.dimensions[0]!.type).toBe('dimension_aligned');
    }
  });

  it('addDimensionAuto creates a radial dimension for a circle', () => {
    let doc = makeDocument();
    const circleResult = addCircle(
      doc,
      { center: { x: 0, y: 0 }, radius: 5 },
      testId,
    );
    if (!circleResult.ok) throw new Error('Failed to create circle');
    doc = circleResult.document;
    const circleId = doc.entities[0]!.id;

    const result = addDimensionAuto(doc, { entityId: circleId }, testId);
    expect(result.ok).toBe(true);
    if (result.ok) {
      const dim = result.document.dimensions[0]!;
      expect(dim.type).toBe('dimension_radial');
      if (dim.type === 'dimension_radial') {
        expect(dim.mode).toBe('radius');
        expect(dim.leaderLength).toBe(10); // default 2x radius
      }
    }
  });

  it('addDimensionAuto creates an angular dimension for two lines', () => {
    let doc = makeDocument();
    const line1Result = addLine(
      doc,
      { start: { x: 0, y: 0 }, end: { x: 10, y: 0 } },
      testId,
    );
    if (!line1Result.ok) throw new Error('Failed to create line 1');
    doc = line1Result.document;
    const line2Result = addLine(
      doc,
      { start: { x: 0, y: 0 }, end: { x: 0, y: 10 } },
      testId,
    );
    if (!line2Result.ok) throw new Error('Failed to create line 2');
    doc = line2Result.document;
    const line1Id = doc.entities[0]!.id;
    const line2Id = doc.entities[1]!.id;

    const result = addDimensionAuto(
      doc,
      { entityId: line1Id, secondEntityId: line2Id },
      testId,
    );
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.document.dimensions[0]!.type).toBe('dimension_angular');
    }
  });

  it('addDimensionAuto rejects rectangle as ambiguous', () => {
    let doc = makeDocument();
    const rectResult = addRectangle(
      doc,
      { origin: { x: 0, y: 0 }, width: 10, height: 5 },
      testId,
    );
    if (!rectResult.ok) throw new Error('Failed to create rectangle');
    doc = rectResult.document;
    const rectId = doc.entities[0]!.id;

    const result = addDimensionAuto(doc, { entityId: rectId }, testId);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe('INVALID_INPUT');
    }
  });

  it('addDimensionAuto rejects unknown entity', () => {
    const doc = makeDocument();
    const result = addDimensionAuto(doc, { entityId: 'nope' }, testId);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe('ENTITY_NOT_FOUND');
    }
  });

  it('setDimensionText updates text override', () => {
    let doc = docWithLine();
    const lineId = doc.entities[0]!.id;
    const dimResult = addDimensionLinear(
      doc,
      {
        anchor1: {
          entityId: lineId,
          anchorType: 'endpoint_start',
          fallbackPoint: { x: 0, y: 0 },
        },
        anchor2: {
          entityId: lineId,
          anchorType: 'endpoint_end',
          fallbackPoint: { x: 10, y: 0 },
        },
        orientation: 'horizontal',
        offsetDistance: 5,
      },
      testId,
    );
    if (!dimResult.ok) throw new Error('Failed to create dimension');
    doc = dimResult.document;
    const dimId = doc.dimensions[0]!.id;

    const result = setDimensionText(doc, {
      dimensionId: dimId,
      textOverride: 'CUSTOM',
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      const dim = result.document.dimensions[0]!;
      expect('textOverride' in dim && dim.textOverride).toBe('CUSTOM');
    }
  });

  it('setDimensionTolerance updates tolerances', () => {
    let doc = docWithLine();
    const lineId = doc.entities[0]!.id;
    const dimResult = addDimensionLinear(
      doc,
      {
        anchor1: {
          entityId: lineId,
          anchorType: 'endpoint_start',
          fallbackPoint: { x: 0, y: 0 },
        },
        anchor2: {
          entityId: lineId,
          anchorType: 'endpoint_end',
          fallbackPoint: { x: 10, y: 0 },
        },
        orientation: 'horizontal',
        offsetDistance: 5,
      },
      testId,
    );
    if (!dimResult.ok) throw new Error('Failed to create dimension');
    doc = dimResult.document;
    const dimId = doc.dimensions[0]!.id;

    const result = setDimensionTolerance(doc, {
      dimensionId: dimId,
      toleranceUpper: 0.1,
      toleranceLower: -0.1,
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      const dim = result.document.dimensions[0]!;
      expect('toleranceUpper' in dim && dim.toleranceUpper).toBe(0.1);
      expect('toleranceLower' in dim && dim.toleranceLower).toBe(-0.1);
    }
  });

  it('addDimensionLinear rejects an invalid orientation', () => {
    const doc = docWithLine();
    const lineId = doc.entities[0]!.id;
    const result = addDimensionLinear(
      doc,
      {
        anchor1: {
          entityId: lineId,
          anchorType: 'endpoint_start',
          fallbackPoint: { x: 0, y: 0 },
        },
        anchor2: {
          entityId: lineId,
          anchorType: 'endpoint_end',
          fallbackPoint: { x: 10, y: 0 },
        },
        orientation: 'diagonal',
        offsetDistance: 5,
      } as never,
      testId,
    );
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe('INVALID_INPUT');
    }
  });

  it('addDimensionLinear rejects a non-finite anchor fallback point', () => {
    const doc = docWithLine();
    const lineId = doc.entities[0]!.id;
    const result = addDimensionLinear(
      doc,
      {
        anchor1: {
          entityId: lineId,
          anchorType: 'endpoint_start',
          fallbackPoint: { x: NaN, y: 0 },
        },
        anchor2: {
          entityId: lineId,
          anchorType: 'endpoint_end',
          fallbackPoint: { x: 10, y: 0 },
        },
        orientation: 'horizontal',
        offsetDistance: 5,
      },
      testId,
    );
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe('NON_FINITE_NUMBER');
    }
  });

  it('addDimensionLinear rejects an invalid anchor type', () => {
    const doc = docWithLine();
    const lineId = doc.entities[0]!.id;
    const result = addDimensionLinear(
      doc,
      {
        anchor1: {
          entityId: lineId,
          anchorType: 'banana',
          fallbackPoint: { x: 0, y: 0 },
        },
        anchor2: {
          entityId: lineId,
          anchorType: 'endpoint_end',
          fallbackPoint: { x: 10, y: 0 },
        },
        orientation: 'horizontal',
        offsetDistance: 5,
      } as never,
      testId,
    );
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe('INVALID_INPUT');
    }
  });

  it('addDimensionLinear rejects an out-of-range corner index', () => {
    const doc = docWithLine();
    const lineId = doc.entities[0]!.id;
    const result = addDimensionLinear(
      doc,
      {
        anchor1: {
          entityId: lineId,
          anchorType: 'corner',
          cornerIndex: 7,
          fallbackPoint: { x: 0, y: 0 },
        },
        anchor2: {
          entityId: lineId,
          anchorType: 'endpoint_end',
          fallbackPoint: { x: 10, y: 0 },
        },
        orientation: 'horizontal',
        offsetDistance: 5,
      },
      testId,
    );
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe('INVALID_INPUT');
    }
  });

  it('addDimensionRadial rejects an invalid mode', () => {
    let doc = makeDocument();
    const circleResult = addCircle(
      doc,
      { center: { x: 0, y: 0 }, radius: 5 },
      testId,
    );
    if (!circleResult.ok) throw new Error('Failed to create circle');
    doc = circleResult.document;
    const circleId = doc.entities[0]!.id;

    const result = addDimensionRadial(
      doc,
      {
        targetEntityId: circleId,
        mode: 'banana',
        leaderAngle: 0,
        leaderLength: 10,
      } as never,
      testId,
    );
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe('INVALID_INPUT');
    }
  });

  it('addDimensionRadial rejects a negative leader length', () => {
    let doc = makeDocument();
    const circleResult = addCircle(
      doc,
      { center: { x: 0, y: 0 }, radius: 5 },
      testId,
    );
    if (!circleResult.ok) throw new Error('Failed to create circle');
    doc = circleResult.document;
    const circleId = doc.entities[0]!.id;

    const result = addDimensionRadial(
      doc,
      {
        targetEntityId: circleId,
        mode: 'radius',
        leaderAngle: 0,
        leaderLength: -5,
      },
      testId,
    );
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe('INVALID_INPUT');
    }
  });

  it('addDimensionAuto rejects a negative leader length on a circle', () => {
    let doc = makeDocument();
    const circleResult = addCircle(
      doc,
      { center: { x: 0, y: 0 }, radius: 5 },
      testId,
    );
    if (!circleResult.ok) throw new Error('Failed to create circle');
    doc = circleResult.document;
    const circleId = doc.entities[0]!.id;

    const result = addDimensionAuto(
      doc,
      { entityId: circleId, leaderLength: -5 },
      testId,
    );
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe('INVALID_INPUT');
    }
  });

  it('setDimensionText rejects a non-string text override', () => {
    let doc = docWithLine();
    const lineId = doc.entities[0]!.id;
    const dimResult = addDimensionLinear(
      doc,
      {
        anchor1: {
          entityId: lineId,
          anchorType: 'endpoint_start',
          fallbackPoint: { x: 0, y: 0 },
        },
        anchor2: {
          entityId: lineId,
          anchorType: 'endpoint_end',
          fallbackPoint: { x: 10, y: 0 },
        },
        orientation: 'horizontal',
        offsetDistance: 5,
      },
      testId,
    );
    if (!dimResult.ok) throw new Error('Failed to create dimension');
    doc = dimResult.document;
    const dimId = doc.dimensions[0]!.id;

    const result = setDimensionText(doc, {
      dimensionId: dimId,
      textOverride: 42,
    } as never);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe('INVALID_INPUT');
    }
  });
});

describe('query commands', () => {
  function docWithEntities(): ScattoCadDocument {
    let doc = makeDocument();
    const lineResult = addLine(
      doc,
      { start: { x: 0, y: 0 }, end: { x: 10, y: 0 } },
      testId,
    );
    if (!lineResult.ok) throw new Error('Failed');
    doc = lineResult.document;
    const circleResult = addCircle(
      doc,
      { center: { x: 50, y: 50 }, radius: 5 },
      testId,
    );
    if (!circleResult.ok) throw new Error('Failed');
    return circleResult.document;
  }

  it('listEntities filters by type', () => {
    const doc = docWithEntities();
    const lines = listEntities(doc, { type: 'line' });
    expect(lines).toHaveLength(1);
    const circles = listEntities(doc, { type: 'circle' });
    expect(circles).toHaveLength(1);
  });

  it('listEntities filters by layer', () => {
    const doc = docWithEntities();
    const layerId = doc.layers[0]!.id;
    const entities = listEntities(doc, { layerId });
    expect(entities).toHaveLength(2);
  });

  it('getBounds returns bounding box', () => {
    const doc = docWithEntities();
    const bounds = getBounds(doc);
    expect(bounds).not.toBeNull();
    if (bounds) {
      expect(bounds.minX).toBe(0);
      expect(bounds.minY).toBe(0);
      expect(bounds.maxX).toBe(55);
      expect(bounds.maxY).toBe(55);
    }
  });

  it('measure computes distance and angle', () => {
    const doc = makeDocument();
    const result = measure(doc, {
      point1: { x: 0, y: 0 },
      point2: { x: 3, y: 4 },
    });
    expect(result.distance).toBe(5);
    expect(result.angleRadians).toBeCloseTo(Math.atan2(4, 3), 5);
  });

  it('snapPoints finds nearby snap points', () => {
    const doc = docWithEntities();
    const points = snapPoints(doc, {
      near: { x: 0, y: 0 },
      radius: 5,
    });
    expect(points.length).toBeGreaterThan(0);
    // Should find the line start point at (0,0)
    const found = points.some((p) => p.point.x === 0 && p.point.y === 0);
    expect(found).toBe(true);
  });

  it('getDocumentInfo returns document summary', () => {
    const doc = docWithEntities();
    const info = getDocumentInfo(doc);
    expect(info.entityCount).toBe(2);
    expect(info.layerCount).toBe(2);
    expect(info.units).toBe('mm');
  });
});

describe('validate command', () => {
  it('validate returns valid for clean document', () => {
    let doc = makeDocument();
    const lineResult = addLine(
      doc,
      { start: { x: 0, y: 0 }, end: { x: 10, y: 0 } },
      testId,
    );
    if (!lineResult.ok) throw new Error('Failed');
    doc = lineResult.document;

    const result = validate(doc);
    expect(result.valid).toBe(true);
    expect(result.issues).toHaveLength(0);
  });

  it('validate reports open polyline contour', () => {
    let doc = makeDocument();
    const polyResult = addPolyline(
      doc,
      {
        vertices: [
          { x: 0, y: 0 },
          { x: 10, y: 0 },
          { x: 10, y: 10 },
        ],
        closed: false,
      },
      testId,
    );
    if (!polyResult.ok) throw new Error('Failed');
    doc = polyResult.document;

    const result = validate(doc);
    const openContour = result.issues.find((i) => i.type === 'open_contour');
    expect(openContour).toBeDefined();
  });

  it('validate reports entity on locked layer', () => {
    let doc = makeDocument();
    const lineResult = addLine(
      doc,
      { start: { x: 0, y: 0 }, end: { x: 10, y: 0 } },
      testId,
    );
    if (!lineResult.ok) throw new Error('Failed');
    doc = lineResult.document;
    doc.layers[0]!.locked = true;

    const result = validate(doc);
    const lockedIssue = result.issues.find(
      (i) => i.type === 'entity_on_locked_layer',
    );
    expect(lockedIssue).toBeDefined();
  });

  it('validate reports dangling dimension reference', () => {
    let doc = makeDocument();
    const lineResult = addLine(
      doc,
      { start: { x: 0, y: 0 }, end: { x: 10, y: 0 } },
      testId,
    );
    if (!lineResult.ok) throw new Error('Failed');
    doc = lineResult.document;
    const lineId = doc.entities[0]!.id;

    const dimResult = addDimensionLinear(
      doc,
      {
        anchor1: {
          entityId: lineId,
          anchorType: 'endpoint_start',
          fallbackPoint: { x: 0, y: 0 },
        },
        anchor2: {
          entityId: lineId,
          anchorType: 'endpoint_end',
          fallbackPoint: { x: 10, y: 0 },
        },
        orientation: 'horizontal',
        offsetDistance: 5,
      },
      testId,
    );
    if (!dimResult.ok) throw new Error('Failed');
    doc = dimResult.document;

    // Delete the line, leaving the dimension dangling
    doc.entities = [];

    const result = validate(doc);
    const danglingIssue = result.issues.find(
      (i) => i.type === 'dangling_dimension_reference',
    );
    expect(danglingIssue).toBeDefined();
  });
});
