/**
 * F6.6 scenery for each map (docs/scenery.md): where its hedges, trees and
 * buildings stand, that they keep off the map's ways, and its fields.
 */

import { afterAll, describe, expect, it } from 'vitest';
import { obstaclesBlock } from '../src/sim/enemy-guns.js';
import { useMap } from '../src/sim/maps/active-map.js';
import { DEFAULT_MAP, MAPS } from '../src/sim/maps/map-list.js';
import { TRAINING } from '../src/sim/maps/training.js';
import { rng } from '../src/sim/random.js';
import {
  clearOf,
  fieldAt,
  inOutline,
  lineDistance,
  type MapScenery,
  patchwork,
  sceneryLayout,
  segmentDistance,
  wayZones,
} from '../src/sim/scenery.js';
import { groundHeight, OBSTACLES, SCENERY, wrapTile } from '../src/sim/terrain.js';

afterAll(() => useMap(DEFAULT_MAP));

describe('scenery for each map', () => {
  it('gives every map its own scenery and sky', () => {
    for (const map of MAPS) {
      expect(map.scenery, map.id).toBeDefined();
      expect(map.look, map.id).toBeDefined();
      useMap(map);
      expect(SCENERY.hedges.length, map.id).toBeGreaterThan(0);
      expect(SCENERY.trees.length, map.id).toBeGreaterThan(20);
      // Every map but Two Farms (whose farms are its own) has a farm or a village of its own.
      if (map.id !== 'two-farms') expect(SCENERY.buildings.length, map.id).toBeGreaterThan(0);
      // What stands is in the map's obstacles, which the tank, the guns' sight and the map case use.
      for (const o of SCENERY.obstacles) expect(OBSTACLES.includes(o)).toBe(true);
    }
  });

  it('lays each map out the same every time', () => {
    for (const map of MAPS) {
      useMap(map);
      const taken = OBSTACLES.filter((o) => !SCENERY.obstacles.includes(o));
      expect(JSON.stringify(sceneryLayout(map, taken)), map.id).toBe(JSON.stringify(SCENERY));
    }
  });

  it("keeps everything solid off the map's ways, and only where the map lets it stand", () => {
    for (const map of MAPS) {
      useMap(map);
      const s = map.scenery as MapScenery;
      const zones = [...wayZones(map), ...s.clear];
      const stands = s.stands ?? ((o) => map.obstacles.placeable(o) && map.obstacles.keep(o));
      for (const o of SCENERY.obstacles) {
        // A hedge or a building hides, so stands off sight lines too; a tree's trunk only off the way itself.
        expect(clearOf(zones, o.x, o.z, o.r, o.kind !== 'tree'), `${map.id} ${o.kind} at ${o.x.toFixed(0)}, ${o.z.toFixed(0)}`).toBe(true);
        expect(stands(o), `${map.id} ${o.kind} at ${o.x.toFixed(0)}, ${o.z.toFixed(0)}`).toBe(true);
      }
    }
  });

  it('keeps a metre between its pieces and what the map already has', () => {
    for (const map of MAPS) {
      useMap(map);
      const own = OBSTACLES.filter((o) => !SCENERY.obstacles.includes(o) && o.kind !== 'edge' && o.kind !== 'wood');
      for (const o of SCENERY.obstacles)
        for (const p of own) expect(Math.hypot(p.x - o.x, p.z - o.z), `${map.id} ${o.kind} by ${p.kind}`).toBeGreaterThan(p.r + o.r + 1);
    }
  });

  it('lets a hedge hide what is behind it, but not a tree', () => {
    useMap(TRAINING);
    const hedge = SCENERY.obstacles.find((o) => o.kind === 'hedge');
    // A tree with nothing near it that hides.
    const tree = SCENERY.obstacles.find(
      (o) =>
        o.kind === 'tree' &&
        OBSTACLES.every((p) => p.kind === 'tree' || p.kind === 'fence' || Math.hypot(wrapTile(p.x - o.x), wrapTile(p.z - o.z)) > 30),
    );
    expect(hedge).toBeDefined();
    expect(tree).toBeDefined();
    for (const [o, blocks] of [
      [hedge!, true],
      [tree!, false],
    ] as const) {
      // Across it, square to a hedge's length, 1 m up.
      const ax = Math.sin(o.yaw);
      const az = Math.cos(o.yaw);
      const a = [o.x - ax * 15, groundHeight(o.x - ax * 15, o.z - az * 15) + 1, o.z - az * 15] as const;
      const b = [o.x + ax * 15, groundHeight(o.x + ax * 15, o.z + az * 15) + 1, o.z + az * 15] as const;
      expect(obstaclesBlock(a, b), o.kind).toBe(blocks);
    }
  });
});

describe('fields', () => {
  it('lie on the ground grid, no two over the same ground', () => {
    const { fields } = patchwork(
      { west: -500, east: 500, north: -500, south: 500 },
      120,
      0.3,
      [
        ['wheat', 1],
        ['pasture', 1],
      ],
      0.5,
      7,
    );
    expect(fields.length).toBeGreaterThan(30);
    for (const f of fields) for (const [x, z] of f.outline) expect(Math.abs(x % 16) + Math.abs(z % 16)).toBe(0);
    const random = rng(3);
    for (let i = 0; i < 2000; i++) {
      const x = (random() - 0.5) * 1000;
      const z = (random() - 0.5) * 1000;
      expect(fields.filter((f) => inOutline(f.outline, x, z)).length).toBeLessThanOrEqual(1);
    }
  });

  it("tell the ground which crop grows where, grass in the map's woods", () => {
    for (const map of MAPS) {
      const f = map.scenery!.fields[0];
      const [x, z] = f.outline.reduce(([sx, sz], [px, pz]) => [sx + px / f.outline.length, sz + pz / f.outline.length], [0, 0]);
      expect(fieldAt(map, x, z)?.crop, map.id).toBe(f.crop);
    }
    expect(fieldAt(TRAINING, 0, 0)).toBeNull();
  });
});

describe('distances to a line', () => {
  it('measure to the nearest point of a segment and of a line', () => {
    expect(segmentDistance(0, 5, -10, 0, 10, 0)).toBeCloseTo(5);
    expect(segmentDistance(13, 4, -10, 0, 10, 0)).toBeCloseTo(5);
    expect(
      lineDistance(
        [
          [0, 0],
          [10, 0],
          [10, 10],
        ],
        12,
        5,
      ),
    ).toBeCloseTo(2);
  });
});
