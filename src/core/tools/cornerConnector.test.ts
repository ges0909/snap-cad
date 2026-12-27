import { describe, expect, it } from 'vitest';
import { makeLineFactory } from '../testHelpers';
import { cornerConnector, isCornerBridge } from './cornerConnector';

const line = makeLineFactory('layer-0');

describe('cornerConnector', () => {
  const chamferLine = line(
    'chamfer',
    { x: -6, y: 0 },
    { x: 0, y: 6 },
    { cornerConnector: true },
  );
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
      cornerConnector: true,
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

  it('never matches an untagged user line bridging the same points', () => {
    // Regression: lines A (0,0)-(10,0) and B (5,-5)-(5,5) cross at (5,0); a
    // user-drawn diagonal C (10,0)-(5,5) coincides with the corner ends a
    // chamfer of A+B produces. C is not a treatment and must not be deleted.
    const first = line('a', { x: 0, y: 0 }, { x: 10, y: 0 });
    const second = line('b', { x: 5, y: -5 }, { x: 5, y: 5 });
    const diagonal = line('c', { x: 10, y: 0 }, { x: 5, y: 5 });
    expect(
      cornerConnector(
        [first, second, diagonal],
        { x: 10, y: 0 },
        { x: 5, y: 5 },
        ['a', 'b'],
      ),
    ).toBeNull();
    // The same diagonal tagged as a treatment is found.
    const treated = line(
      'c',
      { x: 10, y: 0 },
      { x: 5, y: 5 },
      { cornerConnector: true },
    );
    expect(
      cornerConnector(
        [first, second, treated],
        { x: 10, y: 0 },
        { x: 5, y: 5 },
        ['a', 'b'],
      )?.id,
    ).toBe('c');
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
