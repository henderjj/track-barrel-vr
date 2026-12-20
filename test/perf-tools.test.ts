import { describe, expect, it } from 'vitest';
import { BENCH_TOP, BenchRun, benchHudLines, benchLine } from '../src/perf/bench.js';
import { CSV_HEADER, PerfRecorder } from '../src/perf/perf-recorder.js';
import { createSnapshot, shortSystemName, SystemTimings } from '../src/perf/system-timings.js';

/** Time `frames` frames of three systems costing 0.5, 0.2 and 0.1 ms. */
function timeFrames(t: SystemTimings, frames: number): void {
  for (let f = 0; f < frames; f++) {
    t.add(0, 0.5);
    t.add(1, 0.2);
    t.add(2, 0.1);
    t.endFrame();
  }
}

function threeSystems(): SystemTimings {
  const t = new SystemTimings();
  t.register('PanelUISystem');
  t.register('DriveSystem');
  t.register('TankAudioSystem');
  t.on = true;
  return t;
}

describe('system timings', () => {
  it('shortens system names for the HUD', () => {
    expect(shortSystemName('PanelUISystem')).toBe('PanelUI');
    expect(shortSystemName('System')).toBe('System');
    expect(shortSystemName('Thing')).toBe('Thing');
  });

  it('reports the busiest systems per timed frame, busiest first', () => {
    const t = threeSystems();
    timeFrames(t, 10);
    t.report(2);
    expect(t.latestTop.map((c) => c.name)).toEqual(['PanelUI', 'Drive']);
    expect(t.latestTop[0].ms).toBeCloseTo(0.5);
    expect(t.latestTop[1].ms).toBeCloseTo(0.2);
    expect(t.latestTotal).toBeCloseTo(0.8);
    expect(t.latestText).toBe('PanelUI 0.50 Drive 0.20');
  });

  it('counts frames only while on, and keeps the last report through an untimed second', () => {
    const t = threeSystems();
    timeFrames(t, 4);
    t.report(3);
    t.on = false;
    t.endFrame();
    t.endFrame();
    expect(t.frames).toBe(4);
    t.report(3);
    expect(t.latestText).toBe('PanelUI 0.50 Drive 0.20 TankAudio 0.10');
  });

  it('measures between snapshots and reuses its output entries', () => {
    const t = threeSystems();
    timeFrames(t, 5);
    const since = createSnapshot();
    t.snapshot(since);
    for (let f = 0; f < 5; f++) {
      t.add(2, 1);
      t.endFrame();
    }
    const out = [{ name: 'old', ms: 9 }];
    const first = out[0];
    const total = t.topSince(since, 1, out);
    expect(out).toHaveLength(1);
    expect(out[0]).toBe(first);
    expect(out[0]).toEqual({ name: 'TankAudio', ms: 1 });
    expect(total).toBeCloseTo(1);
  });

  it('refuses slots past the limit', () => {
    const t = new SystemTimings();
    for (let i = 0; i < 128; i++) expect(t.register(`S${i}System`)).toBe(i);
    expect(t.register('OneTooManySystem')).toBe(-1);
    t.add(-1, 5);
  });
});

describe('benchmark', () => {
  const frame = (intervalMs: number, gpuMs = 4) => ({ intervalMs, cpuMs: 3, gpuMs, drawCalls: 100, triangles: 120000 });

  it('settles, measures, then reports frames, drops, GPU and the busiest systems', () => {
    const t = threeSystems();
    const run = new BenchRun(t);
    run.begin('flag', 0, 1, 2);
    expect(run.busy).toBe(true);
    expect(run.status(0)).toBe('Benchmark flag: settling');
    let now = 0;
    let done = false;
    // A 72 Hz headset: 13.9 ms frames, every tenth a dropped one at 27.8 ms.
    for (let i = 0; i < 1000 && !done; i++) {
      now += i % 10 === 9 ? 27.8 : 13.9;
      timeFrames(t, 1);
      done = run.frame(now, frame(i % 10 === 9 ? 27.8 : 13.9), 72, false);
      if (!done && now > 1000) expect(run.status(now)).toMatch(/^Benchmark flag: measuring, \d s left$/);
    }
    expect(done).toBe(true);
    expect(run.phase).toBe('done');
    const r = run.result!;
    expect(r.name).toBe('flag');
    expect(r.seconds).toBeGreaterThanOrEqual(2);
    expect(r.hz).toBe(72);
    expect(r.frames).toBeGreaterThan(100);
    expect(r.dropped).toBeGreaterThan(10);
    expect(r.gpuAvg).toBeCloseTo(4);
    expect(r.drawCallsMax).toBe(100);
    expect(r.top.map((c) => c.name)).toEqual(['PanelUI', 'Drive', 'TankAudio'].slice(0, BENCH_TOP));
    expect(r.systemsMs).toBeCloseTo(0.8);
    expect(benchLine(r)).toContain('Benchmark flag:');
    expect(benchLine(r)).toContain('busiest PanelUI 0.50');
    expect(benchHudLines(run, now)).toHaveLength(4);
  });

  it('holds its settling clock while the scene is still getting ready', () => {
    const run = new BenchRun(threeSystems());
    run.begin('battle', 0, 1, 1);
    for (let now = 0; now <= 5000; now += 100) run.frame(now, frame(16), 60, true);
    expect(run.phase).toBe('settling');
    run.frame(5500, frame(16), 60, false);
    run.frame(6600, frame(16), 60, false);
    expect(run.phase).toBe('running');
  });

  it('says so where the GPU cannot be timed, and can be cancelled', () => {
    const run = new BenchRun(threeSystems());
    run.begin('here', 0, 0, 0.05);
    run.frame(0, frame(16, Number.NaN), 60, false);
    run.frame(16, frame(16, Number.NaN), 60, false);
    run.frame(70, frame(16, Number.NaN), 60, false);
    expect(Number.isNaN(run.result!.gpuAvg)).toBe(true);
    expect(benchLine(run.result!)).toContain('gpu - ms');
    run.begin('here', 100);
    run.cancel();
    expect(run.phase).toBe('idle');
    expect(benchHudLines(run, 200)).toEqual([]);
  });
});

describe('perf log', () => {
  it('logs the GPU time, the systems time and the busiest systems before the label', () => {
    const header = CSV_HEADER.split(',');
    expect(header[1]).toBe('hz');
    expect(header.slice(-4)).toEqual(['gpu_ms_avg', 'systems_ms', 'busiest_systems', 'label']);
    const perf = new PerfRecorder();
    perf.label = 'test';
    perf.systemsMs = 1.234;
    perf.busiest = 'PanelUI 0.50 Drive 0.20';
    for (let now = 0; now <= 1100; now += 11)
      perf.record(now, { intervalMs: 11, cpuMs: 2, drawCalls: 90, triangles: 1000, gpuMs: now % 22 === 0 ? 5 : Number.NaN }, 90, 100);
    const row = perf.rows[1].split(',');
    expect(row).toHaveLength(header.length);
    expect(row.slice(-4)).toEqual(['5.00', '1.23', 'PanelUI 0.50 Drive 0.20', 'test']);
    expect(perf.latest.gpuAvg).toBeCloseTo(5);
  });
});
