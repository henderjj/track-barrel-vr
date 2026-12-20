/**
 * How a map's own roads are drawn, worked out flat (John 2026-12-12, "the
 * outer radius of road bends look messy, especially at junctions"): the
 * shapes src/scene-assets/map-road.scene-asset.ts lays on the ground.
 *
 * A map lists its roads as straight stretches (`MapDef.roads`, a rounded
 * path's chords). Drawn one by one, each stretch's square end stood out on
 * the outside of every bend, a saw edge, and where a track met a road its
 * square end stood out past the road and the corners were sharp. Here:
 *
 * - **Chains.** Stretches that follow on from each other (one's `to` the
 *   next one's `from`, the same width) are one ribbon, its edges mitred at
 *   each corner, so a bend's outside is a smooth line.
 * - **Ends.** A chain's end on another road runs on to that road's middle
 *   line and is cut along it, so nothing stands out past the far edge. A
 *   free end (a farm's gateway, a bridge, a ford, the map's woods) is drawn
 *   on by its half, as before.
 * - **Junctions.** Where a chain ends on another, or two cross, each corner
 *   between two roads leaving the junction is filled with a curve of
 *   FILLET m radius, as a real junction's verges are worn round.
 *
 * Engine-free. World space as src/sim/terrain.ts: +X east, -Z north, m.
 */

import type { MapRoad } from './maps/map-def.js';

type P = [number, number];

/** A ribbon down a chain: its left and right edges, row by row, and its middle. */
export interface RoadRibbon {
  half: number;
  mid: P[];
  left: P[];
  right: P[];
}

/** A filled corner: a fan of triangles from `centre` round `rim` (in order). */
export interface RoadFan {
  centre: P;
  rim: P[];
}

/** A junction's corners are rounded to this radius, m. */
export const FILLET = 6;
/** No longer along each road than this from the corner they make, m (a sharp corner gets a smaller radius). */
const FILLET_REACH = 10;
/** The filled corners start this far inside each road's edge, m, so a curving road's edge leaves no sliver of grass. */
const FILLET_INSET = 0.6;
/** The curve is drawn in chords about this long, m. */
const ARC_CHORD = 0.75;
/** A road leaving a junction runs this way: from the junction to the point this far along it, m. */
const ARM = 12;
/** A chain's end is on another road when it is within that road's half and this much more of its middle line, m. */
const ON_ROAD = 1;
/** Two corners between roads no wider than this are filled; past it the roads run on nearly straight, rad. */
const WIDEST = (165 * Math.PI) / 180;
/** An end cut along a road it meets at a sharper angle than this is cut as if at this angle (sine), so its edges stay short. */
const SHARPEST = 0.35;

/** A run of stretches that follow on from each other, as one polyline. */
interface Chain {
  pts: P[];
  half: number;
}

/** The roads' stretches gathered into chains, each followed on while the next starts where it ends. */
export function roadChains(roads: readonly MapRoad[]): Chain[] {
  const out: Chain[] = [];
  let last: MapRoad | null = null;
  for (const r of roads) {
    const from: P = [r.from[0], r.from[1]];
    const to: P = [r.to[0], r.to[1]];
    const chain = out[out.length - 1];
    if (last && chain && last.half === r.half && dist(last.to, r.from) < 1e-3) {
      if (dist(to, chain.pts[chain.pts.length - 1]) > 1e-6) chain.pts.push(to);
    } else if (dist(from, to) > 1e-6) {
      out.push({ pts: [from, to], half: r.half });
    }
    last = r;
  }
  return out;
}

/** The nearest point of a chain's middle line to (x, z): its segment, how far along that (0 to 1), and how far off. */
interface Near {
  seg: number;
  u: number;
  d: number;
}

function nearestOn(c: Chain, x: number, z: number): Near {
  let best: Near = { seg: 0, u: 0, d: Infinity };
  for (let k = 1; k < c.pts.length; k++) {
    const [ax, az] = c.pts[k - 1];
    const dx = c.pts[k][0] - ax;
    const dz = c.pts[k][1] - az;
    const len2 = dx * dx + dz * dz;
    const u = len2 > 0 ? Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / len2)) : 0;
    const d = Math.hypot(ax + dx * u - x, az + dz * u - z);
    if (d < best.d) best = { seg: k - 1, u, d };
  }
  return best;
}

/** The point `along` m on from segment `seg` at `u` of a chain (negative: back), stopping at its ends. */
function walk(c: Chain, seg: number, u: number, along: number): P {
  const { pts } = c;
  let k = seg;
  let t = u;
  let left = Math.abs(along);
  const fwd = along >= 0;
  for (;;) {
    const a = pts[k];
    const b = pts[k + 1];
    const len = dist(a, b);
    const room = fwd ? (1 - t) * len : t * len;
    if (left <= room || (fwd ? k + 1 >= pts.length - 1 : k <= 0)) {
      const s = Math.min(left, room) / (len || 1);
      const tt = fwd ? t + s : t - s;
      return [a[0] + (b[0] - a[0]) * tt, a[1] + (b[1] - a[1]) * tt];
    }
    left -= room;
    if (fwd) {
      k++;
      t = 0;
    } else {
      k--;
      t = 1;
    }
  }
}

/** A road leaving a junction: which way (unit) and its half-width. */
interface Arm {
  dir: P;
  half: number;
  chain: Chain;
}

/** The arm from `at` to `to`, if it is long enough to have a direction. */
function arm(at: P, to: P, chain: Chain): Arm | null {
  const l = dist(at, to);
  return l > 1 ? { dir: [(to[0] - at[0]) / l, (to[1] - at[1]) / l], half: chain.half, chain } : null;
}

/** The point of a road's drawn edge nearest `p` (a point near that edge), as [x, z]. */
function edgeNear(c: Chain, p: P): P {
  const near = nearestOn(c, p[0], p[1]);
  const a = c.pts[near.seg];
  const b = c.pts[near.seg + 1];
  const q: P = [a[0] + (b[0] - a[0]) * near.u, a[1] + (b[1] - a[1]) * near.u];
  if (near.d < 1e-6) return p;
  return [q[0] + ((p[0] - q[0]) / near.d) * c.half, q[1] + ((p[1] - q[1]) / near.d) * c.half];
}

/** Where along a ray from `o` by unit `d` it crosses the segment a-b (its distance along the ray), or null. */
function rayHit(o: P, d: P, a: P, b: P): number | null {
  const ex = b[0] - a[0];
  const ez = b[1] - a[1];
  const den = cross(d[0], d[1], ex, ez);
  if (Math.abs(den) < 1e-9) return null;
  const wx = a[0] - o[0];
  const wz = a[1] - o[1];
  const s = cross(wx, wz, ex, ez) / den;
  const u = cross(wx, wz, d[0], d[1]) / den;
  return u >= -1e-6 && u <= 1 + 1e-6 ? s : null;
}

/** Where segments a-b and c-d cross (0 to 1 along each), or null. */
function segHit(a: P, b: P, c: P, d: P): [number, number] | null {
  const rx = b[0] - a[0];
  const rz = b[1] - a[1];
  const sx = d[0] - c[0];
  const sz = d[1] - c[1];
  const den = cross(rx, rz, sx, sz);
  if (Math.abs(den) < 1e-9) return null;
  const qx = c[0] - a[0];
  const qz = c[1] - a[1];
  const t = cross(qx, qz, sx, sz) / den;
  const u = cross(qx, qz, rx, rz) / den;
  return t >= 0 && t < 1 && u >= 0 && u < 1 ? [t, u] : null;
}

/** A chain's end as drawn: where its middle line stops, and its left and right corners. */
interface End {
  mid: P;
  left: P;
  right: P;
}

/**
 * The roads as drawn: a ribbon per chain and a filled corner between each
 * two roads leaving a junction.
 */
export function roadLayout(roads: readonly MapRoad[]): { ribbons: RoadRibbon[]; fans: RoadFan[] } {
  const chains = roadChains(roads);
  const junctions: { at: P; arms: Arm[] }[] = [];
  const ribbons: RoadRibbon[] = [];

  /** The end of chain `ci` at its start (`first`) or finish: on a road, run on to its middle and cut along it; free, drawn on by its half. */
  const endOf = (ci: number, first: boolean): End => {
    const c = chains[ci];
    const n = c.pts.length;
    const e = first ? c.pts[0] : c.pts[n - 1];
    const inner = first ? c.pts[1] : c.pts[n - 2];
    const len = dist(inner, e);
    const d: P = [(e[0] - inner[0]) / len, (e[1] - inner[1]) / len];
    // Left is a quarter turn from the way along, seen from above (the side +x is to when facing -z).
    const nl: P = [d[1], -d[0]];
    const flip = first ? -1 : 1;
    let best: { s: number; tan: P; on: Chain; at: P; seg: number; u: number } | null = null;
    for (let oi = 0; oi < chains.length; oi++) {
      if (oi === ci) continue;
      const o = chains[oi];
      const near = nearestOn(o, e[0], e[1]);
      if (near.d > o.half + ON_ROAD) continue;
      // Not where the other ends too: two chains meeting end to end make a corner, not a junction.
      const oEnd = (near.seg === 0 && near.u < 1e-3) || (near.seg === o.pts.length - 2 && near.u > 1 - 1e-3);
      if (oEnd) continue;
      for (let k = Math.max(1, near.seg - 3); k <= Math.min(o.pts.length - 1, near.seg + 4); k++) {
        const s = rayHit(e, d, o.pts[k - 1], o.pts[k]);
        if (s === null || s < -(o.half + ON_ROAD) - len + 0.5 || s > o.half + ON_ROAD) continue;
        if (best && Math.abs(s) >= Math.abs(best.s)) continue;
        const tl = dist(o.pts[k - 1], o.pts[k]);
        const tan: P = [(o.pts[k][0] - o.pts[k - 1][0]) / tl, (o.pts[k][1] - o.pts[k - 1][1]) / tl];
        const at: P = [e[0] + d[0] * s, e[1] + d[1] * s];
        best = { s, tan, on: o, at, seg: k - 1, u: dist(o.pts[k - 1], at) / tl };
      }
    }
    if (!best) {
      const mid: P = [e[0] + d[0] * c.half, e[1] + d[1] * c.half];
      const l: P = [mid[0] + nl[0] * c.half, mid[1] + nl[1] * c.half];
      const r: P = [mid[0] - nl[0] * c.half, mid[1] - nl[1] * c.half];
      return first ? { mid, left: r, right: l } : { mid, left: l, right: r };
    }
    // Each edge runs on to the other road's middle line: there, k along it from the end's middle.
    const { at, tan } = best;
    let sin = cross(tan[0], tan[1], d[0], d[1]);
    if (Math.abs(sin) < SHARPEST) sin = sin < 0 ? -SHARPEST : SHARPEST;
    const kl = (c.half * cross(nl[0], nl[1], d[0], d[1])) / sin;
    const l: P = [at[0] + tan[0] * kl, at[1] + tan[1] * kl];
    const r: P = [at[0] - tan[0] * kl, at[1] - tan[1] * kl];
    // The junction: this chain leaving back along itself, the other road both ways.
    const arms: Arm[] = [];
    const back = arm(at, walk(c, first ? 0 : n - 2, first ? 0 : 1, flip * -ARM), c);
    const on = best.on;
    const fwd = arm(at, walk(on, best.seg, best.u, ARM), on);
    const bwd = arm(at, walk(on, best.seg, best.u, -ARM), on);
    for (const a of [back, fwd, bwd]) if (a) arms.push(a);
    junctions.push({ at, arms });
    return first ? { mid: at, left: r, right: l } : { mid: at, left: l, right: r };
  };

  for (let ci = 0; ci < chains.length; ci++) {
    const c = chains[ci];
    const n = c.pts.length;
    const start = endOf(ci, true);
    const end = endOf(ci, false);
    const mid: P[] = [start.mid];
    const left: P[] = [start.left];
    const right: P[] = [start.right];
    for (let k = 1; k < n - 1; k++) {
      const a = c.pts[k - 1];
      const p = c.pts[k];
      const b = c.pts[k + 1];
      const d1 = unit(p[0] - a[0], p[1] - a[1]);
      const d2 = unit(b[0] - p[0], b[1] - p[1]);
      const n1: P = [d1[1], -d1[0]];
      const n2: P = [d2[1], -d2[0]];
      const m = unit(n1[0] + n2[0], n1[1] + n2[1]);
      // The mitre: as far out along the corner's bisector as keeps each edge c.half from its own stretch, but no more than twice that.
      const reach = Math.min(2 * c.half, c.half / Math.max(1e-6, m[0] * n1[0] + m[1] * n1[1]));
      mid.push(p);
      left.push([p[0] + m[0] * reach, p[1] + m[1] * reach]);
      right.push([p[0] - m[0] * reach, p[1] - m[1] * reach]);
    }
    mid.push(end.mid);
    left.push(end.left);
    right.push(end.right);
    ribbons.push({ half: c.half, mid, left, right });
  }

  // Where two chains cross part way along each.
  for (let ai = 0; ai < chains.length; ai++) {
    for (let bi = ai + 1; bi < chains.length; bi++) {
      const a = chains[ai];
      const b = chains[bi];
      for (let i = 1; i < a.pts.length; i++) {
        for (let j = 1; j < b.pts.length; j++) {
          const hit = segHit(a.pts[i - 1], a.pts[i], b.pts[j - 1], b.pts[j]);
          if (!hit) continue;
          const at: P = [
            a.pts[i - 1][0] + (a.pts[i][0] - a.pts[i - 1][0]) * hit[0],
            a.pts[i - 1][1] + (a.pts[i][1] - a.pts[i - 1][1]) * hit[0],
          ];
          // An end run on to a road is that junction already.
          if (junctions.some((jn) => dist(jn.at, at) < a.half + b.half + 2)) continue;
          const arms: Arm[] = [];
          for (const x of [
            arm(at, walk(a, i - 1, hit[0], ARM), a),
            arm(at, walk(a, i - 1, hit[0], -ARM), a),
            arm(at, walk(b, j - 1, hit[1], ARM), b),
            arm(at, walk(b, j - 1, hit[1], -ARM), b),
          ]) {
            if (x) arms.push(x);
          }
          junctions.push({ at, arms });
        }
      }
    }
  }

  const fans: RoadFan[] = [];
  for (const jn of junctions) fans.push(...junctionFans(jn.at, jn.arms));
  return { ribbons, fans };
}

/** The filled corners between each two neighbouring arms of a junction at `at`. */
function junctionFans(at: P, arms: Arm[]): RoadFan[] {
  const sorted = arms.map((a) => ({ ...a, angle: Math.atan2(a.dir[1], a.dir[0]) })).sort((p, q) => p.angle - q.angle);
  const out: RoadFan[] = [];
  for (let k = 0; k < sorted.length; k++) {
    const i = sorted[k];
    const j = sorted[(k + 1) % sorted.length];
    let gap = j.angle - i.angle;
    if (gap <= 0) gap += 2 * Math.PI;
    if (gap > WIDEST || gap < 0.05) continue;
    const fan = corner(at, i, j, gap);
    if (fan) out.push(fan);
  }
  return out;
}

/**
 * The fill between arm `i` and arm `j`, `gap` rad on from it (turning from
 * +x towards +z): the corner their edges make, rounded with a curve.
 */
function corner(at: P, i: Arm, j: Arm, gap: number): RoadFan | null {
  // Arm i's side towards j, and arm j's side towards i.
  const ni: P = [-i.dir[1], i.dir[0]];
  const nj: P = [j.dir[1], -j.dir[0]];
  /** Where the two edges, each `inset` m inside its road, meet. */
  const meet = (inset: number): P | null => {
    const pi: P = [at[0] + ni[0] * (i.half - inset), at[1] + ni[1] * (i.half - inset)];
    const pj: P = [at[0] + nj[0] * (j.half - inset), at[1] + nj[1] * (j.half - inset)];
    const den = cross(i.dir[0], i.dir[1], j.dir[0], j.dir[1]);
    if (Math.abs(den) < 1e-9) return null;
    const s = cross(pj[0] - pi[0], pj[1] - pi[1], j.dir[0], j.dir[1]) / den;
    return [pi[0] + i.dir[0] * s, pi[1] + i.dir[1] * s];
  };
  const c = meet(0);
  const cIn = meet(FILLET_INSET);
  if (!c || !cIn) return null;
  const half = gap / 2;
  const reach = Math.min(FILLET_REACH, FILLET / Math.tan(half));
  const radius = reach * Math.tan(half);
  const ti: P = [c[0] + i.dir[0] * reach, c[1] + i.dir[1] * reach];
  const tj: P = [c[0] + j.dir[0] * reach, c[1] + j.dir[1] * reach];
  const bis = unit(i.dir[0] + j.dir[0], i.dir[1] + j.dir[1]);
  const o: P = [c[0] + bis[0] * (radius / Math.sin(half)), c[1] + bis[1] * (radius / Math.sin(half))];
  const a0 = Math.atan2(ti[1] - o[1], ti[0] - o[0]);
  let a1 = Math.atan2(tj[1] - o[1], tj[0] - o[0]);
  // The short way round, the side towards the corner: it sweeps pi less the gap.
  let sweep = a1 - a0;
  while (sweep > Math.PI) sweep -= 2 * Math.PI;
  while (sweep < -Math.PI) sweep += 2 * Math.PI;
  a1 = a0 + sweep;
  // Each end of the curve onto its road's edge as drawn: the arms are straight, the roads may bend away or towards the corner.
  const shift = (t: P, a: Arm): P => {
    const e = edgeNear(a.chain, t);
    const d: P = [e[0] - t[0], e[1] - t[1]];
    return Math.hypot(d[0], d[1]) < 1.5 ? d : [0, 0];
  };
  const si = shift(ti, i);
  const sj = shift(tj, j);
  const steps = Math.max(2, Math.ceil((Math.abs(sweep) * radius) / ARC_CHORD));
  const rim: P[] = [[ti[0] + si[0] - ni[0] * FILLET_INSET, ti[1] + si[1] - ni[1] * FILLET_INSET]];
  for (let s = 0; s <= steps; s++) {
    const t = s / steps;
    const a = a0 + (a1 - a0) * t;
    rim.push([o[0] + Math.cos(a) * radius + si[0] + (sj[0] - si[0]) * t, o[1] + Math.sin(a) * radius + si[1] + (sj[1] - si[1]) * t]);
  }
  rim.push([tj[0] + sj[0] - nj[0] * FILLET_INSET, tj[1] + sj[1] - nj[1] * FILLET_INSET]);
  return { centre: cIn, rim };
}

function dist(a: readonly number[], b: readonly number[]): number {
  return Math.hypot(a[0] - b[0], a[1] - b[1]);
}

function cross(ax: number, az: number, bx: number, bz: number): number {
  return ax * bz - az * bx;
}

function unit(x: number, z: number): P {
  const l = Math.hypot(x, z) || 1;
  return [x / l, z / l];
}
