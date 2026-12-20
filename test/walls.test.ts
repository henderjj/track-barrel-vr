/**
 * Walls, fences and cottages laid along lines (src/sim/maps/walls.ts,
 * docs/two-farms-map.md "The way to the bridge"): a wall's pieces join
 * with no gap and never two of one height side by side, gateways are
 * open, a fence stops a tank but hides nothing.
 */

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { obstaclesBlock } from '../src/sim/enemy-guns.js';
import { useMap } from '../src/sim/maps/active-map.js';
import type { Obstacle } from '../src/sim/maps/map-def.js';
import { DEFAULT_MAP } from '../src/sim/maps/map-list.js';
import { TWO_FARMS } from '../src/sim/maps/two-farms.js';
import { besideRoad, cottage, FENCE_HALF, gapped, railFence, stoneWall, WALL_HALF } from '../src/sim/maps/walls.js';
import { RoadPath } from '../src/sim/road-path.js';
import { groundHeight, obstacleDistance, OBSTACLES } from '../src/sim/terrain.js';

const normal: [number, number] = [0, 0];
/** How near (x, z) is to the nearest of `list`'s edges, m (negative inside one). */
const nearest = (list: readonly Obstacle[], x: number, z: number) => Math.min(...list.map((o) => obstacleDistance(o, x, z, normal)));
/** Points along a polyline about `step` m apart. */
function along(pts: readonly (readonly [number, number])[], step: number): [number, number][] {
  const out: [number, number][] = [];
  for (let k = 1; k < pts.length; k++) {
    const [ax, az] = pts[k - 1];
    const [bx, bz] = pts[k];
    const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / step));
    for (let i = 0; i <= n; i++) out.push([ax + ((bx - ax) * i) / n, az + ((bz - az) * i) / n]);
  }
  return out;
}

describe('a dry-stone wall laid along a line', () => {
  const line: [number, number][] = [
    [0, 0],
    [40, 0],
    [40, 30],
    [10, 60],
  ];
  const wall = stoneWall(line, { height: 1.4, piece: 15, kink: 0.4, seed: 3 });

  it('is pieces of about the length asked, its half thickness, 1.4 to 1.5 m high', () => {
    expect(wall.length).toBeGreaterThanOrEqual(6);
    for (const o of wall) {
      expect(o.kind).toBe('wall');
      expect(o.hz).toBe(WALL_HALF);
      expect(o.hx * 2).toBeGreaterThan(8);
      expect(o.hx * 2).toBeLessThan(32);
      expect(o.height).toBeGreaterThanOrEqual(1.4);
      expect(o.height).toBeLessThanOrEqual(1.5 + 1e-9);
    }
  });

  it('leaves no gap a tank could find along it, its corners closed outside', () => {
    for (const [x, z] of along(line, 0.5)) expect(nearest(wall, x, z), `(${x}, ${z})`).toBeLessThan(0.5);
    // The outside of each corner is inside the wall too, not notched.
    expect(nearest(wall, 40 + WALL_HALF - 0.05, -WALL_HALF + 0.05)).toBeLessThan(0);
  });

  it('steps each piece up or down from the next, so their tops never meet level', () => {
    for (let k = 1; k < wall.length; k++) expect(Math.abs(wall[k].height - wall[k - 1].height)).toBeGreaterThan(0.04);
  });

  it('closes a ring with its last piece neither level with its first nor its last but one', () => {
    const ring = stoneWall(
      [
        [0, 0],
        [30, 0],
        [30, 30],
        [0, 30],
        [0, 0],
      ],
      { height: 1.4, piece: 30, kink: 0, seed: 1 },
    );
    expect(ring).toHaveLength(4);
    const [first, , third, last] = ring;
    expect(last.height).not.toBe(first.height);
    expect(last.height).not.toBe(third.height);
  });

  it('is the same every time from its seed', () => {
    expect(stoneWall(line, { height: 1.4, piece: 15, kink: 0.4, seed: 3 })).toEqual(wall);
  });
});

describe('gateways and gates', () => {
  it('cut a gap of the width asked, centred where asked', () => {
    const runs = gapped(
      [
        [0, 0],
        [100, 0],
      ],
      [30, 70],
      10,
    );
    expect(runs).toEqual([
      [
        [0, 0],
        [25, 0],
      ],
      [
        [35, 0],
        [65, 0],
      ],
      [
        [75, 0],
        [100, 0],
      ],
    ]);
    const fence = railFence(
      [
        [0, 0],
        [100, 0],
      ],
      1,
      [50],
    );
    // A tank (3 m wide) drives through the 8 m gate.
    expect(nearest(fence, 50, 0)).toBeGreaterThan(3.5);
    expect(nearest(fence, 40, 0)).toBeLessThan(0.5);
  });
});

describe('a post-and-rail fence', () => {
  beforeAll(() => useMap(TWO_FARMS));
  afterAll(() => useMap(DEFAULT_MAP));

  it('is thin, 1.3 m high, and stops a tank like a wall', () => {
    const fence = railFence(
      [
        [0, 0],
        [40, 0],
        [60, 20],
      ],
      2,
    );
    for (const o of fence) {
      expect(o.kind).toBe('fence');
      expect(o.hz).toBe(FENCE_HALF);
      expect(o.height).toBe(1.3);
    }
    for (const [x, z] of along(
      [
        [0, 0],
        [40, 0],
        [60, 20],
      ],
      0.5,
    ))
      expect(nearest(fence, x, z)).toBeLessThan(0.3);
  });

  it("hides nothing: a sight line across one of Two Farms' fences is clear, across a wall is not", () => {
    const fence = OBSTACLES.find((o) => o.kind === 'fence')!;
    const wall = OBSTACLES.find((o) => o.kind === 'wall' && o.hx > 4)!;
    for (const o of [fence, wall]) {
      // Hull high (1 m) from 30 m one side of its middle to 30 m the other, square across it.
      const nx = Math.sin(o.yaw);
      const nz = Math.cos(o.yaw);
      const y = (x: number, z: number) => groundHeight(x, z) + 1;
      const a = [o.x - nx * 30, 0, o.z - nz * 30] as [number, number, number];
      const b = [o.x + nx * 30, 0, o.z + nz * 30] as [number, number, number];
      a[1] = y(a[0], a[2]);
      b[1] = y(b[0], b[2]);
      expect(obstaclesBlock(a, b), o.kind).toBe(o.kind === 'wall');
    }
  });
});

describe('a cottage beside a road', () => {
  const road = new RoadPath(
    [
      [0, 0],
      [0, 100],
    ],
    40,
  );

  it('stands off the road to the side asked, its walled garden behind it, square to the road', () => {
    // Travelling +z, left is +x.
    const [house, ...garden] = cottage(road, 50, 12, { hx: 6, hz: 4.5, garden: 10, height: 3.8 }, 1);
    expect(house.kind).toBe('house');
    expect(house.x).toBeCloseTo(12, 6);
    expect(house.z).toBeCloseTo(50, 6);
    expect(garden.length).toBeGreaterThanOrEqual(3);
    for (const w of garden) {
      expect(w.kind).toBe('wall');
      expect(w.x).toBeGreaterThan(12);
    }
    // The garden's far wall is its depth behind the house's back.
    expect(nearest(garden, 12 + 4.5 + 10, 50)).toBeLessThan(0.5);
    const [right] = cottage(road, 50, -12, { hx: 6, hz: 4.5, garden: 10, height: 3.8 }, 1);
    expect(right.x).toBeCloseTo(-12, 6);
  });

  it('lines points beside the road at the distance asked', () => {
    for (const [x, z] of besideRoad(road, 10, 90, 9)) {
      expect(x).toBeCloseTo(9, 6);
      expect(z).toBeGreaterThanOrEqual(10 - 1e-9);
      expect(z).toBeLessThanOrEqual(90 + 1e-9);
    }
  });
});
