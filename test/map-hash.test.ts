/**
 * The training map is today's world exactly (F5.12, docs/map-framework.md):
 * everything a map decides, hashed. Each part's hash was taken from the
 * world as it stood before the map framework (main at 1a01527, with
 * terrain.ts building the one world by hand), so a refactor that moves
 * a height, an obstacle, a target, an enemy, a route or a drawn vertex
 * fails here and names the part that moved.
 *
 * A change that is meant to move something on the training map (F5.13
 * takes the biathlon course off it) updates that part's hash in the same
 * pull request, and says so.
 */

import { BufferGeometry, Mesh } from '@iwsdk/core';
import { describe, expect, it } from 'vitest';
import { createTerrain } from '../src/scene-assets/terrain.scene-asset.js';
import {
  AI_TARGET_FIRST,
  armouredTargets,
  COURSE_TARGET_FIRST,
  ENEMY_TARGET_FIRST,
  softTargets,
  TARGET_NAMES,
  targetFaces,
  type Vec3,
} from '../src/sim/ballistics.js';
import { COLUMN_ROUTE } from '../src/sim/column.js';
import { BOX_X, COURSE_START, COURSE_TARGETS, OBSTACLE_SPOTS } from '../src/sim/course.js';
import { COURSE_ROUTE, RACE_ROUTE, ROUTE } from '../src/sim/crew-bot.js';
import { ENEMY_COUNT, ENEMY_GUNS, FIRST_COLUMN, FIRST_HILL, FIRST_TANK, groundBlocks, obstaclesBlock } from '../src/sim/enemy-guns.js';
import { ENEMY_TANKS, HILL_TANKS } from '../src/sim/enemy-tanks.js';
import { FIELD_MAP, GRID_ORIGIN, mapFeatures } from '../src/sim/field-map.js';
import { surfaceAt } from '../src/sim/ground-surface.js';
import { pathBlocked } from '../src/sim/nav-path.js';
import { NAV_PLACES } from '../src/sim/nav-course.js';
import { FOG, MARKER_RANGES, RANGE_TARGETS, ROAD } from '../src/sim/range.js';
import { rng } from '../src/sim/random.js';
import { ROUTES } from '../src/sim/report-points.js';
import { cornerHeight, groundHeight, obstacleDistance, OBSTACLES, roughness } from '../src/sim/terrain.js';

/** cyrb53: a 53-bit string hash, as hex. */
function hash(text: string): string {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 2654435761);
    h2 = Math.imul(h2 ^ c, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16);
}

/** A value as text, numbers to the micrometre (so -0 and 0 agree), object keys sorted, functions left out. */
function text(v: unknown): string {
  if (typeof v === 'number') return Number.isFinite(v) ? String(Math.round(v * 1e6)) : String(v);
  if (typeof v === 'string') return JSON.stringify(v);
  if (typeof v === 'boolean' || v === null || v === undefined) return String(v);
  if (typeof v === 'function') return 'fn';
  if (Array.isArray(v) || ArrayBuffer.isView(v)) return `[${Array.from(v as ArrayLike<unknown>, text).join(',')}]`;
  if (typeof v === 'object') {
    // Plain data only: class instances (a Path) are hashed by their own fields.
    const o = v as Record<string, unknown>;
    return `{${Object.keys(o)
      .sort()
      .map((k) => `${k}:${text(o[k])}`)
      .join(',')}}`;
  }
  return String(v);
}

const of = (v: unknown) => hash(text(v));

/**
 * Each part's hash on main at 1a01527, before the map framework, except
 * the parts F5.13 moved on purpose when it took the biathlon course
 * (its field, ditch, stream, hill, firing lanes, bypass walls, boards,
 * mud, ford water and bridge, and nav places) off the training area onto
 * the biathlon map:
 * HEIGHTS, BETWEEN, OBSTACLES, NEAREST, TARGETS, LINES, FIELD_MAP,
 * COMMANDER, PATHS, SURFACES and DRAWN. The course itself is proven
 * unchanged on its new map by test/biathlon-map.test.ts. Then F5.14
 * (docs/hill-map.md) took the hold hill's ridge and its four attackers
 * off it onto the hill ridge: HEIGHTS, BETWEEN,
 * TARGETS, ENEMIES, LINES, FIELD_MAP, COMMANDER (the map course's hill
 * place, the hill's report points; again when the hill's layout moved
 * south, John's second look), PATHS and DRAWN moved again. COMMANDER
 * moved again in F5.16, when the escort's report points (one of the
 * mission routes it hashes) moved to the convoy road. RANGE and SURFACES
 * are still the hashes from 1a01527 (SURFACES from F5.13). And F5.15 (docs/ambush-map.md) took
 * the ambush's column (its road, the battery's numbering and the shells'
 * targets after it), its red pencil on the field map and its march off
 * onto the ambush ground, and renamed the map course's "ambush wall"
 * (the wall stays): TARGETS, ENEMIES, FIELD_MAP and COMMANDER moved again.
 * DRAWN moved again when Two Farms' fences came in (docs/two-farms-map.md,
 * "The way to the bridge"): walls and houses no longer draw their bottom
 * faces, which are in the ground, to keep that map in its triangle budget.
 * And F5.17 (docs/training-area.md) tidied the training area: the random
 * obstacles kept off the old course field, firing lanes and hold hill came
 * back and the ambush's old wall went (OBSTACLES, NEAREST, LINES, PATHS,
 * DRAWN), the map course's place by that wall moved to the house near the
 * start (COMMANDER), and the escort's old Convoy RP pencil left the field
 * map (FIELD_MAP). The ground's heights, the targets, the enemies' first
 * places, the range, the crewmate's route and the surfaces are unchanged.
 * Then F5.18 (docs/biathlon-ground.md) laid the course out afresh on its own
 * ground: COURSE (boxes, boards, start, obstacle spots) and CREWMATE (the
 * course and race routes) moved on purpose, and PATHS moved when the
 * crewmate's way-finding stopped keeping the old course's mud as a no-go
 * patch on the training area, where no mud has been since F5.13.
 * F6.6 (docs/scenery.md) gave the training area its scenery: hedges, trees,
 * an orchard and a farm beyond 150 m of the start and off the lanes stand
 * as obstacles (OBSTACLES, NEAREST, LINES, FIELD_MAP, PATHS), and the ground
 * is drawn in its fields' colours with them on it (DRAWN). The heights,
 * targets, enemies, range, course, crewmate's routes and surfaces are
 * unchanged.
 * Then plain hedges (docs/hedge-gaps.md): the training area's hedge pieces
 * are soft (a tank pushes through them) and the trees standing in them are
 * trunks it stops against, added after every other obstacle (OBSTACLES,
 * FIELD_MAP); each piece is drawn closed at both ends so a gap can be drawn
 * (DRAWN). Nearest obstacles, sight lines and paths are unchanged: the
 * trunks stand inside the hedges.
 * F6.6c (docs/old-houses.md) drew the maps' own houses in the scenery's
 * style, with gabled roofs, doors and windows (DRAWN); their obstacles,
 * and so everything else, are unchanged.
 * Then every tree's trunk was run up into its crown, where a crown's lumps
 * had left it floating over a shorter one (DRAWN; John, convoy road).
 * Then the plain hedges' trees were marked as such (`hedgerow`), so a tank
 * pushing through scrapes past one beside its way (OBSTACLES; the same
 * places and sizes).
 * Then walls got a coping and piers at their free ends, and the ground a
 * `pattern` attribute the GPU draws stones by (DRAWN; docs/rustic-stone.md);
 * the obstacles, and so everything else, are unchanged.
 */
const BEFORE: Readonly<Record<string, string>> = {
  HEIGHTS: 'c7c586a24a881',
  BETWEEN: '8e47b92c0cf02',
  OBSTACLES: '1f7b3bc4d708b1',
  NEAREST: '133a726090a1e',
  TARGETS: '471bd38a430d5',
  RANGE: '19db6e599a543f',
  COURSE: '55e3529ce6db6',
  ENEMIES: '18604798039c30',
  LINES: '7a62513ee0eef',
  FIELD_MAP: '17e08e6ac8fc20',
  COMMANDER: 'e61f475d1235e',
  CREWMATE: '4ba4f407782be',
  PATHS: 'f374fa98daf10',
  SURFACES: '737424e138cec',
  DRAWN: 'bd0331fd892e',
};

function check(part: string, now: string): void {
  expect.soft(now, `the training map's ${part.toLowerCase().replace('_', ' ')} moved`).toBe(BEFORE[part]);
}

/** A fixed spread of points over three tiles, the same each run. */
function points(count: number, seed: number, span = 2400): [number, number][] {
  const random = rng(seed);
  return Array.from({ length: count }, () => [(random() - 0.5) * span, (random() - 0.5) * span]);
}

describe('the training map is the world as it was', () => {
  it('has the same ground heights', () => {
    const corners: number[] = [];
    for (let ix = -75; ix < 75; ix++) for (let iz = -75; iz < 75; iz++) corners.push(cornerHeight(ix, iz));
    check('HEIGHTS', of(corners));
    const between = points(4000, 11).map(([x, z]) => [groundHeight(x, z), roughness(x, z)]);
    check('BETWEEN', of(between));
  });

  it('has the same obstacles, and they stop the tank in the same places', () => {
    check('OBSTACLES', of(OBSTACLES));
    const normal: [number, number] = [0, 0];
    const nearest = points(3000, 12).map(([x, z]) => {
      let best = Infinity;
      let which = -1;
      OBSTACLES.forEach((o, i) => {
        const d = obstacleDistance(o, x, z, normal);
        if (d < best) {
          best = d;
          which = i;
        }
      });
      return [which, best];
    });
    check('NEAREST', of(nearest));
  });

  it('has the same targets', () => {
    // The AI fight's enemy tanks' faces (F5.20) come after the map's own targets and aren't the map's: the hash stops short of them.
    const own = (list: readonly unknown[]) => list.slice(0, AI_TARGET_FIRST);
    check(
      'TARGETS',
      of([own(targetFaces()), own(softTargets()), own(armouredTargets()), own(TARGET_NAMES), COURSE_TARGET_FIRST, ENEMY_TARGET_FIRST]),
    );
    check('RANGE', of([RANGE_TARGETS, MARKER_RANGES, ROAD, FOG]));
    check('COURSE', of([COURSE_TARGETS, BOX_X, COURSE_START, OBSTACLE_SPOTS]));
  });

  it('has the same enemies', () => {
    // The guns' first places (their other places, F5.7b, came later: test/random-places.test.ts checks those).
    const firstPlaces = ENEMY_GUNS.map(({ alts: _, ...g }) => g);
    check('ENEMIES', of([firstPlaces, ENEMY_TANKS, HILL_TANKS, COLUMN_ROUTE, FIRST_TANK, FIRST_COLUMN, FIRST_HILL, ENEMY_COUNT]));
  });

  it('sees along the same lines', () => {
    const random = rng(13);
    const lines: boolean[] = [];
    const a: Vec3 = [0, 0, 0];
    const b: Vec3 = [0, 0, 0];
    for (let i = 0; i < 1500; i++) {
      a[0] = (random() - 0.5) * 1600;
      a[2] = (random() - 0.5) * 1600;
      const bearing = random() * 2 * Math.PI;
      const length = 20 + random() * 600;
      b[0] = a[0] + Math.sin(bearing) * length;
      b[2] = a[2] - Math.cos(bearing) * length;
      a[1] = groundHeight(a[0], a[2]) + 0.5 + random() * 2;
      b[1] = groundHeight(b[0], b[2]) + 0.5 + random() * 2;
      lines.push(obstaclesBlock(a, b), groundBlocks(a, b));
    }
    check('LINES', of(lines));
  });

  it('gives the commander the same map and the crewmate the same routes', () => {
    check('FIELD_MAP', of([FIELD_MAP, GRID_ORIGIN, mapFeatures()]));
    check('COMMANDER', of([NAV_PLACES, ROUTES]));
    check('CREWMATE', of([ROUTE, COURSE_ROUTE, RACE_ROUTE]));
    const blocked: boolean[] = [];
    for (let x = -400; x < 400; x += 8) for (let z = -400; z < 400; z += 8) blocked.push(pathBlocked(x + 4, z + 4));
    check('PATHS', of(blocked));
  });

  it('has the same surfaces under the tracks', () => {
    check('SURFACES', of(points(6000, 14).map(([x, z]) => surfaceAt(x, z))));
  });

  it('draws the same ground', () => {
    const parts: string[] = [];
    createTerrain().traverse((o) => {
      if (!(o instanceof Mesh)) return;
      const g = o.geometry as BufferGeometry;
      const names = Object.keys(g.attributes).sort();
      parts.push(
        `${o.name}|${names.join(',')}|${names.map((n) => hash(Array.from(g.attributes[n].array as ArrayLike<number>, (v) => Math.round(v * 1e4)).join(','))).join(',')}|${g.index ? hash(Array.from(g.index.array).join(',')) : '-'}`,
      );
    });
    check('DRAWN', hash(parts.join('\n')));
  });
});
