/**
 * The AI tanks' running gear (docs/ai-tank-tracks.md): each side's track as
 * a loop round its drive sprocket, road wheels, return rollers and idler,
 * cut into links with a raised shoe on each, as the crew's own tank's
 * (src/sim/exterior.ts) but far fewer triangles, since up to a dozen are
 * drawn at once. Shared by the allied and enemy tanks' models and the
 * tests. Engine-free.
 *
 * A tank's own space, as the AI tanks' models: the ground at y = 0 under
 * its middle, the front along +Z, +X to the right. The loop is drawn in the
 * side view, (z, y).
 */

import { convexHull } from './exterior.js';

/** A wheel seen from the side: its axle's middle (z, y) and its radius, m. */
export interface GearWheel {
  readonly z: number;
  readonly y: number;
  readonly radius: number;
}

/** One tank's running gear, both sides alike (mirrored in x). */
export interface RunningGear {
  /** The track: its middle across (x = ±x), its width, the link's plate's thickness, how far each shoe's cleat stands off it and how long a link is, m. */
  readonly track: {
    readonly x: number;
    readonly width: number;
    readonly thickness: number;
    readonly cleat: number;
    readonly pitch: number;
  };
  /** Each road wheel's width across, and the bogies (pairs of road wheels on one housing): their middles, z, or none for wheels sprung apart. */
  readonly wheelWidth: number;
  readonly roadWheels: readonly GearWheel[];
  readonly bogies: readonly number[];
  /** Each bogie's housing, from the hull's side out to over the wheels: its bottom and top, and half its length, m. */
  readonly housing: { readonly bottom: number; readonly top: number; readonly halfLength: number };
  /** The lower hull's side between the tracks, |x|, m: housings and axles reach in to it. */
  readonly hullSide: number;
  /** The return rollers carrying the top run. */
  readonly rollers: readonly GearWheel[];
  /** The drive sprocket at the front, with its teeth, and the idler at the back. */
  readonly sprocket: GearWheel & { readonly teeth: number };
  readonly idler: GearWheel;
}

/** The gap kept between a wheel's rim and the track's inside, m: they touch to the eye, and no faces meet. */
export const RIM_GAP = 0.005;

/** A road wheel's axle height that puts the bottom run's cleats on the ground (y = 0). */
function onGround(radius: number, track: RunningGear['track']): number {
  return track.cleat + track.thickness + RIM_GAP + radius;
}

const ALLY_TRACK = { x: 1.07, width: 0.46, thickness: 0.05, cleat: 0.025, pitch: 0.27 } as const;
const ALLY_WHEEL_RADIUS = 0.26;
const ALLY_BOGIES = [1.37, -0.19, -1.74] as const;

/**
 * The allied tank's (an M4A4 Sherman's) running gear: three vertical volute
 * bogies a side, each a pair of road wheels with a return roller on its
 * top a little behind its middle, the sprocket high at the front, the idler
 * at the back. The crew's own tank's numbers (src/sim/exterior.ts) fitted
 * to the allied model's shorter hull.
 */
export const ALLY_GEAR: RunningGear = {
  track: ALLY_TRACK,
  wheelWidth: 0.24,
  roadWheels: ALLY_BOGIES.flatMap((z) =>
    [-1, 1].map((s) => ({ z: z + s * 0.28, y: onGround(ALLY_WHEEL_RADIUS, ALLY_TRACK), radius: ALLY_WHEEL_RADIUS })),
  ),
  bogies: ALLY_BOGIES,
  housing: { bottom: 0.5, top: 0.74, halfLength: 0.24 },
  hullSide: 0.8,
  rollers: ALLY_BOGIES.map((z) => ({ z: z - 0.12, y: 0.8, radius: 0.07 })),
  sprocket: { z: 2.62, y: 0.56, radius: 0.3, teeth: 13 },
  idler: { z: -2.72, y: 0.5, radius: 0.24 },
};

const ENEMY_TRACK = { x: 1.2, width: 0.5, thickness: 0.05, cleat: 0.025, pitch: 0.27 } as const;
const ENEMY_WHEEL_RADIUS = 0.24;
const ENEMY_BOGIES = [1.65, 0.55, -0.55, -1.65] as const;

/**
 * The enemy tank's running gear: four leaf-sprung bogies a side, each a
 * pair of small road wheels, four small return rollers over them, the
 * sprocket at the front and the idler at the back. Told from the allies'
 * three tall bogies at a glance.
 */
export const ENEMY_GEAR: RunningGear = {
  track: ENEMY_TRACK,
  wheelWidth: 0.26,
  roadWheels: ENEMY_BOGIES.flatMap((z) =>
    [-1, 1].map((s) => ({ z: z + s * 0.29, y: onGround(ENEMY_WHEEL_RADIUS, ENEMY_TRACK), radius: ENEMY_WHEEL_RADIUS })),
  ),
  bogies: ENEMY_BOGIES,
  housing: { bottom: 0.26, top: 0.44, halfLength: 0.13 },
  hullSide: 0.93,
  rollers: [1.85, 0.6, -0.6, -1.85].map((z) => ({ z, y: 0.8, radius: 0.08 })),
  sprocket: { z: 2.7, y: 0.62, radius: 0.28, teeth: 12 },
  idler: { z: -2.75, y: 0.55, radius: 0.25 },
};

/** Every wheel the track runs round. */
export function gearWheels(gear: RunningGear): GearWheel[] {
  return [gear.sprocket, gear.idler, ...gear.roadWheels, ...gear.rollers];
}

/**
 * The track's inside seen from the side, (z, y) points going round
 * counter-clockwise: the tight loop round every wheel, RIM_GAP off each rim
 * (the convex hull of their circles), m.
 */
export function trackInside(gear: RunningGear): [number, number][] {
  const points: [number, number][] = [];
  for (const w of gearWheels(gear)) {
    const r = w.radius + RIM_GAP;
    for (let i = 0; i < 32; i++) {
      const a = (i / 32) * Math.PI * 2;
      points.push([w.z + r * Math.cos(a), w.y + r * Math.sin(a)]);
    }
  }
  return convexHull(points);
}

/** A loop's length, m. */
export function loopLength(loop: readonly (readonly [number, number])[]): number {
  let length = 0;
  for (let i = 0; i < loop.length; i++) {
    const a = loop[i];
    const b = loop[(i + 1) % loop.length];
    length += Math.hypot(b[0] - a[0], b[1] - a[1]);
  }
  return length;
}

/** Points along the track's inside, evenly spaced, each with the way out from the loop (a unit vector), side view. */
export interface LoopSamples {
  readonly points: [number, number][];
  readonly normals: [number, number][];
}

/** How many samples each link has along the inside: its shoe's edges fall on them (LINK_SHAPE). */
export const SAMPLES_A_LINK = 20;
/** Where along a link (in samples, of SAMPLES_A_LINK) its shoe's cleat has risen off the plate and where it starts to fall back to the next link's start, so a V-shaped groove parts each shoe from the next. */
export const LINK_SHAPE = { rise: 3, fall: 15 } as const;

/** The track's link count: a whole number round the loop, as near the gear's pitch as fits. */
export function linkCount(gear: RunningGear): number {
  return Math.max(8, Math.round(loopLength(trackInside(gear)) / gear.track.pitch));
}

/**
 * The track's inside sampled evenly, `linkCount * SAMPLES_A_LINK` points
 * from the bottom run's middle going round towards the front, each with
 * the way out (the loop's tangent turned a quarter outwards). The links
 * are drawn from every SAMPLES_A_LINK-th sample.
 */
export function sampleTrack(gear: RunningGear): LoopSamples {
  const loop = trackInside(gear);
  // Start at the bottom run's lowest point under the middle, so both sides' links line up the same.
  let start = 0;
  for (let i = 1; i < loop.length; i++)
    if (
      loop[i][1] < loop[start][1] - 1e-9 ||
      (Math.abs(loop[i][1] - loop[start][1]) < 1e-9 && Math.abs(loop[i][0]) < Math.abs(loop[start][0]))
    )
      start = i;
  const ring = [...loop.slice(start), ...loop.slice(0, start)];
  const total = loopLength(ring);
  const count = linkCount(gear) * SAMPLES_A_LINK;
  const points: [number, number][] = [];
  let seg = 0;
  let segStart = 0;
  for (let k = 0; k < count; k++) {
    const s = (k / count) * total;
    for (;;) {
      const a = ring[seg];
      const b = ring[(seg + 1) % ring.length];
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (s <= segStart + len || seg === ring.length - 1) {
        const t = len > 0 ? Math.min(1, (s - segStart) / len) : 0;
        points.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
        break;
      }
      segStart += len;
      seg++;
    }
  }
  const normals: [number, number][] = points.map((_, k) => {
    const prev = points[(k - 1 + count) % count];
    const next = points[(k + 1) % count];
    const tz = next[0] - prev[0];
    const ty = next[1] - prev[1];
    const len = Math.hypot(tz, ty) || 1;
    // Counter-clockwise, the inside is on the left: out is the tangent turned right.
    return [ty / len, -tz / len];
  });
  return { points, normals };
}
