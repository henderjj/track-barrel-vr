import {
  CanvasTexture,
  createSystem,
  Mesh,
  MeshBasicMaterial,
  type Object3D,
  Quaternion,
  SRGBColorSpace,
  Vector3,
  VisibilityState,
} from '@iwsdk/core';
import { shellGeometry } from '../scene-assets/loading.scene-asset.js';
import { createTrainingMarker } from '../scene-assets/training-marker.scene-asset.js';
import { changeSetting, LIVE_ITEMS } from '../live-settings.js';
import { settings } from '../settings.js';
import { type RackChoice } from '../sim/ammo.js';
import { boardsDown, lineFor } from '../sim/biathlon.js';
import { gunBearing } from '../sim/compass.js';
import { gunNear } from '../sim/enemy-guns.js';
import { frameDelta } from '../sim/frame-clock.js';
import { NEUTRAL, realControls } from '../sim/gearbox.js';
import { createSightError } from '../sim/gunsight.js';
import { BORE, BREECH_MOUTH, gunDirToTurret, gunToTurret, SHELL_LENGTH, type Vec3 } from '../sim/loading.js';
import { POWER_GRIP } from '../sim/turret.js';
import {
  angleDelta,
  CHOICE_HELP,
  COURSE_NAMES,
  createProbe,
  createShared,
  type Lesson,
  lessonById,
  LESSONS,
  MARKER,
  nextLesson,
  partFor,
  PROBE_BOARDS,
  readProgress,
  readShared,
  type StepEnter,
  type StepPart,
  TAG_PIXELS,
  type TrainingBoard,
  type TrainingProbe,
  type TrainingShared,
  trainingBoard,
  TrainingRun,
  type TrialKey,
  whyShowing,
  writeProgress,
} from '../sim/training.js';
import { LOOK_CONE } from '../sim/training-commander.js';
import { DRILL_GUN, DRILL_KNOCK_OUT } from '../sim/training-crew.js';
import { voiceHush } from '../sim/commander-voice.js';
import { activeMap } from '../sim/maps/active-map.js';
import { shownScenario } from './combat-system.js';
import { playTrainingCue } from './commander-voice-system.js';
import { goToObstacle } from './course-system.js';
import { botDrill, callsMade } from './crew-bot-system.js';
import { damageState, repairTank, setKnockOut } from './damage-system.js';
import { drive, placeTank, resetTank, setEngineHeat, setGear, shownDriverControls, tankState } from './drive-system.js';
import { enemyShared, enemyShotsFired, enemyView, meetGun, startEnemies } from './enemy-system.js';
import { lastShot, type ShotRecord } from './firing-system.js';
import { signQuiet } from './floating-sign.js';
import { buzz } from './haptics.js';
import { hatchOpen } from './hatch-system.js';
import { ammoRack, loadedRound, loadingShown, resetLoading, setAmmoRack } from './loading-system.js';
import { mapCaseNow } from './map-case-system.js';
import { needMap } from './map-need.js';
import { mapShown, mapSwitching } from './map-system.js';
import { findControl } from './mechanism-system.js';
import { netLink } from './net-system.js';
import { navTouchesNow } from './navigator-system.js';
import { periscopeAngleNow, periscopeStats } from './periscope-system.js';
import { practiseLine, shownRun, startRun, stopRun } from './range-run-system.js';
import { seating } from './seating.js';
import { boardError } from './sight-system.js';
import { drawPad, TAG_INK, wrapText } from './training-pictures.js';
import { turretForward, turretState } from './turret-system.js';

/** Where this player's lessons done are kept between visits. */
export const TRAINING_PROGRESS_KEY = 'track-barrel.training';

/** After a setup or a step's settings change, wait this long for the drive to take them before moving the tank, s. */
const SETTLE_SECONDS = 0.15;
/**
 * The ghost shell showing how to load (TrainingStep.ghost): its colour and
 * how see-through at most; how long it fades in or out, takes across from
 * the rack, waits at the mouth and slides home, s; how high it arcs on the
 * way across and how far behind the mouth its nose waits, m; and how often
 * a carry or a ram starts again, s.
 */
const GHOST = {
  color: 0xffd070,
  opacity: 0.4,
  fade: 0.3,
  across: 1.1,
  pause: 0.3,
  home: 0.6,
  arc: 0.08,
  gap: 0.03,
  carryLoop: 3.4,
  ramLoop: 2.2,
} as const;
/** The shell model's nose, -Z (createShell). */
const GHOST_NOSE = new Vector3(0, 0, -1);

/** Eased 0 to 1, slow at each end. */
function smooth(k: number): number {
  return k * k * (3 - 2 * k);
}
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

const EMPTY: ReadonlySet<string> = new Set();

/** A setting a lesson tries and offers to choose: a live setting's (the Settings page's Tank tab), as the Training pages show it. */
export interface TrialItem {
  key: TrialKey;
  label: string;
  options: readonly (readonly [value: string, label: string])[];
  /** The value in effect, as an option spells it. */
  current(): string;
  /** One line on what option `value` means (CHOICE_HELP), for the choice's buttons. */
  help(value: string): string;
}

const TRIAL_ITEMS: ReadonlyMap<TrialKey, TrialItem> = new Map<TrialKey, TrialItem>(
  LIVE_ITEMS.filter((i) => i.key in CHOICE_HELP).map(
    (i) =>
      [
        i.key as TrialKey,
        {
          key: i.key as TrialKey,
          label: i.label,
          options: i.options,
          current: () => i.current(settings),
          help: (v: string) => CHOICE_HELP[i.key as TrialKey][v] ?? '',
        },
      ] as const,
  ),
);

function trialItem(key: TrialKey): TrialItem | undefined {
  return TRIAL_ITEMS.get(key);
}

/** The setting `key` as the menu spells it now. */
function settingNow(key: TrialKey): string {
  return trialItem(key)?.current() ?? '';
}

/** Set `key` to `value`: a live setting changed as its menu row does. */
function setTrial(key: TrialKey, value: string): void {
  const item = LIVE_ITEMS.find((i) => i.key === key);
  if (item) changeSetting(item, value);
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

/** Start lesson `id` (the Training pages' buttons). A crew drill is the host's: a guest asks. */
export function startLesson(id: string): void {
  const lesson = lessonById(id);
  if (lesson) active?.ask(lesson);
}

/** The menu's Next lesson: the first not yet done (or the first of all). */
export function startNextLesson(): void {
  if (active) active.ask(nextLesson(active.done) ?? LESSONS[0]);
}

/** The lesson on (or just done) again from its start. */
export function restartLesson(): void {
  const lesson = active?.run.lesson;
  if (lesson) active?.ask(lesson);
}

/** The lesson after the one on (or just done) in course order, or null at the end. */
export function lessonAfter(): Lesson | null {
  const lesson = active?.run.lesson ?? active?.offered;
  if (!lesson) return null;
  return LESSONS[LESSONS.indexOf(lesson) + 1] ?? null;
}

export function skipStep(): void {
  active?.askSkip();
}

export function stopLesson(): void {
  active?.askStop();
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
 * The setting the Training pages offer to choose now: the lesson on's, or
 * the one just finished's (null when none). The menu shows its row.
 */
export function trainingChoice(): TrialItem | null {
  const lesson = active?.offered;
  return lesson?.choice ? (trialItem(lesson.choice) ?? null) : null;
}

/** The lesson on teaches the menu's Calls (C4) or is a crew drill: the field menu shows the Calls while it is, even alone. */
export function trainingWantsCalls(): boolean {
  const run = active?.run;
  return !!(run?.lesson?.calls || run?.lesson?.crew) && (run.phase === 'setup' || run.phase === 'on');
}

/** The lesson on (setting up or under way) on this page, or ''. */
export function shownLesson(): string {
  const run = active?.run;
  return run && (run.phase === 'setup' || run.phase === 'on') ? (run.lesson?.id ?? '') : '';
}

/**
 * The lesson just finished on this page, its title, its time line and
 * whether it failed, and how many lessons have ended so far (the start
 * screen's lesson-done page opens on a new one); null with none done.
 */
export function lessonEnd(): { lesson: Lesson; time: string; failed: boolean; ends: number } | null {
  const a = active;
  const run = a?.run;
  if (!a || !run?.lesson || run.phase !== 'done') return null;
  return { lesson: run.lesson, time: a.board?.note?.text ?? '', failed: run.failed !== '', ends: a.ends };
}

/** How many lessons have ended on this page (done or failed): a new one opens the lesson-done page. */
export function lessonEnds(): number {
  return active?.ends ?? 0;
}

/**
 * Choose option `i` of the setting the Training pages offer: kept as the
 * player's own, so a lesson still on puts this back when it ends rather
 * than what they had before.
 */
export function chooseTrainingSetting(i: number): void {
  const item = trainingChoice();
  const option = item?.options[i];
  if (!item || !option) return;
  setTrial(item.key, option[0]);
  active?.chosen(item.key, option[0]);
}

/** The choices a player has made that the lessons are about, for the Training page's "Your tank" line. */
export function yourTankLine(): string {
  const parts: string[] = [];
  for (const key of ['engine', 'gearbox', 'hullmark', 'card', 'mapnav'] as TrialKey[]) {
    const item = trialItem(key);
    if (!item) continue;
    const value = item.current();
    // Its option's name up to any colon: Map orders' "Easy: 1 touch" as "Easy".
    const label = (item.options.find((o) => o[0] === value)?.[1] ?? value).split(':')[0];
    parts.push(`${item.label}: ${label}`);
  }
  return `Your tank: ${parts.join(', ')}`;
}

/**
 * How far the step on now is towards done for the crew board's bar (0 to
 * 1, -1 none) and whether a step was just done (the bar full and green).
 */
export function trainingBar(): { fill: number; done: boolean } {
  return active?.bar ?? NO_BAR;
}
const NO_BAR = { fill: -1, done: false };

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
    failed: string;
    done: string[];
    board: TrainingBoard | null;
    marker: { shown: boolean; at: number[] };
    /** The ghost shell showing how to load: drawn now, and where (world). */
    ghost: { shown: boolean; at: number[] };
    /** How far the step is towards done (-1 none), and what the player is doing wrong as shown. */
    progress: number;
    wrong: string;
    /** Chimes played, and `training` events sent and followed (a crew drill's, host to guest). */
    cues: number;
    sent: number;
    followed: number;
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

/** A crew drill's state goes to the guest on every change, and at least this often, s. */
const SHARE_EVERY = 2;
/** What the player is doing wrong shows once it has held this long, and stays at least this long, s: a passing wobble doesn't flash red. */
const WRONG_AFTER = 0.4;
const WRONG_STAYS = 1.5;
/** The low "wrong" note plays at most this often, s. */
const WRONG_CUE_EVERY = 5;

/**
 * The training path (F4.5, docs/training.md): runs one lesson at a time on
 * this page. It sets the lesson up (the map, the seat, the tank, the engine
 * and the settings it begins with) through the Practice shortcuts' own
 * calls, so a guest's setup asks the host as theirs do; fills a probe from
 * what this page shows each frame and ticks the steps off from it; points
 * an amber arrow at each step's control with a tag showing the step, the
 * controller's picture and a progress bar; chimes and buzzes as each step
 * is done; quiets every pop-up the lesson isn't about; and puts the lesson
 * on the crew board in its own layout. The settings a lesson tries are set
 * back to the player's own when it ends, and the Training pages then offer
 * the lesson's choice.
 *
 * The crew drills (F4.5d) are the host's: it runs them and tells the guest
 * (the reliable `training` event), whose page shows the host's step; a
 * guest's Start, Skip and Stop ask the host (`training-ask`). Alone, the AI
 * crewmate takes the other seat.
 */
export class TrainingSystem extends createSystem({}) {
  readonly run = new TrainingRun();
  readonly probe = createProbe();
  done = new Set<string>();
  board: TrainingBoard | null = null;
  boardV = 0;
  /** The lesson whose choice the Training page offers: the one on, or the one just done. */
  offered: Lesson | null = null;
  /** Lessons ended on this page (done or failed). */
  ends = 0;
  /** The crew board's bar: the step's progress, and a step just done. */
  readonly bar = { fill: -1, done: false };
  private time = 0;
  /** The settings to put back when the lesson ends, as the player had them. */
  private restore = new Map<TrialKey, string>();
  /** Setup: when to move the tank, and when it was placed (-1 not yet). */
  private setupAt = -1;
  private placedAt = -1;
  /** A gunner's lesson: when the gun was readied (-1 not yet); the first step waits a moment after, so it isn't ticked off by the gun as it was. */
  private readiedAt = -1;
  /** The gearbox drives by the accelerator (Stick shift, Clutch): steps with a `manual` part say that instead. */
  private get manual(): boolean {
    return realControls(this.probe.mode);
  }

  /** A step's enter: when to apply its engine and lever (after its settings). */
  private enterAt = -1;
  /** What the board was last built from. */
  private boardRun = -1;
  private boardHint = false;
  private boardWhy = false;
  private boardWrong = '';
  private boardHits = -1;
  private marker!: Mesh;
  /** The ghost shell (TrainingStep.ghost), the rack shell it starts from and that shell's place in the rack (turret space), kept from when its step began. */
  private ghost!: Mesh;
  private ghostMaterial!: MeshBasicMaterial;
  private ghostShell: Object3D | null = null;
  private ghostFor = -1;
  private ghostName = '';
  private ghostLesson: Lesson | null = null;
  private ghostShown = false;
  private readonly ghostRackAt = new Vector3();
  private readonly ghostRackTurn = new Quaternion();
  private readonly ghostAt = new Vector3();
  private readonly ghostTurn = new Quaternion();
  private readonly ghostAxis = new Vector3();
  private readonly ghostWorld = new Quaternion();
  private readonly ghostMouth: Vec3 = [0, 0, 0];
  private readonly ghostBore: Vec3 = [0, 0, 0];
  private tag!: CanvasRenderingContext2D;
  private tagTexture!: CanvasTexture;
  private tagRun = -2;
  private tagWrong = '';
  private barBack!: Object3D;
  private barFill!: Object3D;
  private barMaterial!: MeshBasicMaterial;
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
  /** The enemy gun's place from the tank (the crew drills'). */
  private foeAt: [number, number] = [0, 0];
  /** What the player is doing wrong: as the step says now, when that began, as shown and since when, and the last "wrong" note. */
  private wrongRaw = '';
  private wrongSince = 0;
  private wrongShown = '';
  private wrongShownAt = 0;
  private wrongCueAt = -Infinity;
  /** The chime's: the last step done and the phase as last seen, and the skips. */
  private cueDone = -1;
  private cuePhase = 'idle';
  private cueSkipped = 0;
  private cueLesson: Lesson | null = null;
  private cues = 0;
  /** A crew drill shared (the host's): the run's version and when it was last sent, a guest there; and the guest's: events followed. */
  private shared: TrainingShared = createShared();
  private sharedV = -1;
  private sharedAt = -Infinity;
  private sharing = false;
  private wasConnected = false;
  private sent = 0;
  private followed = 0;
  /** A crew drill set up with the enemy (X2) or the range run (X1): put them away when it ends. */
  private fought = false;
  private ran = false;
  /** The lesson whose signs float (signQuiet.allow). */
  private quietFor: Lesson | null = null;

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
    this.barBack = this.marker.getObjectByName('Training Bar')!;
    this.barFill = this.marker.getObjectByName('Training Bar Fill')!;
    this.barMaterial = (this.barFill as Mesh).material as MeshBasicMaterial;
    this.world.createTransformEntity(this.marker);
    // See-through and drawn over nothing it hides: one mesh, the shells' own geometry.
    this.ghostMaterial = new MeshBasicMaterial({ color: GHOST.color, transparent: true, opacity: 0, depthWrite: false });
    this.ghost = new Mesh(shellGeometry('ap'), this.ghostMaterial);
    this.ghost.name = 'Training Ghost Shell';
    this.ghost.visible = false;
    this.world.createTransformEntity(this.ghost);

    netLink.events.set('training', (e) => this.onShared(e));
    netLink.events.set('training-ask', (e) => {
      if (!netLink.isHost) return;
      if (typeof e.start === 'string') {
        const lesson = lessonById(e.start);
        if (lesson?.crew) this.start(lesson);
      } else if (e.skip === true && this.run.lesson?.crew) this.skip();
      else if (e.stop === true && this.run.lesson?.crew) this.stop();
    });

    const debug: TrainingDebug = {
      state: () => {
        const run = this.run;
        const step = run.step;
        const target = step ? partFor(step, seating.mine, this.manual).target : null;
        return {
          lesson: run.lesson?.id ?? '',
          phase: run.phase,
          step: run.index,
          steps: run.lesson?.steps.length ?? 0,
          do: step ? partFor(step, seating.mine, this.manual).do : '',
          target: target ? ('control' in target ? target.control : target.object) : '',
          hinting: run.hinting(this.time),
          entering: run.pendingEnter >= 0,
          resting: run.resting,
          skipped: run.skipped,
          seconds: run.seconds,
          failed: run.failed,
          done: [...this.done],
          board: this.board,
          marker: { shown: this.marker.visible, at: this.marker.position.toArray() },
          ghost: { shown: this.ghost.visible, at: this.ghost.position.toArray() },
          progress: this.bar.fill,
          wrong: this.wrongShown,
          cues: this.cues,
          sent: this.sent,
          followed: this.followed,
          probe: { ...this.probe, crew: { ...this.probe.crew } },
        };
      },
      start: (id) => startLesson(id),
      next: () => startNextLesson(),
      skip: () => this.askSkip(),
      stop: () => this.askStop(),
      clear: () => {
        this.done.clear();
        this.save();
      },
      lessons: () =>
        LESSONS.map((l) => ({ id: l.id, course: COURSE_NAMES[l.course], title: l.title, steps: l.steps.length, choice: l.choice ?? '' })),
    };
    (window as unknown as { __training: TrainingDebug }).__training = debug;
    this.cleanupFuncs.push(
      () => netLink.events.delete('training'),
      () => netLink.events.delete('training-ask'),
      () => {
        voiceHush.signs = false;
        signQuiet.on = false;
        botDrill.hold = false;
        seating.aiOn = false;
        if (active === this) active = null;
      },
    );
  }

  /** Start `lesson`: a crew drill on a guest's page asks the host, who runs it for both. */
  ask(lesson: Lesson): void {
    if (lesson.crew && netLink.connected && !netLink.isHost) {
      const event = { t: 'training-ask', start: lesson.id };
      netLink.sendEvent(event);
      return;
    }
    this.start(lesson);
  }

  askSkip(): void {
    if (this.following()) {
      const event = { t: 'training-ask', skip: true };
      netLink.sendEvent(event);
      return;
    }
    this.skip();
  }

  askStop(): void {
    if (this.following()) {
      const event = { t: 'training-ask', stop: true };
      netLink.sendEvent(event);
      return;
    }
    this.stop();
  }

  /** This page shows a crew drill the host runs. */
  private following(): boolean {
    return !!this.run.lesson?.crew && netLink.connected && !netLink.isHost;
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
    else this.putAway();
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
    const head = lesson && run.phase === 'done' ? `${lesson.title} ${run.failed ? 'stopped' : 'done'}. ` : '';
    if (done.length === 0) return `${head}Pick a lesson, or Next lesson to start at the beginning`;
    return `${head}Done: ${done.join(', ')}.${next ? ` Next: ${next.title}` : ' Every lesson done'}`;
  }

  update(iwsdkDelta: number, time: number): void {
    const delta = frameDelta(iwsdkDelta, time);
    this.time += Math.min(delta, 0.25);
    const now = this.time;
    this.fillProbe();
    const run = this.run;
    const on = run.phase === 'setup' || run.phase === 'on';
    const crew = on && !!run.lesson?.crew;
    // A lesson is for one player: the AI crewmate steps out while one is on (docs/ai-crewmate.md); a crew drill alone brings it in.
    seating.aiOff = on && !crew;
    seating.aiOn = crew;
    if (this.following()) {
      // A crew drill the host runs: its step comes with the `training` event.
    } else {
      if (run.phase === 'setup') this.setUp(now);
      if (run.phase === 'on') {
        if (run.pendingEnter >= 0) this.enter(now);
        else if (run.update(this.probe, now)) this.afterStep();
        else this.aiStep(now);
      }
    }
    // The AI gunner holds its fire except on a step where the gun fires.
    const step = run.step;
    botDrill.hold = crew && !step?.fire;
    // The commander leaves the driver's and turret's signs to the lesson's own steps; every pop-up the lesson isn't about is quiet.
    voiceHush.signs = on;
    signQuiet.on = on;
    if (run.lesson !== this.quietFor) {
      this.quietFor = run.lesson;
      // oxlint-disable-next-line house/no-update-allocation -- only as a lesson starts or ends
      signQuiet.allow = run.lesson?.signs ? new Set(run.lesson.signs) : EMPTY;
    }
    this.share(now);
    this.updateFeedback(now);
    this.updateBoard(now);
    this.updateMarker(now);
    this.updateGhost(now);
  }

  /** The host: a crew drill's state to the guest, on every change and every SHARE_EVERY s; idle once it stops. */
  private share(now: number): void {
    const run = this.run;
    const crew = !!run.lesson?.crew && run.phase !== 'idle';
    if (!netLink.connected || !netLink.isHost) {
      this.sharing = false;
      this.wasConnected = netLink.connected;
      return;
    }
    const joined = !this.wasConnected;
    this.wasConnected = true;
    if (!crew && !this.sharing) return;
    if (!joined && run.v === this.sharedV && now - this.sharedAt < SHARE_EVERY && crew === this.sharing) return;
    this.sharing = crew;
    this.sharedV = run.v;
    this.sharedAt = now;
    run.share(now, this.shared);
    const s = this.shared;
    const event = {
      t: 'training',
      id: crew ? s.id : '',
      phase: crew ? s.phase : 'idle',
      index: s.index,
      lastDone: s.lastDone,
      restLeft: s.restLeft,
      skipped: s.skipped,
      failed: s.failed,
      seconds: s.seconds,
    };
    netLink.sendEvent(event);
    this.sent++;
  }

  /** The guest: the host's crew drill, shown here as it is there. */
  private onShared(e: Record<string, unknown>): void {
    if (netLink.isHost) return;
    const s = readShared(e);
    if (!s) return;
    this.followed++;
    const run = this.run;
    if (s.id === '' || s.phase === 'idle') {
      if (run.lesson?.crew) {
        run.stop();
        this.offered = null;
      }
      return;
    }
    const lesson = lessonById(s.id)!;
    if (run.lesson !== lesson) this.offered = lesson;
    const was = run.phase;
    run.follow(lesson, s, this.probe, this.time);
    if (was !== 'done' && run.phase === 'done') this.lessonEnded();
  }

  /**
   * A crew drill's step for the AI crewmate's seat that it can't do (smoke
   * on a call) moves on by itself, as does a step it holds the seat for
   * while the lesson waits on it longer than its hint's time.
   */
  private aiStep(now: number): void {
    const run = this.run;
    const step = run.step;
    if (!seating.ai || !run.lesson?.crew || !step?.by || step.by === seating.mine || run.pendingEnter >= 0) return;
    if (step.aiSkip || run.hinting(now)) {
      run.pass(this.probe, now);
      this.afterStep();
    }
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
    this.fillCrew(p);
  }

  /** The crew drills' (F4.5d): the tank's place, the range run, the enemy gun and the damage, as this page shows them (the enemy's look is the host's). */
  private fillCrew(p: TrainingProbe): void {
    const c = p.crew;
    const s = tankState();
    c.x = s.x;
    c.z = s.z;
    const r = shownRun();
    const range = r.mode === 'range';
    c.runOn = range && r.phase === 'running';
    c.runDone = range && r.phase === 'done';
    let hits = 0;
    if (range && r.phase !== 'idle') for (let i = 0; i < 3; i++) if ((r.hitAt[i] ?? -1) >= 0) hits |= 1 << i;
    c.runHits = hits;
    const e = enemyShared();
    c.foeAlive = e.on && !!e.present[DRILL_GUN] && !!e.alive[DRILL_GUN];
    c.foeSees = c.foeAlive && enemyView(DRILL_GUN) !== 'none';
    if (c.foeAlive) {
      gunNear(DRILL_GUN, s.x, s.z, this.foeAt);
      const off = Math.atan2(-(this.foeAt[0] - s.x), -(this.foeAt[1] - s.z)) - s.heading;
      c.foeOff = angleDelta(off, seating.turretYaw);
    } else {
      c.foeOff = Math.PI;
    }
    c.foeShots = enemyShotsFired();
    const d = damageState();
    c.hitsTaken = d.hits;
    c.knockedOut = d.out;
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
        // Only a change of seat: asking for the seat already taken sits the player down afresh, turning their view.
        if (setup.seat !== 'any' && seating.mine !== setup.seat) seating.ask(setup.seat);
        if (setup.place === 'line') practiseLine(0);
        else if (setup.place === 'run') this.setUpRun();
        else if (setup.place === 'gun') this.setUpGun();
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
    if ((setup.seat !== 'any' && p.seat !== setup.seat) || p.map !== setup.map || p.switching) return;
    if (setup.seat === 'gunner' || lesson.crew) {
      if (this.readiedAt < 0) {
        this.readyTheGun();
        this.readiedAt = now;
      }
      if (now < this.readiedAt + SETTLE_SECONDS) return;
    }
    this.run.begin(p, now);
    this.afterStep();
  }

  /** Range run together (X1): the range run started, the tank at its start with the clock counting in. */
  private setUpRun(): void {
    resetTank('warm');
    startRun();
    this.ran = true;
  }

  /** Under fire (X2): the tank mended, lasting DRILL_KNOCK_OUT hits through, parked where gun A first sees it, the gun firing. */
  private setUpGun(): void {
    repairTank();
    setKnockOut(DRILL_KNOCK_OUT);
    meetGun(DRILL_GUN);
    this.fought = true;
  }

  /** A crew drill's range run or fight put away, the tank mended and the knock-out back to the Battle tab's. */
  private putAway(): void {
    if (this.ran) {
      this.ran = false;
      stopRun();
    }
    if (this.fought) {
      this.fought = false;
      startEnemies(false);
      repairTank();
      setKnockOut(shownScenario().tune.knockOut);
    }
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
    // A crew drill's guest page leaves the rack to the host's word.
    if (this.following()) return;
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
    this.putBack();
    this.lessonEnded();
    console.info(`[Training] ${run.lesson.id} ${run.failed || 'done'} in ${run.seconds.toFixed(1)} s, ${run.skipped} skipped`);
  }

  /** A lesson ended on this page: recorded as done unless it failed; the lesson-done page opens on it. */
  private lessonEnded(): void {
    const run = this.run;
    if (!run.lesson) return;
    if (!run.failed) {
      this.done.add(run.lesson.id);
      this.save();
    }
    this.ends++;
  }

  private applySettings(values: Partial<Record<TrialKey, string>>): void {
    for (const [key, value] of Object.entries(values) as [TrialKey, string][]) if (settingNow(key) !== value) setTrial(key, value);
  }

  /** The settings the lesson tried, and the rack, back as the player had them. */
  private putBack(): void {
    // A guest following a crew drill tried nothing itself: the host puts its own back.
    if (!this.following()) for (const [key, value] of this.restore) if (settingNow(key) !== value) setTrial(key, value);
    this.restore.clear();
    this.putAway();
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

  /**
   * The feedback as the step goes: what the player is doing wrong (shown
   * once it holds WRONG_AFTER, kept WRONG_STAYS, with a low note now and
   * then), the step's progress for the bars, and a chime and a light buzz
   * of both controllers as each step is done (a rising one for the lesson).
   */
  private updateFeedback(now: number): void {
    const run = this.run;
    const raw = run.phase === 'on' ? run.wrong(this.probe, now) : '';
    if (raw !== this.wrongRaw) {
      this.wrongRaw = raw;
      this.wrongSince = now;
    }
    if (raw !== '' && raw !== this.wrongShown && now - this.wrongSince >= WRONG_AFTER) {
      this.wrongShown = raw;
      this.wrongShownAt = now;
      if (now - this.wrongCueAt >= WRONG_CUE_EVERY) {
        this.wrongCueAt = now;
        this.cue('wrong');
      }
    } else if (raw === '' && this.wrongShown !== '' && (now - this.wrongShownAt >= WRONG_STAYS || !run.step)) {
      this.wrongShown = '';
    }
    this.bar.fill = run.phase === 'on' ? run.progress(this.probe, now) : -1;
    this.bar.done = run.resting;
    // A step done: its chime (not for a skip), and the lesson's when it ends.
    if (run.lesson !== this.cueLesson) {
      this.cueLesson = run.lesson;
      this.cueDone = run.lastDone;
      this.cuePhase = run.phase;
      this.cueSkipped = run.skipped;
      return;
    }
    const skipped = run.skipped !== this.cueSkipped;
    if (run.phase === 'done' && this.cuePhase !== 'done') this.cue(run.failed ? 'wrong' : 'lesson');
    else if (run.lastDone !== this.cueDone && run.lastDone >= 0 && !skipped && run.phase === 'on') this.cue('step');
    this.cueDone = run.lastDone;
    this.cuePhase = run.phase;
    this.cueSkipped = run.skipped;
  }

  private cue(kind: 'step' | 'lesson' | 'wrong'): void {
    this.cues++;
    playTrainingCue(kind);
    if (kind === 'wrong') return;
    const pads = this.input.xr.gamepads;
    const strength = kind === 'lesson' ? 0.5 : 0.3;
    buzz(pads.left?.gamepad, 'left', strength, 40);
    buzz(pads.right?.gamepad, 'right', strength, 40);
  }

  /** The board, built again only when the step, its hint, its why, what is wrong or the hits change. */
  private updateBoard(now: number): void {
    const run = this.run;
    const hint = run.hinting(now);
    const why = whyShowing(run, now);
    const fight = run.lesson?.id === 'x2' && run.phase !== 'idle';
    const hits = fight ? damageState().hits * 100 + damageState().through : -1;
    const v = run.phase === 'idle' ? -1 : run.v;
    if (
      v === this.boardRun &&
      hint === this.boardHint &&
      why === this.boardWhy &&
      this.wrongShown === this.boardWrong &&
      hits === this.boardHits
    )
      return;
    this.boardRun = v;
    this.boardHint = hint;
    this.boardWhy = why;
    this.boardWrong = this.wrongShown;
    this.boardHits = hits;
    const choice = run.lesson?.choice ? (trialItem(run.lesson.choice)?.label ?? '') : '';
    this.board = trainingBoard(run, now, choice, seating.mine, this.wrongShown, this.manual);
    if (this.board && fight) {
      const d = damageState();
      this.board.hits = `Hits on us: ${d.hits}, ${d.through} through (${DRILL_KNOCK_OUT} knock us out)`;
    }
    this.boardV++;
  }

  /**
   * The arrow over the step's control, bobbing, its tag turned to where the
   * player's head was as the step began. Resting after a step, it stays
   * where it was with the tag saying it's done; in a crew drill it points
   * at this seat's part of the step.
   */
  private updateMarker(now: number): void {
    const run = this.run;
    const marker = this.marker;
    const step = run.step;
    const part: StepPart | null = step ? partFor(step, seating.mine, this.manual) : null;
    const resting = run.resting && marker.visible && this.tagRun >= 0;
    // An eye at the gunsight: the arrow would hang in front of it.
    if (!resting && (!part || !part.target || run.pendingEnter >= 0 || seating.atSight)) {
      marker.visible = false;
      this.tagRun = -2;
      this.looking = false;
      return;
    }
    if (resting) {
      if (this.tagRun !== run.v) {
        this.tagRun = run.v;
        this.drawTag(null, '');
      }
      this.barBack.visible = true;
      this.barFill.scale.x = 1;
      this.barMaterial.color.setHex(MARKER.done);
      this.looking = false;
      return;
    }
    const target = part!.target!;
    if (run.v !== this.tagRun) {
      this.tagRun = run.v;
      this.tagWrong = this.wrongShown;
      this.markerControl = 'control' in target ? findControl(target.control) : null;
      this.markerTarget = 'object' in target ? (this.world.scene.getObjectByName(target.object) ?? null) : null;
      this.targetMiddle.set(0, 0, 0);
      const t = this.markerTarget;
      if (t instanceof Mesh) {
        if (t.geometry.boundingSphere === null) t.geometry.computeBoundingSphere();
        this.targetMiddle.copy(t.geometry.boundingSphere!.center);
      }
      this.drawTag(part, this.wrongShown);
      this.player.head.getWorldPosition(this.head);
    } else if (this.wrongShown !== this.tagWrong) {
      this.tagWrong = this.wrongShown;
      this.drawTag(part, this.wrongShown);
    }
    // The bar: how far the step has got, while it has a measure.
    const fill = this.bar.fill;
    this.barBack.visible = fill >= 0;
    this.barFill.scale.x = Math.max(0.002, fill);
    this.barMaterial.color.setHex(MARKER.color);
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
    const lift = 'object' in target ? (target.lift ?? 0) : 0;
    marker.visible = true;
    marker.position.set(at.x, at.y + lift + MARKER.above + MARKER.bob * (0.5 + 0.5 * Math.sin(now * 5)), at.z);
    marker.rotation.set(0, Math.atan2(this.head.x - at.x, this.head.z - at.z), 0);
  }

  /**
   * The ghost shell (TrainingStep.ghost), over and over while its step is
   * on and not resting: from its rack shell's place across to just behind
   * the breech's mouth, nose first along the bore, then home ('carry'), or
   * only home from the mouth ('ram'), fading in and out. Hidden with an eye
   * at the sight, as the arrow is.
   */
  private updateGhost(now: number): void {
    const run = this.run;
    const step = run.step;
    const want = step?.ghost;
    const ghost = this.ghost;
    const on = !!want && run.phase === 'on' && !run.resting && run.pendingEnter < 0 && !seating.atSight && !step!.other;
    if (!on) {
      if (this.ghostShown) {
        this.ghostShown = false;
        ghost.visible = false;
      }
      return;
    }
    if (this.ghostFor !== run.index || run.lesson !== this.ghostLesson || want.shell !== this.ghostName) {
      // A new step: find its shell; its place in the rack is kept from the first step that shows it this lesson.
      const fresh = run.lesson !== this.ghostLesson || want.shell !== this.ghostName;
      this.ghostFor = run.index;
      this.ghostLesson = run.lesson;
      this.ghostName = want.shell;
      this.ghostShell = this.world.scene.getObjectByName(want.shell) ?? null;
      if (fresh && this.ghostShell) {
        this.ghostRackAt.copy(this.ghostShell.position);
        this.ghostRackTurn.copy(this.ghostShell.quaternion);
      }
    }
    const turret = this.ghostShell?.parent;
    if (!turret) return;
    // The mouth and the bore's way in, turret space, as the gun is laid now.
    const elevation = turretState().elevation;
    gunToTurret(BREECH_MOUTH, elevation, 0, this.ghostMouth);
    gunDirToTurret(BORE, elevation, this.ghostBore);
    const axis = this.ghostAxis.set(this.ghostBore[0], this.ghostBore[1], this.ghostBore[2]);
    const [mx, my, mz] = this.ghostMouth;
    const half = SHELL_LENGTH / 2;
    const loop = want.move === 'carry' ? GHOST.carryLoop : GHOST.ramLoop;
    const t = (now - run.stepAt) % loop;
    // Its times: in, across (carry only), a pause at the mouth, home, out.
    const across = want.move === 'carry' ? GHOST.across : 0;
    const atMouth = GHOST.fade + across;
    const homeFrom = atMouth + GHOST.pause;
    const homeBy = homeFrom + GHOST.home;
    const at = this.ghostAt;
    const turn = this.ghostTurn;
    // Behind the mouth, nose to it: the base is `half` back plus a gap.
    const back = half + GHOST.gap;
    if (t < atMouth && across > 0) {
      const k = smooth(Math.max(0, (t - GHOST.fade) / across));
      turn.setFromUnitVectors(GHOST_NOSE, axis);
      at.set(mx - axis.x * back, my - axis.y * back, mz - axis.z * back);
      at.lerpVectors(this.ghostRackAt, at, k);
      at.y += GHOST.arc * Math.sin(Math.PI * k);
      turn.slerpQuaternions(this.ghostRackTurn, turn, k);
    } else {
      const k = t < homeFrom ? 0 : smooth(Math.min(1, (t - homeFrom) / GHOST.home));
      // From behind the mouth to home: the base at the mouth.
      const d = -back + k * (back + half);
      at.set(mx + axis.x * d, my + axis.y * d, mz + axis.z * d);
      turn.setFromUnitVectors(GHOST_NOSE, axis);
    }
    const fadeIn = Math.min(1, t / GHOST.fade);
    const fadeOut = 1 - Math.min(1, Math.max(0, (t - homeBy) / GHOST.fade));
    this.ghostMaterial.opacity = GHOST.opacity * Math.min(fadeIn, fadeOut);
    turret.updateWorldMatrix(true, false);
    at.applyMatrix4(turret.matrixWorld);
    turret.getWorldQuaternion(this.ghostWorld);
    ghost.position.copy(at);
    ghost.quaternion.copy(this.ghostWorld).multiply(turn);
    if (!this.ghostShown) {
      this.ghostShown = true;
      ghost.visible = true;
    }
  }

  /**
   * The tag (TAG_PIXELS): the step's words along the top; below, the
   * controller's picture and its words, or in red what is wrong; a step
   * just done (`part` null) says so in green.
   */
  private drawTag(part: StepPart | null, wrong: string): void {
    const ctx = this.tag;
    const [w, h] = TAG_PIXELS;
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = 'rgba(24, 20, 12, 0.92)';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = part ? '#ffb020' : '#58c040';
    ctx.lineWidth = 8;
    ctx.strokeRect(4, 4, w - 8, h - 8);
    ctx.textBaseline = 'middle';
    if (!part) {
      ctx.fillStyle = '#8fe070';
      ctx.textAlign = 'center';
      ctx.font = '700 72px sans-serif';
      ctx.fillText('\u2713 Done!', w / 2, h / 2);
      this.tagTexture.needsUpdate = true;
      return;
    }
    ctx.fillStyle = '#fff4d8';
    ctx.textAlign = 'center';
    ctx.font = '700 36px sans-serif';
    const lines = wrapText(ctx, part.do, w - 36).slice(0, 2);
    lines.forEach((l, i) => ctx.fillText(l, w / 2, 40 + i * 42, w - 30));
    const top = 40 + lines.length * 42 - 8;
    ctx.fillStyle = 'rgba(255, 176, 32, 0.5)';
    ctx.fillRect(20, top, w - 40, 2);
    drawPad(ctx, part.pad, 14, top + 8, 190, h - top - 18, TAG_INK);
    ctx.textAlign = 'left';
    ctx.fillStyle = wrong ? '#ff7050' : '#fff4d8';
    ctx.font = wrong ? '700 30px sans-serif' : '500 28px sans-serif';
    const words = wrapText(ctx, wrong || part.pad.words, w - 230).slice(0, 4);
    const mid = top + (h - top) / 2;
    words.forEach((l, i) => ctx.fillText(l, 216, mid + (i - (words.length - 1) / 2) * 34, w - 230));
    this.tagTexture.needsUpdate = true;
  }
}

/** The Training page's lesson buttons: `menu-lesson-<id>`. */
export const LESSON_BUTTON_IDS: readonly string[] = LESSONS.map((l) => `menu-lesson-${l.id}`);
