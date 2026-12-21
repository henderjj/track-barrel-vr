/**
 * The commander's words to the driver (F2.13, docs/navigator.md): where a
 * spot is from the tank, as a bearing off north, a distance and a turn
 * from the way the tank faces, for a goal touched on the map or the map
 * course's next checkpoint. Engine-free.
 *
 * World space as src/sim/terrain.ts: +X east, −Z north; a heading of 0
 * faces north and positive turns left (west).
 */

import { gridRef } from './field-map.js';

const DEG = 180 / Math.PI;

/** A spot from the tank: its bearing (degrees clockwise from north, 0 to 359), distance (m) and the turn to face it (degrees, positive right). */
export interface SpotFrom {
  bearing: number;
  distance: number;
  turn: number;
}

/** Where (x, z) is from a tank at (tx, tz) facing `heading`, both on the same copy of the repeating ground. */
export function spotFrom(tx: number, tz: number, heading: number, x: number, z: number, out: SpotFrom): SpotFrom {
  const dx = x - tx;
  const dz = z - tz;
  // Clockwise from north: east is 90°.
  const bearing = Math.atan2(dx, -dz) * DEG;
  out.bearing = Math.round((bearing + 360) % 360) % 360;
  out.distance = Math.hypot(dx, dz);
  // The tank faces (-sin h, -cos h); its bearing is -h.
  let turn = bearing + heading * DEG;
  turn = ((turn + 540) % 360) - 180;
  out.turn = turn;
  return out;
}

/** A bearing as a commander says it: three figures. */
export function bearingWords(bearing: number): string {
  return `${String(Math.round(bearing) % 360).padStart(3, '0')}°`;
}

/** A distance as a commander says it: to 10 m, or 50 m past a kilometre. */
export function distanceWords(distance: number): string {
  if (distance >= 1000) return `${((Math.round(distance / 50) * 50) / 1000).toFixed(2).replace(/0$/, '')} km`;
  return `${Math.max(10, Math.round(distance / 10) * 10)} m`;
}

/** The turn as a driver wants it: "dead ahead" within 10°, else left or right by so many degrees (to 5°). */
export function turnWords(turn: number): string {
  const a = Math.abs(turn);
  if (a < 10) return 'dead ahead';
  if (a > 170) return 'behind you';
  return `${turn > 0 ? 'right' : 'left'} ${Math.round(a / 5) * 5}°`;
}

/** The order for a spot touched on the map: "Driver, go to 046036: 045°, 320 m, right 30°". */
export function goOrder(spot: SpotFrom, x: number, z: number): string {
  return `Driver, go to ${gridRef(x, z, 6)}: ${bearingWords(spot.bearing)}, ${distanceWords(spot.distance)}, ${turnWords(spot.turn)}`;
}

/** The crewmate commander's heading for the map course's next checkpoint: "CP2: steer 045°, 320 m, left 30°". */
export function headingOrder(cp: number, spot: SpotFrom): string {
  return `CP${cp}: steer ${bearingWords(spot.bearing)}, ${distanceWords(spot.distance)}, ${turnWords(spot.turn)}`;
}

/** The crewmate gives the next heading this often while the course runs, s, and at once when a checkpoint is reached. */
export const HEADING_EVERY = 12;

/**
 * How the commander's map orders are measured (John, 2026-12-01: "Make it
 * a difficulty setting"), the `mapnav` setting:
 * - `easy`: one touch on the goal; the bearing, distance and turn are
 *   measured from where the tank really is, which the map never shows.
 * - `real`: two touches, first where the commander reckons the tank is
 *   (the fix), then the goal; the bearing and distance are measured
 *   between the two marks, as with a protractor and ruler on a real map,
 *   so a wrong fix sends the tank the wrong way. No turn: the commander
 *   can't see the hull's heading on the map; the driver steers the bearing
 *   on the compass's course card.
 */
export type MapNav = 'easy' | 'real';
export const MAP_NAVS: readonly MapNav[] = ['easy', 'real'];

/** A second touch this close to the fix, m, rubs the fix out instead of ordering: the commander had it wrong. */
export const FIX_RUB_OUT = 15;

/** The commander's touches so far: in Realistic, the fix waiting for its goal. */
export interface NavTouches {
  fix: { x: number; z: number } | null;
}

/**
 * What a touch at (x, z) on the map does, the touches updated:
 * - `order`: an order to the driver, from the true tank (Easy) or from the fix (Realistic, `from` set; the fix is used up);
 * - `fix`: the first of Realistic's two touches, the fix pencilled;
 * - `unfix`: a touch on the fix again, rubbing it out.
 */
export function navTouch(
  mode: MapNav,
  touches: NavTouches,
  x: number,
  z: number,
): { kind: 'order' | 'fix' | 'unfix'; from: { x: number; z: number } | null } {
  if (mode === 'easy') {
    touches.fix = null;
    return { kind: 'order', from: null };
  }
  const fix = touches.fix;
  if (!fix) {
    touches.fix = { x, z };
    return { kind: 'fix', from: null };
  }
  touches.fix = null;
  if (Math.hypot(x - fix.x, z - fix.z) < FIX_RUB_OUT) return { kind: 'unfix', from: null };
  return { kind: 'order', from: fix };
}

/**
 * Whether a touch at (x, z) rubs out the goal (F5.23, "cancel a
 * direction"): a touch within FIX_RUB_OUT of the goal pencilled, with no
 * fix waiting for its goal (Realistic's second touch is always a goal).
 */
export function rubsOutGoal(touches: NavTouches, goal: { x: number; z: number } | null, x: number, z: number): boolean {
  return goal !== null && touches.fix === null && Math.hypot(x - goal.x, z - goal.z) < FIX_RUB_OUT;
}

/** The leg between two marks on the map: its bearing (degrees clockwise from north) and distance; `turn` is left 0. */
export function legBetween(fx: number, fz: number, x: number, z: number, out: SpotFrom): SpotFrom {
  spotFrom(fx, fz, 0, x, z, out);
  out.turn = 0;
  return out;
}

/** Realistic's order, measured between the fix and the goal: "Driver, go to 046036: steer 045°, 320 m". */
export function legOrder(leg: SpotFrom, x: number, z: number): string {
  return `Driver, go to ${gridRef(x, z, 6)}: steer ${bearingWords(leg.bearing)}, ${distanceWords(leg.distance)}`;
}

/** The leg's figures as pencilled beside its line on the map: "045° 320 m". */
export function legLabel(leg: SpotFrom): string {
  return `${bearingWords(leg.bearing)} ${distanceWords(leg.distance)}`;
}

/**
 * Where a driver ends up steering the measured leg from where the tank
 * really is (tx, tz): the tank's place plus the leg from the fix to the
 * goal, kept on the map. With a true fix it is the goal; with a wrong one
 * it is off by as much as the fix was.
 */
export function legEnd(
  tx: number,
  tz: number,
  fx: number,
  fz: number,
  x: number,
  z: number,
  bounds: Bounds,
  out: [number, number],
): [number, number] {
  out[0] = Math.min(bounds.east, Math.max(bounds.west, tx + x - fx));
  out[1] = Math.min(bounds.south, Math.max(bounds.north, tz + z - fz));
  return out;
}

/** The map's edges, world m (+X east, −Z north). */
interface Bounds {
  west: number;
  east: number;
  north: number;
  south: number;
}

/** A `nav-goto` event: the spot the commander touched, on the map's copy of the ground, and in Realistic the fix it was measured from (fx, fz). */
export interface GotoEvent {
  t: 'nav-goto';
  x: number;
  z: number;
  fx?: number;
  fz?: number;
}

function onMapBounds(x: unknown, z: unknown, b: Bounds): x is number {
  return (
    typeof x === 'number' &&
    typeof z === 'number' &&
    Number.isFinite(x) &&
    Number.isFinite(z) &&
    x >= b.west &&
    x <= b.east &&
    z >= b.north &&
    z <= b.south
  );
}

/** A goto from the network, or null if it isn't one (a spot on the map's ground, finite, and its fix too if it has one). */
export function parseGoto(e: unknown, bounds: Bounds): { x: number; z: number; from: { x: number; z: number } | null } | null {
  const o = e as Partial<GotoEvent> | null;
  if (!o || !onMapBounds(o.x, o.z, bounds)) return null;
  const x = o.x as number;
  const z = o.z as number;
  if (o.fx === undefined && o.fz === undefined) return { x, z, from: null };
  if (!onMapBounds(o.fx, o.fz, bounds)) return null;
  return { x, z, from: { x: o.fx as number, z: o.fz as number } };
}
