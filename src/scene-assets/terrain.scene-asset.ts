import { BufferAttribute, BufferGeometry, DodecahedronGeometry, Group, Mesh, MeshStandardMaterial, OctahedronGeometry } from '@iwsdk/core';
import { goingAt, inDitch, onCourse } from '../sim/course.js';
import { edgeInset, onSide, pastEdgeLine } from '../sim/maps/map-areas.js';
import { activeMap } from '../sim/maps/active-map.js';
import { onMapRoad } from '../sim/map-roads.js';
import { inWood, MAP_WOODS } from '../sim/map-woods.js';
import { onRoad } from '../sim/range.js';
import type { MapDef, MapWood } from '../sim/maps/map-def.js';
import { CROP_COLOUR, fieldAt, type GroundPalette, type HedgeRun } from '../sim/scenery.js';
import {
  CELL,
  cornerHeight,
  fieldHeight,
  groundHeight,
  type Obstacle,
  obstacleDistance,
  OBSTACLES,
  SCENERY,
  TILE,
  wrapTile,
} from '../sim/terrain.js';
import { jitter, mergePartsSteps, type Part, rng, shade, taggedRanges } from './lowpoly.js';
import { courseFixtureParts, trackParts } from './course.scene-asset.js';
import { mapBridgeParts } from './map-bridge.scene-asset.js';
import { NO_BOTTOM, openBox, wallParts } from './masonry.js';
import { stonePatterned } from './stone-pattern.js';
import { mapRoadParts } from './map-road.scene-asset.js';
import { buildingParts, coniferParts, hedgeParts, houseParts, treeParts, woodTreeParts } from './scenery.scene-asset.js';
import { allMarkerParts, allTargetParts, roadParts } from './range.scene-asset.js';

/**
 * The ground the tank drives on (F1.4 and F1.7, docs/range.md; the active
 * map's since F5.12, docs/map-framework.md): the height field of
 * src/sim/terrain.ts three tiles across, with its two dirt
 * roads, its three static targets and their range markers
 * (range.scene-asset.ts), the biathlon course east of the range
 * (course.scene-asset.ts, F5.3a), its rocks, walls and houses, and a scatter of
 * small stones and bushes low enough to pass under the hull. It repeats
 * every tile, so the drive system moves it by the tank's position less
 * whole tiles and a drive of any length never shows its edge.
 *
 * Merged into one mesh per chunk (a square half a tile across), so the renderer skips the
 * squares out of view or past the camera's far plane: most of the ground
 * is behind the tank or beyond 1.2 km at any moment.
 *
 * A finite map (F5.13, docs/map-switching.md) is drawn once, in squares of
 * about 400 m, with its natural edge: the belt of woods the tank stops
 * against, and low hills beyond it out past the fog, drawn on a coarser
 * grid.
 *
 * World space, the ground at the start at y = 0: the scene places the mesh
 * GROUND_Y under the hull floor, and the drive system then moves it by the
 * inverse of the tank's pose.
 */

/** The grass and woods of a map without scenery of its own (F6.6): the summer green every map had before. */
const PLAIN: GroundPalette = {
  grass: 0x6f9a4a,
  hills: 0x4c6a3c,
  leaves: 0x3f6b35,
  woods: 'conifer',
  canopy: 0x2f5230,
  hedge: 0x3f6b35,
};
const ROCK = 0x8a8478;
const STONE = 0x9a958a;
const WALL = 0x8c8170;
const FENCE = 0x86705a;
/** The far squares of hills are drawn on this coarser grid, m: the edge's woods hide their join with the ground. */
const HILL_CELL = 50;
/** How many obstacles, and how many scattered stones, the map system's build takes before it yields (F5.13): each a fraction of a millisecond. */
const OBSTACLES_A_STEP = 16;
const SCATTER_A_STEP = 64;
const TREES_A_STEP = 40;
/** A finite map's ground is drawn in squares about this big, m. */
const FINITE_CHUNK = 400;

/** The ground's one material, its walls' and bridges' stones drawn on it by the GPU (docs/rustic-stone.md). */
const material = stonePatterned(new MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 1, metalness: 0 }));

/**
 * Small scatter only matters near the tank, which is always in the middle
 * tile (the drive system moves the ground by whole tiles): it goes in the
 * middle tile and this far into its neighbours, m.
 */
const SCATTER_MARGIN = 150;

/** A shade for a cell of ground that repeats with the tiles, so the copies join up. */
function patch(x: number, z: number): number {
  const ix = Math.floor(wrapTile(x) / CELL);
  const iz = Math.floor(wrapTile(z) / CELL);
  const h = Math.sin(ix * 12.9898 + iz * 78.233) * 43758.5453;
  return 0.84 + 0.24 * (h - Math.floor(h));
}

/** Each of the map's woods with the box round its outline, so a point far from it skips the outline test. */
const woodBoxes = new WeakMap<readonly MapWood[], { wood: MapWood; west: number; east: number; north: number; south: number }[]>();

/** Whether (x, z) is inside one of the active map's woods. */
function underWood(x: number, z: number): boolean {
  let list = woodBoxes.get(MAP_WOODS);
  if (!list) {
    list = MAP_WOODS.map((wood) => {
      let west = Infinity;
      let east = -Infinity;
      let north = Infinity;
      let south = -Infinity;
      for (const [px, pz] of wood.outline) {
        west = Math.min(west, px);
        east = Math.max(east, px);
        north = Math.min(north, pz);
        south = Math.max(south, pz);
      }
      return { wood, west, east, north, south };
    });
    woodBoxes.set(MAP_WOODS, list);
  }
  for (const b of list) if (x >= b.west && x <= b.east && z >= b.north && z <= b.south && inWood(b.wood, x, z)) return true;
  return false;
}

/**
 * The ground's colour at a triangle's middle (x, z): the map's grass in
 * shades cell by cell, or its field's crop (F6.6), a little more even, a
 * ploughed field in furrows a cell wide.
 */
function groundColour(map: MapDef, palette: GroundPalette, x: number, z: number): number {
  const field = fieldAt(map, wrapTile(x), wrapTile(z));
  // Grass under a wood (its edge shows between the first trees), not a crop.
  if (field == null || underWood(x, z)) return shade(palette.grass, patch(x, z));
  const [colour, vary] = CROP_COLOUR[field.crop];
  const k = 1 + vary * ((patch(x, z) - 0.96) / 0.12);
  if (field.crop === 'plough') return shade(colour, k * (Math.floor(wrapTile(x) / CELL) % 2 === 0 ? 0.93 : 1.04));
  return shade(colour, k);
}

/**
 * The height field as triangles, `cells` square from grid corner (ix0, iz0),
 * each cell split along the diagonal from its (-x, -z) corner to its
 * (+x, +z) corner, as groundHeight joins them.
 */
function groundGeometry(ix0: number, iz0: number, cells: number): BufferGeometry {
  const n = cells + 1;
  const positions = new Float32Array(n * n * 3);
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const ix = ix0 + i;
      const iz = iz0 + j;
      const k = (j * n + i) * 3;
      positions[k] = ix * CELL;
      positions[k + 1] = cornerHeight(ix, iz);
      positions[k + 2] = iz * CELL;
    }
  }
  const index: number[] = [];
  for (let j = 0; j < n - 1; j++) {
    for (let i = 0; i < n - 1; i++) {
      const a = j * n + i;
      const b = a + 1;
      const d = a + n;
      const c = d + 1;
      // Facing up: (a, c, b) is the cell's +x side of the diagonal, (a, d, c) its +z side.
      index.push(a, c, b, a, d, c);
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(positions, 3));
  geometry.setIndex(index);
  return geometry;
}

/** The lowest ground under a turned box's corners, m. */
function lowestUnder(x: number, z: number, hx: number, hz: number, yaw: number): number {
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  let low = Infinity;
  for (const [cx, cz] of [
    [-hx, -hz],
    [hx, -hz],
    [hx, hz],
    [-hx, hz],
  ]) {
    low = Math.min(low, groundHeight(x + cx * c + cz * s, z - cx * s + cz * c));
  }
  return low;
}

/** A post-and-rail fence's posts stand about this far apart, m; its two rails are this high on them. */
const FENCE_POST_STEP = 3.5;
const FENCE_RAILS = [0.55, 1.05] as const;
/** A fence's rail has no ends (they are in the posts) and no underside (it is below every eye). */
const RAIL_FACES = [0, 1, 3] as const;

/**
 * A post-and-rail fence piece standing at (x, z): square posts down into
 * the ground at each end and about FENCE_POST_STEP m apart between, and two
 * rails through them along its length, sloped with the ground under its
 * ends. One colour throughout, so where neighbouring pieces' ends overlap
 * nothing flickers.
 */
function fenceParts(o: Obstacle, x: number, z: number): Part[] {
  const c = Math.cos(o.yaw);
  const s = Math.sin(o.yaw);
  const out: Part[] = [];
  const posts = Math.max(1, Math.round((2 * o.hx) / FENCE_POST_STEP));
  for (let k = 0; k <= posts; k++) {
    const along = -o.hx + (2 * o.hx * k) / posts;
    const px = x + along * c;
    const pz = z - along * s;
    const ground = groundHeight(px, pz);
    out.push({
      geometry: openBox(0.12, o.height + 0.4, 0.12, NO_BOTTOM),
      color: FENCE,
      position: [px, ground + o.height / 2 - 0.2, pz],
      rotation: [0, o.yaw, 0],
    });
  }
  const west = groundHeight(x - o.hx * c, z + o.hx * s);
  const east = groundHeight(x + o.hx * c, z - o.hx * s);
  const tilt = Math.atan2(east - west, 2 * o.hx);
  for (const h of FENCE_RAILS) {
    out.push({
      geometry: openBox((2 * o.hx) / Math.cos(tilt), 0.12, 0.05, RAIL_FACES),
      color: FENCE,
      position: [x, (west + east) / 2 + h * (o.height / 1.3), z],
      rotation: [0, o.yaw, tilt],
    });
  }
  return out;
}

/** The active map's scenery's buildings' obstacles, drawn as their buildings rather than as plain houses (set as the ground is built). */
let sceneryHouses: ReadonlySet<Obstacle> = new Set();

/**
 * `run` cut where it crosses the side of a `chunk` m square of a ground
 * whose west and north sides are at `-edge`: the pieces end on the side,
 * so each lies in one square.
 */
function cutAtSquares(run: HedgeRun, chunk: number, edge: number): HedgeRun[] {
  const square = (v: number) => Math.floor((v + edge) / chunk);
  const out: HedgeRun[] = [];
  let points: [number, number][] = [[run.points[0][0], run.points[0][1]]];
  // A plain hedge's pieces go with their steps, a step cut in two drawing its piece on both sides of the cut.
  let pieces: number[] = [];
  const own = (p: number[]) => (run.pieces ? { pieces: p } : {});
  const close = (at: [number, number], piece: number) => {
    points.push(at);
    pieces.push(piece);
    if (points.length > 1) out.push({ ...run, points, seed: run.seed * 17 + out.length, ...own(pieces) });
    points = [at];
    pieces = [];
  };
  for (let k = 1; k < run.points.length; k++) {
    const [ax, az] = run.points[k - 1];
    const [bx, bz] = run.points[k];
    // Where the step crosses each side between its ends, in order along it.
    const cuts: number[] = [];
    for (const [a, b] of [
      [ax, bx],
      [az, bz],
    ]) {
      const from = square(a);
      const to = square(b);
      for (let q = Math.min(from, to) + 1; q <= Math.max(from, to); q++) cuts.push((q * chunk - edge - a) / (b - a));
    }
    cuts.sort((p, q) => p - q);
    const piece = run.pieces?.[k - 1] ?? -1;
    for (const t of cuts) close([ax + (bx - ax) * t, az + (bz - az) * t], piece);
    points.push([bx, bz]);
    pieces.push(piece);
  }
  if (out.length === 0) return [run];
  if (points.length > 1) out.push({ ...run, points, seed: run.seed * 17 + out.length, ...own(pieces) });
  return out;
}
/** Parts moved by (dx, dz): a copy of them in another tile. */
function shifted(parts: Part[], dx: number, dz: number): Part[] {
  if (dx === 0 && dz === 0) return parts;
  return parts.map((p) => {
    const [x, y, z] = p.position ?? [0, 0, 0];
    return { ...p, position: [x + dx, y, z + dz] };
  });
}

/** One obstacle's parts, standing at (x, z) (a copy of it in some tile). */
function obstacleParts(o: Obstacle, x: number, z: number, random: () => number): Part[] {
  if (o.kind === 'fence') return fenceParts(o, x, z);
  const ground = groundHeight(x, z);
  // A finite map's edge is drawn as its woods (edgeParts), not by itself.
  if (o.kind === 'edge') return [];
  // A map's woods are drawn from their outlines (woodParts), not strip by strip;
  // its scenery's hedges, trees and buildings from their runs and plans (F6.6, below).
  if (o.kind === 'wood' || o.kind === 'hedge' || o.kind === 'tree' || sceneryHouses.has(o)) return [];
  if (o.kind === 'rock') {
    const geometry = jitter(new DodecahedronGeometry(o.r, 0), o.r * 0.25, random);
    return [
      {
        geometry,
        color: shade(ROCK, 0.85 + random() * 0.3),
        position: [x, ground + o.r * 0.35, z],
        scale: [1, o.height / (2 * o.r), 1],
        rotation: [0, random() * Math.PI, 0],
      },
    ];
  }
  // A map's own houses are drawn in the scenery's style (F6.6c).
  if (o.kind === 'house') return houseParts(o, x, z);
  // Walls go down into the ground below their lowest corner, so a slope never shows a gap.
  const base = lowestUnder(x, z, o.hx, o.hz, o.yaw) - 0.3;
  return wallParts(o, x, z, shade(WALL, 0.9 + random() * 0.2), base, freeEnds(o, joiners));
}

/** The walls, houses and fences a wall's end can meet (set as the ground is built). */
let joiners: readonly Obstacle[] = [];

/** The obstacles of `list` a wall's end can meet: walls, houses and fences. */
export function wallJoiners(list: readonly Obstacle[]): Obstacle[] {
  return list.filter((o) => o.kind === 'wall' || o.kind === 'house' || o.kind === 'fence');
}
const toward: [number, number] = [0, 0];
/** A wall's end this near another wall, a house or a fence meets it, m. */
const MEETS = 0.1;

/**
 * Which ends of wall `o` stand free, [-long end, +long end]: no point of
 * the end (its middle or either corner) in or against another wall (the
 * next piece of a bent wall, or the wall a yard's corner runs into), a
 * house or a fence of `others` (wallJoiners). A free end has a pier
 * (docs/rustic-stone.md).
 */
export function freeEnds(o: Obstacle, others: readonly Obstacle[]): [boolean, boolean] {
  const alongX = o.hx >= o.hz;
  const long = alongX ? o.hx : o.hz;
  const half = alongX ? o.hz : o.hx;
  const yaw = alongX ? o.yaw : o.yaw + Math.PI / 2;
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  const out: [boolean, boolean] = [true, true];
  for (let k = 0; k < 2; k++) {
    const along = (k === 0 ? -1 : 1) * long;
    for (const across of [0, -half, half]) {
      // The point `along` m along the wall and `across` m across it (the box's own z, turned as it is).
      const ex = o.x + along * c + across * s;
      const ez = o.z - along * s + across * c;
      for (const q of others) {
        if (q === o || Math.abs(wrapTile(q.x - ex)) > q.r + 1 || Math.abs(wrapTile(q.z - ez)) > q.r + 1) continue;
        if (obstacleDistance(q, ex, ez, toward) < MEETS) out[k] = false;
      }
    }
  }
  return out;
}

/**
 * A wood's tree, its foot on the ground at (x, ground, z), `height` m tall:
 * a conifer of two cones, or on a map with broadleaf woods (F6.6) a trunk
 * and a round crown, in the map's canopy colour.
 */
function woodTree(palette: GroundPalette, x: number, ground: number, z: number, height: number, random: () => number): Part[] {
  return palette.woods === 'broadleaf'
    ? woodTreeParts(x, ground, z, height, random, palette.canopy)
    : coniferParts(x, ground, z, height, random, palette.canopy);
}

/** A wood's canopy starts this far inside its outline, where its first trees' crowns meet it, m; its rings are about this far apart. */
const CANOPY_INSET = 4;
const CANOPY_RING = 12;
/** Trees stand this far inside a wood's outline, about this far apart round it, m. */
const TREE_INSET = 1.5;
const TREE_STEP = 6.5;

/**
 * A wood (F5.16, src/sim/map-woods.ts): a row of conifers just inside its
 * outline, where the tank meets their trunks and stops, and behind them
 * the wood's mass, a canopy of dark crowns 8 to 12 m up over the rest of
 * it, in rings shrinking to its middle, with a face down to the ground all
 * round, so nothing shows through between the trunks. The outline is a
 * ring every point of which its middle sees, so each ring is the outline
 * drawn in towards the middle.
 */
function* woodParts(w: MapWood, palette: GroundPalette, random: () => number, parts: Part[]): Generator<void, void, void> {
  let trees = 0;
  const pts = w.outline;
  const n = pts.length;
  /** Outline point i drawn `inset` m in towards the middle, or a fraction `f` of the way out from the middle to it. */
  const inward = (i: number, inset: number): [number, number] => {
    const [px, pz] = pts[i];
    const dx = px - w.x;
    const dz = pz - w.z;
    const r = Math.hypot(dx, dz) || 1;
    const f = Math.max(0, (r - inset) / r);
    return [w.x + dx * f, w.z + dz * f];
  };
  // A row of trees round the edge (one row: the canopy's face behind it hides the rest).
  let carry = random() * TREE_STEP;
  for (let i = 0; i < n; i++) {
    const [ax, az] = inward(i, TREE_INSET);
    const [bx, bz] = inward((i + 1) % n, TREE_INSET);
    const length = Math.hypot(bx - ax, bz - az);
    for (let t = carry; t < length; t += TREE_STEP) {
      const tx = ax + ((bx - ax) * t) / length + (random() - 0.5) * 1.5;
      const tz = az + ((bz - az) * t) / length + (random() - 0.5) * 1.5;
      parts.push(...woodTree(palette, tx, groundHeight(tx, tz), tz, 9 + random() * 4, random));
      carry = t + TREE_STEP - length;
      if (++trees % TREES_A_STEP === 0) yield;
    }
    if (length <= carry) carry -= length;
  }
  // The canopy: rings from its rim (7 m up, CANOPY_INSET inside the outline) in to the middle.
  let reach = Infinity;
  for (const [px, pz] of pts) reach = Math.min(reach, Math.hypot(px - w.x, pz - w.z));
  const rings = Math.max(1, Math.round((reach - CANOPY_INSET) / CANOPY_RING));
  const positions: number[] = [];
  const index: number[] = [];
  const vertex = (x: number, z: number, lift: number): number => {
    positions.push(x, groundHeight(x, z) + lift, z);
    return positions.length / 3 - 1;
  };
  /** A triangle facing up (+y), whichever way round its corners come. */
  const up = (a: number, b: number, c: number) => {
    const ax = positions[3 * a];
    const az = positions[3 * a + 2];
    const cross = (positions[3 * b] - ax) * (positions[3 * c + 2] - az) - (positions[3 * b + 2] - az) * (positions[3 * c] - ax);
    // Seen from above with +x east and +z south, a turn from b to c that is negative here faces up.
    if (cross < 0) index.push(a, b, c);
    else index.push(a, c, b);
  };
  const ringAt: number[][] = [];
  for (let k = 0; k < rings; k++) {
    const line: number[] = [];
    for (let i = 0; i < n; i++) {
      const [rx, rz] = inward(i, CANOPY_INSET);
      const f = 1 - k / rings;
      line.push(vertex(w.x + (rx - w.x) * f, w.z + (rz - w.z) * f, k === 0 ? 7 : 8 + random() * 4));
    }
    ringAt.push(line);
  }
  const middle = vertex(w.x, w.z, 8 + random() * 4);
  for (let k = 0; k < rings; k++) {
    const outer = ringAt[k];
    const inner = k + 1 < rings ? ringAt[k + 1] : null;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      if (inner) {
        up(outer[i], outer[j], inner[j]);
        up(outer[i], inner[j], inner[i]);
      } else up(outer[i], outer[j], middle);
    }
  }
  // The face down to the ground all round, facing out: the rim's vertices and a foot under each.
  const rim = ringAt[0];
  const feet = rim.map((v) => {
    const fx = positions[3 * v];
    const fz = positions[3 * v + 2];
    positions.push(fx, groundHeight(fx, fz) - 0.5, fz);
    return positions.length / 3 - 1;
  });
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const a = rim[i];
    const b = rim[j];
    // Facing away from the middle: the side the quad's outward normal points to.
    const mx = (positions[3 * a] + positions[3 * b]) / 2 - w.x;
    const mz = (positions[3 * a + 2] + positions[3 * b + 2]) / 2 - w.z;
    const ex = positions[3 * b] - positions[3 * a];
    const ez = positions[3 * b + 2] - positions[3 * a + 2];
    // (a, b, foot of a) has its normal along (ez, 0, -ex): out when that points away from the middle.
    if (ez * mx - ex * mz > 0) index.push(a, b, feet[i], b, feet[j], feet[i]);
    else index.push(a, feet[i], b, b, feet[i], feet[j]);
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3));
  geometry.setIndex(index);
  parts.push({ geometry, color: (_, p) => shade(palette.canopy, 0.7 + 0.2 * patch(p.x * 7, p.z * 7) - 0.15) });
}

/**
 * A finite map's woods (MapEdge): two rows of trees just behind the line
 * the tank stops on, so it meets their trunks, and behind them the woods'
 * mass, a ribbon of dark crowns 8 to 12 m high, out to the edge.
 */
function* edgeParts(map: MapDef, push: (x: number, z: number, parts: Part[]) => void): Generator<void, void, void> {
  const edge = map.edge;
  if (edge == null) return;
  const palette = map.scenery?.palette ?? PLAIN;
  const half = map.size / 2;
  const random = rng(map.scatter.seed + 7);
  const line = half - edge.barrier;
  // A winding edge (F5.15) comes in from the straight line by edgeInset, and each side's trees run on into the corners.
  const wiggle = edge.wiggle;
  const lineAt = (side: number, along: number) => line - edgeInset(wiggle, line, side, along);
  const reach = line + 2 * (wiggle?.amplitude ?? 0);
  let trees = 0;
  for (let side = 0; side < 4; side++) {
    // The rows of trees, the first 3 m behind the line (so the tank's nose stops short of their crowns), the second 5 m further and half a step along.
    // Broadleaf crowns are wider: one row fills the line (F6.6).
    const rows = palette.woods === 'broadleaf' ? 1 : 2;
    for (let row = 0; row < rows; row++) {
      const step = 6.5;
      for (let along = -reach + row * step * 0.5; along < reach; along += step) {
        const back = 3 + row * 5 + random() * 1.5;
        const at = along + (random() - 0.5) * 2;
        const [x, z] = onSide(side, lineAt(side, at) + back, at);
        const height = 9 + random() * 4;
        // A road of the map's own runs on into the woods between the trees, and round a winding edge's corner a side's rows stop once deep in the next side's woods (F5.15).
        if (onMapRoad(x, z, 3) || (wiggle !== undefined && pastEdgeLine(half, edge.barrier, wiggle, x, z, -20))) continue;
        push(x, z, woodTree(palette, x, groundHeight(x, z), z, height, random));
        if (++trees % TREES_A_STEP === 0) yield;
      }
    }
    // The woods' mass behind them: crowns from 12 m behind the line to the edge, in 10 m steps along.
    // Each step's heights are shared with the next, so no gap opens between them for the sky to show through.
    const to = half;
    const step = 10;
    let face = 8 + random() * 4;
    let top = 9 + random() * 3;
    for (let along = -half; along < half; along += step) {
      const nextFace = 8 + random() * 4;
      const nextTop = 9 + random() * 3;
      const from0 = lineAt(side, along) + 12;
      const from1 = lineAt(side, along + step) + 12;
      const corners: [number, number, number][] = [];
      for (const [a, d, lift] of [
        [along, from0, 0],
        [along, from0 + 4, face],
        [along, to, top],
        [along + step, from1, 0],
        [along + step, from1 + 4, nextFace],
        [along + step, to, nextTop],
      ] as const) {
        const [x, z] = onSide(side, d, a);
        corners.push([x, groundHeight(x, z) + lift - (lift === 0 ? 0.5 : 0), z]);
      }
      face = nextFace;
      top = nextTop;
      const positions = new Float32Array(corners.flat());
      const geometry = new BufferGeometry();
      geometry.setAttribute('position', new BufferAttribute(positions, 3));
      // The face towards the map (0 1 4 3) and the top (1 2 5 4), each as two triangles facing in and up.
      geometry.setIndex([0, 4, 1, 0, 3, 4, 1, 5, 2, 1, 4, 5]);
      const [mx, mz] = onSide(side, (from0 + from1) / 2, along + step / 2);
      push(mx, mz, [{ geometry, color: shade(palette.canopy, 0.75 + random() * 0.2) }]);
    }
    yield;
  }
}

/**
 * The low hills beyond a finite map's edge, out `edge.beyond` m past it on
 * the HILL_CELL grid: twelve meshes round the map's square, so the renderer
 * skips those out of view.
 */
function hillGeometries(map: MapDef): BufferGeometry[] {
  const edge = map.edge;
  if (edge == null) return [];
  const half = map.size / 2;
  const far = half + edge.beyond;
  const out: BufferGeometry[] = [];
  /** The hills over the rectangle x0..x1, z0..z1 (multiples of HILL_CELL), facing up. */
  const piece = (x0: number, x1: number, z0: number, z1: number) => {
    const nx = Math.round((x1 - x0) / HILL_CELL);
    const nz = Math.round((z1 - z0) / HILL_CELL);
    const positions = new Float32Array((nx + 1) * (nz + 1) * 3);
    for (let j = 0; j <= nz; j++) {
      for (let i = 0; i <= nx; i++) {
        const x = x0 + i * HILL_CELL;
        const z = z0 + j * HILL_CELL;
        const k = (j * (nx + 1) + i) * 3;
        positions[k] = x;
        positions[k + 1] = fieldHeight(x, z);
        positions[k + 2] = z;
      }
    }
    const index: number[] = [];
    for (let j = 0; j < nz; j++) {
      for (let i = 0; i < nx; i++) {
        const a = j * (nx + 1) + i;
        const b = a + 1;
        const d = a + nx + 1;
        const c = d + 1;
        index.push(a, c, b, a, d, c);
      }
    }
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(positions, 3));
    geometry.setIndex(index);
    out.push(geometry);
  };
  const snap = (v: number) => Math.round(v / HILL_CELL) * HILL_CELL;
  const outer = snap(far);
  const inner = snap(half);
  // North and south strips in four pieces each, the whole width; east and west in two, between them.
  for (let k = 0; k < 4; k++) {
    const x0 = -outer + (k * 2 * outer) / 4;
    const x1 = -outer + ((k + 1) * 2 * outer) / 4;
    piece(snap(x0), snap(x1), -outer, -inner);
    piece(snap(x0), snap(x1), inner, outer);
  }
  for (const [x0, x1] of [
    [-outer, -inner],
    [inner, outer],
  ]) {
    piece(x0, x1, -inner, 0);
    piece(x0, x1, 0, inner);
  }
  return out;
}

/**
 * The active map's ground (src/sim/maps/active-map.ts) with its obstacles,
 * its fixtures and scatter, one mesh per chunk: three tiles across on a map
 * that repeats, its own square once on a finite map, with its edge. Small
 * stones and bushes (the map's `scatter` a tile), low enough to pass under
 * the hull, give something near to see the ground go by.
 */
export function createTerrain(): Group {
  const steps = terrainSteps();
  for (;;) {
    const next = steps.next();
    if (next.done) return next.value;
  }
}

/**
 * createTerrain a piece at a time (F5.13): it yields after gathering the
 * parts and after merging each chunk, so the map system builds a map behind
 * the fade a few pieces a frame and no frame runs long in the headset.
 * Built from the active map, which must stay active until it is done.
 */
export function* terrainSteps(): Generator<void, Group, void> {
  const map = activeMap();
  const palette = map.scenery?.palette ?? PLAIN;
  const range = map.fixtures.includes('range');
  const course = map.fixtures.includes('course');
  /** How many cells the drawn ground spans each way from its middle: three tiles across, or the finite map's square. */
  const halfCells = Math.round(((map.repeats ? 1.5 : 0.5) * TILE) / CELL);
  /** The side of each separately drawn square of ground, m: half a tile, so 6 × 6 squares on the training area; about 400 m on a finite map. */
  const chunk = map.repeats ? TILE / 2 : TILE / Math.max(1, Math.round(TILE / FINITE_CHUNK));
  const chunkCells = chunk / CELL;
  /** The tiles drawn round the middle one: one each way on a map that repeats, none on a finite one. */
  const copies = map.repeats ? 1 : 0;
  const chunks = (2 * halfCells) / chunkCells;
  const parts: Part[][] = [];
  for (let c = 0; c < chunks; c++) {
    for (let r = 0; r < chunks; r++) {
      const ix0 = -halfCells + r * chunkCells;
      const iz0 = -halfCells + c * chunkCells;
      parts.push([{ geometry: groundGeometry(ix0, iz0, chunkCells), color: (_, p) => groundColour(map, palette, p.x, p.z) }]);
      yield;
    }
  }
  const edge = halfCells * CELL;
  /** The parts of the chunk that (x, z) is in. */
  const chunkAt = (x: number, z: number) => {
    const r = Math.min(chunks - 1, Math.max(0, Math.floor((x + edge) / chunk)));
    const c = Math.min(chunks - 1, Math.max(0, Math.floor((z + edge) / chunk)));
    return parts[c * chunks + r];
  };
  // The range's roads, laid up the lane and across the start.
  if (range) for (const { part, x, z } of roadParts(edge)) chunkAt(x, z).push(part);
  // The map's own roads (F5.15).
  for (const { part, x, z } of mapRoadParts()) chunkAt(x, z).push(part);
  yield;
  // Its own bridges and water (F5.16).
  for (const { part, x, z } of mapBridgeParts()) chunkAt(x, z).push(part);
  // Its own woods (F5.16), each filed under the chunk its middle is in.
  const woodRandom = rng(map.scatter.seed + 11);
  for (const w of MAP_WOODS) {
    const wood: Part[] = [];
    yield* woodParts(w, palette, woodRandom, wood);
    chunkAt(w.x, w.z).push(...wood);
    yield;
  }
  const random = rng(map.scatter.seed);
  const scatter: [x: number, z: number, size: number, stone: boolean][] = [];
  for (let i = 0; i < map.scatter.count; i++) {
    const stone = i % 3 !== 0;
    scatter.push([(random() - 0.5) * TILE, (random() - 0.5) * TILE, stone ? 0.12 + random() * 0.2 : 0.25 + random() * 0.2, stone]);
  }
  const near = TILE / 2 + SCATTER_MARGIN;
  sceneryHouses = new Set(SCENERY.obstacles.filter((o) => o.kind === 'house'));
  joiners = wallJoiners(OBSTACLES);
  for (let tx = -copies; tx <= copies; tx++) {
    for (let tz = -copies; tz <= copies; tz++) {
      for (let k = 0; k < OBSTACLES.length; k++) {
        const o = OBSTACLES[k];
        const x = o.x + tx * TILE;
        const z = o.z + tz * TILE;
        chunkAt(x, z).push(...obstacleParts(o, x, z, random));
        if (k % OBSTACLES_A_STEP === OBSTACLES_A_STEP - 1) yield;
      }
      // The range's targets and markers: a copy per tile, like the obstacles.
      if (range) {
        for (const { parts, x, z } of allTargetParts(tx * TILE, tz * TILE)) chunkAt(x, z).push(...parts);
        for (const { parts, x, z } of allMarkerParts(tx * TILE, tz * TILE)) chunkAt(x, z).push(...parts);
      }
      // The biathlon course (F5.3a): its tracks, gates, firing boxes and boards, a copy per tile too.
      if (course) {
        for (const { part, x, z } of trackParts(tx * TILE, tz * TILE)) chunkAt(x, z).push(part);
        yield;
        for (const { parts, x, z } of courseFixtureParts(tx * TILE, tz * TILE)) chunkAt(x, z).push(...parts);
        yield;
      }
      for (let k = 0; k < scatter.length; k++) {
        if (k % SCATTER_A_STEP === SCATTER_A_STEP - 1) yield;
        const [sx, sz, size, stone] = scatter[k];
        const x = sx + tx * TILE;
        const z = sz + tz * TILE;
        // Random numbers are drawn for every copy, so the near ones look the same whatever the margin.
        const geometry = jitter(new OctahedronGeometry(size, 0), size * 0.4, random);
        const color = stone ? shade(STONE, 0.8 + random() * 0.3) : shade(palette.leaves, 0.85 + random() * 0.3);
        if (Math.abs(x) > near || Math.abs(z) > near) continue;
        // A road or the course's track is swept: nothing scattered on its surface, nor in the ford's water or the ditch.
        if ((range && onRoad(x, z)) || onMapRoad(x, z) || (course && (onCourse(x, z) || goingAt(x, z) === 2 || inDitch(x, z)))) continue;
        chunkAt(x, z).push({
          geometry,
          color,
          position: [x, groundHeight(x, z) + size * 0.25, z],
          scale: [1, stone ? 0.55 : 0.8, 1],
        });
      }
      yield;
    }
  }
  // The map's scenery (F6.6): its hedgerows, trees and buildings, a copy per tile like the obstacles.
  let drawn = 0;
  for (let tx = -copies; tx <= copies; tx++) {
    for (let tz = -copies; tz <= copies; tz++) {
      const dx = tx * TILE;
      const dz = tz * TILE;
      for (const run of SCENERY.hedges) {
        // Cut where it crosses a square's side, so each square draws only its own ground's hedges (test/maps.test.ts).
        for (const piece of cutAtSquares(run, chunk, edge)) {
          const [mx, mz] = piece.points[Math.floor(piece.points.length / 2)];
          chunkAt(mx + dx, mz + dz).push(...shifted(hedgeParts(piece, palette), dx, dz));
        }
        if (++drawn % 8 === 0) yield;
      }
      for (const t of SCENERY.trees) {
        chunkAt(t.x + dx, t.z + dz).push(...shifted(treeParts(t.style, t.x, t.z, t.seed, palette, t.hedgerow), dx, dz));
        if (++drawn % TREES_A_STEP === 0) yield;
      }
      for (const b of SCENERY.buildings) chunkAt(b.x + dx, b.z + dz).push(...shifted(buildingParts(b), dx, dz));
      yield;
    }
  }
  // A finite map's woods, filed into the squares along its edge.
  yield* edgeParts(map, (x, z, list) => chunkAt(x, z).push(...list));
  const group = new Group();
  group.name = 'Ground';
  group.userData.map = map.id;
  for (let k = 0; k < parts.length; k++) {
    const mesh = new Mesh(yield* mergePartsSteps(parts[k], undefined, true), material);
    mesh.name = `Ground ${k % chunks},${Math.floor(k / chunks)}`;
    // Where each plain hedge piece's vertices lie, to draw a gap pushed through it (docs/hedge-gaps.md, HedgeGapSystem).
    const pieces = taggedRanges(parts[k]);
    if (pieces.length > 0) mesh.userData.hedgePieces = pieces;
    group.add(mesh);
    yield;
  }
  const hills = hillGeometries(map);
  yield;
  for (let k = 0; k < hills.length; k++) {
    const mesh = new Mesh(
      yield* mergePartsSteps(
        [{ geometry: hills[k], color: (_, p) => shade(palette.hills, 0.9 + 0.2 * patch(p.x * 3, p.z * 3) - 0.1) }],
        undefined,
        true,
      ),
      material,
    );
    mesh.name = `Ground hills ${k}`;
    group.add(mesh);
  }
  return group;
}
