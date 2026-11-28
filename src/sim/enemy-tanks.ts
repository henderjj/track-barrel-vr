/**
 * Enemy tanks on fixed routes (F3.3, docs/enemy-tanks.md): two tanks that
 * patrol there and back along a fixed line, halt to fire once they have
 * the crew's tank in sight, and drive on when they lose it. They join the
 * F3.2 guns in the battery (src/sim/enemy-guns.ts), which looks, lays and
 * fires for both; this module holds the routes and how a tank moves on one.
 *
 * Engine-free and deterministic. World space as src/sim/range.ts: x and z
 * tile-local, heights above the ground.
 */

import { activeMap, onMapChange } from './maps/active-map.js';

/**
 * A tank's route: its name, the points it drives between, there and back
 * (tile-local x, z), and where Combat → Meet puts the two tanks: the crew's
 * tank parked on the lane at meetZ facing up it, this tank `meetD` m along
 * its route.
 */
export interface EnemyTankRoute {
  name: string;
  points: readonly (readonly [number, number])[];
  meetZ: number;
  meetD: number;
  /**
   * Driven once, not there and back (F5.9's attackers): the tank halts at
   * the last point and stays there, and has then reached its objective.
   */
  oneWay?: boolean;
}

/**
 * The active map's patrolling tanks' routes (F3.3) and the hold hill's
 * attackers' one-way routes (F5.9), from src/sim/maps/ (the training
 * area's are described there). Live: they follow the map.
 */
export let ENEMY_TANKS: readonly EnemyTankRoute[] = activeMap().enemies.tanks;
export let HILL_TANKS: readonly EnemyTankRoute[] = activeMap().enemies.hill;
onMapChange((map) => {
  ENEMY_TANKS = map.enemies.tanks;
  HILL_TANKS = map.enemies.hill;
});

/** The tanks' numbers. */
export const ENEMY_TANK = {
  /** Along its route, m/s (about 14 km/h, across country). */
  speed: 4,
  /** Its gun's AP, m/s (a long 75 mm's, as the guns'). */
  muzzleSpeed: 790,
  /** It spots the tank this far away and nearer, with a clear line, m: buttoned up, less far than a dug-in gun's crew. */
  spotRange: 400,
  /** From spotting the tank to the first shot, s: halting, traversing the turret and laying (5 before F3.10's tuning). */
  layFirst: 7,
  /** Between shots, s (7 before F3.10). */
  reload: 9,
  /** Out of sight this long it loses the tank, and drives on, s. */
  loseAfter: 4,
  /** Its gun's muzzle above the ground, m. */
  muzzleHeight: 1.95,
  /** The muzzle ahead of its turret's middle, m. */
  muzzleAhead: 3.3,
  /** Its hull's length, width and height to the turret top, m. */
  length: 5.9,
  width: 2.9,
  height: 2.6,
} as const;

/** A tank's place on its route: tile-local x and z, and its heading (rad, as the crew's tank's: 0 faces -z). */
export interface RoutePose {
  x: number;
  z: number;
  heading: number;
}

/** A route's length one way, m. */
export function routeLength(r: EnemyTankRoute): number {
  let n = 0;
  for (let k = 1; k < r.points.length; k++) n += Math.hypot(r.points[k][0] - r.points[k - 1][0], r.points[k][1] - r.points[k - 1][1]);
  return n;
}

/** How far along a route there and back a tank has gone, wrapped into [0, 2 × its length); a one-way route's held within [0, its length]. */
export function wrapRoute(r: EnemyTankRoute, d: number): number {
  if (r.oneWay) return Math.max(0, Math.min(routeLength(r), d));
  const loop = 2 * routeLength(r);
  return loop > 0 ? ((d % loop) + loop) % loop : 0;
}

/**
 * Where a tank `d` m along its route there and back is, and which way it
 * faces, into `out`: out along the points, then back.
 */
export function routePose(r: EnemyTankRoute, d: number, out: RoutePose): RoutePose {
  const length = routeLength(r);
  let along = wrapRoute(r, d);
  const back = !r.oneWay && along > length;
  if (back) along = 2 * length - along;
  let k = 1;
  let ax = r.points[0][0];
  let az = r.points[0][1];
  let bx = ax;
  let bz = az;
  let leg = 0;
  for (; k < r.points.length; k++) {
    bx = r.points[k][0];
    bz = r.points[k][1];
    leg = Math.hypot(bx - ax, bz - az);
    if (along <= leg || k === r.points.length - 1) break;
    along -= leg;
    ax = bx;
    az = bz;
  }
  const t = leg > 0 ? Math.min(1, along / leg) : 0;
  out.x = ax + (bx - ax) * t;
  out.z = az + (bz - az) * t;
  // Heading 0 faces -z: the direction (dx, dz) has heading atan2(-dx, -dz).
  const dx = back ? ax - bx : bx - ax;
  const dz = back ? az - bz : bz - az;
  out.heading = Math.atan2(-dx, -dz);
  return out;
}
