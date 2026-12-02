import { BufferAttribute, BufferGeometry } from '@iwsdk/core';
import { type GearWheel, LINK_SHAPE, type RunningGear, SAMPLES_A_LINK, sampleTrack } from '../sim/running-gear.js';
import type { Part } from './lowpoly.js';

/**
 * The AI tanks' running gear drawn (docs/ai-tank-tracks.md): each side's
 * track a loop of links round its wheels, each link a plate with a raised
 * shoe on its outside, so the track reads as linked steel from the side and
 * its run round the sprocket and idler is round, not a box; the road
 * wheels, rollers, sprocket and idler inside the loop. Low poly, for
 * mergeParts into the hull's one mesh: no new draw calls. Faces nobody
 * sees (the wheels' inner sides) are left out.
 */

/** The running gear's colours. */
export interface GearColors {
  /** The links' plates and the shoes' sides. */
  track: number;
  /** The shoes' tops, worn bright on the ground. */
  shoe: number;
  /** The road wheels' and idler's discs, the sprocket. */
  wheel: number;
  /** The road wheels' rubber tyres. */
  rubber: number;
  /** The hubs, rollers and housings. */
  steel: number;
}

type V3 = readonly [number, number, number];

/** Triangles built up one at a time, each wound to face the way it is given. */
class Triangles {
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
    const facing = nx * out[0] + ny * out[1] + nz * out[2];
    if (facing >= 0) this.positions.push(...a, ...b, ...c);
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
 * One side's track (`side` −1 left, +1 right): the plates and the shoes'
 * sides in one geometry, the shoes' tops in another (their own colour).
 */
function trackGeometries(gear: RunningGear, side: -1 | 1): { body: BufferGeometry; tops: BufferGeometry } {
  const { points, normals } = sampleTrack(gear);
  const t = gear.track;
  const count = points.length;
  const links = count / SAMPLES_A_LINK;
  const inner = side * (t.x - t.width / 2);
  const outer = side * (t.x + t.width / 2);
  const body = new Triangles();
  const tops = new Triangles();
  // A point on the track's side view, `off` out from the inside at sample j, at x.
  const at = (j: number, off: number, x: number): V3 => {
    const p = points[j % count];
    const n = normals[j % count];
    return [x, p[1] + n[1] * off, p[0] + n[0] * off];
  };
  const plate = t.thickness;
  const shoe = t.thickness + t.cleat;
  for (let k = 0; k < links; k++) {
    const j0 = k * SAMPLES_A_LINK;
    const j1 = j0 + SAMPLES_A_LINK;
    const ja = j0 + LINK_SHAPE.rise;
    const jb = j0 + LINK_SHAPE.fall;
    // The link's outline seen from the side: out from the inside to the plate, up over the shoe and down to the next link's start.
    const outline: [number, number][] = [
      [j0, plate],
      [ja, shoe],
      [jb, shoe],
      [j1, plate],
    ];
    // The inside face, towards the wheels.
    const i0 = at(j0, 0, inner);
    const i1 = at(j1, 0, inner);
    body.quad(i0, i1, at(j1, 0, outer), at(j0, 0, outer), inward(i0, i1));
    // The outside round the outline: the shoe's rising face, its top (worn bright) and its falling face.
    for (let e = 0; e < outline.length - 1; e++) {
      const [ja0, o0] = outline[e];
      const [ja1, o1] = outline[e + 1];
      const a = at(ja0, o0, inner);
      const b = at(ja1, o1, inner);
      const face = inward(a, b);
      (e === 1 ? tops : body).quad(a, b, at(ja1, o1, outer), at(ja0, o0, outer), [0, -face[1], -face[2]]);
    }
    // The two sides, each a fan from the inside's first corner.
    for (const [x, dir] of [
      [inner, -side],
      [outer, side],
    ] as const) {
      const fan: V3[] = [at(j0, 0, x), ...outline.map(([j, o]) => at(j, o, x)), at(j1, 0, x)];
      for (let f = 1; f < fan.length - 1; f++) body.tri(fan[0], fan[f], fan[f + 1], [dir, 0, 0]);
    }
  }
  return { body: body.geometry(), tops: tops.geometry() };
}

/**
 * The way into the loop from the edge a to b (b further round the loop,
 * counter-clockwise in the side view): the edge turned a quarter left. Its
 * opposite is the way out, for a face on the outside.
 */
function inward(a: V3, b: V3): V3 {
  const dz = b[2] - a[2];
  const dy = b[1] - a[1];
  return [0, dz, -dy];
}

/**
 * A disc on an axle along x: a band round its rim from x0 out to x1 and a
 * cap at x1 facing `side`, with `sides` sides, or a toothed ring with
 * `teeth` teeth `depth` deep.
 */
function disc(w: GearWheel, radius: number, x0: number, x1: number, sides: number, side: -1 | 1, teeth = 0, depth = 0): BufferGeometry {
  const tris = new Triangles();
  const n = teeth > 0 ? teeth * 2 : sides;
  const ring: [number, number][] = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const r = teeth > 0 && i % 2 === 1 ? radius - depth : radius;
    ring.push([w.y + Math.cos(a) * r, w.z + Math.sin(a) * r]);
  }
  const centre: V3 = [x1, w.y, w.z];
  for (let i = 0; i < n; i++) {
    const [ay, az] = ring[i];
    const [by, bz] = ring[(i + 1) % n];
    const my = (ay + by) / 2 - w.y;
    const mz = (az + bz) / 2 - w.z;
    tris.quad([x0, ay, az], [x0, by, bz], [x1, by, bz], [x1, ay, az], [0, my, mz]);
    tris.tri(centre, [x1, ay, az], [x1, by, bz], [side, 0, 0]);
  }
  return tris.geometry();
}

/** An axis-aligned box, all six faces, as a geometry. */
function block(x0: number, x1: number, y0: number, y1: number, z0: number, z1: number): BufferGeometry {
  const tris = new Triangles();
  const [xa, xb] = [Math.min(x0, x1), Math.max(x0, x1)];
  tris.quad([xa, y0, z0], [xa, y1, z0], [xa, y1, z1], [xa, y0, z1], [-1, 0, 0]);
  tris.quad([xb, y0, z0], [xb, y1, z0], [xb, y1, z1], [xb, y0, z1], [1, 0, 0]);
  tris.quad([xa, y0, z0], [xb, y0, z0], [xb, y0, z1], [xa, y0, z1], [0, -1, 0]);
  tris.quad([xa, y1, z0], [xb, y1, z0], [xb, y1, z1], [xa, y1, z1], [0, 1, 0]);
  tris.quad([xa, y0, z0], [xb, y0, z0], [xb, y1, z0], [xa, y1, z0], [0, 0, -1]);
  tris.quad([xa, y0, z1], [xb, y0, z1], [xb, y1, z1], [xa, y1, z1], [0, 0, 1]);
  return tris.geometry();
}

/** How far each disc on a wheel stands proud of the one behind it, m: more than the 8 mm two faces need out in the world. */
const PROUD = 0.012;

/** Both sides' running gear: tracks, road wheels, rollers, sprocket, idler and bogie housings. */
export function runningGearParts(gear: RunningGear, colors: GearColors): Part[] {
  const parts: Part[] = [];
  const t = gear.track;
  for (const side of [-1, 1] as const) {
    const { body, tops } = trackGeometries(gear, side);
    parts.push({ geometry: body, color: colors.track }, { geometry: tops, color: colors.shoe });
    const half = gear.wheelWidth / 2;
    const x0 = side * (t.x - half);
    const x1 = side * (t.x + half);
    // The road wheels: a rubber tyre, the disc inside it and the hub, each standing proud of the last.
    for (const w of gear.roadWheels) {
      parts.push({ geometry: disc(w, w.radius, x0, x1, 10, side), color: colors.rubber });
      parts.push({ geometry: disc(w, w.radius * 0.74, x0, x1 + side * PROUD, 10, side), color: colors.wheel });
      parts.push({ geometry: disc(w, w.radius * 0.24, x0, x1 + side * 2 * PROUD, 6, side), color: colors.steel });
    }
    // The bogies' housings, from the hull's side out over their wheels' middles.
    for (const z of gear.bogies) {
      const h = gear.housing;
      parts.push({ geometry: block(side * gear.hullSide, side * (t.x + 0.04), h.bottom, h.top, z - h.halfLength, z + h.halfLength), color: colors.steel });
    }
    // The return rollers, narrower than the track's guides.
    for (const w of gear.rollers) parts.push({ geometry: disc(w, w.radius, side * gear.hullSide, side * (t.x + 0.08), 8, side), color: colors.steel });
    // The idler: a plain steel wheel and its hub.
    const id = gear.idler;
    parts.push({ geometry: disc(id, id.radius, x0, x1, 10, side), color: colors.wheel });
    parts.push({ geometry: disc(id, id.radius * 0.3, side * gear.hullSide, x1 + side * PROUD, 6, side), color: colors.steel });
    // The sprocket: a toothed ring on the final drive's hub out of the hull's side.
    const sp = gear.sprocket;
    parts.push({ geometry: disc(sp, sp.radius, x0, x1, 0, side, sp.teeth, 0.05), color: colors.wheel });
    parts.push({ geometry: disc(sp, sp.radius * 0.42, side * gear.hullSide, x1 + side * PROUD, 8, side), color: colors.steel });
  }
  return parts;
}
