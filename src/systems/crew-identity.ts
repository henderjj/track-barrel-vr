import { AI_PARTNER, crewKey, crewName, crewWho, isPlayerId, newPlayerId, PRACTICE_PARTNER } from '../sim/crew-name.js';
import { settings } from '../settings.js';
import { seating } from './seating.js';

/**
 * Who this crew is (docs/crew-names.md): this player's id, kept in the
 * browser, and their crewmate's, told on connecting (NetSystem's `look`
 * event). Kept in a module of its own so the stats, the race boards and
 * HQ can read it without importing NetSystem.
 */

/** Where this player's id is kept in the browser. */
export const PLAYER_ID_KEY = 'track-barrel.player-id';

/** This player's id from the browser, or a new one kept for next time. */
function loadPlayerId(): string {
  // The practice crewmate's page is the practice crewmate, whichever PC it runs on.
  if (settings.bot) return PRACTICE_PARTNER;
  try {
    const saved = localStorage.getItem(PLAYER_ID_KEY);
    if (isPlayerId(saved)) return saved;
    const made = newPlayerId(Math.random);
    localStorage.setItem(PLAYER_ID_KEY, made);
    return made;
  } catch {
    // Private browsing: a crew for this visit only.
    return newPlayerId(Math.random);
  }
}

export interface CrewNow {
  /** The crew's key (crewKey): the same on both pages. */
  key: string;
  /** "Cobra King". */
  name: string;
  /** Who is in it: "you alone", "you and your crewmate", ... */
  who: string;
  /** The partner: the crewmate's id, AI_PARTNER, PRACTICE_PARTNER, or '' alone. */
  mate: string;
}

export const crewIdentity = {
  /** This player's id (PRACTICE_PARTNER on the practice crewmate's page). */
  me: loadPlayerId(),
  /** The crewmate's id as their page told it, while connected ('' otherwise). */
  peer: '',
};

const shown: CrewNow = { key: '', name: '', who: '', mate: '\u0000' };

/**
 * The crew now: this player and their crewmate while connected, the AI
 * crewmate while it sits in the other seat (or is picked, at HQ), or this
 * player alone. Kept
 * between calls, so it costs nothing while the crew stays the same.
 */
export function currentCrew(): Readonly<CrewNow> {
  // At HQ the AI crewmate waits outside the tank (seating.ai is off), but it is still the crew picked.
  const ai = seating.ai || (seating.atHq && settings.aicrew && !settings.bot);
  const mate = crewIdentity.peer !== '' ? crewIdentity.peer : ai ? AI_PARTNER : '';
  if (mate !== shown.mate) {
    shown.mate = mate;
    shown.key = crewKey(crewIdentity.me, mate);
    shown.name = crewName(shown.key);
    shown.who = crewWho(mate);
  }
  return shown;
}

/**
 * The crewmate's page told its id (the `look` event); `name` is the
 * crewmate's name, which stands in for a page from before crew names.
 */
export function setPeerId(id: unknown, name: string): void {
  crewIdentity.peer = isPlayerId(id) || id === PRACTICE_PARTNER ? (id as string) : `old:${name}`;
}

/** The crewmate left (or never came): this player's crew is them alone, or with the AI. */
export function clearPeerId(): void {
  crewIdentity.peer = '';
}
