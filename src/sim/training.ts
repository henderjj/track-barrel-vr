/**
 * The training path (F4.5, docs/training.md): short lessons, grouped by
 * seat, that each teach one part of the tank a small step at a time, so a
 * player learns every mechanic and picks their settings from having tried
 * them (John, 2026-12-04: "a path to learn all the various mechanics so a
 * player can make an informed choice on settings/difficulty ... supplying
 * information in small chunks that are relevant").
 *
 * Engine-free: the lessons as data, the run that ticks their steps off
 * from what the game shows (a TrainingProbe the system fills each frame),
 * what the crew board says, and the progress kept between visits. The
 * system (src/systems/training-system.ts) sets each lesson up, fills the
 * probe, points at the control and offers the choice.
 *
 * A step is one thing to do, in ten words or fewer, ticked off by itself
 * when the game sees it done; then one line of why it matters shows under
 * the next. Stuck on a step for HINT_SECONDS, a second line helps.
 */

import { type AmmoKind } from './ammo.js';
import { type SeatId } from './cabin.js';
import { chokeLevel, CHOKE_COOLANT, CHOKE_HOLD, HOT_COOLANT, LESSON_HOT_COOLANT } from './engine.js';
import { type Gear, type GearboxMode, NEUTRAL, realControls } from './gearbox.js';
import { CREW_DRILLS, type CrewProbe, createCrewProbe } from './training-crew.js';
import { GUNNER_LESSONS } from './training-gunner.js';
import { COMMANDER_LESSONS, type CommanderProbe, createCommanderProbe } from './training-commander.js';
import { closeness, finger, head, held, pad, unit } from './training-kit.js';

/** The courses, in the order the Training page lists them (John's pick, 2026-12-04: courses by seat). */
export type CourseId = 'driver' | 'gunner' | 'commander' | 'crew';
export const COURSE_NAMES: Readonly<Record<CourseId, string>> = {
  driver: 'Driver',
  gunner: 'Gunner',
  commander: 'Commander',
  crew: 'Crew drills',
};

/**
 * The settings a lesson can try each way and then offer as a choice (keys of
 * LIVE_ITEMS, src/live-settings.ts). A choice must be one the player can
 * change again on the Settings page (SETTINGS_ROWS, src/sim/hq-menu.ts):
 * `hatches` is only set as Seeing out starts, never offered (John, 23
 * December 2026: no tutorial mentions a setting players can't reach).
 */
export type TrialKey = 'engine' | 'gearbox' | 'hatches' | 'hullmark' | 'card' | 'mapnav';

/**
 * What each choice a lesson ends on means, in a line under it on the
 * lesson's end page (by the setting, then its value as the URL spells it).
 */
export const CHOICE_HELP: Readonly<Record<TrialKey, Readonly<Record<string, string>>>> = {
  engine: {
    running: 'The engine is already running when you mount up',
    starter: 'One held press of the green STARTER does the lot',
    full: 'Battery, ignition, choke and starter, as a real crew did',
  },
  gearbox: {
    auto: 'The tillers drive; the gears change by themselves',
    stick: 'Right trigger to accelerate, the right stick changes gear',
    clutch: 'As Stick shift, with the clutch on the left trigger',
  },
  hatches: {
    both: 'Both hatches open when you mount up: light and air',
    driver: "Only the driver's hatch open to start with",
    gunner: "Only the gunner's hatch open to start with",
    none: 'Closed up: the slits and periscopes only',
  },
  hullmark: {
    '1': "A dial in the gunsight shows which way the hull's nose points",
    '0': 'No dial: judge the hull by the turret ring and the driver',
  },
  card: {
    '1': 'The callout card hangs in each seat with every call on it',
    '0': 'No card: for a crew that knows its calls by heart',
  },
  mapnav: {
    easy: 'One touch on the map: the order gives the turn and distance',
    real: 'Touch where you are, then where to go: a bearing and metres',
  },
};

/** A controller's buttons, as a step lights them on its picture: the index trigger, the grip, the thumbstick and the face buttons. */
export type Pad = 'trigger' | 'grip' | 'stick' | 'a' | 'b' | 'x' | 'y';
/** Whose controller: the left, the right, both, or whichever is nearer. */
export type PadHand = 'left' | 'right' | 'both' | 'either';
/**
 * How the hand moves, drawn as an arrow beside the controller: press a
 * button (or a fingertip), flick a toggle up, push or pull a handle, twist
 * the wrist, wind a crank round, take a thing and carry it, flick the stick
 * forwards or back, aim the controller's ray, or (the head) look or lean in.
 */
export type PadMove =
  | 'press'
  | 'flick'
  | 'push'
  | 'pull'
  | 'up'
  | 'down'
  | 'twist-right'
  | 'twist-left'
  | 'wind'
  | 'turn'
  | 'take'
  | 'stick-forward'
  | 'stick-back'
  | 'aim'
  | 'look'
  | 'lean';

/**
 * What a step asks of the player's hands (John, 21 December 2026: show
 * "what controls to use, both in the tank and on the controller"): a
 * controller's buttons, a fingertip, the head, a call to the crewmate, or
 * nothing but watching. `words` says it in a short line under the picture.
 */
export interface StepPad {
  use: 'controller' | 'finger' | 'head' | 'voice' | 'watch';
  hand: PadHand;
  pads: readonly Pad[];
  move?: PadMove;
  words: string;
}

/**
 * What the game shows that a step can be ticked off by: this page's own
 * controls and the tank as this page draws it (the host's simulation, or a
 * guest's copy of it). The system fills one each frame, allocating nothing.
 */
export interface TrainingProbe {
  /** This player's seat, the map the crew is on, and whether a map switch is under way. */
  seat: SeatId;
  map: string;
  switching: boolean;
  /** The engine (F1.17): running, turning over, the battery's power on, and this page's switches and choke (0 in to 1 out). */
  running: boolean;
  cranking: boolean;
  power: boolean;
  ignition: boolean;
  choke: number;
  coolant: number;
  rpm: number;
  /** How many times it has stalled (the tank's count). */
  stalls: number;
  /** The gearbox (F1.16): the mode, the lever's gear, the gear engaged, the clutch pedal and accelerator (0 to 1). */
  mode: GearboxMode;
  lever: Gear;
  gear: Gear;
  clutch: number;
  accel: number;
  /** The parking brake's lever is on (F1.18). */
  parkingBrake: boolean;
  /** Along the heading, km/h, backwards negative; the heading, rad (positive to the left); how far it has driven, m. */
  kmh: number;
  heading: number;
  odometer: number;
  /** The driver's periscope (F1.6): an eye at its window, and its turn, degrees, positive left. */
  periscopeOpen: boolean;
  periscopeDeg: number;
  /** The driver's hatch open (docs/hatches.md), and the seat raised to drive head out (docs/convoy-seat.md). */
  hatchOpen: boolean;
  headOut: boolean;
  /** The going (F5.3d): how much of the tracks is on mud, how far they have dug in (1 bogged), the turn's sideways push on the tracks (m/s², THROW_WARN groans), its strain (1 throws a track) and a track thrown (0 none). */
  mud: number;
  sink: number;
  side: number;
  strain: number;
  thrown: number;
  // The gunner's (F4.5b, src/sim/training-gunner.ts).
  /** An eye at the gunsight's eyepiece. */
  atSight: boolean;
  /** The turret's turn on the hull, degrees, positive left; the power grip's twist, -1 (full right) to 1; the traverse crank's turns so far, signed. */
  turretDeg: number;
  twist: number;
  crankTurns: number;
  /** Where each of the range's boards sits from the mark for its range, mils right and up (NaN: no such board on this map). */
  across: number[];
  up: number[];
  /** The loading: a shell in a hand, one in the breech, rammed home, the breech closed on it, and its round ('' none). */
  shellInHand: boolean;
  inBreech: boolean;
  rammed: boolean;
  loaded: boolean;
  round: AmmoKind | '';
  /** The shots this page has heard decided since it loaded, the hits counted among them, and the last one's round and the board it counted (-1 none). */
  shots: number;
  hits: number;
  lastRound: AmmoKind | '';
  lastCounted: number;
  /** Line practice at a biathlon firing line: its boards down now. */
  boardsDown: number;
  /** The Commander course's (F4.5c, src/sim/training-commander.ts): the gun's direction, where the player looks, the map case, orders and calls. */
  commander: CommanderProbe;
  /** The crew drills' (F4.5d, src/sim/training-crew.ts): the range run, the enemy gun and the damage, as this page shows them. */
  crew: CrewProbe;
}

/** How many of a map's range boards the probe follows (the training ground has three). */
export const PROBE_BOARDS = 3;

export function createProbe(): TrainingProbe {
  return {
    seat: 'driver',
    map: 'training',
    switching: false,
    running: false,
    cranking: false,
    power: false,
    ignition: false,
    choke: 0,
    coolant: 15,
    rpm: 0,
    stalls: 0,
    mode: 'auto',
    lever: NEUTRAL,
    gear: NEUTRAL,
    clutch: 0,
    accel: 0,
    parkingBrake: false,
    kmh: 0,
    heading: 0,
    odometer: 0,
    periscopeOpen: false,
    periscopeDeg: 0,
    hatchOpen: false,
    headOut: false,
    mud: 0,
    sink: 0,
    side: 0,
    strain: 0,
    thrown: 0,
    atSight: false,
    turretDeg: 0,
    twist: 0,
    crankTurns: 0,
    across: new Array<number>(PROBE_BOARDS).fill(Number.NaN),
    up: new Array<number>(PROBE_BOARDS).fill(Number.NaN),
    shellInHand: false,
    inBreech: false,
    rammed: false,
    loaded: false,
    round: '',
    shots: 0,
    hits: 0,
    lastRound: '',
    lastCounted: -1,
    boardsDown: 0,
    commander: createCommanderProbe(),
    crew: createCrewProbe(),
  };
}

/**
 * What a step remembers while it is on: the probe's heading and odometer as
 * it began, how far the tank has turned since (rad, positive left), the
 * peak of something a step watches, and since when a condition has held.
 */
export interface StepMemory {
  heading: number;
  odometer: number;
  turned: number;
  peak: number;
  /** When a condition began to hold, s into the step (-1 not holding). */
  since: number;
  /** The probe's shots, hits and crank turns as the step began (the Gunner course's). */
  shots: number;
  hits: number;
  crank: number;
  /** A held condition's progress, 0 to 1 (`held` sets it), and whether the step's done uses one: then its bar shows it. */
  hold: number;
  holds: boolean;
  /** A held condition has been false since the step began: `heldAfresh` waits for it (the player leaned out of a sight to read the board). */
  lapsed: boolean;
}

/**
 * Where the marker points: a control of the mechanism kit by its name, or a
 * scene object by its name (the arrow `lift` m over its middle, for a thing
 * as big as a card or the map case); none for a step done without a
 * control (a trigger, a call).
 */
export type StepTarget = { control: string } | { object: string; lift?: number } | null;

/** What a step changes as it begins: a setting tried, the engine stopped cold or started warm, the coolant set back to a warm idle's or hot. */
export interface StepEnter {
  settings?: Partial<Record<TrialKey, string>>;
  engine?: 'off' | 'warm';
  /** Hot (114 °C, knocking), back to a warm idle's, or eased up just past the TEMP lamp over a few seconds (src/systems/drive-system.ts). */
  heat?: 'hot' | 'normal' | 'rise';
  /** The gear lever to a notch (Stick shift and Clutch). */
  lever?: Gear;
}

/** What one seat is told during a crew drill's step that the other seat does (F4.5d): its own line, controls and arrow. */
export interface StepPart {
  do: string;
  tank: string;
  pad: StepPad;
  target: StepTarget;
}

export interface TrainingStep {
  /** What to do, ten words or fewer: the board's task and the marker's tag. */
  do: string;
  /** Why it matters, one line, shown under the next step once this one is done. */
  why: string;
  /** More help, shown after HINT_SECONDS stuck on it. */
  hint: string;
  /** The control in the tank, by name and where it is ("Green STARTER button, instrument box at your left"). */
  tank: string;
  /** What the hands (or head) do on the controller. */
  pad: StepPad;
  target: StepTarget;
  enter?: StepEnter;
  /** False: no rest after it, the next step at once (the hard turn: the next says to ease it before a track comes off). */
  rest?: boolean;
  /** Done: from the probe now, this step's memory, and how long it has been on, s. */
  done(p: Readonly<TrainingProbe>, m: StepMemory, t: number): boolean;
  /** How far towards done, 0 to 1, for the step's bar (absent: a held condition's hold, or no bar). */
  progress?(p: Readonly<TrainingProbe>, m: StepMemory, t: number): number;
  /** What the player is doing wrong now, in a few words ('' nothing): shown in red on the board and tag. */
  wrong?(p: Readonly<TrainingProbe>, m: StepMemory, t: number): string;
  /** A crew drill's (F4.5d): the seat that does it (the lesson's seat when absent), and what the other seat is told meanwhile. */
  by?: SeatId;
  other?: StepPart;
  /**
   * With Stick shift or the Clutch (the accelerator drives, the tillers only
   * brake): the step's words, control and controller, and its hint, where
   * they differ from the automatic box's (John, 23 December 2026: the mud
   * lesson assumed Automatic).
   */
  manual?: StepPart & { hint: string };
  /**
   * A see-through shell that shows how to load, over and over while the
   * step is on (John, 23 December 2026): from shell `shell`'s place in the
   * rack across to the breech and home ('carry'), or only pushed home from
   * the mouth ('ram').
   */
  ghost?: StepGhost;
  /** A crew drill's step where the gun fires: the AI crewmate as gunner holds its fire on every other step. */
  fire?: boolean;
  /** A crew drill's step the AI crewmate can't do in its seat (smoke on a call): skipped when it holds the step's seat. */
  aiSkip?: boolean;
}

/** A step's ghost shell (TrainingStep.ghost): the rack's shell it starts from, by name, and the move it shows. */
export interface StepGhost {
  shell: string;
  move: 'carry' | 'ram';
}

/** Where a lesson starts: the seat, the map, the tank (at the map's start or short of a driving obstacle), the engine and brake, and the settings it begins with. */
export interface LessonSetup {
  /** The seat it puts the player in; `any` (the crew drills) leaves the seats as they are. */
  seat: SeatId | 'any';
  map: 'training' | 'biathlon';
  /**
   * At the map's start, short of a driving obstacle, halted in the
   * biathlon's first firing box with line practice on (G5), at the start
   * with a range run counting in (X1), or where an enemy gun sees the tank
   * (X2).
   */
  place: 'start' | 'mud' | 'slalom' | 'line' | 'run' | 'gun';
  /** At the map's start, facing this way instead of the map's own (rad, + left of north): open ground ahead. */
  heading?: number;
  engine: 'off' | 'warm';
  parkingBrake: boolean;
  settings: Partial<Record<TrialKey, string>>;
}

export interface Lesson {
  /** `d1`: the course's letter and its number. */
  id: string;
  course: CourseId;
  /** Its name on the board, and its button in the menu (short). */
  title: string;
  button: string;
  setup: LessonSetup;
  steps: readonly TrainingStep[];
  /** The setting the lesson ends by offering, or none. */
  choice?: TrialKey;
  /** The lesson teaches the menu's Calls (C4): they show while it is on, even alone. */
  calls?: boolean;
  /** What the lesson teaches, one line, on the board while it gets ready. */
  intro: string;
  /** The floating signs it needs (by mesh name), besides the ones always let through: the rest stay hidden while it is on. */
  signs?: readonly string[];
  /** A crew drill (F4.5d): both seats, the host runs it and tells the guest (the `training` event); alone, the AI crewmate takes the other seat. */
  crew?: boolean;
  /** The lesson ended early, failed ('' not): a crew drill's tank knocked out. */
  failed?(p: Readonly<TrainingProbe>): string;
}

/**
 * The marker over a step's control (src/scene-assets/training-marker.scene-asset.ts):
 * an arrow `arrow` m long and `width` across, its tip `above` m over the
 * control's handle, bobbing `bob` m; the tag's middle `tagUp` m over the
 * tip, `tagWidth` by `tagHeight` m (its canvas TAG_PIXELS), with the step's
 * words and the controller's picture; under it the progress bar, `bar` m
 * high, its fill `barProud` in front of its back; amber, green once done.
 */
export const MARKER = {
  arrow: 0.05,
  width: 0.02,
  above: 0.03,
  bob: 0.008,
  tagUp: 0.13,
  tagWidth: 0.22,
  tagHeight: 0.11,
  bar: 0.01,
  barProud: 0.004,
  color: 0xffb020,
  done: 0x58c040,
} as const;
export const TAG_PIXELS = [512, 256] as const;

/** How long a step goes undone before its hint shows, s. */
export const HINT_SECONDS = 20;
/** How long a done step's why stays under the next, s. */
export const WHY_SECONDS = 6;
/**
 * A step done stays on the board, crossed off with its why, this long
 * before the next step shows, s (John's headset try, 4 December 2026:
 * moving on at once was a bit quick).
 */
export const REST_SECONDS = 3;
/**
 * A step done within this long of showing has no rest after it, s: the
 * player was already doing it (a shell rammed in one go ticks off the
 * loading steps one after another), so the board keeps up with them.
 */
export const QUICK_SECONDS = 1;
/** A turn to tick off, rad. */
export const TURN_DONE = (30 * Math.PI) / 180;
/** Moving, km/h; and stopped, km/h. */
export const MOVING_KMH = 5;
export const STOPPED_KMH = 0.5;
/**
 * D2's turn at speed: the tracks' sideways push that ticks it off, m/s²,
 * held this long, s (about 15 km/h in a turn, well short of THROW_WARN's
 * 27, so any real turn past 20 km/h does it); and the push the next step
 * eases it below.
 */
export const TURN_STRAIN = 1.1;
/**
 * D5's mud: faster than this into it, km/h, and the bow of mud the tank
 * ploughs (MUD_PLOUGH, src/sim/going.ts) stops it short. Half tillers with
 * the automatic box go in at 16 to 21 km/h and cross quickest.
 */
export const MUD_KMH = 22;
export const TURN_STRAIN_HOLD = 0.5;
export const TURN_EASED = 0.5;

/** The driver's controls' names in the mechanism kit (src/sim/driver-station.ts, src/sim/hatches.ts, src/sim/periscope.ts). */
const C = {
  starter: { control: 'driver-starter' },
  battery: { control: 'driver-battery' },
  ignition: { control: 'driver-ignition' },
  choke: { control: 'driver-choke' },
  brake: { control: 'parking-brake' },
  tillerLeft: { control: 'driver-tiller-left' },
  tillerRight: { control: 'driver-tiller-right' },
  gear: { control: 'gear-lever' },
  periscope: { control: 'periscope' },
  hatch: { control: 'driver-hatch-latch' },
  seat: { control: 'driver-seat-lever' },
  gauges: { object: 'Gauge Face' },
} as const;

const stopped = (p: Readonly<TrainingProbe>) => Math.abs(p.kmh) < STOPPED_KMH;

/** It stalled, or never caught: the words for a step that needs the engine running. */
function stalledLine(p: Readonly<TrainingProbe>): string {
  return p.running || p.cranking ? '' : 'The engine stopped: hold the starter to restart it';
}

/** The Driver course (F4.5a): five lessons in the driver's seat. */
export const DRIVER_LESSONS: readonly Lesson[] = [
  {
    id: 'd1',
    course: 'driver',
    title: 'Start the engine',
    button: 'Engine',
    intro: 'The quick way to start, then the real start-up, step by step',
    setup: { seat: 'driver', map: 'training', place: 'start', engine: 'off', parkingBrake: true, settings: { engine: 'starter' } },
    choice: 'engine',
    steps: [
      {
        do: 'Hold the green STARTER button',
        why: 'The Starter setting: one held press does the whole start-up',
        hint: 'On the instrument box at your left: press it with a fingertip and keep pressing',
        tank: 'STARTER: the big green button, instrument box, left',
        pad: finger('left', 'press', 'Left index finger off the trigger: press and hold'),
        target: C.starter,
        done: (p) => p.running,
        progress: (p) => (p.running ? 1 : p.cranking ? 0.5 : 0),
      },
      {
        do: 'Full procedure now: BATTERY switch on',
        why: 'The battery feeds the starter, the lamps and the voltmeter',
        hint: 'The blue toggle on the instrument box: flick it up with a fingertip',
        tank: 'BATTERY: the blue toggle, instrument box, left',
        pad: finger('left', 'flick', 'Left index finger: flick the toggle up'),
        target: C.battery,
        enter: { settings: { engine: 'full' }, engine: 'off' },
        done: (p) => p.power,
      },
      {
        do: 'IGNITION switch on',
        why: 'No ignition, no spark: it would turn over but never fire',
        hint: 'The yellow toggle right of the battery switch: flick it up',
        tank: 'IGNITION: the yellow toggle, right of BATTERY',
        pad: finger('left', 'flick', 'Left index finger: flick the toggle up'),
        target: C.ignition,
        done: (p) => p.ignition,
        wrong: (p) => (p.power ? '' : 'The battery went off: flick it back up'),
      },
      {
        do: 'Pull the CHOKE knob right out',
        why: 'A cold engine needs a rich mixture to catch',
        hint: 'The cream T-handle under the switches: grip it with a fist and draw it towards you',
        tank: 'CHOKE: the cream T-handle under the switches',
        pad: pad('left', ['grip'], 'pull', 'Left grip: squeeze on the handle, pull it out'),
        target: C.choke,
        done: (p) => chokeLevel(p.choke) === 1,
        progress: (p) => unit(p.choke),
      },
      {
        do: 'Hold the starter until the engine catches',
        why: 'The voltmeter dips as it cranks, then charges at 28 V',
        hint: 'Keep holding: a cold engine takes a few seconds. Stalled? Choke out and try again',
        tank: 'STARTER: the big green button',
        pad: finger('left', 'press', 'Left index finger: press and keep holding'),
        target: C.starter,
        done: (p) => p.running,
        progress: (p) => (p.running ? 1 : p.cranking ? 0.5 : 0),
        wrong: (p) =>
          !p.power || !p.ignition
            ? 'BATTERY and IGNITION must both be on'
            : !p.running && chokeLevel(p.choke) < 1
              ? 'Cold engine: pull the choke right out first'
              : '',
      },
      {
        do: 'Push the choke in to half, and let it settle',
        why: 'Full choke too long floods it; half keeps it running cold',
        hint: 'Push the T-handle until it clicks at the middle notch, then wait',
        tank: 'CHOKE: push it to the middle click',
        pad: pad('left', ['grip'], 'push', 'Left grip on the handle: push it halfway in'),
        target: C.choke,
        done: (p, m, t) => held(p.running && chokeLevel(p.choke) === 0.5, m, t, CHOKE_HOLD),
        wrong: (p) =>
          stalledLine(p) ||
          (chokeLevel(p.choke) === 1
            ? 'Still full choke: push to the middle click'
            : chokeLevel(p.choke) === 0
              ? 'Too far: pull it back to half'
              : ''),
      },
      {
        do: 'Warmed up for you: choke fully in',
        why: `Once past ${CHOKE_COOLANT} °C it needs no choke; left out it runs rough`,
        hint: 'Push the T-handle all the way in. Stalled? Restart it',
        tank: 'CHOKE: push it right in',
        pad: pad('left', ['grip'], 'push', 'Left grip on the handle: push it all the way in'),
        target: C.choke,
        enter: { heat: 'normal' },
        done: (p) => p.running && chokeLevel(p.choke) === 0,
        progress: (p) => unit(1 - p.choke),
        wrong: stalledLine,
      },
    ],
  },
  {
    id: 'd2',
    course: 'driver',
    title: 'Move off and steer',
    button: 'Moving',
    intro: 'The tillers: drive off, turn both ways, feel the tracks strain, reverse',
    // Facing east along the cross road, open fields ahead, so the hard turn has room (John's headset try, 4 December 2026).
    setup: {
      seat: 'driver',
      map: 'training',
      place: 'start',
      heading: -Math.PI / 2,
      engine: 'warm',
      parkingBrake: true,
      settings: { gearbox: 'auto' },
    },
    steps: [
      {
        do: 'Parking brake off: hold its trigger, push it down',
        why: 'The brake locks both tracks; the red BRAKE lamp shows it',
        hint: 'The lever by your left knee: grip it, hold the trigger to free the red latch, push it forward',
        tank: 'PARKING BRAKE: the lever by your left knee',
        pad: pad('left', ['grip', 'trigger'], 'push', 'Left grip on it, hold the trigger, push down'),
        target: C.brake,
        done: (p) => !p.parkingBrake,
      },
      {
        do: 'Push both tillers forward to drive off',
        why: "Automatic: each tiller is its own track's throttle",
        hint: 'Grip both handles by your knees and push them away from you',
        tank: 'TILLERS: the two levers in front of your knees',
        pad: pad('both', ['grip'], 'push', 'Both grips on the handles: push away from you'),
        target: C.tillerRight,
        done: (p) => p.kmh >= MOVING_KMH,
        progress: (p) => unit(p.kmh / MOVING_KMH),
        wrong: (p) => (p.parkingBrake ? 'The parking brake is still on' : ''),
      },
      {
        do: 'Ease the left tiller back to turn left',
        why: 'The left track slows, so the tank swings left',
        hint: 'Keep the right tiller forward and draw the left one towards you',
        tank: 'LEFT TILLER: draw it towards you',
        pad: pad('left', ['grip'], 'pull', 'Left grip: draw it back; right stays forward'),
        target: C.tillerLeft,
        done: (_p, m) => m.turned >= TURN_DONE,
        progress: (_p, m) => unit(m.turned / TURN_DONE),
        wrong: (p, m) =>
          m.turned < -0.15
            ? 'That turns right: draw the LEFT tiller back'
            : stopped(p)
              ? 'Keep the right tiller forward to keep moving'
              : '',
      },
      {
        do: 'Now ease the right tiller back to turn right',
        why: 'Gentle turns keep the tracks on: hard ones at speed throw them',
        hint: 'Left tiller forward, right tiller towards you',
        tank: 'RIGHT TILLER: draw it towards you',
        pad: pad('right', ['grip'], 'pull', 'Right grip: draw it back; left stays forward'),
        target: C.tillerRight,
        done: (_p, m) => m.turned <= -TURN_DONE,
        progress: (_p, m) => unit(-m.turned / TURN_DONE),
        wrong: (p, m) =>
          m.turned > 0.15 ? 'That turns left: draw the RIGHT tiller back' : stopped(p) ? 'Keep the left tiller forward to keep moving' : '',
      },
      {
        // Any real turn at speed runs at the turn-rate cap (15°/s), so the push is the speed's: TURN_STRAIN from about
        // 15 km/h, the groan well under way by then (STRAIN_FROM, src/sim/tank-audio.ts). It used to wait for THROW_WARN, the board's warning,
        // about 27 km/h in a full turn: drawing a tiller back hard slows the tank below that, so only a flat-out run with
        // a touch of turn passed it (John, 23 December 2026: "it only just works if you get up to maximum speed and do a
        // maximum turn").
        do: 'Speed up past 20 km/h, then turn: listen',
        why: 'The groan is the tracks straining: ease off or they come off',
        hint: 'Both tillers forward till the speedometer passes 20, then draw one back',
        tank: 'TILLERS: both forward, then one back',
        pad: pad('both', ['grip'], 'push', 'Both grips: push forward, then pull one'),
        target: C.tillerRight,
        rest: false,
        done: (p, m, t) => held(p.side >= TURN_STRAIN, m, t, TURN_STRAIN_HOLD) || p.strain > 0 || p.thrown !== 0,
        progress: (p) => unit(p.side / TURN_STRAIN),
      },
      {
        do: 'Ease the turn before a track comes off',
        why: 'A thrown track holds the tank for 40 s while it is refitted',
        hint: 'Straighten up or slow down until the groan stops',
        tank: 'TILLERS: straighten up, or slow',
        pad: pad('both', ['grip'], 'pull', 'Both grips: level the tillers, ease back'),
        target: null,
        done: (p) => p.side < TURN_EASED && p.strain < 0.05 && p.thrown === 0,
        progress: (p) => unit((TURN_STRAIN - p.side) / (TURN_STRAIN - TURN_EASED)),
      },
      {
        do: 'Let go to stop, then pull both back to reverse',
        why: 'Reverse only goes in with the tank stopped',
        hint: 'Handles upright till it stops, then draw both towards you',
        tank: 'TILLERS: upright to stop, then both back',
        pad: pad('both', ['grip'], 'pull', 'Let go to stop; then both grips: pull back'),
        target: C.tillerLeft,
        done: (p) => p.kmh <= -2,
        progress: (p) => (p.kmh > STOPPED_KMH ? 0.5 * unit(1 - p.kmh / 20) : 0.5 + 0.5 * unit(-p.kmh / 2)),
      },
      {
        do: 'Stop, then parking brake on: pull its lever up',
        why: 'Always park on the brake: the tank can roll on a slope',
        hint: 'Tillers to the middle, then grip the lever by your left knee and lift it',
        tank: 'PARKING BRAKE: the lever by your left knee',
        pad: pad('left', ['grip'], 'pull', 'Left grip on the lever: pull it up'),
        target: C.brake,
        done: (p) => p.parkingBrake && stopped(p),
        progress: (p) => (stopped(p) ? 0.5 : 0) + (p.parkingBrake ? 0.5 : 0),
      },
    ],
  },
  {
    id: 'd3',
    course: 'driver',
    title: 'Gears',
    button: 'Gears',
    intro: 'Stick shift: change gear with the right stick, then stop in neutral',
    setup: { seat: 'driver', map: 'training', place: 'start', engine: 'warm', parkingBrake: false, settings: { gearbox: 'stick' } },
    steps: [
      {
        do: 'Stick shift: into 2nd gear',
        why: 'Crews pulled away in 2nd; 1st is for hills and mud',
        hint: 'Flick the right thumbstick forward twice: neutral, 1st, 2nd. Or move the lever by hand',
        tank: 'GEAR LEVER: by your right knee (moves with the stick)',
        pad: pad('right', ['stick'], 'stick-forward', 'Right thumbstick: flick forward twice'),
        target: C.gear,
        enter: { lever: NEUTRAL },
        done: (p) => p.lever === 2 && p.gear === 2,
        progress: (p) => (p.lever >= 1 && p.lever <= 2 ? p.lever / 2 : 0),
        wrong: (p) => (p.lever > 2 ? 'Too far: flick back down to 2nd' : p.lever < 0 ? "That's reverse: flick forward" : ''),
      },
      {
        do: 'Squeeze the right trigger: accelerate away',
        why: 'With a real gearbox the tillers only brake and steer',
        hint: 'Keep a hand on a tiller and squeeze its trigger gently: the trigger is the accelerator',
        tank: 'ACCELERATOR pedal (your right trigger)',
        pad: pad('right', ['trigger'], 'press', 'Right hand on a tiller: squeeze the trigger'),
        target: C.tillerRight,
        done: (p) => p.kmh >= MOVING_KMH,
        progress: (p) => unit(p.kmh / MOVING_KMH),
        wrong: (p) => (p.gear !== 2 ? 'Out of gear: flick back into 2nd' : ''),
      },
      {
        do: 'Change up to 3rd as the revs rise',
        why: 'Change up early: past 2,250 rpm a low gear heats the engine',
        hint: 'Keep the trigger in and flick the right stick forward once',
        tank: 'GEAR LEVER: one notch forward',
        pad: pad('right', ['stick', 'trigger'], 'stick-forward', 'Right thumbstick: flick forward once'),
        target: C.gear,
        done: (p) => p.gear === 3,
        progress: (p) => unit(p.rpm / 2250),
      },
      {
        do: 'Slow down, then change down to 2nd',
        why: 'Too low a gear for the speed and the gears grind',
        hint: 'Let the trigger go, draw both tillers back a little, then flick the stick back once',
        tank: 'TILLERS back to slow, then GEAR LEVER back',
        pad: pad('right', ['stick'], 'stick-back', 'Let go of the trigger; thumbstick: flick back'),
        target: C.gear,
        done: (p) => p.gear === 2,
      },
      {
        do: 'Stop, then the lever back to neutral',
        why: 'In neutral the engine idles and the tank stays put',
        hint: 'Let the trigger go, draw both tillers back to stop, then flick the stick back twice',
        tank: 'TILLERS back to stop, then GEAR LEVER to N',
        pad: pad('right', ['stick'], 'stick-back', 'Stopped: right thumbstick, flick back twice'),
        target: C.gear,
        done: (p) => stopped(p) && p.lever === NEUTRAL,
        progress: (p) => (stopped(p) ? 0.5 : 0) + (p.lever === NEUTRAL ? 0.5 : 0),
        wrong: (p) => (p.lever < 0 ? "That's reverse: one flick forward to neutral" : ''),
      },
    ],
  },
  {
    // After Gears, from where it left the tank: stopped, in neutral (John, 23 December 2026: stop first without the
    // clutch, then explain the clutch, how to get going, how to change down and stop). Its own lesson, so neither has
    // more than a handful of steps; `d6` because ids are what the saved progress keeps, so the others keep theirs.
    id: 'd6',
    course: 'driver',
    title: 'The clutch',
    button: 'Clutch',
    intro: 'Stick shift with a clutch pedal: pull away, change gear, stop',
    setup: { seat: 'driver', map: 'training', place: 'start', engine: 'warm', parkingBrake: false, settings: { gearbox: 'clutch' } },
    choice: 'gearbox',
    steps: [
      {
        do: 'The clutch: hold the left trigger right in',
        why: 'Clutch in, the engine is free of the gears: they go in cleanly',
        hint: 'Keep your left hand on its tiller: its trigger is the clutch pedal. Squeeze it all the way',
        tank: 'CLUTCH pedal (your left trigger)',
        pad: pad('left', ['trigger'], 'press', 'Left hand on a tiller: squeeze the trigger in'),
        target: C.tillerLeft,
        enter: { lever: NEUTRAL },
        done: (p, m, t) => held(p.clutch >= 0.8, m, t, 1),
      },
      {
        do: 'Keep the clutch in: lever into 2nd',
        why: 'Crews pulled away in 2nd; 1st is for hills and mud',
        hint: 'Left trigger still in; flick the right thumbstick forward twice: 1st, then 2nd',
        tank: 'GEAR LEVER: by your right knee (moves with the stick)',
        pad: pad('both', ['trigger', 'stick'], 'stick-forward', 'Left trigger held; right thumbstick: forward twice'),
        target: C.gear,
        done: (p) => p.lever === 2 && p.gear === 2 && p.clutch >= 0.5,
        progress: (p) => (p.lever >= 1 && p.lever <= 2 ? p.lever / 2 : 0),
        wrong: (p) =>
          stalledLine(p) ||
          (p.clutch < 0.5
            ? 'Clutch out in gear: hold the left trigger in'
            : p.lever > 2
              ? 'Too far: flick back down to 2nd'
              : p.lever < 0
                ? "That's reverse: flick forward"
                : ''),
      },
      {
        do: 'A little accelerator, then ease the clutch out',
        why: 'Out too fast with too few revs and the engine stalls',
        hint: 'Squeeze the right trigger gently, then let the left trigger out slowly as she moves',
        tank: 'ACCELERATOR (right trigger), then CLUTCH out slowly',
        pad: pad('both', ['trigger'], 'press', 'Right trigger gently; left trigger out slowly'),
        target: C.tillerLeft,
        done: (p) => p.gear === 2 && p.kmh >= MOVING_KMH && p.clutch < 0.2,
        progress: (p) => 0.4 * unit((1 - p.clutch) / 0.8) + 0.6 * unit(p.kmh / MOVING_KMH),
        wrong: (p) => stalledLine(p) || (p.lever !== 2 ? 'Out of 2nd: clutch in and flick back to 2nd' : ''),
      },
      {
        do: 'Clutch in, change up to 3rd, clutch out',
        why: 'Each change: clutch in, lever, clutch out',
        hint: 'Left trigger in, flick the right stick forward once, let the left trigger out',
        tank: 'CLUTCH, then GEAR LEVER',
        pad: pad('both', ['trigger', 'stick'], 'stick-forward', 'Left trigger in, flick forward, let it out'),
        target: C.gear,
        done: (p) => p.gear === 3 && p.clutch < 0.2,
        wrong: stalledLine,
      },
      {
        do: 'Slow, clutch in, change down to 2nd, clutch out',
        why: 'Change down as you slow, or the engine labours and stalls',
        hint: 'Off the accelerator, tillers back a little; then left trigger in, stick back once, trigger out',
        tank: 'TILLERS back, CLUTCH, then GEAR LEVER back',
        pad: pad('both', ['trigger', 'stick'], 'stick-back', 'Left trigger in, flick back, let it out'),
        target: C.gear,
        done: (p) => p.gear === 2 && p.clutch < 0.2 && p.running,
        wrong: stalledLine,
      },
      {
        do: 'Clutch in, stop, then the lever to neutral',
        why: 'Stopped in gear with the clutch out, the engine stalls',
        hint: 'Hold the left trigger in, draw both tillers back, then flick the stick back twice',
        tank: 'CLUTCH, TILLERS back, then GEAR LEVER to N',
        pad: pad('both', ['trigger', 'stick'], 'stick-back', 'Left trigger in; stopped, flick back twice'),
        target: C.gear,
        done: (p) => stopped(p) && p.lever === NEUTRAL && p.running,
        progress: (p) => (p.clutch >= 0.8 || p.lever === NEUTRAL ? 0.3 : 0) + (stopped(p) ? 0.4 : 0) + (p.lever === NEUTRAL ? 0.3 : 0),
        wrong: (p) => stalledLine(p) || (p.lever < 0 ? "That's reverse: one flick forward to neutral" : ''),
      },
    ],
  },
  {
    id: 'd4',
    course: 'driver',
    title: 'Seeing out',
    button: 'Seeing out',
    intro: 'The periscope and its crank, then the hatch and driving head out',
    // Starts closed up so there is a hatch to open; no choice at the end: the latches open and shut them any time (John, 23 December 2026).
    setup: { seat: 'driver', map: 'training', place: 'start', engine: 'warm', parkingBrake: true, settings: { hatches: 'none' } },
    steps: [
      {
        do: 'Sit up and look into the periscope above',
        why: 'The periscope sees over the hull when the slit is too low',
        hint: 'Its window is just above your eyes: lean forward and look up into it',
        tank: 'PERISCOPE: the window above your eyes',
        pad: head('lean', 'Lean forward and look up into it'),
        target: C.periscope,
        done: (p) => p.periscopeOpen,
      },
      {
        do: 'Turn it with the crank on its right',
        why: 'It turns a quarter of the way round for each turn of the crank',
        hint: 'Grip the small crank beside the window and wind it round',
        tank: 'PERISCOPE CRANK: right of the window',
        pad: pad('right', ['grip'], 'wind', 'Right grip on the knob: wind it round'),
        target: C.periscope,
        done: (p) => Math.abs(p.periscopeDeg) >= 20,
        progress: (p) => unit(Math.abs(p.periscopeDeg) / 20),
      },
      {
        do: 'Wind it back to face ahead',
        why: 'Know where it points before you steer by it',
        hint: 'Wind the crank the other way until the view is straight ahead',
        tank: 'PERISCOPE CRANK: wind it back',
        pad: pad('right', ['grip'], 'wind', 'Right grip: wind the other way'),
        target: C.periscope,
        done: (p) => Math.abs(p.periscopeDeg) < 5,
        progress: (p) => closeness(p.periscopeDeg, 5, 25),
      },
      {
        do: 'Open your hatch: turn the latch outside its rim',
        why: 'Hatches open let in light and air, and you can look out',
        hint: 'Reach up past the hatch rim, grip the round knob and turn it a quarter turn out',
        tank: 'HATCH LATCH: the knob outside the hatch rim, overhead',
        pad: pad('either', ['grip'], 'turn', 'Reach up, grip the knob, turn it out'),
        target: C.hatch,
        done: (p) => p.hatchOpen,
      },
      {
        do: 'Raise your seat to drive head out',
        why: 'Head out sees far more, but is exposed under fire',
        hint: 'The seat lever beside your right thigh: grip it and pull it back',
        tank: 'SEAT LEVER: beside your right thigh',
        pad: pad('right', ['grip'], 'pull', 'Right grip on the lever: pull it back'),
        target: C.seat,
        done: (p) => p.headOut,
        wrong: (p) => (p.hatchOpen ? '' : 'Open the hatch first: the seat rises through it'),
      },
      {
        do: 'Seat down, then shut the hatch',
        why: 'Close up before a fight: the slit and periscope still see',
        hint: 'Seat lever again, then turn the latch back along the rim',
        tank: 'SEAT LEVER, then HATCH LATCH',
        pad: pad('either', ['grip'], 'pull', 'Grip the seat lever, pull; then the latch'),
        target: C.seat,
        done: (p) => !p.headOut && !p.hatchOpen,
        progress: (p) => (p.headOut ? 0 : 0.5) + (p.hatchOpen ? 0 : 0.5),
      },
    ],
  },
  {
    // Each step says what to do with the player's own gearbox (John, 23 December 2026: it assumed Automatic), and the
    // heat comes on over a few seconds just past the TEMP lamp, not straight to knocking (it all happened at once).
    id: 'd5',
    course: 'driver',
    title: 'Mud and heat',
    button: 'Mud',
    intro: 'Crossing mud without bogging, and cooling an engine running hot',
    setup: { seat: 'driver', map: 'biathlon', place: 'mud', engine: 'warm', parkingBrake: false, settings: {} },
    steps: [
      {
        do: 'Tillers half forward: ease into the mud ahead',
        why: 'Mud drags at the tracks: a steady, gentle push keeps you going',
        hint: 'Both tillers about halfway, never right forward: right forward spins the tracks',
        tank: 'TILLERS: both about halfway forward',
        pad: pad('both', ['grip'], 'push', 'Both grips: push about halfway'),
        target: C.tillerRight,
        manual: {
          do: '3rd gear, half accelerator: ease into the mud',
          hint: 'Pull away in 2nd, change up to 3rd before the mud, then hold the right trigger about halfway',
          tank: 'GEAR LEVER to 3rd, ACCELERATOR (right trigger) halfway',
          pad: pad('right', ['stick', 'trigger'], 'stick-forward', 'Thumbstick to 3rd; right trigger halfway'),
          target: C.gear,
        },
        done: (p) => p.mud >= 0.5,
        progress: (p) => unit(p.mud / 0.5),
        wrong: (p) =>
          p.kmh > MUD_KMH
            ? 'Too fast: the mud will stop you short. Ease off'
            : realControls(p.mode) && p.lever > 3
              ? "4th can't pull through mud: change down to 3rd"
              : stalledLine(p),
      },
      {
        do: 'Keep it steady and gentle until you are out',
        why: 'Floor it and the tracks spin and dig in, and you bog down',
        hint: 'Hold the tillers still, about halfway: spinning tracks dig deeper',
        tank: 'TILLERS: still, about halfway',
        pad: pad('both', ['grip'], 'push', 'Both grips: hold about halfway'),
        target: null,
        manual: {
          do: 'Throttle steady, no gear changes, until you are out',
          hint: 'Right trigger about halfway and hold it there: changing gear in the mud stops you',
          tank: 'ACCELERATOR (right trigger): steady, about halfway',
          pad: pad('right', ['trigger'], 'press', 'Right trigger: hold it about halfway'),
          target: null,
        },
        // Begun in the mud (the step before ends there): out of it, and on 15 m.
        done: (p, m) => p.mud === 0 && p.odometer - m.odometer > 15,
        progress: (p, m) => (p.mud > 0 ? 0.5 * unit(1 - p.mud) : 0.5 + 0.5 * unit((p.odometer - m.odometer) / 30)),
        wrong: (p) =>
          stalledLine(p) ||
          (p.sink > 0.6
            ? 'Digging in: ease off, or back out gently and try again'
            : p.sink > 0.1
              ? 'The tracks are spinning: ease off the throttle'
              : p.mud > 0 && stopped(p) && realControls(p.mode) && p.lever >= 3
                ? 'Too few revs to pull: a little more accelerator, or 2nd'
                : ''),
      },
      {
        do: 'Watch the WATER gauge climb into the red',
        why: 'Revving past 2,250 rpm in a low gear does this: TEMP lights at 100',
        hint: 'Look down between the tillers: the WATER gauge needle, and the amber TEMP lamp',
        tank: 'WATER gauge and TEMP lamp, between the tillers',
        pad: head('look', 'Look down at the gauges'),
        target: C.gauges,
        enter: { heat: 'rise' },
        done: (p, _m, t) => p.coolant >= HOT_COOLANT && t >= 3,
        progress: (p) => unit((p.coolant - 90) / (HOT_COOLANT - 90)),
      },
      {
        do: 'Stop, and let it idle till TEMP goes out',
        why: "Idling cools it. Left hot it knocks, stalls and won't restart",
        hint: 'Tillers upright to stop, hands off: idling, the needle falls out of the red',
        tank: 'TILLERS upright; watch the TEMP lamp',
        pad: pad('both', ['grip'], 'pull', 'Bring both tillers upright, then let go'),
        target: C.gauges,
        manual: {
          do: 'Stop, lever to neutral, idle till TEMP goes out',
          hint: 'Off the accelerator, tillers back to stop (Clutch: left trigger in), stick back to neutral, then wait',
          tank: 'TILLERS back, then GEAR LEVER to N',
          pad: pad('right', ['stick'], 'stick-back', 'Stopped: thumbstick back to neutral'),
          target: C.gear,
        },
        done: (p) => stopped(p) && p.running && p.coolant < HOT_COOLANT && (!realControls(p.mode) || p.lever === NEUTRAL),
        progress: (p) =>
          (stopped(p) ? 0.2 : 0) +
          (!realControls(p.mode) || p.lever === NEUTRAL ? 0.2 : 0) +
          0.6 * unit((LESSON_HOT_COOLANT - p.coolant) / (LESSON_HOT_COOLANT - HOT_COOLANT)),
        wrong: stalledLine,
      },
    ],
  },
];

/** Every lesson, course by course: the Driver, Gunner (F4.5b) and Commander (F4.5c) courses, then the Crew drills (F4.5d). */
export const LESSONS: readonly Lesson[] = [...DRIVER_LESSONS, ...GUNNER_LESSONS, ...COMMANDER_LESSONS, ...CREW_DRILLS];

export function lessonById(id: string): Lesson | null {
  return LESSONS.find((l) => l.id === id) ?? null;
}

export type RunPhase = 'idle' | 'setup' | 'on' | 'done';

/**
 * One lesson being run on this page: getting set up, then each step in
 * turn, ticked off from the probe, then done with its time. `v` bumps on
 * every change the board or menu would show.
 */
export class TrainingRun {
  lesson: Lesson | null = null;
  phase: RunPhase = 'idle';
  /** The step on now (its index), when it began and when the lesson did (the probe's clock, s). */
  index = 0;
  stepAt = 0;
  startAt = 0;
  /** How long the finished lesson took, s. */
  seconds = 0;
  /** The last step done (its index, -1 none) and when, for its why. */
  lastDone = -1;
  lastDoneAt = -Infinity;
  /** Steps skipped this lesson. */
  skipped = 0;
  /** Resting after a step done until this time (the probe's clock, s), -1 not: the next step shows then. */
  restUntil = -1;
  v = 0;
  readonly memory: StepMemory = {
    heading: 0,
    odometer: 0,
    turned: 0,
    peak: 0,
    since: -1,
    shots: 0,
    hits: 0,
    crank: 0,
    hold: 0,
    holds: false,
    lapsed: false,
  };
  /** Why the lesson ended early ('' it didn't): a crew drill's tank knocked out. */
  failed = '';
  private lastHeading = 0;
  /** The step whose `enter` the system has yet to apply (-1 none). */
  pendingEnter = -1;

  start(lesson: Lesson): void {
    this.lesson = lesson;
    this.phase = 'setup';
    this.index = 0;
    this.lastDone = -1;
    this.lastDoneAt = -Infinity;
    this.skipped = 0;
    this.seconds = 0;
    this.pendingEnter = -1;
    this.restUntil = -1;
    this.failed = '';
    this.v++;
  }

  stop(): void {
    this.lesson = null;
    this.phase = 'idle';
    this.pendingEnter = -1;
    this.restUntil = -1;
    this.v++;
  }

  /** The setup is in place (the seat, the map, the tank): the first step begins. */
  begin(p: Readonly<TrainingProbe>, now: number): void {
    if (this.phase !== 'setup') return;
    this.phase = 'on';
    this.startAt = now;
    this.enterStep(0, p, now);
  }

  /** The step on now: none while resting after one done (its arrow and hint go). */
  get step(): TrainingStep | null {
    return this.phase === 'on' && this.lesson && this.restUntil < 0 ? (this.lesson.steps[this.index] ?? null) : null;
  }

  /** Resting after a step done, before the next shows. */
  get resting(): boolean {
    return this.phase === 'on' && this.restUntil >= 0;
  }

  /** Each frame while on: follow the turn, tick the step off once done, and after the rest show the next. True if it moved on. */
  update(p: Readonly<TrainingProbe>, now: number): boolean {
    if (this.resting) {
      if (now < this.restUntil) return false;
      this.enterStep(this.index + 1, p, now);
      return true;
    }
    const step = this.step;
    if (!step) return false;
    this.memory.turned += angleDelta(p.heading, this.lastHeading);
    this.lastHeading = p.heading;
    if (this.pendingEnter >= 0) return false;
    const failed = this.lesson!.failed?.(p) ?? '';
    if (failed !== '') {
      this.failed = failed;
      this.phase = 'done';
      this.seconds = now - this.startAt;
      this.v++;
      return true;
    }
    if (!step.done(p, this.memory, now - this.stepAt)) return false;
    this.next(p, now);
    return true;
  }

  /**
   * How far the step on now is towards done, 0 to 1, for its bar: its own
   * measure, or a held condition's hold; -1 none (a step with neither, or
   * none on). Call after update, which ticks the condition.
   */
  progress(p: Readonly<TrainingProbe>, now: number): number {
    const step = this.step;
    if (!step || this.pendingEnter >= 0) return -1;
    if (step.progress) return unit(step.progress(p, this.memory, now - this.stepAt));
    return this.memory.holds ? this.memory.hold : -1;
  }

  /** What the player is doing wrong on the step on now ('' nothing, or no step). */
  wrong(p: Readonly<TrainingProbe>, now: number): string {
    const step = this.step;
    if (!step?.wrong || this.pendingEnter >= 0) return '';
    return step.wrong(p, this.memory, now - this.stepAt);
  }

  /**
   * A crew drill's state as the host sends it (the `training` event): this
   * page shows the host's lesson, step and rest rather than ticking its own.
   * True if anything shown changed.
   */
  follow(lesson: Lesson, s: Readonly<TrainingShared>, p: Readonly<TrainingProbe>, now: number): boolean {
    if (this.lesson !== lesson) {
      this.start(lesson);
      this.startAt = now - s.seconds;
    }
    let changed = false;
    if (s.phase !== this.phase) {
      this.phase = s.phase;
      changed = true;
    }
    if (s.index !== this.index) {
      this.enterStep(s.index, p, now);
      this.pendingEnter = -1;
      changed = true;
    }
    const resting = s.restLeft > 0;
    if (resting !== this.restUntil >= 0) {
      this.restUntil = resting ? now + s.restLeft : -1;
      changed = true;
    }
    if (s.lastDone !== this.lastDone) {
      this.lastDone = s.lastDone;
      this.lastDoneAt = now;
      changed = true;
    }
    if (s.skipped !== this.skipped || s.failed !== this.failed) {
      this.skipped = s.skipped;
      this.failed = s.failed;
      changed = true;
    }
    if (this.phase === 'done') this.seconds = s.seconds;
    if (changed) this.v++;
    return changed;
  }

  /** This run as the host sends it to a guest (a crew drill's), into `out`. */
  share(now: number, out: TrainingShared): TrainingShared {
    out.id = this.lesson?.id ?? '';
    out.phase = this.phase;
    out.index = this.index;
    out.lastDone = this.lastDone;
    out.restLeft = this.restUntil >= 0 ? Math.max(0.01, this.restUntil - now) : 0;
    out.skipped = this.skipped;
    out.failed = this.failed;
    out.seconds = this.phase === 'done' ? this.seconds : now - this.startAt;
    return out;
  }

  /** Skip the step on now (the menu's Skip step); resting, show the next at once. */
  skip(p: Readonly<TrainingProbe>, now: number): void {
    if (this.resting) {
      this.enterStep(this.index + 1, p, now);
      return;
    }
    if (!this.step) return;
    this.skipped++;
    this.next(p, now, false);
  }

  /** Move past the step on now, neither counted skipped nor rested after: a crew drill's step the AI crewmate can't do in its seat. */
  pass(p: Readonly<TrainingProbe>, now: number): void {
    if (this.step) this.next(p, now, false);
  }

  /** Whether the step on now has gone undone long enough for its hint. */
  hinting(now: number): boolean {
    return this.step !== null && now - this.stepAt >= HINT_SECONDS;
  }

  /** The step on now done (or skipped, `rest` false: no rest after it). */
  private next(p: Readonly<TrainingProbe>, now: number, rest = true): void {
    const lesson = this.lesson!;
    this.lastDone = this.index;
    this.lastDoneAt = now;
    if (this.index + 1 >= lesson.steps.length) {
      this.phase = 'done';
      this.seconds = now - this.startAt;
      this.v++;
      return;
    }
    if (!rest || lesson.steps[this.index].rest === false || now - this.stepAt < QUICK_SECONDS) {
      this.enterStep(this.index + 1, p, now);
      return;
    }
    this.restUntil = now + REST_SECONDS;
    this.v++;
  }

  private enterStep(i: number, p: Readonly<TrainingProbe>, now: number): void {
    this.restUntil = -1;
    this.index = i;
    this.stepAt = now;
    const m = this.memory;
    m.heading = p.heading;
    m.odometer = p.odometer;
    m.turned = 0;
    m.peak = 0;
    m.since = -1;
    m.shots = p.shots;
    m.hits = p.hits;
    m.crank = p.crankTurns;
    m.hold = 0;
    m.holds = false;
    m.lapsed = false;
    this.lastHeading = p.heading;
    this.pendingEnter = this.lesson!.steps[i].enter ? i : -1;
    this.v++;
  }

  /** The system has applied the step's `enter`: its clock starts now. */
  entered(p: Readonly<TrainingProbe>, now: number): void {
    if (this.pendingEnter < 0) return;
    this.pendingEnter = -1;
    this.stepAt = now;
    this.memory.heading = p.heading;
    this.memory.odometer = p.odometer;
    this.memory.shots = p.shots;
    this.memory.hits = p.hits;
    this.memory.crank = p.crankTurns;
    this.lastHeading = p.heading;
  }
}

/**
 * A crew drill's run as the host shares it (the reliable `training` event,
 * F4.5d): the lesson, its phase and step, the step just done, how long the
 * rest after it has to go (0 none), the steps skipped, why it failed, and
 * its time so far (or its time, done).
 */
export interface TrainingShared {
  id: string;
  phase: RunPhase;
  index: number;
  lastDone: number;
  restLeft: number;
  skipped: number;
  failed: string;
  seconds: number;
}

export function createShared(): TrainingShared {
  return { id: '', phase: 'idle', index: 0, lastDone: -1, restLeft: 0, skipped: 0, failed: '', seconds: 0 };
}

const PHASES: readonly RunPhase[] = ['idle', 'setup', 'on', 'done'];

/** A `training` event's body read back, or null if it isn't one (a lesson that isn't a crew drill included). */
export function readShared(raw: unknown): TrainingShared | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const e = raw as Record<string, unknown>;
  if (!PHASES.includes(e.phase as RunPhase)) return null;
  // No drill (stopped): nothing else to read.
  if (e.id === '' || e.phase === 'idle') return createShared();
  const lesson = typeof e.id === 'string' ? lessonById(e.id) : null;
  if (!lesson?.crew) return null;
  const n = (v: unknown, lo: number, hi: number) => (typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi ? v : null);
  const steps = lesson?.steps.length ?? 1;
  const index = n(e.index, 0, steps - 1);
  const lastDone = n(e.lastDone, -1, steps - 1);
  const restLeft = n(e.restLeft, 0, 60);
  const skipped = n(e.skipped, 0, steps);
  const seconds = n(e.seconds, 0, 36000);
  if (index === null || lastDone === null || restLeft === null || skipped === null || seconds === null) return null;
  const failed = typeof e.failed === 'string' ? e.failed.slice(0, 80) : '';
  return { id: e.id as string, phase: e.phase as RunPhase, index, lastDone, restLeft, skipped, failed, seconds };
}

/** The smallest turn from b to a, rad. */
export function angleDelta(a: number, b: number): number {
  let d = a - b;
  while (d > Math.PI) d -= 2 * Math.PI;
  while (d < -Math.PI) d += 2 * Math.PI;
  return d;
}

/** What the board's note line says, and how it is coloured: the last step's why, a hint once stuck, what is wrong, a step done, the lesson's intro, or what comes after it. */
export type BoardNoteKind = 'why' | 'hint' | 'wrong' | 'done' | 'intro' | 'next';

/**
 * What the crew board says for a lesson. `objective` and `tasks` are the
 * orders board's usual lines (the step just done crossed off, the step on
 * now, its why or hint); the rest is the training layout's (docs/training.md
 * "The training board"): the step in big words, the control in the tank, the
 * controller's picture and words, a note, the step after, and in a crew
 * drill what the crewmate is doing.
 */
export interface TrainingBoard {
  objective: string;
  tasks: { text: string; done: boolean }[];
  title: string;
  course: string;
  state: 'setup' | 'on' | 'rest' | 'done';
  /** The step on now, from 1 (0 while getting ready), and how many there are; how many are done. */
  step: number;
  steps: number;
  doneSteps: number;
  now: string;
  tank: string;
  pad: StepPad | null;
  note: { kind: BoardNoteKind; text: string } | null;
  next: string;
  crew: string;
  /** A crew drill under fire: the hits the tank has taken, as the board writes them ('' none; TrainingSystem sets it). */
  hits: string;
}

/** The part of `step` that `seat` does: the step itself, or in a crew drill the other seat's part when the step is the crewmate's. */
export function partFor(step: TrainingStep, seat: SeatId, manual = false): StepPart {
  if (step.by && step.by !== seat && step.other) return step.other;
  if (manual && step.manual) return step.manual;
  return step;
}

/** The step's hint, as the gearbox has it (`manual`: Stick shift or the Clutch). */
export function hintFor(step: TrainingStep, manual = false): string {
  return manual && step.manual ? step.manual.hint : step.hint;
}

/** Whether the board shows the last step's why: while resting after it, and WHY_SECONDS into the next step. */
export function whyShowing(run: TrainingRun, now: number): boolean {
  return run.phase === 'on' && run.lastDone >= 0 && (run.resting || now - run.stepAt < WHY_SECONDS);
}

/** The time as the board writes it: 1:42. */
function clock(t: number): string {
  const s = Math.max(0, Math.round(t));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/**
 * The board for `run` at `now`, for a player in `seat`: the lesson and its
 * step count; the step just done crossed off, the step on now, then what
 * the player is doing wrong, its hint once stuck, or the last step's why
 * while it is fresh; or the lesson done, its time and choice. `choiceLabel`
 * names the setting the lesson offers ('' none); `wrong` is the run's
 * wrong line now; `manual`, the gearbox is Stick shift or the Clutch.
 */
export function trainingBoard(
  run: TrainingRun,
  now: number,
  choiceLabel = '',
  seat: SeatId = 'driver',
  wrong = '',
  manual = false,
): TrainingBoard | null {
  const lesson = run.lesson;
  if (!lesson || run.phase === 'idle') return null;
  const name = `Training: ${lesson.title}`;
  const board: TrainingBoard = {
    objective: name,
    tasks: [],
    title: lesson.title,
    course: lesson.crew ? 'Crew drill' : `${COURSE_NAMES[lesson.course]} course`,
    state: 'setup',
    step: 0,
    steps: lesson.steps.length,
    doneSteps: 0,
    now: '',
    tank: '',
    pad: null,
    note: null,
    next: '',
    crew: '',
    hits: '',
  };
  if (run.phase === 'setup') {
    board.tasks.push({ text: 'Getting ready...', done: false });
    board.now = 'Getting ready...';
    board.note = { kind: 'intro', text: lesson.intro };
    board.next = partFor(lesson.steps[0], seat, manual).do;
    return board;
  }
  if (run.phase === 'done') {
    const time = `${run.failed ? `${run.failed}. Stopped after` : 'Done in'} ${clock(run.seconds)}${run.skipped ? `, ${run.skipped} skipped` : ''}`;
    const after = run.failed
      ? 'Try again: Y menu, Restart lesson'
      : choiceLabel
        ? `Choose your ${choiceLabel.toLowerCase()} on the menu`
        : 'Next lesson: on the menu (Y)';
    board.tasks.push({ text: time, done: true }, { text: after, done: false });
    board.state = 'done';
    board.step = lesson.steps.length;
    board.doneSteps = run.failed ? run.index : lesson.steps.length;
    board.now = run.failed ? run.failed : 'Lesson done!';
    board.note = { kind: run.failed ? 'wrong' : 'done', text: time };
    board.next = after;
    return board;
  }
  const step = lesson.steps[run.index];
  const part = partFor(step, seat, manual);
  const last = run.lastDone >= 0 ? partFor(lesson.steps[run.lastDone], seat, manual) : null;
  if (last) board.tasks.push({ text: last.do, done: true });
  if (!run.resting) board.tasks.push({ text: part.do, done: false });
  const hinting = run.hinting(now);
  if (wrong !== '' && !run.resting) board.tasks.push({ text: wrong, done: false });
  else if (hinting) board.tasks.push({ text: hintFor(step, manual), done: false });
  else if (whyShowing(run, now)) board.tasks.push({ text: `Why: ${lesson.steps[run.lastDone].why}`, done: false });
  board.objective = `${name} (${run.index + 1} of ${lesson.steps.length})`;
  board.step = run.index + 1;
  board.doneSteps = run.resting ? run.index + 1 : run.index;
  if (run.resting && last) {
    board.state = 'rest';
    board.now = last.do;
    board.note = { kind: 'done', text: `Done! ${lesson.steps[run.lastDone].why}` };
    const after = lesson.steps[run.index + 1];
    board.next = after ? partFor(after, seat, manual).do : '';
    board.step = run.lastDone + 1;
  } else {
    board.state = 'on';
    board.now = part.do;
    board.tank = part.tank;
    board.pad = part.pad;
    // Only the seat that does the step is helped or warned; the other is told what its crewmate does.
    const mine = part !== step.other;
    if (wrong !== '' && mine) board.note = { kind: 'wrong', text: wrong };
    else if (hinting && mine) board.note = { kind: 'hint', text: hintFor(step, manual) };
    else if (whyShowing(run, now)) board.note = { kind: 'why', text: `Why: ${lesson.steps[run.lastDone].why}` };
    const after = lesson.steps[run.index + 1];
    board.next = after ? partFor(after, seat, manual).do : '';
  }
  if (lesson.crew && step.by) {
    const theirs = step.by === seat ? step.other?.do : step.do;
    if (theirs) board.crew = `Your crewmate: ${theirs}`;
  }
  return board;
}

/** The lessons done, kept between visits: `d1,d3`. */
export function readProgress(saved: string | null): Set<string> {
  const done = new Set<string>();
  for (const id of (saved ?? '').split(',')) if (lessonById(id)) done.add(id);
  return done;
}

export function writeProgress(done: ReadonlySet<string>): string {
  return LESSONS.filter((l) => done.has(l.id))
    .map((l) => l.id)
    .join(',');
}

/** The next lesson to suggest: the first not done in course order, or null when all are. */
export function nextLesson(done: ReadonlySet<string>): Lesson | null {
  return LESSONS.find((l) => !done.has(l.id)) ?? null;
}
