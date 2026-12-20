/**
 * A map's own woods (F5.16, docs/escort-map.md): natural outlines made
 * from a middle and two radii, wobbled by a few waves round it and cut
 * straight where a road runs past; the 'wood' strips across each that the
 * tank stops against and sight lines meet; and where a point is in or
 * near one.
 *
 * Engine-free; imports only the map's types (and the active map, for the
 * live list), so a map module can build its woods with no cycle.
 *
 * World space as src/sim/terrain.ts: +X east, -Z north, m.
 */

import { activeMap, onMapChange } from './maps/active-map.js';
import { block, type MapWood, type Obstacle } from './maps/map-def.js';

/** The active map's woods (none on one without). Live: they follow the map. */
export let MAP_WOODS: readonly MapWood[] = activeMap().woods ?? [];
onMapChange((map) => {
  MAP_WOODS = map.woods ?? [];
});

/** A straight edge a wood is cut to: no part of it beyond the line through (x, z) on the side `out` points to (a unit vector). */
export interface WoodCut {
  x: number;
  z: number;
  out: readonly [number, number];
}

/** How a wood's outline wobbles round its ellipse: waves of `n` bumps round it, `a` of its radius, starting at `phase` rad. */
export type WoodWobble = readonly (readonly [n: number, a: number, phase: number])[];

/** The outline's points are about this far apart round it, m. */
const OUTLINE_STEP = 12;

/**
 * A wood round (x, z): an ellipse of radii `rx` (east-west) and `rz`
 * (north-south), turned `yaw` rad (positive turns its +x towards -z),
 * wobbled by `wobble`, and cut short of each of `cuts`. The cut is along
 * each ray from the middle, so every ray still crosses the outline once.
 */
export function naturalWood(
  name: string,
  x: number,
  z: number,
  rx: number,
  rz: number,
  yaw: number,
  wobble: WoodWobble,
  cuts: readonly WoodCut[] = [],
): MapWood {
  const perimeter = Math.PI * (3 * (rx + rz) - Math.sqrt((3 * rx + rz) * (rx + 3 * rz)));
  const n = Math.max(16, Math.round(perimeter / OUTLINE_STEP));
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  const outline: [number, number][] = [];
  for (let i = 0; i < n; i++) {
    const t = (2 * Math.PI * i) / n;
    let k = 1;
    for (const [bumps, a, phase] of wobble) k += a * Math.sin(bumps * t + phase);
    // The ellipse's point at t in its own axes, wobbled out or in.
    const lx = rx * Math.cos(t) * k;
    const lz = rz * Math.sin(t) * k;
    let dx = lx * c + lz * s;
    let dz = -lx * s + lz * c;
    // Short of each cut, along the ray from the middle.
    for (const cut of cuts) {
      const along = dx * cut.out[0] + dz * cut.out[1];
      const limit = (cut.x - x) * cut.out[0] + (cut.z - z) * cut.out[1];
      if (along > limit && along > 0) {
        const f = limit / along;
        dx *= f;
        dz *= f;
      }
    }
    outline.push([x + dx, z + dz]);
  }
  return { name, x, z, outline };
}

/** Whether (x, z) is inside wood `w`'s outline. */
export function inWood(w: MapWood, x: number, z: number): boolean {
  const pts = w.outline;
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, zi] = pts[i];
    const [xj, zj] = pts[j];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

/** How far (x, z) is outside wood `w`'s outline, m (0 inside it). */
export function outsideWood(w: MapWood, x: number, z: number): number {
  if (inWood(w, x, z)) return 0;
  const pts = w.outline;
  let best = Infinity;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [ax, az] = pts[j];
    const dx = pts[i][0] - ax;
    const dz = pts[i][1] - az;
    const len2 = dx * dx + dz * dz;
    const u = len2 > 0 ? Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / len2)) : 0;
    best = Math.min(best, Math.hypot(ax + dx * u - x, az + dz * u - z));
  }
  return best;
}

/** How far (x, z) is outside the nearest of `woods`, m (0 in one; Infinity with none). */
export function outsideWoods(woods: readonly MapWood[], x: number, z: number): number {
  let best = Infinity;
  for (const w of woods) best = Math.min(best, outsideWood(w, x, z));
  return best;
}

/** A wood's strips run this wide north to south, m. */
export const WOOD_STRIP = 6;
/** And stand this high, for sight lines: the trees' crowns, m. */
export const WOOD_HEIGHT = 12;

/**
 * Wood `w` as the obstacles the tank stops against and sight lines meet:
 * east-west strips WOOD_STRIP m wide, each spanning the outline where it
 * crosses the strip's middle (two or more spans where the outline folds
 * back), so their ends follow the trees to within a few metres.
 */
export function woodStrips(w: MapWood): Obstacle[] {
  const out: Obstacle[] = [];
  let north = Infinity;
  let south = -Infinity;
  for (const [, z] of w.outline) {
    north = Math.min(north, z);
    south = Math.max(south, z);
  }
  const pts = w.outline;
  const crossings: number[] = [];
  for (let z = north + WOOD_STRIP / 2; z < south; z += WOOD_STRIP) {
    crossings.length = 0;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const [xi, zi] = pts[i];
      const [xj, zj] = pts[j];
      if (zi > z !== zj > z) crossings.push(xi + ((xj - xi) * (z - zi)) / (zj - zi));
    }
    crossings.sort((a, b) => a - b);
    for (let k = 0; k + 1 < crossings.length; k += 2) {
      const west = crossings[k];
      const east = crossings[k + 1];
      if (east - west < 1) continue;
      out.push(block('wood', (west + east) / 2, z, (east - west) / 2, WOOD_STRIP / 2, 0, WOOD_HEIGHT));
    }
  }
  return out;
}
