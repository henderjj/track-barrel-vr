/**
 * The training path's Commander course (F4.5c, docs/training.md): four
 * lessons in the gunner's seat, where the gunner commands the tank
 * (docs/navigator.md), teaching the directions a crew talks in (the
 * gunner's compass, clock calls from the hull, the callout card), the map
 * case, orders to the driver by the map (Easy, then Realistic), and the
 * calls (F4.7's callout words, taken into this course).
 *
 * Engine-free, as src/sim/training.ts is. Only types come from there, so
 * training.ts can take these lessons into LESSONS without a cycle of
 * imports. The system (src/systems/training-system.ts) fills the
 * CommanderProbe each frame from what this page shows.
 */

import { CARDS } from './callout-card.js';
import { bearingDelta } from './compass.js';
import { MAP_CASE } from './map-case.js';
import type { Lesson, StepMemory, TrainingProbe } from './training.js';
import { head, held, heldAfresh, pad, unit, voice } from './training-kit.js';

/**
 * What the Commander course's steps are ticked off by: the gun's direction,
 * where the player looks, the map case and its pencil, the map orders and
 * the calls this page made. Ages are seconds since, on the training
 * system's clock, so a step can ask "since I began" as `age < t`
 * (Infinity: never).
 */
export interface CommanderProbe {
  /** The turret's turn from straight ahead, rad, positive to the left (seating.turretYaw), and the gun's bearing, degrees clockwise from north (as the gunner's compass reads it). */
  turretYaw: number;
  gunBearing: number;
  /** The player's eyes on the step's target: the head's forward within LOOK_CONE of it. */
  looking: boolean;
  /** The map case in this player's hand (or held up on a PC page). */
  mapHeld: boolean;
  /** The free hand's pencil point on the map, and where on the ground it points, world x and z. */
  pencil: boolean;
  pencilX: number;
  pencilZ: number;
  /** This player's last touch on the map (an order, a fix, or a fix rubbed out): s since, where. */
  touchAge: number;
  touchX: number;
  touchZ: number;
  /** This player's last map order to the driver: s since, its goal, and whether it was the leg from a fix (Realistic). */
  orderAge: number;
  orderX: number;
  orderZ: number;
  orderFromFix: boolean;
  /** A fix pencilled, waiting for its goal (Realistic). */
  fix: boolean;
  /** The last call this player made (Crew → Calls, src/sim/crew-bot.ts CrewCall), and s since. */
  call: string;
  callAge: number;
}

export function createCommanderProbe(): CommanderProbe {
  return {
    turretYaw: 0,
    gunBearing: 0,
    looking: false,
    mapHeld: false,
    pencil: false,
    pencilX: 0,
    pencilZ: 0,
    touchAge: Infinity,
    touchX: 0,
    touchZ: 0,
    orderAge: Infinity,
    orderX: 0,
    orderZ: 0,
    orderFromFix: false,
    fix: false,
    call: '',
    callAge: Infinity,
  };
}

/** Looking at a thing: the head's forward within this of the way to it, rad. */
export const LOOK_CONE = (15 * Math.PI) / 180;
/** On a clock hour: the gun within this of it, rad (a clock hour is 30°). */
export const CLOCK_NEAR = (10 * Math.PI) / 180;
/** On a compass bearing: within this, degrees (as the compass drill's ON_COURSE). */
export const BEARING_NEAR = 5;
/** On a spot on the map: the pencil point or touch within this of it, m (the pencil's 4 mm ball is about 10 m of ground). */
export const SPOT_NEAR = 30;
/** As the Driver course's: moving, km/h; stopped, km/h; a turn, rad. */
const MOVING_KMH = 5;
const STOPPED_KMH = 0.5;
const TURN_DONE = (30 * Math.PI) / 180;

/**
 * The places on the training area's map the lessons point at (the range
 * road's markers stand 13 m east of it, src/sim/maps/training.ts
 * NAV_PLACES), and the grid square C2 asks for: the one the house east of
 * the range stands in, "0606" with the training map's false origin
 * (−400, 200), checked in test/training-commander.test.ts.
 */
export const SPOTS = {
  marker200: { x: 13, z: -200 },
  marker400: { x: 13, z: -400 },
  roadHouse: { x: 50, z: -320 },
  square: { ref: '0606', west: 200, east: 300, north: -500, south: -400 },
} as const;

/** Which clock hour a turret's turn is nearest, 1 to 12 (12 ahead, 3 to the right). */
export function clockHour(turretYaw: number): number {
  const right = (-turretYaw * 180) / Math.PI;
  const h = Math.round(right / 30) % 12;
  return h <= 0 ? h + 12 : h;
}

/** Whether the turret's turn is within CLOCK_NEAR of clock hour `hour`. */
export function onClock(turretYaw: number, hour: number): boolean {
  const want = (-hour * Math.PI) / 6;
  let d = turretYaw - want;
  d -= 2 * Math.PI * Math.round(d / (2 * Math.PI));
  return Math.abs(d) <= CLOCK_NEAR;
}

/** How near the turret is to clock hour `hour`, 0 (opposite) to 1 (on it). */
function clockProgress(turretYaw: number, hour: number): number {
  let d = turretYaw + (hour * Math.PI) / 6;
  d -= 2 * Math.PI * Math.round(d / (2 * Math.PI));
  return unit(1 - (Math.abs(d) - CLOCK_NEAR) / (Math.PI - CLOCK_NEAR));
}

/** Whether a point is within SPOT_NEAR of a spot. */
function near(x: number, z: number, spot: { x: number; z: number }): boolean {
  return Math.hypot(x - spot.x, z - spot.z) <= SPOT_NEAR;
}

function inSquare(x: number, z: number): boolean {
  const s = SPOTS.square;
  return x >= s.west && x < s.east && z > s.north && z <= s.south;
}

/** The pencil point is on a spot (held a moment, so a ray sweeping past doesn't count), or a touch on it since the step began. */
function pointedAt(p: Readonly<TrainingProbe>, m: StepMemory, t: number, on: (x: number, z: number) => boolean): boolean {
  const c = p.commander;
  if (c.touchAge < t && on(c.touchX, c.touchZ)) return true;
  return held(c.pencil && on(c.pencilX, c.pencilZ), m, t, 0.5);
}

/** This player called `call` since the step began. */
function called(p: Readonly<TrainingProbe>, t: number, call: string): boolean {
  return p.commander.call === call && p.commander.callAge < t;
}

/** The things the arrow points at in the gunner's seat (src/systems/turret-system.ts, compass-system.ts, callout-card-system.ts, map-case-system.ts). */
const T = {
  twist: { control: 'turret-twist' },
  compass: { object: 'Compass gunner', lift: 0.04 },
  card: { object: 'Callout Card gunner', lift: CARDS.gunner.height / 2 + 0.02 },
  map: { object: 'Map Case Mount', lift: MAP_CASE.sheet / 2 + MAP_CASE.border + 0.02 },
} as const;

/** The Commander course (F4.5c): four lessons in the gunner's seat. */
export const COMMANDER_LESSONS: readonly Lesson[] = [
  {
    id: 'c1',
    course: 'commander',
    title: 'Directions',
    button: 'Directions',
    intro: 'Bearings, clock calls from the hull, and the callout card',
    setup: { seat: 'gunner', map: 'training', place: 'start', engine: 'warm', parkingBrake: true, settings: { card: '1' } },
    choice: 'card',
    steps: [
      {
        do: 'Look up at the compass over the crew board',
        why: 'It reads the way the gun points: 000 north, 090 east',
        hint: 'The small window up and right of your sight, over the board',
        tank: 'COMPASS: the small window over your crew board',
        pad: head('look', 'Turn your head to look at it'),
        target: T.compass,
        done: (p, m, t) => held(p.commander.looking, m, t, 1),
      },
      {
        do: 'Traverse the turret until the compass reads 090',
        why: 'A bearing is from north, whichever way the hull faces',
        hint: 'Twist the power grip by your right knee; the crank fine-tunes',
        tank: 'POWER TRAVERSE GRIP, by your right knee',
        pad: pad('right', ['grip'], 'twist-right', 'Right grip: twist, watch the compass'),
        target: T.twist,
        done: (p, m, t) => held(Math.abs(bearingDelta(p.commander.gunBearing, 90)) <= BEARING_NEAR, m, t, 1),
        progress: (p) => unit(1 - Math.abs(bearingDelta(p.commander.gunBearing, 90)) / 180),
      },
      {
        do: "Lay the gun on 9 o'clock: the hull's left",
        why: 'Clock calls are from the hull: 12 its front, 3 its right',
        hint: 'Turn until the gun points square off the left side',
        tank: 'POWER TRAVERSE GRIP',
        pad: pad('right', ['grip'], 'twist-left', 'Right grip: twist left'),
        target: T.twist,
        done: (p, m, t) => held(onClock(p.commander.turretYaw, 9), m, t, 1),
        progress: (p) => clockProgress(p.commander.turretYaw, 9),
      },
      {
        do: "Back to 12 o'clock, over the hull's front",
        why: 'The hull mark in your sight shows where 12 is',
        hint: 'Traverse until the gun is straight over the driver',
        tank: 'POWER TRAVERSE GRIP',
        pad: pad('right', ['grip'], 'twist-right', 'Right grip: twist right'),
        target: T.twist,
        done: (p, m, t) => held(onClock(p.commander.turretYaw, 12), m, t, 1),
        progress: (p) => clockProgress(p.commander.turretYaw, 12),
      },
      {
        do: 'Read the callout card left of your sight',
        why: 'Every call is on it, and a clock face for targets',
        hint: "The dark plate on the turret's front wall, over the breech",
        tank: "CALLOUT CARD: on the turret's front wall",
        pad: head('look', 'Look at the card and read it'),
        target: T.card,
        done: (p, m, t) => held(p.commander.looking, m, t, 2),
      },
      {
        do: 'Card off now: look where it hung',
        why: 'Off suits a crew that knows its calls by heart',
        hint: 'Look at the board, then back at the bare wall',
        tank: 'Where the CALLOUT CARD hung',
        pad: head('look', 'Look at the bare wall'),
        target: T.card,
        enter: { settings: { card: '0' } },
        // The last step ends looking at the card: look away to read this, then back.
        done: (p, m, t) => heldAfresh(p.commander.looking, m, t, 2),
      },
    ],
  },
  {
    id: 'c2',
    course: 'commander',
    title: 'The map case',
    button: 'Map case',
    intro: 'Reading the map: markers, and four-figure grid squares',
    signs: ['Map Case Sign'],
    setup: { seat: 'gunner', map: 'training', place: 'start', engine: 'warm', parkingBrake: true, settings: {} },
    steps: [
      {
        do: 'Take the map from its case at your right',
        why: 'The map never shows your tank: you work out where',
        hint: 'Over the shells by your right shoulder: squeeze. On a PC, G',
        tank: 'MAP CASE: over the shells, your right shoulder',
        pad: pad('right', ['grip'], 'take', 'Right hand on it: squeeze and hold'),
        target: T.map,
        done: (p) => p.commander.mapHeld,
      },
      {
        do: 'Point your free hand at it: a blue pencil dot',
        why: 'North is up; the range road runs up the middle',
        hint: 'Aim the other controller at the map. Its trigger sends an order',
        tank: 'MAP: in your right hand',
        pad: pad('left', [], 'aim', 'Aim the left controller at the map'),
        target: null,
        done: (p, m, t) => p.commander.touchAge < t || held(p.commander.pencil, m, t, 0.5),
      },
      {
        do: 'Point at the 200 m marker by the range road',
        why: 'Markers stand every 100 m up the range road',
        hint: 'Up the middle road from the bottom: the second number beside it',
        tank: 'MAP: the range road, up the middle',
        pad: pad('left', [], 'aim', 'Left controller: aim, then hold still'),
        target: null,
        done: (p, m, t) => pointedAt(p, m, t, (x, z) => near(x, z, SPOTS.marker200)),
      },
      {
        do: `Point into grid square ${SPOTS.square.ref}: eastings, then northings`,
        why: 'Four figures name a 100 m square; six, a 10 m spot',
        hint: 'Along the bottom to line 06, then up the side to line 06',
        tank: "MAP: the grid's numbers along the edges",
        pad: pad('left', [], 'aim', 'Left controller: aim, then hold still'),
        target: null,
        done: (p, m, t) => pointedAt(p, m, t, inSquare),
      },
      {
        do: 'Put the map back: let go of it',
        why: 'It springs back onto its clips, out of the way',
        hint: 'Open your hand. On a PC, press G again',
        tank: 'MAP CASE',
        pad: pad('right', ['grip'], 'take', 'Open your right hand: let go'),
        target: null,
        done: (p) => !p.commander.mapHeld,
      },
    ],
  },
  {
    id: 'c3',
    course: 'commander',
    title: 'Orders to the driver',
    button: 'Orders',
    intro: 'Sending the driver by the map: Easy, then Realistic',
    signs: ['Navigator Sign', 'Map Case Sign'],
    setup: { seat: 'gunner', map: 'training', place: 'start', engine: 'warm', parkingBrake: true, settings: { mapnav: 'easy' } },
    choice: 'mapnav',
    steps: [
      {
        do: 'Take the map from its case again',
        why: 'Hold it in one hand; touch it with the other',
        hint: 'Over the shells by your right shoulder: squeeze. On a PC, G',
        tank: 'MAP CASE: over the shells, your right shoulder',
        pad: pad('right', ['grip'], 'take', 'Right hand on it: squeeze and hold'),
        target: T.map,
        done: (p) => p.commander.mapHeld,
      },
      {
        do: 'Easy: touch the 400 m marker to send the driver',
        why: 'The order gives the grid, bearing, distance and turn',
        hint: "Pencil dot on the 400 marker, then that hand's trigger",
        tank: 'MAP: the 400 marker by the range road',
        pad: pad('left', ['trigger'], 'aim', 'Left controller: aim, pull the trigger'),
        target: null,
        done: (p, _m, t) => {
          const c = p.commander;
          return c.orderAge < t && !c.orderFromFix && near(c.orderX, c.orderZ, SPOTS.marker400);
        },
      },
      {
        do: 'Realistic now: first touch where the tank is',
        why: 'A wrong fix sends the tank wrong by as much',
        hint: 'The start: where the range road meets the cross road',
        tank: 'MAP: the start, where the roads cross',
        pad: pad('left', ['trigger'], 'aim', 'Left controller: aim, pull the trigger'),
        target: null,
        enter: { settings: { mapnav: 'real' } },
        done: (p, _m, t) => p.commander.fix && p.commander.touchAge < t,
      },
      {
        do: 'Then touch the house by the range road',
        why: 'The order is the leg: its bearing and metres, no turn',
        hint: 'Right of the road, just past the 300 m marker. Fix gone? Again',
        tank: 'MAP: the house past the 300 marker',
        pad: pad('left', ['trigger'], 'aim', 'Left controller: aim, pull the trigger'),
        target: null,
        done: (p, _m, t) => {
          const c = p.commander;
          return c.orderAge < t && c.orderFromFix && near(c.orderX, c.orderZ, SPOTS.roadHouse);
        },
      },
      {
        do: 'Put the map back: let go of it',
        why: 'Your driver winds the bearing onto the compass course card',
        hint: 'Open your hand. On a PC, press G again',
        tank: 'MAP CASE',
        pad: pad('right', ['grip'], 'take', 'Open your right hand: let go'),
        target: null,
        done: (p) => !p.commander.mapHeld,
      },
    ],
  },
  {
    id: 'c4',
    course: 'commander',
    title: 'The calls',
    button: 'Calls',
    intro: 'The words a crew talks in, and your crewmate answering them',
    signs: ['Crew Call Sign'],
    setup: { seat: 'gunner', map: 'training', place: 'start', engine: 'warm', parkingBrake: true, settings: { card: '1' } },
    calls: true,
    steps: [
      {
        do: 'Get the tank moving: call Driver, advance',
        why: 'Calls are short: who, then what',
        hint: 'Say it to your driver, or Y: Calls to your crewmate, then Advance',
        tank: "Your voice, or the Y menu's Calls",
        pad: voice('Say it, or Y: Calls to your crewmate, Advance'),
        target: null,
        done: (p, _m, t) => called(p, t, 'advance') || p.kmh >= MOVING_KMH,
      },
      {
        do: 'Call Driver, left, to swing the hull',
        why: 'Each Left or Right swings the hull about 45°',
        hint: 'Say it, or Y: Calls to your crewmate, then Left',
        tank: "Your voice, or the Y menu's Calls",
        pad: voice('Say it, or Y: Calls to your crewmate, Left'),
        target: null,
        done: (p, m, t) => called(p, t, 'left') || m.turned >= TURN_DONE,
      },
      {
        do: 'Call Driver, halt, to steady the gun',
        why: "Halt to shoot: on the move the gun can't hold its lay",
        hint: 'Say it, or Y: Calls to your crewmate, then Halt',
        tank: "Your voice, or the Y menu's Calls",
        pad: voice('Say it, or Y: Calls to your crewmate, Halt'),
        target: null,
        done: (p, m, t) => {
          m.peak = Math.max(m.peak, Math.abs(p.kmh));
          return called(p, t, 'halt') || (m.peak >= MOVING_KMH && Math.abs(p.kmh) < STOPPED_KMH);
        },
      },
      {
        do: "Target, tank, 2 o'clock: traverse onto it",
        why: 'What, then where by the clock: the gun finds it faster',
        hint: "2 o'clock is right of ahead, two thirds of the way to 3",
        tank: 'POWER TRAVERSE GRIP',
        pad: pad('right', ['grip'], 'twist-right', 'Right grip: twist right'),
        target: T.twist,
        done: (p, m, t) => held(onClock(p.commander.turretYaw, 2), m, t, 1),
        progress: (p) => clockProgress(p.commander.turretYaw, 2),
      },
      {
        do: 'Read your replies on the card: On the way!, Target!',
        why: "Each card has your calls and the ones you'll hear",
        hint: 'On the way! as you fire; Target! when it hits',
        tank: "CALLOUT CARD: on the turret's front wall",
        pad: head('look', 'Look at the card and read it'),
        target: T.card,
        done: (p, m, t) => held(p.commander.looking, m, t, 2),
      },
    ],
  },
];
