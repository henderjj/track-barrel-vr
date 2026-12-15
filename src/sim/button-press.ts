/**
 * When a press on a panel button counts (John, 2026-12-15: HQ's crewmate
 * button sometimes needed two trigger pulls).
 *
 * The pointer library's own `click` counts a press only when the trigger
 * is pressed and let go on the very same piece of the button (its
 * background, or one of its words) and within 0.8 s. Squeezing a trigger
 * tips the controller: at the menu's 1.4 m a degree moves the dot about
 * 2.5 cm, enough to slide off a word onto the card behind it, and the
 * press was lost. A button now counts a press as a PC does: pressed on it
 * and let go anywhere on it (any of its pieces), however long it was held.
 * Moving off the button before letting go still cancels it.
 *
 * One of these per button: it hears the pointer events that bubble up to
 * the button from any of its pieces.
 */
export class ButtonPress {
  /** The pointers pressing this button now. */
  private readonly down = new Set<number>();

  /** A pointer pressed on the button. Only the main button (the trigger, the mouse's left button) presses. */
  press(pointerId: number, button: number): void {
    if (button === 0) this.down.add(pointerId);
  }

  /** A pointer let go over the button: true if that finishes a press, which then counts once. */
  release(pointerId: number, button: number): boolean {
    if (button !== 0) return false;
    return this.down.delete(pointerId);
  }

  /** A pointer left the whole button, or its press was cancelled: its press no longer counts. */
  drop(pointerId: number): void {
    this.down.delete(pointerId);
  }

  /** Whether any pointer is pressing the button. */
  get pressed(): boolean {
    return this.down.size > 0;
  }
}
