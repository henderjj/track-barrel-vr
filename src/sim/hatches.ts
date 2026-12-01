/**
 * Opening and shutting the hatches from inside (docs/hatches.md): a small
 * latch on the roof just outside each hatch's rim, a short handle with a
 * round knob that turns flat under the roof. Turn it a quarter turn out,
 * away from the hatch, and the lid swings open; turn it back along the rim
 * and the lid swings shut. A real hatch was pushed open and pulled shut by
 * a handle on the lid's underside, out of reach overhead once open; the
 * latch works the lid through a mechanism instead, so it stays in a seated
 * reach both ways (John, 2026-12-01: a small handle moving parallel to the
 * roof, "like moving a latch with a mechanism that then opens the hatch").
 *
 * Engine-free, so it is unit tested (test/hatches.test.ts). Hull space for
 * the driver's, turret space for the gunner's (src/sim/cabin.ts).
 */

import { DRIVER_HATCH_ROUND, HULL, SEATS, TURRET } from './cabin.js';
import { LID_ASIDE } from './convoy-seat.js';
import type { OpenHatches } from './interior.js';
import type { LeverSpec, Vec3 } from './mechanism.js';

const DEG = Math.PI / 180;

export type HatchId = 'driver' | 'gunner';
export const HATCH_IDS: readonly HatchId[] = ['driver', 'gunner'];

/** Which hatches stand open (or are wanted open). */
export interface HatchState {
  driver: boolean;
  gunner: boolean;
}

/**
 * The gunner's round hatch in the turret roof, turret space, over their
 * seat: its middle's x and z and its radius, m (src/sim/interior.ts's
 * GUNNER_HATCH_MIDDLE lights it).
 */
export const GUNNER_HATCH_ROUND = { x: SEATS.gunner.eye[0], z: SEATS.gunner.eye[2] + 0.1, radius: 0.27 } as const;

/**
 * The hatch latch: a short steel handle on a boss just outside each hatch's
 * rim at its front left, turning flat under the roof, with a round knob
 * hanging from its end. Shut, the handle lies along the rim pointing back;
 * a quarter turn out, away from the hatch, opens it. Its angle, rad: 0 shut,
 * a quarter turn open.
 */
export const HATCH_SHUT = 0;
/** Turned out to this, the hatch stands open, rad. */
export const HATCH_OPEN = 90 * DEG;
/** Past this, half way, the latch asks for the other state, and ticks in the hand, rad. */
export const HATCH_MIDDLE = (HATCH_SHUT + HATCH_OPEN) / 2;

/** The latch's parts, m (src/scene-assets/hatch.scene-asset.ts draws them). */
export const LATCH = {
  /** Where its boss stands round the hatch: this far outside the rim, at this angle round the hatch's middle (0 right, 90° ahead), rad. */
  out: 0.05,
  at: 135 * DEG,
  /** The handle: the boss's axis to the knob's middle. */
  arm: 0.14,
  /** The arm's middle under the roof. */
  armDrop: 0.026,
  armThick: 0.012,
  armWidth: 0.026,
  /** The stem from the arm's underside down to the knob. */
  stem: 0.026,
  /** The knob: its radius across, and its height as a share of its width (a little flatter than a ball, John asked). */
  knob: 0.021,
  knobFlat: 0.75,
  /** A hand takes the knob from this far off, m: more than the cabin's other handles (the kit's 10 cm), as it is overhead. */
  reach: 0.15,
} as const;

/** The knob's middle under the roof, m. */
export const KNOB_DROP = LATCH.armDrop + LATCH.armThick / 2 + LATCH.stem + LATCH.knob * LATCH.knobFlat;

/**
 * The latch as a kit lever (src/sim/mechanism.ts): its length is the arm,
 * its handle the knob's width at the end. HatchSystem stands the lever's
 * frame on its side, its axis upright through the boss at the knob's height,
 * so it turns flat under the roof. No spring: HatchSystem settles it into
 * the notch of the hatch as it stands, so it shows the hatch's state,
 * whoever moved it.
 */
export const HATCH_LATCH: LeverSpec = {
  length: LATCH.arm + LATCH.knob,
  gripLength: 2 * LATCH.knob,
  min: HATCH_SHUT,
  max: HATCH_OPEN,
  rest: HATCH_SHUT,
  spring: 0,
  detents: [HATCH_MIDDLE],
  deadband: 0,
  notches: [HATCH_SHUT, HATCH_OPEN],
};

/** How fast a latch let go settles into its notch: the rate of its exponential approach, 1/s. */
export const LATCH_SETTLE = 10;

/** A lid takes this long to swing from shut to open or back, s. */
export const LID_SWING_TIME = 0.8;

/** Each hatch as its latch needs it: the frame it is drawn in, the hole's middle and radius, the roof's underside there, m. */
export const HATCH_LATCHES: Readonly<Record<HatchId, { frame: 'hull' | 'turret'; x: number; z: number; radius: number; roof: number }>> = {
  driver: { frame: 'hull', x: DRIVER_HATCH_ROUND.x, z: DRIVER_HATCH_ROUND.z, radius: DRIVER_HATCH_ROUND.radius, roof: HULL.roof },
  gunner: { frame: 'turret', x: GUNNER_HATCH_ROUND.x, z: GUNNER_HATCH_ROUND.z, radius: GUNNER_HATCH_ROUND.radius, roof: TURRET.roof },
};

/** Where a latch's boss is fixed to the roof: on its axis, at the roof's underside, in its hatch's frame, into `out`. */
export function latchPivot(hatch: HatchId, out: Vec3): Vec3 {
  const h = HATCH_LATCHES[hatch];
  const r = h.radius + LATCH.out;
  out[0] = h.x + Math.cos(LATCH.at) * r;
  out[1] = h.roof;
  out[2] = h.z - Math.sin(LATCH.at) * r;
  return out;
}

/**
 * The latch's two ways, flat (x, z): shut, along the rim pointing back
 * (the rim's tangent there, turning round the hatch away from the front);
 * open, straight out from the hatch's middle. A quarter turn apart.
 */
export const LATCH_SHUT_WAY = [-Math.sin(LATCH.at), -Math.cos(LATCH.at)] as const;
export const LATCH_OPEN_WAY = [Math.cos(LATCH.at), -Math.sin(LATCH.at)] as const;

/**
 * The kit lever's frame stood on its side for the latch, as hatch space
 * directions: its turning axis (lever space X) upright, angle 0 (+Y) along
 * the rim pointing back, a positive angle (towards lever space -Z) turning
 * out from the hatch. HatchSystem builds the frame's rotation from these.
 */
export const LATCH_AXES = {
  x: [0, 1, 0],
  y: [LATCH_SHUT_WAY[0], 0, LATCH_SHUT_WAY[1]],
  z: [-LATCH_OPEN_WAY[0], 0, -LATCH_OPEN_WAY[1]],
} as const;

/** The knob's middle with the latch at `angle`, in its hatch's frame, into `out`. */
export function latchKnob(hatch: HatchId, angle: number, out: Vec3): Vec3 {
  latchPivot(hatch, out);
  const c = Math.cos(angle) * LATCH.arm;
  const s = Math.sin(angle) * LATCH.arm;
  out[0] += c * LATCH_SHUT_WAY[0] + s * LATCH_OPEN_WAY[0];
  out[1] -= KNOB_DROP;
  out[2] += c * LATCH_SHUT_WAY[1] + s * LATCH_OPEN_WAY[1];
  return out;
}

/** Whether a latch at `angle` asks for its hatch open. */
export function latchWantsOpen(angle: number): boolean {
  return angle > HATCH_MIDDLE;
}

/** The notch a latch settles into for a hatch open or shut, rad. */
export function latchNotch(open: boolean): number {
  return open ? HATCH_OPEN : HATCH_SHUT;
}

/** A latch let go, `dt` s on towards `target`: an exponential approach, landing on it once within 0.1°. */
export function settleLatch(angle: number, target: number, dt: number): number {
  const next = target + (angle - target) * Math.exp(-LATCH_SETTLE * dt);
  return Math.abs(next - target) < 0.1 * DEG ? target : next;
}

/** A lid's openness (0 shut, 1 open), `dt` s on towards open or shut at a steady rate. */
export function swingLid(openness: number, open: boolean, dt: number): number {
  const step = dt / LID_SWING_TIME;
  return open ? Math.min(1, openness + step) : Math.max(0, openness - step);
}

/** A lid's openness eased in and out, as it is drawn. */
export function easedOpenness(openness: number): number {
  const t = Math.min(1, Math.max(0, openness));
  return t * t * (3 - 2 * t);
}

/**
 * The driver's lid lifts a little and swings aside about a post at its
 * front left (src/sim/convoy-seat.ts's LID_ASIDE): it is drawn about the
 * post, as it lies open, and turned about the post's upright by this angle
 * times (1 − openness) to lie over the hole. It swings round behind the
 * post, the short way, rad (three.js's rotation about +Y).
 */
export const DRIVER_LID_SWING = (() => {
  const { post } = LID_ASIDE;
  const aside = [(LID_ASIDE.x0 + LID_ASIDE.x1) / 2, (LID_ASIDE.z0 + LID_ASIDE.z1) / 2];
  // A turn about +Y by θ takes (x, z) to (x cos θ + z sin θ, −x sin θ + z cos θ): x − iz times e^{iθ}.
  const from = Math.atan2(-(aside[1] - post.z), aside[0] - post.x);
  const to = Math.atan2(-(DRIVER_HATCH_ROUND.z - post.z), DRIVER_HATCH_ROUND.x - post.x);
  let swing = to - from;
  while (swing > Math.PI) swing -= 2 * Math.PI;
  while (swing < -Math.PI) swing += 2 * Math.PI;
  return swing;
})();

/** The driver's lid's turn about its post for an openness (0 shut, 1 open), rad. */
export function driverLidTurn(openness: number): number {
  return (1 - easedOpenness(openness)) * DRIVER_LID_SWING;
}

/**
 * The gunner's lid hinges on the hatch's rear rim: the hinge's line (along
 * X) runs `back` behind the hole's middle, `up` over the roof's top, m.
 * Shut, the lid lies flat over the hole; open, it stands upright behind it,
 * turned `open` about the hinge (rad).
 */
export const GUNNER_LID_HINGE = { back: GUNNER_HATCH_ROUND.radius + 0.03, up: 0, open: 90 * DEG } as const;

/** The gunner's lid's turn about its hinge for an openness (0 shut, 1 open), rad (three.js's rotation about +X). */
export function gunnerLidTurn(openness: number): number {
  return easedOpenness(openness) * GUNNER_LID_HINGE.open;
}

/** Which hatches the menu's choice opens. */
export function hatchesFrom(choice: OpenHatches, out: HatchState): HatchState {
  out.driver = choice === 'both' || choice === 'driver';
  out.gunner = choice === 'both' || choice === 'gunner';
  return out;
}

/** The menu's choice for the hatches as they stand. */
export function choiceFor(state: Readonly<HatchState>): OpenHatches {
  if (state.driver && state.gunner) return 'both';
  if (state.driver) return 'driver';
  if (state.gunner) return 'gunner';
  return 'none';
}

/** The hatches the host's `hatches` event gives, or null if it isn't one. */
export function readHatches(e: Record<string, unknown>): HatchState | null {
  return typeof e.driver === 'boolean' && typeof e.gunner === 'boolean' ? { driver: e.driver, gunner: e.gunner } : null;
}

/** A guest's `hatch-ask` event: which hatch and open or shut, or null if it isn't one. */
export function readHatchAsk(e: Record<string, unknown>): { hatch: HatchId; open: boolean } | null {
  return (e.hatch === 'driver' || e.hatch === 'gunner') && typeof e.open === 'boolean' ? { hatch: e.hatch, open: e.open } : null;
}

/**
 * Whether the host lets `hatch` be set to `open`: the driver's hatch stays
 * open while their seat is raised in the convoy position, their head out
 * through it (docs/convoy-seat.md: "Lower seat ... Close hatch").
 */
export function mayShut(hatch: HatchId, open: boolean, convoyUp: boolean): boolean {
  return open || hatch !== 'driver' || !convoyUp;
}
