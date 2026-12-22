/**
 * A top-down map of each of the game's maps (docs/world-map.md): the
 * ground's relief, the range, the biathlon course, the firing lanes, the
 * obstacles and the enemies, all read from the simulation's own numbers,
 * so the maps are redrawn rather than kept up by hand. `node
 * scripts/draw-map.mjs` bundles this and renders the page it builds for
 * each map to docs/images/ (world-map.png for the training area,
 * world-map-<id>.png for the others).
 *
 * World space as src/sim/terrain.ts: +X east, -Z north (the tank's starting
 * heading), m. The training area repeats every TILE, so its map shows a
 * little more than one tile, with the copies of the tile's things beyond
 * it faded and the tile's own edge dashed; a finite map (F5.13) is shown
 * whole, with the line its woods stop the tank on.
 */

import { AMBUSH } from '../src/sim/ambush.js';
import { COLUMN_ROUTE } from '../src/sim/column.js';
import { MAP_ROADS } from '../src/sim/map-roads.js';
import { FARM_X, ROAD_Z, SPUR } from '../src/sim/maps/ambush.js';
import { ROUTES } from '../src/sim/report-points.js';
import { RANGE_TARGETS, targetFoot, MARKER_RANGES, markerFoot, ROAD } from '../src/sim/range.js';
import {
  BOX_X,
  boxSpot,
  BRIDGE,
  BYPASS,
  BYPASS_PATH,
  COURSE,
  COURSE_PATH,
  COURSE_START,
  COURSE_TARGETS,
  FIRING_BOX,
  GATES,
  JOIN,
  LINE_RANGE_SPAN,
  LINE_RANGES,
  MUD,
  PENALTY,
  PENALTY_GATE,
  PENALTY_PATH,
  samplePath,
  setLineRanges,
  SLALOM,
  SLALOM_POSTS,
  waterDepth,
} from '../src/sim/course.js';
import { COURSE_SIGNS } from '../src/sim/course-signs.js';
import { ENEMY_GUNS } from '../src/sim/enemy-guns.js';
import { ENEMY_TANKS, HILL_TANKS } from '../src/sim/enemy-tanks.js';
import { SCENARIO } from '../src/sim/combat.js';
import { groundHeight, OBSTACLES, TILE, wrapTile } from '../src/sim/terrain.js';
import { CROP_COLOUR, fieldAt } from '../src/sim/scenery.js';
import { activeMap, useMap } from '../src/sim/maps/active-map.js';
import { pastEdgeLine } from '../src/sim/maps/map-areas.js';
import { FIRING_LANES, HILL, laneDirection, STREAM, WOODS_LANE } from '../src/sim/maps/biathlon.js';
import type { MapDef } from '../src/sim/maps/map-def.js';
export { MAPS } from '../src/sim/maps/map-list.js';
import { crestAt, FAR_RIDGE, farCrestAt, FOLD, foldAt, GULLY, gullyAt, HILL_MAP, RIDGE } from '../src/sim/maps/hill.js';
import { LANE_WALLS, TRAINING } from '../src/sim/maps/training.js';
import { HILL as HOLD } from '../src/sim/hill.js';
import { CONVOY, convoyPoint, ESCORT_BRIDGE, ESCORT_MAP, riverZ, VILLAGE } from '../src/sim/maps/escort.js';
import { FLAG_RING, FORDS, TWO_FARMS } from '../src/sim/maps/two-farms.js';
import { MAP_BRIDGES, MAP_WATERS } from '../src/sim/map-bridges.js';
import { MAP_WOODS } from '../src/sim/map-woods.js';

type Window = { west: number; east: number; north: number; south: number };

/** The window the training area's map shows, world m: a tile and a bit, placed so the range, the hill and the column's road each read whole. */
export const MAP_WINDOW: Readonly<Window> = { west: -360, east: 660, north: -740, south: 100 };
/** The window a map's page shows: the training area's above, or a finite map whole with a margin. */
export function mapWindow(map: MapDef): Readonly<Window> {
  if (map.repeats) return MAP_WINDOW;
  const half = map.size / 2 + 40;
  return { west: -half, east: half, north: -half, south: half };
}
/** The ground's relief is sampled this far apart, m. */
const STEP = 4;

/** The page being drawn: its window and its size, m. */
let WIN: Readonly<Window> = MAP_WINDOW;
let W = 0;
let H = 0;
const LEGEND = 350;

/** Each copy of the tile that (x, z) (tile-local) shows in, inside the window by `pad` m: [x, z, whether it is the tile's own]. A finite map has only its own. */
function copies(x: number, z: number, pad = 40): [number, number, boolean][] {
  const out: [number, number, boolean][] = [];
  const n = activeMap().repeats ? 1 : 0;
  for (let i = -n; i <= n; i++) {
    for (let j = -n; j <= n; j++) {
      const cx = x + i * TILE;
      const cz = z + j * TILE;
      if (cx < WIN.west - pad || cx > WIN.east + pad || cz < WIN.north - pad || cz > WIN.south + pad) continue;
      out.push([cx, cz, i === 0 && j === 0]);
    }
  }
  return out;
}

const f1 = (v: number) => (Math.round(v * 10) / 10).toString();
const pts = (list: readonly (readonly [number, number])[]) => list.map(([x, z]) => `${f1(x)},${f1(z)}`).join(' ');
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');

/** A label with a pale halo, world m. */
function label(
  x: number,
  z: number,
  text: string,
  opts: { size?: number; anchor?: 'start' | 'middle' | 'end'; color?: string; weight?: number } = {},
): string {
  const { size = 11, anchor = 'start', color = '#1d2318', weight = 600 } = opts;
  return `<text x="${f1(x)}" y="${f1(z)}" font-size="${size}" text-anchor="${anchor}" fill="${color}" font-weight="${weight}" class="halo">${esc(text)}</text>`;
}

/** The ground's height every STEP m over the window, rows north to south. */
function relief(): { cols: number; rows: number; heights: number[]; water: number[]; tint: number[]; grass: number } {
  const cols = Math.round(W / STEP) + 1;
  const rows = Math.round(H / STEP) + 1;
  const heights: number[] = [];
  const water: number[] = [];
  // Each sample's field colour (F6.6), or -1 for the map's grass.
  const tint: number[] = [];
  const map = activeMap();
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const x = WIN.west + c * STEP;
      const z = WIN.north + r * STEP;
      heights.push(Math.round(groundHeight(x, z) * 100) / 100);
      water.push(waterDepth(x, z) > 0.02 ? 1 : 0);
      const field = fieldAt(map, wrapTile(x), wrapTile(z));
      tint.push(field ? CROP_COLOUR[field.crop][0] : -1);
    }
  }
  return { cols, rows, heights, water, tint, grass: map.scenery?.palette.grass ?? 0x96b070 };
}

/** A tank seen from above at (x, z), facing north. */
const tank = (x: number, z: number, color: string) =>
  `<g transform="translate(${f1(x)} ${f1(z)})"><rect x="-3" y="-3.5" width="6" height="7" rx="1" fill="${color}" stroke="#111" stroke-width="0.8"/><line x1="0" y1="0" x2="0" y2="-9" stroke="#111" stroke-width="1.4"/></g>`;

/** The map's overlay: everything that stands on the ground, in world m. */
function overlay(): string {
  const out: string[] = [];
  const faded = (own: boolean) => (own ? '' : ' opacity="0.45"');
  const map = activeMap();
  const range = map.fixtures.includes('range');
  const course = map.fixtures.includes('course');
  const hill = map.id === HILL_MAP.id;

  if (map.repeats) {
    // The tile's own edge.
    out.push(
      `<rect x="${-TILE / 2}" y="${-TILE / 2}" width="${TILE}" height="${TILE}" fill="none" stroke="#2a3140" stroke-width="1.5" stroke-dasharray="10 7" opacity="0.7"/>`,
    );
  } else if (map.edge) {
    // A finite map's edge, the woods inside it and the line they stop the tank on.
    const half = map.size / 2;
    const { barrier, wiggle } = map.edge;
    if (wiggle === undefined) {
      const line = half - barrier;
      out.push(
        `<path d="M${-half} ${-half}H${half}V${half}H${-half}Z M${-line} ${-line}V${line}H${line}V${-line}Z" fill="#2f5230" fill-rule="evenodd" opacity="0.55"/>`,
      );
      out.push(
        `<rect x="${-line}" y="${-line}" width="${2 * line}" height="${2 * line}" fill="none" stroke="#1d3a1e" stroke-width="2.2"/>`,
      );
    } else {
      // A winding line (F5.15): out along 1,440 rays from the middle to where each is past it.
      const pts: string[] = [];
      for (let i = 0; i < 1440; i++) {
        const a = (i / 1440) * 2 * Math.PI;
        const sx = Math.cos(a);
        const sz = Math.sin(a);
        let lo = 0;
        let hi = half * 1.5;
        for (let k = 0; k < 24; k++) {
          const mid = (lo + hi) / 2;
          if (pastEdgeLine(half, barrier, wiggle, sx * mid, sz * mid)) hi = mid;
          else lo = mid;
        }
        pts.push(`${f1(sx * lo)} ${f1(sz * lo)}`);
      }
      const line = `M${pts.join('L')}Z`;
      out.push(`<path d="M${-half} ${-half}H${half}V${half}H${-half}Z ${line}" fill="#2f5230" fill-rule="evenodd" opacity="0.55"/>`);
      out.push(`<path d="${line}" fill="none" stroke="#1d3a1e" stroke-width="2.2"/>`);
    }
    out.push(
      `<rect x="${-half}" y="${-half}" width="${2 * half}" height="${2 * half}" fill="none" stroke="#2a3140" stroke-width="1.5" stroke-dasharray="10 7" opacity="0.7"/>`,
    );
  }

  // The roads: up the range (x ≡ 0) and across the start (z ≡ 0).
  for (let i = -1; i <= 1 && range; i++) {
    const x = i * TILE;
    if (x >= WIN.west && x <= WIN.east)
      out.push(
        `<rect x="${x - ROAD.halfWidth}" y="${WIN.north}" width="${2 * ROAD.halfWidth}" height="${H}" fill="#c9b48a" opacity="0.9"/>`,
      );
    const z = i * TILE;
    if (z >= WIN.north && z <= WIN.south)
      out.push(
        `<rect x="${WIN.west}" y="${z - ROAD.crossHalfWidth}" width="${W}" height="${2 * ROAD.crossHalfWidth}" fill="#c9b48a" opacity="0.9"/>`,
      );
  }

  // The map's own roads (F5.15), water and bridges (F5.16).
  // A river in a 'channel' bed is drawn along its line, as wide as its water; other water as its rectangles.
  const channels = activeMap().ground.reliefs.filter((r) => r.kind === 'channel');
  const waterY = MAP_WATERS[0]?.y;
  if (channels.length > 0 && waterY != null) {
    for (const c of channels) {
      const width = 2 * c.half * (1 + waterY / c.depth);
      const points = c.lines.map((l) => `${f1(l.x)},${f1(l.z)}`);
      const last = c.lines[c.lines.length - 1];
      points.push(`${f1(last.x + Math.sin(last.bearing) * last.length)},${f1(last.z - Math.cos(last.bearing) * last.length)}`);
      out.push(
        `<polyline points="${points.join(' ')}" fill="none" stroke="#3f86c7" stroke-width="${f1(width)}" stroke-linejoin="round" opacity="0.85"/>`,
      );
    }
  } else
    for (const w of MAP_WATERS)
      out.push(
        `<rect x="${f1(w.west)}" y="${f1(w.north)}" width="${f1(w.east - w.west)}" height="${f1(w.south - w.north)}" fill="#3f86c7" opacity="0.85"/>`,
      );
  // Its own woods (F5.16), from their outlines.
  for (const w of MAP_WOODS)
    out.push(
      `<polygon points="${w.outline.map(([x, z]) => `${f1(x)},${f1(z)}`).join(' ')}" fill="#2f5230" opacity="0.7" stroke="#1d3a1e" stroke-width="1.2"/>`,
    );
  for (const r of MAP_ROADS)
    out.push(
      `<line x1="${f1(r.from[0])}" y1="${f1(r.from[1])}" x2="${f1(r.to[0])}" y2="${f1(r.to[1])}" stroke="#c9b48a" stroke-width="${2 * r.half}" stroke-linecap="round" opacity="0.9"/>`,
    );
  for (const b of MAP_BRIDGES) {
    const [w, h] = b.alongZ ? [2 * b.half + 0.8, b.length] : [b.length, 2 * b.half + 0.8];
    out.push(
      `<rect x="${f1(b.x - w / 2)}" y="${f1(b.z - h / 2)}" width="${f1(w)}" height="${f1(h)}" fill="#a69c8a" stroke="#3b3630" stroke-width="1.2"/>`,
    );
  }

  // The firing lanes' flat strips.
  const d: [number, number] = [0, 0];
  if (course)
    FIRING_LANES.forEach((l) => {
      laneDirection(l, d);
      const rx = -d[1];
      const rz = d[0];
      const a = [l.x + rx * l.half, l.z + rz * l.half] as const;
      const b = [l.x - rx * l.half, l.z - rz * l.half] as const;
      const corners = [a, [a[0] + d[0] * l.length, a[1] + d[1] * l.length], [b[0] + d[0] * l.length, b[1] + d[1] * l.length], b] as const;
      for (const [cx, cz, own] of copies(l.x, l.z, 700)) {
        const shifted = corners.map(([x, z]) => [x + cx - l.x, z + cz - l.z] as const);
        out.push(
          `<polygon points="${pts(shifted)}" fill="#f3efc4" opacity="${own ? 0.35 : 0.15}" stroke="#b7a64a" stroke-width="0.8" stroke-dasharray="4 4"/>`,
        );
      }
    });

  // The course: its gravel track, the penalty loop and the bypass, the mud and the bridge.
  const loop = samplePath(COURSE_PATH, 0, COURSE_PATH.length, 4).map((p) => [p.x, p.z] as const);
  const penalty = samplePath(PENALTY_PATH, 0, PENALTY_PATH.length, 3).map((p) => [p.x, p.z] as const);
  const bypass = samplePath(BYPASS_PATH, 0, BYPASS_PATH.length, 2).map((p) => [p.x, p.z] as const);
  for (const [cx, cz, own] of course ? copies(0, 0, 800) : []) {
    const shift = (list: readonly (readonly [number, number])[]) => list.map(([x, z]) => [x + cx, z + cz] as const);
    const g = `<g${faded(own)}>`;
    out.push(g);
    out.push(
      `<polyline points="${pts(shift(loop))}" fill="none" stroke="#a49a86" stroke-width="${2 * COURSE.halfWidth}" stroke-linejoin="round"/>`,
    );
    out.push(
      `<polyline points="${pts(shift(penalty))}" fill="none" stroke="#a49a86" stroke-width="${2 * PENALTY.halfWidth}" stroke-linejoin="round"/>`,
    );
    out.push(
      `<polyline points="${pts(shift(bypass))}" fill="none" stroke="#b3a98f" stroke-width="${2 * BYPASS.halfWidth}" stroke-linejoin="round"/>`,
    );
    out.push(
      `<rect x="${MUD.from + cx}" y="${COURSE.south - MUD.half + cz}" width="${MUD.to - MUD.from}" height="${2 * MUD.half}" fill="#6b4f2e" opacity="0.85"/>`,
    );
    out.push(
      `<rect x="${BRIDGE.x - 3 + cx}" y="${BRIDGE.z - BRIDGE.length / 2 + cz}" width="6" height="${BRIDGE.length}" fill="#5d6670" stroke="#2f343a" stroke-width="0.6"/>`,
    );
    // The gates, the finish line heavier.
    GATES.forEach((gate, i) => {
      const fx = -Math.sin(gate.heading);
      const fz = -Math.cos(gate.heading);
      const [x0, z0] = [gate.x + cx - fz * gate.half, gate.z + cz + fx * gate.half];
      const [x1, z1] = [gate.x + cx + fz * gate.half, gate.z + cz - fx * gate.half];
      out.push(
        `<line x1="${f1(x0)}" y1="${f1(z0)}" x2="${f1(x1)}" y2="${f1(z1)}" stroke="${i === 0 ? '#111' : '#d23c2c'}" stroke-width="${i === 0 ? 2.4 : 1.2}"/>`,
      );
    });
    {
      const gate = PENALTY_GATE;
      const fx = -Math.sin(gate.heading);
      const fz = -Math.cos(gate.heading);
      out.push(
        `<line x1="${f1(gate.x + cx - fz * gate.half)}" y1="${f1(gate.z + cz + fx * gate.half)}" x2="${f1(gate.x + cx + fz * gate.half)}" y2="${f1(gate.z + cz - fx * gate.half)}" stroke="#e08a00" stroke-width="1.4"/>`,
      );
    }
    for (const [x, z] of SLALOM_POSTS) out.push(`<circle cx="${f1(x + cx)}" cy="${f1(z + cz)}" r="0.9" fill="#c0262d"/>`);
    for (const s of COURSE_SIGNS)
      out.push(
        `<rect x="${f1(s.x + cx - 1.2)}" y="${f1(s.z + cz - 1.2)}" width="2.4" height="2.4" fill="${s.kind === 'chevron' ? '#e6b800' : '#f7f7f2'}" stroke="#222" stroke-width="0.5"/>`,
      );
    // The firing boxes.
    BOX_X.forEach((bx) => {
      // Along the stadium's straight (east-west).
      out.push(
        `<rect x="${bx - FIRING_BOX.length / 2 + cx}" y="${COURSE.south - FIRING_BOX.width / 2 + cz}" width="${FIRING_BOX.length}" height="${FIRING_BOX.width}" fill="none" stroke="#2c62c9" stroke-width="1.4"/>`,
      );
    });
    out.push('</g>');
  }

  // The obstacles: rocks, walls (the lane's cover walls darker), fences (a pale dashed bar: no cover) and houses; not the line the woods stop the tank on, drawn above.
  for (const o of OBSTACLES) {
    if (o.kind === 'edge') continue;
    const cover = LANE_WALLS.includes(o);
    for (const [x, z, own] of copies(o.x, o.z)) {
      // A map's woods are drawn from their outlines, below.
      if (o.kind === 'wood') continue;
      if (o.kind === 'hedge') {
        const deg = (-o.yaw * 180) / Math.PI;
        out.push(
          `<rect x="${f1(-o.hx - 0.3)}" y="${f1(-o.hz)}" width="${f1(2 * o.hx + 0.6)}" height="${f1(2 * o.hz)}" fill="#3e6a2f" transform="translate(${f1(x)} ${f1(z)}) rotate(${f1(deg)})"${faded(own)}/>`,
        );
      } else if (o.kind === 'tree') {
        out.push(`<circle cx="${f1(x)}" cy="${f1(z)}" r="2.6" fill="#3e6a2f" stroke="#24401b" stroke-width="0.5"${faded(own)}/>`);
      } else if (o.kind === 'fence') {
        const deg = (-o.yaw * 180) / Math.PI;
        out.push(
          `<rect x="${f1(-o.hx)}" y="-0.7" width="${f1(2 * o.hx)}" height="1.4" fill="#f6eed6" stroke="#7a4a16" stroke-width="0.9" stroke-dasharray="2.6 1.1" transform="translate(${f1(x)} ${f1(z)}) rotate(${f1(deg)})"${faded(own)}/>`,
        );
      } else if (o.kind === 'rock') {
        out.push(
          `<circle cx="${f1(x)}" cy="${f1(z)}" r="${f1(Math.max(1.6, o.r))}" fill="#8b8d8f" stroke="#4c4e50" stroke-width="0.5"${faded(own)}/>`,
        );
      } else {
        const deg = (-o.yaw * 180) / Math.PI;
        const fill = o.kind === 'house' ? '#a0583a' : cover ? '#3d3a35' : '#6f6a62';
        const hz = Math.max(o.hz, o.kind === 'wall' ? 1.2 : o.hz);
        out.push(
          `<rect x="${f1(-o.hx)}" y="${f1(-hz)}" width="${f1(2 * o.hx)}" height="${f1(2 * hz)}" fill="${fill}" transform="translate(${f1(x)} ${f1(z)}) rotate(${f1(deg)})"${faded(own)}/>`,
        );
      }
    }
  }

  // The range: its targets and the markers beside its road.
  for (const r of range ? MARKER_RANGES : []) {
    const [mx, mz] = markerFoot(r);
    for (const [x, z, own] of copies(mx, mz)) {
      out.push(
        `<rect x="${f1(x - 1.2)}" y="${f1(z - 1.2)}" width="2.4" height="2.4" fill="#fff" stroke="#333" stroke-width="0.6"${faded(own)}/>`,
      );
      if (own) out.push(label(x + 4, z + 4, `${r} m`, { size: 8, color: '#3b3b3b', weight: 500 }));
    }
  }
  RANGE_TARGETS.forEach((t, i) => {
    const [tx, tz] = targetFoot(i);
    for (const [x, z, own] of copies(tx, tz)) {
      out.push(
        `<rect x="${f1(x - 4)}" y="${f1(z - 2)}" width="8" height="4" fill="#d9d9d9" stroke="#111" stroke-width="1.2"${faded(own)}/>`,
      );
      if (own) out.push(label(x - 8, z + 4, `${t.range} m ${t.kind}`, { anchor: 'end', size: 10 }));
    }
  });

  // The firing lines: each line of fire out to 700 m, the span a race picks its boards in, and the boards where they stand before any race.
  setLineRanges(LINE_RANGES);
  if (course)
    BOX_X.forEach((_, k) => {
      const [bx, bz] = boxSpot(k);
      laneDirection(FIRING_LANES[k], d);
      const [lo, hi] = LINE_RANGE_SPAN[k];
      for (const [cx, cz] of copies(bx, bz, 760)) {
        const ox = cx - bx;
        const oz = cz - bz;
        out.push(
          `<line x1="${f1(cx)}" y1="${f1(cz)}" x2="${f1(cx + d[0] * 700)}" y2="${f1(cz + d[1] * 700)}" stroke="#2c62c9" stroke-width="0.9" stroke-dasharray="6 4" opacity="0.8"/>`,
        );
        out.push(
          `<line x1="${f1(cx + d[0] * lo)}" y1="${f1(cz + d[1] * lo)}" x2="${f1(cx + d[0] * hi)}" y2="${f1(cz + d[1] * hi)}" stroke="#2c62c9" stroke-width="5" opacity="0.35" stroke-linecap="round"/>`,
        );
        COURSE_TARGETS.filter((t) => t.line === k).forEach((t) => {
          out.push(`<circle cx="${f1(t.x + ox)}" cy="${f1(t.z + oz)}" r="2.2" fill="#fff" stroke="#111" stroke-width="1"/>`);
        });
        const near = COURSE_TARGETS[k * 3];
        // Named only where the whole name fits in the window.
        if (near.x + ox - 6 > WIN.west + 160)
          out.push(
            label(near.x + ox - 6, near.z + oz + 3, `Line ${k + 1} boards, ${lo}–${hi} m`, { size: 10, anchor: 'end', color: '#173f8f' }),
          );
      }
    });

  // The enemies: the guns (their barrels' way) and the tanks' routes.
  ENEMY_GUNS.forEach((g) => {
    for (const [x, z, own] of copies(g.x, g.z)) {
      const tip = [x + Math.sin(g.yaw) * 14, z + Math.cos(g.yaw) * 14];
      out.push(
        `<g${faded(own)}><line x1="${f1(x)}" y1="${f1(z)}" x2="${f1(tip[0])}" y2="${f1(tip[1])}" stroke="#a3161a" stroke-width="1.6"/><circle cx="${f1(x)}" cy="${f1(z)}" r="4" fill="#d7262b" stroke="#5c0a0c" stroke-width="1"/></g>`,
      );
      out.push(label(x + 7, z - 6, g.name, { size: 10, color: own ? '#8c1014' : '#8c101488' }));
    }
  });
  ENEMY_TANKS.forEach((t) => {
    const [a, b] = t.points;
    for (const [x, z, own] of copies(a[0], a[1], 200)) {
      const ox = x - a[0];
      const oz = z - a[1];
      out.push(
        `<line x1="${f1(a[0] + ox)}" y1="${f1(a[1] + oz)}" x2="${f1(b[0] + ox)}" y2="${f1(b[1] + oz)}" stroke="#d7262b" stroke-width="2.4" stroke-dasharray="8 5"${faded(own)}/>`,
      );
      out.push(
        label((a[0] + b[0]) / 2 + ox, (a[1] + b[1]) / 2 + oz - 8, `${t.name}'s route`, {
          size: 10,
          anchor: 'middle',
          color: own ? '#8c1014' : '#8c101488',
        }),
      );
    }
  });

  // Hold the hill (F5.9) on the hill ridge (F5.14): the crest, the hull-down band behind it, the far ridge's crest, the fold and its dry stream bed, and the four attackers' routes to the foot of the forward slope.
  if (hill) {
    // The lines wind (F5.14's second layout): each drawn through its points 8 m apart.
    const along = (from: number, to: number, z: (x: number) => number, dz = 0): string[] => {
      const pts: string[] = [];
      for (let x = from; x <= to; x += 8) pts.push(`${f1(x)},${f1(z(x) + dz)}`);
      return pts;
    };
    const h = RIDGE;
    out.push(`<polyline points="${along(h.west, h.east, crestAt).join(' ')}" fill="none" stroke="#6b4a1f" stroke-width="2.4"/>`);
    out.push(
      `<polygon points="${[...along(h.west, h.east, crestAt, 28), ...along(h.west, h.east, crestAt, 36).reverse()].join(' ')}" fill="#e0b84a" opacity="0.45"/>`,
    );
    out.push(label(h.east + 8, crestAt(h.east) + 4, 'Crest to hold', { size: 11, color: '#4f3613' }));
    const f = FAR_RIDGE;
    out.push(
      `<polyline points="${along(f.west, f.east, farCrestAt).join(' ')}" fill="none" stroke="#6b4a1f" stroke-width="1.6" stroke-dasharray="7 4"/>`,
    );
    out.push(label(f.east + 8, farCrestAt(f.east) + 4, 'Far ridge', { size: 11, color: '#4f3613' }));
    out.push(`<polyline points="${along(FOLD.from, FOLD.to, foldAt).join(' ')}" fill="none" stroke="#8a6a2f" stroke-width="1.4"/>`);
    out.push(label(FOLD.from - 8, foldAt(FOLD.from) + 4, 'Fold', { size: 10, anchor: 'end', color: '#4f3613' }));
    out.push(
      `<polyline points="${along(GULLY.from, GULLY.to, gullyAt).join(' ')}" fill="none" stroke="#5a7da0" stroke-width="1.2" stroke-dasharray="3 3"/>`,
    );
    out.push(label(GULLY.from - 8, gullyAt(GULLY.from) + 4, 'Dry stream bed (dead ground)', { size: 10, anchor: 'end', color: '#2f4f6f' }));
    HILL_TANKS.forEach((t) => {
      const pts = t.points.map(([x, z]) => `${f1(x)},${f1(z)}`).join(' ');
      out.push(`<polyline points="${pts}" fill="none" stroke="#e0662b" stroke-width="2" stroke-dasharray="5 4"/>`);
      const [ex, ez] = t.points[t.points.length - 1];
      out.push(`<circle cx="${f1(ex)}" cy="${f1(ez)}" r="2.6" fill="#e0662b"/>`);
      const [sx, sz] = t.points[0];
      out.push(label(sx, sz - 8, t.name, { size: 10, anchor: 'middle', color: '#8c3a10' }));
    });
    out.push(tank(HOLD.startX, HOLD.startZ, '#5f7a3a'));
    out.push(label(HOLD.startX + 8, HOLD.startZ + 14, 'Hold the hill starts here', { size: 10 }));
  }

  // Ambush a column (F5.15, its own map): the column's way along its road and up the farm road, the ambush spot behind the wall, and the march from SP.
  if (COLUMN_ROUTE.points.length > 1) {
    const way = COLUMN_ROUTE.points.map(([x, z]) => `${f1(x)},${f1(z + 9)}`).join(' ');
    out.push(`<polyline points="${way}" fill="none" stroke="#d7262b" stroke-width="2.4" stroke-dasharray="8 5"/>`);
    const [sx, sz] = COLUMN_ROUTE.points[0];
    out.push(`<circle cx="${f1(sx)}" cy="${f1(sz + 9)}" r="3" fill="#d7262b"/>`);
    out.push(label(sx + 6, sz + 24, "The column's start (from the east)", { size: 10, color: '#8c1014' }));
    const [ex, ez] = COLUMN_ROUTE.points[COLUMN_ROUTE.points.length - 1];
    out.push(label(ex + 8, ez + 4, 'Got away', { size: 10, color: '#8c1014' }));
    out.push(`<circle cx="${f1(AMBUSH.x)}" cy="${f1(AMBUSH.z)}" r="4" fill="none" stroke="#7a2bb5" stroke-width="2"/>`);
    out.push(label(AMBUSH.x + 120, AMBUSH.z + 18, 'Ambush spot, behind the wall line', { size: 10, color: '#5b1d8a', anchor: 'middle' }));
    const march = ROUTES.ambush;
    const legs = [[map.start.x, map.start.z], ...march.points.map((p) => [p.x, p.z])].map(([x, z]) => `${f1(x)},${f1(z)}`).join(' ');
    out.push(`<polyline points="${legs}" fill="none" stroke="#2c62c9" stroke-width="1.4" stroke-dasharray="6 4"/>`);
    for (const p of march.points.slice(0, -1)) out.push(label(p.x + 6, p.z + 4, p.label, { size: 9, color: '#173f8f' }));
    out.push(label(SPUR.at, SPUR.from - 4, 'Spur', { size: 10, anchor: 'middle', color: '#4f3613' }));
    out.push(label(FARM_X - 40, ROAD_Z - 50, 'Farm', { size: 10, anchor: 'middle' }));
  }

  // The Battle scenario's objective: the lane level with the 500 m board.
  for (const [x, z, own] of range ? copies(0, SCENARIO.objectiveZ) : []) {
    if (!own) continue;
    out.push(`<line x1="${x - 18}" y1="${z}" x2="${x + 18}" y2="${z}" stroke="#7a2bb5" stroke-width="2.2"/>`);
    out.push(label(x + 22, z + 4, 'Battle objective', { size: 10, color: '#5b1d8a' }));
  }

  // The tank's start and the course's start, each facing north.
  out.push(tank(map.start.x, map.start.z, '#5f7a3a'));
  out.push(label(map.start.x + 8, map.start.z + 14, 'Start', { size: 11 }));
  if (course && (COURSE_START.x !== map.start.x || COURSE_START.z !== map.start.z))
    out.push(tank(COURSE_START.x, COURSE_START.z, '#5f7a3a'));
  if (range) {
    out.push(label(-10, WIN.north + 16, 'Range road', { anchor: 'end', size: 10 }));
    out.push(label(WIN.west + 8, -8, 'Cross road', { size: 10 }));
  }
  if (map.id === ESCORT_MAP.id) {
    // The convoy (F5.16): where the trucks wait, where they are going, and the places on the way.
    const truck = convoyPoint(-80);
    out.push(
      `<rect x="${f1(truck.x - 3)}" y="${f1(truck.z - 32)}" width="6" height="64" fill="#e8e2c8" stroke="#555" stroke-width="0.8"/>`,
    );
    out.push(label(truck.x + 10, truck.z + 6, 'Convoy forms up', { size: 10 }));
    const end = convoyPoint(CONVOY.end);
    out.push(`<circle cx="${f1(end.x)}" cy="${f1(end.z)}" r="9" fill="none" stroke="#7a2bb5" stroke-width="2.4"/>`);
    out.push(label(end.x + 14, end.z + 16, 'Convoy destination: the farm', { size: 11, color: '#5b1d8a' }));
    out.push(label(VILLAGE.x - 60, VILLAGE.z - 30, 'Village', { anchor: 'end', size: 13 }));
    out.push(label(-560, 600, 'Long Wood', { anchor: 'middle', size: 12, color: '#e9f0dc' }));
    out.push(label(-700, riverZ(-700) - 24, 'River (too deep to ford)', { size: 11, color: '#173f8f' }));
    out.push(label(ESCORT_BRIDGE.x + 12, ESCORT_BRIDGE.z + 4, 'Bridge', { size: 11 }));
    const tanksIn = convoyPoint(CONVOY.tanksAtD);
    out.push(
      `<line x1="${f1(tanksIn.x - 14)}" y1="${f1(tanksIn.z - 14)}" x2="${f1(tanksIn.x + 14)}" y2="${f1(tanksIn.z + 14)}" stroke="#d7262b" stroke-width="1.6"/>`,
    );
    out.push(label(tanksIn.x + 16, tanksIn.z + 20, 'Lead truck here: enemy tanks come up', { size: 9, color: '#8c1014' }));
    const ambush = convoyPoint(CONVOY.ambushD);
    out.push(label(ambush.x + 14, ambush.z, 'Ambush puts the tank here', { size: 9 }));
  }
  if (map.teams) {
    // A capture the flag map (F5.21): each team's flag and its ring, its start, its guns, and both teams' fighting positions.
    const colours = ['#2456a6', '#b8322a'];
    map.teams.forEach((t, k) => {
      const c = colours[k];
      out.push(
        `<circle cx="${f1(t.flag.x)}" cy="${f1(t.flag.z)}" r="${FLAG_RING / 2}" fill="none" stroke="${c}" stroke-width="2" stroke-dasharray="4 3"/>`,
      );
      out.push(
        `<line x1="${f1(t.flag.x)}" y1="${f1(t.flag.z)}" x2="${f1(t.flag.x)}" y2="${f1(t.flag.z - 22)}" stroke="#111" stroke-width="1.6"/><path d="M${f1(t.flag.x)} ${f1(t.flag.z - 22)} l14 4 l-14 4 Z" fill="${c}"/>`,
      );
      // Its spawns (docs/ctf-spawns.md): a ring, a bar across its way out, and its name; else its start line.
      const spawns = t.spawns ?? [{ name: '', ...t.start }];
      for (const s of spawns) {
        const rx = Math.cos(s.heading) * 14;
        const rz = -Math.sin(s.heading) * 14;
        out.push(
          `<circle cx="${f1(s.x)}" cy="${f1(s.z)}" r="24" fill="${c}" fill-opacity="0.12" stroke="${c}" stroke-width="2" stroke-dasharray="5 3"/>`,
        );
        out.push(`<path d="M${f1(s.x - rx)} ${f1(s.z - rz)} L${f1(s.x + rx)} ${f1(s.z + rz)}" stroke="${c}" stroke-width="4"/>`);
        if (s.name)
          out.push(
            label(
              s.x,
              s.z + (k === 0 ? 40 : -32),
              s.name.replace(/^./, (a) => a.toUpperCase()),
              { size: 11, anchor: 'middle', color: c, weight: 700 },
            ),
          );
      }
      for (const g of t.guns)
        out.push(
          `<circle cx="${f1(g.x)}" cy="${f1(g.z)}" r="5" fill="${c}" stroke="#fff" stroke-width="1.2"/><line x1="${f1(g.x)}" y1="${f1(g.z)}" x2="${f1(g.x + 16 * Math.sin(g.yaw))}" y2="${f1(g.z + 16 * Math.cos(g.yaw))}" stroke="${c}" stroke-width="2.4"/>`,
        );
      out.push(label(t.flag.x + 44, t.flag.z + (k === 0 ? 50 : -38), t.name, { anchor: 'start', size: 14, color: c, weight: 700 }));
    });
    for (const p of map.positions ?? []) {
      const c = colours[p.team ?? 0];
      // A chevron pointing the way the position faces.
      const fx = -Math.sin(p.heading);
      const fz = -Math.cos(p.heading);
      const rx = -fz;
      const rz = fx;
      out.push(
        `<path d="M${f1(p.x - fx * 5 + rx * 7)} ${f1(p.z - fz * 5 + rz * 7)} L${f1(p.x + fx * 5)} ${f1(p.z + fz * 5)} L${f1(p.x - fx * 5 - rx * 7)} ${f1(p.z - fz * 5 - rz * 7)}" fill="none" stroke="${c}" stroke-width="2.4" stroke-linejoin="round"/>`,
      );
    }
  }
  if (map.id === TWO_FARMS.id) {
    out.push(label(30, 40, 'Village and bridge', { size: 12 }));
    FORDS.forEach(([x, z], k) =>
      out.push(
        label(x + (k === 0 ? -16 : 16), z + 4, k === 0 ? 'West ford' : 'East ford', {
          anchor: k === 0 ? 'end' : 'start',
          size: 12,
          color: '#173f8f',
        }),
      ),
    );
    out.push(label(-650, riverZ(-650) - 30, 'River (deep but at the fords)', { size: 11, color: '#173f8f' }));
  }
  if (!course) return out.join('\n');

  // Names for the big things.
  out.push(
    label((COURSE.west + COURSE.east) / 2, (COURSE.north + COURSE.south) / 2 + 4, 'Biathlon course', { anchor: 'middle', size: 13 }),
  );
  out.push(label(BOX_X[0] - 10, COURSE.south + 16, 'Stadium: firing boxes', { size: 9, color: '#173f8f', anchor: 'end' }));
  out.push(label(JOIN.leave + 4, COURSE.south - 44, 'Penalty loop', { size: 9, anchor: 'middle' }));
  out.push(label(COURSE.east + 10, HILL.crest + 3, 'Long Hill', { size: 9 }));
  out.push(label(BRIDGE.x - 8, BRIDGE.z + 3, 'Bridge', { anchor: 'end', size: 9 }));
  out.push(label((MUD.from + MUD.to) / 2, COURSE.south + 24, 'Mud', { anchor: 'middle', size: 9 }));
  out.push(label(COURSE.west - 10, STREAM.at - 18, 'Ford', { anchor: 'end', size: 9 }));
  out.push(label((SLALOM.xs[0] + SLALOM.xs[3]) / 2, COURSE.north - 12, 'Slalom', { anchor: 'middle', size: 9 }));
  out.push(label(WOODS_LANE.x, COURSE.north + 4, 'Woods lane', { anchor: 'middle', size: 9, color: '#e9f0dc' }));
  return out.join('\n');
}

/** The legend, scale and north arrow, in the panel to the map's right (px). */
function legend(): string {
  const map = activeMap();
  const range = map.fixtures.includes('range');
  const course = map.fixtures.includes('course');
  const hill = map.id === HILL_MAP.id;
  const all: [
    string,
    string,
    'range' | 'course' | 'hill' | 'tile' | 'edge' | 'roads' | 'water' | 'woods' | 'enemy' | 'teams' | 'fences' | 'scenery' | '',
  ][] = [
    ['<rect x="0" y="-5" width="18" height="8" fill="#c9b48a"/>', 'Dirt roads', 'range'],
    ['<rect x="0" y="-5" width="18" height="8" fill="#a49a86"/>', 'Course track, penalty loop and bypass', 'course'],
    ['<rect x="0" y="-5" width="18" height="8" fill="#6b4f2e"/>', 'Mud', 'course'],
    ['<line x1="0" y1="-1" x2="18" y2="-1" stroke="#111" stroke-width="2.4"/>', 'Finish line', 'course'],
    ['<line x1="0" y1="-1" x2="18" y2="-1" stroke="#d23c2c" stroke-width="1.4"/>', 'Course gates', 'course'],
    ['<rect x="4" y="-7" width="8" height="12" fill="none" stroke="#2c62c9" stroke-width="1.4"/>', 'Firing boxes', 'course'],
    ['<line x1="0" y1="-1" x2="18" y2="-1" stroke="#2c62c9" stroke-dasharray="6 4"/>', 'Line of fire (to 700 m)', 'course'],
    ['<line x1="0" y1="-1" x2="18" y2="-1" stroke="#2c62c9" stroke-width="5" opacity="0.35"/>', 'Where a race stands the boards', 'course'],
    ['<circle cx="9" cy="-1" r="3" fill="#fff" stroke="#111"/>', 'Biathlon boards (400 / 500 m)', 'course'],
    [
      '<rect x="0" y="-6" width="18" height="10" fill="#f3efc4" stroke="#b7a64a" stroke-dasharray="3 3"/>',
      'Firing lanes (flat, kept clear)',
      'course',
    ],
    ['<rect x="3" y="-4" width="12" height="6" fill="#d9d9d9" stroke="#111"/>', 'Range targets', 'range'],
    ['<rect x="6" y="-4" width="6" height="6" fill="#fff" stroke="#333"/>', 'Range markers, every 100 m', 'range'],
    ['<rect x="0" y="-5" width="18" height="8" fill="#c9b48a"/>', 'Dirt road', 'roads'],
    ['<rect x="4" y="-6" width="10" height="9" fill="#3f86c7"/>', 'Water', 'water'],
    ['<rect x="2" y="-5" width="14" height="8" fill="#a69c8a" stroke="#3b3630"/>', 'Stone bridge', 'water'],
    ['<rect x="0" y="-6" width="18" height="10" fill="#2f5230" opacity="0.7"/>', 'Woods (no one sees through)', 'woods'],
    ['<circle cx="9" cy="-1" r="4" fill="#d7262b"/>', 'Enemy anti-tank guns', 'enemy'],
    ['<line x1="0" y1="-1" x2="18" y2="-1" stroke="#d7262b" stroke-width="2.4" stroke-dasharray="8 5"/>', "Enemy tanks' routes", 'enemy'],
    ['<line x1="0" y1="-1" x2="18" y2="-1" stroke="#7a2bb5" stroke-width="2.2"/>', 'Battle objective', 'range'],
    ['<line x1="0" y1="-1" x2="18" y2="-1" stroke="#6b4a1f" stroke-width="2.4"/>', 'Crest to hold', 'hill'],
    ['<rect x="0" y="-5" width="18" height="8" fill="#e0b84a" opacity="0.45"/>', 'Hull-down band behind it (28 to 36 m)', 'hill'],
    ['<line x1="0" y1="-1" x2="18" y2="-1" stroke="#6b4a1f" stroke-width="1.6" stroke-dasharray="7 4"/>', 'Far ridge crest', 'hill'],
    [
      '<line x1="0" y1="-1" x2="18" y2="-1" stroke="#e0662b" stroke-width="2" stroke-dasharray="5 4"/>',
      "Attackers' routes (one way, to the foot)",
      'hill',
    ],
    [
      '<path d="M9 -10 V4 M9 -10 l8 3 l-8 3" stroke="#111" fill="#2456a6"/>',
      "Each team's flag and the 25 m ring it is taken in (blue south, red north)",
      'teams',
    ],
    [
      '<path d="M0 -1 H18" stroke="#2456a6" stroke-width="4"/>',
      "A team's spawns: where its tanks start and a replacement appears",
      'teams',
    ],
    ['<circle cx="9" cy="-1" r="4" fill="#2456a6"/>', "A team's dug-in guns", 'teams'],
    [
      '<path d="M3 3 L9 -5 L15 3" fill="none" stroke="#2456a6" stroke-width="2.4"/>',
      'Fighting positions, pointing the way they face',
      'teams',
    ],
    ['<circle cx="9" cy="-1" r="3" fill="#8b8d8f"/>', 'Rocks', ''],
    ['<rect x="0" y="-3" width="18" height="4" fill="#6f6a62"/>', 'Walls (cover walls darker)', ''],
    [
      '<rect x="0" y="-2" width="18" height="2.4" fill="#f6eed6" stroke="#7a4a16" stroke-width="0.9" stroke-dasharray="2.6 1.1"/>',
      'Fences with open gates (stop a tank, hide nothing)',
      'fences',
    ],
    ['<rect x="4" y="-6" width="10" height="9" fill="#a0583a"/>', 'Houses', ''],
    ['<rect x="0" y="-3" width="18" height="4" fill="#3e6a2f"/>', 'Hedgerows (stop a tank, hide a hull)', 'scenery'],
    ['<circle cx="9" cy="-1" r="3" fill="#3e6a2f" stroke="#24401b" stroke-width="0.5"/>', 'Trees (stop a tank, hide nothing)', 'scenery'],
    [
      '<rect x="0" y="-6" width="18" height="10" fill="#c4a752" opacity="0.8"/>',
      'Fields: wheat, barley, hay, plough (driven over)',
      'scenery',
    ],
    ['<rect x="4" y="-6" width="10" height="9" fill="#3f86c7"/>', 'Water (the ford)', 'course'],
    [
      '<rect x="0" y="-6" width="18" height="10" fill="none" stroke="#2a3140" stroke-dasharray="5 3"/>',
      'One 800 m tile (it repeats)',
      'tile',
    ],
    [
      '<rect x="0" y="-6" width="18" height="10" fill="#2f5230" opacity="0.55"/>',
      'Woods at the edge (the tank stops at their line)',
      'edge',
    ],
  ];
  const has = {
    roads: MAP_ROADS.length > 0,
    water: MAP_WATERS.length > 0,
    woods: MAP_WOODS.length > 0,
    enemy: ENEMY_GUNS.length + ENEMY_TANKS.length > 0,
    fences: OBSTACLES.some((o) => o.kind === 'fence'),
  };
  const rows = all.filter(
    ([, , on]) =>
      on === '' ||
      (on === 'range' && range) ||
      (on === 'course' && course) ||
      (on === 'hill' && hill) ||
      (on === 'tile' && map.repeats) ||
      (on === 'edge' && map.edge != null) ||
      (on === 'teams' && map.teams != null) ||
      (on === 'scenery' && map.scenery != null) ||
      ((on === 'roads' || on === 'water' || on === 'woods' || on === 'enemy' || on === 'fences') && has[on]),
  );
  const body = rows
    .map(
      ([mark, text], i) =>
        `<g transform="translate(0 ${i * 21})">${mark}<text x="28" y="3" font-size="12" fill="#1d2318">${esc(text)}</text></g>`,
    )
    .join('');
  return `<g transform="translate(18 40)">
    <text x="0" y="0" font-size="20" font-weight="700" fill="#1d2318">Track &amp; Barrel: ${esc(map.name.toLowerCase() === 'training area' ? 'the training area' : `the ${map.name.toLowerCase()}`)}</text>
    <text x="0" y="20" font-size="12" fill="#4a5244">Top-down, north up. Drawn from the game's code.</text>
    <g transform="translate(0 52)">${body}</g>
    <g transform="translate(0 ${52 + rows.length * 21 + 18})">
      <line x1="0" y1="0" x2="100" y2="0" stroke="#111" stroke-width="2"/>
      <line x1="0" y1="-5" x2="0" y2="5" stroke="#111" stroke-width="2"/><line x1="50" y1="-3" x2="50" y2="3" stroke="#111" stroke-width="1.5"/><line x1="100" y1="-5" x2="100" y2="5" stroke="#111" stroke-width="2"/>
      <text x="0" y="20" font-size="12" fill="#1d2318">0</text><text x="100" y="20" font-size="12" text-anchor="middle" fill="#1d2318">100 m</text>
      <g transform="translate(200 0)"><path d="M0 -26 L9 4 L0 -3 L-9 4 Z" fill="#111"/><text x="0" y="22" font-size="13" font-weight="700" text-anchor="middle">N</text></g>
    </g>
  </g>`;
}

/** The whole page for `map` (the training area if none is given): the relief on a canvas under the overlay, with the legend beside them. One map metre is one CSS pixel. */
export function worldMapPage(map: MapDef = TRAINING): string {
  const was = activeMap();
  useMap(map);
  try {
    WIN = mapWindow(map);
    W = WIN.east - WIN.west;
    H = WIN.south - WIN.north;
    return page();
  } finally {
    useMap(was);
  }
}

function page(): string {
  const ground = relief();
  return `<!doctype html><html><head><meta charset="utf-8"><title>World map</title>
<style>
  html, body { margin: 0; background: #f4f2ea; font-family: 'Segoe UI', 'Helvetica Neue', Arial, sans-serif; }
  #map { position: relative; width: ${W + LEGEND}px; height: ${H}px; }
  canvas, svg { position: absolute; left: 0; top: 0; }
  .halo { paint-order: stroke; stroke: rgba(250, 250, 240, 0.85); stroke-width: 3px; stroke-linejoin: round; }
</style></head><body>
<div id="map">
  <canvas id="ground" width="${ground.cols}" height="${ground.rows}" style="width:${W}px;height:${H}px"></canvas>
  <svg width="${W}" height="${H}" viewBox="${WIN.west} ${WIN.north} ${W} ${H}" xmlns="http://www.w3.org/2000/svg">${overlay()}</svg>
  <svg width="${LEGEND}" height="${H}" style="left:${W}px" xmlns="http://www.w3.org/2000/svg">${legend()}</svg>
</div>
<script>
  const g = ${JSON.stringify(ground)};
  const ctx = document.getElementById('ground').getContext('2d');
  const img = ctx.createImageData(g.cols, g.rows);
  const at = (c, r) => g.heights[Math.min(g.rows - 1, Math.max(0, r)) * g.cols + Math.min(g.cols - 1, Math.max(0, c))];
  for (let r = 0; r < g.rows; r++) {
    for (let c = 0; c < g.cols; c++) {
      const h = at(c, r);
      // Lit from the north-west: slopes facing it lighter.
      const shade = Math.max(-1, Math.min(1, ((at(c - 1, r) - at(c + 1, r)) + (at(c, r - 1) - at(c, r + 1))) * 1.6));
      const k = 1 + 0.18 * shade + 0.035 * h;
      const i = (r * g.cols + c) * 4;
      const wet = g.water[r * g.cols + c];
      // The map's own grass (F6.6), lightened as a printed map's, or its field's crop.
      const t = g.tint[r * g.cols + c];
      const base = t >= 0 ? t : g.grass;
      const tr = 0.55 * ((base >> 16) & 255) + 0.45 * 200;
      const tg = 0.55 * ((base >> 8) & 255) + 0.45 * 210;
      const tb = 0.55 * (base & 255) + 0.45 * 150;
      img.data[i] = wet ? 63 : Math.min(255, tr * k);
      img.data[i + 1] = wet ? 134 : Math.min(255, tg * k);
      img.data[i + 2] = wet ? 199 : Math.min(255, tb * k);
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  document.body.dataset.ready = '1';
</script>
</body></html>`;
}

/** A map's page's size in CSS pixels. */
export function mapSize(map: MapDef): { width: number; height: number } {
  const w = mapWindow(map);
  return { width: w.east - w.west + LEGEND, height: w.south - w.north };
}
