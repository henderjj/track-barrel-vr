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
  HATCH_LEVER,
  HATCH_LEVERS,
  HATCH_MIDDLE,
  HATCH_OPEN,
  HATCH_SHUT,
  hatchesFrom,
  LID_SWING_TIME,
  leverHandle,
  leverNotch,
  leverWantsOpen,
  mayShut,
  readHatchAsk,
  readHatches,
  settleLever,
  swingLid,
} from '../src/sim/hatches.js';
import { type HandInput, Lever, type Vec3 } from '../src/sim/mechanism.js';

const DEG = Math.PI / 180;
const hand = (x: number, y: number, z: number): HandInput => ({ fist: [x, y, z], across: [1, 0, 0], tip: null, trigger: 0, tracked: false });
const distance = (a: readonly number[], b: readonly number[]) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

describe('The hatch levers (docs/hatches.md)', () => {
  it('hang beside each crewman\'s head, the handle about level with the eyes, a hand\'s span out to the side, shut or open', () => {
    for (const hatch of HATCH_IDS) {
      const eye = SEATS[hatch].eye;
      for (const angle of [HATCH_SHUT, HATCH_OPEN]) {
        const h = leverHandle(hatch, angle, [0, 0, 0]);
        // Out to the left, 30 to 40 cm: the driver's wall side, the gunner's over the gun (the map case is on their right).
        expect(eye[0] - h[0], hatch).toBeGreaterThan(0.3);
        expect(eye[0] - h[0], hatch).toBeLessThan(0.4);
        // From a little under the eyes (shut) to a little over (open): no reach up overhead.
        expect(Math.abs(h[1] - eye[1]), `${hatch} at ${angle / DEG}°`).toBeLessThan(0.1);
        // Beside the head, within 10 cm fore or aft of the eyes.
        expect(Math.abs(h[2] - eye[2]), hatch).toBeLessThan(0.1);
        // A bent arm's reach: well inside the 75 cm the seat's other controls are allowed.
        expect(distance(h, eye), hatch).toBeLessThan(0.45);
      }
      // Up and forward to open.
      const shut = leverHandle(hatch, HATCH_SHUT, [0, 0, 0]);
      const open = leverHandle(hatch, HATCH_OPEN, [0, 0, 0]);
      expect(open[1] - shut[1]).toBeGreaterThan(0.1);
      expect(open[2]).toBeLessThan(shut[2]);
    }
  });

  it("are within the raised driver's reach too, down by their hands, in the convoy position (docs/convoy-seat.md)", () => {
    for (const angle of [HATCH_SHUT, HATCH_OPEN]) {
      const h = leverHandle('driver', angle, [0, 0, 0]);
      const under = CONVOY_SEAT.eye[1] - h[1];
      expect(under).toBeGreaterThan(0.2);
      expect(under).toBeLessThan(0.45);
      expect(distance(h, CONVOY_SEAT.eye)).toBeLessThan(0.6);
    }
  });

  it('hang from under the roof, the gunner\'s from the collar round their hatch, clear of the hatches\' holes', () => {
    const driver = HATCH_LEVERS.driver;
    expect(driver.hangFrom).toBeGreaterThanOrEqual(HULL.roof);
    expect(Math.hypot(driver.pivot[0] - DRIVER_HATCH_ROUND.x, driver.pivot[2] - DRIVER_HATCH_ROUND.z)).toBeGreaterThan(DRIVER_HATCH_ROUND.radius + 0.04);
    const gunner = HATCH_LEVERS.gunner;
    expect(gunner.hangFrom).toBeLessThan(TURRET.roof);
    // On the collar's tube: 30 cm ± 3 from the hatch's middle.
    expect(Math.abs(Math.hypot(gunner.pivot[0] - GUNNER_HATCH_ROUND.x, gunner.pivot[2] - GUNNER_HATCH_ROUND.z) - 0.3)).toBeLessThan(0.03);
    for (const hatch of HATCH_IDS) {
      // The whole lever stays under its roof as it swings.
      const { pivot, hangFrom } = HATCH_LEVERS[hatch];
      expect(pivot[1]).toBeLessThan(hangFrom - 0.02);
      expect(HATCH_LEVER.length * Math.cos(HATCH_OPEN)).toBeGreaterThan(0.1);
    }
  });

  it("keep the gunner's lever clear of the map case on their right and of the breech under it, at every elevation and in recoil", async () => {
    const { CASE_CLIPPED } = await import('../src/sim/map-case.js');
    const { BREECH_MOUTH, gunToTurret, RECOIL } = await import('../src/sim/loading.js');
    const { MAX_ELEVATION, MIN_ELEVATION } = await import('../src/sim/turret.js');
    const { GUN } = await import('../src/sim/cabin.js');
    const eye = SEATS.gunner.eye;
    for (const angle of [HATCH_SHUT, HATCH_MIDDLE, HATCH_OPEN]) {
      const h = leverHandle('gunner', angle, [0, 0, 0]);
      // On the other side of the head from the case, so it never stands between the eyes and the map.
      expect(Math.sign(h[0] - eye[0])).not.toBe(Math.sign(CASE_CLIPPED.x - eye[0]));
      for (const elevation of [MIN_ELEVATION, 0, MAX_ELEVATION]) {
        for (const recoil of [0, RECOIL.length]) {
          // The breech's back top corners, nearest the handle.
          for (const x of [-GUN.breechHalfWidth, GUN.breechHalfWidth]) {
            const corner = gunToTurret([x, GUN.breechHalfHeight, BREECH_MOUTH[2]], elevation, recoil, [0, 0, 0]);
            expect(distance(corner, h), `breech at ${elevation} rad, recoil ${recoil}`).toBeGreaterThan(0.12);
          }
        }
      }
    }
  });

  it('ask for the hatch open past half way, and settle into the notch of the hatch as it stands when let go', () => {
    expect(leverWantsOpen(HATCH_SHUT)).toBe(false);
    expect(leverWantsOpen(HATCH_OPEN)).toBe(true);
    expect(leverWantsOpen(HATCH_MIDDLE - 0.01)).toBe(false);
    expect(leverWantsOpen(HATCH_MIDDLE + 0.01)).toBe(true);
    expect(HATCH_LEVER.detents).toContain(HATCH_MIDDLE);
    expect([leverNotch(false), leverNotch(true)]).toEqual([HATCH_SHUT, HATCH_OPEN]);
    // Let go half way, it settles into its notch within 0.7 s, landing on it.
    let angle = HATCH_MIDDLE;
    for (let t = 0; t < 0.7; t += 1 / 72) angle = settleLever(angle, HATCH_OPEN, 1 / 72);
    expect(angle).toBe(HATCH_OPEN);
    // A slow frame doesn't overshoot.
    expect(settleLever(HATCH_SHUT, HATCH_OPEN, 1)).toBeLessThanOrEqual(HATCH_OPEN);
  });

  it('follow a hand pushing the handle up and forward from shut to open, in the kit\'s hanging lever space', () => {
    const lever = new Lever(HATCH_LEVER);
    expect(lever.angle).toBe(HATCH_SHUT);
    // Lever space hangs upside down: +Y is down, so the handle's point is the kit's own.
    const at: Vec3 = lever.handle(0, [0, 0, 0]);
    expect(lever.grab(1, hand(at[0], at[1], at[2]))).toBe(true);
    const r = HATCH_LEVER.length - HATCH_LEVER.gripLength / 2;
    for (let i = 1; i <= 40; i++) {
      const a = HATCH_SHUT + (HATCH_OPEN - HATCH_SHUT) * (i / 40);
      lever.update(1 / 72, [null, hand(0, r * Math.cos(a), -r * Math.sin(a))]);
    }
    // The hand held there a moment (the kit steadies it).
    for (let i = 0; i < 20; i++) lever.update(1 / 72, [null, hand(0, r * Math.cos(HATCH_OPEN), -r * Math.sin(HATCH_OPEN))]);
    expect(lever.angle).toBeCloseTo(HATCH_OPEN, 2);
    expect(leverWantsOpen(lever.angle)).toBe(true);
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
