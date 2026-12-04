import { describe, expect, it } from 'vitest';
import { stopEngine } from '../src/sim/engine.js';
import { type Gear, NEUTRAL } from '../src/sim/gearbox.js';
import { COOLANT_IDLE, createControls, createTankDrive, type DriverControls, stepDrive, type TankDrive } from '../src/sim/tank-drive.js';
import {
  createProbe,
  DRIVER_LESSONS,
  HINT_SECONDS,
  type Lesson,
  lessonById,
  LESSONS,
  nextLesson,
  readProgress,
  trainingBoard,
  TrainingRun,
  type TrainingProbe,
  WHY_SECONDS,
  writeProgress,
} from '../src/sim/training.js';

const DT = 1 / 60;

/** The probe as the system fills it, from the tank and this page's controls. */
function fill(p: TrainingProbe, s: TankDrive, c: DriverControls): TrainingProbe {
  p.running = s.running;
  p.cranking = s.cranking;
  p.power = s.power;
  p.coolant = s.coolant;
  p.rpm = s.rpm;
  p.stalls = s.stalls;
  p.gear = s.gear;
  p.kmh = s.speed * 3.6;
  p.heading = s.heading;
  p.odometer = s.odometer;
  p.mud = s.mud;
  p.sink = s.sink;
  p.strain = s.strain;
  p.thrown = s.thrown;
  p.ignition = c.ignition;
  p.choke = c.choke;
  p.mode = c.mode;
  p.lever = c.gear;
  p.clutch = c.clutch;
  p.accel = c.accel;
  p.parkingBrake = c.parkingBrake;
  return p;
}

/**
 * Run `lesson` against the real drive (src/sim/tank-drive.ts) with a
 * scripted driver: `drive(step, t, s, c)` works the controls for the step on
 * now. The settings a step tries and its engine and heat are applied as
 * TrainingSystem does. Returns the run, finished or not within `limit` s.
 */
function play(lesson: Lesson, drive: (step: number, t: number, s: TankDrive, c: DriverControls) => void, limit = 240): { run: TrainingRun; s: TankDrive; stepsAt: number[] } {
  const s = createTankDrive();
  const c = createControls();
  const p = createProbe();
  const apply = (values: Partial<Record<string, string>>) => {
    if (values.engine) c.start = values.engine as DriverControls['start'];
    if (values.gearbox) c.mode = values.gearbox as DriverControls['mode'];
  };
  apply(lesson.setup.settings);
  c.parkingBrake = lesson.setup.parkingBrake;
  if (lesson.setup.engine === 'off') {
    stopEngine(s);
    s.rpm = 0;
  } else {
    s.coolant = COOLANT_IDLE;
  }
  const run = new TrainingRun();
  run.start(lesson);
  let now = 0;
  run.begin(fill(p, s, c), now);
  const stepsAt: number[] = [];
  let index = -1;
  while (run.phase === 'on' && now < limit) {
    if (run.index !== index) {
      index = run.index;
      stepsAt.push(now);
    }
    if (run.pendingEnter >= 0) {
      const e = lesson.steps[run.pendingEnter].enter!;
      if (e.settings) apply(e.settings);
      if (e.engine === 'off') {
        stopEngine(s);
        s.rpm = 0;
        s.coolant = 15;
      }
      if (e.heat === 'normal') s.coolant = Math.max(s.coolant, COOLANT_IDLE);
      if (e.heat === 'hot') s.coolant = 114;
      if (e.lever !== undefined) c.gear = e.lever;
      run.entered(fill(p, s, c), now);
    }
    drive(run.index, now - run.stepAt, s, c);
    stepDrive(s, c, DT, []);
    now += DT;
    run.update(fill(p, s, c), now);
  }
  if (run.phase !== 'done') console.log(lesson.id, 'stuck at', run.index, JSON.stringify({ running: s.running, rpm: Math.round(s.rpm), gear: s.gear, toGear: s.toGear, kmh: (s.speed * 3.6).toFixed(1), coolant: s.coolant.toFixed(0), stalls: s.stalls, cause: s.stallCause, grinding: s.grinding, power: s.power }), stepsAt.map((t) => t.toFixed(1)).join(' '));
  return { run, s, stepsAt };
}

describe('training path (F4.5)', () => {
  it('has the Driver course: five lessons in the driver\'s seat, each a handful of short steps', () => {
    expect(DRIVER_LESSONS.map((l) => l.id)).toEqual(['d1', 'd2', 'd3', 'd4', 'd5']);
    for (const lesson of LESSONS) {
      expect(lesson.steps.length).toBeGreaterThanOrEqual(5);
      expect(lesson.steps.length).toBeLessThanOrEqual(8);
      for (const step of lesson.steps) {
        // Small chunks (John, 2026-12-04): ten words or fewer to do, one line of why.
        expect(step.do.split(' ').length, step.do).toBeLessThanOrEqual(10);
        expect(step.why.length, step.why).toBeLessThanOrEqual(70);
        expect(step.hint.length, step.hint).toBeGreaterThan(0);
      }
    }
    expect(lessonById('d3')?.choice).toBe('gearbox');
    expect(lessonById('nope')).toBeNull();
  });

  it('D1: the starter button, then the full procedure, choke out, caught, half, in', () => {
    const { run, s } = play(lessonById('d1')!, (step, t, _s, c) => {
      c.starter = false;
      if (step === 0 || step === 4) c.starter = true;
      if (step === 1) c.battery = true;
      if (step === 2) c.ignition = true;
      if (step === 3) c.choke = 1;
      if (step === 5) c.choke = 0.5;
      if (step === 6 && t > 0.5) c.choke = 0;
    });
    expect(run.phase).toBe('done');
    expect(run.skipped).toBe(0);
    expect(s.running).toBe(true);
    expect(s.stalls).toBe(0);
  });

  it('D2: brake off, away on the tillers, left, right, stop, reverse, brake on', () => {
    const { run, s } = play(lessonById('d2')!, (step, _t, s, c) => {
      c.left = c.right = 0;
      if (step === 0) c.parkingBrake = false;
      if (step === 1) c.left = c.right = 0.5;
      if (step === 2) [c.left, c.right] = [0.2, 0.6];
      if (step === 3) [c.left, c.right] = [0.6, 0.2];
      if (step === 5) c.left = c.right = -0.5;
      if (step === 6) {
        if (Math.abs(s.speed) < 0.1) c.parkingBrake = true;
      }
    });
    expect(run.phase).toBe('done');
    expect(Math.abs(s.speed)).toBeLessThan(0.2);
  });

  it('D3: Stick shift into 2nd, away, up to 3rd, down to 2nd; then the Clutch', () => {
    let clutchOut = 0;
    const { run } = play(lessonById('d3')!, (step, t, s, c) => {
      c.accel = 0;
      c.left = c.right = 0;
      if (step === 0) c.gear = 2;
      if (step === 1) c.accel = 0.6;
      if (step === 2) {
        c.accel = 0.6;
        if (s.rpm > 1800) c.gear = 3;
      }
      if (step === 3) {
        c.left = c.right = -0.5;
        if (s.speed * 3.6 < 7) c.gear = 2;
      }
      if (step === 4) {
        c.left = c.right = -1;
        c.clutch = 1;
      }
      if (step === 5) {
        c.gear = 2 as Gear;
        c.accel = 0.5;
        if (t > 0.5) clutchOut = Math.min(1, clutchOut + DT / 2);
        c.clutch = 1 - clutchOut;
      }
      if (step === 6) {
        c.accel = 0.5;
        c.clutch = t < 1 ? 1 : 0;
        if (t > 0.5) c.gear = 3;
      }
    });
    expect(run.phase).toBe('done');
    expect(run.skipped).toBe(0);
  });

  it('D4 and D5 tick off from the periscope, hatch, seat, mud, strain and engine heat', () => {
    const tick = (id: string, probes: ((p: TrainingProbe) => void)[]) => {
      const run = new TrainingRun();
      const lesson = lessonById(id)!;
      run.start(lesson);
      const p = createProbe();
      let now = 0;
      run.begin(p, now);
      for (const change of probes) {
        if (run.pendingEnter >= 0) run.entered(p, now);
        change(p);
        now += 0.1;
        run.update(p, now);
        // Info steps wait a few seconds.
        for (let i = 0; i < 60 && run.phase === 'on' && run.index === probes.indexOf(change); i++) {
          now += 0.1;
          run.update(p, now);
        }
      }
      return run;
    };
    const d4 = tick('d4', [
      (p) => (p.periscopeOpen = true),
      (p) => (p.periscopeDeg = 30),
      (p) => (p.periscopeDeg = 1),
      (p) => (p.hatchOpen = true),
      (p) => (p.headOut = true),
      (p) => {
        p.headOut = false;
        p.hatchOpen = false;
      },
    ]);
    expect(d4.phase).toBe('done');
    const d5 = tick('d5', [
      (p) => (p.mud = 0.8),
      (p) => {
        p.mud = 0;
        p.odometer = 30;
      },
      (p) => (p.strain = 0.4),
      (p) => (p.strain = 0),
      () => undefined,
      (p) => {
        p.kmh = 0;
        p.rpm = 800;
      },
    ]);
    expect(d5.phase).toBe('done');
  });

  it('shows one step at a time on the board: the last crossed off, its why while fresh, the hint once stuck', () => {
    const run = new TrainingRun();
    const lesson = lessonById('d4')!;
    run.start(lesson);
    expect(trainingBoard(run, 0)?.tasks[0].text).toBe('Getting ready...');
    const p = createProbe();
    run.begin(p, 0);
    let board = trainingBoard(run, 0)!;
    expect(board.objective).toBe(`Training: Seeing out (1 of ${lesson.steps.length})`);
    expect(board.tasks).toEqual([{ text: lesson.steps[0].do, done: false }]);
    p.periscopeOpen = true;
    run.update(p, 1);
    board = trainingBoard(run, 1)!;
    expect(board.tasks.map((t) => t.done)).toEqual([true, false, false]);
    expect(board.tasks[1].text).toBe(lesson.steps[1].do);
    expect(board.tasks[2].text).toBe(`Why: ${lesson.steps[0].why}`);
    // The why goes after a while; stuck, the hint comes.
    expect(trainingBoard(run, 1 + WHY_SECONDS + 0.1)!.tasks).toHaveLength(2);
    expect(trainingBoard(run, 1 + HINT_SECONDS + 0.1)!.tasks[2].text).toBe(lesson.steps[1].hint);
    // Skipped to the end: done, with the count and the choice.
    for (let i = 1; i < lesson.steps.length; i++) run.skip(p, 30 + i);
    expect(run.phase).toBe('done');
    board = trainingBoard(run, 40, 'Open hatches')!;
    expect(board.tasks[0].text).toMatch(/^Done in 0:\d\d, 5 skipped$/);
    expect(board.tasks[1].text).toBe('Choose your open hatches: Menu, Training');
    run.stop();
    expect(trainingBoard(run, 41)).toBeNull();
  });

  it('waits for a step\'s setup to be applied before ticking it off', () => {
    const run = new TrainingRun();
    run.start(lessonById('d1')!);
    const p = createProbe();
    run.begin(p, 0);
    p.running = true;
    run.update(p, 1);
    // Step 2 stops the engine as it begins: running still, it isn't done until that's applied.
    expect(run.index).toBe(1);
    expect(run.pendingEnter).toBe(1);
    p.power = true;
    expect(run.update(p, 2)).toBe(false);
    run.entered(p, 2);
    expect(run.update(p, 2.1)).toBe(true);
  });

  it('keeps the lessons done, in course order, and suggests the next', () => {
    expect([...readProgress('d3,zz,d1')]).toEqual(['d3', 'd1']);
    expect(writeProgress(new Set(['d3', 'd1']))).toBe('d1,d3');
    expect(readProgress(null).size).toBe(0);
    expect(nextLesson(new Set(['d1']))?.id).toBe('d2');
    expect(nextLesson(new Set(LESSONS.map((l) => l.id)))).toBeNull();
  });

  it('reads the lever and turn signs the way the drive does', () => {
    // Left is a positive heading: the left tiller back turns the tank left.
    const s = createTankDrive();
    const c = { ...createControls(), mode: 'auto' as const, left: 0.2, right: 0.6 };
    s.coolant = COOLANT_IDLE;
    for (let t = 0; t < 4; t += DT) stepDrive(s, c, DT, []);
    expect(s.heading).toBeGreaterThan(0);
    expect(NEUTRAL).toBe(0);
  });
});
