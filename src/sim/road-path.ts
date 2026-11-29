/**
 * A road as a line a vehicle follows (F5.16, docs/escort-map.md): straight
 * legs between waypoints, each corner rounded into an arc, measured by how
 * far along it a point is. The convoy's trucks drive along it (src/sim/escort.ts)
 * and the escort's map draws it (src/sim/maps/escort.ts). Kept as a
 * polyline sampled finely round the arcs, so where a point is along it,
 * and the point at a distance along it, are a short walk.
 *
 * Engine-free; imports nothing, so a map module can build one with no cycle.
 *
 * World space as src/sim/terrain.ts: +X east, -Z north, m. Headings as the
 * tank's: 0 faces -z (north), positive turns left.
 */

/** A point along a road: where (x, z), which way it runs there (heading, rad) and how far along it is (s, m). */
export interface RoadPoint {
  x: number;
  z: number;
  heading: number;
  s: number;
}

/** The arcs are sampled in chords about this long, m: a corner of 60 m radius in 5 m steps looks round. */
const ARC_STEP = 5;

export class RoadPath {
  /** The polyline: x, z and distance along at each of its points. */
  readonly xs: readonly number[];
  readonly zs: readonly number[];
  readonly ss: readonly number[];
  readonly length: number;

  /**
   * The road through `points` in order, each corner rounded with radius
   * `radius` m (or less, where the legs either side are too short for it).
   */
  constructor(points: readonly (readonly [number, number])[], radius: number) {
    const xs: number[] = [points[0][0]];
    const zs: number[] = [points[0][1]];
    for (let k = 1; k < points.length - 1; k++) {
      const [px, pz] = points[k - 1];
      const [cx, cz] = points[k];
      const [nx, nz] = points[k + 1];
      const inLen = Math.hypot(cx - px, cz - pz);
      const outLen = Math.hypot(nx - cx, nz - cz);
      const ux = (cx - px) / inLen;
      const uz = (cz - pz) / inLen;
      const vx = (nx - cx) / outLen;
      const vz = (nz - cz) / outLen;
      const turn = Math.acos(Math.max(-1, Math.min(1, ux * vx + uz * vz)));
      if (turn < 1e-6) {
        xs.push(cx);
        zs.push(cz);
        continue;
      }
      // The arc touches each leg this far from the corner; no more than half the shorter leg.
      const reach = Math.min(radius * Math.tan(turn / 2), inLen / 2, outLen / 2);
      const r = reach / Math.tan(turn / 2);
      const ax = cx - ux * reach;
      const az = cz - uz * reach;
      // The arc's middle is to the side the road turns to.
      const cross = ux * vz - uz * vx;
      const side = cross > 0 ? 1 : -1;
      const ox = ax + -uz * side * r;
      const oz = az + ux * side * r;
      const n = Math.max(1, Math.ceil((r * turn) / ARC_STEP));
      for (let i = 0; i <= n; i++) {
        const a = (side * turn * i) / n;
        const rx = ax - ox;
        const rz = az - oz;
        xs.push(ox + rx * Math.cos(a) - rz * Math.sin(a));
        zs.push(oz + rx * Math.sin(a) + rz * Math.cos(a));
      }
    }
    const last = points[points.length - 1];
    xs.push(last[0]);
    zs.push(last[1]);
    const ss: number[] = [0];
    for (let k = 1; k < xs.length; k++) ss.push(ss[k - 1] + Math.hypot(xs[k] - xs[k - 1], zs[k] - zs[k - 1]));
    this.xs = xs;
    this.zs = zs;
    this.ss = ss;
    this.length = ss[ss.length - 1];
  }

  /** The point `s` m along the road, into `out`; off either end it stands at that end, facing along it. */
  at(s: number, out: RoadPoint = { x: 0, z: 0, heading: 0, s: 0 }): RoadPoint {
    const { xs, zs, ss } = this;
    const t = Math.min(this.length, Math.max(0, s));
    // The segment holding t: a binary search over the distances along.
    let lo = 0;
    let hi = ss.length - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (ss[mid] <= t) lo = mid;
      else hi = mid;
    }
    const leg = ss[hi] - ss[lo] || 1;
    const u = (t - ss[lo]) / leg;
    const dx = xs[hi] - xs[lo];
    const dz = zs[hi] - zs[lo];
    out.x = xs[lo] + dx * u;
    out.z = zs[lo] + dz * u;
    out.heading = Math.atan2(-dx, -dz);
    out.s = t;
    return out;
  }

  /**
   * How far along the road the point nearest (x, z) is, m. Where two parts
   * of the road are equally near, the first. Allocates nothing.
   */
  nearest(x: number, z: number): number {
    const { xs, zs, ss } = this;
    let best = Infinity;
    let bestS = 0;
    for (let k = 1; k < xs.length; k++) {
      const ax = xs[k - 1];
      const az = zs[k - 1];
      const dx = xs[k] - ax;
      const dz = zs[k] - az;
      const len2 = dx * dx + dz * dz;
      const u = len2 > 0 ? Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / len2)) : 0;
      const ex = ax + dx * u - x;
      const ez = az + dz * u - z;
      const d2 = ex * ex + ez * ez;
      if (d2 < best) {
        best = d2;
        bestS = ss[k - 1] + (ss[k] - ss[k - 1]) * u;
      }
    }
    return bestS;
  }

  /** How far (x, z) is from the road's middle line, m. */
  offset(x: number, z: number): number {
    const p = this.at(this.nearest(x, z), scratch);
    return Math.hypot(p.x - x, p.z - z);
  }

  /** The road's polyline from `from` to `to` m along it, as its points (the ends cut to those distances). */
  between(from: number, to: number): [number, number][] {
    const out: [number, number][] = [];
    const a = this.at(from, { x: 0, z: 0, heading: 0, s: 0 });
    out.push([a.x, a.z]);
    for (let k = 0; k < this.ss.length; k++) if (this.ss[k] > from && this.ss[k] < to) out.push([this.xs[k], this.zs[k]]);
    const b = this.at(to, { x: 0, z: 0, heading: 0, s: 0 });
    out.push([b.x, b.z]);
    return out;
  }
}

const scratch: RoadPoint = { x: 0, z: 0, heading: 0, s: 0 };

/** The point `side` m to the right of road point `p` (facing along it), into `out` [x, z]. */
export function rightOf(p: Readonly<RoadPoint>, side: number, out: [number, number]): [number, number] {
  // Forward is (-sin h, -cos h); right is forward turned a quarter clockwise seen from above: (cos h, -sin h).
  out[0] = p.x + Math.cos(p.heading) * side;
  out[1] = p.z - Math.sin(p.heading) * side;
  return out;
}
