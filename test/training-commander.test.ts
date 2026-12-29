import { describe, expect, it } from 'vitest';
import { LIVE_ITEMS } from '../src/live-settings.js';
import { CARDS } from '../src/sim/callout-card.js';
import { CALL_FROM, CREW_CALLS } from '../src/sim/crew-bot.js';
import { gridRef } from '../src/sim/field-map.js';
import { TRAINING } from '../src/sim/maps/training.js';
import { STATION } from '../src/sim/turret.js';
import { createProbe, lessonById, LESSONS, nextLesson, TrainingRun, type TrainingProbe } from '../src/sim/training.js';
import { clockHour, COMMANDER_LESSONS, onClock, SPOTS } from '../src/sim/training-commander.js';

const DEG = Math.PI / 180;
const DT = 0.1;

/**
 * Run lesson `id` frame by frame (DT s), as TrainingSystem does: each frame
 * `act[step](p, t)` sets the probe for the step on now, `t` s into it.
 * Returns the run and the time each step took.
 */
function play(id: string, act: ((p: TrainingProbe, t: number) => void)[], limit = 120): { run: TrainingRun; took: number[] } {
  const run = new TrainingRun();
  run.start(lessonById(id)!);
  const p = createProbe();
  p.seat = 'gunner';
  let now = 0;
  run.begin(p, now);
  const took: number[] = [];
  let index = 0;
  let from = 0;
  while (run.phase === 'on' && now < limit) {
    if (run.pendingEnter >= 0) run.entered(p, now);
    act[run.index](p, now - run.stepAt);
    now += DT;
    run.update(p, now);
    if (run.index !== index || run.phase !== 'on') {
      took.push(now - from);
      from = now;
      index = run.index;
    }
  }
  return { run, took };
}

describe('the Commander course (F4.5c)', () => {
  it("has four lessons in the gunner's seat after the Driver and Gunner courses, offering the callout card and map orders", () => {
    expect(COMMANDER_LESSONS.map((l) => l.id)).toEqual(['c1', 'c2', 'c3', 'c4']);
    expect(LESSONS.filter((l) => l.course === 'commander')).toEqual(COMMANDER_LESSONS);
    for (const lesson of COMMANDER_LESSONS) {
      expect(lesson.setup.seat).toBe('gunner');
      expect(lesson.setup.map).toBe('training');
    }
    expect(lessonById('c1')?.choice).toBe('card');
    expect(lessonById('c3')?.choice).toBe('mapnav');
    expect(lessonById('c4')?.calls).toBe(true);
    // After the Driver and Gunner courses, Next lesson goes on to the Commander's.
    expect(nextLesson(new Set(['d1', 'd2', 'd3', 'd6', 'd4', 'd5', 'g1', 'g2', 'g3', 'g4', 'g5']))?.id).toBe('c1');
  });

  it('sets and tries only real settings, and points at real controls', () => {
    for (const lesson of COMMANDER_LESSONS) {
      const tried = [lesson.setup.settings, ...lesson.steps.map((s) => s.enter?.settings ?? {})];
      for (const values of tried) {
        for (const [key, value] of Object.entries(values)) {
          const item = LIVE_ITEMS.find((i) => i.key === key);
          expect(
            item?.options.map((o) => o[0]),
            `${lesson.id} ${key}`,
          ).toContain(value);
        }
      }
      for (const step of lesson.steps) {
        // The power grip is TurretSystem's `turret-<station control>`.
        if (step.target && 'control' in step.target) expect(Object.keys(STATION).map((k) => `turret-${k}`)).toContain(step.target.control);
      }
    }
    // The arrow over the card stands clear of its top edge.
    const card = lessonById('c1')!.steps[4].target as { object: string; lift: number };
    expect(card.object).toBe('Callout Card gunner');
    expect(card.lift).toBeGreaterThan(CARDS.gunner.height / 2);
  });

  it("names the training map's own places and square", () => {
    const places = TRAINING.commander.navPlaces;
    const at = (name: string) => places.find((p) => p.name === name)!;
    expect(SPOTS.marker200).toMatchObject({ x: at('the 200 m marker').x, z: at('the 200 m marker').z });
    expect(SPOTS.marker400).toMatchObject({ x: at('the 400 m marker').x, z: at('the 400 m marker').z });
    expect(SPOTS.roadHouse).toMatchObject({ x: at('the house by the range road').x, z: at('the house by the range road').z });
    // The square is the one the house east of the range is in, as the map's grid names it.
    const house = at('the house east of the range');
    expect(gridRef(house.x, house.z, 4)).toBe(SPOTS.square.ref);
    const s = SPOTS.square;
    expect(gridRef(s.west + 1, s.south - 1, 4)).toBe(s.ref);
    expect(gridRef(s.east - 1, s.north + 1, 4)).toBe(s.ref);
    expect(gridRef(s.west - 1, s.south - 1, 4)).not.toBe(s.ref);
    expect(gridRef(s.west + 1, s.north - 1, 4)).not.toBe(s.ref);
  });

  it('reads clock hours from the hull: 12 ahead, 3 right, 9 left', () => {
    expect(clockHour(0)).toBe(12);
    expect(clockHour(-90 * DEG)).toBe(3);
    expect(clockHour(90 * DEG)).toBe(9);
    expect(clockHour(180 * DEG)).toBe(6);
    expect(clockHour(-60 * DEG)).toBe(2);
    expect(onClock(-55 * DEG, 2)).toBe(true);
    expect(onClock(-75 * DEG, 2)).toBe(false);
    expect(onClock(355 * DEG, 12)).toBe(true);
    expect(onClock(-185 * DEG, 6)).toBe(true);
  });

  it('teaches only the calls the commander makes', () => {
    for (const step of lessonById('c4')!.steps) {
      for (const call of CREW_CALLS) if (step.done.toString().includes(`'${call}'`)) expect(CALL_FROM[call]).toBe('gunner');
    }
  });

  it("C1 Directions: the compass, the gun to 090, 9 and 12 o'clock, the card read and tried off", () => {
    let swept = false;
    const { run, took } = play('c1', [
      (p, t) => (p.commander.looking = t > 0.5),
      (p, t) => {
        // Traverse right through 090 without stopping, then come back and stop on it.
        const sweep = t < 1 ? t * 150 : 92;
        if (sweep > 85 && sweep < 95 && t < 1) swept = true;
        p.commander.gunBearing = sweep;
        p.commander.turretYaw = -sweep * DEG;
      },
      (p) => (p.commander.turretYaw = 85 * DEG),
      (p) => (p.commander.turretYaw = 3 * DEG),
      (p) => (p.commander.looking = true),
      // Looks away to the board to read the step, then back at the bare wall.
      (p, t) => (p.commander.looking = t > 1),
    ]);
    expect(run.phase).toBe('done');
    expect(swept).toBe(true);
    // Sweeping past 090 didn't tick it: held a second on it did.
    expect(took[1]).toBeGreaterThan(1.9);
    // Reading the card takes two seconds' look.
    expect(took[4]).toBeGreaterThan(1.9);
  });

  it("C1's card-off step waits for a look away to read it: still on the card, it doesn't tick", () => {
    const looking = (p: TrainingProbe) => (p.commander.looking = true);
    const { run } = play(
      'c1',
      [
        (p, t) => (p.commander.looking = t > 0.5),
        (p) => (p.commander.gunBearing = 90),
        (p) => (p.commander.turretYaw = 85 * DEG),
        (p) => (p.commander.turretYaw = 3 * DEG),
        looking,
        looking,
      ],
      60,
    );
    expect(run.index).toBe(5);
    expect(run.phase).toBe('on');
  });

  it("C1 doesn't tick a look that wanders off", () => {
    const { run } = play(
      'c1',
      [
        (p, t) => (p.commander.looking = Math.floor(t * 2) % 2 === 0),
        () => undefined,
        () => undefined,
        () => undefined,
        () => undefined,
        () => undefined,
      ],
      10,
    );
    expect(run.index).toBe(0);
  });

  it('C2 The map case: take it, point with the pencil or a touch, back on its clips', () => {
    const { run } = play('c2', [
      (p, t) => (p.commander.mapHeld = t > 1),
      (p) => {
        p.commander.pencil = true;
        p.commander.pencilX = 0;
        p.commander.pencilZ = -50;
      },
      (p, t) => {
        // The ray sweeps over the marker, then rests on it.
        p.commander.pencilX = t < 1 ? 13 - 100 + t * 200 : 20;
        p.commander.pencilZ = -195;
      },
      (p, t) => {
        // A touch from before the step doesn't count; one in the square does.
        p.commander.pencil = false;
        p.commander.touchAge = t < 1 ? 100 : t - 1;
        p.commander.touchX = 250;
        p.commander.touchZ = -450;
      },
      (p) => (p.commander.mapHeld = false),
    ]);
    expect(run.phase).toBe('done');
  });

  it("C2 doesn't take the wrong square or the pencil off the map", () => {
    const { run } = play(
      'c2',
      [
        (p) => (p.commander.mapHeld = true),
        (p) => (p.commander.pencil = true),
        (p) => {
          p.commander.pencilX = 13;
          p.commander.pencilZ = -200;
        },
        (p) => {
          // One square west of 0606.
          p.commander.pencilX = 150;
          p.commander.pencilZ = -450;
        },
        () => undefined,
      ],
      20,
    );
    expect(run.index).toBe(3);
  });

  it("C3 Orders: Easy's order to the marker, Realistic's fix then the leg to the house", () => {
    const { run } = play('c3', [
      (p) => (p.commander.mapHeld = true),
      (p, t) => {
        // An order at the wrong place first, then at the 400 m marker.
        const c = p.commander;
        c.orderAge = t < 1 ? t : t - 1;
        c.orderX = t < 1 ? 200 : 15;
        c.orderZ = t < 1 ? -200 : -405;
        c.orderFromFix = false;
      },
      (p, t) => {
        const c = p.commander;
        c.fix = t > 0.5;
        c.touchAge = t > 0.5 ? t - 0.5 : 100;
      },
      (p, t) => {
        // Easy's order from before doesn't count; the leg from the fix does.
        const c = p.commander;
        c.fix = false;
        c.orderFromFix = t > 1;
        c.orderAge = t > 1 ? t - 1 : 100;
        c.orderX = 48;
        c.orderZ = -318;
      },
      (p) => (p.commander.mapHeld = false),
    ]);
    expect(run.phase).toBe('done');
    // Its third step tries Realistic.
    expect(lessonById('c3')!.steps[2].enter?.settings).toEqual({ mapnav: 'real' });
  });

  it('C4 The calls: each called from the menu, or done by a driver who heard it', () => {
    const byMenu = play('c4', [
      (p, t) => {
        p.commander.call = 'advance';
        p.commander.callAge = t > 1 ? t - 1 : 100;
      },
      (p, t) => {
        p.commander.call = t > 1 ? 'left' : 'advance';
        p.commander.callAge = t > 1 ? t - 1 : 100;
      },
      (p, t) => {
        p.commander.call = t > 1 ? 'halt' : 'left';
        p.commander.callAge = t > 1 ? t - 1 : 100;
      },
      (p, t) => (p.commander.turretYaw = -Math.min(60, t * 60) * DEG),
      (p) => (p.commander.looking = true),
    ]);
    expect(byMenu.run.phase).toBe('done');
    // A human driver hears it by voice: the tank moving, turning and stopping ticks each off.
    const run = new TrainingRun();
    run.start(lessonById('c4')!);
    const p = createProbe();
    run.begin(p, 0);
    p.kmh = 8;
    run.update(p, 0.1);
    expect(run.index).toBe(1);
    p.heading = 0.3;
    run.update(p, 0.2);
    p.heading = 0.6;
    run.update(p, 0.3);
    expect(run.index).toBe(2);
    run.update(p, 0.4);
    p.kmh = 0.2;
    run.update(p, 0.5);
    expect(run.index).toBe(3);
  });
});
