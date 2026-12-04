import { createSystem, Euler, Matrix4, Quaternion, Vector3, VisibilityState } from '@iwsdk/core';
import type { PoseSample } from '../net/pose-codec.js';
import { settings } from '../settings.js';
import { AMMO, type AmmoKind } from '../sim/ammo.js';
import { AI_TANK_TARGETS, AI_TARGET_FIRST, AI_TARGETS, aimAt, COURSE_TARGET_FIRST, ENEMY_TARGET_FIRST, syncCourseFaces, TARGET_NAMES, targetFaces } from '../sim/ballistics.js';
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
import { CHOKE_KNOB, DRIVER_TILLER, ENGINE_NAMES, HAND_THROTTLE, PARKING_BRAKE, throttleAngle, tillerAngle, TILLER_NAMES } from '../sim/driver-station.js';
import type { TwistGrip, Wheel } from '../sim/mechanism.js';
import { sightLimit } from '../sim/range.js';
import {
  ELEVATION_WHEEL,
  muzzlePoint,
  POWER_GRIP,
  powerTraverseRate,
  wheelForElevation,
  wrapAngle,
} from '../sim/turret.js';
import { drive, engineRpm, engineStart, shownDriverState, tankState } from './drive-system.js';
import { lastShot, liveFace } from './firing-system.js';
import { crewLog } from '../sim/crew-board.js';
import { drawSignBackground, FloatingSign } from './floating-sign.js';
import { firingLampLit } from './firing-lamp-system.js';
import { handUse } from './grip-system.js';
import { loadedRound, loadingShown, scriptLoadingHand } from './loading-system.js';
import { raceLineNow, shownRun } from './range-run-system.js';
import { aiFightShown } from './units-system.js';
import { enemyAlong, enemyRevealed, enemyShared } from './enemy-system.js';
import { shownAmbush } from './missions-system.js';
import { findControl, type ScriptedHand, scriptedHands } from './mechanism-system.js';
import { FLAG_LEFT_TRACKED, FLAG_RIGHT_TRACKED, netLink } from './net-system.js';
import { ride } from './ride-system.js';
import { seating } from './seating.js';
import { turretState } from './turret-system.js';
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
    at: [0, 0, 0], goal: [0, 0, 0], mode: 'rest', squeeze: false, trigger: 0, control: null, squeezing: 0, held: null,
    scripted: { fist: [0, 0, 0], across: [1, 0, 0], squeeze: false, trigger: 0 },
    pose: { px: 0, py: 0, pz: 0, qx: 0, qy: 0, qz: 0, qw: 1 },
  };
}

/** The calls this page has made (sent or, alone, only made), and the last: for the training path's Calls lesson (F4.5c). */
export const callsMade = { count: 0, last: '' as CrewCall | '' };

/** Send a call to the crewmate (the game menu's Calls; the practice crewmate's reports). */
export function sendCrewCall(call: CrewCall): void {
  callsMade.count++;
  callsMade.last = call;
  // Alone (the Calls lesson, F4.5c) it goes nowhere, but the menu still says what was called.
  if (active) active.lastSent = call;
  if (!netLink.connected) return;
  const event = { t: 'crew-call', call };
  netLink.sendEvent(event);
  console.info(`[Bot] call: ${CALL_WORDS[call]}`);
}

/** One line for the menu's Calls: what the practice crewmate says it is doing, or the last call. */
export function crewCallStatus(): string {
  const a = active;
  if (a == null) return '';
  if (a.crewBotLine) return `Practice crewmate: ${a.crewBotLine}`;
  return a.lastSent ? `You called: ${CALL_WORDS[a.lastSent]}` : 'Calls show on your crewmate\'s sign';
}

let active: CrewBotSystem | null = null;

/** The practice crewmate driving (F2.13): drive along `path` to the spot touched on the map, named `label`. False unless this page is the crewmate in the driver's seat. */
export function botGoTo(path: readonly (readonly [number, number])[], label: string): boolean {
  return active?.goTo(path, label) ?? false;
}

/** Whether this page is the practice crewmate in the driver's seat (F2.13: it drives to a spot touched on the map). */
export function botDriving(): boolean {
  return settings.bot && seating.mine === 'driver';
}

/** Whether this page is the practice crewmate, in the gunner's seat with the crew joined (F2.13: it gives the driver headings). */
export function botCommanding(): boolean {
  return settings.bot && netLink.connected && seating.mine === 'gunner';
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
  private m = new Matrix4();
  private p: Vec3 = [0, 0, 0];
  private q: Vec3 = [0, 0, 0];
  private across: Vec3 = [1, 0, 0];
  private time = 0;
  private dt = 0;

  // The driver.
  private driver = new BotDriver();
  /** The race (F5.3b) it last started driving, by the run's id. */
  private raceId = 0;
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
      get sign() { return self.sign.visible ? self.signText : ''; },
      get crewmate() { return self.crewBotLine; },
      get lastHeard() { return self.lastCall; },
    };
    if (!settings.bot) {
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
    netLink.feetOverride = () => SEATS[seating.mine].floorY;
    for (const side of SIDES) {
      const hand = this.hands[side];
      scriptLoadingHand(side, () => {
        if (hand.mode !== 'loading' || this.seat !== 'gunner') return null;
        seatToHull(SEATS.gunner, seating.turretYaw, hand.at, this.q);
        return { x: this.q[0], y: this.q[1], z: this.q[2], squeeze: hand.squeeze };
      });
    }
    this.cleanupFuncs.push(() => {
      netLink.headOverride = null;
      netLink.feetOverride = null;
      this.setHands(false);
      for (const side of SIDES) scriptLoadingHand(side, null);
    });
    (window as { __bot?: unknown }).__bot = {
      get head() { return [...self.head]; },
      get seat() { return seating.mine; },
      hand: (side: Side) => seatToHull(SEATS[seating.mine], seating.turretYaw, self.hands[side].at, [0, 0, 0]),
      /** What each hand holds (handUse) and what it is doing. */
      holding: () => ({ left: handUse.left, right: handUse.right, modes: [self.hands.left.mode, self.hands.right.mode] }),
      get status() { return self.status; },
      get driving() { return { mode: self.driver.mode, motion: self.driver.motion, steady: self.driver.steady, leg: self.driver.leg, arrivals: self.driver.arrivals, there: self.driver.there, goto: self.driver.gotoLabel, wish: { ...self.wish } }; },
      get gunning() {
        return { phase: self.phase, target: self.target, aim: { ...self.aim }, loads: self.loads, shots: self.shots, hits: self.hits, hit: [...self.hit], fireAtWill: self.fireAtWill };
      },
      /** As if the crewmate had called it (tests). */
      call: (call: CrewCall) => self.obey(call),
    };
  }

  update(iwsdkDelta: number, time: number): void {
    const delta = frameDelta(iwsdkDelta, time);
    const dt = Math.min(delta, 0.1);
    this.dt = dt;
    this.time += dt;
    this.drawSign(delta);
    if (!settings.bot) {
      return;
    }
    this.boardsSeen = syncCourseFaces(this.faces, this.boardsSeen);
    if (!netLink.connected) {
      if (this.started) {
        this.started = false;
        this.setHands(false);
      }
      return;
    }
    const seat = SEATS[seating.mine];
    const leaning = this.started && this.seat === 'gunner' && seating.mine === 'gunner' && this.phase === 'lay' && !ride.active && !seating.away;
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
    if (this.seat !== seating.mine) {
      // A new seat: start its job afresh, hands off whatever they held.
      const was = this.seat === null ? null : SEATS[this.seat];
      if (was) console.info(`[Bot] now the ${seat.label.toLowerCase()}`);
      this.seat = seating.mine;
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
    }
    // Moved seats: slide across rather than jump; lean in and back more gently.
    const far = Math.hypot(this.headGoal[0] - this.head[0], this.headGoal[1] - this.head[1], this.headGoal[2] - this.head[2]) > 0.3;
    stepTowards(this.head, this.headGoal, (far ? MOVE_SPEED : LEAN_SPEED) * dt);

    if (ride.active || seating.away) {
      this.rest('left');
      this.rest('right');
    } else if (seating.mine === 'driver') {
      this.drive(dt);
    } else {
      this.gun(dt);
    }
    for (const side of SIDES) this.moveHand(side, dt);
    this.say();

    idleLook((this.time - this.startedAt), this.look);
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

  goTo(path: readonly (readonly [number, number])[], label: string): boolean {
    if (!settings.bot || seating.mine !== 'driver' || path.length === 0) return false;
    const t = shownDriverState() ?? tankState();
    this.driver.goTo(path, label, t);
    console.info(`[Bot] driving to ${label} by ${path.length} legs`);
    return true;
  }

  /** The practice crewmate does what a call says, if it is for its seat. */
  private obey(call: CrewCall): void {
    if (CALL_FROM[call] === seating.mine) return;
    if (seating.mine === 'driver') {
      const s = shownDriverState();
      this.driver.call(call, s ? s.heading : 0);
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
    const line = seating.mine === 'driver' ? this.driverLine() : this.gunnerLine();
    if (line === this.status) return;
    this.status = line;
    const event = { t: 'bot-status', line };
    netLink.sendEvent(event);
  }

  private driverLine(): string {
    const t = this.task;
    if (t === null) return drive.parkingBrake ? 'letting off the parking brake' : this.driver.describe();
    if (t.kind === 'cool') return 'waiting for the engine to cool before starting it';
    if (t.kind === 'throttle') return 'setting the hand throttle';
    if (t.kind === 'choke') return t.to === 1 ? 'pulling the choke out' : t.to === 0.5 ? 'easing the choke half in' : 'pushing the choke in';
    return t.id === 'starter' ? 'starting the engine' : `switching the ${t.id} on`;
  }

  private gunnerLine(): string {
    const name = this.target >= ENEMY_TARGET_FIRST ? TARGET_NAMES[this.target]
      : this.target >= 0 ? `the ${Math.round(this.facesRange(this.target))} m target` : 'no target in sight';
    const fire = this.fireAtWill ? '' : ', holding fire';
    switch (this.phase) {
      case 'load': return `loading${this.round === 'ap' ? '' : ` ${AMMO[this.round].short}`}${fire}`;
      case 'lay': return `laying on ${name}${fire}`;
      default: return `fired at ${name}`;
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
    this.task = startTask(
      { running: s.running, starterHot: s.starterRest > 0, coolant: s.coolant },
      { battery: drive.battery, ignition: drive.ignition, choke: drive.choke, throttle: drive.throttle, start: engineStart() },
      this.time - this.caughtAt,
    );
    const left = this.hands.left;
    left.trigger = 0;
    if (this.task) {
      const t = this.task;
      if (t.kind === 'cool') this.onControl('left', TILLER.left, leverGrip(DRIVER_TILLER, tillerAngle(0), this.p));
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
    if (drive.parkingBrake) {
      // The parking brake on (F1.18): the left hand takes its lever, holds the release (the trigger) and pushes it down.
      this.onControl('left', 'parking-brake', leverGrip(PARKING_BRAKE, PARKING_BRAKE.max, this.p));
      left.trigger = handUse.left === 'parking-brake' ? 1 : 0;
      this.onControl('right', TILLER.right, leverGrip(DRIVER_TILLER, tillerAngle(0), this.p));
      return;
    }
    this.raceOrders();
    // It drives with the automatic box (DriveSystem gives the crewmate's page no other), so its hands stay on the tillers.
    // The firing lamp lit (F2.5): it holds the tank steady for the shot.
    // Running hot (F3.7): it halts and idles until the engine has cooled.
    const wish = this.driver.update(dt, tank, this.wish, firingLampLit(), s.coolant);
    this.onControl('left', TILLER.left, leverGrip(DRIVER_TILLER, tillerAngle(wish.left), this.p));
    this.onControl('right', TILLER.right, leverGrip(DRIVER_TILLER, tillerAngle(wish.right), this.p));
  }

  /**
   * The biathlon race (F5.3b) as the driver's orders: a new race starts it
   * round the race's route from the start line; it waits in this lap's box
   * while the line is open and goes round the penalty loop for each loop
   * owed. When the race ends it halts.
   */
  private raceOrders(): void {
    const s = shownRun();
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
        sendCrewCall('on-the-way');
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
        sendCrewCall('target');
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
    const laid = Math.abs(yawError) < LAY.yawDone && Math.abs(turret.rate) < LAY.still
      && Math.abs(turret.elevation - this.aim.elevation) < LAY.elevationDone;
    const halted = Math.abs(tank.speed) < FIRE_SPEED && Math.abs(tank.yawRate) < 0.01;
    this.laidFor = laid && halted ? this.laidFor + dt : 0;
    this.movingFor = laid && !halted ? this.movingFor + dt : 0;
    const fire = this.fireAtWill && !this.missionHold();
    if (this.movingFor > HALT_ASK_AFTER && fire && this.time - this.haltAskedAt > HALT_ASK_EVERY) {
      this.haltAskedAt = this.time;
      sendCrewCall('halt');
    }
    if (this.laidFor > LAID_FOR && fire && handUse.right === TWIST) {
      this.shotBefore = lastShot();
      this.triggerFor = TRIGGER_FOR;
      right.trigger = 1;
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
      this.foeSkip[i] = !enemy.on || j < 0 || j >= enemy.alive.length || !enemy.present[j] || !enemy.alive[j]
        || (!tank && !enemyRevealed(j))
        || (isColumn(j) && !onRoad(enemyAlong(j)));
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
    if (handUse.right === TWIST && hand.held !== TWIST) this.twistAtGrab = grip.angle;
    const roll = handUse.right === TWIST ? angle - this.twistAtGrab : 0;
    this.onControl('right', TWIST, null, twistAcross(roll, this.across));
    if (handUse.right !== TWIST) hand.trigger = 0;
  }

  /** The left hand on the elevation handwheel's handle, winding it until the gun is at `elevation`. */
  private holdElevation(elevation: number): void {
    const control = findControl(ELEVATION);
    if (control == null) return;
    const wheel = control.mech as Wheel;
    const hand = this.hands.left;
    if (handUse.left !== ELEVATION) {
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
    restingHandInSeat(SEATS[seating.mine], side, hand.goal);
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
    const holding = handUse[side] === name;
    const local = holding && point ? point : control.mech.handle(side === 'left' ? 0 : 1, this.p);
    control.frame.updateWorldMatrix(true, false);
    this.v.set(local[0], local[1], local[2]).applyMatrix4(control.frame.matrixWorld);
    hullToSeat(SEATS[seating.mine], seating.turretYaw, this.v.toArray(this.q), hand.goal);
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
    if (handUse[side] !== null || !there || hand.squeezing > GRAB_TIMEOUT) {
      hand.squeeze = false;
      hand.squeezing = 0;
      return;
    }
    hand.squeeze = true;
  }

  /** Move a hand towards its goal, and hand the kit what it does this frame. */
  private moveHand(side: Side, dt: number): void {
    const hand = this.hands[side];
    if (hand.mode !== 'loading' || this.pathTime < 0) stepTowards(hand.at, hand.goal, HAND_SPEED * dt);
    if (hand.squeeze && handUse[side] === null) hand.squeezing += dt;
    if (hand.mode !== 'control') hand.trigger = 0;
    hand.held = handUse[side];
    const s = hand.scripted;
    seatToHull(SEATS[seating.mine], seating.turretYaw, hand.at, s.fist);
    s.squeeze = hand.mode === 'control' && hand.squeeze;
    s.trigger = hand.trigger;
    netLink.scriptedSqueeze[side] = handUse[side] !== null || hand.squeeze;
  }

  /** Send the bot's hands as tracked hands and give them to the kit, or stop. */
  private setHands(on: boolean): void {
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
}
