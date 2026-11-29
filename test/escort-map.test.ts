import { describe, expect, it } from 'vitest';
import { driveHeight } from '../src/sim/course.js';
import { ENEMY_GUNS, obstaclesBlock } from '../src/sim/enemy-guns.js';
import { ENEMY_TANKS } from '../src/sim/enemy-tanks.js';
import { ESCORT, truckPlace } from '../src/sim/escort.js';
import { surfaceAt } from '../src/sim/ground-surface.js';
import { bridgeDeckHeight, MAP_BRIDGES, MAP_WATERS, onBridge, PARAPET, waterAt } from '../src/sim/map-bridges.js';
import { onMapRoad } from '../src/sim/map-roads.js';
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
    const r = new RoadPath([[0, 0], [0, -100], [100, -100]], 30);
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
    const [west, east] = ESCORT_WOODS;
    const place = { x: 0, z: 0, heading: 0 };
    for (const d of [0, -50, -70, -90, -110]) {
      truckPlace(d, true, place);
      expect(place.x).toBeGreaterThan(west.x + west.hx);
      expect(place.x).toBeLessThan(east.x - east.hx);
      expect(place.z).toBeGreaterThan(west.z - west.hz);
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
    expect(MAP_WATERS).toHaveLength(1);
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
    for (const x of [-700, -300, 0, 90, 112, 400, 800]) expect(clearance(x, RIVER.z), `river at x ${x}`).toBeLessThanOrEqual(0);
    // Its parapets and banks stand below a sight line across the river at a hull's height.
    expect(obstaclesBlock([0, 1, RIVER.z + 60], [0, 1, RIVER.z - 60])).toBe(false);
    expect(obstaclesBlock([ESCORT_BRIDGE.x + 30, 1.6, RIVER.z], [ESCORT_BRIDGE.x - 30, 1.6, RIVER.z])).toBe(false);
  });

  it("gives the crewmate a way over the bridge and none across the water", () => {
    expect(pathBlocked(ESCORT_BRIDGE.x, RIVER.z)).toBe(false);
    expect(pathBlocked(ESCORT_BRIDGE.x + 200, RIVER.z)).toBe(true);
    const from = convoyPoint(CONVOY.bridgeD - 100);
    const to = convoyPoint(CONVOY.bridgeD + 100);
    const way = planPath(from.x, from.z, to.x, to.z);
    expect(way.length).toBeGreaterThan(0);
  });

  it('has woods no one sees through, and a village of houses along the road', () => {
    expect(ESCORT_WOODS.every((w) => w.kind === 'wood' && OBSTACLES.includes(w))).toBe(true);
    // Across Long Wood's west half at a turret's height.
    const w = ESCORT_WOODS[0];
    expect(obstaclesBlock([w.x - w.hx - 20, 3, w.z], [w.x + w.hx + 20, 3, w.z])).toBe(true);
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
    expect(OBSTACLES.some((o) => o.kind === 'wood')).toBe(false);
    useMap(ESCORT_MAP);
  });
});
