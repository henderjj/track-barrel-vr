/**
 * The commander's map case (F2.10, docs/map-case.md): a stiff board with
 * the field map (field-map.ts) under a leather frame, clipped to the
 * turret's right wall beside the gunner, over the ready rack. The gunner reaches for it and
 * squeezes: it comes into the hand, held by its near edge, its face turned
 * to the eyes, and the wrist's roll turns it (to set it to the ground, as a
 * commander would). Let go, it springs back to its clips. Engine-free:
 * sizes, places and the held pose's sums, shared by the model, the system
 * and the tests.
 *
 * Turret space as src/sim/cabin.ts (x right, y up, z forward is −Z). The
 * case's own space: its middle at the origin, x across its face to the
 * right, y up it, z out of its face.
 */

import { HULL, SEATS, TURRET } from './cabin.js';
import { TURRET_INSIDE_ROUNDING } from './exterior.js';
import { FIELD_MAP, MAP_WIDTH } from './field-map.js';
import { onMapChange } from './maps/active-map.js';

type Vec3 = [number, number, number];

/** The case's size, m: the map shows in a window `sheet` square in a frame `border` wide, `thick` thick. */
export const MAP_CASE = {
  sheet: 0.32,
  border: 0.015,
  thick: 0.012,
  /** The map lies this far in front of the board's face, and the frame's front this far in front of the map, m (over 3 mm: test/z-fighting.test.ts). */
  sheetGap: 0.004,
  frameGap: 0.004,
} as const;

/**
 * The painted sheet (MapCaseSystem): MAP_PX square, the map's frame
 * MAP_LEFT in from the sides and MAP_TOP down from the top (the margins
 * carry the grid's numbers, the title band is on top), MAP_SCALE px a metre.
 */
export const MAP_PX = 2048;
export const MAP_LEFT = 96;
export const MAP_TOP = 170;
export let MAP_SCALE = (MAP_PX - 2 * MAP_LEFT) / MAP_WIDTH;
// Each map's field map is its own size (F5.13): field-map.ts has rebuilt it first, as it loaded first.
onMapChange(() => {
  MAP_SCALE = (MAP_PX - 2 * MAP_LEFT) / MAP_WIDTH;
});

/** A world x's place across the sheet, px. */
export function mapPx(x: number): number {
  return MAP_LEFT + (x - FIELD_MAP.west) * MAP_SCALE;
}

/** A world z's place down the sheet, px. */
export function mapPy(z: number): number {
  return MAP_TOP + (z - FIELD_MAP.north) * MAP_SCALE;
}

/**
 * The world point under a point on the case's map window (F2.13), from its
 * middle, m (`u` right, `v` up, as the sheet's plane lies in the case),
 * into `out`; null outside the map's frame (the margins, the frame).
 */
export function sheetToWorld(u: number, v: number, out: [number, number]): [number, number] | null {
  const half = MAP_CASE.sheet / 2;
  if (Math.abs(u) > half || Math.abs(v) > half) return null;
  const px = (u / MAP_CASE.sheet + 0.5) * MAP_PX;
  const py = (0.5 - v / MAP_CASE.sheet) * MAP_PX;
  const x = FIELD_MAP.west + (px - MAP_LEFT) / MAP_SCALE;
  const z = FIELD_MAP.north + (py - MAP_TOP) / MAP_SCALE;
  if (x < FIELD_MAP.west || x > FIELD_MAP.east || z < FIELD_MAP.north || z > FIELD_MAP.south) return null;
  out[0] = x;
  out[1] = z;
  return out;
}

/** Half the case's width (and height), m. */
export const CASE_HALF = MAP_CASE.sheet / 2 + MAP_CASE.border;

/** The turret's right wall's inner face, turret x. */
export const RIGHT_WALL = TURRET.halfWidth - HULL.wall;

/** The turret roof's inner rounding where it meets the right wall: its centre (turret x, y) and radius, m (exterior.ts's TURRET_INSIDE_ROUNDING). */
export const ROOF_ROUNDING = {
  x: RIGHT_WALL - TURRET_INSIDE_ROUNDING,
  y: TURRET.roof - TURRET_INSIDE_ROUNDING,
  radius: TURRET_INSIDE_ROUNDING,
} as const;

/**
 * Where it hangs (moved 2026-12-01 from behind the gunner's right shoulder,
 * which John found hard to see from the seat): on the turret's right wall
 * straight out to the gunner's right, over the ready rack's shells, its
 * back's bottom edge 4 cm under the eyes (clear of the rack's uprights),
 * its middle a little over them. Its top leans in from the
 * wall by `tilt`, so it clears the roof's rounding and its face looks down
 * at the eyes; its back's bottom edge is 5 mm off the wall on two shelves,
 * its top held by a spring clip from the roof's rounding.
 */
const BOTTOM = SEATS.gunner.eye[1] - 0.04;
const TILT = (10 * Math.PI) / 180;
const WALL_GAP = 0.005;

export const CASE_CLIPPED = {
  /** Its middle, turret space: the back's bottom edge, up the case by half its height and out from its back by half its thickness. */
  x: RIGHT_WALL - WALL_GAP - Math.sin(TILT) * CASE_HALF - Math.cos(TILT) * (MAP_CASE.thick / 2),
  y: BOTTOM + Math.cos(TILT) * CASE_HALF - Math.sin(TILT) * (MAP_CASE.thick / 2),
  /** Beside the gunner's eyes, over the middle of the ready rack's shells. */
  z: SEATS.gunner.eye[2],
  /** Turned about +Y so its face looks −X, into the turret... */
  yaw: -Math.PI / 2,
  /** ...then its top leant in from the wall about its own x, rad. */
  tilt: TILT,
  /** Its back's bottom edge's height (the frame's lowest edge at the wall), turret y. */
  bottom: BOTTOM,
} as const;

/** The clipped case's axes in turret space (right, up, out of its face), as clippedPose gives them. */
const CLIPPED_AXES = (() => {
  const cy = Math.cos(CASE_CLIPPED.yaw);
  const sy = Math.sin(CASE_CLIPPED.yaw);
  const ct = Math.cos(CASE_CLIPPED.tilt);
  const st = Math.sin(CASE_CLIPPED.tilt);
  // Euler (tilt, yaw, 0) in 'YXZ' order, as the system and the z-fighting test turn it: its own x, y and z axes.
  return {
    right: [cy, 0, -sy] as Vec3,
    up: [sy * st, ct, cy * st] as Vec3,
    out: [sy * ct, -st, cy * ct] as Vec3,
  };
})();

/** The clipped case's corners at its bottom and top edges, back and front (turret x, y), in the plane across the wall. */
export function clippedEdges(front: number): {
  bottomBack: [number, number];
  bottomFront: [number, number];
  topBack: [number, number];
  topFront: [number, number];
} {
  const { up, out } = CLIPPED_AXES;
  const back = -MAP_CASE.thick / 2;
  const at = (v: number, z: number): [number, number] => [CASE_CLIPPED.x + up[0] * v + out[0] * z, CASE_CLIPPED.y + up[1] * v + out[1] * z];
  return {
    bottomBack: at(-CASE_HALF, back),
    bottomFront: at(-CASE_HALF, front),
    topBack: at(CASE_HALF, back),
    topFront: at(CASE_HALF, front),
  };
}

/** The wall's inner face at height `y` (turret x), the roof's rounding included. */
export function rightWallAt(y: number): number {
  const r = ROOF_ROUNDING;
  if (y <= r.y) return RIGHT_WALL;
  const dy = Math.min(r.radius, y - r.y);
  return r.x + Math.sqrt(r.radius * r.radius - dy * dy);
}

/** A hand closing this near the case (outside its outline), or anywhere over its face, takes it, m. */
export const GRAB_REACH = 0.06;
/** Taken from the wall, it comes to the hand over this long; let go, it springs back over this long, s. */
export const TO_HAND = 0.15;
export const SPRING_BACK = 0.35;
/** A held case's edge stands this far out from the middle of the fist, m. */
export const EDGE_IN_FIST = 0.01;

/** Whether a fist at `fist` (turret space) is near enough the clipped case to take it. */
export function canGrab(fist: readonly number[]): boolean {
  const dx = fist[0] - CASE_CLIPPED.x;
  const dy = fist[1] - CASE_CLIPPED.y;
  const dz = fist[2] - CASE_CLIPPED.z;
  const { right, up, out: o } = CLIPPED_AXES;
  // In the case's own space.
  const across = dx * right[0] + dy * right[1] + dz * right[2];
  const upIt = dx * up[0] + dy * up[1] + dz * up[2];
  const out = dx * o[0] + dy * o[1] + dz * o[2];
  const overX = Math.max(0, Math.abs(across) - CASE_HALF);
  const overY = Math.max(0, Math.abs(upIt) - CASE_HALF);
  const overZ = Math.max(0, Math.abs(out) - MAP_CASE.thick / 2);
  return Math.hypot(overX, overY, overZ) <= GRAB_REACH;
}

/** A held case's pose: its middle and its axes (right, up, out of its face), any frame. Written in place, so holding it allocates nothing. */
export interface HeldPose {
  centre: Vec3;
  right: Vec3;
  up: Vec3;
  out: Vec3;
}

export function createHeldPose(): HeldPose {
  return { centre: [0, 0, 0], right: [1, 0, 0], up: [0, 1, 0], out: [0, 0, 1] };
}

/**
 * The hand at rest, holding the map up to read (John, 2026-12-04): the
 * forearm forward and a little up, the thumb up, the fist 32 cm under the
 * eyes, 38 cm in front of them and 15 cm to the right. In a frame where the
 * eyes are at the origin looking down −Z: the grip space is turned `pitch`
 * about X from the frame's axes (at no turn, a hand's forearm points 45°
 * down, hand.scene-asset.ts's HAND_POINTING), and the middle of the fist is
 * at `fist`. Held so, the map faces the eyes square on, level, its right
 * edge in the right fist; the hand's every turn after that turns it with
 * the hand, as a board held in the hand turns.
 */
export const RELAXED_HOLD = { pitch: (55 * Math.PI) / 180, fist: [0.15, -0.32, -0.38] as Vec3 } as const;

/** A vector turned by `angle` about +X, into `out`. */
function turnX(v: readonly number[], angle: number, out: Vec3): Vec3 {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  const y = v[1] * c - v[2] * s;
  const z = v[1] * s + v[2] * c;
  out[0] = v[0];
  out[1] = y;
  out[2] = z;
  return out;
}

/** A right hand's grip space's origin held as RELAXED_HOLD, in its frame (the eyes at the origin, looking −Z). */
export function relaxedGripOrigin(fistCentre: readonly number[], out: Vec3 = [0, 0, 0]): Vec3 {
  const { pitch, fist } = RELAXED_HOLD;
  // The fist's middle less its offset in the turned grip space.
  turnX(fistCentre, pitch, out);
  out[0] = fist[0] - out[0];
  out[1] = fist[1] - out[1];
  out[2] = fist[2] - out[2];
  return out;
}

/**
 * The held case's pose in a right hand's grip space: fixed, so it turns
 * with every turn of the hand. Worked out once from RELAXED_HOLD:
 * `fistCentre` is the middle of the fist in the grip space
 * (hand.scene-asset.ts's FIST_CENTRE).
 */
export function gripHold(fistCentre: readonly number[], out: HeldPose = createHeldPose()): HeldPose {
  const { pitch, fist } = RELAXED_HOLD;
  const origin = relaxedGripOrigin(fistCentre);
  // In the eyes' frame: its right edge in the fist, its face square to the eyes, its right level.
  const shift = CASE_HALF + EDGE_IN_FIST;
  const c: Vec3 = [fist[0] - shift, fist[1], fist[2]];
  const r: Vec3 = [1, 0, 0];
  const u: Vec3 = [0, 1, 0];
  const o: Vec3 = [0, 0, 1];
  for (let pass = 0; pass < 4; pass++) {
    const l = Math.hypot(c[0], c[1], c[2]);
    o[0] = -c[0] / l;
    o[1] = -c[1] / l;
    o[2] = -c[2] / l;
    // Up: the frame's up, less its part along the view; right = up × out, level.
    u[0] = -o[0] * o[1];
    u[1] = 1 - o[1] * o[1];
    u[2] = -o[2] * o[1];
    const ul = Math.hypot(u[0], u[1], u[2]);
    u[0] /= ul;
    u[1] /= ul;
    u[2] /= ul;
    r[0] = u[1] * o[2] - u[2] * o[1];
    r[1] = u[2] * o[0] - u[0] * o[2];
    r[2] = u[0] * o[1] - u[1] * o[0];
    c[0] = fist[0] - r[0] * shift;
    c[1] = fist[1] - r[1] * shift;
    c[2] = fist[2] - r[2] * shift;
  }
  // Into the grip space: turned back by the pitch.
  turnX([c[0] - origin[0], c[1] - origin[1], c[2] - origin[2]], -pitch, out.centre);
  turnX(r, -pitch, out.right);
  turnX(u, -pitch, out.up);
  turnX(o, -pitch, out.out);
  return out;
}

/**
 * Where a case held in a hand sits, from the hand's grip space: `hold` (a
 * right hand's, gripHold) placed by the grip's origin `pos` and its axes
 * `gx`, `gy`, `gz`, all in one frame. A left hand's is the right's
 * mirrored across the grip space's X, so it holds the case's left edge.
 */
export function heldPose(
  hold: HeldPose,
  side: 'left' | 'right',
  pos: readonly number[],
  gx: readonly number[],
  gy: readonly number[],
  gz: readonly number[],
  out: HeldPose,
): HeldPose {
  const m = side === 'left' ? -1 : 1;
  const { centre, up, out: face, right } = hold;
  for (let i = 0; i < 3; i++) {
    out.centre[i] = pos[i] + gx[i] * centre[0] * m + gy[i] * centre[1] + gz[i] * centre[2];
    out.up[i] = gx[i] * up[0] * m + gy[i] * up[1] + gz[i] * up[2];
    out.out[i] = gx[i] * face[0] * m + gy[i] * face[1] + gz[i] * face[2];
    // Mirrored, the right axis turns round too, so the case stays a right-handed frame with its right to the right.
    out.right[i] = gx[i] * right[0] + (gy[i] * right[1] + gz[i] * right[2]) * m;
  }
  return out;
}

/** The clipped case's pose in turret space. */
export function clippedPose(out: HeldPose): HeldPose {
  out.centre[0] = CASE_CLIPPED.x;
  out.centre[1] = CASE_CLIPPED.y;
  out.centre[2] = CASE_CLIPPED.z;
  for (let i = 0; i < 3; i++) {
    out.right[i] = CLIPPED_AXES.right[i];
    out.up[i] = CLIPPED_AXES.up[i];
    out.out[i] = CLIPPED_AXES.out[i];
  }
  return out;
}
