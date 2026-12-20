import { describe, expect, it } from 'vitest';
import {
  canGrab,
  CASE_CLIPPED,
  CASE_HALF,
  clippedPose,
  createHeldPose,
  EDGE_IN_FIST,
  GRAB_REACH,
  gripHold,
  type HeldPose,
  heldPose,
  MAP_CASE,
  RELAXED_HOLD,
  relaxedGripOrigin,
  RIGHT_WALL,
  ROOF_ROUNDING,
  clippedEdges,
  rightWallAt,
} from '../src/sim/map-case.js';
import { BOARD } from '../src/scene-assets/loading.scene-asset.js';
import { FIST_CENTRE, HAND_POINTING } from '../src/scene-assets/hand.scene-asset.js';
import { SEATS, TURRET } from '../src/sim/cabin.js';
import { RACK_SLOTS, SHELL_LENGTH, SHELL_RADIUS } from '../src/sim/loading.js';
import { rigOffset, targetEyeHeight } from '../src/sim/body-height.js';

type V = readonly number[];
const dot = (a: V, b: V) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const len = (a: V) => Math.hypot(a[0], a[1], a[2]);
const eye = SEATS.gunner.eye;

describe('map case on the wall (F2.10)', () => {
  it("hangs on the turret's right wall, face in and tilted down to the eyes, its back 5 mm off the wall, under the roof's rounding", () => {
    const e = clippedEdges(MAP_CASE.thick / 2 + MAP_CASE.sheetGap + MAP_CASE.frameGap);
    expect(RIGHT_WALL - e.bottomBack[0]).toBeCloseTo(0.005, 6);
    expect(e.bottomBack[1]).toBeCloseTo(CASE_CLIPPED.bottom, 6);
    const pose = clippedPose(createHeldPose());
    // Face in (−X), its right along +Z, and looking down by the tilt.
    expect(pose.out[0]).toBeCloseTo(-Math.cos(CASE_CLIPPED.tilt), 9);
    expect(pose.out[1]).toBeCloseTo(-Math.sin(CASE_CLIPPED.tilt), 9);
    expect(pose.right[2]).toBeCloseTo(1, 9);
    expect(len(pose.up)).toBeCloseTo(1, 9);
    expect(dot(pose.up, pose.out)).toBeCloseTo(0, 9);
    // Every corner at least 5 mm inside the wall and its rounding, and under the roof.
    for (const c of [e.bottomBack, e.bottomFront, e.topBack, e.topFront]) {
      expect(rightWallAt(c[1]) - c[0]).toBeGreaterThanOrEqual(0.005 - 1e-9);
      const r = Math.hypot(c[0] - ROOF_ROUNDING.x, c[1] - ROOF_ROUNDING.y);
      if (c[1] > ROOF_ROUNDING.y) expect(ROOF_ROUNDING.radius - r).toBeGreaterThan(0.005);
      expect(c[1]).toBeLessThan(TURRET.roof - 0.03);
    }
    expect(CASE_CLIPPED.z + CASE_HALF).toBeLessThan(TURRET.rear - 0.2);
  });

  it("is straight out to the gunner's right, face to the eyes, so a turn of the head shows it", () => {
    const pose = clippedPose(createHeldPose());
    const view = [eye[0] - pose.centre[0], eye[1] + SEATS.gunner.sitUp - pose.centre[1], eye[2] - pose.centre[2]];
    // Square on to within 5°.
    expect(dot(view, pose.out) / len(view)).toBeGreaterThan(Math.cos((5 * Math.PI) / 180));
    // At most 10° behind the eyes' line across the seat, and no more than 15 cm over them.
    expect(Math.abs(pose.centre[2] - eye[2])).toBeLessThan(0.66 * Math.tan((10 * Math.PI) / 180));
    expect(pose.centre[1] - eye[1]).toBeLessThan(0.15);
  });

  it("is above the ready rack's shells and uprights, so they neither hide it nor block the hand", () => {
    const e = clippedEdges(MAP_CASE.thick / 2 + MAP_CASE.sheetGap + MAP_CASE.frameGap);
    const lowest = Math.min(e.bottomBack[1], e.bottomFront[1]);
    // The rack's uprights stand 2 cm over the top row's shells (loading.scene-asset.ts); the case's shelves 1.3 cm under it.
    const shellsTop = Math.max(...RACK_SLOTS.map((s) => s[1] + SHELL_RADIUS));
    expect(lowest - (shellsTop + 0.02)).toBeGreaterThan(0.02);
    expect(lowest - 0.013 - shellsTop).toBeGreaterThan(0.02);
    // A hand closing on the top row's shells (7 cm from them, as loading.ts takes them) is not at the case.
    for (const s of RACK_SLOTS) {
      for (const a of [0, Math.PI / 4, Math.PI / 2, (3 * Math.PI) / 4, Math.PI]) {
        const fist = [s[0] - Math.cos(a) * (SHELL_RADIUS + 0.04), s[1] + Math.sin(a) * (SHELL_RADIUS + 0.04), s[2]];
        expect(canGrab(fist)).toBe(false);
      }
    }
    // Over the shells along the turret: within the rack's length.
    const shellsFront = Math.min(...RACK_SLOTS.map((s) => s[2] - SHELL_LENGTH / 2));
    const shellsBack = Math.max(...RACK_SLOTS.map((s) => s[2] + SHELL_LENGTH / 2));
    expect(CASE_CLIPPED.z - CASE_HALF).toBeGreaterThan(shellsFront);
    expect(CASE_CLIPPED.z + CASE_HALF).toBeLessThan(shellsBack);
  });

  it("is clear of the loading and range-run boards in the turret's front right corner", () => {
    // The range-run board hangs over the loading board, turned the same way (range-run.scene-asset.ts). Their ends nearer
    // the wall, backing included (1 cm wider), are along the board's own x, (cos yaw, 0, −sin yaw), from its middle.
    const boardWallEnd = BOARD.z - Math.sin(BOARD.yaw) * (BOARD.width / 2 + 0.01);
    expect(CASE_CLIPPED.z - CASE_HALF - boardWallEnd).toBeGreaterThan(0.05);
  });

  it('is in a seated reach: its near edge within 70 cm of the eyes, between knee and chest', () => {
    const e = clippedEdges(MAP_CASE.thick / 2 + MAP_CASE.sheetGap + MAP_CASE.frameGap);
    const near = [e.bottomFront[0], e.bottomFront[1], CASE_CLIPPED.z];
    expect(Math.hypot(near[0] - eye[0], near[1] - eye[1], near[2] - eye[2])).toBeLessThan(0.7);
    const raised = rigOffset(targetEyeHeight({ raise: 0, seated: true }), 1.2);
    const y = CASE_CLIPPED.y - SEATS.gunner.floorY - raised;
    expect(y).toBeGreaterThan(0.45);
    expect(y).toBeLessThan(1.4);
  });

  it('comes to a hand that closes on its face or near its edge, not one further off', () => {
    const p = clippedPose(createHeldPose());
    // A point `across` along its face, `up` it and `out` of it from its middle, turret space.
    const at = (across: number, up: number, out: number) =>
      [0, 1, 2].map((i) => p.centre[i] + p.right[i] * across + p.up[i] * up + p.out[i] * out);
    // On its face, 3 cm out.
    expect(canGrab(at(0, 0, 0.03))).toBe(true);
    // Just past its near edge, at its corner, and 5 cm out from its top.
    expect(canGrab(at(-CASE_HALF - 0.04, 0, 0.02))).toBe(true);
    expect(canGrab(at(-CASE_HALF, CASE_HALF, 0.02))).toBe(true);
    expect(canGrab(at(0, CASE_HALF + GRAB_REACH - 0.01, 0))).toBe(true);
    // Too far: 10 cm out from its face, past its edge, and the seat's eyes.
    expect(canGrab(at(0, 0, 0.1))).toBe(false);
    expect(canGrab(at(-CASE_HALF - GRAB_REACH - 0.01, 0, 0))).toBe(false);
    expect(canGrab(eye)).toBe(false);
  });
});

describe('map case in the hand (F2.10; fixed to the hand, John 2026-12-04)', () => {
  const hold = gripHold(FIST_CENTRE);
  type Q = [number, number, number, number];
  // A quaternion's turn of a vector.
  const turn = (q: Q, v: V): number[] => {
    const [x, y, z, w] = q;
    const tx = 2 * (y * v[2] - z * v[1]);
    const ty = 2 * (z * v[0] - x * v[2]);
    const tz = 2 * (x * v[1] - y * v[0]);
    return [v[0] + w * tx + (y * tz - z * ty), v[1] + w * ty + (z * tx - x * tz), v[2] + w * tz + (x * ty - y * tx)];
  };
  const about = (axis: V, deg: number): Q => {
    const l = len(axis);
    const h = (deg * Math.PI) / 360;
    return [(axis[0] / l) * Math.sin(h), (axis[1] / l) * Math.sin(h), (axis[2] / l) * Math.sin(h), Math.cos(h)];
  };
  const mul = (a: Q, b: Q): Q => [
    a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
    a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
    a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
    a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
  ];
  // A grip at `pos` turned by `q`, held in `side`'s hand.
  const held = (side: 'left' | 'right', pos: V, q: Q) =>
    heldPose(hold, side, pos, turn(q, [1, 0, 0]), turn(q, [0, 1, 0]), turn(q, [0, 0, 1]), createHeldPose());
  const relaxed = about([1, 0, 0], (RELAXED_HOLD.pitch * 180) / Math.PI);
  const origin = relaxedGripOrigin(FIST_CENTRE);
  const frameOk = (p: HeldPose) => {
    for (const a of [p.right, p.up, p.out]) expect(len(a)).toBeCloseTo(1, 6);
    expect(dot(p.right, p.up)).toBeCloseTo(0, 6);
    expect(dot(p.up, p.out)).toBeCloseTo(0, 6);
    // A right-handed frame: right × up = out.
    const cross = [
      p.right[1] * p.up[2] - p.right[2] * p.up[1],
      p.right[2] * p.up[0] - p.right[0] * p.up[2],
      p.right[0] * p.up[1] - p.right[1] * p.up[0],
    ];
    expect(dot(cross, p.out)).toBeCloseTo(1, 6);
  };

  it('held as a relaxed hand holds it, faces the eyes square on and level, its right edge in the right fist', () => {
    // Eyes at the origin, looking −Z.
    const p = held('right', origin, relaxed);
    frameOk(p);
    const toEyes = [-p.centre[0], -p.centre[1], -p.centre[2]];
    expect(dot(p.out, toEyes) / len(toEyes)).toBeGreaterThan(0.9999);
    expect(p.right[1]).toBeCloseTo(0, 6);
    expect(p.right[0]).toBeGreaterThan(0.99);
    // A comfortable read: 40 to 55 cm from the eyes, under them, roughly in front.
    expect(len(toEyes)).toBeGreaterThan(0.4);
    expect(len(toEyes)).toBeLessThan(0.55);
    expect(p.centre[1]).toBeLessThan(-0.2);
    expect(Math.abs(p.centre[0])).toBeLessThan(0.1);
    // Its middle is to the fist's left, by half the case and the edge in the fist.
    const fist = RELAXED_HOLD.fist;
    const fromFist = [p.centre[0] - fist[0], p.centre[1] - fist[1], p.centre[2] - fist[2]];
    expect(dot(fromFist, p.right)).toBeCloseTo(-(CASE_HALF + EDGE_IN_FIST), 6);
  });

  it('the left hand holds it mirrored, by its left edge, still a right-handed frame facing the eyes', () => {
    const mirrored: V = [-origin[0], origin[1], origin[2]];
    const p = held('left', mirrored, relaxed);
    frameOk(p);
    const toEyes = [-p.centre[0], -p.centre[1], -p.centre[2]];
    expect(dot(p.out, toEyes) / len(toEyes)).toBeGreaterThan(0.999);
    expect(p.right[0]).toBeGreaterThan(0.99);
    expect(p.centre[0]).toBeGreaterThan(-0.1);
  });

  it('turns with the hand, keeping its angle to it: a twist of the wrist turns the map by just as much, smoothly', () => {
    const a = held('right', origin, relaxed);
    // The wrist turned round the forearm in steps up to 180°: the face turns by the same angle, no flip or jump.
    let last = a;
    for (let deg = 5; deg <= 180; deg += 5) {
      const q = mul(about(turn(relaxed, HAND_POINTING), deg), relaxed);
      const b = held('right', origin, q);
      frameOk(b);
      // Between steps, the face never turns by more than the step.
      expect(Math.acos(Math.min(1, dot(last.out, b.out))) * (180 / Math.PI)).toBeLessThan(5.01);
      // And the case keeps its place relative to the hand: the same distance from the grip's origin.
      expect(len([b.centre[0] - origin[0], b.centre[1] - origin[1], b.centre[2] - origin[2]])).toBeCloseTo(
        len([a.centre[0] - origin[0], a.centre[1] - origin[1], a.centre[2] - origin[2]]),
        9,
      );
      last = b;
    }
    // The hand rolled 90° about the line from the map to the eyes, the map turns 90° on its face (to set it to the ground).
    const roll = held('right', origin, mul(about(a.out, 90), relaxed));
    expect(dot(roll.right, a.up)).toBeCloseTo(1, 6);
  });

  it('writes in place, so holding it every frame allocates nothing', () => {
    const out = createHeldPose();
    const { centre, right, up } = out;
    expect(heldPose(hold, 'left', [0, 0, 0], [1, 0, 0], [0, 1, 0], [0, 0, 1], out)).toBe(out);
    expect(out.centre).toBe(centre);
    expect(out.right).toBe(right);
    expect(out.up).toBe(up);
  });
});
