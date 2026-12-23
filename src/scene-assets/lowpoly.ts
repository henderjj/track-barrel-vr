import { BufferAttribute, BufferGeometry, Color, CylinderGeometry, Euler, Matrix4, Quaternion, Vector3 } from '@iwsdk/core';

/**
 * Helpers for building flat-shaded, vertex-coloured low-poly geometry and
 * merging many parts into one geometry (one draw call). Deterministic: every
 * random choice goes through a seeded generator, because asset modules are
 * evaluated in two realms and must produce identical results.
 */

export { rng } from '../sim/random.js';

export interface Part {
  geometry: BufferGeometry;
  /** One colour for the whole part, a function per triangle, or 'own' to keep the geometry's `color` attribute. */
  color: number | ((triangle: number, centroid: Vector3) => number) | 'own';
  position?: readonly [number, number, number];
  rotation?: readonly [number, number, number];
  scale?: readonly [number, number, number];
  /** How it takes the light (`Finish`); otherwise `mergeParts`' `finishOf` its colour, or flat matte paint. */
  finish?: Finish;
  /** What its caller finds its vertices by in the merged geometry (`taggedRanges`): a plain hedge's piece (docs/hedge-gaps.md). */
  tag?: number;
  /**
   * The masonry the GPU draws over its colour (`StonePattern`,
   * src/scene-assets/stone-pattern.ts), for a merge asked for patterns;
   * none (0) otherwise.
   */
  pattern?: number;
}

/** How many vertices part `p` takes in a merged geometry (mergeParts draws every triangle with its own three). */
export function partVertices(p: Part): number {
  return p.geometry.index ? p.geometry.index.count : p.geometry.getAttribute('position').count;
}

/**
 * Where the tagged parts of `parts` lie in the geometry mergeParts makes of
 * them, in order: tag, first vertex, how many, for each, flat.
 */
export function taggedRanges(parts: readonly Part[]): number[] {
  const out: number[] = [];
  let start = 0;
  for (const p of parts) {
    const n = partVertices(p);
    if (p.tag !== undefined) out.push(p.tag, start, n);
    start += n;
  }
  return out;
}

/**
 * How a surface takes the light, per vertex, for a material given
 * `litInside(material, { finish: true })` (src/scene-assets/cabin-light.ts):
 * its gloss (taken off the material's roughness of 1) and its metalness,
 * each 0 to 1. [0, 0] is the flat matte paint every part had before.
 */
export type Finish = readonly [gloss: number, metal: number];
/** The flat matte paint every part had before finishes. */
export const MATTE: Finish = [0, 0];

const tmpMatrix = new Matrix4();
const tmpQuat = new Quaternion();
const tmpEuler = new Euler();
const tmpPos = new Vector3();
const tmpScale = new Vector3();
const tmpColor = new Color();
const centroid = new Vector3();

/**
 * Merge parts into one non-indexed geometry with flat normals and a `color`
 * attribute. Use with a material that has `vertexColors: true`. With
 * `finishOf` (a finish for each colour, or undefined for matte) it also
 * writes a `finish` attribute (gloss, metal) from each part's `finish` or
 * its triangles' colours, for a material lit with finishes; a mesh drawn
 * with such a material must always have it. With `patterns` it also
 * writes a `pattern` attribute (a byte a vertex) from each part's
 * `pattern`, for a material given `stonePatterned`
 * (src/scene-assets/stone-pattern.ts); a mesh drawn with such a material
 * must always have it.
 */
export function mergeParts(parts: Part[], finishOf?: (color: number) => Finish | undefined, patterns = false): BufferGeometry {
  const steps = mergePartsSteps(parts, finishOf, patterns);
  for (;;) {
    const next = steps.next();
    if (next.done) return next.value;
  }
}

/** How many vertices mergePartsSteps prepares before it yields: a millisecond or two on Quest 3. */
const VERTICES_A_STEP = 4000;

/**
 * mergeParts a piece at a time (F5.13): it yields after preparing each few
 * thousand vertices and before the normals, so the map system can build a
 * map's ground behind the fade with no long frame. The same geometry as
 * mergeParts, which runs it to the end.
 */
export function* mergePartsSteps(
  parts: Part[],
  finishOf?: (color: number) => Finish | undefined,
  patterns = false,
): Generator<void, BufferGeometry, void> {
  let sinceYield = 0;
  const prepared: BufferGeometry[] = [];
  const finishes: Float32Array[] = [];
  let vertexCount = 0;
  for (const part of parts) {
    const g = part.geometry.index ? part.geometry.toNonIndexed() : part.geometry.clone();
    tmpEuler.set(...(part.rotation ?? [0, 0, 0]));
    tmpQuat.setFromEuler(tmpEuler);
    tmpPos.set(...(part.position ?? [0, 0, 0]));
    tmpScale.set(...(part.scale ?? [1, 1, 1]));
    tmpMatrix.compose(tmpPos, tmpQuat, tmpScale);
    g.applyMatrix4(tmpMatrix);
    const pos = g.getAttribute('position');
    const finish = finishOf ? new Float32Array(pos.count * 2) : undefined;
    if (finish) finishes.push(finish);
    if (part.color === 'own') {
      if (finish && part.finish) for (let i = 0; i < pos.count; i++) finish.set(part.finish, i * 2);
      prepared.push(g);
      vertexCount += pos.count;
      sinceYield += pos.count;
      if (sinceYield >= VERTICES_A_STEP) {
        sinceYield = 0;
        yield;
      }
      continue;
    }
    const colors = new Float32Array(pos.count * 3);
    for (let tri = 0; tri < pos.count / 3; tri++) {
      let hex: number;
      if (typeof part.color === 'number') {
        hex = part.color;
      } else {
        centroid.set(0, 0, 0);
        for (let k = 0; k < 3; k++) {
          centroid.x += pos.getX(tri * 3 + k) / 3;
          centroid.y += pos.getY(tri * 3 + k) / 3;
          centroid.z += pos.getZ(tri * 3 + k) / 3;
        }
        hex = part.color(tri, centroid);
      }
      tmpColor.setHex(hex);
      if (finish) {
        const f = part.finish ?? finishOf!(hex) ?? MATTE;
        for (let k = 0; k < 3; k++) finish.set(f, (tri * 3 + k) * 2);
      }
      for (let k = 0; k < 3; k++) {
        colors[(tri * 3 + k) * 3] = tmpColor.r;
        colors[(tri * 3 + k) * 3 + 1] = tmpColor.g;
        colors[(tri * 3 + k) * 3 + 2] = tmpColor.b;
      }
    }
    g.setAttribute('color', new BufferAttribute(colors, 3));
    prepared.push(g);
    vertexCount += pos.count;
    sinceYield += pos.count;
    if (sinceYield >= VERTICES_A_STEP) {
      sinceYield = 0;
      yield;
    }
  }

  const positions = new Float32Array(vertexCount * 3);
  const colors = new Float32Array(vertexCount * 3);
  let offset = 0;
  for (const g of prepared) {
    const pos = g.getAttribute('position').array as ArrayLike<number>;
    const col = g.getAttribute('color').array as ArrayLike<number>;
    positions.set(pos, offset);
    colors.set(col, offset);
    offset += pos.length;
    g.dispose();
  }
  const merged = new BufferGeometry();
  merged.setAttribute('position', new BufferAttribute(positions, 3));
  merged.setAttribute('color', new BufferAttribute(colors, 3));
  if (finishOf) {
    const all = new Float32Array(vertexCount * 2);
    let at = 0;
    for (const f of finishes) {
      all.set(f, at);
      at += f.length;
    }
    merged.setAttribute('finish', new BufferAttribute(all, 2));
  }
  if (patterns) {
    const all = new Uint8Array(vertexCount);
    let at = 0;
    for (const part of parts) {
      const n = partVertices(part);
      if (part.pattern) all.fill(part.pattern, at, at + n);
      at += n;
    }
    merged.setAttribute('pattern', new BufferAttribute(all, 1));
  }
  yield;
  merged.computeVertexNormals();
  merged.computeBoundingBox();
  merged.computeBoundingSphere();
  return merged;
}

/** Move every vertex by a random amount, keeping shared corners together. */
export function jitter(geometry: BufferGeometry, amount: number, random: () => number): BufferGeometry {
  const pos = geometry.getAttribute('position');
  const offsets = new Map<string, [number, number, number]>();
  for (let i = 0; i < pos.count; i++) {
    const key = cornerKey(pos.getX(i), pos.getY(i), pos.getZ(i));
    let o = offsets.get(key);
    if (!o) {
      o = [(random() - 0.5) * amount, (random() - 0.5) * amount, (random() - 0.5) * amount];
      offsets.set(key, o);
    }
    pos.setXYZ(i, pos.getX(i) + o[0], pos.getY(i) + o[1], pos.getZ(i) + o[2]);
  }
  pos.needsUpdate = true;
  return geometry;
}

/**
 * Which corner a vertex sits on, to 0.1 mm. Rounds to integers rather than
 * using toFixed, which writes a tiny negative such as sin(2π) as "-0.0000"
 * and so split the closing seam of every cylinder and cone in two.
 */
export function cornerKey(x: number, y: number, z: number): string {
  return `${Math.round(x * 1e4)},${Math.round(y * 1e4)},${Math.round(z * 1e4)}`;
}

/** Shade a colour by a factor (0.8 = 20% darker). */
export function shade(hex: number, factor: number): number {
  tmpColor.setHex(hex).multiplyScalar(factor);
  return tmpColor.getHex();
}

/** Pick from a list with the generator. */
export function pick<T>(list: readonly T[], random: () => number): T {
  return list[Math.floor(random() * list.length) % list.length];
}

export function triangleCount(geometry: BufferGeometry): number {
  return (geometry.index ? geometry.index.count : geometry.getAttribute('position').count) / 3;
}

const beamUp = new Vector3(0, 1, 0);
const beamDir = new Vector3();
const beamQuat = new Quaternion();

/** A thin cylinder from a to b. */
export function beam(a: readonly number[], b: readonly number[], radius: number, color: number, sides = 5): Part {
  const start = new Vector3(a[0], a[1], a[2]);
  const end = new Vector3(b[0], b[1], b[2]);
  beamDir.subVectors(end, start);
  const length = beamDir.length();
  const geometry = new CylinderGeometry(radius, radius, length, sides, 1);
  beamQuat.setFromUnitVectors(beamUp, beamDir.normalize());
  geometry.applyQuaternion(beamQuat);
  const mid = start.add(end).multiplyScalar(0.5);
  geometry.translate(mid.x, mid.y, mid.z);
  return { geometry, color };
}
