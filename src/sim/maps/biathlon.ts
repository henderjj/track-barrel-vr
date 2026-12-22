/**
 * The biathlon ground (F5.13, redesigned by F5.18, docs/biathlon-ground.md):
 * the biathlon course on a map of its own, laid out for the room it has
 * there. A stadium on the south side holds the start and finish, both
 * firing boxes and the penalty loop, with the boards at 3 o'clock down two
 * lanes running south over open ground; from it one country loop of about
 * 1.24 km climbs Long Hill, runs through a woods lane and the slalom, fords
 * a winding brook, crosses the ditch on the treadway bridge and comes back
 * through the mud (or its walled bypass) into the stadium. Round it,
 * rolling ground with rocks, walls and a few houses, and a natural edge of
 * rising ground and woods 1.6 km across, with low hills beyond it in the
 * fog.
 *
 * Engine-free. It imports only the map's types, its sums, the woods' and
 * the mud bypass's builders (which import nothing at run time but the map's
 * types), so the course and every mode can import its numbers from here
 * without a cycle.
 */

import { BYPASS_WALLS } from '../mud-bypass.js';
import { naturalWood, outsideWoods, type WoodWobble, woodStrips } from '../map-woods.js';
import type { NavPlace } from '../nav-course.js';
import { rng } from '../random.js';
import { bendAt, laneDirection, linesOffset, outsideRect, reliefHeight } from './map-areas.js';
import { block, type MapDef, type MapEdge, type MapWood, type Obstacle, type Relief, type SlopeShape } from './map-def.js';
import { AUTUMN_DAY } from './looks.js';
import { type MapScenery, NORTHERN_AUTUMN, patchwork, stand } from '../scenery.js';

/** The map's side, m: the course and its lanes with room round them, as 1.6 km square. */
export const BIATHLON_SIZE = 1600;
const HALF = BIATHLON_SIZE / 2;

/** Spacing of the height field's samples, m: the training area's. Where the course's ground folds, its numbers are multiples of it. */
const CELL = 16;

/**
 * The rolling waves the ground has round the course, at the training
 * area's wavelengths (3, 2, 5 and 6 times across its 800 m tile), twice as
 * many across this 1.6 km map.
 */
const WAVES = [
  [1.1, 6, 4],
  [0.6, 4, -10],
  [0.35, -12, 8],
] as const;

/**
 * The biathlon course's ground (F5.18, docs/biathlon-ground.md): a flat
 * field holding the course's loop (src/sim/course.ts: x -256 to 120, z
 * -272 to 0), its stadium on the south side where the firing boxes and the
 * penalty loop are, and its infield. A rectangle (world, m) flat inside,
 * rolling fully `blend` m outside. The hill, the ditch and the stream are
 * shaped on top of it (COURSE_RELIEFS); obstacles keep off it.
 */
export const COURSE_FIELD = { west: -288, east: 152, north: -304, south: 24, blend: 25 } as const;

/** How far (x, z) is outside the course's field, m (0 inside). */
export function outsideCourseField(x: number, z: number): number {
  return outsideRect(COURSE_FIELD, x, z, null);
}

/**
 * The biathlon's firing lanes (docs/biathlon-ground.md, "The stadium"):
 * from each firing box on the stadium's straight (x, z), where the tank
 * halts facing east, out to the right at 3 o'clock, `bearing` rad
 * clockwise from north: line 1's at 182° and line 2's, from the box 18 m
 * further along, at 178°, so the two fan apart and a shell over one
 * line's boards never reaches the other's. They run south across open
 * ground nothing else uses; the course and the penalty loop are all north
 * of the straight, so no shell flies over a track. Each is `length` m long.
 * The ground along each is flat to `half` m either side of its line,
 * rolling fully `blend` m further out, and no obstacle stands within
 * LANE_CLEAR of its line, so no crest or wall hides a board from its box
 * at any range a race picks (src/sim/course.ts).
 */
export const FIRING_LANES: readonly { x: number; z: number; bearing: number; length: number; half: number; blend: number }[] = [
  { x: -36, z: 0, bearing: (182 * Math.PI) / 180, length: 580, half: 16, blend: 45 },
  { x: -18, z: 0, bearing: (178 * Math.PI) / 180, length: 580, half: 16, blend: 45 },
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
 * The course's own ground, the driving challenge (F5.3d, reshaped by
 * F5.18), in the order a lap meets it:
 *
 * - HILL: Long Hill, a ridge across the course's east side (driven
 *   north), its crest along z = `crest`, `height` m high from x = `west`
 *   to `east` and rounded off over `fade` m beyond them. Its south slope,
 *   driven up (`behind` m), climbs to LONG_HILL_GRADES: 3rd gear holds its
 *   speed up the long lower part and only the brow just below the crest is
 *   too steep for it, so a tank in 3rd flat out carries over on its
 *   momentum and a slower one changes down to 2nd near the top (John,
 *   22 December 2026; before, the whole middle was 12° and only 2nd went
 *   up). Its north slope, driven down, is shorter and steeper (`ahead` m,
 *   about 16°), so the driver brakes down it into the corner at its foot.
 * - STREAM: a brook winding east across the map's west side from the woods
 *   at its edge into the infield, where it dies away; the course's west
 *   side (driven south) fords it. A straight-sided bed `depth` m deep,
 *   `half` m either side of z = `at` wound by `bends`, from x = `from` to
 *   `to` and rounded off over `fade` m beyond; its water at WATER_Y
 *   (src/sim/course.ts). The bends are level where the course crosses (over
 *   the whole of the ground's 16 m cells there), so the ford is square to
 *   the track and the track's strip lies on the ground.
 * - DITCH: a dry ditch across the west side, further south, that the
 *   treadway bridge spans (src/sim/course.ts), `depth` m deep at z, its
 *   banks `half` m wide, full depth for x within `from`..`to` and gone
 *   `fade` m beyond.
 *
 * The mud and its walled bypass are on the south side (src/sim/mud-bypass.ts).
 */
/**
 * Long Hill's south slope, crest to foot: the slope of each of the ground's
 * 16 m cells, degrees (GEAR_GRADE, src/sim/going.ts: 2nd climbs 15°, 3rd 9°,
 * 4th 5.5°). The brow's 11.75° slows 3rd by about 0.4 m/s² beyond what it
 * can push: arriving flat out at 3rd's top speed (14 km/h) it comes over at
 * about 6 km/h; arriving under about 12.5 km/h, or not flat out, it stops
 * on the brow unless the driver changes down to 2nd. The 8° cells below
 * hold 3rd at its top speed and slow 4th, so a tank rushed at the hill in
 * 4th changes down to 3rd partway up. Up in 3rd takes about 31 s, 3rd and
 * a change down near the top about 33 s, 2nd all the way about 46 s.
 */
export const LONG_HILL_GRADES: readonly number[] = [6, 11.75, 8, 8, 6.75, 3.25];
const LONG_HILL_CELL = CELL;

/** How high a slope of `grades` (one per cell, crest to foot, degrees) rises, m. */
function rise(grades: readonly number[]): number {
  return grades.reduce((sum, g) => sum + Math.tan((g * Math.PI) / 180) * LONG_HILL_CELL, 0);
}

/** A ridge's behindShape for a slope of `grades`: its height's share at each cell line from the crest down. */
function slopeShape(grades: readonly number[]): SlopeShape {
  const height = rise(grades);
  const points: [number, number][] = [[0, 1]];
  for (let i = 0; i < grades.length; i++) points.push([(i + 1) * LONG_HILL_CELL, 1 - rise(grades.slice(0, i + 1)) / height]);
  points[points.length - 1][1] = 0;
  return points;
}

export const HILL = {
  crest: -144,
  west: 96,
  east: 144,
  fade: 48,
  height: rise(LONG_HILL_GRADES),
  ahead: 64,
  behind: LONG_HILL_GRADES.length * LONG_HILL_CELL,
  blend: 32,
  behindShape: slopeShape(LONG_HILL_GRADES),
} as const;
export const STREAM = {
  at: -208,
  half: 16,
  depth: 0.9,
  from: -704,
  to: -160,
  fade: 32,
  bends: [
    [-704, 18],
    [-600, -14],
    [-500, 10],
    [-400, -12],
    [-320, 4],
    [-288, 0],
    [-272, 0],
    [-240, 0],
    [-224, 0],
    [-200, 6],
    [-160, -4],
  ],
} as const;
export const DITCH = { z: -112, half: 16, depth: 2.5, from: -288, to: -208, fade: 16 } as const;

/** How far the stream's middle line stands off z = STREAM.at at x (its bends), m (+ south). */
export function streamBend(x: number): number {
  return bendAt(STREAM.bends, x);
}

const COURSE_RELIEFS: readonly Relief[] = [
  { kind: 'ridge', ...HILL, round: true },
  {
    kind: 'groove',
    across: 'z',
    at: STREAM.at,
    half: STREAM.half,
    depth: STREAM.depth,
    from: STREAM.from,
    to: STREAM.to,
    fade: STREAM.fade,
    bends: STREAM.bends,
    round: true,
  },
  { kind: 'groove', across: 'z', at: DITCH.z, half: DITCH.half, depth: DITCH.depth, from: DITCH.from, to: DITCH.to, fade: DITCH.fade },
];

/**
 * The stream's banks are flattened outside the course's field too, so its
 * water lies in its bed along its whole length rather than pooling in the
 * rolling ground's hollows: a strip along it, flat `half` m either side of
 * its straight line (wide enough for its bends and bed) and rolling again
 * over `blend` m beyond.
 */
const STREAM_BANKS = {
  kind: 'lines',
  lines: [{ x: STREAM.from - STREAM.fade, z: STREAM.at, bearing: Math.PI / 2, length: STREAM.to - STREAM.from + 2 * STREAM.fade }],
  half: 40,
  blend: 32,
} as const;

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

/**
 * The woods lane (F5.18): the course's north side (driven west, along z =
 * -272) runs through a wood for about 150 m, cut straight along it
 * WOODS_LANE.clear m either side of its middle line, so the trees close in
 * on both sides and the slalom opens out beyond them.
 */
export const WOODS_LANE = { z: -272, x: -16, clear: 13 } as const;

/**
 * The map's own woods: the two halves of the woods the lane runs through,
 * natural shapes the tank stops against and no one sees through, and a
 * copse on the stream's bank west of the course.
 */
export const BIATHLON_WOODS: readonly MapWood[] = [
  naturalWood('the lane wood', WOODS_LANE.x, WOODS_LANE.z - 62, 84, 54, 0.05, wobble(31), [
    { x: WOODS_LANE.x, z: WOODS_LANE.z - WOODS_LANE.clear, out: [0, 1] },
  ]),
  naturalWood('the lane wood', WOODS_LANE.x - 6, WOODS_LANE.z + 58, 74, 48, -0.08, wobble(32), [
    { x: WOODS_LANE.x, z: WOODS_LANE.z + WOODS_LANE.clear, out: [0, -1] },
  ]),
  naturalWood('copse', -470, -300, 70, 48, 0.3, wobble(33)),
];
/** Their strips, the obstacles the tank stops against. */
const WOOD_STRIPS: readonly Obstacle[] = BIATHLON_WOODS.flatMap(woodStrips);

/** Obstacles keep this far clear of the course's field, m, beyond their own size. */
const COURSE_CLEAR = 4;
/** Nothing stands within this of a firing lane's middle line, m: the outer boards stand 6 m off it, so 8 m clear of them. */
const LANE_CLEAR = 14;
/** Random obstacles keep this far inside the woods, m. */
const WOODS_CLEAR = 30;
/** And this far off the stream's bed, m, beyond their own size. */
const STREAM_CLEAR = 6;

/** How far (x, z) is from the stream's bed, m (0 in it). */
function outsideStream(x: number, z: number): number {
  const along = Math.max(0, STREAM.from - x, x - STREAM.to);
  const off = Math.max(0, Math.abs(z - STREAM.at - streamBend(x)) - STREAM.half);
  return Math.hypot(along, off);
}

/** The places the commander's map names on the course (it has no map-reading course of its own: that is the training area's). */
const NAV_PLACES: readonly NavPlace[] = [
  { name: 'the south end of the bridge', x: -256, z: -88 },
  { name: 'the spot height on Long Hill', x: 120, z: -144 },
  { name: 'the biathlon firing boxes', x: -27, z: 0 },
  { name: 'the ford', x: -256, z: -208 },
];

/**
 * The biathlon ground's scenery (F6.6, docs/scenery.md): a northern
 * sports ground in autumn. Tawny grass, stubble, ploughland and heather
 * round the course, a few low hedges with birches in them, stands of gold
 * birch and dark spruce, and a farm and a chapel out east and west to know
 * the ground by. The course's field and the firing lanes stay grass and
 * keep clear, as the map keeps every obstacle off them.
 */
const BIATHLON_SCENERY: MapScenery = (() => {
  const inside = HALF - BIATHLON_EDGE.barrier - 20;
  const fields = patchwork(
    { west: -inside, east: inside, north: -inside, south: inside },
    150,
    0.35,
    [
      ['stubble', 4],
      ['pasture', 3],
      ['plough', 2],
      ['heath', 2],
      ['barley', 1],
    ],
    0.35,
    61,
    // Grass on the course's field and down the firing lanes, so the track and the boards read against it.
    (x, z) => outsideCourseField(x, z) < 40 || outsideFiringLanes(x, z) < 40,
    45,
  );
  return {
    palette: NORTHERN_AUTUMN,
    fields: fields.fields,
    hedges: fields.hedges.map((h) => ({ ...h, height: 1.8 })),
    // Low field hedges a tank pushes through (docs/hedge-gaps.md).
    plainHedges: true,
    trees: [
      stand('birch', 260, -120, 60, 12, 9, 61),
      stand('birch', -420, 140, 70, 14, 9, 62),
      stand('birch', 220, 300, 50, 9, 9, 63),
      stand('spruce', -470, -420, 60, 12, 9, 64),
      stand('spruce', 420, -430, 50, 10, 9, 65),
      stand('birch', -120, 380, 45, 7, 9, 66),
      stand('birch', 120, 520, 45, 6, 9, 67),
      stand('spruce', -330, 480, 50, 9, 9, 68),
    ],
    buildings: [
      { style: 'barn', x: 470, z: 90, yaw: 0.1 },
      { style: 'cottage', x: 445, z: 130, yaw: 1.65 },
      { style: 'barn', x: 498, z: 140, yaw: 1.6 },
      { style: 'church', x: -520, z: -40, yaw: 0.25 },
    ],
    clear: [],
  };
})();

export const BIATHLON: MapDef = {
  id: 'biathlon',
  name: 'Biathlon ground',
  size: BIATHLON_SIZE,
  repeats: false,
  edge: BIATHLON_EDGE,
  // Parked in the stadium, 10 m short of the start line, facing along it (east; src/sim/course.ts COURSE_START).
  start: { x: 37, z: 0, heading: -Math.PI / 2 },
  look: AUTUMN_DAY,
  ground: {
    cell: CELL,
    waves: WAVES,
    flats: [
      { kind: 'rect', ...COURSE_FIELD },
      { kind: 'lines', lines: FIRING_LANES, half: FIRING_LANES[0].half, blend: FIRING_LANES[0].blend },
      STREAM_BANKS,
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
    keep: (o) =>
      outsideCourseField(o.x, o.z) > o.r + COURSE_CLEAR &&
      firingLaneOffset(o.x, o.z) > o.r + LANE_CLEAR &&
      outsideWoods(BIATHLON_WOODS, o.x, o.z) > o.r + 4 &&
      outsideStream(o.x, o.z) > o.r + STREAM_CLEAR,
    fixed: [...BYPASS_WALLS, ...WOOD_STRIPS, ...EDGE_LINE],
  },
  // As the training area's, as thick: 160 an 800 m tile.
  scatter: { seed: 92, count: 640 },
  fixtures: ['course'],
  woods: BIATHLON_WOODS,
  targets: [],
  enemies: { guns: [], tanks: [], hill: [] },
  commander: {
    // The course and its firing lanes out to the boards.
    fieldMap: { west: -340, east: 220, north: -360, south: 620 },
    gridOrigin: { x: -400, z: 700 },
    navPlaces: NAV_PLACES,
  },
  scenery: BIATHLON_SCENERY,
  crewRoute: 'course',
};
