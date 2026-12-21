/**
 * The sun and the soft shadows under things on the ground (docs/sun.md):
 * the numbers both the systems and the tests use. Engine-free.
 *
 * The sun is one directional light turned with the ground, so it stays put
 * in the sky as the tank turns (the tank stays at the origin). It lights
 * everything outside; inside the cabin the shader drops it (the armour casts
 * no real-time shadow), so the cabin keeps its own light.
 *
 * Under each tank, truck and gun lies a blob shadow: a dark soft patch on
 * the ground, stretched to the vehicle's footprint and pushed a little away
 * from the sun. All of them are one instanced mesh, one draw call.
 */

import { GROUND_Y } from './cabin.js';

/** A map's sun (MapLook.sun): its colour (0xrrggbb), strength, where it shines from and the sky light's strength beside it. */
export interface SunLook {
  color: number;
  /** The directional light's intensity. */
  intensity: number;
  /** Towards the sun from the ground, in the ground's frame (need not be unit length). */
  from: readonly [number, number, number];
  /** The sky's light (IBLGradient intensity) with the sun up; 1 with it off. */
  sky: number;
}

/** A summer afternoon's sun, warm and high in the south-west: the mock-up John saw (2026-12-20). */
export const SUMMER_SUN: SunLook = { color: 0xfff0d8, intensity: 2.0, from: [-50, 70, 35], sky: 0.75 };

/** The kinds of thing that lie on a blob shadow. */
export type BlobKind = 'own' | 'ally' | 'enemyTank' | 'truck' | 'gun' | 'remains';

/** A blob's footprint in its thing's own frame: half its width (x) and length (z), its middle's z and the ground's y, m. */
export interface BlobFootprint {
  halfX: number;
  halfZ: number;
  z: number;
  y: number;
}

/**
 * Each kind's footprint, from its model's bounds (docs/sun.md): the
 * tracks' or wheels' outline, without the gun barrel or a gun's trails.
 */
export const BLOB_FOOTPRINTS: Readonly<Record<BlobKind, BlobFootprint>> = {
  // The crew's Sherman: hull space, the tracks' bottoms at GROUND_Y.
  own: { halfX: 1.55, halfZ: 3.1, z: 0.2, y: GROUND_Y },
  ally: { halfX: 1.3, halfZ: 2.95, z: 0, y: 0 },
  enemyTank: { halfX: 1.4, halfZ: 3.0, z: 0, y: 0 },
  truck: { halfX: 1.1, halfZ: 3.1, z: 0, y: 0 },
  gun: { halfX: 1.2, halfZ: 1.5, z: -0.2, y: 0 },
  remains: { halfX: 1.5, halfZ: 2.8, z: 0, y: 0 },
};

export const BLOB = {
  /** The patch reaches this far past the footprint, m. */
  margin: 0.5,
  /** Lifted this far off the ground, m (the shader also pulls it towards the eye with distance, against flicker). */
  lift: 0.03,
  /** Pushed this far away from the sun, m. */
  away: 0.45,
  /** Rings out from the middle (fractions of the patch's half-size) and their darkness: the mock-up's radial gradient. */
  rings: [0, 0.62, 0.84, 1] as const,
  alphas: [0.75, 0.66, 0.4, 0] as const,
  /** Points round each ring. */
  segments: 24,
  /** How square the patch is: 2 an ellipse, higher a rounded box. */
  squareness: 3,
  /** At most this many blobs a frame. */
  capacity: 96,
} as const;

/** The blob's scale in x and z (its unit shape is ±1): the footprint plus the margin. */
export function blobScale(kind: BlobKind, out: [number, number]): [number, number] {
  const f = BLOB_FOOTPRINTS[kind];
  out[0] = f.halfX + BLOB.margin;
  out[1] = f.halfZ + BLOB.margin;
  return out;
}

/** Where on the ground the blob goes from its thing, (x, z) in the ground's frame: away from the sun along the ground. */
export function blobAway(from: readonly [number, number, number], out: [number, number]): [number, number] {
  const h = Math.sqrt(from[0] * from[0] + from[2] * from[2]);
  if (h < 1e-6) {
    out[0] = 0;
    out[1] = 0;
  } else {
    out[0] = (-from[0] / h) * BLOB.away;
    out[1] = (-from[2] / h) * BLOB.away;
  }
  return out;
}

/** A point on the unit squircle |x|^n + |z|^n = 1 at angle `a`. */
function squircle(a: number, n: number, out: [number, number]): void {
  const c = Math.cos(a);
  const s = Math.sin(a);
  out[0] = Math.sign(c) * Math.abs(c) ** (2 / n);
  out[1] = Math.sign(s) * Math.abs(s) ** (2 / n);
}

/** The blob's unit shape: rings of points round a middle, each with its darkness, as triangles (counter-clockwise seen from above). */
export function blobShape(): { positions: Float32Array; alphas: Float32Array; indices: Uint16Array } {
  const n = BLOB.segments;
  const rings = BLOB.rings.length;
  // The middle is one point; each other ring n points.
  const count = 1 + (rings - 1) * n;
  const positions = new Float32Array(count * 3);
  const alphas = new Float32Array(count);
  alphas[0] = BLOB.alphas[0];
  const p: [number, number] = [0, 0];
  for (let r = 1; r < rings; r++) {
    for (let k = 0; k < n; k++) {
      squircle((k / n) * Math.PI * 2, BLOB.squareness, p);
      const i = 1 + (r - 1) * n + k;
      positions[i * 3] = p[0] * BLOB.rings[r];
      positions[i * 3 + 2] = p[1] * BLOB.rings[r];
      alphas[i] = BLOB.alphas[r];
    }
  }
  const indices: number[] = [];
  for (let k = 0; k < n; k++) indices.push(0, 1 + ((k + 1) % n), 1 + k);
  for (let r = 1; r < rings - 1; r++) {
    const a = 1 + (r - 1) * n;
    const b = a + n;
    for (let k = 0; k < n; k++) {
      const k1 = (k + 1) % n;
      indices.push(a + k, a + k1, b + k1, a + k, b + k1, b + k);
    }
  }
  return { positions, alphas, indices: new Uint16Array(indices) };
}
