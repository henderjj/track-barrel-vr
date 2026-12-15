import { describe, expect, it } from 'vitest';
import { ButtonPress } from '../src/sim/button-press.js';

describe('a press on a panel button', () => {
  it('counts once when pressed and let go on the button, however long it was held', () => {
    const press = new ButtonPress();
    press.press(1, 0);
    expect(press.pressed).toBe(true);
    expect(press.release(1, 0)).toBe(true);
    expect(press.release(1, 0)).toBe(false);
    expect(press.pressed).toBe(false);
  });

  it("doesn't count a release that wasn't pressed on the button (pressed elsewhere, then moved onto it)", () => {
    const press = new ButtonPress();
    expect(press.release(1, 0)).toBe(false);
  });

  it('is cancelled by moving off the whole button before letting go', () => {
    const press = new ButtonPress();
    press.press(1, 0);
    press.drop(1);
    expect(press.release(1, 0)).toBe(false);
  });

  it("keeps each controller's press apart", () => {
    const press = new ButtonPress();
    press.press(1, 0);
    expect(press.release(2, 0)).toBe(false);
    press.drop(2);
    expect(press.release(1, 0)).toBe(true);
  });

  it('takes only the main button (trigger, left mouse button)', () => {
    const press = new ButtonPress();
    press.press(1, 2);
    expect(press.release(1, 2)).toBe(false);
    press.press(1, 0);
    expect(press.release(1, 2)).toBe(false);
    expect(press.release(1, 0)).toBe(true);
  });
});
