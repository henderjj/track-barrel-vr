/**
 * Gaps tanks push through plain field hedges (docs/hedge-gaps.md). On a
 * map whose scenery has `plainHedges` (the training area's downland and
 * the biathlon's low hedges), every hedge piece is `soft`: the crew's tank
 * pushes through it slowly (src/sim/tank-drive.ts, the numbers in
 * src/sim/going.ts), and a piece the hull's middle goes through is
 * broken. The host decides that (HedgeGapSystem, src/systems/hedge-gap-system.ts)
 * and tells the guest; on both pages the piece then leaves OBSTACLES, so it
 * no longer stops a tank or hides one, and is drawn flattened. The gaps
 * last until the map changes. Normandy bocage (every other map) stays solid.
 *
 * Engine-free, so the tests run it and it could move to a server.
 */

import { activeMap, onMapChange } from './maps/active-map.js';
import type { Obstacle } from './maps/map-def.js';
import { NEAR, nearCount } from './obstacle-grid.js';
import { FOOTPRINT, OUTLINE } from './tank-drive.js';
import { leaveOut, obstacleDistance, OBSTACLES, SCENERY } from './terrain.js';

/**
 * A plain hedge's piece breaks once the hull's middle comes this near it,
 * m: the hull (2.6 m wide, 5.9 m long) is then well into it, pushing
 * through, not brushing its face or nosing in and backing out.
 */
export const GAP_REACH = 1;

/** The gaps on the active map: its scenery's pieces broken (indices in SCENERY.obstacles), and a count that goes up with every change. */
export const hedgeGaps: { map: string; pieces: Set<number>; version: number } = {
  map: activeMap().id,
  pieces: new Set(),
  version: 0,
};

/** The host's gaps on a map this page isn't on yet (a guest whose switch is still to come): taken when it gets there. */
let waiting: { map: string; pieces: readonly number[] } | null = null;

const normal: [number, number] = [0, 0];
const indexes = new WeakMap<readonly Obstacle[], Map<Obstacle, number>>();

/** Obstacle `o`'s index in the active map's SCENERY.obstacles, or -1. */
function sceneryIndex(o: Obstacle): number {
  let index = indexes.get(SCENERY.obstacles);
  if (!index) {
    index = new Map(SCENERY.obstacles.map((p, i) => [p, i]));
    indexes.set(SCENERY.obstacles, index);
  }
  return index.get(o) ?? -1;
}

/** Whether the active map's hedges are plain ones a tank pushes through. */
export function plainHedges(): boolean {
  return activeMap().scenery?.plainHedges === true;
}

/** How many plain hedge pieces the active map has, broken or not. */
export function softPieces(): number {
  let n = 0;
  for (const o of SCENERY.obstacles) if (o.soft) n++;
  return n;
}

/**
 * The plain hedge pieces still standing within GAP_REACH of the hull's
 * middle at (x, z), as indices in SCENERY.obstacles, into `out`; how many.
 * No allocation once the active map's index is made.
 */
export function gapsAt(x: number, z: number, out: number[]): number {
  let n = 0;
  const count = nearCount(OBSTACLES, x, z, GAP_REACH);
  for (let i = 0; i < count; i++) {
    const o = NEAR[i];
    if (!o.soft || obstacleDistance(o, x, z, normal) >= GAP_REACH) continue;
    const k = sceneryIndex(o);
    if (k >= 0) out[n++] = k;
  }
  return n;
}

/**
 * A standing plain hedge piece starts to fall over, away from the tank,
 * once a point of the hull's outline comes this near it, m: as the nose
 * meets its leaves (John: "the hedge appears to pass through the tank. Can
 * it fall down in front of us?", 2026-12-22). Only the drawing: the piece
 * still drags at the tank, and breaks for good once the hull's middle is
 * through (GAP_REACH).
 */
export const PRESS_REACH = 0.3;
/** Furthest an outline point is from the hull's middle, m. */
const OUTLINE_REACH = Math.max(...OUTLINE.map(([x, z]) => Math.hypot(x, z)));

/**
 * The standing plain hedge pieces the hull at (x, z), turned `heading`,
 * is pressing against or into: any point of its outline within
 * PRESS_REACH of one. Indices in SCENERY.obstacles, into `out`; how many.
 * Each page works it out from the tank it draws, so nothing is sent.
 */
export function pressedAt(x: number, z: number, heading: number, out: number[]): number {
  let n = 0;
  const count = nearCount(OBSTACLES, x, z, OUTLINE_REACH + PRESS_REACH);
  const c = Math.cos(heading);
  const sn = Math.sin(heading);
  for (let i = 0; i < count; i++) {
    const o = NEAR[i];
    if (!o.soft || obstacleDistance(o, x, z, normal) >= OUTLINE_REACH + PRESS_REACH) continue;
    for (const [px, pz] of OUTLINE) {
      if (obstacleDistance(o, x + px * c + pz * sn, z - px * sn + pz * c, normal) >= PRESS_REACH) continue;
      const k = sceneryIndex(o);
      if (k >= 0) out[n++] = k;
      break;
    }
  }
  return n;
}

/** Which way piece `k` falls when pushed from (x, z): across it, away from there, as [x, z] into `out`. */
export function fallAway(k: number, x: number, z: number, out: [number, number]): [number, number] {
  const o = SCENERY.obstacles[k];
  // A piece's across is its local z (practiceSpot).
  const ax = Math.sin(o.yaw);
  const az = Math.cos(o.yaw);
  const away = ax * (o.x - x) + az * (o.z - z) >= 0 ? 1 : -1;
  out[0] = ax * away;
  out[1] = az * away;
  return out;
}

/** Where a tank square to piece `k`, coming from (x, z), has its nose just pressing into it (PRESS_REACH): its middle and heading. */
export function pressSpot(k: number, x: number, z: number): { x: number; z: number; heading: number } {
  const o = SCENERY.obstacles[k];
  const away = fallAway(k, x, z, [0, 0]);
  const off = o.hz + Math.abs(FOOTPRINT.front) + PRESS_REACH / 2;
  // Forward is -Z turned by the heading: along `away`.
  return { x: o.x - away[0] * off, z: o.z - away[1] * off, heading: Math.atan2(-away[0], -away[1]) };
}

/** Break the first `count` pieces of `pieces` (the host): whether any wasn't broken already. */
export function openGaps(pieces: readonly number[], count = pieces.length): boolean {
  let changed = false;
  for (let i = 0; i < count; i++) {
    const k = pieces[i];
    if (hedgeGaps.pieces.has(k) || SCENERY.obstacles[k]?.soft !== true) continue;
    hedgeGaps.pieces.add(k);
    changed = true;
  }
  if (changed) {
    leaveOut(hedgeGaps.pieces);
    hedgeGaps.version++;
  }
  return changed;
}

/** The host's gaps on map `map` (a guest): this page's become the same, now if it is on that map, or once it gets there. */
export function takeGaps(map: string, pieces: readonly number[]): void {
  if (map !== activeMap().id) {
    waiting = { map, pieces: [...pieces] };
    return;
  }
  waiting = null;
  const next = new Set(pieces.filter((k) => SCENERY.obstacles[k]?.soft === true));
  if (next.size === hedgeGaps.pieces.size && [...next].every((k) => hedgeGaps.pieces.has(k))) return;
  hedgeGaps.pieces = next;
  leaveOut(next);
  hedgeGaps.version++;
}

/** The `hedge-gaps` event the host sends: its map and every piece broken on it. */
export interface HedgeGapsEvent {
  t: 'hedge-gaps';
  map: string;
  pieces: number[];
}

/** The event for the gaps now. */
export function gapsEvent(): HedgeGapsEvent {
  return { t: 'hedge-gaps', map: hedgeGaps.map, pieces: [...hedgeGaps.pieces].sort((a, b) => a - b) };
}

/** A `hedge-gaps` event's map and pieces, or null if it isn't one. */
export function readGapsEvent(e: Record<string, unknown>): { map: string; pieces: number[] } | null {
  if (typeof e.map !== 'string' || !Array.isArray(e.pieces)) return null;
  const pieces = e.pieces.filter((k): k is number => Number.isInteger(k) && (k as number) >= 0);
  return pieces.length === e.pieces.length ? { map: e.map, pieces } : null;
}

/** How far short of a hedge the Practice shortcut parks the tank, m: room to get into 2nd gear before it. */
export const PRACTICE_OFF = 14;

/**
 * Where the Practice shortcut parks the tank: PRACTICE_OFF short of the
 * standing plain hedge piece nearest (x, z), on the near side, facing
 * square across it, with no tree in its way through and nothing where it
 * stands. Null on a map without plain hedges.
 */
export function practiceSpot(x: number, z: number): { x: number; z: number; heading: number; piece: number } | null {
  let best: { x: number; z: number; heading: number; piece: number } | null = null;
  let bestDistance = Infinity;
  SCENERY.obstacles.forEach((o, piece) => {
    if (!o.soft || hedgeGaps.pieces.has(piece)) return;
    const distance = Math.hypot(o.x - x, o.z - z);
    if (distance >= bestDistance) return;
    // Square across the piece, on the side nearer (x, z).
    let ax = Math.sin(o.yaw);
    let az = Math.cos(o.yaw);
    if (ax * (x - o.x) + az * (z - o.z) < 0) {
      ax = -ax;
      az = -az;
    }
    const sx = o.x + ax * PRACTICE_OFF;
    const sz = o.z + az * PRACTICE_OFF;
    // Nothing but this piece within 4 m of the way from there through it and as far beyond.
    for (let f = -1; f <= 1; f += 0.125) {
      const px = o.x + ax * PRACTICE_OFF * f;
      const pz = o.z + az * PRACTICE_OFF * f;
      const count = nearCount(OBSTACLES, px, pz, 4);
      for (let i = 0; i < count; i++) if (NEAR[i] !== o && obstacleDistance(NEAR[i], px, pz, normal) < 4) return;
    }
    bestDistance = distance;
    // Forward is -Z turned by the heading: towards the piece.
    best = { x: sx, z: sz, heading: Math.atan2(ax, az), piece };
  });
  return best;
}

/** A test's or the Practice button's start again: every piece standing. */
export function mendGaps(): void {
  waiting = null;
  if (hedgeGaps.pieces.size === 0) return;
  hedgeGaps.pieces = new Set();
  leaveOut(hedgeGaps.pieces);
  hedgeGaps.version++;
}

// A new map's hedges all stand (its obstacles were placed afresh, src/sim/terrain.ts, which listens first), less any gaps the host
// told of while this page was still on the old one.
onMapChange((map) => {
  hedgeGaps.map = map.id;
  hedgeGaps.pieces = new Set();
  hedgeGaps.version++;
  const w = waiting;
  waiting = null;
  if (w?.map === map.id) openGaps(w.pieces);
});
