/**
 * How long each ECS system's `update()` takes (docs/perf-tools.md), for the
 * perf HUD's busiest-systems line, the perf CSV and the benchmark. No
 * rendering or IWSDK dependencies, and nothing allocates per frame: a
 * system's time goes into a fixed slot, and a report is made at most once
 * a second.
 *
 * Totals only grow while `on` (the HUD showing or a benchmark running), and
 * frames are counted only then, so an average between two snapshots is
 * always "per timed frame".
 */

/** The most systems that can be timed; IWSDK's own and the game's together are about 75. */
export const MAX_TIMED_SYSTEMS = 128;

/** A system's name as the HUD shows it: `PanelUISystem` → `PanelUI`. */
export function shortSystemName(name: string): string {
  const short = name.endsWith('System') && name.length > 'System'.length ? name.slice(0, -'System'.length) : name;
  return short || '?';
}

/** A copy of the totals, to measure from (`SystemTimings.snapshot`). */
export interface TimingSnapshot {
  readonly totals: Float64Array;
  frames: number;
}

export function createSnapshot(): TimingSnapshot {
  return { totals: new Float64Array(MAX_TIMED_SYSTEMS), frames: 0 };
}

/** One system's share of a stretch of frames. */
export interface SystemCost {
  name: string;
  /** Average ms a timed frame. */
  ms: number;
}

export class SystemTimings {
  /** Each timed system's short name, by slot. */
  readonly names: string[] = [];
  /** Whether systems are being timed now. */
  on = false;
  /** Timed frames so far. */
  frames = 0;
  /** ms per timed frame summed over every system, for the last second reported. */
  latestTotal = 0;
  /** The busiest systems over the last second reported, busiest first. */
  readonly latestTop: SystemCost[] = [];
  /** The same as text, "PanelUI 0.31 Units 0.20 …", or '' before a report. */
  latestText = '';
  private readonly totals = new Float64Array(MAX_TIMED_SYSTEMS);
  private readonly second = createSnapshot();
  private readonly order = new Int32Array(MAX_TIMED_SYSTEMS);
  private readonly perFrame = new Float64Array(MAX_TIMED_SYSTEMS);

  /** A slot for system `name`, or -1 when every slot is taken. */
  register(name: string): number {
    if (this.names.length >= MAX_TIMED_SYSTEMS) return -1;
    this.names.push(shortSystemName(name));
    return this.names.length - 1;
  }

  /** `ms` more for the system in `slot` this frame. */
  add(slot: number, ms: number): void {
    if (slot >= 0) this.totals[slot] += ms;
  }

  /** Once a frame, after every system has run. */
  endFrame(): void {
    if (this.on) this.frames++;
  }

  /** Copy the totals and frame count into `into`. */
  snapshot(into: TimingSnapshot): void {
    into.totals.set(this.totals);
    into.frames = this.frames;
  }

  /**
   * The `count` busiest systems since snapshot `since`, ms per timed frame,
   * busiest first, written into `out` (grown to `count` entries once). Returns
   * the ms per timed frame of every system together.
   */
  topSince(since: TimingSnapshot, count: number, out: SystemCost[]): number {
    const frames = this.frames - since.frames;
    const n = this.names.length;
    let total = 0;
    for (let i = 0; i < n; i++) {
      this.perFrame[i] = frames > 0 ? (this.totals[i] - since.totals[i]) / frames : 0;
      total += this.perFrame[i];
      this.order[i] = i;
    }
    // Partial selection sort: only the first `count` places matter.
    const want = Math.min(count, n);
    for (let a = 0; a < want; a++) {
      let best = a;
      for (let b = a + 1; b < n; b++) if (this.perFrame[this.order[b]] > this.perFrame[this.order[best]]) best = b;
      const swap = this.order[a];
      this.order[a] = this.order[best];
      this.order[best] = swap;
    }
    while (out.length < want) out.push({ name: '', ms: 0 });
    out.length = want;
    for (let a = 0; a < want; a++) {
      out[a].name = this.names[this.order[a]];
      out[a].ms = this.perFrame[this.order[a]];
    }
    return total;
  }

  /** Once a second: the busiest systems since the last report, into `latestTop`, `latestText` and `latestTotal`. */
  report(count: number): void {
    if (this.frames === this.second.frames) {
      // Nothing timed this second (the HUD hidden): keep the last report.
      return;
    }
    this.latestTotal = this.topSince(this.second, count, this.latestTop);
    this.latestText = costText(this.latestTop);
    this.snapshot(this.second);
  }
}

/** "PanelUI 0.31 Units 0.20": names with ms per frame. */
export function costText(costs: readonly SystemCost[]): string {
  return costs.map((c) => `${c.name} ${c.ms.toFixed(2)}`).join(' ');
}
