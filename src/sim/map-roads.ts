/**
 * A map's own dirt roads (F5.15, docs/ambush-map.md): the straight
 * stretches a map lists in `MapDef.roads`, beside the training area's range
 * roads (src/sim/range.ts, a fixture). Each is laid on a flat corridor of
 * its own (roadFlat), drawn as a ribbon on the ground
 * (src/scene-assets/map-road.scene-asset.ts), dirt underfoot
 * (src/sim/ground-surface.ts), swept of scatter, and drawn on the
 * commander's field map (src/sim/field-map.ts).
 *
 * Engine-free. World space as src/sim/terrain.ts: +X east, -Z north, m.
 */

import { activeMap, onMapChange } from './maps/active-map.js';
import type { FlatArea, MapLine, MapRoad } from './maps/map-def.js';

/** The active map's own roads (none on one without). Live: it follows the map. */
export let MAP_ROADS: readonly MapRoad[] = activeMap().roads ?? [];
onMapChange((map) => {
  MAP_ROADS = map.roads ?? [];
});

/** A road's stretch as a line out from its start, with each end drawn `half` m on (the 'lines' flat area's shape). */
export function roadLine(r: MapRoad, extend = r.half): MapLine {
  const dx = r.to[0] - r.from[0];
  const dz = r.to[1] - r.from[1];
  const length = Math.hypot(dx, dz);
  const fx = length > 0 ? dx / length : 0;
  const fz = length > 0 ? dz / length : -1;
  return { x: r.from[0] - fx * extend, z: r.from[1] - fz * extend, bearing: Math.atan2(fx, -fz), length: length + 2 * extend };
}

/**
 * The flat corridor a map lays its roads in: flat to `half` m either side
 * of each stretch's middle line, rolling fully `blend` m further out. Each
 * end goes on as far as the corridor's half, so a corner's outside stays
 * flat. On a corridor along a grid line (x or z a whole number of cells),
 * a half of a cell or more keeps every cell the road crosses flat.
 */
export function roadFlat(roads: readonly MapRoad[], half: number, blend: number): FlatArea {
  return { kind: 'lines', lines: roads.map((r) => roadLine(r, half)), half, blend };
}

/** How far (x, z) is from the nearest of `roads`' middle lines, its ends drawn on, m (Infinity with none). */
export function roadOffset(roads: readonly MapRoad[], x: number, z: number): number {
  let best = Infinity;
  for (const r of roads) best = Math.min(best, roadOffset1(r, x, z));
  return best;
}

/** Whether (x, z) is on one of the active map's own roads (or within `margin` m more of one): dirt under the tracks, nothing scattered, no tree. */
export function onMapRoad(x: number, z: number, margin = 0): boolean {
  for (const r of MAP_ROADS) if (roadOffset1(r, x, z) <= r.half + margin) return true;
  return false;
}

/** roadOffset for one road, without making a list. */
function roadOffset1(r: MapRoad, x: number, z: number): number {
  const ax = r.from[0];
  const az = r.from[1];
  const dx = r.to[0] - ax;
  const dz = r.to[1] - az;
  const length = Math.hypot(dx, dz);
  if (length === 0) return Math.hypot(x - ax, z - az);
  const fx = dx / length;
  const fz = dz / length;
  const along = Math.min(length + r.half, Math.max(-r.half, (x - ax) * fx + (z - az) * fz));
  return Math.hypot(x - ax - fx * along, z - az - fz * along);
}
