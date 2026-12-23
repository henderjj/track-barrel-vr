/**
 * Rustic stone walls and bridges (docs/rustic-stone.md): the bridges'
 * arches sit over their rivers under the deck the tank rides on, a wall
 * has a pier at each free end and none where it meets another wall or a
 * house, and the ground carries the pattern the GPU draws the stones by,
 * on the walls and bridges and nowhere else.
 */

import { BoxGeometry, type BufferGeometry, Mesh, MeshStandardMaterial } from '@iwsdk/core';
import { afterAll, describe, expect, it } from 'vitest';
import { mergeParts } from '../src/scene-assets/lowpoly.js';
import { COPE, PIER, wallParts } from '../src/scene-assets/masonry.js';
import { isStonePatterned, StonePattern, stonePatterned } from '../src/scene-assets/stone-pattern.js';
import { createTerrain, freeEnds, wallJoiners } from '../src/scene-assets/terrain.scene-asset.js';
import { ARCADE, bridgeArcade, MAP_BRIDGES, waterAt } from '../src/sim/map-bridges.js';
import { useMap } from '../src/sim/maps/active-map.js';
import { block } from '../src/sim/maps/map-def.js';
import { DEFAULT_MAP } from '../src/sim/maps/map-list.js';
import { ESCORT_MAP } from '../src/sim/maps/escort.js';
import { TWO_FARMS } from '../src/sim/maps/two-farms.js';
import { cottage, stoneWall } from '../src/sim/maps/walls.js';
import { RoadPath } from '../src/sim/road-path.js';
import { groundHeight, OBSTACLES } from '../src/sim/terrain.js';

afterAll(() => useMap(DEFAULT_MAP));

describe("the bridges' arches", () => {
  for (const map of [TWO_FARMS, ESCORT_MAP]) {
    it(`on the ${map.name}: an odd number over all the water, under the deck, springing below the water`, () => {
      useMap(map);
      expect(MAP_BRIDGES.length).toBeGreaterThan(0);
      for (const b of MAP_BRIDGES) {
        const arcade = bridgeArcade(b)!;
        expect(arcade).not.toBeNull();
        const { arches, springing, crown } = arcade;
        // An odd number, one over the middle of the river.
        expect(arches.length % 2).toBe(1);
        expect(arches.length).toBeGreaterThanOrEqual(5);
        const middle = arches[(arches.length - 1) / 2];
        expect(middle[0]).toBeCloseTo(-middle[1], 6);
        // Each the same span, piers between, all within the deck.
        const span = arches[0][1] - arches[0][0];
        arches.forEach(([from, to], k) => {
          expect(to - from).toBeCloseTo(span, 6);
          if (k > 0) expect(from - arches[k - 1][1]).toBeCloseTo(ARCADE.pier, 6);
        });
        expect(arches[0][0]).toBeGreaterThan(-b.length / 2 + 1);
        expect(arches[arches.length - 1][1]).toBeLessThan(b.length / 2 - 1);
        // Every point along the bridge over water lies under an arch.
        const water = waterAt(b.x, b.z);
        for (let a = -b.length / 2; a <= b.length / 2; a += 0.25) {
          const ground = b.alongZ ? groundHeight(b.x, b.z + a) : groundHeight(b.x + a, b.z);
          if (ground < water) expect(a, `${a} m along is over water`).toBeGreaterThan(arches[0][0]);
          if (ground < water) expect(a, `${a} m along is over water`).toBeLessThan(arches[arches.length - 1][1]);
        }
        // The arches spring below the water and show at least 80 cm of opening over it.
        expect(springing).toBeLessThan(water);
        expect(crown - water).toBeGreaterThanOrEqual(0.8);
        // The arch ring stands under the string course, which stands no higher than the deck.
        expect(crown + ARCADE.ring).toBeLessThanOrEqual(b.y - ARCADE.course.low);
        expect(ARCADE.course.high).toBeGreaterThanOrEqual(0);
      }
    });
  }
});

describe("a wall's piers", () => {
  const path = new RoadPath([
    [0, 0],
    [0, 200],
  ]);
  it('stand at a lone wall’s two ends, and at the ends of a wall broken by a gateway, and nowhere between', () => {
    const lone = block('wall', 50, 50, 6, 0.35, 0.4, 1.2);
    expect(freeEnds(lone, [lone])).toEqual([true, true]);
    // A bent wall in pieces with a gateway in its middle: piers only either side of the gateway and at its two far ends.
    const wall = stoneWall(
      [
        [0, 0],
        [30, 0],
        [30, 30],
      ],
      { height: 1.3, piece: 10, kink: 0.3, seed: 5 },
      [30],
      10,
    );
    const others = wallJoiners(wall);
    const piers = wall.reduce((n, o) => n + freeEnds(o, others).filter(Boolean).length, 0);
    expect(piers).toBe(4);
  });

  it('stand at none of a closed ring’s ends, and at a cottage garden wall’s two ends a metre past the house', () => {
    const ring = stoneWall(
      [
        [0, 0],
        [20, 0],
        [20, 20],
        [0, 20],
        [0, 0],
      ],
      { height: 1.2, piece: 8, kink: 0.2, seed: 9 },
    );
    const others = wallJoiners(ring);
    for (const o of ring) expect(freeEnds(o, others)).toEqual([false, false]);
    const garden = cottage(path, 100, 12, { hx: 5, hz: 3, garden: 12, height: 5 }, 3);
    const gardenOthers = wallJoiners(garden);
    const gardenPiers = garden.reduce((n, o) => n + (o.kind === 'wall' ? freeEnds(o, gardenOthers).filter(Boolean).length : 0), 0);
    expect(gardenPiers).toBe(2);
  });

  it('are drawn wider and taller than the wall, its coping between them, both ways a wall can lie', () => {
    for (const o of [block('wall', 0, 0, 6, 0.35, 0, 1.2), block('wall', 0, 0, 0.35, 6, 0, 1.2)]) {
      const parts = wallParts(o, 0, 0, 0x8c8170, -0.5, [true, true]);
      // Body, coping course, ridge, then a pier and its cap at each end.
      expect(parts.length).toBe(7);
      const geometry = mergeParts(parts, undefined, true);
      geometry.computeBoundingBox();
      const box = geometry.boundingBox!;
      const top = groundHeight(0, 0) + o.height;
      expect(box.max.y).toBeCloseTo(top + PIER.over, 6);
      // Lengthwise, the piers stand just past the wall's ends; across, just proud of its faces.
      const long = Math.max(o.hx, o.hz);
      const extent = Math.max(box.max.x - box.min.x, box.max.z - box.min.z);
      expect(extent).toBeGreaterThan(2 * long);
      const pattern = geometry.getAttribute('pattern').array;
      expect(new Set(pattern)).toEqual(new Set([StonePattern.rubble, StonePattern.coping]));
      expect(COPE.proud).toBeLessThan(PIER.proud);
    }
  });
});

describe("the ground's stone pattern", () => {
  it('is drawn by the ground’s material, and every ground mesh carries it, set on the walls and bridges only', () => {
    useMap(TWO_FARMS);
    const counts = new Map<number, number>();
    let meshes = 0;
    createTerrain().traverse((o) => {
      if (!(o instanceof Mesh)) return;
      meshes++;
      expect(isStonePatterned(o.material as MeshStandardMaterial)).toBe(true);
      const g = o.geometry as BufferGeometry;
      const pattern = g.getAttribute('pattern');
      expect(pattern, o.name).toBeDefined();
      expect(pattern.count).toBe(g.getAttribute('position').count);
      for (const v of pattern.array as Uint8Array) counts.set(v, (counts.get(v) ?? 0) + 1);
    });
    expect(meshes).toBeGreaterThan(0);
    // Rubble on the walls, dressed blocks on the bridge, copings on both; most of the ground plain.
    for (const kind of [StonePattern.rubble, StonePattern.ashlar, StonePattern.coping]) expect(counts.get(kind) ?? 0).toBeGreaterThan(0);
    const patterned = (counts.get(1) ?? 0) + (counts.get(2) ?? 0) + (counts.get(3) ?? 0);
    expect(patterned / (patterned + (counts.get(0) ?? 0))).toBeLessThan(0.1);
    // Two Farms has walls: as many walls as obstacles say.
    expect(OBSTACLES.some((o) => o.kind === 'wall')).toBe(true);
  });

  it('is written by a merge only when asked for, from each part’s pattern', () => {
    const parts = [
      { geometry: new BoxGeometry(1, 1, 1), color: 0xffffff, pattern: StonePattern.ashlar },
      { geometry: new BoxGeometry(1, 1, 1), color: 0xffffff, position: [2, 0, 0] as const },
    ];
    expect(mergeParts(parts).getAttribute('pattern')).toBeUndefined();
    const merged = mergeParts(parts, undefined, true).getAttribute('pattern').array;
    expect(merged.length).toBe(72);
    expect(Array.from(merged.slice(0, 36)).every((v) => v === StonePattern.ashlar)).toBe(true);
    expect(Array.from(merged.slice(36)).every((v) => v === StonePattern.none)).toBe(true);
  });

  it('patches a material once, with its own program key', () => {
    const material = new MeshStandardMaterial();
    expect(stonePatterned(material)).toBe(material);
    const once = material.onBeforeCompile;
    stonePatterned(material);
    expect(material.onBeforeCompile).toBe(once);
    expect(material.customProgramCacheKey().endsWith('|stone-pattern')).toBe(true);
  });
});
