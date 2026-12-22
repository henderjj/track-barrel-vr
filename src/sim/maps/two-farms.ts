/**
 * Two Farms (F5.21, docs/two-farms-map.md): the capture the flag map of
 * docs/ctf-plan.md, to the layout John approved on 2026-12-02. A 1.9 km
 * square with a natural edge, a farm at each end with a team's flag in its
 * walled yard, and a winding river across the middle crossed in three
 * places: a stone bridge in a village on the road in the middle, and a
 * ford on each flank.
 *
 * It is fair to both teams by being the same turned half round its middle:
 * one half (the south, team 0's) is laid out here, and every height, wood,
 * wall, rock, track, fighting position and gun of the north half is its
 * partner turned half round (./half-turn.ts). Each team has a wood on its
 * left giving cover to the ford on that flank, and open rolling ground on
 * its right with a ridge looking down on the other ford. Farm tracks join
 * the three lanes on each bank, so a tank can switch lanes before it
 * commits to a crossing.
 *
 * No mode is played on it yet (capture the flag is F5.22): Practice → Map
 * drives it freely. Its positions and road graph are for F5.20's tank AI.
 *
 * Engine-free. It imports only the map's types, its sums, its look, the
 * road's path and the seeded random numbers, none of which import anything
 * at run time beyond the active map, so the modes can import its numbers.
 */

import type { RouteLeg } from '../crew-bot.js';
import { DECK_Y, parapets } from '../map-bridges.js';
import { roadFlat, roadOffset } from '../map-roads.js';
import { naturalWood, outsideWoods, type WoodCut, type WoodWobble, woodStrips } from '../map-woods.js';
import type { NavPlace } from '../nav-course.js';
import { rng } from '../random.js';
import { RoadPath } from '../road-path.js';
import { turnLine, turnObstacle, turnPoint, turnPosition, turnRidge, turnWood } from './half-turn.js';
import { FARM_SUMMER } from './looks.js';
import { type MapScenery, NORMANDY, orchard, patchwork, type SceneryTrees, stand } from '../scenery.js';
import { besideRoad, cottage, railFence, stoneWall } from './walls.js';
import { crestOf, pastEdgeLine, windingEdgeLine } from './map-areas.js';
import {
  block,
  type EdgeWiggle,
  type MapBridge,
  type MapDef,
  type MapEdge,
  type MapLine,
  type MapPosition,
  type MapRoad,
  type MapRoadGraph,
  type MapSpawn,
  type MapTeam,
  type MapWater,
  type MapWood,
  type Obstacle,
  type Relief,
  rock,
} from './map-def.js';

/** The map's side, m. */
export const TWO_FARMS_SIZE = 1920;
const HALF = TWO_FARMS_SIZE / 2;
/** Spacing of the height field's samples, m. */
const CELL = 16;

type P = readonly [number, number];

/** The rolling country, as the convoy road's but each wave a cosine (started at π/2), so the ground is the same turned half round. */
const WAVES = [
  [1.2, 5, 4, Math.PI / 2],
  [0.7, 4, -11, Math.PI / 2],
  [0.4, -14, 9, Math.PI / 2],
] as const;

/**
 * The river: east and west across the whole map through the middle,
 * winding north in the west and south in the east (the same turned half
 * round), straight across the road for `straight` m either side of the
 * bridge and easing into its bends over `ease` m. Its bed and water are the
 * convoy road's: a V `depth` m deep and `half` m either side of its middle,
 * water at `water` m, too deep to drive into, its banks stopping a tank,
 * but at each ford the bed shoals (FORD) and a tank wades across.
 */
export const RIVER = { half: 28, depth: 3.2, water: -1.2, straight: 45, ease: 260 } as const;

/** The river's middle line at x: its z, m. An odd function of x, so the river is its own partner. */
export function riverZ(x: number): number {
  const off = Math.abs(x) - RIVER.straight;
  if (off <= 0) return 0;
  const t = Math.min(1, off / RIVER.ease);
  const ease = t * t * (3 - 2 * t);
  return ease * (70 * Math.sin((2 * Math.PI * x) / 1400) + 18 * Math.sin((2 * Math.PI * x) / 430));
}

/** Its middle line, sampled every RIVER_STEP m from beyond the map's west edge to beyond its east, through x = 0. */
const RIVER_STEP = 16;
const RIVER_REACH = 73;
const RIVER_LINE: readonly P[] = Array.from({ length: 2 * RIVER_REACH + 1 }, (_, k) => {
  const x = (k - RIVER_REACH) * RIVER_STEP;
  return [x, riverZ(x)] as const;
});
const RIVER_LINES: readonly MapLine[] = RIVER_LINE.slice(1).map(([x, z], k) => {
  const [px, pz] = RIVER_LINE[k];
  return { x: px, z: pz, bearing: Math.atan2(x - px, -(z - pz)), length: Math.hypot(x - px, z - pz) };
});
/** How far along the river's line from its west end the point of it at x is, m. */
function riverAlong(x: number): number {
  let s = 0;
  for (let k = 1; k < RIVER_LINE.length; k++) {
    const [ax, az] = RIVER_LINE[k - 1];
    const [bx, bz] = RIVER_LINE[k];
    const length = Math.hypot(bx - ax, bz - az);
    if (x <= bx) return s + (length * (x - ax)) / (bx - ax);
    s += length;
  }
  return s;
}

/**
 * The fords, one on each flank `x` m either side of the middle: the bed
 * shoals to `shoal` of its depth over `flat` m either side of the crossing,
 * deepening again over `ramp` m beyond. With the water at -1.2 m the ford
 * is about 0.55 m deep and 18 m wide: the tank wades it, and faster than 8
 * km/h it drowns its engine (src/sim/going.ts FORD_SPEED).
 */
export const FORD = { x: 440, shoal: 0.68, flat: 22, ramp: 45 } as const;
/** The fords' crossings, west then east: where each flank track meets the river's middle. */
export const FORDS: readonly P[] = [
  [-FORD.x, riverZ(-FORD.x)],
  [FORD.x, riverZ(FORD.x)],
];
const RIVER_SWELL = (() => {
  const out: [number, number][] = [];
  for (const [x] of FORDS) {
    const a = riverAlong(x);
    out.push(
      [a - FORD.flat - FORD.ramp - 30, 1],
      [a - FORD.flat - FORD.ramp, 1],
      [a - FORD.flat, FORD.shoal],
      [a + FORD.flat, FORD.shoal],
      [a + FORD.flat + FORD.ramp, 1],
      [a + FORD.flat + FORD.ramp + 30, 1],
    );
  }
  return out;
})();
const RIVER_BED: Relief = { kind: 'channel', lines: RIVER_LINES, half: RIVER.half, depth: RIVER.depth, swell: RIVER_SWELL };
/** The rolling waves are stilled this far either side of the river's middle, and fully rolling this much further out, m. */
const RIVER_FLAT_HALF = RIVER.half + 8;
const RIVER_FLAT_BLEND = 40;
/** Where the deep river's water reaches from its middle, m. */
const WATER_HALF = RIVER.half * (1 + RIVER.water / RIVER.depth);

/** How far (x, z) is from the river's middle line, m. */
export function riverOffset(x: number, z: number): number {
  let best = Infinity;
  for (let k = 1; k < RIVER_LINE.length; k++) {
    const [ax, az] = RIVER_LINE[k - 1];
    const dx = RIVER_LINE[k][0] - ax;
    const dz = RIVER_LINE[k][1] - az;
    const u = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)));
    best = Math.min(best, Math.hypot(ax + dx * u - x, az + dz * u - z));
  }
  return best;
}

/** The stone bridge carrying the road over the river at the middle. */
export const TWO_FARMS_BRIDGE: MapBridge = { x: 0, z: 0, alongZ: true, half: 4, length: 2 * RIVER.half + 8, y: DECK_Y };

/** The river's water: a sheet over each stretch of its line. */
const WATERS: readonly MapWater[] = (() => {
  const out: MapWater[] = [];
  for (let k = 1; k < RIVER_LINE.length; k++) {
    const [ax, az] = RIVER_LINE[k - 1];
    const [bx, bz] = RIVER_LINE[k];
    if (bx < -HALF || ax > HALF) continue;
    const pad = WATER_HALF + 2;
    out.push({
      west: Math.max(-HALF, ax),
      east: Math.min(HALF, bx),
      north: Math.min(az, bz) - pad,
      south: Math.max(az, bz) + pad,
      y: RIVER.water,
    });
  }
  return out;
})();

/** The fords' banks are open this far either side of each crossing's x, m: where the bed is shoal enough to wade. */
const FORD_GAP = FORD.flat + 18;

/**
 * The river's banks: a box along each stretch the width of the deep
 * water, that a tank stops against, as on the convoy road, with a gap at
 * the bridge (its parapets close it) and one at each ford.
 */
const RIVER_BANKS: readonly Obstacle[] = (() => {
  const out: Obstacle[] = [];
  const height = RIVER.depth - 0.5;
  const stretch = (ax: number, az: number, bx: number, bz: number) => {
    const length = Math.hypot(bx - ax, bz - az);
    if (length < 0.5) return;
    out.push(
      block('edge', (ax + bx) / 2, (az + bz) / 2, length / 2 + 3, WATER_HALF, Math.atan2(-(bz - az) / length, (bx - ax) / length), height),
    );
  };
  const gaps: [number, number][] = [
    [-TWO_FARMS_BRIDGE.half - 3.1, TWO_FARMS_BRIDGE.half + 3.1],
    [-FORD.x - FORD_GAP, -FORD.x + FORD_GAP],
    [FORD.x - FORD_GAP, FORD.x + FORD_GAP],
  ];
  for (let k = 1; k < RIVER_LINE.length; k++) {
    let [ax, az] = RIVER_LINE[k - 1];
    const [bx, bz] = RIVER_LINE[k];
    if (bx < -HALF || ax > HALF) continue;
    // Cut round each gap: a box runs 3 m past its ends, so it stops 3 m short.
    let done = false;
    for (const [lo, hi] of gaps) {
      if (bx <= lo || ax >= hi) continue;
      if (ax < lo) stretch(ax, az, lo, riverZ(lo));
      if (bx > hi) {
        ax = hi;
        az = riverZ(hi);
      } else done = true;
    }
    if (!done) stretch(ax, az, bx, bz);
  }
  return out;
})();

/** The farms: team 0's (the south's) in the middle of its half, the other turned half round. The walled yard's middle, its half sizes, and its flat ground's radius, m. */
export const FARM = { x: 0, z: 560, hx: 35, hz: 27, radius: 60, blend: 30 } as const;
/** Each gateway in the yard's walls is this wide, m, in the middle of its side: four, so the yard is never a trap. */
export const GATEWAY = 12;
/** The flag's mast: in the yard's open north half, clear of the buildings along its south wall. */
export const FLAG = { x: 0, z: 552 } as const;
/** The flag's ring a tank halts in to take it (docs/ctf-plan.md), m across. */
export const FLAG_RING = 25;

/**
 * The yard's walls: each side in two pieces either side of its gateway,
 * 1.4 m high (below a Sherman's hull top). The north and south walls run
 * on over the corners; the west and east walls stop at their inner faces,
 * so no two walls' tops overlap and flicker.
 */
const YARD_WALLS: readonly Obstacle[] = (() => {
  const out: Obstacle[] = [];
  const { x, z, hx, hz } = FARM;
  const g = GATEWAY / 2;
  const t = 0.35;
  const h = 1.4;
  for (const s of [-1, 1]) {
    // North and south walls, west and east of their gateways, out over the corners.
    const lenX = (hx + t - g) / 2;
    out.push(block('wall', x - g - lenX, z + s * hz, lenX, t, 0, h), block('wall', x + g + lenX, z + s * hz, lenX, t, 0, h));
    // West and east walls, north and south of theirs, up to the inner faces of the others.
    const lenZ = (hz - t - g) / 2;
    out.push(block('wall', x + s * hx, z - g - lenZ, t, lenZ, 0, h), block('wall', x + s * hx, z + g + lenZ, t, lenZ, 0, h));
  }
  return out;
})();
/** The farmhouse and the barn along the yard's south wall, either side of its gateway. */
const FARM_HOUSES: readonly Obstacle[] = [
  block('house', -20, 576, 9, 5, 0, 4.5),
  { ...block('house', 21, 575, 10, 6, 0, 5.5), building: 'barn' },
];

/** The village round the bridge stands on flat ground VILLAGE.radius m round it. */
export const VILLAGE = { x: 0, z: 0, radius: 100, blend: 40 } as const;

/**
 * The centre road's corners, from the bridge south to the farm's north
 * gateway (the north half is it turned half round): straight off the
 * bridge, west round the churchyard, back east past the farmstead, and
 * north into the farm (docs/two-farms-map.md, "The way to the bridge").
 */
const ROAD_CORNERS: readonly P[] = [
  [0, 0],
  [0, 62],
  [-58, 140],
  [-38, 205],
  [35, 262],
  [92, 330],
  [66, 405],
  [0, 468],
  [0, FARM.z - FARM.hz],
];
/** The road's points are about this far apart along its rounded curve, m. */
const ROAD_POINT_STEP = 40;
/**
 * The road as points along its rounded corners about ROAD_POINT_STEP m
 * apart, so the AI's road graph, joining them straight, keeps to the road
 * as drawn. The straight run off the bridge stays one leg, so a tank leaves
 * the deck straight rather than cutting the first bend at the parapets' ends.
 */
const ROAD_SOUTH: readonly P[] = (() => {
  const rounded = new RoadPath(ROAD_CORNERS, 40);
  const straight = ROAD_CORNERS[1][1];
  const n = Math.max(2, Math.round(rounded.length / ROAD_POINT_STEP));
  const out: P[] = [ROAD_CORNERS[0], ROAD_CORNERS[1]];
  for (let i = 1; i < n; i++) {
    const q = rounded.at((rounded.length * i) / n);
    if (q.z >= straight + 25) out.push([Math.round(q.x * 10) / 10, Math.round(q.z * 10) / 10]);
  }
  out.push(ROAD_CORNERS[ROAD_CORNERS.length - 1]);
  return out;
})();
/** The south half of the road as drawn, from the bridge's middle: what the village, churchyard and farmstead are laid beside. */
const SOUTH_ROAD = new RoadPath(ROAD_SOUTH, 40);

/** Points 9 m to the road's left (east on the way south), s0 to s1 m from the bridge's middle: the churchyard's verge wall. */
const verge = (s0: number, s1: number) => besideRoad(SOUTH_ROAD, s0, s1, 9);
/**
 * What stands along the road on the south bank, so a tank keeps to it on
 * the way to the bridge (docs/two-farms-map.md, "The way to the bridge"):
 * - wing walls fanning out from the bridge's end;
 * - the village: cottages either side of the road off the bridge, each
 *   with its walled back garden;
 * - the churchyard on the inside of the road's western bend, walled, its
 *   west wall along the road's verge, the church in it;
 * - the farmstead on the inside of its eastern bend: a walled yard with a
 *   gateway onto the road, the farmhouse and the barn along its walls;
 * - post-and-rail fences with open gates far out, from the churchyard to
 *   the river and from the farmstead to the south-west wood, which stop a
 *   tank cutting across the fields but hide nothing.
 */
const ROADSIDE: readonly Obstacle[] = [
  ...stoneWall(
    [
      [5.2, 33],
      [13, 45],
      [24, 60],
      [26, 86],
    ],
    { height: 1.1, piece: 15, kink: 0.2, seed: 301 },
  ),
  ...stoneWall(
    [
      [-5.2, 33],
      [-10, 39.5],
    ],
    { height: 1.1, piece: 15, kink: 0, seed: 302 },
  ),
  ...cottage(SOUTH_ROAD, 70, 12, { hx: 5.5, hz: 4.5, garden: 8, height: 3.6 }, 311),
  ...cottage(SOUTH_ROAD, 62, -15, { hx: 6, hz: 4.5, garden: 14, height: 3.8 }, 312),
  ...cottage(SOUTH_ROAD, 86, -15, { hx: 5, hz: 4.5, garden: 14, height: 3.4 }, 313),
  ...cottage(SOUTH_ROAD, 112, -16, { hx: 6, hz: 5, garden: 16, height: 4 }, 314),
  ...cottage(SOUTH_ROAD, 140, -15, { hx: 5.5, hz: 4.5, garden: 14, height: 3.6 }, 315),
  // The churchyard, a closed ring, and its church.
  ...stoneWall([...verge(98, 178), [24, 170], [26, 86], verge(98, 98)[0]], { height: 1.4, piece: 20, kink: 0.4, seed: 321 }),
  { ...block('house', -2, 128, 13, 6, 1.45, 8), building: 'church' },
  // The farmstead's yard, its gateway onto the road at the start of its east wall, the farmhouse along its north wall and the barn along its west.
  ...stoneWall(
    [
      [52, 340],
      [58, 386],
      [10, 390],
      [6, 302],
      [44, 297],
      [52, 340],
    ],
    { height: 1.4, piece: 18, kink: 0.3, seed: 331 },
    [5],
    10,
  ),
  block('house', 26, 312, 9, 5, -0.12, 5),
  { ...block('house', 18, 360, 4.5, 11, 0.05, 5), building: 'barn' },
  // The churchyard's field fenced to the river, a gate onto the meadow in each fence.
  ...railFence(
    [
      [26, 86],
      [80, 84],
      [104, 60],
      [106, 24],
    ],
    341,
    [50],
  ),
  ...railFence(
    [
      [24, 170],
      [70, 168],
      [80, 84],
    ],
    343,
    [40],
  ),
  // The farmstead's field fence west to the south-west wood, its gate by the wood.
  ...railFence(
    [
      [7, 345],
      [-70, 343],
      [-140, 340],
      [-204, 342],
    ],
    345,
    [190],
  ),
];
/** The whole road, from the north farm's south gateway to the south farm's north gateway, corners rounded. */
export const CENTRE_ROAD = new RoadPath([...turnLine(ROAD_SOUTH).reverse(), ...ROAD_SOUTH.slice(1)], 40);
/** The road's half-width, m. */
export const ROAD_HALF = 3.5;

/** A ford's track's ends: this far either side of the river's middle, m. */
const FORD_REACH = 45;
/**
 * The flank tracks out of the farm's side gateways: west to the west ford
 * through the south-west wood, east to the east ford over the east ridge's
 * saddle (each ends at its ford's south bank).
 */
const WEST_TRACK: readonly P[] = [
  [FARM.x - FARM.hx, FARM.z],
  [-150, 548],
  [-290, 450],
  [-390, 290],
  [-440, 140],
  [FORDS[0][0], FORDS[0][1] + FORD_REACH],
];
const EAST_TRACK: readonly P[] = [
  [FARM.x + FARM.hx, FARM.z],
  [150, 550],
  [290, 460],
  [380, 320],
  [440, 180],
  [FORDS[1][0], FORDS[1][1] + FORD_REACH],
];
/** A flank lane whole: from the south farm's west gateway, through the west ford, to the north farm's west gateway. The other flank is it turned half round. */
const FLANK: readonly P[] = [...WEST_TRACK, ...turnLine(EAST_TRACK).reverse()];
export const FLANK_TRACKS: readonly RoadPath[] = [new RoadPath(FLANK, 30), new RoadPath(turnLine(FLANK), 30)];
/** A track's end within 30 m of one of the road's points is moved onto it, so the AI's graph joins them there. */
function ontoRoad(track: readonly P[]): P[] {
  const out = track.map((p): P => [p[0], p[1]]);
  for (const k of [0, out.length - 1]) {
    let best = 30;
    for (const q of ROAD_SOUTH) {
      const d = Math.hypot(q[0] - track[k][0], q[1] - track[k][1]);
      if (d < best) [best, out[k]] = [d, q];
    }
  }
  return out;
}
/**
 * The farm tracks across the south bank: the west one from the west track
 * (south of its wood) to the road's western bend, past the churchyard's
 * fence; the east one from the road's eastern bend, by the farmstead, to
 * the east track. Each meets the road at a bend, never short of the
 * fences, so neither is a way round the road to the bridge.
 */
const WEST_CROSS_TRACK: readonly P[] = ontoRoad([
  [-440, 140],
  [-320, 200],
  [-200, 250],
  [-110, 238],
  [-45, 205],
]);
const EAST_CROSS_TRACK: readonly P[] = ontoRoad([
  [92, 330],
  [140, 330],
  [260, 300],
  [380, 320],
]);
/** The track from the farm's south gateway back to the start line in the wood. */
const BACK_TRACK: readonly P[] = [
  [FARM.x, FARM.z + FARM.hz],
  [0, 650],
  [0, 730],
];
/**
 * The south team's spawns (docs/ctf-spawns.md), in lane order: the back
 * spawn at the start line in the wood behind the farm, then the west and
 * east spawns either side of it, behind the guns, each facing out along
 * its own farm track. The north team's are them turned half round.
 */
export const SPAWN_SPREAD = { x: 330, z: 660 } as const;
/** The west and east spawns' tracks: out to the corner where the west track enters the south-west wood, and where the east track starts its climb to the ridge. */
const WEST_SPAWN_TRACK: readonly P[] = [[-SPAWN_SPREAD.x, SPAWN_SPREAD.z], [-300, 560], WEST_TRACK[2]];
const EAST_SPAWN_TRACK: readonly P[] = [[SPAWN_SPREAD.x, SPAWN_SPREAD.z], [300, 560], EAST_TRACK[2]];
/** The farm tracks: across the bank off the road, back to the start, and out from the side spawns (each with its partner turned half round). */
const FARM_TRACKS: readonly (readonly P[])[] = [WEST_CROSS_TRACK, EAST_CROSS_TRACK, BACK_TRACK, WEST_SPAWN_TRACK, EAST_SPAWN_TRACK];
export const SIDE_TRACKS: readonly RoadPath[] = FARM_TRACKS.flatMap((t) => [new RoadPath(t, 30), new RoadPath(turnLine(t), 30)]);
/** A track's half-width, m: a farm track, a little narrower than the road. */
export const TRACK_HALF = 3;

/** A path's straight stretches as the map draws them, less any part within `cut` m along it of each of `skip` (a bridge's or a ford's middle). */
function stretches(path: RoadPath, half: number, skip: readonly P[], cut: number): MapRoad[] {
  const spans: [number, number][] = [];
  let from = 0;
  const at = skip
    .map(([x, z]) => path.nearest(x, z))
    .filter((s, k) => path.offset(skip[k][0], skip[k][1]) < 5)
    .sort((a, b) => a - b);
  for (const s of at) {
    spans.push([from, s - cut]);
    from = s + cut;
  }
  spans.push([from, path.length]);
  const out: MapRoad[] = [];
  for (const [a, b] of spans) {
    if (b - a < 1) continue;
    const pts = path.between(a, b);
    for (let k = 1; k < pts.length; k++) out.push({ from: pts[k - 1], to: pts[k], half });
  }
  return out;
}

/** The roads and tracks as drawn: the road but over the bridge (its deck is the road there), the tracks but through the fords' water. */
const ROADS: readonly MapRoad[] = [
  ...stretches(CENTRE_ROAD, ROAD_HALF, [[0, 0]], TWO_FARMS_BRIDGE.length / 2),
  ...FLANK_TRACKS.flatMap((t) => stretches(t, TRACK_HALF, FORDS, 20)),
  ...SIDE_TRACKS.flatMap((t) => stretches(t, TRACK_HALF, [], 0)),
];
/** The flat corridor the roads and tracks lie in, m. */
const ROAD_FLAT_HALF = 10;
const ROAD_FLAT_BLEND = 25;

/** How far (x, z) is from the middle of the nearest road or track, m. */
export function offRoads(x: number, z: number): number {
  return roadOffset(ROADS, x, z);
}

/** How much a wood's outline wobbles round its ellipse. */
function wobble(seed: number, scale = 1): WoodWobble {
  const random = rng(seed);
  return [
    [2, scale * (0.06 + 0.04 * random()), random() * 2 * Math.PI],
    [3, scale * (0.06 + 0.04 * random()), random() * 2 * Math.PI],
    [5, scale * (0.03 + 0.03 * random()), random() * 2 * Math.PI],
    [8, scale * (0.015 + 0.015 * random()), random() * 2 * Math.PI],
  ];
}

/** Two woods either side of the straight stretch a→b of a track, `clear` m back from its middle, cut straight along it, each `across` m deep. */
function woodsAlong(name: string, a: P, b: P, clear: number, across: number, seed: number): MapWood[] {
  const dx = b[0] - a[0];
  const dz = b[1] - a[1];
  const length = Math.hypot(dx, dz);
  const ux = dx / length;
  const uz = dz / length;
  // Its right, seen from a looking to b (forward turned a quarter clockwise from above, +x east and +z south).
  const nx = -uz;
  const nz = ux;
  const mx = (a[0] + b[0]) / 2;
  const mz = (a[1] + b[1]) / 2;
  const yaw = Math.atan2(-uz, ux);
  const out: MapWood[] = [];
  for (const side of [1, -1]) {
    const off = clear + across * 0.8;
    const cut: WoodCut = { x: mx + nx * side * clear, z: mz + nz * side * clear, out: [-nx * side, -nz * side] };
    out.push(
      naturalWood(name, mx + nx * side * off, mz + nz * side * off, length / 2, across, yaw, wobble(seed + (side > 0 ? 0 : 1), 0.8), [cut]),
    );
  }
  return out;
}

/** A hedgerow along a→b: a wood a few metres wide, its trees hiding what is behind it. */
function hedgerow(a: P, b: P, seed: number): MapWood {
  const dx = b[0] - a[0];
  const dz = b[1] - a[1];
  return naturalWood('hedgerow', (a[0] + b[0]) / 2, (a[1] + b[1]) / 2, Math.hypot(dx, dz) / 2, 5, Math.atan2(-dz, dx), wobble(seed, 0.4));
}

/**
 * The south half's woods: the south-west wood either side of the west
 * track (the hidden way to the west ford), a copse on the bank beside the
 * west ford, the start line's wood behind the farm either side of the
 * back track, a few copses, and hedgerows breaking up the open ground.
 */
const SOUTH_WOODS: readonly MapWood[] = [
  ...woodsAlong('south-west wood', WEST_TRACK[2], WEST_TRACK[3], 12, 70, 21),
  naturalWood('copse', -545, 80, 58, 40, 0.4, wobble(23)),
  naturalWood('start wood', -95, 775, 80, 50, 0, wobble(25), [{ x: -14, z: 775, out: [1, 0] }]),
  naturalWood('start wood', 95, 775, 80, 50, 0, wobble(26), [{ x: 14, z: 775, out: [-1, 0] }]),
  naturalWood('copse', 215, 385, 40, 32, 0.6, wobble(27)),
  naturalWood('copse', -235, 120, 40, 30, -0.3, wobble(28)),
  hedgerow([395, 420], [460, 398], 31),
  hedgerow([480, 398], [575, 440], 32),
  hedgerow([-270, 640], [-200, 684], 35),
  hedgerow([560, 300], [650, 330], 36),
];
export const TWO_FARMS_WOODS: readonly MapWood[] = [...SOUTH_WOODS, ...SOUTH_WOODS.map(turnWood)];
const SOUTH_WOOD_STRIPS: readonly Obstacle[] = SOUTH_WOODS.flatMap(woodStrips);

/**
 * The south team's ridge on its open right: a crest about 215 m south of
 * the middle from x 280 to 600, winding a little, 6 m high, with a saddle
 * where the east track crosses it, looking down its forward (north) slope
 * on the east ford 150 m off. The north team's is it turned half round.
 */
export const EAST_RIDGE: Extract<Relief, { kind: 'ridge' }> = {
  kind: 'ridge',
  crest: 215,
  west: 280,
  east: 600,
  fade: 70,
  height: 6,
  ahead: 90,
  behind: 60,
  blend: 30,
  round: true,
  bends: [
    [260, 15],
    [340, -9],
    [440, 3],
    [540, -15],
    [620, 11],
  ],
  swell: [
    [280, 0.85],
    [360, 1],
    [440, 0.5],
    [520, 1],
    [600, 0.85],
  ],
};
/** The low rise in front of the farm: 3.5 m high, 90 m north of the yard's middle, its back slope ending short of the yard's north wall. */
export const FARM_RISE: Extract<Relief, { kind: 'ridge' }> = {
  kind: 'ridge',
  crest: 470,
  west: -120,
  east: 120,
  fade: 45,
  height: 3.5,
  ahead: 50,
  behind: 35,
  blend: 20,
  round: true,
  bends: [
    [-130, 8],
    [-40, -4],
    [60, -4],
    [130, 10],
  ],
};

/** How far behind a crest a fighting position stands, m: where only the turret shows to the ground ahead and the gun clears the crest (test/two-farms-map.test.ts). */
export const HULL_DOWN_BACK = { ridge: 21, rise: 18 } as const;

/** The south team's fighting positions; the north team's are them turned half round. */
const SOUTH_POSITIONS: readonly MapPosition[] = [
  ...[-90, -30, 30, 90].map((x, k): MapPosition => ({
    name: `rise ${k + 1}`,
    x,
    z: Math.round(crestOf(FARM_RISE, x) + HULL_DOWN_BACK.rise),
    heading: 0,
    kind: 'hull-down',
    team: 0,
  })),
  ...[310, 370, 545, 590].map((x, k): MapPosition => ({
    name: `ridge ${k + 1}`,
    x,
    z: Math.round(crestOf(EAST_RIDGE, x) + HULL_DOWN_BACK.ridge),
    heading: 0,
    kind: 'hull-down',
    team: 0,
  })),
  { name: 'ford copse', x: -490, z: 40, heading: -0.4, kind: 'wood-edge', team: 0 },
  // West of the road's western bend, past the churchyard, watching the road out of the village.
  { name: 'village', x: -80, z: 205, heading: 0, kind: 'watch', team: 0 },
  // Beside the road out of the north gateway, not on it, so a tank going out through the gateway passes the one watching there (docs/ctf-spawns.md).
  { name: 'farm gate', x: 16, z: 515, heading: 0, kind: 'watch', team: 0 },
];
export const TWO_FARMS_POSITIONS: readonly MapPosition[] = [...SOUTH_POSITIONS, ...SOUTH_POSITIONS.map(turnPosition)];

/** The yaw that turns a model's +Z from (x, z) towards (tx, tz). */
function facing(x: number, z: number, tx: number, tz: number): number {
  return Math.atan2(tx - x, tz - z);
}
/** The south farm's two guns: one covering the south-west wood's edge, one the open ground below the ridge. */
const SOUTH_GUNS: readonly { x: number; z: number; yaw: number }[] = [
  { x: -205, z: 565, yaw: facing(-205, 565, -330, 470) },
  { x: 205, z: 555, yaw: facing(205, 555, 330, 430) },
];
const turnGun = (g: { x: number; z: number; yaw: number }) => ({ x: -g.x, z: -g.z, yaw: g.yaw + Math.PI });

/** The mill tower on the south team's ridge: a landmark, a little behind the crest east of the saddle. */
const MILL: Obstacle = { ...block('house', 480, Math.round(crestOf(EAST_RIDGE, 480) + 14), 3, 3, 0.3, 10), building: 'mill' };

/** A spawn at the first point of `track`, facing along it. */
function spawnOn(name: string, track: readonly P[]): MapSpawn {
  const [a, b] = track;
  return { name, x: a[0], z: a[1], heading: Math.atan2(-(b[0] - a[0]), -(b[1] - a[1])) };
}
const SOUTH_START: MapSpawn = { name: 'back spawn', x: 0, z: 730, heading: 0 };
const SOUTH_SPAWNS: readonly MapSpawn[] = [SOUTH_START, spawnOn('west spawn', WEST_SPAWN_TRACK), spawnOn('east spawn', EAST_SPAWN_TRACK)];
const turnSpawn = (s: MapSpawn, name: string): MapSpawn => ({ name, x: -s.x, z: -s.z, heading: s.heading + Math.PI });

/** The two teams: south (team 0, the crew's start) and north. Each team's spawns are back, its left, its right; the north's left is the east. */
export const TWO_FARMS_TEAMS: readonly [MapTeam, MapTeam] = [
  { name: 'South Farm', flag: FLAG, start: SOUTH_START, spawns: SOUTH_SPAWNS, guns: SOUTH_GUNS },
  {
    name: 'North Farm',
    flag: { x: -FLAG.x, z: -FLAG.z },
    start: turnSpawn(SOUTH_START, 'back spawn'),
    spawns: [turnSpawn(SOUTH_SPAWNS[0], 'back spawn'), turnSpawn(SOUTH_SPAWNS[1], 'east spawn'), turnSpawn(SOUTH_SPAWNS[2], 'west spawn')],
    guns: SOUTH_GUNS.map(turnGun),
  },
];

/**
 * The road graph (for F5.20's tank AI): every road and track as points at
 * most GRAPH_STEP m apart, joined in order, the bridge and the fords
 * marked, and each farm's gateways joined to its flag across the yard.
 * Points within a metre of each other are one (the tracks' junctions).
 */
const GRAPH_STEP = 60;
/** The graph's ring round each farmyard stands this far out from its walls, m. */
const YARD_RING = 15;
export const TWO_FARMS_GRAPH: MapRoadGraph = (() => {
  const points: [number, number][] = [];
  const edges: [number, number, MapRoadGraph['edges'][number][2]][] = [];
  const index = (p: P): number => {
    for (let i = 0; i < points.length; i++) if (Math.hypot(points[i][0] - p[0], points[i][1] - p[1]) < 1) return i;
    // Rounded away from 0 alike either side, so a point and its partner turned half round round to the same distance.
    const round = (v: number) => (Math.sign(v) * Math.round(Math.abs(v) * 10)) / 10;
    points.push([round(p[0]), round(p[1])]);
    return points.length - 1;
  };
  const line = (pts: readonly P[], kind: (a: P, b: P) => MapRoadGraph['edges'][number][2]) => {
    for (let k = 1; k < pts.length; k++) {
      const a = pts[k - 1];
      const b = pts[k];
      const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / GRAPH_STEP));
      let prev = index(a);
      for (let i = 1; i <= n; i++) {
        const p: P = [a[0] + ((b[0] - a[0]) * i) / n, a[1] + ((b[1] - a[1]) * i) / n];
        const j = index(p);
        edges.push([prev, j, kind(a, b)]);
        prev = j;
      }
    }
  };
  // The bridge's edge from end to end of its deck, short of GRAPH_STEP.
  const halfBridge = TWO_FARMS_BRIDGE.length / 2 - 3;
  const road = [...turnLine(ROAD_SOUTH).reverse(), ...ROAD_SOUTH.slice(1)];
  // Split the road at the bridge's ends so the bridge is one edge.
  const roadPts: P[] = [];
  for (const p of road) {
    if (p[0] === 0 && p[1] === 0) roadPts.push([0, -halfBridge], [0, halfBridge]);
    else roadPts.push(p);
  }
  line(roadPts, (a, b) => (a[1] === -halfBridge && b[1] === halfBridge ? 'bridge' : 'road'));
  // The ford: the stretch straight across the river's line at a ford's x.
  const fording = (a: P, b: P) => a[0] === b[0] && Math.abs(a[0]) === FORD.x && (a[1] - riverZ(a[0])) * (b[1] - riverZ(a[0])) < 0;
  for (const flank of [FLANK, turnLine(FLANK)]) line(flank, (a, b) => (fording(a, b) ? 'ford' : 'track'));
  for (const t of FARM_TRACKS) {
    line(t, () => 'track');
    line(turnLine(t), () => 'track');
  }
  // Across each yard: its four gateways to the flag. Each gateway also has a point YARD_RING m out
  // in line with it (a tank comes at the 12 m gap square on), and those join round the yard by its
  // corners, so a tank going past the farm drives round the walls rather than through two gateways.
  const r = YARD_RING;
  for (const s of [1, -1]) {
    const flag = index([s * FLAG.x, s * FLAG.z]);
    const ring: P[] = [
      [FARM.x, FARM.z - FARM.hz - r],
      [FARM.x + FARM.hx + r, FARM.z - FARM.hz - r],
      [FARM.x + FARM.hx + r, FARM.z],
      [FARM.x + FARM.hx + r, FARM.z + FARM.hz + r],
      [FARM.x, FARM.z + FARM.hz + r],
      [FARM.x - FARM.hx - r, FARM.z + FARM.hz + r],
      [FARM.x - FARM.hx - r, FARM.z],
      [FARM.x - FARM.hx - r, FARM.z - FARM.hz - r],
    ];
    const gates = [
      [FARM.x, FARM.z - FARM.hz],
      [FARM.x + FARM.hx, FARM.z],
      [FARM.x, FARM.z + FARM.hz],
      [FARM.x - FARM.hx, FARM.z],
    ] as const;
    gates.forEach((g, k) => {
      const gate = index([s * g[0], s * g[1]]);
      edges.push([gate, flag, 'open']);
      const out = ring[k * 2];
      edges.push([gate, index([s * out[0], s * out[1]]), 'open']);
    });
    for (let k = 0; k < ring.length; k++) {
      const a = ring[k];
      const b = ring[(k + 1) % ring.length];
      edges.push([index([s * a[0], s * a[1]]), index([s * b[0], s * b[1]]), 'open']);
    }
  }
  return { points, edges };
})();

/** The map's natural edge: woods 72 m in, winding, the same turned half round. */
const WIGGLE: EdgeWiggle = { amplitude: 22, seed: 5, corner: 200, halfTurn: true };
export const TWO_FARMS_EDGE: MapEdge = { barrier: 72, woods: 60, beyond: 900, wiggle: WIGGLE };
const RIM: Relief = { kind: 'rim', half: HALF, inset: 64, height: 9, hills: 16, hillsOver: 400, wiggle: WIGGLE };
/** Random rocks and walls stay this far inside the woods' line, m. */
const WOODS_CLEAR = 30;

/** Whether a random obstacle may stand at o: in the south half, clear of everything the map lays out. */
function clearSpot(o: Obstacle): boolean {
  if (o.z < 40 + o.r) return false;
  for (const w of ROADSIDE) if (Math.hypot(o.x - w.x, o.z - w.z) <= o.r + w.r + 10) return false;
  if (pastEdgeLine(HALF, TWO_FARMS_EDGE.barrier, WIGGLE, o.x, o.z, WOODS_CLEAR + o.r)) return false;
  if (offRoads(o.x, o.z) <= o.r + 12) return false;
  if (outsideWoods(SOUTH_WOODS, o.x, o.z) <= o.r + 6) return false;
  if (riverOffset(o.x, o.z) <= RIVER.half + 8 + o.r) return false;
  if (Math.hypot(o.x - VILLAGE.x, o.z - VILLAGE.z) <= VILLAGE.radius + VILLAGE.blend + o.r) return false;
  if (Math.hypot(o.x - FARM.x, o.z - FARM.z) <= FARM.radius + FARM.blend + o.r) return false;
  for (const p of SOUTH_POSITIONS) if (Math.hypot(o.x - p.x, o.z - p.z) <= o.r + 20) return false;
  for (const g of SOUTH_GUNS) if (Math.hypot(o.x - g.x, o.z - g.z) <= o.r + 20) return false;
  if (Math.hypot(o.x - MILL.x, o.z - MILL.z) <= o.r + 15) return false;
  const start = TWO_FARMS_TEAMS[0].start;
  if (Math.hypot(o.x - start.x, o.z - start.z) <= o.r + 40) return false;
  return true;
}

/** The south half's scattered rocks and field walls, from a seed, each clear of the others; the north's are them turned half round. */
const SOUTH_SCATTER: readonly Obstacle[] = (() => {
  const random = rng(5821);
  const out: Obstacle[] = [];
  const place = (count: number, make: () => Obstacle) => {
    for (let placed = 0, tries = 0; placed < count && tries < count * 60; tries++) {
      const o = make();
      if (clearSpot(o) && out.every((p) => Math.hypot(p.x - o.x, p.z - o.z) > p.r + o.r + 8)) {
        out.push(o);
        placed++;
      }
    }
  };
  const x = () => (random() - 0.5) * TWO_FARMS_SIZE;
  const z = () => random() * HALF;
  place(40, () => rock(x(), z(), 0.8 + random() * 1.4));
  place(8, () => block('wall', x(), z(), 4 + random() * 8, 0.35, random() * Math.PI, 1.0 + random() * 0.6));
  return out;
})();

/** Everything standing on the south half; the north half's is it turned half round. */
const SOUTH_FIXED: readonly Obstacle[] = [...YARD_WALLS, ...FARM_HOUSES, ...ROADSIDE, MILL, ...SOUTH_WOOD_STRIPS, ...SOUTH_SCATTER];

/** The places the commander's map names, for the map-reading course. */
const NAV_PLACES: readonly NavPlace[] = [
  { name: 'the track behind South Farm', x: 0, z: 650 },
  { name: 'the south end of the bridge', x: 0, z: 45 },
  { name: 'the track to the west ford', x: -440, z: 60 },
  { name: 'the track to the east ford', x: 440, z: 150 },
  { name: 'the mill on the east ridge', x: 470, z: 255 },
  { name: 'the south-west wood', x: -340, z: 368 },
];

/** The practice crewmate's route on its own: round the farm to the rise and back to the start. */
const CREW_ROUTE: readonly RouteLeg[] = [
  { x: 70, z: 640, kmh: 11, halt: 10 },
  { x: 90, z: 500, kmh: 11, halt: 15 },
  { x: 0, z: 710, kmh: 15, halt: 5 },
];

/**
 * Two Farms' scenery (F6.6, docs/scenery.md): summer farmland, the same
 * turned half round for the other team, as everything on the map is. A
 * patchwork of wheat, barley, hay and pasture (driven over), a few hedges
 * with oaks in them, an orchard either side of each farm and a few lone
 * oaks. Every solid piece stands only where a random rock may (clearSpot:
 * off the roads and tracks, the fighting positions, the guns, the farms,
 * the village and the river) and off the AI's ways, in either half.
 */
const TWO_FARMS_SCENERY: MapScenery = (() => {
  const inside = HALF - TWO_FARMS_EDGE.barrier - 20;
  const south = patchwork(
    { west: -inside, east: inside, north: 0, south: inside },
    140,
    0.35,
    [
      ['pasture', 4],
      ['wheat', 3],
      ['hay', 2],
      ['barley', 2],
      ['plough', 1],
    ],
    0.15,
    91,
    (x, z) => Math.hypot(x - FARM.x, z - FARM.z) < FARM.radius + FARM.blend || Math.hypot(x - VILLAGE.x, z - VILLAGE.z) < VILLAGE.radius,
    40,
  );
  const southTrees: SceneryTrees[] = [
    orchard('apple', -150, 520, 5, 6, 8, 0, 92),
    orchard('apple', 150, 610, 5, 5, 8, 0, 93),
    stand('oak', -400, 230, 90, 4, 30, 94),
    stand('oak', 300, 700, 80, 3, 30, 95),
    stand('oak', -620, 560, 80, 3, 30, 96),
  ];
  return {
    palette: NORMANDY,
    fields: [...south.fields, ...south.fields.map((f) => ({ crop: f.crop, outline: turnLine(f.outline) }))],
    hedges: [...south.hedges, ...south.hedges.map((h) => ({ ...h, points: turnLine(h.points) }))],
    trees: [...southTrees, ...southTrees.map((t) => ({ style: t.style, points: t.points.map(turnPoint) }))],
    buildings: [],
    clear: [],
    halfTurn: true,
    // Where a random rock may stand in the south half, or its turn in the north.
    stands: (o) => clearSpot(o.z >= 0 ? o : turnObstacle(o)),
  };
})();

export const TWO_FARMS: MapDef = {
  id: 'two-farms',
  name: 'Two Farms',
  short: 'Farms',
  size: TWO_FARMS_SIZE,
  repeats: false,
  edge: TWO_FARMS_EDGE,
  start: TWO_FARMS_TEAMS[0].start,
  look: FARM_SUMMER,
  ground: {
    cell: CELL,
    waves: WAVES,
    flats: [
      roadFlat(ROADS, ROAD_FLAT_HALF, ROAD_FLAT_BLEND),
      { kind: 'lines', lines: RIVER_LINES, half: RIVER_FLAT_HALF, blend: RIVER_FLAT_BLEND },
      { kind: 'circle', x: VILLAGE.x, z: VILLAGE.z, radius: VILLAGE.radius, blend: VILLAGE.blend },
      { kind: 'circle', x: FARM.x, z: FARM.z, radius: FARM.radius, blend: FARM.blend },
      { kind: 'circle', x: -FARM.x, z: -FARM.z, radius: FARM.radius, blend: FARM.blend },
    ],
    reliefs: [RIVER_BED, EAST_RIDGE, turnRidge(EAST_RIDGE), FARM_RISE, turnRidge(FARM_RISE), RIM],
  },
  obstacles: {
    seed: 5821,
    rocks: 0,
    walls: 0,
    houses: 0,
    spacing: 8,
    first: [],
    placeable: () => false,
    keep: () => true,
    fixed: [
      ...SOUTH_FIXED,
      ...SOUTH_FIXED.map(turnObstacle),
      ...RIVER_BANKS,
      // The road's flat corridor stills the waves over the bridge, so the ground under its parapets is the river bed's.
      ...parapets(TWO_FARMS_BRIDGE, -RIVER.depth),
      ...windingEdgeLine(TWO_FARMS_SIZE, TWO_FARMS_EDGE.barrier, WIGGLE),
    ],
  },
  scatter: { seed: 97, count: 450 },
  fixtures: [],
  roads: ROADS,
  bridges: [TWO_FARMS_BRIDGE],
  waters: WATERS,
  woods: TWO_FARMS_WOODS,
  targets: [],
  enemies: { guns: [], tanks: [], hill: [] },
  commander: {
    fieldMap: { west: -880, east: 880, north: -880, south: 880 },
    gridOrigin: { x: -900, z: 900 },
    navPlaces: NAV_PLACES,
  },
  teams: TWO_FARMS_TEAMS,
  positions: TWO_FARMS_POSITIONS,
  roadGraph: TWO_FARMS_GRAPH,
  scenery: TWO_FARMS_SCENERY,
  crewRoute: CREW_ROUTE,
};
