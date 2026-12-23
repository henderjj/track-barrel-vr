import { createSystem, type Entity, type InstancedMesh, Matrix4, type Mesh, Quaternion, Euler, Vector3 } from '@iwsdk/core';
import { crewPresence } from '../net/crew-presence.js';
import { PacketType } from '../net/pose-codec.js';
import { StateBuffer } from '../net/state-buffer.js';
import type { TankHeader } from '../net/tank-codec.js';
import { createUnitsFrame, decodeUnits, encodeUnits, UnitFlag, unitsKind, type UnitsFrame, UNITS_MAX_BYTES } from '../net/units-codec.js';
import { ALLY_MUZZLE, ALLY_TURRET_RING, createAllyTankMeshes } from '../scene-assets/ally-tank.scene-asset.js';
import { createEnemyTankMeshes, TANK_MUZZLE, TURRET_RING } from '../scene-assets/enemy-tank.scene-asset.js';
import { createBurst, createMuzzleFlash, createTracer } from '../scene-assets/loading.scene-asset.js';
import { createTankRemainsMeshes } from '../scene-assets/tank-remains.scene-asset.js';
import { AI_TANK_TARGETS, AI_TARGET_FIRST, AI_TARGETS, AI_WRECK_TARGETS, type HitFace, type Vec3 } from '../sim/ballistics.js';
import { crewLog } from '../sim/crew-board.js';
import { enemyName, GUN_SHIELD, type SightCheck } from '../sim/enemy-guns.js';
import { ENEMY_TANK } from '../sim/enemy-tanks.js';
import { AMMO, smokeBlocks } from '../sim/ammo.js';
import { activeMap, onMapChange } from '../sim/maps/active-map.js';
import { TWO_FARMS } from '../sim/maps/two-farms.js';
import {
  homesOf,
  noSkirmish,
  parseSkirmish,
  Skirmish,
  SKIRMISH,
  skirmishBrief,
  skirmishLine,
  type SkirmishShared,
} from '../sim/skirmish.js';
import { runOnProgress } from '../sim/ctf-zone.js';
import {
  CaptureTheFlag,
  CTF,
  CTF_BRIEF_SAY,
  ctfBegun,
  ctfBrief,
  ctfClockNote,
  ctfLine,
  ctfNews,
  type CtfDifficulty,
  type CtfLength,
  type CtfPractice,
  type CtfSettings,
  type CtfShared,
  type CtfStyle,
  CTF_DIFFICULTIES,
  CTF_STYLES,
  defaultCtfSettings,
  flagHomes,
  noCtf,
  parseCtf,
} from '../sim/ctf.js';
import {
  type FightContext,
  type FightCrew,
  fightName,
  type FightShared,
  fightShared,
  type FightShot,
  GUN_FIRST,
  MAX_FIGHT,
  MAX_GUNS,
  MAX_SIDE,
  MAX_UNITS,
  noFight,
  teamOf,
  parseFight,
  parseFightShot,
} from '../sim/tank-ai.js';
import { wrapTile } from '../sim/terrain.js';
import { driveHeight } from '../sim/course.js';
import {
  ALLY,
  type AllySkill,
  type CrewTank,
  noTroop,
  parseTroop,
  parseUnitShot,
  Troop,
  type TroopShared,
  troopLine,
  troopShared,
  type UnitShot,
} from '../sim/units.js';
import { damageState, repairTank, takeHit } from './damage-system.js';
import { placeTank, resetTank, tankState } from './drive-system.js';
import { aimEnemyAt, creditKill, enemyBattery, enemyFiredAt, enemyHoldingFire, enemyShotListeners } from './enemy-system.js';
import { decidedListeners, setFaceOff, setFacePose } from './firing-system.js';
import { setAmmoRack } from './loading-system.js';
import { needMap } from './map-need.js';
import { netLink } from './net-system.js';
import { turretState } from './turret-system.js';
import { laySmoke, smokeClouds, smokeNow } from './smoke-system.js';
import { castsBlob } from './sun-system.js';
import { frameDelta } from '../sim/frame-clock.js';
import { addSolid, addSolidSource, AI_HULL, GUN_HULL } from '../sim/tank-contact.js';
import type { Job } from '../sim/team-ai.js';
import {
  buildReport,
  giveOrder,
  noReport,
  orderReply,
  parseReport,
  parseTroopOrder,
  REPORT_EVERY,
  type TroopOrder,
  type TroopReport,
} from '../sim/troop-orders.js';
import { gridRef } from '../sim/field-map.js';
import type { Trip } from '../sim/road-graph.js';
import { hideInsideHull } from './hull-clip.js';
import type { TrackFootprint } from '../sim/effects.js';
import { effectsGunFired, effectsShellStruck, effectsTrackDust, UNIT_TRAILS } from './effects-system.js';

/** The host sends the units packet this often, Hz (docs/ctf-plan.md: 15 Hz, about 1.6 KB/s for ten tanks). */
const SEND_HZ = 15;
/** The host sends the roster again this often while a troop is out, s, in case a guest missed it. */
const RESYNC_SECONDS = 5;
/** The guest draws the tanks at least this far in the past, ms, between the last two packets. */
const MIN_DELAY_MS = 100;
/** Shells of the troop's fight followed at once. */
const SHELLS = 8;
/** The tracer's length, m, and how far away it stops growing thinner, m (as EnemySystem's). */
const TRACER_LENGTH = 9;
const TRACER_FULL_SIZE = 40;
/** A muzzle's flash lasts this long, s. */
const FLASH_SECONDS = 0.12;
/** An AI tank's tracks for its dust (F6.2): their middles either side and their ends behind and ahead of its middle, m. */
const AI_TRACKS: TrackFootprint = { gauge: 1.2, rear: 2.5, front: 2.5 };
const FLASH_SCALE = 1.6;
/** Where a shell strikes: the dirt or the bright hit, m, and how it dies away, s. */
const STRIKE = { dirt: 1.8, hit: 1.4, grow: 0.12, fade: 0.8 } as const;
/** A burst stays at least this big as seen, per this many metres away. */
const FULL_SIZE = 250;
/** An ally's hull is tilted to the ground between points this far ahead of and behind its middle, m. */
const PITCH_SPAN = 2.5;

/** A shell of the troop's fight, or the AI fight's, as this page draws it. */
interface Shell {
  shot: { from: Vec3; to: Vec3; hit: boolean; flight: number } | null;
  firedAt: number;
  tracer: Mesh;
  dirt: Mesh;
  hit: Mesh;
  struck: boolean;
}

let active: UnitsSystem | null = null;

/** The troop as this page shows it (F5.19). */
export function troopShown(): Readonly<TroopShared> {
  return active?.shown ?? noTroop();
}

/** One line for the menu. */
export function troopStatus(): string {
  return troopLine(troopShown());
}

/** Host: allies knocked out, and enemies they have knocked out (the combat scenario's debrief). */
export function troopCounts(): { allies: number; lost: number; kills: number } {
  const t = active?.troop;
  return t?.on ? { allies: t.count, lost: t.lost(), kills: t.kills() } : { allies: 0, lost: 0, kills: 0 };
}

/** Host: `count` allies out in their wedge behind the crew's tank as it stands now (Battle → Advance with a troop), with `seed` for the dice. */
export function startTroop(count: number, seed: number, skill?: AllySkill): void {
  if (!netLink.isHost || !active) return;
  active.troop.start(count, active.crew(), seed, skill ?? active.skill);
  active.afterChange();
  console.info(`[Units] troop of ${count} out`);
}

/** Host: the troop goes. */
export function stopTroop(): void {
  if (!netLink.isHost || !active?.troop.on) return;
  active.troop.stop();
  active.afterChange();
  console.info('[Units] troop gone');
}

/** Host: every ally back at its place behind the crew's tank as it stands now, with enemy `spotted` (a battery index) spotted already (Contact). */
export function placeTroop(spotted?: number): void {
  if (!netLink.isHost || !active?.troop.on) return;
  active.troop.placeAll(active.crew());
  if (spotted !== undefined) active.troop.spotNow(spotted);
  active.afterChange();
}

/** Host: the allies' skill (Battle → Allies' skill), for this troop and the next. */
export function setTroopSkill(skill: AllySkill): void {
  if (!netLink.isHost || !active) return;
  active.skill = skill;
  active.troop.skill = skill;
  active.skirmish.fight.tuning.skill = skill;
  active.troop.version++;
  active.afterChange();
}

/** Tanks a side for the next skirmish, as this page knows it (the host's). */
export function unitsSkirmishSize(): number {
  return active?.skirmishSize ?? SKIRMISH.size;
}

/** The skirmish as this page shows it (F5.20). */
export function skirmishShown(): Readonly<SkirmishShared> {
  return active?.shownSkirmish ?? noSkirmish();
}

/** One line for the menu. */
export function skirmishStatus(): string {
  return skirmishLine(skirmishShown());
}

/**
 * Battle → Skirmish → Start (or Contact): on Two Farms, `size` a side, the
 * crew's tank at its team's start (Contact: both teams at their forward
 * lines). The host does it; a guest asks.
 */
export function startSkirmish(size?: number, contact = false): void {
  needMap(TWO_FARMS.id, () => {
    if (!netLink.isHost) {
      const event = { t: 'skirmish-ask', start: true, contact, size };
      netLink.sendEvent(event);
      return;
    }
    active?.startSkirmish(size ?? active.skirmishSize, contact);
  });
}

/** Battle → Skirmish → Stop. The host does it; a guest asks. */
export function stopSkirmish(): void {
  if (!netLink.isHost) {
    const event = { t: 'skirmish-ask', stop: true };
    netLink.sendEvent(event);
    return;
  }
  active?.stopSkirmish();
}

/** Battle → Skirmish size: tanks a side for the next skirmish. The host decides; a guest asks. */
export function setSkirmishSize(size: number): void {
  if (!netLink.isHost) {
    const event = { t: 'skirmish-ask', size };
    netLink.sendEvent(event);
    return;
  }
  if (!active) return;
  active.skirmishSize = Math.max(SKIRMISH.sizes[0], Math.min(MAX_SIDE, Math.floor(size)));
  active.afterChange();
}

/** Capture the flag as this page shows it (F5.22). */
export function ctfShown(): Readonly<CtfShared> {
  return active?.shownCtf ?? noCtf();
}

/** One line for the menu. */
export function ctfStatus(): string {
  return ctfLine(ctfShown());
}

/** Whether an AI fight (a skirmish or capture the flag) is on as this page shows it: its enemies are targets. */
export function aiFightShown(): boolean {
  const sk = skirmishShown().phase;
  return sk === 'hold' || sk === 'meet' || ctfShown().phase === 'on';
}

/** The AI crewmate drives the crew's tank to the brain's jobs (docs/ai-driver-jobs.md): set by CrewBotSystem each frame, given to the fight each step. */
let crewJobsWanted = false;
export function setCrewJobs(on: boolean): void {
  crewJobsWanted = on;
}

/** Host: the crew's tank's job from its team's brain while it takes them, else null (no fight on, or nobody gives it jobs). */
export function crewFightJob(): Readonly<Job> | null {
  const a = active;
  if (!a || !netLink.isHost || (!a.skirmish.on && !a.ctf.on)) return null;
  const u = a.skirmish.fight.units[0];
  return u.present && !u.ai && u.jobs && u.alive ? u.job : null;
}

/** Host: the crew's tank carries their flag (capture the flag). */
export function crewCarrying(): boolean {
  const a = active;
  if (!a || !netLink.isHost || !a.ctf.on) return false;
  const u = a.skirmish.fight.units[0];
  return u.present && !u.ai && u.carrying === true;
}

/** Host: the crew's tank's trip to its job, by the map's road graph, into `out`; how many points (0 none). */
export function planCrewTrip(out: Trip): number {
  const a = active;
  if (!a || !netLink.isHost) {
    out.count = 0;
    return 0;
  }
  return a.skirmish.fight.planCrew(out);
}

/**
 * The commander's order to the allies (F5.23, docs/troop-orders.md): the
 * host gives it to the AI allies it names and each answers on the board;
 * a guest's goes to the host (`troop-order`). False with no AI fight on.
 */
export function sendTroopOrder(order: TroopOrder): boolean {
  if (!aiFightShown()) return false;
  if (!netLink.isHost) {
    const event = { t: 'troop-order', ...order };
    netLink.sendEvent(event);
    return true;
  }
  active?.troopOrder(order);
  return true;
}

/** The allies' last report for the commander's map (F5.23): where each is, its order, the enemy the side knows of; and its version (a new report, a new number). */
export function troopReport(): Readonly<TroopReport> {
  return active?.report ?? noReport();
}
export function troopReportVersion(): number {
  return active?.reportV ?? 0;
}

/** The allies alive on this page's side in the AI fight, by fight id and name, for the map case's tabs (F5.23). */
export function liveAllies(out: { id: number; name: string }[]): { id: number; name: string }[] {
  out.length = 0;
  const f = active?.shownFight;
  if (!f || !f.on) return out;
  for (let k = 0; k < f.ids.length; k++)
    if (f.ids[k] > 0 && f.ids[k] < MAX_SIDE && f.alive[k]) out.push({ id: f.ids[k], name: f.names[k] });
  return out;
}

/** The settings the next match starts with, as this page knows them (the host's). */
export function ctfSettings(): Readonly<CtfSettings> {
  return active?.ctfSettings ?? defaultCtfSettings();
}

/**
 * Missions → Capture the flag → Start, or a practice shortcut (At their
 * flag, Carrying home, Defend): on Two Farms with the settings. The host
 * does it; a guest asks.
 */
export function startCtf(practice?: CtfPractice): void {
  needMap(TWO_FARMS.id, () => {
    if (!netLink.isHost) {
      const event = { t: 'ctf-ask', start: true, practice };
      netLink.sendEvent(event);
      return;
    }
    active?.startCtf(practice);
  });
}

/** Missions → Capture the flag → Stop. The host does it; a guest asks. */
export function stopCtf(): void {
  if (!netLink.isHost) {
    const event = { t: 'ctf-ask', stop: true };
    netLink.sendEvent(event);
    return;
  }
  active?.stopCtf();
}

/** A setting for the next match (team size, length, style, difficulty, base guns, reinforcements, remains). The host decides; a guest asks. */
export function setCtfSetting(change: Partial<CtfSettings>): void {
  if (!netLink.isHost) {
    const event = { t: 'ctf-ask', settings: change };
    netLink.sendEvent(event);
    return;
  }
  active?.setCtfSettings(change);
}

/** The AI fight's roster as this page shows it (who is in it, alive): capture the flag's guns are drawn from it. */
export function fightRosterShown(): Readonly<FightShared> {
  return active?.shownFight ?? noFight();
}

/** Where AI tank `id` is drawn on this page (world x, z, heading), and whether it carries a flag; false if it isn't drawn. */
export function unitDrawn(id: number, out: { x: number; z: number; heading: number; carrying: boolean; alive: boolean }): boolean {
  if (!active || id < 0 || id >= MAX_FIGHT || id >= active.drawnCountNow || !active.drawnHereNow(id)) return false;
  active.drawnOf(id, out);
  return true;
}

/** An AI fight's tank as the hook shows it. */
interface FightTankDebug {
  id: number;
  name: string;
  team: number;
  ai: boolean;
  alive: boolean;
  immobile: boolean;
  x: number;
  z: number;
  heading: number;
  speed: number;
  job: string;
  jobAt: [number, number];
  branch: string;
  target: number;
  tracking: boolean;
  kills: number;
  stuck: number;
  /** Sizing up (docs/tank-tactics.md): its nerve (0 wary to 1 bold), its edge, its worst threat, what it is doing, smoke bombs left. */
  nerve: number;
  edge: number;
  threat: number;
  tactic: string;
  smokeLeft: number;
}

interface UnitsDebug {
  state(): TroopShared & {
    drawn: { name: string; x: number; z: number; heading: number; turret: number; alive: boolean; moving: boolean }[];
    /** Host: each ally's target (a battery index, -1), whether it is laying on it, and its speed. */
    fight: { target: number; tracking: boolean; speed: number; ready: number }[];
    linesLast: number;
    packets: number;
  };
  /** Host: what ally `k` sees of enemy `e`, and what enemy `e` sees of ally `k`. */
  sees(k: number, e: number): { ally: { view: string; spot: number }; foe: { view: string; spot: number; tracking: boolean } };
  /** Host: ally `k` fires at enemy `e` now, or enemy `e` at ally `k`. */
  fire(k: number, e: number): void;
  foeFire(e: number, k: number): void;
  /** The shots this page has seen, oldest first. */
  shots(): UnitShot[];
  /** Battle → Skirmish → Start or Contact (a guest asks the host), and Stop, as the menu's buttons. */
  startSkirmish(size: number, contact: boolean): void;
  stopSkirmish(): void;
  /** The skirmish (F5.20): its shared state, the fight's roster and drawn tanks; on the host, each tank's mind and the last step's work. */
  skirmish(): SkirmishShared & {
    size: number;
    fight: FightShared;
    drawn: { id: number; name: string; enemy: boolean; x: number; z: number; heading: number; alive: boolean; moving: boolean }[];
    tanks: FightTankDebug[];
    work: { lines: number; trees: number; plans: number; looks: number; brains: number };
    faces: { id: number; off: boolean; x: number; z: number }[];
  };
  /** Host: AI tank `by` halts and fires at tank `at` now (ids in the fight; the crew's tank is 0): from the halt, as a shot on the move rarely hits (docs/ctf.md, "Getting away"). */
  fightFire(by: number, at: number): void;
  /** Host: AI tank `by` fires a smoke bomb from its mortar towards tank `at` (docs/tank-tactics.md, "Smoke when hit"); whether it had one ready. */
  fightSmoke(by: number, at: number): boolean;
  /** Host: tank `v` has tank `t` spotted already. */
  fightSpot(v: number, t: number): void;
  /** Host: AI tank `id` put at (x, z) facing `heading`, halted, and knocked out if `out` (a wreck to shoot, docs/ctf.md "Wrecks"). */
  fightPlace(id: number, x: number, z: number, heading: number, out: boolean): void;
  /** The crew's shell target for AI tank `id`'s wreck (FiringSystem's aimAt), and whether its face is on now. */
  wreckTarget(id: number): { target: number; off: boolean };
  /** The fight's shots this page has seen, oldest first. */
  fightShots(): FightShot[];
}

/**
 * Sides and allied tanks (F5.19, docs/allied-tanks.md). The host runs the
 * troop (src/sim/units.ts) against the enemy's battery: the allies follow
 * the crew's tank in a wedge, spot, lay and fire on the battery's enemies,
 * and those fight back. It sends every AI tank's place at 15 Hz
 * (PacketType.Units), the roster on any change (`units`, reliable) and each
 * shot between AI units (`unit-shot`, reliable); a guest draws what it is
 * told, 100 ms or so behind, between the last two packets. Both pages draw
 * the allies instanced (three draw calls however many), each shot's flash,
 * tracer and strike, and put the troop's news on the crew board. Registered
 * after EnemySystem, whose battery it fights.
 */
export class UnitsSystem extends createSystem({}) {
  readonly troop = new Troop();
  skill: AllySkill = 'regular';
  shown: TroopShared = noTroop();
  /** The skirmish (F5.20, src/sim/skirmish.ts), its AI fight, and what this page shows of them. */
  readonly skirmish = new Skirmish();
  /** Capture the flag (F5.22, src/sim/ctf.ts) on the same AI fight, its next match's settings, and what this page shows of it. */
  readonly ctf = new CaptureTheFlag(this.skirmish.fight);
  ctfSettings: CtfSettings = defaultCtfSettings();
  shownCtf: CtfShared = noCtf();
  private ctfV = -1;
  private ctfSentV = -1;
  private ctfSentAt = 0;
  /** The match's time when the clock's warnings were last looked at, s. */
  private ctfClockWas = 0;
  skirmishSize: number = SKIRMISH.size;
  shownFight: FightShared = noFight();
  /** The allies' last report for the commander's map (F5.23), its version, and when the host reports next, s. */
  report: TroopReport = noReport();
  reportV = 0;
  private reportIn = 0;
  shownSkirmish: SkirmishShared = noSkirmish();
  private fightShots: FightShot[] = [];
  private fightSeen: FightShot[] = [];
  private readonly fightCrew: FightCrew = { in: true, alive: true, x: 0, z: 0, heading: 0, speed: 0, turretYaw: 0, firedAgo: Infinity };
  private readonly fightCtx: FightContext = {
    crew: this.fightCrew,
    clear: (a, b) => !smokeBlocks(smokeClouds(), smokeNow(), a as Vec3, b as Vec3),
    hold: false,
  };
  /** The crew's shells the host decided hit an AI enemy (knocked out) or a wreck (burnt out, capture the flag) when they get there. */
  private pendingKills: { id: number; at: number; wreck: boolean }[] = [];
  /** Enemies that have fired on the crew's tank (the board says so the first time). */
  private firedOnUs = new Uint8Array(MAX_UNITS);
  private skirmishV = -1;
  private readonly face: HitFace = { x: 0, y: 0, z: 0, halfWidth: 0, halfHeight: 0, yaw: 0 };
  private time = 0;
  private shots: UnitShot[] = [];
  private seen: UnitShot[] = [];
  private sentV = -1;
  private sentAt = 0;
  private sendIn = 0;
  private seq = 0;
  private packets = 0;
  private wasConnected = false;
  private readonly sendBuffer = new ArrayBuffer(UNITS_MAX_BYTES);
  private readonly frame: UnitsFrame = createUnitsFrame();
  private readonly incoming: UnitsFrame = createUnitsFrame();
  private readonly drawnFrame: UnitsFrame = createUnitsFrame();
  private readonly header: TankHeader = { seq: 0, timeMs: 0 };
  private readonly buffer = new StateBuffer<UnitsFrame>(unitsKind);
  private readonly crewTank: CrewTank = { x: 0, z: 0, heading: 0, speed: 0 };
  /** Each AI tank as this page draws it, by its id (the troop's 0 to 2, or the fight's), world x and z (its copy nearest the crew's tank). */
  private readonly drawnX = new Float64Array(MAX_FIGHT);
  private readonly drawnZ = new Float64Array(MAX_FIGHT);
  private readonly drawnHeading = new Float64Array(MAX_FIGHT);
  private readonly drawnTurret = new Float64Array(MAX_FIGHT);
  private readonly drawnFlags = new Uint8Array(MAX_FIGHT);
  private readonly drawnHere = new Uint8Array(MAX_FIGHT);
  private drawnCount = 0;
  private entities: Entity[] = [];
  private hulls!: InstancedMesh;
  private turrets!: InstancedMesh;
  private wrecks!: InstancedMesh;
  /** The AI fight's enemy tanks (F5.20), drawn instanced too. */
  private enemyHulls!: InstancedMesh;
  private enemyTurrets!: InstancedMesh;
  private enemyWrecks!: InstancedMesh;
  /** Capture the flag's remains of replaced tanks, each side's (docs/ctf.md, "Wrecks"). */
  private remains!: InstancedMesh;
  private enemyRemains!: InstancedMesh;
  private flashes: Mesh[] = [];
  private readonly shotDir: Vec3 = [0, 0, 0];
  private flashedAt: number[] = Array.from({ length: MAX_UNITS }, () => -100);
  private shells: Shell[] = [];
  private readonly matrix = new Matrix4();
  private readonly turretMatrix = new Matrix4();
  private readonly ring = new Matrix4().makeTranslation(ALLY_TURRET_RING[0], ALLY_TURRET_RING[1], ALLY_TURRET_RING[2]);
  private readonly enemyRing = new Matrix4().makeTranslation(TURRET_RING[0], TURRET_RING[1], TURRET_RING[2]);
  private readonly turn = new Matrix4();
  private readonly quaternion = new Quaternion();
  private readonly euler = new Euler(0, 0, 0, 'YXZ');
  private readonly position = new Vector3();
  private readonly one = new Vector3(1, 1, 1);
  private readonly eye = new Vector3();
  private readonly seenAt = new Vector3();
  private readonly dir = new Vector3();
  private readonly back = new Vector3(0, 0, 1);
  private clear: SightCheck = (a, b) => !smokeBlocks(smokeClouds(), smokeNow(), a as Vec3, b as Vec3);

  /** The fight's tanks (living or wrecked) and base guns, and the troop's, for the crew's drive (src/sim/tank-contact.ts). */
  private addSolids(): void {
    const units = this.skirmish.fight.units;
    for (let i = 0; i < units.length; i++) {
      const u = units[i];
      if (!u.present || !(u.ai || u.gun)) continue;
      addSolid(u.x, u.z, u.heading, u.gun ? GUN_HULL : AI_HULL);
    }
    if (!this.troop.on) return;
    for (let k = 0; k < this.troop.count; k++) {
      const u = this.troop.units[k];
      addSolid(u.x, u.z, u.heading, AI_HULL);
    }
  }

  init(): void {
    active = this;
    // Its tanks, wrecks and base guns are solid to the crew's tank (docs/tank-collisions.md).
    this.cleanupFuncs.push(addSolidSource(() => this.addSolids()));
    const ground = this.world.getSceneEntity('ground') ?? null;
    const add = <T extends Mesh>(mesh: T): T => {
      mesh.frustumCulled = false;
      hideInsideHull(mesh);
      if (ground) this.entities.push(this.world.createTransformEntity(mesh, { parent: ground }));
      return mesh;
    };
    const { hulls, turrets, wrecks } = createAllyTankMeshes(MAX_SIDE);
    this.hulls = add(hulls);
    this.turrets = add(turrets);
    this.wrecks = add(wrecks);
    const enemy = createEnemyTankMeshes(MAX_SIDE);
    this.enemyHulls = add(enemy.hulls);
    this.enemyTurrets = add(enemy.turrets);
    this.enemyWrecks = add(enemy.wrecks);
    // Capture the flag's remains: a whole wreck gives way to them as its replacement comes (each replacement leaves one).
    const remains = createTankRemainsMeshes(CTF.wrecks);
    this.remains = add(remains.ally);
    this.enemyRemains = add(remains.enemy);
    // A soft shadow under each drawn tank, wreck and remains (docs/sun.md).
    castsBlob(this.hulls, 'ally');
    castsBlob(this.wrecks, 'ally');
    castsBlob(this.enemyHulls, 'enemyTank');
    castsBlob(this.enemyWrecks, 'enemyTank');
    castsBlob(this.remains, 'remains');
    castsBlob(this.enemyRemains, 'remains');
    for (let k = 0; k < MAX_FIGHT; k++) {
      const flash = add(createMuzzleFlash());
      flash.visible = false;
      this.flashes.push(flash);
    }
    for (let k = 0; k < SHELLS; k++) {
      const shell: Shell = {
        shot: null,
        firedAt: 0,
        tracer: add(createTracer()),
        dirt: add(createBurst(false)),
        hit: add(createBurst(true)),
        struck: true,
      };
      shell.tracer.visible = shell.dirt.visible = shell.hit.visible = false;
      this.shells.push(shell);
    }

    // A new map: the troop goes (the host's switch stopped every fight first), and nothing of it is drawn or flying.
    this.cleanupFuncs.push(
      onMapChange(() => {
        this.troop.stop();
        this.skirmish.stop();
        this.ctf.stop();
        this.shown = noTroop();
        this.shownFight = noFight();
        this.shownSkirmish = noSkirmish();
        this.shownCtf = noCtf();
        this.takeReport(noReport());
        this.pendingKills.length = 0;
        this.drawnCount = 0;
        this.buffer.clear();
        for (const s of this.shells) {
          s.shot = null;
          s.struck = true;
        }
      }),
    );
    netLink.handlers.set(PacketType.Units, (view) => this.onPacket(view));
    netLink.events.set('units', (e) => {
      if (netLink.isHost) return;
      const s = parseTroop(e);
      if (s) this.show(s);
      const raw = e as { fight?: unknown; skirmish?: unknown; skirmishSize?: unknown };
      const fight = raw.fight === undefined ? noFight() : parseFight(raw.fight);
      if (fight) this.showFight(fight);
      const sk = raw.skirmish === undefined ? noSkirmish() : parseSkirmish(raw.skirmish);
      if (sk) this.showSkirmish(sk);
      if (typeof raw.skirmishSize === 'number') this.skirmishSize = raw.skirmishSize;
    });
    netLink.events.set('ctf', (e) => {
      if (netLink.isHost) return;
      const c = parseCtf(e);
      if (c) this.showCtf(c);
      const settings = (e as { settings?: unknown }).settings;
      if (settings && typeof settings === 'object') this.takeCtfSettings(settings as Partial<CtfSettings>);
    });
    // The commander's orders to the allies (F5.23): a guest's to the host; the answers and the map's report to the guest.
    netLink.events.set('troop-order', (e) => {
      if (!netLink.isHost) return;
      const order = parseTroopOrder(e);
      if (order) this.troopOrder(order);
    });
    netLink.events.set('troop-reply', (e) => {
      if (netLink.isHost) return;
      const lines = (e as { lines?: unknown }).lines;
      if (Array.isArray(lines)) for (const line of lines.slice(0, 6)) if (typeof line === 'string') crewLog.post(line.slice(0, 80));
    });
    netLink.events.set('troop-map', (e) => {
      if (netLink.isHost) return;
      const r = parseReport(e);
      if (r) this.takeReport(r);
    });
    netLink.events.set('ctf-ask', (e) => {
      if (!netLink.isHost) return;
      const ask = e as { start?: unknown; stop?: unknown; practice?: unknown; settings?: unknown };
      if (ask.stop === true) this.stopCtf();
      else if (ask.start === true) {
        const practice = (['their-flag', 'carrying', 'defend'] as const).find((p) => p === ask.practice);
        // The guest asked once its own page had the map; the host's may still be switching (docs/map-switching.md).
        needMap(TWO_FARMS.id, () => this.startCtf(practice));
      } else if (ask.settings && typeof ask.settings === 'object') this.setCtfSettings(ask.settings as Partial<CtfSettings>);
    });
    netLink.events.set('unit-shot', (e) => {
      if (netLink.isHost) return;
      const fight = parseFightShot(e);
      if (fight) {
        this.showFightShot(fight);
        return;
      }
      const shot = parseUnitShot(e);
      if (shot) this.showShot(shot);
    });
    netLink.events.set('skirmish-ask', (e) => {
      if (!netLink.isHost) return;
      const ask = e as { start?: unknown; contact?: unknown; stop?: unknown; size?: unknown };
      if (ask.stop === true) this.stopSkirmish();
      else if (ask.start === true) {
        const size = typeof ask.size === 'number' ? ask.size : this.skirmishSize;
        // The guest asked once its own page had the map; the host's may still be switching (docs/map-switching.md).
        needMap(TWO_FARMS.id, () => this.startSkirmish(size, ask.contact === true));
      } else if (typeof ask.size === 'number') setSkirmishSize(ask.size);
    });
    // The crew's shots (F5.20): each gives the tank away for a while; one the host decided hit an AI enemy knocks it out as it gets there.
    const onDecided = (target: number, flight: number) => {
      if (!netLink.isHost || !this.skirmish.fight.on) return;
      this.skirmish.fight.crewFired();
      const k = target - AI_TARGET_FIRST;
      if (k >= 0 && k < AI_TANK_TARGETS) this.pendingKills.push({ id: MAX_SIDE + k, at: this.time + flight, wreck: false });
      // Their guns (F5.22): team 1's, after team 0's.
      else if (k >= AI_TANK_TARGETS && k < AI_TARGETS)
        this.pendingKills.push({ id: GUN_FIRST + MAX_GUNS + (k - AI_TANK_TARGETS), at: this.time + flight, wreck: false });
      // A wreck, either side's (capture the flag): hit again, it burns out (docs/ctf.md, "Wrecks").
      else if (k >= AI_TARGETS && k < AI_TARGETS + AI_WRECK_TARGETS)
        this.pendingKills.push({ id: k - AI_TARGETS, at: this.time + flight, wreck: true });
    };
    decidedListeners.add(onDecided);
    // An enemy's shot at the crew: its flash gives it away to the allies, and it reloads before firing at one (host).
    const onEnemyShot = (gun: number) => {
      if (netLink.isHost && this.troop.on) this.troop.enemyFired(gun, (enemyBattery()?.tuning.react ?? 1) * ALLY.reload);
    };
    enemyShotListeners.add(onEnemyShot);
    this.cleanupFuncs.push(
      () => netLink.handlers.delete(PacketType.Units),
      () => netLink.events.delete('units'),
      () => netLink.events.delete('unit-shot'),
      () => netLink.events.delete('skirmish-ask'),
      () => netLink.events.delete('ctf'),
      () => netLink.events.delete('ctf-ask'),
      () => decidedListeners.delete(onDecided),
      () => enemyShotListeners.delete(onEnemyShot),
      () => {
        if (active === this) active = null;
      },
    );

    const self = this;
    (window as unknown as { __units: UnitsDebug }).__units = {
      state: () => ({
        ...self.shown,
        names: [...self.shown.names],
        alive: [...self.shown.alive],
        immobile: [...self.shown.immobile],
        kills: [...self.shown.kills],
        by: [...self.shown.by],
        drawn: Array.from({ length: self.drawnCount }, (_, k) => ({
          name: self.shown.names[k] ?? '',
          x: self.drawnX[k],
          z: self.drawnZ[k],
          heading: self.drawnHeading[k],
          turret: self.drawnTurret[k],
          alive: (self.drawnFlags[k] & UnitFlag.Alive) !== 0,
          moving: (self.drawnFlags[k] & UnitFlag.Moving) !== 0,
        })),
        fight: self.troop.units
          .slice(0, self.troop.count)
          .map((u) => ({ target: u.target, tracking: u.tracking, speed: u.speed, ready: u.ready })),
        linesLast: self.troop.linesLast,
        packets: self.packets,
      }),
      sees: (k, e) => ({ ally: self.troop.allySees(k, e), foe: self.troop.foeSees(e, k) }),
      fire: (k, e) => {
        const b = enemyBattery();
        if (netLink.isHost && b && self.troop.units[k]?.present && b.guns[e]?.present) self.sendShot(self.troop.allyFire(k, e, b));
      },
      foeFire: (e, k) => {
        const b = enemyBattery();
        if (netLink.isHost && b && self.troop.units[k]?.present && b.guns[e]?.present) self.sendShot(self.troop.foeFire(e, k, b));
      },
      shots: () => self.seen.map((s) => ({ ...s, from: [...s.from] as Vec3, to: [...s.to] as Vec3 })),
      skirmish: () => {
        const f = self.skirmish.fight;
        const shown = self.shownFight;
        return {
          ...self.shownSkirmish,
          size: self.skirmishSize,
          fight: {
            ...shown,
            ids: [...shown.ids],
            names: [...shown.names],
            alive: [...shown.alive],
            immobile: [...shown.immobile],
            kills: [...shown.kills],
            by: [...shown.by],
            jobs: [...shown.jobs],
          },
          drawn: Array.from({ length: self.drawnCount }, (_, id) => id)
            .filter((id) => self.drawnHere[id] === 1)
            .map((id) => ({
              id,
              name: fightName(id),
              enemy: (self.drawnFlags[id] & UnitFlag.Enemy) !== 0,
              x: self.drawnX[id],
              z: self.drawnZ[id],
              heading: self.drawnHeading[id],
              alive: (self.drawnFlags[id] & UnitFlag.Alive) !== 0,
              moving: (self.drawnFlags[id] & UnitFlag.Moving) !== 0,
            })),
          tanks:
            netLink.isHost && f.on
              ? f.units
                  .filter((u) => u.present)
                  .map((u) => ({
                    id: u.id,
                    name: u.name,
                    team: u.team,
                    ai: u.ai,
                    alive: u.alive,
                    immobile: u.immobile,
                    x: u.x,
                    z: u.z,
                    heading: u.heading,
                    speed: u.speed,
                    job: u.job.kind,
                    jobAt: [u.job.x, u.job.z] as [number, number],
                    branch: u.branch,
                    target: u.target,
                    tracking: u.tracking,
                    kills: u.kills,
                    stuck: u.stuck,
                    nerve: u.nerve,
                    edge: u.edge,
                    threat: u.threat,
                    tactic: u.tactic,
                    smokeLeft: u.smokeLeft,
                  }))
              : [],
          work: { ...f.work },
          faces: Array.from({ length: MAX_SIDE }, (_, k) => ({
            id: MAX_SIDE + k,
            off: self.faceOff[k] === 1,
            x: self.faceX[k],
            z: self.faceZ[k],
          })),
        };
      },
      fightFire: (by, at) => {
        const f = self.skirmish.fight;
        const u = f.units[by];
        const t = f.units[at];
        if (!netLink.isHost || !f.on || !u?.present || !u.ai || !u.alive || !t?.present || !t.alive || u.team === t.team) return;
        u.speed = 0;
        self.sendFightShot(f.fire(u, t));
      },
      fightSpot: (v, t) => {
        if (netLink.isHost) self.skirmish.fight.spotNow(v, t);
      },
      fightSmoke: (by, at) => netLink.isHost && self.skirmish.fight.fireSmoke(by, at),
      fightPlace: (id, x, z, heading, out) => {
        const f = self.skirmish.fight;
        if (!netLink.isHost || !f.on) return;
        f.place(id, x, z, heading);
        if (out) f.kill(id, -1);
      },
      wreckTarget: (id) => ({ target: AI_TARGET_FIRST + AI_TARGETS + id, off: self.wreckOff[id] !== 0 }),
      fightShots: () => self.fightSeen.map((s) => ({ ...s, from: [...s.from] as Vec3, to: [...s.to] as Vec3 })),
      startSkirmish: (size, contact) => startSkirmish(size, contact),
      stopSkirmish: () => stopSkirmish(),
    };
  }

  /** The faces' state for the hook: off, and where (each AI enemy's). */
  private readonly faceOff = new Uint8Array(MAX_SIDE).fill(1);
  /** Each AI tank's wreck's face for the crew's shells (capture the flag): 1 while it has none. */
  private readonly wreckOff = new Uint8Array(AI_WRECK_TARGETS).fill(1);
  private readonly faceX = new Float64Array(MAX_SIDE);
  private readonly faceZ = new Float64Array(MAX_SIDE);

  /** Host: a skirmish of `size` a side on Two Farms (the map is up): the crew mended, warm, at its team's start. */
  startSkirmish(size: number, contact: boolean): void {
    if (!netLink.isHost || activeMap().id !== TWO_FARMS.id) return;
    this.troop.stop();
    this.ctf.stop();
    this.skirmishSize = Math.max(SKIRMISH.sizes[0], Math.min(MAX_SIDE, Math.floor(size)));
    const b = enemyBattery();
    const tune = b?.tuning;
    this.skirmish.start(activeMap(), this.skirmishSize, {
      contact,
      seed: SKIRMISH.seed + Math.floor(this.time * 10),
      tuning: {
        skill: this.skill,
        spot: tune?.spot ?? 1,
        aim: tune?.aim ?? 1,
        react: tune?.react ?? 1,
        box: tune?.box ?? 1,
        armour: tune?.armour ?? 1,
      },
    });
    const crew = this.skirmish.fight.units[0];
    repairTank();
    resetTank('warm');
    setAmmoRack('mixed');
    placeTank(crew.x, crew.z, crew.heading);
    this.firedOnUs.fill(0);
    this.pendingKills.length = 0;
    this.fightSeen.length = 0;
    // The allies' nerves by name (Baker first), so the crew knows who will go round and who will hang back.
    const nerves: number[] = [];
    for (let k = 1; k < this.skirmishSize; k++) nerves.push(this.skirmish.fight.units[k].nerve);
    crewLog.post(skirmishBrief(this.skirmishSize, nerves));
    this.afterChange();
    console.info(`[Units] skirmish ${this.skirmishSize} a side${contact ? ', at contact' : ''}`);
  }

  /** Host: the skirmish ends; its tanks go. */
  stopSkirmish(): void {
    if (!netLink.isHost) return;
    this.skirmish.stop();
    this.pendingKills.length = 0;
    this.afterChange();
    console.info('[Units] skirmish stopped');
  }

  /** Host: a match of capture the flag on Two Farms (the map is up) with the settings, or a practice shortcut's layout: the crew mended, warm, at its start. */
  startCtf(practice?: CtfPractice): void {
    if (!netLink.isHost || activeMap().id !== TWO_FARMS.id) return;
    this.troop.stop();
    this.skirmish.stop();
    const b = enemyBattery();
    const tune = b?.tuning;
    // The difficulty sets each side's crews (ctfTuning); the Battle tab's enemy tuning multiplies on top.
    this.ctf.start(activeMap(), this.ctfSettings, {
      practice,
      seed: CTF.seed + Math.floor(this.time * 10),
      tuning: {
        skill: 'regular',
        spot: tune?.spot ?? 1,
        aim: tune?.aim ?? 1,
        react: tune?.react ?? 1,
        box: tune?.box ?? 1,
        armour: tune?.armour ?? 1,
      },
    });
    const crew = this.skirmish.fight.units[0];
    repairTank();
    resetTank('warm');
    setAmmoRack('mixed');
    placeTank(crew.x, crew.z, crew.heading);
    this.firedOnUs.fill(0);
    this.pendingKills.length = 0;
    this.fightSeen.length = 0;
    // The brief goes on the board with the match's first news (showCtf), on both pages.
    this.afterChange();
    console.info(
      `[Units] capture the flag ${this.ctfSettings.size} a side, ${this.ctfSettings.length}, ${this.ctfSettings.difficulty}${practice ? `, practice ${practice}` : ''}`,
    );
  }

  /** Host: the match ends; its tanks and guns go. */
  stopCtf(): void {
    if (!netLink.isHost) return;
    this.ctf.stop();
    this.pendingKills.length = 0;
    this.afterChange();
    console.info('[Units] capture the flag stopped');
  }

  /** Host: settings for the next match. */
  setCtfSettings(change: Partial<CtfSettings>): void {
    if (!netLink.isHost) return;
    this.takeCtfSettings(change);
    this.ctfSentV = -1;
    this.afterChange();
  }

  /** Take settings (the host's own, or as the host sent them), each checked. */
  private takeCtfSettings(change: Partial<CtfSettings>): void {
    const s = this.ctfSettings;
    if (typeof change.size === 'number' && (CTF.sizes as readonly number[]).includes(change.size)) s.size = change.size;
    if (change.length === 'short' || change.length === 'standard' || change.length === 'long') s.length = change.length as CtfLength;
    if (typeof change.guns === 'boolean') s.guns = change.guns;
    if (typeof change.reinforce === 'boolean') s.reinforce = change.reinforce;
    if (typeof change.remains === 'boolean') s.remains = change.remains;
    if (CTF_STYLES.includes(change.style as CtfStyle)) s.style = change.style as CtfStyle;
    if (CTF_DIFFICULTIES.includes(change.difficulty as CtfDifficulty)) s.difficulty = change.difficulty as CtfDifficulty;
  }

  /** The match as the host has it: its news on the board. */
  private showCtf(c: CtfShared): void {
    // A match begun, or first seen here part way through: its clock's warnings count from now.
    if (c.phase === 'on' && this.shownCtf.phase !== 'on') this.ctfClockWas = c.time;
    if (ctfBegun(this.shownCtf, c)) {
      crewLog.post(ctfBrief(c, flagHomes(activeMap())), 'info', CTF_BRIEF_SAY);
      this.ctfClockWas = c.time;
    }
    for (const note of ctfNews(this.shownCtf, c)) crewLog.post(note.text, note.tone, note.say);
    this.shownCtf = c;
  }

  /** The match clock's warnings (five minutes, one minute left), as its time passes on this page. */
  private ctfClock(): void {
    const c = this.shownCtf;
    if (c.phase !== 'on') {
      this.ctfClockWas = 0;
      return;
    }
    const note = ctfClockNote(this.ctfClockWas, c.time, c.limit);
    if (note) crewLog.post(note.text, note.tone, note.say);
    this.ctfClockWas = c.time;
  }

  /** Where AI tank `id` is drawn here. */
  drawnOf(id: number, out: { x: number; z: number; heading: number; carrying: boolean; alive: boolean }): void {
    out.x = this.drawnX[id];
    out.z = this.drawnZ[id];
    out.heading = this.drawnHeading[id];
    out.carrying = (this.drawnFlags[id] & UnitFlag.Carrying) !== 0;
    out.alive = (this.drawnFlags[id] & UnitFlag.Alive) !== 0;
  }

  get drawnCountNow(): number {
    return this.drawnCount;
  }

  drawnHereNow(id: number): boolean {
    return this.drawnHere[id] === 1;
  }

  /** The crew's tank as the troop follows it. */
  crew(): CrewTank {
    const t = tankState();
    this.crewTank.x = t.x;
    this.crewTank.z = t.z;
    this.crewTank.heading = t.heading;
    this.crewTank.speed = t.speed;
    return this.crewTank;
  }

  /** Host: the troop changed; show it here (the guest hears it in update). */
  afterChange(): void {
    this.show(troopShared(this.troop));
    this.showFight(fightShared(this.skirmish.fight));
    this.showSkirmish(this.skirmish.shared());
    this.skirmishV = this.skirmish.version;
    this.showCtf(this.ctf.shared());
    this.ctfV = this.ctf.version;
    // Sent at once, not at the next resync.
    this.sentV = -1;
  }

  /** The fight's roster as the host has it: news on the board for a tank knocked out or a track broken. */
  private showFight(s: FightShared): void {
    const was = this.shownFight;
    if (s.on && was.on) {
      for (let k = 0; k < s.ids.length; k++) {
        const id = s.ids[k];
        const j = was.ids.indexOf(id);
        if (j < 0) continue;
        if (was.alive[j] && !s.alive[k]) {
          const by = s.by[k] === 0 ? 'us' : s.by[k] >= 0 ? fightName(s.by[k]) : '';
          const enemy = teamOf(id) === 1;
          crewLog.post(`${s.names[k]} knocked out${by ? ` by ${by}` : ''}`, enemy ? 'good' : 'bad');
        } else if (!was.immobile[j] && s.immobile[k] && s.alive[k]) {
          crewLog.post(`${s.names[k]}: track broken`, teamOf(id) === 1 ? 'good' : 'bad');
        }
      }
    }
    this.shownFight = s;
  }

  /** The skirmish as the host has it: its phase changes on the board. */
  private showSkirmish(s: SkirmishShared): void {
    const was = this.shownSkirmish;
    if (s.phase !== was.phase) {
      if (s.phase === 'meet' && was.phase === 'hold') crewLog.post('Moving up: meet them in the middle');
      else if (s.phase === 'won') crewLog.post(skirmishLine(s), 'good');
      else if (s.phase === 'lost') crewLog.post(skirmishLine(s), 'bad');
      else if (s.phase === 'draw') crewLog.post(skirmishLine(s));
    }
    this.shownSkirmish = s;
  }

  /** Take the troop as the host has it: news on the board for an ally knocked out or its track broken. */
  private show(s: TroopShared): void {
    const was = this.shown;
    if (s.on && was.on && s.names.length === was.names.length) {
      for (let k = 0; k < s.names.length; k++) {
        if (was.alive[k] && !s.alive[k]) {
          const by = s.by[k] >= 0 ? ` by ${enemyName(s.by[k])}` : '';
          crewLog.post(`${s.names[k]} knocked out${by}`, 'bad');
        } else if (!was.immobile[k] && s.immobile[k] && s.alive[k]) {
          crewLog.post(`${s.names[k]}: track broken, fighting where it stands`, 'bad');
        }
      }
    }
    this.shown = s;
  }

  update(iwsdkDelta: number, time: number): void {
    const delta = frameDelta(iwsdkDelta, time);
    const dt = Math.min(delta, 0.25);
    this.time += dt;
    const paused = netLink.connected && crewPresence.paused;
    if (netLink.isHost) this.host(dt, paused);
    else this.guest(dt);
    this.ctfClock();
    this.draw();
  }

  /** The host's part: step the troop or the skirmish, send their shots, roster and places. */
  private host(dt: number, paused: boolean): void {
    this.hostSkirmish(dt, paused);
    // The allies report for the commander's map (F5.23) every REPORT_EVERY s, and once when the fight ends.
    this.reportIn -= dt;
    const fightOn = this.skirmish.fight.on && (this.skirmish.on || this.ctf.on);
    if ((fightOn && this.reportIn <= 0) || (!fightOn && this.report.on)) this.hostReport();
    const battery = enemyBattery();
    const t = this.troop;
    if (t.on && battery && !paused) {
      const hold = damageState().out || enemyHoldingFire();
      t.step(dt, { battery, crew: this.crew(), clear: this.clear, hold }, this.shots);
      for (const shot of this.shots) this.sendShot(shot);
      // An enemy laying on an ally turns its gun there (on both pages through the shots; here at once).
      for (let e = 0; e < battery.guns.length; e++) {
        const k = t.foeTargetOf(e);
        if (k >= 0) aimEnemyAt(e, t.units[k].x, t.units[k].z);
      }
    }
    const fight = this.skirmish.fight;
    if (
      t.version !== this.shown.v ||
      fight.version !== this.shownFight.v ||
      this.skirmish.version !== this.skirmishV ||
      this.ctf.version !== this.ctfV
    )
      this.afterChange();
    // Capture the flag's state (F5.22): on a change, when a player joins, and every so often while a match is on.
    const ctfResync = this.ctf.on && this.time - this.ctfSentAt >= RESYNC_SECONDS;
    if (netLink.connected && (netLink.connected !== this.wasConnected || ctfResync || this.ctfSentV !== this.ctf.version)) {
      const event = { t: 'ctf', ...this.ctf.shared(), settings: { ...this.ctfSettings } };
      netLink.sendEvent(event);
      this.ctfSentV = this.ctf.version;
      this.ctfSentAt = this.time;
    }
    // Both rosters' versions in one: either changing sends the event.
    const v = t.version * 100003 + fight.version * 7 + this.skirmish.version;
    const joined = netLink.connected && !this.wasConnected;
    const resync = (t.on || fight.on) && this.time - this.sentAt >= RESYNC_SECONDS;
    if (netLink.connected && (joined || resync || this.sentV !== v)) {
      // The skirmish's clock as it is now, not as at the last change.
      this.shownSkirmish.time = this.skirmish.time;
      const event = {
        t: 'units',
        ...troopShared(t),
        fight: fightShared(fight),
        skirmish: this.skirmish.shared(),
        skirmishSize: this.skirmishSize,
      };
      netLink.sendEvent(event);
      this.sentV = v;
      this.sentAt = this.time;
    }
    this.wasConnected = netLink.connected;
    // The places, as this page draws them and as the packet sends them: the troop's, or the fight's AI tanks.
    const f = this.frame;
    f.count = 0;
    if (t.on) {
      for (let k = 0; k < t.count; k++) {
        const u = t.units[k];
        f.id[f.count] = k;
        f.flags[f.count] = (u.alive ? UnitFlag.Alive : 0) | (u.moving ? UnitFlag.Moving : 0) | (u.immobile ? UnitFlag.Immobile : 0);
        f.x[f.count] = wrapTile(u.x);
        f.z[f.count] = wrapTile(u.z);
        f.heading[f.count] = u.heading;
        f.turret[f.count] = u.turret;
        f.count++;
      }
    } else if (fight.on) {
      for (const u of fight.tanks) {
        if (!u.present || !u.ai) continue;
        f.id[f.count] = u.id;
        f.flags[f.count] =
          (u.alive ? UnitFlag.Alive : 0) |
          (u.moving ? UnitFlag.Moving : 0) |
          (u.immobile ? UnitFlag.Immobile : 0) |
          (u.team === 1 ? UnitFlag.Enemy : 0) |
          (u.carrying ? UnitFlag.Carrying : 0);
        f.x[f.count] = u.x;
        f.z[f.count] = u.z;
        f.heading[f.count] = u.heading;
        f.turret[f.count] = u.turret;
        f.count++;
      }
    }
    this.takeFrame(f);
    this.sendIn -= dt;
    if (netLink.connected && this.sendIn <= 0 && (t.on || fight.on || this.drawnCount > 0)) {
      this.sendIn = 1 / SEND_HZ;
      netLink.send(this.sendBuffer, encodeUnits(this.sendBuffer, this.seq++, performance.now(), f));
      this.packets++;
    }
  }

  /** Host: the commander's order to the allies (F5.23): given, answered on the board here and on the guest's, and reported on the map at once. */
  troopOrder(order: TroopOrder): void {
    const fight = this.skirmish.fight;
    if (!fight.on || (!this.skirmish.on && !this.ctf.on)) return;
    const map = activeMap();
    const home = this.ctf.on ? flagHomes(map)[0] : homesOf(map)[0];
    const crew = fight.units[0];
    const took = giveOrder(fight.units, order, map.positions ?? [], crew, home);
    const ref = order.what === 'go' || order.what === 'hold' ? gridRef(order.x, order.z, 6) : '';
    const lines = took.length > 0 ? took.map((id) => orderReply(fightName(id), order.what, ref)) : ['No ally to answer'];
    for (const line of lines) crewLog.post(line);
    console.info(`[Units] order ${order.what} to ${order.who === -1 ? 'all' : fightName(order.who)}: ${lines.join('; ')}`);
    if (netLink.connected) {
      const event = { t: 'troop-reply', lines };
      netLink.sendEvent(event);
    }
    fight.version++;
    this.hostReport();
  }

  /** Host: the allies' report for the commander's map, here and to the guest. */
  private hostReport(): void {
    this.reportIn = REPORT_EVERY;
    const fight = this.skirmish.fight;
    const on = fight.on && (this.skirmish.on || this.ctf.on);
    const r = on ? buildReport(fight.units) : noReport();
    this.takeReport(r);
    if (netLink.connected) {
      const event = { t: 'troop-map', ...r };
      netLink.sendEvent(event);
    }
  }

  private takeReport(r: TroopReport): void {
    this.report = r;
    this.reportV++;
  }

  /**
   * The host's skirmish: the fight stepped with the crew's tank as it is,
   * its shots shown and sent, its hits on the crew's tank taken as they
   * arrive, and the crew's own hits on its enemies knocking them out.
   */
  private hostSkirmish(dt: number, paused: boolean): void {
    const sk = this.skirmish;
    const fight = sk.fight;
    for (let k = this.pendingKills.length - 1; k >= 0; k--) {
      const p = this.pendingKills[k];
      if (this.time < p.at) continue;
      this.pendingKills.splice(k, 1);
      if (p.wreck) fight.hitWreck(p.id);
      else fight.kill(p.id, 0);
    }
    const ctf = this.ctf;
    if ((!sk.on && !ctf.on) || paused) return;
    const c = this.fightCrew;
    const tank = tankState();
    const damage = damageState();
    c.alive = !damage.out;
    // Can't move (capture the flag's 30 s to a new tank, docs/ctf.md "Disabled"): a broken track or transmission, or the engine knocked out.
    c.disabled = damage.immobile !== '' || damage.engine >= 2;
    c.x = tank.x;
    c.z = tank.z;
    c.heading = tank.heading;
    c.speed = tank.speed;
    c.turretYaw = turretState().yaw;
    // The AI crewmate driving under no order takes the brain's jobs (docs/ai-driver-jobs.md).
    if (fight.units[0].present && !fight.units[0].ai) fight.units[0].jobs = crewJobsWanted;
    if (ctf.on) {
      ctf.step(dt, this.fightCtx, this.fightShots);
      this.shownCtf.time = ctf.time;
      // Each flag's take as it goes, for its countdown (docs/ctf-zone.md); who is at it changes the version, sent at once.
      for (let t = 0; t < 2; t++) this.shownCtf.flags[t].progress = ctf.flags[t].progress;
      // The crew's replacement tank (F5.22): mended, warm, a full rack, at the safest spawn (docs/ctf-spawns.md); the view faded meanwhile (CtfSystem).
      const back = ctf.crewBack;
      if (back) {
        ctf.crewBack = null;
        repairTank();
        resetTank('warm');
        setAmmoRack('mixed');
        placeTank(back.x, back.z, back.heading);
        crewLog.post(`A new tank at the ${back.spawn}: back in the fight`, 'good');
      }
    } else sk.step(dt, this.fightCtx, this.fightShots);
    this.shownSkirmish.time = sk.time;
    for (const shot of this.fightShots) this.sendFightShot(shot);
    // The damage model takes a hit on the crew's tank as its shell gets there (F3.4).
    for (const hit of fight.crewHits) if (hit.damage) takeHit(hit.damage);
  }

  /** Host: a shot of the AI fight: shown here and told to the guest. */
  sendFightShot(shot: FightShot): void {
    this.showFightShot(shot);
    if (netLink.connected) {
      const event = { t: 'unit-shot', side: 'fight', ...shot, from: [...shot.from], to: [...shot.to], damage: undefined };
      netLink.sendEvent(event);
    }
  }

  /** A shot of the AI fight: its flash now, its shell on the way; the first at the crew's tank from each enemy on the board. */
  private showFightShot(shot: FightShot): void {
    this.fightSeen.push(shot);
    if (this.fightSeen.length > 50) this.fightSeen.shift();
    // A tank's own smoke bomb (docs/tank-tactics.md, "Smoke when hit"): its cloud grows where it lands, once it gets there.
    if (shot.result === 'smoke') {
      laySmoke(shot.to[0], shot.to[1], shot.to[2], -shot.flight);
      console.info(`[Units] ${fightName(shot.by)} fired smoke`);
      return;
    }
    this.flashedAt[shot.by] = this.time;
    if (shot.at === 0 && !this.firedOnUs[shot.by]) {
      this.firedOnUs[shot.by] = 1;
      crewLog.post(`${fightName(shot.by)} firing on us`, 'bad');
    }
    this.startShell(shot);
    console.info(
      `[Units] ${fightName(shot.by)} fired at ${shot.at === 0 ? 'us' : fightName(shot.at)} from ${Math.round(shot.range)} m: ${shot.result}`,
    );
  }

  /** A shell's tracer and strike from now. */
  private startShell(shot: { from: Vec3; to: Vec3; hit: boolean; flight: number }): void {
    let slot = this.shells.find((s) => s.shot === null || (s.struck && this.time - s.firedAt > s.shot.flight + STRIKE.grow + STRIKE.fade));
    if (!slot) slot = this.shells.reduce((a, b) => (a.firedAt < b.firedAt ? a : b));
    slot.shot = shot;
    slot.firedAt = this.time;
    slot.struck = false;
    // The gun's smoke and the dust its blast raises (F6.2, docs/effects.md); its flash is the muzzle's own mesh.
    const dx = shot.to[0] - shot.from[0];
    const dy = shot.to[1] - shot.from[1];
    const dz = shot.to[2] - shot.from[2];
    const d = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1;
    this.shotDir[0] = dx / d;
    this.shotDir[1] = dy / d;
    this.shotDir[2] = dz / d;
    effectsGunFired(shot.from, this.shotDir, 'tank');
  }

  /** A guest's part: the host's places, drawn a little in the past. */
  private guest(dt: number): void {
    if (this.shownSkirmish.phase === 'hold' || this.shownSkirmish.phase === 'meet') this.shownSkirmish.time += dt;
    if (this.shownCtf.phase === 'on') {
      this.shownCtf.time += dt;
      if (this.shownCtf.crewDown >= 0) this.shownCtf.crewDown += dt;
      // The takes run on at their pace between the host's messages, for their countdowns (docs/ctf-zone.md).
      runOnProgress(this.shownCtf, dt);
    }
    if (!this.shown.on && !this.shownFight.on) {
      this.drawnCount = 0;
      return;
    }
    const b = this.buffer;
    if (b.count === 0) return;
    const delay = Math.max(MIN_DELAY_MS, b.interval * 1.5 + 2 * b.jitter);
    b.sample(performance.now() - delay, this.drawnFrame);
    this.takeFrame(this.drawnFrame);
  }

  private onPacket(view: DataView): void {
    if (netLink.isHost || !decodeUnits(view, this.header, this.incoming)) return;
    this.buffer.push(netLink.toLocal(this.header.timeMs), performance.now(), this.incoming);
    this.packets++;
  }

  /** The places to draw from a frame: each AI tank's copy nearest the crew's tank, by its id. */
  private takeFrame(f: Readonly<UnitsFrame>): void {
    const tank = tankState();
    let n = 0;
    this.drawnHere.fill(0);
    for (let k = 0; k < f.count; k++) {
      const id = f.id[k];
      if (id >= MAX_FIGHT) continue;
      this.drawnX[id] = tank.x + wrapTile(f.x[k] - tank.x);
      this.drawnZ[id] = tank.z + wrapTile(f.z[k] - tank.z);
      this.drawnHeading[id] = f.heading[k];
      this.drawnTurret[id] = f.turret[k];
      this.drawnFlags[id] = f.flags[k];
      this.drawnHere[id] = 1;
      n = Math.max(n, id + 1);
    }
    this.drawnCount = n;
  }

  /** Host: a shot of the troop's fight: shown here and told to the guest. */
  sendShot(shot: UnitShot): void {
    this.showShot(shot);
    if (netLink.connected) {
      const event = { t: 'unit-shot', ...shot, from: [...shot.from], to: [...shot.to] };
      netLink.sendEvent(event);
    }
  }

  /** A shot of the troop's fight: its flash now, its shell on the way, and who gets the credit for a knock-out. */
  private showShot(shot: UnitShot): void {
    this.seen.push(shot);
    if (this.seen.length > 50) this.seen.shift();
    if (shot.side === 'ally') {
      this.flashedAt[shot.by] = this.time;
      if (shot.result === 'out') creditKill(shot.at, this.shown.names[shot.by] ?? '');
    } else {
      // The enemy's flash and its gun turned on the ally it fired at.
      enemyFiredAt(shot.by, this.drawnX[shot.at] ?? 0, this.drawnZ[shot.at] ?? 0);
    }
    this.startShell(shot);
    const who = shot.side === 'ally' ? (this.shown.names[shot.by] ?? 'Ally') : enemyName(shot.by);
    const what = shot.side === 'ally' ? enemyName(shot.at) : (this.shown.names[shot.at] ?? 'ally');
    console.info(`[Units] ${who} fired at ${what} from ${Math.round(shot.range)} m: ${shot.result}`);
  }

  /** The AI tanks where they are (allies and the fight's enemies), their flashes, the shells on their way, and the enemies' faces for the crew's shells. */
  private draw(): void {
    const tank = tankState();
    // The ground is drawn at the tank's position less whole tiles: world points are drawn that much nearer.
    const offX = tank.x - wrapTile(tank.x);
    const offZ = tank.z - wrapTile(tank.z);
    this.player.head.getWorldPosition(this.eye);
    let hulls = 0;
    let wrecks = 0;
    let enemyHulls = 0;
    let enemyWrecks = 0;
    const on = netLink.isHost ? this.troop.on || this.skirmish.fight.on : this.shown.on || this.shownFight.on;
    const count = on ? this.drawnCount : 0;
    for (let k = 0; k < MAX_SIDE; k++) this.faceOff[k] = 1;
    this.wreckOff.fill(1);
    // Capture the flag's wrecks can be shot again, to burn them out (docs/ctf.md, "Wrecks").
    const shootWrecks = on && this.shownCtf.phase === 'on';
    for (let k = 0; k < count; k++) {
      if (!this.drawnHere[k]) {
        this.flashes[k].visible = false;
        continue;
      }
      const x = this.drawnX[k];
      const z = this.drawnZ[k];
      const y = driveHeight(x, z);
      const yaw = this.drawnHeading[k] + Math.PI;
      const fx = Math.sin(yaw);
      const fz = Math.cos(yaw);
      const front = driveHeight(x + fx * PITCH_SPAN, z + fz * PITCH_SPAN);
      const rear = driveHeight(x - fx * PITCH_SPAN, z - fz * PITCH_SPAN);
      this.euler.set(Math.atan2(rear - front, 2 * PITCH_SPAN), yaw, 0);
      this.quaternion.setFromEuler(this.euler);
      this.position.set(x - offX, y, z - offZ);
      this.matrix.compose(this.position, this.quaternion, this.one);
      const alive = (this.drawnFlags[k] & UnitFlag.Alive) !== 0;
      const enemy = (this.drawnFlags[k] & UnitFlag.Enemy) !== 0;
      if (!alive) {
        if (enemy) this.enemyWrecks.setMatrixAt(enemyWrecks++, this.matrix);
        else this.wrecks.setMatrixAt(wrecks++, this.matrix);
        this.flashes[k].visible = false;
        if (shootWrecks && k < AI_WRECK_TARGETS) this.wreckFace(k, x, z, tank.x, tank.z);
        continue;
      }
      // Its tracks' dust (F6.2), from how it moves as drawn.
      effectsTrackDust(UNIT_TRAILS + k, x, z, this.drawnHeading[k], AI_TRACKS);
      this.turn.makeRotationY(this.drawnTurret[k]);
      if (enemy) {
        this.turretMatrix.multiplyMatrices(this.matrix, this.enemyRing).multiply(this.turn);
        this.enemyHulls.setMatrixAt(enemyHulls, this.matrix);
        this.enemyTurrets.setMatrixAt(enemyHulls, this.turretMatrix);
        enemyHulls++;
        // Where a shell fired now finds it: on along its way by the shell's flight (the host knows its speed; a guest takes a driving pace).
        const u = this.skirmish.fight.units[k];
        const speed = netLink.isHost && u ? u.speed : (this.drawnFlags[k] & UnitFlag.Moving) !== 0 ? ALLY.speed * 0.7 : 0;
        const ahead = (speed * Math.hypot(x - tank.x, z - tank.z)) / AMMO.ap.speed;
        const h = this.drawnHeading[k];
        this.enemyFace(k, x - Math.sin(h) * ahead, z - Math.cos(h) * ahead, tank.x, tank.z);
      } else {
        this.turretMatrix.multiplyMatrices(this.matrix, this.ring).multiply(this.turn);
        this.hulls.setMatrixAt(hulls, this.matrix);
        this.turrets.setMatrixAt(hulls, this.turretMatrix);
        hulls++;
      }
      // The flash at the muzzle as it fires.
      const flash = this.flashes[k];
      flash.visible = this.time - this.flashedAt[k] < FLASH_SECONDS;
      if (flash.visible) {
        const muzzle = enemy ? TANK_MUZZLE : ALLY_MUZZLE;
        this.position.set(muzzle[0], muzzle[1], muzzle[2]).applyMatrix4(this.turretMatrix);
        flash.position.copy(this.position);
        flash.rotation.set(0, yaw + this.drawnTurret[k] + Math.PI, 0);
        flash.scale.setScalar(FLASH_SCALE * this.seenScale(flash));
      }
    }
    for (let k = count; k < MAX_FIGHT; k++) this.flashes[k].visible = false;
    for (let k = 0; k < MAX_SIDE; k++) setFaceOff(AI_TARGET_FIRST + k, this.faceOff[k] === 1);
    for (let k = 0; k < AI_WRECK_TARGETS; k++) setFaceOff(AI_TARGET_FIRST + AI_TARGETS + k, this.wreckOff[k] === 1);
    this.gunFaces();
    // Capture the flag's remains: each replaced tank's, where it was knocked out, tilted to the ground (docs/ctf.md, "Wrecks").
    let remains = 0;
    let enemyRemains = 0;
    const w = this.shownCtf.phase !== 'off' && on ? this.shownCtf.wrecks : null;
    if (w) {
      for (let k = 0; k + 3 < w.length; k += 4) {
        const x = w[k];
        const z = w[k + 1];
        const yaw = w[k + 2] + Math.PI;
        const fx = Math.sin(yaw);
        const fz = Math.cos(yaw);
        const front = driveHeight(x + fx * PITCH_SPAN, z + fz * PITCH_SPAN);
        const rear = driveHeight(x - fx * PITCH_SPAN, z - fz * PITCH_SPAN);
        this.euler.set(Math.atan2(rear - front, 2 * PITCH_SPAN), yaw, 0);
        this.quaternion.setFromEuler(this.euler);
        this.position.set(x - offX, driveHeight(x, z), z - offZ);
        this.matrix.compose(this.position, this.quaternion, this.one);
        if (w[k + 3] === 1) {
          if (enemyRemains < this.enemyRemains.instanceMatrix.count) this.enemyRemains.setMatrixAt(enemyRemains++, this.matrix);
        } else if (remains < this.remains.instanceMatrix.count) this.remains.setMatrixAt(remains++, this.matrix);
      }
    }
    this.remains.count = remains;
    this.enemyRemains.count = enemyRemains;
    this.remains.instanceMatrix.needsUpdate = true;
    this.enemyRemains.instanceMatrix.needsUpdate = true;
    this.hulls.count = hulls;
    this.turrets.count = hulls;
    this.wrecks.count = wrecks;
    this.enemyHulls.count = enemyHulls;
    this.enemyTurrets.count = enemyHulls;
    this.enemyWrecks.count = enemyWrecks;
    this.hulls.instanceMatrix.needsUpdate = true;
    this.turrets.instanceMatrix.needsUpdate = true;
    this.wrecks.instanceMatrix.needsUpdate = true;
    this.enemyHulls.instanceMatrix.needsUpdate = true;
    this.enemyTurrets.instanceMatrix.needsUpdate = true;
    this.enemyWrecks.instanceMatrix.needsUpdate = true;
    for (const shell of this.shells) this.drawShell(shell, offX, offZ);
  }

  /**
   * Their guns' faces for the crew's shells (F5.22): each gun's shield
   * where the map digs it in, while it is there and in action, as the
   * battery's guns' (enemyGunFaces).
   */
  private gunFaces(): void {
    const guns = activeMap().teams?.[1].guns;
    const fight = this.shownFight;
    for (let g = 0; g < MAX_GUNS; g++) {
      const target = AI_TARGET_FIRST + AI_TANK_TARGETS + g;
      const spot = guns?.[g];
      const j = fight.on ? fight.ids.indexOf(GUN_FIRST + MAX_GUNS + g) : -1;
      if (!spot || j < 0 || !fight.alive[j]) {
        setFaceOff(target, true);
        continue;
      }
      const f = this.face;
      f.x = wrapTile(spot.x);
      f.z = wrapTile(spot.z);
      f.y = driveHeight(spot.x, spot.z) + GUN_SHIELD.middle;
      f.halfWidth = GUN_SHIELD.halfWidth;
      f.halfHeight = GUN_SHIELD.halfHeight;
      f.yaw = spot.yaw;
      setFacePose(target, f);
      setFaceOff(target, false);
    }
  }

  /**
   * AI enemy `id`'s face for the crew's shells (F5.20): its silhouette as it
   * shows from the crew's tank at (cx, cz), square to the line of sight, as
   * the battery's tanks' (tankFace), where it stands now.
   */
  private enemyFace(id: number, x: number, z: number, cx: number, cz: number): void {
    const k = id - MAX_SIDE;
    if (k < 0 || k >= MAX_SIDE) return;
    const f = this.face;
    const yaw = Math.atan2(cx - x, cz - z);
    const h = this.drawnHeading[id];
    const rel = yaw - Math.atan2(-Math.sin(h), -Math.cos(h));
    f.x = wrapTile(x);
    f.z = wrapTile(z);
    f.y = driveHeight(x, z) + ENEMY_TANK.height / 2;
    f.halfWidth = 0.5 * (Math.abs(Math.cos(rel)) * ENEMY_TANK.width + Math.abs(Math.sin(rel)) * ENEMY_TANK.length);
    f.halfHeight = ENEMY_TANK.height / 2;
    f.yaw = yaw;
    setFacePose(AI_TARGET_FIRST + k, f);
    this.faceOff[k] = 0;
    this.faceX[k] = x;
    this.faceZ[k] = z;
  }

  /**
   * AI tank `id`'s wreck's face for the crew's shells (capture the flag): its
   * silhouette from the crew's tank at (cx, cz), as enemyFace (either side's
   * wreck is about an enemy tank's size).
   */
  private wreckFace(id: number, x: number, z: number, cx: number, cz: number): void {
    const f = this.face;
    const yaw = Math.atan2(cx - x, cz - z);
    const h = this.drawnHeading[id];
    const rel = yaw - Math.atan2(-Math.sin(h), -Math.cos(h));
    f.x = wrapTile(x);
    f.z = wrapTile(z);
    f.y = driveHeight(x, z) + ENEMY_TANK.height / 2;
    f.halfWidth = 0.5 * (Math.abs(Math.cos(rel)) * ENEMY_TANK.width + Math.abs(Math.sin(rel)) * ENEMY_TANK.length);
    f.halfHeight = ENEMY_TANK.height / 2;
    f.yaw = yaw;
    setFacePose(AI_TARGET_FIRST + AI_TARGETS + id, f);
    this.wreckOff[id] = 0;
  }

  /** How much bigger a burst is drawn so it still shows far away. */
  private seenScale(mesh: Mesh): number {
    mesh.getWorldPosition(this.seenAt);
    return Math.max(1, this.seenAt.distanceTo(this.eye) / FULL_SIZE);
  }

  private drawShell(slot: Shell, offX: number, offZ: number): void {
    const shot = slot.shot;
    if (!shot) return;
    const t = this.time - slot.firedAt;
    if (t < shot.flight) {
      const k = shot.flight > 0 ? t / shot.flight : 1;
      slot.tracer.position.set(
        shot.from[0] + (shot.to[0] - shot.from[0]) * k - offX,
        shot.from[1] + (shot.to[1] - shot.from[1]) * k,
        shot.from[2] + (shot.to[2] - shot.from[2]) * k - offZ,
      );
      this.dir.set(shot.to[0] - shot.from[0], shot.to[1] - shot.from[1], shot.to[2] - shot.from[2]).normalize();
      slot.tracer.quaternion.setFromUnitVectors(this.back, this.dir);
      slot.tracer.getWorldPosition(this.seenAt);
      const thick = Math.max(1, this.seenAt.distanceTo(this.eye) / TRACER_FULL_SIZE);
      slot.tracer.scale.set(thick, thick, Math.min(TRACER_LENGTH, Math.max(0.1, t * ALLY.muzzleSpeed)));
      slot.tracer.visible = true;
      slot.dirt.visible = false;
      slot.hit.visible = false;
      return;
    }
    slot.tracer.visible = false;
    if (!slot.struck) {
      slot.struck = true;
      effectsShellStruck(shot.to, shot.hit ? 'armour' : 'ground');
    }
    const since = t - shot.flight;
    const mesh = shot.hit ? slot.hit : slot.dirt;
    (shot.hit ? slot.dirt : slot.hit).visible = false;
    if (since > STRIKE.grow + STRIKE.fade) {
      mesh.visible = false;
      return;
    }
    const grow = since < STRIKE.grow ? since / STRIKE.grow : 1 - (since - STRIKE.grow) / STRIKE.fade;
    mesh.position.set(shot.to[0] - offX, shot.to[1], shot.to[2] - offZ);
    const s = Math.max(0.01, (shot.hit ? STRIKE.hit : STRIKE.dirt) * grow * this.seenScale(mesh));
    mesh.scale.set(s, s * 0.8, s);
    mesh.visible = true;
  }
}
