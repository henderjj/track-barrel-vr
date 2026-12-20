import { BufferAttribute, BufferGeometry } from '@iwsdk/core';

/**
 * Shapes for the AI tanks' hulls and turrets (docs/ai-tank-tracks.md), so
 * they are less blocky than boxes for few triangles: a loft through
 * cross-sections along the hull (sloped plates, bevelled edges) and a shell
 * of rings round a plan outline (a cast or welded turret, leaning in and
 * rounded over to its roof). Every face is wound to face out, for
 * mergeParts' flat normals.
 */

export type V3 = readonly [number, number, number];

/** Triangles built up one at a time, each wound to face the way it is given. */
export class Triangles {
  readonly positions: number[] = [];

  /** Triangle a, b, c facing along `out` (x, y, z). */
  tri(a: V3, b: V3, c: V3, out: V3): void {
    const ux = b[0] - a[0];
    const uy = b[1] - a[1];
    const uz = b[2] - a[2];
    const vx = c[0] - a[0];
    const vy = c[1] - a[1];
    const vz = c[2] - a[2];
    const nx = uy * vz - uz * vy;
    const ny = uz * vx - ux * vz;
    const nz = ux * vy - uy * vx;
    if (nx * out[0] + ny * out[1] + nz * out[2] >= 0) this.positions.push(...a, ...b, ...c);
    else this.positions.push(...a, ...c, ...b);
  }

  /** Quad a, b, c, d (going round) facing along `out`. */
  quad(a: V3, b: V3, c: V3, d: V3, out: V3): void {
    this.tri(a, b, c, out);
    this.tri(a, c, d, out);
  }

  geometry(): BufferGeometry {
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(this.positions), 3));
    return g;
  }
}

/**
 * One cross-section of a hull, square to its length at `z`: from `bottom`
 * to `top`, `half` wide either side of the middle, its top edges bevelled
 * by `bevel`, m.
 */
export interface Section {
  readonly z: number;
  readonly bottom: number;
  readonly top: number;
  readonly half: number;
  readonly bevel: number;
}

/** A section's outline, (x, y), going round. */
function outline(s: Section): [number, number][] {
  const b = Math.min(s.bevel, (s.top - s.bottom) / 2, s.half / 2);
  return [
    [-s.half, s.bottom],
    [s.half, s.bottom],
    [s.half, s.top - b],
    [s.half - b, s.top],
    [-s.half + b, s.top],
    [-s.half, s.top - b],
  ];
}

/**
 * A solid lofted through `sections` (in order along z, either way): each
 * pair joined face by face, the ends capped. A section lower or narrower
 * than the next makes a sloped plate, as a glacis.
 */
export function loft(sections: readonly Section[]): BufferGeometry {
  const tris = new Triangles();
  const rings = sections.map((s) => outline(s).map(([x, y]): V3 => [x, y, s.z]));
  for (let i = 0; i < sections.length - 1; i++) {
    const a = rings[i];
    const b = rings[i + 1];
    const s = sections[i];
    const mid = (s.bottom + s.top) / 2;
    for (let k = 0; k < a.length; k++) {
      const k1 = (k + 1) % a.length;
      // Out from the section's middle through the edge's middle.
      const out: V3 = [(a[k][0] + a[k1][0]) / 2, (a[k][1] + a[k1][1]) / 2 - mid, 0];
      tris.quad(a[k], a[k1], b[k1], b[k], out);
    }
  }
  const dir = Math.sign(sections[sections.length - 1].z - sections[0].z) || 1;
  for (const [ring, out] of [
    [rings[0], -dir],
    [rings[rings.length - 1], dir],
  ] as const) {
    for (let k = 1; k < ring.length - 1; k++) tris.tri(ring[0], ring[k], ring[k + 1], [0, 0, out]);
  }
  return tris.geometry();
}

/** One ring of a shell: its height and how far in from the plan outline it is there, m. */
export interface Ring {
  readonly y: number;
  readonly inset: number;
}

/**
 * A shell round a plan outline (x, z points going round, convex): its
 * sides through `rings` from the lowest up, then a flat roof over the
 * last. Open underneath, where it sits on the hull.
 */
export function shell(plan: readonly (readonly [number, number])[], rings: readonly Ring[]): BufferGeometry {
  const n = plan.length;
  // Each point's way out: the average of its two edges' ways out.
  let cx = 0;
  let cz = 0;
  for (const [x, z] of plan) {
    cx += x / n;
    cz += z / n;
  }
  const normals = plan.map((p, i) => {
    const prev = plan[(i - 1 + n) % n];
    const next = plan[(i + 1) % n];
    let nx = next[1] - prev[1];
    let nz = -(next[0] - prev[0]);
    // Whichever way the outline runs, out is away from its middle.
    if (nx * (p[0] - cx) + nz * (p[1] - cz) < 0) {
      nx = -nx;
      nz = -nz;
    }
    const len = Math.hypot(nx, nz) || 1;
    return [nx / len, nz / len] as const;
  });
  const ringPoints = rings.map((r) => plan.map(([x, z], i): V3 => [x - normals[i][0] * r.inset, r.y, z - normals[i][1] * r.inset]));
  const tris = new Triangles();
  for (let j = 0; j < rings.length - 1; j++) {
    const a = ringPoints[j];
    const b = ringPoints[j + 1];
    for (let i = 0; i < n; i++) {
      const i1 = (i + 1) % n;
      const out: V3 = [(normals[i][0] + normals[i1][0]) / 2, 0, (normals[i][1] + normals[i1][1]) / 2];
      tris.quad(a[i], a[i1], b[i1], b[i], out);
    }
  }
  const top = ringPoints[ringPoints.length - 1];
  const centre: V3 = [cx, rings[rings.length - 1].y, cz];
  for (let i = 0; i < n; i++) tris.tri(centre, top[i], top[(i + 1) % n], [0, 1, 0]);
  return tris.geometry();
}

/**
 * A rounded oblong seen from above, (x, z) going round: `half` either side,
 * `front` ahead (+z) and `rear` behind of the middle, its front corners
 * rounded with `frontCorner` and its rear ones with `rearCorner`, each in
 * `steps` straight pieces.
 */
export function roundedPlan(
  half: number,
  front: number,
  rear: number,
  frontCorner: number,
  rearCorner: number,
  steps = 4,
): [number, number][] {
  const points: [number, number][] = [];
  const corners: [number, number, number, number][] = [
    // Corner middle (x, z), radius, starting angle.
    [half - frontCorner, front - frontCorner, frontCorner, 0],
    [-half + frontCorner, front - frontCorner, frontCorner, Math.PI / 2],
    [-half + rearCorner, -rear + rearCorner, rearCorner, Math.PI],
    [half - rearCorner, -rear + rearCorner, rearCorner, (3 * Math.PI) / 2],
  ];
  for (const [x, z, r, start] of corners) {
    for (let k = 0; k <= steps; k++) {
      const a = start + (k / steps) * (Math.PI / 2);
      points.push([x + Math.cos(a) * r, z + Math.sin(a) * r]);
    }
  }
  return points;
}
