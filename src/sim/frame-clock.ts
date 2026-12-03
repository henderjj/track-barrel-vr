/**
 * The game's own frame step, so its clocks don't depend on how IWSDK caps the
 * delta it hands to systems.
 *
 * IWSDK 1.2.0 caps every system's `delta` at 0.1 s (`MAX_FRAME_DELTA`, not
 * configurable), so that the first frame after the headset sleeps or the tab is
 * hidden doesn't carry the whole pause. On a headset (11 to 14 ms frames) that
 * changes nothing, but a frame between 0.1 s and the game's own caps (0.25 s for
 * the tank and the game clocks, 0.1 s for easing) then loses game time, while
 * network packets and the guest's jitter buffer go by `performance.now()`. The
 * guest carries the tank on at its speed past the newest packet, so a host whose
 * simulation runs slower than the wall clock is drawn overshooting and pulled
 * back (the CI software renderer runs 160 to 600 ms frames). Each system already
 * caps the step itself, as it did on 1.1.0, so this hands it the real one.
 *
 * The second argument IWSDK passes, `time`, is the uncapped elapsed time, so the
 * real step is the gap between two frames' `time`. A `delta` below the cap is
 * trusted as it is: it is the real step, or one IWSDK's ECS frame-stepping tool
 * (`ecs_step`) chose, whose `time` still goes by the wall clock. Only a `delta`
 * at the cap is replaced by the gap.
 *
 * Every system calls `frameDelta(delta, time)` at the top of `update()` and uses
 * the result in place of `delta` (test/frame-clock.test.ts checks they all do).
 * The first call in a frame works the step out and the rest get the same one,
 * so the order systems run in doesn't matter.
 */

/** The longest delta IWSDK 1.2.0 hands to systems (`MAX_FRAME_DELTA`), in seconds. */
export const IWSDK_DELTA_CAP = 0.1;

/** A delta this close below the cap counts as capped (float rounding). */
const CAP_SLACK = 1e-6;

export class FrameClock {
  /** `time` of the frame last worked out, in seconds; NaN before the first. */
  private lastTime = Number.NaN;
  /** The step handed out for that frame, in seconds. */
  private step = 0;

  /**
   * The real step for the frame IWSDK called with `delta` and `time` (both in
   * seconds). Calls with the same `time` get the same step.
   */
  frameDelta(delta: number, time: number): number {
    if (time === this.lastTime) return this.step;
    const gap = time - this.lastTime;
    this.lastTime = time;
    // First frame, a clock that went backwards or no usable gap: IWSDK's delta.
    this.step = delta >= IWSDK_DELTA_CAP - CAP_SLACK && gap > delta ? gap : delta;
    return this.step;
  }

  /** Forgets the last frame (tests). */
  reset(): void {
    this.lastTime = Number.NaN;
    this.step = 0;
  }
}

/** The page's one frame clock, shared by every system. */
export const frameClock = new FrameClock();

/**
 * The real step, in seconds, for this frame: IWSDK's `delta` when it is below
 * IWSDK's cap, otherwise the gap between this frame's `time` and the last.
 */
export function frameDelta(delta: number, time: number): number {
  return frameClock.frameDelta(delta, time);
}
