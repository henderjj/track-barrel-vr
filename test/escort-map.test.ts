import { describe, expect, it } from 'vitest';
import { driveHeight } from '../src/sim/course.js';
import { ENEMY_GUNS, obstaclesBlock } from '../src/sim/enemy-guns.js';
import { ENEMY_TANKS } from '../src/sim/enemy-tanks.js';
import { ESCORT, truckPlace } from '../src/sim/escort.js';
import { surfaceAt } from '../src/sim/ground-surface.js';
import { bridgeDeckHeight, MAP_BRIDGES, MAP_WATERS, onBridge, PARAPET, waterAt } from '../src/sim/map-bridges.js';
import { onMapRoad } from '../src/sim/map-roads.js';
import { inWood, MAP_WOODS, outsideWoods } from '../src/sim/map-woods.js';
import { useMap } from '../src/sim/maps/active-map.js';
import {
  CONVOY,
  CONVOY_ROAD,
  convoyD,
  convoyPoint,
  ESCORT_BRIDGE,
  ESCORT_MAP,
  ESCORT_WOODS,
  FARM,
  offRoad,
  RIVER,
  riverOffset,
  riverZ,
  ROAD_HALF,
  VILLAGE,
} from '../src/sim/maps/escort.js';
import { TRAINING } from '../src/sim/maps/training.js';
import { pathBlocked, planPath } from '../src/sim/nav-path.js';
import { RoadPath } from '../src/sim/road-path.js';
import { groundHeight, obstacleDistance, OBSTACLES } from '../src/sim/terrain.js';

useMap(ESCORT_MAP);
const normal: [number, number] = [0, 0];

/** How near (x, z) is to the nearest obstacle's edge, m (negative inside one). */
function clearance(x: number, z: number): number {
  let best = Infinity;
  for (const o of OBSTACLES) best = Math.min(best, obstacleDistance(o, x, z, normal));
  return best;
}

describe('a road path (F5.16)', () => {
  it('rounds its corners and measures along them', () => {
    const r = new RoadPath(
      [
        [0, 0],
        [0, -100],
        [100, -100],
      ],
      30,
    );
    // Two straights of 70 m and a quarter circle of 30 m radius.
    expect(r.length).toBeCloseTo(70 + 70 + (Math.PI / 2) * 30, 0);
    const p = r.at(35);
    expect(p.x).toBeCloseTo(0, 6);
    expect(p.z).toBeCloseTo(-35, 6);
    expect(p.heading).toBeCloseTo(0, 6);
    const q = r.at(r.length - 10);
    expect(q.x).toBeCloseTo(90, 6);
    // Facing east: heading -π/2 (positive turns left).
    expect(q.heading).toBeCloseTo(-Math.PI / 2, 6);
    expect(r.nearest(3, -50)).toBeCloseTo(50, 6);
    expect(r.offset(3, -50)).toBeCloseTo(3, 6);
    // Off the ends it stands at them.
    expect(r.at(-5).z).toBe(0);
    expect(r.at(1e6).x).toBe(100);
  });
});

describe('the convoy road (F5.16)', () => {
  it('is a finite map of its own, listed with the others', () => {
    expect(ESCORT_MAP.repeats).toBe(false);
    expect(ESCORT_MAP.size).toBe(1920);
    expect(ESCORT_MAP.edge).toBeDefined();
    expect(ESCORT_MAP.targets).toHaveLength(0);
    expect(ENEMY_GUNS.map((g) => g.name)).toEqual(['Gun A', 'Gun B', 'Gun C']);
    expect(ENEMY_TANKS.map((t) => t.name)).toEqual(['Tank A', 'Tank B']);
  });

  it('runs over 2 km from Long Wood to the farm, always north, never close to itself', () => {
    expect(CONVOY.end).toBeGreaterThan(2000);
    const at = (d: number) => convoyPoint(d);
    for (let d = -150; d < CONVOY.end + 100; d += 5) expect(at(d + 5).z).toBeLessThan(at(d).z + 1e-9);
    // Two stretches of road more than 400 m apart along it are more than 200 m apart on the ground.
    for (let a = 0; a < CONVOY_ROAD.length; a += 20) {
      for (let b = a + 400; b < CONVOY_ROAD.length; b += 20) {
        const p = CONVOY_ROAD.at(a);
        const q = CONVOY_ROAD.at(b);
        expect(Math.hypot(p.x - q.x, p.z - q.z)).toBeGreaterThan(200);
      }
    }
    // So the point of it nearest a point on it is that point.
    for (let d = -100; d < CONVOY.end; d += 37) {
      const p = convoyPoint(d);
      expect(convoyD(p.x, p.z)).toBeCloseTo(d, 3);
    }
    // In order: out of Long Wood, the village, the bridge, the farm.
    expect(CONVOY.woodEndD).toBeGreaterThan(0);
    expect(CONVOY.villageD).toBeGreaterThan(CONVOY.woodEndD);
    expect(CONVOY.bridgeD).toBeGreaterThan(CONVOY.villageD);
    expect(CONVOY.end).toBeGreaterThan(CONVOY.bridgeD);
    expect(Math.hypot(convoyPoint(CONVOY.end).x - FARM.x, convoyPoint(CONVOY.end).z - FARM.z)).toBeLessThan(5);
  });

  it('starts the tank on the road in Long Wood facing up it, the trucks waiting behind it in the wood', () => {
    const s = ESCORT_MAP.start;
    expect(offRoad(s.x, s.z)).toBeLessThan(0.01);
    expect(s.heading).toBeCloseTo(0, 6);
    expect(convoyD(s.x, s.z)).toBeCloseTo(0, 3);
    const place = { x: 0, z: 0, heading: 0 };
    for (const d of [0, -50, -70, -90, -110]) {
      truckPlace(d, true, place);
      // Clear of the trees, but in their cover: nothing 300 m off to either side sees in.
      expect(outsideWoods(ESCORT_WOODS, place.x, place.z), `truck at ${d}`).toBeGreaterThan(5);
      expect(obstaclesBlock([place.x, 2, place.z], [place.x - 300, 2, place.z])).toBe(true);
      expect(obstaclesBlock([place.x, 2, place.z], [place.x + 300, 2, place.z])).toBe(true);
    }
  });

  it('keeps the road clear, flat and dirt underfoot, but on the bridge', () => {
    for (let s = 0; s < CONVOY_ROAD.length; s += 3) {
      const p = CONVOY_ROAD.at(s);
      if (Math.max(Math.abs(p.x), Math.abs(p.z)) > ESCORT_MAP.size / 2 - ESCORT_MAP.edge!.barrier - 8) continue;
      expect(clearance(p.x, p.z), `road at ${Math.round(s)} m`).toBeGreaterThan(ROAD_HALF);
      if (onBridge(p.x, p.z)) {
        expect(surfaceAt(p.x, p.z)).toBe('gravel');
        continue;
      }
      expect(onMapRoad(p.x, p.z)).toBe(true);
      expect(surfaceAt(p.x, p.z)).toBe('dirt');
      // Flat across: the road's corridor stills the ground's waves.
      const left = CONVOY_ROAD.at(s);
      expect(Math.abs(groundHeight(left.x + 3, left.z) - groundHeight(left.x - 3, left.z))).toBeLessThan(0.1);
    }
  });

  it('crosses the river only by the bridge: its deck carries the tracks over the bed, its parapets and the banks stop a tank', () => {
    expect(MAP_BRIDGES).toEqual([ESCORT_BRIDGE]);
    expect(MAP_WATERS.length).toBeGreaterThan(1);
    expect(MAP_WATERS.every((w) => w.y === RIVER.water)).toBe(true);
    // The bed is well under the water, the water under the deck.
    expect(groundHeight(ESCORT_BRIDGE.x, RIVER.z)).toBeLessThan(RIVER.water - 0.5);
    expect(waterAt(ESCORT_BRIDGE.x, RIVER.z)).toBe(RIVER.water);
    expect(bridgeDeckHeight(ESCORT_BRIDGE.x, RIVER.z)).toBe(ESCORT_BRIDGE.y);
    expect(driveHeight(ESCORT_BRIDGE.x, RIVER.z)).toBe(ESCORT_BRIDGE.y);
    // The deck meets the road at each end within a few centimetres.
    for (const side of [-1, 1]) {
      const z = RIVER.z + side * (ESCORT_BRIDGE.length / 2 - 0.5);
      expect(Math.abs(driveHeight(ESCORT_BRIDGE.x, z) - groundHeight(ESCORT_BRIDGE.x, z + side))).toBeLessThan(0.15);
    }
    // A parapet just off the deck's edge.
    expect(clearance(ESCORT_BRIDGE.x + ESCORT_BRIDGE.half + PARAPET.thick / 2, RIVER.z)).toBeLessThan(0);
    // Along the river either side, the banks.
    for (let x = -850; x <= 850; x += 10) {
      if (Math.abs(x - ESCORT_BRIDGE.x) < ESCORT_BRIDGE.half + 1) continue;
      expect(clearance(x, riverZ(x)), `river at x ${x}`).toBeLessThanOrEqual(0);
      // And at its water's edges.
      for (const side of [-1, 1]) expect(clearance(x, riverZ(x) + side * 15), `river's bank at x ${x}`).toBeLessThanOrEqual(0);
    }
    // Its parapets and banks stand below a sight line across the river at a hull's height.
    expect(obstaclesBlock([0, 1, riverZ(0) + 60], [0, 1, riverZ(0) - 60])).toBe(false);
    expect(obstaclesBlock([-500, 1, riverZ(-500) + 60], [-500, 1, riverZ(-500) - 60])).toBe(false);
    expect(obstaclesBlock([ESCORT_BRIDGE.x + 30, 1.6, RIVER.z], [ESCORT_BRIDGE.x - 30, 1.6, RIVER.z])).toBe(false);
  });

  it('winds the river up- and downstream, straight and square across the road at the bridge, its water in its bed and nowhere else', () => {
    // Straight for 45 m either side of the bridge.
    for (let x = ESCORT_BRIDGE.x - 45; x <= ESCORT_BRIDGE.x + 45; x += 5) expect(riverZ(x)).toBe(RIVER.z);
    // Bending well north and south of that line elsewhere, both ways, east and west of the bridge.
    let north = 0;
    let south = 0;
    for (const [from, to] of [
      [-960, ESCORT_BRIDGE.x - 200],
      [ESCORT_BRIDGE.x + 200, 960],
    ]) {
      let lo = Infinity;
      let hi = -Infinity;
      for (let x = from; x <= to; x += 4) {
        lo = Math.min(lo, riverZ(x));
        hi = Math.max(hi, riverZ(x));
      }
      expect(hi - lo, `river between x ${from} and ${to}`).toBeGreaterThan(50);
      north = Math.max(north, RIVER.z - lo);
      south = Math.max(south, hi - RIVER.z);
    }
    expect(north).toBeGreaterThan(30);
    expect(south).toBeGreaterThan(30);
    // Gently: never turning faster than a 60 m radius bend would.
    for (let x = -900; x < 900; x += 4) {
      const a = Math.atan2(riverZ(x + 4) - riverZ(x), 4);
      const b = Math.atan2(riverZ(x + 8) - riverZ(x + 4), 4);
      expect(Math.abs(b - a) / 4, `bend at x ${x}`).toBeLessThan(1 / 60);
    }
    // Water down its middle all the way, in a bed well under it; the ground either side of the bed above it.
    for (let x = -880; x <= 880; x += 8) {
      const z = riverZ(x);
      expect(waterAt(x, z), `water at x ${x}`).toBe(RIVER.water);
      expect(groundHeight(x, z), `bed at x ${x}`).toBeLessThan(RIVER.water - 0.5);
      // Square to its line.
      const slope = (riverZ(x + 1) - riverZ(x - 1)) / 2;
      const n = Math.hypot(1, slope);
      for (const side of [-1, 1]) {
        const off = side * (RIVER.half + 2);
        expect(groundHeight(x - (slope / n) * off, z + off / n), `bank at x ${x}`).toBeGreaterThan(RIVER.water + 0.5);
      }
    }
    // It keeps out of the village and off the road but at the bridge.
    for (let s = 0; s < CONVOY_ROAD.length; s += 5) {
      const p = CONVOY_ROAD.at(s);
      if (onBridge(p.x, p.z) || Math.abs(p.z - RIVER.z) < ESCORT_BRIDGE.length / 2 + 2) continue;
      expect(riverOffset(p.x, p.z), `road at ${s}`).toBeGreaterThan(RIVER.half);
    }
    expect(riverOffset(VILLAGE.x, VILLAGE.z)).toBeGreaterThan(VILLAGE.radius + 100);
  });

  it('gives the crewmate a way over the bridge and none across the water', () => {
    expect(pathBlocked(ESCORT_BRIDGE.x, RIVER.z)).toBe(false);
    expect(pathBlocked(ESCORT_BRIDGE.x + 200, riverZ(ESCORT_BRIDGE.x + 200))).toBe(true);
    const from = convoyPoint(CONVOY.bridgeD - 100);
    const to = convoyPoint(CONVOY.bridgeD + 100);
    const way = planPath(from.x, from.z, to.x, to.z);
    expect(way.length).toBeGreaterThan(0);
  });

  it('has woods no one sees through, and a village of houses along the road', () => {
    expect(MAP_WOODS).toBe(ESCORT_WOODS);
    for (const w of ESCORT_WOODS) {
      // Natural outlines: no box, its radius from the middle wandering in and out round it.
      const radii = w.outline.map(([x, z]) => Math.hypot(x - w.x, z - w.z));
      expect(w.outline.length, w.name).toBeGreaterThanOrEqual(16);
      expect(Math.max(...radii) / Math.min(...radii), w.name).toBeGreaterThan(1.25);
      // Its strips stand where its trees do: 3 m in from the outline is in a strip or within 3 m of one,
      // and 3 m out from it clear of every strip.
      for (const [px, pz] of w.outline) {
        const r = Math.hypot(px - w.x, pz - w.z);
        const inX = w.x + ((px - w.x) * (r - 3)) / r;
        const inZ = w.z + ((pz - w.z) * (r - 3)) / r;
        expect(clearance(inX, inZ), `${w.name} at ${Math.round(px)}, ${Math.round(pz)}`).toBeLessThan(3);
        expect(inWood(w, inX, inZ)).toBe(true);
      }
      // No one sees through it, across its middle, at a turret's height.
      let west = Infinity;
      let east = -Infinity;
      for (const [x] of w.outline) {
        west = Math.min(west, x);
        east = Math.max(east, x);
      }
      expect(obstaclesBlock([west - 20, 3, w.z], [east + 20, 3, w.z]), w.name).toBe(true);
    }
    expect(OBSTACLES.filter((o) => o.kind === 'wood').length).toBeGreaterThan(50);
    // Long Wood's two halves are cut straight along the road, leaving it clear.
    for (let z = 500; z < 880; z += 10) expect(clearance(-560, z), `Long Wood at z ${z}`).toBeGreaterThan(12);
    const houses = OBSTACLES.filter((o) => o.kind === 'house' && Math.hypot(o.x - VILLAGE.x, o.z - VILLAGE.z) < VILLAGE.radius);
    expect(houses.length).toBeGreaterThanOrEqual(8);
    for (const h of houses) expect(offRoad(h.x, h.z)).toBeGreaterThan(ROAD_HALF + 6);
  });

  it('stands its guns on open ground and runs its tanks clear of every obstacle', () => {
    for (const g of ENEMY_GUNS) expect(clearance(g.x, g.z), g.name).toBeGreaterThan(5);
    for (const t of ENEMY_TANKS) {
      const [a, b] = t.points;
      for (let u = 0; u <= 1; u += 0.02) expect(clearance(a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u), t.name).toBeGreaterThan(4);
    }
  });

  it('keeps the trucks where they were on the training area, numbers aside', () => {
    expect(ESCORT.trucks).toBe(4);
    expect(ESCORT.gap).toBe(50);
    expect(ESCORT.spacing).toBe(20);
    expect(ESCORT.destination).toBe('the farm');
  });

  it('puts back the training area on switching back', () => {
    useMap(TRAINING);
    expect(MAP_BRIDGES).toHaveLength(0);
    expect(MAP_WATERS).toHaveLength(0);
    expect(MAP_WOODS).toHaveLength(0);
    expect(OBSTACLES.some((o) => o.kind === 'wood')).toBe(false);
    useMap(ESCORT_MAP);
  });
});
