/**
 * Which of the tank's own triangles the lens pictures can leave out
 * (docs/gunsight.md "Less for the GPU"): the cabin's insides. Every lens
 * camera looks out from above the hull roof or past the gun's mantlet, so
 * the cabin's walls hide what is inside them, but the GPU still has to
 * shade every vertex of the hull's mesh before the depth test throws its
 * pixels away: 36k of the 121k triangles John's periscope drew on the
 * convoy road (2026-12-22). Engine-free, so the tests can check it.
 */
import { frontAt, HULL, TURRET } from './cabin.js';

/** A point in a mesh's own space: is it inside the cabin, where no lens can see it? */
export type InsideTest = (x: number, y: number, z: number) => boolean;

/** How far past an inner face a point still counts as on it, m: the faces themselves are inside. */
const EDGE = 0.005;

/** Inside the hull (hull space): within the walls' inner faces, under the roof's underside, behind the front armour. */
export function insideHull(x: number, y: number, z: number): boolean {
  return Math.abs(x) <= HULL.halfWidth + EDGE && y <= HULL.roof + EDGE && z <= HULL.rear + EDGE && z >= frontAt(y) - EDGE;
}

/**
 * How far from the turret's middle its insides are taken to reach above the
 * hull roof, m. The cast turret is rounded and narrows to the ring at its
 * foot (its outside is 92 cm out just over the roof), so no box inside its
 * outer faces will do; a cylinder this narrow stays inside the walls all the
 * way up (checked headless: the lens pictures are unchanged).
 */
const TURRET_INSIDE_RADIUS = 0.85;

/**
 * Inside the turret (turret space): under the hull roof within the ring (the
 * basket, inside the hull whichever way the turret faces), or above it within
 * `TURRET_INSIDE_RADIUS` of its middle and under the turret roof.
 */
export function insideTurret(x: number, y: number, z: number): boolean {
  const across = x * x + z * z;
  if (y <= HULL.roof + EDGE) return across <= (TURRET.ringRadius + EDGE) ** 2;
  return across <= TURRET_INSIDE_RADIUS ** 2 && y <= TURRET.roof + EDGE;
}

/**
 * The vertex indices of the triangles a lens can see: every triangle not
 * wholly `inside`. `position` is x, y, z for each vertex; `index` lists three
 * vertices a triangle, or null when each three vertices in turn make one.
 */
export function outsideTriangles(position: ArrayLike<number>, index: ArrayLike<number> | null, inside: InsideTest): Uint32Array {
  const count = index ? index.length : position.length / 3;
  const out = new Uint32Array(count);
  let kept = 0;
  for (let t = 0; t + 2 < count; t += 3) {
    let hidden = true;
    for (let k = 0; k < 3 && hidden; k++) {
      const v = 3 * (index ? index[t + k] : t + k);
      hidden = inside(position[v], position[v + 1], position[v + 2]);
    }
    if (hidden) continue;
    for (let k = 0; k < 3; k++) out[kept++] = index ? index[t + k] : t + k;
  }
  return out.slice(0, kept);
}
