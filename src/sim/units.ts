/**
 * Sides and allied tanks (F5.19, docs/allied-tanks.md; the plan is
 * docs/ctf-plan.md): AI-driven Shermans on the crew's side, a troop that
 * follows the crew's tank in a loose wedge and fights what it spots, and
 * the enemy's guns and tanks fighting them back.
 *
 * This module sits beside the enemy's battery (src/sim/enemy-guns.ts) and
 * reuses its pieces (spotting, sight lines, laying error and spread, the
 * Sherman's silhouette and damage model) without changing how the battery
 * fights the crew: with no troop out, nothing here runs. The battery still
 * decides every shot at the crew's tank. This decides the rest, as die
 * rolls: allies' shots at the battery's enemies, and enemies' shots at the
 * allies. An enemy fights an ally only while it hasn't the crew's tank.
 *
 * Work per step is capped (the Quest's budget, docs/ctf-plan.md): sight
 * lines are looked along round-robin, at most UNIT_WORK.lines a step, and
 * every list is made when the troop starts, so a step allocates nothing
 * but the shots it fires.
 *
 * Engine-free and deterministic for a seed: the host runs a Troop, the
 * guest only draws what the host sends, and the tests drive it. World space
 * as src/sim/terrain.ts: heading 0 faces −z, x and z are world (the allies
 * keep near the crew's tank; enemies are taken at their copy nearest each
 * ally on ground that repeats).
 */

import { AMMO } from './ammo.js';
import type { Vec3 } from './ballistics.js';
import { SPOTTING, spotRate, type TankView } from './combat.js';
import { resolveDamage, type TankPose } from './damage.js';
import {
  drives,
  ENEMY_COUNT,
  ENEMY_GUN,
  type EnemyBattery,
  enemyPose,
  GUN_SHIELD,
  gunNear,
  groundBlocks,
  HULL_SIGHT,
  isTank,
  obstaclesBlock,
  resolveShot,
  type SightCheck,
  shotSpread,
  sizeOf,
  specOf,
  TANK_SILHOUETTE,
  type EnemySpec,
  type TankTarget,
} from './enemy-guns.js';
import { driveHeight, waterDepth } from './course.js';
import { onBridgeWay } from './map-bridges.js';
import { activeMap } from './maps/active-map.js';
import { pastEdgeLine } from './maps/map-areas.js';
import { NEAR, nearCount } from './obstacle-grid.js';
import { rng } from './random.js';
import { ENEMY_TANK, type RoutePose } from './enemy-tanks.js';
import { obstacleDistance, OBSTACLES } from './terrain.js';
import { AI_HULL, CREW_HULL, type Hull2, moveBlocked } from './tank-contact.js';
import { wrapAngle } from './turret.js';
import { seeRange } from './weather.js';

/** Which side a unit fights on. The crew's tank is always on the allies' side. */
export type Side = 'ally' | 'enemy';

/** The allies' call signs, in the order they join (the crew's tank is Able). */
export const ALLY_NAMES = ['Baker', 'Charlie', 'Dog'] as const;

/** Most allies a troop has. */
export const MAX_ALLIES = ALLY_NAMES.length;

/**
 * The troop's wedge behind the crew's tank (F5.19): each ally's place, m to
 * the crew's right (− left) and behind it. Baker left, Charlie right, Dog
 * behind the middle. Wider than they keep apart (ALLY.keepApart).
 */
export const WEDGE: readonly (readonly [right: number, back: number])[] = [
  [-30, 25],
  [30, 25],
  [0, 55],
];

/** An allied Sherman's numbers. */
export const ALLY = {
  /** Top speed across country, m/s (about 25 km/h), and how hard it speeds up and brakes, m/s². */
  speed: 7,
  accel: 1,
  brake: 2,
  /** How fast it turns, rad/s (25°/s), and more than this off its way it slows to `pivotSpeed` to turn. */
  turnRate: (25 * Math.PI) / 180,
  pivot: 0.9,
  pivotSpeed: 2,
  /** How eagerly it closes on its place in the wedge: m/s per m off. */
  follow: 0.4,
  /** Within this of its place it has arrived, m. */
  arrive: 3,
  /** It keeps this far from the other allies and the crew's tank, m. */
  keepApart: 25,
  /** It looks this far ahead for houses, walls, rocks, ditches and water, m, and does so this often, s. */
  look: 20,
  lookEvery: 0.25,
  /** Its 75 mm's AP, m/s (as the crew's, src/sim/ammo.ts). */
  muzzleSpeed: AMMO.ap.speed,
  /** Its muzzle above the ground and ahead of its middle, m, and its commander's eye (head out of the hatch), m. */
  muzzleHeight: 2.15,
  muzzleAhead: 3.2,
  eye: 2.9,
  /** It spots enemies this far away and nearer, m. */
  spotRange: 600,
  /** From spotting an enemy to its first shot, s; between shots, s; out of sight this long it loses it, s. */
  layFirst: 7,
  reload: 8,
  loseAfter: 4,
  /** Its turret traverses this fast, rad/s, and fires once laid within this, rad. */
  turretRate: 0.5,
  laid: 0.03,
  /** Fighting, it halts; but more than this from its place in the wedge it drives on to keep up, m. */
  breakOff: 100,
  /** An enemy tank's front turns a shell from beyond `bounceRange` m this share of the time; its front is within `frontArc` rad of its heading. */
  bounceRange: 400,
  bounceChance: 0.5,
  frontArc: (35 * Math.PI) / 180,
} as const;

/** How an ally lays and fires, as the battery's EnemySpec (its spread and lead). */
export const ALLY_SPEC: EnemySpec = {
  ...ENEMY_GUN,
  muzzleSpeed: ALLY.muzzleSpeed,
  spotRange: ALLY.spotRange,
  layFirst: ALLY.layFirst,
  reload: ALLY.reload,
  loseAfter: ALLY.loseAfter,
  muzzleHeight: ALLY.muzzleHeight,
};

/** How good the allies' crews are: Green, Regular or Veteran, each a multiplier on spotting, aim and reactions (as CombatTuning's). */
export type AllySkill = 'green' | 'regular' | 'veteran';
export const ALLY_SKILLS: readonly AllySkill[] = ['green', 'regular', 'veteran'];
export const SKILL: Readonly<Record<AllySkill, { label: string; spot: number; aim: number; react: number }>> = {
  green: { label: 'Green', spot: 0.7, aim: 1.3, react: 1.3 },
  regular: { label: 'Regular', spot: 1, aim: 1, react: 1 },
  veteran: { label: 'Veteran', spot: 1.4, aim: 0.75, react: 0.8 },
};

/** The work caps per step (docs/ctf-plan.md's Quest 3 budget). */
export const UNIT_WORK = {
  /** Sight lines looked along a step, at most: a look is up to two (the hull, then the turret's top). */
  lines: 6,
} as const;

/** What a shot did: missed, hit and bounced off (or did no harm), knocked the target out, or broke an ally's track. */
export type ShotResult = 'miss' | 'bounce' | 'out' | 'tracked';

/**
 * A shot between AI units (the `unit-shot` event): an ally at an enemy of
 * the battery, or an enemy at an ally. Shots at the crew's tank stay the
 * battery's (`enemy-shot`).
 */
export interface UnitShot {
  /** The side that fired: an ally (`by` its index in the troop, `at` an enemy's battery index), or the enemy (the reverse). */
  side: Side;
  by: number;
  at: number;
  from: Vec3;
  to: Vec3;
  hit: boolean;
  result: ShotResult;
  /** How long it flies, s, and how far it was fired, m. */
  flight: number;
  range: number;
}

/** An allied tank as the host keeps it. */
export interface Unit {
  name: string;
  present: boolean;
  alive: boolean;
  /** Its track broken: it fights where it stands. */
  immobile: boolean;
  x: number;
  z: number;
  heading: number;
  /** Along its heading, m/s. */
  speed: number;
  /** Its turret's turn on the hull, rad (+ left). */
  turret: number;
  moving: boolean;
  /** Its place in the wedge (WEDGE). */
  slot: number;
  /** The enemy (a battery index) it has spotted and is laying on or laid on, or -1. */
  target: number;
  tracking: boolean;
  ready: number;
  blind: number;
  /** Shots on this target (its layer corrects with each). */
  shots: number;
  /** Since it last fired, s: its flash gives it away. */
  firedAgo: number;
  /** Until its next look ahead for obstacles, s, and the turn off its way that look chose, rad. */
  lookIn: number;
  steer: number;
  /** Its last look found no clear way ahead: 1 only part of it (slow), 2 none (turning on the spot). */
  cramped: number;
  /** Enemies it has knocked out, and which enemy knocked it out (-1). */
  kills: number;
  by: number;
}

/** The crew's tank as the troop follows it. */
export interface CrewTank {
  x: number;
  z: number;
  heading: number;
  speed: number;
}

/** What a step reads from the rest of the fight. */
export interface TroopContext {
  battery: EnemyBattery;
  crew: Readonly<CrewTank>;
  /** The smoke's check on a line (the troop is engine-free, so the caller says). */
  clear: SightCheck;
  /** Nobody fires: the scenario is over, or the crew's tank is knocked out. */
  hold: boolean;
}

/** A shell on its way, applied when it gets there. */
interface Arrival {
  at: number;
  shot: UnitShot | null;
}

/** A standard normal number from `random`. */
function normal(random: () => number): number {
  const u = Math.max(1e-12, random());
  const v = random();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

/** Ally `slot`'s place in the wedge behind the crew's tank, world x and z, into `out`. */
export function wedgePlace(slot: number, crew: Readonly<CrewTank>, out: [number, number]): [number, number] {
  const [right, back] = WEDGE[slot] ?? WEDGE[0];
  const s = Math.sin(crew.heading);
  const c = Math.cos(crew.heading);
  // Right of heading h is (cos h, −sin h); behind it is (sin h, cos h).
  out[0] = crew.x + c * right + s * back;
  out[1] = crew.z - s * right + c * back;
  return out;
}

function freshUnit(slot: number): Unit {
  return {
    name: ALLY_NAMES[slot] ?? `Ally ${slot + 1}`,
    present: false,
    alive: true,
    immobile: false,
    x: 0,
    z: 0,
    heading: 0,
    speed: 0,
    turret: 0,
    moving: false,
    slot,
    target: -1,
    tracking: false,
    ready: 0,
    blind: 0,
    shots: 0,
    firedAgo: Infinity,
    lookIn: 0,
    steer: 0,
    cramped: 0,
    kills: 0,
    by: -1,
  };
}

/**
 * The troop: the allies, what they and the enemy see of each other, where
 * the allies drive, and who fires at whom. The host steps it; it's out
 * only between start() and stop().
 */
export class Troop {
  readonly units: Unit[] = Array.from({ length: MAX_ALLIES }, (_, k) => freshUnit(k));
  /** Allies out (0 none). */
  count = 0;
  /** The other hull a move is checked against (hullBlocked). */
  private readonly contactHull: Hull2 = { x: 0, z: 0, heading: 0, halfWidth: 0, front: 0, rear: 0 };
  skill: AllySkill = 'regular';
  /** Bumped on every change both pages must agree on (who's out, alive, kills). */
  version = 0;
  /** Sight lines looked along on the last step (the work cap's test reads it). */
  linesLast = 0;
  private time = 0;
  private random: () => number;
  /** The battery's size when the troop started (the pairs below are laid out by it). */
  private enemies = 0;
  /** Per ally and enemy (ally × enemies + enemy): what the ally sees of that enemy, and how far it has got to spotting it. */
  private allyView = new Uint8Array(0);
  private allySpot = new Float32Array(0);
  /** Per enemy and ally (enemy × MAX_ALLIES + ally): what the enemy sees of that ally, and how far it has got to spotting it. */
  private foeView = new Uint8Array(0);
  private foeSpot = new Float32Array(0);
  /** Per enemy: the ally it has (-1), laying on it, until its next shot, out of sight for, shots on it, and since it last fired at anything. */
  private foeTarget = new Int8Array(0);
  private foeTracking = new Uint8Array(0);
  private foeReady = new Float32Array(0);
  private foeBlind = new Float32Array(0);
  private foeShots = new Uint8Array(0);
  private foeFiredAgo = new Float32Array(0);
  /** The next pair the round-robin looks along. */
  private cursor = 0;
  /** The battery it last fought, so stopping lets its enemies go. */
  private battery: EnemyBattery | null = null;
  private readonly arrivals: Arrival[] = Array.from({ length: 16 }, () => ({ at: 0, shot: null }));
  private readonly eye: Vec3 = [0, 0, 0];
  private readonly to: Vec3 = [0, 0, 0];
  private readonly at: [number, number] = [0, 0];
  private readonly place: [number, number] = [0, 0];
  private readonly pose: RoutePose = { x: 0, z: 0, heading: 0 };
  private readonly target: TankTarget = { x: 0, ground: 0, z: 0, heading: 0, speed: 0 };
  private readonly situation = { range: 0, view: 'none' as TankView, moving: false, fired: false, alert: false, driving: false };
  private readonly tankPose: TankPose = { x: 0, z: 0, ground: 0, heading: 0, turretYaw: 0 };

  constructor(seed = 1919) {
    this.random = rng(seed);
  }

  /** Whether a troop is out. */
  get on(): boolean {
    return this.count > 0;
  }

  /**
   * Bring `count` allies out in their wedge behind the crew's tank, facing
   * its way, with `seed` for the dice: none has seen anything yet.
   */
  start(count: number, crew: Readonly<CrewTank>, seed?: number, skill: AllySkill = this.skill): void {
    if (seed !== undefined) this.random = rng(seed);
    this.count = Math.max(0, Math.min(MAX_ALLIES, Math.floor(count)));
    this.skill = skill;
    this.time = 0;
    this.cursor = 0;
    this.enemies = ENEMY_COUNT;
    const pairs = MAX_ALLIES * this.enemies;
    this.allyView = new Uint8Array(pairs);
    this.allySpot = new Float32Array(pairs);
    this.foeView = new Uint8Array(pairs);
    this.foeSpot = new Float32Array(pairs);
    this.foeTarget = new Int8Array(this.enemies).fill(-1);
    this.foeTracking = new Uint8Array(this.enemies);
    this.foeReady = new Float32Array(this.enemies);
    this.foeBlind = new Float32Array(this.enemies);
    this.foeShots = new Uint8Array(this.enemies);
    this.foeFiredAgo = new Float32Array(this.enemies).fill(Infinity);
    for (const a of this.arrivals) a.shot = null;
    for (let k = 0; k < MAX_ALLIES; k++) {
      this.units[k] = freshUnit(k);
      this.units[k].present = k < this.count;
    }
    this.placeAll(crew);
    this.version++;
  }

  /** Take the troop away. */
  stop(): void {
    if (this.count === 0) return;
    this.count = 0;
    for (const u of this.units) u.present = false;
    for (let e = 0; e < this.enemies; e++) this.release(e);
    this.version++;
  }

  /** Every ally at its place in the wedge behind the crew's tank, facing its way, halted (Battle → Advance with a troop → Contact). */
  placeAll(crew: Readonly<CrewTank>): void {
    for (let k = 0; k < this.count; k++) {
      const u = this.units[k];
      wedgePlace(u.slot, crew, this.place);
      u.x = this.place[0];
      u.z = this.place[1];
      u.heading = crew.heading;
      u.speed = 0;
      u.moving = false;
      u.turret = 0;
    }
    this.version++;
  }

  /** The allies have enemy `e` spotted already (Contact): they lay on it as soon as they see it. */
  spotNow(e: number): void {
    for (let k = 0; k < this.count; k++) {
      const i = k * this.enemies + e;
      if (i < this.allySpot.length) this.allySpot[i] = 1;
    }
  }

  /** Enemy `e` fired (at anything, the crew's tank too): its flash gives it away for a while, and it reloads before firing at an ally. */
  enemyFired(e: number, reload: number): void {
    if (e < 0 || e >= this.enemies) return;
    this.foeFiredAgo[e] = 0;
    this.foeReady[e] = Math.max(this.foeReady[e], reload);
  }

  /** Allies still in action, and knocked out. */
  alive(): number {
    let n = 0;
    for (let k = 0; k < this.count; k++) if (this.units[k].alive) n++;
    return n;
  }

  lost(): number {
    return this.count - this.alive();
  }

  /** Enemies the allies have knocked out. */
  kills(): number {
    let n = 0;
    for (let k = 0; k < this.count; k++) n += this.units[k].kills;
    return n;
  }

  /** What ally `k` sees of enemy `e` (as of its last look), and how far it has got to spotting it (tests and the hook). */
  allySees(k: number, e: number): { view: TankView; spot: number } {
    const i = k * this.enemies + e;
    return { view: VIEWS[this.allyView[i] ?? 0], spot: this.allySpot[i] ?? 0 };
  }

  /** What enemy `e` sees of ally `k`, how far it has got to spotting it, and whether it is laying on it (tests and the hook). */
  foeSees(e: number, k: number): { view: TankView; spot: number; tracking: boolean } {
    const i = e * MAX_ALLIES + k;
    return {
      view: VIEWS[this.foeView[i] ?? 0],
      spot: this.foeSpot[i] ?? 0,
      tracking: this.foeTarget[e] === k && this.foeTracking[e] === 1,
    };
  }

  /** The ally enemy `e` is laying on (-1 none). */
  foeTargetOf(e: number): number {
    return this.foeTracking[e] === 1 ? this.foeTarget[e] : -1;
  }

  /**
   * `dt` s on: shells arriving, the round-robin looks, spotting both ways,
   * the allies laying and firing on what they have spotted, the enemies on
   * the allies they have, and the allies driving to their places. Shots
   * fired go into `out` (cleared first); returns how many.
   */
  step(dt: number, ctx: Readonly<TroopContext>, out: UnitShot[]): number {
    out.length = 0;
    if (this.count === 0) return 0;
    this.battery = ctx.battery;
    this.time += dt;
    this.arrive(ctx.battery);
    if (this.enemies !== ENEMY_COUNT) {
      // The map changed under a troop: its pairs no longer fit the battery.
      this.stop();
      return 0;
    }
    this.look(ctx);
    this.spot(dt, ctx);
    for (let k = 0; k < this.count; k++) this.fightAlly(k, dt, ctx, out);
    for (let e = 0; e < this.enemies; e++) this.fightFoe(e, dt, ctx, out);
    for (let k = 0; k < this.count; k++) this.drive(k, dt, ctx);
    return out.length;
  }

  /** Shells that have got there: an ally knocked out or its track broken, an enemy knocked out. */
  private arrive(battery: EnemyBattery): void {
    for (const a of this.arrivals) {
      const shot = a.shot;
      if (!shot || this.time < a.at) continue;
      a.shot = null;
      if (shot.side === 'ally') {
        if (shot.result === 'out' && battery.kill(shot.at)) {
          const u = this.units[shot.by];
          if (u) u.kills++;
          this.version++;
        }
        continue;
      }
      const u = this.units[shot.at];
      if (!u?.present || !u.alive) continue;
      if (shot.result === 'out') {
        u.alive = false;
        u.by = shot.by;
        u.tracking = false;
        u.target = -1;
        u.speed = 0;
        u.moving = false;
        this.version++;
      } else if (shot.result === 'tracked' && !u.immobile) {
        u.immobile = true;
        this.version++;
      }
    }
  }

  /** A shell on its way. */
  private send(shot: UnitShot): void {
    let slot = this.arrivals.find((a) => a.shot === null);
    if (!slot) slot = this.arrivals.reduce((p, q) => (p.at < q.at ? p : q));
    slot.at = this.time + shot.flight;
    slot.shot = shot;
  }

  /**
   * The round-robin looks: from the cursor, each pair in turn (an ally
   * looking for an enemy, then an enemy looking for an ally), skipping
   * pairs out of range or out of the fight at no cost, until this step's
   * sight lines are spent.
   */
  private look(ctx: Readonly<TroopContext>): void {
    const pairs = MAX_ALLIES * this.enemies;
    const total = 2 * pairs;
    let lines = 0;
    for (let n = 0; n < total && lines + 2 <= UNIT_WORK.lines; n++) {
      const p = this.cursor;
      this.cursor = (this.cursor + 1) % total;
      if (p < pairs) {
        const k = Math.floor(p / this.enemies);
        const e = p % this.enemies;
        lines += this.allyLook(k, e, ctx);
      } else {
        const q = p - pairs;
        const e = Math.floor(q / MAX_ALLIES);
        const k = q % MAX_ALLIES;
        lines += this.foeLook(e, k, ctx);
      }
    }
    this.linesLast = lines;
  }

  /** Ally `k` looks for enemy `e`; returns the sight lines it took. */
  private allyLook(k: number, e: number, ctx: Readonly<TroopContext>): number {
    const i = k * this.enemies + e;
    const u = this.units[k];
    const g = ctx.battery.guns[e];
    if (k >= this.count || !u.alive || !g?.present || !g.alive) {
      this.allyView[i] = 0;
      return 0;
    }
    gunNear(e, u.x, u.z, this.at, g.d, g.off);
    const range = Math.hypot(this.at[0] - u.x, this.at[1] - u.z);
    // No further than the weather lets it see, or an enemy's flash carries (F5.11).
    if (range > seeRange(ALLY.spotRange, this.foeFiredAgo[e] < SPOTTING.firedFor)) {
      this.allyView[i] = 0;
      return 0;
    }
    this.eye[0] = u.x;
    this.eye[1] = driveHeight(u.x, u.z) + ALLY.eye;
    this.eye[2] = u.z;
    const ground = driveHeight(this.at[0], this.at[1]);
    const open = () => !groundBlocks(this.eye, this.to) && !obstaclesBlock(this.eye, this.to) && ctx.clear(this.eye, this.to);
    this.to[0] = this.at[0];
    this.to[2] = this.at[1];
    if (!drives(e)) {
      // A gun dug in shows only its shield: a small target, as a tank's turret over cover.
      this.to[1] = ground + GUN_SHIELD.middle;
      this.allyView[i] = open() ? VIEW_TURRET : VIEW_NONE;
      return 1;
    }
    this.to[1] = ground + HULL_SIGHT;
    if (open()) {
      this.allyView[i] = VIEW_FULL;
      return 1;
    }
    this.to[1] = ground + sizeOf(e).height - 0.3;
    this.allyView[i] = open() ? VIEW_TURRET : VIEW_NONE;
    return 2;
  }

  /** Enemy `e` looks for ally `k` (as the battery looks for the crew's tank); returns the sight lines it took. */
  private foeLook(e: number, k: number, ctx: Readonly<TroopContext>): number {
    const i = e * MAX_ALLIES + k;
    const u = this.units[k];
    const g = ctx.battery.guns[e];
    if (k >= this.count || !u.alive || !g?.present || !g.alive || !fights(e)) {
      this.foeView[i] = 0;
      return 0;
    }
    gunNear(e, u.x, u.z, this.at, g.d, g.off);
    if (Math.hypot(this.at[0] - u.x, this.at[1] - u.z) > seeRange(specOf(e).spotRange, u.firedAgo < SPOTTING.firedFor)) {
      this.foeView[i] = 0;
      return 0;
    }
    const view = ctx.battery.viewOf(e, this.asTarget(u), ctx.clear, TANK_SILHOUETTE.height, u.firedAgo < SPOTTING.firedFor);
    this.foeView[i] = view === 'full' ? VIEW_FULL : view === 'turret' ? VIEW_TURRET : VIEW_NONE;
    return 2;
  }

  /** Ally `u` as an enemy sees it: the battery's view of a tank. */
  private asTarget(u: Readonly<Unit>): TankTarget {
    const t = this.target;
    t.x = u.x;
    t.z = u.z;
    t.ground = driveHeight(u.x, u.z);
    t.heading = u.heading;
    t.speed = u.speed;
    return t;
  }

  /** Spotting both ways, from each pair's last look (as the battery's spotting, F3.10). */
  private spot(dt: number, ctx: Readonly<TroopContext>): void {
    const battery = ctx.battery;
    const s = this.situation;
    let alert = battery.shotsFired + battery.truckShots > 0;
    for (let e = 0; e < this.enemies && !alert; e++) alert = this.foeFiredAgo[e] < Infinity;
    for (let k = 0; k < this.count && !alert; k++) alert = this.units[k].firedAgo < Infinity;
    for (let e = 0; e < this.enemies; e++) this.foeFiredAgo[e] += dt;
    const skill = SKILL[this.skill];
    for (let k = 0; k < this.count; k++) {
      const u = this.units[k];
      u.firedAgo += dt;
      for (let e = 0; e < this.enemies; e++) {
        const i = k * this.enemies + e;
        const g = battery.guns[e];
        const view = VIEWS[this.allyView[i]];
        if (view !== 'none' && u.alive && this.allySpot[i] < 1) {
          gunNear(e, u.x, u.z, this.at, g.d, g.off);
          s.range = Math.hypot(this.at[0] - u.x, this.at[1] - u.z);
          s.view = view;
          s.moving = drives(e) && g.moving;
          s.fired = this.foeFiredAgo[e] < SPOTTING.firedFor;
          s.alert = alert;
          s.driving = u.moving;
          this.allySpot[i] = Math.min(1, this.allySpot[i] + spotRate(s, skill.spot) * dt);
        } else if (view === 'none') {
          this.allySpot[i] = Math.max(0, this.allySpot[i] - SPOTTING.forget * dt);
        }
      }
    }
    for (let e = 0; e < this.enemies; e++) {
      const g = battery.guns[e];
      for (let k = 0; k < this.count; k++) {
        const i = e * MAX_ALLIES + k;
        const u = this.units[k];
        const view = VIEWS[this.foeView[i]];
        if (view !== 'none' && this.foeSpot[i] < 1) {
          gunNear(e, u.x, u.z, this.at, g.d, g.off);
          s.range = Math.hypot(this.at[0] - u.x, this.at[1] - u.z);
          s.view = view;
          s.moving = Math.abs(u.speed) > SPOTTING.movingSpeed;
          s.fired = u.firedAgo < SPOTTING.firedFor;
          s.alert = alert;
          s.driving = drives(e) && g.moving;
          this.foeSpot[i] = Math.min(1, this.foeSpot[i] + spotRate(s, battery.tuning.spot) * dt);
        } else if (view === 'none') {
          this.foeSpot[i] = Math.max(0, this.foeSpot[i] - SPOTTING.forget * dt);
        }
      }
    }
  }

  /** Ally `k` takes, lays on and fires at the nearest enemy it has spotted and sees. */
  private fightAlly(k: number, dt: number, ctx: Readonly<TroopContext>, out: UnitShot[]): void {
    const u = this.units[k];
    if (!u.alive) return;
    const battery = ctx.battery;
    const skill = SKILL[this.skill];
    // Its target knocked out or gone: it looks again.
    if (u.target >= 0 && !(battery.guns[u.target]?.present && battery.guns[u.target].alive)) {
      u.target = -1;
      u.tracking = false;
    }
    let best = -1;
    let bestRange = Infinity;
    for (let e = 0; e < this.enemies; e++) {
      const i = k * this.enemies + e;
      if (this.allyView[i] === VIEW_NONE || this.allySpot[i] < 1) continue;
      const g = battery.guns[e];
      gunNear(e, u.x, u.z, this.at, g.d, g.off);
      const range = Math.hypot(this.at[0] - u.x, this.at[1] - u.z);
      if (range < bestRange) {
        best = e;
        bestRange = range;
      }
    }
    if (best >= 0 && (!u.tracking || u.target !== best)) {
      // A new target, or the one it had: it keeps the one it is laid on while it still sees it.
      const keep = u.tracking && u.target >= 0 && this.allyView[k * this.enemies + u.target] !== VIEW_NONE;
      if (!keep) {
        u.ready = ALLY.layFirst * skill.react;
        u.shots = 0;
        u.target = best;
        u.tracking = true;
        u.blind = 0;
      }
    }
    const sees = u.target >= 0 && this.allyView[k * this.enemies + u.target] !== VIEW_NONE;
    if (u.tracking && !sees) {
      u.blind += dt;
      if (u.blind >= ALLY.loseAfter) {
        u.tracking = false;
        u.target = -1;
      }
    } else if (sees) {
      u.blind = 0;
    }
    // The turret: on the target while it has one, else back to the front.
    let want = 0;
    if (u.target >= 0) {
      const g = battery.guns[u.target];
      gunNear(u.target, u.x, u.z, this.at, g.d, g.off);
      want = wrapAngle(Math.atan2(-(this.at[0] - u.x), -(this.at[1] - u.z)) - u.heading);
    }
    const off = wrapAngle(want - u.turret);
    const step = ALLY.turretRate * dt;
    u.turret = wrapAngle(u.turret + Math.max(-step, Math.min(step, off)));
    if (!u.tracking) return;
    u.ready -= dt;
    if (ctx.hold || u.ready > 0 || !sees || Math.abs(off) > ALLY.laid || Math.abs(u.speed) > 0.5) return;
    out.push(this.allyFire(k, u.target, battery));
    u.ready = ALLY.reload * skill.react;
  }

  /**
   * Ally `k` fires at enemy `e` now (the tests call it too): a die roll with
   * the battery's spread at this skill's aim, on the enemy's shield or
   * silhouette as it shows from there. A hit knocks a gun or a lorry out,
   * and a tank unless it strikes its front from far off and bounces.
   */
  allyFire(k: number, e: number, battery: EnemyBattery): UnitShot {
    const u = this.units[k];
    const g = battery.guns[e];
    const skill = SKILL[this.skill];
    gunNear(e, u.x, u.z, this.at, g.d, g.off);
    const ex = this.at[0];
    const ez = this.at[1];
    const ground = driveHeight(ex, ez);
    const dx = ex - u.x;
    const dz = ez - u.z;
    const range = Math.hypot(dx, dz) || 1;
    const ux = dx / range;
    const uz = dz / range;
    // Along the line of fire and across it (to its right).
    const rx = -uz;
    const rz = ux;
    const speed = drives(e) && g.moving ? ENEMY_TANK.speed : 0;
    const spread = shotSpread(u.shots, range, speed, ALLY_SPEC, skill.aim);
    const across = normal(this.random) * spread;
    const up = normal(this.random) * spread;
    let halfWidth: number;
    let halfHeight: number;
    let middle: number;
    if (!drives(e)) {
      halfWidth = GUN_SHIELD.halfWidth;
      halfHeight = GUN_SHIELD.halfHeight;
      middle = GUN_SHIELD.middle;
    } else {
      enemyPose(e, g.d, g.off, this.pose);
      const size = sizeOf(e);
      const rel = this.pose.heading - Math.atan2(-ux, -uz);
      halfWidth = 0.5 * (Math.abs(Math.cos(rel)) * size.width + Math.abs(Math.sin(rel)) * size.length);
      halfHeight = size.height / 2;
      middle = size.height / 2;
    }
    const hit = Math.abs(across) <= halfWidth && Math.abs(up) <= halfHeight;
    let result: ShotResult = 'miss';
    if (hit) {
      result = 'out';
      if (isTank(e)) {
        // Its front faces the shooter: (−sin h, −cos h) against the way back to it.
        const facing = -Math.sin(this.pose.heading) * -ux + -Math.cos(this.pose.heading) * -uz;
        if (facing > Math.cos(ALLY.frontArc) && range > ALLY.bounceRange && this.random() < ALLY.bounceChance) result = 'bounce';
      }
    }
    const from: Vec3 = [
      u.x + Math.sin(u.heading + u.turret) * -ALLY.muzzleAhead,
      driveHeight(u.x, u.z) + ALLY.muzzleHeight,
      u.z + Math.cos(u.heading + u.turret) * -ALLY.muzzleAhead,
    ];
    const to: Vec3 = [0, 0, 0];
    if (hit) {
      const near = Math.min(halfWidth, 1.4);
      to[0] = ex + rx * across - ux * near;
      to[2] = ez + rz * across - uz * near;
      to[1] = ground + middle + up;
    } else {
      // Low: into the ground short of it. High or wide: on past, landing well beyond.
      const short = up < -halfHeight ? Math.min(40, Math.max(4, (-halfHeight - up) * 15)) : -120;
      to[0] = ex + rx * across - ux * short;
      to[2] = ez + rz * across - uz * short;
      to[1] = driveHeight(to[0], to[2]);
    }
    const flight = Math.hypot(to[0] - from[0], to[2] - from[2]) / ALLY.muzzleSpeed;
    u.shots++;
    u.firedAgo = 0;
    const shot: UnitShot = { side: 'ally', by: k, at: e, from, to, hit, result, flight, range };
    this.send(shot);
    return shot;
  }

  /**
   * Enemy `e` takes, lays on and fires at the nearest ally it has spotted
   * and sees, while it hasn't the crew's tank (the battery fights that).
   * A tank halts while it has one.
   */
  private fightFoe(e: number, dt: number, ctx: Readonly<TroopContext>, out: UnitShot[]): void {
    const battery = ctx.battery;
    const g = battery.guns[e];
    if (!g?.present || !g.alive || !fights(e)) {
      this.release(e);
      return;
    }
    const spec = specOf(e);
    const react = battery.tuning.react;
    let target = this.foeTarget[e];
    if (target >= 0 && !this.units[target].alive) {
      target = -1;
      this.foeTracking[e] = 0;
    }
    let best = -1;
    let bestRange = Infinity;
    for (let k = 0; k < this.count; k++) {
      const i = e * MAX_ALLIES + k;
      if (this.foeView[i] === VIEW_NONE || this.foeSpot[i] < 1 || !this.units[k].alive) continue;
      const u = this.units[k];
      gunNear(e, u.x, u.z, this.at, g.d, g.off);
      const range = Math.hypot(this.at[0] - u.x, this.at[1] - u.z);
      if (range < bestRange) {
        best = k;
        bestRange = range;
      }
    }
    const seesTarget = target >= 0 && this.foeView[e * MAX_ALLIES + target] !== VIEW_NONE;
    if (best >= 0 && !(this.foeTracking[e] && seesTarget)) {
      if (!this.foeTracking[e] || target !== best) {
        this.foeReady[e] = Math.max(this.foeReady[e], spec.layFirst * react);
        this.foeShots[e] = 0;
      }
      target = best;
      this.foeTracking[e] = 1;
      this.foeBlind[e] = 0;
    }
    this.foeTarget[e] = target;
    const sees = target >= 0 && this.foeView[e * MAX_ALLIES + target] !== VIEW_NONE;
    if (this.foeTracking[e] && !sees) {
      this.foeBlind[e] += dt;
      if (this.foeBlind[e] >= spec.loseAfter) {
        this.foeTracking[e] = 0;
        this.foeTarget[e] = -1;
      }
    } else if (sees) {
      this.foeBlind[e] = 0;
    }
    const engaged = this.foeTracking[e] === 1 && !g.tracking;
    if (g.engaged !== engaged) {
      g.engaged = engaged;
      battery.version++;
    }
    if (this.foeReady[e] > 0) this.foeReady[e] -= dt;
    if (!engaged || !sees || ctx.hold || this.foeReady[e] > 0) return;
    out.push(this.foeFire(e, this.foeTarget[e], battery));
    this.foeReady[e] = spec.reload * react;
  }

  /** Enemy `e` lets ally `k` go: nothing laid, a tank free to drive on. */
  private release(e: number): void {
    if (e >= this.foeTarget.length) return;
    this.foeTarget[e] = -1;
    this.foeTracking[e] = 0;
    const g = this.battery?.guns[e];
    if (g?.engaged) {
      g.engaged = false;
      if (this.battery) this.battery.version++;
    }
  }

  /**
   * Enemy `e` fires at ally `k` now (the tests call it too): the battery's
   * own fall of shot on a Sherman's silhouette (resolveShot), and where a
   * hit strikes it the crew's damage model's (resolveDamage): through the
   * armour knocks it out, through the running gear breaks a track.
   */
  foeFire(e: number, k: number, battery: EnemyBattery): UnitShot {
    const u = this.units[k];
    const g = battery.guns[e];
    const i = e * MAX_ALLIES + k;
    const view = VIEWS[this.foeView[i]] === 'turret' ? 'turret' : 'full';
    const shot = resolveShot(e, this.asTarget(u), this.foeShots[e], this.random, g.d, { aim: battery.tuning.aim, view, off: g.off });
    let result: ShotResult = 'miss';
    if (shot.hit) {
      const p = this.tankPose;
      p.x = u.x;
      p.z = u.z;
      p.ground = driveHeight(u.x, u.z);
      p.heading = u.heading;
      p.turretYaw = u.turret;
      const damage = resolveDamage(shot.from, shot.to, shot.range, p, this.random);
      result = !damage.through ? 'bounce' : damage.zone === 'running-gear' ? 'tracked' : 'out';
    }
    this.foeShots[e]++;
    this.foeFiredAgo[e] = 0;
    const out: UnitShot = {
      side: 'enemy',
      by: e,
      at: k,
      from: shot.from,
      to: shot.to,
      hit: shot.hit,
      result,
      flight: shot.flight,
      range: shot.range,
    };
    this.send(out);
    return out;
  }

  /** Whether ally `k`, heading `was` where it stands, would come too near the crew's tank or another of the troop at (x, z) heading `h`. */
  private hullBlocked(k: number, was: number, x: number, z: number, h: number, crew: Readonly<CrewTank>): boolean {
    const u = this.units[k];
    const w = AI_HULL.halfWidth;
    const f = AI_HULL.front;
    const r = AI_HULL.rear;
    const other = this.contactHull;
    other.x = crew.x;
    other.z = crew.z;
    other.heading = crew.heading;
    other.halfWidth = CREW_HULL.halfWidth;
    other.front = CREW_HULL.front;
    other.rear = CREW_HULL.rear;
    if (moveBlocked(u.x, u.z, was, x, z, h, w, f, r, other)) return true;
    other.halfWidth = w;
    other.front = f;
    other.rear = r;
    for (let j = 0; j < this.count; j++) {
      if (j === k) continue;
      const o = this.units[j];
      other.x = o.x;
      other.z = o.z;
      other.heading = o.heading;
      if (moveBlocked(u.x, u.z, was, x, z, h, w, f, r, other)) return true;
    }
    return false;
  }

  /**
   * Ally `k` drives to its place in the wedge (or halts there, or to fight),
   * keeping apart from the others and the crew's tank, and turning off its
   * way round houses, walls, rocks, ditches and water it sees ahead.
   */
  private drive(k: number, dt: number, ctx: Readonly<TroopContext>): void {
    const u = this.units[k];
    if (!u.alive || u.immobile) {
      u.speed = 0;
      if (u.moving) {
        u.moving = false;
        this.version++;
      }
      return;
    }
    const crew = ctx.crew;
    wedgePlace(u.slot, crew, this.place);
    const px = this.place[0] - u.x;
    const pz = this.place[1] - u.z;
    const d = Math.hypot(px, pz);
    const crewSpeed = Math.max(0, crew.speed);
    let want: number;
    let wx: number;
    let wz: number;
    if (u.tracking && d < ALLY.breakOff) {
      // Halted to fight.
      want = 0;
      wx = -Math.sin(u.heading);
      wz = -Math.cos(u.heading);
    } else if (d < ALLY.arrive) {
      want = crewSpeed > 0.5 ? crewSpeed : 0;
      wx = -Math.sin(crewSpeed > 0.5 ? crew.heading : u.heading);
      wz = -Math.cos(crewSpeed > 0.5 ? crew.heading : u.heading);
    } else {
      want = Math.min(ALLY.speed, crewSpeed + ALLY.follow * (d - ALLY.arrive));
      wx = px / d;
      wz = pz / d;
    }
    if (want > 0) {
      // Keep apart: pushed away from each friend nearer than keepApart, the harder the nearer.
      const push = (ox: number, oz: number) => {
        const ax = u.x - ox;
        const az = u.z - oz;
        const n = Math.hypot(ax, az);
        if (n >= ALLY.keepApart || n < 1e-6) return;
        const w = (1.5 * (ALLY.keepApart - n)) / ALLY.keepApart;
        wx += (ax / n) * w;
        wz += (az / n) * w;
      };
      push(crew.x, crew.z);
      for (let j = 0; j < this.count; j++) if (j !== k && this.units[j].alive) push(this.units[j].x, this.units[j].z);
    }
    const way = Math.atan2(-wx, -wz);
    // Look ahead every so often for a clear way: straight on, else the nearest turn off it that is clear,
    // else the turn clear furthest, slowly (or turning on the spot if none is clear even a few metres).
    u.lookIn -= dt;
    if (want <= 0) {
      u.steer = 0;
      u.lookIn = 0;
    } else if (u.lookIn <= 0) {
      u.lookIn = ALLY.lookEvery;
      let best = 0;
      let bestClear = -1;
      for (const turn of STEERS) {
        const clear = clearFor(u.x, u.z, way + turn);
        if (clear > bestClear) {
          best = turn;
          bestClear = clear;
        }
        if (clear >= ALLY.look) break;
      }
      u.steer = best;
      u.cramped = bestClear < ALLY.look ? (bestClear >= 5 ? 1 : 2) : 0;
    }
    if (u.cramped === 1) want = Math.min(want, ALLY.pivotSpeed);
    else if (u.cramped === 2) want = 0;
    // Tanks turn on the spot: it turns to its way whether moving or not.
    const err = wrapAngle(way + u.steer - u.heading);
    const turn = ALLY.turnRate * dt;
    const was = u.heading;
    u.heading = wrapAngle(u.heading + Math.max(-turn, Math.min(turn, err)));
    if (Math.abs(err) > ALLY.pivot) want = Math.min(want, ALLY.pivotSpeed);
    const dv = want - u.speed;
    u.speed += dv > 0 ? Math.min(dv, ALLY.accel * dt) : Math.max(dv, -ALLY.brake * dt);
    const nx = u.x - Math.sin(u.heading) * u.speed * dt;
    const nz = u.z - Math.cos(u.heading) * u.speed * dt;
    // Never into a house, wall or rock: it stops against it, as the crew's tank does. Nor into the crew's tank or another of the troop (docs/tank-collisions.md).
    const near = nearestObstacle(nx, nz, ALLY_TOUCH + 1);
    const bumped = this.hullBlocked(k, was, nx, nz, u.heading, crew);
    if (bumped && this.hullBlocked(k, was, u.x, u.z, u.heading, crew)) u.heading = was;
    if (bumped || (near < ALLY_TOUCH && near < nearestObstacle(u.x, u.z, ALLY_TOUCH + 1))) {
      u.speed = 0;
    } else {
      u.x = nx;
      u.z = nz;
    }
    const moving = u.speed > 0.3;
    if (moving !== u.moving) {
      u.moving = moving;
      this.version++;
    }
  }
}

/** An ally keeps its middle this far from a house, wall or rock, m: its hull's half diagonal and a margin. */
export const ALLY_CLEAR = 4.5;
const normal2: [number, number] = [0, 0];

/**
 * Whether an ally won't drive over (x, z): past a finite map's edge, by a
 * house, wall or rock, or in water deeper than a ford. Dips in the rolling
 * ground are fine (unlike the crewmate driver's planned way, which keeps
 * out of the training area's ditch).
 */
export function allyBlocked(x: number, z: number): boolean {
  return blockedWithin(x, z, ALLY_CLEAR);
}

/**
 * A tank's middle comes no nearer than this to a house, wall or rock
 * squeezing out of a wall's margin (the crew's driver's way near its start
 * and goal, src/sim/road-graph.ts squeeze), m: its hull's half length.
 */
export const SQUEEZE_CLEAR = 3;

/** Whether a tank can't stand at (x, z) even squeezing past a wall (SQUEEZE_CLEAR): as allyBlocked, nearer the walls. */
export function squeezeBlocked(x: number, z: number): boolean {
  return blockedWithin(x, z, SQUEEZE_CLEAR);
}

function blockedWithin(x: number, z: number, clear: number): boolean {
  const map = activeMap();
  if (!map.repeats && pastEdgeLine(map.size / 2, map.edge?.barrier ?? 0, map.edge?.wiggle, x, z)) return true;
  if (onBridgeWay(x, z, clear)) return false;
  const count = nearCount(OBSTACLES, x, z, clear);
  for (let i = 0; i < count; i++) if (obstacleDistance(NEAR[i], x, z, normal2) < clear) return true;
  return waterDepth(x, z) > FORDING;
}

/** The deepest water an AI tank drives through, m: a Sherman fords about a metre unprepared (F5.20: Two Farms' fords are 0.4 to 0.8 m). */
export const FORDING = 0.9;

/** Points along a way an ally looks at, m ahead: not where it stands, which needn't be clear (it may be turning away from a wall). */
export const LOOK_AT = [2.5, 5, 10, 15, ALLY.look] as const;

/** How far the way from (x, z) along heading `h` is clear, m: ALLY.look if all of it, else the last clear point looked at (0 none). */
export function clearFor(x: number, z: number, h: number): number {
  const sx = -Math.sin(h);
  const sz = -Math.cos(h);
  let clear = 0;
  for (let i = 0; i < LOOK_AT.length; i++) {
    const d = LOOK_AT[i];
    if (allyBlocked(x + sx * d, z + sz * d)) return clear;
    clear = d;
  }
  return clear;
}

/** The nearest house, wall or rock to (x, z) within `reach`, m (reach if none). */
export function nearestObstacle(x: number, z: number, reach: number): number {
  let d = reach;
  const count = nearCount(OBSTACLES, x, z, reach);
  for (let i = 0; i < count; i++) d = Math.min(d, obstacleDistance(NEAR[i], x, z, normal2));
  return d;
}

/** An ally's middle never comes nearer than this to a house, wall or rock, m: its hull's half width and a margin. */
export const ALLY_TOUCH = 2.2;

/** The turns off its way an ally tries, nearest first, rad. */
export const STEERS = [0, 0.35, -0.35, 0.7, -0.7, 1.05, -1.05, 1.4, -1.4, 1.75, -1.75];

const VIEW_NONE = 0;
const VIEW_TURRET = 1;
const VIEW_FULL = 2;
const VIEWS: readonly TankView[] = ['none', 'turret', 'full'];

/** Whether enemy `e` fights at all: a column lorry never fires. */
function fights(e: number): boolean {
  return specOf(e).layFirst !== Infinity;
}

/** The troop as both pages share it (the `units` event): who is out, their names, who is alive or tracked, the kills, the skill. */
export interface TroopShared {
  on: boolean;
  skill: AllySkill;
  names: string[];
  alive: boolean[];
  immobile: boolean[];
  kills: number[];
  /** Which enemy knocked each out (a battery index), or -1. */
  by: number[];
  v: number;
}

export function noTroop(): TroopShared {
  return { on: false, skill: 'regular', names: [], alive: [], immobile: [], kills: [], by: [], v: 0 };
}

/** The troop's shared state. */
export function troopShared(t: Troop): TroopShared {
  const list = t.units.slice(0, t.count);
  return {
    on: t.on,
    skill: t.skill,
    names: list.map((u) => u.name),
    alive: list.map((u) => u.alive),
    immobile: list.map((u) => u.immobile),
    kills: list.map((u) => u.kills),
    by: list.map((u) => u.by),
    v: t.version,
  };
}

/** Read the `units` event, or null if it is malformed. */
export function parseTroop(raw: unknown): TroopShared | null {
  const e = raw as Partial<Record<keyof TroopShared, unknown>>;
  if (typeof e?.on !== 'boolean' || !Array.isArray(e.names) || typeof e.v !== 'number') return null;
  const n = Math.min(MAX_ALLIES, e.names.length);
  const list = (v: unknown) => (Array.isArray(v) ? (v as unknown[]) : []);
  const alive = list(e.alive);
  const immobile = list(e.immobile);
  const kills = list(e.kills);
  const by = list(e.by);
  return {
    on: e.on,
    skill: ALLY_SKILLS.includes(e.skill as AllySkill) ? (e.skill as AllySkill) : 'regular',
    names: Array.from({ length: n }, (_, k) =>
      typeof (e.names as unknown[])[k] === 'string' ? ((e.names as unknown[])[k] as string) : ALLY_NAMES[k],
    ),
    alive: Array.from({ length: n }, (_, k) => alive[k] !== false),
    immobile: Array.from({ length: n }, (_, k) => immobile[k] === true),
    kills: Array.from({ length: n }, (_, k) => (typeof kills[k] === 'number' ? (kills[k] as number) : 0)),
    by: Array.from({ length: n }, (_, k) => (typeof by[k] === 'number' ? (by[k] as number) : -1)),
    v: e.v,
  };
}

/** Read a `unit-shot` event, or null if it is malformed. */
export function parseUnitShot(raw: unknown): UnitShot | null {
  const e = raw as Record<string, unknown>;
  const vec = (v: unknown): v is Vec3 => Array.isArray(v) && v.length === 3 && v.every((n) => typeof n === 'number' && Number.isFinite(n));
  const index = (v: unknown, max: number) => typeof v === 'number' && Number.isInteger(v) && v >= 0 && v < max;
  if (e?.side !== 'ally' && e?.side !== 'enemy') return null;
  const ally = e.side === 'ally';
  if (!index(e.by, ally ? MAX_ALLIES : ENEMY_COUNT) || !index(e.at, ally ? ENEMY_COUNT : MAX_ALLIES) || !vec(e.from) || !vec(e.to))
    return null;
  if (typeof e.hit !== 'boolean' || typeof e.flight !== 'number' || !['miss', 'bounce', 'out', 'tracked'].includes(e.result as string))
    return null;
  return {
    side: e.side,
    by: e.by as number,
    at: e.at as number,
    from: e.from,
    to: e.to,
    hit: e.hit,
    result: e.result as ShotResult,
    flight: Math.max(0, Math.min(5, e.flight)),
    range: typeof e.range === 'number' ? e.range : 0,
  };
}

/** One line for the menu. */
export function troopLine(s: Readonly<TroopShared>): string {
  if (!s.on) return 'No troop out';
  const alive = s.alive.filter(Boolean).length;
  const kills = s.kills.reduce((a, b) => a + b, 0);
  const who = s.names.map((n, k) => (s.alive[k] ? (s.immobile[k] ? `${n} (track off)` : n) : `${n} (knocked out)`)).join(', ');
  return `${who}. ${alive} of ${s.names.length} in action, ${kills} enemies knocked out by the troop. ${SKILL[s.skill].label} crews`;
}
