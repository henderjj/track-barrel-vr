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

/**
 * The crew's driver's way off the graph round walls (`RoadPlanner.squeeze`,
 * docs/ai-driver-jobs.md, "Keeping to the way"): where no straight line
 * joins its start or its goal to the graph (a tank in a pocket by a bridge
 * village's walls, a goal behind a yard wall), a search over a grid of
 * OFF_CELL m squares within OFF_HALF m of that end finds the way round to
 * the graph's nearest point by the ground, and a near goal is driven to the
 * same way. Where only a tank squeezing past a wall gets through (`squeeze`,
 * the tighter test: a gap in a village wall narrower than the AI tanks'
 * margins, or a tank already inside one), it squeezes, at OFF_TIGHT_COST.
 */
export const OFF_CELL = 2.5;
export const OFF_HALF = 240;
/** A square a tank fits in only squeezing past a wall costs this many times a roomy one, so the way squeezes only where it must. */
export const OFF_TIGHT_COST = 4;
const OFF_ROOMY = 1;
const OFF_TIGHT = 2;
const OFF_SHUT = 3;
/** The finer step its lines are looked along, m: the crew's driver keeps to them, so a corner between two looks would take it into a wall. */
export const SQUEEZE_STEP = 1.5;
const OFF_COLS = Math.ceil((2 * OFF_HALF) / OFF_CELL);
const OFF_N = OFF_COLS * OFF_COLS;
/** Most squares a search off the graph looks at, so a goal shut away by walls or water costs a few ms, not the whole grid. */
export const OFF_EXPAND = 8000;
/** Most corners a way off the graph has (pulled straight wherever a line is clear): a way with more is no way. */
const OFF_MAX = 24;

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
  /** What a stretch past a wreck costs on top for the next plan, s (WRECK_COST; more for a tank that has failed to shove one, src/sim/tank-ai.ts). */
  wreckCost: number = WRECK_COST;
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
   * Where set, the way on and off the graph goes round walls (OFF_CELL),
   * this the tighter test of where a tank can't stand even squeezing past a
   * wall; and lines are looked along every SQUEEZE_STEP. The crew's driver's
   * (docs/ai-driver-jobs.md), which keeps to its lines; off for the AI
   * tanks, whose own look ahead steers them round.
   */
  squeeze: ((x: number, z: number) => boolean) | null = null;
  /** Whether the last `entry` found a clear line. */
  private entryClear = false;
  // The search off the graph: each square's room (0 unlooked), whether done, cost, estimate, where from, the graph point in it (+1).
  private offRoomAt: Uint8Array | null = null;
  private offClosed: Uint8Array | null = null;
  private offCost: Float64Array | null = null;
  private offScore: Float64Array | null = null;
  /** The graph's points within the search off the graph (its targets), for its estimate. */
  private offTargets: Int32Array | null = null;
  private offTargetCount = 0;
  private offCame: Int32Array | null = null;
  private offPoint: Int32Array | null = null;
  private offHeap: Heap | null = null;
  private offOX = 0;
  private offOZ = 0;
  private offTargetX = 0;
  private offTargetZ = 0;
  private readonly offCells = new Int32Array(OFF_N);
  private readonly offTight = new Int32Array(OFF_N);
  /** The last way off the graph found: its corners from its start (left out) to its end. */
  private readonly offX = new Float64Array(OFF_MAX);
  private readonly offZ = new Float64Array(OFF_MAX);
  private offCount = 0;
  /** The way from the start onto the graph, and off it to the goal (each from OFF_CELL's search). */
  private readonly headX = new Float64Array(OFF_MAX);
  private readonly headZ = new Float64Array(OFF_MAX);
  private headCount = 0;
  private readonly tailX = new Float64Array(OFF_MAX);
  private readonly tailZ = new Float64Array(OFF_MAX);
  private tailCount = 0;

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
      if (i >= 0 && this.lineClear(x, z, this.px[i], this.pz[i])) {
        this.entryClear = true;
        return i;
      }
    }
    this.entryClear = false;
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
    let s = this.entry(fx, fz);
    const sClear = this.entryClear;
    let g = this.entry(tx, tz);
    const gClear = this.entryClear;
    this.expanded = 0;
    this.headCount = 0;
    this.tailCount = 0;
    if (s < 0 || g < 0) return straight(tx, tz, out);
    if (direct < OFF_GRAPH && this.lineClear(fx, fz, tx, tz)) return straight(tx, tz, out);
    if (this.squeeze) {
      // Near, but the way is shut: round by the ground, if there is a way within reach.
      if (direct < OFF_GRAPH && this.offSearch(fx, fz, tx, tz, false) !== -1) {
        out.count = 0;
        for (let k = 0; k < this.offCount && out.count < MAX_TRIP; k++) {
          out.x[out.count] = this.offX[k];
          out.z[out.count] = this.offZ[k];
          out.speed[out.count] = OPEN_SPEED;
          out.count++;
        }
        return out.count;
      }
      // No straight line onto the graph, or off it to the goal: round by the ground to the graph's nearest point.
      if (!sClear) {
        const p = this.offSearch(fx, fz, Number.NaN, Number.NaN, true);
        if (p >= 0) {
          s = p;
          // Its corners, less the graph's point itself.
          this.headCount = this.offCount - 1;
          this.headX.set(this.offX.subarray(0, this.headCount));
          this.headZ.set(this.offZ.subarray(0, this.headCount));
        }
      }
      if (!gClear) {
        const p = this.offSearch(tx, tz, Number.NaN, Number.NaN, true);
        if (p >= 0) {
          g = p;
          // Found from the goal: turned round, from the graph's point (left out) to the goal.
          this.tailCount = this.offCount;
          for (let k = 0; k < this.offCount - 1; k++) {
            this.tailX[k] = this.offX[this.offCount - 2 - k];
            this.tailZ[k] = this.offZ[this.offCount - 2 - k];
          }
          this.tailX[this.offCount - 1] = tx;
          this.tailZ[this.offCount - 1] = tz;
        }
      }
    }
    if (s === g && this.headCount === 0 && this.tailCount === 0) {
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
          (this.wrecks > 0 && this.wreckOn(this.px[i], this.pz[i], this.px[j], this.pz[j]) ? this.wreckCost : 0);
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
    out.count = 0;
    for (let k = 0; k < this.headCount && out.count < MAX_TRIP - 2; k++) {
      out.x[out.count] = this.headX[k];
      out.z[out.count] = this.headZ[k];
      out.speed[out.count] = OPEN_SPEED;
      out.count++;
    }
    if (len >= 2 && this.headCount === 0) {
      const a = this.back[len - 1];
      const b = this.back[len - 2];
      const ab = Math.hypot(this.px[b] - this.px[a], this.pz[b] - this.pz[a]);
      if (Math.hypot(this.px[b] - fx, this.pz[b] - fz) <= ab && this.lineClear(fx, fz, this.px[b], this.pz[b])) start = len - 2;
    }
    // Off the graph before g, with leaveEarly, wherever straight to the goal at OPEN_SPEED is no slower than on along the graph.
    let end = 0;
    let via = Math.hypot(tx - this.px[g], tz - this.pz[g]) / OPEN_SPEED;
    for (let e = 0; this.leaveEarly && this.tailCount === 0 && e < start; e++) {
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
    // Off the graph to the goal round by the ground, or straight unless the graph's last point is it.
    const last = this.back[end];
    if (this.tailCount > 0) {
      // Always the goal last, however many corners fit.
      const room = MAX_TRIP - out.count;
      for (let k = Math.max(0, this.tailCount - room); k < this.tailCount; k++) {
        out.x[out.count] = this.tailX[k];
        out.z[out.count] = this.tailZ[k];
        out.speed[out.count] = OPEN_SPEED;
        out.count++;
      }
    } else if (Math.hypot(tx - this.px[last], tz - this.pz[last]) > 1 && out.count < MAX_TRIP) {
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

  /**
   * The search off the graph (OFF_CELL) from (fx, fz): to (tx, tz) or, with
   * `toGraph`, to the nearest of the graph's points by the ground, within
   * OFF_HALF. Its corners, pulled straight, from the start (left out) to the
   * end into offX/offZ. Returns the graph's point reached, -2 at (tx, tz),
   * or -1 with no way.
   */
  private offSearch(fx: number, fz: number, tx: number, tz: number, toGraph: boolean): number {
    if (!this.offRoomAt) {
      this.offRoomAt = new Uint8Array(OFF_N);
      this.offClosed = new Uint8Array(OFF_N);
      this.offCost = new Float64Array(OFF_N);
      this.offScore = new Float64Array(OFF_N);
      this.offCame = new Int32Array(OFF_N);
      this.offPoint = new Int32Array(OFF_N);
      this.offHeap = new Heap(OFF_N * 4, this.offScore);
      this.offTargets = new Int32Array(this.n);
    }
    const room = this.offRoomAt;
    const closed = this.offClosed as Uint8Array;
    const cost = this.offCost as Float64Array;
    const score = this.offScore as Float64Array;
    const came = this.offCame as Int32Array;
    const point = this.offPoint as Int32Array;
    const heap = this.offHeap as Heap;
    const targets = this.offTargets as Int32Array;
    room.fill(0);
    closed.fill(0);
    cost.fill(Infinity);
    point.fill(0);
    this.offOX = fx - OFF_HALF;
    this.offOZ = fz - OFF_HALF;
    this.offTargetX = toGraph ? Number.NaN : tx;
    this.offTargetZ = toGraph ? Number.NaN : tz;
    let target = -1;
    this.offTargetCount = 0;
    if (toGraph) {
      for (let i = 0; i < this.n; i++) {
        const c = this.offCell(this.px[i], this.pz[i]);
        if (c < 0) continue;
        if (point[c] === 0) point[c] = i + 1;
        targets[this.offTargetCount++] = i;
      }
    } else {
      target = this.offCell(tx, tz);
      if (target < 0) return -1;
    }
    const start = this.offCell(fx, fz);
    if (start < 0) return -1;
    heap.size = 0;
    cost[start] = 0;
    came[start] = -1;
    score[start] = this.offEstimate(start);
    heap.push(start);
    let found = -1;
    let expanded = 0;
    while (heap.size > 0 && expanded < OFF_EXPAND) {
      const c = heap.pop();
      if (closed[c]) continue;
      closed[c] = 1;
      expanded++;
      if (c === target || point[c] > 0) {
        found = c;
        break;
      }
      const col = c % OFF_COLS;
      const row = (c - col) / OFF_COLS;
      for (let dr = -1; dr <= 1; dr++) {
        for (let dc = -1; dc <= 1; dc++) {
          if (dr === 0 && dc === 0) continue;
          const r2 = row + dr;
          const c2 = col + dc;
          if (r2 < 0 || c2 < 0 || r2 >= OFF_COLS || c2 >= OFF_COLS) continue;
          const j = r2 * OFF_COLS + c2;
          if (closed[j]) continue;
          const here = this.offRoom(j);
          if (here === OFF_SHUT) continue;
          // A diagonal step only between two squares a tank fits in, so it never cuts a wall's corner.
          if (dr !== 0 && dc !== 0 && (this.offRoom(row * OFF_COLS + c2) === OFF_SHUT || this.offRoom(r2 * OFF_COLS + col) === OFF_SHUT))
            continue;
          const step = (dr !== 0 && dc !== 0 ? Math.SQRT2 : 1) * (here === OFF_TIGHT ? OFF_TIGHT_COST : 1);
          const k = cost[c] + step;
          if (k < cost[j]) {
            cost[j] = k;
            came[j] = c;
            score[j] = k + this.offEstimate(j);
            heap.push(j);
          }
        }
      }
    }
    if (found < 0) return -1;
    // The squares back from the end to the start (offCells[len - 1] the start's), and how many of them from the end are
    // tight (offTight[k]: of offCells[0..k]).
    let len = 0;
    for (let c = found; c >= 0 && len < OFF_N; c = came[c]) {
      this.offCells[len] = c;
      this.offTight[len] = (len > 0 ? this.offTight[len - 1] : 0) + (room[c] === OFF_TIGHT ? 1 : 0);
      len++;
    }
    const endIndex = toGraph ? point[found] - 1 : -2;
    const ex = toGraph ? this.px[endIndex] : tx;
    const ez = toGraph ? this.pz[endIndex] : tz;
    // Pulled straight from the start: from each corner on to the furthest square a line is clear to (the end itself if
    // it is), squeezing past a wall only where the squares between squeeze too.
    this.offCount = 0;
    let ax = fx;
    let az = fz;
    let k = len - 1;
    while (k > 0) {
      if (this.offLine(ax, az, ex, ez, this.offTight[k] > 0)) break;
      if (this.offCount >= OFF_MAX - 1) return -1;
      let j = k - 1;
      while (j > 0) {
        const c = this.offCells[j - 1];
        if (
          !this.offLine(
            ax,
            az,
            this.offMidX(c),
            this.offMidZ(c),
            this.offTight[k] - this.offTight[j - 1] + (room[c] === OFF_TIGHT ? 1 : 0) > 0,
          )
        )
          break;
        j--;
      }
      ax = this.offMidX(this.offCells[j]);
      az = this.offMidZ(this.offCells[j]);
      this.offX[this.offCount] = ax;
      this.offZ[this.offCount] = az;
      this.offCount++;
      k = j;
    }
    this.offX[this.offCount] = ex;
    this.offZ[this.offCount] = ez;
    this.offCount++;
    return endIndex;
  }

  /** The search off the graph's estimate from square `c` to its end, squares: never more than the truth (A*). */
  private offEstimate(c: number): number {
    const x = this.offMidX(c);
    const z = this.offMidZ(c);
    if (!Number.isNaN(this.offTargetX)) return Math.hypot(this.offTargetX - x, this.offTargetZ - z) / OFF_CELL;
    const targets = this.offTargets as Int32Array;
    let best = Infinity;
    for (let k = 0; k < this.offTargetCount; k++) {
      const i = targets[k];
      const d = (this.px[i] - x) ** 2 + (this.pz[i] - z) ** 2;
      if (d < best) best = d;
    }
    // Less a square's half diagonal: the point may be anywhere in its square.
    return Math.max(0, Math.sqrt(best) / OFF_CELL - 1);
  }

  /** The square of the search off the graph that (x, z) is in, or -1 outside it. */
  private offCell(x: number, z: number): number {
    const c = Math.floor((x - this.offOX) / OFF_CELL);
    const r = Math.floor((z - this.offOZ) / OFF_CELL);
    return c < 0 || r < 0 || c >= OFF_COLS || r >= OFF_COLS ? -1 : r * OFF_COLS + c;
  }

  private offMidX(c: number): number {
    return this.offOX + ((c % OFF_COLS) + 0.5) * OFF_CELL;
  }

  private offMidZ(c: number): number {
    return this.offOZ + (Math.floor(c / OFF_COLS) + 0.5) * OFF_CELL;
  }

  /** How much room a tank has at (x, z): OFF_ROOMY, OFF_TIGHT (only squeezing past a wall) or OFF_SHUT. */
  private offRoomOf(x: number, z: number): number {
    if (!this.blocked(x, z)) return OFF_ROOMY;
    return (this.squeeze as (x: number, z: number) => boolean)(x, z) ? OFF_SHUT : OFF_TIGHT;
  }

  /** Square `c`'s room (looked at once a search). */
  private offRoom(c: number): number {
    const room = this.offRoomAt as Uint8Array;
    if (room[c] === 0) room[c] = this.offRoomOf(this.offMidX(c), this.offMidZ(c));
    return room[c];
  }

  /** Whether a tank can drive the line from (fx, fz) to (tx, tz), looked at every SQUEEZE_STEP; past a wall only if `tight`. */
  private offLine(fx: number, fz: number, tx: number, tz: number, tight: boolean): boolean {
    const steps = Math.ceil(Math.hypot(tx - fx, tz - fz) / SQUEEZE_STEP);
    for (let k = 1; k <= steps; k++) {
      const f = k / steps;
      const room = this.offRoomOf(fx + (tx - fx) * f, fz + (tz - fz) * f);
      if (room === OFF_SHUT || (room === OFF_TIGHT && !tight)) return false;
    }
    return true;
  }

  /** Whether the ground joins (x, z) to the graph within OFF_HALF, squeezing if need be (`squeeze` set): false shut in a walled yard. */
  joinsGraph(x: number, z: number): boolean {
    return this.squeeze !== null && this.offSearch(x, z, Number.NaN, Number.NaN, true) >= 0;
  }

  /** Whether nothing blocks the line from (fx, fz) to (tx, tz), looked at every LINE_STEP (SQUEEZE_STEP for the crew's driver). */
  private lineClear(fx: number, fz: number, tx: number, tz: number): boolean {
    const d = Math.hypot(tx - fx, tz - fz);
    const steps = Math.ceil(d / (this.squeeze ? SQUEEZE_STEP : LINE_STEP));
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
