import { describe, expect, it } from 'vitest';
import { Calibration, STILL_SECONDS, STILL_SPREAD } from '../src/sim/calibration.js';

/** Feed `seconds` of head heights from `y(t)` at 90 Hz; returns whether the eyes were taken. */
function hold(cal: Calibration, y: (t: number) => number, seconds: number): boolean {
  let taken = false;
  for (let t = 0; t < seconds; t += 1 / 90) {
    taken = cal.pushHead(y(t), 1 / 90) || taken;
  }
  return taken;
}

describe('calibration: eye height', () => {
  it('takes the head\'s height once it has held still, and is done (no reach step since 5 December 2026)', () => {
    const cal = new Calibration();
    cal.start();
    expect(hold(cal, () => 1.18, STILL_SECONDS - 0.2)).toBe(false);
    expect(cal.step).toBe('eyes');
    expect(hold(cal, () => 1.18, 0.3)).toBe(true);
    expect(cal.eye).toBeCloseTo(1.18, 6);
    expect(cal.step).toBe('done');
  });

  it('averages a small sway, and starts again after a real move', () => {
    const cal = new Calibration();
    cal.start();
    // Settling into the chair: 10 cm lower after half a second.
    hold(cal, (t) => (t < 0.5 ? 1.3 : 1.2), 0.6);
    expect(cal.step).toBe('eyes');
    hold(cal, (t) => 1.2 + (STILL_SPREAD / 3) * Math.sin(t * 6), STILL_SECONDS + 0.1);
    expect(cal.step).toBe('done');
    expect(cal.eye).toBeCloseTo(1.2, 2);
  });

  it('ignores a headset lying on the floor or lost', () => {
    const cal = new Calibration();
    cal.start();
    hold(cal, () => 0.05, 3);
    hold(cal, () => Number.NaN, 3);
    expect(cal.step).toBe('eyes');
    expect(cal.eye).toBeNaN();
  });

  it('takes a standing player\'s eyes the same way', () => {
    const cal = new Calibration();
    cal.start();
    hold(cal, () => 1.68, STILL_SECONDS + 0.1);
    expect(cal.eye).toBeCloseTo(1.68, 6);
  });
});

describe('calibration: skipping', () => {
  it('skips the eye step to done, keeping eyes taken before', () => {
    const cal = new Calibration();
    cal.start();
    hold(cal, () => 1.2, STILL_SECONDS + 0.1);
    expect(cal.step).toBe('done');
    cal.start();
    expect(cal.step).toBe('eyes');
    cal.skip();
    expect(cal.step).toBe('done');
    expect(cal.eye).toBeCloseTo(1.2, 6);
  });
});
