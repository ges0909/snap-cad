import { describe, expect, it } from 'vitest';
import { drawTerminators } from './dimensionTerminator';

function fakeContext() {
  const calls: Array<[string, number, number]> = [];
  const context = {
    beginPath: () => {},
    stroke: () => {},
    moveTo: (x: number, y: number) => calls.push(['moveTo', x, y]),
    lineTo: (x: number, y: number) => calls.push(['lineTo', x, y]),
  } as unknown as CanvasRenderingContext2D;
  return { context, calls };
}
// Scale 10 with a flipped y-axis, like the viewport camera.
const toScreen = (p: { x: number; y: number }) => ({
  x: p.x * 10,
  y: -p.y * 10,
});
const half = Math.SQRT1_2 * 4;

describe('drawTerminators', () => {
  it('draws a tick 45° to a horizontal dimension line', () => {
    const { context, calls } = fakeContext();
    drawTerminators(
      context,
      [{ point: { x: 1, y: 0 }, direction: { x: 1, y: 0 } }],
      toScreen,
    );
    expect(calls).toHaveLength(2);
    expect(calls[0]![1]).toBeCloseTo(10 - half);
    expect(calls[0]![2]).toBeCloseTo(-half);
    expect(calls[1]![1]).toBeCloseTo(10 + half);
    expect(calls[1]![2]).toBeCloseTo(half);
  });

  it('follows the line direction after the y flip', () => {
    const { context, calls } = fakeContext();
    drawTerminators(
      context,
      [{ point: { x: 0, y: 0 }, direction: { x: 0, y: 1 } }],
      toScreen,
    );
    // World up is screen up (-y); 45° from that is the "/" diagonal.
    expect(calls[1]![1]).toBeCloseTo(half);
    expect(calls[1]![2]).toBeCloseTo(-half);
  });
});
