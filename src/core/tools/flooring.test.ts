import { describe, expect, it } from 'vitest';
import type { RectangleEntityData } from '../storage/DocumentSchema';
import { planFlooringGrid } from './flooring';

const rectangle = (
  width: number,
  height: number,
  origin = { x: 0, y: 0 },
  rotation = 0,
): RectangleEntityData => ({
  id: 'room',
  type: 'rectangle',
  layerId: 'layer-0',
  origin,
  width,
  height,
  rotation,
});

describe('planFlooringGrid', () => {
  it('creates a straight grid and clips the last column', () => {
    const plan = planFlooringGrid(rectangle(100, 60, { x: 10, y: 20 }), {
      tileWidth: 30,
      tileHeight: 20,
      joint: 0,
      stagger: 0,
    });
    if (!plan.ok) throw new Error('expected a flooring plan');
    expect(plan.tiles).toHaveLength(12);
    expect(plan.tiles.map((tile) => tile.width)).toEqual([
      30, 30, 30, 10, 30, 30, 30, 10, 30, 30, 30, 10,
    ]);
    expect(plan.tiles[0]).toMatchObject({
      origin: { x: 10, y: 20 },
      width: 30,
      height: 20,
      rotation: 0,
    });
    expect(plan.tiles[3]!.origin).toEqual({ x: 100, y: 20 });
    expect(plan.tiles[3]!.width).toBe(10);
  });

  it('keeps joint gaps, normalizes stagger and clips alternate rows on both sides', () => {
    const plan = planFlooringGrid(rectangle(100, 40), {
      tileWidth: 30,
      tileHeight: 20,
      joint: 2,
      stagger: 47,
    });
    if (!plan.ok) throw new Error('expected a flooring plan');
    expect(plan.tiles).toHaveLength(8);
    expect(plan.tiles.map((tile) => tile.width)).toEqual([
      30, 30, 30, 4, 15, 30, 30, 19,
    ]);
    expect(plan.tiles[0]!.origin).toEqual({ x: 0, y: 0 });
    expect(plan.tiles[1]!.origin).toEqual({ x: 32, y: 0 });
    expect(plan.tiles[4]).toMatchObject({
      origin: { x: 0, y: 22 },
      width: 15,
      height: 18,
    });
    expect(plan.tiles[5]!.origin).toEqual({ x: 17, y: 22 });
    expect(plan.tiles[7]).toMatchObject({
      origin: { x: 81, y: 22 },
      width: 19,
      height: 18,
    });
  });

  it('rotates tile origins with the parent rectangle', () => {
    const rotation = Math.PI / 2;
    const plan = planFlooringGrid(
      rectangle(40, 20, { x: 10, y: 20 }, rotation),
      { tileWidth: 20, tileHeight: 10, joint: 0, stagger: 0 },
    );
    if (!plan.ok) throw new Error('expected a flooring plan');
    expect(plan.tiles).toHaveLength(4);
    expect(plan.tiles[0]!.origin.x).toBeCloseTo(10);
    expect(plan.tiles[0]!.origin.y).toBeCloseTo(20);
    expect(plan.tiles[1]!.origin.x).toBeCloseTo(10);
    expect(plan.tiles[1]!.origin.y).toBeCloseTo(40);
    expect(plan.tiles[2]!.origin.x).toBeCloseTo(0);
    expect(plan.tiles[2]!.origin.y).toBeCloseTo(20);
    expect(plan.tiles.every((tile) => tile.rotation === rotation)).toBe(true);
  });

  it('rejects invalid values, degenerate parents and excessive grids atomically', () => {
    expect(
      planFlooringGrid(rectangle(100, 100), {
        tileWidth: 0,
        tileHeight: 20,
        joint: 0,
        stagger: 0,
      }),
    ).toEqual({ ok: false, reason: 'invalidValues' });
    expect(
      planFlooringGrid(rectangle(100, 100), {
        tileWidth: 20,
        tileHeight: 20,
        joint: -1,
        stagger: 0,
      }),
    ).toEqual({ ok: false, reason: 'invalidValues' });
    expect(
      planFlooringGrid(rectangle(0, 100), {
        tileWidth: 20,
        tileHeight: 20,
        joint: 0,
        stagger: 0,
      }),
    ).toEqual({ ok: false, reason: 'degenerate' });
    expect(
      planFlooringGrid(rectangle(1000, 1000), {
        tileWidth: 1,
        tileHeight: 1,
        joint: 0,
        stagger: 0,
      }),
    ).toEqual({ ok: false, reason: 'tooManyTiles' });
    expect(
      planFlooringGrid(rectangle(100, 100), {
        tileWidth: Number.MAX_VALUE,
        tileHeight: 20,
        joint: Number.MAX_VALUE,
        stagger: 0,
      }),
    ).toEqual({ ok: false, reason: 'invalidValues' });
    expect(
      planFlooringGrid(rectangle(100, Number.MAX_VALUE), {
        tileWidth: 20,
        tileHeight: 1e-8,
        joint: 0,
        stagger: 0,
      }),
    ).toEqual({ ok: false, reason: 'tooManyTiles' });
  });
});
