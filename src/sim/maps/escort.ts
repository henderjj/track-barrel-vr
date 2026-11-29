/**
 * The convoy road (F5.16, docs/escort-map.md): "Escort a convoy" (F5.8)
 * moved off the training area's range road onto a map of its own, a 1.9 km
 * square with a natural edge. A dirt road of about 2.2 km runs from the
 * woods at the south-west corner north through Long Wood, out across open
 * fields to a village, on north-east to a stone bridge over a river, and
 * over it to a farm at the north-east, the convoy's destination. Three
 * anti-tank guns cover it from three places (the fields beyond Long Wood,
 * the village's far side, the wood above the bridge) and two tanks patrol
 * either side of it, so the convoy's danger comes from more than one place
 * and the trucks have somewhere to get to.
 *
 * Engine-free. It imports only the map's types, its sums, its look, the
 * road's path and the seeded random numbers (none of which import anything
 * at run time), so the escort and every mode can import its numbers from
 * here without a cycle.
 */

import type { RouteLeg } from '../crew-bot.js';
import type { EnemyGunSpot } from '../enemy-guns.js';
import type { EnemyTankRoute } from '../enemy-tanks.js';
import { roadFlat } from '../map-roads.js';
import { parapets } from '../map-bridges.js';
import type { NavPlace } from '../nav-course.js';
import { rng } from '../random.js';
import { RoadPath, rightOf, type RoadPoint } from '../road-path.js';
import { SUMMER_DAY } from './looks.js';
import { block, edgeLine, type MapBridge, type MapDef, type MapEdge, type MapRoad, type MapWater, type Obstacle, type Relief, rock } from './map-def.js';

/** The map's side, m. */
export const ESCORT_MAP_SIZE = 1920;
const HALF = ESCORT_MAP_SIZE / 2;
/** Spacing of the height field's samples, m. */
const CELL = 16;

/** The rolling country: wavelengths of 130 to 400 m, a little more roll than the training area's. */
const WAVES = [
  [1.3, 5, 4],
  [0.7, 4, -11],
  [0.4, -14, 9],
] as const;

/**
 * The convoy's road, from where it comes out of the woods at the map's
 * south-west to beyond the farm: its corners, rounded to CORNER m.
 * Every leg runs north of east or west, so the road only ever goes north
 * (the report points take south to be behind), and no stretch passes
 * within 200 m of another, so the point of it nearest the tank is the
 * one the tank is beside.
 */
const ROAD_POINTS: readonly (readonly [number, number])[] = [
  [-560, 960],
  [-560, 440],
  [-180, 90],
  [100, -130],
  [100, -480],
  [520, -760],
  [700, -900],
];
const CORNER = 60;
export const CONVOY_ROAD = new RoadPath(ROAD_POINTS, CORNER);
/** The road's half-width, m: a Sherman (2.6 m) and a truck (2.25 m) don't pass on it. */
export const ROAD_HALF = 3.5;
/** Its flat corridor: flat this far either side of its middle, rolling fully this much further out, m. */
const ROAD_FLAT_HALF = 12;
const ROAD_FLAT_BLEND = 30;

/** Where along the road the tank starts, m: 200 m in from the map's edge, in Long Wood, facing north up it. */
const START_S = 200;
const startPoint = CONVOY_ROAD.at(START_S);
/** A point `d` m along the road from the start (the escort's d), into `out`. */
export function convoyPoint(d: number, out?: RoadPoint): RoadPoint {
  return CONVOY_ROAD.at(START_S + d, out);
}
/** How far along the road from the start the point of it nearest (x, z) is, m (the escort's d). */
export function convoyD(x: number, z: number): number {
  return CONVOY_ROAD.nearest(x, z) - START_S;
}

/** How far (x, z) is from the road's middle, m. */
export function offRoad(x: number, z: number): number {
  return CONVOY_ROAD.offset(x, z);
}

/**
 * The river: east and west across the map at z, its bed a V `depth` m deep
 * and `half` m either side, its water at `water` m (about 35 m wide), too
 * deep to ford: the tank stops at its banks. The bridge carries the road
 * over it. The ground is drawn on a 16 m grid, so the V is wide enough that
 * the rows of the grid either side of its middle (z ± 16) are under the
 * water too, and the water's edges run straight.
 */
export const RIVER = { z: -304, half: 28, depth: 3.2, water: -1.2 } as const;
/** The river's water reaches this far from its middle, m: where the bed's V drops below the water. */
const WATER_HALF = RIVER.half * (1 + RIVER.water / RIVER.depth);
const RIVER_BED: Relief = { kind: 'groove', across: 'z', at: RIVER.z, half: RIVER.half, depth: RIVER.depth, from: -HALF - 200, to: HALF + 200, fade: 16 };

/** The stone bridge carrying the road over the river, its deck 8 cm over the road at each end. */
export const ESCORT_BRIDGE: MapBridge = { x: 100, z: RIVER.z, alongZ: true, half: 4, length: 2 * RIVER.half + 8, y: 0.08 };

/**
 * The road's straight stretches, as the map draws them: each polyline step
 * of its path, but over the bridge, whose deck is the road there (the
 * ribbon would sink into the river's bed).
 */
const ROADS: readonly MapRoad[] = (() => {
  const out: MapRoad[] = [];
  const atBridge = CONVOY_ROAD.nearest(ESCORT_BRIDGE.x, ESCORT_BRIDGE.z);
  for (const [from, to] of [[0, atBridge - ESCORT_BRIDGE.length / 2], [atBridge + ESCORT_BRIDGE.length / 2, CONVOY_ROAD.length]]) {
    const pts = CONVOY_ROAD.between(from, to);
    for (let k = 1; k < pts.length; k++) out.push({ from: pts[k - 1], to: pts[k], half: ROAD_HALF });
  }
  return out;
})();

/** The river's water, its whole width across the map. */
const WATERS: readonly MapWater[] = [{ west: -HALF, east: HALF, north: RIVER.z - WATER_HALF, south: RIVER.z + WATER_HALF, y: RIVER.water }];

/**
 * The river's banks: a line of 40 m stretches down its middle the tank
 * stops against at the water's edge, and no higher than the bank's top
 * less half a metre, so a sight line across the river passes over them.
 * A gap for the bridge, whose parapets close it.
 */
const RIVER_BANKS: readonly Obstacle[] = (() => {
  const out: Obstacle[] = [];
  const gap = ESCORT_BRIDGE.half + 0.1;
  const height = RIVER.depth - 0.5;
  for (let x = -HALF; x < HALF; x += 40) {
    const west = x;
    const east = x + 40;
    // Cut round the bridge.
    const pieces: [number, number][] = east <= ESCORT_BRIDGE.x - gap || west >= ESCORT_BRIDGE.x + gap ? [[west, east]] : [[west, ESCORT_BRIDGE.x - gap], [ESCORT_BRIDGE.x + gap, east]];
    for (const [a, b] of pieces) if (b - a > 0.5) out.push(block('edge', (a + b) / 2, RIVER.z, (b - a) / 2, WATER_HALF, 0, height));
  }
  return out;
})();

/** The village on the road between Long Wood and the river: its middle, and its flat ground's radius, m. */
export const VILLAGE = { x: -190, z: 95, radius: 85, blend: 40 } as const;
/** The farm, the convoy's destination, on the road's right at the north-east. */
export const FARM = { x: 520, z: -760, radius: 55, blend: 30 } as const;

/** Where on the road the village's houses stand, m along it (from the road's start), and which side (1 right, -1 left), how far off its middle, how big. */
const VILLAGE_HOUSES: readonly [s: number, side: number, off: number, hx: number, hz: number, height: number][] = [
  [-62, 1, 12, 4, 6, 3.4],
  [-48, -1, 13, 4.5, 5, 3.2],
  [-30, 1, 13, 3.5, 5.5, 3.6],
  [-14, -1, 14, 5, 6.5, 3.8],
  [4, 1, 12, 4, 5, 3.2],
  [20, -1, 12, 3.5, 5, 3.4],
  [36, 1, 13, 4.5, 6, 3.6],
  [52, -1, 13, 4, 5.5, 3.2],
  [62, 1, 26, 4, 4, 3],
];

/** The road's distance along at the village's middle, m (from the road's start). */
export const VILLAGE_S = CONVOY_ROAD.nearest(VILLAGE.x, VILLAGE.z);
/** And at the farm. */
const FARM_S = CONVOY_ROAD.nearest(FARM.x, FARM.z);

/** A building or wall `side` × `off` m right of the road `s` m along it, square to it. */
function besideRoad(kind: 'house' | 'wall', s: number, side: number, off: number, hx: number, hz: number, height: number): Obstacle {
  const p = CONVOY_ROAD.at(s);
  const at: [number, number] = [0, 0];
  rightOf(p, side * (off + hx), at);
  return block(kind, at[0], at[1], hx, hz, p.heading, height);
}

const VILLAGE_BUILDINGS: readonly Obstacle[] = [
  ...VILLAGE_HOUSES.map(([s, side, off, hx, hz, h]) => besideRoad('house', VILLAGE_S + s, side, off, hx, hz, h)),
  // Garden walls behind the houses, 1.2 m high.
  besideRoad('wall', VILLAGE_S - 40, 1, 24, 0.35, 14, 1.2),
  besideRoad('wall', VILLAGE_S + 10, -1, 26, 0.35, 16, 1.2),
  besideRoad('wall', VILLAGE_S + 44, 1, 24, 0.35, 10, 1.2),
];

const FARM_BUILDINGS: readonly Obstacle[] = [
  // The farmhouse and the barn either side of its yard, right of the road.
  besideRoad('house', FARM_S - 20, 1, 16, 5, 7, 4),
  besideRoad('house', FARM_S + 22, 1, 18, 6, 9, 5),
  // The yard's wall along the road, with the gateway between them.
  besideRoad('wall', FARM_S - 34, 1, 9, 0.35, 8, 1.4),
  besideRoad('wall', FARM_S + 38, 1, 9, 0.35, 8, 1.4),
];

/** A wood: trees from the edge of the box west..east, north..south inward, 12 m tall. */
function wood(west: number, east: number, north: number, south: number): Obstacle {
  return block('wood', (west + east) / 2, (north + south) / 2, (east - west) / 2, (south - north) / 2, 0, 12);
}

/**
 * The woods, as boxes the tank stops against and no one sees through:
 * Long Wood either side of the road at the start (the convoy forms up
 * under its cover and comes out of it 280 m up the road), a copse west of
 * the fields, the wood above the bridge that gun C waits at, a wood each
 * side of the road's far half, and two in the south-east.
 */
export const ESCORT_WOODS: readonly Obstacle[] = [
  // Long Wood, west and east of the road: 30 m apart across it.
  wood(-655, -575, 480, 860),
  wood(-545, -460, 480, 860),
  wood(-520, -420, 150, 230),
  // The bridge wood, north-east of the bridge.
  wood(300, 440, -560, -440),
  wood(-520, -240, -650, -470),
  wood(530, 710, 0, 220),
  wood(180, 420, 480, 640),
];

/** How far (x, z) is outside the nearest wood, m (0 in one). */
function outsideWoods(x: number, z: number): number {
  let best = Infinity;
  for (const w of ESCORT_WOODS) {
    const dx = Math.max(0, Math.abs(x - w.x) - w.hx);
    const dz = Math.max(0, Math.abs(z - w.z) - w.hz);
    best = Math.min(best, Math.hypot(dx, dz));
  }
  return best;
}

/** The yaw that turns a model's +Z from (x, z) towards (tx, tz). */
function facing(x: number, z: number, tx: number, tz: number): number {
  return Math.atan2(tx - x, tz - z);
}

/**
 * The three guns, in the order the convoy comes into their sight: A on the
 * open ground west of the road, laid on where it comes out of Long Wood; B
 * dug in at the village's far side, laid back down the road the convoy
 * comes in on; C at the corner of the bridge wood, laid on the bridge.
 * meetZ isn't used (Combat → Meet is the training area's).
 */
const ESCORT_GUNS: readonly EnemyGunSpot[] = [
  { name: 'Gun A', x: -820, z: 300, yaw: facing(-820, 300, -560, 420), meetZ: 0 },
  { name: 'Gun B', x: -60, z: 60, yaw: facing(-60, 60, -330, 230), meetZ: 0 },
  { name: 'Gun C', x: 290, z: -428, yaw: facing(290, -428, 100, -250), meetZ: 0 },
];

/**
 * The two tanks, patrolling there and back once they are brought up: tank A
 * east of the road between the village and the river, out of the east
 * wood; tank B north of the river, west of the road. meetZ and meetD aren't
 * used.
 */
const ESCORT_TANKS: readonly EnemyTankRoute[] = [
  { name: 'Tank A', points: [[500, -40], [330, -220]], meetZ: 0, meetD: 0 },
  { name: 'Tank B', points: [[-200, -420], [-90, -640]], meetZ: 0, meetD: 0 },
];

/**
 * The convoy's places along the road (src/sim/escort.ts), as d, m from the
 * tank's start: where the trucks drive to (the farm's gateway), how far up
 * the lead truck is when the tanks come up (past the village), and where
 * Missions → Escort a convoy → Ambush puts the tank (just out of Long
 * Wood, gun A laid on the trucks behind it).
 */
export const CONVOY = {
  end: Math.round(FARM_S - START_S),
  destination: 'the farm',
  tanksAtD: Math.round(VILLAGE_S - START_S + 120),
  ambushD: 400,
  /** Where Long Wood ends, the bridge stands and the village is, d. */
  woodEndD: Math.round(CONVOY_ROAD.nearest(-560, 480) - START_S),
  villageD: Math.round(VILLAGE_S - START_S),
  bridgeD: Math.round(CONVOY_ROAD.nearest(ESCORT_BRIDGE.x, ESCORT_BRIDGE.z) - START_S),
  /** Half the bridge's length, m. */
  bridgeHalf: ESCORT_BRIDGE.length / 2,
} as const;

/**
 * The map's natural edge, as the biathlon ground's: the tank stops 72 m in
 * against the first trees of a belt of woods, on ground rising to the edge.
 */
export const ESCORT_EDGE: MapEdge = { barrier: 72, woods: 60, beyond: 900 };
const RIM: Relief = { kind: 'rim', half: HALF, inset: 64, height: 9, hills: 16, hillsOver: 400 };
const WOODS_CLEAR = 30;

/** The places the commander's map names along the road, for the map-reading course. */
const NAV_PLACES: readonly NavPlace[] = (() => {
  const at = (s: number, side: number, off: number, name: string): NavPlace => {
    const p = CONVOY_ROAD.at(s);
    const q: [number, number] = [0, 0];
    rightOf(p, side * off, q);
    return { name, x: Math.round(q[0]), z: Math.round(q[1]) };
  };
  return [
    at(CONVOY_ROAD.nearest(-560, 480) + 30, -1, 10, 'the north end of Long Wood'),
    at(VILLAGE_S - 120, 1, 10, 'the road into the village'),
    at(VILLAGE_S + 130, -1, 10, 'the road out of the village'),
    at(CONVOY_ROAD.nearest(ESCORT_BRIDGE.x, ESCORT_BRIDGE.z) - 40, 1, 10, 'the south end of the bridge'),
    at(CONVOY_ROAD.nearest(ESCORT_BRIDGE.x, ESCORT_BRIDGE.z) + 60, -1, 10, 'the north end of the bridge'),
    at(FARM_S - 80, -1, 10, 'the road short of the farm'),
  ];
})();

/** The practice crewmate's route on its own: up through Long Wood and back, on the road. */
const CREW_ROUTE: readonly RouteLeg[] = [
  { x: startPoint.x, z: startPoint.z - 120, kmh: 11, halt: 15 },
  { x: startPoint.x, z: startPoint.z - 250, kmh: 11, halt: 10 },
  { x: startPoint.x, z: startPoint.z - 20, kmh: 20, halt: 5 },
];

/** Random obstacles keep this far clear of the road's middle, the village, the farm, the river and the enemies' spots and routes, m, beyond their own size. */
const ROAD_CLEAR = 12;
const ENEMY_CLEAR = 15;

/** How far (x, z) is from tank route `r`'s line, m. */
function routeOffset(r: EnemyTankRoute, x: number, z: number): number {
  let best = Infinity;
  for (let k = 1; k < r.points.length; k++) {
    const [ax, az] = r.points[k - 1];
    const dx = r.points[k][0] - ax;
    const dz = r.points[k][1] - az;
    const len2 = dx * dx + dz * dz;
    const u = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / len2));
    best = Math.min(best, Math.hypot(ax + dx * u - x, az + dz * u - z));
  }
  return best;
}

/** Whether a random obstacle may stay: clear of the road, the places, the river, the woods and the enemy. */
function keeps(o: Obstacle): boolean {
  if (offRoad(o.x, o.z) <= o.r + ROAD_CLEAR) return false;
  if (Math.hypot(o.x - VILLAGE.x, o.z - VILLAGE.z) <= VILLAGE.radius + VILLAGE.blend + o.r) return false;
  if (Math.hypot(o.x - FARM.x, o.z - FARM.z) <= FARM.radius + o.r) return false;
  if (Math.abs(o.z - RIVER.z) <= RIVER.half + 6 + o.r) return false;
  if (outsideWoods(o.x, o.z) <= o.r + 4) return false;
  if (ESCORT_GUNS.some((g) => Math.hypot(o.x - g.x, o.z - g.z) <= o.r + ENEMY_CLEAR)) return false;
  if (ESCORT_TANKS.some((t) => routeOffset(t, o.x, o.z) <= o.r + ENEMY_CLEAR)) return false;
  return true;
}

/** A few boulders in the fields near the start, for something near to see. */
const FIRST: readonly Obstacle[] = (() => {
  const random = rng(31);
  const out: Obstacle[] = [];
  for (const [x, z] of [[-610, 400], [-480, 360], [-640, 300]] as const) out.push(rock(x, z, 1 + random()));
  return out;
})();

export const ESCORT_MAP: MapDef = {
  id: 'escort',
  name: 'Convoy road',
  size: ESCORT_MAP_SIZE,
  repeats: false,
  edge: ESCORT_EDGE,
  start: { x: startPoint.x, z: startPoint.z, heading: startPoint.heading },
  look: SUMMER_DAY,
  ground: {
    cell: CELL,
    waves: WAVES,
    flats: [
      roadFlat(ROADS, ROAD_FLAT_HALF, ROAD_FLAT_BLEND),
      { kind: 'circle', x: VILLAGE.x, z: VILLAGE.z, radius: VILLAGE.radius, blend: VILLAGE.blend },
      { kind: 'circle', x: FARM.x, z: FARM.z, radius: FARM.radius, blend: FARM.blend },
    ],
    reliefs: [RIVER_BED, RIM],
  },
  obstacles: {
    seed: 7307,
    rocks: 80,
    walls: 22,
    houses: 5,
    spacing: 8,
    first: FIRST,
    placeable: (o) => Math.max(Math.abs(o.x), Math.abs(o.z)) + o.r < HALF - ESCORT_EDGE.barrier - WOODS_CLEAR,
    keep: keeps,
    fixed: [
      ...VILLAGE_BUILDINGS,
      ...FARM_BUILDINGS,
      ...ESCORT_WOODS,
      ...RIVER_BANKS,
      // The road's flat corridor stills the waves over the bridge, so the ground under its parapets is the river bed's.
      ...parapets(ESCORT_BRIDGE, -RIVER.depth),
      ...edgeLine(ESCORT_MAP_SIZE, ESCORT_EDGE.barrier),
    ],
  },
  scatter: { seed: 93, count: 1000 },
  fixtures: [],
  roads: ROADS,
  bridges: [ESCORT_BRIDGE],
  waters: WATERS,
  targets: [],
  enemies: { guns: ESCORT_GUNS, tanks: ESCORT_TANKS, hill: [] },
  commander: {
    fieldMap: { west: -880, east: 880, north: -880, south: 880 },
    gridOrigin: { x: -900, z: 900 },
    navPlaces: NAV_PLACES,
  },
  crewRoute: CREW_ROUTE,
};
