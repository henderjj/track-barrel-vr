/**
 * The biathlon moved onto its own map unchanged (F5.13, docs/map-switching.md):
 * everything the course is made of, hashed. Each part's hash was taken on
 * the training area before the move (main at 81f4d29, the course still
 * drawn east of the range), so a course that moved a height, a surface, a
 * board, a gate, a wall or a drawn vertex in the move fails here and names
 * the part.
 *
 * The heights are taken over the course's field and its blend, less the
 * blend's west edge (x under 48, the grid's cells reaching x 32, where the
 * training area's range lane flattened the ground too: there, west of the
 * course's track, the ground rolls a little more than it did), and along
 * the two firing lanes out to their ends.
 */

import { BufferGeometry } from '@iwsdk/core';
import { describe, expect, it } from 'vitest';
import { courseFixtureParts, trackParts } from '../src/scene-assets/course.scene-asset.js';
import { mergeParts } from '../src/scene-assets/lowpoly.js';
import { courseFaces } from '../src/sim/ballistics.js';
import {
  BOX_X,
  BRIDGE,
  COURSE_PATH,
  COURSE_START,
  COURSE_TARGETS,
  driveHeight,
  GATES,
  goingAt,
  OBSTACLE_SPOTS,
  PENALTY_GATE,
  PENALTY_PATH,
  samplePath,
  SLALOM_POSTS,
  waterDepth,
} from '../src/sim/course.js';
import { COURSE_ROUTE, RACE_ROUTE } from '../src/sim/crew-bot.js';
import { groundBlocks, obstaclesBlock } from '../src/sim/enemy-guns.js';
import { surfaceAt } from '../src/sim/ground-surface.js';
import { BYPASS_WALLS } from '../src/sim/mud-bypass.js';
import { useMap } from '../src/sim/maps/active-map.js';
import { BIATHLON } from '../src/sim/maps/biathlon.js';
import { groundHeight } from '../src/sim/terrain.js';
import { hash, of } from './support/fingerprint.js';

const FIELD = { west: 48, east: 395, north: -320, south: -70 };
const LANES = [
  { x: 320, z: -152, bearing: (23 * Math.PI) / 180, length: 580 },
  { x: 320, z: -170, bearing: (20 * Math.PI) / 180, length: 580 },
];

/** The points the course stands on: a 4 m grid over its field and 4 m steps along and 52 m either side of each firing lane. */
function points(): [number, number][] {
  const out: [number, number][] = [];
  for (let z = FIELD.north; z <= FIELD.south; z += 4) for (let x = FIELD.west; x <= FIELD.east; x += 4) out.push([x, z]);
  for (const l of LANES) {
    const fx = Math.sin(l.bearing);
    const fz = -Math.cos(l.bearing);
    for (let s = 0; s <= l.length; s += 4) for (let a = -52; a <= 52; a += 4) out.push([l.x + fx * s - fz * a, l.z + fz * s + fx * a]);
  }
  return out;
}

/** Each part's hash on the training area at 81f4d29, before the move. */
const BEFORE: Readonly<Record<string, string>> = {
  HEIGHTS: '16ef81928d14b',
  DECK: '7b24206407e81',
  GOING: '109d8ba0972487',
  LAYOUT: '1d392e7e2d347',
  FACES: 'f672bdbd58551',
  WALLS: '15908595d91395',
  ROUTES: 'e8dec632842f7',
  SIGHT: '124660697e37fe',
  TRACK: '19b1241fca67f8',
  FIXTURES: '19e881ed561a4a',
};

const now: Record<string, string> = {};
function check(part: string, value: string): void {
  now[part] = value;
  if (BEFORE[part] === undefined) console.info(`[biathlon-map] ${part}: '${value}'`);
  else expect(value, part).toBe(BEFORE[part]);
}

useMap(BIATHLON);

describe('the biathlon course, as it was on the training area', () => {
  it('stands on the same ground', () => {
    const pts = points();
    check('HEIGHTS', of(pts.map(([x, z]) => groundHeight(x, z))));
    check('DECK', of(pts.map(([x, z]) => driveHeight(x, z))));
    check('GOING', of(pts.map(([x, z]) => [goingAt(x, z), waterDepth(x, z), surfaceAt(x, z)])));
  });

  it('has the same course, boards, walls and routes', () => {
    check(
      'LAYOUT',
      of([
        COURSE_TARGETS,
        BOX_X,
        COURSE_START,
        OBSTACLE_SPOTS,
        GATES,
        PENALTY_GATE,
        SLALOM_POSTS,
        BRIDGE,
        samplePath(COURSE_PATH, 0, COURSE_PATH.length, 5),
        samplePath(PENALTY_PATH, 0, PENALTY_PATH.length, 5),
      ]),
    );
    check('FACES', of(courseFaces()));
    check('WALLS', of(BYPASS_WALLS));
    check('ROUTES', of([COURSE_ROUTE, RACE_ROUTE]));
  });

  it('sees every board from its box as before', () => {
    const lines: boolean[] = [];
    for (const t of COURSE_TARGETS) {
      const box = OBSTACLE_SPOTS.slalom; // a fixed spot off the lanes, for a line that crosses the field
      for (const [x, z] of [
        [320, BOX_X[t.line]],
        [box.x, box.z],
      ]) {
        const from = [x, groundHeight(x, z) + 2.4, z] as const;
        const to = [t.x, groundHeight(t.x, t.z) + 1.5, t.z] as const;
        lines.push(obstaclesBlock(from, to), groundBlocks(from, to));
      }
    }
    check('SIGHT', of(lines));
  });

  it('draws the same course', () => {
    const geometry = (g: BufferGeometry) => {
      const names = Object.keys(g.attributes).sort();
      return `${names.join(',')}|${names.map((n) => hash(Array.from(g.attributes[n].array as ArrayLike<number>, (v) => Math.round(v * 1e4)).join(','))).join(',')}|${g.index ? hash(Array.from(g.index.array).join(',')) : '-'}`;
    };
    check(
      'TRACK',
      hash(
        trackParts()
          .map(({ part }) => geometry(mergeParts([part])))
          .join('\n'),
      ),
    );
    check(
      'FIXTURES',
      hash(
        courseFixtureParts()
          .map(({ parts }) => geometry(mergeParts(parts)))
          .join('\n'),
      ),
    );
  });
});
