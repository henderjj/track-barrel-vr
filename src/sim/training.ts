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
import { chokeLevel, CHOKE_COOLANT, CHOKE_HOLD } from './engine.js';
import { type Gear, type GearboxMode, NEUTRAL } from './gearbox.js';
import { THROW_WARN } from './going.js';
import { GUNNER_LESSONS } from './training-gunner.js';
import { COMMANDER_LESSONS, type CommanderProbe, createCommanderProbe } from './training-commander.js';

/** The courses, in the order the Training page lists them (John's pick, 2026-12-04: courses by seat). */
export type CourseId = 'driver' | 'gunner' | 'commander' | 'crew';
export const COURSE_NAMES: Readonly<Record<CourseId, string>> = {
  driver: 'Driver',
  gunner: 'Gunner',
  commander: 'Commander',
  crew: 'Crew drills',
};

/** The settings a lesson can try each way and then offer as a choice (keys of LIVE_ITEMS, src/live-settings.ts). */
export type TrialKey = 'engine' | 'gearbox' | 'hatches' | 'hullmark' | 'card' | 'mapnav';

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
  heat?: 'hot' | 'normal';
  /** The gear lever to a notch (Stick shift and Clutch). */
  lever?: Gear;
}

export interface TrainingStep {
  /** What to do, ten words or fewer: the board's task and the marker's tag. */
  do: string;
  /** Why it matters, one line, shown under the next step once this one is done. */
  why: string;
  /** More help, shown after HINT_SECONDS stuck on it. */
  hint: string;
  target: StepTarget;
  enter?: StepEnter;
  /** False: no rest after it, the next step at once (the hard turn: the next says to ease it before a track comes off). */
  rest?: boolean;
  /** Done: from the probe now, this step's memory, and how long it has been on, s. */
  done(p: Readonly<TrainingProbe>, m: StepMemory, t: number): boolean;
}

/** Where a lesson starts: the seat, the map, the tank (at the map's start or short of a driving obstacle), the engine and brake, and the settings it begins with. */
export interface LessonSetup {
  seat: SeatId;
  map: 'training' | 'biathlon';
  /** At the map's start, short of a driving obstacle, or halted in the biathlon's first firing box with line practice on (G5). */
  place: 'start' | 'mud' | 'slalom' | 'line';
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
}

/**
 * The marker over a step's control (src/scene-assets/training-marker.scene-asset.ts):
 * an arrow `arrow` m long and `width` across, its tip `above` m over the
 * control's handle, bobbing `bob` m; the tag's middle `tagUp` m over the
 * tip, `tagWidth` by `tagHeight` m (its canvas TAG_PIXELS); amber.
 */
export const MARKER = {
  arrow: 0.05,
  width: 0.02,
  above: 0.03,
  bob: 0.008,
  tagUp: 0.095,
  tagWidth: 0.2,
  tagHeight: 0.0625,
  color: 0xffb020,
} as const;
export const TAG_PIXELS = [512, 160] as const;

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

/** Whether `now` has held true for `seconds` (it remembers since when in the step's memory; false again starts it over). */
function held(now: boolean, m: StepMemory, t: number, seconds: number): boolean {
  if (!now) {
    m.since = -1;
    return false;
  }
  if (m.since < 0) m.since = t;
  return t - m.since >= seconds;
}

/** The Driver course (F4.5a): five lessons in the driver's seat. */
export const DRIVER_LESSONS: readonly Lesson[] = [
  {
    id: 'd1',
    course: 'driver',
    title: 'Start the engine',
    button: 'Engine',
    setup: { seat: 'driver', map: 'training', place: 'start', engine: 'off', parkingBrake: true, settings: { engine: 'starter' } },
    choice: 'engine',
    steps: [
      {
        do: 'Hold the green STARTER button',
        why: 'Starter button: one press does the whole start-up',
        hint: 'On the instrument box at your left: press it with a fingertip',
        target: C.starter,
        done: (p) => p.running,
      },
      {
        do: 'Full procedure now: BATTERY switch on',
        why: 'The battery feeds the starter, the lamps and the voltmeter',
        hint: 'The blue toggle on the instrument box: flick it with a fingertip',
        target: C.battery,
        enter: { settings: { engine: 'full' }, engine: 'off' },
        done: (p) => p.power,
      },
      {
        do: 'IGNITION switch on',
        why: 'No ignition, no spark: it would turn over but never fire',
        hint: 'The yellow toggle right of the battery switch',
        target: C.ignition,
        done: (p) => p.ignition,
      },
      {
        do: 'Pull the CHOKE knob right out',
        why: 'A cold engine needs a rich mixture to catch',
        hint: 'The T-handle under the switches: grip it and pull',
        target: C.choke,
        done: (p) => chokeLevel(p.choke) === 1,
      },
      {
        do: 'Hold the starter until the engine catches',
        why: 'The voltmeter dips as it cranks, then charges at 28 V',
        hint: 'Keep holding: a cold engine takes a few seconds. Stalled? Choke out and try again',
        target: C.starter,
        done: (p) => p.running,
      },
      {
        do: 'Push the choke in to half, and let it settle',
        why: 'Full choke too long floods it; half keeps it running cold',
        hint: 'Push the T-handle until it clicks at the middle notch, then wait',
        target: C.choke,
        done: (p, m, t) => held(p.running && chokeLevel(p.choke) === 0.5, m, t, CHOKE_HOLD),
      },
      {
        do: 'Warmed up for you: choke fully in',
        why: `Once past ${CHOKE_COOLANT} °C it needs no choke; left out it runs rough`,
        hint: 'Push the T-handle all the way in. Stalled? Restart it',
        target: C.choke,
        enter: { heat: 'normal' },
        done: (p) => p.running && chokeLevel(p.choke) === 0,
      },
    ],
  },
  {
    id: 'd2',
    course: 'driver',
    title: 'Move off and steer',
    button: 'Moving',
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
        do: 'Parking brake off: trigger, then push its lever down',
        why: 'The brake locks both tracks; the red BRAKE lamp shows it',
        hint: 'The lever by your left knee: hold its trigger to free the latch',
        target: C.brake,
        done: (p) => !p.parkingBrake,
      },
      {
        do: 'Push both tillers forward to drive off',
        why: "Automatic: each tiller is its own track's throttle",
        hint: 'Grip both handles by your knees and push them away from you',
        target: C.tillerRight,
        done: (p) => p.kmh >= MOVING_KMH,
      },
      {
        do: 'Ease the left tiller back to turn left',
        why: 'The left track slows, so the tank swings left',
        hint: 'Keep the right tiller forward and draw the left one towards you',
        target: C.tillerLeft,
        done: (_p, m) => m.turned >= TURN_DONE,
      },
      {
        do: 'Now ease the right tiller back to turn right',
        why: 'Gentle turns keep the tracks on: hard ones at speed throw them',
        hint: 'Left tiller forward, right tiller towards you',
        target: C.tillerRight,
        done: (_p, m) => m.turned <= -TURN_DONE,
      },
      {
        // The tracks groan, and the board warns, from THROW_WARN: about 27 km/h in a full turn (src/sim/going.ts).
        do: 'Flat out, then turn: listen to the tracks',
        why: 'The groan is the tracks straining: ease off or they come off',
        hint: 'Both tillers right forward; near top speed, ease one back',
        target: null,
        rest: false,
        done: (p) => p.side >= THROW_WARN || p.strain > 0 || p.thrown !== 0,
      },
      {
        do: 'Ease the turn before a track comes off',
        why: 'A thrown track holds the tank for 40 s while it is refitted',
        hint: 'Straighten up or slow down until the groan stops',
        target: null,
        done: (p) => p.side < 0.75 * THROW_WARN && p.strain < 0.05 && p.thrown === 0,
      },
      {
        do: 'Let go to stop, then pull both back to reverse',
        why: 'Reverse only goes in with the tank stopped',
        hint: 'Handles upright till it stops, then draw both towards you',
        target: C.tillerLeft,
        done: (p) => p.kmh <= -2,
      },
      {
        do: 'Stop, then parking brake on: pull its lever up',
        why: 'Always park on the brake: the tank can roll on a slope',
        hint: 'Tillers to the middle, then lift the lever by your left knee',
        target: C.brake,
        done: (p) => p.parkingBrake && stopped(p),
      },
    ],
  },
  {
    id: 'd3',
    course: 'driver',
    title: 'Gears',
    button: 'Gears',
    setup: { seat: 'driver', map: 'training', place: 'start', engine: 'warm', parkingBrake: false, settings: { gearbox: 'stick' } },
    choice: 'gearbox',
    steps: [
      {
        do: 'Stick shift: gear lever into 2nd',
        why: 'Crews pulled away in 2nd; 1st is for hills and mud',
        hint: 'The lever on the gearbox at your right knee: push it two notches forward',
        target: C.gear,
        enter: { lever: NEUTRAL },
        done: (p) => p.lever === 2 && p.gear === 2,
      },
      {
        do: 'Squeeze the right trigger: accelerate away',
        why: 'With a real gearbox the tillers only brake and steer',
        hint: 'Hold a tiller and squeeze its trigger gently',
        target: null,
        done: (p) => p.kmh >= MOVING_KMH,
      },
      {
        do: 'Change up to 3rd as the revs rise',
        why: 'Change up early: past 2,250 rpm a low gear heats the engine',
        hint: 'One notch forward on the gear lever',
        target: C.gear,
        done: (p) => p.gear === 3,
      },
      {
        do: 'Slow down, then change down to 2nd',
        why: 'Too low a gear for the speed and the gears grind',
        hint: 'Let the trigger go, pull both tillers back a little, then the lever back a notch',
        target: C.gear,
        done: (p) => p.gear === 2,
      },
      {
        do: 'Clutch now: stop and hold the left trigger in',
        why: 'The clutch lets a gear go in without grinding',
        hint: 'Pull both tillers back to stop; the left trigger is the clutch pedal',
        target: null,
        enter: { settings: { gearbox: 'clutch' } },
        done: (p) => stopped(p) && p.clutch >= 0.8,
      },
      {
        do: 'Clutch in, 2nd gear, ease out with the accelerator',
        why: 'Let it out too fast with too few revs and it stalls',
        hint: 'Lever to 2nd, right trigger gently, then let the left trigger out slowly',
        target: C.gear,
        enter: { lever: NEUTRAL },
        done: (p) => p.gear === 2 && p.kmh >= MOVING_KMH && p.clutch < 0.2,
      },
      {
        do: 'Clutch in, change to 3rd, clutch out',
        why: 'Each change: clutch in, lever, clutch out',
        hint: 'Left trigger in, lever a notch forward, left trigger out',
        target: C.gear,
        done: (p) => p.gear === 3 && p.clutch < 0.2,
      },
    ],
  },
  {
    id: 'd4',
    course: 'driver',
    title: 'Seeing out',
    button: 'Seeing out',
    setup: { seat: 'driver', map: 'training', place: 'start', engine: 'warm', parkingBrake: true, settings: { hatches: 'none' } },
    choice: 'hatches',
    steps: [
      {
        do: 'Sit up and look into the periscope above',
        why: 'The periscope sees over the hull when the slit is too low',
        hint: 'Its window is just above your eyes: lean forward and look up into it',
        target: C.periscope,
        done: (p) => p.periscopeOpen,
      },
      {
        do: 'Turn it with the crank on its right',
        why: 'It turns a quarter of the way round for each turn of the crank',
        hint: 'Grip the small crank beside the window and wind it',
        target: C.periscope,
        done: (p) => Math.abs(p.periscopeDeg) >= 20,
      },
      {
        do: 'Wind it back to face ahead',
        why: 'Know where it points before you steer by it',
        hint: 'Wind the crank the other way until the view is straight ahead',
        target: C.periscope,
        done: (p) => Math.abs(p.periscopeDeg) < 5,
      },
      {
        do: 'Open your hatch: turn the latch outside its rim',
        why: 'Hatches open let in light and air, and you can look out',
        hint: 'Reach up past the hatch rim and turn the latch a quarter turn out',
        target: C.hatch,
        done: (p) => p.hatchOpen,
      },
      {
        do: 'Raise your seat to drive head out',
        why: 'Head out sees far more, but is exposed under fire',
        hint: 'The seat lever by your right side: pull it up',
        target: C.seat,
        done: (p) => p.headOut,
      },
      {
        do: 'Seat down, then shut the hatch',
        why: 'Close up before a fight: the slit and periscope still see',
        hint: 'Seat lever again, then turn the latch back along the rim',
        target: C.seat,
        done: (p) => !p.headOut && !p.hatchOpen,
      },
    ],
  },
  {
    id: 'd5',
    course: 'driver',
    title: 'Mud and heat',
    button: 'Mud',
    setup: { seat: 'driver', map: 'biathlon', place: 'mud', engine: 'warm', parkingBrake: false, settings: {} },
    steps: [
      {
        do: 'Drive slowly into the mud ahead',
        why: 'Mud drags hard: over 14 km/h the tracks dig in',
        hint: 'Gently forward: in a low gear with Stick shift or Clutch',
        target: null,
        done: (p) => p.mud >= 0.5,
      },
      {
        do: 'Keep going gently until you are out',
        why: 'Bogged? Back out gently, or rock it on and back',
        hint: 'Slow and steady: spinning tracks dig deeper',
        target: null,
        // Begun in the mud (the step before ends there): out of it, and on 15 m.
        done: (p, m) => p.mud === 0 && p.odometer - m.odometer > 15,
      },
      {
        do: 'The engine is hot now: see the TEMP lamp',
        why: 'Labouring past 2,250 rpm in a low gear heats the coolant',
        hint: 'The amber TEMP lamp, and the WATER gauge in the red',
        target: C.gauges,
        enter: { heat: 'hot' },
        done: (_p, _m, t) => t >= 5,
      },
      {
        do: 'Stop and let it idle before it knocks',
        why: "Too hot it knocks, then stalls and won't restart till it cools",
        hint: 'Tillers back to stop, let the revs fall to idle',
        target: C.gauges,
        done: (p) => stopped(p) && p.rpm < 1000,
      },
    ],
  },
];

/** Every lesson, course by course: the Driver, Gunner (F4.5b) and Commander (F4.5c) courses. The Crew drills follow in F4.5d. */
export const LESSONS: readonly Lesson[] = [...DRIVER_LESSONS, ...GUNNER_LESSONS, ...COMMANDER_LESSONS];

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
  readonly memory: StepMemory = { heading: 0, odometer: 0, turned: 0, peak: 0, since: -1, shots: 0, hits: 0, crank: 0 };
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
    if (!step.done(p, this.memory, now - this.stepAt)) return false;
    this.next(p, now);
    return true;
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

/** The smallest turn from b to a, rad. */
export function angleDelta(a: number, b: number): number {
  let d = a - b;
  while (d > Math.PI) d -= 2 * Math.PI;
  while (d < -Math.PI) d += 2 * Math.PI;
  return d;
}

/** What the crew board says for a lesson: its objective and tasks (crossed off when done). */
export interface TrainingBoard {
  objective: string;
  tasks: { text: string; done: boolean }[];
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
 * The board for `run` at `now`: the lesson and its step count; the step just
 * done crossed off, the step on now, then its hint once stuck or the last
 * step's why while it is fresh; or the lesson done, its time and choice.
 * `choiceLabel` names the setting the lesson offers ('' none).
 */
export function trainingBoard(run: TrainingRun, now: number, choiceLabel = ''): TrainingBoard | null {
  const lesson = run.lesson;
  if (!lesson || run.phase === 'idle') return null;
  const name = `Training: ${lesson.title}`;
  if (run.phase === 'setup') return { objective: name, tasks: [{ text: 'Getting ready...', done: false }] };
  if (run.phase === 'done') {
    const tasks = [{ text: `Done in ${clock(run.seconds)}${run.skipped ? `, ${run.skipped} skipped` : ''}`, done: true }];
    tasks.push({
      text: choiceLabel ? `Choose your ${choiceLabel.toLowerCase()}: Menu, Training` : 'Next lesson: Menu, Training',
      done: false,
    });
    return { objective: name, tasks };
  }
  const step = lesson.steps[run.index];
  const tasks: { text: string; done: boolean }[] = [];
  if (run.lastDone >= 0) tasks.push({ text: lesson.steps[run.lastDone].do, done: true });
  if (!run.resting) tasks.push({ text: step.do, done: false });
  if (run.hinting(now)) tasks.push({ text: step.hint, done: false });
  else if (whyShowing(run, now)) tasks.push({ text: `Why: ${lesson.steps[run.lastDone].why}`, done: false });
  return { objective: `${name} (${run.index + 1} of ${lesson.steps.length})`, tasks };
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
