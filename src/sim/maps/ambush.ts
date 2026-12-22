/**
 * The ambush ground (F5.15, docs/ambush-map.md): "Ambush a column" (F5.10,
 * docs/ambush.md) moved off the training area onto a finite map of its
 * own. The fight is the same, at the same ranges: the crew waits hull down
 * behind a field wall, 240 m south of a road, while the column (a tank,
 * two lorries, a tank) comes along it from the east, passes and turns away
 * north at a farm's crossroads into the woods. What is new is the ground
 * round it:
 *
 * - the column's road is a road of its own, drawn from the woods at the
 *   map's east edge to its west edge, with the farm road north into the
 *   woods the column turns up (no longer the training area's cross road a
 *   tile away), so the column drives in on a road rather than appearing;
 * - the wall is the middle of a line of field walls 230 m long with field
 *   gates between, so the crew can choose its spot along it;
 * - the field between the wall and the road is flat and clear of rocks and
 *   houses, so nothing hides the road from the wall;
 * - the crew's start point (SP) is 600 m south of the wall, out of the
 *   column's sight, for Missions → March.
 *
 * Engine-free. It imports only the map's types, its sums, its look and the
 * roads' sums (which import nothing at run time but the active map), so
 * the mission can import its numbers from here without a cycle.
 */

import type { RouteLeg } from '../crew-bot.js';
import type { EnemyTankRoute } from '../enemy-tanks.js';
import { roadFlat, roadOffset } from '../map-roads.js';
import type { NavPlace } from '../nav-course.js';
import { HIGH_SUMMER } from './looks.js';
import { type MapScenery, NORMANDY, orchard, patchwork, stand, treeLine } from '../scenery.js';
import { linesOffset, outsideRect, pastEdgeLine, windingEdgeLine } from './map-areas.js';
import { block, type EdgeWiggle, type MapDef, type MapEdge, type MapLine, type MapRoad, type Obstacle, type Relief } from './map-def.js';

/** The map's side, m: the road, the field and the march with room round them. Half of it is a whole number of cells. */
export const AMBUSH_SIZE = 1408;
const HALF = AMBUSH_SIZE / 2;

/** Spacing of the height field's samples, m. */
const CELL = 16;

/** Rolling ground at about the training area's wavelengths (270, 160 and 120 m). */
const WAVES = [
  [1.1, 5.25, 3.5],
  [0.6, 3.5, -8.75],
  [0.35, -10.5, 7],
] as const;

/**
 * How the woods' edge winds (John, 2026-11-29: a curvier, more natural
 * line): in from the straight line by 0 to 70 m in long bays and points,
 * and round the corners on 200 m curves.
 */
export const AMBUSH_WIGGLE: EdgeWiggle = { amplitude: 35, seed: 1, corner: 200 };
/** The natural edge, as the biathlon ground's but winding: the woods' first trees 72 m inside it or further, 60 m of woods, low hills beyond. */
export const AMBUSH_EDGE: MapEdge = { barrier: 72, woods: 60, beyond: 900, wiggle: AMBUSH_WIGGLE };
/** The straight line the woods stop the tank on at their furthest out, m from the middle (they wind in from it). */
const WOODS_LINE = HALF - AMBUSH_EDGE.barrier;
const RIM: Relief = { kind: 'rim', half: HALF, inset: 64, height: 9, hills: 16, hillsOver: 400, wiggle: AMBUSH_WIGGLE };

/**
 * The column's road: east and west across the map's north at z = ROAD_Z,
 * from woods to woods, and the farm road from its crossroads north into the
 * woods, 240 m up to where the column gets away (John, 2026-11-29: the
 * whole layout 160 m further south than first drawn, for a longer escape
 * road). The roads run on into the woods, the trees parted for them. On grid lines, with corridors flat 17 m either side (the training
 * area's cross road's), so every cell it crosses is flat.
 */
export const ROAD_Z = -336;
/** Where the farm road leaves the column's road north, world x. */
export const FARM_X = -368;
const ROAD_HALF = 3.5;
const CORRIDOR_HALF = 17;
const CORRIDOR_BLEND = 28;
export const AMBUSH_ROADS: readonly MapRoad[] = [
  { from: [WOODS_LINE, ROAD_Z], to: [-WOODS_LINE, ROAD_Z], half: ROAD_HALF },
  { from: [FARM_X, ROAD_Z], to: [FARM_X, -WOODS_LINE], half: ROAD_HALF },
];

/**
 * The ambush's wall (F5.10): 30 m of dry stone wall, 1.5 m high, running
 * east and west 9 m in front of the ambush spot (src/sim/ambush.ts
 * AMBUSH), 240 m south of the column's road. A tank halted behind it shows
 * the column only its turret over it.
 */
export const AMBUSH_WALL: Obstacle = block('wall', 0, ROAD_Z + 231, 15, 0.35, 0, 1.5);

/** The field wall it is the middle of: three more 30 m stretches either side, with 4 m field gates between. */
const FIELD_WALLS: readonly Obstacle[] = [-102, -68, -34, 34, 68, 102].map((x) => block('wall', x, AMBUSH_WALL.z, 15, 0.35, 0, 1.5));

/**
 * The low rise the wall line runs along: its crest under the walls, 1.2 m
 * above the road, falling gently to the road over 200 m and behind over
 * 160 m, so the crew looks a little down on the road (on the training area
 * the ambush spot stood half a metre above it) and the wall and the tank
 * behind it stand within a centimetre of one height.
 */
const RISE: Relief = {
  kind: 'ridge',
  crest: AMBUSH_WALL.z,
  west: -200,
  east: 200,
  fade: 120,
  height: 1.2,
  ahead: 200,
  behind: 160,
  blend: 32,
};

/**
 * A low spur east of the field, 3 m high, running north towards the road
 * and ending short of its corridor: the column coming from the east is out
 * of the crew's sight behind it, and the crew out of the column's, until it
 * comes round the spur's end 190 m east of the ambush, about 300 m off. On
 * the training area dips in the rolling ground hid it as long.
 */
export const SPUR = { at: 192, half: 48, height: 3, from: ROAD_Z + 36, to: ROAD_Z + 136, fade: 16 } as const;
const SPUR_RELIEF: Relief = { kind: 'bump', across: 'x', ...SPUR };

/** Where the crew waits, world: just behind the wall's middle, facing north to the road. */
const SPOT = { x: AMBUSH_WALL.x, z: AMBUSH_WALL.z + 9 };

/**
 * The farm at the crossroads: a farmhouse and a barn west of the farm road,
 * either side of the column's road, 30 m and more off both so a vehicle
 * passing a wreck has room.
 */
const FARM: readonly Obstacle[] = [
  block('house', FARM_X - 36, ROAD_Z - 36, 4, 5, 0.1, 3),
  block('house', FARM_X - 42, ROAD_Z + 34, 6, 4, -0.05, 3.5),
];

/**
 * The column's road, one way (F5.10's, moved): from 400 m east of the
 * ambush along the road past it, then 240 m north up the farm road to the
 * woods, where it has got away. Its start is as far from the ambush as on
 * the training area (466 m, in the fog) and its end further (600 m, the
 * escape road longer); the vehicles strung out behind its start wait on the
 * road further east.
 */
const COLUMN_ROUTE: EnemyTankRoute = {
  name: 'Column',
  points: [
    [400, ROAD_Z],
    [FARM_X, ROAD_Z],
    [FARM_X, ROAD_Z - 240],
  ],
  meetZ: ROAD_Z,
  meetD: 0,
};

/** The crew's start point (SP) for Missions → March, and where a switch to this map parks the tank: 600 m south of the wall, facing north. */
export const AMBUSH_SP = { x: 0, z: SPOT.z + 600, heading: 0 } as const;

/**
 * The approach march (F2.12b): the start line 30 m north of SP, 40 m wide;
 * RP1 and RP2 on the way, the last report point the ambush spot itself.
 */
export const AMBUSH_MARCH = {
  start: { a: [AMBUSH_SP.x - 20, AMBUSH_SP.z - 30] as [number, number], b: [AMBUSH_SP.x + 20, AMBUSH_SP.z - 30] as [number, number] },
  rp1: [-40, AMBUSH_SP.z - 250] as [number, number],
  rp2: [-50, SPOT.z + 130] as [number, number],
} as const;

/** The march's way, kept clear of obstacles 12 m either side. */
const MARCH_LINES: readonly MapLine[] = (() => {
  const pts: [number, number][] = [[AMBUSH_SP.x, AMBUSH_SP.z], AMBUSH_MARCH.rp1, AMBUSH_MARCH.rp2, [SPOT.x, SPOT.z]];
  const out: MapLine[] = [];
  for (let i = 1; i < pts.length; i++) {
    const [ax, az] = pts[i - 1];
    const [bx, bz] = pts[i];
    out.push({ x: ax, z: az, bearing: Math.atan2(bx - ax, -(bz - az)), length: Math.hypot(bx - ax, bz - az) });
  }
  return out;
})();

/** The field between the wall line and the road, and the strip behind the wall where the crew waits, flat and clear, so nothing hides the road from the wall. */
const KILLING_GROUND = { west: -420, east: 420, north: ROAD_Z, south: SPOT.z + 16 } as const;

/** Random obstacles keep this far inside the woods, m. */
const WOODS_CLEAR = 30;

const NAV_PLACES: readonly NavPlace[] = [
  { name: 'the crossroads by the farm', x: FARM_X + 18, z: ROAD_Z + 18 },
  { name: 'the gate west of the ambush wall', x: -51, z: AMBUSH_WALL.z + 12 },
  { name: 'the gate east of the ambush wall', x: 51, z: AMBUSH_WALL.z + 12 },
  { name: 'the start point', x: AMBUSH_SP.x + 15, z: AMBUSH_SP.z },
  { name: 'the road north of the spur', x: 300, z: ROAD_Z + 20 },
  { name: 'the farm road by the northern woods', x: FARM_X + 20, z: ROAD_Z - 200 },
];

/** The crewmate's own drive here: up to the wall and back to SP, slowly near the wall. */
const CREW_ROUTE: readonly RouteLeg[] = [
  { x: AMBUSH_MARCH.rp1[0], z: AMBUSH_MARCH.rp1[1], kmh: 20, halt: 5 },
  { x: SPOT.x, z: SPOT.z + 40, kmh: 15, halt: 5 },
  { x: SPOT.x, z: SPOT.z, kmh: 6, halt: 15 },
  { x: AMBUSH_SP.x, z: AMBUSH_SP.z - 20, kmh: 25, halt: 5 },
];

/** Whether a random obstacle may stay here (the map's `keep`). */
function keepsClear(o: Obstacle): boolean {
  return (
    roadOffset(AMBUSH_ROADS, o.x, o.z) > CORRIDOR_HALF + 4 + o.r &&
    outsideRect(KILLING_GROUND, o.x, o.z, null) > o.r + 8 &&
    linesOffset(MARCH_LINES, o.x, o.z, null) > o.r + 12 &&
    Math.hypot(o.x - (FARM_X - 40), o.z - ROAD_Z) > o.r + 60 &&
    Math.hypot(o.x - AMBUSH_SP.x, o.z - AMBUSH_SP.z) > o.r + 75
  );
}

/**
 * The ambush ground's scenery (F6.6, docs/scenery.md): Normandy at
 * midsummer noon. Ripe wheat and barley over the field before the wall
 * (driven over; it hides nothing, so the crew still sees the road), a row
 * of poplars along the road's north side, as a French road has (far
 * enough off it, 24 m, to leave the column its passing room), and
 * hedged fields north of the road and south of the wall line, with
 * orchards by the farm and a hamlet with its church north of the road, a
 * backdrop to the column's way. No hedge or building between the road and
 * the wall line, east or west of the field, so the column comes into the
 * crew's sight where it always did; trees there hide nothing.
 */
const AMBUSH_SCENERY: MapScenery = (() => {
  const inside = HALF - AMBUSH_EDGE.barrier - 40;
  /** The band between the road and the wall line, the whole map across: nothing there hides the column. */
  const band = (z: number) => z > ROAD_Z - 12 && z < SPOT.z + 40;
  const fields = patchwork(
    { west: -inside, east: inside, north: -inside, south: inside },
    130,
    0.3,
    [
      ['wheat', 4],
      ['pasture', 4],
      ['barley', 2],
      ['hay', 2],
      ['beet', 1],
    ],
    0.75,
    51,
    () => false,
    36,
  );
  // Over the killing ground itself: one wheat field and one of barley, split at the wall line's middle.
  const ground = [
    {
      crop: 'wheat' as const,
      outline: [
        [-416, ROAD_Z + 16],
        [0, ROAD_Z + 16],
        [0, SPOT.z - 16],
        [-416, SPOT.z - 16],
      ] as const,
    },
    {
      crop: 'barley' as const,
      outline: [
        [0, ROAD_Z + 16],
        [416, ROAD_Z + 16],
        [416, SPOT.z - 16],
        [0, SPOT.z - 16],
      ] as const,
    },
  ];
  return {
    palette: NORMANDY,
    fields: [...ground, ...fields.fields],
    hedges: fields.hedges.filter((h) => h.points.every(([, z]) => !band(z))),
    trees: [
      treeLine('poplar', [-560, ROAD_Z - 24], [-420, ROAD_Z - 24], 14, 51),
      treeLine('poplar', [-300, ROAD_Z - 24], [560, ROAD_Z - 24], 14, 52),
      orchard('apple', FARM_X + 70, ROAD_Z - 70, 6, 5, 8, 0, 53),
      orchard('apple', FARM_X - 80, ROAD_Z - 90, 5, 4, 8, 0.1, 54),
      stand('oak', SPUR.at, (SPUR.from + SPUR.to) / 2, 40, 4, 14, 55),
      stand('oak', -300, 200, 80, 4, 30, 56),
      stand('oak', 320, 260, 80, 4, 30, 57),
      stand('willow', 420, -150, 30, 3, 10, 58),
    ],
    buildings: [
      { style: 'church', x: 120, z: ROAD_Z - 120, yaw: Math.PI / 2 },
      { style: 'cottage', x: 80, z: ROAD_Z - 90, yaw: 0 },
      { style: 'cottage', x: 160, z: ROAD_Z - 88, yaw: 0.05 },
      { style: 'cottage', x: 186, z: ROAD_Z - 140, yaw: 1.6 },
      { style: 'barn', x: 60, z: ROAD_Z - 150, yaw: 1.5 },
    ],
    clear: [],
    // Trees may stand nearer the road than a random rock may (a row along it, leaving the column 14 m of passing room); hedges and buildings keep the map's own rules, and out of the band between the road and the wall line.
    stands: (o) => {
      if (pastEdgeLine(HALF, AMBUSH_EDGE.barrier, AMBUSH_WIGGLE, o.x, o.z, WOODS_CLEAR + o.r)) return false;
      if (o.kind === 'tree') {
        return (
          roadOffset(AMBUSH_ROADS, o.x, o.z) > 14 + o.r &&
          outsideRect(KILLING_GROUND, o.x, o.z, null) > o.r + 8 &&
          linesOffset(MARCH_LINES, o.x, o.z, null) > o.r + 12 &&
          Math.hypot(o.x - AMBUSH_SP.x, o.z - AMBUSH_SP.z) > o.r + 75
        );
      }
      return keepsClear(o) && !band(o.z);
    },
  };
})();

export const AMBUSH_GROUND: MapDef = {
  id: 'ambush',
  name: 'Ambush ground',
  size: AMBUSH_SIZE,
  repeats: false,
  edge: AMBUSH_EDGE,
  start: AMBUSH_SP,
  look: HIGH_SUMMER,
  ground: {
    cell: CELL,
    waves: WAVES,
    flats: [
      roadFlat(AMBUSH_ROADS, CORRIDOR_HALF, CORRIDOR_BLEND),
      { kind: 'rect', ...KILLING_GROUND, blend: 40 },
      { kind: 'circle', x: AMBUSH_SP.x, z: AMBUSH_SP.z, radius: 40, blend: 35 },
    ],
    reliefs: [RISE, SPUR_RELIEF, RIM],
  },
  obstacles: {
    seed: 5151,
    rocks: 70,
    walls: 14,
    houses: 6,
    spacing: 8,
    first: [],
    // Random ones keep inside the woods' winding line.
    placeable: (o) => !pastEdgeLine(HALF, AMBUSH_EDGE.barrier, AMBUSH_WIGGLE, o.x, o.z, WOODS_CLEAR + o.r),
    // Taken out afterwards: any on the roads' corridors, the field before the wall, the march's way, by the farm or SP.
    keep: keepsClear,
    fixed: [AMBUSH_WALL, ...FIELD_WALLS, ...FARM, ...windingEdgeLine(AMBUSH_SIZE, AMBUSH_EDGE.barrier, AMBUSH_WIGGLE)],
  },
  // As thick as the training area's: 160 an 800 m tile.
  scatter: { seed: 93, count: 496 },
  fixtures: [],
  roads: AMBUSH_ROADS,
  targets: [],
  enemies: { guns: [], tanks: [], column: COLUMN_ROUTE, hill: [] },
  commander: {
    // The road and the farm, the field and the wall, the march back to SP.
    fieldMap: { west: -520, east: 520, north: -640, south: 560 },
    gridOrigin: { x: -600, z: 600 },
    navPlaces: NAV_PLACES,
  },
  scenery: AMBUSH_SCENERY,
  crewRoute: CREW_ROUTE,
};
