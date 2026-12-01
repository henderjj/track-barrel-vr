/**
 * The controller pointer drawn for the game's panels (the start screen and
 * the game menu; docs/menu-pointer.md): a beam from the controller to the
 * point it hits on the panel, and a reticle there, both drawn over the panel.
 *
 * IWSDK's own ray is a 25 cm stub that fades out long before a panel 1.3 m
 * away, drawn under the panel (which is drawn over the world so the tank's
 * insides never cut through it), and its cursor is a white dot that is lost
 * on the light panel and hidden by the cabin's walls in front of it. The
 * numbers here follow the common VR menu practice: the ray reaches the hit
 * point, a reticle of a fixed angular size marks it, it shows what can be
 * pressed and when it is, and a light buzz marks moving onto a new button.
 */

/** The beam's radius at the controller and at its far end, m. */
export const BEAM_RADIUS = 0.0016;
export const BEAM_TIP_RADIUS = 0.0009;
/** The beam fades in over this much of its length from the controller, m, so it doesn't start as a hard edge in the glove. */
export const BEAM_FADE_IN = 0.04;
/** The beam's opacity at the controller, and at the far end when it hits a panel (it reaches the reticle) and when it doesn't (it fades out). */
export const BEAM_OPACITY = 0.9;
export const BEAM_END_ON_HIT = 0.55;
export const BEAM_END_ON_MISS = 0;
/** How far the beam reaches while a panel is open but the ray misses it, m: enough to see where it points. */
export const BEAM_SEARCH_LENGTH = 0.6;

/** The reticle's outer radius as a fraction of its distance from the eye: 0.01 is about 1.1° across, 2.6 cm at the menu's 1.3 m. */
export const RETICLE_ANGLE = 0.01;
/** Its outer radius is never smaller or larger than these, m. */
export const RETICLE_MIN = 0.004;
export const RETICLE_MAX = 0.03;
/** The reticle shrinks to this while the trigger is held, and to this over the panel's background (nothing to press there). */
export const RETICLE_PRESSED = 0.8;
export const RETICLE_IDLE = 0.7;
/** How far the reticle stands off the panel towards the eye, m (it is drawn over the panel anyway; this keeps it off any trim). */
export const RETICLE_LIFT = 0.002;

/** The buzz for moving onto a new button, and for pressing one: [intensity 0..1, ms]. Short and light, as a menu's should be. */
export const HOVER_BUZZ = [0.25, 12] as const;
export const PRESS_BUZZ = [0.5, 22] as const;

/** What the pointer draws for one hand this frame. */
export type PointerLook = 'off' | 'search' | 'hit';

/**
 * What to draw for one hand: nothing (not in VR, no controller, the ray
 * turned off, or the hand busy with a near grab or touch), a short beam
 * fading out while a panel is open but the ray misses it, or the beam to the
 * hit point and the reticle.
 */
export function pointerLook(o: {
  immersive: boolean;
  connected: boolean;
  rayEnabled: boolean;
  /** The kind of pointer IWSDK has picked for the hand ('ray', 'grab', 'touch'), or null for none yet. */
  activeKind: string | null;
  hit: boolean;
  panelShown: boolean;
}): PointerLook {
  if (!o.immersive || !o.connected || !o.rayEnabled) return 'off';
  if (o.activeKind !== null && o.activeKind !== 'ray') return 'off';
  if (o.hit) return 'hit';
  return o.panelShown ? 'search' : 'off';
}

/** The reticle's outer radius, m, `eyeDistance` m from the eye: a fixed angular size, smaller while pressed or over nothing to press. */
export function reticleRadius(eyeDistance: number, pressed: boolean, pressable: boolean): number {
  const base = Math.min(RETICLE_MAX, Math.max(RETICLE_MIN, eyeDistance * RETICLE_ANGLE));
  return base * (pressed ? RETICLE_PRESSED : pressable ? 1 : RETICLE_IDLE);
}

/** Whether moving from button `was` to `now` (null for none) earns the hover buzz: onto a new one, not off one. */
export function hoverBuzz<T>(was: T | null, now: T | null): boolean {
  return now !== null && now !== was;
}
