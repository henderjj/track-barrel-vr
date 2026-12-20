/**
 * Driving onto a map's own bridge at speed (John's Two Farms drive,
 * 2026-12-10: the tank slowed right down entering the bridge). Two causes:
 * the river under the deck counted as ford water (its drag, then the
 * engine drowned faster than 8 km/h), and the parapets' ends beside the
 * way on slowed the tank as if it would hit them though it passed them by.
 */

import { afterAll, describe, expect, it } from 'vitest';
import { driveHeight, goingAt, mapWaterDepth, waterDepth } from '../src/sim/course.js';
import { DECK_APPROACH, MAP_BRIDGES, onBridge, waterAt } from '../src/sim/map-bridges.js';
import { CONVOY_ROAD } from '../src/sim/maps/escort.js';
import { CENTRE_ROAD } from '../src/sim/maps/two-farms.js';
import type { RoadPath } from '../src/sim/road-path.js';
import { useMap } from '../src/sim/maps/active-map.js';
import { block, rock } from '../src/sim/maps/map-def.js';
import { DEFAULT_MAP, mapById } from '../src/sim/maps/map-list.js';
import { createControls, createTankDrive, kmh, stepDrive } from '../src/sim/tank-drive.js';
import { AHEAD, obstacleAhead, OBSTACLES } from '../src/sim/terrain.js';

const DT = 1 / 45;

afterAll(() => useMap(DEFAULT_MAP));

describe('a point passing an obstacle by (obstacleAhead)', () => {
  it('runs into a box or rock only if its straight way meets it', () => {
    // A wall 8 m long east-west at (0, 0), 0.4 m thick.
    const wall = block('wall', 0, 0, 4, 0.2, 0, 1);
    // Heading north (-z) from the south: straight at it, beside its end, and well past its end.
    expect(obstacleAhead(wall, 0, 10, 0, -1, 0.3)).toBe(true);
    expect(obstacleAhead(wall, 4.2, 10, 0, -1, 0.3)).toBe(true);
    expect(obstacleAhead(wall, 5, 10, 0, -1, 0.3)).toBe(false);
    // Heading away from it, or along it outside.
    expect(obstacleAhead(wall, 0, 10, 0, 1, 0.3)).toBe(false);
    expect(obstacleAhead(wall, -10, 2, 1, 0, 0.3)).toBe(false);
    expect(obstacleAhead(wall, -10, 0, 1, 0, 0.3)).toBe(true);
    // Diagonally at its corner: one way hits, one passes.
    expect(obstacleAhead(wall, 6, 3, -1, -1, 0.3)).toBe(true);
    expect(obstacleAhead(wall, 6, 3, 1, -1, 0.3)).toBe(false);
    // Already within its margin.
    expect(obstacleAhead(wall, 0, 0.4, 0, 1, 0.3)).toBe(true);
    // Turned a quarter: now long north-south.
    const turned = block('wall', 0, 0, 4, 0.2, Math.PI / 2, 1);
    expect(obstacleAhead(turned, 0, 10, 0, -1, 0.3)).toBe(true);
    expect(obstacleAhead(turned, 1, 10, 0, -1, 0.3)).toBe(false);
    // A rock of 1 m.
    const r = rock(0, 0, 1);
    expect(obstacleAhead(r, 0.5, 10, 0, -1, 0.3)).toBe(true);
    expect(obstacleAhead(r, 1.5, 10, 0, -1, 0.3)).toBe(false);
    expect(obstacleAhead(r, 0, -10, 0, -1, 0.3)).toBe(false);
  });

  it('says when and how fast across the face it meets a point reaches an obstacle (AHEAD)', () => {
    // A wall 8 m long east-west at (0, 0), 0.4 m thick; grown by 0.3 its south face is at z = 0.5.
    const wall = block('wall', 0, 0, 4, 0.2, 0, 1);
    // Straight at it from 10 m south at 2 m/s: 4.75 s to the grown face, closing at 2.
    expect(obstacleAhead(wall, 0, 10, 0, -2, 0.3)).toBe(true);
    expect(AHEAD.time).toBeCloseTo(4.75, 5);
    expect(AHEAD.closing).toBeCloseTo(2, 5);
    // At its east end from beside it: meets the end face, closing at 2.
    expect(obstacleAhead(wall, 7, 0, -2, 0.1, 0.3)).toBe(true);
    expect(AHEAD.time).toBeCloseTo(1.35, 5);
    expect(AHEAD.closing).toBeCloseTo(2, 5);
    // Along it aslant from past its west end (a way a little aslant onto a bridge): meets its long south face
    // 2.5 s on, though its end is nearest now, closing only at the slant's 0.2 m/s.
    expect(obstacleAhead(wall, -6, 1, 2, -0.2, 0.3)).toBe(true);
    expect(AHEAD.time).toBeCloseTo(2.5, 5);
    expect(AHEAD.closing).toBeCloseTo(0.2, 5);
    // A rock of 1 m (1.3 grown), met head on from 10 m: 8.7 m to go at 1 m/s.
    expect(obstacleAhead(rock(0, 0, 1), 0, 10, 0, -1, 0.3)).toBe(true);
    expect(AHEAD.time).toBeCloseTo(8.7, 5);
    expect(AHEAD.closing).toBeCloseTo(1, 5);
    // Already within it: now.
    expect(obstacleAhead(wall, 0, 0.4, 0, 1, 0.3)).toBe(true);
    expect(AHEAD.time).toBe(0);
  });
});

/** A tank that follows `road` this far `lat` m right of its middle (aiming 14 m ahead), at full speed with the automatic box, from `from` m along it to `to`; the slowest it went within `near` m of `mid` and the fastest before. */
function followRoad(
  road: RoadPath,
  from: number,
  to: number,
  lat: number,
  mid: number,
  near: number,
): { top: number; slowest: number; touched: boolean; running: boolean } {
  const way = Math.sign(to - from);
  const p = road.at(from);
  const t = createTankDrive(p.x, p.z, p.heading + (way === 1 ? 0 : Math.PI));
  const c = createControls();
  let top = 0;
  let slowest = Infinity;
  let touched = false;
  for (let i = 0; i < 120 / DT; i++) {
    const s = road.nearest(t.x, t.z);
    if ((s - to) * way > 0) break;
    const q = road.at(s + way * 14);
    // Right of the way of travel.
    const hx = -Math.sin(q.heading) * way;
    const hz = -Math.cos(q.heading) * way;
    const tx = q.x - hz * lat;
    const tz = q.z + hx * lat;
    const error = Math.atan2(
      Math.sin(Math.atan2(-(tx - t.x), -(tz - t.z)) - t.heading),
      Math.cos(Math.atan2(-(tx - t.x), -(tz - t.z)) - t.heading),
    );
    const steer = Math.max(-0.5, Math.min(0.5, -2 * error));
    c.left = 1 - Math.max(0, -steer);
    c.right = 1 - Math.max(0, steer);
    stepDrive(t, c, DT, OBSTACLES);
    touched ||= t.touching;
    const off = Math.abs(s - mid);
    if (off > near && (mid - s) * way > 0) top = Math.max(top, kmh(t));
    else if (off <= near) slowest = Math.min(slowest, kmh(t));
  }
  return { top, slowest, touched, running: t.running };
}

/**
 * Whether a map's road comes straight onto its bridge from 260 m out. Two
 * Farms' turns round the churchyard 60 m off each end (docs/two-farms-map.md,
 * "The way to the bridge"), the way blocked straight on: its tanks come on
 * following the road, as the last test here drives.
 */
const STRAIGHT_ON = { 'two-farms': false, escort: true } as const;

for (const id of ['two-farms', 'escort'] as const) {
  describe(`the ${id} map's bridge`, () => {
    it('is dry on the deck though the river runs under it', () => {
      useMap(mapById(id)!);
      for (const b of MAP_BRIDGES) {
        for (let along = -b.length / 2; along <= b.length / 2; along += 2) {
          for (const across of [-b.half + 0.5, 0, b.half - 0.5]) {
            const x = b.alongZ ? b.x + across : b.x + along;
            const z = b.alongZ ? b.z + along : b.z + across;
            expect(onBridge(x, z)).toBe(true);
            expect(mapWaterDepth(x, z), `(${x}, ${z})`).toBe(0);
            expect(waterDepth(x, z)).toBe(0);
            expect(goingAt(x, z)).toBe(0);
          }
        }
        // The river is still there, under it and beside it.
        expect(waterAt(b.x, b.z)).toBeGreaterThan(-Infinity);
        const beside = b.half + 8;
        expect(mapWaterDepth(b.alongZ ? b.x + beside : b.x, b.alongZ ? b.z : b.z + beside)).toBeGreaterThan(0.5);
      }
    });

    it.runIf(STRAIGHT_ON[id])('is driven onto and across at full speed without slowing, either way, on the road and off its middle', () => {
      useMap(mapById(id)!);
      for (const b of MAP_BRIDGES) {
        for (const way of [1, -1]) {
          // 1.2 m off the middle: still 1.5 m inside the parapets each side.
          for (const off of [0, 1.2, -1.2]) {
            const start = way * (b.length / 2 + 260);
            const x = b.alongZ ? b.x + off : b.x + start;
            const z = b.alongZ ? b.z + start : b.z + off;
            // Heading 0 faces -z, π/2 faces -x.
            const heading = (b.alongZ ? 0 : Math.PI / 2) + (way === 1 ? 0 : Math.PI);
            const t = createTankDrive(x, z, heading);
            const c = createControls();
            c.left = c.right = 1;
            c.accel = 1;
            let top = 0;
            let slowest = Infinity;
            for (let i = 0; i < 60 / DT; i++) {
              stepDrive(t, c, DT, OBSTACLES);
              const along = way * (b.alongZ ? t.z - b.z : t.x - b.x);
              // Up to speed 60 m short of it, then through until 30 m past its far end.
              if (along > b.length / 2 + 60) top = Math.max(top, kmh(t));
              else if (along > -b.length / 2 - 30) slowest = Math.min(slowest, kmh(t));
              else break;
            }
            const where = `${id} way ${way} off ${off}`;
            expect(top, where).toBeGreaterThan(30);
            expect(slowest, where).toBeGreaterThan(top - 2);
            expect(t.running, where).toBe(true);
            expect(t.touching, where).toBe(false);
          }
        }
      }
    });

    it('rises onto the deck with no step, and an AI tank stands on the deck (John, 2026-12-12)', () => {
      useMap(mapById(id)!);
      for (const b of MAP_BRIDGES) {
        // The deck a hair over the road, and the way onto it eased over DECK_APPROACH m: never more than 1 cm in 25 cm.
        expect(b.y).toBeLessThan(0.04);
        for (const off of [0, b.half - 0.5]) {
          let last = NaN;
          for (let along = -b.length / 2 - 20; along <= b.length / 2 + 20; along += 0.25) {
            const x = b.alongZ ? b.x + off : b.x + along;
            const z = b.alongZ ? b.z + along : b.z + off;
            const h = driveHeight(x, z);
            if (!Number.isNaN(last)) expect(Math.abs(h - last), `${id} at ${along}`).toBeLessThan(0.01 + 1e-9);
            last = h;
            if (Math.abs(along) <= b.length / 2) expect(h).toBe(b.y);
          }
        }
        // Past the way up it is the road again.
        const past = b.length / 2 + DECK_APPROACH + 0.5;
        expect(driveHeight(b.alongZ ? b.x : b.x + past, b.alongZ ? b.z + past : b.z)).toBe(0);
      }
    });

    it('is driven onto at full speed following the road round its last bend, up to 1.5 m either side of its middle (John, 2026-12-12)', () => {
      useMap(mapById(id)!);
      const road = id === 'two-farms' ? CENTRE_ROAD : CONVOY_ROAD;
      const b = MAP_BRIDGES[0];
      const mid = road.nearest(b.x, b.z);
      for (const way of [1, -1]) {
        for (const lat of [-1.5, 0, 1.5]) {
          const { top, slowest, touched, running } = followRoad(
            road,
            mid - way * 250,
            mid + way * (b.length / 2 + 40),
            lat,
            mid,
            b.length / 2 + 15,
          );
          const where = `${id} way ${way} lat ${lat}`;
          expect(top, where).toBeGreaterThan(30);
          expect(slowest, where).toBeGreaterThan(top - 2);
          expect(touched, where).toBe(false);
          expect(running, where).toBe(true);
        }
      }
    });
  });
}
