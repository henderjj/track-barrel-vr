/**
 * Seat calibration (F1.2, docs/seat-choice.md): a short step as the player
 * starts in VR that records how high their eyes are as they play.
 * Engine-free, so it can be unit tested; CalibrationSystem feeds it the head
 * each frame and shows the sign.
 *
 * Eyes: "sit back (or stand) as you'll play and look ahead". Once the head
 * has held still for `STILL_SECONDS`, its average height in the play space is
 * the player's eye height, and the body-height system puts it on the seat's
 * eye point (src/sim/body-height.ts).
 *
 * It can be skipped, which leaves the body-height system on its running
 * measure (the highest the head has been). A second step that measured the
 * arms' reach was dropped on 5 December 2026: nothing used it (John).
 */

/** How long the head must hold still for its height to be taken, s. */
export const STILL_SECONDS = 1.5;
/** Most the head may move up or down while holding still, m. */
export const STILL_SPREAD = 0.03;
/** Eye heights outside this band aren't taken (headset off, on the floor, or a bad floor), m. */
export const MIN_EYE = 0.7;
export const MAX_EYE = 2.3;
/** Where the calibration is: not running, waiting for still eyes, or just finished. */
export type CalibrationStep = 'off' | 'eyes' | 'done';

export class Calibration {
  step: CalibrationStep = 'off';
  /** The eye height taken, in the play space, m (NaN until taken). */
  eye = Number.NaN;
  /** Seconds the head has held still so far. */
  still = 0;
  private low = Number.NaN;
  private high = Number.NaN;
  private sum = 0;
  private weight = 0;

  /** Start again from the eye step; what was taken before stays until a new value is. */
  start(): void {
    this.step = 'eyes';
    this.restartStill();
  }

  /** Give up on the eye step: it finishes without taking the eyes. */
  skip(): void {
    if (this.step === 'eyes') {
      this.step = 'done';
    }
  }

  /** How far through holding still, 0 to 1. */
  get progress(): number {
    return Math.min(1, this.still / STILL_SECONDS);
  }

  /**
   * Add the head's height in the play space (m), `dt` seconds after the last.
   * Returns true on the frame the eye height is taken.
   */
  pushHead(headY: number, dt: number): boolean {
    if (this.step !== 'eyes') {
      return false;
    }
    if (!(headY > MIN_EYE && headY < MAX_EYE)) {
      this.restartStill();
      return false;
    }
    const low = Number.isNaN(this.low) ? headY : Math.min(this.low, headY);
    const high = Number.isNaN(this.high) ? headY : Math.max(this.high, headY);
    if (high - low > STILL_SPREAD) {
      // Moved: start holding still again from here.
      this.restartStill();
      this.low = headY;
      this.high = headY;
    } else {
      this.low = low;
      this.high = high;
    }
    this.sum += headY * dt;
    this.weight += dt;
    this.still += dt;
    if (this.still < STILL_SECONDS) {
      return false;
    }
    this.eye = this.sum / this.weight;
    this.step = 'done';
    return true;
  }

  private restartStill(): void {
    this.still = 0;
    this.low = Number.NaN;
    this.high = Number.NaN;
    this.sum = 0;
    this.weight = 0;
  }
}
