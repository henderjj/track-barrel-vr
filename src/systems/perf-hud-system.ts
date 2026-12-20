import {
  CanvasTexture,
  createSystem,
  InputComponent,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  SRGBColorSpace,
  VisibilityState,
} from '@iwsdk/core';
import { BenchRun, benchHudLines, benchLine } from '../perf/bench.js';
import { GpuTimer } from '../perf/gpu-timer.js';
import { PerfRecorder } from '../perf/perf-recorder.js';
import { SystemTimings } from '../perf/system-timings.js';
import { changeSetting, LIVE_ITEMS, onSettingChange } from '../live-settings.js';
import { settings } from '../settings.js';
import { estimateRefreshHz } from '../perf/refresh-rate.js';
import { platformInfo, summarize } from '../perf/platform-report.js';
import { body } from './body-height-system.js';
import { budgetHz, frameRateInfo } from './frame-rate-system.js';
import { hapticsSummary } from './haptics.js';
import { poseName } from '../sim/hand-pose.js';
import { fingerInputs, grip, handCurls, handGrips, Touch } from './grip-system.js';
import { periscopeSummary } from './periscope-system.js';
import { saveStatsCsv } from './play-stats-system.js';
import { sightSummary } from './sight-system.js';

/** Shared recorder: the network layer writes `rttMs`, tests read `csv()`. */
export const perf = new PerfRecorder();

/** Each system's update() time (docs/perf-tools.md): timed while the HUD shows or a benchmark runs. */
export const systemTimings = new SystemTimings();

/** The benchmark (docs/perf-tools.md): Dev menu → Practice → Benchmark, or `__perf.bench(name)`. */
export const bench = new BenchRun(systemTimings);

/** A scene the benchmark can set up: `setup` starts it, `waiting` is true while it is still getting ready (a map switch). */
export interface BenchScene {
  setup: () => void;
  waiting: () => boolean;
}

/** The benchmark's scenes by name, filled by the game menu, which owns the modes' start buttons. */
export const benchScenes = new Map<string, BenchScene>();

/** Where a finished benchmark's line is kept, newest last, so it survives leaving VR. */
const BENCH_KEY = 'track-barrel.bench';
/** Results kept. */
const BENCH_KEPT = 20;
/** How long the HUD stays up after a benchmark ends, to read its result, ms. */
const BENCH_SHOW_MS = 20000;
/** Busiest systems on the HUD and in the CSV. */
const TOP_SYSTEMS = 4;

let benchScene: BenchScene | null = null;
let benchLabel = '';

/**
 * Start benchmark `name` (a scene in `benchScenes`, or 'here' for the scene
 * as it is): sets the scene up, settles `settleS`, measures `runS`. Returns
 * false for an unknown name.
 */
export function startBench(name: string, settleS?: number, runS?: number): boolean {
  const scene = name === 'here' ? null : benchScenes.get(name);
  if (name !== 'here' && !scene) return false;
  benchScene = scene ?? null;
  scene?.setup();
  if (!bench.busy) benchLabel = perf.label;
  perf.label = `bench ${name}`;
  bench.begin(name, performance.now(), settleS, runS);
  return true;
}

/** The benchmark's state for the menu: '' when none has run. */
export function benchStatus(): string {
  return bench.status(performance.now());
}

/** The results kept from earlier runs, oldest first. */
export function benchHistory(): string[] {
  try {
    const saved = JSON.parse(localStorage.getItem(BENCH_KEY) ?? '[]') as unknown;
    return Array.isArray(saved) ? saved.filter((l): l is string => typeof l === 'string') : [];
  } catch {
    return [];
  }
}

function keepBenchLine(line: string): void {
  try {
    localStorage.setItem(BENCH_KEY, JSON.stringify([...benchHistory(), line].slice(-BENCH_KEPT)));
  } catch {
    // Storage full or blocked: the line is still in the console and on the HUD.
  }
}

/**
 * Time every registered system's update() into `systemTimings` (call once,
 * after the last registration). Each update is wrapped; while timing is off
 * the wrapper costs one test.
 */
export function timeSystems(world: { getSystems(): { update(delta: number, time: number): void }[] }): void {
  for (const system of world.getSystems()) {
    const slot = systemTimings.register(system.constructor.name);
    if (slot < 0) continue;
    const update = system.update.bind(system);
    system.update = (delta: number, time: number): void => {
      if (!systemTimings.on) {
        update(delta, time);
        return;
      }
      const start = performance.now();
      update(delta, time);
      systemTimings.add(slot, performance.now() - start);
    };
  }
}

const CANVAS_W = 512;
const CANVAS_H = 550;
const HUD_REFRESH_MS = 250;
const BENCH_HUD_REFRESH_MS = 1000;
/** Recent frames used to measure the refresh rate when the runtime doesn't report it. */
const MEASURE_FRAMES = 90;

interface PerfWindow {
  __perf?: {
    recorder: PerfRecorder;
    csv: () => string;
    download: () => void;
    setLabel: (label: string) => void;
    /** Start a benchmark (see startBench); settle and run seconds shortened for tests. */
    bench: (name: string, settleS?: number, runS?: number) => boolean;
    benchState: () => { phase: string; status: string; result: unknown; history: string[] };
    /** The busiest systems as last reported, and every timed system's total, ms a frame. */
    systems: () => { on: boolean; total: number; top: { name: string; ms: number }[]; count: number };
    /** The main view's latest GPU time, ms (NaN where it can't be timed). */
    gpuMs: () => number;
  };
}

/**
 * In-headset performance HUD on the left wrist (toggle with the X button, or
 * H on a keyboard), plus a per-second CSV log. Shows frame time against the
 * refresh budget, main-thread time, draw calls, triangles, heap and network
 * round trip.
 *
 * Register this system with a very low priority so it runs first in the
 * frame; it wraps renderer.render to time the rest of the frame.
 */
export class PerfHudSystem extends createSystem({}) {
  private canvas!: HTMLCanvasElement;
  private ctx!: CanvasRenderingContext2D;
  private texture!: CanvasTexture;
  private panel!: Mesh;
  private overlay: HTMLDivElement | null = null;
  private overlayText: HTMLSpanElement | null = null;
  private frameStart = 0;
  private lastFrameStart = 0;
  private renderEnd = 0;
  private lastHudDraw = 0;
  private lastLog = 0;
  private visible = settings.hud;
  private sample = { intervalMs: 0, cpuMs: 0, drawCalls: 0, triangles: 0, gpuMs: Number.NaN };
  /** The main view's GPU time, where the browser offers timer queries. */
  private gpu: GpuTimer | null = null;
  /** Whether this frame's main view is being timed (the HUD showing or a benchmark running). */
  private gpuOn = false;
  private lastSystemsReport = 0;
  private benchEndedAt = -Infinity;
  private measureScratch = new Float32Array(MEASURE_FRAMES);
  private immersiveFrames = 0;

  init(): void {
    this.canvas = document.createElement('canvas');
    this.canvas.width = CANVAS_W;
    this.canvas.height = CANVAS_H;
    this.ctx = this.canvas.getContext('2d')!;
    this.texture = new CanvasTexture(this.canvas);
    this.texture.colorSpace = SRGBColorSpace;
    this.panel = new Mesh(
      new PlaneGeometry(0.16, (0.16 * CANVAS_H) / CANVAS_W),
      new MeshBasicMaterial({ map: this.texture, toneMapped: false }),
    );
    this.panel.name = 'PerfHud';
    // Above the left fist, clear of the glove's cuff (which leaves the
    // fist up and back along the grip's +Y and +Z), tilted towards the eyes.
    this.panel.position.set(-0.04, 0.16, 0.06);
    this.panel.rotation.set(-1.2, 0, 0);
    this.world.createTransformEntity(this.panel, {
      parent: this.world.playerSpaceEntities.gripSpaces.left,
      persistent: true,
    });

    const renderer = this.renderer;
    const gl = renderer.getContext();
    if (typeof WebGL2RenderingContext !== 'undefined' && gl instanceof WebGL2RenderingContext) {
      this.gpu = new GpuTimer(gl);
      this.cleanupFuncs.push(() => this.gpu?.dispose());
    }
    const render = renderer.render.bind(renderer);
    renderer.render = (scene, camera) => {
      // The gunsight and periscopes render their views with XR turned off (scope-lens.ts, renderScope), timed on their own.
      const main = renderer.xr.enabled;
      if (main && this.gpuOn) this.gpu?.begin();
      render(scene, camera);
      if (main && this.gpuOn) this.gpu?.end();
      this.renderEnd = performance.now();
    };

    this.overlay = document.createElement('div');
    this.overlay.style.cssText =
      'position:fixed;right:8px;bottom:8px;z-index:10;font:12px/1.3 monospace;background:rgba(10,14,20,.8);color:#e8eef5;padding:6px 8px;border-radius:6px;white-space:pre;pointer-events:auto';
    this.overlayText = document.createElement('span');
    const link = document.createElement('a');
    link.textContent = 'CSV';
    link.href = '#';
    link.style.color = '#93c5fd';
    link.onclick = (event) => {
      event.preventDefault();
      downloadCsv(perf.csv());
    };
    // The play-test stats (F1.14), one row per range run.
    const stats = document.createElement('a');
    stats.textContent = 'Stats';
    stats.href = '#';
    stats.style.cssText = 'color:#93c5fd;margin-left:8px';
    stats.onclick = (event) => {
      event.preventDefault();
      saveStatsCsv();
    };
    this.overlay.append(this.overlayText, link, stats);
    document.body.appendChild(this.overlay);
    this.cleanupFuncs.push(() => this.overlay?.remove());

    const onKey = (event: KeyboardEvent) => {
      if ((event.key === 'h' || event.key === 'H') && !event.repeat) {
        toggleHud();
      }
    };
    window.addEventListener('keydown', onKey);
    this.cleanupFuncs.push(
      () => window.removeEventListener('keydown', onKey),
      onSettingChange((key) => {
        if (key === 'hud') {
          this.visible = settings.hud;
        }
      }),
    );

    perf.label = settings.label.replace(/[,\n]/g, ' ');
    (window as PerfWindow).__perf = {
      recorder: perf,
      csv: () => perf.csv(),
      download: () => downloadCsv(perf.csv()),
      setLabel: (label: string) => {
        perf.label = label.replace(/[,\n]/g, ' ');
      },
      bench: (name, settleS, runS) => startBench(name, settleS, runS),
      benchState: () => ({ phase: bench.phase, status: benchStatus(), result: bench.result, history: benchHistory() }),
      systems: () => ({
        on: systemTimings.on,
        total: systemTimings.latestTotal,
        top: systemTimings.latestTop.map((c) => ({ ...c })),
        count: systemTimings.names.length,
      }),
      gpuMs: () => this.gpu?.ms ?? Number.NaN,
    };
  }

  update(): void {
    const now = performance.now();
    // The frame before this one is over: every system has run and the view is drawn.
    systemTimings.endFrame();
    this.gpu?.poll();
    if (this.lastFrameStart > 0) {
      const info = this.renderer.info.render;
      this.sample.intervalMs = now - this.lastFrameStart;
      this.sample.cpuMs = Math.max(0, this.renderEnd - this.frameStart);
      this.sample.drawCalls = info.calls;
      this.sample.triangles = info.triangles;
      this.sample.gpuMs = this.gpuOn && this.gpu ? this.gpu.ms : Number.NaN;
      const hz = budgetHz(!!this.world.session);
      if (now - this.lastSystemsReport >= 1000) {
        this.lastSystemsReport = now;
        systemTimings.report(TOP_SYSTEMS);
      }
      perf.systemsMs = systemTimings.on ? systemTimings.latestTotal : Number.NaN;
      perf.busiest = systemTimings.on ? systemTimings.latestText : '';
      if (bench.busy && bench.frame(now, this.sample, hz, benchScene?.waiting() ?? false)) this.benchDone(now);
      const summary = perf.record(now, this.sample, hz, heapMb());
      if (summary && this.world.session && frameRateInfo.actual === null) {
        this.measureRefresh();
      }
      if (summary && now - this.lastLog > 10000) {
        this.lastLog = now;
        console.info(
          `[Perf] ${summary.fps.toFixed(1)} fps @${hz}Hz frame avg ${summary.frameAvg.toFixed(2)} p95 ${summary.frameP95.toFixed(2)} ms, cpu ${summary.cpuAvg.toFixed(2)} ms, ${summary.drawCalls} calls, ${summary.triangles} tris, dropped ${summary.dropped}`,
        );
      }
    }
    this.lastFrameStart = now;
    this.frameStart = now;

    if (this.world.session) {
      this.immersiveFrames++;
      frameRateInfo.actual = this.world.session.frameRate ?? frameRateInfo.actual;
      if (this.input.xr.gamepads.left?.getButtonDown(InputComponent.X_Button)) {
        toggleHud();
      }
    } else {
      this.immersiveFrames = 0;
    }

    // A benchmark shows the HUD while it runs and for a while after, to read its result.
    const shown = this.visible || bench.busy || now - this.benchEndedAt < BENCH_SHOW_MS;
    systemTimings.on = shown;
    this.gpuOn = shown;
    const immersive = this.world.visibilityState.peek() !== VisibilityState.NonImmersive;
    this.panel.visible = shown && immersive;
    if (this.overlay) {
      this.overlay.style.display = shown && !immersive ? 'block' : 'none';
    }
    // A benchmark draws it once a second, so its own canvas uploads don't weigh on what it measures.
    if (shown && now - this.lastHudDraw > (bench.busy ? BENCH_HUD_REFRESH_MS : HUD_REFRESH_MS)) {
      this.lastHudDraw = now;
      if (immersive) {
        this.drawCanvas();
      } else {
        this.drawOverlay();
      }
    }
  }

  /** A benchmark has finished: its line goes to the console and storage, the perf log's label back. */
  private benchDone(now: number): void {
    this.benchEndedAt = now;
    perf.label = benchLabel;
    benchScene = null;
    if (!bench.result) return;
    const line = benchLine(bench.result);
    console.info(`[Perf] ${line}`);
    keepBenchLine(`${new Date().toISOString()} ${line}`);
  }

  /** Once a second while immersive: the refresh rate from the last frames in the session. */
  private measureRefresh(): void {
    const count = Math.min(MEASURE_FRAMES, this.immersiveFrames, perf.intervals.count);
    for (let i = 0; i < count; i++) {
      this.measureScratch[i] = perf.intervals.at(i);
    }
    frameRateInfo.measured = estimateRefreshHz(this.measureScratch, count) ?? frameRateInfo.measured;
  }

  private drawCanvas(): void {
    const ctx = this.ctx;
    const s = perf.latest;
    const hz = budgetHz(true);
    const budget = 1000 / hz;
    ctx.fillStyle = '#0d1219';
    ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);

    // Frame-time graph: one bar per frame, newest on the right.
    const graphTop = 8;
    const graphH = 120;
    const maxMs = budget * 2.5;
    const n = perf.intervals.count;
    const barW = CANVAS_W / perf.intervals.capacity;
    for (let i = 0; i < n; i++) {
      const v = perf.intervals.at(i);
      const h = Math.min(graphH, (v / maxMs) * graphH);
      ctx.fillStyle = v > budget * 1.5 ? '#ef4444' : v > budget * 1.1 ? '#f59e0b' : '#22c55e';
      ctx.fillRect(CANVAS_W - (i + 1) * barW, graphTop + graphH - h, Math.max(1, barW), h);
      const c = perf.cpu.at(i);
      const ch = Math.min(graphH, (c / maxMs) * graphH);
      ctx.fillStyle = '#60a5fa';
      ctx.fillRect(CANVAS_W - (i + 1) * barW, graphTop + graphH - ch, Math.max(1, barW), 2);
    }
    const budgetY = graphTop + graphH - (budget / maxMs) * graphH;
    ctx.fillStyle = '#e5e7eb';
    ctx.fillRect(0, budgetY, CANVAS_W, 1);

    ctx.font = 'bold 26px monospace';
    ctx.fillStyle = s.fps >= hz * 0.97 ? '#4ade80' : '#f87171';
    const measured = frameRateInfo.actual === null && frameRateInfo.measured !== null ? '~' : '';
    ctx.fillText(`${s.fps.toFixed(1)} fps / ${measured}${hz} Hz`, 10, graphTop + graphH + 32);
    ctx.font = '20px monospace';
    ctx.fillStyle = '#e8eef5';
    ctx.fillText(`frame ${s.frameAvg.toFixed(1)} p95 ${s.frameP95.toFixed(1)} max ${s.frameMax.toFixed(1)} ms`, 10, graphTop + graphH + 60);
    // How the controllers buzz: Chrome on a PC may offer no way at all (haptics.ts).
    const pads = this.input.xr.gamepads;
    ctx.fillText(
      `cpu ${s.cpuAvg.toFixed(2)} p95 ${s.cpuP95.toFixed(2)} ms  drop ${s.dropped}  ${hapticsSummary(pads.left?.gamepad, pads.right?.gamepad)}`,
      10,
      graphTop + graphH + 86,
    );
    ctx.fillText(
      `calls ${s.drawCalls}  tris ${(s.triangles / 1000).toFixed(0)}k  heap ${Number.isNaN(s.heapMb) ? '-' : s.heapMb.toFixed(0)}MB`,
      10,
      graphTop + graphH + 112,
    );
    ctx.fillText(
      `rtt ${Number.isNaN(s.rttMs) ? '-' : s.rttMs.toFixed(0) + ' ms'}  eyes ${eyeText(body.eye)}/${eyeText(body.crewEye)} m  ${perf.label}`,
      10,
      graphTop + graphH + 138,
    );
    ctx.font = '17px monospace';
    ctx.fillStyle = '#cbd5e1';
    ctx.fillText(`me   ${platformInfo.mine ? summarize(platformInfo.mine) : '-'}`, 10, graphTop + graphH + 164);
    ctx.fillText(`crew ${platformInfo.crew ? summarize(platformInfo.crew) : '-'}`, 10, graphTop + graphH + 188);
    if (grip.left.hand || grip.right.hand) {
      // Hand tracking (spike S9): how curled each hand is (1 open, under 0.6 a fist) and the pinch gap.
      const l = handGrips.left,
        r = handGrips.right;
      ctx.fillText(
        `hands L ${l.curl.toFixed(2)} ${(l.pinchDistance * 100).toFixed(0)}cm${grip.left.pressed ? '*' : ''}  R ${r.curl.toFixed(2)} ${(r.pinchDistance * 100).toFixed(0)}cm${grip.right.pressed ? '*' : ''}`,
        10,
        graphTop + graphH + 212,
      );
    } else {
      // Posed hands: what each controller's sensors report, to check the
      // touch sensors on a headset ("*" touched; stick, with its forward/back
      // as the gears read it, -1 forwards; lower and upper face button, thumb
      // rest), and the pose they give.
      this.drawFingers('L', 'left', graphTop + graphH + 212);
      this.drawFingers('R', 'right', graphTop + graphH + 236);
    }
    // Spike S1: the gunsight's own cost while it renders (or the periscope's, F1.6).
    this.ctx.font = '17px monospace';
    this.ctx.fillStyle = '#cbd5e1';
    this.ctx.fillText(scopeSummary(performance.now()), 10, graphTop + graphH + 262);
    // The main view's GPU time and the systems' CPU time (docs/perf-tools.md), then the busiest systems.
    this.ctx.fillStyle = '#e8eef5';
    this.ctx.fillText(`gpu ${msText(s.gpuAvg)} ms  systems ${msText(s.systemsMs)} ms`, 10, graphTop + graphH + 288);
    this.ctx.font = '15px monospace';
    this.ctx.fillText(s.busiest || '-', 10, graphTop + graphH + 312);
    const benchText = benchHudLines(bench, performance.now());
    this.ctx.font = '16px monospace';
    this.ctx.fillStyle = '#fde68a';
    for (let i = 0; i < benchText.length; i++) this.ctx.fillText(benchText[i], 10, graphTop + graphH + 338 + i * 22);
    this.texture.needsUpdate = true;
  }

  private drawFingers(label: string, side: 'left' | 'right', y: number): void {
    const f = fingerInputs[side];
    this.ctx.font = '16px monospace';
    const t = (bit: number) => ((f.touches & bit) !== 0 ? '*' : '-');
    this.ctx.fillText(
      `${label} tr ${f.trigger.toFixed(2)}${t(Touch.Trigger)} gr ${f.squeeze.toFixed(2)} ` +
        `st${t(Touch.Thumbstick)}${f.stickY < 0 ? '' : '+'}${f.stickY.toFixed(2)} lo${t(Touch.LowerButton)} up${t(Touch.UpperButton)} rest${t(Touch.Thumbrest)} ${poseName(handCurls[side])}`,
      10,
      y,
    );
  }

  private drawOverlay(): void {
    if (!this.overlayText) {
      return;
    }
    const s = perf.latest;
    this.overlayText.textContent =
      `${s.fps.toFixed(1)} fps  frame ${s.frameAvg.toFixed(1)}/${s.frameP95.toFixed(1)} ms\n` +
      `cpu ${s.cpuAvg.toFixed(2)} ms  calls ${s.drawCalls}  tris ${(s.triangles / 1000).toFixed(0)}k\n` +
      `rtt ${Number.isNaN(s.rttMs) ? '-' : s.rttMs.toFixed(0) + ' ms'}  gpu ${msText(s.gpuAvg)} ms  systems ${msText(s.systemsMs)} ms\n` +
      `${s.busiest || '-'}\n` +
      benchHudLines(bench, performance.now())
        .map((l) => `${l}\n`)
        .join('') +
      `${scopeSummary(performance.now())}  [H] hide  `;
  }
}

/** Milliseconds for the HUD: "1.23", or "-" when not measured. */
function msText(ms: number): string {
  return Number.isNaN(ms) ? '-' : ms.toFixed(2);
}

/** An eye height for the HUD: "1.62", or "-" before it's known. */
function eyeText(eye: number): string {
  return Number.isNaN(eye) ? '-' : eye.toFixed(2);
}

function heapMb(): number {
  const memory = (performance as Performance & { memory?: { usedJSHeapSize: number } }).memory;
  return memory ? memory.usedJSHeapSize / 1048576 : Number.NaN;
}

function downloadCsv(text: string): void {
  const blob = new Blob([text], { type: 'text/csv' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `track-barrel-perf-${new Date().toISOString().replace(/[:.]/g, '-')}.csv`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Show or hide the HUD through its setting, so the game menu agrees and the choice is kept. */
function toggleHud(): void {
  const item = LIVE_ITEMS.find((i) => i.key === 'hud');
  if (item) {
    changeSetting(item, settings.hud ? '0' : '1');
  }
}

/** The periscope's cost while it renders, otherwise the gunsight's line. */
function scopeSummary(now: number): string {
  return periscopeSummary(now) ?? sightSummary(now);
}
