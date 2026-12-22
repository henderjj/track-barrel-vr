/**
 * The map framework (F5.12, docs/map-framework.md): every map is sound, the
 * obstacle grid finds what walking the list finds, and switching the active
 * map carries the ground, the obstacles, the targets, the enemies, the
 * commander's map and the crewmate's route with it, and back. A small
 * finite test map stands in for the maps F5.13 onwards add.
 */

import { type BufferGeometry, Mesh } from '@iwsdk/core';
import { afterAll, describe, expect, it } from 'vitest';
import { createTerrain } from '../src/scene-assets/terrain.scene-asset.js';
import { parseSettings } from '../src/settings.js';
import { AI_TARGETS, AI_WRECK_TARGETS, COURSE_TARGET_FIRST, ENEMY_TARGET_FIRST, TARGET_NAMES, targetFaces } from '../src/sim/ballistics.js';
import { COLUMN_LENGTH, COLUMN_ROUTE } from '../src/sim/column.js';
import { ROUTE } from '../src/sim/crew-bot.js';
import { ENEMY_COUNT, ENEMY_GUNS, FIRST_COLUMN, FIRST_HILL, FIRST_TANK } from '../src/sim/enemy-guns.js';
import { ENEMY_TANKS, HILL_TANKS, routeLength } from '../src/sim/enemy-tanks.js';
import { FIELD_MAP, GRID_ORIGIN, MAP_WIDTH } from '../src/sim/field-map.js';
import { surfaceAt } from '../src/sim/ground-surface.js';
import { activeMap, useMap } from '../src/sim/maps/active-map.js';
import { block, GROUND_TRIANGLE_BUDGET, type MapDef } from '../src/sim/maps/map-def.js';
import { DEFAULT_MAP, mapById, MAPS } from '../src/sim/maps/map-list.js';
import { BIATHLON } from '../src/sim/maps/biathlon.js';
import { TRAINING } from '../src/sim/maps/training.js';
import { NAV_PLACES } from '../src/sim/nav-course.js';
import { obstaclesAlong, obstaclesNear } from '../src/sim/obstacle-grid.js';
import { RANGE_TARGETS } from '../src/sim/range.js';
import { rng } from '../src/sim/random.js';
import { SUMMER_DAY } from '../src/sim/maps/looks.js';
import { CELL, cornerHeight, groundHeight, type Obstacle, obstacleDistance, OBSTACLES, TILE, wrapTile } from '../src/sim/terrain.js';

/** A small finite map: a flat start, one bump, a few obstacles, one target and one gun, nothing drawn on it. */
const FIELD: MapDef = {
  id: 'test-field',
  name: 'Test field',
  size: 384,
  repeats: false,
  start: { x: 0, z: 0, heading: 0 },
  look: SUMMER_DAY,
  ground: {
    cell: 16,
    waves: [[0.5, 2, 1]],
    flats: [{ kind: 'circle', x: 0, z: 0, radius: 30, blend: 20 }],
    reliefs: [{ kind: 'bump', across: 'x', at: 96, half: 32, height: 4, from: -64, to: 64, fade: 16 }],
  },
  obstacles: {
    seed: 7,
    rocks: 12,
    walls: 3,
    houses: 2,
    spacing: 6,
    first: [],
    placeable: (o) => Math.hypot(o.x, o.z) > 60,
    keep: () => true,
    fixed: [block('house', -100, -100, 3, 4, 0, 3)],
  },
  scatter: { seed: 3, count: 20 },
  fixtures: [],
  targets: [{ range: 150, across: 0, kind: 'tank' }],
  enemies: {
    guns: [{ name: 'Gun X', x: -120, z: -150, yaw: 0, meetZ: -50 }],
    tanks: [],
    column: {
      name: 'Column',
      points: [
        [150, -170],
        [-150, -170],
      ],
      meetZ: -170,
      meetD: 0,
    },
    hill: [],
  },
  commander: {
    fieldMap: { west: -192, east: 192, north: -192, south: 192 },
    gridOrigin: { x: -200, z: 200 },
    navPlaces: [{ name: 'the house', x: -90, z: -90 }],
  },
  crewRoute: [{ x: 0, z: -100, kmh: 10, halt: 5 }],
};

/** Triangles and meshes in the active map's drawn ground. */
function drawn(): { triangles: number; meshes: Mesh[] } {
  let triangles = 0;
  const meshes: Mesh[] = [];
  createTerrain().traverse((o) => {
    if (!(o instanceof Mesh)) return;
    meshes.push(o);
    const g = o.geometry as BufferGeometry;
    triangles += (g.index ? g.index.count : g.attributes.position.count) / 3;
  });
  return { triangles, meshes };
}

/** Every obstacle of `list` within `radius` of (x, z), walking the whole list. */
function bruteNear(list: readonly Obstacle[], x: number, z: number, radius: number): Set<Obstacle> {
  const normal: [number, number] = [0, 0];
  return new Set(list.filter((o) => obstacleDistance(o, x, z, normal) < radius));
}

afterAll(() => useMap(DEFAULT_MAP));

describe('the maps', () => {
  it('each have their own id, the training area first and the default', () => {
    expect(new Set(MAPS.map((m) => m.id)).size).toBe(MAPS.length);
    expect(DEFAULT_MAP).toBe(TRAINING);
    expect(mapById('training')).toBe(TRAINING);
    expect(mapById('nowhere')).toBeNull();
    expect(activeMap()).toBe(TRAINING);
  });

  it('each have a side the drawn ground can cut into half-side chunks of whole cells', () => {
    for (const map of [...MAPS, FIELD]) expect((map.size / 2) % map.ground.cell, map.id).toBe(0);
  });

  it('start from ?map=, and an id no map has starts on the training area', () => {
    expect(parseSettings('').map).toBe('training');
    expect(parseSettings('?map=training').map).toBe('training');
    expect(parseSettings('?map=nowhere').map).toBe('training');
  });

  it("each keep their drawn ground within the headset's budget", () => {
    for (const map of MAPS) {
      useMap(map);
      const { triangles, meshes } = drawn();
      expect(triangles, `${map.name}: ${triangles} triangles`).toBeLessThanOrEqual(GROUND_TRIANGLE_BUDGET);
      expect(meshes.length, `${map.name}: ${meshes.length} meshes`).toBeLessThanOrEqual(40);
    }
    useMap(DEFAULT_MAP);
  });
});

describe('the obstacle grid', () => {
  it('finds every obstacle near a point that walking the list finds', () => {
    for (const map of [TRAINING, FIELD]) {
      useMap(map);
      const random = rng(21);
      for (let k = 0; k < 2000; k++) {
        const x = (random() - 0.5) * 2 * TILE;
        const z = (random() - 0.5) * 2 * TILE;
        const radius = 1 + random() * 30;
        const found = new Set(obstaclesNear(OBSTACLES, x, z, radius));
        for (const o of bruteNear(OBSTACLES, x, z, radius))
          expect(
            found.has(o),
            `${map.id}: the ${o.kind} at (${o.x.toFixed(0)}, ${o.z.toFixed(0)}) from (${x.toFixed(0)}, ${z.toFixed(0)})`,
          ).toBe(true);
      }
    }
    useMap(DEFAULT_MAP);
  });

  it('finds every obstacle a line passes over that walking the list finds', () => {
    for (const map of [TRAINING, FIELD]) {
      useMap(map);
      const random = rng(22);
      for (let k = 0; k < 300; k++) {
        const ax = (random() - 0.5) * TILE;
        const az = (random() - 0.5) * TILE;
        const bearing = random() * 2 * Math.PI;
        const length = 10 + random() * 400;
        const bx = ax + Math.sin(bearing) * length;
        const bz = az - Math.cos(bearing) * length;
        const found = new Set(obstaclesAlong(OBSTACLES, ax, az, bx, bz));
        // Points every metre along the line: any obstacle within a metre of one of them must be found.
        const steps = Math.ceil(length);
        for (let s = 0; s <= steps; s++) {
          const x = ax + ((bx - ax) * s) / steps;
          const z = az + ((bz - az) * s) / steps;
          for (const o of bruteNear(OBSTACLES, x, z, 1))
            expect(found.has(o), `${map.id}: the ${o.kind} at (${o.x.toFixed(0)}, ${o.z.toFixed(0)})`).toBe(true);
        }
      }
    }
    useMap(DEFAULT_MAP);
  });
});

describe('switching the active map', () => {
  const before = {
    obstacles: JSON.stringify(OBSTACLES),
    names: [...TARGET_NAMES],
    heights: Array.from({ length: 200 }, (_, i) => groundHeight(i * 7.3 - 700, i * -5.1 + 300)),
    faces: JSON.stringify(targetFaces()),
  };

  it('builds the new map ground: its size, its waves, its flats and reliefs, and no wrapping on a finite map', () => {
    useMap(FIELD);
    expect(activeMap()).toBe(FIELD);
    expect(TILE).toBe(384);
    expect(CELL).toBe(16);
    expect(wrapTile(500)).toBe(500);
    expect(groundHeight(0, 0)).toBe(0);
    // The bump's line is on a cell corner, and the wave crosses zero there.
    expect(cornerHeight(6, 0)).toBeCloseTo(4, 6);
    expect(groundHeight(96 + 32, 0)).toBeCloseTo(0.5 * Math.sin(((2 * Math.PI) / 384) * 2 * 128), 6);
  });

  it('places its obstacles by its own rules', () => {
    useMap(FIELD);
    expect(OBSTACLES[OBSTACLES.length - 1]).toEqual(FIELD.obstacles.fixed[0]);
    expect(OBSTACLES.length).toBeGreaterThan(10);
    expect(OBSTACLES.length).toBeLessThanOrEqual(12 + 3 + 2 + 1);
    for (const o of OBSTACLES.slice(0, -1)) expect(Math.hypot(o.x, o.z)).toBeGreaterThan(60);
  });

  it('gives the shells its targets and its enemies, and no course boards where it has no course', () => {
    useMap(FIELD);
    expect(RANGE_TARGETS).toBe(FIELD.targets);
    expect(ENEMY_GUNS).toBe(FIELD.enemies.guns);
    expect(ENEMY_TANKS).toHaveLength(0);
    expect(HILL_TANKS).toHaveLength(0);
    expect(COLUMN_ROUTE).toBe(FIELD.enemies.column);
    expect(COLUMN_LENGTH).toBe(routeLength(FIELD.enemies.column));
    expect([FIRST_TANK, FIRST_COLUMN, FIRST_HILL, ENEMY_COUNT]).toEqual([1, 1, 5, 5]);
    expect(COURSE_TARGET_FIRST).toBe(1);
    expect(ENEMY_TARGET_FIRST).toBe(1);
    expect(targetFaces()).toHaveLength(1 + ENEMY_COUNT + AI_TARGETS + AI_WRECK_TARGETS);
    // Then the AI fight's enemy tanks (F5.20), guns (F5.22) and wrecks, on every map.
    expect(TARGET_NAMES).toEqual([
      'the 150 m tank',
      'gun X',
      'lead tank',
      'lorry 1',
      'lorry 2',
      'rear tank',
      'tank A',
      'tank B',
      'tank C',
      'tank D',
      'tank E',
      'their gun 1',
      'their gun 2',
      // Then each AI tank's wreck (capture the flag: shot again, it burns out).
      ...Array.from({ length: AI_WRECK_TARGETS }, () => 'a wreck'),
    ]);
  });

  it('gives the commander its map and places, and the crewmate its route', () => {
    useMap(FIELD);
    expect(FIELD_MAP).toBe(FIELD.commander.fieldMap);
    expect(MAP_WIDTH).toBe(384);
    expect(GRID_ORIGIN).toBe(FIELD.commander.gridOrigin);
    expect(NAV_PLACES).toBe(FIELD.commander.navPlaces);
    expect(ROUTE).toBe(FIELD.crewRoute);
  });

  it('has only grass under the tracks where it has no roads or course', () => {
    useMap(FIELD);
    expect(surfaceAt(0, 0)).toBe('grass');
    expect(surfaceAt(0, -300)).toBe('grass');
  });

  it('draws only its own square, once', () => {
    useMap(FIELD);
    const { meshes } = drawn();
    // In squares of about 400 m: this one is a single square.
    expect(meshes).toHaveLength(1);
    for (const m of meshes) {
      m.geometry.computeBoundingBox();
      const box = m.geometry.boundingBox!;
      expect(box.min.x).toBeGreaterThanOrEqual(-192 - 6);
      expect(box.max.x).toBeLessThanOrEqual(192 + 6);
      expect(box.min.z).toBeGreaterThanOrEqual(-192 - 6);
      expect(box.max.z).toBeLessThanOrEqual(192 + 6);
    }
  });

  it('draws a finite map with an edge in 400 m squares, its woods inside its edge and its hills beyond (F5.13)', () => {
    useMap(BIATHLON);
    const { meshes } = drawn();
    const squares = meshes.filter((m) => !m.name.includes('hills'));
    const hills = meshes.filter((m) => m.name.includes('hills'));
    expect(squares).toHaveLength(16);
    expect(hills).toHaveLength(12);
    const half = BIATHLON.size / 2;
    const chunk = BIATHLON.size / 4;
    for (const m of squares) {
      m.geometry.computeBoundingBox();
      const box = m.geometry.boundingBox!;
      // Its own 400 m square, and any of the map's woods whose middle is in it, which it draws whole (F5.18's lane wood reaches across a square's side).
      const [r, c] = m.name.replace('Ground ', '').split(',').map(Number);
      const reach = {
        west: -half + r * chunk - 10,
        east: -half + (r + 1) * chunk + 10,
        north: -half + c * chunk - 10,
        south: -half + (c + 1) * chunk + 10,
      };
      for (const w of BIATHLON.woods ?? []) {
        if (Math.floor((w.x + half) / chunk) !== r || Math.floor((w.z + half) / chunk) !== c) continue;
        for (const [x, z] of w.outline) {
          reach.west = Math.min(reach.west, x - 6);
          reach.east = Math.max(reach.east, x + 6);
          reach.north = Math.min(reach.north, z - 6);
          reach.south = Math.max(reach.south, z + 6);
        }
      }
      expect(box.min.x).toBeGreaterThanOrEqual(reach.west);
      expect(box.max.x).toBeLessThanOrEqual(reach.east);
      expect(box.min.z).toBeGreaterThanOrEqual(reach.north);
      expect(box.max.z).toBeLessThanOrEqual(reach.south);
      expect(Math.max(-box.min.x, box.max.x, -box.min.z, box.max.z)).toBeLessThanOrEqual(half + 6);
    }
    for (const m of hills) {
      m.geometry.computeBoundingBox();
      const box = m.geometry.boundingBox!;
      // Each lies beyond the edge on one side, and reaches out past the fog.
      const out = Math.max(-box.max.x, box.min.x, -box.max.z, box.min.z);
      expect(out).toBeGreaterThanOrEqual(half - 1e-6);
      expect(Math.max(-box.min.x, box.max.x, -box.min.z, box.max.z)).toBeGreaterThan(half + 800);
    }
    useMap(TRAINING);
  });

  it('puts everything back on switching back to the training area', () => {
    useMap(FIELD);
    useMap(TRAINING);
    expect(JSON.stringify(OBSTACLES)).toBe(before.obstacles);
    expect(TARGET_NAMES).toEqual(before.names);
    expect(Array.from({ length: 200 }, (_, i) => groundHeight(i * 7.3 - 700, i * -5.1 + 300))).toEqual(before.heights);
    expect(JSON.stringify(targetFaces())).toBe(before.faces);
    // The course is the biathlon ground's (F5.13): the enemies follow the range's three targets.
    expect(COURSE_TARGET_FIRST).toBe(3);
    expect(ENEMY_TARGET_FIRST).toBe(3);
    expect(surfaceAt(0, -50)).toBe('dirt');
  });
});
