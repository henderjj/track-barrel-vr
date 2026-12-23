import {
  CanvasTexture,
  createSystem,
  type Entity,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  SRGBColorSpace,
  VisibilityState,
} from '@iwsdk/core';
import { crewPresence } from '../net/crew-presence.js';
import {
  boardCoverSpot,
  createBoardCover,
  createBoardFlag,
  createClockBacking,
  createCourseBoard,
  createHitFlag,
  FLAG_COLORS,
  RUN_CLOCKS,
  type RunClockPlace,
  setBoardFlagColor,
} from '../scene-assets/range-run.scene-asset.js';
import { AMMO, type AmmoKind, ammoIndex, parseAmmo } from '../sim/ammo.js';
import { aimAt, syncCourseFaces, targetFaces } from '../sim/ballistics.js';
import {
  aimBoard,
  BOARD_FIRST,
  type BoardFlag,
  boardDown,
  boardFlag,
  boardsDown,
  BOARDS_PER_LINE,
  lineClosed,
  lineFor,
} from '../sim/biathlon.js';
import {
  BOX_X,
  boxSpot,
  COURSE_START,
  COURSE_TARGETS,
  laneMiddle,
  LINE_RANGES,
  lineRanges,
  pickLineRanges,
  setLineRanges,
} from '../sim/course.js';
import {
  clockLines,
  copyRunSnapshot,
  countdownNumber,
  createRunSnapshot,
  FINISH_SECONDS,
  flagUp,
  GO_SECONDS,
  hitFlagFoot,
  hitFlagYaw,
  RangeRun,
  readRunEvent,
  runEvent,
  runLine,
  runSign,
  type RunMode,
  RUN_MODES,
  type RunSnapshot,
  targetsHit,
} from '../sim/range-run.js';
import type { SeatId } from '../sim/cabin.js';
import { RANGE_TARGETS } from '../sim/range.js';
import { groundHeight, wrapTile } from '../sim/terrain.js';
import { activeMap, onMapChange } from '../sim/maps/active-map.js';
import { muzzlePoint } from '../sim/turret.js';
import { createTankDrive } from '../sim/tank-drive.js';
import { goToFiringLine, shownCourse } from './course-system.js';
import { holdTank, placeTank, resetTank, tankState } from './drive-system.js';
import { parkTankHere } from './tank-park.js';
import {
  addCrewRace,
  BEST_RACES_KEY,
  crewBest,
  type CrewRace,
  CREW_RACES_KEY,
  type CrewStanding,
  crewStandings,
  dayOf,
  earlierRaces,
  parseBoard,
  parseCrewRaces,
  type RaceEntry,
  raceEntry,
} from '../sim/race-results.js';
import { currentCrew } from './crew-identity.js';
import { decidedListeners } from './firing-system.js';
import { crewLog } from '../sim/crew-board.js';
import { drawSignBackground, FloatingSign } from './floating-sign.js';
import { limitRounds, loadedRound, loadForPractice, loadingRounds, resetLoading, showLoadingBoardForRun } from './loading-system.js';
import { netLink } from './net-system.js';
import { seating } from './seating.js';
import { settings } from '../settings.js';
import { aimTurret, turretForward } from './turret-system.js';
import { BIATHLON } from '../sim/maps/biathlon.js';
import { needMap } from './map-need.js';
import { TRAINING } from '../sim/maps/training.js';
import { frameDelta } from '../sim/frame-clock.js';
import { hideInsideHull } from './hull-clip.js';

/** Ready to fire waits this long for the tank to reach the start before laying the gun, s. */
const READY_WAIT = 5;
/** The tank counts as parked at the start within this distance (m) and below this speed (m/s). */
const AT_START = 0.5;
const STILL = 0.1;
/** How long a race's note (a line shot, a loop driven, the finish) stays on the sign, s. */
const NOTE_SECONDS = 4;
/**
 * While a run's clock runs, the host sends it again at least this often, s,
 * so the guest's clock (run on by its own frames between the host's words)
 * can't drift from the host's: a page's slow frames are cut to 0.25 s each,
 * so the two pages lose different amounts of time when they stutter, and a
 * race runs about nine minutes.
 */
const RESYNC_SECONDS = 1;

type RunAsk = 'start' | 'stop' | 'assist' | 'finish';
const ASKS: readonly RunAsk[] = ['start', 'stop', 'assist', 'finish'];
/** The race over, the tank counts as stopped below this speed, m/s, and is parked where it is after this long braking whatever, s. */
const STOPPED = 0.05;
const STOP_GIVE_UP = 20;

let active: RangeRunSystem | null = null;

/** Practice → Range run → Start (or Restart): the tank back at the start, a countdown, then the clock runs until all three targets are hit. The host does it; a guest asks. */
export function startRun(): void {
  needMap(TRAINING.id, () => {
    active?.ask('start');
  });
}

/**
 * The Dev menu's Biathlon race → Finish (docs/biathlon-results.md): the
 * race on ends now, assisted, so the finish, the stop and the score board
 * can be tried without driving three laps. The host does it; a guest asks.
 */
export function finishRace(): void {
  active?.ask('finish', 'biathlon');
}

/**
 * Every crew's best races on this device (docs/crew-names.md), and the
 * races kept from before crew names under "Earlier races" until the first
 * race is kept with a crew's name.
 */
export function crewRaces(): CrewRace[] {
  try {
    const kept = localStorage.getItem(CREW_RACES_KEY);
    if (kept !== null) return parseCrewRaces(JSON.parse(kept));
    return earlierRaces(parseBoard(JSON.parse(localStorage.getItem(BEST_RACES_KEY) ?? '[]')));
  } catch {
    return [];
  }
}

/** This crew's best races (docs/biathlon-results.md, docs/crew-names.md), quickest first, from this device's storage. */
export function bestRaces(): RaceEntry[] {
  return crewBest(crewRaces(), currentCrew().key);
}

/** The race last finished on this page: its id, and its place on this page's best races (-1: not on them). */
export function lastRacePlace(): { id: number; place: number } {
  return active?.racePlace ?? { id: -1, place: -1 };
}

/** Practice → Range run → Stop: no time, the clock and the flags go. */
export function stopRun(): void {
  active?.ask('stop');
}

/**
 * Practice → Biathlon race → Start (or Restart), F5.3b: the tank parked
 * short of the course's start line, a countdown, then three laps against
 * the clock with three rounds at each firing line. The host does it; a
 * guest asks.
 */
export function startRace(): void {
  needMap(BIATHLON.id, () => {
    active?.ask('start', 'biathlon');
  });
}

/**
 * Practice → Biathlon race → Ready at line 1 or 2: the tank parked halted
 * in firing box `k` with the engine running, the gun laid on the line's
 * first board still standing and loaded. Alone, the player takes the
 * gunner's seat. Marks a race on now as assisted; with no race on, starts
 * line practice there.
 */
export function readyAtLine(k: number): void {
  needMap(BIATHLON.id, () => {
    active?.readyLine(k);
  });
}

/**
 * Practice → Biathlon → Line 1 or 2 (docs/biathlon-signs.md, "Line
 * practice"): the tank parked in firing box `k` (course-system's
 * goToFiringLine) and, with no race on, line practice there, so the line's
 * boards fall and fly their flags as in a race. The host does it; a guest
 * asks.
 */
export function practiseLine(k: number): void {
  needMap(BIATHLON.id, () => {
    if (!(k >= 0 && k < BOX_X.length)) return;
    goToFiringLine(k);
    if (!raceOn()) active?.ask('start', 'line', k);
  });
}

/** Whether a biathlon race is running, as this page shows it (line practice doesn't take its place). */
function raceOn(): boolean {
  const s = shownRun();
  return s.mode === 'biathlon' && s.phase === 'running';
}

/**
 * Practice → Ready to fire (100 m, 250 m, 500 m): the tank parked at the
 * start, where each target stands at its marked range, the gun laid on
 * target `i` and loaded, so one pull of the trigger hits it. Alone, the
 * player goes to `seat` (the gunner's, or the driver's to watch the firing
 * lamp, F2.5); in a crew the seats stay and the gunner's page lays and
 * loads. Marks a run on now as assisted. `ammo` (F3.1, the Combat tab)
 * loads that round, laid for its speed; else the rack's first.
 */
export function readyToFire(i: number, seat: SeatId = 'gunner', ammo: AmmoKind | null = null): void {
  needMap(TRAINING.id, () => {
    active?.ready(i, seat, ammo);
  });
}

/** One line for the game menu's Range run row. */
export function runStatus(): string {
  if (active == null) return '';
  const s = active.run.s;
  if (s.mode === 'range') return runLine(s);
  if (s.phase !== 'running') return 'No run on.';
  return s.mode === 'biathlon' ? 'No range run on: a biathlon race is.' : `No range run on. ${runLine(s)}`;
}

/** One line for the game menu's Biathlon race row (F5.3b). */
export function raceStatus(): string {
  if (active == null) return '';
  const s = active.run.s;
  return s.mode === 'biathlon' ? runLine(s) : 'No race on: three laps of the course, three rounds at each line.';
}

/** The run as this page shows it (the host's own, or its word on a guest): for F1.14's play-test stats. */
export function shownRun(): Readonly<RunSnapshot> {
  return active?.run.s ?? NO_RUN;
}
const NO_RUN = createRunSnapshot();

/**
 * The firing line whose boards a shot can bring down now in a race (F5.3b)
 * or line practice, or -1: the clock running, this lap's (the practice's)
 * line not shot yet, and the tank halted in its box. The practice crewmate
 * fires only then.
 */
export function raceLineNow(): number {
  const s = shownRun();
  if (s.mode === 'range' || s.phase !== 'running' || s.clock < 0 || s.paused) return -1;
  const line = lineFor(s.laps);
  if (line < 0 || lineClosed(s, line) || s.rounds <= 0) return -1;
  const c = shownCourse();
  return c.box === line && c.halted ? line : -1;
}

/** Whether this page lays and loads the gun: the gunner's page, or alone whichever seat (as TurretSystem and LoadingSystem own them). */
function ownsGun(): boolean {
  return !netLink.connected || seating.mine === 'gunner';
}

interface RunClock {
  ctx: CanvasRenderingContext2D;
  texture: CanvasTexture;
  /** The clock's backing, with its face on it: shown only while a run is on. */
  backing: Mesh;
}

interface RangeRunDebug {
  /** The run as this page shows it. */
  state(): RunSnapshot & { targets: number; line: string };
  start(): void;
  stop(): void;
  ready(i: number): void;
  /** What the two run clocks say. */
  clock(): string[];
  /** Whether each run clock (driver's, gunner's) shows: only while a run is on. */
  clocksShown(): boolean[];
  /** Which hit flags are up. */
  flags(): boolean[];
  /** Start a biathlon race (F5.3b). */
  race(): void;
  /** The Dev menu's Biathlon race → Finish: the race on ends now, assisted (docs/biathlon-results.md). */
  finish(): void;
  /** This crew's best races on this page, quickest first, the last race's place on them, and the crew's name. */
  best(): { board: RaceEntry[]; place: number; crew: string };
  /** The crews' board on this page (docs/crew-names.md): each crew's best, quickest crew first. */
  crews(): CrewStanding[];
  /** Ready at line k: parked in its box, laid on a standing board and loaded. */
  readyLine(k: number): void;
  /** Practice → Biathlon → Line k: parked in its box, line practice there with no race on. */
  practise(k: number): void;
  /** Which course boards are covered (fallen), line 1's three then line 2's. */
  covers(): boolean[];
  /** Where board cover `j` is drawn (ground space), or null while it's hidden. */
  coverAt(j: number): number[] | null;
  /** The range each firing line's boards stand at now, m (picked afresh by each race). */
  ranges(): number[];
  /** Have the host pick each race's ranges afresh (on) or keep LINE_RANGES (the tests load with `boardranges=0`); returns which. */
  pickRanges(on?: boolean): boolean;
  /** Where course board `j` is drawn (ground space). */
  boardAt(j: number): number[] | null;
  /** Each course board's flag as drawn: 'none', 'aim' (yellow), 'hit' (green) or 'miss' (red). */
  boardFlags(): BoardFlag[];
  /** The board to shoot next (0 to 5), or -1. */
  aimBoard(): number;
  /** The rounds the loading on this page allows (null: no limit, or not the loading page). */
  rounds(): number | null;
  /** The line a shot counts at now, or -1. */
  lineNow(): number;
  /** Where flag `i` is drawn (ground space), or null while it's down. */
  flagAt(i: number): number[] | null;
  /** A Ready to fire waiting for the tank to reach the start, or -1. */
  readonly pending: number;
  readonly sign: string;
  readonly sent: number;
  readonly received: number;
}

/**
 * The range run (F1.11, docs/range-run.md): how long a crew takes to hit
 * the range's three targets (the concept's play-test question). Start it
 * from the game menu and the tank goes back to the start, the turret
 * forward and the shells back in the rack; a sign counts down 3, 2, 1, Go!
 * and the clock runs until each target has been hit once. A red flag goes
 * up beside each target as it is hit, and a run clock in each seat (on the
 * front plate right of the driver's slit, over the gunner's loading board)
 * shows the time, the targets and the shots.
 *
 * The host keeps the run (src/sim/range-run.ts), as it decides hits
 * (FiringSystem's decidedListeners), and sends it as a reliable `run` event
 * whenever it changes (and each second while the clock runs); the guest
 * copies it and runs the clock on between events, on the shared clock. A guest's Start and Stop ask the host
 * (`run-ask`). The clock stands still while the crewmate is away. Ready to
 * fire parks the tank and has the gunner's page lay the gun with `aimAt`
 * and load it (`range-ready` when the button was pressed on the other
 * page). Runs after FiringSystem.
 */
export class RangeRunSystem extends createSystem({}) {
  readonly run = new RangeRun();
  private faces = targetFaces();
  /** The course boards' covers (F5.3b), and the ground's height under each board's middle. */
  private covers: Mesh[] = [];
  private coverSpots: [number, number, number, number][] = [];
  /** The course's boards (drawn here since they move with each race's ranges), and where each stands: x, ground height, z, yaw. */
  private boards: Mesh[] = [];
  private boardSpots: [number, number, number, number][] = [];
  /** The board flags (one a board, over it), and what each shows now. */
  private boardFlags: Mesh[] = [];
  private boardFlagShown: BoardFlag[] = [];
  /** Each firing lane's middle (x, z): the boards are drawn at its copy nearest the tank. */
  private laneMiddles = BOX_X.map((_, k) => laneMiddle(k, [0, 0]));
  /** The boards' version (src/sim/course.ts boardsVersion) the faces and spots were last brought to. */
  private boardsSeen = -1;
  /** The race's rounds last given to the loading (the run's id and rounds then). */
  private roundsId = -1;
  private roundsGiven = -1;
  /** The race note on the sign, and until when, s. */
  private shownNote = 0;
  private noteUntil = 0;
  private start = createTankDrive();
  private flags: Mesh[] = [];
  private flagEntities: Entity[] = [];
  private flagY: number[] = [];
  private ground: Entity | null = null;
  private clocks: RunClock[] = [];
  /** What the clocks were last drawn from: phase, tenths on the clock, targets, shots, paused, assisted, best. */
  private clockKey: number[] = [-1, 0, 0, 0, 0, 0, 0];
  private clockText: string[] = [];
  private sign!: FloatingSign;
  private signKey = '';
  /** What the sign was last drawn for: the countdown's number, 4 for Go!, 5 for the finish, 0 for none. */
  private signState = -1;
  private sentVersion = -1;
  /** When the host last sent the run (this.time), for RESYNC_SECONDS. */
  private sentAt = 0;
  private wasConnected = false;
  private seenId = 0;
  private wasDone = false;
  private doneAt = 0;
  private pendingTarget = -1;
  /** The race this page saw running (only a race seen running goes on the best races), and its place on them once finished. */
  private racingId = -1;
  racePlace = { id: -1, place: -1 };
  /** The host braking the tank to a stop after race `stopFor` finished, since `stopSince` (this.time). */
  private stopFor = -1;
  private stopping = false;
  private stopSince = 0;
  /** The round Ready to fire asked for (F3.1), or null for the rack's first. */
  private pendingAmmo: AmmoKind | null = null;
  private pendingSince = 0;
  /** Where Ready to fire waits for the tank to stand: the range's start, or a firing box. */
  private pendingX = 0;
  private pendingZ = 0;
  private time = 0;
  private sent = 0;
  private received = 0;

  init(): void {
    active = this;
    const ground = this.world.getSceneEntity('ground') ?? null;
    if (ground == null) console.warn('[RangeRun] no ground in the scene');
    this.ground = ground;
    this.makeFlags();
    // A new map (F5.13): its own range targets' flags, the course's boards only where the course is, the faces afresh.
    this.cleanupFuncs.push(
      onMapChange(() => {
        this.faces = targetFaces();
        this.boardsSeen = -1;
        this.pendingTarget = -1;
        this.makeFlags();
        this.showBoards();
        this.followBoards();
      }),
    );
    COURSE_TARGETS.forEach((t) => {
      const board = createCourseBoard(t.line);
      this.boards.push(board);
      this.boardSpots.push([0, 0, 0, 0]);
      hideInsideHull(board);
      if (ground) this.world.createTransformEntity(board, { parent: ground });
      const cover = createBoardCover();
      cover.visible = false;
      this.covers.push(cover);
      this.coverSpots.push([0, 0, 0, 0]);
      hideInsideHull(cover);
      if (ground) this.world.createTransformEntity(cover, { parent: ground });
      const flag = createBoardFlag();
      flag.visible = false;
      this.boardFlags.push(flag);
      this.boardFlagShown.push('none');
      hideInsideHull(flag);
      if (ground) this.world.createTransformEntity(flag, { parent: ground });
    });
    this.showBoards();
    this.followBoards();
    const turret = this.world.getSceneEntity('turret') ?? null;
    this.clocks.push(this.createClock('driver', null, 'Run Clock Driver'));
    this.clocks.push(this.createClock('gunner', turret, 'Run Clock Gunner'));
    this.sign = new FloatingSign('Run Sign', 0.8, [512, 140], 1.1, 0.05);
    this.world.createTransformEntity(this.sign.mesh);

    netLink.events.set('run', (e) => this.onRun(e));
    netLink.events.set('run-ask', (e) => {
      const what = ASKS.find((a) => a === e.what);
      // A page from before the race (F5.3b) sends no mode: a range run.
      const mode = RUN_MODES.find((m) => m === e.mode) ?? 'range';
      if (netLink.isHost && what) this.act(what, mode, Number(e.line) || 0);
    });
    netLink.events.set('range-ready', (e) => {
      const target = Number(e.target);
      // A firing line's box (F5.3b), or the range's start.
      const line = Number(e.line);
      const [x, z] = Number.isInteger(line) && line >= 0 && line < BOX_X.length ? boxSpot(line) : [this.start.x, this.start.z];
      // A round asked for (F3.1), or null for the rack's first.
      const ammo = e.k == null ? null : parseAmmo(e.k);
      if (Number.isInteger(target) && target >= 0 && target < this.faces.length && ownsGun()) this.pend(target, x, z, ammo);
    });
    const onDecided = (target: number, flight: number) => {
      if (netLink.isHost) this.run.shot(target, flight);
    };
    decidedListeners.add(onDecided);
    this.cleanupFuncs.push(
      () => netLink.events.delete('run'),
      () => netLink.events.delete('run-ask'),
      () => netLink.events.delete('range-ready'),
      () => decidedListeners.delete(onDecided),
      () => {
        if (active === this) active = null;
      },
    );

    const self = this;
    (window as unknown as { __rangeRun: RangeRunDebug }).__rangeRun = {
      state: () => {
        const s = copyRunSnapshot(self.run.s, createRunSnapshot());
        return { ...s, targets: s.hitAt.filter((t) => t >= 0).length, line: runLine(s) };
      },
      start: () => startRun(),
      stop: () => stopRun(),
      ready: (i) => readyToFire(i),
      clock: () => [...self.clockText],
      clocksShown: () => self.clocks.map((c) => c.backing.visible),
      flags: () => self.flags.map((f) => f.visible),
      flagAt: (i) => (self.flags[i]?.visible ? self.flags[i].position.toArray() : null),
      race: () => startRace(),
      finish: () => finishRace(),
      best: () => ({ board: bestRaces(), place: self.racePlace.place, crew: currentCrew().name }),
      crews: () => crewStandings(crewRaces()),
      readyLine: (k) => readyAtLine(k),
      practise: (k) => practiseLine(k),
      covers: () => self.covers.map((c) => c.visible),
      ranges: () => [...lineRanges()],
      pickRanges: (on) => {
        if (on !== undefined) settings.boardRanges = on;
        return settings.boardRanges;
      },
      boardAt: (j) => (self.boards[j] ? self.boards[j].position.toArray() : null),
      boardFlags: () => [...self.boardFlagShown],
      aimBoard: () => aimBoard(self.run.s),
      coverAt: (j) => (self.covers[j]?.visible ? self.covers[j].position.toArray() : null),
      rounds: () => {
        const n = loadingRounds();
        return Number.isFinite(n) ? n : null;
      },
      lineNow: () => raceLineNow(),
      get pending() {
        return self.pendingTarget;
      },
      get sign() {
        return self.sign.visible ? self.signKey : '';
      },
      get sent() {
        return self.sent;
      },
      get received() {
        return self.received;
      },
    };
  }

  /** Start (a run of `mode`; line practice at `line`), stop or mark the run assisted: the host does it; a guest asks the host. */
  ask(what: RunAsk, mode: RunMode = 'range', line = 0): void {
    if (netLink.isHost) this.act(what, mode, line);
    else {
      const event = { t: 'run-ask', what, mode, line };
      netLink.sendEvent(event);
    }
  }

  /** The host. */
  private act(what: RunAsk, mode: RunMode = 'range', line = 0): void {
    if (what === 'start' && mode === 'line') {
      // Line practice: the tank is already on its way to the box (practiseLine); its boards stay at their ranges.
      this.run.start('line', undefined, line);
      console.info(`[RangeRun] line ${this.run.s.laps + 1} practice ${this.run.s.id} starting`);
    } else if (what === 'start') {
      // A race picks its lines' ranges afresh (`boardranges=0`: the fixed ones), so the gunner judges them.
      this.run.start(mode, settings.boardRanges ? pickLineRanges(Math.random) : LINE_RANGES);
      // The run starts at its start line with the engine as the crew left it (F1.17): the range's, or short of the course's.
      if (mode === 'biathlon') placeTank(COURSE_START.x, COURSE_START.z, COURSE_START.heading);
      else resetTank('keep');
      console.info(`[RangeRun] ${mode === 'biathlon' ? 'race' : 'run'} ${this.run.s.id} starting`);
    } else if (what === 'stop') {
      this.run.stop();
      console.info('[RangeRun] stopped');
    } else if (what === 'finish') {
      if (this.run.finishNow()) console.info(`[RangeRun] race ${this.run.s.id} finished from the menu`);
    } else {
      this.run.assist();
    }
  }

  ready(i: number, seat: SeatId = 'gunner', ammo: AmmoKind | null = null): void {
    if (!(i >= 0 && i < RANGE_TARGETS.length)) return;
    // Alone, into the gunner's seat to pull the trigger (or the driver's, to watch the firing lamp); in a crew the seats stay.
    if (!netLink.connected) seating.ask(seat);
    // Parked with the engine running warm, for the power traverse (F1.17).
    resetTank('warm');
    this.ask('assist');
    if (ownsGun()) this.pend(i, this.start.x, this.start.z, ammo);
    else {
      const event = { t: 'range-ready', target: i, k: ammo === null ? null : ammoIndex(ammo) };
      netLink.sendEvent(event);
    }
    console.info(`[RangeRun] ready to fire on the ${RANGE_TARGETS[i].range} m target`);
  }

  /** Ready at line `k` (F5.3b): parked halted in its box, engine running, laid on its first board still standing and loaded. */
  readyLine(k: number): void {
    if (!(k >= 0 && k < BOX_X.length)) return;
    goToFiringLine(k);
    // In a race it is a shortcut (assisted); with none on, line practice there, its flags over the boards.
    if (raceOn()) this.ask('assist');
    else if (!(this.run.s.mode === 'line' && this.run.s.phase === 'running' && lineFor(this.run.s.laps) === k))
      this.ask('start', 'line', k);
    const s = this.run.s;
    let board = k * BOARDS_PER_LINE;
    for (let j = board; j < board + BOARDS_PER_LINE; j++) {
      if (!boardDown(s, j)) {
        board = j;
        break;
      }
    }
    const target = BOARD_FIRST + board;
    if (ownsGun()) {
      const [x, z] = boxSpot(k);
      this.pend(target, x, z);
    } else {
      const event = { t: 'range-ready', target, line: k };
      netLink.sendEvent(event);
    }
    console.info(`[RangeRun] ready at line ${k + 1}, on ${COURSE_TARGETS[board].name}`);
  }

  /** The gunner's page: lay on target `i` (of targetFaces) and load (round `ammo`, or the rack's first), once the tank stands at (x, z). */
  private pend(i: number, x: number, z: number, ammo: AmmoKind | null = null): void {
    this.pendingTarget = i;
    this.pendingAmmo = ammo;
    this.pendingSince = this.time;
    this.pendingX = x;
    this.pendingZ = z;
  }

  /** The host's word on the run. */
  private onRun(e: Record<string, unknown>): void {
    if (netLink.isHost) return;
    const incoming = createRunSnapshot();
    const read = readRunEvent(e, incoming);
    if (read == null) return;
    this.received++;
    const age = netLink.clockSynced ? (performance.now() - netLink.toLocal(read.at)) / 1000 : 0;
    this.run.apply(incoming, age);
  }

  update(iwsdkDelta: number, time: number): void {
    const delta = frameDelta(iwsdkDelta, time);
    const dt = Math.min(delta, 0.25);
    this.time += dt;
    const run = this.run;
    if (netLink.isHost) {
      run.setPaused(netLink.connected && crewPresence.paused);
      // A race counts laps and penalty loops from the course's progress (F5.3a), and shots only from a halt in a box.
      run.course(shownCourse());
      run.step(dt);
      const joined = netLink.connected && !this.wasConnected;
      const resync = run.s.phase === 'running' && !run.s.paused && this.time - this.sentAt >= RESYNC_SECONDS;
      if (netLink.connected && (joined || resync || run.version !== this.sentVersion)) {
        netLink.sendEvent(runEvent(run.s, performance.now()));
        this.sent++;
        this.sentAt = this.time;
      }
      this.sentVersion = run.version;
      this.stopAtFinish();
    } else {
      run.follow(dt);
    }
    this.wasConnected = netLink.connected;

    const s = run.s;
    if (s.id !== this.seenId) {
      this.seenId = s.id;
      // A fresh start (not a run joined part-way): the gunner's page puts the turret forward and the shells back.
      if (s.phase === 'running' && s.clock < 0 && ownsGun()) {
        turretForward();
        resetLoading();
        this.pendingTarget = -1;
      }
      // The first note heard of a run is old news.
      this.shownNote = s.noteId;
    }
    this.giveRounds();
    const done = s.phase === 'done';
    if (s.mode === 'biathlon' && s.phase === 'running') this.racingId = s.id;
    if (done && !this.wasDone) {
      this.doneAt = this.time;
      console.info(`[RangeRun] ${runLine(s)}`);
      if (s.mode === 'biathlon' && s.id === this.racingId) this.onBoard(s);
    }
    this.wasDone = done;

    this.moveBoards(s.ranges);
    this.layAndLoad();
    this.drawFlags();
    this.drawBoards();
    this.drawCovers();
    this.drawBoardFlags();
    this.showClocks();
    this.drawClocks();
    this.drawSign(delta);
  }

  /**
   * The host, once a race is over (docs/biathlon-results.md): the tank is
   * braked to a stop whoever drives (DriveSystem's hold), then parked where
   * it stands with every control as a game starts (TankPark), and the hold
   * lets go once the driver's parking brake is on. A race started again or
   * stopped meanwhile lets go at once.
   */
  private stopAtFinish(): void {
    const s = this.run.s;
    const over = s.mode === 'biathlon' && s.phase === 'done';
    if (over && s.id !== this.stopFor && s.id === this.racingId) {
      this.stopFor = s.id;
      this.stopping = true;
      this.stopSince = this.time;
      holdTank('hold');
      console.info('[RangeRun] race over: stopping the tank');
    }
    if (!this.stopping) return;
    if (!over || s.id !== this.stopFor) {
      this.stopping = false;
      holdTank('off');
      return;
    }
    if (Math.abs(tankState().speed) > STOPPED && this.time - this.stopSince < STOP_GIVE_UP) return;
    this.stopping = false;
    parkTankHere();
    holdTank('release');
  }

  /** A race seen through to its finish on this page: on its crew's best races unless assisted (docs/biathlon-results.md, docs/crew-names.md). */
  private onBoard(s: Readonly<RunSnapshot>): void {
    if (settings.bot) return;
    if (s.assisted) {
      this.racePlace = { id: s.id, place: -1 };
      return;
    }
    const crew = currentCrew();
    const { races, place } = addCrewRace(crewRaces(), { ...raceEntry(s, dayOf(new Date())), crew: crew.key, name: crew.name });
    this.racePlace = { id: s.id, place };
    try {
      localStorage.setItem(CREW_RACES_KEY, JSON.stringify(races));
    } catch {
      // Private browsing: no board kept.
    }
  }

  /** Ready to fire, on the gunner's page: once the tank stands at the start, lay the gun on the target and load it. */
  private layAndLoad(): void {
    const i = this.pendingTarget;
    if (i < 0) return;
    if (!ownsGun() || this.time - this.pendingSince > READY_WAIT) {
      this.pendingTarget = -1;
      console.warn('[RangeRun] ready to fire: gave up waiting for the tank');
      return;
    }
    const tank = tankState();
    if (Math.hypot(tank.x - this.pendingX, tank.z - this.pendingZ) > AT_START || Math.abs(tank.speed) > STILL) return;
    loadForPractice(this.pendingAmmo);
    // Laid for the round loaded (F3.1): HE and smoke fly slower than AP.
    const aim = aimAt(tank, this.faces[i], muzzlePoint, undefined, AMMO[loadedRound() ?? 'ap'].speed);
    aimTurret(aim.yaw, aim.elevation);
    this.pendingTarget = -1;
  }

  /**
   * A race's rounds into the gunner's rack (F5.3b), on the page that loads:
   * whenever the host's count changes (a new line, a line shot, a round
   * fired), or the loading started again unlimited (the seats swapped).
   * Between, the rack spends its own rounds as they are fired, ahead of the
   * host's word. Out of a race the rack is full again.
   */
  private giveRounds(): void {
    const s = this.run.s;
    const have = loadingRounds();
    if (Number.isNaN(have)) {
      this.roundsId = -1;
      return;
    }
    if (s.mode === 'biathlon' && s.phase === 'running') {
      if (s.id === this.roundsId && s.rounds === this.roundsGiven && Number.isFinite(have)) return;
      this.roundsId = s.id;
      this.roundsGiven = s.rounds;
      limitRounds(s.rounds);
    } else if (Number.isFinite(have)) {
      this.roundsId = -1;
      limitRounds(Number.POSITIVE_INFINITY);
    }
  }

  /** A hit flag beside each of the active map's range targets, in place of the last map's (disposed). */
  private makeFlags(): void {
    for (const entity of this.flagEntities) entity.dispose();
    this.flagEntities.length = 0;
    this.flags.length = 0;
    this.flagY.length = 0;
    RANGE_TARGETS.forEach((_, i) => {
      const flag = createHitFlag();
      flag.visible = false;
      flag.rotation.y = hitFlagYaw(i);
      this.flags.push(flag);
      const [x, z] = hitFlagFoot(i);
      this.flagY.push(groundHeight(x, z));
      hideInsideHull(flag);
      if (this.ground) this.flagEntities.push(this.world.createTransformEntity(flag, { parent: this.ground }));
    });
  }

  /** The course's boards stand only on a map with the course (F5.13). */
  private showBoards(): void {
    const on = activeMap().fixtures.includes('course');
    for (const board of this.boards) board.visible = on;
    if (!on) {
      for (const cover of this.covers) cover.visible = false;
      for (let j = 0; j < this.boardFlags.length; j++) {
        this.boardFlags[j].visible = false;
        this.boardFlagShown[j] = 'none';
      }
    }
  }

  /** Stand the boards at the race's `ranges` when they differ from where they stand (the host picked new ones). */
  private moveBoards(ranges: readonly number[]): void {
    const now = lineRanges();
    let same = true;
    for (let k = 0; k < now.length; k++) if (ranges[k] !== now[k]) same = false;
    if (!same && setLineRanges(ranges)) console.info(`[RangeRun] boards at ${lineRanges().join(' m and ')} m`);
    this.followBoards();
  }

  /** Bring the faces aimed at and the boards' and covers' spots to where the boards stand, if they moved. */
  private followBoards(): void {
    const seen = syncCourseFaces(this.faces, this.boardsSeen);
    if (seen === this.boardsSeen) return;
    this.boardsSeen = seen;
    COURSE_TARGETS.forEach((t, j) => {
      const b = this.boardSpots[j];
      b[0] = t.x;
      b[1] = groundHeight(t.x, t.z);
      b[2] = t.z;
      b[3] = t.yaw;
      this.boards[j].rotation.y = t.yaw;
      boardCoverSpot(j, this.coverSpots[j]);
      this.covers[j].rotation.y = this.coverSpots[j][3];
    });
  }

  /** Each course board down its lane from the copy of its lane's middle nearest the tank (the ground repeats every tile). */
  private drawBoards(): void {
    const tank = tankState();
    const tx = wrapTile(tank.x);
    const tz = wrapTile(tank.z);
    for (let j = 0; j < this.boards.length; j++) {
      const [x, y, z] = this.boardSpots[j];
      const [mx, mz] = this.laneMiddles[COURSE_TARGETS[j].line];
      this.boards[j].position.set(tx + wrapTile(mx - tank.x) + (x - mx), y, tz + wrapTile(mz - tank.z) + (z - mz));
    }
  }

  /** Each fallen course board's cover over its disc (F5.3b), drawn as its board is. */
  private drawCovers(): void {
    const s = this.run.s;
    const tank = tankState();
    const tx = wrapTile(tank.x);
    const tz = wrapTile(tank.z);
    for (let j = 0; j < this.covers.length; j++) {
      const cover = this.covers[j];
      const down = boardDown(s, j);
      if (cover.visible !== down) cover.visible = down;
      if (!down) continue;
      const [x, y, z] = this.coverSpots[j];
      const [mx, mz] = this.laneMiddles[COURSE_TARGETS[j].line];
      cover.position.set(tx + wrapTile(mx - tank.x) + (x - mx), y, tz + wrapTile(mz - tank.z) + (z - mz));
    }
  }

  /** Each course board's flag over it in a race (docs/biathlon-race.md, "Board flags"), coloured for what it shows; drawn after the boards, where they stand. */
  private drawBoardFlags(): void {
    const s = this.run.s;
    for (let j = 0; j < this.boardFlags.length; j++) {
      const flag = this.boardFlags[j];
      const shown = boardFlag(s, j);
      if (shown !== this.boardFlagShown[j]) {
        this.boardFlagShown[j] = shown;
        if (shown !== 'none') setBoardFlagColor(flag, FLAG_COLORS[shown]);
        flag.visible = shown !== 'none';
      }
      if (shown === 'none') continue;
      flag.position.copy(this.boards[j].position);
      flag.rotation.y = this.boardSpots[j][3];
    }
  }

  /** Each hit target's flag at the copy of it nearest the tank (the ground repeats every tile). */
  private drawFlags(): void {
    const s = this.run.s;
    const tank = tankState();
    // The ground is drawn at the tank's position less whole tiles (as FiringSystem's tracers).
    const tx = wrapTile(tank.x);
    const tz = wrapTile(tank.z);
    for (let i = 0; i < this.flags.length; i++) {
      const flag = this.flags[i];
      const up = flagUp(s, i);
      if (flag.visible !== up) flag.visible = up;
      if (!up) continue;
      const [x, z] = hitFlagFoot(i);
      flag.position.set(tx + wrapTile(x - tank.x), this.flagY[i], tz + wrapTile(z - tank.z));
    }
  }

  /** A seat's run clock on its backing, hidden until a run starts (John, 21 December 2026: no test panels in ordinary play). */
  private createClock(seat: 'driver' | 'gunner', parent: Entity | null, name: string): RunClock {
    const place: RunClockPlace = RUN_CLOCKS[seat];
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 128;
    const ctx = canvas.getContext('2d')!;
    const texture = new CanvasTexture(canvas);
    texture.colorSpace = SRGBColorSpace;
    const mesh = new Mesh(new PlaneGeometry(place.width, place.height), new MeshBasicMaterial({ map: texture }));
    mesh.name = name;
    mesh.position.set(place.x, place.y, place.z);
    mesh.rotation.y = place.yaw;
    // The backing stands at its space's origin (its parts are in hull or turret space), so the face keeps its place on it.
    const backing = createClockBacking(seat);
    backing.add(mesh);
    backing.visible = false;
    if (parent) this.world.createTransformEntity(backing, { parent });
    else this.world.createTransformEntity(backing);
    return { ctx, texture, backing };
  }

  /** The clocks, and the loading board, show only while a run (a range run, a race or a line's practice) is on. */
  private showClocks(): void {
    const on = this.run.s.phase !== 'idle';
    showLoadingBoardForRun(on);
    for (const clock of this.clocks) if (clock.backing.visible !== on) clock.backing.visible = on;
  }

  /** Both clocks show the same; drawn only when what they say changes (ten times a second while the clock runs). */
  private drawClocks(): void {
    const s = this.run.s;
    const k = this.clockKey;
    const phase = s.phase === 'idle' ? 0 : s.phase === 'running' ? 1 : 2;
    const tenths = Math.floor(s.clock * 10);
    // A race's clocks also show its lap, the line's rounds, what is owed and what is down (F5.3b).
    const race = s.mode === 'biathlon';
    const targets = s.mode !== 'range' ? boardsDown(s) + 10 * s.laps + 100 * s.owed + 1000 * s.rounds + 10000 * s.loops : targetsHit(s);
    const flags = (s.paused ? 1 : 0) + (s.assisted ? 2 : 0) + (race ? 4 : 0) + 8 * s.closed;
    if (k[0] === phase && k[1] === tenths && k[2] === targets && k[3] === s.shots && k[4] === flags && k[5] === s.best && k[6] === s.time)
      return;
    k[0] = phase;
    k[1] = tenths;
    k[2] = targets;
    k[3] = s.shots;
    k[4] = flags;
    k[5] = s.best;
    k[6] = s.time;
    const lines = clockLines(s);
    this.clockText = lines;
    const lit = s.phase === 'done' ? '#3f5a2a' : s.phase === 'running' && s.clock >= 0 && !s.paused ? '#2b3a4a' : '#2b2622';
    for (const { ctx, texture } of this.clocks) {
      ctx.fillStyle = lit;
      ctx.fillRect(0, 0, 256, 128);
      ctx.strokeStyle = '#c9a03a';
      ctx.lineWidth = 5;
      ctx.strokeRect(2.5, 2.5, 251, 123);
      ctx.fillStyle = '#f4ead8';
      ctx.textAlign = 'center';
      ctx.font = 'bold 20px sans-serif';
      ctx.fillText(lines[0], 128, 28);
      ctx.font = 'bold 52px monospace';
      ctx.fillText(lines[1], 128, 82);
      ctx.font = '19px sans-serif';
      ctx.fillText(lines[2], 128, 114);
      texture.needsUpdate = true;
    }
  }

  /** The countdown, Go! and the finish (a race's notes: a line shot, a loop driven, the finish), on a sign in front of each player. */
  private drawSign(delta: number): void {
    const s = this.run.s;
    const doneFor = this.time - this.doneAt;
    const race = s.mode === 'biathlon';
    if (race && s.noteId !== this.shownNote) {
      this.shownNote = s.noteId;
      if (s.note !== '') {
        this.noteUntil = this.time + NOTE_SECONDS;
        console.info(`[RangeRun] ${s.note}`);
      }
    }
    let state =
      s.phase === 'running'
        ? s.clock < 0
          ? countdownNumber(s)
          : s.clock < GO_SECONDS
            ? 4
            : 0
        : !race && s.phase === 'done' && doneFor < FINISH_SECONDS
          ? 5
          : 0;
    // A race's note, once the countdown and Go! are off the sign: its own state for each note.
    if (race && state === 0 && this.time < this.noteUntil) state = 6 + this.shownNote;
    if (state !== this.signState) {
      this.signState = state;
      const text = state > 5 ? s.note : runSign(s, doneFor);
      this.signKey = text;
      if (text === '') {
        this.sign.setVisible(false);
      } else {
        const { ctx, width, height } = this.sign;
        drawSignBackground(ctx, width, height);
        ctx.fillStyle = '#f4ead8';
        ctx.textAlign = 'center';
        ctx.font = 'bold 44px sans-serif';
        ctx.fillText(text, width / 2, height / 2 + 15, width - 30);
        this.sign.refresh();
        // The run clocks in the cabin count down; the board logs Go!, the notes and the finish.
        this.sign.setVisible(true, 'game');
        if (state > 3) crewLog.post(text, state === 5 ? 'good' : 'info');
      }
    }
    if (this.sign.visible) {
      this.sign.follow(this.world.visibilityState.peek() !== VisibilityState.NonImmersive ? this.player.head : this.camera, delta);
    }
  }
}
