import { describe, expect, it } from 'vitest';
import { AMBUSH } from '../src/sim/ambush.js';
import { COLUMN_ROUTE, COLUMN_SIZE } from '../src/sim/column.js';
import { ENEMY_COUNT, FIRST_COLUMN } from '../src/sim/enemy-guns.js';
import { surfaceAt } from '../src/sim/ground-surface.js';
import { MAP_ROADS, onMapRoad, roadOffset } from '../src/sim/map-roads.js';
import { useMap } from '../src/sim/maps/active-map.js';
import { AMBUSH_GROUND, AMBUSH_MARCH, AMBUSH_ROADS, AMBUSH_SP, AMBUSH_WALL, FARM_X, ROAD_Z, SPUR } from '../src/sim/maps/ambush.js';
import { mapById, MAPS } from '../src/sim/maps/map-list.js';
import { TRAINING } from '../src/sim/maps/training.js';
import { pathBlocked, planPath } from '../src/sim/nav-path.js';
import { groundHeight, obstacleDistance, OBSTACLES } from '../src/sim/terrain.js';
import { MAP_ROAD_LIFT, mapRoadParts } from '../src/scene-assets/map-road.scene-asset.js';

/**
 * The ambush ground (F5.15, docs/ambush-map.md): Ambush a column's own
 * map, with its own road, the farm at its crossroads, the field wall line
 * the crew waits behind and the spur that hides the column's approach.
 */

useMap(AMBUSH_GROUND);
const normal: [number, number] = [0, 0];
const HALF = AMBUSH_GROUND.size / 2;
const WOODS = HALF - (AMBUSH_GROUND.edge?.barrier ?? 0);

describe('the ambush ground (F5.15)', () => {
  it('is a finite map of its own, in the list, with the column and no other enemy, range or course', () => {
    expect(MAPS).toContain(AMBUSH_GROUND);
    expect(mapById('ambush')).toBe(AMBUSH_GROUND);
    expect(AMBUSH_GROUND.repeats).toBe(false);
    expect(AMBUSH_GROUND.fixtures).toEqual([]);
    expect(AMBUSH_GROUND.targets).toEqual([]);
    expect(FIRST_COLUMN).toBe(0);
    expect(COLUMN_SIZE).toBe(4);
    expect(ENEMY_COUNT).toBe(4);
    expect(MAP_ROADS).toBe(AMBUSH_ROADS);
    // The training area no longer has the column (F5.15), nor any roads of its own.
    useMap(TRAINING);
    try {
      expect(COLUMN_SIZE).toBe(0);
      expect(COLUMN_ROUTE.points).toHaveLength(0);
      expect(MAP_ROADS).toHaveLength(0);
    } finally {
      useMap(AMBUSH_GROUND);
    }
  });

  it('lays its roads flat, from the woods to the woods, dirt underfoot and drawn just proud of the ground', () => {
    // The column's road across the map and the farm road north into the woods.
    expect(AMBUSH_ROADS).toHaveLength(2);
    for (let x = -WOODS + 10; x <= WOODS - 10; x += 8) {
      for (const dz of [-3, 0, 3]) {
        expect(groundHeight(x, ROAD_Z + dz), `the road at x ${x}`).toBeCloseTo(0, 6);
        expect(surfaceAt(x, ROAD_Z + dz)).toBe('dirt');
      }
    }
    for (let z = ROAD_Z; z >= -WOODS + 10; z -= 8) {
      expect(groundHeight(FARM_X, z)).toBeCloseTo(0, 6);
      expect(onMapRoad(FARM_X + 3, z)).toBe(true);
    }
    // Off the road, grass.
    expect(surfaceAt(0, ROAD_Z + 10)).toBe('grass');
    expect(onMapRoad(0, ROAD_Z + 4)).toBe(false);
    // The corner where the farm road leaves is filled: each stretch is drawn on by its half.
    expect(onMapRoad(FARM_X - 3.4, ROAD_Z - 3.4)).toBe(true);
    // The ribbon stands its lift above the ground at every vertex.
    const parts = mapRoadParts();
    expect(parts.length).toBeGreaterThan(20);
    for (const { part } of parts) {
      const pos = part.geometry.attributes.position;
      for (let i = 0; i < pos.count; i += 7) {
        expect(pos.getY(i) - groundHeight(pos.getX(i), pos.getZ(i))).toBeCloseTo(MAP_ROAD_LIFT, 5);
        expect(Math.max(Math.abs(pos.getX(i)), Math.abs(pos.getZ(i)))).toBeLessThan(HALF);
      }
    }
  });

  it('keeps the field between the wall and the road clear and flat but for the spur, the wall line on one height with the crew behind it', () => {
    for (const o of OBSTACLES) {
      if (o.kind === 'edge' || o.z === AMBUSH_WALL.z) continue;
      // Nothing but the wall line between the walls and the road, out to where the column comes round the spur and turns away north.
      const inField = o.x > FARM_X - 40 && o.x < 420 && o.z > ROAD_Z - 20 && o.z < AMBUSH_WALL.z + 20;
      expect(inField, `a ${o.kind} at ${o.x.toFixed(0)}, ${o.z.toFixed(0)}`).toBe(false);
    }
    // Seven 30 m stretches with 4 m gates between, the middle one the ambush's.
    const line = OBSTACLES.filter((o) => o.kind === 'wall' && o.z === AMBUSH_WALL.z).sort((a, b) => a.x - b.x);
    expect(line).toHaveLength(7);
    expect(line[3]).toBe(AMBUSH_WALL);
    for (let i = 1; i < line.length; i++) expect(line[i].x - line[i - 1].x - 2 * line[i].hx).toBeCloseTo(4, 6);
    // The wall and the tank behind it stand within a centimetre of one height, a little above the road.
    expect(Math.abs(groundHeight(AMBUSH.x, AMBUSH.z) - groundHeight(AMBUSH_WALL.x, AMBUSH_WALL.z))).toBeLessThan(0.01);
    expect(groundHeight(AMBUSH.x, AMBUSH.z)).toBeGreaterThan(1);
    // The spur stands 3 m high (on the rise's foot) and dies away before the road's corridor.
    expect(groundHeight(SPUR.at, (SPUR.from + SPUR.to) / 2)).toBeGreaterThan(SPUR.height);
    expect(groundHeight(SPUR.at, (SPUR.from + SPUR.to) / 2)).toBeLessThan(SPUR.height + 0.5);
    expect(SPUR.from - SPUR.fade).toBeGreaterThan(ROAD_Z + 17);
  });

  it('gives the column passing room past every farm building and rock', () => {
    for (const o of OBSTACLES) {
      if (o.kind === 'edge') continue;
      expect(roadOffset(AMBUSH_ROADS, o.x, o.z) - o.r, `a ${o.kind} at ${o.x.toFixed(0)}, ${o.z.toFixed(0)}`).toBeGreaterThan(14);
    }
  });

  it('starts the tank at SP, out of sight of the road, with a clear way from SP to the ambush and the march inside the woods', () => {
    expect(AMBUSH_GROUND.start).toBe(AMBUSH_SP);
    expect(AMBUSH_SP.z - AMBUSH.z).toBe(600);
    for (const o of OBSTACLES) expect(obstacleDistance(o, AMBUSH_SP.x, AMBUSH_SP.z, normal)).toBeGreaterThan(20);
    const points: [number, number][] = [AMBUSH_MARCH.rp1, AMBUSH_MARCH.rp2, [AMBUSH.x, AMBUSH.z]];
    let [fx, fz] = [AMBUSH_SP.x, AMBUSH_SP.z];
    for (const [x, z] of points) {
      expect(pathBlocked(x, z)).toBe(false);
      expect(planPath(fx, fz, x, z).length).toBeGreaterThan(0);
      expect(Math.max(Math.abs(x), Math.abs(z))).toBeLessThan(WOODS);
      [fx, fz] = [x, z];
    }
  });

  it('gives the crewmate a route it can drive, and the map course places off the walls and houses', () => {
    const route = AMBUSH_GROUND.crewRoute;
    expect(Array.isArray(route)).toBe(true);
    if (!Array.isArray(route)) return;
    for (const leg of route) expect(pathBlocked(leg.x, leg.z), `${leg.x}, ${leg.z}`).toBe(false);
    for (const p of AMBUSH_GROUND.commander.navPlaces) {
      expect(pathBlocked(p.x, p.z), p.name).toBe(false);
      const { west, east, north, south } = AMBUSH_GROUND.commander.fieldMap;
      expect(p.x > west && p.x < east && p.z > north && p.z < south, p.name).toBe(true);
    }
  });
});
