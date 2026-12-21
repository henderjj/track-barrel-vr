/**
 * Ballistics (F1.10, docs/loading-firing.md): where a shell goes once the
 * gun fires, and what it hits. Engine-free and deterministic, so the host
 * decides hits (plan §4.6) and both pages draw the same flight from the
 * shot alone.
 *
 * World space as in src/sim/terrain.ts and src/sim/range.ts: +X east, -Z
 * the tank's starting heading, heights the ground's (groundHeight). The
 * ground repeats every TILE, and so do the targets drawn on it, so every
 * test against them is made with the offset wrapped to the nearest copy.
 *
 * Shells fall under gravity with no drag (plan §4.6). Phase 1 had one,
 * armour piercing, at MUZZLE_SPEED; F3.1 (src/sim/ammo.ts) adds HE and
 * smoke, slower, so the flight's sums take the round's speed (MUZZLE_SPEED,
 * the AP's, when left out).
 */

import { AMMO, type AmmoKind } from './ammo.js';
import { boardsVersion, COURSE_BOARD, COURSE_TARGETS, courseBoardMiddle } from './course.js';
import {
  ENEMY_COUNT,
  enemyColumnFaces,
  enemyGunFaces,
  enemyHillFaces,
  enemyName,
  enemyTankFaces,
  FIRST_TANK,
  isTank,
} from './enemy-guns.js';
import { activeMap, onMapChange } from './maps/active-map.js';
import type { MapDef } from './maps/map-def.js';
import { RANGE_TARGETS, targetFace } from './range.js';
import type { TankDrive } from './tank-drive.js';
import { groundHeight, wrapTile } from './terrain.js';

export type Vec3 = [number, number, number];

/** The armour-piercing shell's speed leaving the muzzle, m/s (plan §4.6). */
export const MUZZLE_SPEED = 600;
export const GRAVITY = 9.81;
/** Longest a shell is followed, s: past this it has gone beyond anything there is to hit (2.4 km). */
export const MAX_FLIGHT = 4;
/** The step the flight is marched in, s: 2.5 m of flight, well under the targets' 10 cm thickness's worth of plane crossings. */
export const FLIGHT_STEP = 1 / 240;

/** Where the shell is `t` seconds after leaving `origin` along unit `dir`, into `out`. */
export function shellAt(origin: Readonly<Vec3>, dir: Readonly<Vec3>, t: number, out: Vec3, speed = MUZZLE_SPEED): Vec3 {
  const v = speed * t;
  out[0] = origin[0] + dir[0] * v;
  out[1] = origin[1] + dir[1] * v - 0.5 * GRAVITY * t * t;
  out[2] = origin[2] + dir[2] * v;
  return out;
}

/** The shell's velocity `t` seconds after leaving the muzzle, into `out`, m/s. */
export function shellVelocity(dir: Readonly<Vec3>, t: number, out: Vec3, speed = MUZZLE_SPEED): Vec3 {
  out[0] = dir[0] * speed;
  out[1] = dir[1] * speed - GRAVITY * t;
  out[2] = dir[2] * speed;
  return out;
}

/**
 * How far below the bore's line a shell is at `range` m (horizontal), m:
 * what the sight's range marks allow for (F1.9). For a flat shot.
 */
export function dropAt(range: number, speed = MUZZLE_SPEED): number {
  const t = range / speed;
  return 0.5 * GRAVITY * t * t;
}

/**
 * The gun's scatter (docs/biathlon-race.md, "Scatter"): no two rounds
 * leave a real gun along quite the same line, from the round, the barrel's
 * heat and its whip. Each shot's direction is turned off the bore's by a
 * random amount, normal in each direction across it with this standard
 * deviation, rad (0.1 mil: 5 cm at 500 m). It was 0.3 mil (15 cm at
 * 500 m) until John's note of 17 November 2026 asked for less: now a shell
 * laid on a biathlon board's disc hits it, and judging the range is what
 * decides a hit. The firing page draws it, so both pages fly the same
 * shell; `scatter=0` turns it off for the tests.
 */
export const SCATTER = 0.0001;

/**
 * `dir` (a unit vector) turned off its line by scatter: `u1`, `u2` are
 * uniform randoms in (0, 1] and [0, 1) (Box-Muller), `sigma` the spread
 * (rad); into `out` (which may be `dir`), still unit length.
 */
export function scatterDir(dir: Readonly<Vec3>, u1: number, u2: number, sigma: number, out: Vec3): Vec3 {
  const r = sigma * Math.sqrt(-2 * Math.log(Math.max(1e-12, u1)));
  const a = r * Math.cos(2 * Math.PI * u2);
  const b = r * Math.sin(2 * Math.PI * u2);
  const [x, y, z] = dir;
  // Two directions square to dir: across (horizontal) and up.
  let ax = -z;
  let az = x;
  const al = Math.hypot(ax, az) || 1;
  ax /= al;
  az /= al;
  const ux = -az * y;
  const uy = az * x - ax * z;
  const uz = ax * y;
  const ox = x + a * ax + b * ux;
  const oy = y + b * uy;
  const oz = z + a * az + b * uz;
  const l = Math.hypot(ox, oy, oz);
  out[0] = ox / l;
  out[1] = oy / l;
  out[2] = oz / l;
  return out;
}

/** A target face to hit: the middle of the face in world space (y the world height), its half sizes, and which way it faces (rad about +Y). */
export interface HitFace {
  x: number;
  y: number;
  z: number;
  halfWidth: number;
  halfHeight: number;
  yaw: number;
  /** Not there to hit (F3.2: an enemy gun while the battery is off): shells pass it by. */
  off?: boolean;
  /** A disc rather than a rectangle (a biathlon board's black disc): `halfWidth` is its radius. */
  round?: boolean;
}

/** What a shot hit: a target face (its index), the ground, or nothing within MAX_FLIGHT. */
export type HitKind = 'target' | 'ground' | 'none';

export interface ShotResult {
  kind: HitKind;
  /** The face's index when it hit a target, else -1. */
  target: number;
  /** Where it struck, world space (the last point followed, for 'none'). */
  point: Vec3;
  /** When, s after leaving the muzzle. */
  time: number;
}

export function createShotResult(): ShotResult {
  return { kind: 'none', target: -1, point: [0, 0, 0], time: 0 };
}

const a: Vec3 = [0, 0, 0];
const b: Vec3 = [0, 0, 0];

/**
 * Fly a shell from `origin` along unit `dir` and say what it hits first:
 * one of `faces` (crossing the face's plane within its rectangle), or the
 * ground (`ground(x, z)`, groundHeight by default). Marched in FLIGHT_STEP
 * steps, each a straight segment. Allocation free.
 */
export function flyShell(
  origin: Readonly<Vec3>,
  dir: Readonly<Vec3>,
  faces: readonly HitFace[],
  out: ShotResult,
  ground: (x: number, z: number) => number = groundHeight,
  speed = MUZZLE_SPEED,
): ShotResult {
  shellAt(origin, dir, 0, a, speed);
  const steps = Math.ceil(MAX_FLIGHT / FLIGHT_STEP);
  for (let k = 1; k <= steps; k++) {
    const t1 = k * FLIGHT_STEP;
    shellAt(origin, dir, t1, b, speed);
    let best = Infinity;
    let hit = -1;
    for (let i = 0; i < faces.length; i++) {
      if (faces[i].off) continue;
      const f = segmentThroughFace(a, b, faces[i]);
      if (f < best) {
        best = f;
        hit = i;
      }
    }
    // The ground: where the segment's end is below it, interpolated on the heights above it at each end.
    const ha = a[1] - ground(a[0], a[2]);
    const hb = b[1] - ground(b[0], b[2]);
    let groundAt = Infinity;
    if (hb <= 0) groundAt = ha <= 0 ? 0 : ha / (ha - hb);
    if (hit >= 0 && best <= groundAt) {
      return finish(out, 'target', hit, t1 - FLIGHT_STEP + best * FLIGHT_STEP, origin, dir, speed);
    }
    if (groundAt <= 1) {
      return finish(out, 'ground', -1, t1 - FLIGHT_STEP + groundAt * FLIGHT_STEP, origin, dir, speed);
    }
    a[0] = b[0];
    a[1] = b[1];
    a[2] = b[2];
  }
  return finish(out, 'none', -1, MAX_FLIGHT, origin, dir, speed);
}

function finish(
  out: ShotResult,
  kind: HitKind,
  target: number,
  time: number,
  origin: Readonly<Vec3>,
  dir: Readonly<Vec3>,
  speed: number,
): ShotResult {
  out.kind = kind;
  out.target = target;
  out.time = time;
  shellAt(origin, dir, time, out.point, speed);
  if (kind === 'ground') out.point[1] = groundHeight(out.point[0], out.point[2]);
  return out;
}

/**
 * Where along segment p→q (0 to 1) it passes through face `f`'s rectangle,
 * or Infinity. The face is a plane through its middle, square to
 * (sin yaw, 0, cos yaw); the nearest tile's copy of it counts.
 */
export function segmentThroughFace(p: Readonly<Vec3>, q: Readonly<Vec3>, f: HitFace): number {
  const nx = Math.sin(f.yaw);
  const nz = Math.cos(f.yaw);
  // Relative to the copy of the face nearest p.
  const px = wrapTile(p[0] - f.x);
  const pz = wrapTile(p[2] - f.z);
  const py = p[1] - f.y;
  const qx = px + (q[0] - p[0]);
  const qz = pz + (q[2] - p[2]);
  const qy = py + (q[1] - p[1]);
  const dp = px * nx + pz * nz;
  const dq = qx * nx + qz * nz;
  if ((dp > 0 && dq > 0) || (dp < 0 && dq < 0) || dp === dq) return Infinity;
  const s = dp / (dp - dq);
  const x = px + (qx - px) * s;
  const y = py + (qy - py) * s;
  const z = pz + (qz - pz) * s;
  // Across the face: its right is (cos yaw, 0, -sin yaw).
  const across = x * nz - z * nx;
  if (f.round) return across * across + y * y <= f.halfWidth * f.halfWidth ? s : Infinity;
  return Math.abs(across) <= f.halfWidth && Math.abs(y) <= f.halfHeight ? s : Infinity;
}

/**
 * A hull-space point in world space, for the tank at `tank`'s pose (the
 * hull at (x, y, z) turned by heading, pitch and roll, as DriveSystem draws
 * the ground round it: Euler order YXZ), into `out`.
 */
export function hullToWorld(
  tank: Readonly<Pick<TankDrive, 'x' | 'y' | 'z' | 'heading' | 'pitch' | 'roll'>>,
  p: Readonly<Vec3>,
  out: Vec3,
): Vec3 {
  hullDirToWorld(tank, p, out);
  out[0] += tank.x;
  out[1] += tank.y;
  out[2] += tank.z;
  return out;
}

/** A hull-space direction in world space (hullToWorld without the move), into `out` (which may be `d`). */
export function hullDirToWorld(tank: Readonly<Pick<TankDrive, 'heading' | 'pitch' | 'roll'>>, d: Readonly<Vec3>, out: Vec3): Vec3 {
  // R = Ry(heading) · Rx(pitch) · Rz(roll), applied right to left.
  let [x, y, z] = d;
  const cr = Math.cos(tank.roll);
  const sr = Math.sin(tank.roll);
  [x, y] = [x * cr - y * sr, x * sr + y * cr];
  const cp = Math.cos(tank.pitch);
  const sp = Math.sin(tank.pitch);
  [y, z] = [y * cp - z * sp, y * sp + z * cp];
  const ch = Math.cos(tank.heading);
  const sh = Math.sin(tank.heading);
  [x, z] = [x * ch + z * sh, -x * sh + z * ch];
  out[0] = x;
  out[1] = y;
  out[2] = z;
  return out;
}

/**
 * One line on where a shot went, for the gunner's board and the menu: a
 * hit names the target; a miss says how far short or over and left or
 * right of the target nearest its line (`faces[i]`, named by `names[i]`),
 * taking each target's copy in the tile the gun fired from (the targets
 * stand within the range, 600 m, of the start).
 * `origin` and `dir` are the shot's; `point` where it landed; `speed` the
 * round's.
 *
 * A biathlon board's disc (a round face) stands up off the ground, and a
 * shell through the white flies on to land 100 to 200 m behind it, so a
 * miss there is called where the shell passed the board, as a commander
 * calls it from the tracer: high or low, left or right, no numbers
 * (boardMiss; John's pick of 21 November 2026, docs/biathlon-race.md).
 */
export function describeShot(
  result: ShotResult,
  origin: Readonly<Vec3>,
  dir: Readonly<Vec3>,
  faces: readonly HitFace[],
  names: readonly string[],
  speed = MUZZLE_SPEED,
): string {
  if (result.kind === 'target') return `Hit: ${names[result.target]}`;
  if (faces.length === 0) return 'Miss: lost in the distance';
  const miss = missFrom(result, origin, dir, faces);
  if (faces[miss.nearest].round) {
    const call = boardMiss(result, origin, dir, faces[miss.nearest], speed);
    if (call) return `Miss ${names[miss.nearest]}: ${call}`;
  }
  if (result.kind === 'none') return 'Miss: lost in the distance';
  return `Miss ${names[miss.nearest]}${miss.parts ? `: ${miss.parts}` : ''}`;
}

/** Where a shell passed a biathlon board, from the gun's side (boardMiss). */
export interface BoardPass {
  /** Up from the disc's middle where the shell crossed the board's plane, m (where it would have, had it not struck the ground first). */
  up: number;
  /** Right of the disc's middle, as the gunner looks, m. */
  right: number;
  /** It struck the ground before the board. */
  short: boolean;
}

const passAt: Vec3 = [0, 0, 0];

/**
 * Where a shell from `origin` along `dir` at `speed` passes board face `f`
 * (the board's copy nearest the gun), into `out`; null if it never reaches
 * the board's plane (fired away from it, or along it).
 */
export function boardPass(
  result: Readonly<ShotResult>,
  origin: Readonly<Vec3>,
  dir: Readonly<Vec3>,
  f: Readonly<HitFace>,
  speed = MUZZLE_SPEED,
  out: BoardPass = { up: 0, right: 0, short: false },
): BoardPass | null {
  const nx = Math.sin(f.yaw);
  const nz = Math.cos(f.yaw);
  // The gun relative to the face, the gun put back into the middle tile as missFrom does (a lane is longer
  // than half a tile, so the face's nearest copy can be one behind the gun); across the ground the shell flies at a steady speed.
  const ox = wrapTile(origin[0]) - f.x;
  const oz = wrapTile(origin[2]) - f.z;
  const from = ox * nx + oz * nz;
  const closing = speed * (dir[0] * nx + dir[2] * nz);
  if (from === 0 || closing === 0 || from * closing > 0) return null;
  const t = -from / closing;
  shellAt(origin, dir, t, passAt, speed);
  const px = ox + passAt[0] - origin[0];
  const pz = oz + passAt[2] - origin[2];
  // Right as the gunner looks along the shot (+X is right looking along -Z).
  const flat = Math.hypot(dir[0], dir[2]) || 1;
  out.right = (px * -dir[2] + pz * dir[0]) / flat;
  out.up = passAt[1] - f.y;
  out.short = result.kind === 'ground' && result.time < t;
  return out;
}

const pass: BoardPass = { up: 0, right: 0, short: false };

/**
 * A miss on a biathlon board called as the commander sees it from the
 * tracer: "high", "low" or "short" (struck the ground before the board),
 * then "left" or "right"; "just" when it went through the white board on
 * that side, plain when it missed the board altogether that way. A way off
 * by less than half the disc's radius isn't said, unless nothing else is.
 * No numbers: how much to come down is the gunner's to judge. '' when the
 * shell never reached the board's plane.
 */
export function boardMiss(
  result: Readonly<ShotResult>,
  origin: Readonly<Vec3>,
  dir: Readonly<Vec3>,
  f: Readonly<HitFace>,
  speed = MUZZLE_SPEED,
): string {
  const p = boardPass(result, origin, dir, f, speed, pass);
  if (p == null) return '';
  return boardMissWords(p, f.halfWidth);
}

/** boardMiss's words for a pass `p` by a disc of `radius` on a COURSE_BOARD. */
export function boardMissWords(p: Readonly<BoardPass>, radius: number): string {
  return boardMissParts(p, radius).join(', ');
}

/** boardMissWords's parts, up or down first: ["just high", "left"]; the commander says each (src/sim/commander-voice.ts, missCue). */
export function boardMissParts(p: Readonly<BoardPass>, radius: number): string[] {
  const said = radius / 2;
  const upWord = (just: boolean) => `${just ? 'just ' : ''}${p.up > 0 ? 'high' : 'low'}`;
  const sideWord = (just: boolean) => `${just ? 'just ' : ''}${p.right > 0 ? 'right' : 'left'}`;
  const upJust = Math.abs(p.up) <= COURSE_BOARD.height / 2;
  const sideJust = Math.abs(p.right) <= COURSE_BOARD.width / 2;
  const parts: string[] = [];
  if (p.short) parts.push('short');
  else if (Math.abs(p.up) >= said) parts.push(upWord(upJust));
  if (Math.abs(p.right) >= said) parts.push(sideWord(sideJust));
  if (parts.length === 0) parts.push(Math.abs(p.up) >= Math.abs(p.right) ? upWord(true) : sideWord(true));
  return parts;
}

/**
 * A miss on a biathlon board, as boardMiss's parts, for the commander to
 * call (`["just high", "left"]`); null for a hit, or when the target nearest
 * the shot's line isn't a board, or the shell never reached its plane.
 */
export function boardMissCall(
  result: Readonly<ShotResult>,
  origin: Readonly<Vec3>,
  dir: Readonly<Vec3>,
  faces: readonly HitFace[],
  speed = MUZZLE_SPEED,
): string[] | null {
  if (result.kind === 'target' || faces.length === 0) return null;
  const f = faces[missFrom(result, origin, dir, faces).nearest];
  if (!f.round) return null;
  const p = boardPass(result, origin, dir, f, speed, pass);
  return p == null ? null : boardMissParts(p, f.halfWidth);
}

/** Where a shot landed against the target nearest its line: that target's index, and "20 m short, 3 m right" ('' when on it). */
export function missFrom(
  result: ShotResult,
  origin: Readonly<Vec3>,
  dir: Readonly<Vec3>,
  faces: readonly HitFace[],
): { nearest: number; parts: string } {
  // The target nearest the shot's line, seen from above.
  const hx = dir[0];
  const hz = dir[2];
  const flat = Math.hypot(hx, hz) || 1;
  const ux = hx / flat;
  const uz = hz / flat;
  let nearest = 0;
  let nearestAngle = Infinity;
  for (let i = 0; i < faces.length; i++) {
    if (faces[i].off) continue;
    const dx = faces[i].x - wrapTile(origin[0]);
    const dz = faces[i].z - wrapTile(origin[2]);
    const along = dx * ux + dz * uz;
    if (along <= 0) continue;
    const angle = Math.abs(Math.atan2(dx * uz - dz * ux, along));
    if (angle < nearestAngle) {
      nearestAngle = angle;
      nearest = i;
    }
  }
  const f = faces[nearest];
  const tx = f.x - wrapTile(origin[0]);
  const tz = f.z - wrapTile(origin[2]);
  const px = result.point[0] - origin[0];
  const pz = result.point[2] - origin[2];
  const range = tx * ux + tz * uz;
  const landed = px * ux + pz * uz;
  // Left of the line to the target is positive across (+X is right when looking along -Z).
  const toTarget = Math.hypot(tx, tz) || 1;
  const across = (px * tz - pz * tx) / toTarget;
  const long = landed - range;
  const parts: string[] = [];
  if (Math.abs(long) >= 1) parts.push(`${Math.round(Math.abs(long))} m ${long < 0 ? 'short' : 'over'}`);
  if (Math.abs(across) >= 0.5) parts.push(`${Math.round(Math.abs(across))} m ${across > 0 ? 'left' : 'right'}`);
  return { nearest, parts: parts.join(', ') };
}

/**
 * How far point `p` (world space) is from face `f`'s rectangle, m, taking
 * the face's nearest copy on the repeating ground: what an HE burst's
 * blast is measured by (F3.1).
 */
export function distanceToFace(p: Readonly<Vec3>, f: Readonly<HitFace>): number {
  const nx = Math.sin(f.yaw);
  const nz = Math.cos(f.yaw);
  const dx = wrapTile(p[0] - f.x);
  const dz = wrapTile(p[2] - f.z);
  const dy = p[1] - f.y;
  const out = dx * nx + dz * nz;
  const across = dx * nz - dz * nx;
  const ax = Math.max(0, Math.abs(across) - f.halfWidth);
  const ay = Math.max(0, Math.abs(dy) - f.halfHeight);
  return Math.hypot(out, ax, ay);
}

/** What the host makes of a shot (F3.1): the target it counts as hit (-1 for none), and, for an HE burst beside a soft one, how far off it burst (NaN for a direct hit or none). */
export interface ShotDecision {
  target: number;
  blast: number;
}

/**
 * The target a shot counts against, by its round: AP and HE count a
 * direct hit; HE also takes a soft target (`soft[i]`, an anti-tank gun's
 * board) within its blast of where it burst, the nearest; smoke counts
 * nothing (it lays its screen). Only AP counts on an armoured target
 * (`armoured[i]`, an enemy tank, F3.3). Into `out`.
 */
export function decideShot(
  ammo: AmmoKind,
  result: Readonly<ShotResult>,
  faces: readonly HitFace[],
  soft: readonly boolean[],
  out: ShotDecision = { target: -1, blast: Number.NaN },
  armoured?: readonly boolean[],
): ShotDecision {
  out.target = -1;
  out.blast = Number.NaN;
  const spec = AMMO[ammo];
  if (!spec.hits) return out;
  if (result.kind === 'target') {
    if (ammo === 'ap' || !armoured?.[result.target]) out.target = result.target;
    return out;
  }
  if (spec.blast <= 0 || result.kind !== 'ground') return out;
  let best = spec.blast;
  for (let i = 0; i < faces.length; i++) {
    if (!soft[i] || faces[i].off) continue;
    const d = distanceToFace(result.point, faces[i]);
    if (d <= best) {
      best = d;
      out.target = i;
      out.blast = d;
    }
  }
  return out;
}

/**
 * describeShot for a round (F3.1): AP as before; HE says "HE hit", or
 * "HE burst 3 m from the 250 m gun: hit" for its blast, or "HE miss ...";
 * smoke says where its screen went down: "Smoke on the 250 m gun", or
 * "Smoke 20 m short of the 250 m gun".
 */
export function describeRound(
  ammo: AmmoKind,
  result: ShotResult,
  decision: Readonly<ShotDecision>,
  origin: Readonly<Vec3>,
  dir: Readonly<Vec3>,
  faces: readonly HitFace[],
  names: readonly string[],
): string {
  if (ammo === 'ap') return describeShot(result, origin, dir, faces, names, AMMO.ap.speed);
  const name = AMMO[ammo].short;
  if (ammo === 'he') {
    if (decision.target >= 0 && Number.isFinite(decision.blast)) {
      return `${name} burst ${Math.max(1, Math.round(decision.blast))} m from ${names[decision.target]}: hit`;
    }
    // On an armoured target (F3.3): it bursts on the armour to no effect.
    if (result.kind === 'target' && decision.target < 0) return `${name} on ${names[result.target]}: no effect on its armour`;
    return `${name} ${describeShot(result, origin, dir, faces, names, AMMO.he.speed).replace(/^H/, 'h').replace(/^M/, 'm')}`;
  }
  if (result.kind === 'target') return `${name} on ${names[result.target]}`;
  if (result.kind === 'none' || faces.length === 0) return `${name} lost in the distance`;
  const miss = missFrom(result, origin, dir, faces);
  return miss.parts ? `${name} ${miss.parts} of ${names[miss.nearest]}` : `${name} on ${names[miss.nearest]}`;
}

/** The test range's targets as faces to hit (src/sim/range.ts), their heights put on the ground under them. */
export function rangeFaces(): HitFace[] {
  return RANGE_TARGETS.map((_, i) => {
    const f = targetFace(i);
    return { x: f.x, y: groundHeight(f.x, f.z) + f.y, z: f.z, halfWidth: f.halfWidth, halfHeight: f.halfHeight, yaw: f.yaw };
  });
}

/** The range's targets by name, as the board and the menu say them: "the 250 m gun". */
export let RANGE_TARGET_NAMES: readonly string[] = [];

/**
 * The biathlon course's six boards (F5.3a, src/sim/course.ts) as faces to
 * hit, where they stand now: each board's black disc, round (a shell
 * through the white misses).
 */
export function courseFaces(): HitFace[] {
  const faces: HitFace[] = COURSE_TARGETS.map(() => ({ x: 0, y: 0, z: 0, halfWidth: 0, halfHeight: 0, yaw: 0, round: true }));
  for (let j = 0; j < faces.length; j++) courseFace(j, faces[j]);
  return faces;
}

/** Board `j`'s face as it stands now, into `out`. */
function courseFace(j: number, out: HitFace): HitFace {
  const t = COURSE_TARGETS[j];
  out.x = t.x;
  out.y = groundHeight(t.x, t.z) + courseBoardMiddle();
  out.z = t.z;
  out.halfWidth = COURSE_BOARD.hitRadius;
  out.halfHeight = COURSE_BOARD.hitRadius;
  out.yaw = t.yaw;
  out.round = true;
  return out;
}

/**
 * Bring the boards' faces in `faces` (a targetFaces() list) to where the
 * boards stand now, if they moved since `seen` (boardsVersion()); returns
 * the version to remember. The firing lines' ranges change with each race.
 */
export function syncCourseFaces(faces: HitFace[], seen: number): number {
  const now = boardsVersion();
  if (now === seen || !hasCourse) return seen;
  for (let j = 0; j < COURSE_TARGETS.length; j++) courseFace(j, faces[COURSE_TARGET_FIRST + j]);
  return now;
}

/**
 * Everything a shell can hit on the active map (src/sim/maps/): its range
 * targets (as RANGE_TARGETS: the range run counts these), then the
 * course's six boards if it has the course (from COURSE_TARGET_FIRST, as
 * COURSE_TARGETS), then its enemies from ENEMY_TARGET_FIRST: the guns'
 * shields (as ENEMY_GUNS, F3.2), the patrolling tanks (F3.3, turned and
 * moved by EnemySystem as they drive), the ambush's column (F5.10: lead
 * tank, two lorries, rear tank) and the hill's attackers (F5.9), each
 * `off` until its group is started. On the training area: range 0 to 2,
 * boards 3 to 8, guns 9 to 11, tanks 12 and 13, column 14 to 17, hill
 * 18 to 21.
 * FiringSystem decides hits against these; its target numbers index this
 * list.
 */
export function targetFaces(): HitFace[] {
  return [
    ...rangeFaces(),
    ...(hasCourse ? courseFaces() : []),
    ...[...enemyGunFaces(), ...enemyTankFaces(), ...enemyColumnFaces(), ...enemyHillFaces(), ...aiTankFaces()].map((f) => ({
      ...f,
      off: true,
    })),
  ];
}

/**
 * The AI fight's enemies (F5.20, src/sim/tank-ai.ts): one face each for
 * team 1's AI_TANK_TARGETS tanks, then (F5.22) its AI_GUN_TARGETS guns dug
 * in at its farm, after the battery's enemies, off until a fight puts them
 * there (UnitsSystem moves them as they drive). The crew's allies and
 * guns have none: no friendly fire.
 */
export const AI_TANK_TARGETS = 5;
export const AI_GUN_TARGETS = 2;
export const AI_TARGETS = AI_TANK_TARGETS + AI_GUN_TARGETS;
/**
 * Then one face for each AI tank's wreck, either side's, by its id in the
 * fight (tank-ai.ts MAX_FIGHT): in capture the flag a shell that hits a
 * wreck again burns it out to its remains (docs/ctf.md, "Wrecks"). Any
 * direct hit counts, neither soft nor armoured.
 */
export const AI_WRECK_TARGETS = 10;
function aiTankFaces(): HitFace[] {
  return Array.from({ length: AI_TARGETS + AI_WRECK_TARGETS }, () => ({ x: 0, y: -100, z: 0, halfWidth: 1, halfHeight: 1, yaw: 0 }));
}

/** Which of targetFaces() are soft, an anti-tank gun's board, an enemy gun or a column's lorry (F5.10): an HE burst within its blast counts on it (F3.1). */
export function softTargets(): boolean[] {
  return [
    ...RANGE_TARGETS.map((t) => t.kind === 'gun'),
    ...(hasCourse ? COURSE_TARGETS.map(() => false) : []),
    ...Array.from({ length: ENEMY_COUNT }, (_, i) => i < FIRST_TANK || !isTank(i)),
    ...Array.from({ length: AI_TARGETS }, (_, k) => k >= AI_TANK_TARGETS),
    ...Array.from({ length: AI_WRECK_TARGETS }, () => false),
  ];
}

/** Which of targetFaces() are armoured, the enemy tanks (F3.3, and the column's, F5.10): only AP counts on them; HE bursts on their armour to no effect. */
export function armouredTargets(): boolean[] {
  return [
    ...RANGE_TARGETS.map(() => false),
    ...(hasCourse ? COURSE_TARGETS.map(() => false) : []),
    ...Array.from({ length: ENEMY_COUNT }, (_, i) => isTank(i)),
    ...Array.from({ length: AI_TARGETS }, (_, k) => k < AI_TANK_TARGETS),
    ...Array.from({ length: AI_WRECK_TARGETS }, () => false),
  ];
}

/** Where the course's boards start in targetFaces(), on a map with the course. */
export let COURSE_TARGET_FIRST = 0;
/** Where the enemies start in targetFaces(): the guns (F3.2), then the tanks (F3.3, from ENEMY_TARGET_FIRST + FIRST_TANK). */
export let ENEMY_TARGET_FIRST = 0;
/** Where the AI fight's enemy tanks start in targetFaces() (F5.20): after the battery's enemies. */
export let AI_TARGET_FIRST = 0;

/** Every target by name, in targetFaces()'s order. */
export let TARGET_NAMES: readonly string[] = [];

/** Whether the active map has the biathlon course, whose boards are among the targets. */
let hasCourse = false;

/** The target list's numbers and names, from the active map: its range targets, the course's boards if it has the course, then its enemies. */
function listTargets(map: MapDef): void {
  hasCourse = map.fixtures.includes('course');
  RANGE_TARGET_NAMES = RANGE_TARGETS.map((t) => `the ${t.range} m ${t.kind}`);
  COURSE_TARGET_FIRST = RANGE_TARGETS.length;
  ENEMY_TARGET_FIRST = COURSE_TARGET_FIRST + (hasCourse ? COURSE_TARGETS.length : 0);
  AI_TARGET_FIRST = ENEMY_TARGET_FIRST + ENEMY_COUNT;
  TARGET_NAMES = [
    ...RANGE_TARGET_NAMES,
    ...(hasCourse ? COURSE_TARGETS.map((t) => t.name) : []),
    ...Array.from({ length: ENEMY_COUNT }, (_, i) => enemyName(i).replace(/^./, (c) => c.toLowerCase())),
    ...Array.from({ length: AI_TARGETS }, (_, k) =>
      k < AI_TANK_TARGETS ? `tank ${String.fromCharCode(65 + k)}` : `their gun ${k - AI_TANK_TARGETS + 1}`,
    ),
    ...Array.from({ length: AI_WRECK_TARGETS }, () => 'a wreck'),
  ];
}
listTargets(activeMap());
onMapChange(listTargets);

/** A world-space direction in hull space (the inverse of hullDirToWorld), into `out` (which may be `d`). */
export function worldDirToHull(tank: Readonly<Pick<TankDrive, 'heading' | 'pitch' | 'roll'>>, d: Readonly<Vec3>, out: Vec3): Vec3 {
  let [x, y, z] = d;
  const ch = Math.cos(tank.heading);
  const sh = Math.sin(tank.heading);
  [x, z] = [x * ch - z * sh, x * sh + z * ch];
  const cp = Math.cos(tank.pitch);
  const sp = Math.sin(tank.pitch);
  [y, z] = [y * cp + z * sp, -y * sp + z * cp];
  const cr = Math.cos(tank.roll);
  const sr = Math.sin(tank.roll);
  [x, y] = [x * cr + y * sr, -x * sr + y * cr];
  out[0] = x;
  out[1] = y;
  out[2] = z;
  return out;
}

/**
 * The angle above the horizontal to fire at to land `rise` m higher at
 * `distance` m away (horizontal), the flat solution; NaN out of reach.
 */
export function launchAngle(distance: number, rise: number, speed = MUZZLE_SPEED): number {
  const v2 = speed * speed;
  const g = GRAVITY;
  const root = v2 * v2 - g * (g * distance * distance + 2 * rise * v2);
  if (root < 0) return Number.NaN;
  return Math.atan2(v2 - Math.sqrt(root), g * distance);
}

/** Scratch for aimAt, so it allocates nothing. */
const aimMuzzle: Vec3 = [0, 0, 0];
const aimWorld: Vec3 = [0, 0, 0];
const aimDir: Vec3 = [0, 0, 0];

/**
 * How to lay the gun to hit `face`'s middle from the tank at `tank`: the
 * turret's turn and the gun's elevation (rad, as src/sim/turret.ts's), for
 * the tests and the practice crewmate (F1.13), into `out`. The face's
 * world position is compared with the tank's put back into the middle
 * tile, as the ground is drawn. `muzzle(yaw, elevation, out)` gives the
 * muzzle in hull space (turret.ts's muzzlePoint); it is refined a few
 * times, since the muzzle moves as the gun is laid. `speed` is the round's
 * (src/sim/ammo.ts): HE and smoke need the gun laid higher.
 */
export function aimAt(
  tank: Readonly<Pick<TankDrive, 'x' | 'y' | 'z' | 'heading' | 'pitch' | 'roll'>>,
  face: Readonly<HitFace>,
  muzzle: (yaw: number, elevation: number, out: Vec3) => Vec3,
  out: { yaw: number; elevation: number } = { yaw: 0, elevation: 0 },
  speed = MUZZLE_SPEED,
): { yaw: number; elevation: number } {
  let yaw = 0;
  let elevation = 0;
  const w = aimWorld;
  const dir = aimDir;
  for (let k = 0; k < 4; k++) {
    hullToWorld(tank, muzzle(yaw, elevation, aimMuzzle), w);
    const dx = face.x - wrapTile(w[0]);
    const dz = face.z - wrapTile(w[2]);
    const distance = Math.hypot(dx, dz);
    const angle = launchAngle(distance, face.y - w[1], speed);
    const c = Math.cos(angle);
    dir[0] = (dx / distance) * c;
    dir[1] = Math.sin(angle);
    dir[2] = (dz / distance) * c;
    worldDirToHull(tank, dir, dir);
    // barrelDirection(yaw, e) = (-cos e sin yaw, sin e, -cos e cos yaw).
    elevation = Math.asin(Math.max(-1, Math.min(1, dir[1])));
    yaw = Math.atan2(-dir[0], -dir[2]);
  }
  out.yaw = yaw;
  out.elevation = elevation;
  return out;
}
