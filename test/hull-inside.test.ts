import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { GLACIS, HULL, SEATS, seatToHull, TURRET } from '../src/sim/cabin.js';
import { DECK_TOP, glacisOutsideZ, oblongDistance, SPONSON, TURRET_SHELL, turretShellInset } from '../src/sim/exterior.js';
import { HULL_INSIDE, hullInsideGlsl, insideHull } from '../src/sim/hull-inside.js';

/** The armour's outside face ahead at height y across the cabin's width: the nose plate, the glacis, then the hood's face. */
const outsideFront = (y: number) => (y <= GLACIS.noseTop ? HULL.front - HULL.wall : Math.min(glacisOutsideZ(y), GLACIS.face - HULL.wall));

const YAWS = [0, 0.4, 1, Math.PI / 2, 2.2, Math.PI, -0.7, -2];

describe('the inside of the hull, where the world is cut away', () => {
  it('holds both crew seats, their eyes and heads raised, at any turret turn', () => {
    for (const yaw of YAWS) {
      for (const seat of [SEATS.driver, SEATS.gunner]) {
        const eye = seatToHull(seat, yaw, seat.eye, [0, 0, 0]);
        expect(insideHull(eye[0], eye[1], eye[2], yaw)).toBe(true);
        // Raised to the roof less the clearance.
        expect(insideHull(eye[0], eye[1] + seat.headUp, eye[2], yaw)).toBe(true);
      }
      // The floor's middle, the hood's corner and the bulkhead's.
      expect(insideHull(0, 0.05, 0, yaw)).toBe(true);
      expect(insideHull(-1.05, 1.4, GLACIS.face + 0.05, yaw)).toBe(true);
      expect(insideHull(1.05, 0.1, HULL.rear - 0.05, yaw)).toBe(true);
      // Just under the turret's roof over the ring's middle.
      expect(insideHull(0, TURRET.roof - 0.02, TURRET.z, yaw)).toBe(true);
    }
  });

  it('leaves the outside alone: beside, ahead of, under, above and behind the tank', () => {
    for (const yaw of YAWS) {
      // Beside the hull, in the air over the sponson and the track.
      expect(insideHull(1.7, 1.2, 0, yaw)).toBe(false);
      expect(insideHull(-1.7, 0.2, -1, yaw)).toBe(false);
      // Ahead of the glacis and the nose.
      expect(insideHull(0, 1.0, glacisOutsideZ(1.0) - 0.05, yaw)).toBe(false);
      expect(insideHull(0, 0.4, HULL.front - 0.2, yaw)).toBe(false);
      // Under the floor plate.
      expect(insideHull(0, -0.2, 0, yaw)).toBe(false);
      // Over the turret's roof.
      expect(insideHull(0, TURRET_SHELL.top + 0.05, TURRET.z, yaw)).toBe(false);
      // In the engine compartment and over the engine deck.
      expect(insideHull(0, 0.8, HULL.rear + 0.3, yaw)).toBe(false);
      expect(insideHull(0, DECK_TOP + 0.1, 3, yaw)).toBe(false);
    }
    // Over the deck beside the turret, which turns away from it.
    expect(insideHull(1.5, DECK_TOP + 0.3, -1.2, 0)).toBe(false);
  });

  it('never reaches outside the armour, so nothing outside is cut', () => {
    const cuts: number[][] = [];
    for (const yaw of [0, 0.3, Math.PI / 4, 1.2, Math.PI / 2, 2.7]) {
      const c = Math.cos(yaw);
      const s = Math.sin(yaw);
      for (let x = -1.7; x <= 1.7; x += 0.04) {
        for (let y = -0.3; y <= 2.6; y += 0.04) {
          for (let z = -3; z <= 3.6; z += 0.08) {
            if (!insideHull(x, y, z, yaw)) continue;
            // In the hull, below its deck's top: between the sponsons' and the walls' outsides, the nose and the rear plate, over the belly.
            if (y <= DECK_TOP) {
              const out = Math.abs(x) > SPONSON.halfWidth || z < outsideFront(y) || z > HULL.rear + HULL.wall || y < -HULL.wall;
              if (out) cuts.push([x, y, z, yaw]);
              continue;
            }
            // Above the deck only inside the turret's shell (turret space).
            const dz = z - TURRET.z;
            const tx = x * c - dz * s;
            const tz = x * s + dz * c;
            if (y > TURRET_SHELL.top || oblongDistance(TURRET_SHELL, turretShellInset(Math.max(y, TURRET_SHELL.foot)), tx, tz) > -0.01)
              cuts.push([x, y, z, yaw]);
          }
        }
      }
    }
    expect(cuts.slice(0, 5)).toEqual([]);
  });

  it('reaches only a little into the armour past the inside faces', () => {
    expect(HULL_INSIDE.halfWidth - HULL.halfWidth).toBeLessThan(HULL.wall / 2);
    expect(HULL_INSIDE.roof - HULL.roof).toBeLessThan(HULL.wall / 2);
    expect(HULL_INSIDE.turretRoof - TURRET.roof).toBeLessThan(HULL.wall / 2);
  });

  it('gives the shader the same numbers', () => {
    const glsl = hullInsideGlsl();
    expect(glsl).toContain('bool hullInside(vec3 p, vec2 turn)');
    for (const n of [
      HULL_INSIDE.halfWidth,
      HULL_INSIDE.roof,
      HULL_INSIDE.rear,
      HULL_INSIDE.nose,
      HULL_INSIDE.turretZ,
      HULL_INSIDE.turretRound,
    ]) {
      expect(glsl).toContain(String(Math.round(n * 1e5) / 1e5));
    }
    // Every number a float literal (GLSL ES won't compare a float with an int).
    expect(glsl).not.toMatch(/[^\w.]\d+[^\d.\w]/);
  });

  it('is cut from everything every system puts on the ground (src/systems/hull-clip.ts)', () => {
    const dir = 'src/systems';
    const missing: string[] = [];
    for (const name of readdirSync(dir)) {
      if (!name.endsWith('.ts')) continue;
      const source = readFileSync(`${dir}/${name}`, 'utf8');
      if (/\{ parent: (this\.)?ground \}/.test(source) && !source.includes('hideInsideHull(')) missing.push(name);
    }
    expect(missing).toEqual([]);
  });
});
