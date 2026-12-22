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
import { DECK_Y, parapets } from '../map-bridges.js';
import { naturalWood, outsideWoods, type WoodWobble, woodStrips } from '../map-woods.js';
import type { NavPlace } from '../nav-course.js';
import { rng } from '../random.js';
import { RoadPath, rightOf, type RoadPoint } from '../road-path.js';
import { MORNING_MIST } from './looks.js';
import { type ClearZone, lineDistance, type MapScenery, NORMANDY, orchard, type P, patchwork, stand, type TreeStyle } from '../scenery.js';
import {
  block,
  edgeLine,
  type MapBridge,
  type MapDef,
  type MapEdge,
  type MapLine,
  type MapRoad,
  type MapWater,
  type MapWood,
  type Obstacle,
  type Relief,
  rock,
} from './map-def.js';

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
 * The river: east and west across the whole map, winding north and south
 * of z as it goes, but straight and square across the road for a stretch
 * either side of the bridge (`straight` m from the bridge's x, easing into
 * its bends over `ease` m). Its bed is a V `depth` m deep and `half` m
 * either side of its middle line, its water at `water` m (about 35 m
 * wide), too deep to ford: the tank stops at its banks. The ground is
 * drawn on a 16 m grid, so the V is wide enough that every cross-section
 * of its water holds a row of the grid's corners and the water never
 * breaks up.
 */
export const RIVER = { z: -304, half: 28, depth: 3.2, water: -1.2, straight: 45, ease: 260 } as const;
/** The bridge's x: the road crosses the river there. */
const BRIDGE_X = 100;
/** The river's bends: waves of `wavelength` m along it, `a` m north or south, from `phase` rad at the bridge. */
const BENDS: readonly (readonly [a: number, wavelength: number, phase: number])[] = [
  [55, 760, 3.6],
  [22, 360, 2.8],
  [5, 180, 4.0],
];
/** The river's middle line at x: its z, m. */
export function riverZ(x: number): number {
  const off = Math.abs(x - BRIDGE_X) - RIVER.straight;
  if (off <= 0) return RIVER.z;
  const t = Math.min(1, off / RIVER.ease);
  const ease = t * t * (3 - 2 * t);
  let dz = 0;
  for (const [a, wavelength, phase] of BENDS) dz += a * (Math.sin((2 * Math.PI * (x - BRIDGE_X)) / wavelength + phase) - Math.sin(phase));
  return RIVER.z + ease * dz;
}
/** The river's water reaches this far from its middle, m: where the bed's V drops below the water. */
const WATER_HALF = RIVER.half * (1 + RIVER.water / RIVER.depth);
/** Its middle line, sampled every RIVER_STEP m east from beyond the map's west edge, through the bridge's x, to beyond its east. */
const RIVER_STEP = 16;
const RIVER_LINE: readonly (readonly [number, number])[] = (() => {
  const out: [number, number][] = [];
  const reach = HALF + 200;
  const first = BRIDGE_X - Math.ceil((reach + BRIDGE_X) / RIVER_STEP) * RIVER_STEP;
  for (let x = first; x <= reach + RIVER_STEP; x += RIVER_STEP) out.push([x, riverZ(x)]);
  return out;
})();
/** Its stretches as the 'channel' relief and the flat ground round it take them. */
const RIVER_LINES: readonly MapLine[] = RIVER_LINE.slice(1).map(([x, z], k) => {
  const [px, pz] = RIVER_LINE[k];
  return { x: px, z: pz, bearing: Math.atan2(x - px, -(z - pz)), length: Math.hypot(x - px, z - pz) };
});
const RIVER_BED: Relief = { kind: 'channel', lines: RIVER_LINES, half: RIVER.half, depth: RIVER.depth };
/** The rolling waves are stilled this far either side of the river's middle, so its water is as wide everywhere; fully rolling this much further out, m. */
const RIVER_FLAT_HALF = RIVER.half + 8;
const RIVER_FLAT_BLEND = 40;

/** How far (x, z) is from the river's middle line, m. */
export function riverOffset(x: number, z: number): number {
  let best = Infinity;
  for (let k = 1; k < RIVER_LINE.length; k++) {
    const [ax, az] = RIVER_LINE[k - 1];
    const dx = RIVER_LINE[k][0] - ax;
    const dz = RIVER_LINE[k][1] - az;
    const len2 = dx * dx + dz * dz;
    const u = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / len2));
    best = Math.min(best, Math.hypot(ax + dx * u - x, az + dz * u - z));
  }
  return best;
}

/** The stone bridge carrying the road over the river, its deck just over the road at each end. */
export const ESCORT_BRIDGE: MapBridge = { x: BRIDGE_X, z: RIVER.z, alongZ: true, half: 4, length: 2 * RIVER.half + 8, y: DECK_Y };

/**
 * The road's straight stretches, as the map draws them: each polyline step
 * of its path, but over the bridge, whose deck is the road there (the
 * ribbon would sink into the river's bed).
 */
const ROADS: readonly MapRoad[] = (() => {
  const out: MapRoad[] = [];
  const atBridge = CONVOY_ROAD.nearest(ESCORT_BRIDGE.x, ESCORT_BRIDGE.z);
  for (const [from, to] of [
    [0, atBridge - ESCORT_BRIDGE.length / 2],
    [atBridge + ESCORT_BRIDGE.length / 2, CONVOY_ROAD.length],
  ]) {
    const pts = CONVOY_ROAD.between(from, to);
    for (let k = 1; k < pts.length; k++) out.push({ from: pts[k - 1], to: pts[k], half: ROAD_HALF });
  }
  return out;
})();

/**
 * The river's water: a sheet over each stretch of its line, a little
 * wider than the water so the sheets meet round the bends. Outside the
 * bed's V the ground round the river is flat at 0 m, over the water, so
 * only the water in the bed shows.
 */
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

/**
 * The river's banks: a box along each stretch of its line, as wide as the
 * water, that the tank stops against at the water's edge, and no higher
 * than the bank's top less half a metre, so a sight line across the river
 * passes over them. Each runs 3 m past its stretch's ends so the boxes
 * meet round the outside of the bends. A gap for the bridge, whose parapets close it.
 */
const RIVER_BANKS: readonly Obstacle[] = (() => {
  const out: Obstacle[] = [];
  const gap = ESCORT_BRIDGE.half + 0.1;
  const height = RIVER.depth - 0.5;
  const stretch = (ax: number, az: number, bx: number, bz: number) => {
    const length = Math.hypot(bx - ax, bz - az);
    if (length < 0.5) return;
    const ux = (bx - ax) / length;
    const uz = (bz - az) / length;
    // The box's own x along the stretch (its yaw turns +x to (cos, -sin)).
    out.push(block('edge', (ax + bx) / 2, (az + bz) / 2, length / 2 + 3, WATER_HALF, Math.atan2(-uz, ux), height));
  };
  for (let k = 1; k < RIVER_LINE.length; k++) {
    const [ax, az] = RIVER_LINE[k - 1];
    const [bx, bz] = RIVER_LINE[k];
    if (bx < -HALF || ax > HALF) continue;
    // Cut round the bridge, where the river runs straight along z = RIVER.z (each box runs 3 m past its ends).
    const lo = BRIDGE_X - gap - 3;
    const hi = BRIDGE_X + gap + 3;
    if (bx > lo && ax < hi) {
      if (ax < lo) stretch(ax, az, lo, RIVER.z);
      if (bx > hi) stretch(hi, RIVER.z, bx, bz);
      continue;
    }
    stretch(ax, az, bx, bz);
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
  { ...besideRoad('house', FARM_S + 22, 1, 18, 6, 9, 5), building: 'barn' },
  // The yard's wall along the road, with the gateway between them.
  besideRoad('wall', FARM_S - 34, 1, 9, 0.35, 8, 1.4),
  besideRoad('wall', FARM_S + 38, 1, 9, 0.35, 8, 1.4),
];

/** How much a wood's outline wobbles round its ellipse: a few waves of bumps, a fifth of its size at most. */
function wobble(seed: number): WoodWobble {
  const random = rng(seed);
  return [
    [2, 0.06 + 0.04 * random(), random() * 2 * Math.PI],
    [3, 0.06 + 0.04 * random(), random() * 2 * Math.PI],
    [5, 0.03 + 0.03 * random(), random() * 2 * Math.PI],
    [8, 0.015 + 0.015 * random(), random() * 2 * Math.PI],
  ];
}

/** The road through Long Wood, x, and how far either side of it the trees stand back, m. */
const LONG_WOOD_ROAD = { x: -560, clear: 15 } as const;

/**
 * The woods, natural shapes the tank stops against and no one sees
 * through: Long Wood either side of the road at the start, cut straight
 * along it 30 m apart (the convoy forms up under its cover and comes out
 * of it about 280 m up the road), a copse west of the fields, the wood
 * above the bridge that gun C waits at, a wood each side of the road's far
 * half, and one in the south-east.
 */
export const ESCORT_WOODS: readonly MapWood[] = [
  naturalWood('Long Wood', LONG_WOOD_ROAD.x - 30, 690, 80, 215, 0.05, wobble(11), [
    { x: LONG_WOOD_ROAD.x - LONG_WOOD_ROAD.clear, z: 690, out: [1, 0] },
  ]),
  naturalWood('Long Wood', LONG_WOOD_ROAD.x + 30, 690, 75, 215, -0.04, wobble(12), [
    { x: LONG_WOOD_ROAD.x + LONG_WOOD_ROAD.clear, z: 690, out: [-1, 0] },
  ]),
  naturalWood('copse', -470, 190, 55, 42, 0.4, wobble(13)),
  naturalWood('the bridge wood', 372, -505, 72, 58, 0.35, wobble(14)),
  naturalWood('wood', -385, -565, 135, 80, -0.15, wobble(15)),
  naturalWood('wood', 620, 110, 85, 105, -0.4, wobble(16)),
  naturalWood('wood', 300, 560, 118, 75, 0.2, wobble(17)),
];
/** Their strips, the obstacles the tank stops against. */
const WOOD_STRIPS: readonly Obstacle[] = ESCORT_WOODS.flatMap(woodStrips);

/** How far north Long Wood reaches beside the road: the most northerly of its trees within 20 m of it. */
const LONG_WOOD_NORTH = Math.min(
  ...ESCORT_WOODS.slice(0, 2).flatMap((w) => w.outline.filter(([x]) => Math.abs(x - LONG_WOOD_ROAD.x) < 20).map(([, z]) => z)),
);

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
  {
    name: 'Tank A',
    points: [
      [500, -40],
      [330, -220],
    ],
    meetZ: 0,
    meetD: 0,
  },
  {
    name: 'Tank B',
    points: [
      [-200, -420],
      [-90, -640],
    ],
    meetZ: 0,
    meetD: 0,
  },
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
  woodEndD: Math.round(CONVOY_ROAD.nearest(LONG_WOOD_ROAD.x, LONG_WOOD_NORTH) - START_S),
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
    at(CONVOY_ROAD.nearest(LONG_WOOD_ROAD.x, LONG_WOOD_NORTH) + 30, -1, 10, 'the north end of Long Wood'),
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
  return keepsWith(o, ROAD_CLEAR, false);
}

/** keeps, `roadClear` m off the road's middle, and in the village (but not the farm) if `village`. */
function keepsWith(o: Obstacle, roadClear: number, village: boolean): boolean {
  if (offRoad(o.x, o.z) <= o.r + roadClear) return false;
  if (!village && Math.hypot(o.x - VILLAGE.x, o.z - VILLAGE.z) <= VILLAGE.radius + VILLAGE.blend + o.r) return false;
  if (Math.hypot(o.x - FARM.x, o.z - FARM.z) <= FARM.radius + o.r) return false;
  if (riverOffset(o.x, o.z) <= RIVER.half + 6 + o.r) return false;
  if (outsideWoods(ESCORT_WOODS, o.x, o.z) <= o.r + 4) return false;
  if (ESCORT_GUNS.some((g) => Math.hypot(o.x - g.x, o.z - g.z) <= o.r + ENEMY_CLEAR)) return false;
  if (ESCORT_TANKS.some((t) => routeOffset(t, o.x, o.z) <= o.r + ENEMY_CLEAR)) return false;
  return true;
}

/** A few boulders in the fields near the start, for something near to see. */
const FIRST: readonly Obstacle[] = (() => {
  const random = rng(31);
  const out: Obstacle[] = [];
  for (const [x, z] of [
    [-610, 400],
    [-480, 360],
    [-640, 300],
  ] as const)
    out.push(rock(x, z, 1 + random()));
  return out;
})();

/** A point `off` m to the road's right (left if negative), `s` m along it from its start. */
function besideRoadAt(s: number, off: number): P {
  const out: [number, number] = [0, 0];
  return rightOf(CONVOY_ROAD.at(s), off, out);
}

/** Trees of `style` along the road's verges, every `step` m from s0 to s1, `off` m to its right (left if negative). */
function avenue(style: TreeStyle, s0: number, s1: number, off: number, step: number): { style: TreeStyle; points: P[] } {
  const points: P[] = [];
  for (let at = s0; at <= s1; at += step) points.push(besideRoadAt(at, off));
  return { style, points };
}

/**
 * The convoy road's scenery (F6.6, docs/scenery.md): Normandy on a misty
 * summer morning. Small hedged fields (the bocage) over the whole map;
 * the village's church, its tower and spire a landmark from all round,
 * behind the houses on the road's left, with orchards at either end of
 * the village; poplars along the road between the village and the river
 * and on to the farm; willows on the river's banks. Nothing solid of it
 * stands between a gun and the road it watches (lines from each gun to the
 * road within 750 m are kept clear), so the guns see the convoy as they
 * always did.
 */
const ESCORT_SCENERY: MapScenery = (() => {
  const inside = HALF - ESCORT_EDGE.barrier - 20;
  const fields = patchwork(
    { west: -inside, east: inside, north: -inside, south: inside },
    125,
    0.3,
    [
      ['pasture', 5],
      ['wheat', 2],
      ['hay', 2],
      ['barley', 1],
      ['beet', 1],
    ],
    0.35,
    71,
    () => false,
    32,
  );
  // Each gun's lines of fire to the road within 750 m: nothing that hides stands in them (but the village's houses already hide its street from gun A).
  const clear: ClearZone[] = [];
  for (const g of ESCORT_GUNS) {
    for (let at = 0; at < CONVOY_ROAD.length; at += 30) {
      const p = CONVOY_ROAD.at(at);
      if (Math.hypot(p.x - g.x, p.z - g.z) >= 750) continue;
      const line: [P, P] = [
        [g.x, g.z],
        [p.x, p.z],
      ];
      const throughVillage =
        Math.hypot(g.x - VILLAGE.x, g.z - VILLAGE.z) > VILLAGE.radius && lineDistance(line, VILLAGE.x, VILLAGE.z) < VILLAGE.radius * 0.6;
      if (!throughVillage) clear.push({ kind: 'line', points: line, half: 8, sight: true });
    }
  }
  const bridgeS = CONVOY_ROAD.nearest(ESCORT_BRIDGE.x, ESCORT_BRIDGE.z);
  /** The corner the road turns north at, onto the bridge's straight. */
  const cornerS = CONVOY_ROAD.nearest(ROAD_POINTS[3][0], ROAD_POINTS[3][1]);
  const church = besideRoadAt(VILLAGE_S - 6, -50);
  const heading = CONVOY_ROAD.at(VILLAGE_S).heading;
  const willows = [-260, -130, 40, 180, 300, 460].map((x, k): P => [x, riverZ(x) + (k % 2 === 0 ? 40 : -40)]);
  return {
    palette: NORMANDY,
    fields: fields.fields,
    hedges: fields.hedges,
    trees: [
      // Not round the corner before the bridge, where a tank may cut straight across onto the bridge's way.
      avenue('poplar', VILLAGE_S + 110, cornerS - 90, 11, 14),
      avenue('poplar', VILLAGE_S + 110, cornerS - 90, -11, 14),
      avenue('poplar', cornerS + 60, bridgeS - 70, 11, 14),
      avenue('poplar', cornerS + 60, bridgeS - 70, -11, 14),
      avenue('poplar', bridgeS + 80, FARM_S - 110, 11, 15),
      orchard('apple', ...besideRoadAt(VILLAGE_S - 150, 62), 6, 5, 8, heading, 72),
      orchard('apple', ...besideRoadAt(VILLAGE_S + 130, -60), 5, 5, 8, heading, 73),
      orchard('apple', ...besideRoadAt(FARM_S + 10, 75), 5, 4, 8, heading, 74),
      ...willows.map((w, k) => stand('willow', w[0], w[1], 14, 3, 9, 75 + k)),
      stand('oak', -700, -100, 120, 5, 40, 81),
      stand('oak', 700, -350, 120, 5, 40, 82),
      stand('oak', -150, 700, 140, 5, 40, 83),
    ],
    buildings: [
      { style: 'church', x: church[0], z: church[1], yaw: heading },
      { style: 'barn', ...xz(besideRoadAt(VILLAGE_S - 60, -90)), yaw: heading + Math.PI / 2 },
      { style: 'cottage', ...xz(besideRoadAt(VILLAGE_S + 60, -60)), yaw: heading },
      { style: 'cottage', ...xz(besideRoadAt(VILLAGE_S - 20, 90)), yaw: heading + 0.1 },
    ],
    clear,
    // As a random obstacle, but trees may stand on the road's verges and buildings and trees in the village.
    // Nothing that hides within 70 m of the river's middle, so its banks stay open to see across.
    stands: (o) =>
      Math.max(Math.abs(o.x), Math.abs(o.z)) + o.r < HALF - ESCORT_EDGE.barrier - WOODS_CLEAR &&
      keepsWith(o, o.kind === 'tree' ? ROAD_HALF + 6 : ROAD_CLEAR, o.kind !== 'hedge') &&
      (o.kind === 'tree' || riverOffset(o.x, o.z) > 70 + o.r),
  };
})();

/** A point as {x, z}. */
function xz(p: P): { x: number; z: number } {
  return { x: p[0], z: p[1] };
}

export const ESCORT_MAP: MapDef = {
  id: 'escort',
  name: 'Convoy road',
  size: ESCORT_MAP_SIZE,
  repeats: false,
  edge: ESCORT_EDGE,
  start: { x: startPoint.x, z: startPoint.z, heading: startPoint.heading },
  look: MORNING_MIST,
  ground: {
    cell: CELL,
    waves: WAVES,
    flats: [
      roadFlat(ROADS, ROAD_FLAT_HALF, ROAD_FLAT_BLEND),
      { kind: 'lines', lines: RIVER_LINES, half: RIVER_FLAT_HALF, blend: RIVER_FLAT_BLEND },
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
      ...WOOD_STRIPS,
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
  woods: ESCORT_WOODS,
  targets: [],
  enemies: { guns: ESCORT_GUNS, tanks: ESCORT_TANKS, hill: [] },
  commander: {
    fieldMap: { west: -880, east: 880, north: -880, south: 880 },
    gridOrigin: { x: -900, z: 900 },
    navPlaces: NAV_PLACES,
  },
  scenery: ESCORT_SCENERY,
  crewRoute: CREW_ROUTE,
};
