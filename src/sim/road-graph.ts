/**
 * Planning a trip on a map's road graph (F5.20, docs/tank-ai.md; the plan
 * is docs/ctf-plan.md, "Moving"). A map lists its roads, tracks, fords and
 * bridges as points joined by straight stretches (MapDef.roadGraph, F5.21).
 * An AI tank's trip goes from where it is to the graph's nearest point, along
 * the graph by the quickest way (A*, each stretch costing its length over
 * the speed its kind allows), and off the graph's nearest point to where it
 * is going. A trip shorter than OFF_GRAPH goes straight there; the tank's
 * own look ahead steers it round what stands in the way (src/sim/tank-ai.ts).
 *
 * A flag's carrier (F5.22) plans round the enemy it knows of: each known
 * enemy makes every stretch within THREAT.range of it slower by how near it
 * comes (Threats), so the carrier takes a longer lane when the short one is
 * watched.
 *
 * Planning allocates nothing: the planner keeps typed arrays sized to the
 * graph, made once per map. A plan over Two Farms' graph (about 140 points)
 * takes a few microseconds. Engine-free.
 */

import type { MapRoadGraph } from './maps/map-def.js';

/** How fast an AI tank takes each kind of stretch, m/s (docs/ctf-plan.md: 9 on roads, 7 across country, 2 in a ford). */
export const LEG_SPEED: Readonly<Record<MapRoadGraph['edges'][number][2], number>> = {
  road: 9,
  bridge: 6,
  track: 7,
  open: 7,
  ford: 2,
};

/** Across-country speed, m/s: a trip's legs off the graph. */
export const OPEN_SPEED = 7;

/** A trip shorter than this goes straight there, m. */
export const OFF_GRAPH = 150;

/** A tank joins the graph by the nearest of this many nearest points it has a clear way to. */
export const ENTRY_CHOICES = 4;

/** A near goal's straight line is looked along this often, m. */
export const LINE_STEP = 4;

/** Most points a planned trip holds (the rest is dropped: the tank plans again on the way). */
export const MAX_TRIP = 48;

/** Most enemies a plan steers round. */
export const MAX_THREATS = 16;

/**
 * How a known enemy weighs on a plan: a stretch passing `range` m from it
 * costs nothing more; one running right past it costs (1 + `weight`) times
 * its time, rising as the square of how near it comes, so a watched lane
 * costs a lot and a far one little.
 */
export const THREAT = {
  range: 450,
  weight: 4,
} as const;

/** The enemies a plan steers round: `count` of them, at x, z. */
export interface Threats {
  count: number;
  x: Float32Array;
  z: Float32Array;
}

export function createThreats(): Threats {
  return { count: 0, x: new Float32Array(MAX_THREATS), z: new Float32Array(MAX_THREATS) };
}

/** A planned trip: its points, each with the speed of the leg that reaches it, m/s. */
export interface Trip {
  count: number;
  x: Float32Array;
  z: Float32Array;
  speed: Float32Array;
}

export function createTrip(): Trip {
  return { count: 0, x: new Float32Array(MAX_TRIP), z: new Float32Array(MAX_TRIP), speed: new Float32Array(MAX_TRIP) };
}

/** A binary heap of point indices by score, in arrays sized once. */
class Heap {
  readonly items: Int32Array;
  size = 0;
  constructor(
    capacity: number,
    private readonly score: Float64Array,
  ) {
    this.items = new Int32Array(Math.max(1, capacity));
  }
  push(i: number): void {
    if (this.size >= this.items.length) return;
    let k = this.size++;
    this.items[k] = i;
    while (k > 0) {
      const p = (k - 1) >> 1;
      if (this.score[this.items[p]] <= this.score[this.items[k]]) break;
      const t = this.items[p];
      this.items[p] = this.items[k];
      this.items[k] = t;
      k = p;
    }
  }
  pop(): number {
    const top = this.items[0];
    const last = this.items[--this.size];
    let k = 0;
    this.items[0] = last;
    for (;;) {
      const l = 2 * k + 1;
      const r = l + 1;
      let m = k;
      if (l < this.size && this.score[this.items[l]] < this.score[this.items[m]]) m = l;
      if (r < this.size && this.score[this.items[r]] < this.score[this.items[m]]) m = r;
      if (m === k) break;
      const t = this.items[m];
      this.items[m] = this.items[k];
      this.items[k] = t;
      k = m;
    }
    return top;
  }
}

/** The most wrecks a plan steers round. */
export const MAX_WRECKS = 16;
/** A stretch passing nearer than this to a wreck costs WRECK_COST more, m: a tank's width beside the wreck's half width, and a margin. */
export const WRECK_BLOCK = 4;
/** What a stretch past a wreck costs on top, s: about the time to shove it clear (TANK_AI.shoveAfter, shoveSpeed). */
export const WRECK_COST = 20;

/** A map's road graph made ready for planning. */

export class RoadPlanner {
  readonly n: number;
  readonly px: Float64Array;
  readonly pz: Float64Array;
  /** Each point's stretches (compressed rows): first[i]..first[i+1] index next/time/speed. */
  private readonly first: Int32Array;
  private readonly next: Int32Array;
  private readonly time: Float64Array;
  private readonly speed: Float32Array;
  private readonly cost: Float64Array;
  private readonly score: Float64Array;
  private readonly came: Int32Array;
  private readonly cameSpeed: Float32Array;
  private readonly closed: Uint8Array;
  private readonly heap: Heap;
  private readonly back: Int32Array;
  private readonly near = new Int32Array(ENTRY_CHOICES);
  private readonly nearD = new Float64Array(ENTRY_CHOICES);
  /** Points expanded on the last plan (the work cap's test reads it). */
  expanded = 0;
  /**
   * Wrecks on the ground (docs/tank-collisions.md): a stretch passing within
   * WRECK_BLOCK of one costs WRECK_COST more, so a wreck on the bridge or in
   * a gateway sends the tanks round by another way where there is one; where
   * there isn't, they go on and shove it aside. The fight sets them before it plans.
   */
  readonly wreckX = new Float64Array(MAX_WRECKS);
  readonly wreckZ = new Float64Array(MAX_WRECKS);
  wrecks = 0;
  /**
   * Leave the graph short of its last point wherever straight to the goal is
   * no slower (the crew's driver to a spot touched on the map,
   * docs/ai-driver-jobs.md): else a spot beside the road short of the
   * graph's point nearest it has the tank drive on past the spot to that
   * point and turn back to it. Off for the AI tanks, whose fights were
   * balanced without it.
   */
  leaveEarly = false;

  /**
   * `blocked` says whether a tank can't stand at (x, z) (a wall, a house,
   * deep water): a near goal is driven to straight only if nothing on the
   * line is blocked.
   */
  constructor(
    graph: Readonly<MapRoadGraph>,
    private readonly blocked: (x: number, z: number) => boolean = () => false,
  ) {
    const n = graph.points.length;
    this.n = n;
    this.px = Float64Array.from(graph.points, (p) => p[0]);
    this.pz = Float64Array.from(graph.points, (p) => p[1]);
    const degree = new Int32Array(n + 1);
    for (const [a, b] of graph.edges) {
      degree[a]++;
      degree[b]++;
    }
    this.first = new Int32Array(n + 1);
    for (let i = 0; i < n; i++) this.first[i + 1] = this.first[i] + degree[i];
    const m = this.first[n];
    this.next = new Int32Array(m);
    this.time = new Float64Array(m);
    this.speed = new Float32Array(m);
    const fill = Int32Array.from(this.first.subarray(0, n));
    for (const [a, b, kind] of graph.edges) {
      const length = Math.hypot(this.px[b] - this.px[a], this.pz[b] - this.pz[a]);
      const v = LEG_SPEED[kind];
      for (const [from, to] of [
        [a, b],
        [b, a],
      ]) {
        const k = fill[from]++;
        this.next[k] = to;
        this.time[k] = length / v;
        this.speed[k] = v;
      }
    }
    this.cost = new Float64Array(n);
    this.score = new Float64Array(n);
    this.came = new Int32Array(n);
    this.cameSpeed = new Float32Array(n);
    this.closed = new Uint8Array(n);
    this.heap = new Heap(m + n, this.score);
    this.back = new Int32Array(n);
  }

  /** The graph's point nearest (x, z), or -1 with no points. */
  nearest(x: number, z: number): number {
    let best = -1;
    let bestD = Infinity;
    for (let i = 0; i < this.n; i++) {
      const d = (this.px[i] - x) ** 2 + (this.pz[i] - z) ** 2;
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    }
    return best;
  }

  /**
   * The point to join (or leave) the graph by from (x, z): the nearest of the
   * ENTRY_CHOICES nearest that nothing blocks the way to (so a tank outside a
   * yard wall doesn't make for the gateway along the wall), else the nearest.
   */
  entry(x: number, z: number): number {
    const k = this.near.length;
    this.near.fill(-1);
    this.nearD.fill(Infinity);
    for (let i = 0; i < this.n; i++) {
      const d = (this.px[i] - x) ** 2 + (this.pz[i] - z) ** 2;
      if (d >= this.nearD[k - 1]) continue;
      let j = k - 1;
      for (; j > 0 && this.nearD[j - 1] > d; j--) {
        this.nearD[j] = this.nearD[j - 1];
        this.near[j] = this.near[j - 1];
      }
      this.nearD[j] = d;
      this.near[j] = i;
    }
    for (let j = 0; j < k; j++) {
      const i = this.near[j];
      if (i >= 0 && this.lineClear(x, z, this.px[i], this.pz[i])) return i;
    }
    return this.near[0];
  }

  /**
   * The quickest trip from (fx, fz) to (tx, tz) into `out`: straight there if
   * it is near or the graph doesn't help, else on to the graph, along it, and
   * off it to the goal. Returns how many points. With `threats`, each
   * stretch near one of them costs more (THREAT), so the quickest trip is
   * the safest that isn't much longer.
   */
  plan(fx: number, fz: number, tx: number, tz: number, out: Trip, threats: Readonly<Threats> | null = null): number {
    const danger = threats !== null && threats.count > 0;
    out.count = 0;
    const direct = Math.hypot(tx - fx, tz - fz);
    const s = this.entry(fx, fz);
    const g = this.entry(tx, tz);
    this.expanded = 0;
    if (s < 0 || g < 0) return straight(tx, tz, out);
    if (direct < OFF_GRAPH && this.lineClear(fx, fz, tx, tz)) return straight(tx, tz, out);
    if (s === g) {
      // Near, but the way is shut (a yard wall): by the graph's point, then on.
      out.x[0] = this.px[s];
      out.z[0] = this.pz[s];
      out.speed[0] = OPEN_SPEED;
      out.x[1] = tx;
      out.z[1] = tz;
      out.speed[1] = OPEN_SPEED;
      out.count = 2;
      return 2;
    }
    // A* from s to g, the straight line at road speed the estimate (never more than the truth).
    this.cost.fill(Infinity);
    this.closed.fill(0);
    this.heap.size = 0;
    this.cost[s] = 0;
    this.came[s] = -1;
    this.score[s] = this.estimate(s, g);
    this.heap.push(s);
    let found = false;
    while (this.heap.size > 0) {
      const i = this.heap.pop();
      if (this.closed[i]) continue;
      this.closed[i] = 1;
      this.expanded++;
      if (i === g) {
        found = true;
        break;
      }
      for (let k = this.first[i]; k < this.first[i + 1]; k++) {
        const j = this.next[k];
        if (this.closed[j]) continue;
        const c =
          this.cost[i] +
          (danger ? this.time[k] * (1 + exposure(this.px[i], this.pz[i], this.px[j], this.pz[j], threats as Threats)) : this.time[k]) +
          (this.wrecks > 0 && this.wreckOn(this.px[i], this.pz[i], this.px[j], this.pz[j]) ? WRECK_COST : 0);
        if (c < this.cost[j]) {
          this.cost[j] = c;
          this.came[j] = i;
          this.cameSpeed[j] = this.speed[k];
          this.score[j] = c + this.estimate(j, g);
          this.heap.push(j);
        }
      }
    }
    // No way on the graph: straight there (its look-ahead steers it round what it can).
    if (!found) return straight(tx, tz, out);
    let len = 0;
    for (let i = g; i >= 0 && len < this.n; i = this.came[i]) this.back[len++] = i;
    // Onto the graph at s, or straight to its next point if that is no further back than s is ahead.
    let start = len - 1;
    if (len >= 2) {
      const a = this.back[len - 1];
      const b = this.back[len - 2];
      const ab = Math.hypot(this.px[b] - this.px[a], this.pz[b] - this.pz[a]);
      if (Math.hypot(this.px[b] - fx, this.pz[b] - fz) <= ab && this.lineClear(fx, fz, this.px[b], this.pz[b])) start = len - 2;
    }
    // Off the graph before g, with leaveEarly, wherever straight to the goal at OPEN_SPEED is no slower than on along the graph.
    let end = 0;
    let via = Math.hypot(tx - this.px[g], tz - this.pz[g]) / OPEN_SPEED;
    for (let e = 0; this.leaveEarly && e < start; e++) {
      const a = this.back[e];
      const b = this.back[e + 1];
      const direct = Math.hypot(tx - this.px[b], tz - this.pz[b]);
      if (direct > OFF_GRAPH) break;
      via += Math.hypot(this.px[a] - this.px[b], this.pz[a] - this.pz[b]) / this.cameSpeed[a];
      if (direct / OPEN_SPEED <= via && this.lineClear(this.px[b], this.pz[b], tx, tz)) {
        end = e + 1;
        via = direct / OPEN_SPEED;
      }
    }
    for (let k = start; k >= end && out.count < MAX_TRIP - 1; k--) {
      const i = this.back[k];
      out.x[out.count] = this.px[i];
      out.z[out.count] = this.pz[i];
      out.speed[out.count] = k === len - 1 || k === start ? OPEN_SPEED : this.cameSpeed[i];
      out.count++;
    }
    // Off the graph to the goal, unless the graph's last point is it.
    const last = this.back[end];
    if (Math.hypot(tx - this.px[last], tz - this.pz[last]) > 1 && out.count < MAX_TRIP) {
      out.x[out.count] = tx;
      out.z[out.count] = tz;
      out.speed[out.count] = OPEN_SPEED;
      out.count++;
    }
    return out.count;
  }

  /** Whether a wreck stands within WRECK_BLOCK of the stretch from (ax, az) to (bx, bz). */
  private wreckOn(ax: number, az: number, bx: number, bz: number): boolean {
    const dx = bx - ax;
    const dz = bz - az;
    const len2 = dx * dx + dz * dz;
    for (let w = 0; w < this.wrecks; w++) {
      const px = this.wreckX[w] - ax;
      const pz = this.wreckZ[w] - az;
      const t = len2 > 0 ? Math.max(0, Math.min(1, (px * dx + pz * dz) / len2)) : 0;
      const qx = px - dx * t;
      const qz = pz - dz * t;
      if (qx * qx + qz * qz < WRECK_BLOCK * WRECK_BLOCK) return true;
    }
    return false;
  }

  /** Whether nothing blocks the line from (fx, fz) to (tx, tz), looked at every LINE_STEP. */
  private lineClear(fx: number, fz: number, tx: number, tz: number): boolean {
    const d = Math.hypot(tx - fx, tz - fz);
    const steps = Math.ceil(d / LINE_STEP);
    for (let k = 1; k <= steps; k++) {
      const f = k / steps;
      if (this.blocked(fx + (tx - fx) * f, fz + (tz - fz) * f)) return false;
    }
    return true;
  }

  private estimate(i: number, g: number): number {
    return Math.hypot(this.px[g] - this.px[i], this.pz[g] - this.pz[i]) / LEG_SPEED.road;
  }
}

/**
 * How much a stretch from (ax, az) to (bx, bz) is watched: for each threat
 * within THREAT.range of it, weight times the square of how near it comes
 * (1 touching, 0 at the range), added up.
 */
export function exposure(ax: number, az: number, bx: number, bz: number, threats: Readonly<Threats>): number {
  const dx = bx - ax;
  const dz = bz - az;
  const ll = dx * dx + dz * dz;
  let sum = 0;
  for (let n = 0; n < threats.count; n++) {
    const ex = threats.x[n] - ax;
    const ez = threats.z[n] - az;
    const f = ll > 0 ? Math.min(1, Math.max(0, (ex * dx + ez * dz) / ll)) : 0;
    const d = Math.hypot(ex - dx * f, ez - dz * f);
    if (d >= THREAT.range) continue;
    const near = 1 - d / THREAT.range;
    sum += near * near;
  }
  return THREAT.weight * sum;
}

function straight(tx: number, tz: number, out: Trip): number {
  out.x[0] = tx;
  out.z[0] = tz;
  out.speed[0] = OPEN_SPEED;
  out.count = 1;
  return 1;
}
