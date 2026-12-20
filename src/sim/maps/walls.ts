/**
 * Walls, fences and cottages laid along lines (docs/two-farms-map.md, "The
 * way to the bridge"): a dry-stone wall or a post-and-rail fence along a
 * polyline, cut into pieces with small kinks so it looks laid by hand and
 * left open at its gateways; and a cottage beside a road with its walled
 * back garden. Two Farms' village, churchyard and farmstead are made of
 * these.
 *
 * Engine-free: obstacles only, drawn by the terrain asset.
 */

import { rng } from '../random.js';
import { RoadPath } from '../road-path.js';
import { block, type Obstacle } from './map-def.js';

type P = readonly [number, number];

/** A dry-stone wall's half thickness, m (as the farmyards' walls). */
export const WALL_HALF = 0.35;
/** A post-and-rail fence's half thickness as the tank meets it, m, and its height. */
export const FENCE_HALF = 0.1;
export const FENCE_HEIGHT = 1.3;
/**
 * A wall's pieces step up by this in turn, m (three heights), so where two
 * meet their tops are never one plane in two shades and never flicker
 * (test/z-fighting.test.ts), and the wall's top line looks laid by hand.
 */
const HEIGHT_STEP = 0.05;
/** Joints turning less than this are not joints: the pieces either side become one, rad. */
const STRAIGHT = (1.5 * Math.PI) / 180;
/** A piece's end stands this far proud of the other piece's side at a corner, m, so their faces are never one plane. */
const PROUD = 0.03;

/** How a line is laid: its height, m; pieces about `piece` m long; joints nudged up to `kink` m sideways; `seed` for the nudges. */
export interface LineLay {
  height: number;
  piece: number;
  kink: number;
  seed: number;
}

/** The points of a polyline cut into pieces of about `piece` m, each joint between nudged up to `kink` m sideways; the polyline's own points stay. */
function joints(pts: readonly P[], piece: number, kink: number, random: () => number): [number, number][] {
  const out: [number, number][] = [[pts[0][0], pts[0][1]]];
  for (let k = 1; k < pts.length; k++) {
    const [ax, az] = pts[k - 1];
    const [bx, bz] = pts[k];
    const length = Math.hypot(bx - ax, bz - az);
    const n = Math.max(1, Math.round(length / piece));
    const nx = -(bz - az) / length;
    const nz = (bx - ax) / length;
    for (let i = 1; i <= n; i++) {
      const t = i / n;
      const j = i < n ? (random() - 0.5) * 2 * kink : 0;
      out.push([ax + (bx - ax) * t + nx * j, az + (bz - az) * t + nz * j]);
    }
  }
  return out;
}

/** The turn at joint b between a→b and b→c, rad. */
function turnAt(a: P, b: P, c: P): number {
  const ux = b[0] - a[0];
  const uz = b[1] - a[1];
  const vx = c[0] - b[0];
  const vz = c[1] - b[1];
  return Math.acos(Math.max(-1, Math.min(1, (ux * vx + uz * vz) / (Math.hypot(ux, uz) * Math.hypot(vx, vz)))));
}

/**
 * A line of boxes `half` m thick along the polyline `pts`, one a piece,
 * each running joint to joint and on past a joint that turns far enough
 * to close the outside of the bend there (and a little proud of the other
 * piece's side). A line whose last point is its first is a closed ring,
 * mitred there too.
 */
function lay(kind: 'wall' | 'fence', pts: readonly P[], half: number, how: LineLay): Obstacle[] {
  const fine = joints(pts, how.piece, how.kink, rng(how.seed));
  const closed = Math.hypot(fine[0][0] - fine[fine.length - 1][0], fine[0][1] - fine[fine.length - 1][1]) < 1e-6;
  // Joints that hardly turn are dropped, so a nearly straight run is one piece and no two pieces' sides lie in one plane.
  const keep: [number, number][] = [fine[0]];
  for (let k = 1; k < fine.length - 1; k++) if (turnAt(keep[keep.length - 1], fine[k], fine[k + 1]) >= STRAIGHT) keep.push(fine[k]);
  keep.push(fine[fine.length - 1]);
  const n = keep.length - 1;
  const reach = (a: P, b: P, c: P) => {
    const turn = turnAt(a, b, c);
    return turn < STRAIGHT ? 0 : half * Math.tan(Math.min(turn, 0.6 * Math.PI) / 2) + PROUD;
  };
  const out: Obstacle[] = [];
  let step = 0;
  for (let k = 0; k < n; k++) {
    const a = keep[k];
    const b = keep[k + 1];
    const before = k > 0 ? reach(keep[k - 1], a, b) : closed ? reach(keep[n - 1], a, b) : 0;
    const after = k < n - 1 ? reach(a, b, keep[k + 2]) : closed ? reach(a, b, keep[1]) : 0;
    const dx = b[0] - a[0];
    const dz = b[1] - a[1];
    const length = Math.hypot(dx, dz);
    const ux = dx / length;
    const uz = dz / length;
    // The piece from `before` m behind a to `after` m past b; its middle shifts by half the difference.
    const shift = (after - before) / 2;
    // Each piece a step above or below its neighbours, the ring's last never level with its first.
    if (closed && k === n - 1 && n > 1 && step === 0) step = 1;
    const height = kind === 'fence' ? how.height : how.height + step * HEIGHT_STEP;
    out.push(
      block(
        kind,
        (a[0] + b[0]) / 2 + ux * shift,
        (a[1] + b[1]) / 2 + uz * shift,
        length / 2 + (before + after) / 2,
        half,
        Math.atan2(-dz, dx),
        height,
      ),
    );
    step = (step + 1) % 3;
  }
  return out;
}

/** The parts of a polyline left between its gateways: a gap `width` m wide centred at each distance along it in `gates`. */
export function gapped(pts: readonly P[], gates: readonly number[], width: number): [number, number][][] {
  const along: number[] = [0];
  for (let k = 1; k < pts.length; k++) along.push(along[k - 1] + Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]));
  const point = (s: number): [number, number] => {
    for (let k = 1; k < pts.length; k++) {
      if (along[k] >= s) {
        const t = (s - along[k - 1]) / (along[k] - along[k - 1]);
        return [pts[k - 1][0] + (pts[k][0] - pts[k - 1][0]) * t, pts[k - 1][1] + (pts[k][1] - pts[k - 1][1]) * t];
      }
    }
    return [pts[pts.length - 1][0], pts[pts.length - 1][1]];
  };
  const marks = [0, ...[...gates].sort((a, b) => a - b).flatMap((g) => [g - width / 2, g + width / 2]), along[along.length - 1]];
  const out: [number, number][][] = [];
  for (let i = 0; i + 1 < marks.length; i += 2) {
    const [from, to] = [marks[i], marks[i + 1]];
    if (to - from < 0.5) continue;
    const run: [number, number][] = [point(from)];
    for (let k = 0; k < pts.length; k++) if (along[k] > from + 0.5 && along[k] < to - 0.5) run.push([pts[k][0], pts[k][1]]);
    run.push(point(to));
    out.push(run);
  }
  return out;
}

/** A dry-stone wall along `pts` (hides a hull, not a turret), open at its gateways (`gates` m along it, each `gate` m wide). */
export function stoneWall(pts: readonly P[], how: LineLay, gates: readonly number[] = [], gate = 12): Obstacle[] {
  return gapped(pts, gates, gate).flatMap((run, k) => lay('wall', run, WALL_HALF, { ...how, seed: how.seed + k }));
}

/** A post-and-rail fence along `pts` (stops a tank, hides nothing), open at its gates (`gates` m along it, each `gate` m wide). */
export function railFence(pts: readonly P[], seed: number, gates: readonly number[] = [], gate = 8): Obstacle[] {
  return gapped(pts, gates, gate).flatMap((run, k) =>
    lay('fence', run, FENCE_HALF, { height: FENCE_HEIGHT, piece: 12, kink: 0.4, seed: seed + k }),
  );
}

/** Where a road is `s` m along it, and the unit ways along it and to its left (seen travelling along it). */
function roadFrame(road: RoadPath, s: number): { x: number; z: number; ux: number; uz: number; lx: number; lz: number } {
  const p = road.at(s);
  const q = road.at(Math.min(road.length, s + 1));
  const o = road.at(Math.max(0, s - 1));
  const length = Math.hypot(q.x - o.x, q.z - o.z);
  const ux = (q.x - o.x) / length;
  const uz = (q.z - o.z) / length;
  // Left of travel, seen from above with +x east and +z south.
  return { x: p.x, z: p.z, ux, uz, lx: uz, lz: -ux };
}

/** Points beside a road from s0 to s1 m along it, about every `step` m, `d` m to its left (negative: right). */
export function besideRoad(road: RoadPath, s0: number, s1: number, d: number, step = 10): [number, number][] {
  const n = Math.max(1, Math.round(Math.abs(s1 - s0) / step));
  const out: [number, number][] = [];
  for (let i = 0; i <= n; i++) {
    const f = roadFrame(road, s0 + ((s1 - s0) * i) / n);
    out.push([f.x + f.lx * d, f.z + f.lz * d]);
  }
  return out;
}

/** A cottage's size: half length along the road, half depth, garden depth behind it and height, m. */
export interface CottageSize {
  hx: number;
  hz: number;
  garden: number;
  height: number;
}

/**
 * A cottage beside a road, its long side along it, `off` m to the road's
 * left (negative: right) at `s` m along, with a walled back garden
 * `garden` m deep behind it, the garden wall a metre wider than the house
 * each side.
 */
export function cottage(road: RoadPath, s: number, off: number, size: CottageSize, seed: number): Obstacle[] {
  const f = roadFrame(road, s);
  const side = Math.sign(off);
  const x = f.x + f.lx * off;
  const z = f.z + f.lz * off;
  const out: Obstacle[] = [block('house', x, z, size.hx, size.hz, Math.atan2(-f.uz, f.ux), size.height)];
  // The garden: from the house's back corners away from the road, and across its far end.
  const bx = x + f.lx * side * size.hz;
  const bz = z + f.lz * side * size.hz;
  const w = size.hx + 1;
  const a: P = [bx - f.ux * w, bz - f.uz * w];
  const b: P = [bx + f.ux * w, bz + f.uz * w];
  const back = (p: P): P => [p[0] + f.lx * side * size.garden, p[1] + f.lz * side * size.garden];
  out.push(...stoneWall([a, back(a), back(b), b], { height: 1.2, piece: 30, kink: 0.3, seed }));
  return out;
}
