import {
  createSystem,
  type CylinderGeometry,
  Euler,
  InputComponent,
  Matrix4,
  type Mesh,
  type Object3D,
  Quaternion,
  type ShaderMaterial,
  Vector3,
  VisibilityState,
} from '@iwsdk/core';
import { crewPresence } from '../net/crew-presence.js';
import { PacketType, seqNewer } from '../net/pose-codec.js';
import { TankBuffer } from '../net/tank-buffer.js';
import {
  decodeDriverControls,
  decodeTankState,
  DRIVER_CONTROLS_BYTES,
  encodeDriverControls,
  encodeTankState,
  TANK_STATE_BYTES,
  type TankHeader,
} from '../net/tank-codec.js';
import { onSettingChange } from '../live-settings.js';
import { settings } from '../settings.js';
import { type Bumps, crewBumps, groundFeel, parseBumps, vignetteLevel } from '../sim/comfort.js';
import { pedalHandUse } from '../sim/driver-station.js';
import {
  chokeLevel,
  ENGINE_START_NAMES,
  type EngineStart,
  HOT_COOLANT,
  LESSON_HOT_COOLANT,
  KNOCK_COOLANT,
  RESTART_COOLANT,
  startable,
  startEngine as startSim,
  type StallCause,
  stopEngine,
} from '../sim/engine.js';
import { GEARBOX_NAMES, type GearboxMode, grindHint, nextGear, realControls } from '../sim/gearbox.js';
import { StickFlick, stickY } from '../sim/stick.js';
import { DROWN_SECONDS, REFIT_SECONDS, THROW_WARN } from '../sim/going.js';
import { fallDark, FALL_SECONDS } from '../sim/course.js';
import {
  angleDelta,
  COOLANT_IDLE,
  copyEngine,
  copyTankDrive,
  createControls,
  createTankDrive,
  type DriverControls,
  type Gear,
  GEARS,
  IDLE_RPM,
  keyControls,
  NEUTRAL,
  REVERSE,
  kmh,
  settle,
  stepDrive,
  type TankDrive,
  twinStickControls,
} from '../sim/tank-drive.js';
import { wrapTile } from '../sim/terrain.js';
import { activeMap } from '../sim/maps/active-map.js';
import { createVignette } from './comfort-vignette.js';
import { crewLog } from '../sim/crew-board.js';
import { quietEngineSigns } from '../sim/damage.js';
import { signCue } from '../sim/commander-voice.js';
import type { SignKind } from './floating-sign.js';
import { drawSignBackground, FloatingSign } from './floating-sign.js';
import { gameMenu } from './game-menu-system.js';
import { startScreen } from './start-screen-system.js';
import { handUse } from './grip-system.js';
import { bufferDelayMs, netLink } from './net-system.js';
import { ride } from './ride-system.js';
import { crewIn, seating } from './seating.js';
import { damageState } from './damage-system.js';
import { ctfShown } from './units-system.js';
import { frameDelta } from '../sim/frame-clock.js';
import { gatherSolids, solidCount } from '../sim/tank-contact.js';

/** Sign titles that are bad news, red on the crew board (F6.5). */
const BAD_SIGNS = /thrown|straining|Bogged|stalled|knocked out|overheating|drowned/;

/**
 * The driver's controls as this page's driver's station reads them, and the
 * drive's options, for the menu and the tests. DriverStationSystem (F1.5)
 * writes the controls from its levers while this player sits in the
 * driver's seat; this system drives by them.
 */
export const drive = {
  /** The gear the gear lever is in. The right stick, A and B, keys and the tests move the lever with `setGear` and `shiftBy`. */
  gear: NEUTRAL as Gear,
  /** Where the gear lever is asked to go (the stick, keys, tests): the station puts it there unless a hand holds it. */
  gearAsked: null as Gear | null,
  /** The clutch pedal and the accelerator, 0 to 1, as someone other than this page's controllers works them (the tests). */
  clutch: 0,
  accel: 0,
  /** The hand throttle, 0 (idle) to 1. */
  throttle: 0,
  /** The tillers' demands, -1 to 1; while a hand holds either (`tillersHeld`) they drive and the sticks don't. */
  left: 0,
  right: 0,
  tillersHeld: false,
  /**
   * The instrument box (F1.17): the battery and ignition switches and the
   * choke knob where they are set (the station's switches and knob, keys
   * B, I and C; the choke 0 in to 1 out), and the starter and siren
   * buttons held in on the station.
   */
  battery: false,
  ignition: false,
  choke: 0,
  starter: false,
  siren: false,
  /**
   * The parking brake (F1.18): its lever pulled up into the ratchet, or key P.
   * On at the start, as a parked tank is found (John, 4 December 2026), unless `brake=0`.
   */
  parkingBrake: settings.brake,
};

const SEND_HZ = 45;
/** Longest step the simulation takes in one go, s; a slow frame takes several. */
const MAX_STEP = 1 / 60;
/**
 * A guest driver's controls older than this are treated as let go, ms, or
 * than CONTROLS_STALE_GAPS of the gaps between their packets if their page
 * draws slower than that (a packet goes once a frame): else a held starter
 * or tiller would let go between two packets and catch again on the next.
 * At most CONTROLS_STALE_MAX_MS, so a guest who has gone still lets go.
 */
const CONTROLS_STALE_MS = 500;
const CONTROLS_STALE_GAPS = 3;
const CONTROLS_STALE_MAX_MS = 2000;
/** How long a sign stays up, s. */
const SIGN_SECONDS = 6;

let active: DriveSystem | null = null;

function copyControls(from: DriverControls, to: DriverControls): void {
  to.left = from.left;
  to.right = from.right;
  to.accel = from.accel;
  to.gear = from.gear;
  to.throttle = from.throttle;
  to.clutch = from.clutch;
  to.mode = from.mode;
  to.battery = from.battery;
  to.ignition = from.ignition;
  to.starter = from.starter;
  to.choke = from.choke;
  to.siren = from.siren;
  to.start = from.start;
  to.parkingBrake = from.parkingBrake;
}

/**
 * The tank at rest at the active map's start (F5.13): the training area's
 * is the origin facing north, as it always was; another map's is its own,
 * settled on the ground there.
 */
function startOfMap(): TankDrive {
  const { x, z, heading } = activeMap().start;
  const tank = createTankDrive(x, z, heading);
  if (x !== 0 || z !== 0 || heading !== 0) settle(tank);
  return tank;
}

/** What Back to start, a Practice shortcut or a run does with the engine: stop it (cold), leave it as it is, or start it warm. */
type EngineReset = 'off' | 'keep' | 'warm';

/** Practice → Drive: into the driver's seat, with a sign saying how to drive. */
export function startDriving(): void {
  seating.ask('driver');
  active?.sayHowToDrive();
}

/**
 * Practice → Back to start: the tank parked where it began (the host does
 * it; a guest asks), its engine stopped and cold (F1.17) unless the
 * driver's Engine start is Running; a range run keeps it as it was
 * (`engine` 'keep'), and Ready to fire starts it warm ('warm').
 */
export function resetTank(engine: EngineReset = 'off'): void {
  active?.reset(engine);
}

/**
 * Host only: the tank as it is found, at the active map's start (leaving a
 * game for HQ, docs/tank-park.md): at rest, in neutral, its engine stopped
 * and cold whatever the Engine start setting, mended. TankPark calls it.
 */
export function parkDriveAtStart(): void {
  if (netLink.isHost) active?.parkAtStart();
}

/**
 * Host only: MOUNT UP after a park (docs/tank-park.md). A driver whose
 * Engine start is Running finds the engine running, as they would on
 * loading the game; any other finds it as it was parked.
 */
export function engineAsSetUp(): void {
  if (netLink.isHost) active?.engineAsSetUp();
}

/**
 * Start the engine, warm, for a Practice shortcut that needs it running
 * (Lay the gun, Ready to fire: the power traverse runs off it). The host
 * does it; a guest asks.
 */
export function startEngine(): void {
  if (!netLink.isHost) {
    netLink.sendEvent({ t: 'engine-start' });
    return;
  }
  active?.warmStart();
}

/**
 * The race's finish (docs/biathlon-results.md): 'hold' brakes the tank to
 * a stop whoever drives, as the parking brake would, the tillers and
 * accelerator let go and the gearbox in neutral; 'release' lets go once the
 * driver's own controls have the parking brake on (TankPark has reset them)
 * or after RELEASE_SECONDS; 'off' lets go at once.
 */
export type TankHold = 'hold' | 'release' | 'off';
/** Released, the hold lasts at most this long waiting for the driver's parking brake, s (their reset comes over the network). */
const RELEASE_SECONDS = 3;

/** Host only: hold the tank still (see TankHold). */
export function holdTank(hold: TankHold): void {
  if (netLink.isHost) active?.hold(hold);
}

/** Whether the host holds the tank still now (TankHold), as this page knows it: false on a guest. */
export function tankHeld(): boolean {
  return active?.held !== undefined && active.held !== 'off';
}

/** Host only: the engine stopped and run down, cold, where the tank stands (the race's finish, docs/biathlon-results.md). */
export function stopEngineCold(): void {
  if (netLink.isHost) active?.stopEngineHere();
}

/**
 * Combat → Engine heat (F3.7): the coolant set hot (overheating, knocking)
 * or back to a warm idle's; or (the Mud and heat lesson) eased up into the
 * gauge's red over a few seconds, just past the TEMP lamp.
 */
export type EngineHeat = 'hot' | 'normal' | 'rise';
/** Where Engine heat → Hot puts the coolant, °C: past knocking, short of stalling. */
export const PRACTICE_HOT_COOLANT = 114;
/**
 * How long the lesson's rise takes, s: from where the coolant is to
 * LESSON_HOT_COOLANT, just past the TEMP lamp (HOT_COOLANT, 100) and short
 * of losing pull (108) or knocking (112), so the player watches the needle
 * climb into the red and the lamp light (John, 23 December 2026: it all
 * happened at once and stalled easily, set straight to 114 °C).
 */
export const HEAT_RISE_SECONDS = 8;
const HEAT_KINDS: readonly string[] = ['hot', 'normal', 'rise'];
/** Below this the driver's heat signs are said again when it next runs hot, °C. */
const HEAT_SIGN_REARM = 95;

/**
 * Combat → Engine heat (F3.7): the engine started if it isn't and its
 * coolant set hot or to a warm idle's; a solo player goes to the driver's
 * seat to see the gauges. The host does it; a guest asks.
 */
/**
 * Host only: the tank's battle damage as the drive feels it (F3.4,
 * DamageSystem sets it every frame, so a reset or a Meet keeps it): the
 * engine's damage (0 to 2) and whether the tracks are held.
 */
export function setDriveDamage(engine: number, immobile: boolean): void {
  active?.setDamage(engine, immobile);
}

export function setEngineHeat(heat: EngineHeat): void {
  // Only when not already the driver: asking for the seat again re-seats the player, turning the view to where their
  // head faces (John, 23 December 2026: the heat lesson shifted his view as he looked down at the gauges).
  if (!netLink.connected && seating.mine !== 'driver') seating.ask('driver');
  if (!netLink.isHost) {
    const event = { t: 'engine-heat', heat };
    netLink.sendEvent(event);
    return;
  }
  active?.setHeat(heat);
}

/** The engine's heat for the menu's line: the coolant and what it means. */
export function heatStatus(): string {
  const s = active?.shownState();
  if (!s) return 'Engine heat';
  const c = Math.round(s.coolant);
  if (!s.running) return `Coolant ${c} °C, engine off${s.coolant > RESTART_COOLANT ? ': too hot to start, let it cool' : ''}`;
  if (s.coolant >= KNOCK_COOLANT) return `Coolant ${c} °C: overheating, knocking. Idle it to cool`;
  if (s.coolant >= HOT_COOLANT) return `Coolant ${c} °C: hot. Change up or ease off`;
  return `Coolant ${c} °C: normal`;
}

/** Where a guest asks the host to park the tank (Practice shortcuts, F1.7). */
interface PlaceEvent {
  t: 'drive-place';
  x: number;
  z: number;
  heading: number;
}

/**
 * Park the tank at rest at (x, z) in world space facing `heading` (rad):
 * Practice shortcuts that put the crew somewhere on the range (F1.7). The
 * host does it; a guest asks the host, as Back to start does.
 */
/** Times the host has put the tank somewhere new (placeTank, resetTank): the AI crewmate driving drops what it was doing there (docs/ai-driver-jobs.md). */
let placements = 0;
export function tankPlacements(): number {
  return placements;
}

export function placeTank(x: number, z: number, heading: number): void {
  if (!Number.isFinite(x) || !Number.isFinite(z) || !Number.isFinite(heading)) return;
  if (!netLink.isHost) {
    const event: PlaceEvent = { t: 'drive-place', x, z, heading };
    netLink.sendEvent(event);
    return;
  }
  active?.park(x, z, heading);
}

/** Move the gear lever to a gear's notch (keys 0 to 5 and R, tests); a hand on it keeps it. */
export function setGear(gear: Gear): void {
  drive.gear = gear;
  drive.gearAsked = gear;
}

/** Move the gear lever one notch forwards (+1, a gear up) or back (-1, down towards neutral and reverse): the right stick, A and B, keys E and Q. */
export function shiftBy(step: number): void {
  setGear(nextGear(drive.gearAsked ?? drive.gear, step));
}

/**
 * How this page's driver works the gearbox (F1.16): the Gearbox setting,
 * except the automatic box for the practice crewmate's page (it drives
 * the tillers only) and for tracked hands (no triggers to squeeze).
 */
export function gearboxMode(): GearboxMode {
  return active?.mode ?? settings.gearbox;
}

/**
 * The driver's controls the tank is driven by as this page sees them: the
 * host's own or its guest driver's on the host, this page's own on a guest
 * driver, and the host's word on a guest that doesn't drive. The driver's
 * station draws the crewmate's levers from it.
 */
export function shownDriverControls(): DriverControls | null {
  return active?.shownControls ?? null;
}

/**
 * The AI crewmate driving on this page (docs/ai-crewmate.md): the controls
 * the tank runs on while the crewmate drives, as a crewmate's packets would
 * fill them, kept fresh for this frame. Null with no drive.
 */
export function aiDriverControls(): DriverControls | null {
  const a = active;
  if (a == null) return null;
  a.aiDrove();
  return a.remoteControls;
}

/** The tank as this page draws it (the host's simulation, or the guest's copy of it), for the driver's gauges. */
export function shownDriverState(): TankDrive | null {
  return active?.shown ?? null;
}

/** The engine's RPM as drawn on this page (the host's, or the guest's copy of it): the turret's power traverse runs off it (F1.8), so has nothing with the engine stopped (F1.17). */
export function engineRpm(): number {
  return active?.shown.rpm ?? IDLE_RPM;
}

/** How this page's driver starts the engine (F1.17): the Engine start setting, or a test's. */
export function engineStart(): EngineStart {
  return active?.start ?? settings.engine;
}

/** The bumps the tank rides on (F1.14): reduced if either player asked for it in their Comfort settings. */
export function tankBumps(): Bumps {
  return active?.bumps ?? settings.bumps;
}

/** The tank as drawn on this page (the host's simulation, or the guest's copy of it): where a shot leaves from (F1.10) and the gunsight's view (F1.9). */
export function tankState(): Readonly<TankDrive> {
  return active?.shown ?? createTankDrive();
}

/** One line on the tank for the menu: who drives, speed, gear, RPM. */
export function driveStatus(): string {
  const s = active?.shown;
  if (s == null) return '';
  const who =
    seating.mine === 'driver'
      ? 'You drive'
      : crewIn('driver')
        ? seating.ai
          ? 'The AI crewmate drives'
          : 'Your crewmate drives'
        : 'Nobody drives';
  const gear = s.grinding ? 'grinding' : s.gear === NEUTRAL ? 'neutral' : `${GEARS[s.gear].name.toLowerCase()} gear`;
  const engine = s.running ? `${Math.round(s.rpm / 10) * 10} rpm` : s.cranking ? 'cranking' : 'engine off';
  return `${who}: ${kmh(s)} km/h${s.speed < -0.05 ? ' backwards' : ''}, ${gear}, ${engine}`;
}

interface DriveDebug {
  /** The tank as drawn on this page (the host's simulation, or the guest's copy of it). */
  state(): TankDrive;
  /** The controls the tank is driven by on the host, or this page's own on a guest driver. */
  controls(): DriverControls;
  /** The controls as this page sees them (shownDriverControls). */
  shownControls(): DriverControls;
  /** Who drives, as this page sees it. */
  driver(): 'me' | 'crew' | 'nobody';
  /** Drive as if from the sticks (tests): tillers, accelerator, clutch, lever, gearbox mode, the engine's switches and start setting, or null to go back to the real ones. */
  set(controls: Partial<DriverControls> | null): void;
  /** Back to the start: the engine kept as it is unless `engine` says (the menu's Back to start stops it). */
  reset(engine?: EngineReset): void;
  /** Host only: start the engine warm (as the Practice shortcuts do) or stop it, cold (tests). */
  engine(action: 'start' | 'stop'): void;
  /** Host only: set the coolant, °C, the engine as it is (F3.7 tests). */
  coolant(degrees: number): void;
  /** Set the parking brake on this page, as its lever (or key P) would (F1.18). */
  parkingBrake(on: boolean): void;
  /** Host only: put the tank at rest at (x, z) facing `heading` (tests and Practice). */
  place(x: number, z: number, heading: number): void;
  /** Host only: set the going's state (F5.3d tests): the sink into mud, a thrown track and its refit's seconds left. */
  going(patch: { sink?: number; thrown?: 0 | 1 | 2; refit?: number }): void;
  /** Where a world-space point is drawn, in hull space. */
  drawnAt(x: number, y: number, z: number): number[];
  /** How many other tanks, trucks, guns and wrecks the tank met as solid on its last step (docs/tank-collisions.md). */
  solids(): number;
  /** The race's finish holding the tank still (holdTank): 'hold', 'release' or 'off'; always 'off' on a guest. */
  readonly held: TankHold;
  readonly vignetteAlpha: number;
  /** The bumps the tank rides on, and the crewmate's ask (null alone or before it is heard). */
  readonly bumps: Bumps;
  readonly crewBumps: Bumps | null;
  readonly sign: string;
  /** Tank packets sent and received. */
  readonly sent: number;
  readonly received: number;
  readonly lateFrames: number;
}

/**
 * The tank's drive (F1.4, docs/tank-drive.md). The tank stays at the
 * origin and the ground moves round it by the inverse of the tank's pose
 * (plan decision 4), so the cabin, the crew and everything aboard stay
 * still relative to each other however the tank moves.
 *
 * The host runs the simulation (src/sim/tank-drive.ts) whichever seat it
 * sits in, and sends the tank's state 45 times a second (PacketType 5).
 * Whoever sits in the driver's seat drives: the host from its own
 * controls, a guest by sending its controls 45 times a second (PacketType
 * 6). A guest draws the tank from the host's states a little in the past
 * (TankBuffer). With nobody in the driver's seat, or while the crew is on
 * hold (crewPresence.paused, with its sign), the tillers count as let go
 * and the tank rolls to a stop.
 *
 * The driver's station (DriverStationSystem, F1.5) reads its tillers,
 * gear lever and hand throttle into `drive`. While no hand holds a tiller
 * the thumbsticks drive (each stick's forward push its own track), or
 * W A S D on the flat page; the menu and keys 0, 1, 2 move the gear
 * lever too. A comfort vignette darkens the edge of view with the tank's
 * motion, as dark as this player's Vignette setting allows (F1.14). The
 * host follows the ground with reduced bumps if either player's Bumps
 * setting asks (each page tells the other with a reliable `comfort`
 * event). Spike S2's ride takes over while it runs.
 *
 * Everything the tank drives past — the range's roads, targets, markers and
 * obstacles (F1.7, src/sim/range.ts) — is part of the ground this moves, so
 * it all stays where it stands however far the tank goes.
 */
export class DriveSystem extends createSystem({}) {
  /** The host's simulation. */
  /** The tank where the map starts it (the training area's start, or another map's: F5.13). */
  private sim = startOfMap();
  /** What is drawn: the simulation on the host, the host's states on a guest. */
  readonly shown = createTankDrive();
  private controls = createControls();
  /** The controls the tank is driven by, as this page sees them (see shownDriverControls). */
  readonly shownControls = { ...createControls(), parkingBrake: settings.brake };
  remoteControls = createControls();
  private remoteAt = Number.NEGATIVE_INFINITY;
  /** Who drove last frame (the host). */
  private lastDriver: 'me' | 'crew' | 'nobody' = 'nobody';
  /** The AI crewmate wrote the crewmate's controls just now: they aren't stale. */
  aiDrove(): void {
    this.remoteAt = performance.now();
    this.remoteGap = 0;
  }
  /** The usual gap between the guest driver's packets, ms (a running average). */
  private remoteGap = 0;
  private remoteSeq = -1;
  /** The lesson's heat rise (Engine heat 'rise'): how far through, 0 to 1 (-1 none), and the coolant it began from, °C. */
  private heatRise = -1;
  private heatFrom = 0;
  private override: Partial<DriverControls> | null = null;
  /** The race's finish (holdTank): held still, letting go, or not, and until when a release waits for the driver's brake (this.time). */
  held: TankHold = 'off';
  private releaseUntil = 0;
  private heldControls = createControls();
  /** The clutch pedal as it was when the menu or the start screen came up: it stays there until they go. */
  private heldClutch = 0;
  private spare = createTankDrive();
  private buffer = new TankBuffer();
  private incoming = createTankDrive();
  private header: TankHeader = { seq: 0, timeMs: 0 };
  private stateBuffer = new ArrayBuffer(TANK_STATE_BYTES);
  private controlsBuffer = new ArrayBuffer(DRIVER_CONTROLS_BYTES);
  private seq = 0;
  private sendAccumulator = 0;
  private sent = 0;
  private received = 0;
  private wasHost = true;
  private wasConnected = false;
  /** The crewmate's Bumps setting, once heard. */
  private theirBumps: Bumps | null = null;
  private ground: Object3D | null = null;
  private vignette!: Mesh<CylinderGeometry, ShaderMaterial>;
  private sign!: FloatingSign;
  private signText = '';
  private signUntil = 0;
  private time = 0;
  private wasGrinding = false;
  private wasBogging = false;
  /** The stalls counted when last looked at (-1 before the first), and how long the starter has been held without turning, s. */
  private stallsSeen = -1;
  private starterHeld = 0;
  private crankHeld = 0;
  /** The heat signs said since it last ran cool: 0 none, 1 hot, 2 overheating (F3.7). */
  private heatSaid = 0;
  /** The going's signs (F5.3d): the track thrown last frame, when the tracks last strained, and how far into mud they had sunk. */
  private thrownSeen = 0;
  private strainSaidAt = -Infinity;
  private sinkSaid = 0;
  /** This page's driver's Engine start setting (engineStart). */
  start: EngineStart = settings.engine;
  /** This page's driver's gearbox mode (gearboxMode). */
  mode: GearboxMode = settings.gearbox;
  /** The right stick's gear flicks, holding the tillers. */
  private gearFlick = new StickFlick();
  private keys = new Set<string>();
  private matrix = new Matrix4();
  private euler = new Euler(0, 0, 0, 'YXZ');
  private quat = new Quaternion();
  private pos = new Vector3();
  private one = new Vector3(1, 1, 1);

  init(): void {
    active = this;
    // The tank begins with its engine stopped and cold, unless this player's Engine start is Running (F1.17).
    if (settings.engine !== 'running') this.stopCold(this.sim);
    copyTankDrive(this.sim, this.shown);
    this.ground = this.world.getSceneEntity('ground')?.object3D ?? null;
    if (this.ground == null) console.warn('[Drive] no ground in the scene');
    else if (!settings.ground) this.ground.visible = false;
    this.vignette = createVignette();
    this.vignette.visible = false;
    this.camera.add(this.vignette);
    this.sign = new FloatingSign('Drive Sign', 0.7, [512, 160], 1.1, 0.25);
    this.world.createTransformEntity(this.sign.mesh);

    netLink.handlers.set(PacketType.TankState, (view) => this.onTankState(view));
    netLink.handlers.set(PacketType.DriverControls, (view) => this.onDriverControls(view));
    netLink.events.set('drive-reset', (data) => {
      const engine = (data as { engine?: unknown }).engine;
      if (netLink.isHost) this.reset(engine === 'keep' || engine === 'warm' ? engine : 'off');
    });
    netLink.events.set('engine-start', () => {
      if (netLink.isHost) this.warmStart();
    });
    netLink.events.set('engine-heat', (data) => {
      const heat = (data as { heat?: unknown }).heat;
      if (netLink.isHost && typeof heat === 'string' && HEAT_KINDS.includes(heat)) this.setHeat(heat as EngineHeat);
    });
    netLink.events.set('comfort', (data) => {
      this.theirBumps = parseBumps((data as { bumps?: unknown }).bumps);
    });
    netLink.events.set('drive-place', (data) => {
      const { x, z, heading } = data as { x?: unknown; z?: unknown; heading?: unknown };
      if (!netLink.isHost || typeof x !== 'number' || typeof z !== 'number' || typeof heading !== 'number') return;
      if (!Number.isFinite(x) || !Number.isFinite(z) || !Number.isFinite(heading)) return;
      this.park(x, z, heading);
    });

    const typing = (event: KeyboardEvent) => (event.target as Element | null)?.closest?.('input, textarea, select') != null;
    const onKeyDown = (event: KeyboardEvent) => {
      if (typing(event) || this.world.visibilityState.peek() !== VisibilityState.NonImmersive) return;
      const key = event.key.toLowerCase();
      if (key >= '0' && key <= '5' && key.length === 1) setGear(Number(key) as Gear);
      else if (key === 'r') setGear(REVERSE);
      // The instrument box's switches (F1.17); Space holds the starter and N the siren.
      else if (key === 'b' && !event.repeat) drive.battery = !drive.battery;
      else if (key === 'i' && !event.repeat) drive.ignition = !drive.ignition;
      // C steps the choke knob: out, half out, in.
      else if (key === 'c' && !event.repeat) drive.choke = chokeLevel(drive.choke) === 0 ? 1 : chokeLevel(drive.choke) === 1 ? 0.5 : 0;
      else if (key === 'p' && !event.repeat) drive.parkingBrake = !drive.parkingBrake;
      else if (key === 'e') shiftBy(1);
      else if (key === 'q') shiftBy(-1);
      else this.keys.add(key);
    };
    const onKeyUp = (event: KeyboardEvent) => this.keys.delete(event.key.toLowerCase());
    const onBlur = () => this.keys.clear();
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    this.cleanupFuncs.push(
      () => {
        if (active === this) active = null;
        this.vignette.removeFromParent();
        this.vignette.geometry.dispose();
        this.vignette.material.dispose();
      },
      () => netLink.handlers.delete(PacketType.TankState),
      () => netLink.handlers.delete(PacketType.DriverControls),
      () => netLink.events.delete('drive-reset'),
      () => netLink.events.delete('engine-start'),
      () => netLink.events.delete('engine-heat'),
      () => netLink.events.delete('drive-place'),
      () => netLink.events.delete('comfort'),
      onSettingChange((key) => {
        if (key === 'bumps') this.tellBumps();
      }),
      () => window.removeEventListener('keydown', onKeyDown),
      () => window.removeEventListener('keyup', onKeyUp),
      () => window.removeEventListener('blur', onBlur),
    );

    const self = this;
    (window as unknown as { __drive: DriveDebug }).__drive = {
      state: () => ({ ...self.shown }),
      solids: () => solidCount(),
      controls: () => ({ ...self.controls }),
      shownControls: () => ({ ...self.shownControls }),
      driver: () => self.driver(),
      set: (controls) => {
        self.override = controls === null ? null : { ...controls };
        if (controls?.gear !== undefined) setGear(controls.gear);
      },
      // The tests put the tank back without stopping its engine, unless they ask.
      reset: (engine = 'keep') => self.reset(engine),
      engine: (action) => {
        if (action === 'start') self.warmStart();
        else if (netLink.isHost) {
          stopEngine(self.sim);
          self.sim.rpm = 0;
          copyTankDrive(self.sim, self.shown);
        }
      },
      coolant: (degrees) => {
        if (!netLink.isHost || !Number.isFinite(degrees)) return;
        self.sim.coolant = degrees;
        copyTankDrive(self.sim, self.shown);
      },
      parkingBrake: (on) => {
        drive.parkingBrake = on;
      },
      place: (x, z, heading) => self.park(x, z, heading),
      going: (patch) => {
        if (!netLink.isHost) return;
        if (Number.isFinite(patch.sink)) self.sim.sink = Math.min(1, Math.max(0, patch.sink as number));
        if (patch.thrown === 0 || patch.thrown === 1 || patch.thrown === 2) self.sim.thrown = patch.thrown;
        if (Number.isFinite(patch.refit)) self.sim.refit = Math.max(0, patch.refit as number);
        copyTankDrive(self.sim, self.shown);
      },
      drawnAt: (x, y, z) => (self.ground ? self.ground.localToWorld(new Vector3(x, y, z)).toArray() : []),
      get held() {
        return self.held;
      },
      get vignetteAlpha() {
        return self.vignette.material.uniforms.uAlpha.value as number;
      },
      get bumps() {
        return self.bumps;
      },
      get crewBumps() {
        return self.theirBumps;
      },
      get sign() {
        return self.sign.visible ? self.signText : '';
      },
      get sent() {
        return self.sent;
      },
      get received() {
        return self.received;
      },
      get lateFrames() {
        return self.buffer.late;
      },
    };
  }

  /** The bumps the tank rides on: reduced if either player asks. */
  get bumps(): Bumps {
    return crewBumps(settings.bumps, netLink.connected ? this.theirBumps : null);
  }

  /** Tell the crewmate this player's Bumps setting. */
  private tellBumps(): void {
    if (!netLink.connected) return;
    const event = { t: 'comfort', bumps: settings.bumps };
    netLink.sendEvent(event);
  }

  /** Who sits in the driver's seat, as this page sees it. */
  private driver(): 'me' | 'crew' | 'nobody' {
    if (seating.mine === 'driver') return 'me';
    return crewIn('driver') ? 'crew' : 'nobody';
  }

  /** Host only: the tank at rest at (x, z) facing `heading`, settled on the ground, its engine as it was. */
  park(x: number, z: number, heading: number): void {
    if (!netLink.isHost) return;
    placements++;
    const was = copyTankDrive(this.sim, this.spare);
    Object.assign(this.sim, createTankDrive(x, z, heading), { gear: was.gear });
    copyEngine(was, this.sim);
    settle(this.sim, groundFeel(this.bumps));
    copyTankDrive(this.sim, this.shown);
  }

  reset(engine: EngineReset = 'off'): void {
    if (!netLink.isHost) {
      const event = { t: 'drive-reset', engine };
      netLink.sendEvent(event);
      return;
    }
    placements++;
    const was = copyTankDrive(this.sim, this.spare);
    Object.assign(this.sim, startOfMap(), { gear: was.gear });
    if (engine === 'keep') copyEngine(was, this.sim);
    else if (engine === 'warm') this.sim.coolant = COOLANT_IDLE;
    else if (this.shownControls.start !== 'running') this.stopCold(this.sim);
    // The stall count carries on (the stats count its changes).
    this.sim.stalls = was.stalls;
    this.sim.coughs = was.coughs;
    // Battle damage stays until repaired (F3.4): a knocked-out engine stays stopped.
    this.sim.damage = was.damage;
    this.sim.immobile = was.immobile;
    if (was.damage >= 2) {
      this.sim.running = false;
      this.sim.stallCause = was.stallCause;
    }
    copyTankDrive(this.sim, this.shown);
    console.info(`[Drive] back at the start, engine ${engine === 'keep' ? 'as it was' : this.sim.running ? 'running' : 'off'}`);
  }

  /** Host only: see parkDriveAtStart. The stall and cough counts carry on (the stats count their changes). */
  parkAtStart(): void {
    if (!netLink.isHost) return;
    const was = copyTankDrive(this.sim, this.spare);
    Object.assign(this.sim, startOfMap());
    this.stopCold(this.sim);
    this.sim.stalls = was.stalls;
    this.sim.coughs = was.coughs;
    // The Engine start setting as it was, so Running doesn't start the engine again at once as a change to it would.
    this.sim.lastStart = was.lastStart;
    copyTankDrive(this.sim, this.shown);
    console.info('[Drive] parked at the start: neutral, engine off and cold');
  }

  /** Host only: see holdTank. */
  hold(hold: TankHold): void {
    if (!netLink.isHost || (hold === 'release' && this.held === 'off')) return;
    this.held = hold;
    this.releaseUntil = this.time + RELEASE_SECONDS;
  }

  /** Host only: see stopEngineCold. */
  stopEngineHere(): void {
    if (!netLink.isHost) return;
    this.stopCold(this.sim);
    copyTankDrive(this.sim, this.shown);
    console.info('[Drive] engine stopped where the tank stands');
  }

  /** Host only: see engineAsSetUp. */
  engineAsSetUp(): void {
    if (!netLink.isHost || this.shownControls.start !== 'running' || this.sim.running) return;
    startSim(this.sim);
    this.sim.rpm = IDLE_RPM;
    copyTankDrive(this.sim, this.shown);
  }

  /** The tank as this page draws it. */
  shownState(): Readonly<TankDrive> {
    return this.shown;
  }

  /** Host only: Combat → Engine heat (F3.7). */
  /** Host only: see setDriveDamage. A repaired engine knocked out by a hit starts again, warm. */
  setDamage(engine: number, immobile: boolean): void {
    if (!netLink.isHost) return;
    const was = this.sim.damage;
    this.sim.damage = engine;
    this.sim.immobile = immobile;
    if (was >= 2 && engine < 2 && !this.sim.running && this.sim.stallCause === 'hit') this.warmStart();
  }

  setHeat(heat: EngineHeat): void {
    if (!netLink.isHost) return;
    this.warmStart();
    this.heatRise = -1;
    if (heat === 'rise') {
      this.heatRise = 0;
      this.heatFrom = Math.min(this.sim.coolant, LESSON_HOT_COOLANT);
    } else this.sim.coolant = heat === 'hot' ? PRACTICE_HOT_COOLANT : COOLANT_IDLE;
    this.sim.heatTime = 0;
    copyTankDrive(this.sim, this.shown);
    console.info(`[Drive] engine heat set ${heat}: ${this.sim.coolant} °C`);
  }

  /** Host only: the engine running and warm, at once (a Practice shortcut that needs the power traverse). */
  warmStart(): void {
    if (!netLink.isHost) return;
    if (!this.sim.running) {
      startSim(this.sim);
      this.sim.rpm = IDLE_RPM;
    }
    this.sim.coolant = Math.max(this.sim.coolant, COOLANT_IDLE);
    copyTankDrive(this.sim, this.shown);
    console.info('[Drive] engine started for a Practice shortcut');
  }

  /** The engine stopped and run down, at the air's temperature: as the tank is found. */
  private stopCold(s: TankDrive): void {
    stopEngine(s);
    s.rpm = 0;
  }

  sayHowToDrive(): void {
    const vr = this.world.visibilityState.peek() !== VisibilityState.NonImmersive;
    if (!this.shown.running) {
      const how: Record<EngineStart, [string, string]> = {
        running: ['Hold the starter (instrument box)', 'Hold Space: the starter'],
        starter: ['Hold the starter (instrument box)', 'Hold Space: the starter'],
        full: ['Battery, ignition, choke out, starter', 'B, I, C, then hold Space'],
      };
      this.say(`Start the engine: ${ENGINE_START_NAMES[this.start].toLowerCase()}`, how[this.start][vr ? 0 : 1], 'setup');
      return;
    }
    const how: Record<GearboxMode, [string, string]> = {
      auto: ['Grip the tillers and push', 'W A S D to drive'],
      stick: ['R trigger: go. Tillers: brakes. R stick or A/B: gears', 'W: go, S A D: brakes, E Q: gears'],
      clutch: ['Hold L trigger (clutch), R stick or A/B to shift', 'W: go, S A D: brakes, Shift: clutch, E Q: gears'],
    };
    this.say(`Driving: ${GEARBOX_NAMES[this.mode].toLowerCase()}`, how[this.mode][vr ? 0 : 1], 'setup');
  }

  update(iwsdkDelta: number, time: number): void {
    const delta = frameDelta(iwsdkDelta, time);
    const dt = Math.min(delta, 0.25);
    this.time += dt;
    const isHost = netLink.isHost;
    if (isHost && !this.wasHost) {
      // The host left and this page took over: carry on from the tank as drawn.
      copyTankDrive(this.shown, this.sim);
      this.buffer.clear();
      console.info('[Drive] running the tank now');
    } else if (!isHost && this.wasHost) {
      this.buffer.clear();
      this.remoteSeq = -1;
    }
    this.wasHost = isHost;
    if (netLink.connected !== this.wasConnected) {
      this.wasConnected = netLink.connected;
      if (netLink.connected) this.tellBumps();
      else this.theirBumps = null;
    }

    this.readLocalControls();
    if (isHost) {
      this.runHost(dt);
    } else {
      this.followHost();
      if (seating.mine === 'driver') copyControls(this.controls, this.shownControls);
    }
    this.send(delta);
    // A fall off the bridge fades the whole view out and back in (SeatSystem draws it), the guest's with the host's.
    seating.fallDark = ride.active ? 0 : fallDark(this.shown.fall);

    // Spike S2's ride moves its own world and hides this one.
    if (ride.active) {
      this.vignette.visible = false;
      return;
    }
    this.placeGround();
    this.shade(dt);
    this.signs(delta);
  }

  /**
   * This page's own controls: the driver's station's tillers while a hand
   * holds either, otherwise the sticks in VR or keys on the flat page; its
   * gear lever and hand throttle; or a test's.
   */
  private readLocalControls(): void {
    const c = this.controls;
    const vr = this.world.visibilityState.peek() !== VisibilityState.NonImmersive;
    const pads = this.input.xr.gamepads;
    // The practice crewmate drives the tillers only; tracked hands have no triggers to squeeze.
    this.mode = this.override?.mode ?? (settings.bot || (vr && pads.left == null && pads.right == null) ? 'auto' : settings.gearbox);
    this.start = this.override?.start ?? settings.engine;
    c.mode = this.mode;
    c.start = this.start;
    c.gear = drive.gear;
    c.throttle = drive.throttle;
    c.left = 0;
    c.right = 0;
    c.accel = drive.accel;
    c.clutch = drive.clutch;
    // The switches stay where they were set; the buttons are held only by whoever sits in the seat.
    c.battery = this.override?.battery ?? drive.battery;
    c.ignition = this.override?.ignition ?? drive.ignition;
    c.choke = this.override?.choke ?? drive.choke;
    c.parkingBrake = this.override?.parkingBrake ?? drive.parkingBrake;
    c.starter = false;
    c.siren = false;
    // Spike S2's ride has the sticks while it runs.
    if (seating.mine !== 'driver' || ride.active) return;
    c.starter = this.override?.starter ?? (drive.starter || (!vr && this.keys.has(' ')));
    c.siren = this.override?.siren ?? (drive.siren || (!vr && this.keys.has('n')));
    const real = realControls(this.mode);
    if (vr) {
      // The pedals: the left trigger the clutch, the right the accelerator, a finger each on the tillers' grips. Only
      // a hand on the driver's controls works its pedal (pedalHandUse), or, driving on the sticks, a hand holding
      // nothing. With the menu or the start screen up the accelerator is let go and the clutch stays as it was, so
      // picking options neither drives the tank nor lets the clutch out.
      const pointing = gameMenu.open || startScreen.open;
      if (this.mode === 'clutch') {
        if (pointing) c.clutch = Math.max(c.clutch, this.heldClutch);
        else if (pedalHandUse(handUse.left, true, drive.tillersHeld))
          c.clutch = Math.max(c.clutch, pads.left?.getButtonValue(InputComponent.Trigger) ?? 0);
      }
      if (real && !pointing && pedalHandUse(handUse.right, false, drive.tillersHeld))
        c.accel = Math.max(c.accel, pads.right?.getButtonValue(InputComponent.Trigger) ?? 0);
      if (!pointing) this.heldClutch = c.clutch;
    }
    if (drive.tillersHeld) {
      c.left = drive.left;
      c.right = drive.right;
      // Hands on the tillers: the right stick flicked forwards or back changes gear, and A and B change up and down as
      // they do driving on the sticks, so a controller whose stick the browser reports oddly still shifts (John's Rift
      // play-test, 15 November 2026).
      if (vr && this.mode !== 'auto') {
        const pad = pads.right;
        const step = this.gearFlick.step(
          stickY(pad?.gamepad.axes, pad?.gamepad.mapping, pad?.getAxesValues(InputComponent.Thumbstick)?.y ?? 0),
        );
        if (step !== 0) shiftBy(step);
        if (!gameMenu.open) this.faceButtonShift();
      }
    } else if (vr) {
      const left = pads.left;
      const right = pads.right;
      twinStickControls(
        stickY(left?.gamepad.axes, left?.gamepad.mapping, left?.getAxesValues(InputComponent.Thumbstick)?.y ?? 0),
        stickY(right?.gamepad.axes, right?.gamepad.mapping, right?.getAxesValues(InputComponent.Thumbstick)?.y ?? 0),
        c,
      );
      // Driving on the sticks: A changes up, B down (B closes the menu while it is open).
      if (this.mode !== 'auto' && !gameMenu.open) this.faceButtonShift();
    } else if (this.keys.size > 0) {
      const k = this.keys;
      const forward = (k.has('w') || k.has('arrowup') ? 1 : 0) - (k.has('s') || k.has('arrowdown') ? 1 : 0);
      const turn = (k.has('a') || k.has('arrowleft') ? 1 : 0) - (k.has('d') || k.has('arrowright') ? 1 : 0);
      keyControls(forward, turn, c);
      // With a Sherman's controls W is the accelerator (S, A and D brake through the tillers); Shift is the clutch.
      if (real && (k.has('w') || k.has('arrowup'))) c.accel = 1;
      if (this.mode === 'clutch' && k.has('shift')) c.clutch = 1;
    }
    const o = this.override;
    if (o) {
      c.left = o.left ?? c.left;
      c.right = o.right ?? c.right;
      c.throttle = o.throttle ?? c.throttle;
      c.accel = o.accel ?? c.accel;
      c.clutch = o.clutch ?? c.clutch;
    }
  }

  /** A on the right controller changes up a gear, B down. */
  private faceButtonShift(): void {
    const pad = this.input.xr.gamepads.right;
    if (pad?.getButtonDown(InputComponent.A_Button)) shiftBy(1);
    if (pad?.getButtonDown(InputComponent.B_Button)) shiftBy(-1);
  }

  /** The host: drive the tank from whoever sits in the driver's seat. */
  private runHost(dt: number): void {
    let source = this.controls;
    const driver = this.driver();
    // The AI crewmate takes the driver's seat (docs/ai-crewmate.md): its controls start as the tank's were, switches and brake as left.
    if (driver === 'crew' && this.lastDriver !== 'crew' && seating.ai) copyControls(this.shownControls, this.remoteControls);
    this.lastDriver = driver;
    if (driver === 'crew') {
      source = this.remoteControls;
      const stale = Math.min(CONTROLS_STALE_MAX_MS, Math.max(CONTROLS_STALE_MS, CONTROLS_STALE_GAPS * this.remoteGap));
      if (performance.now() - this.remoteAt > stale) {
        source.left = 0;
        source.right = 0;
        source.accel = 0;
        source.starter = false;
        source.siren = false;
      }
    } else if (driver === 'nobody') {
      // An empty seat: tillers let go, the lever where it was left, the automatic box holding the tank still.
      source.left = 0;
      source.right = 0;
      source.accel = 0;
      source.clutch = 0;
      source.gear = this.sim.gear;
      source.mode = 'auto';
      source.starter = false;
      source.siren = false;
    }
    if (this.held === 'release' && (source.parkingBrake || this.time >= this.releaseUntil)) this.held = 'off';
    if (this.held !== 'off') {
      // The race is over (docs/biathlon-results.md): braked to a stop out of gear, whoever drives, until their controls are reset.
      copyControls(source, this.heldControls);
      const h = this.heldControls;
      h.left = 0;
      h.right = 0;
      h.accel = 0;
      h.clutch = 0;
      h.throttle = 0;
      h.gear = NEUTRAL;
      h.parkingBrake = true;
      h.starter = false;
      h.siren = false;
      source = h;
    }
    if (crewPresence.paused) {
      // The crew is on hold (its sign says why): the tank rolls to a stop.
      source.left = 0;
      source.right = 0;
      source.accel = 0;
      source.starter = false;
      source.siren = false;
    }
    const feel = groundFeel(this.bumps);
    // The other tanks, trucks, guns and wrecks the tank stops against as against a wall (docs/tank-collisions.md).
    gatherSolids();
    for (let left = dt; left > 1e-6; left -= MAX_STEP) {
      stepDrive(this.sim, source, Math.min(left, MAX_STEP), undefined, feel);
    }
    if (this.heatRise >= 0) {
      // The lesson's rise: the coolant held at least on a straight climb to LESSON_HOT_COOLANT, then left to the engine.
      this.heatRise = Math.min(1, this.heatRise + dt / HEAT_RISE_SECONDS);
      this.sim.coolant = Math.max(this.sim.coolant, this.heatFrom + (LESSON_HOT_COOLANT - this.heatFrom) * this.heatRise);
      if (this.heatRise >= 1) this.heatRise = -1;
    }
    if (driver === 'crew') copyControls(source, this.controls);
    copyControls(source, this.shownControls);
    copyTankDrive(this.sim, this.shown);
  }

  /** A guest: draw the host's tank a little in the past. */
  private followHost(): void {
    const b = this.buffer;
    if (b.count === 0) return;
    const delay = Math.max(0, b.transit) + bufferDelayMs(b.interval, b.jitter);
    const heading = this.shown.heading;
    b.sample(performance.now() - delay, this.shown);
    // Keep the drawn heading continuous (the packets carry it within one turn).
    this.shown.heading = heading + angleDelta(heading, this.shown.heading);
  }

  /** 45 times a second: the host sends the tank; a guest driver sends its controls. */
  private send(delta: number): void {
    if (!netLink.connected) return;
    this.sendAccumulator += delta;
    if (this.sendAccumulator < 1 / SEND_HZ) return;
    this.sendAccumulator = Math.min(this.sendAccumulator - 1 / SEND_HZ, 1 / SEND_HZ);
    const now = performance.now();
    if (netLink.isHost) {
      netLink.send(this.stateBuffer, encodeTankState(this.stateBuffer, this.seq, now, this.sim, this.shownControls));
    } else if (seating.mine === 'driver') {
      netLink.send(this.controlsBuffer, encodeDriverControls(this.controlsBuffer, this.seq, now, this.controls));
    } else {
      return;
    }
    this.seq = (this.seq + 1) & 0xffff;
    this.sent++;
  }

  private onTankState(view: DataView): void {
    // A guest driver keeps its own controls; anyone else draws the host's.
    const controls = seating.mine === 'driver' ? null : this.shownControls;
    if (netLink.isHost || !decodeTankState(view, this.header, this.incoming, controls)) return;
    this.received++;
    // Until the clocks are matched, a packet's time can't be placed.
    if (!netLink.clockSynced) return;
    this.buffer.push(netLink.toLocal(this.header.timeMs), performance.now(), this.incoming);
  }

  private onDriverControls(view: DataView): void {
    if (!netLink.isHost || !decodeDriverControls(view, this.header, this.remoteControls)) return;
    this.received++;
    if (this.remoteSeq >= 0 && !seqNewer(this.header.seq, this.remoteSeq)) return;
    this.remoteSeq = this.header.seq;
    const now = performance.now();
    const gap = now - this.remoteAt;
    if (gap < CONTROLS_STALE_MAX_MS) this.remoteGap = this.remoteGap === 0 ? gap : this.remoteGap * 0.8 + gap * 0.2;
    this.remoteAt = now;
  }

  /** The ground goes where the tank's inverse pose puts it, less whole tiles. */
  private placeGround(): void {
    const ground = this.ground;
    if (ground == null) return;
    const s = this.shown;
    this.euler.set(s.pitch, s.heading, s.roll, 'YXZ');
    this.quat.setFromEuler(this.euler);
    this.pos.set(wrapTile(s.x), s.y, wrapTile(s.z));
    this.matrix.compose(this.pos, this.quat, this.one).invert();
    this.matrix.decompose(ground.position, ground.quaternion, ground.scale);
  }

  /** The vignette follows what the eyes see turn, speed up and tilt. */
  private shade(dt: number): void {
    const alpha = this.vignette.material.uniforms.uAlpha;
    let target = 0;
    if (settings.vignette > 0 && this.world.session != null) {
      const s = this.shown;
      // The gunner's view turns with the turret too.
      const turn = s.yawRate + (seating.mine === 'gunner' ? seating.turretRate : 0);
      target = vignetteLevel(turn, s.accel, Math.abs(s.pitchRate) + Math.abs(s.rollRate), s.speed) * settings.vignette;
    }
    alpha.value += (target - alpha.value) * Math.min(1, dt * 6);
    this.vignette.visible = alpha.value > 0.002;
  }

  private signs(delta: number): void {
    const { grinding, bogging } = this.shown;
    if (grinding && !this.wasGrinding && seating.mine === 'driver') {
      this.say('Gears grinding', grindHint(this.mode, this.controls.gear, this.shown.speed, this.controls.clutch));
    }
    if (bogging && !this.wasBogging && seating.mine === 'driver') {
      // Against the parking brake it says nothing: no "Parking brake on" pop-up (John, 4 December 2026).
      if (!this.controls.parkingBrake) this.say('Engine labouring', 'Clutch in, or a lower gear');
    }
    this.wasGrinding = grinding;
    this.wasBogging = bogging;
    this.engineSigns(delta);
    this.goingSigns();
    if (this.sign.visible) {
      if (this.time > this.signUntil) this.sign.setVisible(false);
      else this.sign.follow(this.world.visibilityState.peek() !== VisibilityState.NonImmersive ? this.player.head : this.camera, delta);
    }
  }

  /** The engine's signs for the driver (F1.17): a stall and why, and why the starter won't turn or the engine won't fire. */
  private engineSigns(delta: number): void {
    const s = this.shown;
    const stalls = s.stalls;
    const mine = seating.mine === 'driver';
    // The damage as the host sends it (the drive's own copy isn't in the guest's packets).
    const damage = damageState();
    const knocked = damage.engine >= 2;
    // Capture the flag with the engine or the tank knocked out: a new tank is coming, so no stall or starter signs.
    const ctfOn = ctfShown().phase === 'on';
    const quiet = quietEngineSigns(damage, ctfOn);
    // A guest's packet can bring the hit's stall before the damage itself: the cause says it too.
    const quietStall = quiet || (ctfOn && s.stallCause === 'hit');
    if (this.stallsSeen >= 0 && stalls !== this.stallsSeen && !s.running && mine && !quietStall) {
      const why: Record<StallCause, string> = {
        none: 'Clutch in or neutral, then the starter',
        bog: 'Clutch in, then the starter. Pull away in a lower gear',
        cold: 'Warm it up with the hand throttle at a third',
        choke: 'Choke in too soon: ease it in, half out first',
        flood: 'Flooded: push the choke half in once it runs',
        brake: 'Parking brake on: hold the trigger and push its lever down',
        heat: 'Overheated: let it cool below 110 °C, then start',
        hit: 'Knocked out by a hit: it will not start until repaired',
        water: `Drowned in the ford: restart after ${DROWN_SECONDS} s, ford slower`,
        fall: `Off the bridge: +${FALL_SECONDS} s. Start it again`,
        held: 'The tracks are held: clutch in or neutral, then the starter',
      };
      // Knocked out by a hit, it didn't stall: the commander doesn't call for a restart that can't work.
      if (s.stallCause === 'hit') this.say('Engine knocked out', why.hit);
      else this.say('Engine stalled', why[s.stallCause]);
    }
    this.stallsSeen = stalls;
    // Running hot (F3.7): said once as it passes the red, again as it starts knocking.
    const heat = s.running ? (s.coolant >= KNOCK_COOLANT ? 2 : s.coolant >= HOT_COOLANT ? 1 : 0) : 0;
    if (mine && heat > this.heatSaid) {
      if (heat === 2) this.say('Engine overheating', 'Stop and let it idle, or it will stall');
      else this.say('Engine hot', 'Change up or ease off the revs');
    }
    if (heat > this.heatSaid) this.heatSaid = heat;
    else if (s.coolant < HEAT_SIGN_REARM) this.heatSaid = 0;
    const c = this.controls;
    const holding = mine && c.starter && !s.running && !quiet;
    this.starterHeld = holding && !s.cranking ? this.starterHeld + delta : 0;
    this.crankHeld = holding && s.cranking ? this.crankHeld + delta : 0;
    if (this.starterHeld > 0.4 && this.starterHeld - delta <= 0.4) {
      const full = c.start === 'full';
      if (full && !c.battery) this.say('Nothing turns', 'Battery switch on first');
      else if (s.starterRest > 0)
        this.say(
          s.stallCause === 'water' ? 'Engine drowned' : 'Starter too hot',
          s.stallCause === 'water' ? 'Let the water drain a few seconds' : 'Let it cool for a while',
        );
      else if (!startable(s, c)) this.say('In gear', this.mode === 'clutch' ? 'Clutch in, or neutral, to start' : 'Neutral to start');
    }
    if (this.crankHeld > 4 && this.crankHeld - delta <= 4) {
      this.say(
        "It won't fire",
        c.start === 'full' && !c.ignition
          ? 'Ignition on'
          : knocked
            ? 'Knocked out by a hit: it will not start until repaired'
            : s.coolant > RESTART_COOLANT
              ? 'Too hot: let it cool below 110 °C'
              : 'Choke out and the hand throttle a little open',
      );
    }
  }

  /**
   * The going's signs (F5.3d, docs/biathlon-driving.md): a track thrown and
   * back on (both players: the whole crew waits for the refit); for the
   * driver, the tracks straining in a hard turn, and the tracks digging into
   * mud and bogging.
   */
  private goingSigns(): void {
    const s = this.shown;
    const mine = seating.mine === 'driver';
    if (s.thrown !== this.thrownSeen) {
      if (s.thrown !== 0)
        this.say(`${s.thrown === 1 ? 'Left' : 'Right'} track thrown`, `The crew refit it: ${REFIT_SECONDS} s. Slow down for hard turns`);
      else this.say('Track back on', 'Drive on');
      this.thrownSeen = s.thrown;
    }
    if (mine && s.thrown === 0 && s.side > THROW_WARN && this.time - this.strainSaidAt > 4) {
      this.strainSaidAt = this.time;
      this.say('Tracks straining', 'Slow down or ease the turn, or a track comes off');
    }
    const sink = s.sink >= 1 ? 2 : s.sink > 0.3 ? 1 : 0;
    if (mine && sink > this.sinkSaid) {
      if (sink === 2) this.say('Bogged in the mud', 'Back out gently, or rock it free');
      else this.say('Digging in', 'The tracks are spinning: ease off the throttle');
    }
    if (sink > this.sinkSaid || s.sink === 0) this.sinkSaid = sink;
  }

  /** Put up the sign: a 'game' one (a warning) also goes on the crew board, a 'setup' one (how the controls work) always floats. */
  private say(title: string, line: string, kind: SignKind = 'game'): void {
    const { ctx, width, height } = this.sign;
    drawSignBackground(ctx, width, height);
    ctx.fillStyle = '#f4ead8';
    ctx.textAlign = 'center';
    ctx.font = 'bold 44px sans-serif';
    ctx.fillText(title, width / 2, 68);
    ctx.font = '30px sans-serif';
    ctx.fillText(line, width / 2, 120);
    this.sign.refresh();
    this.sign.setVisible(true, kind);
    this.signText = `${title}. ${line}`;
    if (kind === 'game') crewLog.post(`${title}: ${line}`, BAD_SIGNS.test(title) ? 'bad' : 'info', signCue(title));
    this.signUntil = this.time + SIGN_SECONDS;
    console.info(`[Drive] sign: ${this.signText}`);
  }
}
