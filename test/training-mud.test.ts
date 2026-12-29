import { describe, expect, it } from 'vitest';
import { OBSTACLE_SPOTS } from '../src/sim/course.js';
import { HOT_COOLANT, LESSON_HOT_COOLANT } from '../src/sim/engine.js';
import { type Gear, type GearboxMode, NEUTRAL } from '../src/sim/gearbox.js';
import { useMap } from '../src/sim/maps/active-map.js';
import { BIATHLON } from '../src/sim/maps/biathlon.js';
import { COOLANT_IDLE, createControls, createTankDrive, type DriverControls, stepDrive, type TankDrive } from '../src/sim/tank-drive.js';
import { OBSTACLES } from '../src/sim/terrain.js';
import { createProbe, hintFor, lessonById, partFor, trainingBoard, TrainingRun, type TrainingProbe } from '../src/sim/training.js';

// D5 starts short of the biathlon ground's mud (Practice → Obstacles → Mud).
useMap(BIATHLON);

const DT = 1 / 45;
/** As src/systems/drive-system.ts eases the coolant up for Engine heat 'rise', s. */
const RISE_SECONDS = 8;

function fill(p: TrainingProbe, s: TankDrive, c: DriverControls): TrainingProbe {
  p.running = s.running;
  p.cranking = s.cranking;
  p.coolant = s.coolant;
  p.rpm = s.rpm;
  p.gear = s.gear;
  p.kmh = s.speed * 3.6;
  p.odometer = s.odometer;
  p.mud = s.mud;
  p.sink = s.sink;
  p.mode = c.mode;
  p.lever = c.gear;
  p.clutch = c.clutch;
  p.accel = c.accel;
  p.parkingBrake = c.parkingBrake;
  return p;
}

/**
 * D5 (Mud and heat) against the real drive on the biathlon ground, with the
 * gearbox `mode` and a driver doing what that gearbox's steps say: half
 * tillers or 3rd at half throttle into the mud, steady through it, then
 * watching the gauge rise and stopping to idle until the TEMP lamp goes out.
 */
function playMud(mode: GearboxMode) {
  const spot = OBSTACLE_SPOTS.mud;
  const s = createTankDrive(spot.x, spot.z, spot.heading);
  s.coolant = COOLANT_IDLE;
  const c = createControls();
  c.mode = mode;
  c.parkingBrake = false;
  // As TrainingSystem sets a lesson up: in neutral.
  c.gear = NEUTRAL;
  const p = createProbe();
  const lesson = lessonById('d5')!;
  const run = new TrainingRun();
  run.start(lesson);
  let now = 0;
  let rise = -1;
  let riseFrom = 0;
  let wrongs = 0;
  let peak = 0;
  run.begin(fill(p, s, c), now);
  while (run.phase === 'on' && now < 240) {
    if (run.pendingEnter >= 0) {
      if (lesson.steps[run.pendingEnter].enter?.heat === 'rise') {
        rise = 0;
        riseFrom = s.coolant;
      }
      run.entered(fill(p, s, c), now);
    }
    const step = run.index;
    const kmh = s.speed * 3.6;
    c.left = c.right = 0;
    c.accel = 0;
    if (mode === 'auto') {
      if (step <= 1) c.left = c.right = 0.5;
      if (step === 2) c.left = c.right = 0.3;
    } else {
      const shifting = mode === 'clutch' && (c.gear === NEUTRAL || (c.gear === 2 && kmh > 8 && step === 0));
      if (step === 0) {
        // Away in 2nd, up to 3rd before the mud (the clutch in for each change), half throttle.
        if (shifting) {
          c.clutch = 1;
          c.gear = (c.gear === NEUTRAL ? 2 : 3) as Gear;
        } else {
          if (mode === 'stick' && c.gear === NEUTRAL) c.gear = 2;
          if (mode === 'stick' && c.gear === 2 && kmh > 8) c.gear = 3;
          c.clutch = Math.max(0, c.clutch - DT / 2);
          c.accel = 0.5;
        }
      }
      if (step === 1) {
        c.clutch = 0;
        c.accel = 0.5;
      }
      if (step === 2) c.accel = 0.3;
      if (step === 3) {
        c.clutch = mode === 'clutch' ? 1 : 0;
        c.left = c.right = -1;
        if (Math.abs(s.speed) < 0.1) c.gear = NEUTRAL;
      }
    }
    stepDrive(s, c, DT, OBSTACLES);
    if (rise >= 0) {
      rise = Math.min(1, rise + DT / RISE_SECONDS);
      s.coolant = Math.max(s.coolant, riseFrom + (LESSON_HOT_COOLANT - riseFrom) * rise);
      if (rise >= 1) rise = -1;
    }
    peak = Math.max(peak, s.coolant);
    now += DT;
    run.update(fill(p, s, c), now);
    if (run.phase === 'on' && run.wrong(p, now) !== '') wrongs++;
  }
  if (run.phase !== 'done')
    console.log(
      mode,
      'stuck at',
      run.index,
      (s.speed * 3.6).toFixed(1),
      s.gear,
      s.sink.toFixed(2),
      s.coolant.toFixed(1),
      s.stalls,
      s.stallCause,
    );
  return { run, s, peak, wrongs, seconds: now };
}

describe('D5 Mud and heat with each gearbox (John, 23 December 2026)', () => {
  for (const mode of ['auto', 'stick', 'clutch'] as const) {
    it(`${mode}: through the mud as its steps say, never bogged, then the gauge into the red and cooled at idle`, () => {
      const { run, s, peak, wrongs, seconds } = playMud(mode);
      expect(run.phase).toBe('done');
      expect(run.skipped).toBe(0);
      expect(s.stalls).toBe(0);
      expect(s.sink).toBeLessThan(1);
      // Never past the lamp far enough to lose pull or knock.
      expect(peak).toBeGreaterThanOrEqual(HOT_COOLANT);
      expect(peak).toBeLessThan(108);
      expect(s.coolant).toBeLessThan(HOT_COOLANT);
      // No red line while doing as told.
      expect(wrongs).toBe(0);
      expect(seconds).toBeLessThan(150);
    });
  }

  it('tells a driver with Stick shift or the Clutch to use the accelerator, not the tillers', () => {
    const lesson = lessonById('d5')!;
    const run = new TrainingRun();
    run.start(lesson);
    run.begin(createProbe(), 0);
    const auto = trainingBoard(run, 0, '', 'driver', '', false)!;
    const manual = trainingBoard(run, 0, '', 'driver', '', true)!;
    expect(auto.now).toMatch(/Tillers/);
    expect(manual.now).toMatch(/3rd gear/);
    expect(manual.tank).toMatch(/ACCELERATOR/);
    expect(manual.pad?.pads).toContain('trigger');
    expect(trainingBoard(run, 30, '', 'driver', '', true)!.note?.text).toBe(hintFor(lesson.steps[0], true));
    // Every step that drives has its manual words; the gauge step is the same for all.
    for (const i of [0, 1, 3]) expect(partFor(lesson.steps[i], 'driver', true).do).not.toBe(lesson.steps[i].do);
    expect(partFor(lesson.steps[2], 'driver', true)).toBe(lesson.steps[2]);
  });
});
