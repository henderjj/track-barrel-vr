/**
 * The ground every mode drives on (F1.4, F1.7; a builder for any map since
 * F5.12, docs/map-framework.md): the active map's height field and the
 * obstacles standing on it, shared by the drawn model
 * (src/scene-assets/terrain.scene-asset.ts), the drive simulation
 * (src/sim/tank-drive.ts) and the tests. It knows no mode: the start field,
 * the roads' corridors, the course, the hills and the obstacles' rules are
 * the map's (src/sim/maps/), and the ground is built from whichever map is
 * active (src/sim/maps/active-map.ts). Engine-free and deterministic, so
 * every page and both realms build the same ground.
 *
 * World space: metres, +X east, -Z the tank's starting heading, y up. A
 * map that repeats (the training area) repeats every TILE metres in x and
 * z, so a drive of any length stays on it: the model is drawn three tiles
 * across and moved by the tank's position less whole tiles (wrapTile), as
 * in spike S2. On a finite map wrapTile changes nothing.
 *
 * TILE, CELL and OBSTACLES are live: they change when the map does, and an
 * importer always reads the active map's.
 *
 * Heights are relative to the ground at the start, which is GROUND_Y
 * below the hull floor (src/sim/cabin.ts).
 */

import { activeMap, onMapChange } from './maps/active-map.js';
import { outsideFlat, outsideRidge, reliefHeight, rimRise, smooth, wrapBy } from './maps/map-areas.js';
import type { FlatArea, MapDef, Obstacle, Relief, Wave } from './maps/map-def.js';
import { block, rock } from './maps/map-def.js';
import { rng } from './random.js';
import { sceneryLayout, type SceneryLayout } from './scenery.js';

export type { Obstacle, ObstacleKind } from './maps/map-def.js';

/** The active map's side, m: the ground repeats every TILE metres in x and z if the map repeats. */
export let TILE = activeMap().size;
/** Spacing of the height field's samples, m. The drawn ground and groundHeight share it, so the tracks sit on what is drawn. */
export let CELL = activeMap().ground.cell;

/** The tile wrapTile wraps by: the map's side if it repeats, null if it is finite. */
let tile: number | null = null;
let waves: readonly Wave[] = [];
let flats: readonly FlatArea[] = [];
let reliefs: readonly Relief[] = [];
/** The reliefs the waves are smoothed round (a ridge's `blend`). */
let smoothed: readonly Extract<Relief, { kind: 'ridge' }>[] = [];
/** A finite map's edge (F5.13): the waves die away as its ground rises. */
let rims: readonly Extract<Relief, { kind: 'rim' }>[] = [];
let waveStep = 0;

/** A world coordinate less whole tiles, in [-TILE/2, TILE/2] on a map that repeats; unchanged on a finite map. */
export function wrapTile(v: number): number {
  return wrapBy(v, tile);
}

/** How much of the waves show at (x, z): 0 on the map's flat areas, 1 out in the rolling ground. */
export function roughness(x: number, z: number): number {
  let r = 1;
  for (const f of flats) r *= smooth(outsideFlat(f, x, z, tile) / f.blend);
  for (const h of smoothed) r *= smooth(outsideRidge(h, x, z, tile) / h.blend);
  for (const e of rims) r *= 1 - rimRise(e, x, z);
  return r;
}

/**
 * Corner heights already worked out, for corners within CACHE_HALF of the
 * middle each way (NaN until first asked for): the drive, the sights and
 * the enemies ask for the same few corners again and again, and working one
 * out walks every wave, flat area and relief. Filled lazily, so a value is
 * exactly what cornerHeight works out.
 */
let cache = new Float64Array(0);
let cacheHalf = 0;
let cacheSide = 0;

/** The height field's sample at grid corner (ix, iz), m: the waves, smoothed where the map is flat, and the map's reliefs on top. */
export function cornerHeight(ix: number, iz: number): number {
  const cx = ix + cacheHalf;
  const cz = iz + cacheHalf;
  if (cx >= 0 && cz >= 0 && cx < cacheSide && cz < cacheSide) {
    const k = cz * cacheSide + cx;
    const h = cache[k];
    if (h === h) return h;
    return (cache[k] = workOutCorner(ix, iz));
  }
  return workOutCorner(ix, iz);
}

function workOutCorner(ix: number, iz: number): number {
  return fieldHeight(ix * CELL, iz * CELL);
}

/**
 * The height field's own height at any point (x, z), m, not joined into
 * the grid's triangles: at a grid corner it is cornerHeight. The low
 * hills drawn beyond a finite map's edge (F5.13) are sampled from it on a
 * coarser grid of their own.
 */
export function fieldHeight(x: number, z: number): number {
  let h = 0;
  for (const [a, kx, kz, phase] of waves) {
    h += a * Math.sin(phase === undefined ? waveStep * (kx * x + kz * z) : waveStep * (kx * x + kz * z) + phase);
  }
  h *= roughness(x, z);
  for (const r of reliefs) h += reliefHeight(r, x, z, tile);
  return h;
}

/**
 * Ground height at (x, z), m: the height field's samples joined into
 * triangles, each cell split along the diagonal from its (-x, -z) corner to
 * its (+x, +z) corner, exactly as the drawn ground is.
 */
export function groundHeight(x: number, z: number): number {
  const gx = x / CELL;
  const gz = z / CELL;
  const ix = Math.floor(gx);
  const iz = Math.floor(gz);
  const u = gx - ix;
  const v = gz - iz;
  const h00 = cornerHeight(ix, iz);
  const h11 = cornerHeight(ix + 1, iz + 1);
  if (u >= v) {
    const h10 = cornerHeight(ix + 1, iz);
    return h00 + u * (h10 - h00) + v * (h11 - h10);
  }
  const h01 = cornerHeight(ix, iz + 1);
  return h00 + v * (h01 - h00) + u * (h11 - h01);
}

/**
 * Whether the ground stands above the straight line from (ax, ay, az) by
 * (dx, dy, dz) at any of the n − 1 points k/n along it (not its ends):
 * groundHeight's triangles worked out in the loop rather than called for
 * each point, so a sight line hundreds of metres long boxes its numbers
 * once rather than at every point (docs/perf-tools.md). Gives exactly what
 * comparing groundHeight at each point gives (test/terrain.test.ts).
 */
export function groundAboveLine(ax: number, ay: number, az: number, dx: number, dy: number, dz: number, n: number): boolean {
  for (let k = 1; k < n; k++) {
    const t = k / n;
    const gx = (ax + dx * t) / CELL;
    const gz = (az + dz * t) / CELL;
    const ix = Math.floor(gx);
    const iz = Math.floor(gz);
    const u = gx - ix;
    const v = gz - iz;
    const h00 = cornerHeight(ix, iz);
    const h11 = cornerHeight(ix + 1, iz + 1);
    let h: number;
    if (u >= v) {
      const h10 = cornerHeight(ix + 1, iz);
      h = h00 + u * (h10 - h00) + v * (h11 - h10);
    } else {
      const h01 = cornerHeight(ix, iz + 1);
      h = h00 + v * (h01 - h00) + u * (h11 - h01);
    }
    if (h > ay + dy * t) return true;
  }
  return false;
}

/**
 * A map's obstacles, the same on every page and in every realm: its own
 * first, then its random rocks, walls and houses from its seed (each where
 * the map allows and clear of those before it), less any the map takes out
 * afterwards, then its fixed ones (src/sim/maps/map-def.ts, MapObstacles).
 * Random ones are spread over the map's square, tile-local on a map that
 * repeats.
 */
function placeObstacles(map: MapDef): Obstacle[] {
  const rules = map.obstacles;
  const random = rng(rules.seed);
  const list: Obstacle[] = [...rules.first];
  const clear = (o: Obstacle) =>
    rules.placeable(o) && list.every((p) => Math.hypot(wrapTile(p.x - o.x), wrapTile(p.z - o.z)) > p.r + o.r + rules.spacing);
  const place = (count: number, make: () => Obstacle) => {
    for (let placed = 0, tries = 0; placed < count && tries < count * 50; tries++) {
      const o = make();
      if (clear(o)) {
        list.push(o);
        placed++;
      }
    }
  };
  const spot = () => (random() - 0.5) * map.size;
  place(rules.rocks, () => rock(spot(), spot(), 0.8 + random() * 1.4));
  place(rules.walls, () => block('wall', spot(), spot(), 4 + random() * 8, 0.35, random() * Math.PI, 1.0 + random() * 0.6));
  place(rules.houses, () => block('house', spot(), spot(), 2.5 + random() * 2, 3 + random() * 2.5, random() * Math.PI, 2.6 + random() * 1));
  const own = [...list.filter(rules.keep), ...rules.fixed];
  // Its scenery's hedges, trees and buildings (F6.6) last, so every obstacle above stands where it did before.
  SCENERY = sceneryLayout(map, own);
  return [...own, ...SCENERY.obstacles];
}

/**
 * The active map's obstacles: see placeObstacles, less any plain hedge's
 * pieces a tank has pushed through (leaveOut). Lookups near a point go
 * through src/sim/obstacle-grid.ts.
 */
export let OBSTACLES: readonly Obstacle[] = [];
/** Every obstacle placeObstacles placed for the active map, the gaps' pieces too. */
let PLACED: readonly Obstacle[] = [];
/** Where the active map's scenery stands (F6.6, src/sim/scenery.ts): its obstacles (the last of OBSTACLES) and what the model draws. */
export let SCENERY: SceneryLayout = { obstacles: [], hedges: [], trees: [], buildings: [] };

/** Build the ground from `map`. */
function build(map: MapDef): void {
  TILE = map.size;
  CELL = map.ground.cell;
  tile = map.repeats ? map.size : null;
  waves = map.ground.waves;
  waveStep = (2 * Math.PI) / map.size;
  flats = map.ground.flats;
  reliefs = map.ground.reliefs;
  smoothed = reliefs.filter((r): r is Extract<Relief, { kind: 'ridge' }> => r.kind === 'ridge' && r.blend > 0);
  rims = reliefs.filter((r): r is Extract<Relief, { kind: 'rim' }> => r.kind === 'rim');
  // Two and a half tiles each way on a map that repeats (the drawn ground is one and a half), the map and a margin on a finite one.
  cacheHalf = Math.ceil(((map.repeats ? 2.5 : 0.75) * map.size) / map.ground.cell);
  cacheSide = 2 * cacheHalf + 1;
  cache = new Float64Array(cacheSide * cacheSide).fill(NaN);
  OBSTACLES = PLACED = placeObstacles(map);
}

/**
 * The active map's obstacles less the scenery's pieces `gone` (indices in
 * SCENERY.obstacles): gaps tanks pushed through plain hedges
 * (docs/hedge-gaps.md, src/sim/hedge-gaps.ts). A new list, so the
 * obstacle grid indexes it afresh; a map change puts them all back.
 */
export function leaveOut(gone: ReadonlySet<number>): void {
  if (gone.size === 0) {
    OBSTACLES = PLACED;
    return;
  }
  const dropped = new Set<Obstacle>();
  for (const i of gone) {
    const o = SCENERY.obstacles[i];
    if (o) dropped.add(o);
  }
  OBSTACLES = PLACED.filter((o) => !dropped.has(o));
}

build(activeMap());
onMapChange(build);

/**
 * Signed distance from (px, pz) to obstacle `o`'s nearest copy, m (negative
 * inside), and the outward direction there, written to `normal` [x, z].
 * (px, pz) is world space; the copy nearest it is used.
 */
export function obstacleDistance(o: Obstacle, px: number, pz: number, normal: [number, number]): number {
  // The point relative to the obstacle's nearest copy.
  const dx = wrapTile(px - o.x);
  const dz = wrapTile(pz - o.z);
  // Math.sqrt rather than Math.hypot here and below: this runs for every outline point against every near obstacle,
  // and Math.hypot's result is boxed into a new heap number each call (docs/perf-tools.md).
  if (o.kind === 'rock') {
    const d = Math.sqrt(dx * dx + dz * dz);
    if (d < 1e-9) {
      normal[0] = 0;
      normal[1] = 1;
    } else {
      normal[0] = dx / d;
      normal[1] = dz / d;
    }
    return d - o.r;
  }
  // Into the box's own axes (the inverse of its turn about +Y).
  const c = Math.cos(o.yaw);
  const s = Math.sin(o.yaw);
  const lx = dx * c - dz * s;
  const lz = dx * s + dz * c;
  const qx = Math.abs(lx) - o.hx;
  const qz = Math.abs(lz) - o.hz;
  let nx: number;
  let nz: number;
  let d: number;
  if (qx > 0 || qz > 0) {
    // Outside: towards the nearest point on the box.
    const ox = Math.max(qx, 0);
    const oz = Math.max(qz, 0);
    d = Math.sqrt(ox * ox + oz * oz);
    nx = (ox / d) * Math.sign(lx);
    nz = (oz / d) * Math.sign(lz);
  } else if (qx > qz) {
    // Inside, nearest the x faces.
    d = qx;
    nx = Math.sign(lx) || 1;
    nz = 0;
  } else {
    d = qz;
    nx = 0;
    nz = Math.sign(lz) || 1;
  }
  // Back into world axes.
  normal[0] = nx * c + nz * s;
  normal[1] = -nx * s + nz * c;
  return d;
}

/**
 * Where a point's straight way meets an obstacle (obstacleAhead): `time`,
 * how many of its (ux, uz) steps until it reaches the grown obstacle (0 if
 * already within it), and `closing`, how fast it closes on the face it
 * meets there, across that face (per the same step). Filled by each call.
 */
export const AHEAD = { time: 0, closing: 0 };

/**
 * Whether a point at (px, pz) moving along (ux, uz) (any length) runs into
 * obstacle `o`'s nearest copy grown by `margin` m if it keeps going
 * straight: true if it is already within it. A point closing on a box's
 * corner or a rock's side that passes it by (a parapet's end beside the
 * way onto a bridge, a gateway's post) never reaches it. Where it does,
 * AHEAD says when and how fast across the face it meets.
 */
export function obstacleAhead(o: Obstacle, px: number, pz: number, ux: number, uz: number, margin: number): boolean {
  AHEAD.time = 0;
  AHEAD.closing = 0;
  const dx = wrapTile(px - o.x);
  const dz = wrapTile(pz - o.z);
  if (o.kind === 'rock') {
    // Ray against the circle: the nearest the line comes to the middle, ahead of the point.
    const r = o.r + margin;
    const uu = ux * ux + uz * uz;
    if (dx * dx + dz * dz <= r * r) return true;
    if (uu === 0) return false;
    const along = -(dx * ux + dz * uz) / uu;
    if (along <= 0) return false;
    const cx = dx + ux * along;
    const cz = dz + uz * along;
    if (cx * cx + cz * cz > r * r) return false;
    // Back from the nearest approach to where it enters the circle, and the speed in along the radius there.
    const t = along - Math.sqrt((r * r - cx * cx - cz * cz) / uu);
    AHEAD.time = Math.max(0, t);
    AHEAD.closing = -((dx + ux * t) * ux + (dz + uz * t) * uz) / r;
    return true;
  }
  // Into the box's own axes, as obstacleDistance, then the slab test.
  const c = Math.cos(o.yaw);
  const s = Math.sin(o.yaw);
  const lx = dx * c - dz * s;
  const lz = dx * s + dz * c;
  const vx = ux * c - uz * s;
  const vz = ux * s + uz * c;
  // Each slab's entry and exit along the ray, without allocating (this runs for every outline point near an obstacle each step).
  const hx = o.hx + margin;
  const hz = o.hz + margin;
  // Moving parallel to a slab and outside it: never inside it.
  if (Math.abs(vx) < 1e-12 && Math.abs(lx) > hx) return false;
  if (Math.abs(vz) < 1e-12 && Math.abs(lz) > hz) return false;
  let near = 0;
  let far = Infinity;
  // The speed across the face it enters by: the slab whose entry is the last.
  let closing = 0;
  if (Math.abs(vx) >= 1e-12) {
    const a = (-hx - lx) / vx;
    const b = (hx - lx) / vx;
    if (Math.min(a, b) > near) {
      near = Math.min(a, b);
      closing = Math.abs(vx);
    }
    far = Math.min(far, Math.max(a, b));
  }
  if (Math.abs(vz) >= 1e-12) {
    const a = (-hz - lz) / vz;
    const b = (hz - lz) / vz;
    if (Math.min(a, b) > near) {
      near = Math.min(a, b);
      closing = Math.abs(vz);
    }
    far = Math.min(far, Math.max(a, b));
  }
  if (near > far) return false;
  AHEAD.time = near;
  AHEAD.closing = closing;
  return true;
}
