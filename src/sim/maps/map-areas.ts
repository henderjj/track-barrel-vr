/**
 * The sums behind a map's flat areas and reliefs (src/sim/maps/map-def.ts):
 * how far a point is outside each, and how high a relief stands there.
 * Pure functions of their arguments, the map's tile given explicitly
 * (null for a finite map, which doesn't repeat), so the ground builder
 * (src/sim/terrain.ts) and a map's own module (its obstacle rules) share
 * them with no cycle. Each sum is written exactly as the ground was built
 * before maps (F5.12), so the training map's heights come out bit for bit
 * the same (test/map-hash.test.ts).
 */

import type { Bends, FlatArea, MapLine, Relief } from './map-def.js';

/** A coordinate less whole tiles, in [-tile/2, tile/2]; unchanged on a finite map (tile null). */
export function wrapBy(v: number, tile: number | null): number {
  return tile === null ? v : v - tile * Math.round(v / tile);
}

/** 0 below 0, 1 above 1, a smoothstep between. */
export function smooth(t: number): number {
  const c = t < 0 ? 0 : t > 1 ? 1 : t;
  return c * c * (3 - 2 * c);
}

/** 1 within [from, to], falling straight to 0 `fade` beyond each end. */
export function plateau(v: number, from: number, to: number, fade: number): number {
  const out = v < from ? from - v : v > to ? v - to : 0;
  return Math.max(0, 1 - out / fade);
}

/**
 * A relief's bends or swell (map-def.ts, Bends) at `along`: a cubic
 * (Catmull-Rom, its tangents from each point's neighbours, level at the
 * ends) through the points, and the first or last point's value beyond
 * them.
 */
export function bendAt(points: Bends, along: number): number {
  const n = points.length;
  if (along <= points[0][0]) return points[0][1];
  if (along >= points[n - 1][0]) return points[n - 1][1];
  let i = 1;
  while (points[i][0] < along) i++;
  const [a0, v0] = points[i - 1];
  const [a1, v1] = points[i];
  const span = a1 - a0;
  const t = (along - a0) / span;
  // Each point's slope (value per m) from its neighbours, level at the ends.
  const m0 = i - 1 > 0 ? (v1 - points[i - 2][1]) / (a1 - points[i - 2][0]) : 0;
  const m1 = i + 1 < n ? (points[i + 1][1] - v0) / (points[i + 1][0] - a0) : 0;
  const t2 = t * t;
  const t3 = t2 * t;
  return (2 * t3 - 3 * t2 + 1) * v0 + (t3 - 2 * t2 + t) * span * m0 + (-2 * t3 + 3 * t2) * v1 + (t3 - t2) * span * m1;
}

/** A ridge's crest's z at x (its `crest`, wound by its bends), the map's tile given for x. */
export function crestOf(h: Extract<Relief, { kind: 'ridge' }>, x: number): number {
  return h.bends ? h.crest + bendAt(h.bends, x) : h.crest;
}

/** Line `l`'s direction from its start, (x, z): `bearing` clockwise from north (-z). */
export function laneDirection(l: { bearing: number }, out: [number, number]): [number, number] {
  out[0] = Math.sin(l.bearing);
  out[1] = -Math.cos(l.bearing);
  return out;
}

/** How far (x, z) is outside the rectangle, m (0 inside), from its nearest copy. */
export function outsideRect(r: { west: number; east: number; north: number; south: number }, x: number, z: number, tile: number | null): number {
  const midX = (r.west + r.east) / 2;
  const midZ = (r.north + r.south) / 2;
  const dx = Math.max(0, Math.abs(wrapBy(x - midX, tile)) - (r.east - r.west) / 2);
  const dz = Math.max(0, Math.abs(wrapBy(z - midZ, tile)) - (r.south - r.north) / 2);
  return Math.hypot(dx, dz);
}

const dir: [number, number] = [0, 0];

/** The box round each set of lines, cached (a winding river has well over a hundred stretches). */
const boxes = new WeakMap<readonly MapLine[], { west: number; east: number; north: number; south: number }>();
function boxOf(lines: readonly MapLine[]): { west: number; east: number; north: number; south: number } {
  let box = boxes.get(lines);
  if (box) return box;
  box = { west: Infinity, east: -Infinity, north: Infinity, south: -Infinity };
  for (const l of lines) {
    const [fx, fz] = laneDirection(l, dir);
    for (const [x, z] of [[l.x, l.z], [l.x + fx * l.length, l.z + fz * l.length]]) {
      box.west = Math.min(box.west, x);
      box.east = Math.max(box.east, x);
      box.north = Math.min(box.north, z);
      box.south = Math.max(box.south, z);
    }
  }
  boxes.set(lines, box);
  return box;
}

/**
 * How far (x, z) is from the nearest of the lines (between its start and
 * its end), m, each taken at its copy nearest the line's middle. On a
 * finite map (no tile), a point more than `reach` m from the box round
 * them all gets its distance from that box instead, a quick answer no
 * nearer than the true one.
 */
export function linesOffset(lines: readonly MapLine[], x: number, z: number, tile: number | null, reach = Infinity): number {
  if (tile === null && reach < Infinity) {
    const b = boxOf(lines);
    const out = Math.hypot(Math.max(0, b.west - x, x - b.east), Math.max(0, b.north - z, z - b.south));
    if (out > reach) return out;
  }
  let best = Infinity;
  for (const l of lines) {
    const [fx, fz] = laneDirection(l, dir);
    // From the start, taking the copy nearest the line's middle (a line may be longer than half a tile).
    const half = l.length / 2;
    const dx = wrapBy(x - l.x - fx * half, tile) + fx * half;
    const dz = wrapBy(z - l.z - fz * half, tile) + fz * half;
    const along = Math.min(l.length, Math.max(0, dx * fx + dz * fz));
    const off = Math.hypot(dx - fx * along, dz - fz * along);
    best = Math.min(best, off);
  }
  return best;
}

/** How far (x, z) is outside a ridge's footprint (its slopes and fading ends), m (0 on it). */
export function outsideRidge(h: Extract<Relief, { kind: 'ridge' }>, x: number, z: number, tile: number | null): number {
  const wx = wrapBy(x, tile);
  const dz = wrapBy(z - crestOf(h, wx), tile);
  if (h.round) {
    // Outside the rounded footprint, near enough: how far out it is in its own scale, times its shortest reach.
    const u = Math.hypot(dz < 0 ? dz / h.ahead : dz / h.behind, Math.max(0, h.west - wx, wx - h.east) / h.fade);
    return Math.max(0, u - 1) * Math.min(h.fade, dz < 0 ? h.ahead : h.behind);
  }
  const ox = Math.max(0, h.west - h.fade - wx, wx - h.east - h.fade);
  const oz = Math.max(0, -dz - h.ahead, dz - h.behind);
  return Math.hypot(ox, oz);
}

/** How far (x, z) is outside a flat area's flat part, m (0 inside). */
export function outsideFlat(f: FlatArea, x: number, z: number, tile: number | null): number {
  switch (f.kind) {
    case 'circle':
      return Math.hypot(wrapBy(x - f.x, tile), wrapBy(z - f.z, tile)) - f.radius;
    case 'strip':
      return Math.abs(wrapBy((f.axis === 'x' ? x : z) - f.at, tile)) - f.half;
    case 'rect':
      return outsideRect(f, x, z, tile);
    case 'lines':
      return Math.max(0, linesOffset(f.lines, x, z, tile, f.half + f.blend) - f.half);
  }
}

/** How far up a rim (a finite map's edge, F5.13) (x, z) is: 0 inside it, rising to 1 at the map's edge and beyond. */
export function rimRise(r: Extract<Relief, { kind: 'rim' }>, x: number, z: number): number {
  const d = Math.max(Math.abs(x), Math.abs(z));
  return smooth((d - (r.half - r.inset)) / r.inset);
}

/** How high relief `r` stands at (x, z), m (negative for a groove). */
export function reliefHeight(r: Relief, x: number, z: number, tile: number | null): number {
  if (r.kind === 'rim') {
    const d = Math.max(Math.abs(x), Math.abs(z));
    if (d <= r.half - r.inset) return 0;
    if (d <= r.half) return r.height * smooth((d - (r.half - r.inset)) / r.inset);
    // Beyond the edge: low hills, two crossed waves, growing from nothing at the edge.
    const grow = smooth((d - r.half) / r.hillsOver);
    const wave = 0.5 + 0.25 * Math.sin(x / 83) + 0.25 * Math.sin(z / 61 + x / 197);
    return r.height + r.hills * grow * wave;
  }
  if (r.kind === 'ridge') {
    const wx = wrapBy(x, tile);
    const dz = wrapBy(z - crestOf(r, wx), tile);
    // North of the crest (-z) is the forward slope.
    const across = dz < 0 ? -dz / r.ahead : dz / r.behind;
    // Rounded ends: the slope's share and the end's run together (an ellipse's quarter beyond each end).
    const u = r.round ? Math.hypot(across, Math.max(0, r.west - wx, wx - r.east) / r.fade) : across;
    if (u >= 1) return 0;
    const along = r.round ? 1 : plateau(wx, r.west, r.east, r.fade);
    if (along <= 0) return 0;
    const t = 1 - u;
    const swell = r.swell ? bendAt(r.swell, wx) : 1;
    return r.height * swell * t * t * (3 - 2 * t) * along;
  }
  if (r.kind === 'channel') {
    const d = linesOffset(r.lines, x, z, tile, r.half);
    return d >= r.half ? 0 : -r.depth * (1 - d / r.half);
  }
  const wx = wrapBy(x, tile);
  const wz = wrapBy(z, tile);
  const along = r.across === 'x' ? wz : wx;
  const off = Math.abs((r.across === 'x' ? wx : wz) - r.at - (r.bends ? bendAt(r.bends, along) : 0));
  // Rounded ends: the cross-section and the end's run together, as a ridge's.
  const d = r.round ? r.half * Math.hypot(off / r.half, Math.max(0, r.from - along, along - r.to) / r.fade) : off;
  if (d >= r.half) return 0;
  const swell = r.swell ? bendAt(r.swell, along) : 1;
  const ends = r.round ? 1 : plateau(along, r.from, r.to, r.fade);
  if (r.kind === 'bump') return r.height * swell * 0.5 * (1 + Math.cos((Math.PI * d) / r.half)) * ends;
  return -(r.depth * swell * (1 - d / r.half) * ends);
}
