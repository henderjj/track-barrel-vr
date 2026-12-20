import { describe, expect, it } from 'vitest';
import { MAX_ACCEL, MAX_SPEED } from '../src/sim/comfort.js';
import {
  BOG_RPM,
  clutchEngagement,
  COAST_DECEL,
  type Gear,
  GEAR_PULL,
  type GearboxMode,
  GEARS,
  gearFits,
  grindHint,
  GOVERNOR_BAND,
  governorShare,
  LEVER_ORDER,
  MAX_RPM,
  nextGear,
  NEUTRAL,
  overRevs,
  parseGearbox,
  REVERSE,
  REVERSE_TOP,
  STILL_RPM,
  TOP_GEAR,
} from '../src/sim/gearbox.js';
import { stopEngine } from '../src/sim/engine.js';
import { createControls, createTankDrive, type DriverControls, stepDrive, type TankDrive } from '../src/sim/tank-drive.js';

const DT = 1 / 60;

function c(gear: Gear, accel: number, mode: GearboxMode, clutch = 0, left = 0, right = 0): DriverControls {
  return { ...createControls(), gear, accel, mode, clutch, left, right };
}

function run(s: TankDrive, controls: DriverControls, seconds: number, each?: (s: TankDrive) => void): TankDrive {
  for (let t = 0; t < seconds; t += DT) {
    stepDrive(s, controls, DT, []);
    each?.(s);
  }
  return s;
}

describe('gearbox (F1.16)', () => {
  it("has the Sherman's five speeds, 5th at the tank's top speed, and a slow reverse", () => {
    const kmh = GEARS.slice(1, TOP_GEAR + 1).map((g) => g.top * 3.6);
    expect(kmh[4]).toBeCloseTo(MAX_SPEED * 3.6, 6);
    expect(kmh[0]).toBeCloseTo(3.4, 1);
    expect(kmh[1]).toBeCloseTo(8.2, 1);
    expect(kmh[2]).toBeCloseTo(14.4, 1);
    expect(kmh[3]).toBeCloseTo(23, 0);
    expect(GEARS[REVERSE].top).toBe(REVERSE_TOP);
    expect(GEARS.map((g) => g.short)).toEqual(['N', '1', '2', '3', '4', '5', 'R']);
    // Each gear pulls no harder than the one under it.
    for (let g = 2; g <= TOP_GEAR; g++) expect(GEAR_PULL[g]).toBeLessThanOrEqual(GEAR_PULL[g - 1]);
  });

  it('steps along the lever from reverse through neutral to 5th, stopping at the ends', () => {
    expect(LEVER_ORDER).toEqual([REVERSE, NEUTRAL, 1, 2, 3, 4, 5]);
    expect(nextGear(NEUTRAL, 1)).toBe(1);
    expect(nextGear(1, -1)).toBe(NEUTRAL);
    expect(nextGear(NEUTRAL, -1)).toBe(REVERSE);
    expect(nextGear(REVERSE, -1)).toBe(REVERSE);
    expect(nextGear(TOP_GEAR, 1)).toBe(TOP_GEAR);
    expect(nextGear(REVERSE, 1)).toBe(NEUTRAL);
  });

  it('takes a gear only at a speed it can turn the engine at; 1st and reverse need the tank (all but) stopped', () => {
    expect(gearFits(3, GEARS[3].top)).toBe(true);
    expect(gearFits(2, GEARS[3].top)).toBe(false);
    expect(gearFits(1, 1.5)).toBe(false);
    expect(gearFits(1, 0.5)).toBe(true);
    expect(gearFits(REVERSE, 0.5)).toBe(false);
    expect(gearFits(REVERSE, 0)).toBe(true);
    expect(gearFits(NEUTRAL, 9)).toBe(true);
  });

  it('reads the clutch pedal: engaged up, slipping part way, free fully down', () => {
    expect(clutchEngagement(0)).toBe(1);
    expect(clutchEngagement(0.5)).toBeCloseTo(0.5, 6);
    expect(clutchEngagement(1)).toBe(0);
    expect(parseGearbox('clutch', 'auto')).toBe('clutch');
    expect(parseGearbox('nonsense', 'auto')).toBe('auto');
  });

  describe('Stick shift', () => {
    it('changes gear with the stick alone, coasting a moment out of gear', () => {
      const s = run(createTankDrive(), c(2, 1, 'stick'), 6);
      expect(s.gear).toBe(2);
      const before = s.speed;
      run(s, c(3, 1, 'stick'), DT * 3);
      expect(s.gear).toBe(NEUTRAL);
      expect(s.grinding).toBe(false);
      expect(s.speed).toBeGreaterThan(before - COAST_DECEL * DT * 4);
      run(s, c(3, 1, 'stick'), 0.5);
      expect(s.gear).toBe(3);
    });

    it('a change down that would over-rev the engine grinds and stays in the gear it is in; slowed, it goes in', () => {
      const s = run(createTankDrive(), c(4, 1, 'stick'), 30);
      expect(s.speed).toBeGreaterThan(GEARS[2].top * 1.5);
      run(s, c(2, 0, 'stick'), 0.5);
      expect(s.gear).toBe(4);
      expect(s.grinding).toBe(true);
      // Back in 4th (the driver's lever goes back), it doesn't grind.
      run(s, c(4, 0, 'stick'), 0.1);
      expect(s.grinding).toBe(false);
      expect(s.gear).toBe(4);
      // Slowed down, 2nd goes in.
      run(s, c(2, 0, 'stick', 0, -1, -1), 10);
      expect(s.grinding).toBe(false);
      expect(s.gear).toBe(2);
    });

    it("doesn't creep at a standstill with the accelerator released", () => {
      const s = run(createTankDrive(), c(1, 0, 'stick'), 5);
      expect(s.gear).toBe(1);
      expect(s.speed).toBe(0);
    });
  });

  describe('Clutch', () => {
    it('grinds without the clutch, and on into 1st or too low a gear on the move; the clutch in, the gear goes in', () => {
      const s = run(createTankDrive(), c(NEUTRAL, 0, 'clutch', 1), 0.1);
      run(s, c(2, 0, 'clutch', 1), 0.3);
      expect(s.gear).toBe(2);
      run(s, c(2, 1, 'clutch', 0), 8);
      expect(s.speed).toBeGreaterThan(1.5);
      // Into 3rd without the clutch: it grinds and coasts.
      run(s, c(3, 1, 'clutch', 0), 0.2);
      expect(s.grinding).toBe(true);
      expect(s.gear).toBe(NEUTRAL);
      run(s, c(3, 1, 'clutch', 1), 0.3);
      expect(s.grinding).toBe(false);
      expect(s.gear).toBe(3);
      // Reverse on the move grinds even with the clutch in.
      run(s, c(REVERSE, 0, 'clutch', 1), 0.2);
      expect(s.grinding).toBe(true);
      expect(s.gear).toBe(NEUTRAL);
    });

    describe('with the clutch in, up and down the gears freely; too low a gear crunches only as the clutch comes out (John, 15 December 2026)', () => {
      /** In 4th at 12.6 km/h (3rd fits, 2nd and 1st over-rev), clutch out, the accelerator held. */
      function inFourth(): TankDrive {
        const s = run(createTankDrive(), c(NEUTRAL, 0, 'clutch', 1), 0.1);
        run(s, c(4, 0, 'clutch', 1), 0.3);
        s.speed = 3.5;
        run(s, c(4, 1, 'clutch', 0), 0.3);
        expect(s.gear).toBe(4);
        return s;
      }

      it('every forward gear goes in with the clutch down at speed, without a grind', () => {
        const s = inFourth();
        for (const gear of [3, 2, 1, 2, 5, 4] as Gear[]) {
          let ground = false;
          run(s, c(gear, 0, 'clutch', 1), 0.3, (t) => (ground ||= t.grinding));
          expect(ground).toBe(false);
          expect(s.gear).toBe(gear);
        }
        expect(s.speed).toBeGreaterThan(GEARS[1].top * 2);
      });

      it("reverse still won't go in on the move, clutch or not", () => {
        const s = inFourth();
        run(s, c(REVERSE, 0, 'clutch', 1), 0.3);
        expect(s.grinding).toBe(true);
        expect(s.gear).toBe(NEUTRAL);
      });

      it('let out in a gear too low for the speed, it crunches and jumps out; clutch back in, it goes in again', () => {
        const s = inFourth();
        run(s, c(1, 0, 'clutch', 1), 0.3);
        expect(s.gear).toBe(1);
        // Starting to bite: the crunch, out of gear.
        stepDrive(s, c(1, 0, 'clutch', 0.7), DT, []);
        expect(s.grinding).toBe(true);
        expect(s.gear).toBe(NEUTRAL);
        expect(grindHint('clutch', 1, s.speed, 0.7)).toMatch(/clutch in and slow down/);
        // Grinding on while the clutch stays out.
        run(s, c(1, 0, 'clutch', 0), 0.2);
        expect(s.grinding).toBe(true);
        expect(s.gear).toBe(NEUTRAL);
        // Clutch back in: 1st goes in quietly.
        run(s, c(1, 0, 'clutch', 1), 0.3);
        expect(s.grinding).toBe(false);
        expect(s.gear).toBe(1);
      });

      it('let out in a lower gear that suits the speed, it bites cleanly', () => {
        const s = inFourth();
        run(s, c(3, 0, 'clutch', 1), 0.3);
        let ground = false;
        run(s, c(3, 1, 'clutch', 0), 0.5, (t) => (ground ||= t.grinding));
        expect(ground).toBe(false);
        expect(s.gear).toBe(3);
      });

      it('held down while the tank slows to suit the gear, it bites cleanly', () => {
        const s = inFourth();
        run(s, c(1, 0, 'clutch', 1), 0.3);
        expect(s.gear).toBe(1);
        // Both tillers pulled back: the brakes slow the tank with the clutch held.
        run(s, c(1, 0, 'clutch', 1, -1, -1), 6);
        expect(overRevs(1, s.speed)).toBe(false);
        let ground = false;
        run(s, c(1, 0.3, 'clutch', 0), 0.5, (t) => (ground ||= t.grinding));
        expect(ground).toBe(false);
        expect(s.gear).toBe(1);
      });

      it('driving on in a gear never jumps out, even pushed past its top', () => {
        const s = inFourth();
        s.speed = GEARS[4].top * 1.3;
        run(s, c(4, 1, 'clutch', 0), 0.5);
        expect(s.grinding).toBe(false);
        expect(s.gear).toBe(4);
      });

      it('tells the driver what to do', () => {
        expect(grindHint('clutch', 3, 3, 0)).toMatch(/Hold the clutch/);
        expect(grindHint('clutch', REVERSE, 3, 1)).toMatch(/Stop the tank/);
        expect(grindHint('stick', 2, GEARS[4].top, 0)).toMatch(/slow down first/);
      });
    });

    it('with the engine stopped and the tank still, gears go in without the clutch and never grind', () => {
      const s = createTankDrive();
      stopEngine(s);
      // Run down in neutral: nothing turns.
      run(s, c(NEUTRAL, 0, 'clutch'), 3);
      expect(s.rpm).toBeLessThan(STILL_RPM);
      for (const gear of [1, 2, 5, NEUTRAL, REVERSE, 3] as Gear[]) {
        let ground = false;
        run(s, c(gear, 0, 'clutch'), 0.4, (t) => (ground ||= t.grinding));
        expect(ground).toBe(false);
        expect(s.gear).toBe(gear);
      }
    });

    it('still grinds with the engine stopped while the starter turns it, or while the tank rolls', () => {
      const s = createTankDrive();
      stopEngine(s);
      run(s, c(NEUTRAL, 0, 'clutch'), 3);
      // The starter turns the engine (it won't catch: the ignition is off).
      const cranking = { ...c(NEUTRAL, 0, 'clutch'), battery: true, starter: true };
      run(s, cranking, 0.3);
      expect(s.cranking).toBe(true);
      run(s, { ...cranking, gear: 2 }, 0.2);
      expect(s.grinding).toBe(true);
      expect(s.gear).toBe(NEUTRAL);
      // Starter off and run down, but rolling: the tracks turn the box.
      run(s, c(NEUTRAL, 0, 'clutch'), 3);
      s.speed = 2;
      run(s, c(3, 0, 'clutch'), 0.1);
      expect(s.grinding).toBe(true);
      expect(s.gear).toBe(NEUTRAL);
    });

    it('lets out the clutch slowly to pull away; dropped in a high gear, the engine bogs and barely pulls', () => {
      const s = run(createTankDrive(), c(2, 0, 'clutch', 1), 0.5);
      let bogged = false;
      // Feathered out over two seconds with the accelerator down.
      for (let t = 0; t < 2; t += DT) {
        stepDrive(s, c(2, 0.6, 'clutch', 1 - t / 2), DT, []);
        bogged ||= s.bogging;
      }
      run(s, c(2, 0.6, 'clutch', 0), 2, (t) => (bogged ||= t.bogging));
      expect(bogged).toBe(false);
      expect(s.speed).toBeGreaterThan(1.5);
      // 4th, the clutch dropped at a standstill.
      const dropped = run(createTankDrive(), c(4, 0, 'clutch', 1), 0.5);
      run(dropped, c(4, 1, 'clutch', 0), 1);
      expect(dropped.bogging).toBe(true);
      expect(dropped.rpm).toBeLessThan(BOG_RPM);
      expect(dropped.accel).toBeLessThan(0.15 * MAX_ACCEL);
    });

    it('revs the engine freely with the clutch in, and ties the revs to the tracks with it out', () => {
      const s = run(createTankDrive(), c(NEUTRAL, 0, 'clutch', 1), 0.1);
      run(s, c(2, 1, 'clutch', 1), 2);
      expect(s.rpm).toBeGreaterThan(MAX_RPM - 100);
      expect(s.speed).toBe(0);
    });
  });
});

describe('the hand throttle sets cruising revs (headset feedback, 31 October 2026)', () => {
  const t = (gear: Gear, accel: number, mode: GearboxMode, throttle: number, clutch = 0): DriverControls => ({
    ...c(gear, accel, mode, clutch),
    throttle,
  });

  it("with a Sherman's controls it drives the tank with the accelerator let go, at the speed its revs give in the gear", () => {
    const s = run(createTankDrive(), t(3, 0, 'stick', 0.5), 25);
    expect(s.gear).toBe(3);
    // Half open: half the range above idle, 1700 rpm.
    expect(s.rpm).toBeCloseTo(1700, -1);
    expect(s.speed).toBeCloseTo((1700 / MAX_RPM) * GEARS[3].top, 1);
    // With the Clutch: clutch in, 2nd, and the clutch let out slowly over 3 s.
    const k = run(createTankDrive(), t(2, 0, 'clutch', 0.5, 1), 0.5);
    for (let i = 0; i <= 180; i++) run(k, t(2, 0, 'clutch', 0.5, 1 - i / 180), DT);
    run(k, t(2, 0, 'clutch', 0.5), 20);
    expect(k.running).toBe(true);
    expect(k.rpm).toBeCloseTo(1700, -1);
    expect(k.speed).toBeCloseTo((1700 / MAX_RPM) * GEARS[2].top, 1);
  });

  it("the accelerator adds to it but can't take it below; lowering the hand throttle brings the revs down", () => {
    const s = run(createTankDrive(), t(3, 1, 'stick', 0.5), 25);
    expect(s.speed).toBeCloseTo(GEARS[3].top, 1);
    // The accelerator let go: back to the hand throttle's cruise, not to idle.
    run(s, t(3, 0, 'stick', 0.5), 20);
    expect(s.rpm).toBeCloseTo(1700, -1);
    // The hand throttle lowered: it slows to a creep at idle.
    run(s, t(3, 0, 'stick', 0, 0), 20);
    expect(s.rpm).toBeLessThan(1000);
  });

  it('wide open, it gives full revs; with the automatic box it only raises the revs and the tank stays put', () => {
    const s = run(createTankDrive(), t(NEUTRAL, 0, 'clutch', 1), 5);
    expect(s.rpm).toBeCloseTo(MAX_RPM, -1);
    const auto = run(createTankDrive(), t(NEUTRAL, 0, 'auto', 1), 5);
    expect(auto.rpm).toBeGreaterThan(MAX_RPM * 0.9);
    expect(auto.speed).toBe(0);
  });
});

describe('the governor eases the revs into the top (John, 28 November 2026)', () => {
  it('keeps all the pull until GOVERNOR_BAND rpm short of the target, then fades it to nothing at it', () => {
    const top = GEARS[1].top;
    const at = (rpm: number) => (rpm / MAX_RPM) * top;
    expect(governorShare(1, at(1000), top)).toBe(1);
    expect(governorShare(1, at(MAX_RPM - GOVERNOR_BAND), top)).toBe(1);
    expect(governorShare(1, at(MAX_RPM - GOVERNOR_BAND / 4), top)).toBeCloseTo(0.5, 6);
    expect(governorShare(1, top, top)).toBe(0);
    // Backing in reverse it works on the speeds' size; in neutral it does nothing.
    expect(governorShare(REVERSE, -at(MAX_RPM - GOVERNOR_BAND / 4) * (REVERSE_TOP / top), -REVERSE_TOP)).toBeCloseTo(0.5, 6);
    expect(governorShare(NEUTRAL, 0, 1)).toBe(1);
  });

  it("in 3rd at full throttle the pull fades over the last GOVERNOR_BAND rpm, and the tank still reaches the gear's top", () => {
    const s = createTankDrive();
    run(s, c(2, 1, 'stick'), 3);
    const third = c(3, 1, 'stick');
    const top = GEARS[3].top;
    const wheel = (st: TankDrive) => (st.speed / top) * MAX_RPM;
    let full = 0;
    let near = 0;
    let t = 0;
    let arrived = Infinity;
    run(s, third, 5, (st) => {
      t += DT;
      if (st.gear !== 3) return;
      const rpm = wheel(st);
      if (rpm > 2200 && rpm < MAX_RPM - GOVERNOR_BAND) full = Math.max(full, st.accel);
      if (rpm > MAX_RPM - 20 && rpm < MAX_RPM - 5) near = Math.max(near, st.accel);
      if (arrived === Infinity && rpm > MAX_RPM - 1) arrived = t;
    });
    expect(full).toBeCloseTo(MAX_ACCEL * GEAR_PULL[3], 2);
    // 20 rpm short of the top the pull is down to about a third (the square root of 20/150).
    expect(near).toBeLessThan(full * 0.45);
    expect(near).toBeGreaterThan(0);
    expect(arrived).toBeLessThan(4);
    expect(s.speed).toBeCloseTo(top, 3);
  });

  it('eases into the revs the hand throttle sets too, and holds them', () => {
    const s = createTankDrive();
    const controls = { ...c(2, 0, 'stick'), throttle: 0.5 };
    run(s, controls, 6);
    const held = s.rpm;
    expect(Math.abs(held - (MAX_RPM + 800) / 2)).toBeLessThan(15);
    run(s, controls, 1);
    expect(Math.abs(s.rpm - held)).toBeLessThan(2);
  });
});
