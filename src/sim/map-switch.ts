/**
 * Switching maps (F5.13, docs/map-switching.md): the fade, the build behind
 * it and the wait for the crewmate as a small state machine, and the three
 * reliable events both pages agree on a map with. MapSystem
 * (src/systems/map-system.ts) drives it; everything here is engine-free so
 * the tests can step it.
 *
 * A switch goes: `out` (the view fades to black over FADE_SECONDS), `build`
 * (the new map active, its ground built a few pieces a frame), `wait` (the
 * host's ground is built: it waits for the guest's `map-ready`, at most
 * GUEST_WAIT_SECONDS), `in` (the view fades back), then `shown`.
 */

import type { MapDef } from './maps/map-def.js';
import { mapById } from './maps/map-list.js';

/** How long the view takes to fade out, and back in, s. */
export const FADE_SECONDS = 0.3;
/** How long the host waits behind the black for the guest's ground, s: past this it fades in without them. */
export const GUEST_WAIT_SECONDS = 10;
/** How long each frame may spend building the ground, ms: well inside a 90 Hz frame's 11 ms. */
export const BUILD_BUDGET_MS = 4;

/**
 * How long a frame of `delta` s may spend building, ms: BUILD_BUDGET_MS
 * in a headset; on a page already drawing under ten frames a second (the
 * browser tests' software rendering, never a headset), half its frame, so
 * a switch there takes a few frames rather than hundreds.
 */
export function buildBudget(delta: number): number {
  return delta > 0.1 ? Math.min(500, delta * 500) : BUILD_BUDGET_MS;
}

export type SwitchPhase = 'shown' | 'out' | 'build' | 'wait' | 'in';

/**
 * The fade and the phases of one page's switch. `begin` starts one (or
 * points one already under way at a new map); MapSystem calls `built` when
 * the ground is done, and `step` each frame moves the fade and the wait.
 */
export class MapSwitch {
  phase: SwitchPhase = 'shown';
  /** How black the view is, 0 clear to 1 black. */
  fade = 0;
  /** The map being switched to, while a switch is under way. */
  target: MapDef | null = null;
  /** How long the host has waited for the guest, s. */
  waited = 0;
  /** Seconds since the switch began, for the stats and the tests. */
  took = 0;
  /** How long the last switch took from its start to the view clear again, s (NaN before one). */
  lastTook = Number.NaN;

  /** Whether a switch is under way (the view is not clear). */
  get busy(): boolean {
    return this.phase !== 'shown';
  }

  /**
   * Start switching to `map`. Already black (building or waiting), the
   * build starts again for the new map; fading in, it fades out again from
   * where it is. `black` starts at once behind a black view (a page opened on
   * another map than its first frame's ground).
   */
  begin(map: MapDef, black = false): void {
    this.target = map;
    this.waited = 0;
    if (this.phase === 'shown') this.took = 0;
    if (black) this.fade = 1;
    this.phase = this.fade >= 1 ? 'build' : 'out';
  }

  /**
   * One frame: the fade moves, and the wait counts. Returns true on the
   * frame the view has gone black and the build should start.
   */
  step(dt: number): boolean {
    if (this.phase === 'shown') return false;
    this.took += dt;
    if (this.phase === 'out') {
      this.fade = Math.min(1, this.fade + dt / FADE_SECONDS);
      if (this.fade < 1) return false;
      this.phase = 'build';
      return true;
    }
    if (this.phase === 'wait') this.waited += dt;
    if (this.phase === 'in') {
      this.fade = Math.max(0, this.fade - dt / FADE_SECONDS);
      if (this.fade <= 0) {
        this.phase = 'shown';
        this.target = null;
        this.lastTook = this.took;
      }
    }
    return false;
  }

  /** The ground is built: wait for the crewmate (the host), or fade in. */
  built(): void {
    if (this.phase === 'build') this.phase = 'wait';
  }

  /** Whether the wait is over: the guest is ready (or there is none), or the host has waited long enough. */
  waitOver(guestReady: boolean): boolean {
    return this.phase === 'wait' && (guestReady || this.waited >= GUEST_WAIT_SECONDS);
  }

  /** Fade back in. */
  show(): void {
    if (this.phase === 'wait') this.phase = 'in';
  }
}

/**
 * The host's word on the map, sent on every switch and when a guest joins:
 * the map's id, the switch's generation (one more each switch) and the
 * map's version, so two builds with different maps refuse to play together.
 */
export interface MapEvent {
  t: 'map';
  id: string;
  gen: number;
  v: string;
}

export function mapEvent(map: MapDef, gen: number): MapEvent {
  return { t: 'map', id: map.id, gen, v: mapVersion(map) };
}

/** A `map` event read: the map (null if this build has no map of that id), its generation and whether its version is this build's. */
export function readMapEvent(e: Record<string, unknown>): { map: MapDef | null; id: string; gen: number; same: boolean } | null {
  if (typeof e.id !== 'string' || typeof e.v !== 'string' || !isGeneration(e.gen)) return null;
  const map = mapById(e.id);
  return { map, id: e.id, gen: e.gen, same: map != null && mapVersion(map) === e.v };
}

/** The guest has built generation `gen` and is ready to play on it. */
export function mapReadyEvent(gen: number): { t: 'map-ready'; gen: number } {
  return { t: 'map-ready', gen };
}

export function readMapReady(e: Record<string, unknown>): number | null {
  return isGeneration(e.gen) ? e.gen : null;
}

/** The guest's menu chose something on another map: it asks the host to go there. */
export function mapAskEvent(map: MapDef): { t: 'map-ask'; id: string } {
  return { t: 'map-ask', id: map.id };
}

export function readMapAsk(e: Record<string, unknown>): MapDef | null {
  return typeof e.id === 'string' ? mapById(e.id) : null;
}

function isGeneration(v: unknown): v is number {
  return typeof v === 'number' && Number.isInteger(v) && v >= 0;
}

/**
 * The events that are about what happens on a map: each mode's word and
 * asks, the shots and the tank's placing. Every event goes out stamped with
 * its page's generation (`g`); one of these from an older generation than
 * the page's own is dropped, so a late `escort` or `enemy-shot` from the old
 * map can't land on the new one. The crew's own events (seats, looks,
 * presence, comfort, the driver's head-out seat (`convoy`), the hatches, the map's) are never dropped.
 */
export const MAP_EVENTS: ReadonlySet<string> = new Set([
  'ambush',
  'ambush-ask',
  'combat',
  'combat-ask',
  'course',
  'ctf',
  'ctf-ask',
  'damage',
  'damage-ask',
  'drive-place',
  'drive-reset',
  'enemy',
  'enemy-ask',
  'enemy-shot',
  'escort',
  'escort-ask',
  'hedge-gaps',
  'hill',
  'hill-ask',
  'mark-seen',
  'marks',
  'nav',
  'nav-ask',
  'nav-cancel',
  'nav-goto',
  'nav-heading',
  'range-ready',
  'report',
  'report-ask',
  'run',
  'run-ask',
  'shot',
  'shot-hit',
  'skirmish-ask',
  'troop-map',
  'troop-order',
  'troop-reply',
  'unit-shot',
  'units',
]);

/** Whether event `e` is from an older map than generation `gen`, and should be dropped. */
export function staleEvent(e: Record<string, unknown>, gen: number): boolean {
  return typeof e.t === 'string' && MAP_EVENTS.has(e.t) && typeof e.g === 'number' && e.g < gen;
}

/** This page's switch generation, stamped on every event it sends (NetSystem) and set from the host's `map` events. */
export const mapGeneration = { value: 0 };

/** cyrb53: a 53-bit string hash, as hex. */
function hash(text: string): string {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 2654435761);
    h2 = Math.imul(h2 ^ c, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16);
}

/** A map's data as text: numbers to the micrometre, keys sorted, functions as their source. */
function text(v: unknown): string {
  if (typeof v === 'number') return Number.isFinite(v) ? String(Math.round(v * 1e6)) : String(v);
  if (typeof v === 'string') return JSON.stringify(v);
  if (typeof v === 'boolean' || v === null || v === undefined) return String(v);
  if (typeof v === 'function') return String(v.length);
  if (Array.isArray(v)) return `[${v.map(text).join(',')}]`;
  if (typeof v === 'object') {
    const o = v as Record<string, unknown>;
    return `{${Object.keys(o)
      .sort()
      .map((k) => `${k}:${text(o[k])}`)
      .join(',')}}`;
  }
  return String(v);
}

const versions = new Map<MapDef, string>();

/** A map's version: a hash of everything its MapDef holds, so two builds whose maps differ are told apart. */
export function mapVersion(map: MapDef): string {
  let v = versions.get(map);
  if (v == null) {
    v = hash(text(map));
    versions.set(map, v);
  }
  return v;
}
