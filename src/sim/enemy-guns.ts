/**
 * Enemy anti-tank guns (F3.2, docs/enemy-guns.md): three guns dug in round
 * the range that spot the tank, lay on it and fire, and that the crew can
 * knock out with AP on the shield or an HE burst beside it.
 *
 * Engine-free and deterministic for a seed: the host runs a battery
 * (EnemyBattery), the guest only shows what the host sends, and the tests
 * drive it directly. World space as src/sim/range.ts: x and z tile-local
 * (the ground repeats every TILE), heights above the ground.
 */

import type { HitFace, Vec3 } from './ballistics.js';
import { type CombatTuning, DEFAULT_TUNING, SPOTTING, spotRate, type TankView } from './combat.js';
import { DAMAGE, type DamageHit, parseHit } from './damage.js';
import { COLUMN, COLUMN_SIZE, COLUMN_TRUCK, COLUMN_VEHICLES, columnPose, columnStart, onRoad, stepColumn } from './column.js';
import {
  ENEMY_TANK,
  ENEMY_TANKS,
  type EnemyTankRoute,
  HILL_TANKS,
  type RoutePose,
  routeLength,
  routePose,
  wrapRoute,
} from './enemy-tanks.js';
import { TRUCK } from './escort.js';
import { rng } from './random.js';
import { activeMap, onMapChange } from './maps/active-map.js';
import { ALONG, alongCount } from './obstacle-grid.js';
import { AI_HULL, CREW_HULL, type Hull2, moveBlocked, TRUCK_HULL } from './tank-contact.js';
import { groundAboveLine, groundHeight, OBSTACLES, wrapTile } from './terrain.js';
import { clockHour } from './turret-dial.js';
import { seeRange } from './weather.js';

/**
 * A gun's spot: its name, where it stands (tile-local), which way its
 * barrel faces (rad, the model's +Z turned by yaw), and where up the lane
 * (z, at x 0) it first has the tank in sight: Combat → Meet parks there.
 */
export interface EnemyGunSpot {
  name: string;
  x: number;
  z: number;
  yaw: number;
  meetZ: number;
  /**
   * Other places the gun may be dug in instead (F5.7b, docs/random-places.md),
   * each meeting the same rules as its first: a fight drawn at random puts
   * it at one of them, or where it first stands.
   */
  alts?: readonly EnemyGunSpot[];
}

/**
 * The active map's guns (src/sim/maps/; the training area's three, A, B
 * and C, dug in on the lane's left, are described there), in the order the
 * tank driving up the lane comes into their sight. Live: they follow the map.
 */
export let ENEMY_GUNS: readonly EnemyGunSpot[] = activeMap().enemies.guns;

/** The map's guns as it authors them, each with its other places (F5.7b). */
let MAP_GUNS: readonly EnemyGunSpot[] = ENEMY_GUNS;

/** Where each gun stands now (F5.7b): 0 its first place, k its k-th other. Live, as ENEMY_GUNS. */
let gunPlaces: number[] = ENEMY_GUNS.map(() => 0);

/** Told when the guns move to other places (F5.7b): the shells' faces follow them. */
const placeListeners = new Set<() => void>();

/** Be told when the guns move to other places; returns the unsubscribe. */
export function onGunsPlaced(fn: () => void): () => void {
  placeListeners.add(fn);
  return () => placeListeners.delete(fn);
}

/** How many places gun `i` has: its first and its others. */
export function gunPlaceCount(i: number): number {
  return 1 + (MAP_GUNS[i]?.alts?.length ?? 0);
}

/** Where each gun stands now: 0 its first place, k its k-th other. */
export function gunPlacesNow(): readonly number[] {
  return gunPlaces;
}

/**
 * Dig the guns in at `places` (one each, 0 its first place, k its k-th
 * other; missing or out of range counts as 0). Returns whether any moved,
 * and tells the listeners if so.
 */
export function placeGuns(places: readonly number[]): boolean {
  let moved = false;
  const next = MAP_GUNS.map((_, i) => {
    const k = places[i];
    const p = Number.isInteger(k) && k > 0 && k < gunPlaceCount(i) ? k : 0;
    if (p !== gunPlaces[i]) moved = true;
    return p;
  });
  if (!moved) return false;
  gunPlaces = next;
  ENEMY_GUNS = next.some((k) => k > 0) ? MAP_GUNS.map((g, i) => (next[i] > 0 ? (g.alts?.[next[i] - 1] ?? g) : g)) : MAP_GUNS;
  for (const fn of placeListeners) fn();
  return true;
}

/** A place for each gun, drawn with `random` (each of its places as likely). */
export function drawGunPlaces(random: () => number): number[] {
  return MAP_GUNS.map((_, i) => Math.min(gunPlaceCount(i) - 1, Math.floor(random() * gunPlaceCount(i))));
}

/** The guns' numbers. */
export const ENEMY_GUN = {
  /** A 75 mm anti-tank gun's AP, m/s (the PaK 40's 790). */
  muzzleSpeed: 790,
  /** It spots the tank this far away and nearer, with a clear line, m: inside the fog's far edge (FOG.far 780). */
  spotRange: 600,
  /** How often it looks, s. */
  lookEvery: 0.25,
  /** From spotting the tank to the first shot, s: traversing, laying and the order to fire (6 before F3.10's tuning). */
  layFirst: 8,
  /** Between shots, s: an aimed rate, slowed for play (8 before F3.10). */
  reload: 10,
  /** Out of sight this long it loses the tank and must lay afresh when it sees it again, s. */
  loseAfter: 3,
  /** Its muzzle above the ground, m. */
  muzzleHeight: 0.95,
  /** The spread of its shots, mils (1 m at 1,000 m), whatever the laying. */
  dispersion: 0.4,
  /**
   * The layer's error on this sighting's first, second, third and later
   * shots, mils: it corrects by the fall of each shot. F3.10 widened it from
   * 8, 4, 2 (a stationary Sherman side-on at 250 m hit by about one first
   * shot in seven, half the third, nearly every one after; see
   * docs/combat-scenario.md).
   */
  layError: [16, 9, 5, 3] as readonly number[],
  /** How well it leads a moving tank: aims this share of the way it will move while the shell flies. */
  lead: 0.8,
  /** And its spread grows by this share of how far the tank moves while the shell flies. */
  leadError: 1,
} as const;

/**
 * Every enemy the battery runs: the three guns first, then the tanks
 * (F3.3, src/sim/enemy-tanks.ts), then the column's four vehicles (F5.10,
 * src/sim/column.ts), then the hill's four attackers (F5.9, tanks on
 * one-way routes). An enemy's index here is its index in the battery, in
 * shots, and (after ENEMY_TARGET_FIRST) among the shells' targets.
 */
/** Where the tanks start among the enemies. */
export let FIRST_TANK = 0;
/** Where the column starts among the enemies (F5.10). */
export let FIRST_COLUMN = 0;
/** Where the hill's attackers start among the enemies (F5.9). */
export let FIRST_HILL = 0;
export let ENEMY_COUNT = 0;

/** The battery's list from the map's (run after enemy-tanks.ts and column.ts have taken theirs: they load first). */
function countEnemies(): void {
  FIRST_TANK = ENEMY_GUNS.length;
  FIRST_COLUMN = FIRST_TANK + ENEMY_TANKS.length;
  FIRST_HILL = FIRST_COLUMN + COLUMN_SIZE;
  ENEMY_COUNT = FIRST_HILL + HILL_TANKS.length;
}
countEnemies();
onMapChange((map) => {
  ENEMY_GUNS = map.enemies.guns;
  MAP_GUNS = ENEMY_GUNS;
  gunPlaces = ENEMY_GUNS.map(() => 0);
  countEnemies();
});

/** The kinds of enemy, started and stopped apart: Combat → Enemy guns, Combat → Enemy tanks, the ambush's column (F5.10) and the hill's attackers (F5.9). */
export type EnemyGroup = 'guns' | 'tanks' | 'column' | 'hill';

/** Which group enemy `i` is in. */
export function groupOf(i: number): EnemyGroup {
  return i >= FIRST_HILL ? 'hill' : i >= FIRST_COLUMN ? 'column' : i >= FIRST_TANK ? 'tanks' : 'guns';
}

/** Whether enemy `i` is one of the ambush's column (F5.10), driving the road rather than a route. */
export function isColumn(i: number): boolean {
  return i >= FIRST_COLUMN && i < FIRST_HILL;
}

/** Whether enemy `i` drives (a patrolling tank or a column vehicle), rather than standing dug in. */
export function drives(i: number): boolean {
  return i >= FIRST_TANK;
}

/** Whether enemy `i` is a tank (armoured, with a turret): a patrolling tank or one of the column's. */
export function isTank(i: number): boolean {
  return isColumn(i) ? COLUMN_VEHICLES[i - FIRST_COLUMN]?.kind === 'tank' : i >= FIRST_TANK;
}

/** The route enemy `i` drives (a patrolling tank's, or a hill attacker's one-way route), or null for a gun or a column vehicle. */
export function routeOf(i: number): EnemyTankRoute | null {
  if (i >= FIRST_HILL) return HILL_TANKS[i - FIRST_HILL] ?? null;
  if (i >= FIRST_COLUMN) return null;
  return i >= FIRST_TANK ? (ENEMY_TANKS[i - FIRST_TANK] ?? null) : null;
}

/**
 * Where a driving enemy `i` is, `d` m along its way (`off` m to its right,
 * a column vehicle passing), and which way it faces, into `out`: a
 * patrolling tank there and back along its route, a column vehicle one way
 * along the road.
 */
export function enemyPose(i: number, d: number, off: number, out: RoutePose): RoutePose {
  if (isColumn(i)) return columnPose(d, off, out);
  const route = routeOf(i);
  if (route) return routePose(route, d, out);
  out.x = ENEMY_GUNS[i]?.x ?? 0;
  out.z = ENEMY_GUNS[i]?.z ?? 0;
  out.heading = 0;
  return out;
}

/** Enemy `i`'s name: "Gun A", "Tank B", "Lorry 1". */
export function enemyName(i: number): string {
  if (isColumn(i)) return COLUMN_VEHICLES[i - FIRST_COLUMN]?.name ?? '';
  return i >= FIRST_TANK ? (routeOf(i)?.name ?? '') : (ENEMY_GUNS[i]?.name ?? '');
}

/** How an enemy looks, lays and fires: a gun's numbers, or a tank's. */
export interface EnemySpec {
  muzzleSpeed: number;
  spotRange: number;
  lookEvery: number;
  layFirst: number;
  reload: number;
  loseAfter: number;
  muzzleHeight: number;
  dispersion: number;
  layError: readonly number[];
  lead: number;
  leadError: number;
}

const TANK_SPEC: EnemySpec = {
  ...ENEMY_GUN,
  muzzleSpeed: ENEMY_TANK.muzzleSpeed,
  spotRange: ENEMY_TANK.spotRange,
  layFirst: ENEMY_TANK.layFirst,
  reload: ENEMY_TANK.reload,
  loseAfter: ENEMY_TANK.loseAfter,
  muzzleHeight: ENEMY_TANK.muzzleHeight,
};

/** A column lorry (F5.10): it looks as a tank does, from its driver's eyes, but never fires. */
const TRUCK_SPEC: EnemySpec = {
  ...TANK_SPEC,
  layFirst: Infinity,
  reload: Infinity,
  muzzleHeight: COLUMN_TRUCK.eye,
};

/** Enemy `i`'s numbers. */
export function specOf(i: number): EnemySpec {
  if (isColumn(i) && !isTank(i)) return TRUCK_SPEC;
  return i >= FIRST_TANK ? TANK_SPEC : ENEMY_GUN;
}

/** A driving enemy's size as a target, m: a tank's or a column lorry's. */
export function sizeOf(i: number): { length: number; width: number; height: number } {
  return isTank(i) || i < FIRST_TANK ? ENEMY_TANK : COLUMN_TRUCK;
}

/** The gun's shield, the face a shell hits it on: half its width and height, and its middle above the ground, m. */
export const GUN_SHIELD = { halfWidth: 1.05, halfHeight: 0.62, middle: 0.82 } as const;

/**
 * The tank as the guns aim at it: its hull's width and length, its height
 * to the turret's top above the ground, and the height they aim at, m; and
 * (F3.10) its turret's width seen from any side, over the hull's top
 * (DAMAGE.hullTop): a shell above the hull and wide of the turret misses.
 */
export const TANK_SILHOUETTE = { width: 2.62, length: 5.84, height: 2.74, aim: 1.37, turret: 2.3 } as const;

/** Where an enemy looks for the hull (F3.10): this high above the ground, about its middle, m. Over cover too high to see it, only the turret shows. */
export const HULL_SIGHT = 1.1;

/** The guns' shields as faces a shell hits (ballistics' targetFaces appends them), at the copy in the tile round the start. */
export function enemyGunFaces(): HitFace[] {
  return ENEMY_GUNS.map((g) => ({
    x: g.x,
    y: groundHeight(g.x, g.z) + GUN_SHIELD.middle,
    z: g.z,
    halfWidth: GUN_SHIELD.halfWidth,
    halfHeight: GUN_SHIELD.halfHeight,
    yaw: g.yaw,
  }));
}

const pose: RoutePose = { x: 0, z: 0, heading: 0 };

/** Enemy `i`'s copy nearest (x, z), world x and z, into `out`: a gun where it stands, a tank `d` m along its route (a column vehicle `off` m off the road). */
export function gunNear(i: number, x: number, z: number, out: [number, number], d = 0, off = 0): [number, number] {
  let ex: number;
  let ez: number;
  if (drives(i)) {
    enemyPose(i, d, off, pose);
    ex = pose.x;
    ez = pose.z;
  } else {
    ex = ENEMY_GUNS[i].x;
    ez = ENEMY_GUNS[i].z;
  }
  out[0] = x + wrapTile(ex - x);
  out[1] = z + wrapTile(ez - z);
  return out;
}

/**
 * Enemy `i`'s muzzle nearest the tank at (x, z), world space, into `out`:
 * a gun's where it stands; a tank's (`d` m along its route) its turret
 * turned on the tank, the muzzle ahead of it.
 */
export function muzzleNear(i: number, x: number, z: number, out: Vec3, d = 0, off = 0): Vec3 {
  const at = gunNear(i, x, z, [0, 0], d, off);
  out[0] = at[0];
  out[2] = at[1];
  if (isTank(i)) {
    const dx = x - at[0];
    const dz = z - at[1];
    const n = Math.hypot(dx, dz) || 1;
    out[0] += (dx / n) * ENEMY_TANK.muzzleAhead;
    out[2] += (dz / n) * ENEMY_TANK.muzzleAhead;
  }
  out[1] = groundHeight(at[0], at[1]) + specOf(i).muzzleHeight;
  return out;
}

/**
 * Tank `i` (an enemy index) as a face for the crew's shells, seen from
 * (fromX, fromZ): its silhouette as it shows that way, its front, side or
 * between, square to the line of sight, `ahead` m on along its route (where
 * a shell fired now finds it), into `out`.
 */
export function tankFace(i: number, d: number, ahead: number, fromX: number, fromZ: number, out: HitFace, off = 0): HitFace {
  enemyPose(i, d + ahead, off, pose);
  const size = sizeOf(i);
  const dx = wrapTile(fromX - pose.x);
  const dz = wrapTile(fromZ - pose.z);
  const yaw = Math.atan2(dx, dz);
  // Its hull's along (-sin h, -cos h) and the line of sight's angle to it.
  const rel = yaw - Math.atan2(-Math.sin(pose.heading), -Math.cos(pose.heading));
  out.x = pose.x;
  out.z = pose.z;
  out.y = groundHeight(pose.x, pose.z) + size.height / 2;
  out.halfWidth = 0.5 * (Math.abs(Math.cos(rel)) * size.width + Math.abs(Math.sin(rel)) * size.length);
  out.halfHeight = size.height / 2;
  out.yaw = yaw;
  return out;
}

/** The tanks as faces for the shells, at their routes' starts facing the range's start (EnemySystem turns them each frame). */
export function enemyTankFaces(): HitFace[] {
  return ENEMY_TANKS.map((_, j) => tankFace(FIRST_TANK + j, 0, 0, 0, 0, { x: 0, y: 0, z: 0, halfWidth: 0, halfHeight: 0, yaw: 0 }));
}

/** The column's vehicles as faces for the shells (F5.10), at the road's start (EnemySystem moves them each frame). */
export function enemyColumnFaces(): HitFace[] {
  return COLUMN_VEHICLES.slice(0, COLUMN_SIZE).map((_, k) =>
    tankFace(FIRST_COLUMN + k, 0, 0, 0, 0, { x: 0, y: 0, z: 0, halfWidth: 0, halfHeight: 0, yaw: 0 }),
  );
}

/** The hill's attackers as faces for the shells (F5.9), at their routes' starts (EnemySystem turns them each frame). */
export function enemyHillFaces(): HitFace[] {
  return HILL_TANKS.map((_, k) => tankFace(FIRST_HILL + k, 0, 0, 0, 0, { x: 0, y: 0, z: 0, halfWidth: 0, halfHeight: 0, yaw: 0 }));
}

/** The ground blocks the line from a to b (world space): it stands above the line anywhere along it, sampled every `step` m. */
export function groundBlocks(a: Readonly<Vec3>, b: Readonly<Vec3>, step = 8): boolean {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const dz = b[2] - a[2];
  const n = Math.max(2, Math.ceil(Math.sqrt(dx * dx + dz * dz) / step));
  // Not the ends: each stands on the ground.
  return groundAboveLine(a[0], a[1], a[2], dx, dy, dz, n);
}

/**
 * A house, wall or rock stands above the line from a to b (world space,
 * F3.10): the line crosses its footprint (its copy nearest the line's
 * middle) lower than its top anywhere there. Walls (1 to 1.6 m) hide a
 * tank's hull but not its turret; houses hide all of it; a post-and-rail
 * fence hides nothing. A hedge (F6.6) hides as a wall of its height does; a
 * tree's trunk hides nothing (the line passes under its crown).
 */
export function obstaclesBlock(a: Readonly<Vec3>, b: Readonly<Vec3>): boolean {
  const dx = b[0] - a[0];
  const dz = b[2] - a[2];
  const midX = (a[0] + b[0]) / 2;
  const midZ = (a[2] + b[2]) / 2;
  // Indexed, squared and without Math.hypot or a list per obstacle: every tank's sight lines run through here
  // several times a second, and those made garbage for every obstacle near a line (docs/perf-tools.md).
  const half = Math.sqrt(dx * dx + dz * dz) / 2;
  const count = alongCount(OBSTACLES, a[0], a[2], b[0], b[2]);
  for (let i = 0; i < count; i++) {
    const o = ALONG[i];
    if (o.kind === 'fence' || o.kind === 'tree') continue;
    const ox = midX + wrapTile(o.x - midX);
    const oz = midZ + wrapTile(o.z - midZ);
    // Too far from the line's middle to touch it.
    const reach = half + o.r;
    if ((ox - midX) * (ox - midX) + (oz - midZ) * (oz - midZ) > reach * reach) continue;
    // The line in the obstacle's own axes, from its middle (as obstacleDistance turns them).
    const c = Math.cos(o.yaw);
    const sn = Math.sin(o.yaw);
    const ax = a[0] - ox;
    const az = a[2] - oz;
    let t0 = 0;
    let t1 = 1;
    if (o.kind === 'rock') {
      // Where the line is inside its circle: |a + t d|² = r².
      const qa = dx * dx + dz * dz;
      const qb = 2 * (ax * dx + az * dz);
      const qc = ax * ax + az * az - o.r * o.r;
      const disc = qb * qb - 4 * qa * qc;
      if (qa < 1e-9 || disc < 0) continue;
      const root = Math.sqrt(disc);
      t0 = Math.max(0, (-qb - root) / (2 * qa));
      t1 = Math.min(1, (-qb + root) / (2 * qa));
    } else {
      // Clip the line to the box, one pair of faces at a time.
      const lax = ax * c - az * sn;
      const laz = ax * sn + az * c;
      const ldx = dx * c - dz * sn;
      const ldz = dx * sn + dz * c;
      for (let axis = 0; axis < 2; axis++) {
        const p = axis === 0 ? lax : laz;
        const d = axis === 0 ? ldx : ldz;
        const h = axis === 0 ? o.hx : o.hz;
        if (Math.abs(d) < 1e-9) {
          if (Math.abs(p) > h) t1 = -1;
          continue;
        }
        const u0 = (-h - p) / d;
        const u1 = (h - p) / d;
        t0 = Math.max(t0, Math.min(u0, u1));
        t1 = Math.min(t1, Math.max(u0, u1));
      }
    }
    if (t1 < t0) continue;
    // The line is straight, so it is lowest over the footprint at one of the ends of that stretch.
    const top = groundHeight(ox, oz) + o.height;
    const low = Math.min(a[1] + (b[1] - a[1]) * t0, a[1] + (b[1] - a[1]) * t1);
    if (low < top) return true;
  }
  return false;
}

/** The clock direction from a tank at heading `heading` to a point (dx, dz) from it, 12 ahead, as the crew calls it. */
export function clockTo(heading: number, dx: number, dz: number): number {
  return clockHour(Math.atan2(-dx, -dz) - heading);
}

/** Where an enemy is from the crew's tank as it is now (F3.10 fix): the notice's numbers. */
export interface EnemyBearing {
  /** The clock direction off the hull's front, 1 to 12. */
  clock: number;
  /** How far, m, to the nearest 10. */
  range: number;
  /** The turn from where the gun points to the enemy, degrees to the nearest 5: + left, − right. */
  traverse: number;
}

/** Inside this the gun is on the enemy already, degrees: the notice says so instead of a turn. */
export const ON_THE_GUN_DEGREES = 10;

/**
 * Enemy `i`'s place from the crew's tank at (x, z), heading `heading`, its
 * turret turned `turretYaw` (rad, + left), into `out`: the tank as it is
 * when the notice is drawn, not when the enemy fired (a notice stays up
 * for seconds while the tank drives and turns). `d` is a tank's distance
 * along its route.
 */
export function enemyBearing(
  i: number,
  x: number,
  z: number,
  heading: number,
  turretYaw: number,
  d: number,
  out: EnemyBearing,
): EnemyBearing {
  gunNear(i, x, z, bearingAt, d);
  const dx = bearingAt[0] - x;
  const dz = bearingAt[1] - z;
  const off = Math.atan2(-dx, -dz) - heading;
  out.clock = clockHour(off);
  out.range = Math.round(Math.hypot(dx, dz) / 10) * 10;
  const turn = Math.atan2(Math.sin(off - turretYaw), Math.cos(off - turretYaw));
  out.traverse = Math.round((turn * 180) / Math.PI / 5) * 5;
  return out;
}
const bearingAt: [number, number] = [0, 0];

/**
 * An enemy notice (F3.2, F3.10): its first line (`Gun A firing, 10
 * o'clock, 220 m`, or `Hit! Gun A, …`), and for the gunner, whose seat
 * turns with the turret and so faces wherever the gun points, a second
 * line saying which way to traverse (the hull's clock alone can't be read
 * from there); '' for anyone else.
 */
export function enemyNoteLines(i: number, hit: boolean, b: Readonly<EnemyBearing>, gunner: boolean): [string, string] {
  const name = enemyName(i);
  const head = hit ? `Hit! ${name}, ${b.clock} o'clock, ${b.range} m` : `${name} firing, ${b.clock} o'clock, ${b.range} m`;
  if (!gunner) return [head, ''];
  if (Math.abs(b.traverse) <= ON_THE_GUN_DEGREES) return [head, 'Dead ahead of your gun'];
  return [head, `Traverse ${b.traverse > 0 ? 'left' : 'right'} ${Math.abs(b.traverse)}°`];
}

/** The tank as a gun sees it. */
export interface TankTarget {
  x: number;
  /** The ground under it, m (world y). */
  ground: number;
  z: number;
  heading: number;
  /** Along its heading, m/s. */
  speed: number;
}

/**
 * A truck of the convoy as the enemy sees it (F5.8, src/sim/escort.ts): where
 * it is, which way it drives and how fast, and whether it still runs.
 */
export interface TruckTarget extends TankTarget {
  alive: boolean;
}

/**
 * Whether enemy `i` goes for the convoy's trucks before the crew's tank
 * (F5.8): the guns are dug in for the convoy; the tanks hunt the escort.
 */
export function prefersConvoy(i: number): boolean {
  return groupOf(i) === 'guns';
}

/** One enemy's state, a gun's or a tank's. */
export interface EnemyGunState {
  /** Its group is started: it is there (drawn, and among the shells' targets while alive). */
  present: boolean;
  alive: boolean;
  /** It sees the tank now (as of its last look): something of it shows, with a clear line. */
  sees: boolean;
  /** What of the tank it sees (F3.10): all of it, only its turret over cover, or nothing. */
  view: TankView;
  /** How far it has got to spotting the tank (F3.10): 1 is spotted; it lays and fires only then. */
  spot: number;
  /** It has the tank: laying on it, or laid; out of sight for loseAfter it loses it. */
  tracking: boolean;
  /** Until its next shot can go, s. */
  ready: number;
  /** Out of sight for this long, s. */
  blind: number;
  /** Shots fired on this sighting (its layer corrects with each). */
  shots: number;
  /** Until its next look, s. */
  look: number;
  /** It has fired at least once since the battery started: the crew has seen its flash. */
  revealed: boolean;
  /** A tank: how far along its route there and back, m, and whether it is driving on (it halts while it has the crew's tank). */
  d: number;
  moving: boolean;
  /** A tank held where it is (tests). */
  held: boolean;
  /**
   * Fighting one of the crew's allies (F5.19, src/sim/units.ts, which sets
   * it): a tank halts for that as it does for the crew's tank. Always false
   * with no allies about, so the battery fights as it did before.
   */
  engaged: boolean;
  /**
   * The convoy (F5.8), spotted and lost as the tank is: the nearest running
   * truck it sees (-1 none), how far it has got to spotting the convoy,
   * whether it has the convoy, and how long all of it has been out of sight.
   */
  truck: number;
  convoySpot: number;
  convoyTracking: boolean;
  convoyBlind: number;
  /** What its last shot was laid on: -1 the tank, a truck's index, or -2 nothing yet (its layer corrects only on the same target). */
  laidOn: number;
  /** A column vehicle (F5.10): pulling round a stopped one ahead, how far off the road it is, m, and how long it has been held up, s. */
  pass: boolean;
  off: number;
  blocked: number;
}

/** A shot a gun fired: from its muzzle to where the shell went (world space), whether it hit the tank, and how long it flies, s. */
export interface EnemyShot {
  gun: number;
  from: Vec3;
  to: Vec3;
  hit: boolean;
  flight: number;
  /** Where the gun is from the tank, as a clock direction, and how far, m. */
  clock: number;
  range: number;
  /** A hit: where it struck and what it did (F3.4), decided by the host as it fires. */
  damage?: DamageHit;
  /** Fired at the convoy (F5.8): which truck; its hit knocks that truck out, not the tank. */
  truck?: number;
}

/** What a gun's eyes check besides range and the ground: the smoke (the battery is engine-free, so the caller says). */
export type SightCheck = (from: Readonly<Vec3>, to: Readonly<Vec3>) => boolean;

/** A standard normal number from `random`. */
function normal(random: () => number): number {
  const u = Math.max(1e-12, random());
  const v = random();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

/**
 * The battery: the three guns and the two tanks (F3.3), what they see,
 * where the tanks drive and when they fire. The host steps it; a group not
 * started is gone (not drawn, not hit). A shell that kills one calls
 * kill().
 */
export class EnemyBattery {
  readonly guns: EnemyGunState[] = Array.from({ length: ENEMY_COUNT }, () => EnemyBattery.freshGun());
  /** Scratch for crewInWay: a driving enemy's pose now and a step on, and the crew's tank as a hull. */
  private readonly wayNow: RoutePose = { x: 0, z: 0, heading: 0 };
  private readonly wayNext: RoutePose = { x: 0, z: 0, heading: 0 };
  private readonly crewHull: Hull2 = { x: 0, z: 0, heading: 0, ...CREW_HULL };
  /** Hits the tank has taken, and shots fired at it, since it was started. */
  hits = 0;
  shotsFired = 0;
  /** Shots fired at the convoy's trucks, and hits on them (F5.8). */
  truckShots = 0;
  truckHits = 0;
  /** The fight's tuning (F3.10, src/sim/combat.ts): spotting, aim, reactions, the tank's size. */
  tuning: CombatTuning = { ...DEFAULT_TUNING };
  /** Since the crew last fired, s (F3.10): its flash gives the tank away. */
  crewFiredAgo = Infinity;
  /** Bumped on every change both pages must agree on (on, alive, hits). */
  version = 0;
  /** The column's ambush is sprung (F5.10): the crew fired, or a column vehicle spotted it. Its lorries run for it. */
  sprung = false;
  private random: () => number;
  private readonly muzzle: Vec3 = [0, 0, 0];
  private readonly at: [number, number] = [0, 0];
  private readonly eye: Vec3 = [0, 0, 0];
  private readonly hull: Vec3 = [0, 0, 0];
  private readonly column: EnemyGunState[] = [];
  private readonly situation = { range: 0, view: 'none' as TankView, moving: false, fired: false, alert: false, driving: false };

  /**
   * Dice for where each start puts the enemy (F5.7b, docs/random-places.md):
   * each gun at one of its places, each patrolling tank anywhere along its
   * route either way, the column up to COLUMN.late further back. Null (the
   * tests, `?random=0`): the guns at their first places, the tanks at their
   * routes' starts, the column on time.
   */
  places: (() => number) | null = null;

  constructor(seed = 7531, tuning: Readonly<CombatTuning> = DEFAULT_TUNING) {
    this.random = rng(seed);
    this.tuning = { ...tuning };
  }

  private static freshGun(): EnemyGunState {
    return {
      present: false,
      alive: true,
      sees: false,
      view: 'none',
      spot: 0,
      tracking: false,
      ready: 0,
      blind: 0,
      shots: 0,
      look: 0,
      revealed: false,
      d: 0,
      moving: true,
      held: false,
      engaged: false,
      truck: -1,
      convoySpot: 0,
      convoyTracking: false,
      convoyBlind: 0,
      laidOn: -2,
      pass: false,
      off: 0,
      blocked: 0,
    };
  }

  /** Any group is started. */
  get on(): boolean {
    return this.guns.some((g) => g.present);
  }

  /** Whether `group` is started. */
  groupOn(group: EnemyGroup): boolean {
    return this.guns.some((g, i) => g.present && groupOf(i) === group);
  }

  /**
   * Start (or restart) a group, the guns unless said: each of them there and
   * alive, none yet seeing the tank, the tanks at their routes' starts.
   * Starting with nothing else running counts hits and shots afresh.
   */
  start(seed?: number, group: EnemyGroup = 'guns'): void {
    if (seed !== undefined) this.random = rng(seed);
    if (!this.on) {
      this.hits = 0;
      this.shotsFired = 0;
      this.truckShots = 0;
      this.truckHits = 0;
      this.crewFiredAgo = Infinity;
    }
    const places = this.places;
    if (group === 'guns') placeGuns(places ? drawGunPlaces(places) : []);
    const late = group === 'column' && places ? places() * COLUMN.late : 0;
    for (let i = 0; i < this.guns.length; i++) {
      if (groupOf(i) !== group) continue;
      const g = (this.guns[i] = EnemyBattery.freshGun());
      g.present = true;
      if (group === 'column') g.d = columnStart(i - FIRST_COLUMN) - late;
      const route = group === 'tanks' ? routeOf(i) : null;
      // Anywhere on its round, out or back.
      if (places && route && !route.oneWay) g.d = wrapRoute(route, places() * 2 * routeLength(route));
    }
    if (group === 'column') this.sprung = false;
    this.version++;
  }

  /** Stop a group, or every enemy. */
  stop(group?: EnemyGroup): void {
    let changed = false;
    this.guns.forEach((g, i) => {
      if (!g.present || (group && groupOf(i) !== group)) return;
      g.present = false;
      changed = true;
    });
    if (changed) this.version++;
  }

  /** Put tank `i` (an enemy index) `d` m along its route (Combat → Meet). */
  placeTank(i: number, d: number): void {
    const g = this.guns[i];
    const route = routeOf(i);
    if (!route || !g) return;
    g.d = wrapRoute(route, d);
    this.version++;
  }

  /**
   * A fight that brings its enemies in one by one (F5.9): every enemy
   * stopped, the dice reseeded, and the hits and shots counted afresh.
   * enter() then brings each.
   */
  begin(seed: number): void {
    this.stop();
    this.random = rng(seed);
    this.hits = 0;
    this.shotsFired = 0;
    this.truckShots = 0;
    this.truckHits = 0;
    this.crewFiredAgo = Infinity;
    this.version++;
  }

  /** Bring enemy `i` in, fresh (a tank at its route's start), whatever else is there. */
  enter(i: number): void {
    if (!this.guns[i]) return;
    this.guns[i] = EnemyBattery.freshGun();
    this.guns[i].present = true;
    this.version++;
  }

  /** Tank `i` has driven its one-way route to its end (F5.9: an attacker on the hill). */
  arrived(i: number): boolean {
    const route = routeOf(i);
    const g = this.guns[i];
    return !!route?.oneWay && !!g?.present && g.alive && g.d >= routeLength(route) - 0.01;
  }

  /** The crew fired (F3.10): for a while its flash makes the tank quick to spot. */
  crewFired(): void {
    this.crewFiredAgo = 0;
    // The column's ambush is sprung by the first shot (F5.10).
    this.spring();
  }

  /** The column's ambush is sprung (F5.10), if the column is out: its lorries run for it. */
  spring(): void {
    if (this.sprung || !this.groupOn('column')) return;
    this.sprung = true;
    this.version++;
  }

  /** Enemy `i` has spotted the tank already (Combat → Meet, which parks the tank where it is waiting for it). */
  spotNow(i: number): void {
    const g = this.guns[i];
    if (g) g.spot = 1;
  }

  /** Whether any enemy there and alive has the tank (laying on it or laid). */
  spotted(): boolean {
    return this.guns.some((g) => g.present && g.alive && g.tracking);
  }

  /** A shell knocked enemy `i` out. Returns whether it was there and alive. */
  kill(i: number): boolean {
    const g = this.guns[i];
    if (!g?.present || !g.alive) return false;
    g.alive = false;
    g.tracking = false;
    g.sees = false;
    g.moving = false;
    this.version++;
    return true;
  }

  /** Enemies there and still in action, of a group or all. */
  alive(group?: EnemyGroup): number {
    return this.guns.filter((g, i) => g.present && g.alive && (!group || groupOf(i) === group)).length;
  }

  /** Whether enemy `i` (alive) could see the tank now: in range, the ground, the houses, walls and rocks (F3.10) and `clear` (the smoke) letting a line through to some of it. */
  canSee(i: number, tank: Readonly<TankTarget>, clear: SightCheck): boolean {
    return this.viewOf(i, tank, clear, TANK_SILHOUETTE.height, this.crewFiredAgo < SPOTTING.firedFor) !== 'none';
  }

  /**
   * What of the tank enemy `i` sees now (F3.10): within its spot range, a
   * clear line to its hull (all of it), or only to its turret's top (hull
   * down behind a crest or a wall), or neither. No further than the
   * weather lets it see, or (`flashing`, the target has just fired) its
   * flash carries (F5.11).
   */
  viewOf(i: number, tank: Readonly<TankTarget>, clear: SightCheck, top: number = TANK_SILHOUETTE.height, flashing = false): TankView {
    const g = this.guns[i];
    // A column vehicle not yet on the road, or away off its end, sees nothing (F5.10).
    if (isColumn(i) && !onRoad(g.d)) return 'none';
    const m = muzzleNear(i, tank.x, tank.z, this.muzzle, g.d, g.off);
    if (Math.hypot(tank.x - m[0], tank.z - m[2]) > seeRange(specOf(i).spotRange, flashing)) return 'none';
    const open = (to: Vec3) => !groundBlocks(m, to) && !obstaclesBlock(m, to) && clear(m, to);
    this.hull[0] = tank.x;
    this.hull[1] = tank.ground + HULL_SIGHT;
    this.hull[2] = tank.z;
    if (open(this.hull)) return 'full';
    // Its eye on the tank's turret top (a truck's tilt, F5.8), a little under it.
    this.eye[0] = tank.x;
    this.eye[1] = tank.ground + top - 0.3;
    this.eye[2] = tank.z;
    return open(this.eye) ? 'turret' : 'none';
  }

  /**
   * The nearest running truck enemy `i` sees now (F5.8), or -1: within its
   * spot range, with a clear line to some of it, as viewOf judges the tank.
   */
  truckInView(i: number, trucks: readonly Readonly<TruckTarget>[], clear: SightCheck): number {
    let best = -1;
    let bestRange = Infinity;
    for (let k = 0; k < trucks.length; k++) {
      const t = trucks[k];
      if (!t.alive) continue;
      gunNear(i, t.x, t.z, this.at, this.guns[i].d);
      const range = Math.hypot(t.x - this.at[0], t.z - this.at[1]);
      if (range >= bestRange || this.viewOf(i, t, clear, TRUCK.height) === 'none') continue;
      best = k;
      bestRange = range;
    }
    return best;
  }

  /**
   * `dt` seconds on: each enemy looks every lookEvery, takes the tank when
   * it sees it, lays for layFirst and fires every reload while it still
   * sees it; out of sight loseAfter, it loses it. A tank drives along its
   * route while it hasn't the tank, and halts while it has. Shots fired go
   * into `out` (cleared first); returns how many.
   */
  /** Whether driving enemy `i` going from `d` to `next` along its way would come too near the crew's tank (src/sim/tank-contact.ts). */
  private crewInWay(i: number, d: number, next: number, off: number, tank: Readonly<TankTarget>): boolean {
    const now = enemyPose(i, d, off, this.wayNow);
    const then = enemyPose(i, next, off, this.wayNext);
    const shape = isTank(i) ? AI_HULL : TRUCK_HULL;
    const crew = this.crewHull;
    // The crew's tank's copy nearest it, on a ground that repeats.
    crew.x = now.x + wrapTile(tank.x - now.x);
    crew.z = now.z + wrapTile(tank.z - now.z);
    const dx = crew.x - now.x;
    const dz = crew.z - now.z;
    if (dx * dx + dz * dz > 400) return false;
    crew.heading = tank.heading;
    return moveBlocked(now.x, now.z, now.heading, then.x, then.z, then.heading, shape.halfWidth, shape.front, shape.rear, crew);
  }

  step(dt: number, tank: Readonly<TankTarget>, clear: SightCheck, out: EnemyShot[], trucks?: readonly Readonly<TruckTarget>[]): number {
    out.length = 0;
    this.crewFiredAgo += dt;
    const alert = this.shotsFired + this.truckShots > 0;
    for (let i = 0; i < this.guns.length; i++) {
      const g = this.guns[i];
      if (!g.present || !g.alive) continue;
      const spec = specOf(i);
      g.look -= dt;
      if (g.look <= 0) {
        g.look += spec.lookEvery;
        if (g.look <= 0) g.look = spec.lookEvery;
        g.view = this.viewOf(i, tank, clear, TANK_SILHOUETTE.height, this.crewFiredAgo < SPOTTING.firedFor);
        g.sees = g.view !== 'none';
        // The convoy (F5.8): the nearest truck in its sight.
        g.truck = trucks ? this.truckInView(i, trucks, clear) : -1;
      }
      // Spotting (F3.10): seeing it builds up to spotting it; out of sight, that fades.
      if (g.sees && g.spot < 1) {
        const s = this.situation;
        gunNear(i, tank.x, tank.z, this.at, g.d, g.off);
        s.range = Math.hypot(tank.x - this.at[0], tank.z - this.at[1]);
        s.view = g.view;
        s.moving = Math.abs(tank.speed) > SPOTTING.movingSpeed;
        s.fired = this.crewFiredAgo < SPOTTING.firedFor;
        s.alert = alert;
        s.driving = drives(i) && g.moving;
        g.spot = Math.min(1, g.spot + spotRate(s, this.tuning.spot) * dt);
      } else if (!g.sees) {
        g.spot = Math.max(0, g.spot - SPOTTING.forget * dt);
      }
      if (g.sees && g.spot >= 1) {
        g.blind = 0;
        if (!g.tracking) {
          g.tracking = true;
          g.ready = spec.layFirst * this.tuning.react;
          g.shots = 0;
        }
      } else if (g.tracking) {
        g.blind += dt;
        if (g.blind >= spec.loseAfter) g.tracking = false;
      }
      if (trucks) this.watchConvoy(i, g, spec, dt, trucks, alert);
      else g.convoyTracking = false;
      const route = routeOf(i);
      if (route) {
        // A one-way route's end is where it halts for good (F5.9).
        let moving = !g.tracking && !g.convoyTracking && !g.held && !g.engaged && !(route.oneWay && g.d >= routeLength(route) - 0.01);
        // Tanks are solid (docs/tank-collisions.md): it waits while the crew's tank stands in its way.
        const next = moving ? wrapRoute(route, g.d + ENEMY_TANK.speed * dt) : g.d;
        if (moving && this.crewInWay(i, g.d, next, g.off, tank)) moving = false;
        if (moving !== g.moving) {
          g.moving = moving;
          this.version++;
        }
        if (moving) g.d = next;
      }
      if (!g.tracking && !g.convoyTracking) continue;
      g.ready -= dt;
      if (g.ready > 0) continue;
      // A gun fires on a truck it sees before the tank; a tank on the tank before a truck (F5.8).
      const onTank = g.tracking && g.sees;
      const onTruck = g.convoyTracking && g.truck >= 0 && trucks !== undefined;
      if (onTruck && (!onTank || prefersConvoy(i))) out.push(this.fireAtTruck(i, trucks[g.truck], g.truck));
      else if (onTank) out.push(this.fire(i, tank));
      else continue;
      g.ready = spec.reload * this.tuning.react;
    }
    this.stepColumn(dt);
    return out.length;
  }

  /**
   * The column on its road (F5.10, src/sim/column.ts): a vehicle that has
   * the crew's tank springs the ambush; then the column drives on, a tank
   * halting while it has the crew's tank, the lorries running for it.
   */
  private stepColumn(dt: number): void {
    if (!this.groupOn('column')) return;
    for (let i = FIRST_COLUMN; i < FIRST_HILL; i++) if (this.guns[i].alive && this.guns[i].tracking) this.spring();
    const list = this.column;
    list.length = 0;
    for (let i = FIRST_COLUMN; i < FIRST_HILL; i++) list.push(this.guns[i]);
    if (stepColumn(list, dt, this.sprung)) this.version++;
  }

  /**
   * Enemy `i` spots, takes and loses the convoy (F5.8) as it does the tank:
   * seeing a truck builds up to spotting the convoy at the same rates (the
   * trucks never fire); once spotted it lays on it, taking layFirst if it
   * had nothing laid or goes for the convoy first; out of sight loseAfter,
   * it loses it.
   */
  private watchConvoy(
    i: number,
    g: EnemyGunState,
    spec: EnemySpec,
    dt: number,
    trucks: readonly Readonly<TruckTarget>[],
    alert: boolean,
  ): void {
    const k = g.truck;
    if (k >= 0 && !trucks[k]?.alive) g.truck = -1;
    if (g.truck >= 0 && g.convoySpot < 1) {
      const t = trucks[g.truck];
      const s = this.situation;
      gunNear(i, t.x, t.z, this.at, g.d);
      s.range = Math.hypot(t.x - this.at[0], t.z - this.at[1]);
      s.view = 'full';
      s.moving = Math.abs(t.speed) > SPOTTING.movingSpeed;
      s.fired = false;
      s.alert = alert;
      s.driving = i >= FIRST_TANK && g.moving;
      g.convoySpot = Math.min(1, g.convoySpot + spotRate(s, this.tuning.spot) * dt);
    } else if (g.truck < 0) {
      g.convoySpot = Math.max(0, g.convoySpot - SPOTTING.forget * dt);
    }
    if (g.truck >= 0 && g.convoySpot >= 1) {
      g.convoyBlind = 0;
      if (!g.convoyTracking) {
        g.convoyTracking = true;
        const lay = spec.layFirst * this.tuning.react;
        if (!g.tracking) g.ready = lay;
        else if (prefersConvoy(i)) g.ready = Math.max(g.ready, lay);
      }
    } else if (g.convoyTracking) {
      g.convoyBlind += dt;
      if (g.convoyBlind >= spec.loseAfter) g.convoyTracking = false;
    }
  }

  /** Enemy `i` fires at truck `k` of the convoy now (F5.8; the tests call it too): where the shell goes and whether it hits. */
  fireAtTruck(i: number, truck: Readonly<TruckTarget>, k: number): EnemyShot {
    const g = this.guns[i];
    if (g.laidOn !== k) g.shots = 0;
    g.laidOn = k;
    const shot = resolveShot(i, truck, g.shots, this.random, g.d, { aim: this.tuning.aim, truck: true });
    shot.truck = k;
    g.shots++;
    g.revealed = true;
    this.truckShots++;
    if (shot.hit) this.truckHits++;
    this.version++;
    return shot;
  }

  /**
   * Gun `i` fires at the tank now (the tests call it too): where the shell
   * goes and whether it hits. It aims at what it last saw of the tank, or
   * at `view` (the tests' fireNow: the whole tank, seeing it or not).
   */
  fire(i: number, tank: Readonly<TankTarget>, view: TankView = this.guns[i].view): EnemyShot {
    const g = this.guns[i];
    // Shifting from a truck to the tank, the layer starts afresh (F5.8).
    if (g.laidOn >= 0) g.shots = 0;
    g.laidOn = -1;
    const shot = resolveShot(i, tank, g.shots, this.random, g.d, { aim: this.tuning.aim, box: this.tuning.box, view, off: g.off });
    g.shots++;
    g.revealed = true;
    this.shotsFired++;
    if (shot.hit) {
      this.hits++;
      this.version++;
    }
    return shot;
  }
}

/** The spread of an enemy's `shots`th shot on a sighting (0 first) at `range` m on a tank moving `speed` m/s, m (one standard deviation); `aim` (F3.10) scales its laying error and dispersion. */
export function shotSpread(shots: number, range: number, speed: number, spec: EnemySpec = ENEMY_GUN, aim = 1): number {
  const lay = spec.layError[Math.min(shots, spec.layError.length - 1)];
  const mils = aim * Math.hypot(spec.dispersion, lay);
  const moved = Math.abs(speed) * (range / spec.muzzleSpeed);
  return Math.hypot((range * mils) / 1000, moved * spec.leadError);
}

/** How a shot is tuned (F3.10): the aim and the tank's size (CombatTuning), and what of the tank the gun sees. */
export interface ShotOptions {
  aim?: number;
  box?: number;
  view?: TankView;
  /** A column vehicle's way off the road, m (F5.10). */
  off?: number;
  /** The target is one of the convoy's trucks (F5.8): a plain box TRUCK's size, no turret, seen whole. */
  truck?: boolean;
}

/**
 * Where enemy `i`'s shell goes (a tank's `along` m along its route), fired
 * at the tank as it is now. The shell
 * flies range / muzzleSpeed; the tank moves on meanwhile and the gun leads
 * it by `lead` of that. Its errors across and up (shotSpread) put it on the
 * tank (inside its silhouette as the gun sees it: the hull front, side or
 * between, and the turret over it) or past it: low, it strikes the ground
 * short; high or wide, it lands well beyond. Seeing only the turret over
 * cover (hull down, F3.10), the gun aims at the turret, and a shell low of
 * it strikes the cover short.
 */
export function resolveShot(
  i: number,
  tank: Readonly<TankTarget>,
  shots: number,
  random: () => number,
  along = 0,
  opts: ShotOptions = {},
): EnemyShot {
  return fallOfShot(i, muzzleNear(i, tank.x, tank.z, [0, 0, 0], along, opts.off ?? 0), specOf(i), tank, shots, random, opts);
}

/**
 * Where a shell fired from `from` with `spec`'s laying and spread goes at
 * the tank as it is now (resolveShot's sums, for any gun: F5.20's AI tanks
 * fire through it too). `gun` is only carried into the record.
 */
export function fallOfShot(
  gun: number,
  from: Vec3,
  spec: Readonly<EnemySpec>,
  tank: Readonly<TankTarget>,
  shots: number,
  random: () => number,
  opts: ShotOptions = {},
): EnemyShot {
  const i = gun;
  const truck = opts.truck === true;
  const box = truck ? 1 : (opts.box ?? 1);
  const turretOnly = !truck && opts.view === 'turret';
  const dx0 = tank.x - from[0];
  const dz0 = tank.z - from[2];
  const range = Math.hypot(dx0, dz0);
  const flight = range / spec.muzzleSpeed;
  // Where the tank will be when the shell gets there, and where the gun aims.
  const vx = -Math.sin(tank.heading) * tank.speed;
  const vz = -Math.cos(tank.heading) * tank.speed;
  const ax = tank.x + vx * flight;
  const az = tank.z + vz * flight;
  const aimX = tank.x + vx * flight * spec.lead;
  const aimZ = tank.z + vz * flight * spec.lead;
  // Along the line of fire and across it (to its right).
  const dx = ax - from[0];
  const dz = az - from[2];
  const d = Math.hypot(dx, dz) || 1;
  const ux = dx / d;
  const uz = dz / d;
  const rx = -uz;
  const rz = ux;
  const spread = shotSpread(shots, range, tank.speed, spec, opts.aim ?? 1);
  const across = (aimX - ax) * rx + (aimZ - az) * rz + normal(random) * spread;
  const up = normal(random) * spread;
  // The tank as the gun sees it, `box` times its size: the hull's half width (its front, its side or between), the turret's, and their tops.
  const rel = Math.atan2(-Math.sin(tank.heading), -Math.cos(tank.heading)) - Math.atan2(ux, uz);
  const width = truck ? TRUCK.width : TANK_SILHOUETTE.width;
  const length = truck ? TRUCK.length : TANK_SILHOUETTE.length;
  const half = 0.5 * box * (Math.abs(Math.cos(rel)) * width + Math.abs(Math.sin(rel)) * length);
  const turretHalf = truck ? 0 : 0.5 * box * TANK_SILHOUETTE.turret;
  // A truck is one box to its tilt's top: its "hull" is all of it.
  const top = box * (truck ? TRUCK.height : TANK_SILHOUETTE.height);
  const hullTop = truck ? top : box * DAMAGE.hullTop;
  // Where it struck, up from the ground: aimed at the middle of what it sees.
  const h = (turretOnly ? (hullTop + top) / 2 : top / 2) + up;
  const onTurret = h > hullTop && h <= top && Math.abs(across) <= turretHalf;
  const onHull = !turretOnly && h >= 0 && h <= hullTop && Math.abs(across) <= half;
  const hit = onTurret || onHull;
  const ground = groundHeight(ax, az);
  const to: Vec3 = [0, 0, 0];
  if (hit) {
    // On the near face of the tank, at the height on the true-sized tank (the damage model's zones go by it).
    const near = Math.min(half, 1.4);
    to[0] = ax + rx * across - ux * near;
    to[2] = az + rz * across - uz * near;
    to[1] = ground + h / box;
  } else {
    // Low: into the ground (or the cover) short, nearer the lower it went. High or wide: on past, landing well beyond.
    const floor = turretOnly ? hullTop : 0;
    const short = h < floor ? Math.min(40, Math.max(4, (floor - h) * 15)) : -120;
    to[0] = ax + rx * across - ux * short;
    to[2] = az + rz * across - uz * short;
    to[1] = groundHeight(to[0], to[2]);
  }
  const travelled = Math.hypot(to[0] - from[0], to[2] - from[2]);
  return {
    gun: i,
    from,
    to,
    hit,
    flight: travelled / spec.muzzleSpeed,
    clock: clockTo(tank.heading, from[0] - tank.x, from[2] - tank.z),
    range,
  };
}

/**
 * The battery's state as both pages share it (the `enemy` event): whether
 * any enemy is there, which are there and alive, the tanks' places on their
 * routes and whether they are driving on, and the hits taken.
 */
export interface EnemyShared {
  on: boolean;
  present: boolean[];
  alive: boolean[];
  d: number[];
  moving: boolean[];
  /** The column (F5.10): each vehicle pulling round a stopped one, and whether the ambush is sprung. */
  pass: boolean[];
  sprung: boolean;
  /** Where each gun is dug in (F5.7b): 0 its first place, k its k-th other. */
  places: number[];
  hits: number;
  shots: number;
  v: number;
}

/** An empty shared state: nothing there. */
export function noEnemies(): EnemyShared {
  return {
    on: false,
    present: Array.from({ length: ENEMY_COUNT }, () => false),
    alive: Array.from({ length: ENEMY_COUNT }, () => true),
    d: Array.from({ length: ENEMY_COUNT }, () => 0),
    moving: Array.from({ length: ENEMY_COUNT }, () => false),
    pass: Array.from({ length: ENEMY_COUNT }, () => false),
    sprung: false,
    places: Array.from({ length: FIRST_TANK }, () => 0),
    hits: 0,
    shots: 0,
    v: 0,
  };
}

/** The battery's shared state, into `out`. */
export function sharedOf(b: EnemyBattery, out: EnemyShared): EnemyShared {
  out.on = b.on;
  out.present.length = 0;
  out.alive.length = 0;
  out.d.length = 0;
  out.moving.length = 0;
  out.pass.length = 0;
  for (const g of b.guns) {
    out.present.push(g.present);
    out.alive.push(g.alive);
    out.d.push(Math.round(g.d * 100) / 100);
    out.moving.push(g.moving);
    out.pass.push(g.pass);
  }
  out.sprung = b.sprung;
  out.places.length = 0;
  for (const k of gunPlacesNow()) out.places.push(k);
  out.hits = b.hits;
  out.shots = b.shotsFired;
  out.v = b.version;
  return out;
}

/** Whether a group is there in a shared state. */
export function sharedGroupOn(s: Readonly<EnemyShared>, group: EnemyGroup): boolean {
  return s.present.some((p, i) => p && groupOf(i) === group);
}

/** Read the `enemy` event's state, or null if it is malformed. A message from before F3.3 has the guns only, there while `on`. */
export function parseShared(raw: unknown): EnemyShared | null {
  const e = raw as Partial<Record<keyof EnemyShared, unknown>>;
  if (typeof e?.on !== 'boolean' || !Array.isArray(e.alive) || typeof e.hits !== 'number' || typeof e.v !== 'number') return null;
  const list = (v: unknown) => (Array.isArray(v) ? (v as unknown[]) : []);
  const present = list(e.present);
  const d = list(e.d);
  const moving = list(e.moving);
  const pass = list(e.pass);
  const places = list(e.places);
  const on = e.on;
  return {
    on,
    present: Array.from({ length: ENEMY_COUNT }, (_, i) => (Array.isArray(e.present) ? present[i] === true : on && i < FIRST_TANK)),
    alive: Array.from({ length: ENEMY_COUNT }, (_, i) => (e.alive as unknown[])[i] !== false),
    d: Array.from({ length: ENEMY_COUNT }, (_, i) => (typeof d[i] === 'number' && Number.isFinite(d[i]) ? (d[i] as number) : 0)),
    moving: Array.from({ length: ENEMY_COUNT }, (_, i) => moving[i] === true),
    pass: Array.from({ length: ENEMY_COUNT }, (_, i) => pass[i] === true),
    sprung: (e as { sprung?: unknown }).sprung === true,
    // A message from before F5.7b has every gun at its first place.
    places: Array.from({ length: FIRST_TANK }, (_, i) => {
      const k = places[i];
      return typeof k === 'number' && Number.isInteger(k) && k > 0 && k < gunPlaceCount(i) ? k : 0;
    }),
    hits: e.hits,
    shots: typeof e.shots === 'number' ? e.shots : 0,
    v: e.v,
  };
}

/** Read an `enemy-shot` event, or null if it is malformed. */
export function parseShot(raw: unknown): EnemyShot | null {
  const e = raw as Record<string, unknown>;
  const vec = (v: unknown): v is Vec3 => Array.isArray(v) && v.length === 3 && v.every((n) => typeof n === 'number' && Number.isFinite(n));
  if (
    typeof e?.gun !== 'number' ||
    !Number.isInteger(e.gun) ||
    e.gun < 0 ||
    e.gun >= ENEMY_COUNT ||
    !vec(e.from) ||
    !vec(e.to) ||
    typeof e.hit !== 'boolean' ||
    typeof e.flight !== 'number'
  )
    return null;
  return {
    gun: e.gun,
    from: e.from,
    to: e.to,
    hit: e.hit,
    flight: Math.max(0, Math.min(5, e.flight)),
    clock: typeof e.clock === 'number' ? e.clock : 12,
    range: typeof e.range === 'number' ? e.range : 0,
    damage: e.hit && typeof e.truck !== 'number' ? (parseHit(e.damage) ?? undefined) : undefined,
    truck: typeof e.truck === 'number' && Number.isInteger(e.truck) && e.truck >= 0 ? e.truck : undefined,
  };
}

/** One line for the menu, for the guns or the tanks. */
export function batteryLine(s: Readonly<EnemyShared>, group: EnemyGroup = 'guns'): string {
  const word = group === 'guns' ? 'guns' : group === 'tanks' ? 'tanks' : 'vehicles';
  // Guns dug in elsewhere than their first places (F5.7b) say where: "at places 3, 1, 2".
  const where = group === 'guns' && s.places.some((k) => k > 0) ? `. Guns at places ${s.places.map((k) => k + 1).join(', ')}` : '';
  if (!sharedGroupOn(s, group)) return `Enemy ${word} off${where}`;
  let count = 0;
  let alive = 0;
  s.present.forEach((p, i) => {
    if (!p || groupOf(i) !== group) return;
    count++;
    if (s.alive[i]) alive++;
  });
  if (alive === 0) return `All ${count} ${word} knocked out. Hits taken ${s.hits}${where}`;
  return `${alive} of ${count} ${word} in action, ${count - alive} knocked out. Hits taken ${s.hits} of ${s.shots} shots${where}`;
}
