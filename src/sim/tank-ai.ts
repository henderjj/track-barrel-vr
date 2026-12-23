/**
 * Tank AI (F5.20, docs/tank-ai.md; the plan is docs/ctf-plan.md, "How the
 * AI tanks work"): two teams of AI tanks that think for themselves, the
 * players' tank one of the first team. Every tank is a unit on one side:
 * each AI tank spots, lays on and fires at the other side's tanks (the
 * players' too), and drives where its behaviour tree sends it, the tree
 * doing the job its team's brain gives it (src/sim/team-ai.ts) unless
 * something more pressing comes first.
 *
 * The tree, top first; the first branch that applies runs (docs/tank-ai.md):
 *
 * 1. knocked out: nothing;
 * 2. (F5.22: taking or returning a flag);
 * 3. a track off: it fights where it stands;
 * 4. (F5.22: carrying the flag home, by the lane its team has seen
 *    fewest enemies near, planned again every TANK_AI.carryReplan s);
 * 5. shot at from somewhere it can't see: it backs off, turret to the flash;
 * 6. an order from the commander (F5.23's slot, read from `order`);
 * 7. a tactic under way (docs/tank-tactics.md): pulling back front first
 *    (smoke if it was hit), dropping back to come up elsewhere (shoot and
 *    move), or going round an enemy's side;
 * 8. an enemy in its sight: sized up (its chance against theirs, by cover,
 *    armour facing and who is laid on whom, and its nerve), into better
 *    cover or a position near, else halt front to the worst threat, lay and
 *    fire;
 * 9. lying low after pulling back;
 * 10. its job: there by the road graph (src/sim/road-graph.ts), in bounds,
 *    halting to watch every so often, and at its place halts facing out;
 * 11. nothing: it watches, its turret scanning.
 *
 * Shots are die rolls with the battery's fall of shot (fallOfShot,
 * src/sim/enemy-guns.ts), and a hit on any tank goes through the Sherman's
 * damage model (resolveDamage): a bounce, a broken track or a knock-out.
 * A hit on the players' tank is handed back as a crew hit (the damage
 * system takes it when the shell arrives).
 *
 * The Quest's budget (docs/ctf-plan.md): per step at most TANK_AI.lines
 * sight lines (round-robin over the pairs in range), TANK_AI.trees trees
 * asked, TANK_AI.plans trips planned, TANK_AI.looks look-aheads and one
 * team brain. Everything is made at construction for MAX_FIGHT tanks, so a
 * step allocates nothing but the shots it fires (rare). Engine-free and
 * deterministic for a seed: the host steps it; the guest draws what it is
 * sent; the tests drive it. World space as src/sim/terrain.ts (heading 0
 * faces −z); maps with an AI fight are finite, so no wrapping.
 */

import { AMMO, SMOKE, SMOKE_LIFE, type SmokeCloud, smokeBlocks } from './ammo.js';
import type { Vec3 } from './ballistics.js';
import { action, RUNNING, selector, SUCCESS, type TreeContext, type TreeNode, when } from './behaviour-tree.js';
import { SPOTTING, spotRate, type TankView } from './combat.js';
import { type DamageHit, resolveDamage, type TankPose } from './damage.js';
import {
  ENEMY_GUN,
  fallOfShot,
  groundBlocks,
  HULL_SIGHT,
  obstaclesBlock,
  type SightCheck,
  TANK_SILHOUETTE,
  type TankTarget,
} from './enemy-guns.js';
import { driveHeight, waterDepth } from './course.js';
import { bridgeLane, onBridgeWay } from './map-bridges.js';
import type { MapPosition, MapRoadGraph } from './maps/map-def.js';
import { activeMap } from './maps/active-map.js';
import { keepOrders, type OrderWhat, type Told } from './troop-orders.js';
import { pastEdgeLine } from './maps/map-areas.js';
import { rng } from './random.js';
import { createThreats, createTrip, MAX_THREATS, MAX_WRECKS, RoadPlanner, type Trip, WRECK_COST } from './road-graph.js';
import { AI_HULL, CREW_HULL, GUN_HULL, type Hull2, moveBlocked } from './tank-contact.js';
import { aspectOf, byNerve, killChance, nerveSpread, type Seen, type Tactic, TACTICS, tacticsSwitch } from './tank-tactics.js';
import { type BrainFlags, headingTo, noJob, type Job, type Persona, type Stance, TEAM_AI, TeamBrain } from './team-ai.js';
import { wrapAngle } from './turret.js';
import {
  ALLY,
  ALLY_SPEC,
  ALLY_TOUCH,
  type AllySkill,
  allyBlocked,
  squeezeBlocked,
  clearFor,
  FORDING,
  LOOK_AT,
  nearestObstacle,
  SKILL,
  STEERS,
} from './units.js';
import { seeRange } from './weather.js';

/**
 * The length of (dx, dz), m. Not Math.hypot: its answer comes back boxed in
 * a new heap number every call, and the AI asks this hundreds of times a
 * step (docs/perf-tools.md). Small enough for V8 to inline.
 */
function dist(dx: number, dz: number): number {
  return Math.sqrt(dx * dx + dz * dz);
}

export type Team = 0 | 1;

/** Most tanks a side, the players' included (docs/ctf-plan.md: the menu's top size). */
export const MAX_SIDE = 5;
/** Every tank in a fight: team 0's first (the players' tank, when in, is 0), then team 1's. */
export const MAX_FIGHT = 2 * MAX_SIDE;
/** Anti-tank guns dug in at each team's farm (capture the flag's base guns, F5.22, docs/ctf.md). */
export const MAX_GUNS = 2;
/** The first gun's id: the guns come after the tanks, team 0's then team 1's. */
export const GUN_FIRST = MAX_FIGHT;
/** Every unit in a fight: the tanks, then the guns. */
export const MAX_UNITS = MAX_FIGHT + 2 * MAX_GUNS;

/** Team 0's call signs, the players' tank first (Able); team 1's are its tanks' names. */
export const TEAM_NAMES: readonly (readonly string[])[] = [
  ['Able', 'Baker', 'Charlie', 'Dog', 'Easy'],
  ['Tank A', 'Tank B', 'Tank C', 'Tank D', 'Tank E'],
];
/** Each team's guns' names (team 0's are the crew's own). */
export const GUN_NAMES: readonly (readonly string[])[] = [
  ['Our gun 1', 'Our gun 2'],
  ['Their gun 1', 'Their gun 2'],
];

/** Unit `id`'s team. */
export function teamOf(id: number): Team {
  if (id < MAX_FIGHT) return id < MAX_SIDE ? 0 : 1;
  return id - GUN_FIRST < MAX_GUNS ? 0 : 1;
}

/** Whether unit `id` is a gun. */
export function isGun(id: number): boolean {
  return id >= GUN_FIRST && id < MAX_UNITS;
}

/** A gun's numbers: dug in, it shows little, sees from behind its shield, and lays only within its arc. */
export const AI_GUN = {
  /** Its layer's eye above the ground, m, and the top of what shows of it, m. */
  eye: 1.2,
  shows: 1.1,
  /** It lays within this either side of the way it is dug in, rad (its trail and pit). */
  arc: 0.6,
  /** Its shield and carriage as a shell finds them, against a Sherman's size. */
  box: 0.55,
  /** Its muzzle ahead of its middle, m. */
  muzzleAhead: 2.9,
} as const;

/** The AI's numbers. */
export const TANK_AI = {
  /** Each tank's tree is asked this often, s, and at most this many trees a step. */
  treeEvery: 0.25,
  trees: 2,
  /** At most this many trips planned a step. */
  plans: 1,
  /** At most this many sight lines a step (a look is one or two). */
  lines: 6,
  /** At most this many look-aheads for a clear way a step (each up to 55 ground tests). */
  looks: 3,
  /** A tank's eye (commander head out), m, and how far it spots, m. */
  eye: ALLY.eye,
  spotRange: ALLY.spotRange,
  /** A fighting position within this when it spots an enemy: it gets into it first, m. */
  coverReach: 30,
  /** On a long trip it halts to watch every so far, m, for between these, s; not within `boundNear` m of its goal. */
  bound: 260,
  boundHalt: [8, 14] as const,
  boundNear: 150,
  /** A trip's point counts as reached within this, m; the last within `arrive`. */
  waypoint: 10,
  arrive: 4,
  /** Backing off from an unseen shooter: this fast, m/s, this long, s, and it stays wary this long, s. */
  reverseSpeed: 3,
  reverseFor: 4,
  waryFor: 10,
  /** A shell landing within this of it, m, is a shot at it. */
  nearMiss: 30,
  /** Run up against another tank with the way, it backs this long, s, then comes on a little aside (docs/tank-collisions.md). */
  giveWayFor: 2,
  /** Pressed against a wreck this long, s, it shoves it ahead at `shoveSpeed`, m/s (a Sherman pushing a hulk off the road). */
  shoveAfter: 1,
  /** Run against a hull aslant, it slides along it when at least this share of its move goes along (docs/tank-collisions.md). */
  slideShare: 0.3,
  shoveSpeed: 2,
  /** Stuck: driving but moved less than `stuckMove` m in `stuckAfter` s; it backs up and plans again. */
  stuckAfter: 8,
  stuckMove: 3,
  /** In water this deep, m, it crawls at `wadeSpeed` m/s. */
  wade: 0.3,
  wadeSpeed: 2,
  /** Uphill steeper than this (rise over run), it slows to `climbShare` of its speed. */
  climb: 0.12,
  climbShare: 0.6,
  /** Halting, it keeps this far from friends, m; on the move it steers off anyone nearer than `keepClear` m, and follows a friend driving within `follow` m ahead. */
  keepApart: ALLY.keepApart,
  keepClear: 9,
  follow: 16,
  /** Its turret scans this far either side of its way while watching, rad, at this rate, rad/s. */
  scan: 0.6,
  scanRate: 0.25,
  /** Capture the flag (F5.22): a flag's carrier is spotted this much quicker; it fires on the move at what is within `carrierFire` m. */
  carrierSpot: 1.5,
  /** Going for a flag (take, recover, chase), it halts to fight only an enemy within this, m. */
  pushFight: 300,
  /**
   * Within this of the other team's flag, m, a taker halts to fight an
   * enemy it sees (into cover, or halt and fire) rather than driving on
   * firing on the move, so a farm's defenders are fought, not driven past
   * (docs/ctf.md, "Breaking a defence"). Further out it drives on as
   * before: taking it everywhere stalled both teams' takers in the middle
   * (captures 1.57 → 0.15 a match). 0: never.
   */
  takerFights: 450,
  /** Within this of the flag (or the carrier) it is going for, m, it rushes in: no halting to fight, firing on the move. */
  rush: 300,
  carrierFire: 200,
  /**
   * Firing on the move (every AI tank, the carrier's chasers too): its
   * spread grows by this much a m/s of its own speed, so a tank creeping at
   * 2 m/s shoots about 2.2 times as wide as from the halt, one at 10 mph
   * (4.5 m/s) 3.7 times and one at full road speed (9 m/s) 6.4 times.
   * Wartime trials found the Sherman's gyrostabiliser gained little, and
   * fell off sharply beyond 250 yards; crews fired from the halt
   * (docs/ctf.md, "Getting away"). Was a flat 2.5 at any speed. Nor
   * does a shot on the move correct the next (firingShots).
   */
  movingAimPerSpeed: 0.6,
  /**
   * A carrier plans its way home again this often, s, round the enemy its
   * team knows of (spotted, or seen and not yet forgotten): a lane watched
   * by the enemy costs more (THREAT, src/sim/road-graph.ts), so it takes a
   * ford when the bridge is held and the bridge when a ford is.
   */
  carryReplan: 6,
  /** A carrier's new plan replaces its trip only if it goes this much further to one side of the straight way home than the trip it has, m (another lane). */
  otherLane: 120,
  /** An enemy counts as known to the carrier's team while any of the team's tanks has spotted it at least this much (spotting fades out of sight). */
  known: 0.5,
} as const;

/** How much wider an AI tank's shots fall fired at `speed` m/s than from the halt (TANK_AI.movingAimPerSpeed); 1 halted (under 0.5 m/s). */
export function movingAim(speed: number): number {
  const v = Math.abs(speed);
  return v > 0.5 ? 1 + TANK_AI.movingAimPerSpeed * v : 1;
}

/**
 * The shots a gunner counts towards laying on its target (the battery's
 * layError: each shot's fall lets him correct the next): from the halt,
 * every shot it has fired at it; on the move none, since a gun bouncing
 * over the ground can't be walked onto the target, so each shot is laid
 * like a first.
 */
export function firingShots(shots: number, speed: number): number {
  return Math.abs(speed) > 0.5 ? 0 : shots;
}

/** How AI tanks lay and fire: the allies' numbers (F5.19) for both sides, so equal teams are equal. */
export const AI_SPEC = ALLY_SPEC;

/** The jobs a tank goes to by bounds on a long trip (one following the crew, carrying, chasing or escorting a flag keeps going). */
const BOUNDS: Readonly<Record<string, boolean>> = {
  hold: true,
  advance: true,
  attack: true,
  support: true,
  take: false,
  defend: true,
  recover: false,
  follow: false,
  carry: false,
  chase: false,
  escort: false,
  hunt: false,
  regroup: false,
  none: false,
};

/** The jobs that push on past enemies further than TANK_AI.pushFight (capture the flag's, F5.22). */
const PUSHES: Readonly<Record<string, boolean>> = { take: true, recover: true, chase: true };

/** The personalities' numbers in the tree (the brain's are PERSONA, src/sim/team-ai.ts). */
export const PERSONA_TREE = {
  /** A defender looks this much further for cover, and backs off and stays wary this much longer. */
  defenderCover: 2,
  defenderWary: 1.5,
  /** Each personality's nerve on top of the tank's own (docs/tank-tactics.md): a hunter is bolder, a defender warier. */
  nerve: { steady: 0, hunter: 0.25, defender: -0.15, runner: 0, attacker: 0 } as Readonly<Record<Persona, number>>,
} as const;

/** What the tree asks the tank to do until it's asked again. */
const HALT = 0;
const DRIVE = 1;
const REVERSE = 2;
const DIRECT = 3;
/** Backing to the goal, its front kept to the enemy (docs/tank-tactics.md). */
const BACK_TO = 4;

/** One tank of a fight as the host keeps it. */
export interface AiTank {
  id: number;
  team: Team;
  name: string;
  /** Driven by the AI (false: the players' tank, moved by the players). */
  ai: boolean;
  /** The players' tank takes the brain's jobs: the AI crewmate drives it under no order (docs/ai-driver-jobs.md). Its page sets it each step. */
  jobs: boolean;
  present: boolean;
  alive: boolean;
  immobile: boolean;
  x: number;
  z: number;
  heading: number;
  speed: number;
  turret: number;
  moving: boolean;
  /** Its last move stopped against another hull (docs/tank-collisions.md). */
  touching: boolean;
  /** Times it gave way to another tank it ran up against. */
  gaveWay: number;
  /** How long it has pressed against a wreck, s (it shoves it after TANK_AI.shoveAfter). */
  pressFor: number;
  /** A wreck a shell has hit again: capture the flag burns it out to its remains (docs/ctf.md, "Wrecks"). */
  hitAgain: boolean;
  /** Its place in the crew's wedge, if it follows (team 0's AI tanks: 0 Baker...). */
  slot: number;
  job: Job;
  /** The commander's order (F5.23, src/sim/troop-orders.ts): a job that comes before the brain's. */
  order: Job | null;
  /** The commander told it to attack their flag or defend ours (F5.23): the brain keeps it on that job. */
  told: Told;
  /** The commander's order as given (F5.23), for the map and the board; null none. */
  orderWhat: OrderWhat | null;
  /** What it is doing (the tree's last branch), for the hook and the tests. */
  branch: string;
  /** What the tree asked: HALT, DRIVE (its trip), REVERSE or DIRECT (to goal); the way to face halted (NaN: as it is). */
  intent: number;
  face: number;
  goalX: number;
  goalZ: number;
  trip: Trip;
  tripAt: number;
  /** The job's key its trip was planned for (-1 none), and whether it waits for a plan. */
  tripKey: number;
  wantsPlan: boolean;
  /** Bounds: metres left before its next halt to watch, and how long it has left halted, s. */
  boundLeft: number;
  haltFor: number;
  /** Until its tree is asked again, s. */
  treeIn: number;
  /** The tank of the other side it has (-1), laying on it, until its next shot, out of sight for, shots on it, since it fired. */
  target: number;
  tracking: boolean;
  ready: number;
  blind: number;
  shots: number;
  firedAgo: number;
  /** Shot at from out of sight: where from, how long it stays wary, s, and how long it still backs, s. */
  alarmX: number;
  alarmZ: number;
  wary: number;
  backing: number;
  /** Stuck: where it was when it last checked, and since, s. */
  checkX: number;
  checkZ: number;
  checkFor: number;
  /** Times it found itself stuck (the tests read it), and the turn it adds to its way while it gets clear, rad, for how long, s. */
  stuck: number;
  /** Backing up to get unstuck, s. */
  unstick: number;
  bias: number;
  biasFor: number;
  /** Its look-ahead: until the next, s, the turn it chose, and how cramped the way is (0 clear, 1 slow, 2 blocked). */
  lookIn: number;
  steer: number;
  cramped: number;
  /** Tanks it has knocked out, and who knocked it out (-1). */
  kills: number;
  by: number;
  /** A gun dug in at its farm (F5.22): it never moves and has no tree. */
  gun: boolean;
  /** Capture the flag (F5.22, src/sim/ctf.ts): it carries the other team's flag; it is in a flag's ring taking, returning or picking one up. */
  carrying: boolean;
  atFlag: boolean;
  /** Its personality (capture the flag; src/sim/team-ai.ts PERSONA), and whether the other team knows of it (the brain's hunters read it). */
  persona: Persona;
  known: boolean;
  /**
   * Sizing up and tactics (docs/tank-tactics.md, src/sim/tank-tactics.ts).
   * Its nerve, 0 wary to 1 bold; its edge (its chance against the enemy
   * against theirs against it; 99 with nobody laid on it) and the enemy most
   * dangerous to it (-1); what it is doing about it; the fighting position
   * it goes to for better cover (-1); and where the enemy it moves against
   * stood.
   */
  nerve: number;
  edge: number;
  threat: number;
  tactic: Tactic;
  coverPos: number;
  foeX: number;
  foeZ: number;
  /** Going round an enemy's side: which (-1), to where, for how long more, s, and how long before it goes round again, s. */
  flankOn: number;
  flankX: number;
  flankZ: number;
  flankFor: number;
  flankRest: number;
  /** Shoot and move: backing (1) or coming up (2) at a place along, for how long more, s; its shots from where it stands. */
  shiftStage: number;
  backX: number;
  backZ: number;
  shiftX: number;
  shiftZ: number;
  shiftFor: number;
  shiftBackFor: number;
  shiftRest: number;
  shotsHere: number;
  spotX: number;
  spotZ: number;
  /** Pulling back: to where, for how long more, s, not again for, s; lying low for, s. */
  pullX: number;
  pullZ: number;
  pullFor: number;
  pullRest: number;
  lowFor: number;
  /** Its smoke mortar's bombs left, until it can fire the next, s, and since a shell last hit it, s. */
  smokeLeft: number;
  smokeRest: number;
  hitAgo: number;
  /** Stuck against a wreck it couldn't shove: for this long, s, its plans go round wrecks (RoadPlanner.wreckCost); held up short of a wreck or standing tank for, s. */
  wreckShy: number;
  heldUp: number;
}

/** A shot in an AI fight (the `unit-shot` event with `side: 'fight'`). */
export interface FightShot {
  by: number;
  at: number;
  from: Vec3;
  to: Vec3;
  hit: boolean;
  /**
   * What it did: 'miss', 'bounce', 'tracked' or 'out'; at the players' tank,
   * what the damage model says it will do. 'smoke': a smoke bomb from the
   * tank's own mortar landing at `to` (docs/tank-tactics.md, "Smoke when
   * hit"); `at` is the tank itself.
   */
  result: 'miss' | 'bounce' | 'tracked' | 'out' | 'smoke';
  flight: number;
  range: number;
  /** A hit on the players' tank: where it struck and what it does (taken when it arrives). */
  damage?: DamageHit;
}

/** The players' tank as a fight sees it. */
export interface FightCrew {
  /** In this fight at all. */
  in: boolean;
  alive: boolean;
  /**
   * Alive but can't move: a track or the transmission broken, or the engine
   * knocked out (capture the flag's replacement clock starts, docs/ctf.md).
   */
  disabled?: boolean;
  x: number;
  z: number;
  heading: number;
  speed: number;
  turretYaw: number;
  /** Since the crew last fired, s (its flash gives it away). */
  firedAgo: number;
}

/** What a step reads from the rest of the game. */
export interface FightContext {
  crew: Readonly<FightCrew>;
  /** The smoke's check on a line. */
  clear: SightCheck;
  /** Nobody fires (the crewmate stepped away is the caller's pause, not this). */
  hold: boolean;
}

/** How each team is tuned: team 0 by the allies' skill, team 1 by the Battle tab's tuning (spot, aim, reactions, the crew's size and armour). */
export interface FightTuning {
  skill: AllySkill;
  spot: number;
  aim: number;
  react: number;
  box: number;
  armour: number;
}

export const DEFAULT_FIGHT_TUNING: Readonly<FightTuning> = { skill: 'regular', spot: 1, aim: 1, react: 1, box: 1, armour: 1 };

/** How a fight is laid out: each team's size and its tanks' places, and the map's positions, homes and graph. */
export interface FightSetup {
  sizes: readonly [number, number];
  /** Team 0's first tank is the players'. */
  crew: boolean;
  /** Each tank's start, by team, in order: x, z, heading. */
  places: readonly (readonly (readonly [number, number, number])[])[];
  positions: readonly MapPosition[];
  homes: readonly [readonly [number, number], readonly [number, number]];
  graph?: MapRoadGraph;
  seed: number;
  tuning?: Readonly<FightTuning>;
  /** Each team's guns dug in (F5.22): x, z and the yaw its model is laid at (as MapTeam.guns); none if left out. */
  guns?: readonly (readonly { x: number; z: number; yaw: number }[])[];
  /** Each team's AI tanks' personalities, by slot (its place among its team's AI tanks; steady if left out). */
  personas?: readonly (readonly Persona[])[];
  /** Its AI tanks shoot wrecks in their way with no enemy to fight (capture the flag, docs/ctf.md "Wrecks"). */
  wreckShots?: boolean;
  /** Each team's tanks' nerves by slot, 0 wary to 1 bold (docs/tank-tactics.md); drawn from an even spread if left out. */
  nerves?: readonly (readonly number[])[];
}

/** A shell on its way, applied when it gets there. */
interface Arrival {
  at: number;
  shot: FightShot | null;
}

/**
 * The looks the fight takes in turn, as viewer and target: each pair of
 * tanks on opposite sides (team 0's look, then team 1's back), then each
 * gun and each tank of the other side (the gun's look, then the tank's).
 */
const LOOK_VIEWER: Uint8Array = new Uint8Array(2 * MAX_SIDE * MAX_SIDE + 4 * MAX_GUNS * MAX_SIDE);
const LOOK_TARGET: Uint8Array = new Uint8Array(LOOK_VIEWER.length);
{
  let n = 0;
  for (let q = 0; q < 2 * MAX_SIDE * MAX_SIDE; q++) {
    const pair = q >> 1;
    const a = Math.floor(pair / MAX_SIDE);
    const b = MAX_SIDE + (pair % MAX_SIDE);
    LOOK_VIEWER[n] = q & 1 ? b : a;
    LOOK_TARGET[n++] = q & 1 ? a : b;
  }
  for (let g = GUN_FIRST; g < MAX_UNITS; g++) {
    const first = teamOf(g) === 0 ? MAX_SIDE : 0;
    for (let k = first; k < first + MAX_SIDE; k++) {
      LOOK_VIEWER[n] = g;
      LOOK_TARGET[n++] = k;
      LOOK_VIEWER[n] = k;
      LOOK_TARGET[n++] = g;
    }
  }
}

const VIEW_NONE = 0;
const VIEW_TURRET = 1;
const VIEW_FULL = 2;
const VIEWS: readonly TankView[] = ['none', 'turret', 'full'];

/** The tree's context: the fight and the tank being asked. */
interface AiContext extends TreeContext {
  f: AiFight;
  u: AiTank;
}

/** A tank's middle keeps this far from a wreck's or a gun's as it looks ahead for a clear way, m: two half widths and a margin. */
const WRECK_CLEAR = 4.2;
/** A tank slower than this, m/s, is steered round as a wreck is. */
const STANDING = 0.5;
/**
 * Keeping to its side crossing a bridge (map-bridges.ts bridgeLane): from
 * `reach` m off an end, it steers for a point `ahead` m on, `keep` m left of
 * the middle: two tanks' half widths and the contact margin, and still
 * clear of the parapet's ALLY_TOUCH (an 8 m deck has 1.8 m each side).
 */
const LANE = { reach: 14, keep: 1.7, ahead: 8 } as const;
const lane: [number, number] = [0, 0];
/** A wreck this near a bridge's end, m, is shoved along, not steered round (AiFight.shoveAlong). */
const BRIDGE_SHOVE = 6;
/** A shoved wreck's middle stops this near a wall, m: its half width, so it can be shoved along a lane between walls a tank could only just drive. */
const WRECK_WALL = AI_HULL.halfWidth;
/** A shoved wreck pushes at most this many more wrecks ahead of it. */
const WRECK_CHAIN = 2;
/** A way cut short by a wreck or standing tank nearer than this, m, slows it to ALLY.pivotSpeed (farther, it drives on at speed). */
const TANK_SLOW = 10;
/** A wreck this far ahead, m, and within WRECK_CLEAR of its way, is in a tank's way: with no enemy to fight it shoots it (AiFight.wreckAhead). */
const WRECK_SHOOT = 60;
/** Its way to such a wreck is looked along in steps this long, m, for anything of the map between. */
const WRECK_STEP = 5;

/** The players' turret pointing within this of an AI tank has its gun on it, rad. */
const ON_ME = 0.15;
/** How much of a dug-in gun shows, m² (its shield), for sizing up a fight against it. */
const GUN_SHOWN = 2;
/** Going round an enemy's side, the leg is tried this much of its full length, then shorter, until one ends where a tank can stand. */
const FLANK_SHARES = [1, 0.7, 0.45] as const;
/** Stuck within this of a wreck, m, a tank plans round wrecks (at WRECK_SHY_COST times their cost) for WRECK_SHY_FOR s. */
const WRECK_SHY_NEAR = 30;
const WRECK_SHY_COST = 15;
const WRECK_SHY_FOR = 90;
/** Held up this long short of a wreck or a standing tank, s, it plans round wrecks too. */
const WRECK_HELD = 10;
/**
 * Out of touch with a wreck it is shoving, its count towards shoving fades
 * this much slower than it grew: each push opens a gap it then closes, so
 * touching comes and goes step by step, and at the same rate the count
 * hovered at TANK_AI.shoveAfter and the wreck hardly moved (a tank jammed
 * behind one on a bridge's end for minutes, docs/tank-tactics.md).
 */
const PRESS_FADE = 0.25;
/** Added to a fight's seed for its nerves' own random sequence. */
const NERVE_SEED = 7919;
/** Pulling back, the way back is tried this much of its full length, then shorter. */
const PULL_SHARES = [1, 0.6, 0.35] as const;
/** Pulling back, the way straight away from the enemy is tried first, then turned this much either side, rad. */
const PULL_TURNS = [0, 0.5, -0.5] as const;
/** A way to back along is looked at every so far, m. */
const WAY_STEP = 4;
/** A tactic's straight leg passes no other hull (a wreck or a friend) closer than this, m. */
const LEG_CLEAR = 8;

/** Hulls further apart than this can't meet in one step, m: two tanks' half diagonals and more. */
const CONTACT_REACH = 12;

function freshTank(id: number): AiTank {
  const team = teamOf(id);
  const gun = isGun(id);
  return {
    id,
    team,
    name: fightName(id),
    ai: true,
    jobs: false,
    present: false,
    alive: true,
    immobile: false,
    x: 0,
    z: 0,
    heading: 0,
    speed: 0,
    turret: 0,
    moving: false,
    touching: false,
    gaveWay: 0,
    pressFor: 0,
    hitAgain: false,
    slot: 0,
    job: noJob(),
    order: null,
    told: null,
    orderWhat: null,
    branch: '',
    intent: HALT,
    face: NaN,
    goalX: 0,
    goalZ: 0,
    trip: createTrip(),
    tripAt: 0,
    tripKey: -1,
    wantsPlan: false,
    boundLeft: TANK_AI.bound,
    haltFor: 0,
    treeIn: 0,
    target: -1,
    tracking: false,
    ready: 0,
    blind: 0,
    shots: 0,
    firedAgo: Infinity,
    alarmX: 0,
    alarmZ: 0,
    wary: 0,
    backing: 0,
    checkX: 0,
    checkZ: 0,
    checkFor: 0,
    stuck: 0,
    unstick: 0,
    bias: 0,
    biasFor: 0,
    lookIn: 0,
    steer: 0,
    cramped: 0,
    kills: 0,
    by: -1,
    gun,
    carrying: false,
    atFlag: false,
    persona: 'steady',
    known: false,
    nerve: 0.5,
    edge: 1,
    threat: -1,
    tactic: 'none',
    coverPos: -1,
    foeX: 0,
    foeZ: 0,
    flankOn: -1,
    flankX: 0,
    flankZ: 0,
    flankFor: 0,
    flankRest: 0,
    shiftStage: 0,
    backX: 0,
    backZ: 0,
    shiftX: 0,
    shiftZ: 0,
    shiftFor: 0,
    shiftBackFor: 0,
    shiftRest: 0,
    shotsHere: 0,
    spotX: 0,
    spotZ: 0,
    pullX: 0,
    pullZ: 0,
    pullFor: 0,
    pullRest: 0,
    lowFor: 0,
    smokeLeft: TACTICS.smokeBombs,
    smokeRest: 0,
    hitAgo: Infinity,
    wreckShy: 0,
    heldUp: 0,
  };
}

/**
 * Which way trip `t` goes from (x, z), on from its point `from`, to (gx, gz):
 * how far its furthest point lies to the right (+) or left (−) of the
 * straight way, m. Two trips by different lanes differ by about the lanes'
 * distance apart.
 */
function laneOf(t: Readonly<Trip>, from: number, x: number, z: number, gx: number, gz: number): number {
  const dx = gx - x;
  const dz = gz - z;
  const d = dist(dx, dz) || 1;
  let side = 0;
  for (let k = from; k < t.count; k++) {
    const a = ((t.x[k] - x) * -dz + (t.z[k] - z) * dx) / d;
    if (Math.abs(a) > Math.abs(side)) side = a;
  }
  return side;
}

/** Past a finite map's edge, or in water deeper than a ford: never driven onto. */
function hardBlocked(x: number, z: number): boolean {
  const map = activeMap();
  if (!map.repeats && pastEdgeLine(map.size / 2, map.edge?.barrier ?? 0, map.edge?.wiggle, x, z)) return true;
  if (onBridgeWay(x, z, 2)) return false;
  return waterDepth(x, z) > FORDING;
}

/** The tree every AI tank runs (docs/tank-ai.md). Built once; stateless. */
export const TANK_TREE: TreeNode<AiContext> = selector<AiContext>(
  'tank',
  when(
    'knocked out',
    (c) => !c.u.alive,
    action('knocked out', (c) => c.f.halt(c.u, NaN)),
  ),
  // Capture the flag (F5.22): halted in a flag's ring until it has the flag (or has it home); it still fires.
  when(
    'at a flag',
    (c) => c.u.atFlag,
    action('hold at the flag', (c) => c.f.halt(c.u, c.f.targetHeading(c.u))),
  ),
  when(
    'track off',
    (c) => c.u.immobile,
    action('fight where it stands', (c) => c.f.halt(c.u, c.f.faceHeading(c.u))),
  ),
  when(
    'stuck',
    (c) => c.u.unstick > 0,
    action('back up, stuck', (c) => c.f.backOff(c.u)),
  ),
  // Carrying the flag home: it doesn't stop to fight or back off, firing on the move at anything close.
  when(
    'carrying the flag',
    (c) => c.u.carrying,
    action('carry it home', (c) => c.f.doJob(c.u, c.u.job)),
  ),
  when(
    'shot at unseen',
    (c) => c.u.backing > 0,
    action('back off from the flash', (c) => c.f.backOff(c.u)),
  ),
  when(
    'ordered',
    (c) => c.u.order !== null,
    action('carry out the order', (c) => c.f.doJob(c.u, c.u.order as Job)),
  ),
  // Tactics under way (docs/tank-tactics.md): each goes on out of sight of the enemy, which is the point.
  when(
    'pulling back',
    (c) => c.u.pullFor > 0,
    action('pull back', (c) => c.f.pullBack(c.u)),
  ),
  when(
    'shoot and move',
    (c) => c.u.shiftFor > 0,
    action('drop back and come up along', (c) => c.f.shift(c.u)),
  ),
  when(
    'going round',
    (c) => c.u.flankFor > 0,
    action('go round its side', (c) => c.f.flank(c.u)),
  ),
  when(
    'enemy in sight',
    (c) => c.u.tracking && c.u.target >= 0 && c.f.fightsHere(c.u),
    selector(
      'fight',
      when(
        'outgunned, cover',
        (c) => c.u.tactic === 'cover' && c.u.coverPos >= 0,
        action('into better cover', (c) => c.f.intoPosition(c.u, c.u.coverPos)),
      ),
      when(
        'cover near',
        (c) => c.f.coverNear(c.u),
        action('into cover', (c) => c.f.intoCover(c.u)),
      ),
      action('halt and fire', (c) => c.f.halt(c.u, c.f.faceHeading(c.u))),
    ),
  ),
  when(
    'lying low',
    (c) => c.u.lowFor > 0,
    action('lie low', (c) => c.f.halt(c.u, headingTo(c.u.x, c.u.z, c.u.foeX, c.u.foeZ))),
  ),
  when(
    'job',
    (c) => c.u.job.kind !== 'none',
    action('do its job', (c) => c.f.doJob(c.u, c.u.job)),
  ),
  action('watch', (c) => c.f.halt(c.u, NaN)),
);

/**
 * An AI fight: up to MAX_SIDE tanks a side, the players' tank the first of
 * team 0 if it is in. The host steps it.
 */
export class AiFight {
  readonly units: AiTank[] = Array.from({ length: MAX_UNITS }, (_, i) => freshTank(i));
  /** The tanks alone (the first MAX_FIGHT units): what the brains read. */
  readonly tanks: AiTank[] = this.units.slice(0, MAX_FIGHT);
  readonly brains: [TeamBrain, TeamBrain];
  /** What each team's mode asks of it. */
  readonly stance: [Stance, Stance] = ['hold', 'hold'];
  tuning: FightTuning = { ...DEFAULT_FIGHT_TUNING };
  on = false;
  /** Bumped on every change both pages must agree on (who's in, alive, tracked, kills). */
  version = 0;
  time = 0;
  /** Work done on the last step (the caps' test reads them). */
  readonly work = { lines: 0, trees: 0, plans: 0, looks: 0, brains: 0 };
  /** Hits on the players' tank that have arrived, for the caller to take (cleared each step). */
  readonly crewHits: FightShot[] = [];
  /** Shots fired, all told. */
  shotsFired = 0;
  /** Capture the flag's flags as the brains plan round them (F5.22, src/sim/ctf.ts); null in a skirmish. */
  flags: BrainFlags | null = null;
  private positions: readonly MapPosition[] = [];
  private homes: readonly [readonly [number, number], readonly [number, number]] = [
    [0, 0],
    [0, 0],
  ];
  private planner: RoadPlanner | null = null;
  /** The enemy a carrier's plan steers round, and each tank's time until a carrier plans again, s. */
  private readonly threats = createThreats();
  private readonly replanIn = new Float32Array(MAX_UNITS);
  /** A carrier's trip planned again, swapped in for its own if it goes by another lane. */
  private spare = createTrip();
  private random: () => number = rng(1);
  /** Per viewer and target (viewer × MAX_UNITS + target): what it sees, how far it has got to spotting it. */
  private readonly view = new Uint8Array(MAX_UNITS * MAX_UNITS);
  private readonly spotted = new Float32Array(MAX_UNITS * MAX_UNITS);
  private cursor = 0;
  private treeCursor = 0;
  private planCursor = 0;
  private brainTurn = 0;
  /** Which team's tree comes first in each pair this round of the trees (swapped each round), so neither side always thinks first (docs/ctf-spawns.md, "Fair turns"). */
  private treeSide = 0;
  private readonly arrivals: Arrival[] = Array.from({ length: 24 }, () => ({ at: 0, shot: null }));
  private readonly ctx: AiContext = { branch: '', f: this, u: this.units[0] };
  private readonly eyeAt: Vec3 = [0, 0, 0];
  private readonly toAt: Vec3 = [0, 0, 0];
  private readonly target: TankTarget = { x: 0, ground: 0, z: 0, heading: 0, speed: 0 };
  private readonly pose: TankPose = { x: 0, z: 0, ground: 0, heading: 0, turretYaw: 0 };
  /** The other hull a move is checked against (hullBlocked). */
  private readonly contactHull: Hull2 = { x: 0, z: 0, heading: 0, halfWidth: 0, front: 0, rear: 0 };
  /** Whether the last clearWay was cut short by a wreck, gun or standing tank rather than the map. */
  private shortByTank = false;
  private readonly situation = { range: 0, view: 'none' as TankView, moving: false, fired: false, alert: false, driving: false };
  private crewFiredAgo = Infinity;
  private flip = false;
  /** Its AI tanks shoot wrecks in their way (FightSetup.wreckShots). */
  private wreckShots = false;
  /** The AI tanks' own smoke mortars' clouds (docs/tank-tactics.md), laidAt on the fight's time (a bomb's lands a little after it is fired). */
  readonly smoke: SmokeCloud[] = [];
  /** Smoke bombs fired since the last step's shots went out, sent with them. */
  private readonly smokeShots: FightShot[] = [];
  /** Every gun holds its fire this step (FightContext.hold): no fight to size up, so no tactics. */
  private holding = false;
  /** Who is going round each tank's side (-1 nobody): one at a time. */
  private readonly flanker = new Int8Array(MAX_UNITS).fill(-1);

  constructor() {
    this.brains = [new TeamBrain(0, [], this.homes, MAX_SIDE, 0), new TeamBrain(1, [], this.homes, MAX_SIDE, 1)];
  }

  /** Lay out a fight afresh and start it. */
  start(setup: Readonly<FightSetup>): void {
    this.random = rng(setup.seed);
    this.positions = setup.positions;
    this.wreckShots = setup.wreckShots === true;
    this.homes = setup.homes;
    this.planner = setup.graph ? new RoadPlanner(setup.graph, allyBlocked) : null;
    // Both brains due together: one thinks this step and the other the next, each first in turn.
    this.brains[0] = new TeamBrain(0, setup.positions, setup.homes, MAX_SIDE, 0);
    this.brains[1] = new TeamBrain(1, setup.positions, setup.homes, MAX_SIDE, 0);
    if (setup.tuning) this.tuning = { ...setup.tuning };
    this.stance[0] = 'hold';
    this.stance[1] = 'hold';
    this.time = 0;
    this.shotsFired = 0;
    this.cursor = 0;
    // Which team goes first where both are due in one step (its trees, its brain, its plans and
    // fire): drawn from the seed, a coin toss each fight. Equal AI teams start alike, so whoever
    // goes first meets the other first and fires first: it won about 60% of headless matches
    // when it was always team 0 (docs/ctf-spawns.md, "Fair turns").
    const first = this.random() < 0.5 ? 0 : 1;
    this.treeSide = first;
    this.brainTurn = first;
    this.treeCursor = 0;
    this.planCursor = first;
    this.flip = first === 0;
    this.view.fill(0);
    this.spotted.fill(0);
    this.flanker.fill(-1);
    this.smoke.length = 0;
    this.smokeShots.length = 0;
    for (const a of this.arrivals) a.shot = null;
    for (let i = GUN_FIRST; i < MAX_UNITS; i++) {
      const u = freshTank(i);
      const g = setup.guns?.[u.team]?.[(i - GUN_FIRST) % MAX_GUNS];
      if (g) {
        u.present = true;
        u.x = u.checkX = g.x;
        u.z = u.checkZ = g.z;
        // The model's +Z is laid at `yaw`; heading 0 faces −z.
        u.heading = wrapAngle(g.yaw + Math.PI);
      }
      this.units[i] = u;
    }
    for (let i = 0; i < MAX_FIGHT; i++) {
      const u = freshTank(i);
      const team = u.team;
      const k = i % MAX_SIDE;
      const n = Math.max(0, Math.min(MAX_SIDE, Math.floor(setup.sizes[team])));
      u.present = k < n;
      u.ai = !(team === 0 && k === 0 && setup.crew);
      // Its slot among its team's AI tanks: past the crew in the crew's team only. The crew's own is after
      // theirs (the lane it takes when the AI crewmate drives it to the brain's jobs, docs/ai-driver-jobs.md).
      const crewTank = setup.crew && team === 0;
      u.slot = crewTank && k === 0 ? Math.max(0, n - 1) : Math.max(0, k - (crewTank ? 1 : 0));
      // Personalities by its place among its team's AI tanks (the crew's team has one fewer).
      u.persona = setup.personas?.[team]?.[u.slot] ?? 'steady';
      const place = setup.places[team]?.[k];
      if (place) {
        u.x = place[0];
        u.z = place[1];
        u.heading = place[2];
      }
      u.checkX = u.x;
      u.checkZ = u.z;
      // Spread the trees and looks over the steps.
      u.treeIn = ((i % MAX_SIDE) % 4) * (TANK_AI.treeEvery / 4);
      u.lookIn = (i % 5) * 0.05;
      this.units[i] = u;
      this.tanks[i] = u;
    }
    // Nerves (docs/tank-tactics.md): each team's from one even spread, wary to bold, in its own drawn order, by slot.
    // Drawn from their own sequence, so the fight's own (shots, sides) stays as it was.
    const nerveRandom = rng(setup.seed + NERVE_SEED);
    for (let team = 0; team < 2; team++) {
      const n = Math.max(0, Math.min(MAX_SIDE, Math.floor(setup.sizes[team])));
      const spread = setup.nerves?.[team] ?? nerveSpread(n, nerveRandom);
      for (let k = 0; k < n; k++) {
        const u = this.units[team * MAX_SIDE + k];
        const own = spread[u.slot] ?? 0.5;
        u.nerve = Math.max(0, Math.min(1, own + PERSONA_TREE.nerve[u.persona]));
      }
    }
    this.on = true;
    this.version++;
  }

  /** The fight ends: every tank goes. */
  stop(): void {
    if (!this.on) return;
    this.on = false;
    for (const u of this.units) u.present = false;
    this.version++;
  }

  /** Tanks of `team` there and in action. */
  alive(team: Team): number {
    let n = 0;
    for (const u of this.tanks) if (u.team === team && u.present && u.alive) n++;
    return n;
  }

  /** Tanks of `team` there at all. */
  count(team: Team): number {
    let n = 0;
    for (const u of this.tanks) if (u.team === team && u.present) n++;
    return n;
  }

  /** Tanks `team`'s AI tanks have knocked out (the players' own kills apart). */
  kills(team: Team, ai = true): number {
    let n = 0;
    // Burnt-out wrecks' too (capture the flag): their kills stand.
    for (const u of this.units) if (u.team === team && (!ai || u.ai)) n += u.kills;
    return n;
  }

  /** What tank `v` sees of tank `t`, and how far it has got to spotting it (tests and the hook). */
  sees(v: number, t: number): { view: TankView; spot: number } {
    const i = v * MAX_UNITS + t;
    return { view: VIEWS[this.view[i] ?? 0], spot: this.spotted[i] ?? 0 };
  }

  /** Tank `v` has tank `t` spotted already (tests, shortcuts). */
  spotNow(v: number, t: number): void {
    this.spotted[v * MAX_UNITS + t] = 1;
  }

  /** The players fired (their flash gives them away for a while). */
  crewFired(): void {
    this.crewFiredAgo = 0;
  }

  /** A shell knocked tank `i` out (the players' shell: `by` is their tank, 0). Returns whether it was there and alive. */
  kill(i: number, by: number): boolean {
    const u = this.units[i];
    if (!u?.present || !u.alive) return false;
    this.knockOut(u, by);
    return true;
  }

  /** A shell hit wreck `i` again (the crew's, or a tank's: arrive): capture the flag burns it out. Returns whether it was a wreck. */
  hitWreck(i: number): boolean {
    const u = this.units[i];
    if (!u || !this.isWreck(u)) return false;
    u.hitAgain = true;
    return true;
  }

  /** Wreck `i` burns out: gone from the fight, its remains capture the flag's to draw (docs/ctf.md, "Wrecks"). */
  burnOut(i: number): void {
    const u = this.units[i];
    if (!u || !this.isWreck(u)) return;
    u.present = false;
    u.hitAgain = false;
    this.version++;
  }

  /** Put tank `i` at (x, z) facing `heading`, halted (shortcuts and tests). */
  place(i: number, x: number, z: number, heading: number): void {
    const u = this.units[i];
    if (!u) return;
    u.x = x;
    u.z = z;
    u.heading = heading;
    u.speed = 0;
    u.checkX = x;
    u.checkZ = z;
    u.tripKey = -1;
    this.version++;
  }

  /**
   * Tank `i` back in action at (x, z) facing `heading` (F5.22's replacement
   * tank): fresh, halted, unseen by anyone and seeing no one, its kills kept.
   */
  revive(i: number, x: number, z: number, heading: number): void {
    const old = this.units[i];
    if (!old || old.gun) return;
    const u = freshTank(i);
    u.present = true;
    u.ai = old.ai;
    u.jobs = old.jobs;
    u.slot = old.slot;
    u.persona = old.persona;
    u.nerve = old.nerve;
    u.kills = old.kills;
    u.x = u.checkX = x;
    u.z = u.checkZ = z;
    u.heading = heading;
    this.units[i] = u;
    this.tanks[i] = u;
    for (let k = 0; k < MAX_UNITS; k++) {
      this.view[i * MAX_UNITS + k] = this.view[k * MAX_UNITS + i] = VIEW_NONE;
      this.spotted[i * MAX_UNITS + k] = this.spotted[k * MAX_UNITS + i] = 0;
    }
    this.freeFlanker(i);
    this.version++;
  }

  /**
   * `dt` s on: shells arriving, the round-robin looks, spotting, the brains,
   * the trees, trips planned, laying and firing, and driving. Shots fired go
   * into `out` (cleared first); returns how many. Hits on the players' tank
   * that arrived are in crewHits.
   */
  step(dt: number, ctx: Readonly<FightContext>, out: FightShot[]): number {
    out.length = 0;
    this.crewHits.length = 0;
    const w = this.work;
    w.lines = w.trees = w.plans = w.looks = w.brains = 0;
    if (!this.on) return 0;
    this.time += dt;
    this.crewFiredAgo += dt;
    this.holding = ctx.hold;
    this.takeCrew(ctx.crew);
    // The tanks' smoke gone thin.
    for (let k = this.smoke.length - 1; k >= 0; k--) if (this.time - this.smoke[k].laidAt >= SMOKE_LIFE) this.smoke.splice(k, 1);
    // The commander's orders (F5.23): followers' places move with the crew's tank; a carrier drops its order.
    keepOrders(this.units, this.units[0]);
    this.arrive();
    this.look(ctx);
    this.spot(dt);
    this.think(dt);
    // The trees, round-robin, each about four times a second, at most TANK_AI.trees a step.
    for (const u of this.units) if (u.present && u.ai) u.treeIn -= dt;
    for (let n = 0; n < MAX_FIGHT && w.trees < TANK_AI.trees; n++) {
      // Team 0's and team 1's tanks in turn (0, 5, 1, 6...), the other team first each next round
      // (5, 0, 6, 1...): a tree ticked first in a step can act first, and with team 0 always
      // first it won about 60% of headless matches at 4 a side.
      const c = this.treeCursor;
      this.treeCursor = (this.treeCursor + 1) % MAX_FIGHT;
      if (this.treeCursor === 0) this.treeSide ^= 1;
      const u = this.units[(c >> 1) + ((c & 1) ^ this.treeSide) * MAX_SIDE];
      if (!u.present || !u.ai || u.treeIn > 0) continue;
      u.treeIn += TANK_AI.treeEvery;
      if (u.treeIn < 0) u.treeIn = 0;
      this.sizeUp(u);
      this.ctx.u = u;
      this.ctx.branch = '';
      TANK_TREE.tick(this.ctx);
      u.branch = this.ctx.branch;
      w.trees++;
    }
    this.replanCarriers(dt);
    this.plan();
    // Each team first on alternate steps, so neither always fires or moves first.
    this.flip = !this.flip;
    for (let n = 0; n < MAX_UNITS; n++) {
      const u = this.units[n >= MAX_FIGHT ? n : this.flip ? (n + MAX_SIDE) % MAX_FIGHT : n];
      if (u.present && u.ai) this.fight(u, dt, ctx, out);
    }
    for (const u of this.tanks) if (u.present && u.ai) this.move(u, dt);
    for (const shot of this.smokeShots) out.push(shot);
    this.smokeShots.length = 0;
    return out.length;
  }

  /** The players' tank where it is now. */
  private takeCrew(crew: Readonly<FightCrew>): void {
    const u = this.units[0];
    if (u.ai || !u.present) return;
    u.x = crew.x;
    u.z = crew.z;
    u.heading = crew.heading;
    u.speed = crew.speed;
    u.turret = crew.turretYaw;
    u.moving = Math.abs(crew.speed) > 0.3;
    u.firedAgo = Math.min(crew.firedAgo, this.crewFiredAgo);
    if (u.alive && !crew.alive) {
      u.alive = false;
      this.version++;
    }
  }

  // --- what the tree's actions do -------------------------------------------------

  /** Halt, turning to face `face` (NaN: as it is). */
  halt(u: AiTank, face: number): typeof SUCCESS {
    u.intent = HALT;
    u.face = face;
    return SUCCESS;
  }

  /** The way to tank `u`'s target, or NaN. */
  targetHeading(u: AiTank): number {
    const t = this.units[u.target];
    if (!t) return NaN;
    return headingTo(u.x, u.z, t.x, t.z);
  }

  /** Back off from an unseen shooter: reverse a few seconds, the turret on the flash. */
  backOff(u: AiTank): typeof RUNNING {
    u.intent = REVERSE;
    u.face = NaN;
    return RUNNING;
  }

  /** Whether the tank fights where it is: one following the crew breaks off beyond breakOff from its place. */
  fightsHere(u: AiTank): boolean {
    if (u.order) return true;
    // Going for a flag (or after its carrier), it halts only for an enemy close by; one further off it drives on
    // past. In its last stretch it rushes in, firing on the move.
    // Near their farm a taker halts to fight what it sees (a runner never does).
    if (this.pushes(u) && !(u.job.kind === 'take' && u.persona !== 'runner' && this.nearTheirFlag(u, TANK_AI.takerFights))) return false;
    if (u.job.kind !== 'follow') return true;
    return dist(u.job.x - u.x, u.job.z - u.z) < ALLY.breakOff;
  }

  /** Whether tank `u` is within `within` m of the other team's flag's home (capture the flag). */
  nearTheirFlag(u: Readonly<AiTank>, within: number): boolean {
    if (within <= 0 || !this.flags) return false;
    const o = 1 - u.team;
    return dist(this.flags.homeX[o] - u.x, this.flags.homeZ[o] - u.z) < within;
  }

  /** Whether tank `u` drives on past enemies rather than halting to fight: going for a flag, or a runner on any job but defending. */
  pushes(u: Readonly<AiTank>): boolean {
    return (
      PUSHES[u.job.kind] === true || (u.persona === 'runner' && u.job.kind !== 'defend' && u.job.kind !== 'hold' && u.job.kind !== 'none')
    );
  }

  /** Whether tank `u` is in the last stretch to a flag (or its carrier): it drives on in, firing on the move. */
  rushing(u: AiTank): boolean {
    return PUSHES[u.job.kind] === true && !u.order && dist(u.job.x - u.x, u.job.z - u.z) < TANK_AI.rush;
  }

  /** A fighting position within coverReach, not where it is already, and not a friend's: its index, or -1. */
  private coverOf(u: AiTank): number {
    let best = -1;
    let bestD: number = TANK_AI.coverReach * (u.persona === 'defender' ? PERSONA_TREE.defenderCover : 1);
    for (let p = 0; p < this.positions.length; p++) {
      const pos = this.positions[p];
      const d = dist(pos.x - u.x, pos.z - u.z);
      if (d >= bestD) continue;
      let friend = false;
      for (const f of this.units)
        if (f !== u && f.present && f.alive && f.team === u.team && dist(f.x - pos.x, f.z - pos.z) < 8) friend = true;
      if (friend) continue;
      best = p;
      bestD = d;
    }
    return best;
  }

  coverNear(u: AiTank): boolean {
    const p = this.coverOf(u);
    return p >= 0 && dist(this.positions[p].x - u.x, this.positions[p].z - u.z) > TANK_AI.arrive;
  }

  /** Drive straight into the nearest cover. */
  intoCover(u: AiTank): typeof RUNNING {
    const p = this.coverOf(u);
    const pos = this.positions[p];
    u.intent = DIRECT;
    u.goalX = pos.x;
    u.goalZ = pos.z;
    u.face = pos.heading;
    return RUNNING;
  }

  // --- sizing up and tactics (docs/tank-tactics.md) --------------------------------

  /** The way tank `u` faces halted in a fight: its front to the enemy most dangerous to it, else to its target. */
  faceHeading(u: AiTank): number {
    const e = u.threat >= 0 ? this.units[u.threat] : null;
    if (e?.present && e.alive && tacticsSwitch.on) return headingTo(u.x, u.z, e.x, e.z);
    return this.targetHeading(u);
  }

  /** What tank `v`'s gun sees of tank `t` now. */
  private seenOf(v: number, t: number): Seen {
    return VIEWS[this.view[v * MAX_UNITS + t]];
  }

  /** Whether `e` has its gun on `u`: laying on it (an AI tank or gun), or the players' turret pointing at it. */
  private onMe(e: Readonly<AiTank>, u: Readonly<AiTank>): boolean {
    if (e.ai) return e.tracking && e.target === u.id;
    return aspectOf(e.x, e.z, e.heading + e.turret, u.x, u.z) < ON_ME;
  }

  /** How dangerous `v`'s gun is to `t` from where they stand (tank-tactics.ts killChance); a gun's shield is small but any hit puts it out. */
  private danger(v: Readonly<AiTank>, t: Readonly<AiTank>): number {
    const seen = this.seenOf(v.id, t.id);
    if (seen === 'none') return 0;
    const r = dist(t.x - v.x, t.z - v.z);
    if (t.gun) {
      const far = r / TACTICS.halfAt;
      return GUN_SHOWN / (1 + far * far);
    }
    const aspect = aspectOf(t.x, t.z, t.heading, v.x, v.z);
    const turretAspect = aspectOf(t.x, t.z, t.heading + t.turret, v.x, v.z);
    return killChance(seen, aspect, turretAspect, r) * (v.gun ? TACTICS.gunThreat : 1);
  }

  /**
   * Tank `u` sizes up its fight before its tree is asked: its edge (its
   * chance against its target, with friends laid on it too, against the
   * chance of the enemy laid on it), the enemy most dangerous to it, and,
   * with no tactic under way, what to do about it (choose).
   */
  private sizeUp(u: AiTank): void {
    u.threat = -1;
    if (!u.alive || u.gun) return;
    const t = u.target >= 0 ? this.units[u.target] : null;
    let mine = 0;
    if (t?.present && t.alive) {
      mine = this.danger(u, t);
      for (const f of this.units)
        if (f !== u && f.ai && f.present && f.alive && f.team === u.team && f.tracking && f.target === t.id)
          mine += TACTICS.friendShare * this.danger(f, t);
    }
    let theirs = 0;
    let worst = 0;
    for (const e of this.units) {
      if (!e.present || !e.alive || e.team === u.team) continue;
      // Only an enemy it knows of (its target, or one spotted), with its gun on it.
      if (e !== t && this.spotted[u.id * MAX_UNITS + e.id] < TANK_AI.known) continue;
      if (!this.onMe(e, u)) continue;
      let k = this.danger(e, u);
      if (Math.abs(e.speed) > STANDING) k *= TACTICS.movingThreat;
      theirs += k;
      if (k > worst) {
        worst = k;
        u.threat = e.id;
      }
    }
    u.edge = theirs > 0 ? Math.min(99, mine / theirs) : 99;
    const busy = u.pullFor > 0 || u.shiftFor > 0 || u.flankFor > 0;
    if (busy) {
      // Shot at hard on its way round, it gives up going round and thinks again.
      if (u.flankFor > 0 && u.edge < byNerve(TACTICS.pull, u.nerve)) this.endFlank(u);
      else return;
    }
    if (u.tactic !== 'low') u.tactic = 'none';
    u.coverPos = -1;
    if (u.tracking && t && !u.order && !u.carrying && !u.atFlag && this.fightsHere(u)) this.choose(u, t, theirs > 0);
  }

  /** What tank `u`, in sight of its target `t`, does about the fight it has sized up: fight here, better cover, go round, drop back and come up elsewhere, or pull back. */
  private choose(u: AiTank, t: AiTank, underFire: boolean): void {
    u.tactic = 'fight';
    if (!tacticsSwitch.on || this.holding || u.immobile || this.pushes(u)) return;
    // A friend going round its target's side: it holds the enemy's eye.
    const bait = this.flanker[t.id] >= 0 && this.flanker[t.id] !== u.id;
    const nerve = u.nerve + (bait ? TACTICS.baitNerve : 0);
    const hit = u.hitAgo < TACTICS.hitFor;
    const pullAt = byNerve(TACTICS.pull, nerve) + (hit ? TACTICS.hitPull : 0);
    if (underFire && u.edge < pullAt && u.pullRest <= 0 && this.startPull(u, hit)) return;
    if (underFire && u.edge < byNerve(TACTICS.hold, nerve)) {
      // Hull-down to it already, cover can't do better.
      if (this.seenOf(t.id, u.id) !== 'turret') {
        const p = this.betterCover(u, t, nerve);
        if (p >= 0) {
          u.coverPos = p;
          u.tactic = 'cover';
          return;
        }
      }
      if (this.startFlank(u, t, nerve)) return;
      // Nothing better to be had: a warier tank goes; a bolder one stays and fights it out.
      if (nerve < 0.5 && u.pullRest <= 0 && this.startPull(u, hit)) return;
    }
    // Bait and flank: with the enemy's gun on a friend, it may go round its side.
    if (this.startFlank(u, t, nerve)) return;
    // Shoot and move: enough shots from here while the enemy can see it.
    if (
      !bait &&
      u.shiftRest <= 0 &&
      u.shotsHere >= Math.round(byNerve(TACTICS.shotsHere, nerve)) &&
      underFire &&
      this.seenOf(t.id, u.id) !== 'none' &&
      this.startShift(u, t)
    )
      return;
  }

  /** A fighting position for better cover from `t`: within reach by its nerve, facing it, not much nearer it, and not a friend's; its index or -1. */
  private betterCover(u: AiTank, t: AiTank, nerve: number): number {
    if (!tacticsSwitch.cover) return -1;
    const reach = byNerve(TACTICS.coverReach, nerve);
    const now = dist(t.x - u.x, t.z - u.z);
    let best = -1;
    let bestD = reach;
    for (let p = 0; p < this.positions.length; p++) {
      const pos = this.positions[p];
      const d = dist(pos.x - u.x, pos.z - u.z);
      if (d >= bestD || d <= TANK_AI.arrive) continue;
      if (Math.abs(wrapAngle(headingTo(pos.x, pos.z, t.x, t.z) - pos.heading)) > TACTICS.coverFacing) continue;
      if (dist(t.x - pos.x, t.z - pos.z) < now - TACTICS.coverCloser) continue;
      if (this.friendAt(u, pos.x, pos.z, 8)) continue;
      best = p;
      bestD = d;
    }
    return best;
  }

  /** Whether a friend of `u` (not `u`) is within `within` m of (x, z). */
  private friendAt(u: Readonly<AiTank>, x: number, z: number, within: number): boolean {
    for (const f of this.units) if (f !== u && f.present && f.alive && f.team === u.team && dist(f.x - x, f.z - z) < within) return true;
    return false;
  }

  /** Whether a tank can stand at (x, z): no wall, house, deep water or map's edge. */
  private standable(x: number, z: number): boolean {
    // Never into water it would have to wade: a tactic's leg is a straight line, and a river off a ford stops it there.
    return !allyBlocked(x, z) && !hardBlocked(x, z) && waterDepth(x, z) <= TANK_AI.wade;
  }

  /**
   * Whether the straight way from (x, z) to (gx, gz) is clear for tank `u`
   * to drive or back along, looked at every WAY_STEP m: no wall, deep water
   * or other hull (a wreck or a friend) on it. A hull beside its start that
   * the way leads away from doesn't count.
   */
  private clearLine(u: Readonly<AiTank>, x: number, z: number, gx: number, gz: number): boolean {
    const d = dist(gx - x, gz - z);
    if (d < 1e-6) return this.standable(gx, gz);
    const dx = (gx - x) / d;
    const dz = (gz - z) / d;
    for (let k = WAY_STEP; ; k += WAY_STEP) {
      const at = Math.min(k, d);
      const px = x + dx * at;
      const pz = z + dz * at;
      if (!this.standable(px, pz)) return false;
      for (const o of this.units) {
        if (o === u || !o.present || dist(o.x - px, o.z - pz) >= LEG_CLEAR) continue;
        if (dist(o.x - x, o.z - z) < LEG_CLEAR && (o.x - x) * dx + (o.z - z) * dz <= 0) continue;
        return false;
      }
      if (at >= d) return true;
    }
  }

  /** Into fighting position `p`: backing if it lies behind (its front kept to the enemy), else straight. */
  intoPosition(u: AiTank, p: number): typeof RUNNING {
    const pos = this.positions[p];
    const face = this.faceHeading(u);
    const toward = Number.isNaN(face) ? u.heading : face;
    const ahead = (pos.x - u.x) * -Math.sin(toward) + (pos.z - u.z) * -Math.cos(toward);
    u.intent = ahead < 0 ? BACK_TO : DIRECT;
    u.goalX = pos.x;
    u.goalZ = pos.z;
    u.face = face;
    return RUNNING;
  }

  /**
   * Go round `t`'s side: with its gun on a friend of `u`'s (the bait) and
   * `u` bold enough, or alone if bolder still and `t` isn't laid on `u`;
   * only while `t` shows `u` its front or only its turret, one tank at a
   * time. Sets the leg's goal; whether it went.
   */
  private startFlank(u: AiTank, t: AiTank, nerve: number): boolean {
    if (!tacticsSwitch.flank) return false;
    if (u.flankRest > 0 || t.gun || !t.alive || this.flanker[t.id] >= 0 || this.onMe(t, u)) return false;
    const r = dist(t.x - u.x, t.z - u.z);
    if (r > TACTICS.flankReach) return false;
    const held = t.ai ? t.tracking && t.target >= 0 && this.units[t.target].team === u.team : false;
    if (nerve < (held ? TACTICS.flankNerve : TACTICS.soloFlank)) return false;
    const aspect = aspectOf(t.x, t.z, t.heading, u.x, u.z);
    if (aspect >= TACTICS.flankAspect && this.seenOf(u.id, t.id) !== 'turret') return false;
    // Off its nose on the side `u` is on, at a range it fights from.
    const fx = -Math.sin(t.heading);
    const fz = -Math.cos(t.heading);
    const side = (u.x - t.x) * Math.cos(t.heading) - (u.z - t.z) * Math.sin(t.heading) >= 0 ? 1 : -1;
    const R = Math.max(TACTICS.flankRange[0], Math.min(TACTICS.flankRange[1], r));
    const c = Math.cos(TACTICS.flankBearing);
    const s = Math.sin(TACTICS.flankBearing) * side;
    const px = t.x + R * (c * fx + s * Math.cos(t.heading));
    const pz = t.z + R * (c * fz - s * Math.sin(t.heading));
    const d = dist(px - u.x, pz - u.z);
    if (d < 2 * TANK_AI.arrive) return false;
    for (const share of FLANK_SHARES) {
      const k = Math.min(1, (TACTICS.flankLeg * share) / d);
      const gx = u.x + (px - u.x) * k;
      const gz = u.z + (pz - u.z) * k;
      if (!this.clearLine(u, u.x, u.z, gx, gz) || this.friendAt(u, gx, gz, TANK_AI.keepApart)) continue;
      u.flankOn = t.id;
      u.flankX = gx;
      u.flankZ = gz;
      u.flankFor = TACTICS.flankFor;
      u.foeX = t.x;
      u.foeZ = t.z;
      u.tactic = 'flank';
      this.flanker[t.id] = u.id;
      return true;
    }
    return false;
  }

  /** On its way round: until it sees the enemy's side, gets there or runs out of time. */
  flank(u: AiTank): typeof SUCCESS | typeof RUNNING {
    const t = u.flankOn >= 0 ? this.units[u.flankOn] : null;
    if (!t?.present || !t.alive) {
      this.endFlank(u);
      return this.halt(u, NaN);
    }
    if (this.seesNow(u, t.id)) {
      u.foeX = t.x;
      u.foeZ = t.z;
      if (aspectOf(t.x, t.z, t.heading, u.x, u.z) >= TACTICS.flankDone) {
        // Round its side: halt and fire.
        this.endFlank(u);
        return this.halt(u, headingTo(u.x, u.z, t.x, t.z));
      }
    }
    if (dist(u.flankX - u.x, u.flankZ - u.z) <= TANK_AI.arrive) {
      this.endFlank(u);
      return this.halt(u, headingTo(u.x, u.z, t.x, t.z));
    }
    u.intent = DIRECT;
    u.goalX = u.flankX;
    u.goalZ = u.flankZ;
    u.face = headingTo(u.flankX, u.flankZ, t.x, t.z);
    return RUNNING;
  }

  private endFlank(u: AiTank): void {
    if (u.flankOn >= 0 && this.flanker[u.flankOn] === u.id) this.flanker[u.flankOn] = -1;
    u.flankOn = -1;
    u.flankFor = 0;
    u.flankRest = TACTICS.flankRest;
    u.tactic = 'none';
    u.treeIn = 0;
  }

  /** Tank `i` is out of the fight or new: nobody goes round it, and it goes round nobody. */
  private freeFlanker(i: number): void {
    this.flanker[i] = -1;
    const u = this.units[i];
    if (u && u.flankOn >= 0 && this.flanker[u.flankOn] === i) this.flanker[u.flankOn] = -1;
    if (u) {
      u.flankOn = -1;
      u.flankFor = 0;
    }
  }

  /**
   * Shoot and move: drop back out of `t`'s sight and come up elsewhere, at a
   * free fighting position near facing it, else as far along to one side
   * (whichever has room, the side drawn first). Whether it went.
   */
  private startShift(u: AiTank, t: AiTank): boolean {
    if (!tacticsSwitch.shift) return false;
    const h = headingTo(u.x, u.z, t.x, t.z);
    const fx = -Math.sin(h);
    const fz = -Math.cos(h);
    const bx = u.x - fx * TACTICS.shiftBack;
    const bz = u.z - fz * TACTICS.shiftBack;
    if (!this.clearLine(u, u.x, u.z, bx, bz)) return false;
    let ux = NaN;
    let uz = NaN;
    let bestD: number = TACTICS.shiftReach;
    for (const pos of this.positions) {
      const d = dist(pos.x - u.x, pos.z - u.z);
      if (d >= bestD || d < TACTICS.spot) continue;
      if (Math.abs(wrapAngle(headingTo(pos.x, pos.z, t.x, t.z) - pos.heading)) > TACTICS.coverFacing) continue;
      if (this.friendAt(u, pos.x, pos.z, TANK_AI.keepApart) || !this.clearLine(u, bx, bz, pos.x, pos.z)) continue;
      ux = pos.x;
      uz = pos.z;
      bestD = d;
    }
    if (Number.isNaN(ux)) {
      const first = this.random() < 0.5 ? 1 : -1;
      for (const side of [first, -first]) {
        const x = u.x + Math.cos(h) * side * TACTICS.shiftSide;
        const z = u.z - Math.sin(h) * side * TACTICS.shiftSide;
        if (this.friendAt(u, x, z, TANK_AI.keepApart) || !this.clearLine(u, bx, bz, x, z)) continue;
        ux = x;
        uz = z;
        break;
      }
    }
    if (Number.isNaN(ux)) return false;
    u.backX = bx;
    u.backZ = bz;
    u.shiftX = ux;
    u.shiftZ = uz;
    u.shiftStage = 1;
    u.shiftFor = TACTICS.shiftFor;
    u.shiftBackFor = TACTICS.shiftBackFor;
    u.foeX = t.x;
    u.foeZ = t.z;
    u.shotsHere = 0;
    u.tactic = 'shift';
    return true;
  }

  /** Dropping back, then coming up at its new place facing the enemy. */
  shift(u: AiTank): typeof SUCCESS | typeof RUNNING {
    const face = headingTo(u.x, u.z, u.foeX, u.foeZ);
    if (u.shiftStage === 1) {
      if (u.shiftBackFor > 0 && dist(u.backX - u.x, u.backZ - u.z) > TANK_AI.arrive) {
        u.intent = BACK_TO;
        u.goalX = u.backX;
        u.goalZ = u.backZ;
        u.face = face;
        return RUNNING;
      }
      u.shiftStage = 2;
    }
    if (dist(u.shiftX - u.x, u.shiftZ - u.z) <= TANK_AI.arrive) {
      u.shiftFor = 0;
      u.shiftStage = 0;
      u.shiftRest = TACTICS.shiftRest;
      u.tactic = 'none';
      return this.halt(u, face);
    }
    u.intent = DIRECT;
    u.goalX = u.shiftX;
    u.goalZ = u.shiftZ;
    u.face = headingTo(u.shiftX, u.shiftZ, u.foeX, u.foeZ);
    return RUNNING;
  }

  /**
   * Pull back from the enemy most dangerous to it (or its target): backing
   * away, its front to it, as far as its nerve says (less if a wall is in
   * the way), under smoke if it was just hit. Whether it went.
   */
  private startPull(u: AiTank, hit: boolean): boolean {
    if (!tacticsSwitch.pull) return false;
    const e = this.units[u.threat >= 0 ? u.threat : u.target];
    if (!e) return false;
    const away = dist(u.x - e.x, u.z - e.z) || 1;
    const far = byNerve(TACTICS.pullBack, u.nerve);
    // Straight away from it, else a little to either side, the furthest that is clear.
    for (let k = 0; k < PULL_SHARES.length * PULL_TURNS.length; k++) {
      const share = PULL_SHARES[Math.floor(k / PULL_TURNS.length)];
      const turn = PULL_TURNS[k % PULL_TURNS.length];
      const c = Math.cos(turn);
      const sn = Math.sin(turn);
      const ax = ((u.x - e.x) * c - (u.z - e.z) * sn) / away;
      const az = ((u.x - e.x) * sn + (u.z - e.z) * c) / away;
      const gx = u.x + ax * far * share;
      const gz = u.z + az * far * share;
      if (!this.clearLine(u, u.x, u.z, gx, gz)) continue;
      u.pullX = gx;
      u.pullZ = gz;
      u.pullFor = TACTICS.pullFor;
      u.foeX = e.x;
      u.foeZ = e.z;
      u.tactic = 'pull back';
      u.shotsHere = 0;
      if (hit) this.laySmoke(u, e.x, e.z);
      return true;
    }
    return false;
  }

  /** Backing away to where it pulls back to, front to the enemy. */
  pullBack(u: AiTank): typeof SUCCESS | typeof RUNNING {
    const face = headingTo(u.x, u.z, u.foeX, u.foeZ);
    if (dist(u.pullX - u.x, u.pullZ - u.z) <= TANK_AI.arrive) {
      this.endPull(u);
      return this.halt(u, face);
    }
    u.intent = BACK_TO;
    u.goalX = u.pullX;
    u.goalZ = u.pullZ;
    u.face = face;
    return RUNNING;
  }

  private endPull(u: AiTank): void {
    u.pullFor = 0;
    u.lowFor = TACTICS.lowFor;
    u.pullRest = TACTICS.pullRest;
    u.tactic = 'low';
  }

  /** AI tank `i` fires a smoke bomb towards tank `at` now, if it has one left and is ready (the test hook); whether it did. The shot goes out with the next step's. */
  fireSmoke(i: number, at: number): boolean {
    const u = this.units[i];
    const t = this.units[at];
    if (!this.on || !u?.present || !u.alive || !u.ai || u.gun || !t?.present) return false;
    const left = u.smokeLeft;
    this.laySmoke(u, t.x, t.z);
    return u.smokeLeft < left;
  }

  /** Its smoke mortar: one bomb towards (ex, ez), at most half way, if it has one left and is ready. */
  private laySmoke(u: AiTank, ex: number, ez: number): void {
    if (!tacticsSwitch.smoke || u.smokeLeft <= 0 || u.smokeRest > 0) return;
    const d = dist(ex - u.x, ez - u.z) || 1;
    const reach = Math.min(TACTICS.smokeOut, d / 2);
    const x = u.x + ((ex - u.x) / d) * reach;
    const z = u.z + ((ez - u.z) / d) * reach;
    const y = driveHeight(x, z);
    // It lands (and starts to grow) once the bomb gets there.
    this.smoke.push({ x, y, z, laidAt: this.time + TACTICS.smokeFlight });
    while (this.smoke.length > SMOKE.max) this.smoke.shift();
    u.smokeLeft--;
    u.smokeRest = TACTICS.smokeRest;
    this.smokeShots.push({
      by: u.id,
      at: u.id,
      from: [u.x, driveHeight(u.x, u.z) + TANK_SILHOUETTE.height, u.z],
      to: [x, y, z],
      hit: false,
      result: 'smoke',
      flight: TACTICS.smokeFlight,
      range: reach,
    });
  }

  /** The tactics' clocks, each step. */
  private tacticClocks(u: AiTank, dt: number): void {
    u.hitAgo += dt;
    if (u.wreckShy > 0) u.wreckShy -= dt;
    if (u.smokeRest > 0) u.smokeRest -= dt;
    if (u.flankRest > 0) u.flankRest -= dt;
    if (u.shiftRest > 0) u.shiftRest -= dt;
    if (u.pullRest > 0) u.pullRest -= dt;
    if (u.lowFor > 0) {
      u.lowFor -= dt;
      if (u.lowFor <= 0 && u.tactic === 'low') u.tactic = 'none';
    }
    if (u.flankFor > 0) {
      u.flankFor -= dt;
      if (u.flankFor <= 0) this.endFlank(u);
    }
    if (u.shiftFor > 0) {
      u.shiftFor -= dt;
      if (u.shiftBackFor > 0) u.shiftBackFor -= dt;
      if (u.shiftFor <= 0) {
        u.shiftStage = 0;
        u.shiftRest = TACTICS.shiftRest;
        u.tactic = 'none';
      }
    }
    if (u.pullFor > 0) {
      u.pullFor -= dt;
      if (u.pullFor <= 0) this.endPull(u);
    }
    // Out of the fight (knocked out, an order, carrying a flag): every tactic dropped.
    if (!u.alive || u.order || u.carrying || u.atFlag) {
      if (u.flankFor > 0) this.endFlank(u);
      u.shiftFor = u.pullFor = u.lowFor = 0;
      u.shiftStage = 0;
      u.tactic = 'none';
    }
  }

  /** Go to the job's place by its trip, in bounds; there, halt facing its way. */
  doJob(u: AiTank, job: Job): typeof SUCCESS | typeof RUNNING {
    const d = dist(job.x - u.x, job.z - u.z);
    if (d <= TANK_AI.arrive) return this.halt(u, job.heading);
    if (u.tripKey !== job.key) {
      u.wantsPlan = true;
      // Until the trip is planned it drives straight at the place.
      u.intent = DIRECT;
      u.goalX = job.x;
      u.goalZ = job.z;
      u.face = job.heading;
      return RUNNING;
    }
    if (u.haltFor > 0) {
      // A bound: halted, watching ahead.
      u.intent = HALT;
      u.face = NaN;
      return RUNNING;
    }
    u.intent = DRIVE;
    u.face = job.heading;
    return RUNNING;
  }

  // --- each step --------------------------------------------------------------------

  /** Shells that have got there. */
  private arrive(): void {
    for (const a of this.arrivals) {
      const shot = a.shot;
      if (!shot || this.time < a.at) continue;
      a.shot = null;
      const t = this.units[shot.at];
      // A wreck hit again burns out (capture the flag; FightSetup.wreckShots).
      if (t && shot.hit && this.wreckShots && this.isWreck(t)) t.hitAgain = true;
      if (!t?.present || !t.alive) continue;
      // A shell landing near it from someone it hasn't spotted: it backs off from the flash.
      if (t.ai && this.spotted[t.id * MAX_UNITS + shot.by] < 1) {
        const near = shot.hit || dist(shot.to[0] - t.x, shot.to[2] - t.z) < TANK_AI.nearMiss;
        if (near && t.wary <= 0 && !t.immobile && !t.gun) {
          t.alarmX = shot.from[0];
          t.alarmZ = shot.from[2];
          t.wary = TANK_AI.waryFor * (t.persona === 'defender' ? PERSONA_TREE.defenderWary : 1);
          t.backing = t.persona === 'hunter' ? 0 : TANK_AI.reverseFor * (t.persona === 'defender' ? PERSONA_TREE.defenderWary : 1);
          t.treeIn = 0;
        }
      }
      if (!t.ai) {
        if (shot.hit) this.crewHits.push(shot);
        continue;
      }
      if (shot.result === 'out') this.knockOut(t, shot.by);
      else if (shot.result === 'tracked' && !t.immobile) {
        t.immobile = true;
        this.version++;
      }
      // Hit and still in the fight (docs/tank-tactics.md, "Smoke when hit"): it thinks again at once, may pull back
      // straight away under smoke, and with a track off smokes where it stands.
      if (shot.hit && t.alive && !t.gun && tacticsSwitch.on) {
        t.hitAgo = 0;
        t.pullRest = 0;
        t.treeIn = 0;
        const by = this.units[shot.by];
        if (t.immobile && by) this.laySmoke(t, by.x, by.z);
      }
    }
  }

  private knockOut(t: AiTank, by: number): void {
    this.freeFlanker(t.id);
    t.alive = false;
    t.by = by;
    t.tracking = false;
    t.target = -1;
    t.speed = 0;
    t.moving = false;
    const killer = this.units[by];
    if (killer) killer.kills++;
    this.version++;
  }

  /** Whether tank `u` has tank `t` (an id, -1 none) in view now. */
  private seesNow(u: AiTank, t: number): boolean {
    return t >= 0 && this.view[u.id * MAX_UNITS + t] !== VIEW_NONE;
  }

  private send(shot: FightShot): void {
    // A free slot, else the one landing soonest.
    let slot = this.arrivals[0];
    for (const a of this.arrivals) {
      if (a.shot === null) {
        slot = a;
        break;
      }
      if (a.at < slot.at) slot = a;
    }
    slot.at = this.time + shot.flight;
    slot.shot = shot;
  }

  /**
   * The round-robin looks: each pair of tanks on opposite sides in turn,
   * team 0's look then team 1's back (so neither side looks first), skipping
   * pairs out of range or out of the fight at no cost, until the step's
   * sight lines are spent.
   */
  private look(ctx: Readonly<FightContext>): void {
    const total = LOOK_VIEWER.length;
    let lines = 0;
    for (let n = 0; n < total && lines + 2 <= TANK_AI.lines; n++) {
      const q = this.cursor;
      this.cursor = (this.cursor + 1) % total;
      const v = this.units[LOOK_VIEWER[q]];
      const t = this.units[LOOK_TARGET[q]];
      const p = v.id * MAX_UNITS + t.id;
      if (!v.present || !v.ai) continue;
      if (!v.alive || !t.present || !t.alive) {
        this.view[p] = VIEW_NONE;
        continue;
      }
      // No further than the weather lets it see, or a flash carries (F5.11).
      if (dist(t.x - v.x, t.z - v.z) > seeRange(TANK_AI.spotRange, t.firedAgo < SPOTTING.firedFor)) {
        this.view[p] = VIEW_NONE;
        continue;
      }
      lines += this.lookAt(v, t, p, ctx);
    }
    this.work.lines = lines;
  }

  /** Tank v looks for tank t; returns the sight lines it took. */
  private lookAt(v: AiTank, t: AiTank, p: number, ctx: Readonly<FightContext>): number {
    this.eyeAt[0] = v.x;
    this.eyeAt[1] = driveHeight(v.x, v.z) + (v.gun ? AI_GUN.eye : TANK_AI.eye);
    this.eyeAt[2] = v.z;
    const ground = driveHeight(t.x, t.z);
    this.toAt[0] = t.x;
    this.toAt[2] = t.z;
    if (t.gun) {
      // A gun dug in shows only its shield: never more than a turret would.
      this.toAt[1] = ground + AI_GUN.shows;
      this.view[p] = this.open(ctx) ? VIEW_TURRET : VIEW_NONE;
      return 1;
    }
    this.toAt[1] = ground + HULL_SIGHT;
    if (this.open(ctx)) {
      this.view[p] = VIEW_FULL;
      return 1;
    }
    this.toAt[1] = ground + TANK_SILHOUETTE.height - 0.3;
    this.view[p] = this.open(ctx) ? VIEW_TURRET : VIEW_NONE;
    return 2;
  }

  private open(ctx: Readonly<FightContext>): boolean {
    return (
      !groundBlocks(this.eyeAt, this.toAt) &&
      !obstaclesBlock(this.eyeAt, this.toAt) &&
      ctx.clear(this.eyeAt, this.toAt) &&
      // The tanks' own smoke (docs/tank-tactics.md); the page's smoke check (ctx.clear) holds it too, once laid there.
      (this.smoke.length === 0 || !smokeBlocks(this.smoke, this.time, this.eyeAt, this.toAt))
    );
  }

  /** Spotting from each pair's last look, as the battery's (F3.10), each team at its own skill. */
  private spot(dt: number): void {
    const s = this.situation;
    const alert = this.shotsFired > 0;
    for (const v of this.units) {
      if (!v.present || !v.ai || !v.alive) continue;
      const skill = v.team === 0 ? SKILL[this.tuning.skill].spot : this.tuning.spot;
      for (const t of this.units) {
        if (!t.present || t.team === v.team) continue;
        const i = v.id * MAX_UNITS + t.id;
        const view = VIEWS[this.view[i]];
        if (view !== 'none' && t.alive && this.spotted[i] < 1) {
          s.range = dist(t.x - v.x, t.z - v.z);
          s.view = view;
          s.moving = Math.abs(t.speed) > SPOTTING.movingSpeed;
          s.fired = t.firedAgo < SPOTTING.firedFor;
          s.alert = alert;
          s.driving = v.moving;
          this.spotted[i] = Math.min(1, this.spotted[i] + spotRate(s, skill) * (t.carrying ? TANK_AI.carrierSpot : 1) * dt);
        } else if (view === 'none') {
          this.spotted[i] = Math.max(0, this.spotted[i] - SPOTTING.forget * dt);
        }
      }
    }
  }

  /** The brains: both watch every step; one thinks a step, each every TEAM_AI.every s. */
  private think(dt: number): void {
    // The players' tank taking jobs (the AI crewmate drives) is one of the team like the rest, not a crew to plan round.
    const crew = !this.units[0].ai && !this.units[0].jobs && this.units[0].present ? 0 : -1;
    if (this.brains[0].thinkIn - dt <= 0 || this.brains[1].thinkIn - dt <= 0) this.markKnown();
    for (let t = 0; t < 2; t++) {
      const b = this.brains[t];
      b.watch(dt, this.tanks, this.stance[t]);
      b.thinkIn -= dt;
    }
    for (let n = 0; n < 2; n++) {
      const t = (this.brainTurn + n) % 2;
      const b = this.brains[t];
      if (b.thinkIn > 0) continue;
      b.thinkIn += TEAM_AI.every;
      if (b.thinkIn < 0) b.thinkIn = 0;
      b.think(this.tanks, this.stance[t], t === 0 ? crew : -1, this.flags);
      // Both brains fall due on the same step each round and only one thinks a step: the
      // other team leads the next round, so neither always thinks a step ahead (before,
      // team 0 always did, worth about 60% of headless matches at 4 a side).
      if (t !== this.brainTurn) this.brainTurn = t;
      this.work.brains++;
      break;
    }
  }

  /** Each tank: whether the other team knows of it (any of its tanks has it spotted at least TANK_AI.known). */
  private markKnown(): void {
    for (const e of this.tanks) {
      e.known = false;
      if (!e.present || !e.alive) continue;
      for (const v of this.units) {
        if (v.present && v.alive && v.team !== e.team && this.spotted[v.id * MAX_UNITS + e.id] >= TANK_AI.known) {
          e.known = true;
          break;
        }
      }
    }
  }

  /** Trips for the tanks waiting for one, at most TANK_AI.plans a step. */
  private plan(): void {
    // The wrecks shut the stretches they stand on (docs/tank-collisions.md).
    if (this.planner) {
      let n = 0;
      for (let i = 0; i < MAX_FIGHT && n < MAX_WRECKS; i++) {
        const o = this.units[i];
        if (!o.present || o.alive) continue;
        this.planner.wreckX[n] = o.x;
        this.planner.wreckZ[n] = o.z;
        n++;
      }
      this.planner.wrecks = n;
    }
    for (let n = 0; n < MAX_FIGHT && this.work.plans < TANK_AI.plans; n++) {
      const c = this.planCursor;
      this.planCursor = (this.planCursor + 1) % MAX_FIGHT;
      const u = this.units[(c >> 1) + (c & 1) * MAX_SIDE];
      if (!u.wantsPlan || !u.present || !u.alive) continue;
      u.wantsPlan = false;
      const job = u.order ?? u.job;
      const carrying = u.carrying && !u.order;
      if (carrying) {
        this.knownEnemy(u.team);
        this.replanIn[u.id] = TANK_AI.carryReplan;
      }
      if (carrying && u.tripKey === job.key && this.planner) {
        // A carrier on its way, planning again: it changes its trip only for another lane, so
        // it keeps its pace (a fresh trip starts across country) when the way it has is still best.
        this.planner.plan(u.x, u.z, job.x, job.z, this.spare, this.threats);
        const now = laneOf(u.trip, u.tripAt, u.x, u.z, job.x, job.z);
        const then = laneOf(this.spare, 0, u.x, u.z, job.x, job.z);
        if (Math.abs(then - now) > TANK_AI.otherLane) {
          const t = u.trip;
          u.trip = this.spare;
          this.spare = t;
          u.tripAt = 0;
        }
        this.work.plans++;
        continue;
      }
      if (this.planner) {
        this.planner.wreckCost = u.wreckShy > 0 ? WRECK_COST * WRECK_SHY_COST : WRECK_COST;
        this.planner.plan(u.x, u.z, job.x, job.z, u.trip, carrying ? this.threats : null);
        this.planner.wreckCost = WRECK_COST;
      } else {
        u.trip.x[0] = job.x;
        u.trip.z[0] = job.z;
        u.trip.speed[0] = ALLY.speed;
        u.trip.count = 1;
      }
      u.tripAt = 0;
      u.tripKey = job.key;
      u.boundLeft = TANK_AI.bound;
      this.work.plans++;
    }
  }

  /**
   * The players' tank's trip to its job (the AI crewmate driving it,
   * docs/ai-driver-jobs.md), into `out`, as an AI tank's is planned: by the
   * road graph, a carrier round the enemy its team knows of. Returns how
   * many points; 0 with no graph or no job.
   */
  planCrew(out: Trip): number {
    const u = this.units[0];
    out.count = 0;
    if (!this.planner || !u.present || u.ai || u.job.kind === 'none') return 0;
    if (u.carrying) this.knownEnemy(u.team);
    // The crew's driver keeps to its planned lines, so they go round walls (road-graph.ts squeeze); an AI tank's own look
    // ahead steers it round, and the fights were balanced without.
    this.planner.squeeze = squeezeBlocked;
    const n = this.planner.plan(u.x, u.z, u.job.x, u.job.z, out, u.carrying ? this.threats : null);
    this.planner.squeeze = null;
    return n;
  }

  /** Carriers on their way home plan again every TANK_AI.carryReplan s, as the enemy they know of moves. */
  private replanCarriers(dt: number): void {
    for (const u of this.tanks) {
      if (!u.present || !u.ai || !u.alive || !u.carrying || u.order || u.wantsPlan || u.tripKey !== u.job.key) continue;
      this.replanIn[u.id] -= dt;
      if (this.replanIn[u.id] <= 0) u.wantsPlan = true;
    }
  }

  /** The nearest live enemy (tank or gun) of tank `u` that its team has spotted at least TANK_AI.known, within `within` m: its id, or -1. */
  nearestKnown(u: Readonly<AiTank>, within: number): number {
    let best = -1;
    let bestD = within;
    for (const e of this.units) {
      if (!e.present || !e.alive || e.team === u.team) continue;
      const d = dist(e.x - u.x, e.z - u.z);
      if (d >= bestD) continue;
      for (const v of this.units) {
        if (v.present && v.alive && v.team === u.team && this.spotted[v.id * MAX_UNITS + e.id] >= TANK_AI.known) {
          best = e.id;
          bestD = d;
          break;
        }
      }
    }
    return best;
  }

  /** The enemy of team `team` known to it, into `threats`: every live tank or gun of the other side any of its tanks has spotted at least TANK_AI.known. */
  private knownEnemy(team: Team): void {
    const th = this.threats;
    th.count = 0;
    for (const e of this.units) {
      if (!e.present || !e.alive || e.team === team || th.count >= MAX_THREATS) continue;
      let known = false;
      for (const v of this.units) {
        if (v.present && v.alive && v.team === team && this.spotted[v.id * MAX_UNITS + e.id] >= TANK_AI.known) {
          known = true;
          break;
        }
      }
      if (!known) continue;
      th.x[th.count] = e.x;
      th.z[th.count] = e.z;
      th.count++;
    }
  }

  /** Tank `u` takes, lays on and fires at the nearest tank of the other side it has spotted and sees. */
  private fight(u: AiTank, dt: number, ctx: Readonly<FightContext>, out: FightShot[]): void {
    u.firedAgo += dt;
    if (u.wary > 0) u.wary -= dt;
    if (u.backing > 0) u.backing -= dt;
    if (u.unstick > 0) u.unstick -= dt;
    if (!u.gun) this.tacticClocks(u, dt);
    if (!u.alive) return;
    const react = u.team === 0 ? SKILL[this.tuning.skill].react : this.tuning.react;
    const spec = u.gun ? ENEMY_GUN : AI_SPEC;
    const held = u.target >= 0 ? this.units[u.target] : null;
    // A gun lets a target go once it is out of its arc.
    if (held && (!held.alive || (u.gun && Math.abs(wrapAngle(headingTo(u.x, u.z, held.x, held.z) - u.heading)) > AI_GUN.arc))) {
      u.target = -1;
      u.tracking = false;
      this.version++;
    }
    let best = -1;
    let bestRange = Infinity;
    for (const t of this.units) {
      if (!t.present || !t.alive || t.team === u.team) continue;
      const i = u.id * MAX_UNITS + t.id;
      if (this.view[i] === VIEW_NONE || this.spotted[i] < 1) continue;
      // A gun lays only within its arc.
      if (u.gun && Math.abs(wrapAngle(headingTo(u.x, u.z, t.x, t.z) - u.heading)) > AI_GUN.arc) continue;
      // A flag's carrier first: every enemy that sees it takes it. A tank picks the enemy it has the best shot at, the
      // one laid on it counting double (docs/tank-tactics.md); a gun (or with tactics off) the nearest.
      const range =
        u.gun || !tacticsSwitch.on
          ? dist(t.x - u.x, t.z - u.z) * (t.carrying ? 0.25 : 1)
          : -this.danger(u, t) * (this.onMe(t, u) ? 2 : 1) * (t.carrying ? 4 : 1);
      if (range < bestRange) {
        best = t.id;
        bestRange = range;
      }
    }
    const carrierNow = best >= 0 && best !== u.target && this.units[best].carrying;
    if (best >= 0 && (carrierNow || !(u.tracking && this.seesNow(u, u.target)))) {
      if (!u.tracking || u.target !== best) {
        u.ready = spec.layFirst * react;
        u.shots = 0;
        if (!u.tracking) this.version++;
        u.target = best;
        u.tracking = true;
        u.blind = 0;
        u.treeIn = 0;
      }
    }
    const sees = this.seesNow(u, u.target);
    if (u.tracking && !sees) {
      u.blind += dt;
      // Dropping back to come up elsewhere, it keeps its target in mind (and its gun loaded for it).
      if (u.blind >= spec.loseAfter && u.shiftFor <= 0) {
        u.tracking = false;
        u.target = -1;
        this.version++;
      }
    } else if (sees) {
      u.blind = 0;
    }
    // With no enemy to fight, a wreck in its way to shoot (capture the flag: hit again, it burns out).
    const wreck = u.tracking || !this.wreckShots || u.gun ? -1 : this.wreckAhead(u);
    // The turret: on its target, else on a wreck in its way, else on a flash it is wary of, else scanning either side of its way.
    let want: number;
    if (u.target >= 0) want = wrapAngle(this.targetHeading(u) - u.heading);
    else if (wreck >= 0) want = wrapAngle(headingTo(u.x, u.z, this.units[wreck].x, this.units[wreck].z) - u.heading);
    else if (u.wary > 0) want = wrapAngle(headingTo(u.x, u.z, u.alarmX, u.alarmZ) - u.heading);
    else {
      const ahead = u.intent === HALT && !Number.isNaN(u.face) ? wrapAngle(u.face - u.heading) : 0;
      want = ahead + TANK_AI.scan * Math.sin(this.time * TANK_AI.scanRate + u.id * 1.7);
    }
    const off = wrapAngle(want - u.turret);
    const step = ALLY.turretRate * dt;
    u.turret = wrapAngle(u.turret + Math.max(-step, Math.min(step, off)));
    if (!u.tracking) {
      // Loading meanwhile (taking a target lays afresh, layFirst).
      u.ready = Math.max(0, u.ready - dt);
      if (wreck < 0) return;
      if (ctx.hold || u.ready > 0 || Math.abs(off) > ALLY.laid) return;
      out.push(this.fire(u, this.units[wreck]));
      u.ready = spec.reload * react;
      return;
    }
    u.ready -= dt;
    // A carrier fires on the move, at what is close.
    const moving = Math.abs(u.speed) > 0.5;
    const onTheMove =
      moving && (u.carrying || this.pushes(u)) && dist(this.units[u.target].x - u.x, this.units[u.target].z - u.z) < TANK_AI.carrierFire;
    if (ctx.hold || u.ready > 0 || !sees || Math.abs(off) > ALLY.laid || (moving && !onTheMove)) return;
    out.push(this.fire(u, this.units[u.target]));
    u.ready = spec.reload * react;
    // Its shots from this spot (shoot and move): counted afresh once it has moved on.
    if (dist(u.x - u.spotX, u.z - u.spotZ) > TACTICS.spot) {
      u.spotX = u.x;
      u.spotZ = u.z;
      u.shotsHere = 0;
    }
    u.shotsHere++;
  }

  /**
   * Tank `u` fires at tank `t` now (the tests call it too): the battery's fall
   * of shot at `u`'s team's aim, and a hit through the Sherman's damage model.
   */
  fire(u: AiTank, t: AiTank): FightShot {
    const crew = !t.ai;
    const wreck = this.isWreck(t);
    // A gun shows only its shield and carriage: aimed at as a small target seen whole, turned to the shooter.
    const view = t.gun ? 'full' : VIEWS[this.view[u.id * MAX_UNITS + t.id]] === 'turret' ? 'turret' : 'full';
    // A wreck in its way is close, big and still: laid on as from a halt, even on the move.
    const moving = wreck ? 0 : u.speed;
    const aim = (u.team === 0 ? SKILL[this.tuning.skill].aim : this.tuning.aim) * movingAim(moving);
    const tt = this.target;
    tt.x = t.x;
    tt.z = t.z;
    tt.ground = driveHeight(t.x, t.z);
    tt.heading = t.gun ? headingTo(t.x, t.z, u.x, u.z) : t.heading;
    tt.speed = t.speed;
    const h = u.gun ? headingTo(u.x, u.z, t.x, t.z) : u.heading + u.turret;
    const ahead = u.gun ? AI_GUN.muzzleAhead : ALLY.muzzleAhead;
    const from: Vec3 = [
      u.x - Math.sin(h) * ahead,
      driveHeight(u.x, u.z) + (u.gun ? ENEMY_GUN.muzzleHeight : ALLY.muzzleHeight),
      u.z - Math.cos(h) * ahead,
    ];
    const box = t.gun ? AI_GUN.box : crew ? this.tuning.box : 1;
    const shot = fallOfShot(u.id, from, u.gun ? ENEMY_GUN : AI_SPEC, tt, firingShots(u.shots, moving), this.random, { aim, view, box });
    let result: FightShot['result'] = 'miss';
    let damage: DamageHit | undefined;
    if (shot.hit && (t.gun || wreck)) {
      // A shell on a gun's shield or carriage puts it out of action; on a wreck, it burns out.
      result = 'out';
    } else if (shot.hit) {
      const p = this.pose;
      p.x = t.x;
      p.z = t.z;
      p.ground = tt.ground;
      p.heading = t.heading;
      p.turretYaw = t.turret;
      damage = resolveDamage(shot.from, shot.to, shot.range, p, this.random, crew ? this.tuning.armour : 1);
      result = !damage.through ? 'bounce' : damage.zone === 'running-gear' ? 'tracked' : 'out';
    }
    u.shots++;
    u.firedAgo = 0;
    this.shotsFired++;
    const fired: FightShot = {
      by: u.id,
      at: t.id,
      from: shot.from,
      to: shot.to,
      hit: shot.hit,
      result,
      flight: shot.flight,
      range: shot.range,
    };
    if (crew && damage) fired.damage = damage;
    this.send(fired);
    return fired;
  }

  /**
   * Whether tank `u`, heading `was` where it stands, would come too near
   * another hull at (x, z) heading `h`: any other tank, the crew's, a wreck
   * or a base gun (src/sim/tank-contact.ts moveBlocked).
   */
  private hullBlocked(u: Readonly<AiTank>, was: number, x: number, z: number, h: number): boolean {
    return this.hullBlocker(u, was, x, z, h) >= 0;
  }

  /** hullBlocked's hull: the unit in the way, or -1. */
  private hullBlocker(u: Readonly<AiTank>, was: number, x: number, z: number, h: number): number {
    const w = AI_HULL.halfWidth;
    const f = AI_HULL.front;
    const r = AI_HULL.rear;
    const units = this.units;
    for (let i = 0; i < units.length; i++) {
      const o = units[i];
      if (o === u || !o.present) continue;
      // Too far to matter, by the hulls' reach: skip the sums.
      const dx = o.x - x;
      const dz = o.z - z;
      if (dx * dx + dz * dz > CONTACT_REACH * CONTACT_REACH) continue;
      const shape = o.gun ? GUN_HULL : o.ai ? AI_HULL : CREW_HULL;
      const other = this.contactHull;
      other.x = o.x;
      other.z = o.z;
      other.heading = o.heading;
      other.halfWidth = shape.halfWidth;
      other.front = shape.front;
      other.rear = shape.rear;
      if (moveBlocked(u.x, u.z, was, x, z, h, w, f, r, other)) return i;
    }
    return -1;
  }

  /**
   * How far tank `u`'s way along heading `h` is clear (units.ts clearFor),
   * and short of any wreck, base gun or standing tank near it on the way:
   * they don't move, so it steers round them as round a house
   * (docs/tank-collisions.md).
   */
  private clearWay(u: Readonly<AiTank>, h: number): number {
    const clear = clearFor(u.x, u.z, h);
    this.shortByTank = false;
    const sx = -Math.sin(h);
    const sz = -Math.cos(h);
    const units = this.units;
    let upTo = clear;
    for (let i = 0; i < units.length; i++) {
      const o = units[i];
      if (o === u || !o.present || (o.alive && !o.gun && Math.abs(o.speed) > STANDING) || this.shoveAlong(o)) continue;
      const dx = o.x - u.x;
      const dz = o.z - u.z;
      if (dx * dx + dz * dz > (ALLY.look + WRECK_CLEAR) * (ALLY.look + WRECK_CLEAR)) continue;
      // The last point looked at short of it.
      let last = 0;
      for (let k = 0; k < LOOK_AT.length && LOOK_AT[k] <= upTo; k++) {
        const px = u.x + sx * LOOK_AT[k] - o.x;
        const pz = u.z + sz * LOOK_AT[k] - o.z;
        if (px * px + pz * pz < WRECK_CLEAR * WRECK_CLEAR) break;
        last = LOOK_AT[k];
      }
      if (last < upTo) {
        upTo = last;
        this.shortByTank = true;
      }
    }
    return upTo;
  }

  /**
   * Tank `u` has just run up against `o`. Against the crew's tank, or a
   * friend with the way (the lower id, as for following), or an enemy on
   * the toss of a coin, it gives way: backs a little and comes on again
   * a little aside, so two meeting nose to nose in a gateway don't wait on
   * each other for ever (docs/tank-collisions.md). Against a wreck or a gun
   * it waits for its look-ahead, or the stuck check's new plan, to take it
   * round.
   */
  private giveWay(u: AiTank, o: AiTank): void {
    if (u.unstick > 0 || !o.alive || o.gun) return;
    // A friend standing in its way (halted to fight or hold, or a carrier waiting at home) makes way for it instead;
    // not one held up on its own way (shoving a wreck off a bridge's end, it backed into the tank queued behind it).
    if (o.ai && o.team === u.team && o.unstick <= 0 && Math.abs(o.speed) < STANDING && o.intent === HALT) {
      this.backAside(o);
      return;
    }
    const yields = !o.ai || (o.team === u.team ? u.id > o.id : this.random() < 0.5);
    if (yields) this.backAside(u);
  }

  /** Tank `u` backs a little and comes on again a little aside (giveWay). */
  private backAside(u: AiTank): void {
    u.unstick = TANK_AI.giveWayFor;
    u.bias = (this.random() < 0.5 ? -1 : 1) * (0.4 + 0.4 * this.random());
    u.biasFor = TANK_AI.giveWayFor + 3;
    u.treeIn = 0;
    u.gaveWay++;
  }

  /**
   * Whether `o` is a wreck on a bridge or its way on: there is no going round
   * it between the parapets, so a tank drives straight on and shoves it along
   * rather than steering aside into them.
   */
  private shoveAlong(o: Readonly<AiTank>): boolean {
    return this.isWreck(o) && onBridgeWay(o.x, o.z, BRIDGE_SHOVE);
  }

  /**
   * A wreck in tank `u`'s way to shoot: the nearest not yet hit again within
   * WRECK_SHOOT m ahead, its middle within WRECK_CLEAR of the tank's line,
   * with nothing of the map between; its id, or -1. Driving on, not halted.
   */
  private wreckAhead(u: Readonly<AiTank>): number {
    if (u.intent === HALT || u.speed < 0) return -1;
    const fx = -Math.sin(u.heading);
    const fz = -Math.cos(u.heading);
    let best = -1;
    let bestAlong: number = WRECK_SHOOT;
    for (let i = 0; i < MAX_FIGHT; i++) {
      const o = this.units[i];
      if (o === u || o.hitAgain || !this.isWreck(o)) continue;
      const dx = o.x - u.x;
      const dz = o.z - u.z;
      const along = dx * fx + dz * fz;
      if (along <= 0 || along >= bestAlong || Math.abs(dx * fz - dz * fx) > WRECK_CLEAR) continue;
      best = i;
      bestAlong = along;
    }
    // Nothing of the map (a house, a wall) between: its way there is clear.
    for (let d = WRECK_STEP; best >= 0 && d < bestAlong - WRECK_CLEAR; d += WRECK_STEP)
      if (allyBlocked(u.x + fx * d, u.z + fz * d)) return -1;
    return best;
  }

  /** Whether `o` is a wrecked AI tank (the crew's tank's own wreck is the crew's, and a gun is dug in). */
  private isWreck(o: Readonly<AiTank>): boolean {
    return o.present && !o.alive && !o.gun && o.ai;
  }

  /**
   * Shove wreck `o` by (dx, dz), or failing that as far along its own length
   * (a wreck pushed aslant into a bridge's parapet slides along it), if
   * nothing stops it there: a house, a wall, deep water or another hull.
   * Whether it moved.
   */
  private shove(o: AiTank, dx: number, dz: number): boolean {
    if (this.slide(o, dx, dz)) return true;
    const fx = -Math.sin(o.heading);
    const fz = -Math.cos(o.heading);
    const along = dx * fx + dz * fz >= 0 ? dist(dx, dz) : -dist(dx, dz);
    return this.slide(o, fx * along, fz * along);
  }

  private slide(o: AiTank, dx: number, dz: number, depth = 0): boolean {
    const x = o.x + dx;
    const z = o.z + dz;
    const near = nearestObstacle(x, z, WRECK_WALL + 1);
    if (near < WRECK_WALL && near < nearestObstacle(o.x, o.z, WRECK_WALL + 1)) return false;
    if (hardBlocked(x, z) && !hardBlocked(o.x, o.z)) return false;
    const by = this.hullBlocker(o, o.heading, x, z, o.heading);
    // Another wreck in its way goes too (two wrecks nose to tail on a bridge shut it for good otherwise), up to
    // WRECK_CHAIN of them; a live tank stops it.
    if (by >= 0 && (depth >= WRECK_CHAIN || !this.isWreck(this.units[by]) || !this.slide(this.units[by], dx, dz, depth + 1))) return false;
    if (by >= 0 && this.hullBlocked(o, o.heading, x, z, o.heading)) return false;
    o.x = x;
    o.z = z;
    return true;
  }

  /** Tank `u` drives as its tree last asked: halted, along its trip, straight to a goal, or backing. */
  private move(u: AiTank, dt: number): void {
    if (u.haltFor > 0) u.haltFor -= dt;
    if (!u.alive || u.immobile) {
      u.speed = 0;
      this.setMoving(u, false);
      return;
    }
    let want = 0;
    let way = u.heading;
    let steerable = false;
    let onLane = false;
    if (u.intent === HALT) {
      if (!Number.isNaN(u.face)) way = u.face;
    } else if (u.intent === REVERSE) {
      want = -TANK_AI.reverseSpeed;
      // Not back into anything: a look behind.
      const bx = u.x + Math.sin(u.heading) * 6;
      const bz = u.z + Math.cos(u.heading) * 6;
      if (allyBlocked(bx, bz)) want = 0;
    } else if (u.intent === BACK_TO) {
      // Backing to a place, its tail towards it and its front to the enemy (docs/tank-tactics.md).
      const d = dist(u.goalX - u.x, u.goalZ - u.z);
      if (d < TANK_AI.arrive) {
        if (!Number.isNaN(u.face)) way = u.face;
      } else {
        way = wrapAngle(headingTo(u.x, u.z, u.goalX, u.goalZ) + Math.PI);
        want = -Math.min(TANK_AI.reverseSpeed, 1 + 0.4 * d);
        const bx = u.x + Math.sin(u.heading) * 6;
        const bz = u.z + Math.cos(u.heading) * 6;
        if (allyBlocked(bx, bz) || hardBlocked(bx, bz)) want = 0;
      }
    } else {
      let gx = u.goalX;
      let gz = u.goalZ;
      let last = true;
      let legSpeed: number = ALLY.speed;
      if (u.intent === DRIVE) {
        const trip = u.trip;
        while (u.tripAt < trip.count - 1 && dist(trip.x[u.tripAt] - u.x, trip.z[u.tripAt] - u.z) < TANK_AI.waypoint) u.tripAt++;
        gx = trip.x[u.tripAt];
        gz = trip.z[u.tripAt];
        last = u.tripAt >= trip.count - 1;
        legSpeed = trip.speed[u.tripAt];
      }
      const d = dist(gx - u.x, gz - u.z);
      if (last && d < TANK_AI.arrive) {
        if (!Number.isNaN(u.face)) way = u.face;
      } else {
        want = Math.min(legSpeed, ALLY.speed + 2);
        if (last) want = Math.min(want, 1 + 0.4 * d);
        way = headingTo(u.x, u.z, gx, gz);
        steerable = true;
        // Crossing a bridge, it keeps to its own side of the deck, so one coming the other way passes it.
        if (d > LANE.ahead && bridgeLane(u.x, u.z, (gx - u.x) / d, (gz - u.z) / d, LANE.reach, LANE.keep, LANE.ahead, lane)) {
          way = headingTo(u.x, u.z, lane[0], lane[1]);
          onLane = true;
        }
      }
    }
    let yielding = false;
    if (want > 0) {
      // Keep apart: spread out where it halts (friends keepApart), but on the move only clear of anyone close,
      // so two can follow each other through a gateway.
      const arriving = u.intent !== DRIVE || u.tripAt >= u.trip.count - 1;
      const goalD = u.intent === DRIVE ? dist(u.trip.x[u.tripAt] - u.x, u.trip.z[u.tripAt] - u.z) : dist(u.goalX - u.x, u.goalZ - u.z);
      const spread = arriving && goalD < 40;
      let wx = -Math.sin(way);
      let wz = -Math.cos(way);
      const fx = wx;
      const fz = wz;
      for (const o of this.units) {
        if (o === u || !o.present) continue;
        const ax = u.x - o.x;
        const az = u.z - o.z;
        const n = dist(ax, az);
        if (n < 1e-6) continue;
        // A friend driving just ahead, which has the way (the lower id): it follows on, no faster.
        if (
          o.alive &&
          o.team === u.team &&
          o.id < u.id &&
          Math.abs(o.speed) > 0.5 &&
          n < TANK_AI.follow &&
          (-ax * fx - az * fz) / n > 0.7
        ) {
          want = Math.min(want, Math.max(0, o.speed - 0.5));
          yielding = true;
        }
        const reach = spread && o.team === u.team && o.alive ? TANK_AI.keepApart : TANK_AI.keepClear;
        // On a bridge its side of the deck keeps it clear; steering off a tank there would put it into the parapet.
        if (n >= reach || onLane || this.shoveAlong(o)) continue;
        const k = (1.5 * (reach - n)) / reach;
        wx += (ax / n) * k;
        wz += (az / n) * k;
      }
      way = Math.atan2(-wx, -wz);
      if (u.biasFor > 0) way += u.bias;
    }
    if (u.biasFor > 0) u.biasFor -= dt;
    // Look ahead for a clear way (round-robin, at most TANK_AI.looks a step).
    u.lookIn -= dt;
    if (!steerable || want <= 0) {
      u.steer = 0;
      u.cramped = 0;
    } else if (u.lookIn <= 0 && this.work.looks < TANK_AI.looks) {
      this.work.looks++;
      u.lookIn = ALLY.lookEvery;
      let best = 0;
      let bestClear = -1;
      let byTank = false;
      for (const turn of STEERS) {
        const clear = this.clearWay(u, way + turn);
        if (clear > bestClear) {
          best = turn;
          bestClear = clear;
          byTank = this.shortByTank;
        }
        if (clear >= ALLY.look) break;
      }
      u.steer = best;
      u.cramped = bestClear < ALLY.look ? (bestClear >= 5 ? 1 : 2) : 0;
      // Short of a wreck or a standing tank, not a wall: it only slows near it, and with no way round
      // it goes on straight to shove the wreck along or meet the tank (which gives way).
      if (byTank) {
        u.cramped = bestClear < TANK_SLOW ? 1 : 0;
        if (bestClear < 5) u.steer = 0;
      }
      // Held up short of a wreck or a tank standing in its way a good while (a jam at a bridge's end behind a
      // wreck): it plans round wrecks, by a ford, for a while.
      u.heldUp = byTank && bestClear < TANK_SLOW ? u.heldUp + ALLY.lookEvery : 0;
      if (u.heldUp >= WRECK_HELD && u.wreckShy <= 0) {
        this.wreckShy(u);
        u.tripKey = -1;
      }
      // Already inside a wall's margin (squeezing through a gateway): every look is shut at once, so it
      // creeps on its way and only the touch test below stops it.
      if (bestClear <= 0 && allyBlocked(u.x, u.z)) {
        u.steer = 0;
        u.cramped = 1;
      }
    }
    if (want > 0) {
      if (u.cramped === 1) want = Math.min(want, ALLY.pivotSpeed);
      else if (u.cramped === 2) want = 0;
      if (waterDepth(u.x, u.z) > TANK_AI.wade) want = Math.min(want, TANK_AI.wadeSpeed);
      const ax = u.x - Math.sin(u.heading) * 4;
      const az = u.z - Math.cos(u.heading) * 4;
      if ((driveHeight(ax, az) - driveHeight(u.x, u.z)) / 4 > TANK_AI.climb) want *= TANK_AI.climbShare;
    }
    const err = wrapAngle(way + u.steer - u.heading);
    const turn = ALLY.turnRate * dt;
    const was = u.heading;
    u.heading = wrapAngle(u.heading + Math.max(-turn, Math.min(turn, err)));
    if (want > 0 && Math.abs(err) > ALLY.pivot) want = Math.min(want, ALLY.pivotSpeed);
    else if (want < 0 && Math.abs(err) > ALLY.pivot) want = Math.max(want, -ALLY.pivotSpeed);
    const dv = want - u.speed;
    u.speed += dv > 0 ? Math.min(dv, ALLY.accel * dt) : Math.max(dv, -ALLY.brake * dt);
    let nx = u.x - Math.sin(u.heading) * u.speed * dt;
    let nz = u.z - Math.cos(u.heading) * u.speed * dt;
    // Tanks are solid (docs/tank-collisions.md): a move into another hull stops it as a wall does; a turn on the spot
    // that stays clear still goes, so it can pivot away; a move that opens the gap always goes. A turn that would
    // swing its tail into a hull beside it is left for later, and it drives on straight.
    let by = this.hullBlocker(u, was, nx, nz, u.heading);
    if (by >= 0 && u.heading !== was) {
      const sx = u.x - Math.sin(was) * u.speed * dt;
      const sz = u.z - Math.cos(was) * u.speed * dt;
      if (this.hullBlocker(u, was, sx, sz, was) < 0) {
        u.heading = was;
        nx = sx;
        nz = sz;
        by = -1;
      }
    }
    // A glancing touch: it slides along the other hull, with what of its move doesn't go into it, rather than
    // stopping dead (a tank brushing past a wreck or a friend at a gateway).
    let slid = false;
    if (by >= 0 && u.speed !== 0) {
      const o = this.units[by];
      const ox = u.x - o.x;
      const oz = u.z - o.z;
      const on = dist(ox, oz);
      const mvx = nx - u.x;
      const mvz = nz - u.z;
      const into = on > 1e-6 ? (mvx * ox + mvz * oz) / on : 0;
      if (into < 0) {
        const tx = mvx - (into * ox) / on;
        const tz = mvz - (into * oz) / on;
        const share = dist(tx, tz) / Math.max(1e-6, dist(mvx, mvz));
        // Not a slide the wall test below would stop: sliding off a wreck into a bridge's parapet end, it stood
        // there for good, never pressing the wreck long enough to shove it.
        const sx = u.x + tx;
        const sz = u.z + tz;
        const walled =
          (nearestObstacle(sx, sz, ALLY_TOUCH + 1) < ALLY_TOUCH &&
            nearestObstacle(sx, sz, ALLY_TOUCH + 1) < nearestObstacle(u.x, u.z, ALLY_TOUCH + 1)) ||
          (hardBlocked(sx, sz) && !hardBlocked(u.x, u.z));
        if (share > TANK_AI.slideShare && !walled && this.hullBlocker(u, was, sx, sz, u.heading) < 0) {
          nx = u.x + tx;
          nz = u.z + tz;
          u.speed *= share;
          by = -1;
          slid = true;
        }
      }
    }
    const near = nearestObstacle(nx, nz, ALLY_TOUCH + 1);
    // Pressed on against a wreck a while, it shoves it ahead of it, slowly (docs/tank-collisions.md): a wreck on the
    // bridge or in a gateway would otherwise shut it for good.
    if (by >= 0 && u.speed !== 0 && this.isWreck(this.units[by])) {
      // Held a second past shoveAfter, so a step's wriggle clear of it doesn't start the wait again.
      u.pressFor = Math.min(u.pressFor + dt, TANK_AI.shoveAfter + 1);
      if (u.pressFor >= TANK_AI.shoveAfter) {
        u.speed = Math.max(-TANK_AI.shoveSpeed, Math.min(TANK_AI.shoveSpeed, u.speed));
        // The wreck goes a little further than the tank does, at least half shoveSpeed, so the gap opens and the
        // tank gathers way behind it rather than nudging it on from a standstill each step.
        const step = Math.max(Math.abs(u.speed) * 1.1, TANK_AI.shoveSpeed / 2) * dt + 0.002;
        const push = u.speed > 0 ? step : -step;
        // Once the wreck has gone, the tank follows it: the wreck went further than the tank goes, so the gap
        // can only open (asking the touch test again stopped it dead each step it still grazed a corner, and a
        // wreck at a bridge's end crept on at a fifth of shoveSpeed while the tank behind gave up as stuck).
        if (this.shove(this.units[by], -Math.sin(u.heading) * push, -Math.cos(u.heading) * push)) by = -1;
      }
    } else if (u.pressFor > 0) u.pressFor = Math.max(0, u.pressFor - dt * PRESS_FADE);
    const mx = slid ? nx : u.x - Math.sin(u.heading) * u.speed * dt;
    const mz = slid ? nz : u.z - Math.cos(u.heading) * u.speed * dt;
    const bumped = by >= 0;
    if (bumped) {
      if (!u.touching) this.giveWay(u, this.units[by]);
      u.touching = true;
      if (this.hullBlocked(u, was, u.x, u.z, u.heading)) u.heading = was;
    } else u.touching = false;
    if (
      bumped ||
      (near < ALLY_TOUCH && near < nearestObstacle(u.x, u.z, ALLY_TOUCH + 1)) ||
      (hardBlocked(nx, nz) && !hardBlocked(u.x, u.z))
    ) {
      u.speed = 0;
    } else {
      const moved = Math.abs(u.speed) * dt;
      u.x = mx;
      u.z = mz;
      // Bounds on a long trip: every so far it halts to watch (not near its goal, nor following the crew, nor racing a flag).
      if (u.intent === DRIVE && BOUNDS[u.job.kind] && !u.order && !u.carrying) {
        u.boundLeft -= moved;
        if (u.boundLeft <= 0) {
          u.boundLeft = TANK_AI.bound;
          const job = u.job;
          if (dist(job.x - u.x, job.z - u.z) > TANK_AI.boundNear) {
            u.haltFor = TANK_AI.boundHalt[0] + this.random() * (TANK_AI.boundHalt[1] - TANK_AI.boundHalt[0]);
            u.treeIn = 0;
          }
        }
      }
    }
    // Stuck: driving (not waiting on a friend), but hardly moved for a while: back up, and plan again from a little aside.
    if ((u.intent === DRIVE || u.intent === DIRECT) && !yielding && steerable) {
      u.checkFor += dt;
      if (u.checkFor >= TANK_AI.stuckAfter) {
        if (dist(u.x - u.checkX, u.z - u.checkZ) < TANK_AI.stuckMove) {
          // Stuck at a wreck it can't shove clear (one on a bridge, against its parapet): it plans round wrecks for a while.
          for (const o of this.units) if (this.isWreck(o) && dist(o.x - u.x, o.z - u.z) < WRECK_SHY_NEAR) this.wreckShy(u);
          u.unstick = TANK_AI.reverseFor / 2;
          u.bias = (this.random() < 0.5 ? -1 : 1) * (0.5 + 0.5 * this.random());
          u.biasFor = TANK_AI.reverseFor + 3;
          u.tripKey = -1;
          u.treeIn = 0;
          u.stuck++;
        }
        u.checkFor = 0;
        u.checkX = u.x;
        u.checkZ = u.z;
      }
    } else {
      u.checkFor = 0;
      u.checkX = u.x;
      u.checkZ = u.z;
    }
    this.setMoving(u, Math.abs(u.speed) > 0.3);
  }

  /**
   * Tank `u` gives up on a way shut by a wreck: it plans round wrecks for a
   * while, and so do friends close by, who would otherwise meet it head on
   * in the jam as it turns back.
   */
  private wreckShy(u: AiTank): void {
    u.heldUp = 0;
    if (u.wreckShy > 0) return;
    u.wreckShy = WRECK_SHY_FOR;
    for (const f of this.tanks)
      if (f !== u && f.ai && f.alive && f.team === u.team && f.wreckShy <= 0 && dist(f.x - u.x, f.z - u.z) < WRECK_SHY_NEAR) {
        f.wreckShy = WRECK_SHY_FOR;
        f.tripKey = -1;
      }
  }

  private setMoving(u: AiTank, moving: boolean): void {
    if (moving !== u.moving) {
      u.moving = moving;
      this.version++;
    }
  }
}

/** How fast an AI tank's shell flies, m/s (the tracer's growth). */
export const AI_SHELL_SPEED = AMMO.ap.speed;

/** A fight as both pages share it (the `units` event's `fight`): who is in, names, alive, track off, kills, who knocked each out. */
export interface FightShared {
  on: boolean;
  /** Each tank's id (its index in the fight), team, name, and state, for the tanks there. */
  ids: number[];
  names: string[];
  alive: boolean[];
  immobile: boolean[];
  kills: number[];
  by: number[];
  /** Each one's job (team 0's: the board names what allies are doing). */
  jobs: string[];
  v: number;
}

export function noFight(): FightShared {
  return { on: false, ids: [], names: [], alive: [], immobile: [], kills: [], by: [], jobs: [], v: 0 };
}

/** The fight's shared state, the AI tanks only (the players' own tank is drawn by itself). */
export function fightShared(f: AiFight): FightShared {
  const s = noFight();
  s.on = f.on;
  s.v = f.version;
  if (!f.on) return s;
  for (const u of f.units) {
    if (!u.present || !u.ai) continue;
    s.ids.push(u.id);
    s.names.push(u.name);
    s.alive.push(u.alive);
    s.immobile.push(u.immobile);
    s.kills.push(u.kills);
    s.by.push(u.by);
    s.jobs.push(u.job.kind);
  }
  return s;
}

/** Read a fight's shared state, or null if it is malformed. */
export function parseFight(raw: unknown): FightShared | null {
  const e = raw as Partial<Record<keyof FightShared, unknown>>;
  if (typeof e?.on !== 'boolean' || !Array.isArray(e.ids) || typeof e.v !== 'number') return null;
  const n = Math.min(MAX_UNITS, e.ids.length);
  const list = (v: unknown) => (Array.isArray(v) ? (v as unknown[]) : []);
  const ids = list(e.ids);
  const names = list(e.names);
  const alive = list(e.alive);
  const immobile = list(e.immobile);
  const kills = list(e.kills);
  const by = list(e.by);
  const jobs = list(e.jobs);
  const s = noFight();
  s.on = e.on;
  s.v = e.v;
  for (let k = 0; k < n; k++) {
    const id = ids[k];
    if (typeof id !== 'number' || !Number.isInteger(id) || id < 0 || id >= MAX_UNITS) continue;
    s.ids.push(id);
    s.names.push(typeof names[k] === 'string' ? (names[k] as string) : fightName(id));
    s.alive.push(alive[k] !== false);
    s.immobile.push(immobile[k] === true);
    s.kills.push(typeof kills[k] === 'number' ? (kills[k] as number) : 0);
    s.by.push(typeof by[k] === 'number' ? (by[k] as number) : -1);
    s.jobs.push(typeof jobs[k] === 'string' ? (jobs[k] as string) : 'none');
  }
  return s;
}

/** A tank's (or a gun's) name by its id in a fight. */
export function fightName(id: number): string {
  if (isGun(id)) return GUN_NAMES[teamOf(id)][(id - GUN_FIRST) % MAX_GUNS] ?? '';
  return TEAM_NAMES[id < MAX_SIDE ? 0 : 1][id % MAX_SIDE] ?? '';
}

/** Read a fight's `unit-shot` event (side 'fight'), or null if it is malformed. */
export function parseFightShot(raw: unknown): FightShot | null {
  const e = raw as Record<string, unknown>;
  const vec = (v: unknown): v is Vec3 => Array.isArray(v) && v.length === 3 && v.every((n) => typeof n === 'number' && Number.isFinite(n));
  const index = (v: unknown) => typeof v === 'number' && Number.isInteger(v) && v >= 0 && v < MAX_UNITS;
  if (
    e?.side !== 'fight' ||
    !index(e.by) ||
    !index(e.at) ||
    !vec(e.from) ||
    !vec(e.to) ||
    typeof e.hit !== 'boolean' ||
    typeof e.flight !== 'number'
  )
    return null;
  if (!['miss', 'bounce', 'tracked', 'out', 'smoke'].includes(e.result as string)) return null;
  return {
    by: e.by as number,
    at: e.at as number,
    from: e.from,
    to: e.to,
    hit: e.hit,
    result: e.result as FightShot['result'],
    flight: Math.max(0, Math.min(5, e.flight)),
    range: typeof e.range === 'number' ? e.range : 0,
  };
}
