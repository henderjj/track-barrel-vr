/**
 * The biathlon ground as F5.18 laid it out afresh (docs/biathlon-ground.md):
 * one country loop north of a stadium, the boards at 3 o'clock down two
 * lanes to the south. First what the layout promises (the obstacles in a
 * lap's order, the hill's slopes, the stream's bends, the woods lane, the
 * stadium), then everything the course is made of, hashed, so a later
 * change that moves a height, a surface, a board, a gate, a wall or a
 * drawn vertex by accident fails here and names the part.
 *
 * The heights are taken over the course's field and its blend, and along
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
  BRIDGE_SPAN,
  COURSE,
  COURSE_PATH,
  eastSideAt,
  MUD_SPAN,
  northSideAt,
  SLALOM_GATES,
  southSideAt,
  westSideAt,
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
import { BIATHLON, COURSE_FIELD, FIRING_LANES, HILL, STREAM, streamBend, WOODS_LANE } from '../src/sim/maps/biathlon.js';
import { groundHeight, obstacleDistance, OBSTACLES } from '../src/sim/terrain.js';
import { hash, of } from './support/fingerprint.js';

const FIELD = {
  west: COURSE_FIELD.west - COURSE_FIELD.blend,
  east: COURSE_FIELD.east + COURSE_FIELD.blend,
  north: COURSE_FIELD.north - COURSE_FIELD.blend,
  south: COURSE_FIELD.south + COURSE_FIELD.blend,
};
const LANES = FIRING_LANES;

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

/** Each part's hash as F5.18 laid the ground out. */
const BEFORE: Readonly<Record<string, string>> = {
  HEIGHTS: 'b75af2c61d8b9',
  DECK: '15f95e210fa39a',
  GOING: '1df5c318af2d34',
  LAYOUT: '12581769860c0e',
  FACES: 'd4f52398b29b3',
  WALLS: '13202867af59c5',
  ROUTES: '4593bf5ca3646',
  SIGHT: '15f87b7fd7c5b7',
  TRACK: '3db299f7bd5bf',
  FIXTURES: '7cb9a382ec402',
};

const now: Record<string, string> = {};
function check(part: string, value: string): void {
  now[part] = value;
  if (BEFORE[part] === undefined) console.info(`[biathlon-map] ${part}: '${value}'`);
  else expect(value, part).toBe(BEFORE[part]);
}

useMap(BIATHLON);

describe('the biathlon ground (F5.18): one country loop and a stadium', () => {
  it('meets Long Hill, the woods lane, the slalom, the ford, the bridge and the mud in that order round a lap', () => {
    const hill = eastSideAt(HILL.crest);
    const woods = northSideAt(WOODS_LANE.x);
    const slalom = SLALOM_GATES[0].s;
    const ford = westSideAt(STREAM.at);
    const order = [hill, woods, slalom, ford, BRIDGE_SPAN[0], MUD_SPAN[0], southSideAt(BOX_X[0])];
    for (let i = 1; i < order.length; i++) expect(order[i]).toBeGreaterThan(order[i - 1]);
    // The stadium's straight holds the mud's end, both boxes and the finish: the last 300 m of a lap.
    expect(COURSE_PATH.length - MUD_SPAN[0]).toBeLessThan(300);
  });

  it("climbs Long Hill's long, even south slope and runs down its shorter, steeper north slope", () => {
    const top = groundHeight(COURSE.east, HILL.crest);
    expect(top).toBeGreaterThan(12);
    expect(top).toBeLessThan(16);
    let up = 0;
    let down = 0;
    for (let s = eastSideAt(HILL.crest + HILL.behind); s < eastSideAt(HILL.crest - HILL.ahead); s += 4) {
      const a = COURSE_PATH.at(s);
      const b = COURSE_PATH.at(s + 4);
      const slope = (Math.atan2(groundHeight(b.x, b.z) - groundHeight(a.x, a.z), 4) * 180) / Math.PI;
      up = Math.max(up, slope);
      down = Math.max(down, -slope);
    }
    // Too steep for 3rd up (docs/biathlon-driving.md), and steeper still down.
    expect(up).toBeGreaterThan(9);
    expect(up).toBeLessThan(14);
    expect(down).toBeGreaterThan(up + 2);
    expect(down).toBeLessThan(20);
  });

  it('winds the stream across the west side, square to the track at the ford', () => {
    let lo = Infinity;
    let hi = -Infinity;
    for (let x = STREAM.from; x <= STREAM.to; x += 8) {
      lo = Math.min(lo, streamBend(x));
      hi = Math.max(hi, streamBend(x));
    }
    expect(hi - lo).toBeGreaterThan(20);
    // Level where the course crosses it, so the ford is square to the track.
    for (const dx of [-12, -6, 0, 6, 12]) expect(streamBend(COURSE.west + dx)).toBe(0);
    // Water over the ford's middle, shallow enough to drive through.
    const depth = waterDepth(COURSE.west, STREAM.at);
    expect(depth).toBeGreaterThan(0.3);
    expect(depth).toBeLessThan(0.9);
  });

  it('runs the north side through the woods lane, trees close on both sides and none on the track', () => {
    const n: [number, number] = [0, 0];
    const woods = OBSTACLES.filter((o) => o.kind === 'wood');
    for (let x = WOODS_LANE.x - 40; x <= WOODS_LANE.x + 40; x += 4) {
      let north = Infinity;
      let south = Infinity;
      for (const o of woods) {
        const d = obstacleDistance(o, x, COURSE.north, n);
        if (o.z < COURSE.north) north = Math.min(north, d);
        else south = Math.min(south, d);
      }
      expect(north).toBeGreaterThan(COURSE.halfWidth + 2);
      expect(north).toBeLessThan(WOODS_LANE.clear + 4);
      expect(south).toBeGreaterThan(COURSE.halfWidth + 2);
      expect(south).toBeLessThan(WOODS_LANE.clear + 4);
    }
  });
});

describe('the biathlon course, as F5.18 laid it out', () => {
  it('stands on the ground as laid out', () => {
    const pts = points();
    check('HEIGHTS', of(pts.map(([x, z]) => groundHeight(x, z))));
    check('DECK', of(pts.map(([x, z]) => driveHeight(x, z))));
    check('GOING', of(pts.map(([x, z]) => [goingAt(x, z), waterDepth(x, z), surfaceAt(x, z)])));
  });

  it('has the course, boards, walls and routes as laid out', () => {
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

  it('sees every board from its box as laid out', () => {
    const lines: boolean[] = [];
    for (const t of COURSE_TARGETS) {
      const box = OBSTACLE_SPOTS.slalom; // a fixed spot off the lanes, for a line that crosses the field
      for (const [x, z] of [
        [BOX_X[t.line], COURSE.south],
        [box.x, box.z],
      ]) {
        const from = [x, groundHeight(x, z) + 2.4, z] as const;
        const to = [t.x, groundHeight(t.x, t.z) + 1.5, t.z] as const;
        lines.push(obstaclesBlock(from, to), groundBlocks(from, to));
      }
    }
    check('SIGHT', of(lines));
  });

  it('draws the course as laid out', () => {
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
