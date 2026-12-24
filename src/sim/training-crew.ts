/**
 * The training path's crew drills (F4.5d, docs/training.md "The crew
 * drills"): two lessons for both seats at once, putting the courses
 * together. X1 Range run together: drive, halt, lay, fire and move on up
 * the range against the run's clock. X2 Under fire: an enemy gun shoots
 * back; smoke, back out of its sight, find a firing spot and knock it out,
 * with the hits on the board; Enemy accuracy chosen after.
 *
 * Each step is one seat's (`by`), the other seat told what to do meanwhile
 * (`other`). The host runs a drill and tells the guest (the reliable
 * `training` event), so every step here ticks off from what the host's page
 * shows: the tank, the turret, the loading, the shots it decides, the range
 * run and the enemy. Alone, the AI crewmate takes the other seat: as
 * gunner it lays and fires from a halt, as driver it answers the calls.
 *
 * Engine-free, as src/sim/training.ts is; only types come from there.
 */

import type { Lesson, StepMemory, TrainingProbe } from './training.js';
import { held, pad, unit, voice, watch } from './training-kit.js';

/** What the crew drills' steps are ticked off by: the range run, the enemy gun and the damage, as the host's page shows them. */
export interface CrewProbe {
  /** The tank, world x and z, m. */
  x: number;
  z: number;
  /** The range run (F1.11): on (counting in or running), each target hit (bits 1, 2, 4), and all three hit. */
  runOn: boolean;
  runHits: number;
  runDone: boolean;
  /** The drill's enemy gun (gun A): there and alive, whether it sees the tank at its last look, how far round from the gun its bearing is (rad, from the tank's turret, positive left), and the shots the enemy has fired. */
  foeAlive: boolean;
  foeSees: boolean;
  foeOff: number;
  foeShots: number;
  /** Hits the tank has taken, and knocked out. */
  hitsTaken: number;
  knockedOut: boolean;
}

export function createCrewProbe(): CrewProbe {
  return {
    x: 0,
    z: 0,
    runOn: false,
    runHits: 0,
    runDone: false,
    foeAlive: false,
    foeSees: false,
    foeOff: Math.PI,
    foeShots: 0,
    hitsTaken: 0,
    knockedOut: false,
  };
}

/** The enemy gun the Under fire drill meets (gun A, the nearest the range's lane). */
export const DRILL_GUN = 0;
/** Shots at a target before a firing step moves on anyway (as the Gunner course's TRIES). */
export const DRILL_TRIES = 3;
/** Halted after a bound: the tank moved at least this far, m. */
export const BOUND_M = 40;
/** The first halt, after driving off this far, m. */
export const FIRST_HALT_M = 20;
/** On the enemy gun: the turret within this of its bearing, rad. */
export const ON_FOE = (6 * Math.PI) / 180;
/** The knock-out count while a drill is on (the Battle tab's choice is put back after): a beginner's tank lasts long enough to learn. */
export const DRILL_KNOCK_OUT = 5;

const STOPPED_KMH = 0.5;
const MOVING_KMH = 5;
const stopped = (p: Readonly<TrainingProbe>) => Math.abs(p.kmh) < STOPPED_KMH;
/** How far the tank has driven since the step began, m. */
const drove = (p: Readonly<TrainingProbe>, m: StepMemory) => p.odometer - m.odometer;
const fired = (p: Readonly<TrainingProbe>, m: StepMemory) => p.shots - m.shots;
/** Target `i` of the range hit in this run. */
const hit = (p: Readonly<TrainingProbe>, i: number) => (p.crew.runHits & (1 << i)) !== 0;

/** The controls each seat names, and where the arrows point. */
const TANK = {
  brake: 'PARKING BRAKE, then the TILLERS',
  tillers: 'TILLERS: both forward',
  halt: 'TILLERS upright: stop',
  rack: 'SHELL RACK on your right, then the BREECH',
  sight: 'GUNSIGHT, POWER GRIP, HANDWHEEL',
  voice: 'Your voice, or the Y menu’s Calls',
} as const;
const T = {
  tillers: { control: 'driver-tiller-right' },
  brake: { control: 'parking-brake' },
  shell: { object: 'Shell 1' },
  grip: { control: 'turret-twist' },
} as const;

const DRIVE_PAD = pad('both', ['grip'], 'push', 'Both grips on the tillers: push forward');
const HALT_PAD = pad('both', ['grip'], 'pull', 'Bring both tillers upright to stop');
const FIRE_PAD = pad('both', ['grip', 'trigger'], 'press', 'Lay with both hands, then the trigger');
const LOAD_PAD = pad('left', ['grip'], 'take', 'Left hand: take a shell, ram it, close the lever');

/** The crew drills (F4.5d): both seats, the seats as they are. */
export const CREW_DRILLS: readonly Lesson[] = [
  {
    id: 'x1',
    course: 'crew',
    title: 'Range run together',
    button: 'Range run',
    intro: 'Drive, halt, lay, fire, move on: the three range targets against the clock',
    crew: true,
    signs: ['Run Sign', 'Crew Call Sign'],
    setup: { seat: 'any', map: 'training', place: 'run', engine: 'warm', parkingBrake: true, settings: {} },
    steps: [
      {
        by: 'driver',
        do: 'Brake off, and drive up the range road',
        why: 'The gunner can load on the move; the gun fires from a halt',
        hint: 'Parking brake lever by your left knee: trigger, push down; then both tillers forward',
        tank: TANK.brake,
        pad: DRIVE_PAD,
        target: T.brake,
        done: (p) => p.kmh >= MOVING_KMH,
        progress: (p) => (p.parkingBrake ? 0 : 0.5) + 0.5 * unit(p.kmh / MOVING_KMH),
        other: {
          do: 'Call: Driver, advance! Then load AP',
          tank: TANK.voice,
          pad: voice('Say it, or Y: Calls to your crewmate, Advance'),
          target: null,
        },
      },
      {
        by: 'gunner',
        do: 'Load a shell while the tank rolls',
        why: 'Loaded on the move, the gun is ready the moment she halts',
        hint: 'Rack on your right: take, nose to the breech, ram, pull the lever',
        tank: TANK.rack,
        pad: LOAD_PAD,
        target: T.shell,
        done: (p) => p.loaded,
        other: {
          do: 'Keep her straight up the road',
          tank: TANK.tillers,
          pad: DRIVE_PAD,
          target: null,
        },
      },
      {
        by: 'driver',
        do: 'Halt, so the gunner can fire',
        why: "On the move the gun can't hold its lay: halt for every shot",
        hint: 'Bring both tillers upright and let her stop',
        tank: TANK.halt,
        pad: HALT_PAD,
        target: T.tillers,
        done: (p, m) => stopped(p) && drove(p, m) >= FIRST_HALT_M,
        progress: (p, m) =>
          drove(p, m) >= FIRST_HALT_M ? 0.5 + 0.5 * unit(1 - Math.abs(p.kmh) / 10) : 0.5 * unit(drove(p, m) / FIRST_HALT_M),
        wrong: (p, m) => (stopped(p) && drove(p, m) < FIRST_HALT_M ? 'A little further up the road first' : ''),
        other: {
          do: 'Call: Driver, halt!',
          tank: TANK.voice,
          pad: voice('Say it, or Y: Calls to your crewmate, Halt'),
          target: null,
        },
      },
      {
        by: 'gunner',
        fire: true,
        do: 'Lay on the near tank, 100 m, and fire',
        why: 'Closer than 100 m now: lay a touch under its mark',
        hint: 'The near tank board, left of the road: lay, then the trigger',
        tank: TANK.sight,
        pad: FIRE_PAD,
        target: T.grip,
        done: (p, m) => hit(p, 0) || fired(p, m) >= DRILL_TRIES,
        progress: (p, m) => (hit(p, 0) ? 1 : unit(fired(p, m) / DRILL_TRIES)),
        wrong: (p) => (p.kmh > 2 ? 'Moving: wait for the halt' : ''),
        other: {
          do: 'Hold her still: the gunner is laying',
          tank: TANK.halt,
          pad: watch('Hands still on the tillers'),
          target: null,
        },
      },
      {
        by: 'driver',
        do: 'Move on 50 m, then halt again',
        why: 'Bound and halt: short moves between shots',
        hint: 'Both tillers forward, then upright once you have gone a little way',
        tank: TANK.tillers,
        pad: DRIVE_PAD,
        target: T.tillers,
        done: (p, m) => drove(p, m) >= BOUND_M && stopped(p),
        progress: (p, m) => unit(drove(p, m) / BOUND_M) * (stopped(p) ? 1 : 0.9),
        other: {
          do: 'Call advance; reload as she moves; call halt',
          tank: TANK.voice,
          pad: voice('Say it, or Y: Calls, Advance, then Halt'),
          target: null,
        },
      },
      {
        by: 'gunner',
        fire: true,
        do: 'Hit the gun, 250 m, right of the road',
        why: 'Range shortened as you drove: lay for where it is now',
        hint: 'Right of the road, about 180 m now: between the 1 and 2 marks',
        tank: TANK.sight,
        pad: FIRE_PAD,
        target: T.grip,
        done: (p, m) => hit(p, 1) || fired(p, m) >= DRILL_TRIES,
        progress: (p, m) => (hit(p, 1) ? 1 : unit(fired(p, m) / DRILL_TRIES)),
        wrong: (p) => (p.kmh > 2 ? 'Moving: wait for the halt' : ''),
        other: {
          do: 'Hold her still for the shot',
          tank: TANK.halt,
          pad: watch('Hands still on the tillers'),
          target: null,
        },
      },
      {
        by: 'driver',
        do: 'Move on again, and halt',
        why: 'Each halt is a moment the enemy can lay on you: keep it short',
        hint: 'Forward a short way, then upright',
        tank: TANK.tillers,
        pad: DRIVE_PAD,
        target: T.tillers,
        done: (p, m) => drove(p, m) >= BOUND_M && stopped(p),
        progress: (p, m) => unit(drove(p, m) / BOUND_M) * (stopped(p) ? 1 : 0.9),
        other: {
          do: 'Reload, and call the halt',
          tank: TANK.rack,
          pad: LOAD_PAD,
          target: T.shell,
        },
      },
      {
        by: 'gunner',
        fire: true,
        do: 'Hit the far tank, 500 m: the clock stops',
        why: 'A crew that halts, lays and fires together is quick and sure',
        hint: 'Far up the road, right: about 380 m now, near the 4 mark',
        tank: TANK.sight,
        pad: FIRE_PAD,
        target: T.grip,
        done: (p, m) => p.crew.runDone || hit(p, 2) || fired(p, m) >= DRILL_TRIES,
        progress: (p, m) => (hit(p, 2) ? 1 : unit(fired(p, m) / DRILL_TRIES)),
        wrong: (p) => (p.kmh > 2 ? 'Moving: wait for the halt' : ''),
        other: {
          do: 'Hold her still for the last shot',
          tank: TANK.halt,
          pad: watch('Hands still on the tillers'),
          target: null,
        },
      },
    ],
  },
  {
    id: 'x2',
    course: 'crew',
    title: 'Under fire',
    button: 'Under fire',
    intro: 'An enemy gun shoots back: smoke, back out of its sight, then knock it out',
    crew: true,
    // No choice of enemy accuracy at the end: it is a Dev menu setting, not one a player can reach (John, 23 December 2026).
    signs: ['Crew Call Sign', 'Damage Sign', 'Enemy Sign'],
    setup: { seat: 'any', map: 'training', place: 'gun', engine: 'warm', parkingBrake: true, settings: {} },
    failed: (p) => (p.crew.knockedOut ? 'Knocked out' : ''),
    steps: [
      {
        by: 'gunner',
        do: 'Gun firing! Swing onto its flash',
        why: 'Every hit on you shows on the board: too many knock you out',
        hint: 'Watch for its flash and dust, then swing the gun onto it',
        tank: 'POWER TRAVERSE GRIP',
        pad: pad('right', ['grip'], 'twist-left', 'Right grip: twist towards the flash'),
        target: T.grip,
        done: (p, m, t) => !p.crew.foeAlive || held(Math.abs(p.crew.foeOff) <= ON_FOE, m, t, 1),
        other: {
          do: 'Hold still, and watch for the flash',
          tank: 'Look out of your vision slit',
          pad: watch('Look out ahead and to the sides'),
          target: null,
        },
      },
      {
        by: 'gunner',
        fire: true,
        aiSkip: true,
        do: 'Smoke! Load smoke and fire it at the gun',
        why: "Smoke blinds it: it can't lay on what it can't see",
        hint: 'Grey shell, top row, far end. Fire it short of the gun',
        tank: 'SHELL RACK, top row, far end',
        pad: FIRE_PAD,
        target: { object: 'Shell 4' },
        done: (p, m, t) => !p.crew.foeAlive || (fired(p, m) > 0 && p.lastRound === 'smoke') || held(!p.crew.foeSees, m, t, 2),
        wrong: (p) => (p.loaded && p.round !== 'smoke' ? 'That is not smoke: fire it at the gun anyway' : ''),
        other: {
          do: 'Wait for the smoke, ready to reverse',
          tank: 'TILLERS, hands ready',
          pad: watch('Hands on the tillers'),
          target: null,
        },
      },
      {
        by: 'driver',
        do: 'Reverse out of its sight',
        why: 'Out of its sight it cannot hit you, and you can choose your spot',
        hint: 'Brake off, both tillers back: reverse until the gun loses you',
        tank: 'PARKING BRAKE off, then TILLERS back',
        pad: pad('both', ['grip'], 'pull', 'Both grips: pull the tillers back'),
        target: T.tillers,
        done: (p, m, t) => !p.crew.foeAlive || held(!p.crew.foeSees && drove(p, m) > 3, m, t, 2),
        other: {
          do: 'Call: Driver, reverse! Load HE meanwhile',
          tank: TANK.voice,
          pad: voice('Say it, or Y: Calls to your crewmate, Reverse'),
          target: null,
        },
      },
      {
        by: 'gunner',
        do: 'Load HE for the gun',
        why: 'HE for guns: its burst reaches the crew behind the shield',
        hint: 'Olive shell with a yellow band, top row',
        tank: 'SHELL RACK, top row',
        pad: LOAD_PAD,
        target: { object: 'Shell 3' },
        done: (p) => !p.crew.foeAlive || p.loaded,
        other: {
          do: 'Hold her here, out of its sight',
          tank: TANK.halt,
          pad: HALT_PAD,
          target: null,
        },
      },
      {
        by: 'driver',
        do: 'Edge forward until the gun shows, then halt',
        why: 'Show yourself for as short a time as you can',
        hint: 'Gently forward; halt the moment your gunner calls it',
        tank: TANK.tillers,
        pad: DRIVE_PAD,
        target: T.tillers,
        done: (p, m, t) => !p.crew.foeAlive || held(p.crew.foeSees && stopped(p), m, t, 0.5),
        other: {
          do: 'Call advance, then halt as the gun shows',
          tank: TANK.voice,
          pad: voice('Say it, or Y: Calls, Advance, then Halt'),
          target: null,
        },
      },
      {
        by: 'gunner',
        fire: true,
        do: 'Knock the gun out with HE',
        why: 'Fire first and fast: it is laying on you too',
        hint: 'HE scale, left of the stem; correct by where it bursts',
        tank: TANK.sight,
        pad: FIRE_PAD,
        target: T.grip,
        done: (p, m) => !p.crew.foeAlive || fired(p, m) >= DRILL_TRIES,
        progress: (p, m) => (!p.crew.foeAlive ? 1 : unit(fired(p, m) / DRILL_TRIES)),
        other: {
          do: 'Hold her still; reverse if it misses',
          tank: TANK.halt,
          pad: watch('Hands still on the tillers'),
          target: null,
        },
      },
    ],
  },
];
