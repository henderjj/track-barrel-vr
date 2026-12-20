import { describe, expect, it } from 'vitest';
import {
  hoverBuzz,
  pointerLook,
  RETICLE_ANGLE,
  RETICLE_IDLE,
  RETICLE_MAX,
  RETICLE_MIN,
  RETICLE_PRESSED,
  reticleRadius,
} from '../src/sim/menu-pointer.js';

describe('the controller pointer on the panels', () => {
  const on = { immersive: true, connected: true, rayEnabled: true, activeKind: 'ray', hit: true, panelShown: true } as const;

  it('draws the beam and reticle on a hit, and a short beam while a panel is open and missed', () => {
    expect(pointerLook(on)).toBe('hit');
    expect(pointerLook({ ...on, hit: false })).toBe('search');
    expect(pointerLook({ ...on, activeKind: null })).toBe('hit');
  });

  it('draws nothing outside VR, without a controller, with the ray off, or with no panel to find', () => {
    expect(pointerLook({ ...on, immersive: false })).toBe('off');
    expect(pointerLook({ ...on, connected: false })).toBe('off');
    expect(pointerLook({ ...on, rayEnabled: false })).toBe('off');
    expect(pointerLook({ ...on, hit: false, panelShown: false })).toBe('off');
  });

  it('stands aside while the hand grabs or touches something near', () => {
    expect(pointerLook({ ...on, activeKind: 'grab' })).toBe('off');
    expect(pointerLook({ ...on, activeKind: 'touch' })).toBe('off');
  });

  it('keeps the reticle the same size to the eye, within limits', () => {
    expect(reticleRadius(1.3, false, true)).toBeCloseTo(1.3 * RETICLE_ANGLE);
    expect(reticleRadius(2.6, false, true) / reticleRadius(1.3, false, true)).toBeCloseTo(2);
    expect(reticleRadius(0.01, false, true)).toBe(RETICLE_MIN);
    expect(reticleRadius(100, false, true)).toBe(RETICLE_MAX);
    // About a degree across at the menu's 1.3 m: easy to see, smaller than a button (36 px, about 6 cm there).
    const degrees = (2 * Math.atan(reticleRadius(1.3, false, true) / 1.3) * 180) / Math.PI;
    expect(degrees).toBeGreaterThan(0.8);
    expect(degrees).toBeLessThan(1.5);
  });

  it('shrinks the reticle while pressing and over the background', () => {
    const full = reticleRadius(1.3, false, true);
    expect(reticleRadius(1.3, true, true)).toBeCloseTo(full * RETICLE_PRESSED);
    expect(reticleRadius(1.3, false, false)).toBeCloseTo(full * RETICLE_IDLE);
  });

  it('buzzes on moving onto a new button, not on staying or moving off', () => {
    expect(hoverBuzz(null, 'a')).toBe(true);
    expect(hoverBuzz('a', 'b')).toBe(true);
    expect(hoverBuzz('a', 'a')).toBe(false);
    expect(hoverBuzz('a', null)).toBe(false);
  });
});
