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

import { block, type Bends, type EdgeWiggle, type FlatArea, type MapLine, type Obstacle, type Relief, type SlopeShape } from './map-def.js';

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
export function outsideRect(
  r: { west: number; east: number; north: number; south: number },
  x: number,
  z: number,
  tile: number | null,
): number {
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
    for (const [x, z] of [
      [l.x, l.z],
      [l.x + fx * l.length, l.z + fz * l.length],
    ]) {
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
  // Squared until the end, indexed and without Math.hypot: the ground's height asks this for every road, so it runs
  // thousands of times a second, and those made garbage on every line (docs/perf-tools.md).
  let best = Infinity;
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    laneDirection(l, dir);
    const fx = dir[0];
    const fz = dir[1];
    // From the start, taking the copy nearest the line's middle (a line may be longer than half a tile).
    const half = l.length / 2;
    const dx = wrapBy(x - l.x - fx * half, tile) + fx * half;
    const dz = wrapBy(z - l.z - fz * half, tile) + fz * half;
    const along = Math.min(l.length, Math.max(0, dx * fx + dz * fz));
    const ox = dx - fx * along;
    const oz = dz - fz * along;
    best = Math.min(best, ox * ox + oz * oz);
  }
  return Math.sqrt(best);
}

const near: [number, number] = [0, 0];

/**
 * How far (x, z) is from the nearest of the lines, m, and how far along
 * them its nearest point is from the first line's start, m (the lines
 * taken one after another, as a winding river's stretches are), into
 * `out` [offset, along]. On a finite map only. A point more than `reach` m
 * from the box round them gets [its distance from the box, 0].
 */
export function linesNearest(lines: readonly MapLine[], x: number, z: number, reach: number, out: [number, number]): [number, number] {
  const b = boxOf(lines);
  const outside = Math.hypot(Math.max(0, b.west - x, x - b.east), Math.max(0, b.north - z, z - b.south));
  if (outside > reach) {
    out[0] = outside;
    out[1] = 0;
    return out;
  }
  let best = Infinity;
  let bestAlong = 0;
  let start = 0;
  for (const l of lines) {
    const [fx, fz] = laneDirection(l, dir);
    const dx = x - l.x;
    const dz = z - l.z;
    const along = Math.min(l.length, Math.max(0, dx * fx + dz * fz));
    const off = Math.hypot(dx - fx * along, dz - fz * along);
    if (off < best) {
      best = off;
      bestAlong = start + along;
    }
    start += l.length;
  }
  out[0] = best;
  out[1] = bestAlong;
  return out;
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

/** A point `d` m out from the middle on side `side` (0 north, 1 east, 2 south, 3 west), `along` m along it (clockwise), into `out`. */
export function onSide(side: number, d: number, along: number, out: [number, number] = [0, 0]): [number, number] {
  switch (side) {
    case 0:
      out[0] = along;
      out[1] = -d;
      break;
    case 1:
      out[0] = d;
      out[1] = along;
      break;
    case 2:
      out[0] = -along;
      out[1] = d;
      break;
    default:
      out[0] = -d;
      out[1] = -along;
  }
  return out;
}

/** The wiggle's four waves: wavelength, m, and share of the amplitude (their lengths no simple ratio of each other, so the line never repeats). */
const WIGGLE_WAVES = [
  [530, 0.5],
  [270, 0.3],
  [130, 0.14],
  [61, 0.06],
] as const;

/**
 * How far in a winding edge stands on side `side`, `along` m along it (as
 * onSide), from a straight line `line` m out from the middle, m (F5.15):
 * the waves' 0 to 2 × the amplitude, and towards the corners the line
 * curving in on a circle of the wiggle's `corner` radius, to `corner` m in
 * at the straight lines' corner and beyond; 0 with no wiggle.
 */
export function edgeInset(w: EdgeWiggle | undefined, line: number, side: number, along: number): number {
  if (w === undefined) return 0;
  return cornerInset(w, line, along) + waveInset(w, side, along);
}

/** The corner's part of edgeInset: how far a winding line has curved in towards a corner, m (no sines, so cheap). */
function cornerInset(w: EdgeWiggle, line: number, along: number): number {
  const r = w.corner;
  const into = Math.min(r, Math.abs(along) - (line - r));
  return into > 0 ? r - Math.sqrt(r * r - into * into) : 0;
}

/** The waves' part of edgeInset, 0 to 2 × the amplitude. */
function waveInset(w: EdgeWiggle, side: number, along: number): number {
  let s = 1;
  for (let k = 0; k < WIGGLE_WAVES.length; k++) {
    const [length, share] = WIGGLE_WAVES[k];
    // Phases from the seed, the side and the wave, spread round the circle.
    const phase = ((w.seed * 0.618034 + (w.halfTurn ? side % 2 : side) * 0.381966 + k * 0.236068) % 1) * 2 * Math.PI;
    s += share * Math.sin((2 * Math.PI * along) / length + phase);
  }
  return w.amplitude * s;
}

/**
 * How far past a winding line `line` m out on side `side` a point `d` m
 * out and `along` m along it stands, m (negative inside). Inside by more
 * than the waves can bring the line in, it gives a bound without working
 * out the waves: the ground's sums ask at every point, and without this
 * the ambush ground's ran four times as slow as the biathlon ground's.
 */
export function pastSide(w: EdgeWiggle, line: number, side: number, d: number, along: number): number {
  const bound = d - line + cornerInset(w, line, along) + 2 * w.amplitude;
  if (bound <= 0) return bound;
  return bound - 2 * w.amplitude + waveInset(w, side, along);
}

/** The most a winding edge stands in from its straight line anywhere, m: the waves' most and the corner's. */
export function edgeInsetMost(w: EdgeWiggle | undefined): number {
  return w === undefined ? 0 : 2 * w.amplitude + w.corner;
}

/**
 * Whether (x, z) is past the line `inside` m in from the border of a square
 * of half-side `half`, the line winding in by edgeInset on each side, with
 * `margin` m more to spare: the edge's line, the obstacles' rule.
 */
export function pastEdgeLine(half: number, inside: number, w: EdgeWiggle | undefined, x: number, z: number, margin = 0): boolean {
  const line = half - inside - margin;
  if (Math.max(Math.abs(x), Math.abs(z)) <= line - edgeInsetMost(w)) return false;
  if (w === undefined) return true;
  return (
    pastSide(w, line, 0, -z, x) > 0 || pastSide(w, line, 1, x, z) > 0 || pastSide(w, line, 2, z, -x) > 0 || pastSide(w, line, 3, -x, -z) > 0
  );
}

/**
 * A finite map's edge line (F5.13, winding since F5.15): invisible 'edge'
 * obstacles 6 m deep all round, their inner faces `barrier` m in from the
 * border of a map of side `size` and as far again as the wiggle brings the
 * woods in, in pieces turned along the line, each side run on past
 * the corner into the next side's woods so no gap opens there. Drawn as
 * the woods' first trees rather than by themselves. In 8 m pieces, so
 * they follow the corners' curves closely where they turn sharply.
 */
export function windingEdgeLine(size: number, barrier: number, w: EdgeWiggle): Obstacle[] {
  const out: Obstacle[] = [];
  const half = size / 2;
  const line = half - barrier;
  const reach = line + 2 * w.amplitude + 10;
  const step = 8;
  const a: [number, number] = [0, 0];
  const b: [number, number] = [0, 0];
  for (let side = 0; side < 4; side++) {
    for (let s = -reach; s < reach; s += step) {
      onSide(side, line - edgeInset(w, line, side, s) + 3, s, a);
      onSide(side, line - edgeInset(w, line, side, s + step) + 3, s + step, b);
      const dx = b[0] - a[0];
      const dz = b[1] - a[1];
      out.push(block('edge', (a[0] + b[0]) / 2, (a[1] + b[1]) / 2, Math.hypot(dx, dz) / 2 + 1, 3, Math.atan2(-dz, dx), 12));
    }
  }
  return out;
}

/** How far up a rim (a finite map's edge, F5.13) (x, z) is: 0 inside it, rising to 1 at the map's edge and beyond; with a wiggle, rising behind the winding line (F5.15). */
export function rimRise(r: Extract<Relief, { kind: 'rim' }>, x: number, z: number): number {
  if (r.wiggle === undefined) {
    const d = Math.max(Math.abs(x), Math.abs(z));
    return smooth((d - (r.half - r.inset)) / r.inset);
  }
  const from = r.half - r.inset;
  const w = r.wiggle;
  if (Math.max(Math.abs(x), Math.abs(z)) <= from - edgeInsetMost(w)) return 0;
  const past = Math.max(pastSide(w, from, 0, -z, x), pastSide(w, from, 1, x, z), pastSide(w, from, 2, z, -x), pastSide(w, from, 3, -x, -z));
  return smooth(past / r.inset);
}

/** The share of a ridge's height `d` m down a slope drawn to `shape` (straight lines between its points). */
export function shapeAt(shape: SlopeShape, d: number): number {
  if (d <= shape[0][0]) return shape[0][1];
  for (let i = 1; i < shape.length; i++) {
    const [d1, h1] = shape[i];
    if (d <= d1) {
      const [d0, h0] = shape[i - 1];
      return h0 + ((h1 - h0) * (d - d0)) / (d1 - d0);
    }
  }
  return shape[shape.length - 1][1];
}

/** How high relief `r` stands at (x, z), m (negative for a groove). */
export function reliefHeight(r: Relief, x: number, z: number, tile: number | null): number {
  if (r.kind === 'rim') {
    const d = Math.max(Math.abs(x), Math.abs(z));
    if (d <= r.half - r.inset - edgeInsetMost(r.wiggle)) return 0;
    if (d <= r.half) return r.height * rimRise(r, x, z);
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
    const share = dz >= 0 && r.behindShape ? shapeAt(r.behindShape, u * r.behind) : t * t * (3 - 2 * t);
    return r.height * swell * share * along;
  }
  if (r.kind === 'channel') {
    if (r.swell) {
      linesNearest(r.lines, x, z, r.half, near);
      return near[0] >= r.half ? 0 : -r.depth * bendAt(r.swell, near[1]) * (1 - near[0] / r.half);
    }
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
