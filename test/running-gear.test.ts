import { type BufferGeometry, Vector3 } from '@iwsdk/core';
import { describe, expect, it } from 'vitest';
import { allyHullParts, allyTurretParts } from '../src/scene-assets/ally-tank.scene-asset.js';
import { enemyTankHullParts, enemyTankTurretParts } from '../src/scene-assets/enemy-tank.scene-asset.js';
import { loft, roundedPlan, shell } from '../src/scene-assets/hull-shapes.js';
import { mergeParts, triangleCount } from '../src/scene-assets/lowpoly.js';
import { runningGearParts } from '../src/scene-assets/running-gear.js';
import {
  ALLY_GEAR,
  ENEMY_GEAR,
  gearWheels,
  linkCount,
  loopLength,
  RIM_GAP,
  type RunningGear,
  SAMPLES_A_LINK,
  sampleTrack,
  trackInside,
} from '../src/sim/running-gear.js';

const GEARS: [string, RunningGear][] = [
  ['ally', ALLY_GEAR],
  ['enemy', ENEMY_GEAR],
];
const COLORS = { track: 0x2a2826, shoe: 0x3c3a36, wheel: 0x4a4535, rubber: 0x222120, steel: 0x38352a };

/** Whether (z, y) is outside the (counter-clockwise, convex) loop. */
function outsideLoop(loop: [number, number][], z: number, y: number): boolean {
  for (let i = 0; i < loop.length; i++) {
    const [az, ay] = loop[i];
    const [bz, by] = loop[(i + 1) % loop.length];
    if ((bz - az) * (y - ay) - (by - ay) * (z - az) < 0) return true;
  }
  return false;
}

/** Distance from (z, y) to the loop's nearest edge. */
function distanceToLoop(loop: [number, number][], z: number, y: number): number {
  let best = Infinity;
  for (let i = 0; i < loop.length; i++) {
    const [az, ay] = loop[i];
    const [bz, by] = loop[(i + 1) % loop.length];
    const dz = bz - az;
    const dy = by - ay;
    const t = Math.max(0, Math.min(1, ((z - az) * dz + (y - ay) * dy) / (dz * dz + dy * dy || 1)));
    best = Math.min(best, Math.hypot(z - (az + dz * t), y - (ay + dy * t)));
  }
  return best;
}

describe('AI tanks running gear', () => {
  for (const [name, gear] of GEARS) {
    describe(name, () => {
      it('runs the track round every wheel, touching the outermost ones', () => {
        const loop = trackInside(gear);
        for (const w of gearWheels(gear)) expect(distanceToLoop(loop, w.z, w.y)).toBeGreaterThanOrEqual(w.radius + RIM_GAP - 0.002);
        // The sprocket, the idler and the bottom run's wheels carry it.
        for (const w of [gear.sprocket, gear.idler, gear.roadWheels[0], gear.roadWheels.at(-1)!]) {
          expect(distanceToLoop(loop, w.z, w.y)).toBeCloseTo(w.radius + RIM_GAP, 2);
        }
      });

      it("sets the bottom run's shoes on the ground", () => {
        const { points, normals } = sampleTrack(gear);
        let lowest = Infinity;
        for (let k = 0; k < points.length; k++)
          lowest = Math.min(lowest, points[k][1] + normals[k][1] * (gear.track.thickness + gear.track.cleat));
        expect(lowest).toBeCloseTo(0, 3);
      });

      it('cuts the loop into whole links near the pitch', () => {
        const links = linkCount(gear);
        const length = loopLength(trackInside(gear));
        expect(Math.abs(length / links - gear.track.pitch)).toBeLessThan(0.02);
        const { points, normals } = sampleTrack(gear);
        expect(points.length).toBe(links * SAMPLES_A_LINK);
        // Every normal is a unit vector pointing away from the loop's middle.
        const mz = points.reduce((s, p) => s + p[0], 0) / points.length;
        const my = points.reduce((s, p) => s + p[1], 0) / points.length;
        for (let k = 0; k < points.length; k++) {
          expect(Math.hypot(...normals[k])).toBeCloseTo(1, 6);
          expect((points[k][0] - mz) * normals[k][0] + (points[k][1] - my) * normals[k][1]).toBeGreaterThan(0);
        }
      });

      it("keeps the wheels inside the track's width and the housings and rollers clear of the hull", () => {
        expect(gear.wheelWidth).toBeLessThan(gear.track.width);
        expect(gear.track.x - gear.track.width / 2).toBeGreaterThan(gear.hullSide);
      });

      it('faces every triangle outwards', () => {
        // Each part is a closed-ish solid or a disc capped on its outside: no triangle faces the hull's middle line from outside it.
        const geometry = mergeParts(runningGearParts(gear, COLORS));
        const pos = geometry.getAttribute('position');
        const a = new Vector3();
        const b = new Vector3();
        const c = new Vector3();
        let inward = 0;
        let tops = 0;
        const loop = trackInside(gear);
        const { points } = sampleTrack(gear);
        const mz = points.reduce((s, p) => s + p[0], 0) / points.length;
        const my = points.reduce((s, p) => s + p[1], 0) / points.length;
        for (let i = 0; i < pos.count; i += 3) {
          a.fromBufferAttribute(pos, i);
          b.fromBufferAttribute(pos, i + 1);
          c.fromBufferAttribute(pos, i + 2);
          const n = b.clone().sub(a).cross(c.clone().sub(a)).normalize();
          const centroid = a.clone().add(b).add(c).divideScalar(3);
          // The track's outer side faces and the wheels' caps face away from the hull.
          if (Math.abs(n.x) > 0.99 && Math.abs(Math.abs(centroid.x) - (gear.track.x + gear.track.width / 2)) < 1e-4) {
            if (n.x * Math.sign(centroid.x) < 0) inward++;
          }
          // The shoes' tops face away from the loop (on a convex loop, away from any point inside it).
          if (
            Math.abs(n.x) < 1e-3 &&
            outsideLoop(loop, centroid.z, centroid.y) &&
            distanceToLoop(loop, centroid.z, centroid.y) > gear.track.thickness + gear.track.cleat * 0.8
          ) {
            if ((centroid.z - mz) * n.z + (centroid.y - my) * n.y <= 0) inward++;
            tops++;
          }
        }
        expect(inward).toBe(0);
        // Most shoes' tops are found (round the sprocket and idler they sit nearer the loop than the test looks).
        expect(tops).toBeGreaterThan(linkCount(gear) * 4 * 0.8);
      });

      it('stays cheap: under 3,500 triangles for both sides', () => {
        const triangles = triangleCount(mergeParts(runningGearParts(gear, COLORS)));
        expect(triangles).toBeLessThan(3500);
      });
    });
  }

  it('keeps each tank, hull and turret, under 3,700 triangles', () => {
    expect(triangleCount(mergeParts([...enemyTankHullParts(), ...enemyTankTurretParts()]))).toBeLessThan(3700);
    expect(triangleCount(mergeParts([...allyHullParts(), ...allyTurretParts()]))).toBeLessThan(3700);
  });
});

/** Every triangle of a convex solid faces away from a point inside it. */
function facesOut(geometry: BufferGeometry, inside: Vector3): number {
  const pos = geometry.getAttribute('position');
  const a = new Vector3();
  const b = new Vector3();
  const c = new Vector3();
  let wrong = 0;
  for (let i = 0; i < pos.count; i += 3) {
    a.fromBufferAttribute(pos, i);
    b.fromBufferAttribute(pos, i + 1);
    c.fromBufferAttribute(pos, i + 2);
    const n = b.clone().sub(a).cross(c.clone().sub(a));
    if (n.lengthSq() < 1e-12) continue;
    if (n.dot(a.clone().add(b).add(c).divideScalar(3).sub(inside)) <= 0) wrong++;
  }
  return wrong;
}

describe('AI tanks hull shapes', () => {
  it('lofts sections into a solid facing out, either way along z', () => {
    const sections = [
      { z: 2, bottom: 1, top: 1.1, half: 1, bevel: 0.03 },
      { z: 1, bottom: 1, top: 1.8, half: 1.3, bevel: 0.08 },
      { z: -2, bottom: 1, top: 1.8, half: 1.3, bevel: 0.08 },
    ];
    for (const list of [sections, [...sections].reverse()]) {
      const g = loft(list);
      expect(triangleCount(g)).toBe(2 * 6 * 2 + 2 * 4);
      expect(facesOut(g, new Vector3(0, 1.3, 0))).toBe(0);
    }
  });

  it('builds a shell round a plan outline facing out, roof up', () => {
    for (const plan of [roundedPlan(0.95, 0.9, 1.1, 0.35, 0.5, 3), [...roundedPlan(0.9, 1, 1, 0.3, 0.3, 2)].reverse()]) {
      const g = shell(plan, [
        { y: 0, inset: 0.05 },
        { y: 0.1, inset: 0 },
        { y: 0.5, inset: 0 },
        { y: 0.7, inset: 0.25 },
      ]);
      expect(facesOut(g, new Vector3(0, 0.3, 0))).toBe(0);
    }
  });
});
