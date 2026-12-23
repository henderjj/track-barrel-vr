/**
 * The practice crewmate's sums: a bot that plays the second player so one
 * person can test the two-player parts of the game (src/systems/crew-bot-system.ts).
 * Engine-free, so it can be unit tested. Design note: docs/crewmate.md.
 *
 * In the driver's seat it drives a route up and down the range or follows
 * the player's calls (BotDriver); in the gunner's it loads, lays the gun on
 * the nearest range target it hasn't hit yet and fires (loadPlan,
 * traverseDemand, chooseTarget). The system works the real controls with
 * these numbers through scripted hands, so the player sees its hands on
 * the levers, the wheels, the shells and the breech.
 */

import { type Seat, type SeatId, seatToHull } from './cabin.js';
import { type LeverSpec, type TwistSpec, type WheelSpec } from './mechanism.js';
import { BREECH_MOUTH, gunToTurret, LEVER_BLOCKED, leverHandle, SHELL_LENGTH, type Vec3 } from './loading.js';
import { MAX_SPEED, MAX_YAW_RATE } from './comfort.js';
import type { EngineControlId } from './driver-station.js';
import { CHOKE_COOLANT, CHOKE_HOLD, chokeLevel, type EngineStart, HOT_COOLANT, RESTART_COOLANT, WARM_COOLANT } from './engine.js';
import { TRACK_GAUGE } from './tank-drive.js';
import {
  BOX_X,
  BRIDGE_SPAN,
  COURSE,
  COURSE_PATH,
  COURSE_START,
  eastSideAt,
  FINISH_X,
  JOIN,
  leftOf,
  MUD,
  northSideAt,
  type Path,
  PENALTY_OWN,
  PENALTY_PATH,
  SLALOM_GATES,
  southSideAt,
  waterDepth,
  westSideAt,
} from './course.js';
import { FORD_DEPTH, FORD_SPEED } from './going.js';
import { bridgeLane, onBridgeWay } from './map-bridges.js';
import { activeMap, onMapChange } from './maps/active-map.js';
import type { MapDef } from './maps/map-def.js';
import { HILL, STREAM } from './maps/biathlon.js';
import { wrapTile } from './terrain.js';

const DEG = Math.PI / 180;

/** Where a seated crewmate rests its hands, from its eyes in its seat's frame: in front, below the chest, m. */
export const REST_HAND = { across: 0.18, below: 0.55, ahead: 0.35 } as const;

/** Where the bot rests its `side` hand in its seat's own frame (turret space for the gunner), written to `out`. */
export function restingHandInSeat(seat: Seat, side: 'left' | 'right', out: Vec3): Vec3 {
  out[0] = seat.eye[0] + (side === 'left' ? -REST_HAND.across : REST_HAND.across);
  out[1] = seat.eye[1] - REST_HAND.below;
  out[2] = seat.eye[2] - REST_HAND.ahead;
  return out;
}

/**
 * Where the bot rests its `side` hand in `seat`, hull space, written to
 * `out`: in front of it at the height of the controls.
 */
export function restingHand(seat: Seat, turretYaw: number, side: 'left' | 'right', out: Vec3): Vec3 {
  return seatToHull(seat, turretYaw, restingHandInSeat(seat, side, out), out);
}

/**
 * How the bot looks about while it sits, at `seconds`: a slow, uneven
 * glance left and right and a little up and down, so the player can see
 * it is there and awake. Writes [yaw, pitch] (rad, from facing the seat's
 * way) to `out`.
 */
export function idleLook(seconds: number, out: [number, number]): [number, number] {
  const tau = Math.PI * 2;
  out[0] = 0.35 * Math.sin((tau * seconds) / 9) + 0.12 * Math.sin((tau * seconds) / 3.7);
  out[1] = -0.1 + 0.08 * Math.sin((tau * seconds) / 6.3);
  return out;
}

/** Move `from` towards `to` by at most `maxStep`, in place; returns the distance left. */
export function stepTowards(from: Vec3, to: readonly number[], maxStep: number): number {
  const dx = to[0] - from[0];
  const dy = to[1] - from[1];
  const dz = to[2] - from[2];
  const d = Math.hypot(dx, dy, dz);
  if (d <= maxStep || d === 0) {
    from[0] = to[0];
    from[1] = to[1];
    from[2] = to[2];
    return 0;
  }
  const k = maxStep / d;
  from[0] += dx * k;
  from[1] += dy * k;
  from[2] += dz * k;
  return d - maxStep;
}

const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);

/** An angle within (-π, π]. */
function wrap(a: number): number {
  const w = a - 2 * Math.PI * Math.round(a / (2 * Math.PI));
  return w <= -Math.PI ? w + 2 * Math.PI : w;
}

// ---------------------------------------------------------------- Calls

/**
 * The calls one crewmate makes to the other (the concept's callout
 * vocabulary, cut down for Phase 1): the gunner's to the driver, the
 * driver's to the gunner, and the gunner's reports. Sent as the reliable
 * event `crew-call`; the other page shows them on a sign, and the
 * practice crewmate does what they say.
 */
export const CREW_CALLS = [
  'advance',
  'halt',
  'reverse',
  'left',
  'right',
  'route',
  'course',
  'as-you-were',
  'fire',
  'hold',
  'on-the-way',
  'target',
  'ap',
  'he',
  'smoke',
] as const;
export type CrewCall = (typeof CREW_CALLS)[number];

/** What each call says on the sign. */
export const CALL_WORDS: Readonly<Record<CrewCall, string>> = {
  advance: 'Driver, advance',
  halt: 'Driver, halt',
  reverse: 'Driver, reverse',
  left: 'Driver, left',
  right: 'Driver, right',
  route: 'Driver, drive the route',
  course: 'Driver, drive the course',
  'as-you-were': 'Driver, as you were',
  fire: 'Gunner, fire at will',
  hold: 'Gunner, hold fire',
  'on-the-way': 'On the way!',
  target: 'Target!',
  ap: 'Gunner, AP',
  he: 'Gunner, HE',
  smoke: 'Gunner, smoke',
};

/** The seat a call is made from: the gunner calls the driver, the driver the gunner. */
export const CALL_FROM: Readonly<Record<CrewCall, SeatId>> = {
  advance: 'gunner',
  halt: 'gunner',
  reverse: 'gunner',
  left: 'gunner',
  right: 'gunner',
  route: 'gunner',
  course: 'gunner',
  'as-you-were': 'gunner',
  fire: 'driver',
  hold: 'driver',
  'on-the-way': 'gunner',
  target: 'gunner',
  ap: 'driver',
  he: 'driver',
  smoke: 'driver',
};

/** A call from the network, or null if it isn't one. */
export function parseCall(raw: unknown): CrewCall | null {
  return typeof raw === 'string' && (CREW_CALLS as readonly string[]).includes(raw) ? (raw as CrewCall) : null;
}

// ---------------------------------------------------------------- Driving

/** How far Left or Right turns the tank, rad. */
export const TURN_STEP = 45 * DEG;
/** Heading errors under this don't steer at a halt, rad. */
const HEADING_DONE = 1 * DEG;
/**
 * How fast it turns for each radian off its heading, 1/s. Gentle, as a
 * driver eases off near the mark: the tank turns a second or so after the
 * hands move (the levers, the network, the turn's own acceleration), and a
 * keener driver would swing past and back.
 */
const TURN_GAIN = 1;
/** Further off than this, the tank stops going forwards and pivots on the spot first, rad. */
const PIVOT_ANGLE = 60 * DEG;
/**
 * The tillers' demand advancing and reversing. The crewmate drives with
 * the automatic box (F1.16), where a tiller's push is a share of the
 * tank's top speed: about 11 km/h forwards, as it drove in low range, and
 * back as fast as reverse goes.
 */
const ADVANCE = 3 / MAX_SPEED;
const REVERSE = -0.6;
/** Within this of a waypoint the tank has arrived, m. */
export const ARRIVED = 3;

/**
 * One leg of a route: where it goes (world x and z), how fast, km/h, and
 * how long it halts there, s. A `through` leg is a point on a curving
 * track (the biathlon course) driven past without slowing: it counts as
 * reached once the tank is level with it, along the track's `heading` there.
 * `label` names a halt for the menu.
 */
export interface RouteLeg {
  x: number;
  z: number;
  kmh: number;
  halt: number;
  through?: boolean;
  heading?: number;
  label?: string;
  /** The race's (F5.3b): which lap this leg is on (-1: the penalty loop's), and what it does there. */
  lap?: number;
  /** A firing line's halt: it waits there while the line is open. The finish: it stays. */
  wait?: 'line' | 'finish';
  /** Where the penalty loop leaves the course: round it if a loop is owed, on otherwise. */
  fork?: boolean;
}

/**
 * The practice route, the active map's (src/sim/maps/; on the training
 * area up the range road with three firing halts and back to the start,
 * round and round; on the biathlon ground round the course). Live: it
 * follows the map (set below, once the course's route is built).
 */
export let ROUTE: readonly RouteLeg[] = [];

/** Course legs are this far apart, m, and a through leg is passed this far short of being level with it (so the tank always aims a few metres ahead). */
const COURSE_STEP = 10;
const THROUGH_AHEAD = 4;
/**
 * The crewmate's speeds on the course, km/h: round the loop, coming up to a
 * firing box, round the penalty loop's tight curves, and through the driving
 * challenge (F5.3d): weaving the slalom, down the hill into the tight
 * north-west corner and round the south-west one, lined up on the bridge,
 * eased through the mud (its tillers well under the 60% that digs a tank in;
 * the walled bypass round it is slower) and through the ford, under the
 * 8 km/h that drowns the engine.
 */
export const COURSE_KMH = { loop: 20, box: 10, penalty: 12, slalom: 9, descent: 16, tight: 16, bridge: 8, mud: 12, ford: 7 } as const;
/** Within this of a spot touched on the map it stops steering for it, m. */
const GOTO_HOLD = 8;
/** A spot touched on the map behind the tank within this, m, on the move faster than GOTO_PASSED_SPEED, m/s: passed, so there (it doesn't turn round for it). */
export const GOTO_PASSED = 15;
const GOTO_PASSED_SPEED = 0.5;

/**
 * Driving to a spot or a job (goto) it follows its planned way's straight
 * legs, not just their ends (docs/ai-driver-jobs.md, "Keeping to the way"):
 * it steers for the point GOTO_LOOK m (more GOTO_LOOK_PER s of its speed)
 * on along the legs from where it is level with them, so a tank put off
 * the line by a turn comes back onto it. The planner keeps those lines
 * clear of houses, walls, fences and hedges by a tank's margin (units.ts
 * allyBlocked), so a driver on them keeps off them. Before, it steered
 * straight at each leg's end and swung its next turn from 4 m short of it,
 * and at 18 km/h and the tank's 15°/s its turns were 20 m wide: it took
 * village corners and farm gateways wide into the walls and pushed there
 * for good (a third of random map orders on Two Farms, headless).
 */
const GOTO_LOOK = 4;
const GOTO_LOOK_PER = 0.6;
/**
 * It comes into a corner of its way slowly enough to turn round it swinging
 * no more than CORNER_SWING m outside the corner, at the tank's top turn
 * rate, braking for it at CORNER_BRAKE m/s², never slower than CORNER_SLOW
 * m/s, and looks for corners up to CORNER_LOOK m ahead.
 */
const CORNER_SWING = 1;
const CORNER_BRAKE = 0.6;
const CORNER_SLOW = 1.2;
const CORNER_LOOK = 60;
/** More than this off the way it is steering for, it slows to CORNER_SLOW to turn nearly where it stands, rad. */
const GOTO_TURN_SLOW = 25 * DEG;
/** Within this of a bridge's end, its way on, m. */
const BRIDGE_REACH = 10;
/** Water deeper than going.ts FORD_DEPTH is looked for every WADE_STEP m along its way up to WADE_LOOK m ahead, and met no faster than GOTO_WADE m/s (under FORD_SPEED, which drowns the engine). */
const WADE_STEP = 3;
const WADE_LOOK = 45;
const GOTO_WADE = 0.8 * FORD_SPEED;
/**
 * Its stuck check (goto): wanting to go but moved less than STUCK_MOVE m and
 * turned less than STUCK_TURN in STUCK_AFTER s (pressed against a wall it
 * misjudged, a wreck, a tank), it gets clear for STUCK_BACK s and comes on
 * again for its way: by backing straight up, then (stuck again: a corner
 * wedged it, so backing doesn't free it) by turning on the spot STUCK_PIVOT
 * one way, then the other. The tests read `stuckCount`.
 */
export const STUCK_AFTER = 5;
const STUCK_MOVE = 1.5;
const STUCK_TURN = 15 * DEG;
const STUCK_BACK = 3;
const STUCK_PIVOT = 45 * DEG;

/** Its speed to a spot touched on the map (F2.13), km/h: a steady cross-country pace. */
export const GOTO_KMH = 18;
/** Fastest it drives a job's trip (docs/ai-driver-jobs.md), km/h: the road graph's roads are 9 m/s (32 km/h) for an AI tank, but its corners need a Sherman slower. */
export const JOB_KMH_MAX = 26;
/** Faster than its speed by this much, m/s (running on downhill), it brakes. */
const OVERSPEED = 0.6;
const BRAKE = -0.3;
/** Its legs are this far apart where it must be precise (the slalom and the bridge), m. */
const FINE_STEP = 4;
/** How long it halts in a firing box, s: time for a gunner to shoot (F5.3b gives the race its own rules). */
export const COURSE_HALT = 15;
/** It slows to COURSE_KMH.box this far before a firing box, m. */
const BOX_SLOW = 40;

/**
 * The crewmate's line round the course from `from` to `to` m along it (the
 * course's middle line, as COURSE_PATH counts it, from the finish line),
 * as through legs at `kmh` but where the driving challenge (F5.3d) asks for
 * its own: weaving through the slalom's gates, slowing for the descent and
 * the tight corners, lined up for the bridge, eased through the mud, and
 * slowly through the ford. Each leg is given to `push`, with
 * the s it stands at.
 */
function courseLine(from: number, to: number, kmh: number, push: (leg: RouteLeg, s: number) => void): void {
  const L = COURSE_PATH.length;
  let s = from;
  while (s < to - 1e-6) {
    const zone = zoneAt(((s % L) + L) % L);
    const step = Math.min(zone.step, to - s);
    s += step;
    const p = COURSE_PATH.at(s);
    const off = slalomOffset(((s % L) + L) % L);
    if (off !== 0) {
      leftOf(p.heading, side);
      p.x += side[0] * off;
      p.z += side[1] * off;
    }
    push({ x: p.x, z: p.z, kmh: Math.min(kmh, zoneAt(((s % L) + L) % L).kmh), halt: 0, through: true, heading: p.heading }, s);
  }
}
const side: [number, number] = [0, 0];

/** What the crewmate's line asks for at `s` m along the course: its speed and its legs' spacing. */
function zoneAt(s: number): { kmh: number; step: number } {
  const first = SLALOM_GATES[0].s;
  const last = SLALOM_GATES[SLALOM_GATES.length - 1].s;
  if (s >= first - 24 && s <= last + 12) return { kmh: COURSE_KMH.slalom, step: FINE_STEP };
  // Down Long Hill's north slope and round the north-east corner at its foot.
  if (s >= eastSideAt(HILL.crest) - 10 && s <= northSideAt(COURSE.east - COURSE.radius))
    return { kmh: COURSE_KMH.descent, step: COURSE_STEP };
  if (s >= BRIDGE_SPAN[0] - 25 && s <= BRIDGE_SPAN[1] + 4) return { kmh: COURSE_KMH.bridge, step: FINE_STEP };
  // The two tight corners on the west side.
  if (s >= northSideAt(COURSE.west + COURSE.tight) - 10 && s <= westSideAt(COURSE.north + COURSE.tight))
    return { kmh: COURSE_KMH.tight, step: COURSE_STEP };
  if (s >= westSideAt(COURSE.south - COURSE.tight) - 10 && s <= southSideAt(COURSE.west + COURSE.tight))
    return { kmh: COURSE_KMH.tight, step: COURSE_STEP };
  if (s >= southSideAt(MUD.from) - 20 && s <= southSideAt(MUD.to)) return { kmh: COURSE_KMH.mud, step: COURSE_STEP };
  if (s >= westSideAt(STREAM.at - STREAM.half - 15) && s <= westSideAt(STREAM.at + STREAM.half))
    return { kmh: COURSE_KMH.ford, step: COURSE_STEP };
  return { kmh: Infinity, step: COURSE_STEP };
}

/** How far left of the course's middle line the crewmate's line runs at `s` (the slalom's weave: each gate's middle, eased between them), m. */
export function slalomOffset(s: number): number {
  const gates = SLALOM_GATES;
  const offOf = (k: number) => {
    // Driven west, a gate's offset to the left is its z less the middle line's (left is +z).
    return gates[k].z - COURSE.north;
  };
  if (s <= gates[0].s - 16 || s >= gates[gates.length - 1].s + 12) return 0;
  const ease = (a: number, b: number, t: number) => a + ((b - a) * (1 - Math.cos(Math.PI * Math.min(1, Math.max(0, t))))) / 2;
  if (s < gates[0].s) return ease(0, offOf(0), (s - (gates[0].s - 16)) / 16);
  for (let k = 0; k + 1 < gates.length; k++) {
    if (s <= gates[k + 1].s) return ease(offOf(k), offOf(k + 1), (s - gates[k].s) / (gates[k + 1].s - gates[k].s));
  }
  return ease(offOf(gates.length - 1), 0, (s - gates[gates.length - 1].s) / 12);
}

/**
 * The crewmate's way round the biathlon course (F5.3a): two laps from the
 * finish line, the first halting in firing box 1 and then driving the
 * penalty loop once, the second halting in firing box 2, and round again.
 * Through legs every COURSE_STEP m along the course's middle line, slowing
 * before each box.
 */
export const COURSE_ROUTE: readonly RouteLeg[] = (() => {
  const legs: RouteLeg[] = [];
  const add = (path: Path, from: number, to: number, kmh: number, slowFrom = Infinity) => {
    if (path === COURSE_PATH) {
      courseLine(from, to, kmh, (leg, s) => {
        if (s >= slowFrom) leg.kmh = Math.min(leg.kmh, COURSE_KMH.box);
        legs.push(leg);
      });
      return;
    }
    const n = Math.max(1, Math.round((to - from) / COURSE_STEP));
    for (let i = 1; i <= n; i++) {
      const s = from + ((to - from) * i) / n;
      const p = path.at(s);
      legs.push({ x: p.x, z: p.z, kmh: s >= slowFrom ? COURSE_KMH.box : kmh, halt: 0, through: true, heading: p.heading });
    }
  };
  const halt = (box: number) => {
    const p = COURSE_PATH.at(southSideAt(BOX_X[box]));
    legs.push({ x: p.x, z: p.z, kmh: COURSE_KMH.box, halt: COURSE_HALT, label: `firing box ${box + 1}` });
  };
  const box1 = southSideAt(BOX_X[0]);
  const box2 = southSideAt(BOX_X[1]);
  const leave = southSideAt(JOIN.leave);
  const back = southSideAt(JOIN.back);
  const end = southSideAt(FINISH_X);
  // Lap A: round to box 1, halt, on to the penalty loop, once round it, then up to the finish.
  add(COURSE_PATH, 0, box1 - COURSE_STEP, COURSE_KMH.loop, box1 - BOX_SLOW);
  halt(0);
  add(COURSE_PATH, box1, leave, COURSE_KMH.box);
  add(PENALTY_PATH, 0, PENALTY_OWN, COURSE_KMH.penalty);
  add(COURSE_PATH, back, end, COURSE_KMH.loop);
  // Lap B: round to box 2, halt, then straight up past the penalty loop to the finish (the same last legs as lap A's).
  add(COURSE_PATH, 0, box2 - COURSE_STEP, COURSE_KMH.loop, box2 - BOX_SLOW);
  halt(1);
  add(COURSE_PATH, box2, back, COURSE_KMH.box);
  add(COURSE_PATH, back, end, COURSE_KMH.loop);
  return legs;
})();

/** In the race, it halts at least this long in a firing box, s, then waits while the line is open (the gunner's three rounds). */
export const LINE_HALT = 3;

/**
 * The crewmate's way round the biathlon race (F5.3b): from the course's
 * start, three laps; on the first two it halts in that lap's firing box
 * (lap 1 box 1, lap 2 box 2) and waits there while the line is open, then
 * at the penalty loop's fork goes round the loop once for each loop owed;
 * after the third lap it halts past the finish. Through legs every
 * COURSE_STEP m as COURSE_ROUTE's. The penalty loop's legs come last
 * (RACE_LOOP_FIRST on), ending at the fork again.
 */
export const RACE_ROUTE: readonly RouteLeg[] = (() => {
  const legs: RouteLeg[] = [];
  const L = COURSE_PATH.length;
  const add = (path: Path, from: number, to: number, kmh: number, lap: number, slowFrom = Infinity) => {
    if (path === COURSE_PATH) {
      courseLine(from, to, kmh, (leg, s) => {
        if (s >= slowFrom) leg.kmh = Math.min(leg.kmh, COURSE_KMH.box);
        leg.lap = lap;
        legs.push(leg);
      });
      return;
    }
    const n = Math.max(1, Math.round((to - from) / COURSE_STEP));
    for (let i = 1; i <= n; i++) {
      const s = from + ((to - from) * i) / n;
      const p = path.at(s);
      legs.push({ x: p.x, z: p.z, kmh: s >= slowFrom ? COURSE_KMH.box : kmh, halt: 0, through: true, heading: p.heading, lap });
    }
  };
  const leave = southSideAt(JOIN.leave);
  const back = southSideAt(JOIN.back);
  const end = southSideAt(FINISH_X);
  for (let lap = 0; lap < BOX_X.length; lap++) {
    const box = southSideAt(BOX_X[lap]);
    // Lap 1 from the start, 10 m short of the line; lap 2 from the line.
    const from = lap === 0 ? southSideAt(COURSE_START.x) - L : 0;
    add(COURSE_PATH, from, box - COURSE_STEP, COURSE_KMH.loop, lap, box - BOX_SLOW);
    const p = COURSE_PATH.at(box);
    legs.push({ x: p.x, z: p.z, kmh: COURSE_KMH.box, halt: LINE_HALT, label: `firing box ${lap + 1}`, lap, wait: 'line' });
    add(COURSE_PATH, box, leave, COURSE_KMH.box, lap);
    legs[legs.length - 1].fork = true;
    add(COURSE_PATH, leave, end, COURSE_KMH.loop, lap);
  }
  // The last lap, then on past the finish to halt.
  add(COURSE_PATH, 0, L, COURSE_KMH.loop, BOX_X.length);
  add(COURSE_PATH, 0, 30, COURSE_KMH.box, BOX_X.length + 1);
  const stop = COURSE_PATH.at(40);
  legs.push({ x: stop.x, z: stop.z, kmh: COURSE_KMH.box, halt: Infinity, label: 'the finish', lap: BOX_X.length + 1, wait: 'finish' });
  // The penalty loop: round its own track, back onto the course and up to the fork.
  add(PENALTY_PATH, 0, PENALTY_OWN, COURSE_KMH.penalty, -1);
  add(COURSE_PATH, back, leave, COURSE_KMH.box, -1);
  legs[legs.length - 1].fork = true;
  return legs;
})();

/** Where the race route's penalty loop legs start. */
export const RACE_LOOP_FIRST = RACE_ROUTE.findIndex((leg) => leg.lap === -1);

/** A map's practice route: its own legs, or round the biathlon course ('course'). */
function routeOf(map: MapDef): readonly RouteLeg[] {
  return map.crewRoute === 'course' ? COURSE_ROUTE : map.crewRoute;
}
ROUTE = routeOf(activeMap());
onMapChange((map) => {
  ROUTE = routeOf(map);
});

/** What the race tells the crewmate driver (F5.3b), set each frame by its system. */
export interface RaceOrders {
  /** A race is running: the gunner's Course call joins it. */
  on: boolean;
  /** Past the countdown: drive. */
  go: boolean;
  /** Laps counted so far. */
  laps: number;
  /** This lap's firing line is open: wait in its box. */
  hold: boolean;
  /** Penalty loops owed. */
  owed: number;
}

/** How fast it takes a corner of its way turning by `turn` rad, m/s: swinging no more than CORNER_SWING outside it at the tank's top turn rate. */
function cornerSpeed(turn: number): number {
  const out = 1 / Math.cos(Math.min(turn, 3) / 2) - 1;
  return out < 1e-6 ? Infinity : Math.max(CORNER_SLOW, (MAX_YAW_RATE * CORNER_SWING) / out);
}

/** The heading that faces from a point towards (dx, dz) further on, rad (0 faces -Z, positive turns left). */
export function headingTo(dx: number, dz: number): number {
  return Math.atan2(-dx, -dz);
}

/**
 * The tillers for driving at `base` (-1 to 1) while turning by `error`
 * (rad, positive: turn left) where a tiller's full push asks its track for
 * `top` (m/s): the tracks apart so the tank turns at TURN_GAIN times the error,
 * pivoting on the spot when the error is large or the tank should stand.
 */
export function steer(base: number, error: number, top: number, out: { left: number; right: number }): { left: number; right: number } {
  const stand = base === 0 || Math.abs(error) > PIVOT_ANGLE;
  const go = stand ? 0 : base;
  if (stand && Math.abs(error) < HEADING_DONE) {
    out.left = 0;
    out.right = 0;
    return out;
  }
  // The yaw rate is the tracks' difference over the gauge: half of it on each tiller.
  const yawRate = clamp(TURN_GAIN * error, -MAX_YAW_RATE, MAX_YAW_RATE);
  const half = clamp((yawRate * TRACK_GAUGE) / (2 * top), -1, 1);
  // Positive error turns left: the left track slows, the right speeds up.
  out.left = clamp(go - half, -1, 1);
  out.right = clamp(go + half, -1, 1);
  return out;
}

/** What the bot driver wants of its tillers this frame (the automatic box works the gears). */
export interface DriveWish {
  left: number;
  right: number;
}

export function createDriveWish(): DriveWish {
  return { left: 0, right: 0 };
}

/** The tank as the bot driver sees it: where it is, which way it faces, how fast it goes. */
export interface TankView {
  x: number;
  z: number;
  heading: number;
  speed: number;
}

/**
 * When the bot driver holds the tank steady for the gun (F2.5,
 * docs/firing-lamp.md): the firing lamp lit is not enough, since the gunner
 * holds the power grip the whole time they turn the turret onto a target.
 * Only once the turret has stood still on the hull for STEADY_AFTER s with
 * the lamp lit (the gun laid: no faster than STEADY_STILL, rad/s) does it
 * halt; turning the turret more than STEADY_DRIFT from where it stood then
 * (a new target) sends it on again until the turret settles once more.
 * Elevating alone never counts as turning.
 */
export const STEADY_AFTER = 1;
export const STEADY_STILL = 1 * DEG;
export const STEADY_DRIFT = 2 * DEG;

/**
 * Whether the bot driver should hold steady for the gun, from the firing
 * lamp and the turret's turn on the hull each frame (see STEADY_AFTER).
 */
export class GunLaidWatch {
  /** Holding steady now. */
  holding = false;
  private still = 0;
  private lastYaw = Number.NaN;
  private heldYaw = 0;

  update(dt: number, lampLit: boolean, turretYaw: number): boolean {
    const turned = Number.isNaN(this.lastYaw) ? 0 : Math.abs(wrap(turretYaw - this.lastYaw));
    this.lastYaw = turretYaw;
    if (!lampLit) {
      this.holding = false;
      this.still = 0;
      return false;
    }
    if (this.holding) {
      if (Math.abs(wrap(turretYaw - this.heldYaw)) > STEADY_DRIFT) {
        this.holding = false;
        this.still = 0;
      }
      return this.holding;
    }
    this.still = dt > 0 && turned <= STEADY_STILL * dt ? this.still + dt : 0;
    if (this.still >= STEADY_AFTER) {
      this.holding = true;
      this.heldYaw = turretYaw;
    }
    return this.holding;
  }
}

/** The bot driver halts to cool the engine from this coolant, °C (the TEMP lamp), and drives on under BOT_COOL_RESUME (F3.7). */
export const BOT_COOL_HALT = HOT_COOLANT;
export const BOT_COOL_RESUME = 96;

/**
 * The bot driver. Following calls (the default): it stands until told to
 * advance or reverse, holding its heading; Left and Right turn it a
 * further 45° (on the spot at a halt); Halt stops it. Drive the route
 * sends it round ROUTE; any other driving call takes it off the route.
 * It drives with the automatic box (F1.16), so it never changes gear itself.
 */
export class BotDriver {
  mode: 'calls' | 'route' | 'course' | 'race' | 'goto' = 'calls';
  motion: 'halt' | 'advance' | 'reverse' = 'halt';
  /** The heading it holds, rad (NaN until it has seen the tank). */
  heading = Number.NaN;
  /** The route leg it drives to, and how long it has left to halt there, s (0: on its way). */
  leg = 0;
  halting = 0;
  /** Waypoints reached so far (on the course, its halts), for the tests. */
  arrivals = 0;
  /** Holding the tank steady for the gun: the firing lamp is lit (F2.5). */
  steady = false;
  /** Halted to let the engine cool (F3.7): from BOT_COOL_HALT until under BOT_COOL_RESUME. */
  cooling = false;
  /** The race's word (F5.3b), set each frame by its system. */
  readonly orders: RaceOrders = { on: false, go: false, laps: 0, hold: false, owed: 0 };
  /** Penalty loops it has gone round in this race (the tests count them). */
  loopsTaken = 0;
  /** Racing round the penalty loop: the leg to go on from once no loop is owed. */
  private resume = -1;
  private steerOut = { left: 0, right: 0 };
  /** The legs it drives: ROUTE, or COURSE_ROUTE. */
  private legs: readonly RouteLeg[] = ROUTE;
  /** On the course, it starts from the leg nearest the tank once it sees where the tank is. */
  private pickLeg = false;
  /** Driving to a spot touched on the map (F2.13): its legs, and the spot's name for the menu. */
  private gotoLegs: RouteLeg[] = [];
  gotoLabel = '';
  /** The way it turns to face once there, rad (NaN: as it came in): a job's (docs/ai-driver-jobs.md), such as a defender's facing out. */
  private gotoFace = Number.NaN;
  /** Where its way to the spot starts (the first leg's start), and its stuck check: time since the last, where it was then, backing up for, s. */
  private gotoFromX = 0;
  private gotoFromZ = 0;
  private checkFor = 0;
  private checkX = 0;
  private checkZ = 0;
  private checkHeading = 0;
  private backing = 0;
  /** Getting clear: the heading it turns to on the spot (NaN: backing straight up). */
  private clearHeading = Number.NaN;
  /** Where it is level with its leg, m along it; and the point `along` found. */
  private levelAt = 0;
  private readonly lane: [number, number] = [0, 0];
  private alongX = 0;
  private alongZ = 0;
  /** Times it found itself stuck driving to a spot (the tests read it). */
  stuckCount = 0;

  /**
   * Drive to a spot touched on the map (F2.13): along `path` (its waypoints,
   * the last the spot, src/sim/nav-path.ts) at GOTO_KMH, then halt there and
   * stay. Any driving call takes it off.
   */
  goTo(
    path: readonly (readonly [number, number])[],
    label: string,
    from: { x: number; z: number },
    kmh: readonly number[] | null = null,
    face = Number.NaN,
  ): void {
    if (path.length === 0) return;
    let x = from.x;
    let z = from.z;
    this.gotoLegs = path.map(([px, pz], k) => {
      const last = k === path.length - 1;
      // A trip by the road graph (docs/ai-driver-jobs.md) gives each leg its own speed.
      const speed = Math.min(kmh?.[k] ?? GOTO_KMH, JOB_KMH_MAX);
      const leg: RouteLeg = last
        ? { x: px, z: pz, kmh: speed, halt: 1 }
        : { x: px, z: pz, kmh: speed, halt: 0, through: true, heading: headingTo(px - x, pz - z) };
      x = px;
      z = pz;
      return leg;
    });
    this.gotoFace = face;
    this.gotoFromX = from.x;
    this.gotoFromZ = from.z;
    this.checkFor = 0;
    this.checkX = from.x;
    this.checkZ = from.z;
    this.checkHeading = Number.NaN;
    this.backing = 0;
    this.mode = 'goto';
    this.legs = this.gotoLegs;
    this.leg = 0;
    this.halting = 0;
    this.gotoLabel = label;
    this.pickLeg = false;
  }

  /** Whether it has reached the spot touched on the map and stands there. */
  get there(): boolean {
    return this.mode === 'goto' && this.leg === this.gotoLegs.length - 1 && this.halting > 0;
  }

  /** A call from the gunner. The tank's heading now sets where Left and Right turn from. */
  call(call: CrewCall, tankHeading: number): boolean {
    if (Number.isNaN(this.heading)) this.heading = tankHeading;
    switch (call) {
      case 'advance':
      case 'reverse':
        this.mode = 'calls';
        this.motion = call;
        return true;
      case 'halt':
        this.mode = 'calls';
        this.motion = 'halt';
        return true;
      case 'left':
      case 'right':
        if (this.mode !== 'calls') this.motion = 'halt';
        this.mode = 'calls';
        this.heading = wrap(this.heading + (call === 'left' ? TURN_STEP : -TURN_STEP));
        return true;
      case 'route':
        this.mode = 'route';
        this.legs = ROUTE;
        this.leg = 0;
        this.halting = 0;
        return true;
      case 'course':
        // In a race (F5.3b) it drives the race from where the tank stands.
        if (this.orders.on) {
          this.mode = 'race';
          this.legs = RACE_ROUTE;
          this.resume = -1;
        } else {
          this.mode = 'course';
          this.legs = COURSE_ROUTE;
        }
        this.pickLeg = true;
        this.halting = 0;
        return true;
      default:
        return false;
    }
  }

  /**
   * The tank was put somewhere new (a Practice shortcut, or capture the
   * flag's new tank at a spawn, docs/ai-driver-jobs.md): a spot it was
   * driving to, or the heading it held, belonged to the old place, so it
   * halts there facing as the tank now does. A route goes on from where it
   * is; a race stays as its own system has it.
   */
  placed(heading: number): void {
    this.heading = heading;
    this.halting = 0;
    if (this.mode === 'goto' || this.mode === 'calls') {
      this.mode = 'calls';
      this.motion = 'halt';
    } else if (this.mode === 'course' || this.mode === 'route') this.pickLeg = this.mode === 'course';
  }

  /** A race started (F5.3b): from the course's start, round RACE_ROUTE once the countdown is over. */
  startRace(): void {
    this.mode = 'race';
    this.legs = RACE_ROUTE;
    this.leg = 0;
    this.halting = 0;
    this.resume = -1;
    this.loopsTaken = 0;
    this.pickLeg = false;
  }

  /**
   * Step `dt` seconds with the tank as it is; what the tillers should do,
   * into `out`. While `steady` (the firing lamp is lit, F2.5) it holds the
   * tank still for the shot: tillers centred, no turning, and a route's
   * halt doesn't run out; calls heard meanwhile wait until the lamp goes out.
   * With the engine running hot (`coolant`, F3.7) it halts and lets it idle
   * until it has cooled, then carries on as it was.
   */
  update(dt: number, tank: TankView, out: DriveWish, steady = false, coolant = 0): DriveWish {
    if (Number.isNaN(this.heading)) this.heading = tank.heading;
    this.steady = steady;
    if (coolant >= BOT_COOL_HALT) this.cooling = true;
    else if (coolant < BOT_COOL_RESUME) this.cooling = false;
    if (steady || this.cooling) {
      // Held still on purpose: not stuck (its stuck check starts again once it drives on).
      this.restartCheck(tank);
      out.left = 0;
      out.right = 0;
      return out;
    }
    let base = 0;
    if (this.mode === 'race' && !this.orders.go) {
      // The countdown: it stands on the start line.
      base = 0;
    } else if (this.mode === 'goto') {
      base = this.followGoto(dt, tank);
    } else if (this.mode !== 'calls') {
      if (this.pickLeg) this.nearestLeg(tank);
      base = this.followRoute(dt, tank);
    } else {
      base = this.motion === 'advance' ? ADVANCE : this.motion === 'reverse' ? REVERSE : 0;
    }
    steer(base, wrap(this.heading - tank.heading), MAX_SPEED, this.steerOut);
    out.left = this.steerOut.left;
    out.right = this.steerOut.right;
    return out;
  }

  /**
   * The course leg nearest the tank, so it joins the course where it
   * stands. Of two at the same spot it takes the later: parked at the
   * course's start, that is lap B's last legs, so it goes round to box 1
   * first.
   */
  private nearestLeg(tank: TankView): void {
    this.pickLeg = false;
    let best = Infinity;
    this.legs.forEach((leg, i) => {
      // In a race, only this lap's legs.
      if (this.mode === 'race' && leg.lap !== this.orders.laps) return;
      const d = Math.hypot(wrapTile(leg.x - tank.x), wrapTile(leg.z - tank.z));
      if (d <= best + 1e-6) {
        best = d;
        this.leg = i;
      }
    });
  }

  /** On the route: head for the leg's waypoint, slowing as it nears, then halt there a while; a through leg it drives past. Returns the tillers' base demand. */
  private followRoute(dt: number, tank: TankView): number {
    const legs = this.legs;
    if (this.halting > 0) {
      // In a race it waits at a line while the line is open (the gunner's rounds), and at the finish for good.
      const wait = this.mode === 'race' ? legs[this.leg].wait : undefined;
      if (wait === 'finish' || (wait === 'line' && this.orders.hold && this.halting <= dt)) return 0;
      this.halting -= dt;
      if (this.halting <= 0) {
        this.halting = 0;
        this.leg = this.nextLeg(this.leg);
      }
      return 0;
    }
    let leg = legs[this.leg];
    let dx = wrapTile(leg.x - tank.x);
    let dz = wrapTile(leg.z - tank.z);
    // Through legs: on to the next once level with this one (a few legs at most in one frame).
    for (let k = 0; k < 4 && leg.through; k++) {
      const h = leg.heading ?? 0;
      if (dx * -Math.sin(h) + dz * -Math.cos(h) > THROUGH_AHEAD) break;
      this.leg = this.nextLeg(this.leg);
      leg = legs[this.leg];
      dx = wrapTile(leg.x - tank.x);
      dz = wrapTile(leg.z - tank.z);
    }
    if (leg.through) {
      this.heading = headingTo(dx, dz);
      // Running on downhill faster than it wants (F5.3d): it brakes.
      if (tank.speed > leg.kmh / 3.6 + OVERSPEED) return BRAKE;
      return leg.kmh / 3.6 / MAX_SPEED;
    }
    const distance = Math.hypot(dx, dz);
    if (distance < ARRIVED) {
      this.arrivals++;
      this.halting = Math.max(leg.halt, 1e-3);
      return 0;
    }
    this.heading = headingTo(dx, dz);
    // Slow down in time to stop on the spot: faster legs slow from further out.
    const slowFrom = leg.kmh > 15 ? 50 : 12;
    return (leg.kmh / 3.6 / MAX_SPEED) * clamp(distance / slowFrom, 0.3, 1);
  }

  /**
   * Driving to a spot or a job (goto, GOTO_LOOK): along its legs, steering for
   * a point a little on along them, slowing for corners and water, halting
   * at the spot; backing up when stuck. Returns the tillers' base demand.
   */
  private followGoto(dt: number, tank: TankView): number {
    const legs = this.gotoLegs;
    const last = legs.length - 1;
    if (this.halting > 0) {
      // At the spot it stays, facing as it came in (or the job's way).
      this.heading = Number.isNaN(this.gotoFace) ? tank.heading : this.gotoFace;
      return 0;
    }
    if (this.backing > 0) {
      this.backing -= dt;
      if (this.backing <= 0) this.restartCheck(tank);
      if (Number.isNaN(this.clearHeading)) {
        this.heading = tank.heading;
        return REVERSE / 2;
      }
      this.heading = this.clearHeading;
      return 0;
    }
    // On to the next leg once level with this one's end (or close to it).
    for (; this.leg < last; this.leg++) {
      const ax = this.leg === 0 ? this.gotoFromX : legs[this.leg - 1].x;
      const az = this.leg === 0 ? this.gotoFromZ : legs[this.leg - 1].z;
      const b = legs[this.leg];
      const lx = b.x - ax;
      const lz = b.z - az;
      const along = (tank.x - ax) * lx + (tank.z - az) * lz;
      if (along < lx * lx + lz * lz && Math.hypot(b.x - tank.x, b.z - tank.z) >= ARRIVED) break;
    }
    const end = legs[last];
    const dx = end.x - tank.x;
    const dz = end.z - tank.z;
    const distance = Math.hypot(dx, dz);
    if (this.leg === last) {
      // The spot passed close by on the move but not quite reached (a sharp last corner can carry it past): there, rather
      // than turning round to come back to it, so the tank stays facing the way it was going.
      const passed =
        distance < GOTO_PASSED && tank.speed > GOTO_PASSED_SPEED && dx * -Math.sin(tank.heading) + dz * -Math.cos(tank.heading) <= 0;
      if (distance < ARRIVED || passed) {
        this.arrivals++;
        this.halting = Math.max(end.halt, 1e-3);
        return 0;
      }
    }
    const leg = legs[this.leg];
    // The point to steer for: GOTO_LOOK on from where it is level with this leg, along the legs.
    const ax = this.leg === 0 ? this.gotoFromX : legs[this.leg - 1].x;
    const az = this.leg === 0 ? this.gotoFromZ : legs[this.leg - 1].z;
    const length = Math.hypot(leg.x - ax, leg.z - az);
    this.levelAt = length > 1e-6 ? clamp(((tank.x - ax) * (leg.x - ax) + (tank.z - az) * (leg.z - az)) / length, 0, length) : 0;
    const look = GOTO_LOOK + GOTO_LOOK_PER * Math.max(0, tank.speed);
    this.along(look);
    // On a bridge (or onto one) with its way still on it, it keeps to the deck's middle: a 3 m wide hull on an 8 m deck has
    // no room to come at a spot by the parapet aslant.
    const fx = this.alongX - tank.x;
    const fz = this.alongZ - tank.z;
    if (onBridgeWay(this.alongX, this.alongZ, BRIDGE_REACH) && bridgeLane(tank.x, tank.z, fx, fz, BRIDGE_REACH, 0, look, this.lane)) {
      this.alongX = this.lane[0];
      this.alongZ = this.lane[1];
    }
    // Close in to the spot, the way to it swings about with every small miss: it keeps the way it had.
    if (this.leg < last || distance > GOTO_HOLD) this.heading = headingTo(this.alongX - tank.x, this.alongZ - tank.z);
    // Its speed: the leg's, slowed for the corners ahead, for water, for a turn it has yet to make, and to stop on the spot.
    let v = leg.kmh / 3.6;
    let toCorner = length - this.levelAt;
    for (let c = this.leg; c < last && toCorner < CORNER_LOOK; c++) {
      const bx = c === 0 ? this.gotoFromX : legs[c - 1].x;
      const bz = c === 0 ? this.gotoFromZ : legs[c - 1].z;
      const turn = Math.abs(
        wrap(headingTo(legs[c + 1].x - legs[c].x, legs[c + 1].z - legs[c].z) - headingTo(legs[c].x - bx, legs[c].z - bz)),
      );
      v = Math.min(v, Math.sqrt(cornerSpeed(turn) ** 2 + 2 * CORNER_BRAKE * toCorner));
      toCorner += Math.hypot(legs[c + 1].x - legs[c].x, legs[c + 1].z - legs[c].z);
    }
    // Water on its way ahead (a ford, a river crossed off the roads): met slowly enough not to drown the engine.
    if (waterDepth(tank.x, tank.z) > FORD_DEPTH) v = Math.min(v, GOTO_WADE);
    else {
      for (let d = WADE_STEP; d <= WADE_LOOK; d += WADE_STEP) {
        this.along(d);
        if (waterDepth(this.alongX, this.alongZ) > FORD_DEPTH) {
          v = Math.min(v, Math.sqrt(GOTO_WADE ** 2 + 2 * CORNER_BRAKE * Math.max(0, d - WADE_STEP)));
          break;
        }
      }
    }
    if (Math.abs(wrap(this.heading - tank.heading)) > GOTO_TURN_SLOW) v = Math.min(v, CORNER_SLOW);
    // Slow down in time to stop on the spot: faster legs slow from further out.
    const slowFrom = leg.kmh > 15 ? 50 : 12;
    if (this.leg === last) v *= clamp(distance / slowFrom, 0.3, 1);
    // Running on downhill faster than it wants: it brakes.
    if (tank.speed > v + OVERSPEED) return BRAKE;
    // Stuck: wanting to go but hardly moved for a while: it backs up and comes on again.
    if (Number.isNaN(this.checkHeading)) this.restartCheck(tank);
    this.checkFor += dt;
    if (this.checkFor >= STUCK_AFTER) {
      if (
        Math.hypot(tank.x - this.checkX, tank.z - this.checkZ) < STUCK_MOVE &&
        Math.abs(wrap(tank.heading - this.checkHeading)) < STUCK_TURN
      ) {
        const how = this.stuckCount % 3;
        this.stuckCount++;
        this.backing = STUCK_BACK;
        this.clearHeading = how === 0 ? Number.NaN : wrap(tank.heading + (how === 1 ? -STUCK_PIVOT : STUCK_PIVOT));
      }
      this.restartCheck(tank);
    }
    return v / MAX_SPEED;
  }

  /** The point `ahead` m on along its legs from where it is level with its leg (levelAt), into alongX/alongZ: the spot at most. */
  private along(ahead: number): void {
    const legs = this.gotoLegs;
    const last = legs.length - 1;
    let k = this.leg;
    let px = k === 0 ? this.gotoFromX : legs[k - 1].x;
    let pz = k === 0 ? this.gotoFromZ : legs[k - 1].z;
    let span = Math.hypot(legs[k].x - px, legs[k].z - pz);
    let left = ahead + this.levelAt;
    while (left > span && k < last) {
      left -= span;
      px = legs[k].x;
      pz = legs[k].z;
      k++;
      span = Math.hypot(legs[k].x - px, legs[k].z - pz);
    }
    const f = span > 1e-6 ? Math.min(1, left / span) : 1;
    this.alongX = px + (legs[k].x - px) * f;
    this.alongZ = pz + (legs[k].z - pz) * f;
  }

  private restartCheck(tank: TankView): void {
    this.checkFor = 0;
    this.checkX = tank.x;
    this.checkZ = tank.z;
    this.checkHeading = tank.heading;
  }

  /** The leg after leg `i`: in a race, at the penalty loop's fork, round the loop while one is owed. */
  private nextLeg(i: number): number {
    const legs = this.legs;
    if (this.mode === 'race' && legs[i].fork) {
      const inLoop = legs[i].lap === -1;
      if (this.orders.owed > 0 && RACE_LOOP_FIRST >= 0) {
        if (!inLoop) this.resume = i + 1;
        else this.loopsTaken++;
        return RACE_LOOP_FIRST;
      }
      if (inLoop) {
        this.loopsTaken++;
        if (this.resume >= 0) return this.resume;
      }
    }
    return (i + 1) % legs.length;
  }

  /** One line for the menu and the tests. */
  describe(): string {
    if (this.steady) return 'holding steady: the gun is ready';
    if (this.cooling) return 'halted to let the engine cool';
    if (this.mode === 'route') {
      const leg = ROUTE[this.leg];
      const where = `${Math.round(-leg.z)} m up the road`;
      return this.halting > 0 ? `driving the route, halted (${Math.ceil(this.halting)} s)` : `driving the route to ${where}`;
    }
    if (this.mode === 'race') {
      const leg = this.legs[this.leg];
      if (!this.orders.go) return 'racing: waiting for Go';
      if (leg.wait === 'finish' && this.halting > 0) return 'racing: finished';
      if (leg.wait === 'line' && this.halting > 0) return `racing: halted in ${leg.label} for the gunner`;
      if (leg.lap === -1) return `racing: round the penalty loop (${this.orders.owed} owed)`;
      return `racing: lap ${Math.min(this.orders.laps + 1, BOX_X.length + 1)}`;
    }
    if (this.mode === 'goto') return this.there ? `halted at ${this.gotoLabel}` : `driving to ${this.gotoLabel}`;
    if (this.mode === 'course') {
      const leg = this.legs[this.leg];
      if (this.halting > 0) return `driving the course, halted in ${leg.label ?? 'a box'} (${Math.ceil(this.halting)} s)`;
      return leg.label ? `driving the course to ${leg.label}` : 'driving the course';
    }
    return this.motion === 'halt' ? 'halted' : this.motion === 'advance' ? 'advancing' : 'reversing';
  }
}

// ---------------------------------------------------------------- Starting the engine

/**
 * What the bot driver's left hand does next to start the engine (F1.17),
 * in whichever Engine start setting its page has: press (and let go of) a
 * switch on the instrument box, hold the starter until it fires, or set
 * the hand throttle; null once there is nothing to do and it can drive.
 */
export type StartTask =
  | { kind: 'press'; id: EngineControlId; hold: boolean }
  | { kind: 'throttle'; to: number }
  | { kind: 'choke'; to: 0 | 0.5 | 1 }
  /** Too hot to fire (F3.7): wait for it to cool, hands on the tillers. */
  | { kind: 'cool' }
  /** Knocked out by a hit (F3.4): it won't start until repaired, so leave the starter alone, hands on the tillers. */
  | { kind: 'out' }
  | null;

/** The hand throttle a little open to start on, and at a third (1400 rpm) to warm up. */
export const START_THROTTLE = 0.15;
export const WARM_UP_THROTTLE = 1 / 3;
/** Once it runs, the choke goes half in after CHOKE_HOLD and this much more, s; then right in once the engine is past CHOKE_COOLANT. */
const CHOKE_SPARE = 1.5;

/**
 * The next step of the start-up, from the engine as drawn (`running`,
 * `starterHot`, `coolant`, `knocked` out by a hit), the bot's own switches and hand throttle, and
 * how long since the engine caught (s). The Full procedure follows the
 * Fort Knox order: battery, ignition, choke out if cold, hand throttle a
 * little open, starter; then the choke eased in (half, then in as the
 * engine warms) and a fast idle until warm.
 */
export function startTask(
  engine: { running: boolean; starterHot: boolean; coolant: number; knocked?: boolean },
  c: { battery: boolean; ignition: boolean; choke: number; throttle: number; start: EngineStart },
  sinceCaught: number,
): StartTask {
  const full = c.start === 'full';
  if (engine.running) {
    if (!full) return null;
    const choke = chokeLevel(c.choke);
    if (choke === 1 && sinceCaught > CHOKE_HOLD + CHOKE_SPARE) return { kind: 'choke', to: 0.5 };
    if (choke === 0.5 && engine.coolant >= CHOKE_COOLANT) return { kind: 'choke', to: 0 };
    if (choke < 1 && engine.coolant < WARM_COOLANT && c.throttle < WARM_UP_THROTTLE - 0.05)
      return { kind: 'throttle', to: WARM_UP_THROTTLE };
    return null;
  }
  // Knocked out (F3.4): no start-up at all, so no starter cranking a dead engine (John, 19 December 2026).
  if (engine.knocked) return { kind: 'out' };
  if (full) {
    if (!c.battery) return { kind: 'press', id: 'battery', hold: false };
    if (!c.ignition) return { kind: 'press', id: 'ignition', hold: false };
    const choke = chokeLevel(c.choke);
    if (engine.coolant < CHOKE_COOLANT && choke < 1) return { kind: 'choke', to: 1 };
    if (engine.coolant >= CHOKE_COOLANT && choke > 0) return { kind: 'choke', to: 0 };
    if (c.throttle < START_THROTTLE - 0.1 || c.throttle > START_THROTTLE + 0.25) return { kind: 'throttle', to: START_THROTTLE };
  }
  // Overheated (F3.7): it won't fire until it cools, so don't wear the starter out on it.
  if (engine.coolant > RESTART_COOLANT) return { kind: 'cool' };
  // A hot starter must rest: wait with the hand off it.
  if (engine.starterHot) return null;
  return { kind: 'press', id: 'starter', hold: true };
}

// ---------------------------------------------------------------- Gunning

/** How the bot lays the gun: how close is laid, and how long it must stay there before firing. */
export const LAY = {
  /** The turret within this of the aim, rad. */
  yawDone: 0.05 * DEG,
  /** The gun within this, rad. */
  elevationDone: 0.03 * DEG,
  /** And barely turning, rad/s. */
  still: 0.05 * DEG,
  /** How quickly the traverse closes the last of the error, 1/s. */
  gain: 1.5,
} as const;

/** The tank must be slower than this for the bot to fire, m/s: it fires from a halt. */
export const FIRE_SPEED = 0.3;

/**
 * The power traverse's demand (-1 right to 1 left) that brings the turret
 * onto `error` (rad, positive: the aim is to the left) turning at `rate`
 * (rad/s) without overshooting: no faster than it can stop in the error at
 * `accel`, nor than `gain` times the error, out of `fullRate` at full twist.
 */
export function traverseDemand(error: number, rate: number, fullRate: number, accel: number): number {
  // No power traverse (the engine off): the grip does nothing, and dividing by a rate of 0 would give NaN.
  if (!(fullRate > 0)) return 0;
  if (Math.abs(error) < LAY.yawDone && Math.abs(rate) < LAY.still) return 0;
  const stopping = Math.sqrt(2 * accel * Math.abs(error)) * 0.8;
  const wanted = Math.sign(error) * Math.min(fullRate, stopping, Math.abs(error) * LAY.gain);
  return clamp(wanted / fullRate, -1, 1);
}

/** The twist that reads as `demand` on a grip (the inverse of TwistGrip.demand outside its deadband), rad. */
export function twistForDemand(spec: TwistSpec, demand: number): number {
  const d = clamp(demand, -1, 1);
  if (d === 0) return 0;
  return Math.sign(d) * (spec.deadband + Math.abs(d) * (spec.max - spec.deadband));
}

/**
 * The range target the bot lays on: the nearest within `reach` m of the
 * tank (world x and z) that it hasn't
 * hit yet (`done`), or -1. Once it has hit them all it starts again.
 */
export function chooseTarget(
  x: number,
  z: number,
  faces: readonly { x: number; z: number }[],
  done: readonly boolean[],
  reach: number,
): number {
  let best = -1;
  let bestDistance = reach;
  // As aimAt does: the faces stand in the middle tile, so the tank is put there too.
  const tx = wrapTile(x);
  const tz = wrapTile(z);
  for (let i = 0; i < faces.length; i++) {
    if (done[i]) continue;
    const d = Math.hypot(faces[i].x - tx, faces[i].z - tz);
    if (d < bestDistance) {
      best = i;
      bestDistance = d;
    }
  }
  return best;
}

// ---------------------------------------------------------------- Hands on the controls

/** Where a hand holds a lever at `angle`: the middle of its handle, lever space. */
export function leverGrip(spec: LeverSpec, angle: number, out: Vec3): Vec3 {
  const r = spec.length - spec.gripLength / 2;
  out[0] = 0;
  out[1] = r * Math.cos(angle);
  out[2] = -r * Math.sin(angle);
  return out;
}

/** A point on a wheel's rim (or its crank's knob, halfway out) at `angle` round the axle, wheel space. */
export function wheelGrip(spec: WheelSpec, angle: number, out: Vec3): Vec3 {
  out[0] = -spec.radius * Math.sin(angle);
  out[1] = spec.radius * Math.cos(angle);
  out[2] = spec.grip === 'crank' ? spec.knobLength / 2 : 0;
  return out;
}

/** A hand's across direction rolled `roll` about a twist grip's handle, twist space (rollOf of it is `roll`). */
export function twistAcross(roll: number, out: Vec3): Vec3 {
  out[0] = Math.cos(roll);
  out[1] = 0;
  out[2] = -Math.sin(roll);
  return out;
}

// ---------------------------------------------------------------- Loading

/** One point on a scripted hand's path: when (s from its start), where (turret space) and whether it squeezes. */
export interface PathKey {
  t: number;
  p: Vec3;
  squeeze: boolean;
}

/** The most keys a loading plan has. */
export const PATH_KEYS = 12;

export function createPath(): PathKey[] {
  const keys: PathKey[] = [];
  for (let i = 0; i < PATH_KEYS; i++) keys.push({ t: 0, p: [0, 0, 0], squeeze: false });
  return keys;
}

/** The loading as the bot reads it before planning its next move. */
export interface BreechView {
  lever: number;
  breechShell: number;
  depth: number;
  rammed: boolean;
  loaded: boolean;
}

/** Where a gripping hand holds a rack shell, from its centre, turret space: near the base (the shells lie nose forwards, -Z). */
const SHELL_GRIP = 0.2;
/** How far past closed the hand pulls the breech lever, so it latches, rad. */
const LEVER_PULL = 1.8;

/**
 * The bot's right hand's next move at the breech, as a path in turret
 * space into `keys`, with the gun at `elevation`: take the rack shell
 * centred at `shell`, swing its nose to the breech mouth, ram it, and pull
 * the lever closed (as spike S4's players did); or, with the breech part
 * done, only the rest of it (push a shell home, close the lever, or open a
 * lever closed on nothing). Ends at `rest`. Returns how many keys it used,
 * 0 when there is nothing to do (loaded, or no shell in the rack).
 */
export function loadPlan(b: BreechView, shell: Readonly<Vec3> | null, elevation: number, rest: Readonly<Vec3>, keys: PathKey[]): number {
  let n = 0;
  const key = (t: number, x: number, y: number, z: number, squeeze: boolean) => {
    const k = keys[n++];
    k.t = t;
    k.p[0] = x;
    k.p[1] = y;
    k.p[2] = z;
    k.squeeze = squeeze;
  };
  const at = (t: number, p: Readonly<Vec3>, squeeze: boolean) => key(t, p[0], p[1], p[2], squeeze);
  const handle = (angle: number, out: Vec3) => gunToTurret(leverHandle(angle, out), elevation, 0, out);
  const a: Vec3 = [0, 0, 0];
  const c: Vec3 = [0, 0, 0];
  if (b.loaded) return 0;
  let t = 0;
  if (b.breechShell < 0 && b.lever > 0.05) {
    // Closed on nothing: open it first.
    at(t, handle(b.lever, a), false);
    at((t += 0.5), a, true);
    at((t += 1.2), handle(0, a), true);
    at((t += 0.4), a, false);
  } else if (b.breechShell >= 0 && !b.rammed && b.lever < LEVER_BLOCKED) {
    // Part-way in: an open hand pushes its base home along the bore.
    gunToTurret([BREECH_MOUTH[0], BREECH_MOUTH[1], BREECH_MOUTH[2] + SHELL_LENGTH - b.depth + 0.04], elevation, 0, a);
    gunToTurret([BREECH_MOUTH[0], BREECH_MOUTH[1], BREECH_MOUTH[2] - 0.06], elevation, 0, c);
    at(t, a, false);
    at((t += 1.2), c, false);
  } else if (b.rammed) {
    at(t, handle(b.lever, a), false);
    at((t += 0.5), a, true);
    at((t += 1.5), handle(LEVER_PULL, a), true);
    at((t += 0.5), a, false);
  } else if (shell !== null) {
    // Held near its base with the hand level: the nose is SHELL_LENGTH / 2 + SHELL_GRIP ahead of the grip.
    const toNose = SHELL_LENGTH / 2 + SHELL_GRIP;
    const grip: Vec3 = [shell[0], shell[1], shell[2] + SHELL_GRIP];
    gunToTurret(BREECH_MOUTH, elevation, 0, c);
    const noseAt = (t: number, dx: number, dy: number, dz: number) => key(t, c[0] + dx, c[1] + dy, c[2] + dz + toNose, true);
    at(t, grip, false);
    at((t += 0.5), grip, true);
    at((t += 0.5), grip, true);
    // Swing the nose to just outside the mouth, onto the bore, then ram it home.
    noseAt((t += 1), 0.25, 0.05, 0.05);
    noseAt((t += 0.8), 0, 0, 0.03);
    noseAt((t += 1.2), 0, 0, -SHELL_LENGTH - 0.03);
    at((t += 0.5), keys[n - 1].p, false);
    // Then the lever, as for a rammed shell.
    at((t += 0.7), handle(0, a), false);
    at((t += 0.5), a, true);
    at((t += 1.5), handle(LEVER_PULL, a), true);
    at((t += 0.5), a, false);
  } else {
    return 0;
  }
  at((t += 0.7), rest, false);
  return n;
}

/**
 * Where a path puts the hand `t` s after its start (moving straight from
 * key to key), into `out`; returns whether it squeezes then: each key's
 * squeeze holds from its time until the next key's.
 */
export function pathAt(keys: readonly PathKey[], count: number, t: number, out: Vec3): boolean {
  if (count === 0) return false;
  let i = 0;
  while (i < count - 1 && keys[i + 1].t <= t) i++;
  const k0 = keys[i];
  const k1 = keys[Math.min(i + 1, count - 1)];
  const span = k1.t - k0.t;
  const f = span > 0 ? clamp((t - k0.t) / span, 0, 1) : 1;
  for (let j = 0; j < 3; j++) out[j] = k0.p[j] + (k1.p[j] - k0.p[j]) * f;
  return k0.squeeze;
}

/** How long a path takes, s. */
export function pathLength(keys: readonly PathKey[], count: number): number {
  return count > 0 ? keys[count - 1].t : 0;
}
