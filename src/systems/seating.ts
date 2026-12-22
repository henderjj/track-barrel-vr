import { otherSeat, type SeatId } from '../sim/cabin.js';
import { settings } from '../settings.js';

/**
 * Who sits where, for the systems that draw or drive a seat (SeatSystem
 * owns it; see docs/cabin.md). Kept in a module of its own so NetSystem
 * and SeatSystem can both read it without importing each other.
 */
export const seating = {
  /** This player's seat. */
  mine: settings.seat,
  /** The crewmate's seat, while there is a crewmate. */
  crew: otherSeat(settings.seat),
  /**
   * The AI crewmate sits in `crew` on this page (docs/ai-crewmate.md):
   * playing alone with the AI crewmate setting on. NetSystem sets it at the
   * start of each frame; joining a crew takes the AI out.
   */
  ai: false,
  /** Something on this page wants the other seat empty for now, the AI crewmate out of it: a training lesson (TrainingSystem). */
  aiOff: false,
  /** A crew drill is on alone (TrainingSystem, F4.5d): the AI crewmate takes the other seat whatever the AI crewmate setting says. */
  aiOn: false,
  /** HQ's pages are up and the crew isn't in the tank yet (StartScreenSystem sets it): the AI crewmate waits until MOUNT UP. */
  atHq: false,
  /** Someone sits in `crew`: a crewmate joined, or the AI crewmate (NetSystem sets it with `ai`). */
  crewHere: false,
  /** The turret's angle from facing forward, rad, positive to the left, as drawn on this page (TurretSystem sets it, F1.8). */
  turretYaw: 0,
  /** How fast the turret is traversing, rad/s (TurretSystem; the comfort vignette adds it for the gunner). */
  turretRate: 0,
  /**
   * Ask for a seat: taken at once when alone or before the crewmate is
   * aboard; in a crew, asking for the crewmate's seat asks them to swap,
   * and the host swaps both once both have asked. Set by SeatSystem.
   */
  ask: (_seat: SeatId): void => undefined,
  /**
   * A swap of seats waiting for a word (F1.2): 'asked' while this player's
   * ask waits for the crewmate's, 'offered' while the crewmate's waits for
   * this player's, 'none' otherwise.
   */
  swap: 'none' as 'none' | 'asked' | 'offered',
  /** How many times SeatSystem has put this player in a seat (so a system can wait for the next). */
  placements: 0,
  /** Put this player back in their seat, facing forward (the menu's Back in my seat). Set by SeatSystem. */
  reseat: (): void => undefined,
  /**
   * Set while a spike sits the player somewhere else (riding, S2; the
   * breech, S4): SeatSystem leaves the play space alone until it is
   * cleared, then puts the player back in their seat. Choosing a seat or
   * Back in my seat clears it.
   */
  away: false,
  /**
   * HQ is up (docs/game-menu.md "HQ outside the tank"): the player stands
   * outside the tank, off its front corner, while they pick a game.
   * StartScreenSystem sets it; SeatSystem moves the play space there and
   * back through a short fade, in VR only, and sets `outsideShown`.
   */
  outside: false,
  /** The play space stands outside the tank now (SeatSystem): NetSystem sends the crewmate this player sitting still in their seat. */
  outsideShown: false,
  /**
   * The convoy position (docs/convoy-seat.md): this player, as driver, wants
   * the seat raised to drive with their head out. ConvoySeatSystem sets it;
   * SeatSystem moves the seat to match through a fade and sets `convoyShown`.
   */
  convoy: false,
  /** The seat as this player sits in it now: raised or not (SeatSystem). */
  convoyShown: false,
  /** The crewmate, as driver, has their seat raised (their page's `convoy` event). */
  crewConvoy: false,
  /**
   * How dark a fall off the course's bridge has made the view, 0 (clear) to
   * 1 (black): DriveSystem sets it from the tank's fall (fallDark), on both
   * pages; SeatSystem darkens the whole view at least this much.
   */
  fallDark: 0,
  /**
   * How dark a map switch has made the view, 0 (clear) to 1 (black):
   * MapSystem sets it from its fade, on both pages, while it builds the new
   * map's ground behind it (docs/map-switching.md). SeatSystem darkens the
   * whole view, the cabin and the hands too, at least this much.
   */
  mapDark: 0,
  /**
   * An eye is at the gunsight's eyepiece, whatever the sight's draw mode
   * (SightSystem sets it): the gunner lays the gun blind, by feel, so the
   * gun's cranks help the hands find them (docs/turret.md "Laying blind").
   */
  atSight: false,
};

/** Whether the crewmate (a second player or the AI crewmate) sits in `seat`. */
export function crewIn(seat: SeatId): boolean {
  return seating.crewHere && seating.crew === seat;
}
