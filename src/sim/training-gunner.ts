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
import { closeness, head, held, heldAfresh, pad, unit, watch } from './training-kit.js';
import { TRAINING } from './maps/training.js';
import { TARGET_BOARDS } from './range.js';

/** The training ground's range boards (its RANGE_TARGETS), by index. */
export const TANK_100 = 0;
export const GUN_250 = 1;
export const TANK_500 = 2;

/**
 * Laid: the mark for a board's range on the board, its middle within this
 * share of the board's half width across and half height up and down. A
 * shot laid so hits it, with room to spare for the gun's scatter: John
 * (23 December 2026) found the old half a mil far finer than a hit needs...
 */
export const ON_BOARD = 0.6;
/** ...held this long, s, so a swing through the mark doesn't count. */
export const LAID_HOLD = 0.5;
/** Hull in sights, on then off: an eye at the sight this long, s, after leaning out to read the step. */
export const SIGHT_LOOK = 3;
/** Near enough with the power grip to finish with the crank, mils across. */
export const ROUGH_MILS = 8;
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
  // Over the breech ring: the open block hangs below the mouth, so an arrow on it put the tag across the mouth (John, 23 December 2026).
  breech: { object: 'Breech Block', lift: 0.25 },
  lever: { object: 'Breech Lever' },
} as const;

/** How near board `i` is to laid, 0 to 1: the worse of across and up, `far` mils off empty, within `near` full. */
function layProgress(p: Readonly<TrainingProbe>, i: number, far: number): number {
  return Math.min(closeness(p.across[i], boardAcross(i), far), closeness(p.up[i], boardUp(i), far));
}

/** Which way to swing while a board is far off across ('' near enough, or not known). Across positive: the board is right of the mark. */
function swingWrong(p: Readonly<TrainingProbe>, i: number): string {
  const a = p.across[i];
  if (Number.isNaN(a) || Math.abs(a) <= 60) return '';
  return a > 0 ? 'It is off to your right: swing right' : 'It is off to your left: swing left';
}

/** A shot was fired but no shell is loaded yet: the trigger does nothing. */
function notLoaded(p: Readonly<TrainingProbe>): string {
  return p.loaded ? '' : 'Load first: no shell in the gun';
}

/** How far off across board `i`'s middle the mark may be and still be laid (ON_BOARD), mils. */
export function boardAcross(i: number): number {
  const target = TRAINING.targets[i];
  return (((ON_BOARD * TARGET_BOARDS[target.kind].width) / 2) * 1000) / target.range;
}

/** The same, up and down. */
export function boardUp(i: number): number {
  const target = TRAINING.targets[i];
  return (((ON_BOARD * TARGET_BOARDS[target.kind].height) / 2) * 1000) / target.range;
}

/** Board `i` laid: the mark for its range on it, both ways (ON_BOARD). */
function laid(p: Readonly<TrainingProbe>, i: number): boolean {
  return Math.abs(p.across[i]) <= boardAcross(i) && Math.abs(p.up[i]) <= boardUp(i);
}

/** A shot fired since the step began. */
const fired = (p: Readonly<TrainingProbe>, m: StepMemory) => p.shots > m.shots;

/** The last shot was `round` and counted on board `i`, or `TRIES` shots have gone since the step began. */
function hitWith(p: Readonly<TrainingProbe>, m: StepMemory, round: TrainingProbe['round'], i: number): boolean {
  return (fired(p, m) && p.lastRound === round && p.lastCounted === i) || p.shots - m.shots >= TRIES;
}

/** The words for the rack: the shells a step asks for. */
const RACK = 'SHELL RACK: on the turret wall, your right';

/** The Gunner course (F4.5b): five lessons in the gunner's seat. */
export const GUNNER_LESSONS: readonly Lesson[] = [
  {
    id: 'g1',
    course: 'gunner',
    title: 'Traverse',
    button: 'Traverse',
    intro: 'Turning the turret: the power grip, the hand crank, and no engine',
    setup: { seat: 'gunner', map: 'training', place: 'start', engine: 'warm', parkingBrake: true, settings: {} },
    steps: [
      {
        do: 'Twist the power grip right: swing the turret',
        why: 'Twist further to swing faster; let go and it stops',
        hint: 'The grip by your right knee: squeeze it and roll your wrist clockwise',
        tank: 'POWER TRAVERSE GRIP: by your right knee',
        pad: pad('right', ['grip'], 'twist-right', 'Right grip on it: roll your wrist right'),
        target: G.grip,
        done: (p) => p.turretDeg <= -SWING_DEG,
        progress: (p) => unit(-p.turretDeg / SWING_DEG),
        wrong: (p) => (p.turretDeg > 5 ? "That's left: roll your wrist the other way" : ''),
      },
      {
        do: 'Twist it left: back past the front',
        why: 'Power traverse runs off the engine: faster as it revs',
        hint: 'Roll your wrist the other way, and keep it there',
        tank: 'POWER TRAVERSE GRIP',
        pad: pad('right', ['grip'], 'twist-left', 'Right grip: roll your wrist left'),
        target: G.grip,
        done: (p) => p.turretDeg >= 10,
        progress: (p) => unit((p.turretDeg + SWING_DEG) / (SWING_DEG + 10)),
      },
      {
        do: 'Wind the traverse crank one full turn',
        why: 'One crank turn moves the turret 2 degrees: for fine aim',
        hint: 'The small crank beside the grip: take its handle and wind it round',
        tank: 'TRAVERSE CRANK: beside the power grip',
        pad: pad('right', ['grip'], 'wind', 'Right grip on the handle: wind it round'),
        target: G.crank,
        done: (p, m) => Math.abs(p.crankTurns - m.crank) >= 1,
        progress: (p, m) => unit(Math.abs(p.crankTurns - m.crank)),
      },
      {
        do: 'Engine stopped now: try the power grip',
        why: 'No engine, no power traverse: only the crank still turns it',
        hint: 'Twist the grip either way and hold it: the turret stays put',
        tank: 'POWER TRAVERSE GRIP',
        pad: pad('right', ['grip'], 'twist-right', 'Right grip: twist it and hold'),
        target: G.grip,
        // The Starter button for the lesson, so the engine stays stopped (on Running it would start itself again).
        enter: { settings: { engine: 'starter' }, engine: 'off' },
        done: (p, m, t) => held(Math.abs(p.twist) > 0.3 && !p.running, m, t, 1),
      },
      {
        do: 'Crank the turret one more turn',
        why: 'Engine stalled under fire? The crank still lays the gun',
        hint: 'Right hand to the crank handle, and wind',
        tank: 'TRAVERSE CRANK',
        pad: pad('right', ['grip'], 'wind', 'Right grip on the handle: wind it round'),
        target: G.crank,
        done: (p, m) => Math.abs(p.crankTurns - m.crank) >= 1,
        progress: (p, m) => unit(Math.abs(p.crankTurns - m.crank)),
      },
      {
        do: 'Engine running again: swing with the power grip',
        why: 'Keep the engine running when a fast swing may be needed',
        hint: 'Twist the grip either way: the turret turns again',
        tank: 'POWER TRAVERSE GRIP',
        pad: pad('right', ['grip'], 'twist-left', 'Right grip: twist it and hold'),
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
    intro: 'Three boards: the near tank 100 m, the gun 250 m, the far tank 500 m',
    setup: { seat: 'gunner', map: 'training', place: 'start', engine: 'warm', parkingBrake: true, settings: { hullmark: '1' } },
    choice: 'hullmark',
    steps: [
      {
        do: 'Lean in to the sight, an eye to it',
        why: 'The sight magnifies 3 times, and rises and falls with the gun',
        hint: 'The eyepiece just ahead of your face: lean in until the view opens',
        tank: 'GUNSIGHT: the eyepiece ahead of your face',
        pad: head('lean', 'Lean your head in to the eyepiece'),
        target: G.sight,
        done: (p, m, t) => held(p.atSight, m, t, 0.5),
      },
      {
        do: 'Swing right onto the gun board, 250 m',
        why: 'The power grip for the big swing, the crank for the last bit',
        hint: 'Right of the road: a low shield on two wheels. Twist gently right',
        tank: 'POWER TRAVERSE GRIP, eye at the sight',
        pad: pad('right', ['grip'], 'twist-right', 'Right grip: a gentle twist right'),
        target: G.grip,
        done: (p) => Math.abs(p.across[GUN_250]) <= ROUGH_MILS,
        progress: (p) => closeness(p.across[GUN_250], ROUGH_MILS, 200),
        wrong: (p) => swingWrong(p, GUN_250),
      },
      {
        do: 'Crank the chevron onto it, left and right',
        why: 'Each click of the crank is 2 mils: count them by feel',
        hint: 'Right hand on the traverse crank: wind towards the board',
        tank: 'TRAVERSE CRANK: right hand',
        pad: pad('right', ['grip'], 'wind', 'Right grip on the crank: wind a little'),
        target: G.crank,
        done: (p, m, t) => held(Math.abs(p.across[GUN_250]) <= boardAcross(GUN_250), m, t, LAID_HOLD),
        progress: (p) => closeness(p.across[GUN_250], boardAcross(GUN_250), ROUGH_MILS * 2),
        wrong: (p) => swingWrong(p, GUN_250),
      },
      {
        do: 'Handwheel: put it between the 2 and 3 marks',
        why: 'Range marks allow for the drop: a long, numbered one every 200 m',
        hint: 'Left hand on the handwheel: winding it forward raises the gun',
        tank: 'ELEVATION HANDWHEEL: by your left knee',
        pad: pad('left', ['grip'], 'wind', 'Left grip on its handle: wind it round'),
        target: G.wheel,
        done: (p, m, t) => held(laid(p, GUN_250), m, t, LAID_HOLD),
        progress: (p) => layProgress(p, GUN_250, 10),
      },
      {
        do: 'Now lay the far tank, 500 m, on its mark',
        why: 'Twice as far, the shell drops four times as much',
        hint: 'The smallest board, just left of the gun; its mark is under the 4',
        tank: 'GRIP or CRANK, then HANDWHEEL',
        pad: pad('both', ['grip'], 'wind', 'Right hand traverses, left hand elevates'),
        target: G.crank,
        done: (p, m, t) => held(laid(p, TANK_500), m, t, LAID_HOLD),
        progress: (p) => layProgress(p, TANK_500, 30),
        wrong: (p) => swingWrong(p, TANK_500),
      },
      {
        do: 'Hull in sights: the small dial, lower left',
        why: "Its arrow is the hull's nose: so you can steer the driver",
        hint: 'Lean out, then in again: glance at the lower left corner',
        tank: 'GUNSIGHT: lower left of the view',
        pad: head('lean', 'Eye at the sight, glance down left'),
        target: G.sight,
        enter: { settings: { hullmark: '1' } },
        // The last step ends with an eye at the sight, where the board can't be read: lean out to read this, then in.
        done: (p, m, t) => heldAfresh(p.atSight, m, t, SIGHT_LOOK),
      },
      {
        do: 'Now without it: you choose at the end',
        why: 'Without it, judge the hull by the turret ring and the driver',
        hint: 'Lean out, then in to the sight again: the dial is gone',
        tank: 'GUNSIGHT',
        pad: head('lean', 'Eye at the sight again'),
        target: G.sight,
        enter: { settings: { hullmark: '0' } },
        done: (p, m, t) => heldAfresh(p.atSight, m, t, SIGHT_LOOK),
      },
    ],
  },
  {
    id: 'g3',
    course: 'gunner',
    title: 'Load and fire',
    button: 'Load, fire',
    intro: 'Loading by hand: take, nose in, ram, close; then lay and fire',
    setup: { seat: 'gunner', map: 'training', place: 'start', engine: 'warm', parkingBrake: true, settings: {} },
    steps: [
      {
        do: 'Left hand: take a shell from the rack, right',
        why: 'Squeeze near a shell to take it; any round will do here',
        hint: 'Left hand across to the rack on your right wall, and squeeze',
        tank: RACK,
        pad: pad('left', ['grip'], 'take', 'Left hand to a shell: squeeze to take it'),
        target: G.ap,
        ghost: { shell: G.ap.object, move: 'carry' },
        // Each loading step counts the ones after it, so a shell rammed in one go ticks them all.
        done: (p) => p.shellInHand || p.inBreech || p.loaded,
      },
      {
        do: 'Put its nose to the breech on your left',
        why: 'Lined up, it snaps onto the line of the bore',
        hint: 'Keep squeezing and swing it across, nose first, to the open breech by the gun',
        tank: 'BREECH: the open back of the gun, your left',
        pad: pad('left', ['grip'], 'take', 'Keep the grip squeezed: carry it across'),
        target: G.breech,
        ghost: { shell: G.ap.object, move: 'carry' },
        done: (p) => p.inBreech || p.loaded,
        wrong: (p) => (p.shellInHand || p.inBreech ? '' : 'Dropped it? Take another from the rack'),
      },
      {
        do: 'Push it home: ram it in',
        why: 'Rammed home, the breech can close behind it',
        hint: 'Shove it in and let go, or push its base with an open hand',
        tank: 'BREECH',
        pad: pad('left', ['grip'], 'push', 'Push it forward and open your hand'),
        target: G.breech,
        ghost: { shell: G.ap.object, move: 'ram' },
        done: (p) => p.rammed || p.loaded,
      },
      {
        do: 'Pull the breech lever back to close it',
        why: 'Loaded. A hand on the grip or handwheel lights the lamp',
        hint: 'The lever on the far side of the breech: grip it and pull it towards you',
        tank: 'BREECH LEVER: far side of the breech',
        pad: pad('either', ['grip'], 'pull', 'Grip the lever and pull it back'),
        target: G.lever,
        done: (p) => p.loaded,
      },
      {
        do: 'Lay on the near tank, 100 m: the top mark',
        why: 'The firing lamp tells the driver: hold her steady',
        hint: 'The big board left of the road; the first mark under the chevron',
        tank: 'GRIP and CRANK, then HANDWHEEL, eye at the sight',
        pad: pad('both', ['grip'], 'wind', 'Right hand traverses, left hand elevates'),
        target: G.wheel,
        done: (p, m, t) => held(laid(p, TANK_100), m, t, LAID_HOLD),
        progress: (p) => layProgress(p, TANK_100, 30),
        wrong: (p) => swingWrong(p, TANK_100),
      },
      {
        do: "Squeeze the power grip's trigger: fire!",
        why: 'The breech opens by itself and throws the case in the bin',
        hint: 'Hold the grip by your right knee and pull its trigger (or the handwheel’s)',
        tank: 'POWER GRIP trigger (or the handwheel’s)',
        pad: pad('right', ['grip', 'trigger'], 'press', 'Right grip held: pull the trigger'),
        target: G.grip,
        done: (p, m) => fired(p, m),
        wrong: notLoaded,
      },
    ],
  },
  {
    id: 'g4',
    course: 'gunner',
    title: 'Ammunition',
    button: 'Ammunition',
    intro: 'Three rounds: AP for tanks, HE for guns, smoke to hide',
    setup: { seat: 'gunner', map: 'training', place: 'start', engine: 'warm', parkingBrake: true, settings: {} },
    steps: [
      {
        do: 'Load AP: a black shell from the lower row',
        why: 'AP pierces armour, but only with a direct hit',
        hint: 'Black, with a silver band: the lower row of the rack. Take, nose in, ram, lever',
        tank: `${RACK}, lower row`,
        pad: pad('left', ['grip'], 'take', 'Left hand: take it, ram it, close the lever'),
        target: G.ap,
        ghost: { shell: G.ap.object, move: 'carry' },
        done: (p) => p.loaded && p.round === 'ap',
        wrong: (p) => (p.loaded && p.round !== 'ap' ? 'Wrong round: fire it off, then load AP' : ''),
      },
      {
        do: 'Fire the AP at the far tank, 500 m',
        why: 'AP for tanks: its range marks are right of the stem',
        hint: 'The AP scale is on the right: the 500 m mark is under the 4',
        tank: 'GUNSIGHT, then the POWER GRIP trigger',
        pad: pad('both', ['grip', 'trigger'], 'press', 'Lay with both hands, then the trigger'),
        target: G.grip,
        done: (p, m) => hitWith(p, m, 'ap', TANK_500),
        progress: (p, m) => unit((p.shots - m.shots) / TRIES),
      },
      {
        do: 'Load HE: olive with a yellow band, top row',
        why: "HE bursts: near enough still knocks out a gun's crew",
        hint: 'The top row of the rack, the shell nearer your hand',
        tank: `${RACK}, top row`,
        pad: pad('left', ['grip'], 'take', 'Left hand: take it, ram it, close the lever'),
        target: G.he,
        ghost: { shell: G.he.object, move: 'carry' },
        done: (p) => p.loaded && p.round === 'he',
        wrong: (p) => (p.loaded && p.round !== 'he' ? 'Wrong round: fire it off, then load HE' : ''),
      },
      {
        do: 'Fire HE at the gun, 250 m: left scale',
        why: 'HE is slower and drops more, so it has its own scale',
        hint: 'The HE marks are left of the stem; a burst within 5 m counts',
        tank: 'GUNSIGHT, then the POWER GRIP trigger',
        pad: pad('both', ['grip', 'trigger'], 'press', 'Lay with both hands, then the trigger'),
        target: G.grip,
        done: (p, m) => hitWith(p, m, 'he', GUN_250),
        progress: (p, m) => unit((p.shots - m.shots) / TRIES),
      },
      {
        do: 'Load smoke: the grey shell, far end of the top',
        why: "Smoke blinds: their guns can't see you, nor yours them",
        hint: 'Grey with a yellow band, at the far end of the top row',
        tank: `${RACK}, top row, far end`,
        pad: pad('left', ['grip'], 'take', 'Left hand: take it, ram it, close the lever'),
        target: G.smoke,
        ghost: { shell: G.smoke.object, move: 'carry' },
        done: (p) => p.loaded && p.round === 'smoke',
        wrong: (p) => (p.loaded && p.round !== 'smoke' ? 'Wrong round: fire it off, then load smoke' : ''),
      },
      {
        do: 'Fire smoke just short of the far tank',
        why: 'The bank grows in seconds and lasts about a minute',
        hint: 'Lay on the tank with the HE scale and fire: it lands short',
        tank: 'GUNSIGHT, then the POWER GRIP trigger',
        pad: pad('both', ['grip', 'trigger'], 'press', 'Lay with both hands, then the trigger'),
        target: G.grip,
        done: (p, m) => fired(p, m) && p.lastRound === 'smoke',
        wrong: notLoaded,
      },
      {
        do: 'Watch the smoke bank hide the far tank',
        why: 'The breeze draws it out downwind, so it grows longer',
        hint: 'Look through the sight or over the hull towards the tank',
        tank: 'GUNSIGHT',
        pad: watch('Watch through the sight'),
        target: null,
        done: (_p, _m, t) => t >= 6,
        progress: (_p, _m, t) => unit(t / 6),
      },
    ],
  },
  {
    id: 'g5',
    course: 'gunner',
    title: 'Hitting at range',
    button: 'At range',
    intro: "The biathlon's firing line: correct each shot by the commander's call",
    setup: { seat: 'gunner', map: 'biathlon', place: 'line', engine: 'warm', parkingBrake: true, settings: {} },
    signs: ['Run Sign'],
    steps: [
      {
        do: 'Lean in to the sight: find the yellow flag',
        why: 'Yellow: the board to shoot. Green: down. Red: a miss',
        hint: 'The boards stand ahead and to the right: swing onto the flag',
        tank: 'GUNSIGHT',
        pad: head('lean', 'Lean in to the eyepiece'),
        target: G.sight,
        done: (p, m, t) => held(p.atSight, m, t, 1),
      },
      {
        do: 'Load, lay on its black disc, and fire',
        why: 'Missed? The commander calls where it passed the board',
        hint: 'About 400 m away: the 4 mark on the disc, then the trigger',
        tank: 'RACK, BREECH, then GRIP and HANDWHEEL',
        pad: pad('both', ['grip', 'trigger'], 'press', 'Load, lay with both hands, trigger'),
        target: G.grip,
        done: (p, m) => fired(p, m),
      },
      {
        do: 'Correct by the call until that board falls',
        why: 'Correct from where it went, not from the mark again',
        hint: '"High": lay a little lower. "Just": a click or two',
        tank: 'CRANK and HANDWHEEL: small corrections',
        pad: pad('both', ['grip', 'trigger'], 'wind', 'Small winds, reload, trigger'),
        target: G.grip,
        done: (p) => p.boardsDown >= 1,
      },
      {
        do: 'Now bring down the next yellow board',
        why: 'Three rounds a go: in a race each miss costs a loop',
        hint: 'Load, swing onto the next yellow flag, lay and fire',
        tank: 'GRIP, HANDWHEEL and trigger',
        pad: pad('both', ['grip', 'trigger'], 'press', 'Load, lay, trigger'),
        target: G.grip,
        done: (p, m) => p.hits > m.hits,
      },
      {
        do: 'And the last board of the line',
        why: 'Clean lines save loops: aim first, then fire',
        hint: 'Missed them all? The boards stand again after a few seconds',
        tank: 'GRIP, HANDWHEEL and trigger',
        pad: pad('both', ['grip', 'trigger'], 'press', 'Load, lay, trigger'),
        target: G.grip,
        done: (p, m) => p.hits > m.hits,
      },
    ],
  },
];
