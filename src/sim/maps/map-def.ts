/**
 * What a map is (F5.12, docs/map-framework.md, from docs/maps-plan.md):
 * everything that is true only on one map, as one engine-free TypeScript
 * value. The ground's shape, the obstacles standing on it, what is drawn on
 * it, its targets, where its enemies stand and drive, the commander's map
 * of it and the crewmate's route over it.
 *
 * A map is code, not a file: the sim, the tests, both pages and the editor
 * read the same numbers with nothing to load, and the type checker checks
 * each map. src/sim/terrain.ts builds the ground from the active map
 * (src/sim/maps/active-map.ts); the modes keep their logic where it is and
 * read their "where" from the map.
 *
 * This module holds only types and the obstacle constructors, and imports
 * nothing at run time, so a map module, the ground builder and every mode
 * can import it without a cycle.
 *
 * World space: metres, +X east, -Z north, y up; heights relative to the
 * ground at the start, which is GROUND_Y below the hull floor
 * (src/sim/cabin.ts).
 */

import type { RouteLeg } from '../crew-bot.js';
import type { EnemyGunSpot } from '../enemy-guns.js';
import type { EnemyTankRoute } from '../enemy-tanks.js';
import type { NavPlace } from '../nav-course.js';
import type { RangeTarget } from '../range.js';
import type { MapScenery } from '../scenery.js';
import type { SunLook } from '../sun.js';

/**
 * What an obstacle is: a rock, a wall or a house, drawn as one; or the edge
 * of a finite map (F5.13), a stretch of the line along its woods that the
 * tank can't drive past, drawn as the woods and not by itself (and used for
 * any other line drawn by something else: a river's bank, a bridge's
 * parapet); or a wood (F5.16), a stand of trees the tank stops against at
 * its first trunks and no one sees through, drawn as its trees; or a
 * post-and-rail fence, which stops a tank like a wall but hides nothing and
 * covers nothing (a field's fence with open gates, steering tanks to its
 * gates and the road without giving cover); or a map's scenery (F6.6,
 * src/sim/scenery.ts): a hedge, which stops a tank and hides what is
 * behind it up to its height like a wall, or a tree's trunk, which stops a
 * tank but hides nothing (sight lines pass under its crown).
 */
export type ObstacleKind = 'rock' | 'wall' | 'house' | 'edge' | 'wood' | 'fence' | 'hedge' | 'tree';

/**
 * Something the tank can't drive through. A rock collides as a circle of
 * radius `r`; a wall, house or fence as a box of half sizes `hx`, `hz` turned by
 * `yaw` (rad, positive turns left as Three.js turns about +Y), with `r` the
 * circle round it. `height` is how tall it is drawn, m. On a repeating map
 * x and z are tile-local.
 */
export interface Obstacle {
  kind: ObstacleKind;
  x: number;
  z: number;
  r: number;
  hx: number;
  hz: number;
  yaw: number;
  height: number;
  /**
   * A plain field hedge's piece (docs/hedge-gaps.md): a tank pushes
   * through it slowly, in a low gear at walking pace, and leaves a gap; it
   * stops a faster one like a wall. Left out, it stops every tank (a
   * Normandy bocage bank, or anything that isn't a hedge).
   */
  soft?: boolean;
  /**
   * A tree standing in a plain hedge (docs/hedge-gaps.md): pushing through
   * beside it, a tank scrapes past its trunk; only one across the middle
   * of the hull's way stops it (TRUNK_GLANCE in src/sim/tank-drive.ts).
   */
  hedgerow?: boolean;
  /**
   * What a map's own 'house' is drawn as, when not a dwelling: a barn, a
   * church or a mill tower (src/scene-assets/scenery.scene-asset.ts
   * houseParts). Only its look: it stops and hides a tank as any house.
   */
  building?: HouseLook;
}

/** The looks a map's house can be given besides a dwelling's (Obstacle.building). */
export type HouseLook = 'barn' | 'church' | 'mill';

export function rock(x: number, z: number, r: number): Obstacle {
  return { kind: 'rock', x, z, r, hx: r, hz: r, yaw: 0, height: r * 1.3 };
}

export function block(
  kind: Exclude<ObstacleKind, 'rock'>,
  x: number,
  z: number,
  hx: number,
  hz: number,
  yaw: number,
  height: number,
): Obstacle {
  return { kind, x, z, r: Math.hypot(hx, hz), hx, hz, yaw, height };
}

/**
 * A finite map's edge line (F5.13; as the biathlon ground's, made a helper
 * in F5.15): invisible 'edge' obstacles 40 m long and 6 m deep all round,
 * their inner faces `barrier` m inside the border of a map of side `size`,
 * drawn as the woods' first trees rather than by themselves.
 */
export function edgeLine(size: number, barrier: number): Obstacle[] {
  const out: Obstacle[] = [];
  const at = size / 2 - barrier + 3;
  for (let s = -at + 20; s < at + 20; s += 40) {
    out.push(block('edge', s, -at, 20, 3, 0, 12), block('edge', s, at, 20, 3, 0, 12));
    out.push(block('edge', -at, s, 20, 3, Math.PI / 2, 12), block('edge', at, s, 20, 3, Math.PI / 2, 12));
  }
  return out;
}

/**
 * A rolling wave of the ground: its amplitude, m, how many waves fit
 * across the map in x and in z, and where it starts, rad (0 if left out:
 * a sine through the middle). A wave started at π/2 is a cosine, the same
 * turned half round the middle, as a map made fair to two teams needs
 * (F5.21, Two Farms).
 */
export type Wave = readonly [amplitude: number, kx: number, kz: number, phase?: number];

/** A straight line out from (x, z), `bearing` rad clockwise from north (-z), `length` m long. */
export interface MapLine {
  x: number;
  z: number;
  bearing: number;
  length: number;
}

/**
 * Where the rolling waves are smoothed flat: each flat inside and rolling
 * fully `blend` m outside (a smoothstep). The ground's roughness is the
 * product of every flat area's, so overlapping ones just join.
 *
 * - circle: within `radius` of (x, z);
 * - strip: within `half` of the line x = `at` (axis 'x') or z = `at` (axis 'z'), its whole length;
 * - rect: the rectangle west..east, north..south;
 * - lines: within `half` of any of the lines (between its start and its end).
 */
export type FlatArea =
  | { kind: 'circle'; x: number; z: number; radius: number; blend: number }
  | { kind: 'strip'; axis: 'x' | 'z'; at: number; half: number; blend: number }
  | { kind: 'rect'; west: number; east: number; north: number; south: number; blend: number }
  | { kind: 'lines'; lines: readonly MapLine[]; half: number; blend: number };

/**
 * Ground shaped on top of the waves, added to the height field at its
 * corners, so the drawn ground and the drive share it exactly.
 *
 * - bump: a raised cosine across the line x = `at` (across 'x') or z = `at`,
 *   `height` m on the line, gone `half` m either side; full height between
 *   `from` and `to` along the line and gone `fade` m beyond each.
 * - groove: the same, but a straight-sided V `depth` m deep (a ditch, a stream's bed).
 * - channel: a straight-sided V `depth` m deep and `half` m either side of
 *   a line of stretches (a winding river's bed, F5.16), as the 'lines' flat
 *   area measures them. With a `swell` (F5.21) its depth varies along it,
 *   `along` measured from the first stretch's start along the stretches in
 *   order: a river shoals where it is forded.
 * - ridge: a ridge along z = `crest`, full height `height` m from x = `west`
 *   to `east` and gone `fade` m beyond each; its slope falls to the north
 *   over `ahead` m and to the south over `behind` m (smoothsteps, or the
 *   south slope to its own `behindShape`). The waves
 *   are smoothed away over it and `blend` m round it, so its crest is one
 *   clean line.
 *
 * - rim: a finite map's natural edge (F5.13): the ground rising `height` m
 *   over the last `inset` m inside the square of side 2 × `half` (a
 *   smoothstep, the rolling waves dying away as it rises), and beyond the
 *   edge low hills up to `hills` m higher, growing over `hillsOver` m, in
 *   the fog. With a `wiggle` (F5.15) the rise comes in as far as the
 *   woods' winding line does.
 *
 * A ridge, a bump or a groove may wind and swell along its length (`bends`
 * and `swell`, below), and with `round` its ends are rounded off (its
 * cross-section dying away over `fade` m beyond each end, like half an
 * ellipse seen from above) instead of fading straight down along the
 * whole width at once: the hill ridge's do (F5.14).
 *
 * Numbers where the ground folds should be multiples of the map's cell, so
 * the folds lie on the grid's lines.
 */
export type Relief =
  | { kind: 'rim'; half: number; inset: number; height: number; hills: number; hillsOver: number; wiggle?: EdgeWiggle }
  | {
      kind: 'bump';
      across: 'x' | 'z';
      at: number;
      half: number;
      height: number;
      from: number;
      to: number;
      fade: number;
      bends?: Bends;
      swell?: Bends;
      round?: boolean;
    }
  | {
      kind: 'groove';
      across: 'x' | 'z';
      at: number;
      half: number;
      depth: number;
      from: number;
      to: number;
      fade: number;
      bends?: Bends;
      swell?: Bends;
      round?: boolean;
    }
  | { kind: 'channel'; lines: readonly MapLine[]; half: number; depth: number; swell?: Bends }
  | {
      kind: 'ridge';
      crest: number;
      west: number;
      east: number;
      fade: number;
      height: number;
      ahead: number;
      behind: number;
      blend: number;
      bends?: Bends;
      swell?: Bends;
      round?: boolean;
      behindShape?: SlopeShape;
    };

/**
 * A ridge's south slope drawn to a shape of its own instead of a smoothstep
 * (the biathlon's Long Hill, so a stretch near its top is steeper than the
 * rest): points [m down from the crest, share of the ridge's height], from
 * [0, 1] at the crest to [`behind`, 0] at its foot, joined by straight lines.
 * Put the points on the map's cell lines so each cell has one even slope.
 */
export type SlopeShape = readonly (readonly [number, number])[];

/**
 * A smooth curve along a relief's line (F5.14), as points [along, value]
 * in order of `along` (x for a ridge, the line's own direction for a bump
 * or a groove), joined by a spline and level beyond its ends
 * (bendAt in map-areas.ts). As a relief's `bends`, the value is how far
 * its line stands off `crest` or `at` there, m (+ south or east), so a
 * crest or a fold winds instead of running straight; as its `swell`, a
 * share of its height or depth there, so a crest has knolls and saddles
 * and a fold dies away unevenly. A relief without them is straight and
 * even, as every relief was before.
 */
export type Bends = readonly (readonly [number, number])[];

export interface MapGround {
  /** Spacing of the height field's samples, m. The drawn ground and groundHeight share it. */
  cell: number;
  waves: readonly Wave[];
  flats: readonly FlatArea[];
  reliefs: readonly Relief[];
}

/**
 * The obstacles: `first` placed by hand, then `rocks`, `walls` and `houses`
 * random ones from `seed`, each landing only where `placeable` says and at
 * least `spacing` m clear of every one placed before it, then any that
 * `keep` rejects taken out, then `fixed` added. Taking out afterwards
 * rather than keeping out while placing leaves every other random obstacle
 * where it stood when a new mode's ground was added.
 */
export interface MapObstacles {
  seed: number;
  rocks: number;
  walls: number;
  houses: number;
  spacing: number;
  first: readonly Obstacle[];
  placeable: (o: Obstacle) => boolean;
  keep: (o: Obstacle) => boolean;
  fixed: readonly Obstacle[];
}

/**
 * A dirt road of a map's own (F5.15, docs/ambush-map.md): a straight
 * stretch from `from` to `to` (world x, z), `half` m either side of its
 * middle. Each end is drawn `half` m on, so stretches meeting at a corner
 * join without a notch. The map lays it on flat ground of its own (a
 * 'lines' flat area, src/sim/map-roads.ts roadFlat); drawn as a ribbon on
 * the ground, dirt underfoot, swept of scatter and drawn on the field map.
 */
export interface MapRoad {
  from: readonly [number, number];
  to: readonly [number, number];
  half: number;
}

/**
 * A bridge of a map's own (F5.16, docs/escort-map.md): a stone deck the
 * tracks ride on over whatever the ground does beneath it (a river's bed),
 * `half` m either side of its middle line and `length` m long, at height
 * `y` (m, the ground at the start 0), running north and south through
 * (x, z) when `alongZ`, else east and west. src/sim/map-bridges.ts gives its
 * deck's height (src/sim/course.ts driveHeight rides on it) and the
 * parapets that keep a tank on it; map-bridge.scene-asset.ts draws it.
 */
export interface MapBridge {
  x: number;
  z: number;
  alongZ: boolean;
  half: number;
  length: number;
  y: number;
}

/**
 * Still water of a map's own (F5.16): a river's or a pond's surface, the
 * rectangle west..east, north..south at height `y` m, drawn as a flat sheet
 * in the ground's hollow (a 'groove' or 'channel' relief) and shown on
 * the field map. A winding river is a row of them along its bed.
 */
export interface MapWater {
  west: number;
  east: number;
  north: number;
  south: number;
  y: number;
}

/**
 * A wood of a map's own (F5.16): its outline, a ring of points round a
 * middle every one of them can see (each ray from the middle crosses the
 * outline once). The tank stops at it and no one sees through it: its
 * obstacles are 'wood' strips across it (src/sim/map-woods.ts), and it is
 * drawn as a row of trees inside its outline with a canopy over the rest.
 */
export interface MapWood {
  name?: string;
  /** Its middle. */
  x: number;
  z: number;
  /** The outline, in order round it. */
  outline: readonly (readonly [number, number])[];
}

/** What is drawn on a map's ground beside its obstacles: the test range (roads, targets, markers) and the biathlon course. */
export type MapFixture = 'range' | 'course';

/** Where a map's enemies stand and drive (src/sim/enemy-guns.ts runs them). */
export interface MapEnemies {
  /** Anti-tank guns dug in (F3.2). */
  guns: readonly EnemyGunSpot[];
  /** Tanks patrolling there and back (F3.3). */
  tanks: readonly EnemyTankRoute[];
  /** The ambush's column's road, one way (F5.10), on a map with the ambush. */
  column?: EnemyTankRoute;
  /** The hold hill's attackers, one way each (F5.9). */
  hill: readonly EnemyTankRoute[];
}

/** An area of the map, world m. */
export interface MapRect {
  west: number;
  east: number;
  north: number;
  south: number;
}

/** The commander's map of it (F2.10 to F2.12). */
export interface MapCommander {
  /** The ground the field map shows. */
  fieldMap: MapRect;
  /** The grid's false origin: the world point whose easting and northing are 0. */
  gridOrigin: { x: number; z: number };
  /** The places a map-reading course's checkpoints are picked from (F2.12). */
  navPlaces: readonly NavPlace[];
}

/** Where the tank starts on a map, and where Back to start and a switch to the map park it: world m, and its heading, rad (0 faces north, -z; positive turns left). */
export interface MapStart {
  x: number;
  z: number;
  heading: number;
}

/** A colour as the sky's gradients take it: red, green, blue, alpha, 0 to 1. */
export type Rgba = readonly [number, number, number, number];

/** How a map looks (docs/map-switching.md): its sky dome, the light from the sky, and its fog. */
export interface MapLook {
  /** The sky drawn round the world (the level's DomeGradient). */
  dome: { sky: Rgba; equator: Rgba; ground: Rgba };
  /** The light the sky casts (the level's IBLGradient). */
  light: { sky: Rgba; equator: Rgba; ground: Rgba };
  /** The fog: its colour (0xrrggbb), where it starts and where it hides everything, m. */
  fog: { color: number; near: number; far: number };
  /** The sun (docs/sun.md): one directional light, and the sky's light turned down beside it. */
  sun: SunLook;
}

/**
 * A finite map's natural edge (docs/maps-plan.md, "Edges"; F5.13): the
 * tank stops `barrier` m inside the edge against the first trees of a belt
 * of woods (an 'edge' obstacle all round), the woods `woods` m deep behind
 * it, on ground that rises to the edge (the map's 'rim' relief) and rolls
 * on beyond it as low hills to `beyond` m out, under the fog.
 */
export interface MapEdge {
  barrier: number;
  woods: number;
  beyond: number;
  /** A winding edge (F5.15): the woods' line comes in from `barrier` by 0 to twice this, varying along each side; straight if left out. */
  wiggle?: EdgeWiggle;
}

/**
 * How a finite map's woods' edge winds (F5.15, John's ask: a curvier, more
 * natural line): along each side it stands in from its straight line by 0
 * to 2 × `amplitude` m, four waves of about 530, 270, 130 and 60 m added,
 * their phases from `seed` and the side, and towards each corner it curves
 * in on a circle of radius `corner` m, so the woods round the corners off
 * and never stand out past the straight lines (src/sim/maps/map-areas.ts
 * edgeInset). The map's rim relief takes the same wiggle, so the ground
 * rises behind the trees all the way along.
 */
export interface EdgeWiggle {
  amplitude: number;
  seed: number;
  corner: number;
  /**
   * Whether opposite sides wind alike (F5.21): the north side's waves the
   * south side's turned half round, the east's the west's, so the whole
   * edge is the same turned half round the middle (a map fair to two
   * teams). Each side winds its own way if left out.
   */
  halfTurn?: boolean;
}

/**
 * A place an AI tank can fight from (F5.21, for F5.20's tank AI,
 * docs/ctf-plan.md): where it halts and the way it faces, heading rad (0
 * faces north, -z; positive turns left, as MapStart). 'hull-down' behind
 * a crest, its hull hidden from where it faces; 'wood-edge' just inside a
 * wood's edge, looking out; 'watch' a spot with a view but no crest.
 */
export interface MapPosition {
  name: string;
  x: number;
  z: number;
  heading: number;
  kind: 'hull-down' | 'wood-edge' | 'watch';
  /** Which team's half it is in (0 the start's team, 1 the other), on a map with two teams. */
  team?: 0 | 1;
}

/**
 * The ways an AI tank plans its trips by (F5.21, for F5.20): points along
 * roads, tracks, fords, bridges and open ground between them, and the
 * stretches joining them, each straight and drivable. `kind` sets how fast
 * a tank takes it (docs/ctf-plan.md, "Moving").
 */
export interface MapRoadGraph {
  points: readonly (readonly [x: number, z: number])[];
  edges: readonly (readonly [from: number, to: number, kind: 'road' | 'track' | 'ford' | 'bridge' | 'open'])[];
}

/**
 * A team's spawn on a capture the flag map (docs/ctf-spawns.md): where a
 * group of its tanks starts a match, and where a replacement tank may
 * appear, facing the way out.
 */
export interface MapSpawn extends MapStart {
  /** As the board says it ("west spawn"). */
  name: string;
}

/**
 * One of two teams on a map made for capture the flag (F5.21): its name,
 * where its flag's mast stands, where its tanks start (and a replacement
 * tank appears), and its guns. Team 0's start is the map's own.
 */
export interface MapTeam {
  name: string;
  flag: { x: number; z: number };
  start: MapStart;
  /**
   * Its spawns (docs/ctf-spawns.md), in lane order: the middle (behind the
   * flag; the crew's), its left, its right, as the team brain numbers its
   * lanes. None: everyone at `start`.
   */
  spawns?: readonly MapSpawn[];
  /** Its anti-tank guns dug in round its flag: where each stands and its yaw (as an EnemyGunSpot's: the model's +Z turned towards where it is laid). */
  guns: readonly { x: number; z: number; yaw: number }[];
}

export interface MapDef {
  /** As the URL (`?map=`) and the network name it. */
  id: string;
  /** As the menu shows it. */
  name: string;
  /** As the Practice → Map row's button says it, if not the name's first word. */
  short?: string;
  /** The side of the map's square, m: its tile, if it repeats. Half of it is a whole number of cells (the drawn ground's chunks). */
  size: number;
  /**
   * Whether the ground repeats every `size` m in x and z, so a drive of any
   * length never reaches an edge (the training area). A map that doesn't is
   * finite, its edge at ±size/2 (docs/maps-plan.md, "Edges"; F5.13).
   */
  repeats: boolean;
  /** A finite map's edge; none on a map that repeats. */
  edge?: MapEdge;
  /** Where the tank starts on it. */
  start: MapStart;
  look: MapLook;
  ground: MapGround;
  obstacles: MapObstacles;
  /** Small stones and bushes scattered on the drawn ground near the tank: their seed and how many a tile. */
  scatter: { seed: number; count: number };
  fixtures: readonly MapFixture[];
  /** Its own dirt roads (F5.15), beside the range's (a fixture); none if left out. */
  roads?: readonly MapRoad[];
  /** Its bridges (F5.16); none if left out. */
  bridges?: readonly MapBridge[];
  /** Its rivers' and ponds' water (F5.16); none if left out. */
  waters?: readonly MapWater[];
  /** Its own woods (F5.16): drawn from their outlines; their 'wood' strips are among its fixed obstacles. */
  woods?: readonly MapWood[];
  /** The range's static targets (F1.7), first in the shells' target list. */
  targets: readonly RangeTarget[];
  enemies: MapEnemies;
  commander: MapCommander;
  /** Its two teams, on a map made for capture the flag (F5.21); none on another. */
  teams?: readonly [MapTeam, MapTeam];
  /** Where AI tanks fight from (F5.21 onwards); none if left out. */
  positions?: readonly MapPosition[];
  /** The ways AI tanks plan their trips by (F5.21 onwards); none if left out. */
  roadGraph?: MapRoadGraph;
  /** Its scenery (F6.6, docs/scenery.md): its palette, fields, hedges, trees and buildings; bare grass if left out. */
  scenery?: MapScenery;
  /** The practice crewmate's route when it drives on its own (F1.13): on the training area up the range and back; 'course' round the biathlon course (its course route, src/sim/crew-bot.ts). */
  crewRoute: readonly RouteLeg[] | 'course';
}

/**
 * Most triangles a map's whole drawn ground may hold (docs/maps-plan.md,
 * "Risks"): about what the headset draws of the ground in view and keeps
 * 90 Hz with the cabin, the crew and the sights. The training area's nine
 * copies of its tile hold about 93,000; a finite map, drawn once, spends
 * its budget on one copy. test/maps.test.ts fails a map over it.
 * Raised from 130,000 for F6.6's scenery (docs/scenery.md): on Quest 3
 * the Flag benchmark drew 169,000 triangles at 88.5 fps with no more
 * dropped frames than Battle's 73,000, so triangles are not what costs
 * frames there.
 */
export const GROUND_TRIANGLE_BUDGET = 150_000;
