import { describe, expect, it } from 'vitest';
import type {
  GeometryEntityData,
  LineEntityData,
} from '../storage/DocumentSchema';
import { trimEntityAtPoint } from './trim';

// Characterization tests for which objects cut a line: rectangle and polyline
// edges count as cutters, a pick off the line or at its ends does nothing.

const ids = () => {
  let next = 0;
  return () => `new-${++next}`;
};
const target: LineEntityData = {
  id: 'target',
  layerId: 'layer',
  type: 'line',
  start: { x: 0, y: 0 },
  end: { x: 10, y: 0 },
};
const ends = (result: GeometryEntityData[] | null) =>
  result?.map((entity) =>
    entity.type === 'line' ? [entity.start.x, entity.end.x] : null,
  );

describe('trim cutters', () => {
  it('cuts a line at the edges of a rectangle it crosses', () => {
    const rect: GeometryEntityData = {
      id: 'rect',
      layerId: 'layer',
      type: 'rectangle',
      origin: { x: 3, y: -1 },
      width: 4,
      height: 2,
    };
    // Picking inside the rectangle removes the part between its edges.
    expect(
      ends(
        trimEntityAtPoint(target, [target, rect], { x: 5, y: 0 }, 0.1, ids()),
      ),
    ).toEqual([
      [0, 3],
      [7, 10],
    ]);
  });

  it('cuts at every edge of a closed polyline, including the closing one', () => {
    const triangle: GeometryEntityData = {
      id: 'tri',
      layerId: 'layer',
      type: 'polyline',
      vertices: [
        { x: 2, y: -2 },
        { x: 8, y: -2 },
        { x: 5, y: 2 },
      ],
      closed: true,
    };
    const result = trimEntityAtPoint(
      target,
      [target, triangle],
      { x: 1, y: 0 },
      0.1,
      ids(),
    );
    // Edges cross y=0 at x=6.5 and, via the closing edge (5,2)-(2,-2), at x=3.5.
    // Picking left of both removes [0, 3.5]. The rest stays split at 6.5 into two
    // collinear lines: trimming does not merge the untouched intervals.
    const pieces = (result as LineEntityData[]).map((line) => [
      line.start.x,
      line.end.x,
    ]);
    expect(pieces).toHaveLength(2);
    expect(pieces[0]![0]).toBeCloseTo(3.5, 9);
    expect(pieces[0]![1]).toBeCloseTo(6.5, 9);
    expect(pieces[1]![0]).toBeCloseTo(6.5, 9);
    expect(pieces[1]![1]).toBe(10);
  });

  it('ignores an open polyline that only touches the line at its own end', () => {
    const hook: GeometryEntityData = {
      id: 'hook',
      layerId: 'layer',
      type: 'polyline',
      vertices: [
        { x: 0, y: 0 },
        { x: 0, y: 5 },
      ],
      closed: false,
    };
    expect(
      trimEntityAtPoint(target, [target, hook], { x: 5, y: 0 }, 0.1, ids()),
    ).toBeNull();
  });

  it('does nothing when the pick is beside the line', () => {
    const cutter: GeometryEntityData = {
      id: 'cut',
      layerId: 'layer',
      type: 'line',
      start: { x: 5, y: -1 },
      end: { x: 5, y: 1 },
    };
    expect(
      trimEntityAtPoint(target, [target, cutter], { x: 2, y: 1 }, 0.1, ids()),
    ).toBeNull();
    expect(
      trimEntityAtPoint(target, [target, cutter], { x: 12, y: 0 }, 0.1, ids()),
    ).toBeNull();
  });

  it('does nothing for a zero-length line', () => {
    const point: LineEntityData = { ...target, end: { x: 0, y: 0 } };
    expect(
      trimEntityAtPoint(point, [point], { x: 0, y: 0 }, 0.1, ids()),
    ).toBeNull();
  });
});
