/**
 * The AI crewmate driving the crew's tank to its team's jobs in an AI fight
 * (capture the flag, a skirmish; docs/ai-driver-jobs.md): what each job is
 * called on the menu's Calls line, and how a road-graph trip becomes the
 * driver's legs. The brain gives the crew's tank its jobs as it gives an AI
 * tank's (src/sim/team-ai.ts, `BrainTank.jobs`); CrewBotSystem drives them
 * with the practice crewmate's driver (BotDriver, src/sim/crew-bot.ts).
 * Engine-free.
 */

import { type BotDriver, GOTO_KMH, type TankView } from './crew-bot.js';
import type { Trip } from './road-graph.js';
import { TANK_AI } from './tank-ai.js';
import type { Job, JobKind } from './team-ai.js';

/** What the crewmate says it is doing on each job (the menu's Calls line, "AI crewmate: going for their flag"). */
export const JOB_WORDS: Readonly<Record<JobKind, string>> = {
  none: 'waiting for a job',
  hold: 'holding',
  advance: 'advancing to a forward position',
  attack: 'attacking their farm',
  support: 'supporting an ally',
  follow: 'following',
  take: 'going for their flag',
  defend: 'defending our flag',
  carry: 'taking their flag home',
  chase: 'chasing their carrier',
  recover: 'going to the dropped flag',
  escort: 'escorting our carrier',
  hunt: 'hunting a tank',
  regroup: 'waiting for the others to come up',
};

/** A carrier plans its way home again this often, s, as the enemy its team knows of moves: as an AI carrier does. */
export const CARRY_REPLAN = TANK_AI.carryReplan;

/**
 * A trip's points as the driver's path and each leg's speed, km/h (into
 * `path` and `kmh`, emptied first); the place itself if the trip is empty
 * (no road graph), at `kmh0`. Returns how many legs.
 */
export function tripLegs(trip: Readonly<Trip>, x: number, z: number, kmh0: number, path: [number, number][], kmh: number[]): number {
  path.length = 0;
  kmh.length = 0;
  for (let k = 0; k < trip.count; k++) {
    path.push([trip.x[k], trip.z[k]]);
    kmh.push(trip.speed[k] * 3.6);
  }
  if (path.length === 0) {
    path.push([x, z]);
    kmh.push(kmh0);
  }
  return path.length;
}

/**
 * The crewmate driver's side of the brain's jobs: whether it is under an
 * order of the commander's, and the job it drives to, its trip planned by
 * `plan` (the fight's road graph) and driven by `driver`. Its page tells it
 * each frame whether an AI fight is on, whether the crew's tank carries
 * their flag, how many times the tank has been put somewhere new, and the
 * job the brain gave it (null: none, or it isn't taking jobs).
 *
 * - A driving call or a spot on the map is an order (`order()`): it does
 *   that and takes no jobs till "As you were" (`asYouWere()`), the tank is
 *   put somewhere new while a fight is on (a new tank, a match starting),
 *   or the crew's tank takes their flag (the commander's "Driver, take us
 *   home!").
 * - On a job it plans the trip when the brain moves the job (a new key),
 *   and a carrier plans again every CARRY_REPLAN s; it halts at the place
 *   facing the job's way.
 */
export class JobDriver {
  ordered = false;
  /** On a job this frame. */
  onJob = false;
  private key = -1;
  private replanIn = 0;
  private wasCarrying = false;
  private placements = -1;
  private readonly path: [number, number][] = [];
  private readonly kmh: number[] = [];

  constructor(
    private readonly driver: BotDriver,
    private readonly trip: Trip,
  ) {}

  /** The commander gave the driver an order (a driving call, a spot on the map). */
  order(): void {
    this.ordered = true;
  }

  /** "As you were": back to the brain's jobs. */
  asYouWere(): void {
    this.ordered = false;
    this.key = -1;
  }

  /**
   * This frame's news, before `step`: whether an AI fight is on, whether the
   * crew's tank carries their flag, how many times the tank has been put
   * somewhere new and the way it now faces. Returns whether it takes the
   * brain's jobs this frame.
   */
  news(fight: boolean, carrying: boolean, placements: number, heading: number): boolean {
    if (placements !== this.placements) {
      if (this.placements >= 0) {
        this.driver.placed(heading);
        this.key = -1;
        if (fight) this.ordered = false;
      }
      this.placements = placements;
    }
    if (carrying && !this.wasCarrying) this.ordered = false;
    this.wasCarrying = carrying;
    return fight && !this.ordered;
  }

  /** Drive to `job` (null: no job) with the tank as `tank` says; `plan` fills the trip to it. */
  step(dt: number, job: Readonly<Job> | null, tank: Readonly<TankView>, plan: (out: Trip) => number): void {
    this.onJob = false;
    if (this.ordered || job === null) {
      // Its jobs ended (the match over): halted where it was going. An order stands.
      if (this.key >= 0 && !this.ordered) this.driver.call('halt', tank.heading);
      this.key = -1;
      return;
    }
    this.onJob = true;
    this.replanIn -= dt;
    if (job.key === this.key && !(job.kind === 'carry' && this.replanIn <= 0)) return;
    this.key = job.key;
    this.replanIn = CARRY_REPLAN;
    if (job.kind === 'none') {
      this.driver.call('halt', tank.heading);
      return;
    }
    plan(this.trip);
    tripLegs(this.trip, job.x, job.z, GOTO_KMH, this.path, this.kmh);
    this.driver.goTo(this.path, JOB_WORDS[job.kind], tank, this.kmh, job.heading);
  }

  /** The menu's line on a job, else null. */
  line(): string | null {
    if (!this.onJob) return null;
    if (this.driver.steady) return 'holding steady: the gun is ready';
    if (this.driver.cooling) return 'halted to let the engine cool';
    return this.driver.there ? `${this.driver.gotoLabel}: there` : this.driver.gotoLabel;
  }
}
