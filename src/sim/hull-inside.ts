/**
 * The crew's tank's inside, where nothing from the world outside may show:
 * the hull's cabin between its walls, nose, glacis, hood, roof and the
 * engine bulkhead, and the turret's inside above it, which turns with the
 * turret. Things the tank drives through (a flag's mast, a sign's post,
 * smoke, another tank until tanks are solid) are cut away inside it, so
 * the crew never sees them in the cabin while the parts outside the armour
 * still show (John's note, 2026-12-20; docs/hull-inside.md).
 *
 * Hull space, as src/sim/cabin.ts. Engine-free, so it is unit tested; the
 * shader that cuts (src/systems/hull-clip.ts) is built from these numbers
 * and `HULL_INSIDE_GLSL`, which does the same sums.
 */

import { GLACIS, HULL, TURRET } from './cabin.js';
import { TURRET_INSIDE_ROUNDING } from './exterior.js';

/**
 * How far past the inside walls' faces the cut reaches, into the armour, m:
 * so the cut's edge is behind the wall's face, never on it (the walls are
 * 8 cm thick, so it never reaches the outside).
 */
export const CUT_INTO_WALL = 0.02;

/** The cut volume's sizes, hull space, m. */
export const HULL_INSIDE = {
  /** The hull's cabin: x = ±halfWidth, from the floor plate's top (less the margin) to the roof's underside, back to the bulkhead. */
  halfWidth: HULL.halfWidth + CUT_INTO_WALL,
  floor: -CUT_INTO_WALL,
  roof: HULL.roof + CUT_INTO_WALL,
  rear: HULL.rear + CUT_INTO_WALL,
  /** The front: the nose plate up to noseTop, the glacis up to hoodBottom, then the hood's face; cut this much further forward. */
  nose: HULL.front - CUT_INTO_WALL,
  noseTop: GLACIS.noseTop,
  hoodBottom: GLACIS.hoodBottom,
  hood: GLACIS.face - CUT_INTO_WALL,
  /** The turret's inside: its middle (hull z), half its width inside the walls, its corners' and roof edges' rounding, and its roof's underside. */
  turretZ: TURRET.z,
  turretHalf: TURRET.halfWidth - HULL.wall + CUT_INTO_WALL,
  turretRound: TURRET_INSIDE_ROUNDING,
  turretRoof: TURRET.roof + CUT_INTO_WALL,
  /** The turret's inside counts from the hull roof's underside up: below it is the hull's cabin (and the sponsons, which are closed). */
  turretFoot: HULL.roof,
} as const;

/** The hull's front inside at height `y`: the nose, the glacis or the hood (cabin.ts frontAt), less the margin, hull z. */
export function insideFront(y: number): number {
  const h = HULL_INSIDE;
  if (y <= h.noseTop) return h.nose;
  if (y >= h.hoodBottom) return h.hood;
  return h.nose + ((y - h.noseTop) / (h.hoodBottom - h.noseTop)) * (h.hood - h.nose);
}

/**
 * Whether the hull-space point (x, y, z) is inside the crew's tank, with
 * the turret turned `turretYaw` (seating.turretYaw): what the cut hides.
 */
export function insideHull(x: number, y: number, z: number, turretYaw: number): boolean {
  return insideTurnedHull(x, y, z, Math.cos(turretYaw), Math.sin(turretYaw));
}

/** As insideHull, with the turret's turn as its cosine and sine (as the shader gets it). */
export function insideTurnedHull(x: number, y: number, z: number, cos: number, sin: number): boolean {
  const h = HULL_INSIDE;
  if (y > h.floor && y < h.roof && Math.abs(x) < h.halfWidth && z < h.rear && z > insideFront(y)) return true;
  if (y < h.turretFoot || y > h.turretRoof) return false;
  // Into turret space (cabin.ts hullToSeat), then a box rounded on every edge.
  const dz = z - h.turretZ;
  const tx = x * cos - dz * sin;
  const tz = x * sin + dz * cos;
  const r = h.turretRound;
  // The box's half height: from the foot (well below, the hull's inside carries on there) to the roof.
  const half = (h.turretRoof - h.turretFoot) / 2 + r;
  const my = h.turretRoof - half;
  const qx = Math.abs(tx) - (h.turretHalf - r);
  const qy = Math.abs(y - my) - (half - r);
  const qz = Math.abs(tz) - (h.turretHalf - r);
  const ox = Math.max(qx, 0);
  const oy = Math.max(qy, 0);
  const oz = Math.max(qz, 0);
  return Math.sqrt(ox * ox + oy * oy + oz * oz) + Math.min(Math.max(qx, Math.max(qy, qz)), 0) - r < 0;
}

/** A number as a GLSL float literal. */
const f = (n: number) => {
  const s = String(Math.round(n * 1e5) / 1e5);
  return s.includes('.') || s.includes('e') ? s : `${s}.0`;
};

/**
 * GLSL for `insideTurnedHull`: `bool hullInside(vec3 p, vec2 turn)`, with
 * `turn` the turret's (cos, sin). The same sums, so the unit tests of the
 * one stand for the other (test/hull-inside.test.ts checks they match).
 */
export function hullInsideGlsl(): string {
  const h = HULL_INSIDE;
  const r = h.turretRound;
  const half = (h.turretRoof - h.turretFoot) / 2 + r;
  const my = h.turretRoof - half;
  return `
bool hullInside(vec3 p, vec2 turn) {
  if (p.y > ${f(h.floor)} && p.y < ${f(h.roof)} && abs(p.x) < ${f(h.halfWidth)} && p.z < ${f(h.rear)}) {
    float k = clamp((p.y - ${f(h.noseTop)}) / ${f(h.hoodBottom - h.noseTop)}, 0.0, 1.0);
    if (p.z > ${f(h.nose)} + k * ${f(h.hood - h.nose)}) return true;
  }
  if (p.y < ${f(h.turretFoot)} || p.y > ${f(h.turretRoof)}) return false;
  float dz = p.z - ${f(h.turretZ)};
  vec3 q = abs(vec3(p.x * turn.x - dz * turn.y, p.y - ${f(my)}, p.x * turn.y + dz * turn.x))
    - vec3(${f(h.turretHalf - r)}, ${f(half - r)}, ${f(h.turretHalf - r)});
  return length(max(q, 0.0)) + min(max(q.x, max(q.y, q.z)), 0.0) - ${f(r)} < 0.0;
}
`;
}
