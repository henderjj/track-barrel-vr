import { Quaternion, Vector3 } from '@iwsdk/core';
import { afterEach, describe, expect, it } from 'vitest';
import { FIST_AXIS, FIST_CENTRE, HAND_POINTING, indexTip } from '../src/scene-assets/hand.scene-asset.js';
import { createFingerCurls } from '../src/sim/hand-pose.js';
import { LATCH } from '../src/scene-assets/mechanism.scene-asset.js';
import {
  HoldKind,
  LATCH_INDEX_ALONG,
  LATCH_INDEX_REST,
  LATCH_INDEX_SQUEEZED,
  LOCK_EASE,
  LockedHand,
  lockResolvers,
} from '../src/systems/hand-lock.js';

const HANDLE = new Vector3(0.4, 1.0, -0.5);
/**
 * Hold kinds for the tests' own handles (a game adds its kinds to HoldKind):
 * past the 4 bits a pose packet sends, so they never stand for a real control.
 */
const CRANK = 101;
const ROPE = 102;
const UNREGISTERED = 103;
const LATCHED = 104;

/** A crank-like handle running along X at HANDLE. */
function registerHandle(): void {
  lockResolvers.set(CRANK, (_hand, point, axis) => {
    point.copy(HANDLE);
    axis.set(1, 0, 0);
  });
}

/** A right hand's fist hole axis and fist centre for a grip pose. */
const fistAxis = (q: Quaternion) => new Vector3(...FIST_AXIS).applyQuaternion(q);
const fistCentre = (p: Vector3, q: Quaternion) => new Vector3(...FIST_CENTRE).applyQuaternion(q).add(p);

describe('grip locking', () => {
  afterEach(() => lockResolvers.clear());

  const hand = new Vector3(0.45, 1.05, -0.45);
  // The fist's hole tilted 30° off the crank's rod, about Y.
  const quat = new Quaternion()
    .setFromAxisAngle(new Vector3(0, 1, 0), Math.PI / 6)
    .multiply(new Quaternion().setFromUnitVectors(new Vector3(...FIST_AXIS).normalize(), new Vector3(1, 0, 0)));

  it('draws the hand at the controller while it holds nothing', () => {
    registerHandle();
    const lock = new LockedHand();
    const pos = new Vector3();
    const q = new Quaternion();
    lock.update(0.011, HoldKind.None, hand, quat, pos, q, null);
    expect(pos.distanceTo(hand)).toBe(0);
    expect(q.angleTo(quat)).toBe(0);
  });

  it('eases onto the handle over 80 ms, closes the fingers and puts the handle through the fist', () => {
    registerHandle();
    const lock = new LockedHand();
    const pos = new Vector3();
    const q = new Quaternion();
    const curls = createFingerCurls(0.12, 0.5, 0);
    lock.update(0.02, CRANK, hand, quat, pos, q, curls);
    // Part of the way after one short frame.
    expect(pos.distanceTo(HANDLE)).toBeGreaterThan(0.005);
    expect(pos.distanceTo(hand)).toBeGreaterThan(0.005);
    let frames = 0;
    for (let t = 0.02; t < LOCK_EASE + 1e-9; t += 0.011) {
      curls.index = 0.12;
      curls.grip = 0.5;
      curls.thumb = 0;
      lock.update(0.011, CRANK, hand, quat, pos, q, curls);
      frames++;
    }
    expect(frames).toBeLessThan(10);
    expect(lock.blend).toBe(1);
    expect(fistCentre(pos, q).distanceTo(HANDLE)).toBeLessThan(1e-6);
    expect(curls.grip).toBe(1);
    expect(curls.index).toBeGreaterThan(0.85);
    expect(curls.thumb).toBe(1);
    // The fist's hole lies along the rod, turned no more than it takes (30°).
    expect(Math.abs(fistAxis(q).normalize().x)).toBeCloseTo(1, 5);
    expect((q.angleTo(quat) * 180) / Math.PI).toBeCloseTo(30, 3);
    expect(lock.strain).toBeCloseTo(fistCentre(hand, quat).distanceTo(HANDLE), 6);
  });

  it('keeps the twist about the handle the hand takes it with', () => {
    registerHandle();
    const lock = new LockedHand();
    const pos = new Vector3();
    const q = new Quaternion();
    // The same hand rolled 40° about its fist's hole.
    const rolled = quat.clone().multiply(new Quaternion().setFromAxisAngle(new Vector3(...FIST_AXIS).normalize(), 0.7));
    for (let i = 0; i < 10; i++) lock.update(0.011, CRANK, hand, rolled, pos, q, null);
    const plain = new Quaternion();
    const lock2 = new LockedHand();
    for (let i = 0; i < 10; i++) lock2.update(0.011, CRANK, hand, quat, pos, plain, null);
    expect((q.angleTo(plain) * 180) / Math.PI).toBeCloseTo(40, 0);
  });

  it('eases back to the controller on letting go', () => {
    registerHandle();
    const lock = new LockedHand();
    const pos = new Vector3();
    const q = new Quaternion();
    for (let i = 0; i < 10; i++) lock.update(0.011, CRANK, hand, quat, pos, q, null);
    lock.update(0.011, HoldKind.None, hand, quat, pos, q, null);
    expect(fistCentre(pos, q).distanceTo(HANDLE)).toBeGreaterThan(0.001);
    expect(pos.distanceTo(hand)).toBeGreaterThan(0.001);
    for (let i = 0; i < 10; i++) lock.update(0.011, HoldKind.None, hand, quat, pos, q, null);
    expect(lock.blend).toBe(0);
    expect(pos.distanceTo(hand)).toBe(0);
    expect(lock.strain).toBe(0);
  });

  it('leaves a hand alone when nothing says where its control is', () => {
    const lock = new LockedHand();
    const pos = new Vector3();
    const q = new Quaternion();
    lock.update(0.1, UNREGISTERED, hand, quat, pos, q, null);
    expect(pos.distanceTo(hand)).toBe(0);
  });

  it('draws hauling hands on the line, keeping the twist of the real hands', () => {
    // The line runs fore and aft along the port rail; each hand closes on it where it reaches it.
    lockResolvers.set(ROPE, (hand, point, axis) => {
      point.set(-0.85, 0.95, hand.z);
      axis.set(0, 0, 1);
    });
    for (const [side, z] of [
      ['left', -0.35],
      ['right', -0.05],
    ] as const) {
      const m = side === 'left' ? -1 : 1;
      // The controller's fist hole lies 25° off the line, rolled 50° about it.
      const controller = new Quaternion()
        .setFromAxisAngle(new Vector3(1, 0, 0), (25 * Math.PI) / 180)
        .multiply(
          new Quaternion().setFromUnitVectors(new Vector3(FIST_AXIS[0] * m, FIST_AXIS[1], FIST_AXIS[2]).normalize(), new Vector3(0, 0, 1)),
        )
        .multiply(new Quaternion().setFromAxisAngle(new Vector3(FIST_AXIS[0] * m, FIST_AXIS[1], FIST_AXIS[2]).normalize(), 0.87));
      const lock = new LockedHand(side);
      const pos = new Vector3();
      const q = new Quaternion();
      for (let i = 0; i < 10; i++) lock.update(0.011, ROPE, new Vector3(-0.85, 0.95, z), controller, pos, q, null);
      // The line runs straight through the fist...
      const hole = new Vector3(FIST_AXIS[0] * m, FIST_AXIS[1], FIST_AXIS[2]).normalize().applyQuaternion(q);
      expect(Math.abs(hole.z)).toBeCloseTo(1, 5);
      const centre = new Vector3(FIST_CENTRE[0] * m, FIST_CENTRE[1], FIST_CENTRE[2]).applyQuaternion(q).add(pos);
      expect(Math.hypot(centre.x + 0.85, centre.y - 0.95)).toBeLessThan(1e-6);
      // ...turned only the 25° it takes, so the hand keeps the controller's roll.
      expect((q.angleTo(controller) * 180) / Math.PI).toBeCloseTo(25, 3);
    }
  });

  it('turns a hand on a handle with a latch to point the way the lever moves, thumb up, its index finger round the latch, squeezing it with the trigger (the parking brake, 20 and 21 November 2026)', () => {
    // An upright handle at HANDLE with its latch on the -Z side.
    lockResolvers.set(LATCHED, (_hand, point, axis, _side, _own, latch) => {
      point.copy(HANDLE);
      axis.set(0, 1, 0);
      latch.set(0, 0, -1);
    });
    for (const side of ['left', 'right'] as const) {
      const m = side === 'left' ? -1 : 1;
      const axisOf = new Vector3(FIST_AXIS[0] * m, FIST_AXIS[1], FIST_AXIS[2]).normalize();
      const centreOf = new Vector3(FIST_CENTRE[0] * m, FIST_CENTRE[1], FIST_CENTRE[2]);
      const pointOf = new Vector3(HAND_POINTING[0] * m, HAND_POINTING[1], HAND_POINTING[2]);
      // Hands taking hold rolled every way round the handle, and upside down.
      for (const roll of [0, 1.5, 3, 4.5]) {
        for (const flip of [false, true]) {
          let quat = new Quaternion().setFromUnitVectors(axisOf, new Vector3(0, flip ? -1 : 1, 0));
          quat = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), roll).multiply(quat);
          const lock = new LockedHand(side);
          const pos = new Vector3();
          const q = new Quaternion();
          const curls = createFingerCurls(0.12, 1, 1);
          for (let i = 0; i < 10; i++) {
            curls.index = 0.12;
            lock.update(0.011, LATCHED, hand, quat, pos, q, curls);
          }
          // The handle through the fist, thumb up.
          expect(centreOf.clone().applyQuaternion(q).add(pos).distanceTo(HANDLE)).toBeLessThan(1e-6);
          expect(axisOf.clone().applyQuaternion(q).y).toBeCloseTo(1, 5);
          // Pointing the way the lever moves (John's headset note, 21 November 2026): wrist to knuckles along the latch's side.
          expect(pointOf.clone().applyQuaternion(q).z).toBeCloseTo(-1, 5);
          // Palm to the side (the grip space's -X, mirrored for a left hand), so the fingers wrap the handle's front: a left hand's faces +X, a right's -X.
          const palm = new Vector3(-m, 0, 0).applyQuaternion(q);
          expect(palm.x * -m).toBeGreaterThan(0.9);
          // The index finger off the trigger rests round the latch: crossing in front of the bar, its last joint on the palm's side, level with it.
          expect(curls.index).toBeCloseTo(LATCH_INDEX_REST, 5);
          const joint = indexTip(curls.index, 1, side, new Vector3(), 0).applyQuaternion(q).add(pos).sub(HANDLE);
          expect(-joint.z).toBeGreaterThan(LATCH.hingeFront);
          expect(joint.x * -m).toBeGreaterThan(0.02);
          expect(joint.y).toBeCloseTo(LATCH_INDEX_ALONG, 2);
          // Pulling the trigger squeezes it, the finger following the bar in.
          curls.index = 1;
          lock.update(0.011, LATCHED, hand, quat, pos, q, curls);
          expect(curls.index).toBeCloseTo(LATCH_INDEX_SQUEEZED, 5);
          const squeezed = indexTip(curls.index, 1, side, new Vector3(), 0).applyQuaternion(q).add(pos).sub(HANDLE);
          expect(-squeezed.z).toBeLessThan(-joint.z);
        }
      }
    }
  });
});
