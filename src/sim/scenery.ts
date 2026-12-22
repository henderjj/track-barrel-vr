/**
 * Each map's scenery (F6.6, docs/scenery.md): what makes one map look unlike
 * another beyond the shape of its ground. Its palette (the grass, the
 * woods), its fields (crops coloured into the ground, driven over like
 * grass), its hedgerows, its trees (orchards, rows of poplars, lone oaks,
 * stands of birch) and its buildings (a church with a tower, barns).
 *
 * Hedges, trees and buildings are solid, as John's rule asks (2026-12-22,
 * "solid, kept off mission ways"): each becomes obstacles the tank stops
 * against, a hedge and a building hiding what is behind them up to their
 * height as a wall and a house do, a tree's trunk hiding nothing. Every
 * piece stands only where the map lets a random obstacle stand (its
 * `placeable` and `keep`) and clear of the ways its modes use (its roads,
 * the AI's road graph, its fighting positions, its enemies' places and
 * routes, its teams' flags and spawns, the crewmate's route, the start and
 * the map's own `clear` zones), so every mission plays as it was tested.
 * A hedge crossing a way loses the pieces there, which reads as a gateway.
 *
 * Engine-free; imports only the map's types, so a map module, the ground
 * builder (src/sim/terrain.ts) and the model can all import it.
 *
 * World space as src/sim/terrain.ts: +X east, -Z north, m.
 */

import { block, type MapDef, type Obstacle } from './maps/map-def.js';
import { rng } from './random.js';

export type P = readonly [x: number, z: number];

/** What a field grows, as its colour on the ground. All are driven over like grass. */
export type Crop = 'wheat' | 'barley' | 'hay' | 'pasture' | 'plough' | 'stubble' | 'heath' | 'beet';

/** A field: its crop and its outline, a ring of points in order. */
export interface SceneryField {
  crop: Crop;
  outline: readonly P[];
}

/**
 * A hedgerow along `points`, `height` m tall (2.4 if left out) and about
 * HEDGE_WIDTH wide, with a hedgerow tree (an oak, or the map's `hedgeTree`)
 * standing out of it about every `trees` m (none if 0 or left out).
 */
export interface SceneryHedge {
  points: readonly P[];
  height?: number;
  trees?: number;
}

/** The kinds of tree the scenery plants, each its own low-poly model. */
export type TreeStyle = 'oak' | 'poplar' | 'apple' | 'birch' | 'willow' | 'spruce';

/** Trees of one kind at the points given. */
export interface SceneryTrees {
  style: TreeStyle;
  points: readonly P[];
}

/** The kinds of building, each its own model. */
export type BuildingStyle = 'church' | 'barn' | 'cottage';

/**
 * A building standing at (x, z), turned `yaw` (as an obstacle's). A
 * church's tower stands at its -z end as seen in its own frame (its west
 * end with yaw 0... whichever way it is turned, the end away from +z).
 */
export interface SceneryBuilding {
  style: BuildingStyle;
  x: number;
  z: number;
  yaw: number;
}

/**
 * Somewhere nothing solid of the scenery stands: within `half` m of a line
 * of points, or within `radius` of a point. A zone that is a line of
 * `sight` keeps out only what hides (hedges and buildings): a tree's trunk
 * may stand in it. A line's `trees` is how far a trunk keeps from it, if
 * nearer than `half` (a row along a verge).
 */
export type ClearZone =
  | { kind: 'line'; points: readonly P[]; half: number; sight?: boolean; trees?: number }
  | { kind: 'circle'; x: number; z: number; radius: number; sight?: boolean };

/** The colours that make a map's ground and woods its own, 0xrrggbb. */
export interface GroundPalette {
  /** The grass the ground is coloured with outside its fields. */
  grass: number;
  /** The wooded hills beyond a finite map's edge. */
  hills: number;
  /** The bushes among the scatter near the tank. */
  leaves: number;
  /** The woods' trees and canopy: dark conifers, or broadleaf woods of round crowns. */
  woods: 'conifer' | 'broadleaf';
  /** The woods' crowns and canopy. */
  canopy: number;
  /** A hedgerow's leaves. */
  hedge: number;
  /** The tree that stands out of the hedges every so often: an oak unless said. */
  hedgeTree?: TreeStyle;
  /** Broadleaf crowns' colour (oak, birch, willow), for an autumn map's: summer greens if left out. */
  autumn?: boolean;
}

export interface MapScenery {
  palette: GroundPalette;
  fields: readonly SceneryField[];
  hedges: readonly SceneryHedge[];
  trees: readonly SceneryTrees[];
  buildings: readonly SceneryBuilding[];
  /** Where nothing solid of the scenery stands, beside the ways the map's own data already names. */
  clear: readonly ClearZone[];
  /**
   * Where a piece of scenery may stand, if not where the map lets a random
   * obstacle stand (its `placeable` and `keep`): for a map that places no
   * random ones, or keeps them further off its roads than a row of trees
   * along a verge needs. The clear zones apply as well.
   */
  stands?: (o: Obstacle) => boolean;
  /**
   * Whether its hedges are plain field hedges (docs/hedge-gaps.md): a tank
   * pushes through one slowly, in a low gear at walking pace, and leaves a
   * gap, and the trees standing in it are trunks it stops against. Left
   * out, they are Normandy bocage, earth banks no tank of 1944 got through
   * without a hedge cutter.
   */
  plainHedges?: boolean;
  /** Whether the map is the same turned half round its middle (Two Farms): every zone is kept clear turned half round too, so the scenery stays fair to both teams. */
  halfTurn?: boolean;
}

/** A hedge's half width at its foot, m: its obstacles are this deep either side of its line. */
export const HEDGE_HALF = 1.1;
/** A hedge is cut into obstacles about this long, m, so a way through it takes out only the pieces it crosses. */
export const HEDGE_PIECE = 10;
/** Each tree's trunk, as the obstacle the tank stops against: a square this many metres either side of its middle. */
export const TRUNK: Readonly<Record<TreeStyle, number>> = { oak: 0.55, poplar: 0.4, apple: 0.3, birch: 0.3, willow: 0.5, spruce: 0.35 };
/** And how tall each kind stands, m (its height for the field map and sight lines, though a trunk hides nothing). */
export const TREE_HEIGHT: Readonly<Record<TreeStyle, number>> = { oak: 12, poplar: 20, apple: 5, birch: 14, willow: 9, spruce: 15 };

/**
 * Each building's footprint (half sizes, m) and wall height: the obstacles
 * it is made of, in its own frame (offset along its +z, half x, half z,
 * height). A church is its nave and, at its -z end, its tower.
 */
export const BUILDING_PARTS: Readonly<
  Record<BuildingStyle, readonly (readonly [along: number, hx: number, hz: number, height: number])[]>
> = {
  church: [
    [2, 5, 10, 6.5],
    [-10.2, 2.4, 2.4, 15],
  ],
  barn: [[0, 5.5, 9, 4.2]],
  cottage: [[0, 3.6, 5, 3]],
};

/** The distance from (x, z) to the segment a..b, m. */
export function segmentDistance(x: number, z: number, ax: number, az: number, bx: number, bz: number): number {
  const dx = bx - ax;
  const dz = bz - az;
  const len2 = dx * dx + dz * dz;
  const u = len2 > 0 ? Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / len2)) : 0;
  return Math.hypot(ax + dx * u - x, az + dz * u - z);
}

/** The distance from (x, z) to the polyline `points`, m. */
export function lineDistance(points: readonly P[], x: number, z: number): number {
  if (points.length === 1) return Math.hypot(points[0][0] - x, points[0][1] - z);
  let best = Infinity;
  for (let k = 1; k < points.length; k++) {
    best = Math.min(best, segmentDistance(x, z, points[k - 1][0], points[k - 1][1], points[k][0], points[k][1]));
  }
  return best;
}

/** How far scenery keeps from each kind of way, m, beyond its own size. */
export const WAY_CLEAR = {
  /** A road's or track's edge. */
  road: 6,
  /** The AI's road graph's stretches (the ways it plans its trips by). */
  graph: 9,
  /** The crewmate's route legs. */
  crew: 12,
  /** An enemy tank's route; a tree's trunk, which hides nothing, this much less. */
  route: 15,
  routeTrees: 8,
  /** An enemy gun's place, a fighting position, a team's flag or spawn. */
  place: 25,
  /** The map's start. */
  start: 45,
} as const;

/**
 * The ways a map's own data names, as clear zones (WAY_CLEAR): its roads,
 * the AI's road graph, its fighting positions, enemies, teams, the
 * crewmate's route and its start.
 */
export function wayZones(map: MapDef): ClearZone[] {
  const out: ClearZone[] = [];
  for (const r of map.roads ?? []) out.push({ kind: 'line', points: [r.from, r.to], half: r.half + WAY_CLEAR.road });
  const graph = map.roadGraph;
  if (graph) {
    for (const [a, b] of graph.edges) out.push({ kind: 'line', points: [graph.points[a], graph.points[b]], half: WAY_CLEAR.graph });
  }
  for (const p of map.positions ?? []) out.push({ kind: 'circle', x: p.x, z: p.z, radius: WAY_CLEAR.place });
  for (const g of map.enemies.guns) {
    for (const s of [g, ...(g.alts ?? [])]) out.push({ kind: 'circle', x: s.x, z: s.z, radius: WAY_CLEAR.place });
  }
  const routes = [...map.enemies.tanks, ...map.enemies.hill, ...(map.enemies.column ? [map.enemies.column] : [])];
  for (const r of routes) out.push({ kind: 'line', points: r.points, half: WAY_CLEAR.route, trees: WAY_CLEAR.routeTrees });
  for (const t of map.teams ?? []) {
    out.push({ kind: 'circle', x: t.flag.x, z: t.flag.z, radius: WAY_CLEAR.place });
    for (const s of [t.start, ...(t.spawns ?? [])]) out.push({ kind: 'circle', x: s.x, z: s.z, radius: WAY_CLEAR.place });
    for (const g of t.guns) out.push({ kind: 'circle', x: g.x, z: g.z, radius: WAY_CLEAR.place });
  }
  if (Array.isArray(map.crewRoute)) {
    const legs = map.crewRoute as readonly { x: number; z: number }[];
    const points: P[] = [[map.start.x, map.start.z], ...legs.map((l): P => [l.x, l.z])];
    out.push({ kind: 'line', points, half: WAY_CLEAR.crew });
  }
  out.push({ kind: 'circle', x: map.start.x, z: map.start.z, radius: WAY_CLEAR.start });
  return out;
}

/** Whether a circle of radius `r` round (x, z) is clear of every zone (of every zone but the lines of sight if `hides` is false). */
export function clearOf(zones: readonly ClearZone[], x: number, z: number, r: number, hides = true): boolean {
  for (const c of zones) {
    if (c.sight && !hides) continue;
    if (c.kind === 'circle') {
      if (Math.hypot(c.x - x, c.z - z) < c.radius + r) return false;
    } else if (lineDistance(c.points, x, z) < (hides ? c.half : (c.trees ?? c.half)) + r) return false;
  }
  return true;
}

/** The surviving runs of each hedge after its pieces in the way were taken out: the lines the model draws. */
export interface HedgeRun {
  points: P[];
  height: number;
  /** A tree stands out of it about this often, m (0: none); on a map of plain hedges they are the layout's own trees instead. */
  trees: number;
  /** A seed for its shape, the same on every page. */
  seed: number;
  /**
   * On a map of plain hedges, the piece each step between its points is
   * drawn for: its index in the layout's obstacles, so a gap pushed
   * through it can be drawn (docs/hedge-gaps.md).
   */
  pieces?: number[];
}

/** What a map's scenery stands as: its obstacles, and the hedge runs and trees the model draws. */
export interface SceneryLayout {
  obstacles: Obstacle[];
  hedges: HedgeRun[];
  /** `hedgerow`: one standing in a plain hedge (drawn as a hedgerow tree, `treeParts`' plain). */
  trees: { style: TreeStyle; x: number; z: number; seed: number; hedgerow?: boolean }[];
  buildings: SceneryBuilding[];
}

const EMPTY: SceneryLayout = { obstacles: [], hedges: [], trees: [], buildings: [] };

/**
 * Where `map`'s scenery stands: each hedge cut into pieces about
 * HEDGE_PIECE long, each tree and each building part, kept only where the
 * map lets an obstacle stand and clear of its ways. `taken` are the
 * obstacles already placed (the map's own): scenery keeps a metre clear of
 * them, so nothing new stands inside a wall or a house.
 */
export function sceneryLayout(map: MapDef, taken: readonly Obstacle[]): SceneryLayout {
  const s = map.scenery;
  if (!s) return EMPTY;
  const rules = map.obstacles;
  const stands = s.stands ?? ((o: Obstacle) => rules.placeable(o) && rules.keep(o));
  // Zones and obstacles filed by where they lie, so each piece tests only those near it (a map's thousands of pieces against its hundreds of each).
  const zones = new Buckets<ClearZone>();
  const own = [...wayZones(map), ...s.clear];
  const turned = s.halfTurn
    ? own.map((z): ClearZone =>
        z.kind === 'circle' ? { ...z, x: -z.x, z: -z.z } : { ...z, points: z.points.map(([x, zz]): P => [-x, -zz]) },
      )
    : [];
  for (const z of [...own, ...turned]) {
    if (z.kind === 'circle') zones.add(z, z.x - z.radius, z.x + z.radius, z.z - z.radius, z.z + z.radius);
    else {
      let west = Infinity;
      let east = -Infinity;
      let north = Infinity;
      let south = -Infinity;
      for (const [x, zz] of z.points) {
        west = Math.min(west, x);
        east = Math.max(east, x);
        north = Math.min(north, zz);
        south = Math.max(south, zz);
      }
      zones.add(z, west - z.half, east + z.half, north - z.half, south + z.half);
    }
  }
  const solid = new Buckets<Obstacle>();
  const file = (o: Obstacle) => solid.add(o, o.x - o.r, o.x + o.r, o.z - o.r, o.z + o.r);
  for (const o of taken) if (o.kind !== 'edge' && o.kind !== 'wood') file(o);
  // On a map that repeats, clear of the zones round every copy of the piece nearby too.
  const copies = map.repeats ? [-map.size, 0, map.size] : [0];
  const clearOfZones = (o: Obstacle) =>
    copies.every((dx) => copies.every((dz) => clearOf(zones.near(o.x + dx, o.z + dz, o.r), o.x + dx, o.z + dz, o.r, o.kind !== 'tree')));
  /** Clear of every obstacle placed so far by a metre. */
  const clearOfSolid = (o: Obstacle) => solid.near(o.x, o.z, o.r + 1).every((p) => Math.hypot(p.x - o.x, p.z - o.z) > p.r + o.r + 1);
  const fits = (o: Obstacle) => clearOfSolid(o) && clearOfZones(o) && stands(o);
  const out: SceneryLayout = { obstacles: [], hedges: [], trees: [], buildings: [] };
  // Buildings first: a hedge or tree then keeps clear of them.
  for (const b of s.buildings) {
    const c = Math.cos(b.yaw);
    const sn = Math.sin(b.yaw);
    const parts = BUILDING_PARTS[b.style].map(([along, hx, hz, height]) =>
      block('house', b.x + along * sn, b.z + along * c, hx, hz, b.yaw, height),
    );
    if (!parts.every(fits)) continue;
    out.buildings.push(b);
    out.obstacles.push(...parts);
    parts.forEach(file);
  }
  const hedgePieces: Obstacle[] = [];
  const plain = s.plainHedges === true;
  let seed = 1;
  for (const h of s.hedges) {
    const height = h.height ?? 2.4;
    let run: P[] = [];
    let pieces: number[] = [];
    const finish = () => {
      if (run.length >= 2) {
        out.hedges.push({ points: run, height, trees: h.trees ?? 0, seed: seed++, ...(plain ? { pieces } : {}) });
      }
      run = [];
      pieces = [];
    };
    for (let k = 1; k < h.points.length; k++) {
      const [ax, az] = h.points[k - 1];
      const [bx, bz] = h.points[k];
      const length = Math.hypot(bx - ax, bz - az);
      const n = Math.max(1, Math.round(length / HEDGE_PIECE));
      const yaw = Math.atan2(-(bz - az), bx - ax);
      for (let i = 0; i < n; i++) {
        const f0 = i / n;
        const f1 = (i + 1) / n;
        const p0: P = [ax + (bx - ax) * f0, az + (bz - az) * f0];
        const p1: P = [ax + (bx - ax) * f1, az + (bz - az) * f1];
        const o = block('hedge', (p0[0] + p1[0]) / 2, (p0[1] + p1[1]) / 2, length / n / 2, HEDGE_HALF, yaw, height);
        if (!fits(o)) {
          finish();
          continue;
        }
        if (plain) {
          o.soft = true;
          pieces.push(out.obstacles.length);
        }
        out.obstacles.push(o);
        hedgePieces.push(o);
        if (run.length === 0) run.push(p0);
        run.push(p1);
      }
    }
    finish();
  }
  // Hedges meet each other at their corners: filed only once all are placed.
  hedgePieces.forEach(file);
  let treeSeed = 1;
  for (const group of s.trees) {
    const t = TRUNK[group.style];
    for (const [x, z] of group.points) {
      const o = block('tree', x, z, t, t, 0, TREE_HEIGHT[group.style]);
      treeSeed++;
      if (!fits(o)) continue;
      out.obstacles.push(o);
      out.trees.push({ style: group.style, x, z, seed: treeSeed });
    }
  }
  // A plain hedge's trees are trunks a tank stops against as it pushes through beside them, so they are the layout's,
  // not drawn in the hedge's own model: last, so every obstacle above keeps its index.
  if (plain) for (const run of out.hedges) hedgerowTrees(run, s.palette.hedgeTree ?? 'oak', out);
  return out;
}

/** The trees standing out of a plain hedge's `run`, about every `run.trees` m, as trunks and trees of `out`; the run then draws none of its own. */
function hedgerowTrees(run: HedgeRun, style: TreeStyle, out: SceneryLayout): void {
  if (run.trees <= 0) return;
  const random = rng(run.seed * 7919 + 29);
  const t = TRUNK[style];
  let length = 0;
  for (let k = 1; k < run.points.length; k++)
    length += Math.hypot(run.points[k][0] - run.points[k - 1][0], run.points[k][1] - run.points[k - 1][1]);
  let n = 0;
  for (let at = random() * run.trees * 0.8; at < length; at += run.trees * (0.6 + random() * 0.8)) {
    const [x, z] = alongRun(run.points, at);
    out.obstacles.push({ ...block('tree', x, z, t, t, 0, TREE_HEIGHT[style]), hedgerow: true });
    out.trees.push({ style, x, z, seed: run.seed * 31 + n++, hedgerow: true });
  }
  run.trees = 0;
}

/** The point `at` m along the line through `points`. */
function alongRun(points: readonly P[], at: number): P {
  let left = at;
  for (let k = 1; k < points.length; k++) {
    const [ax, az] = points[k - 1];
    const [bx, bz] = points[k];
    const step = Math.hypot(bx - ax, bz - az);
    if (left <= step || k === points.length - 1) {
      const f = step > 0 ? Math.min(1, left / step) : 0;
      return [ax + (bx - ax) * f, az + (bz - az) * f];
    }
    left -= step;
  }
  return points[points.length - 1];
}

/** Things filed in 50 m squares by the box round each, for finding those near a point. */
class Buckets<T> {
  private readonly cells = new Map<number, T[]>();
  private readonly found: T[] = [];
  private static readonly SIZE = 50;
  private key(i: number, j: number): number {
    return (i + 1000) * 4096 + (j + 1000);
  }
  add(item: T, west: number, east: number, north: number, south: number): void {
    const S = Buckets.SIZE;
    for (let i = Math.floor(west / S); i <= Math.floor(east / S); i++) {
      for (let j = Math.floor(north / S); j <= Math.floor(south / S); j++) {
        const k = this.key(i, j);
        let list = this.cells.get(k);
        if (!list) this.cells.set(k, (list = []));
        list.push(item);
      }
    }
  }
  /** Everything filed within `r` of (x, z)'s squares, perhaps twice (a list reused by the next call). */
  near(x: number, z: number, r: number): readonly T[] {
    const S = Buckets.SIZE;
    this.found.length = 0;
    for (let i = Math.floor((x - r) / S); i <= Math.floor((x + r) / S); i++) {
      for (let j = Math.floor((z - r) / S); j <= Math.floor((z + r) / S); j++) {
        const list = this.cells.get(this.key(i, j));
        if (list) for (const item of list) this.found.push(item);
      }
    }
    return this.found;
  }
}

// ---------------------------------------------------------------------------
// Helpers a map's scenery is written with.

/** Trees of `style` every `step` m along the line from `from` to `to`, `jitter` m off true each way. */
export function treeLine(style: TreeStyle, from: P, to: P, step: number, seed: number, jitter = 1): SceneryTrees {
  const random = rng(seed);
  const length = Math.hypot(to[0] - from[0], to[1] - from[1]);
  const n = Math.max(1, Math.floor(length / step));
  const points: P[] = [];
  for (let k = 0; k <= n; k++) {
    const f = k / n;
    points.push([from[0] + (to[0] - from[0]) * f + (random() - 0.5) * jitter, from[1] + (to[1] - from[1]) * f + (random() - 0.5) * jitter]);
  }
  return { style, points };
}

/** An orchard: `cols` by `rows` trees `step` m apart round (x, z), turned `yaw` rad (as an obstacle's), each a little off its row. */
export function orchard(
  style: TreeStyle,
  x: number,
  z: number,
  cols: number,
  rows: number,
  step: number,
  yaw: number,
  seed: number,
): SceneryTrees {
  const random = rng(seed);
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  const points: P[] = [];
  for (let i = 0; i < cols; i++) {
    for (let j = 0; j < rows; j++) {
      // A gap or two where a tree has died.
      if (random() < 0.06) continue;
      const lx = (i - (cols - 1) / 2) * step + (random() - 0.5) * 0.8;
      const lz = (j - (rows - 1) / 2) * step + (random() - 0.5) * 0.8;
      points.push([x + lx * c + lz * s, z - lx * s + lz * c]);
    }
  }
  return { style, points };
}

/** A stand of `count` trees scattered within `radius` m of (x, z), each at least `apart` m from the others. */
export function stand(style: TreeStyle, x: number, z: number, radius: number, count: number, apart: number, seed: number): SceneryTrees {
  const random = rng(seed);
  const points: P[] = [];
  for (let tries = 0; points.length < count && tries < count * 30; tries++) {
    const a = random() * Math.PI * 2;
    const r = radius * Math.sqrt(random());
    const p: P = [x + Math.cos(a) * r, z + Math.sin(a) * r];
    if (points.every((q) => Math.hypot(q[0] - p[0], q[1] - p[1]) >= apart)) points.push(p);
  }
  return { style, points };
}

/** A rectangle's outline, west..east, north..south. */
export function rect(west: number, east: number, north: number, south: number): P[] {
  return [
    [west, north],
    [east, north],
    [east, south],
    [west, south],
  ];
}

/** A crop drawn by weight: [crop, weight] pairs. */
export type CropMix = readonly (readonly [Crop, number])[];

/**
 * A patchwork of fields over the rectangle west..east, north..south, laid
 * like bricks: rows `size` m deep give or take `wobble` of that, each row
 * cut into fields as wide give or take as much again, every line on the
 * ground's grid of `cell` m, so a field's edge runs along the drawn
 * ground's triangles and never zig-zags. Each field is given a crop from
 * `mix`, and each side between two fields a hedge with chance `hedges`
 * (half the time with a gateway 8 m wide in it, and broken wherever a way
 * crosses it). `skip` leaves a field out (grass): a village green, a
 * course, a firing lane.
 */
export function patchwork(
  area: { west: number; east: number; north: number; south: number },
  size: number,
  wobble: number,
  mix: CropMix,
  hedges: number,
  seed: number,
  skip: (x: number, z: number) => boolean = () => false,
  hedgeTrees = 40,
  cell = 16,
): { fields: SceneryField[]; hedges: SceneryHedge[] } {
  const random = rng(seed);
  const snap = (v: number) => Math.round(v / cell) * cell;
  const west = snap(area.west);
  const east = snap(area.east);
  const north = snap(area.north);
  const south = snap(area.south);
  const span = () => Math.max(3 * cell, snap(size * (1 + (random() - 0.5) * 2 * wobble)));
  let total = 0;
  for (const [, w] of mix) total += w;
  const cropOf = (): Crop => {
    let roll = random() * total;
    for (const [c, w] of mix) {
      roll -= w;
      if (roll <= 0) return c;
    }
    return mix[0][0];
  };
  const fields: SceneryField[] = [];
  const out: SceneryHedge[] = [];
  /** A hedge from a to b, with a gateway 8 m wide somewhere along it half the time. */
  const side = (a: P, b: P) => {
    if (random() >= hedges) return;
    if (skip((a[0] + b[0]) / 2, (a[1] + b[1]) / 2)) return;
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (random() < 0.5 && length > 40) {
      const f = 0.2 + random() * 0.6;
      const g = 4 / length;
      out.push({ points: [a, [a[0] + (b[0] - a[0]) * (f - g), a[1] + (b[1] - a[1]) * (f - g)]], trees: hedgeTrees });
      out.push({ points: [[a[0] + (b[0] - a[0]) * (f + g), a[1] + (b[1] - a[1]) * (f + g)], b], trees: hedgeTrees });
    } else out.push({ points: [a, b], trees: hedgeTrees });
  };
  for (let z0 = north; z0 < south;) {
    let z1 = Math.min(south, z0 + span());
    if (south - z1 < 3 * cell) z1 = south;
    for (let x0 = west; x0 < east;) {
      let x1 = Math.min(east, x0 + span());
      if (east - x1 < 3 * cell) x1 = east;
      const crop = cropOf();
      if (!skip((x0 + x1) / 2, (z0 + z1) / 2)) fields.push({ crop, outline: rect(x0, x1, z0, z1) });
      // Its north side (between it and the row before) and its east side (between it and the next).
      if (z0 > north) side([x0, z0], [x1, z0]);
      if (x1 < east) side([x1, z0], [x1, z1]);
      x0 = x1;
    }
    z0 = z1;
  }
  return { fields, hedges: out };
}

// ---------------------------------------------------------------------------
// The ground's colour.

/** Each crop's colour, and how much its cells vary (a share either way). */
export const CROP_COLOUR: Readonly<Record<Crop, readonly [colour: number, vary: number]>> = {
  wheat: [0xbba65c, 0.06],
  barley: [0xc3ba86, 0.05],
  hay: [0x93a85a, 0.07],
  pasture: [0x5f9443, 0.08],
  plough: [0x7d5f42, 0.05],
  stubble: [0xb9aa7e, 0.06],
  heath: [0x8a6b4c, 0.1],
  beet: [0x4c7a3a, 0.06],
};

/** Whether (x, z) is inside the ring `outline`. */
export function inOutline(outline: readonly P[], x: number, z: number): boolean {
  let inside = false;
  for (let i = 0, j = outline.length - 1; i < outline.length; j = i++) {
    const [xi, zi] = outline[i];
    const [xj, zj] = outline[j];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

/** A field's box, for a quick test before inOutline. */
interface FieldBox {
  field: SceneryField;
  west: number;
  east: number;
  north: number;
  south: number;
}

/** Each field's box filed in squares of FIELD_SQUARE m, so a point tests only the few fields round it (the ground asks for every vertex). */
const FIELD_SQUARE = 64;
const boxes = new WeakMap<MapScenery, Map<number, FieldBox[]>>();

/** The key of the square holding (x, z). */
function fieldSquare(x: number, z: number): number {
  return (Math.floor(x / FIELD_SQUARE) + 512) * 1024 + Math.floor(z / FIELD_SQUARE) + 512;
}

/** The field (x, z) is in on `map`, or null in grass. */
export function fieldAt(map: MapDef, x: number, z: number): SceneryField | null {
  const s = map.scenery;
  if (!s || s.fields.length === 0) return null;
  let squares = boxes.get(s);
  if (!squares) {
    squares = new Map();
    for (const field of s.fields) {
      let west = Infinity;
      let east = -Infinity;
      let north = Infinity;
      let south = -Infinity;
      for (const [px, pz] of field.outline) {
        west = Math.min(west, px);
        east = Math.max(east, px);
        north = Math.min(north, pz);
        south = Math.max(south, pz);
      }
      const box = { field, west, east, north, south };
      for (let qx = Math.floor(west / FIELD_SQUARE); qx <= Math.floor(east / FIELD_SQUARE); qx++)
        for (let qz = Math.floor(north / FIELD_SQUARE); qz <= Math.floor(south / FIELD_SQUARE); qz++) {
          const key = fieldSquare(qx * FIELD_SQUARE, qz * FIELD_SQUARE);
          const list = squares.get(key);
          if (list) list.push(box);
          else squares.set(key, [box]);
        }
    }
    boxes.set(s, squares);
  }
  // In the order the map lists its fields, as before the squares.
  const list = squares.get(fieldSquare(x, z));
  if (!list) return null;
  for (const b of list) {
    if (x < b.west || x > b.east || z < b.north || z > b.south) continue;
    if (inOutline(b.field.outline, x, z)) return b.field;
  }
  return null;
}

// ---------------------------------------------------------------------------
// The palettes the maps share.

/** Normandy's bocage in summer: lush grass, deep green hedges and broadleaf woods. */
export const NORMANDY: GroundPalette = {
  grass: 0x679a44,
  hills: 0x4d6e3a,
  leaves: 0x3d6a30,
  woods: 'broadleaf',
  canopy: 0x3a6530,
  hedge: 0x3e6b2f,
};

/** English chalk downland in high summer (the training area): paler, drier grass, and the plantations' conifers. */
export const DOWNLAND: GroundPalette = {
  grass: 0x7d9e4f,
  hills: 0x5a7446,
  leaves: 0x4a6e34,
  woods: 'conifer',
  canopy: 0x2f5230,
  hedge: 0x46703a,
  hedgeTree: 'oak',
};

/** A northern autumn (the biathlon ground): tawny grass, spruce woods, birches turned gold. */
export const NORTHERN_AUTUMN: GroundPalette = {
  grass: 0x84934e,
  hills: 0x4d6040,
  leaves: 0x7a6a34,
  woods: 'conifer',
  canopy: 0x2c4a2e,
  hedge: 0x6e7a3a,
  hedgeTree: 'birch',
  autumn: true,
};
