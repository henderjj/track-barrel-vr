/**
 * The biathlon race's score board (docs/biathlon-results.md): what the end
 * screen says about a race just finished (its time and medal, each lap's
 * time, the shooting, the penalties and how far it was from the next
 * medal), and each player's own board of best races, kept on their device.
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

/** How many races a player's board keeps. */
export const BEST_RACES = 5;
/** Where a page keeps its board (localStorage). */
export const BEST_RACES_KEY = 'track-barrel.biathlon-best';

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

/** The note under the race's time about the board: a new best, its place, or why it isn't on. */
export function placeNote(place: number, assisted: boolean, onBoard: number): string {
  if (assisted) return 'Assisted: not on your best races.';
  if (place === 0) return onBoard > 1 ? 'Your best race yet!' : 'Your first race on the board.';
  if (place > 0) return `Number ${place + 1} of your best races.`;
  return `Not quick enough for your best ${BEST_RACES}.`;
}
