import { percentile } from './perf-recorder.js';
import { costText, createSnapshot, type SystemCost, type SystemTimings, type TimingSnapshot } from './system-timings.js';

/**
 * The benchmark (docs/perf-tools.md): a fixed scene set up, a few seconds to
 * settle, then a set stretch of frames measured, so two runs (two builds,
 * two headsets, a change and its undo) can be compared. No rendering or
 * IWSDK dependencies; nothing allocates per frame.
 */

/** Seconds to settle after the scene is set up (a map switch's fade counts as not yet set up). */
export const BENCH_SETTLE_S = 5;
/** Seconds measured. */
export const BENCH_RUN_S = 30;
/** Busiest systems the result names. */
export const BENCH_TOP = 5;
/** Frames the run can hold: 30 s at 120 Hz, with room over. */
const MAX_FRAMES = 8192;

export type BenchPhase = 'idle' | 'settling' | 'running' | 'done';

/** One frame as the perf HUD measured it. */
export interface BenchFrame {
  intervalMs: number;
  cpuMs: number;
  /** The main view's GPU time, ms, or NaN where the browser can't time it. */
  gpuMs: number;
  drawCalls: number;
  triangles: number;
}

export interface BenchResult {
  name: string;
  seconds: number;
  frames: number;
  hz: number;
  fps: number;
  frameAvg: number;
  frameP95: number;
  frameMax: number;
  dropped: number;
  cpuAvg: number;
  cpuP95: number;
  /** NaN where the browser can't time the GPU. */
  gpuAvg: number;
  gpuP95: number;
  drawCallsMax: number;
  trianglesMax: number;
  /** Every timed system together, ms a frame. */
  systemsMs: number;
  top: SystemCost[];
}

export class BenchRun {
  phase: BenchPhase = 'idle';
  name = '';
  result: BenchResult | null = null;
  private settleS = BENCH_SETTLE_S;
  private runS = BENCH_RUN_S;
  private phaseStart = 0;
  private hz = 0;
  private count = 0;
  private gpuCount = 0;
  private readonly intervals = new Float32Array(MAX_FRAMES);
  private readonly cpu = new Float32Array(MAX_FRAMES);
  private readonly gpu = new Float32Array(MAX_FRAMES);
  private drawCallsMax = 0;
  private trianglesMax = 0;
  private readonly start: TimingSnapshot = createSnapshot();

  constructor(private readonly timings: SystemTimings) {}

  /** Whether a run is settling or measuring. */
  get busy(): boolean {
    return this.phase === 'settling' || this.phase === 'running';
  }

  /** Begin run `name` at `nowMs`: settle for `settleS`, then measure for `runS`. */
  begin(name: string, nowMs: number, settleS = BENCH_SETTLE_S, runS = BENCH_RUN_S): void {
    this.name = name;
    this.settleS = settleS;
    this.runS = runS;
    this.phase = 'settling';
    this.phaseStart = nowMs;
    this.result = null;
  }

  /** Stop without a result. */
  cancel(): void {
    if (this.busy) this.phase = 'idle';
  }

  /**
   * One frame at `nowMs`. `waiting` holds the settling clock at zero (the
   * scene not set up yet: a map switch under way); `hz` is the refresh rate
   * in use, for dropped frames. Returns true on the frame the run finishes.
   */
  frame(nowMs: number, f: BenchFrame, hz: number, waiting: boolean): boolean {
    if (this.phase === 'settling') {
      if (waiting) {
        this.phaseStart = nowMs;
      } else if (nowMs - this.phaseStart >= this.settleS * 1000) {
        this.phase = 'running';
        this.phaseStart = nowMs;
        this.count = 0;
        this.gpuCount = 0;
        this.drawCallsMax = 0;
        this.trianglesMax = 0;
        this.hz = hz;
        this.timings.snapshot(this.start);
      }
      return false;
    }
    if (this.phase !== 'running') return false;
    if (this.count < MAX_FRAMES) {
      this.intervals[this.count] = f.intervalMs;
      this.cpu[this.count] = f.cpuMs;
      this.count++;
      if (!Number.isNaN(f.gpuMs)) this.gpu[this.gpuCount++] = f.gpuMs;
    }
    this.drawCallsMax = Math.max(this.drawCallsMax, f.drawCalls);
    this.trianglesMax = Math.max(this.trianglesMax, f.triangles);
    const elapsed = nowMs - this.phaseStart;
    if (elapsed < this.runS * 1000) return false;
    this.result = this.finish(elapsed);
    this.phase = 'done';
    return true;
  }

  private finish(elapsedMs: number): BenchResult {
    const n = this.count;
    const budget = this.hz > 0 ? 1000 / this.hz : 1000 / 90;
    let sum = 0;
    let max = 0;
    let dropped = 0;
    let cpuSum = 0;
    for (let i = 0; i < n; i++) {
      const v = this.intervals[i];
      sum += v;
      max = Math.max(max, v);
      if (v > budget * 1.5) dropped += Math.round(v / budget) - 1;
      cpuSum += this.cpu[i];
    }
    let gpuSum = 0;
    for (let i = 0; i < this.gpuCount; i++) gpuSum += this.gpu[i];
    const top: SystemCost[] = [];
    const systemsMs = this.timings.topSince(this.start, BENCH_TOP, top);
    return {
      name: this.name,
      seconds: elapsedMs / 1000,
      frames: n,
      hz: this.hz,
      fps: (n * 1000) / Math.max(1, elapsedMs),
      frameAvg: n ? sum / n : 0,
      frameP95: percentile(this.intervals, n, 95),
      frameMax: max,
      dropped,
      cpuAvg: n ? cpuSum / n : 0,
      cpuP95: percentile(this.cpu, n, 95),
      gpuAvg: this.gpuCount ? gpuSum / this.gpuCount : Number.NaN,
      gpuP95: this.gpuCount ? percentile(this.gpu, this.gpuCount, 95) : Number.NaN,
      drawCallsMax: this.drawCallsMax,
      trianglesMax: this.trianglesMax,
      systemsMs,
      top,
    };
  }

  /** Where the run has got to, for the HUD and the menu: '' when idle. */
  status(nowMs: number): string {
    if (this.phase === 'settling') return `Benchmark ${this.name}: settling`;
    if (this.phase === 'running') {
      const left = Math.max(0, this.runS - (nowMs - this.phaseStart) / 1000);
      return `Benchmark ${this.name}: measuring, ${Math.ceil(left)} s left`;
    }
    if (this.phase === 'done' && this.result) return benchLine(this.result);
    return '';
  }
}

function ms(v: number): string {
  return Number.isNaN(v) ? '-' : v.toFixed(2);
}

/** A result in one line: what to read out after a headset run. */
export function benchLine(r: BenchResult): string {
  return (
    `Benchmark ${r.name}: ${r.fps.toFixed(1)} fps at ${r.hz} Hz, frame ${ms(r.frameAvg)} p95 ${ms(r.frameP95)} ms, ` +
    `dropped ${r.dropped}, cpu ${ms(r.cpuAvg)} (systems ${ms(r.systemsMs)}), gpu ${ms(r.gpuAvg)} ms, ` +
    `${r.drawCallsMax} calls, ${Math.round(r.trianglesMax / 1000)}k tris; busiest ${costText(r.top)}`
  );
}

/** The run for the wrist HUD, in short lines: none when idle. */
export function benchHudLines(run: BenchRun, nowMs: number): string[] {
  if (run.phase === 'idle') return [];
  const r = run.result;
  if (run.phase !== 'done' || !r) return [run.status(nowMs)];
  return [
    `bench ${r.name}: ${r.fps.toFixed(1)} fps @${r.hz}Hz drop ${r.dropped}`,
    `frame ${ms(r.frameAvg)} p95 ${ms(r.frameP95)} cpu ${ms(r.cpuAvg)} gpu ${ms(r.gpuAvg)}`,
    `${r.drawCallsMax} calls ${Math.round(r.trianglesMax / 1000)}k tris sys ${ms(r.systemsMs)}`,
    `${costText(r.top.slice(0, 3))}`,
  ];
}
