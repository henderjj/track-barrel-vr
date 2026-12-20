import { Box3, Vector3 } from '@iwsdk/core';
import { describe, expect, it } from 'vitest';
import { createHull, createTurret, HATCH_LID_NAMES } from '../src/scene-assets/cabin.scene-asset.js';
import { DRIVER_HATCH_ROUND, HULL, SEATS, TURRET } from '../src/sim/cabin.js';
import { CONVOY_SEAT, LID_ASIDE } from '../src/sim/convoy-seat.js';
import {
  choiceFor,
  DRIVER_LID_SWING,
  driverLidTurn,
  easedOpenness,
  GUNNER_HATCH_ROUND,
  GUNNER_LID_HINGE,
  gunnerLidTurn,
  HATCH_IDS,
  HATCH_LATCH,
  HATCH_LATCHES,
  HATCH_MIDDLE,
  HATCH_OPEN,
  HATCH_SHUT,
  hatchesFrom,
  KNOB_DROP,
  LATCH,
  LATCH_AXES,
  LID_SWING_TIME,
  latchKnob,
  latchNotch,
  latchPivot,
  latchWantsOpen,
  mayShut,
  readHatchAsk,
  readHatches,
  settleLatch,
  swingLid,
} from '../src/sim/hatches.js';
import { type HandInput, Lever, REACH, type Vec3 } from '../src/sim/mechanism.js';

const DEG = Math.PI / 180;
const hand = (x: number, y: number, z: number): HandInput => ({
  fist: [x, y, z],
  across: [1, 0, 0],
  tip: null,
  trigger: 0,
  tracked: false,
});
const distance = (a: readonly number[], b: readonly number[]) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const ANGLES = [HATCH_SHUT, HATCH_MIDDLE, HATCH_OPEN];

describe('The hatch latches (docs/hatches.md)', () => {
  it("put the knob above and to the left of each crewman's eyes, in a seated reach, shut or open", () => {
    for (const hatch of HATCH_IDS) {
      const eye = SEATS[hatch].eye;
      for (const angle of ANGLES) {
        const k = latchKnob(hatch, angle, [0, 0, 0]);
        // Out to the left, 25 to 40 cm: the driver's wall side, the gunner's over the gun (the map case is on their right).
        expect(eye[0] - k[0], hatch).toBeGreaterThan(0.25);
        expect(eye[0] - k[0], hatch).toBeLessThan(0.4);
        // Up under the roof, as John asked (2026-12-01: high is fine if a seated hand reaches it): over the eyes, by no more than 30 cm.
        expect(k[1] - eye[1], `${hatch} at ${angle / DEG}°`).toBeGreaterThan(0.05);
        expect(k[1] - eye[1], `${hatch} at ${angle / DEG}°`).toBeLessThan(0.3);
        // From about over the eyes back to a little ahead of them.
        expect(k[2] - eye[2], hatch).toBeLessThan(0.1);
        expect(k[2] - eye[2], hatch).toBeGreaterThan(-0.25);
        expect(distance(k, eye), hatch).toBeLessThan(0.5);
      }
      // A quarter turn out moves the knob forwards, the arm's length round.
      const shut = latchKnob(hatch, HATCH_SHUT, [0, 0, 0]);
      const open = latchKnob(hatch, HATCH_OPEN, [0, 0, 0]);
      expect(open[2]).toBeLessThan(shut[2] - 0.1);
      expect(distance(open, shut)).toBeCloseTo(LATCH.arm * Math.SQRT2, 6);
    }
  });

  it("is in the raised driver's reach too, down by their shoulder, in the convoy position (docs/convoy-seat.md)", () => {
    for (const angle of ANGLES) {
      const k = latchKnob('driver', angle, [0, 0, 0]);
      const under = CONVOY_SEAT.eye[1] - k[1];
      expect(under).toBeGreaterThan(0.1);
      expect(under).toBeLessThan(0.3);
      expect(distance(k, CONVOY_SEAT.eye)).toBeLessThan(0.6);
    }
  });

  it('stand on the roof just outside the hatch and turn outside it, never over the hole, the knob taken from further off than other handles', () => {
    expect(HATCH_LATCHES.driver.roof).toBe(HULL.roof);
    expect(HATCH_LATCHES.gunner.roof).toBe(TURRET.roof);
    expect([HATCH_LATCHES.driver.x, HATCH_LATCHES.driver.z]).toEqual([DRIVER_HATCH_ROUND.x, DRIVER_HATCH_ROUND.z]);
    for (const hatch of HATCH_IDS) {
      const h = HATCH_LATCHES[hatch];
      const pivot = latchPivot(hatch, [0, 0, 0]);
      expect(pivot[1]).toBe(h.roof);
      for (let a = HATCH_SHUT; a <= HATCH_OPEN + 1e-9; a += 5 * DEG) {
        const k = latchKnob(hatch, a, [0, 0, 0]);
        // The knob and the whole arm out to it stay clear of the hole, its own width and more.
        for (let t = 0; t <= 1; t += 0.25) {
          const x = pivot[0] + (k[0] - pivot[0]) * t;
          const z = pivot[2] + (k[2] - pivot[2]) * t;
          expect(Math.hypot(x - h.x, z - h.z), `${hatch} at ${a / DEG}°`).toBeGreaterThan(h.radius + LATCH.knob + 0.02);
        }
        expect(k[1]).toBeCloseTo(h.roof - KNOB_DROP, 9);
      }
    }
    // The knob hangs a short stem under the arm, a little flatter than a ball (John, 2026-12-01).
    expect(KNOB_DROP).toBeLessThan(0.08);
    expect(LATCH.knobFlat).toBeLessThan(1);
    expect(LATCH.reach).toBeGreaterThan(REACH);
  });

  it("keeps the gunner's latch clear of the map case on their right and of the breech under it, at every elevation and in recoil", async () => {
    const { CASE_CLIPPED } = await import('../src/sim/map-case.js');
    const { BREECH_MOUTH, gunToTurret, RECOIL } = await import('../src/sim/loading.js');
    const { MAX_ELEVATION, MIN_ELEVATION } = await import('../src/sim/turret.js');
    const { GUN } = await import('../src/sim/cabin.js');
    const eye = SEATS.gunner.eye;
    for (const angle of ANGLES) {
      const k = latchKnob('gunner', angle, [0, 0, 0]);
      // On the other side of the head from the case.
      expect(Math.sign(k[0] - eye[0])).not.toBe(Math.sign(CASE_CLIPPED.x - eye[0]));
      for (const elevation of [MIN_ELEVATION, 0, MAX_ELEVATION]) {
        for (const recoil of [0, RECOIL.length]) {
          for (const x of [-GUN.breechHalfWidth, GUN.breechHalfWidth]) {
            const corner = gunToTurret([x, GUN.breechHalfHeight, BREECH_MOUTH[2]], elevation, recoil, [0, 0, 0]);
            expect(distance(corner, k), `breech at ${elevation} rad, recoil ${recoil}`).toBeGreaterThan(0.15);
          }
        }
      }
    }
  });

  it('ask for the hatch open past half way, and settle into the notch of the hatch as it stands when let go', () => {
    expect(latchWantsOpen(HATCH_SHUT)).toBe(false);
    expect(latchWantsOpen(HATCH_OPEN)).toBe(true);
    expect(latchWantsOpen(HATCH_MIDDLE - 0.01)).toBe(false);
    expect(latchWantsOpen(HATCH_MIDDLE + 0.01)).toBe(true);
    expect(HATCH_LATCH.detents).toContain(HATCH_MIDDLE);
    expect(HATCH_OPEN - HATCH_SHUT).toBeCloseTo(90 * DEG, 9);
    expect([latchNotch(false), latchNotch(true)]).toEqual([HATCH_SHUT, HATCH_OPEN]);
    // Let go half way, it settles into its notch within 0.7 s, landing on it.
    let angle = HATCH_MIDDLE;
    for (let t = 0; t < 0.7; t += 1 / 72) angle = settleLatch(angle, HATCH_OPEN, 1 / 72);
    expect(angle).toBe(HATCH_OPEN);
    // A slow frame doesn't overshoot.
    expect(settleLatch(HATCH_SHUT, HATCH_OPEN, 1)).toBeLessThanOrEqual(HATCH_OPEN);
  });

  it("is the kit's lever stood on its side: its axis upright, its handle the knob, wherever the latch is turned", () => {
    // A right-handed frame: X (up) × Y (along the rim, back) = Z (into the hatch's side).
    const [x, y, z] = [LATCH_AXES.x, LATCH_AXES.y, LATCH_AXES.z];
    const cross = [x[1] * y[2] - x[2] * y[1], x[2] * y[0] - x[0] * y[2], x[0] * y[1] - x[1] * y[0]];
    cross.forEach((v, i) => expect(v).toBeCloseTo(z[i], 9));
    expect(Math.hypot(...y)).toBeCloseTo(1, 9);
    // Shut, the arm points back along the rim; open, out from the hatch, to the left and ahead.
    expect(y[2]).toBeGreaterThan(0);
    expect(-z[0]).toBeLessThan(0);
    expect(-z[2]).toBeLessThan(0);
    const lever = new Lever(HATCH_LATCH);
    for (const hatch of HATCH_IDS) {
      const pivot = latchPivot(hatch, [0, 0, 0]);
      for (const angle of ANGLES) {
        lever.angle = angle;
        // The lever's handle middle, from lever space to the hatch's frame through the axes, at the knob's height on the axis.
        const p = lever.handle(0, [0, 0, 0]);
        const at = [0, 1, 2].map((i) => pivot[i] + (i === 1 ? -KNOB_DROP : 0) + p[0] * x[i] + p[1] * y[i] + p[2] * z[i]);
        const k = latchKnob(hatch, angle, [0, 0, 0]);
        at.forEach((v, i) => expect(v, `${hatch} at ${angle / DEG}°`).toBeCloseTo(k[i], 6));
      }
    }
  });

  it('follows a hand turning the knob a quarter turn out, from shut to open', () => {
    const lever = new Lever(HATCH_LATCH);
    lever.reachRadius = LATCH.reach;
    expect(lever.angle).toBe(HATCH_SHUT);
    // A hand 12 cm under the knob (as far as an outstretched hand might stop) still takes it.
    const at: Vec3 = lever.handle(0, [0, 0, 0]);
    expect(lever.reach(1, hand(at[0] - 0.12, at[1], at[2]))).toBeLessThan(LATCH.reach);
    expect(lever.grab(1, hand(at[0] - 0.05, at[1], at[2]))).toBe(true);
    const r = LATCH.arm;
    for (let i = 1; i <= 40; i++) {
      const a = HATCH_SHUT + (HATCH_OPEN - HATCH_SHUT) * (i / 40);
      lever.update(1 / 72, [null, hand(-0.05, r * Math.cos(a), -r * Math.sin(a))]);
    }
    for (let i = 0; i < 20; i++) lever.update(1 / 72, [null, hand(-0.05, r * Math.cos(HATCH_OPEN), -r * Math.sin(HATCH_OPEN))]);
    expect(lever.angle).toBeCloseTo(HATCH_OPEN, 2);
    expect(latchWantsOpen(lever.angle)).toBe(true);
    // No spring: let go, it stays where it was left (HatchSystem settles it).
    lever.update(1 / 72, [null, null]);
    lever.update(0.5, [null, null]);
    expect(lever.angle).toBeCloseTo(HATCH_OPEN, 2);
  });
});

describe('The lids (docs/hatches.md)', () => {
  it('swing open or shut in LID_SWING_TIME at a steady rate, eased as drawn', () => {
    let t = 0;
    let steps = 0;
    while (t < 1) {
      t = swingLid(t, true, 1 / 72);
      steps++;
    }
    expect(steps / 72).toBeCloseTo(LID_SWING_TIME, 1);
    expect(swingLid(1, true, 1)).toBe(1);
    expect(swingLid(0.1, false, 1)).toBe(0);
    expect([easedOpenness(0), easedOpenness(0.5), easedOpenness(1)]).toEqual([0, 0.5, 1]);
  });

  it("swing the driver's lid round its post from lying aside to over the hole, and the gunner's on its hinge from upright to flat over it", () => {
    const middle = (name: string, root: ReturnType<typeof createHull>) => {
      root.updateMatrixWorld(true);
      const lid = root.getObjectByName(name)!;
      // The lid itself: its widest part's box, the post and arm aside.
      return new Box3().setFromObject(lid, true).getCenter(new Vector3());
    };
    const hull = createHull();
    const driverLid = hull.getObjectByName(HATCH_LID_NAMES.driver.open)!;
    // Open: as LID_ASIDE lays it (its box takes in the post and arm, which stand inboard of it).
    const open = new Box3().setFromObject((hull.updateMatrixWorld(true), driverLid), true);
    expect(open.min.x).toBeCloseTo(LID_ASIDE.x0, 3);
    expect(open.max.y).toBeCloseTo(LID_ASIDE.y1, 3);
    expect(driverLidTurn(1)).toBe(0);
    expect(driverLidTurn(0)).toBeCloseTo(DRIVER_LID_SWING, 9);
    // Shut: the lid's round turned over the hole (its far edge from the post as far past the hole's middle as its radius).
    driverLid.rotation.y = driverLidTurn(0);
    hull.updateMatrixWorld(true);
    const shut = new Box3().setFromObject(driverLid, true);
    const r = (LID_ASIDE.x1 - LID_ASIDE.x0) / 2;
    expect(shut.max.x).toBeCloseTo(DRIVER_HATCH_ROUND.x + r, 2);
    expect(Math.abs((shut.min.z + shut.max.z) / 2 - DRIVER_HATCH_ROUND.z)).toBeLessThan(0.04);
    // It swings round behind the post the short way, under half a turn.
    expect(Math.abs(DRIVER_LID_SWING)).toBeLessThan(Math.PI);

    const turret = createTurret();
    const gunnerLid = turret.getObjectByName(HATCH_LID_NAMES.gunner.open)!;
    expect(gunnerLidTurn(1)).toBeCloseTo(GUNNER_LID_HINGE.open, 9);
    expect(gunnerLid.rotation.x).toBeCloseTo(GUNNER_LID_HINGE.open, 9);
    const upright = middle(HATCH_LID_NAMES.gunner.open, turret);
    expect(upright.z).toBeGreaterThan(GUNNER_HATCH_ROUND.z + GUNNER_HATCH_ROUND.radius);
    expect(upright.y).toBeGreaterThan(TURRET.roof + HULL.wall + GUNNER_HATCH_ROUND.radius);
    gunnerLid.rotation.x = gunnerLidTurn(0);
    const flat = middle(HATCH_LID_NAMES.gunner.open, turret);
    expect(flat.x).toBeCloseTo(GUNNER_HATCH_ROUND.x, 3);
    expect(flat.z).toBeCloseTo(GUNNER_HATCH_ROUND.z, 3);
    expect(flat.y).toBeGreaterThan(TURRET.roof + HULL.wall);
    expect(flat.y).toBeLessThan(TURRET.roof + HULL.wall + 0.06);
  });
});

describe('Sharing the hatches (docs/hatches.md)', () => {
  it("turn the menu's Open hatches choice into both hatches and back", () => {
    for (const choice of ['both', 'driver', 'gunner', 'none'] as const) {
      expect(choiceFor(hatchesFrom(choice, { driver: false, gunner: false }))).toBe(choice);
    }
  });

  it("read the host's hatches and a guest's ask, and nothing else", () => {
    expect(readHatches({ t: 'hatches', driver: true, gunner: false })).toEqual({ driver: true, gunner: false });
    expect(readHatches({ t: 'hatches', driver: 1, gunner: false })).toBeNull();
    expect(readHatchAsk({ t: 'hatch-ask', hatch: 'gunner', open: true })).toEqual({ hatch: 'gunner', open: true });
    expect(readHatchAsk({ t: 'hatch-ask', hatch: 'loader', open: true })).toBeNull();
    expect(readHatchAsk({ t: 'hatch-ask', hatch: 'driver' })).toBeNull();
  });

  it("keep the driver's hatch open while their head is out through it, and let everything else open or shut", () => {
    expect(mayShut('driver', false, true)).toBe(false);
    expect(mayShut('driver', true, true)).toBe(true);
    expect(mayShut('driver', false, false)).toBe(true);
    expect(mayShut('gunner', false, true)).toBe(true);
  });
});
