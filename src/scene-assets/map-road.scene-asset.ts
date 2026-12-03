import { BufferAttribute, BufferGeometry } from '@iwsdk/core';
import { MAP_ROADS, roadLine } from '../sim/map-roads.js';
import type { MapRoad } from '../sim/maps/map-def.js';
import { CELL, groundHeight } from '../sim/terrain.js';
import type { Part } from './lowpoly.js';

/**
 * A map's own dirt roads (F5.15, docs/ambush-map.md; src/sim/map-roads.ts):
 * each straight stretch a ribbon laid on the ground a few centimetres
 * proud of it (the 8 mm rule, docs/testing.md#z-fighting), cut into pieces
 * so each sits in one chunk of ground and is culled with it. The ground's
 * model (terrain.scene-asset.ts) merges them into its chunks.
 *
 * Every stretch is drawn the same colour and height, so where two overlap
 * at a corner or a junction their faces are one colour in one plane and
 * can't flicker against each other.
 */

const ROAD_DIRT = 0xa89878;
/** How far the road's surface stands above the ground, m. */
export const MAP_ROAD_LIFT = 0.04;
/** The pieces are about this long, m. */
const PIECE = 50;
/** The middle line is sampled at least this often, m, and wherever it crosses a grid line of the height field. */
const STEP = 4;

/** Where along a stretch from (x0, z0) by (dx, dz) over `length` it crosses a grid line, 0 to 1. */
function gridCuts(x0: number, z0: number, dx: number, dz: number, from: number, to: number, out: number[]): void {
  for (const [u, d] of [[x0, dx], [z0, dz]] as const) {
    if (Math.abs(d) < 1e-9) continue;
    const a = u + d * from;
    const b = u + d * to;
    const lo = Math.min(a, b);
    const hi = Math.max(a, b);
    for (let g = Math.floor(lo / CELL) + 1; g * CELL < hi; g++) out.push((g * CELL - u) / d);
  }
}

/** A ribbon `half` m either side of the line from `from` to `to` (0 to 1 along `line`), draped on the ground at its lift, facing up. */
function ribbon(r: MapRoad, from: number, to: number): BufferGeometry {
  const line = roadLine(r);
  const fx = Math.sin(line.bearing);
  const fz = -Math.cos(line.bearing);
  const dx = fx * line.length;
  const dz = fz * line.length;
  const ts: number[] = [];
  const pieces = Math.max(1, Math.ceil(((to - from) * line.length) / STEP));
  for (let k = 0; k <= pieces; k++) ts.push(from + ((to - from) * k) / pieces);
  gridCuts(line.x, line.z, dx, dz, from, to, ts);
  ts.sort((a, b) => a - b);
  // Left is a quarter turn anticlockwise from the way along, seen from above: (fz, -fx).
  const lx = fz;
  const lz = -fx;
  const across = [1, 0, -1];
  const rows: number[][] = [];
  let last = -Infinity;
  for (const t of ts) {
    if (t - last < 1e-5) continue;
    last = t;
    const cx = line.x + dx * t;
    const cz = line.z + dz * t;
    const row: number[] = [];
    for (const s of across) {
      const x = cx + lx * r.half * s;
      const z = cz + lz * r.half * s;
      row.push(x, groundHeight(x, z) + MAP_ROAD_LIFT, z);
    }
    rows.push(row);
  }
  const positions: number[] = [];
  for (let i = 1; i < rows.length; i++) {
    const a = rows[i - 1];
    const b = rows[i];
    for (let j = 0; j < across.length - 1; j++) {
      const aL = a.slice(3 * j, 3 * j + 3);
      const aR = a.slice(3 * j + 3, 3 * j + 6);
      const bL = b.slice(3 * j, 3 * j + 3);
      const bR = b.slice(3 * j + 3, 3 * j + 6);
      // Wound to face up (+Y): left edge, right edge, then on along the road.
      positions.push(...aL, ...aR, ...bR, ...aL, ...bR, ...bL);
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3));
  return geometry;
}

/** The active map's own roads in pieces, each with the (x, z) to file it under. */
export function mapRoadParts(roads: readonly MapRoad[] = MAP_ROADS): { part: Part; x: number; z: number }[] {
  const out: { part: Part; x: number; z: number }[] = [];
  for (const r of roads) {
    const line = roadLine(r);
    const pieces = Math.max(1, Math.round(line.length / PIECE));
    for (let k = 0; k < pieces; k++) {
      const a = k / pieces;
      const b = (k + 1) / pieces;
      const mid = (a + b) / 2;
      out.push({
        part: { geometry: ribbon(r, a, b), color: ROAD_DIRT },
        x: line.x + Math.sin(line.bearing) * line.length * mid,
        z: line.z - Math.cos(line.bearing) * line.length * mid,
      });
    }
  }
  return out;
}
