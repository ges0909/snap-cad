import { describe, expect, it } from 'vitest';
import type { ScattoCadDocument } from '../storage/DocumentSchema';
import { createEmptyDocument } from '../layers/LayerManager';
import { addArc, addCircle, addLine } from './create';
import {
  addDimensionArcLength,
  addDimensionBalloon,
  addDimensionCenterLine,
  addDimensionLinear,
  addDimensionPerpendicularBaseline,
  addDimensionPerpendicularChain,
  setBalloonText,
} from './dimensions';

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

describe('arc length dimension command', () => {
  it('addDimensionArcLength creates a full-arc dimension on an arc', () => {
    const doc = makeDocument();
    const arc = addArc(
      doc,
      {
        center: { x: 0, y: 0 },
        radius: 10,
        startAngle: 0,
        endAngle: Math.PI / 2,
      },
      testId,
    );
    if (!arc.ok) throw new Error('Failed to create arc');
    const result = addDimensionArcLength(
      arc.document,
      { targetEntityId: arc.document.entities[0]!.id, arcOffset: 5 },
      testId,
    );
    expect(result.ok).toBe(true);
    if (result.ok) {
      const dim = result.document.dimensions[0]!;
      expect(dim.type).toBe('dimension_arcLength');
      if (dim.type === 'dimension_arcLength') {
        expect(dim.arcOffset).toBe(5);
      }
    }
  });

  it('addDimensionArcLength rejects non-arc targets and negative offsets', () => {
    const doc = makeDocument();
    const circle = addCircle(
      doc,
      { center: { x: 0, y: 0 }, radius: 10 },
      testId,
    );
    if (!circle.ok) throw new Error('Failed to create circle');
    const circleId = circle.document.entities[0]!.id;
    const wrongType = addDimensionArcLength(
      circle.document,
      { targetEntityId: circleId, arcOffset: 5 },
      testId,
    );
    expect(wrongType.ok).toBe(false);
    if (!wrongType.ok) expect(wrongType.error.code).toBe('INVALID_REFERENCE');

    const arcDoc = makeDocument();
    const arc = addArc(
      arcDoc,
      { center: { x: 0, y: 0 }, radius: 10, startAngle: 0, endAngle: 1 },
      testId,
    );
    if (!arc.ok) throw new Error('Failed to create arc');
    const negative = addDimensionArcLength(
      arc.document,
      { targetEntityId: arc.document.entities[0]!.id, arcOffset: -1 },
      testId,
    );
    expect(negative.ok).toBe(false);
    if (!negative.ok) expect(negative.error.code).toBe('INVALID_INPUT');
  });
});

describe('center line dimension command', () => {
  it('addDimensionCenterLine creates a center-style dimension on a circle', () => {
    const doc = makeDocument();
    const circle = addCircle(
      doc,
      { center: { x: 5, y: 5 }, radius: 10 },
      testId,
    );
    if (!circle.ok) throw new Error('Failed to create circle');
    const result = addDimensionCenterLine(
      circle.document,
      { targetEntityId: circle.document.entities[0]!.id, threadSymbol: true },
      testId,
    );
    expect(result.ok).toBe(true);
    if (result.ok) {
      const dim = result.document.dimensions[0]!;
      expect(dim.type).toBe('dimension_centerLine');
      if (dim.type === 'dimension_centerLine') {
        expect(dim.lineStyle).toBe('center');
        expect(dim.threadSymbol).toBe(true);
        expect(dim.overlap).toBeCloseTo(3); // 3 mm in mm documents
      }
    }
  });

  it('addDimensionCenterLine rejects thread symbols on arcs', () => {
    const doc = makeDocument();
    const arc = addArc(
      doc,
      { center: { x: 0, y: 0 }, radius: 10, startAngle: 0, endAngle: 1 },
      testId,
    );
    if (!arc.ok) throw new Error('Failed to create arc');
    const result = addDimensionCenterLine(
      arc.document,
      { targetEntityId: arc.document.entities[0]!.id, threadSymbol: true },
      testId,
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('INVALID_INPUT');
  });
});

describe('balloon dimension command', () => {
  it('addDimensionBalloon attaches a frame to an associative anchor', () => {
    const doc = makeDocument();
    const line = addLine(
      doc,
      { start: { x: 0, y: 0 }, end: { x: 10, y: 0 } },
      testId,
    );
    if (!line.ok) throw new Error('Failed to create line');
    const lineId = line.document.entities[0]!.id;
    const result = addDimensionBalloon(
      line.document,
      {
        anchor: {
          entityId: lineId,
          anchorType: 'midpoint',
          fallbackPoint: { x: 5, y: 0 },
        },
        point: { x: 5, y: 20 },
        text: 'A',
        width: 8,
      },
      testId,
    );
    expect(result.ok).toBe(true);
    if (result.ok) {
      const dim = result.document.dimensions[0]!;
      expect(dim.type).toBe('dimension_balloon');
      if (dim.type === 'dimension_balloon') {
        expect(dim.text).toBe('A');
        expect(dim.width).toBe(8);
        expect(dim.balloonPoint).toEqual({ x: 5, y: 20 });
      }
    }
  });

  it('setBalloonText updates balloon labels and no-ops on equal text', () => {
    const line = addLine(
      makeDocument(),
      { start: { x: 0, y: 0 }, end: { x: 10, y: 0 } },
      testId,
    );
    if (!line.ok) throw new Error('Failed to create line');
    const lineId = line.document.entities[0]!.id;
    const created = addDimensionBalloon(
      line.document,
      {
        anchor: {
          entityId: lineId,
          anchorType: 'midpoint',
          fallbackPoint: { x: 5, y: 0 },
        },
        point: { x: 5, y: 20 },
        text: 'A',
        width: 8,
      },
      testId,
    );
    if (!created.ok) throw new Error('Failed to create balloon');
    const dimensionId = created.document.dimensions[0]!.id;

    const explicit = setBalloonText(created.document, {
      dimensionId,
      text: 'B',
    });
    expect(explicit.ok).toBe(true);
    if (!explicit.ok) return;
    expect(explicit.changedIds).toEqual([dimensionId]);
    expect(explicit.document.dimensions[0]).toMatchObject({ text: 'B' });
    const repeated = setBalloonText(explicit.document, {
      dimensionId,
      text: 'B',
    });
    expect(repeated).toEqual({
      ok: true,
      document: explicit.document,
      changedIds: [],
    });

    const multiline = setBalloonText(created.document, {
      dimensionId,
      text: 'A\nB',
    });
    expect(multiline.ok).toBe(false);
    if (!multiline.ok) expect(multiline.error.code).toBe('INVALID_INPUT');

    const lockedDocument: ScattoCadDocument = {
      ...created.document,
      dimensions: created.document.dimensions.map((dimension) => ({
        ...dimension,
        locked: true,
      })),
    };
    const locked = setBalloonText(lockedDocument, { dimensionId, text: 'B' });
    expect(locked.ok).toBe(false);
    if (!locked.ok) expect(locked.error.code).toBe('ENTITY_LOCKED');

    const hiddenDocument: ScattoCadDocument = {
      ...created.document,
      layers: created.document.layers.map((layer) =>
        layer.id === created.document.dimensions[0]!.layerId
          ? { ...layer, visible: false }
          : layer,
      ),
    };
    const hidden = setBalloonText(hiddenDocument, { dimensionId, text: 'B' });
    expect(hidden.ok).toBe(false);
    if (!hidden.ok) expect(hidden.error.code).toBe('LAYER_HIDDEN');
  });

  it('setBalloonText rejects non-balloon dimensions', () => {
    const line = addLine(
      makeDocument(),
      { start: { x: 0, y: 0 }, end: { x: 10, y: 0 } },
      testId,
    );
    if (!line.ok) throw new Error('Failed to create line');
    const lineId = line.document.entities[0]!.id;
    const created = addDimensionLinear(
      line.document,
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
    if (!created.ok) throw new Error('Failed to create dimension');
    const result = setBalloonText(created.document, {
      dimensionId: created.document.dimensions[0]!.id,
      text: 'X',
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('INVALID_INPUT');
    expect(result.document).toBe(created.document);
  });

  it('addDimensionBalloon rejects degenerate placements and bad widths', () => {
    const doc = makeDocument();
    const line = addLine(
      doc,
      { start: { x: 0, y: 0 }, end: { x: 10, y: 0 } },
      testId,
    );
    if (!line.ok) throw new Error('Failed to create line');
    const lineId = line.document.entities[0]!.id;
    const anchor = {
      entityId: lineId,
      anchorType: 'midpoint' as const,
      fallbackPoint: { x: 5, y: 0 },
    };
    const onAnchor = addDimensionBalloon(
      line.document,
      { anchor, point: { x: 5, y: 0 } },
      testId,
    );
    expect(onAnchor.ok).toBe(false);
    if (!onAnchor.ok) expect(onAnchor.error.code).toBe('INVALID_INPUT');

    const badWidth = addDimensionBalloon(
      line.document,
      { anchor, point: { x: 5, y: 20 }, width: 0 },
      testId,
    );
    expect(badWidth.ok).toBe(false);
    if (!badWidth.ok) expect(badWidth.error.code).toBe('INVALID_INPUT');
  });
});

describe('perpendicular baseline dimension command', () => {
  function docWithBaseline(): ScattoCadDocument {
    const doc = makeDocument();
    const line = addLine(
      doc,
      { start: { x: 0, y: 0 }, end: { x: 100, y: 0 } },
      testId,
    );
    if (!line.ok) throw new Error('Failed to create baseline');
    return line.document;
  }

  it('addDimensionPerpendicularBaseline measures the lot distance', () => {
    const doc = docWithBaseline();
    const baselineId = doc.entities[0]!.id;
    const target = addLine(
      doc,
      { start: { x: 30, y: 40 }, end: { x: 30, y: 50 } },
      testId,
    );
    if (!target.ok) throw new Error('Failed to create target');
    const targetId = target.document.entities[0]!.id;
    const result = addDimensionPerpendicularBaseline(
      target.document,
      {
        baselineEntityId: baselineId,
        basePoint: { x: 10, y: 0 },
        targetAnchor: {
          entityId: targetId,
          anchorType: 'endpoint_start',
          fallbackPoint: { x: 30, y: 40 },
        },
      },
      testId,
    );
    expect(result.ok).toBe(true);
    if (result.ok) {
      const dim = result.document.dimensions[0]!;
      expect(dim.type).toBe('dimension_perpendicularBaseline');
      if (dim.type === 'dimension_perpendicularBaseline') {
        expect(dim.baselineEntityId).toBe(baselineId);
        expect(dim.anchor1.anchorType).toBe('line_parameter');
        // Default stacking offset: 10 mm spacing, positive side.
        expect(dim.offsetDistance).toBeCloseTo(10);
      }
    }
  });

  it('addDimensionPerpendicularBaseline rejects targets on the baseline', () => {
    const doc = docWithBaseline();
    const baselineId = doc.entities[0]!.id;
    const target = addLine(
      doc,
      { start: { x: 30, y: 0 }, end: { x: 30, y: 10 } },
      testId,
    );
    if (!target.ok) throw new Error('Failed to create target');
    const result = addDimensionPerpendicularBaseline(
      target.document,
      {
        baselineEntityId: baselineId,
        basePoint: { x: 10, y: 0 },
        targetAnchor: {
          entityId: target.document.entities[1]!.id,
          anchorType: 'endpoint_start',
          fallbackPoint: { x: 30, y: 0 },
        },
      },
      testId,
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('INVALID_INPUT');
  });
});

describe('perpendicular chain dimension command', () => {
  it('addDimensionPerpendicularChain creates segments with chained anchors', () => {
    const doc = makeDocument();
    const baseline = addLine(
      doc,
      { start: { x: 0, y: 0 }, end: { x: 100, y: 0 } },
      testId,
    );
    if (!baseline.ok) throw new Error('Failed to create baseline');
    const baselineId = baseline.document.entities[0]!.id;
    const target = addLine(
      baseline.document,
      { start: { x: 30, y: 40 }, end: { x: 60, y: 70 } },
      testId,
    );
    if (!target.ok) throw new Error('Failed to create target');
    const [targetId] = target.document.entities.slice(1).map((e) => e.id);

    // Segment 0: line_parameter anchor on the baseline -> target start.
    const first = addDimensionPerpendicularChain(
      target.document,
      {
        baselineEntityId: baselineId,
        anchor1: {
          entityId: baselineId,
          anchorType: 'line_parameter',
          lineParameter: 0.1,
          fallbackPoint: { x: 10, y: 0 },
        },
        anchor2: {
          entityId: targetId!,
          anchorType: 'endpoint_start',
          fallbackPoint: { x: 30, y: 40 },
        },
        chainSegmentIndex: 0,
      },
      testId,
    );
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    const dim = first.document.dimensions[0]!;
    expect(dim.type).toBe('dimension_perpendicularChain');
    if (dim.type === 'dimension_perpendicularChain') {
      expect(dim.chainSegmentIndex).toBe(0);
      expect(dim.offsetDistance).toBeCloseTo(10);
    }

    // Segment 1: anchor1 is the previous anchor2.
    const second = addDimensionPerpendicularChain(
      first.document,
      {
        baselineEntityId: baselineId,
        anchor1: {
          entityId: targetId!,
          anchorType: 'endpoint_start',
          fallbackPoint: { x: 30, y: 40 },
        },
        anchor2: {
          entityId: targetId!,
          anchorType: 'endpoint_end',
          fallbackPoint: { x: 60, y: 70 },
        },
        chainSegmentIndex: 1,
        offsetDistance: 10,
      },
      testId,
    );
    expect(second.ok).toBe(true);
    if (second.ok) {
      expect(second.document.dimensions).toHaveLength(2);
    }
  });

  it('addDimensionPerpendicularChain rejects invalid first anchors and zero segments', () => {
    const doc = makeDocument();
    const baseline = addLine(
      doc,
      { start: { x: 0, y: 0 }, end: { x: 100, y: 0 } },
      testId,
    );
    if (!baseline.ok) throw new Error('Failed to create baseline');
    const baselineId = baseline.document.entities[0]!.id;
    const target = addLine(
      baseline.document,
      { start: { x: 30, y: 40 }, end: { x: 60, y: 40 } },
      testId,
    );
    if (!target.ok) throw new Error('Failed to create target');
    const targetId = target.document.entities[1]!.id;

    // Segment 0 without a line_parameter anchor1 on the baseline.
    const badAnchor = addDimensionPerpendicularChain(
      target.document,
      {
        baselineEntityId: baselineId,
        anchor1: {
          entityId: targetId,
          anchorType: 'endpoint_start',
          fallbackPoint: { x: 30, y: 40 },
        },
        anchor2: {
          entityId: targetId,
          anchorType: 'endpoint_end',
          fallbackPoint: { x: 60, y: 40 },
        },
        chainSegmentIndex: 0,
      },
      testId,
    );
    expect(badAnchor.ok).toBe(false);
    if (!badAnchor.ok) expect(badAnchor.error.code).toBe('INVALID_INPUT');

    // Zero perpendicular length (both points at the same lot coordinate).
    const zeroSegment = addDimensionPerpendicularChain(
      target.document,
      {
        baselineEntityId: baselineId,
        anchor1: {
          entityId: baselineId,
          anchorType: 'line_parameter',
          lineParameter: 0.3,
          fallbackPoint: { x: 30, y: 0 },
        },
        anchor2: {
          entityId: targetId,
          anchorType: 'endpoint_start',
          fallbackPoint: { x: 30, y: 0 },
        },
        chainSegmentIndex: 0,
      },
      testId,
    );
    expect(zeroSegment.ok).toBe(false);
    if (!zeroSegment.ok) expect(zeroSegment.error.code).toBe('INVALID_INPUT');
  });
});

describe('arc length sub-arc command', () => {
  function docWithArc(): { doc: ScattoCadDocument; arcId: string } {
    const doc = makeDocument();
    const arc = addArc(
      doc,
      {
        center: { x: 0, y: 0 },
        radius: 10,
        startAngle: 0,
        endAngle: Math.PI,
      },
      testId,
    );
    if (!arc.ok) throw new Error('Failed to create arc');
    return { doc: arc.document, arcId: arc.document.entities[0]!.id };
  }

  it('stores sub-arc picks as absolute world angles', () => {
    const { doc, arcId } = docWithArc();
    const result = addDimensionArcLength(
      doc,
      {
        targetEntityId: arcId,
        arcOffset: 5,
        startAngle: 0,
        midAngle: Math.PI / 4,
        endAngle: Math.PI / 2,
      },
      testId,
    );
    expect(result.ok).toBe(true);
    if (result.ok) {
      const dim = result.document.dimensions[0]!;
      if (dim.type === 'dimension_arcLength') {
        expect(dim.startAngle).toBe(0);
        expect(dim.midAngle).toBeCloseTo(Math.PI / 4);
        expect(dim.endAngle).toBeCloseTo(Math.PI / 2);
      }
    }
  });

  it('rejects partial angle sets and degenerate picks', () => {
    const { doc, arcId } = docWithArc();
    const partial = addDimensionArcLength(
      doc,
      { targetEntityId: arcId, arcOffset: 5, startAngle: 0, midAngle: 1 },
      testId,
    );
    expect(partial.ok).toBe(false);
    if (!partial.ok) expect(partial.error.code).toBe('INVALID_INPUT');

    // Mid angle coincident with the start angle is degenerate.
    const degenerate = addDimensionArcLength(
      doc,
      {
        targetEntityId: arcId,
        arcOffset: 5,
        startAngle: 0,
        midAngle: 0,
        endAngle: Math.PI / 2,
      },
      testId,
    );
    expect(degenerate.ok).toBe(false);
    if (!degenerate.ok) expect(degenerate.error.code).toBe('INVALID_INPUT');

    const nonFinite = addDimensionArcLength(
      doc,
      {
        targetEntityId: arcId,
        arcOffset: 5,
        startAngle: Number.NaN,
        midAngle: 1,
        endAngle: 2,
      },
      testId,
    );
    expect(nonFinite.ok).toBe(false);
    if (!nonFinite.ok) expect(nonFinite.error.code).toBe('NON_FINITE_NUMBER');
  });

  it('rejects sub-arc angles outside the target arc sweep', () => {
    // Arc spans 0..pi; end angle 3pi/2 lies outside that sweep.
    const { doc, arcId } = docWithArc();
    const result = addDimensionArcLength(
      doc,
      {
        targetEntityId: arcId,
        arcOffset: 5,
        startAngle: 0,
        midAngle: Math.PI / 4,
        endAngle: (3 * Math.PI) / 2,
      },
      testId,
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('INVALID_INPUT');
  });

  it('accepts sub-arc picks on a clockwise arc', () => {
    const doc = makeDocument();
    const arc = addArc(
      doc,
      {
        center: { x: 0, y: 0 },
        radius: 10,
        startAngle: 0,
        endAngle: Math.PI / 2,
        counterClockwise: false,
      },
      testId,
    );
    if (!arc.ok) throw new Error('Failed to create arc');
    const arcId = arc.document.entities[0]!.id;
    // Clockwise arc from 0 to pi/2 sweeps the long way (3pi/2).
    const result = addDimensionArcLength(
      arc.document,
      {
        targetEntityId: arcId,
        arcOffset: 5,
        startAngle: 0,
        midAngle: (7 * Math.PI) / 4,
        endAngle: (3 * Math.PI) / 2,
      },
      testId,
    );
    expect(result.ok).toBe(true);
  });
});
