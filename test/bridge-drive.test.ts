/**
 * Driving onto a map's own bridge at speed (John's Two Farms drive,
 * 2026-12-10: the tank slowed right down entering the bridge). Two causes:
 * the river under the deck counted as ford water (its drag, then the
 * engine drowned faster than 8 km/h), and the parapets' ends beside the
 * way on slowed the tank as if it would hit them though it passed them by.
 */

import { afterAll, describe, expect, it } from 'vitest';
import { goingAt, mapWaterDepth, waterDepth } from '../src/sim/course.js';
import { MAP_BRIDGES, onBridge, waterAt } from '../src/sim/map-bridges.js';
import { useMap } from '../src/sim/maps/active-map.js';
import { block, rock } from '../src/sim/maps/map-def.js';
import { DEFAULT_MAP, mapById } from '../src/sim/maps/map-list.js';
import { createControls, createTankDrive, kmh, stepDrive } from '../src/sim/tank-drive.js';
import { obstacleAhead, OBSTACLES } from '../src/sim/terrain.js';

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
});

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

    it('is driven onto and across at full speed without slowing, either way, on the road and off its middle', () => {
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
  });
}
