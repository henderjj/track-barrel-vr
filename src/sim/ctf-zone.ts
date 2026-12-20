/**
 * Where to halt for a flag, and how long is left (docs/ctf-zone.md): John
 * (12 December 2026) wanted the zone a tank waits in to take a flag shown,
 * and a countdown he can see. Nothing floats in front of the eyes:
 *
 * - **In the world**: each farm's ring is a continuous whitewashed kerb with
 *   eight small marker flags, and while a tank halts in it the kerb fills
 *   with the taker's colour round from where it sits, and the flag comes
 *   down its mast, both at the take's pace, so a full ring and a lowered
 *   flag mean it is taken. A dropped flag stands in a ring of small flags
 *   CTF.reach out, its pennant sliding down its stake as it is picked up or
 *   sent home.
 * - **In the tank**: the orders board shows the match (score and time left,
 *   each flag, how far it is) and, first, what the crew's own tank is doing
 *   at a flag: "In their ring: halt to take it", then "Taking their flag:
 *   3 s, stay halted", counting down.
 *
 * Engine-free: the sizes the model draws, how far a flag is down, how much
 * of the ring is filled, and the board's lines, shared by
 * src/scene-assets/ctf-flag.scene-asset.ts, src/systems/ctf-system.ts,
 * src/systems/crew-board-system.ts and the tests. The countdown is the
 * host's `progress` of each flag (already in the `ctf` event); the guest
 * runs it on between messages (`runOnProgress`).
 */

import { CTF, crewBackIn, type CtfShared, ctfDebrief } from './ctf.js';
import { fightName, teamOf } from './tank-ai.js';

/** The ring's marks round a farm's mast, m. */
export const RING_MARK = {
  /** A continuous kerb of whitewashed stones on the ring, its middle CTF.ring out: this wide, this high, in this many straight pieces. */
  kerb: { width: 0.45, height: 0.12, pieces: 48 },
  /** The taker's colour painted over the kerb: a cap this much wider than the kerb each side (the 8 mm rule), from this far down its sides to this far over its top. */
  fill: { over: 0.012, down: 0.06, up: 0.02 },
  /** Small marker flags just outside the kerb so the ring reads from a seat over the grass (John, 12 December 2026, in place of posts): this many, their white poles this tall and this thick (radius), each flag this long and deep in the team's colour. */
  flags: { count: 8, height: 1.6, pole: 0.022, length: 0.6, depth: 0.4, out: 0.35 },
} as const;

/** A dropped flag's ring: small marker flags CTF.reach out, this many, their poles this tall and thick (radius), each flag this long and deep in the dropped flag's colour, m. */
export const DROP_MARK = { count: 12, height: 1.0, pole: 0.018, length: 0.4, depth: 0.27 } as const;

/** The flag on the mast comes down from its top to this high above the mast's foot as it is taken, m (the mast's flag hoist is 1.2 m deep). */
export const FLAG_LOW = 1.0;

/** How fast a flag shown going back up its mast moves, m/s (a take given up). Down, it follows the take. */
export const FLAG_RAISE_SPEED = 3;

/** How much of a take, return or pick-up is done, 0 to 1, as the flag is taken, else 0. */
function doing(s: Readonly<CtfShared>, t: number): number {
  const f = s.flags[t];
  if (s.phase !== 'on' || f.at === 'carried' || f.by < 0) return 0;
  return Math.max(0, Math.min(1, f.progress));
}

/** How far down from its top the flag on team `t`'s mast is shown, m, of `travel` (its top to FLAG_LOW). */
export function flagDown(s: Readonly<CtfShared>, t: number, travel: number): number {
  if (s.flags[t].at !== 'home') return 0;
  return doing(s, t) * travel;
}

/** How many of the kerb's pieces show the taker's colour. */
export function ringFilled(s: Readonly<CtfShared>, t: number): number {
  if (s.flags[t].at !== 'home') return 0;
  return Math.floor(doing(s, t) * RING_MARK.kerb.pieces + 1e-9);
}

/** How far down its stake a dropped flag is shown, 0 to 1. */
export function droppedDown(s: Readonly<CtfShared>, t: number): number {
  if (s.flags[t].at !== 'dropped') return 0;
  return doing(s, t);
}

/** The seconds a take, return or pick-up has left, whole seconds rounded up (5, 4, 3, 2, 1). */
export function secondsLeft(s: Readonly<CtfShared>, t: number): number {
  const f = s.flags[t];
  const whole = f.at === 'home' ? CTF.takeFor : CTF.pickFor;
  return Math.max(1, Math.ceil((1 - Math.max(0, Math.min(1, f.progress))) * whole - 1e-6));
}

/**
 * The guest's page: between the host's messages, run each flag's take on at
 * its pace, short of done (the host says when it is done). The host's
 * messages come only when who is at a flag changes (and every few seconds),
 * so without this the guest's countdown would stand still.
 */
export function runOnProgress(s: CtfShared, dt: number): void {
  if (s.phase !== 'on') return;
  for (const f of s.flags) {
    if (f.at === 'carried' || f.by < 0) continue;
    f.progress = Math.min(0.999, f.progress + dt / (f.at === 'home' ? CTF.takeFor : CTF.pickFor));
  }
}

/** The crew's tank as the board needs it: where it is and how fast it goes (m/s). */
export interface CrewAt {
  x: number;
  z: number;
  speed: number;
}

/** What the crew's own tank is doing at a flag, for the board's first line. */
export type CrewCue =
  | { kind: 'none' }
  | { kind: 'halt'; what: 'take' | 'return' | 'pick' }
  | { kind: 'doing'; what: 'take' | 'return' | 'pick'; seconds: number }
  | { kind: 'hold' }
  | { kind: 'busy'; what: 'take' | 'return' | 'pick'; by: string };

/**
 * What the crew's tank (fight id 0, team 0) is doing at a flag, as the host
 * judges it (src/sim/ctf.ts rules): halting in their ring or by a dropped
 * flag, at it, or carrying their flag into our ring while ours is away.
 */
export function crewCue(s: Readonly<CtfShared>, homes: readonly (readonly [number, number])[], tank: Readonly<CrewAt>): CrewCue {
  // Knocked out, nothing; only disabled (docs/ctf.md "Disabled"), still halted where it stands, so it can still take or hold.
  if (s.phase !== 'on' || (s.crewDown >= 0 && s.crewOut)) return { kind: 'none' };
  const theirs = s.flags[1];
  if (theirs.at === 'carried' && theirs.carrier === 0) return theirs.waiting ? { kind: 'hold' } : { kind: 'none' };
  for (const t of [1, 0]) {
    const f = s.flags[t];
    if (f.at === 'carried') continue;
    const home = f.at === 'home';
    // Our flag at home is ours to defend, not to take.
    if (home && t === 0) continue;
    const reach = home ? CTF.ring : CTF.reach;
    if (Math.hypot(tank.x - f.x, tank.z - f.z) >= reach) continue;
    const what = home ? 'take' : t === 0 ? 'return' : 'pick';
    if (f.by === 0) return { kind: 'doing', what, seconds: secondsLeft(s, t) };
    // Someone else halted there first (an ally): they are at it.
    if (f.by > 0 && teamOf(f.by) === 0) return { kind: 'busy', what, by: fightName(f.by) };
    return { kind: 'halt', what };
  }
  return { kind: 'none' };
}

const HALT_WORDS = {
  take: 'In their ring: halt to take their flag',
  return: 'By our flag: halt to send it home',
  pick: 'By their flag: halt to pick it up',
} as const;
const DOING_WORDS = { take: 'Taking their flag', return: 'Sending our flag home', pick: 'Picking up their flag' } as const;
const BUSY_WORDS = { take: 'taking their flag', return: 'sending our flag home', pick: 'picking up their flag' } as const;

/** The cue in the board's words, or '' for none. */
export function cueLine(c: Readonly<CrewCue>): string {
  switch (c.kind) {
    case 'halt':
      return HALT_WORDS[c.what];
    case 'doing':
      return `${DOING_WORDS[c.what]}: ${c.seconds} s, stay halted`;
    case 'hold':
      return "In our ring: hold here till our flag's back";
    case 'busy':
      return `${c.by} is ${BUSY_WORDS[c.what]}`;
    default:
      return '';
  }
}

/** A flag's line on the board: where it is and, while it isn't with us, how far, to 10 m. */
function flagLine(s: Readonly<CtfShared>, t: number, tank: Readonly<CrewAt>): string {
  const f = s.flags[t];
  const word = t === 0 ? 'Our flag' : 'Their flag';
  const far = `${Math.round(Math.hypot(f.x - tank.x, f.z - tank.z) / 10) * 10} m`;
  if (f.at === 'carried') {
    if (f.carrier === 0) return `${word}: aboard`;
    return `${word}: ${fightName(f.carrier)} has it, ${far}`;
  }
  if (f.at === 'dropped') return `${word}: dropped ${far} off, home in ${Math.ceil(Math.max(0, f.left))} s`;
  if (f.by >= 0) return `${word}: being taken, ${far}`;
  return `${word}: home, ${far}`;
}

/**
 * The orders board while a match is on or just over (docs/ctf-zone.md,
 * "The board"): the score as the objective, then the crew's cue (or what
 * to do next), their flag and ours.
 */
export function ctfBoard(
  s: Readonly<CtfShared>,
  homes: readonly (readonly [number, number])[],
  tank: Readonly<CrewAt>,
): { objective: string; tasks: string[] } | null {
  if (s.phase === 'off') return null;
  if (s.phase !== 'on') {
    const [head, ...rest] = ctfDebrief(s).split('. ');
    return { objective: head, tasks: rest.slice(0, 3) };
  }
  const objective = `Capture the flag: us ${s.score[0]}, them ${s.score[1]}`;
  let first = cueLine(crewCue(s, homes, tank));
  if (first === '') {
    const ours = s.flags[1].at === 'carried' && s.flags[1].carrier === 0;
    if (s.crewDown >= 0) first = `${s.crewOut ? 'Knocked out' : 'Disabled, keep firing'}: a new tank in ${crewBackIn(s.crewDown)} s`;
    else if (ours) first = `Into our ring to score, ${Math.round(Math.hypot(homes[0][0] - tank.x, homes[0][1] - tank.z) / 10) * 10} m`;
    else first = `Halt ${CTF.takeFor} s in their ring to take it`;
  }
  return { objective, tasks: [first, flagLine(s, 1, tank), flagLine(s, 0, tank)] };
}

/** The board's clock while a match is on: the time left. */
export function ctfClock(s: Readonly<CtfShared>): number {
  return s.phase === 'on' ? Math.max(0, s.limit - s.time) : s.time;
}
