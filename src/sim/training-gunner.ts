/**
 * The training path's Gunner course (F4.5b, docs/training.md): five
 * lessons in the gunner's seat, run by the same lesson runner as the
 * Driver course (src/sim/training.ts). Each step is one thing to do, ticked
 * off from what the gunner's page shows (the turret, the sight, the
 * loading, the shots), with one line of why.
 *
 * G1 to G4 are on the training ground's range, whose three boards are the
 * 100 m tank, the 250 m gun and the 500 m tank (RANGE_TARGETS there, in
 * that order: test/training.test.ts holds them to it). G5 is at the
 * biathlon's first firing line, whose round boards the commander calls
 * misses on.
 *
 * Kept apart from the runner so the courses can be built side by side;
 * it imports only the runner's types, so there is no import cycle.
 */

import type { Lesson, StepMemory, TrainingProbe } from './training.js';

/** The training ground's range boards (its RANGE_TARGETS), by index. */
export const TANK_100 = 0;
export const GUN_250 = 1;
export const TANK_500 = 2;

/** Laid: a board within this of the mark for its range, both ways, mils (the plan's 0.5 mil)... */
export const LAID_MILS = 0.5;
/** ...held this long, s, so a swing through the mark doesn't count. */
export const LAID_HOLD = 0.5;
/** Near enough with the power grip to finish with the crank, mils across. */
export const ROUGH_MILS = 8;
/** Laid near enough to fire at the close board in Load and fire, mils both ways. */
export const FIRE_MILS = 1;
/** A swing of the turret to tick off, degrees. */
export const SWING_DEG = 30;
/** Shots at one board before a step moves on anyway, so a lesson keeps moving (the why still explains). */
export const TRIES = 3;

/** The gunner's controls in the mechanism kit (src/systems/turret-system.ts), and things in the turret by their names. */
const G = {
  grip: { control: 'turret-twist' },
  crank: { control: 'turret-crank' },
  wheel: { control: 'turret-elevation' },
  sight: { object: 'Sight Lens' },
  // The mixed rack (src/sim/ammo.ts): slots 0 and 1 AP (lower row), 2 HE, 3 smoke (upper row); shell i starts in slot i.
  ap: { object: 'Shell 1' },
  he: { object: 'Shell 3' },
  smoke: { object: 'Shell 4' },
  breech: { object: 'Breech Block' },
  lever: { object: 'Breech Lever' },
} as const;

/** Whether `now` has held true for `seconds` (as the Driver course's `held`). */
function held(now: boolean, m: StepMemory, t: number, seconds: number): boolean {
  if (!now) {
    m.since = -1;
    return false;
  }
  if (m.since < 0) m.since = t;
  return t - m.since >= seconds;
}

/** Board `i` within `mils` of the mark for its range, both ways. */
function laid(p: Readonly<TrainingProbe>, i: number, mils: number): boolean {
  return Math.abs(p.across[i]) <= mils && Math.abs(p.up[i]) <= mils;
}

/** A shot fired since the step began. */
const fired = (p: Readonly<TrainingProbe>, m: StepMemory) => p.shots > m.shots;

/** The last shot was `round` and counted on board `i`, or `TRIES` shots have gone since the step began. */
function hitWith(p: Readonly<TrainingProbe>, m: StepMemory, round: TrainingProbe['round'], i: number): boolean {
  return (fired(p, m) && p.lastRound === round && p.lastCounted === i) || p.shots - m.shots >= TRIES;
}

/** The Gunner course (F4.5b): five lessons in the gunner's seat. */
export const GUNNER_LESSONS: readonly Lesson[] = [
  {
    id: 'g1',
    course: 'gunner',
    title: 'Traverse',
    button: 'Traverse',
    setup: { seat: 'gunner', map: 'training', place: 'start', engine: 'warm', parkingBrake: true, settings: {} },
    steps: [
      {
        do: 'Twist the power grip right: swing the turret',
        why: 'Twist further to swing faster; let go and it stops',
        hint: 'The grip on your right: grip it and roll your wrist clockwise',
        target: G.grip,
        done: (p) => p.turretDeg <= -SWING_DEG,
      },
      {
        do: 'Twist it left: back past the front',
        why: 'Power traverse runs off the engine: faster as it revs',
        hint: 'Roll your wrist the other way, and keep it there',
        target: G.grip,
        done: (p) => p.turretDeg >= 10,
      },
      {
        do: 'Wind the traverse crank one full turn',
        why: 'One crank turn moves the turret 2 degrees: for fine aim',
        hint: 'The small crank beside the grip: take its handle and wind it round',
        target: G.crank,
        done: (p, m) => Math.abs(p.crankTurns - m.crank) >= 1,
      },
      {
        do: 'Engine stopped now: try the power grip',
        why: 'No engine, no power traverse: only the crank still turns it',
        hint: 'Twist the grip either way and hold it: the turret stays put',
        target: G.grip,
        // The Starter button for the lesson, so the engine stays stopped (on Running it would start itself again).
        enter: { settings: { engine: 'starter' }, engine: 'off' },
        done: (p, m, t) => held(Math.abs(p.twist) > 0.3 && !p.running, m, t, 1),
      },
      {
        do: 'Crank the turret one more turn',
        why: 'Engine stalled under fire? The crank still lays the gun',
        hint: 'Right hand to the crank handle, and wind',
        target: G.crank,
        done: (p, m) => Math.abs(p.crankTurns - m.crank) >= 1,
      },
      {
        do: 'Engine running again: swing with the power grip',
        why: 'Keep the engine running when a fast swing may be needed',
        hint: 'Twist the grip either way: the turret turns again',
        target: G.grip,
        enter: { engine: 'warm' },
        done: (p, m, t) => held(Math.abs(p.twist) > 0.3 && p.running, m, t, 1),
      },
    ],
  },
  {
    id: 'g2',
    course: 'gunner',
    title: 'The sight',
    button: 'Sight',
    setup: { seat: 'gunner', map: 'training', place: 'start', engine: 'warm', parkingBrake: true, settings: { hullmark: '1' } },
    choice: 'hullmark',
    steps: [
      {
        do: 'Lean in to the sight, an eye to it',
        why: 'The sight magnifies 3 times, and rises and falls with the gun',
        hint: 'The eyepiece just ahead of your face: lean in until the view opens',
        target: G.sight,
        done: (p, m, t) => held(p.atSight, m, t, 0.5),
      },
      {
        do: 'Swing the turret right onto the 250 m gun',
        why: 'The power grip for the big swing, the crank for the last bit',
        hint: 'A gentle twist right on the power grip, the eye at the sight',
        target: G.grip,
        done: (p) => Math.abs(p.across[GUN_250]) <= ROUGH_MILS,
      },
      {
        do: 'Crank the chevron onto it, left and right',
        why: 'Each click of the crank is 2 mils: count them by feel',
        hint: 'Right hand on the traverse crank: wind towards the board',
        target: G.crank,
        done: (p, m, t) => held(Math.abs(p.across[GUN_250]) <= LAID_MILS, m, t, LAID_HOLD),
      },
      {
        do: 'Handwheel: put it between the 2 and 3 marks',
        why: 'Range marks allow for the drop: a long, numbered one every 200 m',
        hint: 'Left hand on the handwheel: winding it forward raises the gun',
        target: G.wheel,
        done: (p, m, t) => held(laid(p, GUN_250, LAID_MILS), m, t, LAID_HOLD),
      },
      {
        do: 'Now lay the 500 m tank on its mark',
        why: 'Twice as far, the shell drops four times as much',
        hint: 'Swing left to it; its mark is the short one under the 4',
        target: G.crank,
        done: (p, m, t) => held(laid(p, TANK_500, LAID_MILS), m, t, LAID_HOLD),
      },
      {
        do: 'Hull in sights: the small dial, lower left',
        why: 'Its arrow is the hull\'s nose: so you can steer the driver',
        hint: 'At the sight, glance at its lower left corner without moving',
        target: G.sight,
        enter: { settings: { hullmark: '1' } },
        done: (p, m, t) => held(p.atSight, m, t, 3),
      },
      {
        do: 'Now without it: you choose at the end',
        why: 'Without it, judge the hull by the turret ring and the driver',
        hint: 'Lean in to the sight again: the dial is gone',
        target: G.sight,
        enter: { settings: { hullmark: '0' } },
        done: (p, m, t) => held(p.atSight, m, t, 2),
      },
    ],
  },
  {
    id: 'g3',
    course: 'gunner',
    title: 'Load and fire',
    button: 'Load, fire',
    setup: { seat: 'gunner', map: 'training', place: 'start', engine: 'warm', parkingBrake: true, settings: {} },
    steps: [
      {
        do: 'Take a shell from the rack on your right',
        why: 'Squeeze near a shell to take it; any round will do here',
        hint: 'The rack on the turret wall at your right: reach out and squeeze',
        target: G.ap,
        // Each loading step counts the ones after it, so a shell rammed in one go ticks them all.
        done: (p) => p.shellInHand || p.inBreech || p.loaded,
      },
      {
        do: 'Put its nose to the breech on your left',
        why: 'Lined up, it snaps onto the line of the bore',
        hint: 'Swing it across, nose first, to the open breech by the gun',
        target: G.breech,
        done: (p) => p.inBreech || p.loaded,
      },
      {
        do: 'Push it home: ram it in',
        why: 'Rammed home, the breech can close behind it',
        hint: 'Shove it in and let go, or push its base with an open hand',
        target: G.breech,
        done: (p) => p.rammed || p.loaded,
      },
      {
        do: 'Pull the breech lever back to close it',
        why: 'Loaded. A hand on the grip or handwheel lights the lamp',
        hint: 'The lever on the far side of the breech: pull it towards you',
        target: G.lever,
        done: (p) => p.loaded,
      },
      {
        do: 'Lay on the 100 m tank: the top mark',
        why: 'The firing lamp tells the driver: hold her steady',
        hint: 'Swing left to the near tank; the first mark under the chevron',
        target: G.wheel,
        done: (p, m, t) => held(laid(p, TANK_100, FIRE_MILS), m, t, LAID_HOLD),
      },
      {
        do: 'Squeeze the power grip\'s trigger: fire!',
        why: 'The breech opens by itself and throws the case in the bin',
        hint: 'Hold the grip on your right and pull its trigger',
        target: G.grip,
        done: (p, m) => fired(p, m),
      },
    ],
  },
  {
    id: 'g4',
    course: 'gunner',
    title: 'Ammunition',
    button: 'Ammunition',
    setup: { seat: 'gunner', map: 'training', place: 'start', engine: 'warm', parkingBrake: true, settings: {} },
    steps: [
      {
        do: 'Load AP: a black shell from the lower row',
        why: 'AP pierces armour, but only with a direct hit',
        hint: 'Black, with a silver band: the lower row of the rack',
        target: G.ap,
        done: (p) => p.loaded && p.round === 'ap',
      },
      {
        do: 'Fire the AP at the 500 m tank',
        why: 'AP for tanks: its range marks are right of the stem',
        hint: 'The AP scale is on the right: the 500 m mark is under the 4',
        target: null,
        done: (p, m) => hitWith(p, m, 'ap', TANK_500),
      },
      {
        do: 'Load HE: olive with a yellow band, top row',
        why: 'HE bursts: near enough still knocks out a gun\'s crew',
        hint: 'The top row of the rack, the shell nearer your hand',
        target: G.he,
        done: (p) => p.loaded && p.round === 'he',
      },
      {
        do: 'Fire the HE at the 250 m gun: left scale',
        why: 'HE is slower and drops more, so it has its own scale',
        hint: 'The HE marks are left of the stem; a burst within 5 m counts',
        target: null,
        done: (p, m) => hitWith(p, m, 'he', GUN_250),
      },
      {
        do: 'Load smoke: the grey shell, far end of the top',
        why: 'Smoke blinds: their guns can\'t see you, nor yours them',
        hint: 'Grey with a yellow band, at the far end of the top row',
        target: G.smoke,
        done: (p) => p.loaded && p.round === 'smoke',
      },
      {
        do: 'Fire the smoke just short of the 500 m tank',
        why: 'The bank grows in seconds and lasts about a minute',
        hint: 'Lay on the tank with the HE scale and fire: it lands short',
        target: null,
        done: (p, m) => fired(p, m) && p.lastRound === 'smoke',
      },
      {
        do: 'Watch the smoke bank hide the 500 m tank',
        why: 'The breeze draws it out downwind, so it grows longer',
        hint: 'Look through the sight or over the hull towards the tank',
        target: null,
        done: (_p, _m, t) => t >= 6,
      },
    ],
  },
  {
    id: 'g5',
    course: 'gunner',
    title: 'Hitting at range',
    button: 'At range',
    setup: { seat: 'gunner', map: 'biathlon', place: 'line', engine: 'warm', parkingBrake: true, settings: {} },
    steps: [
      {
        do: 'Lean in to the sight: find the yellow flag',
        why: 'Yellow: the board to shoot. Green: down. Red: a miss',
        hint: 'The boards stand ahead and to the right: swing onto the flag',
        target: G.sight,
        done: (p, m, t) => held(p.atSight, m, t, 1),
      },
      {
        do: 'Load, lay on its black disc, and fire',
        why: 'Missed? The commander calls where it passed the board',
        hint: 'About 400 m away: the 4 mark on the disc, then the trigger',
        target: null,
        done: (p, m) => fired(p, m),
      },
      {
        do: 'Correct by the call until that board falls',
        why: 'Correct from where it went, not from the mark again',
        hint: '"High": lay a little lower. "Just": a click or two',
        target: null,
        done: (p) => p.boardsDown >= 1,
      },
      {
        do: 'Now bring down the next yellow board',
        why: 'Three rounds a go: in a race each miss costs a loop',
        hint: 'Load, swing onto the next yellow flag, lay and fire',
        target: null,
        done: (p, m) => p.hits > m.hits,
      },
      {
        do: 'And the last board of the line',
        why: 'Clean lines save loops: aim first, then fire',
        hint: 'Missed them all? The boards stand again after a few seconds',
        target: null,
        done: (p, m) => p.hits > m.hits,
      },
    ],
  },
];
