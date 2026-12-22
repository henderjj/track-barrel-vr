import {
  BufferAttribute,
  BufferGeometry,
  ConeGeometry,
  CylinderGeometry,
  DodecahedronGeometry,
  IcosahedronGeometry,
  type Vector3,
} from '@iwsdk/core';
import { BUILDING_PARTS, type GroundPalette, type HedgeRun, type SceneryBuilding, type TreeStyle } from '../sim/scenery.js';
import { groundHeight, type Obstacle } from '../sim/terrain.js';
import { jitter, type Part, rng, shade } from './lowpoly.js';

/**
 * The scenery's models (F6.6, docs/scenery.md, src/sim/scenery.ts):
 * hedgerows drawn along their runs, the trees (oak, poplar, apple, birch,
 * willow, spruce), and the buildings (a church with its tower and spire, a
 * barn, a cottage). Low-poly and vertex-coloured, merged into the ground's
 * chunks with everything else on the ground (terrain.scene-asset.ts), so
 * they cost no draw calls of their own. Deterministic: each piece's shape
 * comes from its own seed.
 *
 * World space as the ground's, the ground at the start at y = 0.
 */

const TRUNK = 0x5a4632;
const BIRCH_BARK = 0xd9d3c4;
const STONE = 0xa99f8a;
const TOWER_STONE = 0xb3a993;
const SLATE = 0x5b5f66;
const TIMBER = 0x6e5843;
const BARN_ROOF = 0x7d3f2f;
const PLASTER = 0xd8cdb4;
const TILE_ROOF = 0x8a4b36;
const OPENING = 0x2c2a27;
/** The old houses' (houseParts) chimneys, shutters and mill sails. */
const BRICK = 0x8a5a45;
const SHUTTERS = [0x4f6b5a, 0x5a6e80, 0x7a5a3c, 0xb9b2a0] as const;
const SAIL = 0xb8a88a;
const APPLE = 0x5d8a3c;
const POPLAR = 0x4d7a37;
const WILLOW = 0x8aa266;
const OAK = 0x4a7432;
const BIRCH = 0x6f9a44;
const AUTUMN_OAK = 0x9a7a2e;
const AUTUMN_BIRCH = 0xd0a634;
const SPRUCE = 0x2f5230;

/** A number from 0 to 1 for a point, the same every time: the lumps' shading. */
function hash(x: number, y: number, z: number): number {
  const h = Math.sin(x * 12.9898 + y * 4.1414 + z * 78.233) * 43758.5453;
  return h - Math.floor(h);
}

/** Triangles from positions and an index list, each turned to face along its hint (a direction it should face). */
class Mesher {
  readonly positions: number[] = [];
  readonly index: number[] = [];
  vertex(x: number, y: number, z: number): number {
    this.positions.push(x, y, z);
    return this.positions.length / 3 - 1;
  }
  /** Triangle a, b, c facing along (hx, hy, hz). */
  tri(a: number, b: number, c: number, hx: number, hy: number, hz: number): void {
    const p = this.positions;
    const ux = p[3 * b] - p[3 * a];
    const uy = p[3 * b + 1] - p[3 * a + 1];
    const uz = p[3 * b + 2] - p[3 * a + 2];
    const vx = p[3 * c] - p[3 * a];
    const vy = p[3 * c + 1] - p[3 * a + 1];
    const vz = p[3 * c + 2] - p[3 * a + 2];
    const nx = uy * vz - uz * vy;
    const ny = uz * vx - ux * vz;
    const nz = ux * vy - uy * vx;
    if (nx * hx + ny * hy + nz * hz >= 0) this.index.push(a, b, c);
    else this.index.push(a, c, b);
  }
  /** Quad a, b, c, d (in order round it) facing along the hint. */
  quad(a: number, b: number, c: number, d: number, hx: number, hy: number, hz: number): void {
    this.tri(a, b, c, hx, hy, hz);
    this.tri(a, c, d, hx, hy, hz);
  }
  geometry(): BufferGeometry {
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(this.positions), 3));
    g.setIndex(this.index);
    return g;
  }
}

/** A hedge's samples are about this far apart along it, m. */
const HEDGE_STEP = 6;
/** Its half width at the foot and along the top, m. */
const HEDGE_FOOT = 1.1;
const HEDGE_TOP = 0.75;

/**
 * A hedgerow along `run`: a lumpy bank of leaves HEDGE_FOOT wide at the
 * foot and narrower on top, its top rising and falling a little, its sides
 * bulging, the shade of its leaves varying lump by lump; and a hedgerow
 * tree standing out of it every `run.trees` m or so. One mesh for the whole
 * run, so its pieces join with no seam.
 */
export function hedgeParts(run: HedgeRun, palette: GroundPalette): Part[] {
  const random = rng(run.seed * 7919 + 13);
  // Samples along the run: each corner, and every HEDGE_STEP between; `first[k]` is the sample its point k is.
  const samples: [number, number][] = [];
  const first: number[] = [0];
  for (let k = 1; k < run.points.length; k++) {
    const [ax, az] = run.points[k - 1];
    const [bx, bz] = run.points[k];
    const n = Math.max(1, Math.round(Math.hypot(bx - ax, bz - az) / HEDGE_STEP));
    for (let i = k === 1 ? 0 : 1; i <= n; i++) samples.push([ax + ((bx - ax) * i) / n, az + ((bz - az) * i) / n]);
    first.push(samples.length - 1);
  }
  // Each sample's cross-section: foot, side, ridge, side, foot.
  const rows: (readonly [number, number, number])[][] = [];
  for (let i = 0; i < samples.length; i++) {
    const [x, z] = samples[i];
    const [px, pz] = samples[Math.max(0, i - 1)];
    const [qx, qz] = samples[Math.min(samples.length - 1, i + 1)];
    const tl = Math.hypot(qx - px, qz - pz) || 1;
    // Its left, square to the way it runs.
    const lx = -(qz - pz) / tl;
    const lz = (qx - px) / tl;
    const g = groundHeight(x, z);
    const ends = i === 0 || i === samples.length - 1;
    const top = g + run.height * (ends ? 0.8 : 0.85 + random() * 0.3);
    const bulge = HEDGE_TOP * (0.85 + random() * 0.4);
    const ridge = top + 0.25 + random() * 0.35;
    rows.push([
      [x + lx * HEDGE_FOOT, g - 0.3, z + lz * HEDGE_FOOT],
      [x + lx * bulge, top, z + lz * bulge],
      [x + (random() - 0.5) * 0.4, ridge, z + (random() - 0.5) * 0.4],
      [x - lx * bulge, top, z - lz * bulge],
      [x - lx * HEDGE_FOOT, g - 0.3, z - lz * HEDGE_FOOT],
    ]);
  }
  const leaves = palette.hedge;
  const color = (_: number, c: Vector3) => shade(leaves, 0.78 + 0.32 * hash(c.x, c.y, c.z));
  // A plain hedge (docs/hedge-gaps.md) is drawn a piece at a time, each closed at both ends and tagged with its piece, so a
  // gap pushed through one can be drawn by flattening its vertices; one inside another's end is hidden in it till then.
  const spans: [from: number, to: number, piece: number | undefined][] = run.pieces
    ? run.pieces.map((piece, k) => [first[k], first[k + 1], piece])
    : [[0, samples.length - 1, undefined]];
  const parts: Part[] = [];
  for (const [from, to, piece] of spans) {
    const m = new Mesher();
    const at: number[][] = [];
    for (let i = from; i <= to; i++) at.push(rows[i].map(([x, y, z]) => m.vertex(x, y, z)));
    for (let i = from + 1; i <= to; i++) {
      const a = at[i - 1 - from];
      const b = at[i - from];
      const [x0, z0] = samples[i - 1];
      const [x1, z1] = samples[i];
      const tl = Math.hypot(x1 - x0, z1 - z0) || 1;
      const lx = -(z1 - z0) / tl;
      const lz = (x1 - x0) / tl;
      m.quad(a[0], b[0], b[1], a[1], lx, 0.2, lz);
      m.quad(a[1], b[1], b[2], a[2], lx * 0.6, 1, lz * 0.6);
      m.quad(a[2], b[2], b[3], a[3], -lx * 0.6, 1, -lz * 0.6);
      m.quad(a[3], b[3], b[4], a[4], -lx, 0.2, -lz);
    }
    // The two ends, closed.
    for (const [r, away, end] of [
      [at[0], samples[from + 1], samples[from]],
      [at[at.length - 1], samples[to - 1], samples[to]],
    ] as const) {
      const ox = end[0] - away[0];
      const oz = end[1] - away[1];
      m.tri(r[0], r[1], r[2], ox, 0, oz);
      m.tri(r[0], r[2], r[4], ox, 0, oz);
      m.tri(r[2], r[3], r[4], ox, 0, oz);
    }
    parts.push({ geometry: m.geometry(), color, ...(piece === undefined ? {} : { tag: piece }) });
  }
  // Hedgerow trees, standing out of it.
  if (run.trees > 0) {
    const total = samples.length;
    for (let at = random() * run.trees * 0.8; at < (total - 1) * HEDGE_STEP; at += run.trees * (0.6 + random() * 0.8)) {
      const i = Math.min(total - 1, Math.round(at / HEDGE_STEP));
      const [x, z] = samples[i];
      parts.push(...treeParts(palette.hedgeTree ?? 'oak', x, z, run.seed * 31 + i, palette, true));
    }
  }
  return parts;
}

/**
 * A trunk from the ground at (x, g, z) up `height` m, `r` m across at its
 * foot, with `sides` sides and no ends. Trees run it up to their crown's
 * middle: a crown's lumps lift its underside a metre or more in places, and
 * a trunk ending below it left the crown floating (John, convoy road,
 * 2026-12-22).
 */
function trunk(x: number, g: number, z: number, height: number, r: number, color: number, sides = 5): Part {
  return {
    geometry: new CylinderGeometry(r * 0.65, r, height + 0.3, sides, 1, true),
    color,
    position: [x, g + height / 2 - 0.15, z],
  };
}

/** A lumpy crown: an icosahedron `r` across, stretched by `sy` up, its corners moved up to a quarter of it. */
function crown(r: number, sy: number, random: () => number, detail = 0): BufferGeometry {
  const g = jitter(new IcosahedronGeometry(r, detail), r * 0.45, random);
  g.scale(1, sy, 1);
  return g;
}

/** How a tree's leaves vary, tree to tree and lump to lump. */
function leafColour(base: number, random: () => number): (t: number, c: { x: number; y: number; z: number }) => number {
  const tone = 0.85 + random() * 0.3;
  return (_, c) => shade(base, tone * (0.86 + 0.24 * hash(c.x, c.y, c.z)));
}

/**
 * A tree of `style` standing at (x, z) on the ground, its size and shape
 * from `seed`. About 30 to 50 triangles; a hedgerow's oak (`plain`) one
 * crown, about 30, as a hedge holds dozens.
 */
export function treeParts(style: TreeStyle, x: number, z: number, seed: number, palette: GroundPalette, plain = false): Part[] {
  const random = rng(seed * 2654435761);
  const g = groundHeight(x, z);
  const k = 0.85 + random() * 0.3;
  switch (style) {
    case 'oak': {
      const h = 11 * k;
      const r = 3.6 * k;
      const leaves = leafColour(palette.autumn ? AUTUMN_OAK : OAK, random);
      const first: Part[] = [
        trunk(x, g, z, h - r * 0.75, 0.42 * k, TRUNK, plain ? 4 : 5),
        { geometry: crown(r, 0.8, random), color: leaves, position: [x, g + h - r * 0.75, z], rotation: [0, random() * 3, 0] },
      ];
      if (plain) return first;
      return [
        ...first,
        {
          geometry: crown(r * 0.7, 0.8, random),
          color: leaves,
          position: [x + (random() - 0.5) * r, g + h - r * 1.2, z + (random() - 0.5) * r],
        },
      ];
    }
    case 'poplar': {
      const h = 20 * k;
      return [
        trunk(x, g, z, h * 0.58, 0.3 * k, TRUNK, 4),
        { geometry: crown(1.5 * k, 5, random), color: leafColour(POPLAR, random), position: [x, g + h * 0.58, z] },
      ];
    }
    case 'apple': {
      const h = 4.6 * k;
      return [
        trunk(x, g, z, h * 0.7, 0.2 * k, TRUNK, 4),
        { geometry: crown(2 * k, 0.72, random), color: leafColour(APPLE, random), position: [x, g + h * 0.7, z] },
      ];
    }
    case 'birch': {
      const h = 13 * k;
      return [
        trunk(x, g, z, h * 0.7, 0.2 * k, BIRCH_BARK, 4),
        {
          geometry: crown(2.2 * k, 2.1, random),
          color: leafColour(palette.autumn ? AUTUMN_BIRCH : BIRCH, random),
          position: [x, g + h * 0.68, z],
        },
      ];
    }
    case 'willow': {
      const h = 8 * k;
      const g2 = jitter(new DodecahedronGeometry(3.6 * k, 0), 1.2, random);
      g2.scale(1.1, 0.75, 1.1);
      return [
        trunk(x, g, z, h * 0.45, 0.45 * k, TRUNK),
        { geometry: g2, color: leafColour(WILLOW, random), position: [x, g + h * 0.6, z], rotation: [0, random() * 3, 0] },
      ];
    }
    case 'spruce':
      return coniferParts(x, g, z, 13 * k, random, SPRUCE);
  }
}

/** A conifer, its foot on the ground at (x, ground, z): a trunk and two cones, `height` m tall overall. */
export function coniferParts(x: number, ground: number, z: number, height: number, random: () => number, color: number): Part[] {
  const r = height * 0.24;
  const leaves = shade(color, 0.85 + random() * 0.3);
  const turn = random() * Math.PI;
  return [
    {
      geometry: new CylinderGeometry(height * 0.025, height * 0.035, height * 0.3, 4, 1, true),
      color: TRUNK,
      position: [x, ground + height * 0.12, z],
    },
    {
      geometry: new ConeGeometry(r, height * 0.55, 6, 1, true),
      color: leaves,
      position: [x, ground + height * 0.2 + height * 0.275, z],
      rotation: [0, turn, 0],
    },
    {
      geometry: new ConeGeometry(r * 0.7, height * 0.45, 6, 1, true),
      color: shade(leaves, 1.08),
      position: [x, ground + height * 0.55 + height * 0.225, z],
      rotation: [0, turn + 0.4, 0],
    },
  ];
}

/**
 * A broadleaf wood's tree (F6.6), for a map whose woods are broadleaf: a
 * trunk and one round crown, `height` m tall: as cheap as a conifer, as a
 * wood's edge needs hundreds.
 */
export function woodTreeParts(x: number, ground: number, z: number, height: number, random: () => number, color: number): Part[] {
  const r = height * 0.3;
  return [
    {
      // Up into the crown's middle: its lumps can lift its underside a fifth of the tree's height above where a shorter trunk ended.
      geometry: new CylinderGeometry(height * 0.025, height * 0.04, height * 0.77, 4, 1, true),
      color: TRUNK,
      position: [x, ground + height * 0.36, z],
    },
    {
      geometry: crown(r, 0.85, random),
      color: shade(color, 0.85 + random() * 0.3),
      position: [x, ground + height - r * 0.85, z],
      rotation: [0, random() * 3, 0],
    },
  ];
}

/** A box `w` wide, `h` tall and `d` deep without the faces named (BoxGeometry's order: +x, -x, +y, -y, +z, -z). */
function walls(w: number, h: number, d: number): BufferGeometry {
  const m = new Mesher();
  const x = w / 2;
  const z = d / 2;
  const c = [m.vertex(-x, 0, -z), m.vertex(x, 0, -z), m.vertex(x, 0, z), m.vertex(-x, 0, z)];
  const t = [m.vertex(-x, h, -z), m.vertex(x, h, -z), m.vertex(x, h, z), m.vertex(-x, h, z)];
  m.quad(c[0], c[1], t[1], t[0], 0, 0, -1);
  m.quad(c[1], c[2], t[2], t[1], 1, 0, 0);
  m.quad(c[2], c[3], t[3], t[2], 0, 0, 1);
  m.quad(c[3], c[0], t[0], t[3], -1, 0, 0);
  m.quad(t[0], t[1], t[2], t[3], 0, 1, 0);
  return m.geometry();
}

/**
 * A gable roof over walls `hx` by `hz` (half sizes), its ridge along z,
 * `rise` m above the eaves, overhanging the walls by `eave` at the sides and
 * `end` at the ends: its two slopes and their undersides. The gables
 * (the walls' triangles under it) are gableEnds.
 */
function gableRoof(hx: number, hz: number, rise: number, eave: number, end: number): BufferGeometry {
  const m = new Mesher();
  const x = hx + eave;
  const z = hz + end;
  // The eaves drop a little below the walls' top as they overhang.
  const drop = (eave / hx) * rise;
  const l0 = m.vertex(-x, -drop, -z);
  const l1 = m.vertex(-x, -drop, z);
  const r0 = m.vertex(x, -drop, -z);
  const r1 = m.vertex(x, -drop, z);
  const top0 = m.vertex(0, rise, -z);
  const top1 = m.vertex(0, rise, z);
  m.quad(l0, l1, top1, top0, -rise, hx, 0);
  m.quad(r0, r1, top1, top0, rise, hx, 0);
  // Undersides, seen from under the eaves.
  m.quad(l0, l1, top1, top0, rise, -hx, 0);
  m.quad(r0, r1, top1, top0, -rise, -hx, 0);
  return m.geometry();
}

/** The two triangles of wall under a gable roof's ends, from the walls' top (y = 0) to the ridge. */
function gableEnds(hx: number, hz: number, rise: number): BufferGeometry {
  const m = new Mesher();
  for (const s of [-1, 1]) {
    const a = m.vertex(-hx, 0, s * hz);
    const b = m.vertex(hx, 0, s * hz);
    const c = m.vertex(0, rise, s * hz);
    m.tri(a, b, c, 0, 0, s);
  }
  return m.geometry();
}

/** The lowest ground under a turned box's corners, m. */
function lowestUnder(x: number, z: number, hx: number, hz: number, yaw: number): number {
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  let low = Infinity;
  for (const [cx, cz] of [
    [-hx, -hz],
    [hx, -hz],
    [hx, hz],
    [-hx, hz],
  ]) {
    low = Math.min(low, groundHeight(x + cx * c + cz * s, z - cx * s + cz * c));
  }
  return low;
}

/** A point `along` m along a building's +z and `across` along its +x from (x, z), turned `yaw`. */
function at(b: SceneryBuilding, across: number, along: number): [number, number] {
  const c = Math.cos(b.yaw);
  const s = Math.sin(b.yaw);
  return [b.x + across * c + along * s, b.z - across * s + along * c];
}

/**
 * A building of the scenery (src/sim/scenery.ts BUILDING_PARTS): its walls
 * down into the ground below their lowest corner, so a slope never shows a
 * gap, its roof, and its doors and openings standing a few centimetres
 * proud of the walls.
 */
export function buildingParts(b: SceneryBuilding): Part[] {
  const out: Part[] = [];
  const turn = [0, b.yaw, 0] as const;
  const box = (across: number, along: number, w: number, h: number, d: number, y: number, color: number) => {
    const [x, z] = at(b, across, along);
    out.push({ geometry: walls(w, h, d), color, position: [x, y, z], rotation: turn });
  };
  const roof = (along: number, hx: number, hz: number, rise: number, top: number, color: number, wallColor: number) => {
    const [x, z] = at(b, 0, along);
    out.push({ geometry: gableRoof(hx, hz, rise, 0.45, 0.35), color, position: [x, top, z], rotation: turn });
    out.push({ geometry: gableEnds(hx, hz, rise), color: wallColor, position: [x, top, z], rotation: turn });
  };
  const parts = BUILDING_PARTS[b.style];
  const [along0, hx0, hz0, h0] = parts[0];
  const [mx, mz] = at(b, 0, along0);
  const base = lowestUnder(mx, mz, hx0, hz0, b.yaw) - 0.3;
  const ground = groundHeight(mx, mz);
  const top = ground + h0;
  switch (b.style) {
    case 'church': {
      box(0, along0, 2 * hx0, top - base, 2 * hz0, base, STONE);
      roof(along0, hx0, hz0, 4.2, top, SLATE, STONE);
      // Tall dark windows down each side.
      for (const side of [-1, 1]) {
        for (let k = -2; k <= 2; k++) box(side * (hx0 + 0.04), along0 + k * 3.6, 0.08, 2.6, 0.9, ground + 2, OPENING);
      }
      // The porch's door, in the east end.
      box(0, along0 + hz0 + 0.04, 1.6, 2.6, 0.08, ground, OPENING);
      const [ta, thx, , th] = parts[1];
      const [tx, tz] = at(b, 0, ta);
      const tbase = lowestUnder(tx, tz, thx, thx, b.yaw) - 0.3;
      const ttop = groundHeight(tx, tz) + th;
      box(0, ta, 2 * thx, ttop - tbase, 2 * thx, tbase, TOWER_STONE);
      // A band of stone round the belfry, standing proud, and its openings above it.
      box(0, ta, 2 * thx + 0.24, 0.35, 2 * thx + 0.24, ttop - 3.6, STONE);
      for (const [ax, az] of [
        [thx + 0.04, 0],
        [-(thx + 0.04), 0],
        [0, thx + 0.04],
        [0, -(thx + 0.04)],
      ] as const) {
        box(ax, ta + az, ax === 0 ? 1 : 0.08, 1.9, ax === 0 ? 0.08 : 1, ttop - 2.7, OPENING);
      }
      // The spire, square to the tower, from a parapet's height.
      const spire = new ConeGeometry(thx * Math.SQRT2 * 1.02, 8.5, 4, 1);
      spire.rotateY(Math.PI / 4);
      out.push({ geometry: spire, color: SLATE, position: [tx, ttop + 4.25, tz], rotation: turn });
      break;
    }
    case 'barn': {
      box(0, along0, 2 * hx0, top - base, 2 * hz0, base, TIMBER);
      roof(along0, hx0, hz0, 3.6, top, BARN_ROOF, TIMBER);
      // Its big doors in each long side.
      for (const side of [-1, 1]) box(side * (hx0 + 0.04), along0, 0.08, 3.4, 4.2, ground, OPENING);
      break;
    }
    case 'cottage': {
      box(0, along0, 2 * hx0, top - base, 2 * hz0, base, PLASTER);
      roof(along0, hx0, hz0, 2.6, top, TILE_ROOF, PLASTER);
      box(0, along0 + hz0 + 0.04, 1, 2, 0.08, ground, OPENING);
      for (const side of [-1, 1]) box(side * (hx0 + 0.04), along0, 0.08, 1, 1.1, ground + 1.2, OPENING);
      // A chimney through the ridge.
      const [cx, cz] = at(b, 0, along0 - hz0 * 0.6);
      out.push({ geometry: walls(0.7, 3.2, 0.7), color: shade(STONE, 0.85), position: [cx, top + 0.6, cz], rotation: turn });
      break;
    }
  }
  return out;
}

/**
 * A box standing `d` proud of a wall that faces along (fx, 0, fz): its
 * face, its top and its sides, but not its back (against the wall) or its
 * underside, so a window or a door costs 8 triangles. Stands on y = 0.
 */
function plate(w: number, h: number, d: number, fx: number, fz: number): BufferGeometry {
  const m = new Mesher();
  // Across the wall (u) and out of it (n), in the building's own axes.
  const ux = fz;
  const uz = -fx;
  const v = (a: number, y: number, b: number) => m.vertex(a * ux * (w / 2) + b * fx * d, y, a * uz * (w / 2) + b * fz * d);
  const b0 = v(-1, 0, 0);
  const b1 = v(1, 0, 0);
  const f0 = v(-1, 0, 1);
  const f1 = v(1, 0, 1);
  const t0 = v(-1, h, 0);
  const t1 = v(1, h, 0);
  const g0 = v(-1, h, 1);
  const g1 = v(1, h, 1);
  m.quad(f0, f1, g1, g0, fx, 0, fz);
  m.quad(t0, t1, g1, g0, 0, 1, 0);
  m.quad(b0, f0, g0, t0, -ux, 0, -uz);
  m.quad(b1, f1, g1, t1, ux, 0, uz);
  return m.geometry();
}

/** A seed for an obstacle from where it stands, so each house keeps its look and every copy of it matches. */
function seedOf(o: Obstacle): number {
  return (Math.round(o.x * 7919) ^ Math.round(o.z * 104729) ^ 0x5bd1e995) >>> 0;
}

/**
 * A house a map places by hand or at random (the maps' own, not their
 * scenery's), standing at (cx, cz): drawn in the scenery's style (F6.6c) as
 * a dwelling, or as the barn, church or mill tower its map says
 * (Obstacle.building). Its walls go down into the ground below their lowest
 * corner, so a slope never shows a gap; its gabled roof runs along its long
 * side, and its doors and windows stand a few centimetres proud of the walls.
 * Only the look changes: what stops and hides a tank is still the
 * obstacle's box, the roof above it as before.
 */
export function houseParts(o: Obstacle, cx: number, cz: number): Part[] {
  const random = rng(seedOf(o));
  // The ridge runs along the longer side: turn a house wider than it is long a quarter round.
  const long = o.hz >= o.hx;
  const hx = long ? o.hx : o.hz;
  const hz = long ? o.hz : o.hx;
  const yaw = long ? o.yaw : o.yaw + Math.PI / 2;
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  const turn = [0, yaw, 0] as const;
  const out: Part[] = [];
  const ground = groundHeight(cx, cz);
  const base = lowestUnder(cx, cz, hx, hz, yaw) - 0.3;
  const top = ground + o.height;
  const put = (geometry: BufferGeometry, color: number, across: number, y: number, along: number, rotation: Part['rotation'] = turn) =>
    out.push({ geometry, color, position: [cx + across * c + along * s, y, cz - across * s + along * c], rotation });
  /** A window or door on the wall facing (fx, fz) (one of them ±1, the other 0), `at` along that wall from its middle. */
  const opening = (fx: number, fz: number, at: number, w: number, h: number, y: number, color = OPENING, d = 0.08) =>
    put(plate(w, h, d, fx, fz), color, fx * hx + fz * at, y, fz * hz - fx * at);
  /** Where a door at `at` along the wall facing (fx, fz) meets the ground, so it neither floats nor sinks on a slope. */
  const doorFoot = (fx: number, fz: number, at: number) => {
    const across = fx * hx + fz * at;
    const along = fz * hz - fx * at;
    return groundHeight(cx + across * c + along * s, cz - across * s + along * c);
  };
  const gable = (rise: number, roofColor: number, wallColor: number) => {
    put(gableRoof(hx, hz, rise, 0.45, 0.35), roofColor, 0, top, 0);
    put(gableEnds(hx, hz, rise), wallColor, 0, top, 0);
  };
  put(walls(2 * hx, top - base, 2 * hz), 0, 0, base, 0);
  const body = out[0];
  switch (o.building) {
    case 'barn': {
      body.color = shade(TIMBER, 0.92 + random() * 0.16);
      gable(0.65 * hx, shade(BARN_ROOF, 0.92 + random() * 0.16), body.color);
      // Its big doors in each long side, and a loft door high in one end.
      const w = Math.min(4.2, hz * 0.8);
      const h = Math.min(3.4, o.height - 0.6);
      for (const side of [-1, 1]) opening(side, 0, 0, w, h, doorFoot(side, 0, 0));
      opening(0, 1, 0, 1.2, 1.3, top - 1.6);
      break;
    }
    case 'church': {
      body.color = shade(STONE, 0.95 + random() * 0.1);
      const rise = 0.75 * hx;
      gable(rise, SLATE, body.color);
      // Tall windows down each side, the door in the east end and a window above it.
      const n = Math.max(1, Math.floor((2 * hz - 4) / 3.6));
      for (const side of [-1, 1]) {
        for (let k = 0; k < n; k++) opening(side, 0, -hz + 2 + ((2 * hz - 4) * (k + 0.5)) / n, 0.9, 2.6, ground + 2);
      }
      opening(0, 1, 0, 1.6, 2.6, doorFoot(0, 1, 0));
      opening(0, 1, 0, 1.2, 1.6, ground + 3.6);
      // A bellcote astride the ridge at the west end, its bells' openings and its little spire.
      const cote = top + rise - 0.8;
      const along = -(hz - 1);
      put(walls(1.4, 2.6, 1.4), body.color, 0, cote, along);
      for (const side of [-1, 1]) put(plate(0.6, 0.9, 0.06, side, 0), OPENING, side * 0.7, cote + 1.3, along);
      const spire = new ConeGeometry(0.7 * Math.SQRT2 * 1.1, 1.8, 4, 1);
      spire.rotateY(Math.PI / 4);
      put(spire, SLATE, 0, cote + 2.6 + 0.9, along);
      break;
    }
    case 'mill': {
      body.color = shade(STONE, 0.95 + random() * 0.1);
      // A hipped cap square to the walls, a window on each floor turning round the tower, and its door.
      const cap = new ConeGeometry(Math.SQRT2, 2.6, 4, 1);
      cap.rotateY(Math.PI / 4);
      cap.scale(hx * 1.15, 1, hz * 1.15);
      put(cap, SLATE, 0, top - 0.05 + 1.3, 0);
      const faces = [
        [1, 0],
        [0, -1],
        [-1, 0],
        [0, 1],
      ] as const;
      for (let k = 0, y = ground + 2.6; y + 1.2 < top; k++, y += 2.6) opening(faces[k % 4][0], faces[k % 4][1], 0, 0.7, 1, y);
      opening(0, -1, 0, 1, 2, doorFoot(0, -1, 0));
      // Its sails on the north face, near the top: four arms round a hub, the crossing pairs a centimetre apart.
      const hubY = top - 1.2;
      const face = hz + 0.5;
      put(walls(1.2, 1.2, 0.5), shade(TIMBER, 0.8), 0, hubY - 0.6, hz + 0.25);
      for (let k = 0; k < 4; k++) {
        const arm = walls(1, 5.5, 0.06);
        arm.translate(0, 0.3, 0);
        put(arm, SAIL, 0, hubY, face + (k % 2) * 0.012, [0, yaw, Math.PI / 4 + (k * Math.PI) / 2]);
      }
      break;
    }
    default: {
      // A dwelling: plastered or stone walls, a tiled or slate roof, a chimney through the ridge.
      const stone = random() < 0.25;
      body.color = stone ? shade(STONE, 0.92 + random() * 0.14) : shade(PLASTER, 0.94 + random() * 0.1);
      const rise = Math.min(0.75 * hx, 3.4);
      gable(rise, shade(random() < 0.3 ? SLATE : TILE_ROOF, 0.92 + random() * 0.16), body.color);
      const chimneyAt = (random() < 0.5 ? -1 : 1) * hz * 0.55;
      put(walls(0.7, rise * 0.7 + 0.9, 0.7), stone ? shade(STONE, 0.85) : BRICK, 0, top + rise * 0.3, chimneyAt);
      // Windows down both long sides, one floor or two, with shutters on most; a door in each, the back one to a side.
      const shutters = random() < (stone ? 0.4 : 0.85) ? SHUTTERS[Math.floor(random() * SHUTTERS.length)] : -1;
      const floors = o.height >= 4.4 ? [ground + 1, top - 1.6] : [ground + 1];
      const n = Math.max(1, Math.round((2 * hz) / 3));
      const window = (fx: number, fz: number, at: number, y: number) => {
        opening(fx, fz, at, 1, 1.15, y, OPENING, 0.08);
        // The shutters stand behind the window 5 cm higher and lower, so the tops of the two are never one face.
        if (shutters >= 0) opening(fx, fz, at, 2, 1.25, y - 0.05, shutters, 0.04);
      };
      for (const side of [-1, 1]) {
        const door = side > 0 ? Math.floor(n / 2) : n > 2 ? 0 : -1;
        for (let k = 0; k < n; k++) {
          const at = -hz + (2 * hz * (k + 0.5)) / n;
          floors.forEach((y, f) => {
            if (f === 0 && k === door) opening(side, 0, at, 1, 2.05, doorFoot(side, 0, at));
            else window(side, 0, at, y);
          });
        }
      }
      // A window in each end when it is wide enough for one.
      if (2 * hx >= 5) for (const end of [-1, 1]) for (const y of floors) window(0, end, 0, y);
      break;
    }
  }
  return out;
}
