import { describe, expect, it } from 'vitest';
import { BOUND_M, CREW_DRILLS, DRILL_TRIES, FIRST_HALT_M, ON_FOE } from '../src/sim/training-crew.js';
import {
  CHOICE_HELP,
  createProbe,
  createShared,
  lessonById,
  LESSONS,
  partFor,
  readShared,
  REST_SECONDS,
  trainingBoard,
  TrainingRun,
  type TrainingProbe,
} from '../src/sim/training.js';

/** Tick `run` on at `t` until it moves past its rest (a step done rests REST_SECONDS first). */
function pastRest(run: TrainingRun, p: TrainingProbe, t: number): number {
  run.update(p, t);
  if (run.resting) {
    t += REST_SECONDS + 0.01;
    run.update(p, t);
  }
  return t;
}

describe('training polish (F4.5, 21 December 2026)', () => {
  it('names the tank control and the controller move for every step of every lesson, and opens each lesson with one line', () => {
    for (const lesson of LESSONS) {
      expect(lesson.intro.length, lesson.id).toBeGreaterThan(10);
      expect(lesson.intro.length, lesson.intro).toBeLessThanOrEqual(90);
      for (const step of lesson.steps) {
        for (const part of [step, ...(step.other ? [step.other] : [])]) {
          expect(part.tank.length, `${lesson.id}: ${part.do}`).toBeGreaterThan(3);
          // The controller's words sit beside its picture on the tag: a few short lines.
          expect(part.pad.words.length, part.pad.words).toBeGreaterThan(3);
          expect(part.pad.words.length, part.pad.words).toBeLessThanOrEqual(64);
          if (part.pad.use === 'controller' && part.pad.move !== 'aim') expect(part.pad.pads.length, part.do).toBeGreaterThan(0);
        }
      }
    }
  });

  it('says what each choice means, for every option a lesson offers', () => {
    for (const lesson of LESSONS)
      if (lesson.choice) expect(Object.keys(CHOICE_HELP[lesson.choice]).length, lesson.id).toBeGreaterThanOrEqual(2);
  });

  it('measures progress and spots mistakes as a step goes: D2 drive off', () => {
    const run = new TrainingRun();
    run.start(lessonById('d2')!);
    const p = createProbe();
    p.parkingBrake = true;
    run.begin(p, 0);
    // Step 1 is the brake: no measure of its own.
    p.parkingBrake = false;
    let t = pastRest(run, p, 2);
    expect(run.index).toBe(1);
    expect(run.progress(p, t)).toBe(0);
    p.kmh = 2.5;
    expect(run.progress(p, t)).toBeCloseTo(0.5);
    p.parkingBrake = true;
    expect(run.wrong(p, t)).toBe('The parking brake is still on');
    const board = trainingBoard(run, t, '', 'driver', run.wrong(p, t))!;
    expect(board.state).toBe('on');
    expect(board.note).toEqual({ kind: 'wrong', text: 'The parking brake is still on' });
    expect(board.tank).toMatch(/TILLERS/);
    expect(board.pad?.hand).toBe('both');
    // Only the step on now: the one after isn't shown, so it can't be read by mistake.
    expect(board.next).toBe('');
    expect(JSON.stringify(board)).not.toContain(lessonById('d2')!.steps[2].do);
    t += 1;
    p.parkingBrake = false;
    p.kmh = 6;
    expect(run.update(p, t)).toBe(true);
    expect(trainingBoard(run, t)!.state).toBe('rest');
    expect(trainingBoard(run, t)!.note?.kind).toBe('done');
  });
});

describe('crew drills (F4.5d)', () => {
  it('has two drills for both seats, each step one seat’s with the other told what to do', () => {
    expect(CREW_DRILLS.map((l) => l.id)).toEqual(['x1', 'x2']);
    expect(LESSONS.slice(-2)).toEqual(CREW_DRILLS);
    for (const lesson of CREW_DRILLS) {
      expect(lesson.crew).toBe(true);
      expect(lesson.course).toBe('crew');
      expect(lesson.setup.seat).toBe('any');
      for (const step of lesson.steps) {
        expect(step.by === 'driver' || step.by === 'gunner', step.do).toBe(true);
        expect(step.other, step.do).toBeDefined();
      }
    }
    // Enemy accuracy is a Dev menu setting: the drill offers no choice of it.
    expect(lessonById('x2')?.choice).toBeUndefined();
  });

  it('X1: drive off, load, halt, fire, bound and fire again until the run is done', () => {
    const run = new TrainingRun();
    const lesson = lessonById('x1')!;
    run.start(lesson);
    const p = createProbe();
    p.parkingBrake = true;
    run.begin(p, 0);
    // Each seat sees its own part; the gunner is told what its driver does.
    expect(trainingBoard(run, 0, '', 'driver')!.now).toBe(lesson.steps[0].do);
    const gunner = trainingBoard(run, 0, '', 'gunner')!;
    expect(gunner.now).toBe(lesson.steps[0].other!.do);
    expect(gunner.crew).toBe(`Your crewmate: ${lesson.steps[0].do}`);
    p.parkingBrake = false;
    p.kmh = 8;
    let t = pastRest(run, p, 2);
    expect(run.index).toBe(1);
    p.loaded = true;
    t = pastRest(run, p, t + 2);
    expect(run.index).toBe(2);
    // Halted short of the first halt's distance: told to go on.
    p.kmh = 0;
    p.odometer = FIRST_HALT_M / 2;
    expect(run.wrong(p, t)).toMatch(/further/);
    run.update(p, t + 1);
    expect(run.index).toBe(2);
    p.odometer = FIRST_HALT_M + 1;
    t = pastRest(run, p, t + 2);
    expect(run.index).toBe(3);
    expect(lesson.steps[3].fire).toBe(true);
    p.crew.runHits = 1;
    t = pastRest(run, p, t + 2);
    expect(run.index).toBe(4);
    p.odometer += BOUND_M + 1;
    t = pastRest(run, p, t + 2);
    expect(run.index).toBe(5);
    // A miss and another: three shots move on anyway.
    p.shots += DRILL_TRIES;
    t = pastRest(run, p, t + 2);
    expect(run.index).toBe(6);
    p.odometer += BOUND_M + 1;
    t = pastRest(run, p, t + 2);
    p.crew.runDone = true;
    run.update(p, t + 2);
    expect(run.phase).toBe('done');
    expect(run.failed).toBe('');
  });

  it('X2: onto the flash, smoke, out of sight, HE, show and knock it out; knocked out ends it', () => {
    const run = new TrainingRun();
    const lesson = lessonById('x2')!;
    run.start(lesson);
    const p = createProbe();
    p.crew.foeAlive = true;
    p.crew.foeSees = true;
    p.crew.foeOff = 0.5;
    run.begin(p, 0);
    run.update(p, 0.5);
    expect(run.index).toBe(0);
    p.crew.foeOff = ON_FOE / 2;
    run.update(p, 1);
    run.update(p, 2.1);
    expect(run.resting || run.index === 1).toBe(true);
    // Knocked out: the drill stops, failed, with what happened.
    p.crew.knockedOut = true;
    run.update(p, 10);
    run.update(p, 20);
    expect(run.phase).toBe('done');
    expect(run.failed).toBe('Knocked out');
    const board = trainingBoard(run, 20, 'Enemy accuracy', 'gunner')!;
    expect(board.note?.kind).toBe('wrong');
    expect(board.next).toMatch(/Restart lesson/);
    // The gun knocked out early: every step left passes.
    run.start(lesson);
    p.crew.knockedOut = false;
    run.begin(p, 30);
    p.crew.foeAlive = false;
    let t = 31;
    for (let i = 0; i < lesson.steps.length && run.phase === 'on'; i++) t = pastRest(run, p, t + 1);
    expect(run.phase).toBe('done');
    expect(run.failed).toBe('');
    expect(lesson.steps.find((s) => s.aiSkip)?.do).toMatch(/Smoke/);
  });

  it('shares a drill host to guest: the guest shows the host’s step, rest and end', () => {
    const host = new TrainingRun();
    const guest = new TrainingRun();
    const lesson = lessonById('x1')!;
    const p = createProbe();
    p.parkingBrake = true;
    host.start(lesson);
    host.begin(p, 0);
    p.parkingBrake = false;
    p.kmh = 8;
    host.update(p, 2);
    expect(host.resting).toBe(true);
    const sent = JSON.parse(JSON.stringify({ t: 'training', ...host.share(2, createShared()) }));
    const s = readShared(sent)!;
    expect(s.id).toBe('x1');
    expect(guest.follow(lesson, s, createProbe(), 100)).toBe(true);
    expect(guest.lesson).toBe(lesson);
    expect(guest.resting).toBe(true);
    expect(guest.lastDone).toBe(0);
    expect(trainingBoard(guest, 100, '', 'gunner')!.state).toBe('rest');
    host.update(p, 2 + REST_SECONDS + 0.1);
    guest.follow(lesson, readShared(host.share(5.2, createShared()))!, createProbe(), 103);
    expect(guest.index).toBe(1);
    expect(guest.step).toBe(lesson.steps[1]);
    expect(partFor(lesson.steps[1], 'gunner').do).toBe(lesson.steps[1].do);
    expect(partFor(lesson.steps[1], 'driver').do).toBe(lesson.steps[1].other!.do);
    // Nothing that isn't a crew drill's, or out of range, is taken.
    expect(readShared({ ...sent, id: 'd1' })).toBeNull();
    expect(readShared({ ...sent, index: 99 })).toBeNull();
    expect(readShared({ ...sent, phase: 'nope' })).toBeNull();
    expect(readShared(null)).toBeNull();
    expect(readShared({ ...createShared() })).not.toBeNull();
    // A drill stopped: the host's run keeps its last step, which isn't checked.
    expect(readShared({ ...sent, id: '', phase: 'idle', index: 5 })).toEqual(createShared());
  });
});
