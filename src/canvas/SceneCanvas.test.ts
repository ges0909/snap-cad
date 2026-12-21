import { describe, expect, it, vi } from 'vitest';
import type {
  ArcEntityData,
  GeometryEntityData,
  HatchEntityData,
  LayerData,
  LinearDimensionData,
  LineEntityData,
  RectangleEntityData,
  SnapCadDocument,
} from '../core/storage/DocumentSchema';
import { SceneCanvas } from './SceneCanvas';

vi.stubGlobal('window', { devicePixelRatio: 1 });

interface RecordedCall {
  method: string;
  args: unknown[];
}

/** Canvas mock that records every 2D context call; viewport is 800x600 at scale 1. */
function createMockCanvas(calls: RecordedCall[]): HTMLCanvasElement {
  const context = new Proxy(
    {},
    {
      get: (_target, property: string | symbol) =>
        property === 'measureText'
          ? () => ({ width: 10 })
          : (...args: unknown[]) => {
              calls.push({ method: String(property), args });
            },
      set: (_target, property: string | symbol, value: unknown) => {
        calls.push({ method: `set:${String(property)}`, args: [value] });
        return true;
      },
    },
  );
  return {
    getContext: () => context,
    getBoundingClientRect: () => ({
      width: 800,
      height: 600,
      top: 0,
      left: 0,
      right: 800,
      bottom: 600,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    }),
    width: 0,
    height: 0,
  } as unknown as HTMLCanvasElement;
}

function createLayer(overrides: Partial<LayerData> = {}): LayerData {
  return {
    id: 'layer1',
    name: 'Layer 1',
    color: '#e2e8f0',
    lineWidth: 1,
    lineStyle: 'solid',
    visible: true,
    locked: false,
    ...overrides,
  };
}

function createDocument(
  entities: GeometryEntityData[],
  layers: LayerData[] = [createLayer()],
): SnapCadDocument {
  return {
    format: 'snapcad',
    version: 1,
    units: 'mm',
    precision: 2,
    activeLayerId: layers[0]!.id,
    layers,
    entities,
    dimensions: [],
  };
}

/** Horizontal line through the world origin, which maps to screen (400, 300). */
function createLine(
  id: string,
  overrides: Partial<LineEntityData> = {},
): LineEntityData {
  return {
    id,
    type: 'line',
    layerId: 'layer1',
    start: { x: -10, y: 0 },
    end: { x: 10, y: 0 },
    ...overrides,
  };
}

const originScreen = { x: 400, y: 300 };

function linearDimension(
  id: string,
  overrides: Partial<LinearDimensionData> = {},
): LinearDimensionData {
  return {
    id,
    type: 'dimension_linear',
    layerId: 'layer1',
    orientation: 'horizontal',
    anchor1: {
      entityId: '',
      anchorType: 'endpoint_start',
      fallbackPoint: { x: -10, y: 0 },
    },
    anchor2: {
      entityId: '',
      anchorType: 'endpoint_end',
      fallbackPoint: { x: 10, y: 0 },
    },
    offsetDistance: 5,
    ...overrides,
  };
}

describe('SceneCanvas', () => {
  it('hitAt returns the topmost entity by document order', () => {
    const scene = new SceneCanvas(createMockCanvas([]));
    const bottom = createLine('bottom');
    const top = createLine('top', {
      start: { x: 0, y: -10 },
      end: { x: 0, y: 10 },
    });
    scene.setDocument(createDocument([bottom, top]));
    expect(scene.hitAt(originScreen)?.id).toBe('top');
    scene.setDocument(createDocument([top, bottom]));
    expect(scene.hitAt(originScreen)?.id).toBe('bottom');
  });

  it('hitAt skips hidden line styles and invisible or locked layers', () => {
    const scene = new SceneCanvas(createMockCanvas([]));
    scene.setDocument(
      createDocument([
        createLine('hidden-style', { lineStyle: 'hidden' }),
        createLine('normal'),
      ]),
    );
    expect(scene.hitAt(originScreen)?.id).toBe('normal');

    const layers = [
      createLayer(),
      createLayer({ id: 'layer-hidden-style', lineStyle: 'hidden' }),
      createLayer({ id: 'layer-invisible', visible: false }),
      createLayer({ id: 'layer-locked', locked: true }),
    ];
    const entities = [
      createLine('by-layer-hidden', { layerId: 'layer-hidden-style' }),
      createLine('invisible-layer', { layerId: 'layer-invisible' }),
      createLine('locked-layer', { layerId: 'layer-locked' }),
    ];
    scene.setDocument(createDocument(entities, layers));
    expect(scene.hitAt(originScreen)).toBeNull();
  });

  it('selectInRectangle only selects visible, unlocked, non-hidden entities', () => {
    const scene = new SceneCanvas(createMockCanvas([]));
    const layers = [
      createLayer(),
      createLayer({ id: 'layer-hidden-style', lineStyle: 'hidden' }),
      createLayer({ id: 'layer-locked', locked: true }),
    ];
    const entities = [
      createLine('normal'),
      createLine('hidden-style', { lineStyle: 'hidden' }),
      createLine('by-layer-hidden', { layerId: 'layer-hidden-style' }),
      createLine('locked-layer', { layerId: 'layer-locked' }),
    ];
    scene.setDocument(createDocument(entities, layers));
    scene.selectInRectangle({ x: 0, y: 0 }, { x: 800, y: 600 });
    expect(scene.getSelectedIds()).toEqual(['normal']);
  });

  it('setSelectedIds only keeps selectable entities', () => {
    const scene = new SceneCanvas(createMockCanvas([]));
    const layers = [
      createLayer(),
      createLayer({ id: 'layer-invisible', visible: false }),
      createLayer({ id: 'layer-locked', locked: true }),
    ];
    const entities = [
      createLine('normal'),
      createLine('hidden-style', { lineStyle: 'hidden' }),
      createLine('invisible-layer', { layerId: 'layer-invisible' }),
      createLine('locked-layer', { layerId: 'layer-locked' }),
    ];
    scene.setDocument(createDocument(entities, layers));
    scene.setSelectedIds(entities.map((entity) => entity.id));
    expect(scene.getSelectedIds()).toEqual(['normal']);
  });

  it('setDocument prunes selected ids missing from the new document', () => {
    const scene = new SceneCanvas(createMockCanvas([]));
    const a = createLine('a');
    const b = createLine('b', {
      start: { x: 0, y: -10 },
      end: { x: 0, y: 10 },
    });
    scene.setDocument(createDocument([a, b]));
    scene.setSelectedIds(['a', 'b']);
    expect(scene.getSelectedIds()).toEqual(['a', 'b']);
    scene.setDocument(createDocument([b]));
    expect(scene.getSelectedIds()).toEqual(['b']);
  });

  it('setDocument prunes selected entities on locked or hidden layers', () => {
    const scene = new SceneCanvas(createMockCanvas([]));
    const entity = createLine('a');
    scene.setDocument(createDocument([entity]));
    scene.setSelectedIds(['a']);
    scene.setDocument(
      createDocument([entity], [createLayer({ locked: true })]),
    );
    expect(scene.getSelectedIds()).toEqual([]);

    const otherScene = new SceneCanvas(createMockCanvas([]));
    otherScene.setDocument(createDocument([entity]));
    otherScene.setSelectedIds(['a']);
    otherScene.setDocument(
      createDocument([{ ...entity, lineStyle: 'hidden' }]),
    );
    expect(otherScene.getSelectedIds()).toEqual([]);
  });

  it('renders arcs counterclockwise when counterClockwise is undefined', () => {
    const calls: RecordedCall[] = [];
    const scene = new SceneCanvas(createMockCanvas(calls));
    const arc: ArcEntityData = {
      id: 'arc',
      type: 'arc',
      layerId: 'layer1',
      center: { x: 0, y: 0 },
      radius: 50,
      startAngle: 0,
      endAngle: Math.PI / 2,
    };
    scene.setDocument(createDocument([arc]));
    expect(calls.filter((call) => call.method === 'arc').at(-1)?.args[5]).toBe(
      true,
    );
  });

  it('renders arcs clockwise when counterClockwise is false', () => {
    const calls: RecordedCall[] = [];
    const scene = new SceneCanvas(createMockCanvas(calls));
    const arc: ArcEntityData = {
      id: 'arc',
      type: 'arc',
      layerId: 'layer1',
      center: { x: 0, y: 0 },
      radius: 50,
      startAngle: 0,
      endAngle: Math.PI / 2,
      counterClockwise: false,
    };
    scene.setDocument(createDocument([arc]));
    expect(calls.filter((call) => call.method === 'arc').at(-1)?.args[5]).toBe(
      false,
    );
  });

  it('renders dimensions with the layer line style', () => {
    const calls: RecordedCall[] = [];
    const scene = new SceneCanvas(createMockCanvas(calls));
    const document = createDocument([], [createLayer({ lineStyle: 'dashed' })]);
    document.dimensions = [linearDimension('dim1')];
    scene.setDocument(document);
    expect(
      calls.some(
        (call) =>
          call.method === 'setLineDash' &&
          JSON.stringify(call.args[0]) === JSON.stringify([8, 5]),
      ),
    ).toBe(true);
  });

  it('renders dimensions with an explicit color override', () => {
    const calls: RecordedCall[] = [];
    const scene = new SceneCanvas(createMockCanvas(calls));
    const document = createDocument([]);
    document.dimensions = [linearDimension('dim1', { color: '#ff0000' })];
    scene.setDocument(document);
    expect(
      calls.some(
        (call) =>
          call.method === 'set:strokeStyle' && call.args[0] === '#ff0000',
      ),
    ).toBe(true);
  });

  it('renders dimensions by layer color without override', () => {
    const calls: RecordedCall[] = [];
    const scene = new SceneCanvas(createMockCanvas(calls));
    const document = createDocument([], [createLayer({ color: '#123456' })]);
    document.dimensions = [linearDimension('dim1')];
    scene.setDocument(document);
    expect(
      calls.some(
        (call) =>
          call.method === 'set:strokeStyle' && call.args[0] === '#123456',
      ),
    ).toBe(true);
  });

  /** Rectangle boundary far from the origin, on an invisible layer so entity
   * bounds alone would not cover it; referenced by a hatch on a visible layer. */
  function hatchFixture(hatchOverrides: Partial<HatchEntityData> = {}): {
    document: SnapCadDocument;
    corners: { x: number; y: number }[];
  } {
    const rect: RectangleEntityData = {
      id: 'rect',
      type: 'rectangle',
      layerId: 'layer-invisible',
      origin: { x: 500, y: 500 },
      width: 100,
      height: 100,
    };
    const hatch: HatchEntityData = {
      id: 'hatch',
      type: 'hatch',
      layerId: 'layer1',
      kind: 'solid',
      pattern: '',
      spacing: 1,
      angle: 0,
      boundaries: ['rect'],
      ...hatchOverrides,
    };
    const document = createDocument(
      [createLine('line'), rect],
      [createLayer(), createLayer({ id: 'layer-invisible', visible: false })],
    );
    document.hatches = [hatch];
    return {
      document,
      corners: [
        { x: 500, y: 500 },
        { x: 600, y: 500 },
        { x: 600, y: 600 },
        { x: 500, y: 600 },
      ],
    };
  }

  it('fitToContent includes bounds of hatch loops that render() draws', () => {
    const scene = new SceneCanvas(createMockCanvas([]));
    const { document, corners } = hatchFixture();
    scene.setDocument(document);
    scene.fitToContent();
    for (const corner of corners) {
      const screen = scene.camera.worldToScreen(corner);
      expect(screen.x).toBeGreaterThanOrEqual(0);
      expect(screen.x).toBeLessThanOrEqual(800);
      expect(screen.y).toBeGreaterThanOrEqual(0);
      expect(screen.y).toBeLessThanOrEqual(600);
    }
  });

  it('fitToContent ignores hatches that render() would skip', () => {
    const hiddenStyle = hatchFixture({ lineStyle: 'hidden' });
    const hiddenStyleScene = new SceneCanvas(createMockCanvas([]));
    hiddenStyleScene.setDocument(hiddenStyle.document);
    hiddenStyleScene.fitToContent();
    expect(
      hiddenStyleScene.camera.worldToScreen({ x: 500, y: 500 }).x,
    ).toBeGreaterThan(800);

    const invisibleLayer = hatchFixture({ layerId: 'layer-invisible' });
    const invisibleLayerScene = new SceneCanvas(createMockCanvas([]));
    invisibleLayerScene.setDocument(invisibleLayer.document);
    invisibleLayerScene.fitToContent();
    expect(
      invisibleLayerScene.camera.worldToScreen({ x: 500, y: 500 }).x,
    ).toBeGreaterThan(800);
  });
});
