/**
 * The training area (F5.12, docs/map-framework.md): the one world every
 * mode played on before maps, moved here unchanged. An 800 m square of
 * rolling ground that repeats in every direction, so a drive of any length
 * never reaches an edge, holding the test range up the middle (F1.7), the
 * biathlon course to its east (F5.3a to F5.3d), the cover walls along the
 * lane (F3.10), the hold hill to the north-east (F5.9) and the ambush's
 * wall to the north-west (F5.10). test/map-hash.test.ts proves every height,
 * obstacle, target, enemy and route is where it was.
 *
 * The plan (docs/maps-plan.md) moves the biathlon and the missions onto
 * maps of their own (F5.13 to F5.16); each takes its ground out of here as
 * it goes, and this module keeps free drive, the range, Battle and the map
 * course.
 *
 * Engine-free. It imports only the map's types, its sums and the mud
 * bypass's walls (which import nothing at run time), so every mode can
 * import its numbers from here without a cycle.
 */

import { BYPASS_WALLS } from '../mud-bypass.js';
import type { RouteLeg } from '../crew-bot.js';
import type { EnemyGunSpot } from '../enemy-guns.js';
import type { EnemyTankRoute } from '../enemy-tanks.js';
import type { NavPlace } from '../nav-course.js';
import type { RangeTarget } from '../range.js';
import { laneDirection, linesOffset, outsideRect, outsideRidge, reliefHeight } from './map-areas.js';
import { block, type MapDef, type Obstacle, rock } from './map-def.js';

/** The ground repeats every TRAINING_TILE metres in x and z. */
export const TRAINING_TILE = 800;
const T = TRAINING_TILE;

/** Spacing of the height field's samples, m. */
const CELL = 16;

/** Ground waves: amplitude (m) and how many waves fit across a tile in x and z. Wavelengths of 100 m and more, six cells or more each. */
const WAVES = [
  [1.1, 3, 2],
  [0.6, 2, -5],
  [0.35, -6, 4],
] as const;

/** The start field: flat within this radius of the start, rolling fully this much further out, m. */
export const FLAT_RADIUS = 40;
const FLAT_BLEND = 35;
/**
 * The lane: a flat strip along z through the start (x ≡ 0 each tile), this
 * half-width, rolling fully this much further out, m. Only cells with every
 * corner flat are flat, so the start field is flat out to about 18 m and
 * the lane 16 m either side of its middle. It gives a straight,
 * clear run to drive on; the range's road is laid up its middle and its
 * targets stand on it (src/sim/range.ts).
 */
export const LANE_HALF = 17;
const LANE_BLEND = 28;
/**
 * The same, across the start (z ≡ 0 each tile): the corridor the range's
 * second road is laid in, so a crew can drive across the range as well as
 * up it. m.
 */
export const CROSS_HALF = 17;
const CROSS_BLEND = 28;

/**
 * The biathlon course's ground (F5.3a, docs/biathlon-course.md): a flat
 * field east of the range holding the course's loop, its infield where the
 * firing lines' boards stand, and the penalty loop, so the boxes and the
 * boards stand level and no crest hides a board from its firing box. A
 * rectangle (tile-local, m) flat inside, rolling fully `blend` m outside.
 * src/sim/course.ts lays the course inside it; obstacles keep off it.
 */
export const COURSE_FIELD = { west: 45, east: 370, north: -295, south: -95, blend: 25 } as const;

/** How far (x, z) is outside the course's field, m (0 inside). */
export function outsideCourseField(x: number, z: number): number {
  return outsideRect(COURSE_FIELD, x, z, T);
}

/**
 * The biathlon's firing lanes (docs/biathlon-race.md, "Judging the
 * range"): from each firing box on the course's east side (x, z), where
 * the tank halts facing north, out to the right front at about 1 o'clock,
 * `bearing` rad clockwise from north (the hull's heading in the box): line
 * 1's at 23° and line 2's, from the box 18 m further up and 7 m to the
 * left of line 1's, at 20°, so the two fan apart. Each misses the penalty
 * loop's gate posts and signs by 3 m or more, so none stands in the
 * gunner's view of the boards (at 25° to 31° line 1 runs into the gate's
 * post or a chevron), and the bearings are as far round to the right as
 * the enemy tanks' routes allow. Each is `length` m long. Due right (3 o'clock) has no room:
 * the ground repeats every tile, so 550 m east of the boxes is the range's
 * own lane and the course's west side; behind the tank (6 o'clock, where
 * they stood until John's note of 17 November 2026) is no longer wanted.
 * Each runs north-east over the penalty loop, between tank
 * A's route and tank B's, more than `half + blend` m from either (so the
 * flattening leaves the ground under both as it was), and on into the next tile's
 * open south-west corner, where the boards stand. The ground along each is
 * flat to `half` m either side of its line, rolling fully `blend` m
 * further out, and no obstacle stands within LANE_CLEAR of its line, so no
 * crest or wall hides a board from its box at any range a race picks
 * (src/sim/course.ts).
 */
export const FIRING_LANES: readonly { x: number; z: number; bearing: number; length: number; half: number; blend: number }[] = [
  { x: 320, z: -152, bearing: (23 * Math.PI) / 180, length: 580, half: 16, blend: 45 },
  { x: 320, z: -170, bearing: (20 * Math.PI) / 180, length: 580, half: 16, blend: 45 },
];

export { laneDirection };

/** How far (x, z) is outside the nearest firing lane's flat strip, m (0 inside). */
export function outsideFiringLanes(x: number, z: number): number {
  return Math.max(0, firingLaneOffset(x, z) - FIRING_LANES[0].half);
}

/** How far (x, z) is from the nearest firing lane's middle line (between its box and its far end), m. */
export function firingLaneOffset(x: number, z: number): number {
  return linesOffset(FIRING_LANES, x, z, T);
}

/**
 * The hill the "Hold the hill" scenario is fought from (F5.9,
 * docs/hold-the-hill.md): a long ridge east of the range road beyond the
 * 500 m board, its crest running east and west at z = `crest` (world; the
 * copy in the tile round the start), full height `height` m from x = `west`
 * to `east` and gone `fade` m beyond each end. Its forward slope falls to
 * the north (towards the enemy, -z) over `ahead` m, its reverse slope to
 * the south over `behind` m, each a smoothstep, so the top is rounded and
 * the reverse slope gentle (about 4° where a tank halts hull down, 25 to
 * 35 m behind the crest). The rolling waves are smoothed away over it and
 * `blend` m round it, so the crest is one clean line and the hull-down band
 * is the same all along it. Clear of the range's lane, tank A's route (36 m
 * south of the reverse slope's foot), the firing lanes and the course.
 * Numbers that fold the ground are multiples of CELL.
 */
export const HOLD_HILL = { crest: -496, west: 128, east: 256, fade: 48, height: 6, ahead: 64, behind: 80, blend: 32 } as const;
const HOLD_RIDGE = { kind: 'ridge', ...HOLD_HILL } as const;

/** How far (x, z) is outside the hold hill's footprint (its slopes and fading ends), m (0 on it). */
export function outsideHoldHill(x: number, z: number): number {
  return outsideRidge(HOLD_RIDGE, x, z, T);
}

/** The hold hill's height at (x, z) (any copy), m. */
export function holdHillRelief(x: number, z: number): number {
  return reliefHeight(HOLD_RIDGE, x, z, T);
}

/**
 * The biathlon course's own ground (the driving challenge, F5.3d,
 * docs/biathlon-driving.md), shaped into the flat field:
 *
 * - HILL: a ridge across the course's north side, `height` m at x =
 *   `crest`, falling to nothing `half` m either side (a raised cosine, so
 *   its middle third is steepest, about 12°: too steep for 3rd gear), full
 *   height for z within `full` of `z` and gone `fade` m further out.
 * - DITCH: a dry ditch across the west side that the treadway bridge spans
 *   (src/sim/course.ts), `depth` m deep at z, its banks `half` m wide, full
 *   depth for x within `from`..`to` and gone `fade` m beyond.
 * - STREAM: the ford's stream across the south side, `depth` m deep at x,
 *   the same way round, its water at WATER_Y (src/sim/course.ts).
 *
 * Every number is a multiple of CELL where the ground folds, so the folds
 * lie on the grid's lines and the course's ribbons can follow them.
 */
export const HILL = { crest: 144, half: 48, height: 7, z: -280, full: 8, fade: 16 } as const;
export const DITCH = { z: -192, half: 16, depth: 2.5, from: 32, to: 112, fade: 16 } as const;
export const STREAM = { x: 272, half: 16, depth: 0.9, from: -144, to: -80, fade: 16 } as const;

const COURSE_RELIEFS = [
  { kind: 'bump', across: 'x', at: HILL.crest, half: HILL.half, height: HILL.height, from: HILL.z - HILL.full, to: HILL.z + HILL.full, fade: HILL.fade },
  { kind: 'groove', across: 'z', at: DITCH.z, half: DITCH.half, depth: DITCH.depth, from: DITCH.from, to: DITCH.to, fade: DITCH.fade },
  { kind: 'groove', across: 'x', at: STREAM.x, half: STREAM.half, depth: STREAM.depth, from: STREAM.from, to: STREAM.to, fade: STREAM.fade },
] as const;

/** The course's hill, ditch and stream at (x, z) (any copy), m. */
export function courseRelief(x: number, z: number): number {
  let h = 0;
  for (const r of COURSE_RELIEFS) h += reliefHeight(r, x, z, T);
  return h;
}

/**
 * Obstacles near the start, placed so a headset check reaches each in a
 * minute: a boulder left of the lane, a wall to its right and a house
 * further on. The lane itself stays clear.
 */
const NEAR_START: readonly Obstacle[] = [
  rock(-10, -45, 1.5),
  block('wall', 17, -70, 6, 0.35, 0.3, 1.2),
  block('house', -26, -110, 3, 4, -0.2, 3),
];

/** Obstacles keep this far clear of the course's field, m, beyond their own size. */
const COURSE_CLEAR = 4;
/** Obstacles keep this far clear of the hold hill's slopes (F5.9), m, beyond their own size: nothing on it blocks the crew's gun or hides an attacker at its foot. */
const HILL_CLEAR = 4;
/** Nothing stands within this of a firing lane's middle line, m: the outer boards stand 6 m off it, so 8 m clear of them. */
const LANE_CLEAR = 14;

/**
 * Cover along the lane (F3.10, docs/combat-scenario.md): stretches of dry
 * stone wall just off the lane's flat strip, 30 m long and 1.5 m high, so a
 * tank halted behind one shows the enemy only its turret (hull down). Five
 * on the left, facing the guns, and two on the right, facing tank A's
 * route, with gaps where each Meet parks the tank (an enemy's line to it
 * crosses the walls' line there), so a Meet still shows the whole tank.
 * Added after the random obstacles, so those stay where they stood.
 */
export const LANE_WALLS: readonly Obstacle[] = [
  ...[-135, -190, -275, -350, -425].map((z) => block('wall', -21, z, 15, 0.35, Math.PI / 2, 1.5)),
  ...[-300, -420].map((z) => block('wall', 21, z, 15, 0.35, Math.PI / 2, 1.5)),
];

/**
 * The ambush's wall (F5.10, docs/ambush.md): 30 m of dry stone wall,
 * 1.5 m high, running east and west 9 m in front of the ambush spot
 * (src/sim/ambush.ts AMBUSH), 240 m south of the column's road. A tank
 * halted behind it shows the column only its turret over it. Added after
 * the random obstacles, so those stay where they stood.
 */
export const AMBUSH_WALL: Obstacle = block('wall', -160, -569, 15, 0.35, 0, 1.5);

/**
 * The three static targets (plan §4.7). Each is within the sight's field
 * (±6°) with the sight looking straight ahead, so the gunner sees all three
 * at once, and each is far enough off the road's middle for the tank to
 * drive past it without clipping it.
 */
const RANGE_TARGETS: readonly RangeTarget[] = [
  { range: 100, across: -7, kind: 'tank' },
  { range: 250, across: 11, kind: 'gun' },
  { range: 500, across: 7, kind: 'tank' },
];

/** The yaw that turns a model's +Z from (x, z) towards (tx, tz), as targetYaw does for the range's boards. */
function facing(x: number, z: number, tx: number, tz: number): number {
  return Math.atan2(tx - x, tz - z);
}

function gunSpot(name: string, x: number, z: number, coverX: number, coverZ: number, meetZ: number): EnemyGunSpot {
  return { name, x, z, yaw: facing(x, z, coverX, coverZ), meetZ };
}

/**
 * The three guns (F3.2), in the order the tank driving up the lane from its start
 * comes into their sight, all dug in on the lane's left (the right is too
 * open to hide a gun from the start): A out at about 240 m, seeing the lane
 * from 80 m up it; B further up at about 230 m, from 160 m up; C close to
 * the lane, about 120 m off, from 240 m up. None sees the start; each stands
 * on open ground clear of the obstacles, with no rise between it and the
 * lane where it first sees the tank, so its whole shield is in the crew's
 * view (test/enemy-guns.test.ts).
 */
const ENEMY_GUNS: readonly EnemyGunSpot[] = [
  gunSpot('Gun A', -200, -220, 0, -120, -80),
  gunSpot('Gun B', -90, -370, 0, -220, -160),
  gunSpot('Gun C', -110, -280, 0, -260, -240),
];

/**
 * The two patrol routes (F3.3), both well off the lane and clear of the obstacles, the
 * biathlon course's field and the guns, and out of a tank's spot range of
 * the range's start (test/enemy-tanks.test.ts): tank A patrols east and
 * west beyond the course's field, about 380 m up the range; tank B
 * north-east and south-west on the far left, beyond the guns. Seen from the
 * lane, both mostly cross the line of sight, so the gunner must lead them
 * while they move.
 */
const ENEMY_TANKS: readonly EnemyTankRoute[] = [
  { name: 'Tank A', points: [[330, -380], [140, -380]], meetZ: -230, meetD: 80 },
  { name: 'Tank B', points: [[-310, -305], [-190, -395]], meetZ: -300, meetD: 40 },
];

/**
 * The attackers of "Hold the hill" (F5.9, docs/hold-the-hill.md): four
 * tanks that drive once from the cross road's copy north of the hill
 * (world z -800) to the foot of its forward slope, where they have taken
 * it. The first two come straight down from the north; the second two
 * come along the road from the east and the west and turn in at the
 * hill's flanks. Each keeps clear of the field's rocks, walls and houses
 * and of the mud bypass's walls (test/hill.test.ts). World coordinates,
 * the hill's copy north of the start (HOLD_HILL);
 * meetZ and meetD aren't used (they have no Meet button).
 */
const HILL_TANKS: readonly EnemyTankRoute[] = [
  { name: 'Tank C', points: [[160, -800], [150, -700], [165, -575]], meetZ: 0, meetD: 0, oneWay: true },
  { name: 'Tank D', points: [[235, -800], [230, -700], [215, -578]], meetZ: 0, meetD: 0, oneWay: true },
  { name: 'Tank E', points: [[400, -800], [300, -800], [275, -690], [245, -580]], meetZ: 0, meetD: 0, oneWay: true },
  { name: 'Tank F', points: [[40, -800], [100, -740], [125, -680], [130, -584]], meetZ: 0, meetD: 0, oneWay: true },
];

/**
 * The road the ambush's column takes (F5.10), one way: west along the cross road's copy at
 * z -800 (the range's second road, a tile north of the start) from x 235,
 * past the ambush, then away north at x -525. Every point lies within 400 m
 * of the ambush spot in x and in z, so the copy of the column drawn is
 * always this one (the ground repeats every 800 m). It comes onto the road
 * 460 m from the ambush, where the fog begins, and leaves it 520 m away.
 * North of the road east of x 100 is the biathlon course's copy, so it
 * can't come in from the north there.
 */
const COLUMN_ROUTE: EnemyTankRoute = {
  name: 'Column',
  points: [
    [235, -800],
    [-525, -800],
    [-525, -930],
  ],
  meetZ: -800,
  meetD: 0,
};

/**
 * The map-reading course's places (F2.12), from what the commander's map
 * draws (src/sim/field-map.ts mapFeatures): each a little off its feature,
 * clear of houses, walls and water.
 */
const NAV_PLACES: readonly NavPlace[] = [
  { name: 'the south end of the bridge', x: 60, z: -166 },
  { name: 'the spot height on the course hill', x: 144, z: -280 },
  { name: 'the hold hill crest', x: 192, z: -496 },
  { name: 'the house by the range road', x: 50, z: -320 },
  { name: 'the house in the west', x: -300, z: -257 },
  { name: 'the cross roads in the north', x: 0, z: -800 },
  { name: 'the ambush wall', x: -160, z: -530 },
  { name: 'the house east of the range', x: 230, z: -402 },
  { name: 'the house behind the hold hill', x: 295, z: -528 },
  { name: 'the house in the north-west', x: -80, z: -680 },
  { name: 'the 600 m marker', x: 13, z: -600 },
  { name: 'the biathlon firing boxes', x: 320, z: -160 },
];

/**
 * The practice crewmate's route (F1.13): up the range road at 11 km/h with three firing
 * halts (each with all three targets in front of the gunner, the nearest
 * 50 m off), then back to the start at 30 km/h, round and round. It
 * stays on the road's corridor, where the ground keeps no obstacles.
 */
const CREW_ROUTE: readonly RouteLeg[] = [
  { x: 0, z: -50, kmh: 11, halt: 15 },
  { x: 0, z: -180, kmh: 11, halt: 15 },
  { x: 0, z: -300, kmh: 11, halt: 10 },
  { x: 0, z: -20, kmh: 30, halt: 5 },
];

export const TRAINING: MapDef = {
  id: 'training',
  name: 'Training area',
  size: T,
  repeats: true,
  ground: {
    cell: CELL,
    waves: WAVES,
    flats: [
      { kind: 'circle', x: 0, z: 0, radius: FLAT_RADIUS, blend: FLAT_BLEND },
      { kind: 'strip', axis: 'x', at: 0, half: LANE_HALF, blend: LANE_BLEND },
      { kind: 'strip', axis: 'z', at: 0, half: CROSS_HALF, blend: CROSS_BLEND },
      { kind: 'rect', ...COURSE_FIELD },
      { kind: 'lines', lines: FIRING_LANES, half: FIRING_LANES[0].half, blend: FIRING_LANES[0].blend },
    ],
    reliefs: [...COURSE_RELIEFS, HOLD_RIDGE],
  },
  obstacles: {
    seed: 4417,
    rocks: 40,
    walls: 10,
    houses: 8,
    spacing: 8,
    first: NEAR_START,
    // Random ones keep off the start field and both roads' corridors.
    placeable: (o) => Math.hypot(o.x, o.z) > FLAT_RADIUS + FLAT_BLEND + o.r && Math.abs(o.x) > LANE_HALF + 4 + o.r && Math.abs(o.z) > CROSS_HALF + 4 + o.r,
    // Those that would stand on the biathlon course's field (F5.3a), its firing lanes or the hold hill (F5.9) are taken out afterwards.
    keep: (o) => outsideCourseField(o.x, o.z) > o.r + COURSE_CLEAR && firingLaneOffset(o.x, o.z) > o.r + LANE_CLEAR && outsideHoldHill(o.x, o.z) > o.r + HILL_CLEAR,
    fixed: [...LANE_WALLS, ...BYPASS_WALLS, AMBUSH_WALL],
  },
  scatter: { seed: 91, count: 160 },
  fixtures: ['range', 'course'],
  targets: RANGE_TARGETS,
  enemies: { guns: ENEMY_GUNS, tanks: ENEMY_TANKS, column: COLUMN_ROUTE, hill: HILL_TANKS },
  commander: {
    // The range, the course, the hill, the ambush wall and the column's road.
    fieldMap: { west: -360, east: 660, north: -860, south: 100 },
    gridOrigin: { x: -400, z: 200 },
    navPlaces: NAV_PLACES,
  },
  crewRoute: CREW_ROUTE,
};
