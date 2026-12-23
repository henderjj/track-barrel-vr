/**
 * The biathlon race's score board (docs/biathlon-results.md): what the end
 * screen says about a race just finished (its time and medal, each lap's
 * time, the shooting, the penalties and how far it was from the next
 * medal), and the boards of best races kept on each headset: each crew's
 * own best races, and the crews that played there ranked by their best
 * (docs/crew-names.md).
 *
 * Engine-free, and every word plain ASCII (HQ's fonts draw nothing else).
 */

import {
  boardsDown,
  BOARD_COUNT,
  BOARDS_PER_LINE,
  MEDAL_TIMES,
  type Medal,
  medalFor,
  penaltySeconds,
  RACE,
  raceMisses,
} from './biathlon.js';
import { FALL_SECONDS, FAULT_SECONDS } from './course.js';
import type { RunSnapshot } from './range-run.js';

/** How many races a crew's board keeps, and how many crews the crews' board shows. */
export const BEST_RACES = 5;
/** Where a page kept its one board before crew names (localStorage): read once, into EARLIER_CREW. */
export const BEST_RACES_KEY = 'track-barrel.biathlon-best';
/** Where a page keeps every crew's best races (localStorage). */
export const CREW_RACES_KEY = 'track-barrel.crew-races';
/** How many crews a headset keeps races for; past it, the crew that raced longest ago goes. */
export const MAX_CREWS = 30;
/** The crew the races kept from before crew names go under: who drove them with whom wasn't kept. */
export const EARLIER_CREW = 'earlier';
export const EARLIER_NAME = 'Earlier races';

/** One race on a player's board. */
export interface RaceEntry {
  /** The race's time with its penalty seconds, s. */
  time: number;
  medal: Medal;
  /** Boards brought down, of BOARD_COUNT. */
  boards: number;
  /** The day it was run, YYYY-MM-DD on the player's own clock. */
  date: string;
}

/** A race on a headset's boards: whose crew ran it. */
export interface CrewRace extends RaceEntry {
  /** The crew's key (crewKey in crew-name.ts). */
  crew: string;
  /** The crew's name as it was shown ("Cobra King"). */
  name: string;
}

/** One line of the crews' board: a crew and its best race. */
export interface CrewStanding {
  crew: string;
  name: string;
  best: RaceEntry;
}

/** What the end screen shows about a race. */
export interface RaceCard {
  /** "Gold medal!", "Silver medal", "Bronze medal", "Finished", or "Finished (assisted)". */
  title: string;
  /** The race's time, penalties in. */
  time: string;
  medal: Medal;
  /** Each lap's own time: "Lap 1   5:41.2". */
  laps: string[];
  /** The driving time and the penalties added to it. */
  sum: string;
  /** The boards each line brought down, and the misses. */
  shooting: string;
  /** What the penalties were for, or that there were none. */
  penalties: string;
  /** The medal times, and how far this race was from the next one up. */
  medals: string;
}

const MEDAL_TITLES: Record<Medal, string> = { gold: 'Gold medal!', silver: 'Silver medal', bronze: 'Bronze medal', '': 'Finished' };
const MEDAL_WORDS: Record<Medal, string> = { gold: 'Gold', silver: 'Silver', bronze: 'Bronze', '': 'No medal' };

function plural(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? '' : 's'}`;
}

/** Whole seconds as "1:00". */
function minutes(seconds: number): string {
  const t = Math.max(0, Math.round(seconds));
  const m = Math.floor(t / 60);
  const r = t - m * 60;
  return `${m}:${r < 10 ? '0' : ''}${r}`;
}

/** Each lap's own time from when the laps were counted, or -1 for a lap not counted. */
export function lapTimes(s: Readonly<RunSnapshot>): number[] {
  const out: number[] = [];
  let from = 0;
  for (let i = 0; i < RACE.laps; i++) {
    const at = s.lapAt[i] ?? -1;
    if (at < 0) {
      out.push(-1);
      continue;
    }
    out.push(Math.max(0, at - from));
    from = at;
  }
  return out;
}

/** The end screen's account of the race shown (`fmt` writes a time, as 17:42.3). */
export function raceCard(s: Readonly<RunSnapshot>, fmt: (t: number) => string): RaceCard {
  const medal = medalFor(s.time);
  const penalty = penaltySeconds(s);
  const laps = lapTimes(s).map((t, i) => `Lap ${i + 1}   ${t >= 0 ? fmt(t) : '-:--.-'}`);
  const sum =
    penalty > 0 ? `Driving ${fmt(Math.max(0, s.time - penalty))}, penalties +${minutes(penalty)}` : `Driving ${fmt(s.time)}, no penalties`;
  const lines: string[] = [];
  for (let k = 0; k < RACE.lines; k++) lines.push(`line ${k + 1} ${boardsDown(s, k)}/${BOARDS_PER_LINE}`);
  const misses = raceMisses(s);
  const shooting = `Shooting: ${lines.join(', ')}${misses > 0 ? ` (${misses} ${misses === 1 ? 'miss' : 'misses'})` : ', no misses'}`;
  const parts: string[] = [];
  if (s.loops > 0) parts.push(`${plural(s.loops, 'penalty loop')} driven`);
  if (s.skipped > 0) parts.push(`${s.skipped} not driven +${minutes(s.skipped * RACE.penaltySeconds)}`);
  if (s.faults > 0) parts.push(`${plural(s.faults, 'slalom fault')} +${minutes(s.faults * FAULT_SECONDS)}`);
  if (s.falls > 0) parts.push(`${plural(s.falls, 'bridge fall')} +${minutes(s.falls * FALL_SECONDS)}`);
  const penalties = parts.length > 0 ? `Penalties: ${parts.join(', ')}` : 'Penalties: none, a clean race';
  return {
    title: s.assisted ? 'Finished (assisted)' : MEDAL_TITLES[medal],
    time: fmt(s.time),
    medal,
    laps,
    sum,
    shooting,
    penalties,
    medals: medalsLine(s.time, fmt),
  };
}

/** The medal times, and how far `time` was from the next medal up ('' at gold). */
export function medalsLine(time: number, fmt: (t: number) => string): string {
  const times = `Gold ${minutes(MEDAL_TIMES.gold)}, silver ${minutes(MEDAL_TIMES.silver)}, bronze ${minutes(MEDAL_TIMES.bronze)}`;
  const medal = medalFor(time);
  const next: Exclude<Medal, ''> | null = medal === 'gold' ? null : medal === 'silver' ? 'gold' : medal === 'bronze' ? 'silver' : 'bronze';
  if (next === null || !(time >= 0)) return `${times}.`;
  return `${times}. ${fmt(time - MEDAL_TIMES[next])} off ${next}.`;
}

/** The race shown as an entry for the board, run on `date` (YYYY-MM-DD). */
export function raceEntry(s: Readonly<RunSnapshot>, date: string): RaceEntry {
  return { time: s.time, medal: medalFor(s.time), boards: boardsDown(s), date };
}

/** A day as YYYY-MM-DD on the player's own clock. */
export function dayOf(d: Date): string {
  const two = (n: number) => `${n < 10 ? '0' : ''}${n}`;
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
}

/**
 * `entry` added to `board` (quickest first, BEST_RACES at most). Returns
 * the new board and the entry's place on it (0 for the best), or -1 if it
 * was too slow to stay on.
 */
export function addToBoard(board: readonly RaceEntry[], entry: RaceEntry): { board: RaceEntry[]; place: number } {
  const out = [...board];
  let place = out.findIndex((e) => entry.time < e.time);
  if (place < 0) place = out.length;
  out.splice(place, 0, entry);
  if (out.length > BEST_RACES) out.length = BEST_RACES;
  return { board: out, place: place < BEST_RACES ? place : -1 };
}

/** A board read back from storage: only well-formed entries, quickest first, BEST_RACES at most. */
export function parseBoard(raw: unknown): RaceEntry[] {
  if (!Array.isArray(raw)) return [];
  const out: RaceEntry[] = [];
  for (const e of raw as unknown[]) {
    if (e === null || typeof e !== 'object') continue;
    const r = e as Record<string, unknown>;
    const time = typeof r.time === 'number' && Number.isFinite(r.time) && r.time > 0 ? r.time : null;
    const boards = typeof r.boards === 'number' && Number.isFinite(r.boards) ? Math.max(0, Math.min(BOARD_COUNT, Math.round(r.boards))) : 0;
    const date = typeof r.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(r.date) ? r.date : '';
    if (time === null) continue;
    out.push({ time, medal: medalFor(time), boards, date });
  }
  out.sort((a, b) => a.time - b.time);
  if (out.length > BEST_RACES) out.length = BEST_RACES;
  return out;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** One line of the board: "1.  17:42.3   Silver   6/6 down   22 Dec". */
export function boardLine(e: Readonly<RaceEntry>, i: number, fmt: (t: number) => string): string {
  const [, m, d] = e.date.split('-').map(Number);
  const day = m && d ? `   ${d} ${MONTHS[m - 1] ?? ''}` : '';
  return `${i + 1}.  ${fmt(e.time)}   ${MEDAL_WORDS[e.medal]}   ${e.boards}/${BOARD_COUNT} down${day}`;
}

/** The note under the race's time about the crew's board: a new best, its place, or why it isn't on. */
export function placeNote(place: number, assisted: boolean, onBoard: number): string {
  if (assisted) return "Assisted: not on your crew's best races.";
  if (place === 0) return onBoard > 1 ? "Your crew's best race yet!" : "Your crew's first race on the board.";
  if (place > 0) return `Number ${place + 1} of your crew's best races.`;
  return `Not quick enough for your crew's best ${BEST_RACES}.`;
}

/** Plain ASCII, as HQ's fonts draw (a name kept on the device is shown as it is, less anything else). */
function ascii(text: string): string {
  return text.replace(/[^\x20-\x7e]/g, '').slice(0, 32);
}

/** Every crew's races read back from storage: well-formed ones only, each crew's quickest BEST_RACES. */
export function parseCrewRaces(raw: unknown): CrewRace[] {
  if (!Array.isArray(raw)) return [];
  const out: CrewRace[] = [];
  for (const e of raw as unknown[]) {
    if (e === null || typeof e !== 'object') continue;
    const r = e as Record<string, unknown>;
    const crew = typeof r.crew === 'string' && r.crew !== '' ? r.crew.slice(0, 64) : null;
    const name = typeof r.name === 'string' ? ascii(r.name) : '';
    const [entry] = parseBoard([r]);
    if (crew === null || entry === undefined) continue;
    out.push({ ...entry, crew, name: name || crew });
  }
  return trimRaces(out);
}

/** The races kept from before crew names (the old one board), under EARLIER_CREW. */
export function earlierRaces(board: readonly RaceEntry[]): CrewRace[] {
  return board.map((e) => ({ ...e, crew: EARLIER_CREW, name: EARLIER_NAME }));
}

/** Crew `crew`'s best races, quickest first, BEST_RACES at most. */
export function crewBest(races: readonly CrewRace[], crew: string): RaceEntry[] {
  const out: RaceEntry[] = [];
  for (const r of races) if (r.crew === crew) out.push({ time: r.time, medal: r.medal, boards: r.boards, date: r.date });
  out.sort((a, b) => a.time - b.time);
  if (out.length > BEST_RACES) out.length = BEST_RACES;
  return out;
}

/** Each crew's best race, quickest crew first (every crew; the board shows BEST_RACES). */
export function crewStandings(races: readonly CrewRace[]): CrewStanding[] {
  const best = new Map<string, CrewStanding>();
  for (const r of races) {
    const now = best.get(r.crew);
    if (now === undefined || r.time < now.best.time) {
      best.set(r.crew, { crew: r.crew, name: r.name, best: { time: r.time, medal: r.medal, boards: r.boards, date: r.date } });
    }
  }
  return [...best.values()].sort((a, b) => a.best.time - b.best.time);
}

/** Crew `crew`'s place on the crews' board (0 for the quickest), or -1 with no race. */
export function crewRank(races: readonly CrewRace[], crew: string): number {
  return crewStandings(races).findIndex((s) => s.crew === crew);
}

/**
 * `race` added to every crew's races. Returns them (each crew's quickest
 * BEST_RACES, MAX_CREWS crews at most) and the race's place on its own
 * crew's board (0 for the best), or -1 if it was too slow to stay on.
 */
export function addCrewRace(races: readonly CrewRace[], race: CrewRace): { races: CrewRace[]; place: number } {
  const { board, place } = addToBoard(crewBest(races, race.crew), race);
  const out = races.filter((r) => r.crew !== race.crew);
  for (const e of board) out.push({ ...e, crew: race.crew, name: race.name });
  return { races: trimRaces(out, race.crew), place };
}

/** Each crew's quickest BEST_RACES, and MAX_CREWS crews at most: those that raced longest ago go (never `keep`). */
function trimRaces(races: readonly CrewRace[], keep = ''): CrewRace[] {
  const crews = new Map<string, { last: string; races: CrewRace[] }>();
  for (const r of races) {
    const c = crews.get(r.crew) ?? { last: '', races: [] };
    c.races.push(r);
    if (r.date > c.last) c.last = r.date;
    crews.set(r.crew, c);
  }
  const order = [...crews.entries()].sort((a, b) => (a[0] === keep ? -1 : b[0] === keep ? 1 : b[1].last.localeCompare(a[1].last)));
  const out: CrewRace[] = [];
  for (const [, c] of order.slice(0, MAX_CREWS)) {
    c.races.sort((a, b) => a.time - b.time);
    out.push(...c.races.slice(0, BEST_RACES));
  }
  return out;
}

/** One line of the crews' board: "1.  Cobra King   17:42.3   Silver". */
export function standingLine(s: Readonly<CrewStanding>, i: number, fmt: (t: number) => string): string {
  return `${i + 1}.  ${s.name}   ${fmt(s.best.time)}   ${MEDAL_WORDS[s.best.medal]}`;
}

/** 1st, 2nd, 3rd, 4th ... */
function ordinal(n: number): string {
  const tens = n % 100;
  const end = tens >= 11 && tens <= 13 ? 'th' : n % 10 === 1 ? 'st' : n % 10 === 2 ? 'nd' : n % 10 === 3 ? 'rd' : 'th';
  return `${n}${end}`;
}

/** The line under the crews' board: where crew `name` stands (`rank` from crewRank) of `crews`. */
export function rankNote(name: string, rank: number, crews: number): string {
  if (rank < 0) return `${name}: no race on this headset yet.`;
  if (crews === 1) return `${name} is the only crew on this headset so far.`;
  if (rank === 0) return `${name} is the quickest of ${crews} crews here.`;
  return `${name} is ${ordinal(rank + 1)} of ${crews} crews here.`;
}
