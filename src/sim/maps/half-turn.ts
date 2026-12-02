/**
 * Half a turn about a map's middle (F5.21, docs/two-farms-map.md): the
 * point (x, z) taken to (-x, -z). A map made fair to two teams, one
 * starting at each end, lays out one half and turns it half round for the
 * other, so each team sees the same ground ahead of it. These turn the
 * pieces a map is made of.
 *
 * Engine-free; imports only the map's types.
 */

import type { Bends, MapPosition, MapWood, Obstacle, Relief } from './map-def.js';

/** A point turned half round the middle. */
export function turnPoint(p: readonly [number, number]): [number, number] {
  return [-p[0], -p[1]];
}

/** A line of points turned half round the middle, in the same order. */
export function turnLine(points: readonly (readonly [number, number])[]): [number, number][] {
  return points.map(turnPoint);
}

/** An obstacle turned half round: a box turned half round is the same box, so only its middle moves. */
export function turnObstacle(o: Obstacle): Obstacle {
  return { ...o, x: -o.x, z: -o.z };
}

/** A wood turned half round (its strips are its own obstacles: turn those too, rather than cutting the turned outline afresh, so they match exactly). */
export function turnWood(w: MapWood): MapWood {
  return { ...w, x: -w.x, z: -w.z, outline: w.outline.map(turnPoint) };
}

/** A heading turned half round, rad, in (-π, π]. */
export function turnHeading(h: number): number {
  const t = h + Math.PI;
  return t > Math.PI ? t - 2 * Math.PI : t;
}

/** A fighting position turned half round, on the other team's side. */
export function turnPosition(p: MapPosition): MapPosition {
  return { ...p, x: -p.x, z: -p.z, heading: turnHeading(p.heading), team: p.team === undefined ? undefined : p.team === 0 ? 1 : 0 };
}

/** Bends along a relief turned half round: their offsets turned too (a bend south becomes one north), and their order kept rising. */
function turnBends(b: Bends | undefined, negate: boolean): Bends | undefined {
  if (!b) return undefined;
  return b.map(([a, v]) => [-a, negate ? -v : v] as const).reverse();
}

/**
 * A ridge turned half round: its crest at -crest, its slopes swapped (its
 * forward slope, which faced north, now faces south: a ridge's `ahead` is
 * always its north slope), its ends swapped, its bends and swell turned.
 */
export function turnRidge(r: Extract<Relief, { kind: 'ridge' }>): Extract<Relief, { kind: 'ridge' }> {
  return {
    ...r,
    crest: -r.crest,
    west: -r.east,
    east: -r.west,
    ahead: r.behind,
    behind: r.ahead,
    bends: turnBends(r.bends, true),
    swell: turnBends(r.swell, false),
  };
}
