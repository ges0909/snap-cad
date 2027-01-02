import { describe, expect, it } from 'vitest';
import type { ScattoCadDocument } from '../storage/DocumentSchema';
import {
  createDefaultLayer,
  createEmptyDocument,
} from '../layers/LayerManager';
import { addLine } from './create';
import {
  deleteLayer,
  reorderLayer,
  setActiveLayer,
  updateLayer,
} from './layers';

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

/** Adds a third layer so reorder/delete have room to work. */
function withExtraLayer(doc: ScattoCadDocument): ScattoCadDocument {
  const extra = { ...createDefaultLayer('layer-extra'), name: 'Extra' };
  return { ...doc, layers: [...doc.layers, extra] };
}

describe('updateLayer command', () => {
  it('renames and restyles a layer', () => {
    const doc = makeDocument();
    const layerId = doc.layers[0]!.id;
    const result = updateLayer(doc, {
      layerId,
      name: 'Walls',
      color: '#ff0000',
      lineWidth: 0.5,
      lineStyle: 'dashed',
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      const layer = result.document.layers.find((l) => l.id === layerId)!;
      expect(layer.name).toBe('Walls');
      expect(layer.color).toBe('#ff0000');
      expect(layer.lineWidth).toBe(0.5);
      expect(layer.lineStyle).toBe('dashed');
      expect(result.changedIds).toEqual([layerId]);
    }
  });

  it('no-ops on identical values', () => {
    const doc = makeDocument();
    const layer = doc.layers[0]!;
    const result = updateLayer(doc, {
      layerId: layer.id,
      name: layer.name,
      color: layer.color,
    });
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.changedIds).toEqual([]);
  });

  it('rejects unknown layers and invalid values', () => {
    const doc = makeDocument();
    const missing = updateLayer(doc, { layerId: 'nope', name: 'X' });
    expect(missing.ok).toBe(false);
    if (!missing.ok) expect(missing.error.code).toBe('LAYER_NOT_FOUND');

    const emptyName = updateLayer(doc, {
      layerId: doc.layers[0]!.id,
      name: '  ',
    });
    expect(emptyName.ok).toBe(false);

    const badStyle = updateLayer(doc, {
      layerId: doc.layers[0]!.id,
      lineStyle: 'wiggly' as never,
    });
    expect(badStyle.ok).toBe(false);
  });

  it('rejects embedded CR and LF in layer names', () => {
    const doc = makeDocument();
    for (const name of ['Bad\rName', 'Bad\nName']) {
      const result = updateLayer(doc, {
        layerId: doc.layers[0]!.id,
        name,
      });
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe('INVALID_INPUT');
        expect(result.document).toBe(doc);
      }
    }
  });

  it('moves the active layer off a layer that becomes locked or hidden', () => {
    const doc = withExtraLayer(makeDocument());
    const activeId = doc.activeLayerId;
    const locked = updateLayer(doc, { layerId: activeId, locked: true });
    expect(locked.ok).toBe(true);
    if (locked.ok) {
      expect(locked.document.activeLayerId).not.toBe(activeId);
      const next = locked.document.layers.find(
        (l) => l.id === locked.document.activeLayerId,
      )!;
      expect(next.locked).toBe(false);
      expect(next.visible).toBe(true);
    }

    const hidden = updateLayer(doc, { layerId: activeId, visible: false });
    expect(hidden.ok).toBe(true);
    if (hidden.ok) expect(hidden.document.activeLayerId).not.toBe(activeId);
  });
});

describe('deleteLayer command', () => {
  it('deletes a layer and reassigns its entities', () => {
    let doc = withExtraLayer(makeDocument());
    const extraId = 'layer-extra';
    const line = addLine(
      { ...doc, activeLayerId: extraId },
      { start: { x: 0, y: 0 }, end: { x: 10, y: 0 } },
      testId,
    );
    if (!line.ok) throw new Error('Failed to create line');
    doc = line.document;
    expect(doc.entities[0]!.layerId).toBe(extraId);

    const result = deleteLayer(doc, { layerId: extraId });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.document.layers.some((l) => l.id === extraId)).toBe(false);
      expect(result.document.entities[0]!.layerId).not.toBe(extraId);
      expect(result.changedIds).toContain(extraId);
      expect(result.changedIds).toContain(doc.entities[0]!.id);
    }
  });

  it('protects the geometry layer and the last layer', () => {
    const doc = makeDocument();
    const geometry = deleteLayer(doc, { layerId: 'layer-0' });
    expect(geometry.ok).toBe(false);
    if (!geometry.ok) expect(geometry.error.code).toBe('INVALID_INPUT');

    const single: ScattoCadDocument = { ...doc, layers: [doc.layers[0]!] };
    const last = deleteLayer(single, { layerId: doc.layers[0]!.id });
    expect(last.ok).toBe(false);
  });

  it('rejects layers holding locked content', () => {
    let doc = withExtraLayer(makeDocument());
    const extraId = 'layer-extra';
    const line = addLine(
      { ...doc, activeLayerId: extraId },
      { start: { x: 0, y: 0 }, end: { x: 10, y: 0 } },
      testId,
    );
    if (!line.ok) throw new Error('Failed to create line');
    doc = {
      ...line.document,
      entities: line.document.entities.map((e) => ({ ...e, locked: true })),
    };
    const result = deleteLayer(doc, { layerId: extraId });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('ENTITY_LOCKED');
  });

  it('rejects layers containing smart walls without changing the document', () => {
    const doc = withExtraLayer(makeDocument());
    const withWall: ScattoCadDocument = {
      ...doc,
      entities: [
        {
          id: 'wall-1',
          type: 'polyline',
          layerId: 'layer-extra',
          closed: true,
          wallThickness: 2,
          vertices: [
            { x: 0, y: 0 },
            { x: 10, y: 0 },
            { x: 10, y: 2 },
            { x: 0, y: 2 },
          ],
        },
      ],
    };
    const result = deleteLayer(withWall, { layerId: 'layer-extra' });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe('INVALID_INPUT');
      expect(result.document).toBe(withWall);
    }
  });
});

describe('setActiveLayer command', () => {
  it('switches the active layer', () => {
    const doc = withExtraLayer(makeDocument());
    const result = setActiveLayer(doc, { layerId: 'layer-extra' });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.document.activeLayerId).toBe('layer-extra');
      expect(result.changedIds).toEqual(['layer-extra']);
    }
  });

  it('no-ops when the layer is already active', () => {
    const doc = makeDocument();
    const result = setActiveLayer(doc, { layerId: doc.activeLayerId });
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.changedIds).toEqual([]);
  });

  it('rejects locked and hidden layers', () => {
    let doc = withExtraLayer(makeDocument());
    doc = {
      ...doc,
      layers: doc.layers.map((l) =>
        l.id === 'layer-extra' ? { ...l, locked: true } : l,
      ),
    };
    const locked = setActiveLayer(doc, { layerId: 'layer-extra' });
    expect(locked.ok).toBe(false);
    if (!locked.ok) expect(locked.error.code).toBe('LAYER_LOCKED');

    doc = {
      ...doc,
      layers: doc.layers.map((l) =>
        l.id === 'layer-extra' ? { ...l, locked: false, visible: false } : l,
      ),
    };
    const hidden = setActiveLayer(doc, { layerId: 'layer-extra' });
    expect(hidden.ok).toBe(false);
    if (!hidden.ok) expect(hidden.error.code).toBe('LAYER_HIDDEN');
  });
});

describe('reorderLayer command', () => {
  it('moves a layer by the given offset', () => {
    const doc = withExtraLayer(makeDocument());
    const before = doc.layers.map((l) => l.id);
    const result = reorderLayer(doc, { layerId: 'layer-extra', offset: -1 });
    expect(result.ok).toBe(true);
    if (result.ok) {
      const after = result.document.layers.map((l) => l.id);
      expect(after.indexOf('layer-extra')).toBe(
        before.indexOf('layer-extra') - 1,
      );
    }
  });

  it('rejects out-of-range and invalid offsets', () => {
    const doc = withExtraLayer(makeDocument());
    const outOfRange = reorderLayer(doc, {
      layerId: 'layer-extra',
      offset: 99,
    });
    expect(outOfRange.ok).toBe(false);

    const zero = reorderLayer(doc, { layerId: 'layer-extra', offset: 0 });
    expect(zero.ok).toBe(false);

    const missing = reorderLayer(doc, { layerId: 'nope', offset: 1 });
    expect(missing.ok).toBe(false);
    if (!missing.ok) expect(missing.error.code).toBe('LAYER_NOT_FOUND');
  });
});
