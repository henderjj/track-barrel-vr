/**
 * The hill ridge (F5.14, docs/hill-map.md): "Hold the hill" (F5.9,
 * docs/hold-the-hill.md) moved off the training area onto a map of its
 * own, with the room to be the ground the plan asked for
 * (docs/maps-plan.md, "Mission maps"): a long ridge for the crew to hold,
 * a valley in front of it for the attackers to cross, a fold and a dry
 * stream bed in the valley's western half that hide them (dead ground),
 * a lower ridge on the valley's far side that they come over, and a
 * reverse slope deep enough to back down out of sight and come up again
 * somewhere else along the crest. A finite square 1.6 km across, with the
 * biathlon ground's natural edge of rising ground and woods.
 *
 * Engine-free. It imports only the map's types, its sums and its look, so
 * the mode (src/sim/hill.ts) and every system can import its numbers from
 * here without a cycle.
 *
 * World space: metres, +X east, -Z north, y up. The crew faces north.
 */

import type { RouteLeg } from '../crew-bot.js';
import type { EnemyTankRoute } from '../enemy-tanks.js';
import type { NavPlace } from '../nav-course.js';
import { LATE_AFTERNOON } from './looks.js';
import { type MapScenery, NORMANDY, orchard, patchwork, stand, treeLine } from '../scenery.js';
import { bendAt, crestOf, outsideRidge, plateau } from './map-areas.js';
import { block, type MapDef, type MapEdge, type MapLine, type Obstacle, type Relief } from './map-def.js';

/** The map's side, m: the ridge, the valley and the far ridge with room round them, as the biathlon ground. */
export const HILL_MAP_SIZE = 1600;
const HALF = HILL_MAP_SIZE / 2;

/** Spacing of the height field's samples, m: the other maps'. */
const CELL = 16;

/** The rolling waves: the biathlon ground's, so the country round the fight rolls as gently as the rest of the game's. */
const WAVES = [
  [1.1, 6, 4],
  [0.6, 4, -10],
  [0.35, -12, 8],
] as const;

/**
 * The ridge the crew holds: its crest runs east and west at z = `crest`,
 * full height `height` m from x = `west` to `east` (510 m) and gone `fade`
 * m beyond each end (rounded off). Its forward slope falls to the valley (north, -z) over
 * `ahead` m; its reverse slope to the south over `behind` m, gentle and
 * deep, so a tank backed down from the crest is out of the enemy's sight
 * and can drive along behind it to come up somewhere else. The rolling
 * waves are smoothed away over it and `blend` m round it, so the crest is
 * one clean line and the hull-down band (HILL.hullDown in src/sim/hill.ts)
 * lies behind it all along it (28 to 36 m everywhere, wider in places as it
 * winds). 8 m high in the middle, as
 * a Normandy ridge of the sort a troop of Shermans held; its steepest slope
 * is the forward one's, about 7°.
 *
 * It isn't straight (John, 2026-11-29: "a more natural looking crest"): the
 * crest winds (`bends`, m south of `crest`), pushing a low spur forward
 * east of the middle and curling back at both ends, so the ridge is a
 * shallow crescent; and its height rises and falls along it (`swell`): a
 * knoll east of the middle, a saddle west of it, and lower, longer ends.
 * Read the crest's line with crestAt. Numbers that fold the ground are
 * multiples of CELL.
 */
export const RIDGE = {
  crest: 80,
  west: -256,
  east: 256,
  fade: 96,
  height: 8,
  ahead: 96,
  behind: 128,
  blend: 48,
  round: true,
  bends: [
    [-352, 72],
    [-256, 30],
    [-176, 12],
    [-96, 16],
    [0, -10],
    [80, -4],
    [160, 10],
    [240, 34],
    [352, 76],
  ],
  swell: [
    [-352, 0.7],
    [-256, 0.95],
    [-176, 0.93],
    [-64, 0.99],
    [16, 1],
    [112, 0.96],
    [192, 0.97],
    [272, 0.88],
    [352, 0.7],
  ],
} as const;
const RIDGE_RELIEF = { kind: 'ridge', ...RIDGE } as const;

/** The crew's ridge's crest's z at x: where it winds to. */
export function crestAt(x: number): number {
  return crestOf(RIDGE_RELIEF, x);
}

/**
 * The valley's far side: a lower, longer ridge 400 m north of the crew's,
 * that the attackers come over. Its slope down to the valley (south,
 * towards the crew) is `behind` m long, its back `ahead` m. From the
 * hull-down band its crest is 420 m away or more: beyond the 400 m an
 * enemy tank spots at, so an attacker coming over it hasn't seen the crew
 * yet. It winds and swells as the crew's ridge does, more gently.
 */
export const FAR_RIDGE = {
  crest: -320,
  west: -480,
  east: 480,
  fade: 112,
  height: 6,
  ahead: 64,
  behind: 144,
  // The waves roll on over it: no smoothing, so its slopes are as uneven as the country round it.
  blend: 0,
  round: true,
  bends: [
    [-592, 40],
    [-448, -14],
    [-288, 18],
    [-128, -4],
    [32, -26],
    [208, 8],
    [400, -34],
    [592, 10],
  ],
  swell: [
    [-592, 0.8],
    [-320, 1.1],
    [-96, 0.92],
    [96, 1],
    [320, 1.15],
    [592, 0.8],
  ],
} as const;
const FAR_RELIEF = { kind: 'ridge', ...FAR_RIDGE } as const;

/** The far ridge's crest's z at x. */
export function farCrestAt(x: number): number {
  return crestOf(FAR_RELIEF, x);
}

/**
 * The fold: a low rise winding across the valley's western half, `height`
 * m high (times its swell) on its line, z = `at` wound by its bends, gone
 * `half` m either side (a raised cosine), from x = `from` to `to` and
 * rounded off over `fade` m beyond. The ground just north of it, where the
 * dry stream bed (GULLY) runs, is dead ground: from the hull-down band most
 * of it is out of sight (where the fold dips, a sight line gets through
 * here and there), and an attacker that comes that way shows only when it
 * tops the fold, about 150 m from the crest. East of it the valley is open.
 */
export const FOLD = {
  at: -80,
  half: 48,
  height: 4.5,
  from: -400,
  to: 64,
  fade: 64,
  round: true,
  // It winds across the valley, its east end curling towards the crest, and rises and falls along it.
  bends: [
    [-464, -64],
    [-352, -20],
    [-224, 18],
    [-112, -10],
    [0, 8],
    [64, 34],
    [128, 64],
  ],
  swell: [
    [-480, 0.85],
    [-400, 1.2],
    [-288, 1.1],
    [-192, 1.06],
    [-64, 1],
    [64, 0.75],
  ],
} as const;

/** A dry stream bed along the fold's north foot, `depth` m deep at z = `at`, `half` m wide each side, from x = `from` to `to` and gone `fade` beyond; it winds with the fold, a little more. */
export const GULLY = {
  at: -144,
  half: 16,
  depth: 1.5,
  from: -416,
  to: 48,
  fade: 48,
  round: true,
  bends: [
    [-480, -76],
    [-368, -30],
    [-240, 12],
    [-128, -18],
    [-16, 2],
    [48, 28],
    [112, 54],
  ],
  swell: [
    [-480, 0.6],
    [-320, 1.1],
    [-160, 0.9],
    [0, 1],
  ],
} as const;

/** The fold's line's z at x. */
export function foldAt(x: number): number {
  return FOLD.at + bendAt(FOLD.bends, x);
}

/** The stream bed's line's z at x. */
export function gullyAt(x: number): number {
  return GULLY.at + bendAt(GULLY.bends, x);
}

/**
 * The valley's floor, between the foot of the crew's forward slope and the
 * foot of the far ridge, where the rolling waves are smoothed flat (`blend`
 * m to rolling fully), so the fold hides the same ground all along it and
 * the waves neither fill its dead ground nor open it up, and the ground in
 * front of the crest is as open as it looks. It follows the two ridges'
 * winding feet (`lines` down its middle, `westHalf` or `eastHalf` m either side, from `west`
 * to `east`), so its edges wind too instead of running straight.
 */
export const VALLEY = {
  west: -640,
  east: 640,
  /** West of this the floor is wider, round the fold and the stream bed; east of it narrower, between the ridges' feet. */
  split: 32,
  step: 64,
  westHalf: 88,
  eastHalf: 60,
  blend: 40,
  // Its middle's z: along the fold and the stream bed in the west, between the two ridges' feet in the east.
  bends: [
    [-640, -150],
    [-480, -160],
    [-352, -138],
    [-224, -96],
    [-96, -120],
    [32, -96],
    [160, -84],
    [320, -124],
    [480, -140],
    [640, -110],
  ],
} as const;

/** The valley's middle's z at x. */
export function valleyAt(x: number): number {
  return bendAt(VALLEY.bends, x);
}

/** The valley's middle from `from` to `to`, as a flat's lines: a short line from each step along it to the next. */
function valleyLines(from: number, to: number): MapLine[] {
  const out: MapLine[] = [];
  for (let x = from; x < to; x += VALLEY.step) {
    const x2 = Math.min(to, x + VALLEY.step);
    const dx = x2 - x;
    const dz = valleyAt(x2) - valleyAt(x);
    out.push({ x, z: valleyAt(x), bearing: Math.atan2(dx, -dz), length: Math.hypot(dx, dz) });
  }
  return out;
}

const VALLEY_RELIEFS = [
  {
    kind: 'bump',
    across: 'z',
    at: FOLD.at,
    half: FOLD.half,
    height: FOLD.height,
    from: FOLD.from,
    to: FOLD.to,
    fade: FOLD.fade,
    bends: FOLD.bends,
    swell: FOLD.swell,
    round: true,
  },
  {
    kind: 'groove',
    across: 'z',
    at: GULLY.at,
    half: GULLY.half,
    depth: GULLY.depth,
    from: GULLY.from,
    to: GULLY.to,
    fade: GULLY.fade,
    bends: GULLY.bends,
    swell: GULLY.swell,
    round: true,
  },
] as const;

/** How far (x, z) is outside the crew's ridge's footprint (its slopes and fading ends), m (0 on it). */
export function outsideRidgeFootprint(x: number, z: number): number {
  return outsideRidge(RIDGE_RELIEF, x, z, null);
}

/** How much of the fold's full height stands at (x, z), 0 to 1 (its swell aside). */
export function foldShare(x: number, z: number): number {
  const d = Math.abs(z - foldAt(x));
  if (d >= FOLD.half) return 0;
  return 0.5 * (1 + Math.cos((Math.PI * d) / FOLD.half)) * plateau(x, FOLD.from, FOLD.to, FOLD.fade);
}

/** The map's natural edge: the biathlon ground's (src/sim/maps/biathlon.ts). */
export const HILL_MAP_EDGE: MapEdge = { barrier: 72, woods: 60, beyond: 900 };

/** The ground's rise to the edge and the hills beyond it. */
const RIM: Relief = { kind: 'rim', half: HALF, inset: 64, height: 9, hills: 16, hillsOver: 400 };

/** The line the tank can't drive past, 72 m inside the edge, all round, as the biathlon ground's. */
const EDGE_LINE: readonly Obstacle[] = (() => {
  const out: Obstacle[] = [];
  const at = HALF - HILL_MAP_EDGE.barrier + 3;
  for (let s = -at + 20; s < at + 20; s += 40) {
    out.push(block('edge', s, -at, 20, 3, 0, 12), block('edge', s, at, 20, 3, 0, 12));
    out.push(block('edge', -at, s, 20, 3, Math.PI / 2, 12), block('edge', at, s, 20, 3, Math.PI / 2, 12));
  }
  return out;
})();

/**
 * The attackers (F5.9's four, on their new ground), one way each, from
 * far back behind the far ridge (or beyond its ends), out of sight of the
 * crest and far enough off that a crew driving up from the start gets to
 * the hill first (John, 2026-11-29), to the foot of the crew's forward
 * slope, where they have taken the hill:
 *
 * - Tank C comes over the far ridge west of the middle, down into the dead
 *   ground behind the fold, along the dry stream bed, and over the fold
 *   about 150 m from the crest.
 * - Tank D comes straight down the open eastern half of the valley.
 * - Tank E (the second wave) comes along the valley from the east and
 *   turns in at the ridge's eastern end.
 * - Tank F comes from the west along the dead ground and turns in at the
 *   ridge's western end.
 *
 * Each starts 750 m or more from the middle of the hull-down band, and keeps
 * clear of every rock, wall and house (test/hill.test.ts); meetZ and meetD
 * aren't used (they have no Meet button).
 */
/** Where each attacker's route ends, m in front of the crest: just beyond the forward slope's foot. */
const FOOT = RIDGE.ahead + 14;

export const HILL_ATTACKERS: readonly EnemyTankRoute[] = [
  {
    name: 'Tank C',
    points: [
      [-60, -680],
      [-90, -440],
      [-110, -230],
      [-200, -150],
      [-140, -140],
      [-60, -84],
      [-40, crestAt(-40) - FOOT],
    ],
    meetZ: 0,
    meetD: 0,
    oneWay: true,
  },
  {
    name: 'Tank D',
    points: [
      [110, -680],
      [130, -440],
      [130, -220],
      [110, -110],
      [60, crestAt(60) - FOOT],
    ],
    meetZ: 0,
    meetD: 0,
    oneWay: true,
  },
  {
    name: 'Tank E',
    points: [
      [640, -640],
      [610, -400],
      [540, -190],
      [380, -110],
      [240, -60],
      [170, crestAt(170) - FOOT],
    ],
    meetZ: 0,
    meetD: 0,
    oneWay: true,
  },
  {
    name: 'Tank F',
    points: [
      [-640, -640],
      [-610, -400],
      [-500, -200],
      [-360, -164],
      [-250, -112],
      [-160, crestAt(-160) - FOOT],
    ],
    meetZ: 0,
    meetD: 0,
    oneWay: true,
  },
];

/** Obstacles keep this far clear of the crew's ridge's footprint, m, beyond their own size: nothing on it blocks the gun or the crew's drive along behind the crest. */
const RIDGE_CLEAR = 4;
/** Obstacles keep this far clear of an attacker's route, m, beyond their own size. */
const ROUTE_CLEAR = 12;
/** Random obstacles keep this far inside the woods, m. */
const WOODS_CLEAR = 30;

/** How far (x, z) is from the nearest attacker's route, m. */
export function attackerRouteOffset(x: number, z: number): number {
  let best = Infinity;
  for (const r of HILL_ATTACKERS) {
    for (let k = 1; k < r.points.length; k++) {
      const [ax, az] = r.points[k - 1];
      const [bx, bz] = r.points[k];
      const lx = bx - ax;
      const lz = bz - az;
      const t = Math.max(0, Math.min(1, ((x - ax) * lx + (z - az) * lz) / (lx * lx + lz * lz)));
      best = Math.min(best, Math.hypot(x - ax - lx * t, z - az - lz * t));
    }
  }
  return best;
}

/**
 * A farm on the reverse slope's foot and a barn by the valley's open east
 * side, for the crew and the commander's map to know the ground by.
 * Placed by hand, clear of the ridge and the routes.
 */
const FARM: readonly Obstacle[] = [
  block('house', -170, 300, 5, 4, 0.15, 3.4),
  block('house', -152, 318, 3, 2.5, 0.15, 2.8),
  block('wall', -170, 330, 22, 0.35, 0.15, 1.3),
  block('house', 330, -60, 4, 7, 0.4, 3.6),
];

/** The places a map-reading course could pick, and the commander's map names. */
const NAV_PLACES: readonly NavPlace[] = [
  { name: 'the middle of the crest', x: 0, z: crestAt(0) },
  { name: 'the farm behind the ridge', x: -170, z: 280 },
  { name: 'the barn in the valley', x: 330, z: -85 },
  { name: 'the top of the fold', x: -160, z: foldAt(-160) },
  { name: 'the far ridge', x: 0, z: farCrestAt(0) },
];

/**
 * The practice crewmate's route when it drives on its own: from the start
 * up behind the crest, a halt hull down in the middle, back down the
 * reverse slope and along it, up to a second halt hull down further east,
 * and back. It keeps to the open ground behind the ridge.
 */
const CREW_ROUTE: readonly RouteLeg[] = [
  { x: 0, z: 300, kmh: 18, halt: 3 },
  { x: 0, z: crestAt(0) + 32, kmh: 8, halt: 25 },
  { x: 0, z: crestAt(0) + 90, kmh: 8, halt: 2 },
  { x: 140, z: crestAt(140) + 90, kmh: 14, halt: 2 },
  { x: 140, z: crestAt(140) + 32, kmh: 8, halt: 25 },
  { x: 140, z: crestAt(140) + 90, kmh: 8, halt: 2 },
  { x: 0, z: 300, kmh: 18, halt: 5 },
];

/**
 * The hill ridge's scenery (F6.6, docs/scenery.md): Normandy on a late
 * summer afternoon. Small hedged fields (the bocage) on the crew's side of
 * its ridge and beyond the far ridge; in the valley they fight over,
 * open fields of wheat, barley and hay with no hedges, so the crest
 * still sees the whole valley as it was tested, only lone oaks and the
 * barn's orchard in it (their trunks hide nothing). An orchard by the farm,
 * and a village with its church on the far ridge's back slope, its spire
 * over the crest a landmark from the crew's ridge.
 */
const HILL_SCENERY: MapScenery = (() => {
  const inside = HALF - HILL_MAP_EDGE.barrier - 20;
  /** The valley between the ridges: open fields, no hedges. */
  const inValley = (x: number, z: number) => z < crestAt(x) + 40 && z > farCrestAt(x) - 110;
  const fields = patchwork(
    { west: -inside, east: inside, north: -inside, south: inside },
    130,
    0.28,
    [
      ['pasture', 4],
      ['wheat', 3],
      ['hay', 2],
      ['barley', 2],
      ['plough', 1],
    ],
    0.8,
    41,
    () => false,
    34,
  );
  // No hedges in the valley, nor on the crew's ridge's slopes.
  const hedges = fields.hedges.filter((h) => h.points.every(([x, z]) => !inValley(x, z) && outsideRidgeFootprint(x, z) > 30));
  return {
    palette: NORMANDY,
    fields: fields.fields,
    hedges,
    trees: [
      orchard('apple', -232, 318, 6, 5, 8, 0.15, 5),
      orchard('apple', 352, -26, 5, 4, 8, 0.4, 6),
      stand('oak', -360, -40, 120, 4, 40, 7),
      stand('oak', 380, -150, 110, 3, 40, 8),
      stand('oak', 0, -170, 140, 3, 50, 9),
      treeLine('poplar', [-120, 250], [-120, 420], 12, 10),
      stand('willow', -330, -120, 30, 3, 10, 11),
    ],
    buildings: [
      { style: 'church', x: 250, z: -470, yaw: Math.PI / 2 },
      { style: 'cottage', x: 222, z: -492, yaw: 0.1 },
      { style: 'cottage', x: 284, z: -500, yaw: -0.2 },
      { style: 'cottage', x: 210, z: -446, yaw: 1.6 },
      { style: 'barn', x: 300, z: -440, yaw: 0.3 },
      { style: 'barn', x: -196, z: 352, yaw: 1.7 },
    ],
    // The march to the position (src/sim/report-points.ts ROUTES.hill): SP, RP1, RP2, then the reverse slope (HILL.startX, HILL.reverseZ in src/sim/hill.ts).
    clear: [
      {
        kind: 'line',
        points: [
          [0, 560],
          [30, 400],
          [40, 290],
          [0, crestAt(0) + 100],
        ],
        half: 15,
        trees: 8,
      },
    ],
  };
})();

export const HILL_MAP: MapDef = {
  id: 'hill',
  name: 'Hill ridge',
  size: HILL_MAP_SIZE,
  repeats: false,
  edge: HILL_MAP_EDGE,
  // The approach march's start point, SP (src/sim/report-points.ts), 480 m behind the crest, facing it.
  start: { x: 0, z: 560, heading: 0 },
  look: LATE_AFTERNOON,
  ground: {
    cell: CELL,
    waves: WAVES,
    // The dead ground's floor, and level fields round SP and where Hold the hill starts, as the training area has round its start.
    flats: [
      { kind: 'lines', lines: valleyLines(VALLEY.west, VALLEY.split), half: VALLEY.westHalf, blend: VALLEY.blend },
      { kind: 'lines', lines: valleyLines(VALLEY.split, VALLEY.east), half: VALLEY.eastHalf, blend: VALLEY.blend },
      { kind: 'circle', x: 0, z: 560, radius: 40, blend: 35 },
      { kind: 'circle', x: 0, z: 460, radius: 30, blend: 35 },
    ],
    reliefs: [RIDGE_RELIEF, FAR_RELIEF, ...VALLEY_RELIEFS, RIM],
  },
  obstacles: {
    seed: 3117,
    rocks: 80,
    walls: 14,
    houses: 4,
    spacing: 8,
    first: FARM,
    // Random ones keep inside the woods.
    placeable: (o) => Math.max(Math.abs(o.x), Math.abs(o.z)) + o.r < HALF - HILL_MAP_EDGE.barrier - WOODS_CLEAR,
    // Those on the crew's ridge or an attacker's way are taken out afterwards.
    keep: (o) => outsideRidgeFootprint(o.x, o.z) > o.r + RIDGE_CLEAR && attackerRouteOffset(o.x, o.z) > o.r + ROUTE_CLEAR,
    fixed: EDGE_LINE,
  },
  scatter: { seed: 93, count: 640 },
  fixtures: [],
  targets: [],
  enemies: { guns: [], tanks: [], hill: HILL_ATTACKERS },
  commander: {
    // The ridge, the valley and the far ridge, and the ground behind back to SP.
    fieldMap: { west: -660, east: 660, north: -720, south: 600 },
    gridOrigin: { x: -700, z: 700 },
    navPlaces: NAV_PLACES,
  },
  scenery: HILL_SCENERY,
  crewRoute: CREW_ROUTE,
};
