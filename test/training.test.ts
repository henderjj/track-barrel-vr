import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { stopEngine } from '../src/sim/engine.js';
import { type Gear, IDLE_RPM, NEUTRAL } from '../src/sim/gearbox.js';
import { type AimPoint, createSightError, sightError } from '../src/sim/gunsight.js';
import { THROW_WARN } from '../src/sim/going.js';
import { SETTINGS_ROWS } from '../src/sim/hq-menu.js';
import { TRAINING } from '../src/sim/maps/training.js';
import { TARGET_BOARDS, targetFace } from '../src/sim/range.js';
import { boardAcross, boardUp, GUN_250, GUNNER_LESSONS, ON_BOARD, TANK_100, TANK_500 } from '../src/sim/training-gunner.js';
import {
  createGunnerInput,
  createTurretState,
  CRANK_TRAVERSE_PER_TURN,
  type GunnerInput,
  stepTurret,
  type TurretState,
} from '../src/sim/turret.js';
import {
  COOLANT_IDLE,
  createControls,
  createTankDrive,
  type DriverControls,
  settle,
  stepDrive,
  type TankDrive,
} from '../src/sim/tank-drive.js';
import {
  createProbe,
  DRIVER_LESSONS,
  HINT_SECONDS,
  type Lesson,
  lessonById,
  LESSONS,
  nextLesson,
  PROBE_BOARDS,
  QUICK_SECONDS,
  readProgress,
  REST_SECONDS,
  trainingBoard,
  TrainingRun,
  type TrainingProbe,
  TURN_STRAIN,
  TURN_STRAIN_HOLD,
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
  p.side = s.side;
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
function play(
  lesson: Lesson,
  drive: (step: number, t: number, s: TankDrive, c: DriverControls) => void,
  limit = 240,
): { run: TrainingRun; s: TankDrive; stepsAt: number[] } {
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
  if (run.phase !== 'done')
    console.log(
      lesson.id,
      'stuck at',
      run.index,
      JSON.stringify({
        running: s.running,
        rpm: Math.round(s.rpm),
        gear: s.gear,
        toGear: s.toGear,
        kmh: (s.speed * 3.6).toFixed(1),
        coolant: s.coolant.toFixed(0),
        stalls: s.stalls,
        cause: s.stallCause,
        grinding: s.grinding,
        power: s.power,
      }),
      stepsAt.map((t) => t.toFixed(1)).join(' '),
    );
  return { run, s, stepsAt };
}

/** The training ground's start, where the gunner's lessons on the range begin. */
const START = settle(createTankDrive(0, 0, 0));

const aimAt = (i: number): AimPoint => {
  const face = targetFace(i);
  return { x: face.x, above: face.y, z: face.z };
};

/** The probe's gunner side as TrainingSystem fills it, from the turret and the range's boards (the loading and shots are left to the script). */
function fillGunner(p: TrainingProbe, s: TurretState, input: GunnerInput, rpm: number): TrainingProbe {
  const error = createSightError();
  p.running = rpm > 0;
  p.rpm = rpm;
  p.turretDeg = (s.yaw * 180) / Math.PI;
  p.twist = input.traverse;
  for (let i = 0; i < PROBE_BOARDS; i++) {
    sightError(START, s.yaw, s.elevation, aimAt(i), error);
    p.across[i] = error.across;
    p.up[i] = error.up;
  }
  return p;
}

/** A scripted right hand on the traverse crank, winding the turret onto board `i` (a board to the right is across > 0: the turret turns right, negative). */
function crankOnto(i: number, p: TrainingProbe, input: GunnerInput): void {
  const yaw = -p.across[i] * 0.001 * 0.5;
  input.crank = Math.max(-6 * DT, Math.min(6 * DT, (yaw / CRANK_TRAVERSE_PER_TURN) * 2 * Math.PI));
}

/** A scripted left hand on the elevation handwheel, raising the gun while the board sits above the mark. */
function wheelOnto(i: number, p: TrainingProbe, s: TurretState, input: GunnerInput): void {
  input.elevation = s.elevation + p.up[i] * 0.001 * 0.3;
}

/**
 * Run a gunner's `lesson` against the real turret (src/sim/turret.ts) and
 * the gunsight's sums (src/sim/gunsight.ts), the tank at the training
 * ground's start: `gun(step, t, turret, probe, input)` works the grip, crank
 * and handwheel (and sets anything else the probe should show). A step that
 * stops the engine drops the revs to 0.
 */
function playGunner(
  lesson: Lesson,
  gun: (step: number, t: number, s: TurretState, p: TrainingProbe, input: GunnerInput) => void,
  limit = 240,
): { run: TrainingRun; s: TurretState; p: TrainingProbe; rpm: number } {
  const s = createTurretState();
  const input = createGunnerInput();
  const p = createProbe();
  p.seat = 'gunner';
  let rpm = lesson.setup.engine === 'warm' ? IDLE_RPM : 0;
  const run = new TrainingRun();
  run.start(lesson);
  let now = 0;
  run.begin(fillGunner(p, s, input, rpm), now);
  while (run.phase === 'on' && now < limit) {
    if (run.pendingEnter >= 0) {
      const e = lesson.steps[run.pendingEnter].enter!;
      if (e.engine === 'off') rpm = 0;
      if (e.engine === 'warm') rpm = IDLE_RPM;
      run.entered(fillGunner(p, s, input, rpm), now);
    }
    input.traverse = 0;
    input.crank = 0;
    input.elevation = s.elevation;
    gun(run.index, now - run.stepAt, s, p, input);
    stepTurret(s, input, rpm, DT);
    p.crankTurns += input.crank / (2 * Math.PI);
    now += DT;
    run.update(fillGunner(p, s, input, rpm), now);
  }
  if (run.phase !== 'done')
    console.log(
      lesson.id,
      'stuck at',
      run.index,
      JSON.stringify({ yaw: p.turretDeg.toFixed(2), across: p.across.map((a) => a.toFixed(2)), up: p.up.map((a) => a.toFixed(2)) }),
    );
  return { run, s, p, rpm };
}

describe('training path (F4.5)', () => {
  it("has the Driver course: six lessons in the driver's seat, each a handful of short steps", () => {
    // The Clutch (d6) after Gears: ids stay with their lessons, as saved progress keeps them.
    expect(DRIVER_LESSONS.map((l) => l.id)).toEqual(['d1', 'd2', 'd3', 'd6', 'd4', 'd5']);
    for (const lesson of LESSONS) {
      expect(lesson.steps.length).toBeGreaterThanOrEqual(4);
      expect(lesson.steps.length).toBeLessThanOrEqual(8);
      for (const step of lesson.steps) {
        // Small chunks (John, 2026-12-04): ten words or fewer to do, one line of why.
        expect(step.do.split(' ').length, step.do).toBeLessThanOrEqual(10);
        expect(step.why.length, step.why).toBeLessThanOrEqual(70);
        expect(step.hint.length, step.hint).toBeGreaterThan(0);
        if (step.manual) expect(step.manual.do.split(' ').length, step.manual.do).toBeLessThanOrEqual(10);
      }
    }
    expect(lessonById('d6')?.choice).toBe('gearbox');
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

  it('D2: brake off, away on the tillers, left, right, speed up and turn hard, ease off, reverse, brake on', () => {
    // However the turn at speed is made (John, 23 December 2026: it only passed flat out with a touch of turn): past
    // 20 km/h then a tiller drawn right back, part way, or all the way into reverse.
    for (const turn of [
      [0, 0.7],
      [0.35, 0.7],
      [-1, 0.7],
      [0.8, 1],
    ]) {
      let fast = false;
      const { run, s, stepsAt } = play(lessonById('d2')!, (step, t, s, c) => {
        c.left = c.right = 0;
        if (step === 0) c.parkingBrake = false;
        if (step === 1) c.left = c.right = 0.5;
        if (step === 2) [c.left, c.right] = [0.2, 0.6];
        if (step === 3) [c.left, c.right] = [0.6, 0.2];
        if (step === 4) {
          fast ||= s.speed * 3.6 > 20.5;
          [c.left, c.right] = fast ? turn : [turn[1], turn[1]];
        }
        if (step === 5) c.left = c.right = 0.4;
        if (step === 6) c.left = c.right = Math.abs(s.speed) < 0.1 || s.speed < 0 || t > 6 ? -0.5 : 0;
        if (step === 7) {
          if (Math.abs(s.speed) < 0.1) c.parkingBrake = true;
        }
      });
      expect(run.phase, String(turn)).toBe('done');
      expect(run.skipped).toBe(0);
      expect(s.thrown, String(turn)).toBe(0);
      expect(Math.abs(s.speed)).toBeLessThan(0.2);
      // The turn at speed ticks off within a few seconds of turning.
      expect(stepsAt[5] - stepsAt[4], String(turn)).toBeLessThan(15);
      expect(s.odometer).toBeLessThan(250);
    }
  });

  it("D2's turn at speed isn't ticked off by the gentle turns before it", () => {
    const run = new TrainingRun();
    run.start(lessonById('d2')!);
    const p = createProbe();
    run.begin(p, 0);
    const step = lessonById('d2')!.steps[4];
    const m = { heading: 0, odometer: 0, turned: 0, peak: 0, since: -1, shots: 0, hits: 0, crank: 0, hold: 0, holds: false };
    // A turn at 14 km/h (step 3's) pushes the tracks about 1 m/s²: under the mark, however long.
    p.side = 1.0;
    expect(step.done(p, m, 0)).toBe(false);
    expect(step.done(p, m, 5)).toBe(false);
    // Past it, it waits half a second so the groan is heard.
    p.side = TURN_STRAIN + 0.1;
    expect(step.done(p, m, 6)).toBe(false);
    expect(step.done(p, m, 6 + TURN_STRAIN_HOLD)).toBe(true);
    expect(TURN_STRAIN).toBeLessThan(THROW_WARN);
  });

  it('D3: Stick shift into 2nd, away, up to 3rd, down to 2nd, then stopped in neutral', () => {
    const { run, s } = play(lessonById('d3')!, (step, _t, s, c) => {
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
        if (Math.abs(s.speed) < 0.1) c.gear = NEUTRAL;
      }
    });
    expect(run.phase).toBe('done');
    expect(run.skipped).toBe(0);
    // Where the Clutch lesson begins: stopped, in neutral, the engine running.
    expect(s.gear).toBe(NEUTRAL);
    expect(Math.abs(s.speed)).toBeLessThan(0.15);
    expect(s.running).toBe(true);
    expect(s.stalls).toBe(0);
  });

  it('D6: the Clutch from a halt in neutral: clutch in, 2nd, away, up to 3rd, down to 2nd, stopped in neutral', () => {
    let clutchOut = 0;
    const { run, s } = play(lessonById('d6')!, (step, t, s, c) => {
      c.accel = 0;
      c.left = c.right = 0;
      c.clutch = 0;
      if (step === 0) c.clutch = 1;
      if (step === 1) {
        c.clutch = 1;
        if (t > 0.3) c.gear = 2 as Gear;
      }
      if (step === 2) {
        c.accel = 0.5;
        if (t > 0.5) clutchOut = Math.min(1, clutchOut + DT / 2);
        c.clutch = 1 - clutchOut;
      }
      if (step === 3) {
        c.accel = 0.5;
        c.clutch = t < 1 ? 1 : 0;
        if (t > 0.5) c.gear = 3;
      }
      if (step === 4) {
        // Slow on the tillers in 3rd; then clutch in and the lever back; in 2nd, clutch out and a little accelerator.
        if (c.gear === 3 && s.speed * 3.6 >= 9) c.left = c.right = -0.4;
        else if (s.gear !== 2) {
          c.clutch = 1;
          c.gear = 2 as Gear;
        } else c.accel = 0.3;
      }
      if (step === 5) {
        c.clutch = 1;
        c.left = c.right = -1;
        if (Math.abs(s.speed) < 0.1) c.gear = NEUTRAL;
      }
    });
    expect(run.phase).toBe('done');
    expect(run.skipped).toBe(0);
    expect(s.gear).toBe(NEUTRAL);
    expect(s.running).toBe(true);
    expect(s.stalls).toBe(0);
  });

  it('offers only choices the player can change again on the Settings page', () => {
    const reachable = new Set(Object.values(SETTINGS_ROWS).flat());
    for (const lesson of LESSONS) if (lesson.choice) expect(reachable.has(lesson.choice), lesson.id).toBe(true);
    // The hatches open by their latches: Seeing out starts closed up and offers nothing.
    expect(lessonById('d4')?.choice).toBeUndefined();
  });

  it('D4 and D5 tick off from the periscope, hatch, seat, mud and engine heat', () => {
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
        for (let i = 0; i < 100 && run.phase === 'on' && run.index === probes.indexOf(change); i++) {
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
      (p) => (p.coolant = 101),
      (p) => {
        p.kmh = 0;
        p.running = true;
        p.coolant = 99;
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
    run.update(p, 1 + QUICK_SECONDS);
    // Done, it rests crossed off with its why, the next step not yet shown and nothing pointed at.
    board = trainingBoard(run, 1 + QUICK_SECONDS)!;
    expect(run.resting).toBe(true);
    expect(run.step).toBeNull();
    expect(board.tasks).toEqual([
      { text: lesson.steps[0].do, done: true },
      { text: `Why: ${lesson.steps[0].why}`, done: false },
    ]);
    expect(run.update(p, 1 + QUICK_SECONDS + REST_SECONDS - 0.1)).toBe(false);
    const shown = 1 + QUICK_SECONDS + REST_SECONDS;
    expect(run.update(p, shown)).toBe(true);
    board = trainingBoard(run, shown)!;
    expect(board.objective).toBe(`Training: Seeing out (2 of ${lesson.steps.length})`);
    expect(board.tasks.map((t) => t.done)).toEqual([true, false, false]);
    expect(board.tasks[1].text).toBe(lesson.steps[1].do);
    expect(board.tasks[2].text).toBe(`Why: ${lesson.steps[0].why}`);
    // The why goes after a while; stuck, the hint comes.
    expect(trainingBoard(run, shown + WHY_SECONDS + 0.1)!.tasks).toHaveLength(2);
    expect(trainingBoard(run, shown + HINT_SECONDS + 0.1)!.tasks[2].text).toBe(lesson.steps[1].hint);
    // Skipped to the end: done, with the count and the choice.
    for (let i = 1; i < lesson.steps.length; i++) run.skip(p, 30 + i);
    expect(run.phase).toBe('done');
    board = trainingBoard(run, 40, 'Gearbox')!;
    expect(board.tasks[0].text).toMatch(/^Done in 0:\d\d, 5 skipped$/);
    expect(board.tasks[1].text).toBe('Choose your gearbox on the menu');
    expect(board.state).toBe('done');
    expect(board.note?.kind).toBe('done');
    run.stop();
    expect(trainingBoard(run, 41)).toBeNull();
  });

  it("waits for a step's setup to be applied before ticking it off", () => {
    const run = new TrainingRun();
    run.start(lessonById('d1')!);
    const p = createProbe();
    run.begin(p, 0);
    p.running = true;
    run.update(p, 0.5);
    // Step 2 stops the engine as it begins: running still, it isn't done until that's applied.
    expect(run.index).toBe(1);
    expect(run.pendingEnter).toBe(1);
    p.power = true;
    expect(run.update(p, 5)).toBe(false);
    run.entered(p, 5);
    expect(run.update(p, 5.1)).toBe(true);
  });

  it('keeps the lessons done, in course order, and suggests the next', () => {
    expect([...readProgress('d3,zz,d1')]).toEqual(['d3', 'd1']);
    expect(writeProgress(new Set(['d3', 'd1']))).toBe('d1,d3');
    expect(readProgress(null).size).toBe(0);
    expect(nextLesson(new Set(['d1']))?.id).toBe('d2');
    expect(nextLesson(new Set(LESSONS.map((l) => l.id)))).toBeNull();
  });

  it("has the Gunner course: five lessons in the gunner's seat, after the Driver's", () => {
    expect(GUNNER_LESSONS.map((l) => l.id)).toEqual(['g1', 'g2', 'g3', 'g4', 'g5']);
    expect(LESSONS.map((l) => l.id).slice(6, 11)).toEqual(['g1', 'g2', 'g3', 'g4', 'g5']);
    for (const lesson of GUNNER_LESSONS) {
      expect(lesson.course).toBe('gunner');
      expect(lesson.setup.seat).toBe('gunner');
    }
    expect(lessonById('g2')?.choice).toBe('hullmark');
    expect(lessonById('g5')?.setup).toMatchObject({ map: 'biathlon', place: 'line' });
    // The steps name the training ground's boards by these indices.
    expect(TRAINING.targets.map((t) => [t.range, t.kind])).toEqual([
      [100, 'tank'],
      [250, 'gun'],
      [500, 'tank'],
    ]);
    expect([TANK_100, GUN_250, TANK_500]).toEqual([0, 1, 2]);
    expect(TRAINING.targets.length).toBeLessThanOrEqual(PROBE_BOARDS);
    // The Driver course is still first: Next lesson starts there.
    expect(nextLesson(new Set())?.id).toBe('d1');
    expect(nextLesson(new Set(DRIVER_LESSONS.map((l) => l.id)))?.id).toBe('g1');
    // Each lesson has its button on the Training page, labelled as the lesson's button.
    const menu = readFileSync(new URL('../public/ui/menu.uikitml', import.meta.url), 'utf8');
    for (const lesson of LESSONS) expect(menu, lesson.id).toMatch(new RegExp(`id="menu-lesson-${lesson.id}"[^>]*>${lesson.button}<`));
  });

  it('counts a board laid once a shot so laid would hit it, not to half a mil', () => {
    for (const i of [TANK_100, GUN_250, TANK_500]) {
      const target = TRAINING.targets[i];
      const board = TARGET_BOARDS[target.kind];
      // Inside the board's edges, as seen from its range, mils...
      expect(boardAcross(i)).toBeLessThan(((board.width / 2) * 1000) / target.range);
      expect(boardUp(i)).toBeLessThan(((board.height / 2) * 1000) / target.range);
      // ...and no finer than the old half a mil, even on the far tank.
      expect(Math.min(boardAcross(i), boardUp(i))).toBeGreaterThan(0.5);
    }
    expect(ON_BOARD).toBeLessThan(1);
  });

  it('G1 and G2 tick off against the real turret and gunsight sums: a scripted gunner swings, cranks and lays', () => {
    const g1 = playGunner(lessonById('g1')!, (step, _t, s, p, input) => {
      if (step === 0) input.traverse = -0.8;
      if (step === 1) input.traverse = 0.8;
      if (step === 2 || step === 4) input.crank = 4 * DT;
      if (step === 3) {
        input.traverse = 0.6;
        // No engine, no power traverse: the twist moves nothing.
        expect(s.rate).toBe(0);
        expect(p.running).toBe(false);
      }
      if (step === 5) input.traverse = -0.6;
    });
    expect(g1.run.phase).toBe('done');
    expect(g1.run.skipped).toBe(0);
    // The engine stopped for step 4 and started again for the last.
    expect(g1.rpm).toBe(IDLE_RPM);
    expect(lessonById('g1')!.steps[3].enter).toMatchObject({ settings: { engine: 'starter' }, engine: 'off' });

    const g2 = playGunner(lessonById('g2')!, (step, t, s, p, input) => {
      // An eye at the sight throughout, but for leaning out a second to read each Hull in sights step.
      p.atSight = !(step >= 5 && t < 1);
      if (step === 1) input.traverse = p.across[GUN_250] > 0 ? -0.15 : 0.15;
      if (step === 2) crankOnto(GUN_250, p, input);
      if (step === 3) {
        crankOnto(GUN_250, p, input);
        wheelOnto(GUN_250, p, s, input);
      }
      if (step === 4) {
        crankOnto(TANK_500, p, input);
        wheelOnto(TANK_500, p, s, input);
      }
    });
    expect(g2.run.phase).toBe('done');
    expect(g2.run.skipped).toBe(0);
    // Laid on the far tank: the mark on the board, well inside its edges.
    expect(Math.abs(g2.p.across[TANK_500])).toBeLessThan(boardAcross(TANK_500));
    expect(Math.abs(g2.p.up[TANK_500])).toBeLessThan(boardUp(TANK_500));

    // Never leaning out after laying the 500 m tank, Hull in sights waits: it can't be read from the sight.
    const stuck = playGunner(
      lessonById('g2')!,
      (step, _t, s, p, input) => {
        p.atSight = true;
        if (step === 1) input.traverse = p.across[GUN_250] > 0 ? -0.15 : 0.15;
        if (step === 2) crankOnto(GUN_250, p, input);
        if (step === 3) {
          crankOnto(GUN_250, p, input);
          wheelOnto(GUN_250, p, s, input);
        }
        if (step === 4) {
          crankOnto(TANK_500, p, input);
          wheelOnto(TANK_500, p, s, input);
        }
      },
      90,
    );
    expect(stuck.run.index).toBe(5);
  });

  it("G3, G4 and G5 tick off from the loading, the shots and a firing line's boards", () => {
    const tickProbes = (id: string, probes: ((p: TrainingProbe) => void)[]) => {
      const run = new TrainingRun();
      run.start(lessonById(id)!);
      const p = createProbe();
      let now = 0;
      run.begin(p, now);
      probes.forEach((change, k) => {
        if (run.pendingEnter >= 0) run.entered(p, now);
        change(p);
        for (let i = 0; i < 80 && run.phase === 'on' && run.index === k; i++) {
          now += 0.1;
          run.update(p, now);
        }
      });
      return run;
    };
    const shot = (round: TrainingProbe['round'], counted: number) => (p: TrainingProbe) => {
      p.shots++;
      if (counted >= 0) p.hits++;
      p.lastRound = round;
      p.lastCounted = counted;
      p.loaded = false;
      p.round = '';
    };
    const load = (round: TrainingProbe['round']) => (p: TrainingProbe) => {
      p.loaded = true;
      p.round = round;
    };
    // G3: a shell taken, put to the breech, rammed, closed on; laid on the 100 m tank; fired.
    const g3 = tickProbes('g3', [
      (p) => (p.shellInHand = true),
      (p) => {
        p.shellInHand = false;
        p.inBreech = true;
      },
      (p) => (p.rammed = true),
      (p) => (p.loaded = true),
      (p) => {
        p.across[TANK_100] = 0.4;
        p.up[TANK_100] = -0.8;
      },
      shot('ap', TANK_100),
    ]);
    expect(g3.phase).toBe('done');
    // A Practice load (straight to loaded) ticks the four loading steps one after another.
    const quick = new TrainingRun();
    quick.start(lessonById('g3')!);
    const q = createProbe();
    quick.begin(q, 0);
    q.loaded = true;
    for (let i = 1; i <= 4; i++) quick.update(q, i * 0.1);
    expect(quick.index).toBe(4);
    // Laid but not within a mil: not yet.
    q.across[TANK_100] = 1.5;
    q.up[TANK_100] = 0;
    for (let i = 0; i < 20; i++) quick.update(q, 1 + i * 0.1);
    expect(quick.index).toBe(4);

    // G4: AP at the 500 m tank (missed twice, hit), HE at the 250 m gun (three misses move on), smoke.
    const g4 = tickProbes('g4', [
      load('ap'),
      (p) => {
        shot('ap', -1)(p);
        shot('ap', -1)(p);
        shot('ap', TANK_500)(p);
      },
      load('he'),
      (p) => {
        shot('he', -1)(p);
        shot('he', -1)(p);
        shot('he', -1)(p);
      },
      load('smoke'),
      shot('smoke', -1),
      () => undefined,
    ]);
    expect(g4.phase).toBe('done');
    // An HE round fired at the tank doesn't count as the AP step.
    const wrong = new TrainingRun();
    wrong.start(lessonById('g4')!);
    const w = createProbe();
    wrong.begin(w, 0);
    load('ap')(w);
    wrong.update(w, 0.1);
    shot('he', TANK_500)(w);
    wrong.update(w, 0.2);
    expect(wrong.index).toBe(1);

    // G5: at the sight, a round fired, a board down, two more hits.
    const g5 = tickProbes('g5', [
      (p) => (p.atSight = true),
      shot('ap', -1),
      (p) => {
        shot('ap', 4)(p);
        p.boardsDown = 1;
      },
      (p) => {
        shot('ap', 5)(p);
        p.boardsDown = 2;
      },
      (p) => {
        shot('ap', 6)(p);
        p.boardsDown = 3;
      },
    ]);
    expect(g5.phase).toBe('done');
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
