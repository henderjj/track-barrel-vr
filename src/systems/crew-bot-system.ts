import { createSystem, Euler, Quaternion, Vector3, VisibilityState } from '@iwsdk/core';
import type { AvatarPose, PoseSample } from '../net/pose-codec.js';
import { settings } from '../settings.js';
import { AMMO, type AmmoKind } from '../sim/ammo.js';
import {
  AI_TANK_TARGETS,
  AI_TARGET_FIRST,
  AI_TARGETS,
  aimAt,
  COURSE_TARGET_FIRST,
  ENEMY_TARGET_FIRST,
  syncCourseFaces,
  TARGET_NAMES,
  targetFaces,
} from '../sim/ballistics.js';
import { aimBoard, BOARD_FIRST, lineClosed, lineFor } from '../sim/biathlon.js';
import { boxAt, LINE_ACROSS } from '../sim/course.js';
import { FIRST_COLUMN, FIRST_TANK, isColumn, isTank } from '../sim/enemy-guns.js';
import { columnPose, onRoad } from '../sim/column.js';
import { wrapTile } from '../sim/terrain.js';
import { onMapChange } from '../sim/maps/active-map.js';
import { RANGE_TARGETS } from '../sim/range.js';
import { hullToSeat, SEATS, seatToHull, type SeatId } from '../sim/cabin.js';
import { NECK_BASE, NOD_SHARE } from '../sim/seated-body.js';
import { MAX_TRAVERSE_ACCEL } from '../sim/comfort.js';
import {
  BotDriver,
  CALL_FROM,
  CALL_WORDS,
  chooseTarget,
  createDriveWish,
  createPath,
  type CrewCall,
  FIRE_SPEED,
  GunLaidWatch,
  idleLook,
  LAY,
  leverGrip,
  loadPlan,
  parseCall,
  pathAt,
  pathLength,
  restingHandInSeat,
  type StartTask,
  startTask,
  stepTowards,
  traverseDemand,
  twistAcross,
  twistForDemand,
  wheelGrip,
} from '../sim/crew-bot.js';
import {
  CHOKE_KNOB,
  DRIVER_TILLER,
  ENGINE_NAMES,
  HAND_THROTTLE,
  PARKING_BRAKE,
  throttleAngle,
  tillerAngle,
  TILLER_NAMES,
} from '../sim/driver-station.js';
import type { TwistGrip, Wheel } from '../sim/mechanism.js';
import { sightLimit } from '../sim/range.js';
import { ELEVATION_WHEEL, muzzlePoint, POWER_GRIP, powerTraverseRate, wheelForElevation, wrapAngle } from '../sim/turret.js';
import { aiDriverControls, drive, engineRpm, engineStart, shownDriverState, tankPlacements, tankState } from './drive-system.js';
import { lastShot, liveFace } from './firing-system.js';
import { crewLog } from '../sim/crew-board.js';
import { damageState } from './damage-system.js';
import { drawSignBackground, FloatingSign } from './floating-sign.js';
import { firingLampLit } from './firing-lamp-system.js';
import { handUse } from './grip-system.js';
import { LEVER_USE, loadedRound, loadingShown, scriptLoadingHand, SHELL_USE } from './loading-system.js';
import { raceLineNow, shownRun } from './range-run-system.js';
import { aiFightShown, crewCarrying, crewFightJob, planCrewTrip, setCrewJobs } from './units-system.js';
import { createTrip } from '../sim/road-graph.js';
import { JobDriver } from '../sim/ai-driver-jobs.js';
import { enemyAlong, enemyRevealed, enemyShared } from './enemy-system.js';
import { shownAmbush } from './missions-system.js';
import { findControl, type ScriptedHand, scriptedHands } from './mechanism-system.js';
import { FLAG_LEFT_TRACKED, FLAG_RIGHT_TRACKED, holdKindOf, netLink } from './net-system.js';
import { ride } from './ride-system.js';
import { seating } from './seating.js';
import { aiGunner, pullTrigger, turretState } from './turret-system.js';
import { frameDelta } from '../sim/frame-clock.js';

type Vec3 = [number, number, number];
type Side = 'left' | 'right';
const SIDES = ['left', 'right'] as const;

/** How fast the bot's head moves to a new seat, m/s. */
const MOVE_SPEED = 1.5;
/**
 * Where the gunner's eyes go while it lays the gun, from the seat's eye
 * point, in the seat's frame, m: leaning in to the gunsight's eyecup (the
 * head box's front edge is 16 cm ahead), as a player does. It shows the
 * seated body bending at the hips (F1.1b).
 */
const SIGHT_LEAN: Vec3 = [0, -0.03, -0.14];
/** How fast the bot leans in and back, m/s. */
const LEAN_SPEED = 0.4;
/** How fast its hands move from one thing to the next, m/s. */
const HAND_SPEED = 0.8;
/** A hand this close to a handle squeezes to take hold, m (it comes to rest exactly there). */
const ON_HANDLE = 0.001;
/** A squeeze that hasn't taken hold in this long lets go and tries again, s. */
const GRAB_TIMEOUT = 0.6;
/** How fast its hand winds the elevation handwheel's handle round, rad/s. */
const WHEEL_SPEED = 6;
/** Laid this long before it fires, s; the trigger is held this long, s. */
const LAID_FOR = 0.3;
/** In an ambush (F5.10) it opens fire once the lead vehicle is this close, m: the column well into the trap. */
const AMBUSH_OPEN = 300;
const TRIGGER_FOR = 0.25;
/** It waits this long for a shot's result before loading again, s. */
const RESULT_WAIT = 5;
/** Laid and loaded with the tank moving this long, it calls the driver to halt; then not again for a while, s. */
const HALT_ASK_AFTER = 2;
const HALT_ASK_EVERY = 15;
/** How fast the AI crewmate's hand draws the choke or moves the hand throttle, of its travel per s. */
const AI_KNOB_SPEED = 1.5;
/** Its hand this close to where it pushes a lever counts as there, m. */
const AI_THERE = 0.01;
/** It holds the brake lever down, the release squeezed, this long before the brake is off, s. */
const AI_BRAKE_HOLD = 0.4;
/** The kit's names for the driver's hand throttle and parking brake (DriverStationSystem's). */
const HAND_THROTTLE_NAME = 'hand-throttle';
const PARKING_BRAKE_NAME = 'parking-brake';
/** How long a call stays on the sign, s. */
const CALL_SIGN_SECONDS = 4;

/** The kit's names for the controls the bot works (DriverStationSystem's and TurretSystem's). */
const TILLER = TILLER_NAMES;
const TWIST = 'turret-twist';
const ELEVATION = 'turret-elevation';

/** One of the bot's hands: where it is and where it is going in its seat's frame, and what it does. */
interface BotHand {
  at: Vec3;
  goal: Vec3;
  /** Working a control (the kit's), the loading, or resting. */
  mode: 'rest' | 'control' | 'loading';
  squeeze: boolean;
  trigger: number;
  /** The control it is after or holds, by name. */
  control: string | null;
  /** How long it has squeezed without taking hold, s. */
  squeezing: number;
  /** What it held last frame (handUse). */
  held: string | null;
  /** What the kit is given: the fist and across it in scene space. */
  scripted: ScriptedHand;
  pose: PoseSample;
}

function createHand(): BotHand {
  return {
    at: [0, 0, 0],
    goal: [0, 0, 0],
    mode: 'rest',
    squeeze: false,
    trigger: 0,
    control: null,
    squeezing: 0,
    held: null,
    scripted: { fist: [0, 0, 0], across: [1, 0, 0], squeeze: false, trigger: 0 },
    pose: { px: 0, py: 0, pz: 0, qx: 0, qy: 0, qz: 0, qw: 1 },
  };
}

/** The calls this page has made (sent or, alone, only made), and the last: for the training path's Calls lesson (F4.5c). */
export const callsMade = { count: 0, last: '' as CrewCall | '' };

/**
 * A crew drill's word to the crewmate (TrainingSystem, F4.5d): `hold`, its
 * gun holds fire (it still loads and lays) until a step where the gun fires.
 */
export const botDrill = { hold: false };

/** Send a call to the crewmate (the game menu's Calls; the practice crewmate's reports). */
export function sendCrewCall(call: CrewCall): void {
  callsMade.count++;
  callsMade.last = call;
  // Alone (the Calls lesson, F4.5c) it goes nowhere, but the menu still says what was called.
  if (active) active.lastSent = call;
  // The AI crewmate hears it on this page (docs/ai-crewmate.md).
  if (seating.ai) {
    console.info(`[Bot] call: ${CALL_WORDS[call]}`);
    active?.heard(call);
    return;
  }
  if (!netLink.connected) return;
  const event = { t: 'crew-call', call };
  netLink.sendEvent(event);
  console.info(`[Bot] call: ${CALL_WORDS[call]}`);
}

/** One line for the menu's Calls: what the practice crewmate says it is doing, or the last call. */
export function crewCallStatus(): string {
  const a = active;
  if (a == null) return '';
  if (a.crewBotLine) return `${seating.ai ? 'AI crewmate' : 'Practice crewmate'}: ${a.crewBotLine}`;
  return a.lastSent ? `You called: ${CALL_WORDS[a.lastSent]}` : "Calls show on your crewmate's sign";
}

let active: CrewBotSystem | null = null;

/** The practice crewmate driving (F2.13): drive along `path` to the spot touched on the map, named `label`. False unless this page is the crewmate in the driver's seat. */
export function botGoTo(path: readonly (readonly [number, number])[], label: string, kmh: readonly number[] | null = null): boolean {
  return active?.goTo(path, label, kmh) ?? false;
}

/** The commander's order lifted (the map's goal rubbed out, or As you were, F5.23): the crewmate driving halts, and in an AI fight goes back to the brain's jobs. */
export function botCancel(): void {
  if (botDriving()) active?.cancelOrder();
}

/** Whether this page is the practice crewmate in the driver's seat, or the AI crewmate drives on it (F2.13: it drives to a spot touched on the map). */
export function botDriving(): boolean {
  return (settings.bot && seating.mine === 'driver') || (seating.ai && seating.crew === 'driver');
}

/** Whether this page is the practice crewmate, in the gunner's seat with the crew joined, or the AI crewmate is the gunner on it (F2.13: it gives the driver headings). */
export function botCommanding(): boolean {
  return (settings.bot && netLink.connected && seating.mine === 'gunner') || (seating.ai && seating.crew === 'gunner');
}

/**
 * The practice crewmate (F1.13, docs/crewmate.md): with "This page plays as:
 * Practice crewmate" in Settings (or ?bot=1), this page joins the crew as
 * a bot second player, so one person can test either seat with the bot's
 * page on a PC and the player in the headset. It sits in the seat the host
 * gives it (the other one from the player's) and looks about.
 *
 * In the driver's seat it drives through the driver's station: its hands
 * take the tillers and the gear lever, and it follows the gunner's calls
 * (advance, halt, reverse, left, right) or drives the route up the range
 * and back (BotDriver in src/sim/crew-bot.ts). In the gunner's seat it
 * loads (a shell from the rack, rammed, the lever closed), lays the gun on
 * the nearest range target it hasn't hit with the power traverse grip and
 * the elevation wheel, and fires with the grip's trigger once laid and the
 * tank is halted; it calls "On the way!", "Target!" and, when the tank
 * won't stop, "Driver, halt". Its hands are scripted hands the mechanism
 * kit and the loading take as they take real ones, so the player sees them
 * on the controls. The page must stay showing (a hidden tab counts as a
 * crewmate who stepped away).
 *
 * On every page it also carries the calls: the reliable event `crew-call`
 * from the game menu's Calls, shown on a sign to the other player (and
 * done by the practice crewmate), and `bot-status`, the crewmate's line
 * for the menu. Registered after the systems it drives: they read its
 * hands next frame.
 */
export class CrewBotSystem extends createSystem({}) {
  /** The crewmate bot's line on what it is doing, as it last said (on the player's page). */
  crewBotLine = '';
  /** The last call this page sent. */
  lastSent: CrewCall | null = null;
  private started = false;
  private startedAt = 0;
  private seat: SeatId | null = null;
  /** The seat it works: this page's own (the practice crewmate's page), or the crewmate's (the AI crewmate). */
  private botSeat: SeatId = 'driver';
  /** What the AI crewmate's hands hold, as `handUse` says for a player's (docs/ai-crewmate.md). */
  private aiUse: Record<Side, string | null> = { left: null, right: null };
  /** Its loading hands, as the loading takes them (scriptLoadingHand), and whether the AI crewmate's are given to it now. */
  private loadingHands: Record<Side, () => { x: number; y: number; z: number; squeeze: boolean } | null> = {
    left: () => null,
    right: () => null,
  };
  private aiLoading = false;
  /** The AI crewmate's tillers as its hands hold them (each -1 to 1), and the power grip's twist, rad. */
  private tillers: [number, number] = [0, 0];
  private aiTwist = 0;
  /** How long its hand has held the parking brake's lever pushed down, s. */
  private brakePushed = 0;
  /** Every control and part of the loading its hands have held, for the tests. */
  private everHeld = new Set<string>();
  private head: Vec3 = [0, 0, 0];
  private headGoal: Vec3 = [0, 0, 0];
  /** Where its eyes are sent: `head` moved as the head turns on the neck (F1.1b). */
  private eyes: Vec3 = [0, 0, 0];
  private neckRest = new Vector3();
  private neckTurned = new Vector3();
  private nod = new Euler(0, 0, 0, 'YXZ');
  private yAxis = new Vector3(0, 1, 0);
  private hands: Record<Side, BotHand> = { left: createHand(), right: createHand() };
  private look: [number, number] = [0, 0];
  private euler = new Euler(0, 0, 0, 'YXZ');
  private quat = new Quaternion();
  private headPose: PoseSample = { px: 0, py: 0, pz: 0, qx: 0, qy: 0, qz: 0, qw: 1 };
  private v = new Vector3();
  private p: Vec3 = [0, 0, 0];
  private q: Vec3 = [0, 0, 0];
  private across: Vec3 = [1, 0, 0];
  private time = 0;
  private dt = 0;

  // The driver.
  private driver = new BotDriver();
  /** Whether the gun is laid with the lamp lit, so the driver holds steady (STEADY_AFTER, docs/firing-lamp.md). */
  private readonly laid = new GunLaidWatch();
  /** The AI crewmate driving to the brain's jobs in an AI fight, or to the commander's orders (docs/ai-driver-jobs.md). */
  private readonly jobs = new JobDriver(this.driver, createTrip());
  /** The race (F5.3b) it last started driving, by the run's id. */
  private raceId = 0;
  /**
   * The race over whose finish it sits out (docs/biathlon-results.md): the
   * tank parked as a game starts, it leaves the engine and the parking brake
   * be until a call or a map order (-1: none); and the last race whose
   * finish it saw.
   */
  private sitOut = -1;
  private finishSeen = -1;
  private wish = createDriveWish();
  private tank = { x: 0, z: 0, heading: 0, speed: 0, gear: 1 as 0 | 1 | 2 };
  /** The engine ran last frame, when it last caught (s on this.time), and the start-up step under way (F1.17). */
  private engineRan = false;
  private caughtAt = 0;
  private task: StartTask = null;

  // The gunner.
  private phase: 'load' | 'lay' | 'result' = 'load';
  private fireAtWill = true;
  private faces = targetFaces();
  /** The boards' version the faces were last brought to (a race moves them). */
  private boardsSeen = -1;
  private hit: boolean[] = this.faces.map(() => false);
  /** The targets it won't lay on now: hit already, or not this place's (the range's three, or the firing box's own line). */
  private skip: boolean[] = this.faces.map(() => false);
  /** The enemy gun it engages (F3.2), a target index, or -1; and which faces it passes over choosing one. */
  private foe = -1;
  private foeSkip: boolean[] = this.faces.map(() => true);
  private target = -1;
  /** The round it loads (F3.1): AP until the driver calls for another. */
  private round: AmmoKind = 'ap';
  private aim = { yaw: 0, elevation: 0 };
  private path = createPath();
  private pathCount = 0;
  /** Time into the path, s; negative while the hand is still on its way to the path's start. */
  private pathTime = -1;
  private laidFor = 0;
  private triggerFor = 0;
  private waitedFor = 0;
  private shotBefore: unknown = null;
  private movingFor = 0;
  private haltAskedAt = -Infinity;
  private loads = 0;
  private shots = 0;
  private hits = 0;
  /** The twist grip's angle when its hand took hold, and the elevation handwheel's handle's angle its hand is at. */
  private twistAtGrab = 0;
  private knobAngle = 0;
  private status = '';
  private statusSentAt = -Infinity;
  private lastCall = '';

  // The sign showing the crewmate's calls (every page).
  private sign!: FloatingSign;
  private signUntil = 0;
  private signText = '';

  /** What its hands hold: this page's own (the practice crewmate's page), or the AI crewmate's. */
  private get uses(): Record<Side, string | null> {
    return settings.bot ? handUse : this.aiUse;
  }

  init(): void {
    active = this;
    // A new map has its own targets (F5.13): the gunner's lists afresh, nothing laid on.
    this.cleanupFuncs.push(
      onMapChange(() => {
        this.faces = targetFaces();
        this.boardsSeen = -1;
        this.hit = this.faces.map(() => false);
        this.skip = this.faces.map(() => false);
        this.foeSkip = this.faces.map(() => true);
        this.foe = -1;
        this.target = -1;
        // Off any route of the old map: it waits for a call on the new one.
        this.driver.call('halt', this.tank.heading);
      }),
    );
    this.sign = new FloatingSign('Crew Call Sign', 0.6, [560, 140], 1.1, 0.12);
    this.world.createTransformEntity(this.sign.mesh);
    netLink.events.set('crew-call', (e) => this.onCall(e));
    netLink.events.set('bot-status', (e) => {
      if (!settings.bot && typeof e.line === 'string') this.crewBotLine = e.line.slice(0, 80);
    });
    this.cleanupFuncs.push(
      () => netLink.events.delete('crew-call'),
      () => netLink.events.delete('bot-status'),
      () => {
        if (active === this) active = null;
      },
    );
    const self = this;
    (window as { __crewCalls?: unknown }).__crewCalls = {
      send: (call: CrewCall) => sendCrewCall(call),
      get sign() {
        return self.sign.visible ? self.signText : '';
      },
      get crewmate() {
        return self.crewBotLine;
      },
      get lastHeard() {
        return self.lastCall;
      },
    };
    for (const side of SIDES) {
      const hand = this.hands[side];
      this.loadingHands[side] = () => {
        if (hand.mode !== 'loading' || this.seat !== 'gunner') return null;
        seatToHull(SEATS.gunner, seating.turretYaw, hand.at, this.q);
        return { x: this.q[0], y: this.q[1], z: this.q[2], squeeze: hand.squeeze };
      };
    }
    this.defineHook();
    if (!settings.bot) {
      // The AI crewmate (docs/ai-crewmate.md): NetSystem draws it, while it sits in the crewmate's seat, from this.
      netLink.aiPose = (out, squeeze) => this.aiPose(out, squeeze);
      this.cleanupFuncs.push(() => {
        netLink.aiPose = null;
        if (this.started) this.offWork();
      });
      return;
    }
    console.info('[Bot] this page plays as the practice crewmate');
    netLink.headOverride = () => {
      const p = this.headPose;
      p.px = this.eyes[0];
      p.py = this.eyes[1];
      p.pz = this.eyes[2];
      p.qx = this.quat.x;
      p.qy = this.quat.y;
      p.qz = this.quat.z;
      p.qw = this.quat.w;
      return p;
    };
    netLink.feetOverride = () => SEATS[this.botSeat].floorY;
    for (const side of SIDES) scriptLoadingHand(side, this.loadingHands[side]);
    this.cleanupFuncs.push(() => {
      netLink.headOverride = null;
      netLink.feetOverride = null;
      this.setHands(false);
      for (const side of SIDES) scriptLoadingHand(side, null);
    });
  }

  /** `window.__bot`: the practice crewmate on its page, or the AI crewmate on this one. */
  private defineHook(): void {
    const self = this;
    (window as { __bot?: unknown }).__bot = {
      get head() {
        return [...self.head];
      },
      get seat() {
        return self.botSeat;
      },
      hand: (side: Side) => seatToHull(SEATS[self.botSeat], seating.turretYaw, self.hands[side].at, [0, 0, 0]),
      /** What each hand holds (handUse) and what it is doing. */
      holding: () => ({ left: self.uses.left, right: self.uses.right, modes: [self.hands.left.mode, self.hands.right.mode] }),
      get status() {
        return self.status;
      },
      get driving() {
        return {
          mode: self.driver.mode,
          motion: self.driver.motion,
          steady: self.driver.steady,
          leg: self.driver.leg,
          arrivals: self.driver.arrivals,
          there: self.driver.there,
          goto: self.driver.gotoLabel,
          wish: { ...self.wish },
          /** In an AI fight (docs/ai-driver-jobs.md): under the commander's order, on a job, and the menu's line for it. */
          ordered: self.jobs.ordered,
          onJob: self.jobs.onJob,
          job: self.jobs.line() ?? '',
        };
      },
      get gunning() {
        return {
          phase: self.phase,
          target: self.target,
          aim: { ...self.aim },
          loads: self.loads,
          shots: self.shots,
          hits: self.hits,
          hit: [...self.hit],
          fireAtWill: self.fireAtWill,
        };
      },
      /** As if the crewmate had called it (tests). */
      call: (call: CrewCall) => self.obey(call),
      /** The AI crewmate sits aboard on this page (docs/ai-crewmate.md), and has started work. */
      get ai() {
        return seating.ai;
      },
      /** Every control and part of the loading its hands have held since the page loaded. */
      get everHeld() {
        return [...self.everHeld];
      },
      get started() {
        return self.started;
      },
    };
  }

  update(iwsdkDelta: number, time: number): void {
    const delta = frameDelta(iwsdkDelta, time);
    const dt = Math.min(delta, 0.1);
    this.dt = dt;
    this.time += dt;
    this.drawSign(delta);
    // Nobody takes the brain's jobs in the crew's tank unless the AI crewmate drives it to them below (docs/ai-driver-jobs.md).
    setCrewJobs(false);
    this.jobs.onJob = false;
    // The practice crewmate on its own page in a crew, or the AI crewmate on this one playing alone (docs/ai-crewmate.md).
    const ai = seating.ai;
    if (!(settings.bot ? netLink.connected : ai)) {
      if (this.started) this.offWork();
      return;
    }
    this.boardsSeen = syncCourseFaces(this.faces, this.boardsSeen);
    this.botSeat = settings.bot ? seating.mine : seating.crew;
    const seat = SEATS[this.botSeat];
    const leaning =
      this.started && this.seat === 'gunner' && this.botSeat === 'gunner' && this.phase === 'lay' && !ride.active && !seating.away;
    // Sat up as a player's eyes rest (the gunner's seat is a little over its eye point), or leant in to the sight from the eye point.
    for (let i = 0; i < 3; i++) this.p[i] = seat.eye[i] + (leaning ? SIGHT_LEAN[i] : i === 1 ? seat.sitUp : 0);
    seatToHull(seat, seating.turretYaw, this.p, this.headGoal);
    if (!this.started) {
      this.started = true;
      this.startedAt = this.time;
      console.info(`[Bot] sitting in the ${seat.label.toLowerCase()}'s seat`);
      this.head[0] = this.headGoal[0];
      this.head[1] = this.headGoal[1];
      this.head[2] = this.headGoal[2];
      for (const side of SIDES) restingHandInSeat(seat, side, this.hands[side].at);
      this.setHands(true);
    }
    if (this.seat !== this.botSeat) {
      // A new seat: start its job afresh, hands off whatever they held.
      const was = this.seat === null ? null : SEATS[this.seat];
      if (was) console.info(`[Bot] now the ${seat.label.toLowerCase()}`);
      this.seat = this.botSeat;
      this.driver.mode = 'calls';
      this.driver.motion = 'halt';
      this.driver.heading = Number.NaN;
      this.phase = 'load';
      this.pathCount = 0;
      for (const side of SIDES) {
        const hand = this.hands[side];
        hand.mode = 'rest';
        hand.squeeze = false;
        hand.control = null;
        // The hands keep their place in the hull as the frame they are kept in changes.
        if (was) hullToSeat(seat, seating.turretYaw, seatToHull(was, seating.turretYaw, hand.at, this.q), hand.at);
      }
      if (ai) this.aiSeated();
    }
    // Moved seats: slide across rather than jump; lean in and back more gently.
    const far = Math.hypot(this.headGoal[0] - this.head[0], this.headGoal[1] - this.head[1], this.headGoal[2] - this.head[2]) > 0.3;
    stepTowards(this.head, this.headGoal, (far ? MOVE_SPEED : LEAN_SPEED) * dt);

    if (ride.active || seating.away) {
      this.rest('left');
      this.rest('right');
    } else if (this.botSeat === 'driver') {
      this.drive(dt);
    } else {
      this.gun(dt);
    }
    for (const side of SIDES) this.moveHand(side, dt);
    if (ai) this.aiControls(dt);
    this.say();

    idleLook(this.time - this.startedAt, this.look);
    if (leaning) {
      // Eye to the sight: looking straight ahead.
      this.look[0] = 0;
      this.look[1] = 0;
    }
    const seatYaw = seat.frame === 'turret' ? seating.turretYaw : 0;
    const yaw = seatYaw + this.look[0];
    this.euler.set(this.look[1], yaw, 0, 'YXZ');
    this.quat.setFromEuler(this.euler);
    // A head turns and nods on its neck, so the eyes swing about the neck's base (src/sim/seated-body.ts).
    this.neckRest.set(NECK_BASE[0], NECK_BASE[1], NECK_BASE[2]).applyAxisAngle(this.yAxis, seatYaw);
    this.nod.set(this.look[1] * NOD_SHARE, yaw, 0, 'YXZ');
    this.neckTurned.set(NECK_BASE[0], NECK_BASE[1], NECK_BASE[2]).applyEuler(this.nod);
    for (let i = 0; i < 3; i++) this.eyes[i] = this.head[i] + this.neckRest.getComponent(i) - this.neckTurned.getComponent(i);
  }

  // ------------------------------------------------------------ Calls

  private onCall(e: Record<string, unknown>): void {
    const call = parseCall(e.call);
    if (call === null) return;
    this.lastCall = call;
    console.info(`[Bot] heard: ${CALL_WORDS[call]}`);
    if (settings.bot) {
      this.obey(call);
      return;
    }
    const from = SEATS[seating.crew].label;
    this.showSign(`${from}: ${CALL_WORDS[call]}`);
  }

  goTo(path: readonly (readonly [number, number])[], label: string, kmh: readonly number[] | null = null): boolean {
    if (!(settings.bot || seating.ai) || this.botSeat !== 'driver' || path.length === 0) return false;
    const t = shownDriverState() ?? tankState();
    this.driver.goTo(path, label, t, kmh);
    this.sitOut = -1;
    // A spot on the map is the commander's order: it stays there, off the brain's jobs (docs/ai-driver-jobs.md).
    this.jobs.order();
    console.info(`[Bot] driving to ${label} by ${path.length} legs`);
    return true;
  }

  /** The AI crewmate hears this player's call (docs/ai-crewmate.md). */
  heard(call: CrewCall): void {
    this.lastCall = call;
    this.obey(call);
  }

  /** The crewmate's own call ("On the way!", "Target!", "Driver, halt"): sent to the player's page, or, from the AI crewmate, on this page's sign. */
  private report(call: CrewCall): void {
    if (settings.bot) {
      sendCrewCall(call);
      return;
    }
    this.lastCall = call;
    this.showSign(`${SEATS[this.botSeat].label}: ${CALL_WORDS[call]}`);
  }

  /** "As you were": halt where it is, then, in an AI fight, back to the brain's jobs (docs/ai-driver-jobs.md). */
  cancelOrder(): void {
    const s = shownDriverState();
    this.driver.call('halt', s ? s.heading : this.tank.heading);
    this.jobs.asYouWere();
  }

  /** The practice crewmate does what a call says, if it is for its seat. */
  private obey(call: CrewCall): void {
    if (CALL_FROM[call] === this.botSeat) return;
    if (this.botSeat === 'driver') {
      const s = shownDriverState();
      // "As you were": back to the brain's jobs in an AI fight (docs/ai-driver-jobs.md); a driving call is an order.
      this.sitOut = -1;
      if (call === 'as-you-were') this.cancelOrder();
      else if (this.driver.call(call, s ? s.heading : 0)) this.jobs.order();
    } else if (call === 'fire' || call === 'hold') {
      this.fireAtWill = call === 'fire';
    } else if (call === 'ap' || call === 'he' || call === 'smoke') {
      // The next round it takes from the rack (F3.1).
      this.round = call;
    }
  }

  private showSign(text: string): void {
    const { ctx, width, height } = this.sign;
    drawSignBackground(ctx, width, height);
    ctx.fillStyle = '#f4ead8';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = 'bold 44px sans-serif';
    ctx.fillText(text, width / 2, height / 2, width - 30);
    this.sign.refresh();
    this.sign.setVisible(true, 'game');
    crewLog.post(text);
    this.signText = text;
    this.signUntil = this.time + CALL_SIGN_SECONDS;
  }

  private drawSign(delta: number): void {
    if (!this.sign.visible) return;
    if (this.time > this.signUntil) {
      this.sign.setVisible(false);
      return;
    }
    const vr = this.world.visibilityState.peek() !== VisibilityState.NonImmersive;
    this.sign.follow(vr ? this.player.head : this.camera, delta);
  }

  /** Tell the player's page what the bot is doing (for the menu), when it changes, at most once a second. */
  private say(): void {
    // Looked at once a second (the line is a new string each time).
    if (this.time - this.statusSentAt < 1) return;
    this.statusSentAt = this.time;
    const line = this.botSeat === 'driver' ? this.driverLine() : this.gunnerLine();
    if (line === this.status) return;
    this.status = line;
    if (!settings.bot) {
      // The AI crewmate: the menu's Calls line on this page.
      this.crewBotLine = line;
      return;
    }
    const event = { t: 'bot-status', line };
    netLink.sendEvent(event);
  }

  private driverLine(): string {
    const t = this.task;
    if (t === null) return this.switches().parkingBrake ? 'letting off the parking brake' : (this.jobs.line() ?? this.driver.describe());
    if (t.kind === 'cool') return 'waiting for the engine to cool before starting it';
    if (t.kind === 'out') return 'waiting: the engine is knocked out';
    if (t.kind === 'throttle') return 'setting the hand throttle';
    if (t.kind === 'choke')
      return t.to === 1 ? 'pulling the choke out' : t.to === 0.5 ? 'easing the choke half in' : 'pushing the choke in';
    return t.id === 'starter' ? 'starting the engine' : `switching the ${t.id} on`;
  }

  private gunnerLine(): string {
    const name =
      this.target >= ENEMY_TARGET_FIRST
        ? TARGET_NAMES[this.target]
        : this.target >= 0
          ? `the ${Math.round(this.facesRange(this.target))} m target`
          : 'no target in sight';
    const fire = this.fireAtWill ? '' : ', holding fire';
    switch (this.phase) {
      case 'load':
        return `loading${this.round === 'ap' ? '' : ` ${AMMO[this.round].short}`}${fire}`;
      case 'lay':
        return `laying on ${name}${fire}`;
      default:
        return `fired at ${name}`;
    }
  }

  private facesRange(i: number): number {
    const t = tankState();
    return Math.hypot(this.faces[i].x - t.x, this.faces[i].z - t.z);
  }

  // ------------------------------------------------------------ Driving

  /** The driver's job: the bot's wishes through the tillers and the gear lever. */
  private drive(dt: number): void {
    const s = shownDriverState();
    if (s == null) return;
    const tank = this.tank;
    tank.x = s.x;
    tank.z = s.z;
    tank.heading = s.heading;
    tank.speed = s.speed;
    // The engine first (F1.17): its left hand works the instrument box and the hand throttle, the right holds its tiller.
    if (s.running && !this.engineRan) this.caughtAt = this.time;
    this.engineRan = s.running;
    const sw = this.switches();
    const run = shownRun();
    if (run.mode === 'biathlon' && run.phase === 'done' && run.id === this.sitOut) {
      // The race over: hands resting on the tillers, the tank as the finish parked it, until a call.
      this.task = null;
      this.tillers[0] = 0;
      this.tillers[1] = 0;
      this.hands.left.trigger = 0;
      this.onControl('left', TILLER.left, leverGrip(DRIVER_TILLER, tillerAngle(0), this.p));
      this.onControl('right', TILLER.right, leverGrip(DRIVER_TILLER, tillerAngle(0), this.p));
      return;
    }
    this.task = startTask(
      { running: s.running, starterHot: s.starterRest > 0, coolant: s.coolant, knocked: damageState().engine >= 2 },
      { battery: sw.battery, ignition: sw.ignition, choke: sw.choke, throttle: sw.throttle, start: engineStart() },
      this.time - this.caughtAt,
    );
    this.tillers[0] = 0;
    this.tillers[1] = 0;
    const left = this.hands.left;
    left.trigger = 0;
    if (this.task) {
      const t = this.task;
      if (t.kind === 'cool' || t.kind === 'out') this.onControl('left', TILLER.left, leverGrip(DRIVER_TILLER, tillerAngle(0), this.p));
      else if (t.kind === 'press') this.onControl('left', ENGINE_NAMES[t.id], null);
      else if (t.kind === 'choke') {
        // The knob taken and drawn out (or pushed in) to where the task wants it.
        this.p[0] = 0;
        this.p[1] = 0;
        this.p[2] = t.to * CHOKE_KNOB.travel + CHOKE_KNOB.depth / 2;
        this.onControl('left', ENGINE_NAMES.choke, this.p);
      } else this.onControl('left', 'hand-throttle', leverGrip(HAND_THROTTLE, throttleAngle(t.to), this.p));
      this.onControl('right', TILLER.right, leverGrip(DRIVER_TILLER, tillerAngle(0), this.p));
      return;
    }
    if (sw.parkingBrake) {
      // The parking brake on (F1.18): the left hand takes its lever, holds the release (the trigger) and pushes it down.
      this.onControl('left', 'parking-brake', leverGrip(PARKING_BRAKE, PARKING_BRAKE.max, this.p));
      left.trigger = this.uses.left === 'parking-brake' ? 1 : 0;
      this.onControl('right', TILLER.right, leverGrip(DRIVER_TILLER, tillerAngle(0), this.p));
      return;
    }
    this.followJobs(dt);
    this.raceOrders();
    // It drives with the automatic box (DriveSystem gives the crewmate's page no other), so its hands stay on the tillers.
    // The firing lamp lit (F2.5) and the turret laid, still on the hull: it holds the tank steady for the shot. While the
    // gunner turns the turret, grip in hand and the gun loaded, it drives on.
    // Running hot (F3.7): it halts and idles until the engine has cooled.
    const steady = this.laid.update(dt, firingLampLit(), seating.turretYaw);
    const wish = this.driver.update(dt, tank, this.wish, steady, s.coolant);
    this.tillers[0] = wish.left;
    this.tillers[1] = wish.right;
    this.onControl('left', TILLER.left, leverGrip(DRIVER_TILLER, tillerAngle(wish.left), this.p));
    this.onControl('right', TILLER.right, leverGrip(DRIVER_TILLER, tillerAngle(wish.right), this.p));
  }

  /**
   * The AI crewmate driving in an AI fight (capture the flag, a skirmish;
   * docs/ai-driver-jobs.md): with no order of the commander's on it, it
   * takes its team's brain's jobs as an AI tank does (their flag, home with
   * it, after their carrier, to a dropped flag, defending ours, with our
   * carrier) and drives each one's trip by the map's road graph, a carrier
   * planning again every CARRY_REPLAN s round the enemy its team knows of.
   * A driving call or a spot on the map is an order: it does that instead
   * till "As you were", a new tank, a match starting, or taking their flag
   * (the commander's "Driver, take us home!").
   */
  private followJobs(dt: number): void {
    // The practice crewmate on its PC page drives on calls and map spots only.
    const ai = seating.ai;
    const fight = ai && aiFightShown();
    const takes = this.jobs.news(fight, ai && crewCarrying(), tankPlacements(), this.tank.heading);
    if (!ai) return;
    setCrewJobs(takes);
    this.jobs.step(dt, takes ? crewFightJob() : null, this.tank, planCrewTrip);
  }

  /**
   * The biathlon race (F5.3b) as the driver's orders: a new race starts it
   * round the race's route from the start line; it waits in this lap's box
   * while the line is open and goes round the penalty loop for each loop
   * owed. When the race ends it halts.
   */
  private raceOrders(): void {
    const s = shownRun();
    if (s.mode === 'biathlon' && s.phase === 'done' && s.id !== this.finishSeen) {
      // A race over (docs/biathlon-results.md): the host stops and parks the tank; it sits that out.
      this.finishSeen = s.id;
      this.sitOut = s.id;
    }
    const o = this.driver.orders;
    const on = s.mode === 'biathlon' && s.phase === 'running';
    o.on = on;
    o.go = on && s.clock >= 0 && !s.paused;
    o.laps = s.laps;
    o.owed = s.owed;
    const line = lineFor(s.laps);
    o.hold = on && line >= 0 && !lineClosed(s, line);
    if (on && s.id !== this.raceId && s.clock < 0) {
      this.raceId = s.id;
      this.driver.startRace();
      console.info('[Bot] racing');
    } else if (!on && this.driver.mode === 'race') {
      this.driver.call('halt', this.tank.heading);
    }
  }

  // ------------------------------------------------------------ Gunning

  /** The gunner's job: load, lay on the nearest target not yet hit, fire from a halt, see where it went. */
  private gun(dt: number): void {
    const loading = loadingShown();
    if (loading == null) return;
    const turret = turretState();
    const tank = tankState();
    const right = this.hands.right;
    if (this.triggerFor > 0) {
      // Squeezing the trigger, still laid: the gun fires as it is pulled.
      this.triggerFor -= dt;
      right.trigger = this.triggerFor > 0 ? 1 : 0;
      this.twist(0);
      this.holdElevation(this.aim.elevation);
      if (this.triggerFor <= 0) {
        this.shots++;
        this.phase = 'result';
        this.waitedFor = 0;
        this.report('on-the-way');
      }
      return;
    }
    if (this.phase === 'result') {
      this.waitedFor += dt;
      const shot = lastShot();
      if (shot === this.shotBefore && this.waitedFor <= RESULT_WAIT) {
        this.twist(0);
        this.holdElevation(this.aim.elevation);
        return;
      }
      if (shot && shot !== this.shotBefore && shot.counted >= 0) {
        this.hit[shot.counted] = true;
        this.hits++;
        this.report('target');
      }
      this.phase = 'load';
    }
    if (!loading.loaded) this.phase = 'load';
    // Enemies (F3.2, F3.3): a gun alive that has shown itself by firing, or a tank alive (in the open, it shows itself), in sight, comes before any board: HE for a gun, AP for a tank.
    this.foe = this.enemyTarget(tank.x, tank.z);
    if (this.phase === 'load') {
      // The left hand holds the elevation wheel where it is; the right loads.
      this.holdElevation(turret.elevation);
      if (this.load(dt)) this.phase = 'lay';
      return;
    }
    // In a biathlon race (F5.3b) it lays only halted in this lap's firing
    // box, on that line's boards still standing: anywhere else a round would
    // be wasted. Line practice the same, at its line.
    const race = shownRun();
    if (race.mode !== 'range' && race.phase === 'running') {
      const line = raceLineNow();
      // The board under the yellow flag (aimBoard), as a crew is shown.
      const board = line < 0 ? -1 : aimBoard(race);
      const aim = board < 0 ? -1 : BOARD_FIRST + board;
      for (let i = 0; i < this.faces.length; i++) this.skip[i] = i !== aim;
      this.target = line < 0 ? -1 : chooseTarget(tank.x, tank.z, this.faces, this.skip, sightLimit());
      if (this.target < 0) {
        // Loaded and waiting for the line: its right hand off the grip, so the firing lamp (F2.5) doesn't tell the driver to stop.
        this.laidFor = 0;
        this.holdElevation(turret.elevation);
        this.rest('right');
        return;
      }
      this.layAndFire(dt);
      return;
    }
    if (this.foe >= 0) {
      this.target = this.foe;
      this.layAndFire(dt);
      return;
    }
    // Laying: the nearest target not hit yet; all hit, round again. In a
    // biathlon firing box (F5.3a) it shoots that line's boards, elsewhere
    // the range's targets.
    const box = boxAt(tank.x, tank.z);
    const first = box >= 0 ? COURSE_TARGET_FIRST + box * LINE_ACROSS.length : 0;
    const last = box >= 0 ? first + LINE_ACROSS.length : RANGE_TARGETS.length;
    let anyHit = false;
    for (let i = 0; i < this.faces.length; i++) {
      const here = i >= first && i < last;
      this.skip[i] = !here || this.hit[i];
      if (here && this.hit[i]) anyHit = true;
    }
    this.target = chooseTarget(tank.x, tank.z, this.faces, this.skip, sightLimit());
    if (this.target < 0 && anyHit) {
      for (let i = first; i < last; i++) {
        this.hit[i] = false;
        this.skip[i] = false;
      }
      this.target = chooseTarget(tank.x, tank.z, this.faces, this.skip, sightLimit());
    }
    if (this.target < 0) {
      this.holdElevation(turret.elevation);
      this.twist(0);
      return;
    }
    this.layAndFire(dt);
  }

  /** Lay on this.target with the power traverse and the wheel, and fire once laid with the tank halted (asking the driver to halt if it won't). */
  private layAndFire(dt: number): void {
    const turret = turretState();
    const tank = tankState();
    const right = this.hands.right;
    // Laid for the round in the breech (F3.1): HE and smoke need the gun higher.
    aimAt(tank, this.faces[this.target], muzzlePoint, this.aim, AMMO[loadedRound() ?? 'ap'].speed);
    const yawError = wrapAngle(this.aim.yaw - turret.yaw);
    const demand = traverseDemand(yawError, turret.rate, powerTraverseRate(engineRpm()), MAX_TRAVERSE_ACCEL);
    this.twist(twistForDemand(POWER_GRIP, demand));
    this.holdElevation(this.aim.elevation);
    const laid =
      Math.abs(yawError) < LAY.yawDone &&
      Math.abs(turret.rate) < LAY.still &&
      Math.abs(turret.elevation - this.aim.elevation) < LAY.elevationDone;
    const halted = Math.abs(tank.speed) < FIRE_SPEED && Math.abs(tank.yawRate) < 0.01;
    this.laidFor = laid && halted ? this.laidFor + dt : 0;
    this.movingFor = laid && !halted ? this.movingFor + dt : 0;
    const fire = this.fireAtWill && !this.missionHold() && !botDrill.hold;
    if (this.movingFor > HALT_ASK_AFTER && fire && this.time - this.haltAskedAt > HALT_ASK_EVERY) {
      this.haltAskedAt = this.time;
      this.report('halt');
    }
    if (this.laidFor > LAID_FOR && fire && this.uses.right === TWIST) {
      this.shotBefore = lastShot();
      this.triggerFor = TRIGGER_FOR;
      right.trigger = 1;
      // The AI crewmate's trigger pulls as a hand's on the grip would (the kit presses it for the practice crewmate's).
      if (!settings.bot) pullTrigger();
      console.info(`[Bot] firing at target ${this.target}`);
    }
  }

  /**
   * The enemy to engage (F3.2, F3.3): the nearest alive within the fog, a
   * gun once it has fired, a tank at once; as a target index, or -1. The
   * tanks' faces are taken from FiringSystem's as they move, so it lays on
   * where a shell will find them.
   */
  private enemyTarget(x: number, z: number): number {
    const enemy = enemyShared();
    // The skirmish's AI enemies too (F5.20), and capture the flag's with their guns (F5.22): each one's face is on while it is alive and drawn.
    const fight = aiFightShown();
    if (!enemy.on && !fight) return -1;
    for (let i = 0; i < this.faces.length; i++) {
      const a = i - AI_TARGET_FIRST;
      if (a >= 0 && a < AI_TARGETS) {
        const live = fight ? liveFace(i) : null;
        this.foeSkip[i] = !live || live.off === true;
        if (live && !this.foeSkip[i]) Object.assign(this.faces[i], live);
        continue;
      }
      const j = i - ENEMY_TARGET_FIRST;
      const tank = j >= FIRST_TANK;
      this.foeSkip[i] =
        !enemy.on ||
        j < 0 ||
        j >= enemy.alive.length ||
        !enemy.present[j] ||
        !enemy.alive[j] ||
        (!tank && !enemyRevealed(j)) ||
        (isColumn(j) && !onRoad(enemyAlong(j)));
      if (tank && !this.foeSkip[i]) {
        const live = liveFace(i);
        if (live) Object.assign(this.faces[i], live);
      }
    }
    return chooseTarget(x, z, this.faces, this.foeSkip, sightLimit());
  }

  /** The round for the enemy it engages: AP for a tank's armour, HE for a gun or a lorry. */
  private foeRound(): AmmoKind {
    // An AI fight's (F5.20): AP for its tanks, HE for its guns (F5.22).
    const a = this.foe - AI_TARGET_FIRST;
    if (a >= 0 && a < AI_TARGETS) return a < AI_TANK_TARGETS ? 'ap' : 'he';
    return isTank(this.foe - ENEMY_TARGET_FIRST) ? 'ap' : 'he';
  }

  /**
   * Whether the ambush holds its fire (F5.10): until it is sprung or the
   * lead vehicle is within AMBUSH_OPEN m, so the whole column is in the trap.
   */
  private missionHold(): boolean {
    const ambush = shownAmbush();
    if (ambush.phase !== 'on' || ambush.sprungAt >= 0 || enemyShared().sprung) return false;
    const d = enemyAlong(FIRST_COLUMN);
    if (!onRoad(d)) return true;
    const t = tankState();
    columnPose(d, 0, this.leadPose);
    return Math.hypot(wrapTile(this.leadPose.x - t.x), wrapTile(this.leadPose.z - t.z)) > AMBUSH_OPEN;
  }
  private readonly leadPose = { x: 0, z: 0, heading: 0 };

  /** The right hand's loading: plan a move from how the breech stands, go to its start, play it; true once loaded. */
  private load(dt: number): boolean {
    const hand = this.hands.right;
    const s = loadingShown();
    if (s == null) return false;
    if (s.loaded && this.pathCount === 0) return true;
    if (s.loaded && this.pathTime < 0) {
      // Loaded while it was on its way (the other player loaded it): nothing to do.
      this.pathCount = 0;
      return true;
    }
    if (this.pathCount === 0) {
      // The round it was asked for if the rack has one (F3.1), else the first there.
      const round = this.foe >= 0 ? this.foeRound() : this.round;
      let shell = s.shells.findIndex((x, i) => x.place === 'rack' && s.kinds[i] === round);
      if (shell < 0) shell = s.shells.findIndex((x) => x.place === 'rack');
      restingHandInSeat(SEATS.gunner, 'right', this.p);
      this.pathCount = loadPlan(s, shell >= 0 ? s.shells[shell].centre : null, turretState().elevation, this.p, this.path);
      this.pathTime = -1;
      if (this.pathCount === 0) {
        this.rest('right');
        return false;
      }
    }
    hand.mode = 'loading';
    hand.control = null;
    hand.trigger = 0;
    if (this.pathTime < 0) {
      // On the way to the path's start, open-handed.
      hand.squeeze = false;
      const start = this.path[0].p;
      for (let k = 0; k < 3; k++) hand.goal[k] = start[k];
      if (Math.hypot(hand.at[0] - start[0], hand.at[1] - start[1], hand.at[2] - start[2]) < ON_HANDLE) this.pathTime = 0;
      return false;
    }
    this.pathTime += dt;
    hand.squeeze = pathAt(this.path, this.pathCount, this.pathTime, hand.goal);
    // Exactly on its path: the path is timed already.
    for (let k = 0; k < 3; k++) hand.at[k] = hand.goal[k];
    if (this.pathTime >= pathLength(this.path, this.pathCount)) {
      this.pathCount = 0;
      if (s.loaded) {
        this.loads++;
        console.info(`[Bot] loaded (${this.loads})`);
      }
      return s.loaded;
    }
    return false;
  }

  /** The right hand on the power grip, twisted to `angle` (rad) from where it was when it took hold. */
  private twist(angle: number): void {
    const control = findControl(TWIST);
    if (control == null) return;
    const grip = control.mech as TwistGrip;
    const hand = this.hands.right;
    if (this.uses.right === TWIST && hand.held !== TWIST) this.twistAtGrab = grip.angle;
    const roll = this.uses.right === TWIST ? angle - this.twistAtGrab : 0;
    this.aiTwist = angle;
    this.onControl('right', TWIST, null, twistAcross(roll, this.across));
    if (this.uses.right !== TWIST) hand.trigger = 0;
  }

  /** The left hand on the elevation handwheel's handle, winding it until the gun is at `elevation`. */
  private holdElevation(elevation: number): void {
    const control = findControl(ELEVATION);
    if (control == null) return;
    const wheel = control.mech as Wheel;
    const hand = this.hands.left;
    if (this.uses.left !== ELEVATION) {
      this.onControl('left', ELEVATION, null);
      return;
    }
    // Just took hold, on the handle: the wheel turns with the hand's angle from here.
    if (hand.held !== ELEVATION) this.knobAngle = wheel.angle;
    const wanted = Math.min(ELEVATION_WHEEL.max, Math.max(ELEVATION_WHEEL.min, wheelForElevation(elevation)));
    const step = WHEEL_SPEED * this.dt;
    this.knobAngle += Math.max(-step, Math.min(step, wanted - this.knobAngle));
    this.onControl('left', ELEVATION, wheelGrip(ELEVATION_WHEEL, this.knobAngle, this.p));
  }

  // ------------------------------------------------------------ Hands

  private rest(side: Side): void {
    const hand = this.hands[side];
    hand.mode = 'rest';
    hand.control = null;
    hand.squeeze = false;
    hand.trigger = 0;
    if (side === 'right') this.pathCount = 0;
    restingHandInSeat(SEATS[this.botSeat], side, hand.goal);
  }

  /**
   * Put `side` on the kit control `name`: to its handle where it is now,
   * squeezing once there; once it holds it, to `point` (the control's own
   * space; null: stay on the handle) with the hand rolled `across` (the
   * control's space, for a twist grip).
   */
  private onControl(side: Side, name: string, point: Vec3 | null, across: Vec3 | null = null): void {
    const hand = this.hands[side];
    const control = findControl(name);
    if (control == null) {
      this.rest(side);
      return;
    }
    if (hand.mode === 'loading' && side === 'right') this.pathCount = 0;
    hand.mode = 'control';
    hand.control = name;
    const holding = this.uses[side] === name;
    const local = holding && point ? point : control.mech.handle(side === 'left' ? 0 : 1, this.p);
    control.frame.updateWorldMatrix(true, false);
    this.v.set(local[0], local[1], local[2]).applyMatrix4(control.frame.matrixWorld);
    hullToSeat(SEATS[this.botSeat], seating.turretYaw, this.v.toArray(this.q), hand.goal);
    if (across) {
      this.v.set(across[0], across[1], across[2]).transformDirection(control.frame.matrixWorld);
      hand.scripted.across[0] = this.v.x;
      hand.scripted.across[1] = this.v.y;
      hand.scripted.across[2] = this.v.z;
    }
    if (holding) {
      hand.squeeze = true;
      hand.squeezing = 0;
      return;
    }
    // Not holding it (yet, or any more): another control is let go of first; squeeze once on the handle.
    const there = Math.hypot(hand.at[0] - hand.goal[0], hand.at[1] - hand.goal[1], hand.at[2] - hand.goal[2]) < ON_HANDLE;
    if (this.uses[side] !== null || !there || hand.squeezing > GRAB_TIMEOUT) {
      hand.squeeze = false;
      hand.squeezing = 0;
      return;
    }
    hand.squeeze = true;
    // The AI crewmate's hand takes hold as it closes on the handle (the kit takes the practice crewmate's).
    if (!settings.bot) this.aiUse[side] = name;
  }

  /** Move a hand towards its goal, and hand the kit what it does this frame. */
  private moveHand(side: Side, dt: number): void {
    const hand = this.hands[side];
    if (hand.mode !== 'loading' || this.pathTime < 0) stepTowards(hand.at, hand.goal, HAND_SPEED * dt);
    if (!settings.bot) {
      // The AI crewmate lets go of a control as soon as its hand stops squeezing it, as the kit lets go of a hand's.
      const use = this.aiUse[side];
      if (use !== null && use !== SHELL_USE && use !== LEVER_USE && !(hand.mode === 'control' && hand.squeeze && hand.control === use))
        this.aiUse[side] = null;
    }
    if (hand.squeeze && this.uses[side] === null) hand.squeezing += dt;
    if (hand.mode !== 'control') hand.trigger = 0;
    hand.held = this.uses[side];
    if (hand.held !== null) this.everHeld.add(hand.held);
    const s = hand.scripted;
    seatToHull(SEATS[this.botSeat], seating.turretYaw, hand.at, s.fist);
    s.squeeze = hand.mode === 'control' && hand.squeeze;
    s.trigger = hand.trigger;
    if (settings.bot) netLink.scriptedSqueeze[side] = this.uses[side] !== null || hand.squeeze;
  }

  /** Send the bot's hands as tracked hands and give them to the kit, or stop (the practice crewmate's page). */
  private setHands(on: boolean): void {
    if (!settings.bot) return;
    for (const side of SIDES) {
      const hand = this.hands[side];
      netLink.handOverride[side] = on
        ? () => {
            const s = hand.scripted.fist;
            hand.pose.px = s[0];
            hand.pose.py = s[1];
            hand.pose.pz = s[2];
            return hand.pose;
          }
        : null;
      netLink.scriptedSqueeze[side] = false;
      scriptedHands[side] = on ? hand.scripted : null;
      if (!on) hand.scripted.squeeze = false;
    }
    netLink.extraFlags.bot = on ? FLAG_LEFT_TRACKED | FLAG_RIGHT_TRACKED : 0;
  }

  // ------------------------------------------------------------ The AI crewmate (docs/ai-crewmate.md)

  /** Off work: out of the seat, its hands off everything. */
  private offWork(): void {
    this.started = false;
    this.seat = null;
    this.setHands(false);
    this.aiLetGo();
  }

  /** The AI crewmate's hands off everything, and off the loading. */
  private aiLetGo(): void {
    if (this.aiLoading) {
      for (const side of SIDES) scriptLoadingHand(side, null);
      this.aiLoading = false;
    }
    this.aiUse.left = null;
    this.aiUse.right = null;
    aiGunner.twist = null;
    aiGunner.wheel = null;
  }

  /**
   * The AI crewmate took a seat: in the gunner's, its hands are the
   * loading's (this player's are the driver's, so the loading doesn't want
   * them). In the driver's, DriveSystem has started its controls where the
   * tank's were.
   */
  private aiSeated(): void {
    this.aiLetGo();
    if (this.seat === 'gunner') {
      for (const side of SIDES) scriptLoadingHand(side, this.loadingHands[side], this.aiUse);
      this.aiLoading = true;
    }
  }

  /** The driver's switches and levers it reads: its page's own, or the AI crewmate's controls. */
  private switches(): { battery: boolean; ignition: boolean; choke: number; throttle: number; parkingBrake: boolean } {
    return settings.bot ? drive : (aiDriverControls() ?? drive);
  }

  /**
   * What the AI crewmate's hands do to the controls they hold this frame,
   * as the kit and the station would make of a hand there: the tillers'
   * and the switches' into the controls the tank runs on, the power grip's
   * twist and the elevation handwheel into the turret.
   */
  private aiControls(dt: number): void {
    const u = this.aiUse;
    if (this.botSeat === 'gunner') {
      aiGunner.twist = u.right === TWIST ? this.aiTwist : null;
      aiGunner.wheel = u.left === ELEVATION ? this.knobAngle : null;
      return;
    }
    aiGunner.twist = null;
    aiGunner.wheel = null;
    const c = aiDriverControls();
    if (c == null) return;
    // The automatic box, as the practice crewmate drives (its hands stay on the tillers).
    c.mode = 'auto';
    c.start = engineStart();
    c.accel = 0;
    c.clutch = 0;
    c.siren = false;
    c.left = u.left === TILLER.left ? this.tillers[0] : 0;
    c.right = u.right === TILLER.right ? this.tillers[1] : 0;
    c.starter = u.left === ENGINE_NAMES.starter;
    if (u.left === ENGINE_NAMES.battery) c.battery = true;
    if (u.left === ENGINE_NAMES.ignition) c.ignition = true;
    const t = this.task;
    const step = AI_KNOB_SPEED * dt;
    if (t?.kind === 'choke' && u.left === ENGINE_NAMES.choke) c.choke += Math.max(-step, Math.min(step, t.to - c.choke));
    if (t?.kind === 'throttle' && u.left === HAND_THROTTLE_NAME) c.throttle += Math.max(-step, Math.min(step, t.to - c.throttle));
    // The release held (its trigger) and the lever pushed down, the hand there: off.
    const left = this.hands.left;
    const pushed =
      u.left === PARKING_BRAKE_NAME &&
      left.trigger > 0 &&
      Math.hypot(left.at[0] - left.goal[0], left.at[1] - left.goal[1], left.at[2] - left.goal[2]) < AI_THERE;
    this.brakePushed = pushed ? this.brakePushed + dt : 0;
    if (this.brakePushed > AI_BRAKE_HOLD) c.parkingBrake = false;
  }

  /** The AI crewmate as NetSystem draws a crewmate: its head and hands as they are now, what they hold. */
  private aiPose(out: AvatarPose, squeeze: { left: boolean; right: boolean }): boolean {
    if (!this.started) return false;
    const h = out.head;
    h.px = this.eyes[0];
    h.py = this.eyes[1];
    h.pz = this.eyes[2];
    h.qx = this.quat.x;
    h.qy = this.quat.y;
    h.qz = this.quat.z;
    h.qw = this.quat.w;
    for (const side of SIDES) {
      const fist = this.hands[side].scripted.fist;
      const p = side === 'left' ? out.left : out.right;
      p.px = fist[0];
      p.py = fist[1];
      p.pz = fist[2];
      squeeze[side] = this.aiUse[side] !== null || this.hands[side].squeeze;
    }
    out.flags = FLAG_LEFT_TRACKED | FLAG_RIGHT_TRACKED;
    out.holds = holdKindOf(this.aiUse.left) | (holdKindOf(this.aiUse.right) << 4);
    out.feet = SEATS[this.botSeat].floorY;
    return true;
  }
}
