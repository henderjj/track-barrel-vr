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
  lightRays: 24,
  /**
   * Rays over each vertex's half-sphere for the sky's light let in, and how
   * far a ray looks for a blocker, m: a blocker that far away darkens
   * nothing, one touching the face darkens it fully, so corners fade in
   * softly rather than with an edge.
   */
  skyRays: 48,
  skyReach: 0.3,
  /** Rays start this far off the face, so they never hit the face they leave, m. */
  lift: 0.006,
  /** A ray stops this short of its light, so the lamp's own housing doesn't block it, m. */
  stopShort: 0.06,
  /**
   * Every edge of a face inside the cabin longer than this is cut in half,
   * again and again: an even mesh, so the shading, which is worked out at
   * the corners, blends smoothly across each face instead of in long
   * spikes, m. 22 cm keeps the cabin near the 51,000 triangles of the first
   * bake.
   */
  edge: 0.22,
  /**
   * A face whose middle is outside the cabin is still split if it lies in
   * one plane with a split neighbour and the edge they share reaches into
   * the cabin: left whole, the cuts' corners along that edge would leave
   * T-junctions there, a dotted line of sky specks (John's 2026-12-22 note:
   * the roof's long faces fanning out from the driver's hatch to the
   * sponsons, up and left of the hatch). Edges are looked at every this
   * far, m.
   */
  touchStep: 0.02,
  /**
   * A point at least this share of whose rays start inside something (they
   * hit a face from behind) is buried: under a fitting standing on the
   * wall. It can't be seen, but its darkness would bleed out along the faces
   * round it, so it takes its seen neighbours' bake instead.
   */
  buried: 0.3,
  /** Times each vertex's bake is blended half way to its neighbours' mean: no single dark or bright corner. */
  smoothing: 2,
} as const;

/**
 * Meshes in and round the cabin that block no light in the bake: whatever
 * a player carries away or loads (a shadow left behind on the wall would
 * show where it stood), by the name of the mesh or of a group it hangs in.
 */
export const UNBAKED_BLOCKERS: readonly string[] = ['Map Case Mount', 'Shell 1', 'Shell 2', 'Shell 3', 'Shell 4', 'Dome Lamp'];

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
 * Split each of `soup`'s triangles that `split` picks into an even mesh:
 * every edge longer than `BAKE.edge` is cut at its middle, again and again.
 * The cut depends on the edge alone, so two picked faces sharing an edge
 * always cut it alike: no T-junctions, whose hairline cracks sparkle in a
 * headset, and no long spikes of shading. A face with one edge cut becomes
 * two, with two three, with three four. `split` is asked once a triangle,
 * in order; the bake records the answers and the game replays them
 * (`bitWriter`, `bitReader`), so both end with the same triangles in the
 * same order.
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
  const middle = (a: Float32Array, b: Float32Array): Float32Array => {
    const m = new Float32Array(stride);
    // a + b is b + a exactly, so both faces of an edge put its middle at the same point.
    for (let c = 0; c < stride; c++) m[c] = (a[c] + b[c]) / 2;
    return m;
  };
  const p = offsets[posIndex];
  const limit = BAKE.edge * BAKE.edge;
  const corners: [number, number, number, number, number, number, number, number, number] = [0, 0, 0, 0, 0, 0, 0, 0, 0];
  const length2 = (a: Float32Array, b: Float32Array): number => {
    const dx = a[p] - b[p];
    const dy = a[p + 1] - b[p + 1];
    const dz = a[p + 2] - b[p + 2];
    return dx * dx + dy * dy + dz * dz;
  };
  const cuts = (a: Float32Array, b: Float32Array): boolean => length2(a, b) > limit;
  const stack: Float32Array[][] = [];
  const count = pos.array.length / 3;
  for (let t = 0; t < count; t += 3) {
    const face = [vertex(t), vertex(t + 1), vertex(t + 2)];
    for (let k = 0; k < 3; k++) for (let c = 0; c < 3; c++) corners[k * 3 + c] = face[k][p + c];
    if (!split(corners)) {
      for (const x of face) for (let c = 0; c < stride; c++) out.push(x[c]);
      continue;
    }
    stack.push(face);
    while (stack.length > 0) {
      const v = stack.pop()!;
      const cut = [cuts(v[0], v[1]), cuts(v[1], v[2]), cuts(v[2], v[0])];
      const n = (cut[0] ? 1 : 0) + (cut[1] ? 1 : 0) + (cut[2] ? 1 : 0);
      if (n === 0) {
        for (const x of v) for (let c = 0; c < stride; c++) out.push(x[c]);
        continue;
      }
      // Pieces are pushed last first, so they come off the stack in order.
      const pieces: Float32Array[][] = [];
      if (n === 3) {
        const m0 = middle(v[0], v[1]);
        const m1 = middle(v[1], v[2]);
        const m2 = middle(v[2], v[0]);
        pieces.push([v[0], m0, m2], [m0, v[1], m1], [m2, m1, v[2]], [m0, m1, m2]);
      } else if (n === 1) {
        const k = cut.indexOf(true);
        const a = v[k];
        const b = v[(k + 1) % 3];
        const c = v[(k + 2) % 3];
        const m = middle(a, b);
        pieces.push([a, m, c], [m, b, c]);
      } else {
        // Edges k and k + 1 cut (they meet at corner k + 1); the corner's triangle, then the rest's quad by its shorter diagonal.
        const k = !cut[2] ? 0 : !cut[0] ? 1 : 2;
        const a = v[k];
        const b = v[(k + 1) % 3];
        const c = v[(k + 2) % 3];
        const mab = middle(a, b);
        const mbc = middle(b, c);
        pieces.push([mab, b, mbc]);
        if (length2(a, mbc) <= length2(mab, c)) pieces.push([a, mab, mbc], [a, mbc, c]);
        else pieces.push([a, mab, c], [mab, mbc, c]);
      }
      for (let i = pieces.length - 1; i >= 0; i--) stack.push(pieces[i]);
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

/**
 * Which of `soup`'s faces to split, in order (for `subdivide`): those whose
 * middle `inside` takes in, then, again and again, any face in one plane
 * with a picked face whose shared edge `inside` takes in somewhere (looked
 * for every BAKE.touchStep along it), so no T-junction is left inside.
 * `inside` is given points in the soup's own space.
 */
export function pickFaces(soup: TriangleSoup, inside: (x: number, y: number, z: number) => boolean): boolean[] {
  const p = soup.attributes.find((a) => a.name === 'position')!.array;
  const faces = p.length / 9;
  const picked: boolean[] = [];
  const normal = new Float64Array(faces * 3);
  for (let f = 0; f < faces; f++) {
    const i = f * 9;
    picked.push(inside((p[i] + p[i + 3] + p[i + 6]) / 3, (p[i + 1] + p[i + 4] + p[i + 7]) / 3, (p[i + 2] + p[i + 5] + p[i + 8]) / 3));
    const ux = p[i + 3] - p[i];
    const uy = p[i + 4] - p[i + 1];
    const uz = p[i + 5] - p[i + 2];
    const vx = p[i + 6] - p[i];
    const vy = p[i + 7] - p[i + 1];
    const vz = p[i + 8] - p[i + 2];
    const nx = uy * vz - uz * vy;
    const ny = uz * vx - ux * vz;
    const nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz) || 1;
    normal[f * 3] = nx / l;
    normal[f * 3 + 1] = ny / l;
    normal[f * 3 + 2] = nz / l;
  }
  // The faces round each edge, by its two corners (either way round).
  const corner = (v: number) => `${p[v]},${p[v + 1]},${p[v + 2]}`;
  const edgeKey = (a: number, b: number) => {
    const ka = corner(a);
    const kb = corner(b);
    return ka < kb ? `${ka}|${kb}` : `${kb}|${ka}`;
  };
  const round = new Map<string, number[]>();
  for (let f = 0; f < faces; f++) {
    for (let k = 0; k < 3; k++) {
      const key = edgeKey(f * 9 + k * 3, f * 9 + ((k + 1) % 3) * 3);
      let list = round.get(key);
      if (!list) round.set(key, (list = []));
      list.push(f);
    }
  }
  const reaches = (a: number, b: number): boolean => {
    const n = Math.max(1, Math.ceil(Math.hypot(p[b] - p[a], p[b + 1] - p[a + 1], p[b + 2] - p[a + 2]) / BAKE.touchStep));
    for (let s = 0; s <= n; s++) {
      const t = s / n;
      if (inside(p[a] + (p[b] - p[a]) * t, p[a + 1] + (p[b + 1] - p[a + 1]) * t, p[a + 2] + (p[b + 2] - p[a + 2]) * t)) return true;
    }
    return false;
  };
  const queue: number[] = [];
  for (let f = 0; f < faces; f++) if (picked[f]) queue.push(f);
  while (queue.length > 0) {
    const f = queue.pop()!;
    for (let k = 0; k < 3; k++) {
      const a = f * 9 + k * 3;
      const b = f * 9 + ((k + 1) % 3) * 3;
      const others = round.get(edgeKey(a, b))!;
      let checked = false;
      let reachesIn = false;
      for (const g of others) {
        if (picked[g]) continue;
        const facing = normal[f * 3] * normal[g * 3] + normal[f * 3 + 1] * normal[g * 3 + 1] + normal[f * 3 + 2] * normal[g * 3 + 2];
        if (facing < 0.99) continue;
        if (!checked) {
          reachesIn = reaches(a, b);
          checked = true;
        }
        if (!reachesIn) break;
        picked[g] = true;
        queue.push(g);
      }
    }
  }
  return picked;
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

/** Each distinct vertex's neighbours along the faces' edges. */
export function neighbours(slots: Uint32Array, count: number): number[][] {
  const sets: Set<number>[] = Array.from({ length: count }, () => new Set<number>());
  for (let t = 0; t < slots.length; t += 3) {
    for (let k = 0; k < 3; k++) {
      const a = slots[t + k];
      const b = slots[t + ((k + 1) % 3)];
      if (a === b) continue;
      sets[a].add(b);
      sets[b].add(a);
    }
  }
  return sets.map((s) => [...s]);
}

/** What the bake found at a vertex: outside the cabin, buried under a fitting, or seen. */
export const VERTEX_OUTSIDE = 1;
export const VERTEX_BURIED = 2;
export const VERTEX_SEEN = 3;

/**
 * The bake as shipped, from each distinct vertex's bake as cast (`raw`,
 * BAKE_CHANNELS bytes each) and what was found there (`state`): each buried
 * vertex given its seen neighbours' mean, spreading inwards until every one
 * reachable has a value, then every vertex inside the cabin blended
 * `BAKE.smoothing` times half way to its neighbours' mean. Vertices outside
 * the cabin keep their values and lend none.
 */
export function smoothBake(raw: Uint8Array, state: Uint8Array, links: number[][], count: number): Uint8Array {
  const C = BAKE_CHANNELS;
  let v = Float32Array.from(raw);
  const known = new Uint8Array(count);
  for (let s = 0; s < count; s++) known[s] = state[s] === VERTEX_SEEN ? 1 : 0;
  for (;;) {
    const filled: number[] = [];
    for (let s = 0; s < count; s++) {
      if (state[s] !== VERTEX_BURIED || known[s]) continue;
      let k = 0;
      for (const m of links[s]) if (known[m]) k++;
      if (k === 0) continue;
      for (let c = 0; c < C; c++) {
        let sum = 0;
        for (const m of links[s]) if (known[m]) sum += v[m * C + c];
        v[s * C + c] = sum / k;
      }
      filled.push(s);
    }
    if (filled.length === 0) break;
    for (const s of filled) known[s] = 1;
  }
  for (let pass = 0; pass < BAKE.smoothing; pass++) {
    const next = Float32Array.from(v);
    for (let s = 0; s < count; s++) {
      if (state[s] === VERTEX_OUTSIDE) continue;
      let k = 0;
      for (const m of links[s]) if (state[m] !== VERTEX_OUTSIDE) k++;
      if (k === 0) continue;
      for (let c = 0; c < C; c++) {
        let sum = 0;
        for (const m of links[s]) if (state[m] !== VERTEX_OUTSIDE) sum += v[m * C + c];
        next[s * C + c] = (v[s * C + c] + sum / k) / 2;
      }
    }
    v = next;
  }
  const out = new Uint8Array(count * C);
  for (let i = 0; i < out.length; i++) out[i] = Math.round(Math.min(255, Math.max(0, v[i])));
  return out;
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
