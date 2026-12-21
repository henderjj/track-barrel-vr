/**
 * Tanks are solid (John's note and pick, 2026-12-20, docs/tank-collisions.md):
 * the crew's tank, the AI tanks, the enemies' tanks, guns and lorries, the
 * convoy's trucks and the wrecks they leave stop against each other as the
 * tank stops against a wall, and nobody is hurt. A flag's mast, a sign or
 * smoke stays something to drive through.
 *
 * Each solid is a rectangle seen from above (`Hull2`). The crew's drive
 * (src/sim/tank-drive.ts) eases into a soft stop against the solids the host
 * gathered this frame (`gatherSolids`), as against a wall; the AI tanks,
 * the troop, the enemies on their routes and the convoy's trucks each
 * refuse a move that would bring them nearer than `CONTACT.margin` to
 * another hull (`moveBlocked`), so they wait, back off or go round as they
 * already do for walls. A move that opens the gap is always allowed, so
 * two tanks placed overlapping (a test, a reset) can part.
 *
 * Engine-free and allocation-free in the step: the solids live in a fixed
 * pool, filled by sources registered once.
 */

import type { Obstacle } from './maps/map-def.js';
import { OUTLINE_EXTENT } from './exterior.js';

/** A hull seen from above: its point (x, z), heading (rad, 0 facing -Z, as the tank's), half its width, and how far its nose and tail stand ahead of and behind the point, m. */
export interface Hull2 {
  x: number;
  z: number;
  heading: number;
  halfWidth: number;
  front: number;
  rear: number;
}

export const CONTACT = {
  /** The AI's movers stop this far from another hull, m: their trucks' and tanks' bumpers just short of touching. */
  margin: 0.3,
  /** The most solids the host tracks at once: 10 fight tanks, 4 base guns, 3 troop, 14 enemies, 4 trucks, their wrecks. */
  max: 64,
} as const;

/** The crew's tank as a solid: its footprint (tracks, sponsons, nose and rear plate), about the hull's origin. */
export const CREW_HULL = { halfWidth: OUTLINE_EXTENT.halfWidth, front: -OUTLINE_EXTENT.front, rear: OUTLINE_EXTENT.rear } as const;
/** An AI-driven Sherman or enemy tank (ally-tank and enemy-tank models, src/sim/enemy-tanks.ts ENEMY_TANK), centred, m. */
export const AI_HULL = { halfWidth: 1.45, front: 2.95, rear: 2.95 } as const;
/** A column lorry (src/sim/column.ts COLUMN_TRUCK) or a convoy truck, centred, m. */
export const TRUCK_HULL = { halfWidth: 1.15, front: 3.2, rear: 3.2 } as const;
/** An anti-tank gun: its shield and trails, centred, m. */
export const GUN_HULL = { halfWidth: 1.3, front: 1.0, rear: 3.1 } as const;

/**
 * The gap between two hulls, m: positive, at least that far apart; negative,
 * overlapping by about that much. The separating-axis test over both
 * rectangles' sides: the largest gap along any of the four axes.
 */
export function hullGap(a: Readonly<Hull2>, b: Readonly<Hull2>): number {
  return gapBetween(a.x, a.z, a.heading, a.halfWidth, a.front, a.rear, b.x, b.z, b.heading, b.halfWidth, b.front, b.rear);
}

/** hullGap with the hulls' numbers given one by one (no objects in the hot loops). */
export function gapBetween(
  ax: number,
  az: number,
  ah: number,
  aw: number,
  af: number,
  ar: number,
  bx: number,
  bz: number,
  bh: number,
  bw: number,
  bf: number,
  br: number,
): number {
  // Each one's forward (-sin h, -cos h) and right (cos h, -sin h), and its middle along its length.
  const afx = -Math.sin(ah);
  const afz = -Math.cos(ah);
  const bfx = -Math.sin(bh);
  const bfz = -Math.cos(bh);
  const al = (af + ar) / 2;
  const bl = (bf + br) / 2;
  const acx = ax + afx * ((af - ar) / 2);
  const acz = az + afz * ((af - ar) / 2);
  const dx = bx + bfx * ((bf - br) / 2) - acx;
  const dz = bz + bfz * ((bf - br) / 2) - acz;
  // The four axes: a's forward and right, b's forward and right (right = (-f.z, f.x) turned a quarter).
  const ff = Math.abs(afx * bfx + afz * bfz);
  const fr = Math.abs(afx * -bfz + afz * bfx);
  // a's forward: a reaches al; b reaches bl·|bf·af| + bw·|br·af|.
  let gap = Math.abs(dx * afx + dz * afz) - al - (bl * ff + bw * fr);
  // a's right (-afz, afx): a reaches aw; b's forward on it is fr, its right on it ff.
  gap = Math.max(gap, Math.abs(-dx * afz + dz * afx) - aw - (bl * fr + bw * ff));
  // b's forward.
  gap = Math.max(gap, Math.abs(dx * bfx + dz * bfz) - bl - (al * ff + aw * fr));
  // b's right.
  gap = Math.max(gap, Math.abs(-dx * bfz + dz * bfx) - bw - (al * fr + aw * ff));
  return gap;
}

/**
 * Whether a mover going from its pose now to (nx, nz, nh) must stop for a
 * hull: it would come nearer than CONTACT.margin to it, and nearer than it
 * is now (so a pair already too close can always part).
 */
export function moveBlocked(
  x: number,
  z: number,
  h: number,
  nx: number,
  nz: number,
  nh: number,
  w: number,
  f: number,
  r: number,
  o: Readonly<Hull2>,
): boolean {
  const after = gapBetween(nx, nz, nh, w, f, r, o.x, o.z, o.heading, o.halfWidth, o.front, o.rear);
  if (after >= CONTACT.margin) return false;
  return after < gapBetween(x, z, h, w, f, r, o.x, o.z, o.heading, o.halfWidth, o.front, o.rear) - 1e-6;
}

/**
 * The solids the host gathered this frame, `solidCount()` of them from the
 * start of `SOLIDS`, and each as a box obstacle (`SOLID_BOXES`) for the
 * crew's drive, which meets them as it meets a wall.
 */
export const SOLIDS: Hull2[] = Array.from({ length: CONTACT.max }, () => ({ x: 0, z: 0, heading: 0, halfWidth: 0, front: 0, rear: 0 }));
export const SOLID_BOXES: Obstacle[] = Array.from({ length: CONTACT.max }, () => ({
  kind: 'wall' as const,
  x: 0,
  z: 0,
  r: 0,
  hx: 0,
  hz: 0,
  yaw: 0,
  height: 2,
}));
let count = 0;

/** How many solids were gathered. */
export function solidCount(): number {
  return count;
}

/** Add a solid to this frame's (sources call it from inside gatherSolids). */
export function addSolid(x: number, z: number, heading: number, shape: Readonly<Pick<Hull2, 'halfWidth' | 'front' | 'rear'>>): void {
  if (count >= CONTACT.max) return;
  const s = SOLIDS[count];
  s.x = x;
  s.z = z;
  s.heading = heading;
  s.halfWidth = shape.halfWidth;
  s.front = shape.front;
  s.rear = shape.rear;
  // The box: its middle along its length, its half sizes, turned as the hull (an obstacle's yaw turns as Three.js does about +Y, as the heading).
  const b = SOLID_BOXES[count];
  const along = (shape.front - shape.rear) / 2;
  b.x = x - Math.sin(heading) * along;
  b.z = z - Math.cos(heading) * along;
  b.hx = shape.halfWidth;
  b.hz = (shape.front + shape.rear) / 2;
  b.yaw = heading;
  b.r = Math.sqrt(b.hx * b.hx + b.hz * b.hz);
  count++;
}

/** Something on the host whose movers or wrecks are solid: it adds each with addSolid. */
export type SolidSource = () => void;
const sources: SolidSource[] = [];

/** Register a source of solids (a system's init); returns its removal (for cleanupFuncs). */
export function addSolidSource(source: SolidSource): () => void {
  sources.push(source);
  return () => {
    const i = sources.indexOf(source);
    if (i >= 0) sources.splice(i, 1);
  };
}

/** Gather this frame's solids from every source (the host's drive, before it steps the crew's tank). */
export function gatherSolids(): number {
  count = 0;
  for (let i = 0; i < sources.length; i++) sources[i]();
  return count;
}

/** Forget every solid (tests; a page that isn't the host). */
export function clearSolids(): void {
  count = 0;
}
