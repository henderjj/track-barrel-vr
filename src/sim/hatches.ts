/**
 * Opening and shutting the hatches from inside (docs/hatches.md): a lever
 * hangs from each hatch's rim beside the crewman's head, its handle about
 * level with the eyes, a hand's span out to the side. Push it up and forward
 * and the lid swings open; pull it down and back and the lid swings shut.
 * A real hatch was pushed open and pulled shut by a handle on the lid's
 * underside, out of reach overhead once open; the lever is the game's way
 * of keeping both within a seated reach (John, 2026-12-01: "practicality
 * over realism").
 *
 * Engine-free, so it is unit tested (test/hatches.test.ts). Hull space for
 * the driver's, turret space for the gunner's (src/sim/cabin.ts).
 */

import { DRIVER_HATCH, DRIVER_HATCH_ROUND, HULL, SEATS, TURRET } from './cabin.js';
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

/** The lever's angle with the hatch shut: hanging nearly straight down, its handle 15° forward, rad. */
export const HATCH_SHUT = 15 * DEG;
/** Pushed up and forward to this, the hatch stands open, rad. */
export const HATCH_OPEN = 60 * DEG;
/** Past this, half way, the lever asks for the other state, and ticks in the hand, rad. */
export const HATCH_MIDDLE = (HATCH_SHUT + HATCH_OPEN) / 2;

/**
 * The hatch lever: 26 cm from its pivot to the handle's end, an 8 cm rubber
 * handle, between the shut and open notches. Lever space as the kit's
 * (src/sim/mechanism.ts): its frame hangs upside down, so angle 0 points
 * straight down and a positive angle swings the handle forwards and up.
 * No spring: HatchSystem settles it into the notch of the hatch as it
 * stands, so it shows the hatch's state, whoever moved it.
 */
export const HATCH_LEVER: LeverSpec = {
  length: 0.26,
  gripLength: 0.08,
  min: HATCH_SHUT,
  max: HATCH_OPEN,
  rest: HATCH_SHUT,
  spring: 0,
  detents: [HATCH_MIDDLE],
  deadband: 0,
  notches: [HATCH_SHUT, HATCH_OPEN],
};

/** How fast a lever let go settles into its notch: the rate of its exponential approach, 1/s. */
export const LEVER_SETTLE = 10;

/** A lid takes this long to swing from shut to open or back, s. */
export const LID_SWING_TIME = 0.8;

/**
 * Where each hatch's lever hangs, in its hatch's frame: its pivot, and the
 * height of what its hanger is fixed to above it (the roof's underside for
 * the driver's, the collar round the hatch for the gunner's), m.
 *
 * - The driver's hangs from the hull roof 6 cm left of the hatch's rim, so
 *   the handle is 36 cm left of the eyes, from 4 cm under them (shut) to
 *   6 cm over (open), from 9 cm behind them to 4 cm ahead.
 * - The gunner's hangs from the collar at the hatch's left, over the gun,
 *   on a 14 cm hanger (their roof is 35 cm over the eyes, the driver's 20),
 *   so the handle is 32 cm left of the eyes, from 1 cm under them to 9 cm
 *   over, from 8 cm behind them to 5 cm ahead. Not on their right: the map
 *   case hangs there on the wall beside the eyes (docs/map-case.md), and the
 *   lever would stand between them.
 */
export const HATCH_LEVERS: Readonly<Record<HatchId, { frame: 'hull' | 'turret'; pivot: Readonly<Vec3>; hangFrom: number }>> = {
  driver: {
    frame: 'hull',
    pivot: [DRIVER_HATCH[0] - 0.06, HULL.roof - 0.03, SEATS.driver.eye[2] + 0.15],
    hangFrom: HULL.roof + 0.002,
  },
  gunner: {
    frame: 'turret',
    pivot: [GUNNER_HATCH_ROUND.x - 0.32, TURRET.roof - 0.15, GUNNER_HATCH_ROUND.z + 0.04],
    hangFrom: TURRET.roof - 0.012,
  },
};

/** The middle of a hatch lever's handle at `angle`, in its hatch's frame, into `out`. */
export function leverHandle(hatch: HatchId, angle: number, out: Vec3): Vec3 {
  const { pivot } = HATCH_LEVERS[hatch];
  const r = HATCH_LEVER.length - HATCH_LEVER.gripLength / 2;
  out[0] = pivot[0];
  out[1] = pivot[1] - r * Math.cos(angle);
  out[2] = pivot[2] - r * Math.sin(angle);
  return out;
}

/** Whether a lever at `angle` asks for its hatch open. */
export function leverWantsOpen(angle: number): boolean {
  return angle > HATCH_MIDDLE;
}

/** The notch a lever settles into for a hatch open or shut, rad. */
export function leverNotch(open: boolean): number {
  return open ? HATCH_OPEN : HATCH_SHUT;
}

/** A lever let go, `dt` s on towards `target`: an exponential approach, landing on it once within 0.1°. */
export function settleLever(angle: number, target: number, dt: number): number {
  const next = target + (angle - target) * Math.exp(-LEVER_SETTLE * dt);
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
