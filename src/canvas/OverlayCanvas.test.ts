import { describe, expect, it, vi } from 'vitest';
import {
  SNAP_RADIUS_PX,
  snapReleaseRadiusPx,
  type ConstructionLine,
} from '../core/assistant/SnapTypes';
import type { ArcEntityData } from '../core/storage/DocumentSchema';
import { OverlayCanvas } from './OverlayCanvas';
import { ViewportCamera } from './ViewportCamera';

vi.stubGlobal('window', { devicePixelRatio: 1 });

const DEFAULT_RADII = [
  SNAP_RADIUS_PX,
  snapReleaseRadiusPx(SNAP_RADIUS_PX),
] as const;

interface RecordedCall {
  method: string;
  args: unknown[];
}

/** Canvas mock that records every 2D context call. */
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
      set: () => true,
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

function createCamera(): ViewportCamera {
  const camera = new ViewportCamera();
  camera.resize(800, 600);
  return camera;
}

function createArc(counterClockwise?: boolean): ArcEntityData {
  return {
    id: 'arc',
    type: 'arc',
    layerId: 'layer1',
    center: { x: 0, y: 0 },
    radius: 50,
    startAngle: 0,
    endAngle: Math.PI / 2,
    counterClockwise,
  };
}

describe('OverlayCanvas', () => {
  it('draws arc previews counterclockwise when counterClockwise is undefined', () => {
    const calls: RecordedCall[] = [];
    const overlay = new OverlayCanvas(createMockCanvas(calls));
    overlay.drawAssistant(
      createCamera(),
      [],
      [],
      null,
      null,
      ...DEFAULT_RADII,
      createArc(),
    );
    expect(calls.filter((call) => call.method === 'arc').at(-1)?.args[5]).toBe(
      true,
    );
  });

  it('draws arc previews clockwise when counterClockwise is false', () => {
    const calls: RecordedCall[] = [];
    const overlay = new OverlayCanvas(createMockCanvas(calls));
    overlay.drawAssistant(
      createCamera(),
      [],
      [],
      null,
      null,
      ...DEFAULT_RADII,
      createArc(false),
    );
    expect(calls.filter((call) => call.method === 'arc').at(-1)?.args[5]).toBe(
      false,
    );
  });

  it('centers vertical measurement text beside the creation preview', () => {
    const calls: RecordedCall[] = [];
    const overlay = new OverlayCanvas(createMockCanvas(calls));

    overlay.drawAssistant(
      createCamera(),
      [],
      [],
      null,
      null,
      ...DEFAULT_RADII,
      null,
      undefined,
      {
        dimensionId: 'dim1',
        segments: [
          [
            { x: 0, y: -10 },
            { x: 0, y: 10 },
          ],
        ],
        terminators: [],
        text: '20.00',
        textPosition: { x: 0, y: 0 },
        textSide: 'right',
      },
    );

    expect(calls).toContainEqual({
      method: 'fillRect',
      args: [401, 292, 18, 16],
    });
    expect(calls).toContainEqual({
      method: 'fillText',
      args: ['20.00', 410, 306],
    });
  });

  it('clips guide lines to the viewport when the origin is off-screen', () => {
    const calls: RecordedCall[] = [];
    const overlay = new OverlayCanvas(createMockCanvas(calls));
    // World origin maps to screen (400, 300) at scale 1; this horizontal
    // guide's origin is far off-screen left but the line crosses the viewport.
    const line: ConstructionLine = {
      id: 'guide',
      origin: { x: -10000, y: 0 },
      direction: { x: 1, y: 0 },
      angle: 0,
      wakePointId: 'wake',
    };
    overlay.drawAssistant(
      createCamera(),
      [],
      [line],
      null,
      { x: 400, y: 300 },
      ...DEFAULT_RADII,
    );
    const moves = calls.filter((call) => call.method === 'moveTo');
    const lineEnds = calls.filter((call) => call.method === 'lineTo');
    expect(moves).toHaveLength(1);
    expect(lineEnds).toHaveLength(1);
    expect(moves[0]!.args).toEqual([0, 300]);
    expect(lineEnds[0]!.args).toEqual([800, 300]);
  });

  it('uses the configured capture and release radii for guide visibility', () => {
    const calls: RecordedCall[] = [];
    const overlay = new OverlayCanvas(createMockCanvas(calls));
    const camera = createCamera();
    const line: ConstructionLine = {
      id: 'guide',
      origin: { x: 0, y: 0 },
      direction: { x: 1, y: 0 },
      angle: 0,
      wakePointId: 'wake',
    };
    const draw = (y: number) =>
      overlay.drawAssistant(
        camera,
        [],
        [line],
        null,
        { x: 400, y },
        4,
        snapReleaseRadiusPx(4),
      );
    const moves = () => calls.filter((call) => call.method === 'moveTo').length;

    draw(295); // 5 px: outside capture 4.
    expect(moves()).toBe(0);
    draw(296); // 4 px: inside capture.
    expect(moves()).toBe(1);
    draw(295); // 5 px: retained through release 6.
    expect(moves()).toBe(2);
    draw(293); // 7 px: outside release.
    expect(moves()).toBe(2);
  });

  it('hides guides at zero and clears their retained visibility', () => {
    const calls: RecordedCall[] = [];
    const overlay = new OverlayCanvas(createMockCanvas(calls));
    const camera = createCamera();
    const line: ConstructionLine = {
      id: 'guide',
      origin: { x: 0, y: 0 },
      direction: { x: 1, y: 0 },
      angle: 0,
      wakePointId: 'wake',
    };
    const draw = (y: number, hitRadiusPx: number) =>
      overlay.drawAssistant(
        camera,
        [],
        [line],
        null,
        { x: 400, y },
        hitRadiusPx,
        snapReleaseRadiusPx(hitRadiusPx),
      );
    const moves = () => calls.filter((call) => call.method === 'moveTo').length;

    draw(300, 12);
    expect(moves()).toBe(1);
    draw(300, 0);
    expect(moves()).toBe(1);
    // Without the zero reset, 13 px would retain the guide through release 14.
    draw(287, 12);
    expect(moves()).toBe(1);
  });

  it('skips guide lines that do not intersect the viewport', () => {
    const calls: RecordedCall[] = [];
    const overlay = new OverlayCanvas(createMockCanvas(calls));
    // Horizontal guide at world y=10000 -> screen y=-9700, entirely above the
    // viewport, while the cursor sits on the infinite line.
    const line: ConstructionLine = {
      id: 'guide',
      origin: { x: 0, y: 10000 },
      direction: { x: 1, y: 0 },
      angle: 0,
      wakePointId: 'wake',
    };
    overlay.drawAssistant(
      createCamera(),
      [],
      [line],
      null,
      {
        x: 400,
        y: -9700,
      },
      ...DEFAULT_RADII,
    );
    expect(calls.filter((call) => call.method === 'moveTo')).toHaveLength(0);
    expect(calls.filter((call) => call.method === 'lineTo')).toHaveLength(0);
  });

  it('reads the viewport rect only in resize, not per drawn frame', () => {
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
    const overlay = new OverlayCanvas(canvas);
    expect(rectReads).toBe(1); // constructor -> resize
    overlay.clear();
    overlay.drawAssistant(createCamera(), [], [], null, null, ...DEFAULT_RADII);
    overlay.drawAssistant(
      createCamera(),
      [],
      [],
      null,
      { x: 400, y: 300 },
      ...DEFAULT_RADII,
    );
    expect(rectReads).toBe(1);
    const clear = calls.filter((call) => call.method === 'clearRect').at(-1);
    expect(clear?.args).toEqual([0, 0, 800, 600]);
  });

  it('draws the selection chain, rubber band and vertex markers', () => {
    const calls: RecordedCall[] = [];
    const overlay = new OverlayCanvas(createMockCanvas(calls));
    overlay.drawSelectionPolygon(
      createCamera(),
      [
        { x: 0, y: 0 },
        { x: 10, y: 0 },
      ],
      { x: 420, y: 280 },
    );
    expect(
      calls.filter((call) => call.method === 'moveTo').map((call) => call.args),
    ).toEqual([
      [400, 300],
      [410, 300],
    ]);
    expect(
      calls.filter((call) => call.method === 'lineTo').map((call) => call.args),
    ).toEqual([
      [410, 300],
      [420, 280],
    ]);
    expect(calls.filter((call) => call.method === 'arc')).toHaveLength(2);
    expect(
      calls
        .filter((call) => call.method === 'setLineDash')
        .map((call) => call.args[0]),
    ).toEqual([[5, 4], []]);
  });

  it('draws the closing edge once a polygon has three vertices', () => {
    const calls: RecordedCall[] = [];
    const overlay = new OverlayCanvas(createMockCanvas(calls));
    overlay.drawSelectionPolygon(
      createCamera(),
      [
        { x: 0, y: 0 },
        { x: 10, y: 0 },
        { x: 10, y: 10 },
      ],
      null,
    );
    expect(
      calls.filter((call) => call.method === 'lineTo').map((call) => call.args),
    ).toEqual([
      [410, 300],
      [410, 290],
      [400, 300],
    ]);
  });
});
