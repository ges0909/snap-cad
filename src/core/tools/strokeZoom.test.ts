import { describe, expect, it } from 'vitest';
import { strokeZoomKind, strokeZoomOutFactor } from './strokeZoom';

describe('strokeZoomKind', () => {
  const at = (x: number, y: number) => ({ x, y });

  it('maps the four diagonals like the Graphite table', () => {
    expect(strokeZoomKind(at(0, 0), at(100, 50))).toBe('in');
    expect(strokeZoomKind(at(100, 50), at(0, 0))).toBe('previous');
    expect(strokeZoomKind(at(100, 0), at(0, 50))).toBe('out');
    expect(strokeZoomKind(at(0, 50), at(100, 0))).toBe('previous');
  });

  it('rejects tiny and axis-aligned drags', () => {
    expect(strokeZoomKind(at(0, 0), at(2, 2))).toBeNull();
    expect(strokeZoomKind(at(0, 0), at(100, 0))).toBeNull();
    expect(strokeZoomKind(at(0, 0), at(0, 100))).toBeNull();
    expect(strokeZoomKind(at(5, 5), at(5, 5))).toBeNull();
  });
});

describe('strokeZoomOutFactor', () => {
  it('uses the smaller axis ratio so the screen fits the stroked area', () => {
    expect(
      strokeZoomOutFactor(
        { x: 0, y: 0 },
        { x: 200, y: 100 },
        { width: 1280, height: 720 },
      ),
    ).toBeCloseTo(100 / 720, 10);
    expect(
      strokeZoomOutFactor(
        { x: 0, y: 0 },
        { x: 640, y: 360 },
        { width: 1280, height: 720 },
      ),
    ).toBeCloseTo(0.5, 10);
  });
});
