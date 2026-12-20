/**
 * Two Farms (F5.21, docs/two-farms-map.md): the capture the flag map is
 * the same for both teams turned half round, its fighting positions are
 * hull down, its roads, tracks, bridge and fords are drivable and joined
 * up, and its lanes are as the approved layout drew them.
 */

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { goingAt, waterDepth } from '../src/sim/course.js';
import { surfaceAt } from '../src/sim/ground-surface.js';
import { crestView } from '../src/sim/hill.js';
import { MAP_WATERS, onBridge, onBridgeWay } from '../src/sim/map-bridges.js';
import { inWood, MAP_WOODS } from '../src/sim/map-woods.js';
import { useMap } from '../src/sim/maps/active-map.js';
import { pastEdgeLine } from '../src/sim/maps/map-areas.js';
import type { Obstacle } from '../src/sim/maps/map-def.js';
import { DEFAULT_MAP, mapById } from '../src/sim/maps/map-list.js';
import {
  CENTRE_ROAD,
  FARM,
  FLAG,
  FLAG_RING,
  FLANK_TRACKS,
  FORDS,
  GATEWAY,
  offRoads,
  ROAD_HALF,
  RIVER,
  riverOffset,
  riverZ,
  TWO_FARMS,
  TWO_FARMS_EDGE,
  TWO_FARMS_GRAPH,
  TWO_FARMS_POSITIONS,
  TWO_FARMS_TEAMS,
  TWO_FARMS_WOODS,
} from '../src/sim/maps/two-farms.js';
import { pathBlocked } from '../src/sim/nav-path.js';
import { obstaclesNear } from '../src/sim/obstacle-grid.js';
import { rng } from '../src/sim/random.js';
import { fieldHeight, groundHeight, obstacleDistance, OBSTACLES } from '../src/sim/terrain.js';

beforeAll(() => useMap(TWO_FARMS));
afterAll(() => useMap(DEFAULT_MAP));

const HALF = TWO_FARMS.size / 2;
const normal: [number, number] = [0, 0];

/** How near (x, z) is to the nearest obstacle's edge, m (negative inside one). */
function clearance(x: number, z: number): number {
  let best = Infinity;
  for (const o of OBSTACLES) best = Math.min(best, obstacleDistance(o, x, z, normal));
  return best;
}

/** An obstacle as a key, turned half round or not: a box's yaw only matters to within a half turn. */
function key(o: Obstacle, turned = false): string {
  const s = turned ? -1 : 1;
  const yaw = ((o.yaw % Math.PI) + Math.PI) % Math.PI;
  const y = Math.abs(yaw - Math.PI) < 1e-6 ? 0 : yaw;
  return [o.kind, (s * o.x).toFixed(3), (s * o.z).toFixed(3), o.hx.toFixed(3), o.hz.toFixed(3), y.toFixed(5), o.height.toFixed(3)].join(
    ' ',
  );
}

/** Every point along a path `step` m apart. */
function along(pts: readonly (readonly [number, number])[], step: number): [number, number][] {
  const out: [number, number][] = [];
  for (let k = 1; k < pts.length; k++) {
    const [ax, az] = pts[k - 1];
    const [bx, bz] = pts[k];
    const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / step));
    for (let i = 0; i <= n; i++) out.push([ax + ((bx - ax) * i) / n, az + ((bz - az) * i) / n]);
  }
  return out;
}

describe('Two Farms (F5.21): the map', () => {
  it('is in the list, named for the menu, finite, with two teams whose flags are about 1,100 m apart', () => {
    expect(mapById('two-farms')).toBe(TWO_FARMS);
    expect(TWO_FARMS.short).toBe('Farms');
    expect(TWO_FARMS.repeats).toBe(false);
    expect(TWO_FARMS.size).toBe(1920);
    const [south, north] = TWO_FARMS_TEAMS;
    expect(Math.hypot(south.flag.x - north.flag.x, south.flag.z - north.flag.z)).toBeGreaterThan(1050);
    expect(Math.hypot(south.flag.x - north.flag.x, south.flag.z - north.flag.z)).toBeLessThan(1150);
    expect(TWO_FARMS.start).toEqual(south.start);
    // Each start is behind its own flag, never nearer the middle.
    for (const t of TWO_FARMS_TEAMS) expect(Math.hypot(t.start.x, t.start.z)).toBeGreaterThan(Math.hypot(t.flag.x, t.flag.z) + 150);
    // Facing the other farm.
    expect(south.start.heading).toBe(0);
    expect(north.start.heading).toBeCloseTo(Math.PI, 9);
  });
});

describe('Two Farms (F5.21): fair to both teams', () => {
  it('has the same ground turned half round, every height to the micrometre', () => {
    const random = rng(11);
    // Inside the map's edge: the low hills drawn beyond it, in the fog, are scenery.
    for (let k = 0; k < 4000; k++) {
      const x = (random() - 0.5) * TWO_FARMS.size;
      const z = (random() - 0.5) * TWO_FARMS.size;
      expect(Math.abs(groundHeight(x, z) - groundHeight(-x, -z)), `(${x.toFixed(0)}, ${z.toFixed(0)})`).toBeLessThan(1e-6);
    }
    for (let ix = -60; ix <= 60; ix += 3)
      for (let iz = -60; iz <= 60; iz += 3)
        expect(Math.abs(fieldHeight(ix * 16, iz * 16) - fieldHeight(-ix * 16, -iz * 16))).toBeLessThan(1e-6);
  });

  it('has every obstacle matched by its partner turned half round', () => {
    const keys = new Map<string, number>();
    for (const o of OBSTACLES) keys.set(key(o), (keys.get(key(o)) ?? 0) + 1);
    for (const o of OBSTACLES) expect(keys.get(key(o, true)) ?? 0, key(o)).toBe(keys.get(key(o)));
  });

  it('has its woods, water, roads, positions, road graph and teams the same turned half round', () => {
    const near = (a: readonly [number, number], list: readonly (readonly [number, number])[]) =>
      list.some((b) => Math.hypot(a[0] + b[0], a[1] + b[1]) < 1e-6);
    for (const w of TWO_FARMS_WOODS)
      expect(
        TWO_FARMS_WOODS.some(
          (v) => v.name === w.name && v.outline.every((p, i) => Math.hypot(p[0] + w.outline[i][0], p[1] + w.outline[i][1]) < 1e-6),
        ),
        w.name,
      ).toBe(true);
    for (const w of MAP_WATERS)
      expect(
        MAP_WATERS.some(
          (v) => Math.abs(v.west + w.east) < 1e-6 && Math.abs(v.north + w.south) < 1e-6 && Math.abs(v.south + w.north) < 1e-6,
        ),
      ).toBe(true);
    const roads = TWO_FARMS.roads ?? [];
    for (const r of roads)
      expect(roads.some((s) => (near(r.from, [s.from]) && near(r.to, [s.to])) || (near(r.from, [s.to]) && near(r.to, [s.from])))).toBe(
        true,
      );
    for (const p of TWO_FARMS_POSITIONS) {
      const q = TWO_FARMS_POSITIONS.find((o) => o.name === p.name && o.team !== p.team);
      expect(q, p.name).toBeDefined();
      expect(q!.x).toBeCloseTo(-p.x, 9);
      expect(q!.z).toBeCloseTo(-p.z, 9);
      expect(Math.cos(q!.heading - p.heading)).toBeCloseTo(-1, 9);
    }
    for (const p of TWO_FARMS_GRAPH.points) expect(near(p, TWO_FARMS_GRAPH.points), `graph point (${p[0]}, ${p[1]})`).toBe(true);
    const [south, north] = TWO_FARMS_TEAMS;
    expect(north.flag).toEqual({ x: -south.flag.x, z: -south.flag.z });
    expect(north.start.x).toBeCloseTo(-south.start.x, 9);
    expect(north.start.z).toBeCloseTo(-south.start.z, 9);
    north.guns.forEach((g, k) => {
      expect(g.x).toBeCloseTo(-south.guns[k].x, 9);
      expect(g.z).toBeCloseTo(-south.guns[k].z, 9);
      expect(Math.cos(g.yaw - south.guns[k].yaw)).toBeCloseTo(-1, 9);
    });
  });
});

describe('Two Farms (F5.21): the river and its crossings', () => {
  it('winds across the middle, the same turned half round, straight through the village at the bridge', () => {
    for (let x = -900; x <= 900; x += 20) expect(riverZ(-x)).toBeCloseTo(-riverZ(x), 9);
    expect(riverZ(0)).toBe(0);
    expect(riverZ(40)).toBe(0);
    // It winds: north in the west, south in the east, by up to about 90 m.
    expect(riverZ(-300)).toBeLessThan(-40);
    expect(riverZ(300)).toBeGreaterThan(40);
    for (let x = -900; x <= 900; x += 10) expect(Math.abs(riverZ(x))).toBeLessThan(95);
  });

  it('is too deep to drive into but where it is crossed: a tank meets its bank short of the water', () => {
    for (let x = -800; x <= 800; x += 40) {
      if (Math.abs(x) < 20 || FORDS.some(([fx]) => Math.abs(x - fx) < 60)) continue;
      // From the south bank to the water's middle, a tank hits the bank before the water is half a metre deep.
      let stopped = false;
      for (let d = RIVER.half + 4; d >= 0; d -= 1) {
        const z = riverZ(x) + d;
        if (clearance(x, z) < 1.5) {
          stopped = true;
          break;
        }
        expect(waterDepth(x, z), `(${x}, ${z.toFixed(0)})`).toBeLessThan(0.5);
      }
      expect(stopped, `bank at x ${x}`).toBe(true);
    }
  });

  it('is waded at each ford: about half a metre deep, water under the tracks, and nothing in the way from bank to bank', () => {
    for (const [fx, fz] of FORDS) {
      const depth = waterDepth(fx, fz);
      expect(depth).toBeGreaterThan(0.4);
      expect(depth).toBeLessThan(0.85);
      expect(goingAt(fx, fz)).toBe(2);
      expect(surfaceAt(fx, fz)).toBe('water');
      for (let dz = -45; dz <= 45; dz += 1) {
        expect(clearance(fx, fz + dz), `ford (${fx}, ${(fz + dz).toFixed(0)})`).toBeGreaterThan(3);
        expect(waterDepth(fx, fz + dz)).toBeLessThan(0.9);
      }
      // Dry ground either side.
      expect(waterDepth(fx, fz + 45)).toBe(0);
      expect(waterDepth(fx, fz - 45)).toBe(0);
    }
  });

  it('is crossed in the middle by the bridge, on the road, its deck over the water', () => {
    expect(onBridge(0, 0)).toBe(true);
    expect(CENTRE_ROAD.offset(0, 0)).toBeLessThan(0.5);
    expect(CENTRE_ROAD.offset(0, 30)).toBeLessThan(0.5);
  });
});

describe('Two Farms (F5.21): the farms', () => {
  it('each have a walled yard with four gateways a tank drives through, and the flag in its open half', () => {
    for (const s of [1, -1]) {
      const gates: [number, number][] = [
        [FARM.x, FARM.z - FARM.hz],
        [FARM.x, FARM.z + FARM.hz],
        [FARM.x - FARM.hx, FARM.z],
        [FARM.x + FARM.hx, FARM.z],
      ];
      for (const [gx, gz] of gates) expect(clearance(s * gx, s * gz), `gate (${s * gx}, ${s * gz})`).toBeGreaterThan(GATEWAY / 2 - 0.5);
      // The flag's ring is clear of walls and buildings, so a tank can halt anywhere in it.
      for (let a = 0; a < 2 * Math.PI; a += Math.PI / 12) {
        const x = s * FLAG.x + (FLAG_RING / 2) * Math.cos(a);
        const z = s * FLAG.z + (FLAG_RING / 2) * Math.sin(a);
        expect(clearance(x, z), `ring at ${a.toFixed(2)}`).toBeGreaterThan(1.5);
      }
    }
  });
});

describe('Two Farms (F5.21): fighting positions', () => {
  /** Open ground the enemy might stand on, ahead of a position within 35° of its facing, 150 to 600 m out. */
  function ahead(x: number, z: number, heading: number): [number, number][] {
    const out: [number, number][] = [];
    for (let r = 150; r <= 600; r += 30) {
      for (let a = -35; a <= 35; a += 7) {
        const b = heading - (a * Math.PI) / 180;
        const px = x - r * Math.sin(b);
        const pz = z - r * Math.cos(b);
        if (pastEdgeLine(HALF, TWO_FARMS_EDGE.barrier, TWO_FARMS_EDGE.wiggle, px, pz)) continue;
        if (waterDepth(px, pz) > 0 || riverOffset(px, pz) < RIVER.half || MAP_WOODS.some((w) => inWood(w, px, pz))) continue;
        out.push([px, pz]);
      }
    }
    return out;
  }

  it('hull down: from the ground ahead the hull never shows, and the gun clears the crest to most of what sees the turret', () => {
    const hullDown = TWO_FARMS_POSITIONS.filter((p) => p.kind === 'hull-down');
    expect(hullDown.length).toBe(16);
    for (const p of hullDown) {
      let seen = 0;
      let clear = 0;
      for (const [x, z] of ahead(p.x, p.z, p.heading)) {
        const v = crestView(p, x, z);
        expect(v, `${p.name} (team ${p.team}) from (${x.toFixed(0)}, ${z.toFixed(0)})`).not.toBe('exposed');
        if (v === 'masked') continue;
        seen++;
        if (v === 'hull-down') clear++;
      }
      expect(seen, p.name).toBeGreaterThan(40);
      expect(clear / seen, p.name).toBeGreaterThan(0.75);
    }
  });

  it("are each on dry, open ground in their own team's half, clear of everything by a tank's length", () => {
    for (const p of TWO_FARMS_POSITIONS) {
      expect(waterDepth(p.x, p.z), p.name).toBe(0);
      expect(clearance(p.x, p.z), p.name).toBeGreaterThan(6);
      expect(Math.sign(p.z), p.name).toBe(p.team === 0 ? 1 : -1);
    }
  });
});

describe('Two Farms (F5.21): the road graph', () => {
  it('joins every point, both farms, both starts and all three crossings into one network', () => {
    const { points, edges } = TWO_FARMS_GRAPH;
    const links: number[][] = points.map(() => []);
    for (const [a, b] of edges) {
      links[a].push(b);
      links[b].push(a);
    }
    const seen = new Set([0]);
    const todo = [0];
    while (todo.length) {
      for (const j of links[todo.pop()!]) {
        if (!seen.has(j)) {
          seen.add(j);
          todo.push(j);
        }
      }
    }
    expect(seen.size).toBe(points.length);
    const has = (x: number, z: number) => points.some(([px, pz]) => Math.hypot(px - x, pz - z) < 1);
    for (const t of TWO_FARMS_TEAMS) {
      expect(has(t.flag.x, t.flag.z)).toBe(true);
      expect(has(t.start.x, t.start.z)).toBe(true);
    }
    expect(edges.filter((e) => e[2] === 'bridge')).toHaveLength(1);
    expect(edges.filter((e) => e[2] === 'ford')).toHaveLength(4);
    for (const [a, b] of edges) expect(Math.hypot(points[a][0] - points[b][0], points[a][1] - points[b][1])).toBeLessThanOrEqual(61);
  });

  it('is drivable: every edge clear of obstacles, dry but through the fords, and on firm ground but over the bridge', () => {
    const { points, edges } = TWO_FARMS_GRAPH;
    for (const [a, b, kind] of edges) {
      for (const [x, z] of along([points[a], points[b]], 2)) {
        const where = `${kind} (${x.toFixed(0)}, ${z.toFixed(0)})`;
        expect(clearance(x, z), where).toBeGreaterThan(kind === 'open' ? 2.5 : 3);
        if (kind === 'ford') expect(waterDepth(x, z), where).toBeLessThan(0.9);
        else if (kind !== 'bridge') expect(waterDepth(x, z), where).toBe(0);
        if (kind !== 'bridge' && kind !== 'ford') expect(groundHeight(x, z), where).toBeGreaterThan(-0.6);
      }
    }
  });

  it("the drawn roads and tracks run where the graph does, and the crewmate's path finder can use their dry parts", () => {
    for (const t of [CENTRE_ROAD, ...FLANK_TRACKS]) {
      for (let s = 0; s <= t.length; s += 10) {
        const p = t.at(s);
        if (onBridge(p.x, p.z) || waterDepth(p.x, p.z) > 0 || riverOffset(p.x, p.z) < RIVER.half + 4) continue;
        expect(clearance(p.x, p.z), `(${p.x.toFixed(0)}, ${p.z.toFixed(0)})`).toBeGreaterThan(3);
      }
    }
    // The road from the farm to the village is open to the path finder.
    for (let s = 0; s < 400; s += 20) {
      const p = CENTRE_ROAD.at(CENTRE_ROAD.length - 20 - s);
      expect(pathBlocked(p.x, p.z), `(${p.x.toFixed(0)}, ${p.z.toFixed(0)})`).toBe(false);
    }
  });
});

describe('Two Farms (F5.21): the lanes', () => {
  it('the road is the shortest way between the flags, each flank about a third longer, the two flanks alike', () => {
    const [a, b] = FLANK_TRACKS;
    expect(a.length).toBeCloseTo(b.length, 6);
    expect(CENTRE_ROAD.length).toBeGreaterThan(1050);
    expect(CENTRE_ROAD.length).toBeLessThan(1260);
    // Each flank about a quarter longer than the road (a third before the road went round the churchyard and farmstead, 2026-12-16).
    expect(a.length / CENTRE_ROAD.length).toBeGreaterThan(1.2);
    expect(a.length / CENTRE_ROAD.length).toBeLessThan(1.45);
  });
});

describe('Two Farms: the way to the bridge (2026-12-16)', () => {
  /** A grid of 2 m squares over the middle lane (|x| ≤ 300), blocked within 1.6 m of anything a tank stops at, or in the river but on the bridge. */
  const CELL = 2;
  const X = 300;
  const Z = 600;
  const COLS = (2 * X) / CELL;
  const ROWS = (2 * Z) / CELL;
  // Built in the test, once the map is in use.
  let blocked = new Uint8Array(0);
  const block = () => {
    const g = new Uint8Array(COLS * ROWS);
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        const x = -X + (c + 0.5) * CELL;
        const z = -Z + (r + 0.5) * CELL;
        if (onBridgeWay(x, z, 0)) continue;
        if (waterDepth(x, z) > 0 || obstaclesNear(OBSTACLES, x, z, 1.6).some((o) => obstacleDistance(o, x, z, normal) < 1.6))
          g[r * COLS + c] = 1;
      }
    }
    blocked = g;
  };
  const cellOf = (x: number, z: number) => Math.floor((z + Z) / CELL) * COLS + Math.floor((x + X) / CELL);
  const middle = (i: number): [number, number] => [-X + ((i % COLS) + 0.5) * CELL, -Z + (Math.floor(i / COLS) + 0.5) * CELL];
  const lineClear = (a: [number, number], b: [number, number]) => {
    const n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 0.5);
    for (let k = 0; k <= n; k++) if (blocked[cellOf(a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n)]) return false;
    return true;
  };

  /** The shortest way a tank can drive from the south flag to the north's through the middle lane: Dijkstra eight ways over the grid, then pulled tight. */
  function shortestWay(): [number, number][] {
    block();
    const from = cellOf(FLAG.x, FLAG.z);
    const to = cellOf(-FLAG.x, -FLAG.z);
    const dist = new Float64Array(COLS * ROWS).fill(Infinity);
    const prev = new Int32Array(COLS * ROWS).fill(-1);
    // A bucket queue in whole metres: good enough for a shortest way to a cell.
    const buckets: number[][] = [];
    dist[from] = 0;
    buckets[0] = [from];
    for (let b = 0; b < buckets.length; b++) {
      for (const i of buckets[b] ?? []) {
        if (Math.floor(dist[i]) !== b) continue;
        if (i === to) break;
        const c = i % COLS;
        const r = Math.floor(i / COLS);
        for (const [dc, dr] of [
          [1, 0],
          [-1, 0],
          [0, 1],
          [0, -1],
          [1, 1],
          [1, -1],
          [-1, 1],
          [-1, -1],
        ]) {
          const nc = c + dc;
          const nr = r + dr;
          if (nc < 0 || nr < 0 || nc >= COLS || nr >= ROWS) continue;
          const j = nr * COLS + nc;
          if (blocked[j] || (dc && dr && (blocked[r * COLS + nc] || blocked[nr * COLS + c]))) continue;
          const d = dist[i] + CELL * Math.hypot(dc, dr);
          if (d < dist[j]) {
            dist[j] = d;
            prev[j] = i;
            (buckets[Math.floor(d)] ??= []).push(j);
          }
        }
      }
    }
    const raw: [number, number][] = [];
    for (let i = to; i >= 0; i = prev[i]) raw.unshift(middle(i));
    const way: [number, number][] = [raw[0]];
    for (let i = 0; i < raw.length - 1;) {
      let j = Math.min(raw.length - 1, i + 400);
      while (j > i + 1 && !lineClear(raw[i], raw[j])) j--;
      way.push(raw[j]);
      i = j;
    }
    return way;
  }

  it('leaves no straight way from farm to farm: the shortest a tank can drive keeps to the road, and is about its length', () => {
    const way = shortestWay();
    let length = 0;
    let near = 0;
    let far = 0;
    for (let k = 1; k < way.length; k++) {
      const [ax, az] = way[k - 1];
      const [bx, bz] = way[k];
      const leg = Math.hypot(bx - ax, bz - az);
      length += leg;
      const n = Math.max(1, Math.ceil(leg / 2));
      for (let i = 0; i < n; i++) {
        const off = offRoads(ax + ((bx - ax) * (i + 0.5)) / n, az + ((bz - az) * (i + 0.5)) / n);
        far = Math.max(far, off);
        if (off < 15) near += leg / n;
      }
    }
    // Straight from flag to flag is 1,104 m; the road 1,249 m.
    expect(length).toBeGreaterThan(CENTRE_ROAD.length - 60);
    // Mostly on the road; off it only cutting the inside of a bend (by the farm, past the farmstead's corner).
    expect(near / length).toBeGreaterThan(0.65);
    expect(far).toBeLessThan(40);
  });

  it('stands no wall, fence or house on a road or track, and has fences where a tank stops but nothing hides', () => {
    for (const o of OBSTACLES) {
      if (o.kind !== 'wall' && o.kind !== 'fence' && o.kind !== 'house') continue;
      // Each end and the middle of its long side, beside the road's half-width by 1.5 m.
      const c = Math.cos(o.yaw);
      const sn = Math.sin(o.yaw);
      for (const t of [-1, -0.5, 0, 0.5, 1]) {
        const x = o.x + c * o.hx * t;
        const z = o.z - sn * o.hx * t;
        // The bridge's wing walls start at its parapets' ends.
        if (Math.abs(z) < 34 && Math.abs(x) < 6) continue;
        expect(offRoads(x, z) - o.hz, `${o.kind} at (${x.toFixed(0)}, ${z.toFixed(0)})`).toBeGreaterThan(ROAD_HALF + 1.5);
      }
    }
    expect(OBSTACLES.filter((o) => o.kind === 'fence').length).toBeGreaterThan(20);
  });
});
