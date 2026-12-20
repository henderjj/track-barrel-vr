/**
 * The biathlon ground (F5.13, docs/map-switching.md): the biathlon course
 * (F5.3a to F5.3d) moved off the training area onto a map of its own,
 * unchanged. The course, its field, its hill, ditch and stream, its mud
 * and the walled bypass, its two firing lanes and their boards keep the
 * coordinates they had on the training area (test/biathlon-map.test.ts
 * proves every height, surface, board and drawn vertex of it is what it
 * was), so the race's medal times, the crewmate's runs and the course's
 * tests still hold. Only the world round it is new: no range and no
 * enemies, rolling ground with rocks, walls and a few houses, and a
 * natural edge of rising ground and woods 1.6 km across, with low hills
 * beyond it in the fog.
 *
 * Its own redesign (F5.18) waits for John to play it here.
 *
 * Engine-free. It imports only the map's types, its sums and the mud
 * bypass's walls (which import nothing at run time), so the course and
 * every mode can import its numbers from here without a cycle.
 */

import { BYPASS_WALLS } from '../mud-bypass.js';
import type { NavPlace } from '../nav-course.js';
import { laneDirection, linesOffset, outsideRect, reliefHeight } from './map-areas.js';
import { block, type MapDef, type MapEdge, type Obstacle, type Relief } from './map-def.js';
import { SUMMER_DAY } from './looks.js';

/** The map's side, m: the course and its lanes with room round them, as 1.6 km square. */
export const BIATHLON_SIZE = 1600;
const HALF = BIATHLON_SIZE / 2;

/** Spacing of the height field's samples, m: the training area's, so the course's folds lie where they did. */
const CELL = 16;

/**
 * The training area's rolling waves at the same wavelengths: there they
 * fitted 3, 2, 5 and 6 times across its 800 m tile, so twice as many fit
 * across this 1.6 km map, and the ground round the course rolls exactly as
 * it did.
 */
const WAVES = [
  [1.1, 6, 4],
  [0.6, 4, -10],
  [0.35, -12, 8],
] as const;

/**
 * The biathlon course's ground (F5.3a, docs/biathlon-course.md): a flat
 * field holding the course's loop, its infield where the firing lines'
 * boards stand, and the penalty loop, so the boxes and the boards stand
 * level and no crest hides a board from its firing box. A rectangle
 * (world, m) flat inside, rolling fully `blend` m outside.
 * src/sim/course.ts lays the course inside it; obstacles keep off it.
 */
export const COURSE_FIELD = { west: 45, east: 370, north: -295, south: -95, blend: 25 } as const;

/** How far (x, z) is outside the course's field, m (0 inside). */
export function outsideCourseField(x: number, z: number): number {
  return outsideRect(COURSE_FIELD, x, z, null);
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
 * post or a chevron). They were laid on the training area, where the
 * ground repeated every 800 m and the enemy tanks' routes ran either side
 * of them; on its own map a later redesign (F5.18) can swing them round
 * to 3 o'clock. Each is `length` m long. The ground along each is flat to
 * `half` m either side of its line, rolling fully `blend` m further out,
 * and no obstacle stands within LANE_CLEAR of its line, so no crest or
 * wall hides a board from its box at any range a race picks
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
  return linesOffset(FIRING_LANES, x, z, null);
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
  {
    kind: 'bump',
    across: 'x',
    at: HILL.crest,
    half: HILL.half,
    height: HILL.height,
    from: HILL.z - HILL.full,
    to: HILL.z + HILL.full,
    fade: HILL.fade,
  },
  { kind: 'groove', across: 'z', at: DITCH.z, half: DITCH.half, depth: DITCH.depth, from: DITCH.from, to: DITCH.to, fade: DITCH.fade },
  {
    kind: 'groove',
    across: 'x',
    at: STREAM.x,
    half: STREAM.half,
    depth: STREAM.depth,
    from: STREAM.from,
    to: STREAM.to,
    fade: STREAM.fade,
  },
] as const;

/** The course's hill, ditch and stream at (x, z), m. */
export function courseRelief(x: number, z: number): number {
  let h = 0;
  for (const r of COURSE_RELIEFS) h += reliefHeight(r, x, z, null);
  return h;
}

/**
 * The map's natural edge (docs/maps-plan.md, "Edges"): 72 m inside it the
 * tank meets the first trees of a belt of woods and stops; the woods stand
 * 60 m deep on ground that rises 9 m to the edge, and low hills roll on
 * beyond it, out past where the fog hides everything.
 */
export const BIATHLON_EDGE: MapEdge = { barrier: 72, woods: 60, beyond: 900 };

/** The ground's rise to the edge and the hills beyond it. */
const RIM: Relief = { kind: 'rim', half: HALF, inset: 64, height: 9, hills: 16, hillsOver: 400 };

/**
 * The line the tank can't drive past, 72 m inside the edge, all round: 40 m
 * stretches 6 m deep, their inner faces on the line, drawn as the woods'
 * first trees rather than by themselves.
 */
const EDGE_LINE: readonly Obstacle[] = (() => {
  const out: Obstacle[] = [];
  const at = HALF - BIATHLON_EDGE.barrier + 3;
  for (let s = -at + 20; s < at + 20; s += 40) {
    out.push(block('edge', s, -at, 20, 3, 0, 12), block('edge', s, at, 20, 3, 0, 12));
    out.push(block('edge', -at, s, 20, 3, Math.PI / 2, 12), block('edge', at, s, 20, 3, Math.PI / 2, 12));
  }
  return out;
})();

/** Obstacles keep this far clear of the course's field, m, beyond their own size. */
const COURSE_CLEAR = 4;
/** Nothing stands within this of a firing lane's middle line, m: the outer boards stand 6 m off it, so 8 m clear of them. */
const LANE_CLEAR = 14;
/** Random obstacles keep this far inside the woods, m. */
const WOODS_CLEAR = 30;

/** The places the commander's map names on the course (it has no map-reading course of its own: that is the training area's). */
const NAV_PLACES: readonly NavPlace[] = [
  { name: 'the south end of the bridge', x: 60, z: -166 },
  { name: 'the spot height on the course hill', x: 144, z: -280 },
  { name: 'the biathlon firing boxes', x: 320, z: -160 },
  { name: 'the ford', x: 272, z: -70 },
];

export const BIATHLON: MapDef = {
  id: 'biathlon',
  name: 'Biathlon ground',
  size: BIATHLON_SIZE,
  repeats: false,
  edge: BIATHLON_EDGE,
  // Parked on the course's east side, 10 m short of the start line, facing up it (src/sim/course.ts COURSE_START).
  start: { x: 320, z: -225, heading: 0 },
  look: SUMMER_DAY,
  ground: {
    cell: CELL,
    waves: WAVES,
    flats: [
      { kind: 'rect', ...COURSE_FIELD },
      { kind: 'lines', lines: FIRING_LANES, half: FIRING_LANES[0].half, blend: FIRING_LANES[0].blend },
    ],
    reliefs: [...COURSE_RELIEFS, RIM],
  },
  obstacles: {
    seed: 2613,
    rocks: 90,
    walls: 16,
    houses: 6,
    spacing: 8,
    first: [],
    // Random ones keep inside the woods.
    placeable: (o) => Math.max(Math.abs(o.x), Math.abs(o.z)) + o.r < HALF - BIATHLON_EDGE.barrier - WOODS_CLEAR,
    // Those that would stand on the course's field or its firing lanes are taken out afterwards.
    keep: (o) => outsideCourseField(o.x, o.z) > o.r + COURSE_CLEAR && firingLaneOffset(o.x, o.z) > o.r + LANE_CLEAR,
    fixed: [...BYPASS_WALLS, ...EDGE_LINE],
  },
  // As the training area's, as thick: 160 an 800 m tile.
  scatter: { seed: 92, count: 640 },
  fixtures: ['course'],
  targets: [],
  enemies: { guns: [], tanks: [], hill: [] },
  commander: {
    // The course and its firing lanes out to the boards.
    fieldMap: { west: -40, east: 660, north: -720, south: -60 },
    gridOrigin: { x: -100, z: 0 },
    navPlaces: NAV_PLACES,
  },
  crewRoute: 'course',
};
