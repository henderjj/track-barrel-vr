import { BufferAttribute, BufferGeometry } from '@iwsdk/core';
import { MAP_ROADS } from '../sim/map-roads.js';
import type { MapRoad } from '../sim/maps/map-def.js';
import { roadLayout, type RoadFan, type RoadRibbon } from '../sim/road-layout.js';
import { CELL, groundHeight } from '../sim/terrain.js';
import type { Part } from './lowpoly.js';

/**
 * A map's own dirt roads (F5.15, docs/ambush-map.md; src/sim/map-roads.ts):
 * laid on the ground a few centimetres proud of it (the 8 mm rule,
 * docs/testing.md#z-fighting), cut into pieces so each sits in one chunk of
 * ground and is culled with it. The ground's model (terrain.scene-asset.ts)
 * merges them into its chunks.
 *
 * Their shapes come from src/sim/road-layout.ts: a ribbon per run of
 * stretches, mitred round its bends, and a rounded fill in each corner of
 * a junction. Everything is drawn the same colour and height, so where two
 * overlap (a track's end under the road it meets, a corner's fill just
 * inside each road's edge) their faces are one colour in one plane and
 * can't flicker against each other.
 */

const ROAD_DIRT = 0xa89878;
/** How far the road's surface stands above the ground, m. */
export const MAP_ROAD_LIFT = 0.04;
/** The pieces are about this long, m. */
const PIECE = 50;
/** The middle line is sampled at least this often, m, and wherever it crosses a grid line of the height field. */
const STEP = 4;

type P = readonly [number, number];

/** A row across a ribbon: its left edge, middle and right edge. */
type Row = [P, P, P];

function lerp(a: P, b: P, t: number): P {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
}

/** Where along the line a-b (0 to 1) it crosses a grid line of the height field, into `out`. */
function gridCuts(a: P, b: P, out: number[]): void {
  for (let axis = 0; axis < 2; axis++) {
    const u0 = a[axis];
    const d = b[axis] - u0;
    if (Math.abs(d) < 1e-9) continue;
    const lo = Math.min(u0, u0 + d);
    const hi = Math.max(u0, u0 + d);
    for (let g = Math.floor(lo / CELL) + 1; g * CELL < hi; g++) out.push((g * CELL - u0) / d);
  }
}

/** A point laid on the ground at the road's lift, into `out`. */
function lay(p: P, out: number[]): void {
  out.push(p[0], groundHeight(p[0], p[1]) + MAP_ROAD_LIFT, p[1]);
}

/** Triangle a, b, c laid on the ground, wound to face up (+Y). */
function triangle(a: P, b: P, c: P, out: number[]): void {
  // Seen from above with +x east and +z south, facing up is clockwise in (x, z).
  const turn = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  if (Math.abs(turn) < 1e-9) return;
  lay(a, out);
  if (turn < 0) {
    lay(b, out);
    lay(c, out);
  } else {
    lay(c, out);
    lay(b, out);
  }
}

function geometryOf(positions: number[]): BufferGeometry {
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3));
  return geometry;
}

/** A ribbon's rows, filled in every STEP m and wherever its middle crosses a grid line, cut into pieces about PIECE m long. */
function ribbonPieces(r: RoadRibbon): { rows: Row[]; at: P }[] {
  const rows: Row[] = [];
  for (let k = 0; k < r.mid.length; k++) {
    const row: Row = [r.left[k], r.mid[k], r.right[k]];
    if (k > 0) {
      const prev = rows[rows.length - 1];
      const ts: number[] = [];
      const steps = Math.ceil(Math.hypot(row[1][0] - prev[1][0], row[1][1] - prev[1][1]) / STEP);
      for (let s = 1; s < steps; s++) ts.push(s / steps);
      gridCuts(prev[1], row[1], ts);
      ts.sort((a, b) => a - b);
      let last = 0;
      for (const t of ts) {
        if (t - last < 1e-4 || t > 1 - 1e-4) continue;
        last = t;
        rows.push([lerp(prev[0], row[0], t), lerp(prev[1], row[1], t), lerp(prev[2], row[2], t)]);
      }
    }
    rows.push(row);
  }
  const out: { rows: Row[]; at: P }[] = [];
  let piece: Row[] = [rows[0]];
  let length = 0;
  for (let k = 1; k < rows.length; k++) {
    length += Math.hypot(rows[k][1][0] - rows[k - 1][1][0], rows[k][1][1] - rows[k - 1][1][1]);
    piece.push(rows[k]);
    if (length >= PIECE || k === rows.length - 1) {
      out.push({ rows: piece, at: piece[piece.length >> 1][1] });
      piece = [rows[k]];
      length = 0;
    }
  }
  return out;
}

function ribbonGeometry(rows: readonly Row[]): BufferGeometry {
  const positions: number[] = [];
  for (let i = 1; i < rows.length; i++) {
    const a = rows[i - 1];
    const b = rows[i];
    for (let j = 0; j < 2; j++) {
      triangle(a[j], a[j + 1], b[j + 1], positions);
      triangle(a[j], b[j + 1], b[j], positions);
    }
  }
  return geometryOf(positions);
}

/** A junction's corner fill: its fan, each triangle cut into smaller ones no more than about STEP m across, so it follows the ground. */
function fanGeometry(f: RoadFan): BufferGeometry {
  const positions: number[] = [];
  const c = f.centre;
  for (let k = 1; k < f.rim.length; k++) {
    const a = f.rim[k - 1];
    const b = f.rim[k];
    const far = Math.max(Math.hypot(a[0] - c[0], a[1] - c[1]), Math.hypot(b[0] - c[0], b[1] - c[1]));
    const m = Math.max(1, Math.ceil(far / STEP));
    // Bands out from the centre: band l runs from l/m to (l+1)/m of the way to the rim.
    for (let l = 0; l < m; l++) {
      const a0 = lerp(c, a, l / m);
      const b0 = lerp(c, b, l / m);
      const a1 = lerp(c, a, (l + 1) / m);
      const b1 = lerp(c, b, (l + 1) / m);
      if (l === 0) triangle(c, a1, b1, positions);
      else {
        triangle(a0, a1, b1, positions);
        triangle(a0, b1, b0, positions);
      }
    }
  }
  return geometryOf(positions);
}

/** The active map's own roads in pieces, each with the (x, z) to file it under. */
export function mapRoadParts(roads: readonly MapRoad[] = MAP_ROADS): { part: Part; x: number; z: number }[] {
  const out: { part: Part; x: number; z: number }[] = [];
  const { ribbons, fans } = roadLayout(roads);
  for (const r of ribbons) {
    for (const { rows, at } of ribbonPieces(r))
      out.push({ part: { geometry: ribbonGeometry(rows), color: ROAD_DIRT }, x: at[0], z: at[1] });
  }
  for (const f of fans) out.push({ part: { geometry: fanGeometry(f), color: ROAD_DIRT }, x: f.centre[0], z: f.centre[1] });
  return out;
}
