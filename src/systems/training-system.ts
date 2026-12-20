import { CanvasTexture, createSystem, Mesh, MeshBasicMaterial, type Object3D, SRGBColorSpace, Vector3, VisibilityState } from '@iwsdk/core';
import { createTrainingMarker } from '../scene-assets/training-marker.scene-asset.js';
import { changeSetting, type LiveItem, LIVE_ITEMS } from '../live-settings.js';
import { settings } from '../settings.js';
import { type RackChoice } from '../sim/ammo.js';
import { boardsDown, lineFor } from '../sim/biathlon.js';
import { gunBearing } from '../sim/compass.js';
import { frameDelta } from '../sim/frame-clock.js';
import { NEUTRAL } from '../sim/gearbox.js';
import { createSightError } from '../sim/gunsight.js';
import { POWER_GRIP } from '../sim/turret.js';
import {
  angleDelta,
  COURSE_NAMES,
  createProbe,
  type Lesson,
  lessonById,
  LESSONS,
  MARKER,
  nextLesson,
  PROBE_BOARDS,
  readProgress,
  type StepEnter,
  TAG_PIXELS,
  type TrainingBoard,
  type TrainingProbe,
  trainingBoard,
  TrainingRun,
  type TrialKey,
  whyShowing,
  writeProgress,
} from '../sim/training.js';
import { LOOK_CONE } from '../sim/training-commander.js';
import { voiceHush } from '../sim/commander-voice.js';
import { activeMap } from '../sim/maps/active-map.js';
import { goToObstacle } from './course-system.js';
import { callsMade } from './crew-bot-system.js';
import { drive, placeTank, resetTank, setEngineHeat, setGear, shownDriverControls, tankState } from './drive-system.js';
import { lastShot, type ShotRecord } from './firing-system.js';
import { hatchOpen } from './hatch-system.js';
import { ammoRack, loadedRound, loadingShown, resetLoading, setAmmoRack } from './loading-system.js';
import { mapCaseNow } from './map-case-system.js';
import { needMap } from './map-need.js';
import { mapShown, mapSwitching } from './map-system.js';
import { findControl } from './mechanism-system.js';
import { navTouchesNow } from './navigator-system.js';
import { periscopeAngleNow, periscopeStats } from './periscope-system.js';
import { practiseLine, shownRun } from './range-run-system.js';
import { seating } from './seating.js';
import { boardError } from './sight-system.js';
import { turretForward, turretState } from './turret-system.js';

/** Where this player's lessons done are kept between visits. */
export const TRAINING_PROGRESS_KEY = 'track-barrel.training';

/** After a setup or a step's settings change, wait this long for the drive to take them before moving the tank, s. */
const SETTLE_SECONDS = 0.15;
/**
 * The tank back at the map's start with its engine stopped, and the
 * driver's switches off and choke in, as a parked tank's: a lesson that
 * starts it by the full procedure begins from nothing done (changing to the
 * Full procedure with the engine running had switched them on).
 */
function stopEngine(): void {
  resetTank('off');
  drive.battery = false;
  drive.ignition = false;
  drive.choke = 0;
}

/** Once set up, wait this long (the seat's fade, the tank settling) before the first step, s. */
const READY_SECONDS = 0.6;

const DEG = 180 / Math.PI;

let active: TrainingSystem | null = null;

function liveItem(key: TrialKey): LiveItem | undefined {
  return LIVE_ITEMS.find((i) => i.key === key);
}

/** The setting `key` as the menu spells it now. */
function settingNow(key: TrialKey): string {
  return liveItem(key)?.current(settings) ?? '';
}

/** Every setting a lesson changes on its way (its setup's, its steps', its choice). */
function keysOf(lesson: Lesson): TrialKey[] {
  const keys = new Set<TrialKey>(Object.keys(lesson.setup.settings) as TrialKey[]);
  for (const step of lesson.steps) for (const k of Object.keys(step.enter?.settings ?? {})) keys.add(k as TrialKey);
  if (lesson.choice) keys.add(lesson.choice);
  return [...keys];
}

/** The lesson on (or last done) as the crew board shows it, or null. */
export function trainingShown(): TrainingBoard | null {
  return active?.board ?? null;
}

/** Changes whenever the board's training lines would: the crew board redraws on it. */
export function trainingBoardV(): number {
  return active?.boardV ?? 0;
}

/** Start lesson `id` (the Training page's buttons). */
export function startLesson(id: string): void {
  const lesson = lessonById(id);
  if (lesson) active?.start(lesson);
}

/** The menu's Next lesson: the first not yet done (or the first of all). */
export function startNextLesson(): void {
  active?.start(nextLesson(active.done) ?? LESSONS[0]);
}

export function skipStep(): void {
  active?.skip();
}

export function stopLesson(): void {
  active?.stop();
}

/** One line for the Training page: the lesson on, or what is done. */
export function trainingStatus(): string {
  return active?.status() ?? '';
}

/** The lessons done, for the menu to mark. */
export function lessonsDone(): ReadonlySet<string> {
  return active?.done ?? new Set();
}

/**
 * The setting the Training page offers to choose now: the lesson on's, or
 * the one just finished's (null when none). The menu shows its row.
 */
export function trainingChoice(): LiveItem | null {
  const lesson = active?.offered;
  return lesson?.choice ? (liveItem(lesson.choice) ?? null) : null;
}

/** The lesson on teaches the menu's Calls (C4): the menu shows them while it is, even alone. */
export function trainingWantsCalls(): boolean {
  const run = active?.run;
  return !!run?.lesson?.calls && (run.phase === 'setup' || run.phase === 'on');
}

/** The lesson on (setting up or under way) on this page, or ''. */
export function shownLesson(): string {
  const run = active?.run;
  return run && (run.phase === 'setup' || run.phase === 'on') ? (run.lesson?.id ?? '') : '';
}

/**
 * Choose option `i` of the setting the Training page offers: kept as the
 * player's own, so a lesson still on puts this back when it ends rather
 * than what they had before.
 */
export function chooseTrainingSetting(i: number): void {
  const item = trainingChoice();
  const option = item?.options[i];
  if (!item || !option) return;
  changeSetting(item, option[0]);
  active?.chosen(item.key as TrialKey, option[0]);
}

/** The choices a player has made that the lessons are about, for the Training page's "Your tank" line. */
export function yourTankLine(): string {
  const parts: string[] = [];
  for (const key of ['engine', 'gearbox', 'hatches', 'hullmark', 'card', 'mapnav'] as TrialKey[]) {
    const item = liveItem(key);
    if (!item) continue;
    const value = item.current(settings);
    // Its option's name up to any colon: Map orders' "Easy: 1 touch" as "Easy".
    const label = (item.options.find((o) => o[0] === value)?.[1] ?? value).split(':')[0];
    parts.push(`${item.label}: ${label}`);
  }
  return `Your tank: ${parts.join(', ')}`;
}

interface TrainingDebug {
  state(): {
    lesson: string;
    phase: string;
    step: number;
    steps: number;
    do: string;
    target: string;
    hinting: boolean;
    /** The step's `enter` is still being applied (its settings, engine or lever): it can't tick off yet. */
    entering: boolean;
    /** A step done, resting on the board before the next shows. */
    resting: boolean;
    skipped: number;
    seconds: number;
    done: string[];
    board: TrainingBoard | null;
    marker: { shown: boolean; at: number[] };
    probe: Record<string, unknown>;
  };
  start(id: string): void;
  next(): void;
  skip(): void;
  stop(): void;
  /** Forget the lessons done (tests). */
  clear(): void;
  lessons(): { id: string; course: string; title: string; steps: number; choice: string }[];
}

/**
 * The training path (F4.5, docs/training.md): runs one lesson at a time on
 * this page. It sets the lesson up (the map, the seat, the tank, the engine
 * and the settings it begins with) through the Practice shortcuts' own
 * calls, so a guest's setup asks the host as theirs do; fills a probe from
 * what this page shows each frame and ticks the steps off from it; points
 * an amber arrow and a tag at each step's control; and puts the lesson on
 * the crew board. The settings a lesson tries are set back to the player's
 * own when it ends, and the Training page then offers the lesson's choice.
 * Nothing new goes over the network.
 */
export class TrainingSystem extends createSystem({}) {
  readonly run = new TrainingRun();
  readonly probe = createProbe();
  done = new Set<string>();
  board: TrainingBoard | null = null;
  boardV = 0;
  /** The lesson whose choice the Training page offers: the one on, or the one just done. */
  offered: Lesson | null = null;
  private time = 0;
  /** The settings to put back when the lesson ends, as the player had them. */
  private restore = new Map<TrialKey, string>();
  /** Setup: when to move the tank, and when it was placed (-1 not yet). */
  private setupAt = -1;
  private placedAt = -1;
  /** A gunner's lesson: when the gun was readied (-1 not yet); the first step waits a moment after, so it isn't ticked off by the gun as it was. */
  private readiedAt = -1;
  /** A step's enter: when to apply its engine and lever (after its settings). */
  private enterAt = -1;
  private boardState = -1;
  private marker!: Mesh;
  private tag!: CanvasRenderingContext2D;
  private tagTexture!: CanvasTexture;
  private tagStep = -2;
  private markerTarget: Object3D | null = null;
  private markerControl: ReturnType<typeof findControl> = null;
  private handle: [number, number, number] = [0, 0, 0];
  private at = new Vector3();
  private head = new Vector3();
  /** The player's eyes on the step's target last frame (the Commander course's looks). */
  private looking = false;
  private eye = new Vector3();
  private forward = new Vector3();
  /** The map touches and orders, and the calls, this page has made (their counts as last seen) and when each last changed (the clock, s). */
  private touchSeen = navTouchesNow.touches;
  private touchAt = -Infinity;
  private orderSeen = navTouchesNow.orders;
  private orderAt = -Infinity;
  private callSeen = callsMade.count;
  private callAt = -Infinity;
  /** An object target's middle in its own space (its geometry's bounding sphere), so the arrow points at the part, not its frame's origin. */
  private targetMiddle = new Vector3();
  /** The gunner's: the crank's angle last frame, the last shot counted, a board's laying error, and the rack to put back after a lesson set it mixed (null: untouched). */
  private lastCrank = 0;
  private lastShotSeen: Readonly<ShotRecord> | null = null;
  private error = createSightError();
  private rackBefore: RackChoice | null = null;

  init(): void {
    active = this;
    try {
      this.done = readProgress(localStorage.getItem(TRAINING_PROGRESS_KEY));
    } catch {
      // Private browsing: progress lasts for this visit only.
    }
    const canvas = document.createElement('canvas');
    [canvas.width, canvas.height] = TAG_PIXELS;
    this.tag = canvas.getContext('2d')!;
    this.tagTexture = new CanvasTexture(canvas);
    this.tagTexture.colorSpace = SRGBColorSpace;
    this.marker = createTrainingMarker(new MeshBasicMaterial({ map: this.tagTexture }));
    this.marker.visible = false;
    this.world.createTransformEntity(this.marker);

    const debug: TrainingDebug = {
      state: () => {
        const run = this.run;
        const step = run.step;
        return {
          lesson: run.lesson?.id ?? '',
          phase: run.phase,
          step: run.index,
          steps: run.lesson?.steps.length ?? 0,
          do: step?.do ?? '',
          target: step?.target ? ('control' in step.target ? step.target.control : step.target.object) : '',
          hinting: run.hinting(this.time),
          entering: run.pendingEnter >= 0,
          resting: run.resting,
          skipped: run.skipped,
          seconds: run.seconds,
          done: [...this.done],
          board: this.board,
          marker: { shown: this.marker.visible, at: this.marker.position.toArray() },
          probe: { ...this.probe },
        };
      },
      start: (id) => startLesson(id),
      next: () => startNextLesson(),
      skip: () => this.skip(),
      stop: () => this.stop(),
      clear: () => {
        this.done.clear();
        this.save();
      },
      lessons: () =>
        LESSONS.map((l) => ({ id: l.id, course: COURSE_NAMES[l.course], title: l.title, steps: l.steps.length, choice: l.choice ?? '' })),
    };
    (window as unknown as { __training: TrainingDebug }).__training = debug;
    this.cleanupFuncs.push(() => {
      voiceHush.signs = false;
      if (active === this) active = null;
    });
  }

  start(lesson: Lesson): void {
    if (this.run.phase === 'setup' || this.run.phase === 'on') this.putBack();
    this.restore.clear();
    for (const key of keysOf(lesson)) this.restore.set(key, settingNow(key));
    this.run.start(lesson);
    this.offered = lesson;
    this.applySettings(lesson.setup.settings);
    this.setupAt = this.time + SETTLE_SECONDS;
    this.placedAt = -1;
    this.readiedAt = -1;
    this.enterAt = -1;
    console.info(`[Training] ${lesson.id} ${lesson.title}`);
  }

  /** The player chose `value` for `key` during or after a lesson: it stays when the lesson ends. */
  chosen(key: TrialKey, value: string): void {
    if (this.restore.has(key)) this.restore.set(key, value);
  }

  stop(): void {
    if (this.run.phase === 'idle') return;
    if (this.run.phase !== 'done') this.putBack();
    this.run.stop();
    this.offered = null;
    this.setupAt = -1;
    this.placedAt = -1;
    this.readiedAt = -1;
    this.enterAt = -1;
  }

  skip(): void {
    if (this.run.step || this.run.resting) {
      // A step skipped while its enter waits to settle: the next step's enter starts afresh, its settings applied
      // (two quick Skips once left Hull in sights on for G2's last step).
      this.enterAt = -1;
      this.run.skip(this.probe, this.time);
      this.afterStep();
    }
  }

  status(): string {
    const run = this.run;
    const lesson = run.lesson;
    if (lesson && run.phase === 'setup') return `${lesson.title}: getting ready`;
    if (lesson && run.phase === 'on') return `${lesson.title}: step ${run.index + 1} of ${lesson.steps.length}`;
    const done = LESSONS.filter((l) => this.done.has(l.id)).map((l) => l.button);
    const next = nextLesson(this.done);
    const head = lesson && run.phase === 'done' ? `${lesson.title} done. ` : '';
    if (done.length === 0) return `${head}Pick a lesson, or Next lesson to start at the beginning`;
    return `${head}Done: ${done.join(', ')}.${next ? ` Next: ${next.title}` : ' Every lesson done'}`;
  }

  update(iwsdkDelta: number, time: number): void {
    const delta = frameDelta(iwsdkDelta, time);
    this.time += Math.min(delta, 0.25);
    const now = this.time;
    this.fillProbe();
    const run = this.run;
    // A lesson is for one player: the AI crewmate steps out while one is on (docs/ai-crewmate.md).
    seating.aiOff = run.phase === 'setup' || run.phase === 'on';
    if (run.phase === 'setup') this.setUp(now);
    if (run.phase === 'on') {
      if (run.pendingEnter >= 0) this.enter(now);
      else if (run.update(this.probe, now)) this.afterStep();
    }
    // The commander leaves the driver's and turret's signs to the lesson's own steps.
    voiceHush.signs = run.phase === 'setup' || run.phase === 'on';
    this.updateBoard(now);
    this.updateMarker(now);
  }

  /** What this page shows now, into the probe. */
  private fillProbe(): void {
    const p = this.probe;
    const s = tankState();
    const c = shownDriverControls();
    p.seat = seating.mine;
    p.map = mapShown();
    p.switching = mapSwitching();
    p.running = s.running;
    p.cranking = s.cranking;
    p.power = s.power;
    p.coolant = s.coolant;
    p.rpm = s.rpm;
    p.stalls = s.stalls;
    p.gear = s.gear;
    p.kmh = s.speed * 3.6;
    p.heading = s.heading;
    p.odometer = s.odometer;
    p.mud = s.mud;
    p.sink = s.sink;
    p.side = s.side;
    p.strain = s.strain;
    p.thrown = s.thrown;
    p.ignition = c?.ignition ?? drive.ignition;
    p.choke = c?.choke ?? drive.choke;
    p.mode = c?.mode ?? settings.gearbox;
    p.lever = c?.gear ?? drive.gear;
    p.clutch = c?.clutch ?? drive.clutch;
    p.accel = c?.accel ?? drive.accel;
    p.parkingBrake = c?.parkingBrake ?? drive.parkingBrake;
    p.periscopeOpen = periscopeStats.driver.open;
    p.periscopeDeg = periscopeAngleNow('driver') * DEG;
    p.hatchOpen = hatchOpen('driver');
    p.headOut = seating.convoyShown;
    // The Commander course's (F4.5c).
    const k = p.commander;
    const now = this.time;
    k.turretYaw = seating.turretYaw;
    k.gunBearing = gunBearing(s.heading, seating.turretYaw);
    k.looking = this.looking;
    k.mapHeld = mapCaseNow.held;
    k.pencil = mapCaseNow.pencil;
    k.pencilX = mapCaseNow.x;
    k.pencilZ = mapCaseNow.z;
    const n = navTouchesNow;
    if (n.touches !== this.touchSeen) {
      this.touchSeen = n.touches;
      this.touchAt = now;
    }
    if (n.orders !== this.orderSeen) {
      this.orderSeen = n.orders;
      this.orderAt = now;
    }
    k.touchAge = now - this.touchAt;
    k.touchX = n.touchX;
    k.touchZ = n.touchZ;
    k.orderAge = now - this.orderAt;
    k.orderX = n.orderX;
    k.orderZ = n.orderZ;
    k.orderFromFix = n.fromFix;
    k.fix = n.fix;
    if (callsMade.count !== this.callSeen) {
      this.callSeen = callsMade.count;
      this.callAt = now;
    }
    k.call = callsMade.last;
    k.callAge = now - this.callAt;
    this.fillGunner(p);
  }

  /** The gunner's side of the probe (F4.5b): the sight, the turret, the loading, the shots and a firing line's boards. */
  private fillGunner(p: TrainingProbe): void {
    p.atSight = seating.atSight;
    const t = turretState();
    p.turretDeg = t.yaw * DEG;
    p.twist = t.twist / POWER_GRIP.max;
    p.crankTurns += angleDelta(t.crank, this.lastCrank) / (2 * Math.PI);
    this.lastCrank = t.crank;
    // The laying sums only while a gunner's lesson is on.
    const laying = this.run.phase === 'on' && this.run.lesson?.course === 'gunner';
    for (let i = 0; i < PROBE_BOARDS; i++) {
      const known = laying && boardError(i, this.error);
      p.across[i] = known ? this.error.across : Number.NaN;
      p.up[i] = known ? this.error.up : Number.NaN;
    }
    const l = loadingShown();
    let inHand = false;
    if (l) for (let i = 0; i < l.shells.length; i++) inHand ||= l.shells[i].place === 'hand';
    p.shellInHand = inHand;
    p.inBreech = l != null && l.breechShell >= 0;
    p.rammed = l?.rammed ?? false;
    p.loaded = l?.loaded ?? false;
    p.round = loadedRound() ?? '';
    // Each shot decided on this page is a new record (the host's own, or its word on a guest).
    const shot = lastShot();
    if (shot !== null && shot !== this.lastShotSeen) {
      this.lastShotSeen = shot;
      p.shots++;
      if (shot.counted >= 0) p.hits++;
      p.lastRound = shot.ammo;
      p.lastCounted = shot.counted;
    }
    const run = shownRun();
    p.boardsDown = run.mode === 'line' && run.phase === 'running' ? boardsDown(run, lineFor(run.laps)) : 0;
  }

  /** The lesson's setup: once its settings have reached the drive, the map, seat and tank; then the first step once all are in place. */
  private setUp(now: number): void {
    const lesson = this.run.lesson!;
    const setup = lesson.setup;
    if (this.setupAt >= 0 && now >= this.setupAt) {
      this.setupAt = -1;
      needMap(setup.map, () => {
        if (this.run.lesson !== lesson) return;
        seating.ask(setup.seat);
        if (setup.place === 'line') practiseLine(0);
        else if (setup.place === 'start' && setup.engine === 'off') stopEngine();
        else if (setup.place === 'start') resetTank('warm');
        else goToObstacle(setup.place);
        if (setup.place === 'start' && setup.heading !== undefined) placeTank(activeMap().start.x, activeMap().start.z, setup.heading);
        drive.parkingBrake = setup.parkingBrake;
        setGear(NEUTRAL);
        this.placedAt = this.time;
      });
    }
    const p = this.probe;
    if (this.placedAt < 0 || now < this.placedAt + READY_SECONDS) return;
    if (p.seat !== setup.seat || p.map !== setup.map || p.switching) return;
    if (setup.seat === 'gunner') {
      if (this.readiedAt < 0) {
        this.readyTheGun();
        this.readiedAt = now;
      }
      if (now < this.readiedAt + SETTLE_SECONDS) return;
    }
    this.run.begin(p, now);
    this.afterStep();
  }

  /**
   * A gunner's lesson begins with the gun as Practice → Load and fire leaves
   * it: the turret forward, every shell in the rack and the breech open,
   * and the mixed rack, whose rows the steps name (the player's own rack
   * is put back when the lesson ends). In the gunner's seat this page lays
   * and loads.
   */
  private readyTheGun(): void {
    turretForward();
    resetLoading();
    const rack = ammoRack();
    if (rack !== 'mixed') {
      this.rackBefore ??= rack;
      setAmmoRack('mixed');
    }
  }

  /** A step's enter: its settings first, then (once the drive has them) its engine, heat and lever. */
  private enter(now: number): void {
    const step = this.run.lesson!.steps[this.run.pendingEnter];
    const e: StepEnter = step.enter ?? {};
    if (this.enterAt < 0) {
      if (e.settings) this.applySettings(e.settings);
      this.enterAt = now + SETTLE_SECONDS;
      return;
    }
    if (now < this.enterAt) return;
    this.enterAt = -1;
    if (e.engine === 'off') stopEngine();
    else if (e.engine === 'warm') resetTank('warm');
    if (e.heat) setEngineHeat(e.heat);
    if (e.lever !== undefined) setGear(e.lever);
    this.run.entered(this.probe, now);
  }

  /** After a step is ticked off or skipped: a finished lesson is recorded and its settings put back. */
  private afterStep(): void {
    const run = this.run;
    if (run.phase !== 'done' || !run.lesson) return;
    this.done.add(run.lesson.id);
    this.save();
    this.putBack();
    console.info(`[Training] ${run.lesson.id} done in ${run.seconds.toFixed(1)} s, ${run.skipped} skipped`);
  }

  private applySettings(values: Partial<Record<TrialKey, string>>): void {
    for (const [key, value] of Object.entries(values) as [TrialKey, string][]) {
      const item = liveItem(key);
      if (item && settingNow(key) !== value) changeSetting(item, value);
    }
  }

  /** The settings the lesson tried, and the rack, back as the player had them. */
  private putBack(): void {
    for (const [key, value] of this.restore) {
      const item = liveItem(key);
      if (item && settingNow(key) !== value) changeSetting(item, value);
    }
    this.restore.clear();
    if (this.rackBefore !== null) {
      setAmmoRack(this.rackBefore);
      this.rackBefore = null;
    }
  }

  private save(): void {
    try {
      localStorage.setItem(TRAINING_PROGRESS_KEY, writeProgress(this.done));
    } catch {
      // Private browsing.
    }
  }

  /** The board's lines, built again only when the step, its hint or its why changes. */
  private updateBoard(now: number): void {
    const run = this.run;
    const fresh = whyShowing(run, now);
    const state = run.phase === 'idle' ? -1 : run.v * 4 + (run.hinting(now) ? 1 : 0) + (fresh ? 2 : 0);
    if (state === this.boardState) return;
    this.boardState = state;
    const choice = run.lesson?.choice ? (liveItem(run.lesson.choice)?.label ?? '') : '';
    this.board = trainingBoard(run, now, choice);
    this.boardV++;
  }

  /** The arrow over the step's control, bobbing, its tag turned to where the player's head was as the step began. */
  private updateMarker(now: number): void {
    const step = this.run.step;
    const marker = this.marker;
    // An eye at the gunsight: the arrow would hang in front of it.
    if (!step || !step.target || this.run.pendingEnter >= 0 || seating.atSight) {
      marker.visible = false;
      this.tagStep = -2;
      this.looking = false;
      return;
    }
    const key = this.run.v;
    if (key !== this.tagStep) {
      this.tagStep = key;
      this.markerControl = 'control' in step.target ? findControl(step.target.control) : null;
      this.markerTarget = 'object' in step.target ? (this.world.scene.getObjectByName(step.target.object) ?? null) : null;
      this.targetMiddle.set(0, 0, 0);
      const target = this.markerTarget;
      if (target instanceof Mesh) {
        if (target.geometry.boundingSphere === null) target.geometry.computeBoundingSphere();
        this.targetMiddle.copy(target.geometry.boundingSphere!.center);
      }
      this.drawTag(step.do);
      this.player.head.getWorldPosition(this.head);
    }
    const at = this.at;
    const control = this.markerControl;
    if (control) {
      const h = control.mech.handle(1, this.handle);
      control.frame.updateWorldMatrix(true, false);
      at.set(h[0], h[1], h[2]).applyMatrix4(control.frame.matrixWorld);
    } else if (this.markerTarget) {
      this.markerTarget.updateWorldMatrix(true, false);
      at.copy(this.targetMiddle).applyMatrix4(this.markerTarget.matrixWorld);
    } else {
      marker.visible = false;
      this.looking = false;
      return;
    }
    // Looking at it: the head's forward within LOOK_CONE of the way to its middle.
    const vr = this.world.visibilityState.peek() !== VisibilityState.NonImmersive;
    const head = vr ? this.player.head : this.camera;
    head.updateWorldMatrix(true, false);
    this.eye.setFromMatrixPosition(head.matrixWorld);
    const e = head.matrixWorld.elements;
    this.forward.set(-e[8], -e[9], -e[10]).normalize();
    this.eye.subVectors(at, this.eye).normalize();
    this.looking = this.forward.dot(this.eye) >= Math.cos(LOOK_CONE);
    const lift = 'object' in step.target ? (step.target.lift ?? 0) : 0;
    marker.visible = true;
    marker.position.set(at.x, at.y + lift + MARKER.above + MARKER.bob * (0.5 + 0.5 * Math.sin(now * 5)), at.z);
    marker.rotation.set(0, Math.atan2(this.head.x - at.x, this.head.z - at.z), 0);
  }

  /** The tag: the step's words on amber-edged dark paper, in up to two lines. */
  private drawTag(text: string): void {
    const ctx = this.tag;
    const [w, h] = TAG_PIXELS;
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = 'rgba(24, 20, 12, 0.9)';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#ffb020';
    ctx.lineWidth = 6;
    ctx.strokeRect(3, 3, w - 6, h - 6);
    ctx.fillStyle = '#fff4d8';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '600 40px sans-serif';
    const words = text.split(' ');
    const lines: string[] = [];
    let line = '';
    for (const word of words) {
      const next = line ? `${line} ${word}` : word;
      if (line && ctx.measureText(next).width > w - 40) {
        lines.push(line);
        line = word;
      } else {
        line = next;
      }
    }
    if (line) lines.push(line);
    const shown = lines.slice(0, 2);
    shown.forEach((l, i) => ctx.fillText(l, w / 2, h / 2 + (i - (shown.length - 1) / 2) * 50, w - 30));
    this.tagTexture.needsUpdate = true;
  }
}

/** The Training page's lesson buttons: `menu-lesson-<id>`. */
export const LESSON_BUTTON_IDS: readonly string[] = LESSONS.map((l) => `menu-lesson-${l.id}`);
