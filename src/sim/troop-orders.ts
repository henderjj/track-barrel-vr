/**
 * The commander's orders to the AI allies (F5.23, docs/troop-orders.md;
 * the plan is docs/ctf-plan.md, "The commander's orders"): who (the
 * driver, all the allies, or one by name) and what (go there, hold here,
 * follow me, attack their flag, defend ours, as you were), picked on a
 * strip of tabs under the held map case, then a touch on the map for the
 * two that need a spot. The host gives an AI ally its order as `order` (a
 * job before its brain's, src/sim/tank-ai.ts) or `told` (attack or defend:
 * a flag job the brain keeps it on, src/sim/team-ai.ts), and each answers
 * on the board. Engine-free.
 */

import type { MapPosition } from './maps/map-def.js';
import { noJob, type Job } from './team-ai.js';

/** What an order says. */
export type OrderWhat = 'go' | 'hold' | 'follow' | 'attack' | 'defend' | 'free';
export const ORDER_WHATS: readonly OrderWhat[] = ['go', 'hold', 'follow', 'attack', 'defend', 'free'];

/** Each one's tab. */
export const ORDER_LABELS: Readonly<Record<OrderWhat, string>> = {
  go: 'Go there',
  hold: 'Hold here',
  follow: 'Follow me',
  attack: 'Attack',
  defend: 'Defend',
  free: 'As you were',
};

/** The orders that wait for a touch on the map. */
export function needsSpot(what: OrderWhat): boolean {
  return what === 'go' || what === 'hold';
}

/** Who an order is for: the crew's own driver, all the allies, or one ally by its fight id (team 0's 1 to 4). */
export type OrderWho = 'driver' | 'all' | number;

/** The orders the driver takes: a spot to go to (Hold here goes there too) and As you were. */
export function driverTakes(what: OrderWhat): boolean {
  return what === 'go' || what === 'hold' || what === 'free';
}

/** An order to the allies as it goes to the host (`troop-order`): who (-1 all, else a fight id), what, and the spot (world x, z; 0 if none). */
export interface TroopOrder {
  who: number;
  what: OrderWhat;
  x: number;
  z: number;
}

/** The most allies a team has (MAX_SIDE less the crew's tank). */
const MAX_ALLY = 4;

/** Read a `troop-order` event, or null if it is malformed. */
export function parseTroopOrder(raw: unknown): TroopOrder | null {
  const e = raw as Record<string, unknown>;
  if (!e || typeof e !== 'object') return null;
  const who = e.who;
  const what = e.what;
  if (typeof who !== 'number' || !Number.isInteger(who) || who < -1 || who > MAX_ALLY || who === 0) return null;
  if (typeof what !== 'string' || !(ORDER_WHATS as readonly string[]).includes(what)) return null;
  const x = typeof e.x === 'number' && Number.isFinite(e.x) ? e.x : 0;
  const z = typeof e.z === 'number' && Number.isFinite(e.z) ? e.z : 0;
  if (Math.abs(x) > 5000 || Math.abs(z) > 5000) return null;
  return { who, what: what as OrderWhat, x, z };
}

/** The numbers. */
export const ORDERS = {
  /** Hold here takes the map's position nearest the spot within this, m (else the spot itself). */
  holdReach: 150,
  /** Follow me: each ally this far behind the crew's tank, m, the first two to its sides this far, and each next pair this much further back. */
  followBack: 40,
  followSide: 30,
  followRow: 30,
  /** A follower's place moves with the crew's tank once this far off, m (its trip planned again). */
  followMoved: 20,
} as const;

/** What an AI ally keeps of the commander's order, beside its `order` job. */
export type Told = 'attack' | 'defend' | null;

/** The part of a tank an order sets. */
export interface Orderable {
  id: number;
  team: 0 | 1;
  ai: boolean;
  present: boolean;
  alive: boolean;
  x: number;
  z: number;
  slot: number;
  order: Job | null;
  told: Told;
  /** The order as given, for the map and the board (null none). */
  orderWhat: OrderWhat | null;
  carrying?: boolean;
}

/** A follower's place behind and to the side of the crew's tank, by its slot, into `out`. */
export function followPlace(slot: number, crew: { x: number; z: number; heading: number }, out: [number, number]): [number, number] {
  const row = Math.floor(slot / 2);
  const right = (slot % 2 === 0 ? -1 : 1) * ORDERS.followSide;
  const back = ORDERS.followBack + row * ORDERS.followRow;
  const s = Math.sin(crew.heading);
  const c = Math.cos(crew.heading);
  // Right of heading h is (cos h, −sin h); behind it is (sin h, cos h).
  out[0] = crew.x + c * right + s * back;
  out[1] = crew.z - s * right + c * back;
  return out;
}

const place: [number, number] = [0, 0];
let orderKey = 1;

/** A fresh order job for tank `u` (a new key, so it plans its trip again). */
function orderJob(u: Orderable, kind: Job['kind'], x: number, z: number, heading: number): Job {
  const j = u.order ?? noJob();
  j.kind = kind;
  j.x = x;
  j.z = z;
  j.heading = heading;
  j.pos = -1;
  j.key = 900000 + orderKey++;
  return j;
}

/** The heading (0 north, + left) from (x, z) to (tx, tz). */
function headingTo(x: number, z: number, tx: number, tz: number): number {
  return Math.atan2(-(tx - x), -(tz - z));
}

/**
 * Give `order` to team 0's AI tanks it names, with the map's `positions`
 * and the crew's tank where it is now; returns the ids of those that
 * took it (none if it names nobody alive).
 */
export function giveOrder(
  tanks: readonly Orderable[],
  order: Readonly<TroopOrder>,
  positions: readonly MapPosition[],
  crew: { x: number; z: number; heading: number },
  home: readonly [number, number],
): number[] {
  const took: number[] = [];
  for (const u of tanks) {
    if (u.team !== 0 || !u.ai || !u.present || !u.alive) continue;
    if (order.who !== -1 && u.id !== order.who) continue;
    took.push(u.id);
    u.orderWhat = order.what;
    switch (order.what) {
      case 'free':
        u.order = null;
        u.told = null;
        u.orderWhat = null;
        continue;
      case 'attack':
      case 'defend':
        u.order = null;
        u.told = order.what;
        break;
      case 'follow':
        followPlace(u.slot, crew, place);
        u.order = orderJob(u, 'follow', place[0], place[1], crew.heading);
        u.told = null;
        break;
      case 'go':
        u.order = orderJob(u, 'hold', order.x, order.z, headingTo(u.x, u.z, order.x, order.z));
        u.told = null;
        break;
      case 'hold': {
        // The map's position nearest the spot, facing as it faces; else the spot, facing away from home.
        let best = -1;
        let bestD: number = ORDERS.holdReach;
        for (let p = 0; p < positions.length; p++) {
          const d = Math.hypot(positions[p].x - order.x, positions[p].z - order.z);
          if (d < bestD) {
            bestD = d;
            best = p;
          }
        }
        const p = best >= 0 ? positions[best] : null;
        u.order = p
          ? orderJob(u, 'hold', p.x, p.z, p.heading)
          : orderJob(u, 'hold', order.x, order.z, headingTo(home[0], home[1], order.x, order.z));
        if (p) u.order.pos = best;
        u.told = null;
        break;
      }
    }
  }
  return took;
}

/**
 * Keep the allies' orders each step: a follower's place moves with the
 * crew's tank, and an ally that takes their flag drops its order to bring
 * it home (its brain gives it the carry).
 */
export function keepOrders(tanks: readonly Orderable[], crew: { x: number; z: number; heading: number }): void {
  for (const u of tanks) {
    const o = u.order;
    if (!o || !u.ai) continue;
    if (!u.present || !u.alive || u.carrying) {
      u.order = null;
      if (u.orderWhat !== 'attack' && u.orderWhat !== 'defend') u.orderWhat = null;
      continue;
    }
    if (o.kind !== 'follow') continue;
    followPlace(u.slot, crew, place);
    o.heading = crew.heading;
    if (Math.hypot(place[0] - o.x, place[1] - o.z) > ORDERS.followMoved) {
      o.x = place[0];
      o.z = place[1];
      o.key = 900000 + orderKey++;
    }
  }
}

/** What an ally answers on the board for `what`, at map reference `ref` (a spot's, '' none). */
export function orderReply(name: string, what: OrderWhat, ref: string): string {
  switch (what) {
    case 'go':
      return `${name}: wilco, moving to ${ref}`;
    case 'hold':
      return `${name}: wilco, holding at ${ref}`;
    case 'follow':
      return `${name}: wilco, following you`;
    case 'attack':
      return `${name}: wilco, going for their flag`;
    case 'defend':
      return `${name}: wilco, defending our flag`;
    case 'free':
      return `${name}: as you were`;
  }
}

/** One short word for an ally's order on the map, beside its letter. */
export const ORDER_MARK: Readonly<Record<OrderWhat, string>> = {
  go: 'go',
  hold: 'hold',
  follow: 'follow',
  attack: 'attack',
  defend: 'defend',
  free: '',
};

// ---------------------------------------------------------------- The tab strip

/**
 * The strip of tabs under the held map case (MapCaseSystem): its size, m,
 * and two rows, who above what, each cut into equal tabs across.
 */
export const STRIP = {
  width: 0.32,
  height: 0.07,
  /** Below the case's bottom edge by this, m, and its leather edge round the tabs, m. */
  gap: 0.008,
  border: 0.008,
  /** Its painted canvas, px. */
  px: [1024, 224] as const,
} as const;

/** The tab under a point on the strip (from its middle, m: u right, v up): its row (0 who, 1 what) and column, or null. */
export function stripTab(u: number, v: number, whoCount: number): { row: 0 | 1; col: number } | null {
  const hw = STRIP.width / 2;
  const hh = STRIP.height / 2;
  if (Math.abs(u) > hw || Math.abs(v) > hh) return null;
  const row: 0 | 1 = v >= 0 ? 0 : 1;
  const count = row === 0 ? whoCount : ORDER_WHATS.length;
  const col = Math.min(count - 1, Math.floor(((u + hw) / STRIP.width) * count));
  return { row, col };
}

/** The tabs' selection: who (the driver first, then All, then each ally by fight id) and what. */
export interface OrderTabs {
  who: OrderWho;
  what: OrderWhat;
}

/** The who row's choices: the driver, All, then each live ally by fight id, named. */
export function whoChoices(allies: readonly { id: number; name: string }[]): { who: OrderWho; label: string }[] {
  const out: { who: OrderWho; label: string }[] = [
    { who: 'driver', label: 'Driver' },
    { who: 'all', label: 'All' },
  ];
  for (const a of allies) out.push({ who: a.id, label: a.name });
  return out;
}

/**
 * A tap on a tab: the new selection, and the order to give now, if any
 * (an order that needs no spot goes at once; one that needs a spot waits
 * for the map). Picking "Driver" and a what it doesn't take falls back to
 * Go there.
 */
export function tapTab(tabs: OrderTabs, row: 0 | 1, pick: OrderWho | OrderWhat): { tabs: OrderTabs; now: OrderWhat | null } {
  if (row === 0) {
    const who = pick as OrderWho;
    const what = who === 'driver' && !driverTakes(tabs.what) ? 'go' : tabs.what;
    return { tabs: { who, what: needsSpot(what) ? what : 'go' }, now: null };
  }
  const what = pick as OrderWhat;
  if (tabs.who === 'driver' && !driverTakes(what)) return { tabs, now: null };
  if (needsSpot(what)) return { tabs: { who: tabs.who, what }, now: null };
  return { tabs, now: what };
}

// ---------------------------------------------------------------- The map's report

/**
 * What the commander's map shows of an AI fight (F5.23): where each ally
 * last reported itself and its order's spot, and the enemy tanks the side
 * knows of (its allies' sightings as well as the crew's), as the host
 * last reported them (`troop-map`, every REPORT_EVERY s and on each order).
 * Never the crew's own tank (docs/map-case.md).
 */
export interface TroopReport {
  on: boolean;
  allies: { id: number; name: string; x: number; z: number; what: OrderWhat | ''; ox: number; oz: number }[];
  enemies: { x: number; z: number }[];
}

/** The allies report this often, s. */
export const REPORT_EVERY = 20;

export function noReport(): TroopReport {
  return { on: false, allies: [], enemies: [] };
}

/** A tank as the report reads it. */
export interface ReportTank extends Orderable {
  name: string;
  known?: boolean;
  gun?: boolean;
  orderWhat: OrderWhat | null;
}

/** The report from the fight's tanks now (team 0 the crew's side), rounded to 10 m as a map reference would be. */
export function buildReport(tanks: readonly ReportTank[]): TroopReport {
  const r = noReport();
  r.on = true;
  const round = (v: number) => Math.round(v / 10) * 10;
  for (const u of tanks) {
    if (!u.present || !u.alive || u.gun) continue;
    if (u.team === 0 && u.ai) {
      const what = u.orderWhat ?? '';
      const spot = (what === 'go' || what === 'hold') && u.order;
      r.allies.push({
        id: u.id,
        name: u.name,
        x: round(u.x),
        z: round(u.z),
        what,
        ox: spot ? round(u.order!.x) : 0,
        oz: spot ? round(u.order!.z) : 0,
      });
    } else if (u.team === 1 && u.known) r.enemies.push({ x: round(u.x), z: round(u.z) });
  }
  return r;
}

/** Read a `troop-map` event's report, or null if it is malformed. */
export function parseReport(raw: unknown): TroopReport | null {
  const e = raw as Record<string, unknown>;
  if (!e || typeof e.on !== 'boolean' || !Array.isArray(e.allies) || !Array.isArray(e.enemies)) return null;
  const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
  const r = noReport();
  r.on = e.on;
  for (const a of (e.allies as unknown[]).slice(0, 8)) {
    const o = a as Record<string, unknown>;
    if (!o || typeof o.id !== 'number') continue;
    const what = typeof o.what === 'string' && (ORDER_WHATS as readonly string[]).includes(o.what) ? (o.what as OrderWhat) : '';
    r.allies.push({
      id: o.id,
      name: typeof o.name === 'string' ? o.name.slice(0, 16) : '',
      x: num(o.x),
      z: num(o.z),
      what,
      ox: num(o.ox),
      oz: num(o.oz),
    });
  }
  for (const a of (e.enemies as unknown[]).slice(0, 16)) {
    const o = a as Record<string, unknown>;
    if (o) r.enemies.push({ x: num(o.x), z: num(o.z) });
  }
  return r;
}
