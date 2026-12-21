/**
 * Baked cabin shading (docs/cabin-bake.md): how much of each interior light
 * reaches each vertex of the hull's and the turret's insides past whatever
 * stands in the way, and how much of the sky's light the corners and
 * crevices let in. Worked out once by `npm run bake:cabin` (a ray caster in
 * the built game, src/bake/cabin-baker.ts) and shipped as
 * public/bake/cabin.bin; the game splits the two meshes' big faces as the
 * bake did and hands the shader one 4-byte attribute a vertex.
 *
 * The bake stores visibility (0 to 1), not light: the shader still works out
 * each light's pool per pixel as before (src/scene-assets/cabin-light.ts) and
 * multiplies it by the visibility, so the hatches and the lamps can be
 * switched and dimmed freely and one bake serves every combination.
 *
 * Only a light fixed to the same frame as the mesh is baked onto it: the
 * turret turns, so the turret's lights on the hull (and the hull's on the
 * basket) keep today's unshadowed pools. Engine-free.
 */

import { DRIVER_HATCH_ROUND, VISION_SLIT } from './cabin.js';
import { GUNNER_HATCH_ROUND } from './hatches.js';
import { INTERIOR_LIGHTS, type InteriorLight } from './interior.js';

export type BakeFrame = 'hull' | 'turret';

/** The meshes baked, by name (src/scene-assets/cabin.scene-asset.ts), and the frame each is fixed in. */
export const BAKED_MESHES: readonly { name: string; frame: BakeFrame }[] = [
  { name: 'Hull', frame: 'hull' },
  { name: 'Turret', frame: 'turret' },
];

/** Bytes a vertex: the sky's light let in (x), then up to three of the frame's lights (y, z, w). */
export const BAKE_CHANNELS = 4;

/**
 * Which channel of a `frame` mesh's bake holds `light`'s visibility: 1 to 3
 * for the frame's own lights, in INTERIOR_LIGHTS order, or 0 for a light
 * that isn't baked onto it (the other frame's: drawn unshadowed).
 */
export function bakeSlot(light: InteriorLight, frame: BakeFrame): number {
  if (light.frame !== frame) return 0;
  let slot = 0;
  for (const l of INTERIOR_LIGHTS) {
    if (l.frame !== frame) continue;
    slot++;
    if (l === light) return slot;
  }
  return 0;
}

/** The numbers the bake runs with. Changing any of them needs a re-bake (`npm run bake:cabin`). */
export const BAKE = {
  /** Rays from each vertex towards each light, spread over its opening or bulb: soft edges. */
  lightRays: 16,
  /** Rays over each vertex's half-sphere for the sky's light let in, and how far a ray looks for a blocker, m. */
  skyRays: 40,
  skyReach: 0.25,
  /** Rays start this far off the face, so they never hit the face they leave, m. */
  lift: 0.006,
  /** A ray stops this short of its light, so the lamp's own housing doesn't block it, m. */
  stopShort: 0.06,
  /** No edge is split shorter than this, m. */
  minEdge: 0.07,
  /** Every edge longer than this is split, so a big face can show a gradient, m. */
  maxEdge: 0.8,
  /**
   * A triangle is split where the bake at its middle or an edge's middle
   * differs from the corners' blend by more than this: for the sky's light
   * let in (corners darken gently, so it can be coarser), and for a light.
   */
  skyThreshold: 0.25,
  threshold: 0.2,
  /** Most triangles a baked mesh may end with: the splitting stops there. */
  maxTriangles: 30000,
} as const;

/** How far each light's rays spread round its point, m (x, y, z in its frame): its opening or its bulb. */
export function lightSpread(light: InteriorLight): readonly [number, number, number] {
  switch (light.id) {
    case 'driver-hatch':
      return [DRIVER_HATCH_ROUND.radius * 0.7, 0, DRIVER_HATCH_ROUND.radius * 0.7];
    case 'gunner-hatch':
      return [GUNNER_HATCH_ROUND.radius * 0.7, 0, GUNNER_HATCH_ROUND.radius * 0.7];
    case 'slit':
      return [VISION_SLIT.width / 2, VISION_SLIT.height / 2, 0];
    default:
      return [0.1, 0.02, 0.1];
  }
}

/**
 * The same `count` points on the unit square for every vertex, so
 * neighbouring vertices see the same pattern and the result is smooth, not
 * speckled: a 2-D Halton sequence (bases 2 and 3).
 */
export function samplePattern(count: number): Float32Array {
  const out = new Float32Array(count * 2);
  for (let i = 0; i < count; i++) {
    out[i * 2] = halton(i + 1, 2);
    out[i * 2 + 1] = halton(i + 1, 3);
  }
  return out;
}

function halton(index: number, base: number): number {
  let f = 1;
  let r = 0;
  let i = index;
  while (i > 0) {
    f /= base;
    r += f * (i % base);
    i = Math.floor(i / base);
  }
  return r;
}

/** One vertex attribute of a triangle list (not indexed): `itemSize` numbers a vertex. */
export interface SoupAttribute {
  name: string;
  itemSize: number;
  array: Float32Array;
}

/** A mesh's triangles, three vertices each, with its attributes; `position` is required. */
export interface TriangleSoup {
  attributes: SoupAttribute[];
}

/** A triangle's corners, for a split decision: x, y, z of each, in the mesh's own space. */
export type Corners = readonly [number, number, number, number, number, number, number, number, number];

/**
 * Split `soup`'s triangles in two across their longest edge, again and
 * again, wherever `split` says so. A triangle whose longest edge is under
 * `BAKE.minEdge` is never offered. Deterministic: the bake records each
 * answer and the game replays them (`bitWriter`, `bitReader`), so both end
 * with the same triangles in the same order.
 */
export function subdivide(soup: TriangleSoup, split: (corners: Corners) => boolean): TriangleSoup {
  const attrs = soup.attributes;
  const pos = attrs.find((a) => a.name === 'position');
  if (!pos) throw new Error('subdivide: no position');
  const posIndex = attrs.indexOf(pos);
  const stride = attrs.reduce((n, a) => n + a.itemSize, 0);
  const offsets: number[] = [];
  let o = 0;
  for (const a of attrs) {
    offsets.push(o);
    o += a.itemSize;
  }
  const out: number[] = [];
  const vertex = (i: number): Float32Array => {
    const v = new Float32Array(stride);
    attrs.forEach((a, k) => {
      for (let c = 0; c < a.itemSize; c++) v[offsets[k] + c] = a.array[i * a.itemSize + c];
    });
    return v;
  };
  const p = offsets[posIndex];
  const corners: [number, number, number, number, number, number, number, number, number] = [0, 0, 0, 0, 0, 0, 0, 0, 0];
  const stack: Float32Array[][] = [];
  const count = pos.array.length / 3;
  for (let t = 0; t < count; t += 3) {
    stack.push([vertex(t), vertex(t + 1), vertex(t + 2)]);
    while (stack.length > 0) {
      const tri = stack.pop()!;
      let longest = -1;
      let edge = 0;
      for (let e = 0; e < 3; e++) {
        const a = tri[e];
        const b = tri[(e + 1) % 3];
        const dx = a[p] - b[p];
        const dy = a[p + 1] - b[p + 1];
        const dz = a[p + 2] - b[p + 2];
        const l2 = dx * dx + dy * dy + dz * dz;
        if (l2 > longest) {
          longest = l2;
          edge = e;
        }
      }
      let cut = false;
      if (longest > BAKE.minEdge * BAKE.minEdge) {
        for (let k = 0; k < 3; k++) {
          corners[k * 3] = tri[k][p];
          corners[k * 3 + 1] = tri[k][p + 1];
          corners[k * 3 + 2] = tri[k][p + 2];
        }
        cut = split(corners);
      }
      if (!cut) {
        for (const v of tri) for (let c = 0; c < stride; c++) out.push(v[c]);
        continue;
      }
      const a = tri[edge];
      const b = tri[(edge + 1) % 3];
      const mid = new Float32Array(stride);
      for (let c = 0; c < stride; c++) mid[c] = (a[c] + b[c]) / 2;
      const first = tri.slice();
      first[(edge + 1) % 3] = mid;
      const second = tri.slice();
      second[edge] = mid;
      // Depth first, the first half before the second.
      stack.push(second, first);
    }
  }
  const vertices = out.length / stride;
  return {
    attributes: attrs.map((a, k) => {
      const array = new Float32Array(vertices * a.itemSize);
      for (let i = 0; i < vertices; i++) {
        for (let c = 0; c < a.itemSize; c++) array[i * a.itemSize + c] = out[i * stride + offsets[k] + c];
      }
      return { name: a.name, itemSize: a.itemSize, array };
    }),
  };
}

/** Records split answers as bits, in the order they were asked. */
export function bitWriter(): { push(bit: boolean): void; count(): number; bytes(): Uint8Array } {
  let bytes = new Uint8Array(1024);
  let n = 0;
  return {
    push(bit) {
      if (n >> 3 >= bytes.length) {
        const grown = new Uint8Array(bytes.length * 2);
        grown.set(bytes);
        bytes = grown;
      }
      if (bit) bytes[n >> 3] |= 1 << (n & 7);
      n++;
    },
    count: () => n,
    bytes: () => bytes.slice(0, (n + 7) >> 3),
  };
}

/** Replays recorded split answers; past the end it answers no. */
export function bitReader(bytes: Uint8Array, count: number): () => boolean {
  let n = 0;
  return () => {
    if (n >= count) {
      n++;
      return false;
    }
    const bit = (bytes[n >> 3] >> (n & 7)) & 1;
    n++;
    return bit === 1;
  };
}

/**
 * The key two vertices share when they are the same point on the same face
 * direction: they share a bake value. Rounded to half a millimetre and a
 * hundredth of the normal.
 */
export function vertexKey(x: number, y: number, z: number, nx: number, ny: number, nz: number): string {
  return `${Math.round(x * 2000)},${Math.round(y * 2000)},${Math.round(z * 2000)},${Math.round(nx * 100)},${Math.round(ny * 100)},${Math.round(nz * 100)}`;
}

/**
 * Each vertex of `soup` numbered by its key's first appearance: the index
 * into a bake's values, and how many distinct keys there are.
 */
export function vertexSlots(soup: TriangleSoup): { slots: Uint32Array; count: number } {
  const pos = soup.attributes.find((a) => a.name === 'position')!.array;
  const nor = soup.attributes.find((a) => a.name === 'normal')?.array;
  const vertices = pos.length / 3;
  const slots = new Uint32Array(vertices);
  const seen = new Map<string, number>();
  for (let i = 0; i < vertices; i++) {
    const key = vertexKey(
      pos[i * 3],
      pos[i * 3 + 1],
      pos[i * 3 + 2],
      nor ? nor[i * 3] : 0,
      nor ? nor[i * 3 + 1] : 1,
      nor ? nor[i * 3 + 2] : 0,
    );
    let slot = seen.get(key);
    if (slot === undefined) {
      slot = seen.size;
      seen.set(key, slot);
    }
    slots[i] = slot;
  }
  return { slots, count: seen.size };
}

/** A 32-bit FNV-1a hash of a mesh's positions, so a stale bake is never applied to changed geometry. */
export function hashPositions(positions: Float32Array): number {
  const bytes = new Uint8Array(positions.buffer, positions.byteOffset, positions.byteLength);
  let h = 0x811c9dc5;
  for (let i = 0; i < bytes.length; i++) {
    h ^= bytes[i];
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** One mesh's bake: the hash of the positions it was made for, its split answers, and 4 bytes per distinct vertex. */
export interface MeshBake {
  name: string;
  hash: number;
  bitCount: number;
  bits: Uint8Array;
  vertexCount: number;
  values: Uint8Array;
}

const MAGIC = 0x314b4243; // 'CBK1'

/** The bake file, little-endian: magic, mesh count, then each mesh's name, hash, bits and values. */
export function encodeBake(meshes: readonly MeshBake[]): Uint8Array {
  let size = 8;
  for (const m of meshes) size += 1 + m.name.length + 4 + 4 + m.bits.length + 4 + m.values.length;
  const out = new Uint8Array(size);
  const view = new DataView(out.buffer);
  let o = 0;
  view.setUint32(o, MAGIC, true);
  view.setUint32(o + 4, meshes.length, true);
  o += 8;
  for (const m of meshes) {
    view.setUint8(o++, m.name.length);
    for (let i = 0; i < m.name.length; i++) view.setUint8(o++, m.name.charCodeAt(i));
    view.setUint32(o, m.hash, true);
    view.setUint32(o + 4, m.bitCount, true);
    o += 8;
    out.set(m.bits, o);
    o += m.bits.length;
    view.setUint32(o, m.vertexCount, true);
    o += 4;
    out.set(m.values, o);
    o += m.values.length;
  }
  return out;
}

/** Read a bake file; null if it isn't one. */
export function decodeBake(data: Uint8Array): MeshBake[] | null {
  if (data.length < 8) return null;
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  if (view.getUint32(0, true) !== MAGIC) return null;
  const count = view.getUint32(4, true);
  const meshes: MeshBake[] = [];
  let o = 8;
  try {
    for (let k = 0; k < count; k++) {
      const len = view.getUint8(o++);
      let name = '';
      for (let i = 0; i < len; i++) name += String.fromCharCode(view.getUint8(o++));
      const hash = view.getUint32(o, true);
      const bitCount = view.getUint32(o + 4, true);
      o += 8;
      const bits = data.slice(o, o + ((bitCount + 7) >> 3));
      o += bits.length;
      const vertexCount = view.getUint32(o, true);
      o += 4;
      const values = data.slice(o, o + vertexCount * BAKE_CHANNELS);
      o += values.length;
      if (values.length !== vertexCount * BAKE_CHANNELS) return null;
      meshes.push({ name, hash, bitCount, bits, vertexCount, values });
    }
  } catch {
    return null;
  }
  return meshes;
}

/**
 * `soup` split as `bake` was made, with each vertex's bake (4 bytes) in a
 * new array; null if the bake doesn't fit (the mesh changed since).
 */
export function applyBake(soup: TriangleSoup, bake: MeshBake): { soup: TriangleSoup; bake: Uint8Array } | null {
  const pos = soup.attributes.find((a) => a.name === 'position');
  if (!pos || hashPositions(pos.array) !== bake.hash) return null;
  const split = subdivide(soup, bitReader(bake.bits, bake.bitCount));
  const { slots, count } = vertexSlots(split);
  if (count !== bake.vertexCount) return null;
  const values = new Uint8Array(slots.length * BAKE_CHANNELS);
  for (let i = 0; i < slots.length; i++) {
    for (let c = 0; c < BAKE_CHANNELS; c++) values[i * BAKE_CHANNELS + c] = bake.values[slots[i] * BAKE_CHANNELS + c];
  }
  return { soup: split, bake: values };
}
