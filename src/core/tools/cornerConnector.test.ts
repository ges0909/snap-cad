import { describe, expect, it } from 'vitest';
import type { LineEntityData } from '../storage/DocumentSchema';
import { cornerConnector, isCornerBridge } from './cornerConnector';

const line = (
  id: string,
  start: { x: number; y: number },
  end: { x: number; y: number },
): LineEntityData => ({
  id,
  layerId: 'layer-0',
  type: 'line',
  start,
  end,
});

describe('cornerConnector', () => {
  const chamferLine = line('chamfer', { x: -6, y: 0 }, { x: 0, y: 6 });
  const first = line('a', { x: -100, y: 0 }, { x: -6, y: 0 });
  const second = line('b', { x: 0, y: 6 }, { x: 0, y: 100 });

  it('finds a chamfer line bridging the corner-side endpoints', () => {
    const connector = cornerConnector(
      [first, second, chamferLine],
      { x: -6, y: 0 },
      { x: 0, y: 6 },
      ['a', 'b'],
    );
    expect(connector?.id).toBe('chamfer');
  });

  it('matches the endpoints in either order', () => {
    const connector = cornerConnector(
      [chamferLine],
      { x: 0, y: 6 },
      { x: -6, y: 0 },
      [],
    );
    expect(connector?.id).toBe('chamfer');
  });

  it('finds an older fillet arc bridging the endpoints', () => {
    // Arc from (-6,0) to (-12,6) around (-6,6) with radius 6.
    const arc = {
      id: 'old-arc',
      layerId: 'layer-0',
      type: 'arc' as const,
      center: { x: -6, y: 6 },
      radius: 6,
      startAngle: -Math.PI / 2,
      endAngle: Math.PI,
      counterClockwise: true,
    };
    const connector = cornerConnector(
      [arc],
      { x: -6, y: 0 },
      { x: -12, y: 6 },
      [],
    );
    expect(connector?.id).toBe('old-arc');
  });

  it('returns null when nothing bridges the points', () => {
    expect(
      cornerConnector([first, second], { x: -6, y: 0 }, { x: 0, y: 6 }, []),
    ).toBeNull();
    expect(
      cornerConnector(
        [first, second, chamferLine],
        { x: -6, y: 0 },
        { x: 0, y: 6 },
        ['a', 'b', 'chamfer'],
      ),
    ).toBeNull();
  });

  it('ignores entity types without two endpoints', () => {
    const circle = {
      id: 'circle',
      layerId: 'layer-0',
      type: 'circle' as const,
      center: { x: -3, y: 3 },
      radius: 4,
    };
    expect(
      cornerConnector([circle], { x: -6, y: 0 }, { x: 0, y: 6 }, []),
    ).toBeNull();
  });
});

describe('isCornerBridge', () => {
  it('detects a chamfer line bridging two edges', () => {
    const bottom = line('a', { x: -100, y: 0 }, { x: -6, y: 0 });
    const right = line('b', { x: 0, y: 6 }, { x: 0, y: 100 });
    const chamfer = line('c', { x: -6, y: 0 }, { x: 0, y: 6 });
    expect(isCornerBridge(chamfer, [bottom, right, chamfer])).toBe(true);
  });

  it('detects a fillet arc bridging two lines', () => {
    const first = line('a', { x: -100, y: 0 }, { x: -6, y: 0 });
    const second = line('b', { x: 0, y: 6 }, { x: 0, y: 100 });
    // Arc from (-6,0) to (0,6) around (-6,6) with radius 6.
    const arc = {
      id: 'arc',
      layerId: 'layer-0',
      type: 'arc' as const,
      center: { x: -6, y: 6 },
      radius: 6,
      startAngle: -Math.PI / 2,
      endAngle: 0,
      counterClockwise: true,
    };
    expect(isCornerBridge(arc, [first, second, arc])).toBe(true);
  });

  it('does not mark a line with a free end', () => {
    const first = line('a', { x: -100, y: 0 }, { x: 0, y: 0 });
    const second = line('b', { x: 0, y: 0 }, { x: 0, y: 100 });
    expect(isCornerBridge(first, [first, second])).toBe(false);
    expect(isCornerBridge(second, [first, second])).toBe(false);
  });

  it('ignores entity types that cannot be connectors', () => {
    const circle = {
      id: 'circle',
      layerId: 'layer-0',
      type: 'circle' as const,
      center: { x: 0, y: 0 },
      radius: 5,
    };
    expect(isCornerBridge(circle, [circle])).toBe(false);
  });
});
