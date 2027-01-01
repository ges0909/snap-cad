import { describe, expect, it, vi } from 'vitest';
import type {
  ArcEntityData,
  GeometryEntityData,
  HatchEntityData,
  LayerData,
  LinearDimensionData,
  LineEntityData,
  RectangleEntityData,
  ScattoCadDocument,
  TextEntityData,
} from '../core/storage/DocumentSchema';
import { hatchLoops, hatchSegments } from '../core/entities/hatch';
import { SceneCanvas } from './SceneCanvas';

vi.stubGlobal('window', { devicePixelRatio: 1 });

// Spy wrappers around the real hatch geometry functions so tests can assert
// when SceneCanvas recomputes hatch loops and segments.
vi.mock('../core/entities/hatch', async (importOriginal) => {
  const actual =
    await importOriginal<typeof import('../core/entities/hatch')>();
  return {
    ...actual,
    hatchLoops: vi.fn(actual.hatchLoops),
    hatchSegments: vi.fn(actual.hatchSegments),
  };
});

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
): ScattoCadDocument {
  return {
    format: 'scattocad',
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

function createText(
  id: string,
  overrides: Partial<TextEntityData> = {},
): TextEntityData {
  return {
    id,
    type: 'text',
    layerId: 'layer1',
    position: { x: 0, y: 0 },
    text: 'Room',
    height: 2,
    ...overrides,
  };
}

describe('SceneCanvas', () => {
  it('measures dimension labels with the rendering font', () => {
    const calls: RecordedCall[] = [];
    const scene = new SceneCanvas(createMockCanvas(calls));
    expect(scene.measureDimensionText('WWWW')).toBe(10);
    expect(calls).toContainEqual({
      method: 'set:font',
      args: ['12px Inter, ui-sans-serif, system-ui, sans-serif'],
    });
  });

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

  it('hitAt uses the configured screen radius at every zoom', () => {
    const scene = new SceneCanvas(createMockCanvas([]));
    scene.setDocument(createDocument([createLine('line')]));

    expect(scene.hitAt({ x: 400, y: 288 })?.id).toBe('line');
    expect(scene.hitAt({ x: 400, y: 287 })).toBeNull();

    scene.setHitRadius(4);
    expect(scene.hitAt({ x: 400, y: 296 })?.id).toBe('line');
    expect(scene.hitAt({ x: 400, y: 295 })).toBeNull();

    scene.zoomAt(originScreen, 2);
    expect(scene.hitAt({ x: 400, y: 296 })?.id).toBe('line');
    expect(scene.hitAt({ x: 400, y: 295 })).toBeNull();
  });

  it('distanceToEntity returns the world distance used for hit testing', () => {
    const scene = new SceneCanvas(createMockCanvas([]));
    const line = createLine('line');
    scene.setDocument(createDocument([line]));

    expect(scene.distanceToEntity(line, originScreen)).toBe(0);
    expect(scene.distanceToEntity(line, { x: 400, y: 288 })).toBe(12);
    scene.zoomAt(originScreen, 2);
    expect(scene.distanceToEntity(line, { x: 400, y: 296 })).toBe(2);
  });

  it('zero disables hits without clearing the current selection', () => {
    const scene = new SceneCanvas(createMockCanvas([]));
    scene.setDocument(createDocument([createLine('line')]));
    scene.setSelectedIds(['line']);
    scene.setHitRadius(0);

    expect(scene.hitAt(originScreen)).toBeNull();
    expect(scene.hitAll(originScreen)).toEqual([]);
    expect(scene.selectAt(originScreen)).toBeNull();
    expect(scene.getSelectedIds()).toEqual(['line']);
    expect(scene.selectAt({ x: 0, y: 0 })).toBeNull();
    expect(scene.getSelectedIds()).toEqual(['line']);
  });

  it('zero leaves marquee selection available', () => {
    const scene = new SceneCanvas(createMockCanvas([]));
    scene.setDocument(createDocument([createLine('line')]));
    scene.setHitRadius(0);

    scene.selectInRectangle({ x: 0, y: 0 }, { x: 800, y: 600 });
    expect(scene.getSelectedIds()).toEqual(['line']);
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

  it('renders selected dimensions with the creation preview including measurement text', () => {
    const calls: RecordedCall[] = [];
    const scene = new SceneCanvas(createMockCanvas(calls));
    const document = createDocument([]);
    document.dimensions = [
      linearDimension('dim1', {
        color: '#ff0000',
        lineWidth: 3,
        lineStyle: 'center',
      }),
    ];
    scene.setDocument(document);
    calls.length = 0;

    scene.setSelectedDimensionIds(['dim1']);

    expect(calls).toContainEqual({
      method: 'set:globalAlpha',
      args: [0.75],
    });
    expect(calls).toContainEqual({
      method: 'set:strokeStyle',
      args: ['#7de3c0'],
    });
    expect(calls).toContainEqual({ method: 'set:lineWidth', args: [1] });
    expect(calls).toContainEqual({ method: 'setLineDash', args: [[5, 4]] });
    expect(calls).toContainEqual({
      method: 'set:fillStyle',
      args: ['#a4f3d9'],
    });
    expect(calls).toContainEqual({ method: 'set:globalAlpha', args: [1] });
    const measurement = calls.find((call) => call.method === 'fillText');
    expect(measurement?.args[0]).toEqual(expect.any(String));
    expect(measurement?.args[0]).not.toBe('');
  });

  it('centers vertical measurement text in normal and selected rendering', () => {
    const calls: RecordedCall[] = [];
    const scene = new SceneCanvas(createMockCanvas(calls));
    const document = createDocument([]);
    document.dimensions = [
      linearDimension('dim1', {
        orientation: 'vertical',
        offsetDistance: 8,
        anchor1: {
          entityId: '',
          anchorType: 'endpoint_start',
          fallbackPoint: { x: 0, y: 0 },
        },
        anchor2: {
          entityId: '',
          anchorType: 'endpoint_end',
          fallbackPoint: { x: 0, y: 4 },
        },
      }),
    ];

    scene.setDocument(document);
    expect(calls).toContainEqual({
      method: 'fillRect',
      args: [409, 290, 18, 16],
    });
    expect(calls).toContainEqual({
      method: 'fillText',
      args: ['4.00', 418, 304],
    });

    calls.length = 0;
    scene.setSelectedDimensionIds(['dim1']);
    expect(calls).toContainEqual({
      method: 'fillRect',
      args: [409, 290, 18, 16],
    });
    expect(calls).toContainEqual({
      method: 'fillText',
      args: ['4.00', 418, 304],
    });
  });

  /** Rectangle boundary far from the origin, on an invisible layer so entity
   * bounds alone would not cover it; referenced by a hatch on a visible layer. */
  function hatchFixture(hatchOverrides: Partial<HatchEntityData> = {}): {
    document: ScattoCadDocument;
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

  it('draws infinite construction lines across the viewport at any pan', () => {
    const calls: RecordedCall[] = [];
    const scene = new SceneCanvas(createMockCanvas(calls));
    scene.setShowOrigin(false);
    scene.setDocument(
      createDocument([createLine('line', { infiniteConstruction: true })]),
    );
    // Pan 1.5 viewport diagonals along the line direction: the stored segment
    // midpoint leaves the viewport, but the supporting line still crosses it.
    scene.panBy(1500, 0);
    calls.length = 0;
    scene.render();
    const moveTo = calls.find((call) => call.method === 'moveTo');
    const lineTo = calls.find((call) => call.method === 'lineTo');
    const [startX, startY] = moveTo!.args as [number, number];
    const [endX, endY] = lineTo!.args as [number, number];
    expect(startY).toBe(300); // world y=0 stays on screen y=300
    expect(endY).toBe(300);
    // The drawn extent covers the whole viewport width...
    expect(startX).toBeLessThanOrEqual(0);
    expect(endX).toBeGreaterThanOrEqual(800);
    // ...and overlaps the hit-tested supporting line inside the viewport.
    expect(scene.hitAt({ x: 400, y: 300 })?.id).toBe('line');
  });

  it('memoizes hatch loops and segments across frames until entities change', () => {
    const loopsMock = vi.mocked(hatchLoops);
    const segmentsMock = vi.mocked(hatchSegments);
    loopsMock.mockClear();
    segmentsMock.mockClear();
    const { document } = hatchFixture({
      kind: 'pattern',
      pattern: 'lines-45',
      spacing: 5,
    });
    const scene = new SceneCanvas(createMockCanvas([]));
    scene.setDocument(document);
    expect(loopsMock).toHaveBeenCalledTimes(1);
    expect(segmentsMock).toHaveBeenCalledTimes(1);

    // Pan, zoom and plain re-renders reuse the memoized geometry.
    scene.render();
    scene.panBy(10, 10);
    scene.zoomAt({ x: 400, y: 300 }, 1.2);
    expect(loopsMock).toHaveBeenCalledTimes(1);
    expect(segmentsMock).toHaveBeenCalledTimes(1);

    // An in-place boundary edit via updateEntity drops the memo.
    const rect = document.entities.find((entity) => entity.id === 'rect')!;
    const moved = { ...rect, origin: { x: 700, y: 700 } };
    document.entities = [document.entities[0]!, moved];
    scene.updateEntity(moved);
    expect(loopsMock).toHaveBeenCalledTimes(2);
    expect(segmentsMock).toHaveBeenCalledTimes(2);
  });

  it('reads the viewport rect only in resize, not per rendered frame', () => {
    const calls: RecordedCall[] = [];
    let rectReads = 0;
    const base = createMockCanvas(calls);
    const canvas = {
      ...base,
      getBoundingClientRect: () => {
        rectReads += 1;
        return base.getBoundingClientRect();
      },
    } as unknown as HTMLCanvasElement;
    const scene = new SceneCanvas(canvas);
    expect(rectReads).toBe(1); // constructor -> resize
    scene.setDocument(createDocument([createLine('a')]));
    scene.render();
    scene.panBy(5, 5);
    scene.zoomAt({ x: 400, y: 300 }, 1.2);
    expect(rectReads).toBe(1);
    const clear = calls.filter((call) => call.method === 'clearRect').at(-1);
    expect(clear?.args).toEqual([0, 0, 800, 600]);
  });

  it('updateEntity moves a replaced entity in the hit-test index', () => {
    const scene = new SceneCanvas(createMockCanvas([]));
    const lineA = createLine('a'); // world y=0 -> screen y=300
    const lineB = createLine('b', {
      start: { x: -10, y: 50 },
      end: { x: 10, y: 50 },
    }); // screen y=250
    const document = createDocument([lineA, lineB]);
    scene.setDocument(document);
    expect(scene.hitAt({ x: 400, y: 300 })?.id).toBe('a');

    // The App drag pattern: replace the array entry, then update one entity.
    const movedA = {
      ...lineA,
      start: { x: -10, y: 200 },
      end: { x: 10, y: 200 },
    };
    document.entities = [movedA, lineB];
    scene.updateEntity(movedA);

    expect(scene.hitAt({ x: 400, y: 300 })).toBeNull(); // no stale entry
    expect(scene.hitAt({ x: 400, y: 100 })?.id).toBe('a'); // world y=200
    expect(scene.hitAt({ x: 400, y: 250 })?.id).toBe('b'); // untouched entry
  });

  it('updateEntity accepts the same object mutated in place', () => {
    const scene = new SceneCanvas(createMockCanvas([]));
    const lineA = createLine('a');
    const document = createDocument([lineA]);
    scene.setDocument(document);
    expect(scene.hitAt({ x: 400, y: 300 })?.id).toBe('a');

    lineA.start = { x: -10, y: 200 };
    lineA.end = { x: 10, y: 200 };
    scene.updateEntity(lineA);

    expect(scene.hitAt({ x: 400, y: 300 })).toBeNull();
    expect(scene.hitAt({ x: 400, y: 100 })?.id).toBe('a');
  });

  it('updateEntities moves a whole batch in the index and renders once', () => {
    const calls: RecordedCall[] = [];
    const scene = new SceneCanvas(createMockCanvas(calls));
    const lineA = createLine('a'); // world y=0 -> screen y=300
    const lineB = createLine('b', {
      start: { x: -10, y: 50 },
      end: { x: 10, y: 50 },
    }); // screen y=250
    const lineC = createLine('c', {
      start: { x: -10, y: -100 },
      end: { x: 10, y: -100 },
    }); // screen y=400
    const document = createDocument([lineA, lineB, lineC]);
    scene.setDocument(document);

    // The App dragSelectedPoints pattern: replace the array entries, then
    // update all moved entities in one batch.
    const movedA = {
      ...lineA,
      start: { x: -10, y: 200 },
      end: { x: 10, y: 200 },
    }; // screen y=100
    const movedB = {
      ...lineB,
      start: { x: -10, y: 150 },
      end: { x: 10, y: 150 },
    }; // screen y=150
    document.entities = [movedA, movedB, lineC];

    const rendersBefore = calls.filter(
      (call) => call.method === 'clearRect',
    ).length;
    scene.updateEntities([movedA, movedB]);
    const rendersAfter = calls.filter(
      (call) => call.method === 'clearRect',
    ).length;
    expect(rendersAfter - rendersBefore).toBe(1); // one render per batch

    expect(scene.hitAt({ x: 400, y: 300 })).toBeNull(); // stale a gone
    expect(scene.hitAt({ x: 400, y: 250 })).toBeNull(); // stale b gone
    expect(scene.hitAt({ x: 400, y: 100 })?.id).toBe('a');
    expect(scene.hitAt({ x: 400, y: 150 })?.id).toBe('b');
    expect(scene.hitAt({ x: 400, y: 400 })?.id).toBe('c'); // untouched entry
  });

  it('updateEntities with an empty batch renders nothing', () => {
    const calls: RecordedCall[] = [];
    const scene = new SceneCanvas(createMockCanvas(calls));
    scene.setDocument(createDocument([createLine('a')]));
    const rendersBefore = calls.filter(
      (call) => call.method === 'clearRect',
    ).length;
    scene.updateEntities([]);
    expect(calls.filter((call) => call.method === 'clearRect')).toHaveLength(
      rendersBefore,
    );
  });

  it('renders text with its document height and baseline rotation', () => {
    const calls: RecordedCall[] = [];
    const scene = new SceneCanvas(createMockCanvas(calls));
    scene.setDocument({
      ...createDocument([]),
      texts: [createText('label', { rotation: Math.PI / 2 })],
    });
    expect(calls).toContainEqual({
      method: 'set:font',
      args: ['2px Inter, ui-sans-serif, system-ui, sans-serif'],
    });
    expect(calls).toContainEqual({
      method: 'rotate',
      args: [-Math.PI / 2],
    });
    expect(calls).toContainEqual({
      method: 'fillText',
      args: ['Room', 0, 0],
    });
  });

  it('hit-tests text topmost and keeps marquee available at radius zero', () => {
    const scene = new SceneCanvas(createMockCanvas([]));
    scene.setDocument({
      ...createDocument([]),
      texts: [createText('first'), createText('second')],
    });
    expect(scene.hitTextAt({ x: 405, y: 299 })?.id).toBe('second');
    scene.setHitRadius(0);
    expect(scene.hitTextAt({ x: 405, y: 299 })).toBeNull();
    expect(
      scene.textIdsInRectangle({ x: 390, y: 290 }, { x: 420, y: 310 }, false),
    ).toEqual(['first', 'second']);
  });
});
