/**
 * Obstacles in a lookup grid (F5.12, docs/map-framework.md): a list's
 * obstacles bucketed into BUCKET m squares of the active map, built once
 * per list, so a lookup near a point or along a line only checks the few
 * squares it passes rather than every rock, wall and house on the map. The
 * drive (src/sim/tank-drive.ts), the enemies' and the crew's sight lines
 * (src/sim/enemy-guns.ts) and the crewmate's paths (src/sim/nav-path.ts)
 * go through it; a map with woods or a village has hundreds of obstacles
 * (docs/maps-plan.md, "Map sizes").
 *
 * Each obstacle goes in every square its circle reaches into, so a lookup
 * gathers every obstacle that could touch it, and maybe a few more: the
 * caller still measures each one, and gets exactly the answer it got
 * walking the whole list. On a map that repeats the squares wrap with the
 * tile; on a finite map the outermost squares also hold anything beyond
 * the edge.
 *
 * Engine-free. The lists it fills are shared and refilled by the next
 * lookup of the same kind: use one before the next. The game's own
 * lookups use the counted forms (nearCount into NEAR, alongCount into
 * ALONG), which fill a list that never shrinks: emptying one with
 * `length = 0` gave its storage back, so every lookup made a new one
 * (docs/perf-tools.md).
 */

import type { Obstacle } from './maps/map-def.js';
import { activeMap } from './maps/active-map.js';
import { TILE, wrapTile } from './terrain.js';

/** The squares' side, m. */
export const BUCKET = 20;

interface ObstacleIndex {
  /** The map it was built for: its side and whether it repeats. */
  size: number;
  repeats: boolean;
  /** Squares each way. */
  count: number;
  /** Each square's obstacles, as indices into the list. */
  buckets: number[][];
  /** The lookup each obstacle was last gathered for, so one in several squares is gathered once. */
  seen: Int32Array;
  /** The lookup each square was last walked for, so a line walks a square once. */
  walked: Int32Array;
  stamp: number;
}
const indexes = new WeakMap<readonly Obstacle[], ObstacleIndex>();

function bucketOf(index: ObstacleIndex, v: number): number {
  const b = Math.floor(((index.repeats ? wrapTile(v) : v) + index.size / 2) / BUCKET);
  return Math.min(index.count - 1, index.repeats ? b : Math.max(0, b));
}

/** Square `b` + `step` along one axis: wrapped round on a map that repeats, held to the edge on a finite one. */
function stepBucket(index: ObstacleIndex, b: number, step: number): number {
  const n = index.count;
  return index.repeats ? (b + step + n * 4) % n : Math.min(n - 1, Math.max(0, b + step));
}

function indexOf(list: readonly Obstacle[]): ObstacleIndex {
  const map = activeMap();
  let index = indexes.get(list);
  if (index && index.size === TILE && index.repeats === map.repeats) return index;
  const count = Math.max(1, Math.round(TILE / BUCKET));
  const buckets: number[][] = Array.from({ length: count * count }, () => []);
  index = {
    size: TILE,
    repeats: map.repeats,
    count,
    buckets,
    seen: new Int32Array(list.length),
    walked: new Int32Array(count * count),
    stamp: 0,
  };
  const built = index;
  list.forEach((o, i) => {
    // Every square its circle reaches into (each once, on a finite map where the edge holds several steps).
    const span = Math.ceil(o.r / BUCKET);
    const bx = bucketOf(built, o.x);
    const bz = bucketOf(built, o.z);
    for (let a = -span; a <= span; a++) {
      for (let b = -span; b <= span; b++) {
        const bucket = buckets[stepBucket(built, bx, a) * count + stepBucket(built, bz, b)];
        if (bucket[bucket.length - 1] !== i) bucket.push(i);
      }
    }
  });
  indexes.set(list, index);
  return index;
}

/** Gather the obstacles in the squares within `span` squares of (bx, bz) into `out` from `n` on; returns the new count. */
function gather(
  list: readonly Obstacle[],
  index: ObstacleIndex,
  stamp: number,
  bx: number,
  bz: number,
  span: number,
  out: Obstacle[],
  n: number,
  once: boolean,
): number {
  for (let a = -span; a <= span; a++) {
    for (let b = -span; b <= span; b++) {
      const square = stepBucket(index, bx, a) * index.count + stepBucket(index, bz, b);
      if (once) {
        if (index.walked[square] === stamp) continue;
        index.walked[square] = stamp;
      }
      const bucket = index.buckets[square];
      for (let k = 0; k < bucket.length; k++) {
        const i = bucket[k];
        if (index.seen[i] === stamp) continue;
        index.seen[i] = stamp;
        out[n++] = list[i];
      }
    }
  }
  return n;
}

/** nearCount's list: its first `count` entries are the last lookup's; the rest are left over from earlier ones. */
export const NEAR: Obstacle[] = [];

/** The obstacles of `list` that could be within `radius` m of (x, z), into NEAR; returns how many (no allocation once warm). */
export function nearCount(list: readonly Obstacle[], x: number, z: number, radius: number): number {
  const index = indexOf(list);
  const stamp = ++index.stamp;
  return gather(list, index, stamp, bucketOf(index, x), bucketOf(index, z), Math.ceil(radius / BUCKET), NEAR, 0, false);
}

/** nearCount's obstacles as a new list (for tests and tools: it allocates). */
export function obstaclesNear(list: readonly Obstacle[], x: number, z: number, radius: number): readonly Obstacle[] {
  return NEAR.slice(0, nearCount(list, x, z, radius));
}

/** alongCount's list, as NEAR is nearCount's. */
export const ALONG: Obstacle[] = [];

/**
 * The obstacles of `list` that could touch the line from (ax, az) to (bx,
 * bz), into ALONG (returns how many): those in the squares round points every half a
 * square along it, so every point of the line is within half a square of
 * one of them.
 */
export function alongCount(list: readonly Obstacle[], ax: number, az: number, bx: number, bz: number): number {
  const index = indexOf(list);
  const stamp = ++index.stamp;
  const dx = bx - ax;
  const dz = bz - az;
  const steps = Math.max(1, Math.ceil(Math.sqrt(dx * dx + dz * dz) / (BUCKET / 2)));
  const span = Math.ceil(BUCKET / 2 / BUCKET);
  let n = 0;
  for (let k = 0; k <= steps; k++) {
    const t = k / steps;
    n = gather(list, index, stamp, bucketOf(index, ax + dx * t), bucketOf(index, az + dz * t), span, ALONG, n, true);
  }
  return n;
}

/** alongCount's obstacles as a new list (for tests and tools: it allocates). */
export function obstaclesAlong(list: readonly Obstacle[], ax: number, az: number, bx: number, bz: number): readonly Obstacle[] {
  return ALONG.slice(0, alongCount(list, ax, az, bx, bz));
}
