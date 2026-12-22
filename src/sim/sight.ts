/**
 * The magnified gunsight (spike S1, docs/spikes/s1-sight-render.md):
 * engine-free numbers and maths shared by the model, the render system, the
 * reticle and the tests.
 *
 * Sight space: the middle of the eyepiece lens at the origin, the lens
 * facing +Z (towards the eye), the sight looking along -Z, +X right, +Y up.
 *
 * The view through the sight is a second camera on the sight rendered into
 * a square texture covering the true field. The lens shows it as an image at
 * infinity, like a real eyepiece: each eye's ray through the lens is turned
 * back into a true angle (its angle off the axis divided by the
 * magnification) and looks the texture up there. So the magnification is
 * right wherever the eye is, both eyes see the same distant scene without
 * having to cross at the lens, and backing away from the eyepiece narrows
 * the field rather than shrinking the picture.
 */

import { SIGHT_EYEPIECE, TURRET } from './cabin.js';

/** How much bigger things look through the sight. */
export const MAGNIFICATION = 3;
/** Half the true field of view, radians: the sight camera sees ±6°, so the eye sees about ±18°. */
export const TRUE_HALF_FIELD = (6 * Math.PI) / 180;
/** The lens's radius, m: the glass the picture is drawn on, inside the rubber eyecup. */
export const LENS_RADIUS = 0.024;

/** An eye this close to the lens, and behind it, opens the sight whichever way it looks, m (the plan's "about 8 cm"). */
export const OPEN_DISTANCE = 0.09;
/** Once open, the sight stays open until the eye is this far away, so it doesn't flicker on the edge, m. */
export const CLOSE_DISTANCE = 0.12;
/**
 * An eye looking into the lens (within LOOK_OPEN_ANGLE of the line to its
 * middle) opens it from this far, m: 4 cm sooner than OPEN_DISTANCE, so the
 * picture is there as the head comes up to the eyepiece rather than only once
 * it is pressed to it (John, 2026-12-21). Only when looking at it, so leaning
 * in to the driver's slit under its periscope, or into the gunsight under the
 * gunner's, doesn't open the one overhead. A seated gunner's eyes are 19 cm
 * from the sight, so it still takes a lean.
 */
export const LOOK_OPEN_DISTANCE = 0.13;
/** Once open, an eye still looking at it keeps it open out to this far, m. */
export const LOOK_CLOSE_DISTANCE = 0.16;
/** How far the eye's line of sight may be off the line to the lens's middle and open it from LOOK_OPEN_DISTANCE, radians. */
export const LOOK_OPEN_ANGLE = (25 * Math.PI) / 180;
/** Once open, how far it may be off and keep it open from beyond CLOSE_DISTANCE, radians. */
export const LOOK_CLOSE_ANGLE = (35 * Math.PI) / 180;
const LOOK_OPEN_COS = Math.cos(LOOK_OPEN_ANGLE);
const LOOK_CLOSE_COS = Math.cos(LOOK_CLOSE_ANGLE);
/** Half the distance between the eyes, m: each eye sits this far either side of the head pose. */
export const HALF_IPD = 0.032;
/**
 * The lens is never drawn closer to an eye than this, m. The headset's near
 * plane (`render.near`, 5 cm) clips anything closer, so an eye pressed to the
 * eyepiece used to look straight past the lens and see nothing. The picture
 * is at infinity, so moving the lens deeper into the eyepiece changes only
 * how much of the field the eye can see, and at 7 cm it still sees all of it.
 */
export const LENS_MIN_GAP = 0.07;
/** An eye may go this far past the eyecup into the eyepiece, m, and still see through it. */
export const INTO_EYEPIECE = 0.03;

/**
 * Texture sizes the Practice button steps through, texels square. 1024 is
 * the default since John found 512 blurry (2026-12-21): the eye sees the
 * ±18° field across 1024 texels, about 28 a degree, a little finer than the
 * Quest 3's display (about 25 a degree), where 512 gave only 14. It costs
 * about as much to draw as the periscope's 1536 × 592. 1536 is there to try
 * on the headset.
 */
export const SIGHT_SIZES = [512, 1024, 1536] as const;
export type SightSize = (typeof SIGHT_SIZES)[number];
/** The texture size the sight starts at. */
export const SIGHT_SIZE: SightSize = 1024;

/** When the sight camera renders: only with an eye at the eyepiece, every frame (to measure the cost from anywhere), or never. */
export const DRAW_MODES = ['auto', 'always', 'off'] as const;
export type DrawMode = (typeof DRAW_MODES)[number];

/** Which eyes see the picture; the others see dark glass, as when one eye is shut at a real sight. */
export const SIGHT_EYES = ['both', 'left', 'right'] as const;
export type SightEye = (typeof SIGHT_EYES)[number];

/** Bit per eye, for the lens shader: 1 left, 2 right. */
export function eyeMask(eye: SightEye): number {
  return eye === 'left' ? 1 : eye === 'right' ? 2 : 3;
}

/** Muzzle speed the range marks are drawn for, m/s (armour-piercing, plan §4.6). */
export const MUZZLE_SPEED = 600;
export const GRAVITY = 9.81;
/** Range marks every 100 m out to this far, labelled every 200 m. */
export const MAX_MARKED_RANGE = 1000;

/**
 * Where the spike's sight hangs, in hull space (src/sim/cabin.ts): its lens
 * is the gunner's eyepiece, with the turret facing forward, 28 cm ahead of
 * a seated gunner's eyes, a short lean away. `x`, `z` and `lensHeight` place
 * the lens; it hangs on a bracket from the turret roof at `roof`. It moves
 * onto the turret, to turn with it, when the gunsight is built (F1.9).
 */
export const SIGHT_STAND = {
  x: SIGHT_EYEPIECE[0],
  z: TURRET.z + SIGHT_EYEPIECE[2],
  lensHeight: SIGHT_EYEPIECE[1],
  roof: TURRET.roof,
} as const;

/**
 * The targets the sight looks at are the test range's (F1.7,
 * src/sim/range.ts): they stand in the world on the range's ground rather
 * than in hull space, so they stay put as the tank drives. The sight is
 * laid on them with `layOnMark` below.
 */

/**
 * How far above the line to the target the gun must point to hit it at
 * `range` m, radians: the flat-fire superelevation with no drag. It is also
 * how far below the reticle's middle that range's mark is drawn: lay the
 * mark on the target and the gun points high by just this much.
 */
export function superelevation(range: number, speed = MUZZLE_SPEED): number {
  return 0.5 * Math.asin(Math.min(1, (GRAVITY * range) / (speed * speed)));
}

export interface RangeMark {
  range: number;
  /** Below the reticle's middle, in field units (1 is the edge of the field). */
  drop: number;
  /** Labelled (every 200 m) and drawn longer. */
  major: boolean;
}

/** The reticle's range marks, nearest first. */
export function rangeMarks(halfField = TRUE_HALF_FIELD, speed = MUZZLE_SPEED): RangeMark[] {
  const marks: RangeMark[] = [];
  for (let range = 100; range <= MAX_MARKED_RANGE; range += 100) {
    marks.push({ range, drop: Math.tan(superelevation(range, speed)) / Math.tan(halfField), major: range % 200 === 0 });
  }
  return marks;
}

/**
 * Where a ray from the eye through the lens lands in the sight's picture,
 * in field units (x right, y up; the field is the unit circle). `dx, dy, dz`
 * is the ray's direction in sight space (dz < 0 looks into the sight). The
 * lens shader does the same sums; `out` gets [x, y].
 */
export function fieldPoint(
  dx: number,
  dy: number,
  dz: number,
  out: [number, number],
  magnification = MAGNIFICATION,
  halfField = TRUE_HALF_FIELD,
): [number, number] {
  const length = Math.hypot(dx, dy, dz);
  const apparent = Math.acos(Math.max(-1, Math.min(1, -dz / length)));
  const across = Math.hypot(dx, dy);
  const radius = Math.tan(Math.min(apparent / magnification, Math.PI / 2 - 1e-6)) / Math.tan(halfField);
  out[0] = across > 1e-9 ? (dx / across) * radius : 0;
  out[1] = across > 1e-9 ? (dy / across) * radius : 0;
  return out;
}

/** The eye's half-angle of view through the sight at the field's edge, radians (about 18°). */
export function apparentHalfField(magnification = MAGNIFICATION, halfField = TRUE_HALF_FIELD): number {
  return halfField * magnification;
}

/**
 * Whether the sight is open for an eye `distance` m from the lens, `behind`
 * m behind its face (positive on the eye's side), given whether it was open
 * last frame. `aim` is the cosine of the angle between the way the eye looks
 * and the line from it to the lens's middle (1 looking straight at it). It
 * opens within OPEN_DISTANCE whichever way the eye looks, or within
 * LOOK_OPEN_DISTANCE looking at it (LOOK_OPEN_ANGLE); it closes beyond
 * CLOSE_DISTANCE, or beyond LOOK_CLOSE_DISTANCE while still looking at it
 * (LOOK_CLOSE_ANGLE). An eye in front of the lens is shut out, unless it is
 * only just inside the eyepiece (INTO_EYEPIECE).
 */
export function sightOpen(wasOpen: boolean, distance: number, behind: number, aim = -1): boolean {
  if (behind <= -INTO_EYEPIECE) {
    return false;
  }
  if (distance < (wasOpen ? CLOSE_DISTANCE : OPEN_DISTANCE)) {
    return true;
  }
  return wasOpen ? distance < LOOK_CLOSE_DISTANCE && aim > LOOK_CLOSE_COS : distance < LOOK_OPEN_DISTANCE && aim > LOOK_OPEN_COS;
}
/**
 * How far to move the lens back into the eyepiece, m, for the nearest eye
 * `behind` m behind the lens's resting place: enough to keep it LENS_MIN_GAP
 * from that eye, and nothing while the eye is further away.
 */
export function lensSetback(behind: number): number {
  return Math.min(LENS_MIN_GAP + INTO_EYEPIECE, Math.max(0, LENS_MIN_GAP - behind));
}

/**
 * Yaw and pitch (radians, Y then X, as three.js's 'YXZ' order) that point
 * the sight from `from` so that a target at `to` sits on the range mark for
 * `range` m: the sight looks above the target by the superelevation. With
 * `range` 0 it looks straight at it. `out` gets [yaw, pitch].
 */
export function layOnMark(
  from: readonly [number, number, number],
  to: readonly [number, number, number],
  range: number,
  out: [number, number],
): [number, number] {
  const dx = to[0] - from[0];
  const dy = to[1] - from[1];
  const dz = to[2] - from[2];
  out[0] = Math.atan2(-dx, -dz);
  out[1] = Math.atan2(dy, Math.hypot(dx, dz)) + (range > 0 ? superelevation(range) : 0);
  return out;
}
