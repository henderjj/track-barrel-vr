/**
 * Small helpers the training path's courses share (docs/training.md): how a
 * step says which controller buttons it uses, a condition held for a while
 * (with how far through the wait it is, for the step's progress bar), and
 * how near a value is to a goal.
 *
 * Kept apart from the runner (src/sim/training.ts) so every course's file
 * can use them: like the courses, it takes only types from the runner, so
 * there is no cycle of imports.
 */

import type { Pad, PadHand, PadMove, StepMemory, StepPad } from './training.js';

/** A controller step: `hand`'s `pads` (lit on the picture), the way it moves, and in words. */
export function pad(hand: PadHand, pads: readonly Pad[], move: PadMove | undefined, words: string): StepPad {
  return { use: 'controller', hand, pads, move, words };
}

/** A fingertip step: the index finger off the trigger, pressing or flicking. */
export function finger(hand: PadHand, move: PadMove, words: string): StepPad {
  return { use: 'finger', hand, pads: [], move, words };
}

/** A step done by the head: a look, or leaning in to a sight. */
export function head(move: 'look' | 'lean', words: string): StepPad {
  return { use: 'head', hand: 'either', pads: [], move, words };
}

/** A call to the crewmate: said aloud, or from the field menu's Calls (Y). */
export function voice(words: string): StepPad {
  return { use: 'voice', hand: 'left', pads: ['y'], move: undefined, words };
}

/** Nothing to work: wait and watch. */
export function watch(words: string): StepPad {
  return { use: 'watch', hand: 'either', pads: [], move: undefined, words };
}

/**
 * Whether `now` has held true for `seconds`: the step's memory keeps since
 * when, and how far through the wait it is (its `hold`, for the progress
 * bar); false starts it over.
 */
export function held(now: boolean, m: StepMemory, t: number, seconds: number): boolean {
  m.holds = true;
  if (!now) {
    m.since = -1;
    m.hold = 0;
    return false;
  }
  if (m.since < 0) m.since = t;
  m.hold = seconds > 0 ? Math.min(1, (t - m.since) / seconds) : 1;
  return t - m.since >= seconds;
}

/**
 * Like `held`, but only once `now` has been false since the step began. For
 * a step that asks for what the last step left the player doing (an eye at
 * the sight, a look at the card): they can't read the board from there, so
 * it waits until they have looked away to read it, then back.
 */
export function heldAfresh(now: boolean, m: StepMemory, t: number, seconds: number): boolean {
  if (!now) m.lapsed = true;
  if (!m.lapsed) {
    m.holds = true;
    m.hold = 0;
    return false;
  }
  return held(now, m, t, seconds);
}

/** `x` kept between 0 and 1. */
export function unit(x: number): number {
  return x <= 0 || Number.isNaN(x) ? 0 : x >= 1 ? 1 : x;
}

/**
 * How near an error is to done, 0 to 1: 0 at `far` or beyond, 1 at `near`
 * or within (a lay `far` mils off filling to `near`).
 */
export function closeness(error: number, near: number, far: number): number {
  if (Number.isNaN(error)) return 0;
  return unit((far - Math.abs(error)) / (far - near));
}
