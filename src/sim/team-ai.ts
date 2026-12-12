/**
 * The team's brain (F5.20, docs/tank-ai.md; the plan is docs/ctf-plan.md,
 * "AI options"): one for each team, asked every TEAM_AI.every seconds,
 * gives each of the team's AI tanks a job by utility. Each job a tank could
 * take gets a score from how near it is and how much the team needs it,
 * and the tanks are given their best in turn, each choice changing what the
 * team still needs (a position taken is taken; one holder is enough).
 *
 * Jobs (F5.20; capture the flag adds its flag jobs in F5.22):
 *
 * - **hold**: a fighting position near home, facing out.
 * - **advance**: a forward position, the team's own nearest the middle.
 * - **attack**: on towards the other team's home, by its positions, when
 *   the forward line has been quiet too long (so a fight never stalls).
 * - **support**: to a friend who is fighting, when this tank isn't.
 * - **follow**: (allies only) the crew's wedge when the crew has driven
 *   out in front, so the players are never alone up there.
 *
 * The brain can't order the players' tank, but it counts it: a crew far
 * forward draws a follower. A tank's job is read by its behaviour tree
 * (src/sim/tank-ai.ts) as its lowest branch: fighting, staying alive and
 * the commander's orders (F5.23) all come first. Engine-free; allocates
 * nothing once made.
 */

import type { MapPosition } from './maps/map-def.js';
import { wedgePlace } from './units.js';

/**
 * What a tank has been given to do. Capture the flag's (F5.22): `take` their
 * flag, `defend` ours from a position near it, `carry` their flag home,
 * `chase` the enemy carrying ours, `recover` a dropped flag (ours to return
 * it, theirs to pick it up), `escort` our carrier.
 */
export type JobKind = 'none' | 'hold' | 'advance' | 'attack' | 'support' | 'follow' | 'take' | 'defend' | 'carry' | 'chase' | 'recover' | 'escort' | 'hunt' | 'assault';

/**
 * A tank's personality in capture the flag (experiment, thread "Try AI tank
 * personalities in team mixes"): `steady` is the brain as it was; a
 * `hunter` goes after enemy tanks its team knows of, never defends or
 * escorts, and doesn't back off from unseen fire; a `defender` stays near
 * home (defends, and chases or returns only near it), uses cover further
 * out and backs off longer; a `runner` goes for flags, never defends,
 * doesn't wait for the others at its lane's post and doesn't halt to fight
 * on the way, firing on the move.
 */
export type Persona = 'steady' | 'hunter' | 'defender' | 'runner' | 'attacker';

/** A team's mix by its letters, one a tank in slot order: S steady, H hunter, D defender, R runner, A attacker (steady that never defends; the outnumbered-defence test), others steady. */
export function parseMix(mix: string): Persona[] {
  const out: Persona[] = [];
  for (const ch of mix.toUpperCase()) out.push(ch === 'H' ? 'hunter' : ch === 'D' ? 'defender' : ch === 'R' ? 'runner' : ch === 'A' ? 'attacker' : 'steady');
  return out;
}

/** The personalities' numbers. */
export const PERSONA = {
  /** How much nearer (−) or further (+) a flag job's place looks to each, m (the brain gives the nearest free tank each job). */
  lean: { steady: {}, hunter: { chase: -250 }, defender: { defend: -2000 }, runner: { recover: -250, chase: 250, escort: 250 }, attacker: {} } as Readonly<
    Record<Persona, Readonly<Partial<Record<JobKind, number>>>>
  >,
  /** Jobs each never takes. */
  never: { steady: {}, hunter: { defend: true, escort: true }, defender: {}, runner: { defend: true }, attacker: { defend: true } } as Readonly<Record<Persona, Readonly<Partial<Record<JobKind, boolean>>>>>,
  /** At most this many defend a team (one more at 5 a side): a defender past it plays as steady. 0: no cap. */
  maxDefenders: 1,
  /** A defender takes no job further than this from home, m. */
  defenderReach: 450,
  /** A hunter goes after a known enemy tank within this, m (none: it takes the flag as the rest). */
  huntRange: 900,
} as const;

export interface Job {
  kind: JobKind;
  /** Where to go, and the way to face there, rad (0 north, + left, as MapPosition). */
  x: number;
  z: number;
  heading: number;
  /** The map position it is going to (-1 none). */
  pos: number;
  /** Changes whenever the place does: the tank plans its trip again. */
  key: number;
}

export function noJob(): Job {
  return { kind: 'none', x: 0, z: 0, heading: 0, pos: -1, key: 0 };
}

/** What the brain reads of a tank. */
export interface BrainTank {
  team: 0 | 1;
  /** Driven by the AI (false: the players' tank, which the brain counts but can't order). */
  ai: boolean;
  present: boolean;
  alive: boolean;
  immobile: boolean;
  x: number;
  z: number;
  heading: number;
  speed: number;
  /** It has an enemy (laying on it or laid). */
  tracking: boolean;
  job: Job;
  /** Its slot in the crew's wedge, if it follows. */
  slot: number;
  /** It carries the other team's flag (F5.22). */
  carrying?: boolean;
  /** Its personality (capture the flag; steady if left out). */
  persona?: Persona;
  /** The other team knows of it (any of its tanks has it spotted enough). */
  known?: boolean;
}

/**
 * Capture the flag's flags as a brain plans round them (F5.22,
 * src/sim/ctf.ts), each by its team: where it is now, where its home is,
 * whether it is there, and which tank carries it (its index in the tanks,
 * -1 none). Neither home nor carried: dropped where it is.
 */
export interface BrainFlags {
  x: [number, number];
  z: [number, number];
  homeX: [number, number];
  homeZ: [number, number];
  home: [boolean, boolean];
  carrier: [number, number];
}

/** What a mode asks of a team: hold at home, go and meet the enemy, or play capture the flag (F5.22). */
export type Stance = 'hold' | 'meet' | 'ctf';

/** The brain's numbers. */
export const TEAM_AI = {
  /** It thinks this often, s. */
  every: 2,
  /** Positions within this of home are home's, m. */
  homeReach: 320,
  /** Meeting this long, s, and quiet (no enemy in any of its tanks' sights) this long, s: the team attacks. */
  meetFirst: 110,
  quietAttack: 45,
  /** A friend fighting further than this away is worth going to, m (nearer, it is already supported). */
  supportFrom: 150,
  /** The crew this far ahead of the team's forward line draws a follower, m. */
  crewAhead: 120,
  /** Scores: what each job is worth before distance. */
  hold: 0.4,
  advance: 1,
  attack: 1.2,
  support: 1.1,
  follow: 1.1,
  /** What a kilometre's drive takes off a score. */
  perKm: 0.6,
  /** A team of this many or more keeps one tank holding home while it meets the enemy. */
  keepHome: 4,
  /** An attacker this near the enemy's home has found it: it hunts the nearest enemy left, m. */
  homeSwept: 120,
  /** A hunter's goal follows its quarry once it has moved this far, m. */
  huntMoved: 60,
  /** Capture the flag (F5.22): tanks sent after the enemy carrying our flag, to a dropped flag of ours, to one of theirs, and with our carrier. */
  chasers: 2,
  returners: 1,
  pickers: 2,
  escorts: 1,
  /** Defenders kept at home: one in a team of this many or more, and one more in a team of `keepHome` or more while the crew is out past the middle. */
  defendFrom: 3,
  /** An escort's place: this far behind the carrier and to its side, m; a chaser's or escort's goal follows once it is this far off, m. */
  escortBack: 40,
  escortSide: 20,
  follows: 40,
  /** A lane's post is a position within this of the middle, m; a taker within `laneReached` m of its post's line goes on to the flag. */
  laneBand: 260,
  laneReached: 30,
  /** Takers at their posts go in together once all are there, or after the first has waited this long, s. */
  pushAfter: 40,
  /** A tank already on a flag job keeps it unless another is this much nearer, m. */
  keepJob: 150,
} as const;

/**
 * Capture the flag's assault (experiment, thread "Try AI tank personalities
 * in team mixes"): once the takers are at their lanes' posts, rather than
 * all driving straight in, they first close to overwatch spots `range` m
 * from the flag, one a lane (so from different sides), and halt there to
 * fight what defends the farm. They go in for the flag once they have
 * watched `minFor` s and the team knows of no enemy tank within `clear` m
 * of it, or after `maxFor` s. Runners
 * skip it. Off: the old straight push.
 */
export const ASSAULT = {
  on: false,
  range: 380,
  clear: 300,
  /** They watch from there at least this long, s (a farm's defenders are seldom known before), and at most `maxFor`. */
  minFor: 20,
  maxFor: 60,
  /** A taker within this of its spot is there, m; and the assault goes in after this long however it went, s. */
  there: 30,
  longest: 150,
  /** An overwatch spot moves to a fighting position within this of it, m (cover). */
  snap: 100,
};

/**
 * Going in together (experiment, outnumbered defence): once the takers push,
 * one more than `spread` m nearer the flag than the furthest of them halts
 * till the others come up level, so they reach the farm together from their
 * lanes rather than one by one. Not within `near` m of the flag (it is in).
 */
export const CONVERGE = { on: false, spread: 60, near: 150 };

/** One team's brain. */
export class TeamBrain {
  /** Since the team last had an enemy in a tank's sight, s. */
  quietFor = 0;
  /** Since the team was told to meet, s. */
  meetingFor = 0;
  /** Attacking: the forward line went quiet. */
  attacking = false;
  /** Thinks next in, s. */
  thinkIn: number;
  private key = 1;
  /** The job think() is choosing for a tank, and its score. */
  private best: JobKind = 'hold';
  private bestScore = -Infinity;
  /** The middle between the homes. */
  private readonly mid: [number, number] = [0, 0];
  private readonly taken: Uint8Array;
  private readonly place: [number, number] = [0, 0];
  private readonly order: Int8Array;
  private readonly score: Float32Array;
  /** Capture the flag: which of the tanks (by index) have a job this think. */
  private readonly given = new Uint8Array(32);
  private readonly ctfHome: [number, number] = [0, 0];
  /** Capture the flag's lanes: the middle, left and right posts (positions' indices, -1 none). */
  readonly lanes = new Int16Array(3).fill(-1);
  private lanesFound = false;
  /** Capture the flag: the takers are going in together; they have waited at their posts this long, s. */
  pushing = false;
  gathering = 0;
  /** Capture the flag: the takers are clearing the farm from their overwatch spots (ASSAULT), this long, s. */
  assaulting = false;
  assaultFor = 0;
  assaultAll = 0;
  private readonly overwatch = new Int16Array(3).fill(-2);
  private readonly ctfAway: [number, number] = [0, 0];

  constructor(
    readonly team: 0 | 1,
    private readonly positions: readonly MapPosition[],
    /** Where each team's home is (its flag, or its start), world x and z. */
    private readonly homes: readonly (readonly [number, number])[],
    maxTanks: number,
    offset = 0,
  ) {
    this.taken = new Uint8Array(positions.length);
    this.order = new Int8Array(maxTanks);
    this.score = new Float32Array(maxTanks);
    this.thinkIn = offset;
  }

  /** Everything afresh: nobody has a job, nothing has happened. */
  reset(): void {
    this.quietFor = 0;
    this.meetingFor = 0;
    this.attacking = false;
    this.pushing = false;
    this.gathering = 0;
    this.assaulting = false;
    this.assaultFor = 0;
  }

  /** The time passes: whether any of the team has an enemy. */
  watch(dt: number, tanks: readonly BrainTank[], stance: Stance): void {
    let contact = false;
    for (const t of tanks) if (t.team === this.team && t.present && t.alive && t.tracking) contact = true;
    this.quietFor = contact ? 0 : this.quietFor + dt;
    this.meetingFor = stance === 'meet' ? this.meetingFor + dt : 0;
    if (stance !== 'meet') this.attacking = false;
    else if (!this.attacking && this.meetingFor > TEAM_AI.meetFirst && this.quietFor > TEAM_AI.quietAttack) this.attacking = true;
  }

  /**
   * Give each of the team's AI tanks its job. `crew` is the players' tank's
   * index among `tanks` (-1 none); allies may follow it.
   */
  think(tanks: BrainTank[], stance: Stance, crew: number, flags: Readonly<BrainFlags> | null = null): void {
    this.taken.fill(0);
    if (stance === 'ctf' && flags) {
      this.thinkFlags(tanks, crew, flags);
      return;
    }
    const home = this.homes[this.team];
    const away = this.homes[1 - this.team];
    this.mid[0] = (home[0] + away[0]) / 2;
    this.mid[1] = (home[1] + away[1]) / 2;
    // Who is fighting, and where the team's forward line is (its tanks' furthest from home).
    let ahead = 0;
    for (const t of tanks) {
      if (t.team !== this.team || !t.present || !t.alive || !t.ai) continue;
      ahead = Math.max(ahead, along(t.x, t.z, home, away));
    }
    const crewTank = crew >= 0 ? tanks[crew] : null;
    const crewForward = crewTank && crewTank.present && crewTank.alive && along(crewTank.x, crewTank.z, home, away) > ahead + TEAM_AI.crewAhead && stance === 'meet';
    // The tanks in order, nearest home first, so a holder is the one at home.
    let n = 0;
    for (let i = 0; i < tanks.length && n < this.order.length; i++) {
      const t = tanks[i];
      if (t.team !== this.team || !t.present || !t.alive || !t.ai) continue;
      this.order[n] = i;
      this.score[n] = along(t.x, t.z, home, away);
      n++;
    }
    for (let a = 1; a < n; a++) {
      for (let b = a; b > 0 && this.score[b] < this.score[b - 1]; b--) {
        const s = this.score[b];
        this.score[b] = this.score[b - 1];
        this.score[b - 1] = s;
        const o = this.order[b];
        this.order[b] = this.order[b - 1];
        this.order[b - 1] = o;
      }
    }
    const size = n + (crewTank ? 1 : 0);
    let holders = 0;
    let followers = 0;
    // Keep what positions are already held, so a tank isn't moved off one for nothing.
    for (let k = 0; k < n; k++) {
      const t = tanks[this.order[k]];
      if (t.job.pos >= 0 && t.job.kind !== 'follow') this.taken[t.job.pos] = 1;
    }
    for (let k = 0; k < n; k++) {
      const t = tanks[this.order[k]];
      if (t.immobile) {
        this.give(t, 'hold', t.x, t.z, t.heading, -1);
        continue;
      }
      if (t.job.pos >= 0) this.taken[t.job.pos] = 0;
      this.best = 'hold';
      this.bestScore = -Infinity;
      const homeFree = this.nearestPosition(t, home, true);
      const forwardFree = this.nearestPosition(t, this.mid, false);
      if (stance === 'hold') {
        this.consider('hold', TEAM_AI.hold);
      } else {
        const needHome = size >= TEAM_AI.keepHome && holders === 0 && k === 0;
        this.consider('hold', TEAM_AI.hold + (needHome ? 1 : 0) - this.cost(t, homeFree, home));
        if (!this.attacking) this.consider('advance', TEAM_AI.advance - this.cost(t, forwardFree, this.mid));
        else this.consider('attack', TEAM_AI.attack - (0.3 * Math.hypot(away[0] - t.x, away[1] - t.z)) / 1000);
        if (!t.tracking) {
          const friend = this.fighting(tanks, t);
          if (friend >= 0) this.consider('support', TEAM_AI.support - (TEAM_AI.perKm * Math.hypot(tanks[friend].x - t.x, tanks[friend].z - t.z)) / 1000);
        }
        if (crewForward && followers === 0 && crewTank) this.consider('follow', TEAM_AI.follow - (TEAM_AI.perKm * Math.hypot(crewTank.x - t.x, crewTank.z - t.z)) / 1000);
      }
      switch (this.best as JobKind) {
        case 'hold':
          holders++;
          this.takePosition(t, 'hold', homeFree, home, away);
          break;
        case 'advance':
          this.takePosition(t, 'advance', forwardFree, this.mid, away);
          break;
        case 'attack': {
          // At their home and found it empty: hunt down the nearest enemy left (the radio would have
          // reported it), so two last tanks that crossed don't each sit in the other's farm.
          if (Math.hypot(away[0] - t.x, away[1] - t.z) < TEAM_AI.homeSwept) {
            const e = this.nearestEnemy(tanks, t);
            if (e >= 0) {
              const f = tanks[e];
              if (t.job.kind !== 'attack' || Math.hypot(t.job.x - f.x, t.job.z - f.z) > TEAM_AI.huntMoved) {
                this.give(t, 'attack', f.x, f.z, headingTo(t.x, t.z, f.x, f.z), -1);
              } else if (t.job.pos >= 0) this.taken[t.job.pos] = 1;
              break;
            }
          }
          // The enemy's home positions, the one it has if it is still going there, then their home itself.
          const keep = t.job.kind === 'attack' && Math.hypot(t.job.x - t.x, t.job.z - t.z) > 30;
          if (keep) {
            if (t.job.pos >= 0) this.taken[t.job.pos] = 1;
            break;
          }
          const theirs = this.nearestPosition(t, away, true, 1 - this.team);
          if (theirs >= 0 && Math.hypot(this.positions[theirs].x - t.x, this.positions[theirs].z - t.z) > 30) this.takePosition(t, 'attack', theirs, away, away);
          else this.give(t, 'attack', away[0], away[1], headingTo(t.x, t.z, away[0], away[1]), -1);
          break;
        }
        case 'support': {
          const f = tanks[this.fighting(tanks, t)];
          // A little behind the friend, to its side, facing the way it faces.
          const back = 40;
          const side = t.x < f.x ? -25 : 25;
          const s = Math.sin(f.heading);
          const c = Math.cos(f.heading);
          this.give(t, 'support', f.x + c * side + s * back, f.z - s * side + c * back, f.heading, -1);
          break;
        }
        case 'follow': {
          followers++;
          const crewNow = crewTank as BrainTank;
          wedgePlace(t.slot, { x: crewNow.x, z: crewNow.z, heading: crewNow.heading, speed: crewNow.speed }, this.place);
          this.give(t, 'follow', this.place[0], this.place[1], crewNow.heading, -1);
          break;
        }
      }
    }
  }

  /**
   * Capture the flag's jobs (F5.22, docs/ctf.md), given in order of need:
   * a carrier carries; the nearest go after the enemy carrying our flag, to
   * a dropped flag, and with our carrier; the nearest home defend it; the
   * rest take their flag, or (it isn't at home) go to the forward positions.
   */
  private thinkFlags(tanks: BrainTank[], crew: number, flags: Readonly<BrainFlags>): void {
    const own = this.team;
    const other = 1 - own;
    const home = this.ctfHome;
    const away = this.ctfAway;
    home[0] = flags.homeX[own];
    home[1] = flags.homeZ[own];
    away[0] = flags.homeX[other];
    away[1] = flags.homeZ[other];
    this.mid[0] = (home[0] + away[0]) / 2;
    this.mid[1] = (home[1] + away[1]) / 2;
    const given = this.given;
    given.fill(0);
    let size = 0;
    for (let i = 0; i < tanks.length && i < given.length; i++) {
      const t = tanks[i];
      if (t.team !== own || !t.present || !t.alive) continue;
      size++;
      if (!t.ai) {
        given[i] = 1;
        continue;
      }
      // Keep what positions are held, so a tank isn't moved off one for nothing.
      if (t.job.pos >= 0) this.taken[t.job.pos] = 1;
      if (t.carrying) {
        given[i] = 1;
        this.give(t, 'carry', home[0], home[1], headingTo(t.x, t.z, home[0], home[1]), -1);
      } else if (t.immobile) {
        given[i] = 1;
        this.give(t, 'hold', t.x, t.z, t.heading, -1);
      }
    }
    // The enemy carrying our flag: the nearest after it.
    const theirCarrier = flags.carrier[own];
    if (theirCarrier >= 0) {
      const c = tanks[theirCarrier];
      for (let n = 0; n < TEAM_AI.chasers; n++) {
        const i = this.nearestFree(tanks, c.x, c.z, 'chase');
        if (i < 0) break;
        given[i] = 1;
        const t = tanks[i];
        if (t.job.kind !== 'chase' || Math.hypot(t.job.x - c.x, t.job.z - c.z) > TEAM_AI.follows) this.give(t, 'chase', c.x, c.z, headingTo(t.x, t.z, c.x, c.z), -1);
      }
    }
    // A flag dropped: ours to be returned, theirs to be picked up.
    for (let k = 0; k < 2; k++) {
      const f = k === 0 ? own : other;
      if (flags.home[f] || flags.carrier[f] >= 0) continue;
      const count = f === own ? TEAM_AI.returners : TEAM_AI.pickers;
      for (let n = 0; n < count; n++) {
        const i = this.nearestFree(tanks, flags.x[f], flags.z[f], 'recover');
        if (i < 0) break;
        given[i] = 1;
        const t = tanks[i];
        this.give(t, 'recover', flags.x[f], flags.z[f], headingTo(t.x, t.z, flags.x[f], flags.z[f]), -1);
      }
    }
    // Our carrier (the crew too): one goes with it, behind and to its side.
    const ourCarrier = flags.carrier[other];
    if (ourCarrier >= 0) {
      const c = tanks[ourCarrier];
      for (let n = 0; n < TEAM_AI.escorts; n++) {
        const i = this.nearestFree(tanks, c.x, c.z, 'escort');
        if (i < 0) break;
        given[i] = 1;
        const t = tanks[i];
        const s = Math.sin(c.heading);
        const k = Math.cos(c.heading);
        const side = t.x < c.x ? -TEAM_AI.escortSide : TEAM_AI.escortSide;
        const x = c.x + k * side + s * TEAM_AI.escortBack;
        const z = c.z - s * side + k * TEAM_AI.escortBack;
        if (t.job.kind !== 'escort' || Math.hypot(t.job.x - x, t.job.z - z) > TEAM_AI.follows) this.give(t, 'escort', x, z, c.heading, -1);
      }
    }
    // Defenders: the nearest home, more while the crew is out past the middle.
    const crewTank = crew >= 0 ? tanks[crew] : null;
    const crewOut = crewTank !== null && crewTank.present && crewTank.alive && along(crewTank.x, crewTank.z, home, away) > along(this.mid[0], this.mid[1], home, away);
    const defenders = (size >= TEAM_AI.defendFrom ? 1 : 0) + (crewOut && size >= TEAM_AI.keepHome ? 1 : 0);
    let defending = 0;
    for (let n = 0; n < defenders; n++) {
      const i = this.nearestFree(tanks, home[0], home[1], 'defend');
      if (i < 0) break;
      given[i] = 1;
      const t = tanks[i];
      if (t.job.pos >= 0) this.taken[t.job.pos] = 0;
      this.takePosition(t, 'defend', this.nearestPosition(t, home, true), home, away);
      defending++;
    }
    const cap = PERSONA.maxDefenders > 0 ? PERSONA.maxDefenders + (size >= 5 ? 1 : 0) : Infinity;
    // Personalities: every defender left defends; every hunter left goes after the nearest enemy tank its team knows of.
    for (let i = 0; i < tanks.length && i < given.length; i++) {
      const t = tanks[i];
      if (given[i] || t.team !== own || !t.present || !t.alive || !t.ai) continue;
      if (t.persona === 'defender') {
        if (defending >= cap) continue;
        defending++;
        given[i] = 1;
        if (t.job.pos >= 0) this.taken[t.job.pos] = 0;
        this.takePosition(t, 'defend', this.nearestPosition(t, home, true), home, away);
      } else if (t.persona === 'hunter') {
        const e = this.nearestEnemy(tanks, t, true);
        if (e < 0 || Math.hypot(tanks[e].x - t.x, tanks[e].z - t.z) > PERSONA.huntRange) continue;
        given[i] = 1;
        const f = tanks[e];
        if (t.job.pos >= 0) this.taken[t.job.pos] = 0;
        if (t.job.kind !== 'hunt' || Math.hypot(t.job.x - f.x, t.job.z - f.z) > TEAM_AI.huntMoved) this.give(t, 'hunt', f.x, f.z, headingTo(t.x, t.z, f.x, f.z), -1);
      }
    }
    // The rest: their flag, if it is at home, each by its lane: out to the lane's post, and once the
    // takers are at their posts (or have waited there long enough), on to the flag together, so they
    // come at the farm from every side at once rather than one by one.
    this.findLanes(home, away);
    let takers = 0;
    let posted = 0;
    let going = 0;
    let watching = 0;
    let furthest = 0;
    for (let i = 0; i < tanks.length && i < given.length; i++) {
      const t = tanks[i];
      if (given[i] || t.team !== own || !t.present || !t.alive || !t.ai || !flags.home[other]) continue;
      takers++;
      if (this.atPost(t, home, away)) posted++;
      if (t.job.kind === 'assault' && Math.hypot(t.job.x - t.x, t.job.z - t.z) < ASSAULT.there) watching++;
      const holding = this.pushing && t.job.kind === 'assault' && CONVERGE.on;
      if (holding || (t.job.kind === 'take' && t.job.x === flags.x[other] && t.job.z === flags.z[other])) {
        going++;
        if (t.persona !== 'runner') furthest = Math.max(furthest, Math.hypot(t.x - away[0], t.z - away[1]));
      }
    }
    if (takers === 0 || (this.pushing && going === 0)) {
      this.pushing = false;
      this.gathering = 0;
      this.assaulting = false;
      this.assaultFor = 0;
    }
    if (this.assaulting) {
      // The clock runs once any is at its spot; the whole assault gives up waiting after `longest` s.
      if (watching > 0) this.assaultFor += TEAM_AI.every;
      this.assaultAll += TEAM_AI.every;
      if (this.assaultFor >= ASSAULT.maxFor || this.assaultAll >= ASSAULT.longest || (this.assaultFor >= ASSAULT.minFor && this.farmClear(tanks, flags.homeX[other], flags.homeZ[other]))) {
        this.assaulting = false;
        this.pushing = true;
      }
    } else if (!this.pushing && posted > 0) {
      this.gathering += TEAM_AI.every;
      if (posted === takers || this.gathering >= TEAM_AI.pushAfter) {
        if (ASSAULT.on) {
          this.assaulting = true;
          this.assaultFor = 0;
          this.assaultAll = 0;
        } else this.pushing = true;
      }
    }
    for (let i = 0; i < tanks.length && i < given.length; i++) {
      const t = tanks[i];
      if (given[i] || t.team !== own || !t.present || !t.alive || !t.ai) continue;
      if (flags.home[other]) {
        if (t.job.pos >= 0) this.taken[t.job.pos] = 0;
        const post = this.lanes[t.slot % 3];
        const p = post >= 0 ? this.positions[post] : null;
        const going = t.job.kind === 'take' && t.job.x === flags.x[other] && t.job.z === flags.z[other];
        // A runner doesn't wait at its post for the others.
        const posted = this.atPost(t, home, away);
        const holding = this.pushing && t.job.kind === 'assault' && CONVERGE.on;
        const toFlag = !p || going || holding || ((this.pushing || t.persona === 'runner') && posted);
        const d = Math.hypot(t.x - away[0], t.z - away[1]);
        // Going in together: one well ahead of the furthest of the others halts where it is till they come up level.
        if (toFlag && CONVERGE.on && this.pushing && t.persona !== 'runner' && d < furthest - CONVERGE.spread && d > CONVERGE.near) {
          this.give(t, 'assault', t.job.kind === 'assault' ? t.job.x : t.x, t.job.kind === 'assault' ? t.job.z : t.z, headingTo(t.x, t.z, away[0], away[1]), -1);
        } else if (toFlag) this.give(t, 'take', flags.x[other], flags.z[other], headingTo(away[0], away[1], home[0], home[1]), -1);
        else if (this.assaulting && posted) {
          const o = this.overwatchOf(t.slot % 3, away);
          const ox = o >= 0 ? this.positions[o].x : this.place[0];
          const oz = o >= 0 ? this.positions[o].z : this.place[1];
          this.give(t, 'assault', ox, oz, headingTo(ox, oz, away[0], away[1]), -1);
        } else this.give(t, 'take', p.x, p.z, p.heading, -1);
      } else {
        if (t.job.pos >= 0) this.taken[t.job.pos] = 0;
        this.takePosition(t, 'advance', this.nearestPosition(t, this.mid, false), this.mid, away);
      }
    }
  }

  /**
   * The team's three lanes to the other farm (F5.22): the posts (positions of
   * either team, within laneBand of the middle) furthest to its left and
   * right, and the one nearest the middle line (on its own side), found
   * once. On Two Farms: its ford copse, its village and its ridge's end.
   */
  private findLanes(home: readonly [number, number], away: readonly [number, number]): void {
    if (this.lanesFound) return;
    this.lanesFound = true;
    this.lanes.fill(-1);
    const dx = away[0] - home[0];
    const dz = away[1] - home[1];
    const d = Math.hypot(dx, dz) || 1;
    const half = d / 2;
    let left = Infinity;
    let right = -Infinity;
    let middle = Infinity;
    for (let p = 0; p < this.positions.length; p++) {
      const pos = this.positions[p];
      const a = along(pos.x, pos.z, home, away);
      // Its own side of the middle, within laneBand of it.
      if (a > half || half - a > TEAM_AI.laneBand) continue;
      // Across the way, to its right (+).
      const across = ((pos.x - home[0]) * -dz + (pos.z - home[1]) * dx) / d;
      if (across < left) {
        left = across;
        this.lanes[1] = p;
      }
      if (across > right) {
        right = across;
        this.lanes[2] = p;
      }
      const m = Math.abs(across);
      if (m < middle) {
        middle = m;
        this.lanes[0] = p;
      }
    }
  }

  /**
   * Lane `lane`'s overwatch spot: ASSAULT.range m from their flag towards
   * the lane's post, moved to the fighting position nearest it within
   * ASSAULT.snap m (its index), or -1 with the spot itself in `place`. Found once a lane.
   */
  private overwatchOf(lane: number, away: readonly [number, number]): number {
    const post = this.lanes[lane];
    const px = post >= 0 ? this.positions[post].x : this.mid[0];
    const pz = post >= 0 ? this.positions[post].z : this.mid[1];
    const d = Math.hypot(px - away[0], pz - away[1]) || 1;
    this.place[0] = away[0] + ((px - away[0]) / d) * ASSAULT.range;
    this.place[1] = away[1] + ((pz - away[1]) / d) * ASSAULT.range;
    if (this.overwatch[lane] === -2) {
      let best = -1;
      let bestD = ASSAULT.snap;
      for (let q = 0; q < this.positions.length; q++) {
        const pos = this.positions[q];
        const e = Math.hypot(pos.x - this.place[0], pos.z - this.place[1]);
        if (e < bestD) {
          bestD = e;
          best = q;
        }
      }
      this.overwatch[lane] = best;
    }
    return this.overwatch[lane];
  }

  /** Whether the team knows of no live enemy tank within ASSAULT.clear of their flag's home (x, z). */
  private farmClear(tanks: readonly BrainTank[], x: number, z: number): boolean {
    for (const e of tanks) {
      if (e.team === this.team || !e.present || !e.alive || !e.known) continue;
      if (Math.hypot(e.x - x, e.z - z) < ASSAULT.clear) return false;
    }
    return true;
  }

  /** Whether taker `t` is at (or past) its lane's post. */
  private atPost(t: BrainTank, home: readonly [number, number], away: readonly [number, number]): boolean {
    const post = this.lanes[t.slot % 3];
    if (post < 0) return true;
    const p = this.positions[post];
    return along(t.x, t.z, home, away) > along(p.x, p.z, home, away) - TEAM_AI.laneReached;
  }

  /** The nearest of the team's AI tanks to (x, z) still without a job this think (its index), or -1. */
  private nearestFree(tanks: readonly BrainTank[], x: number, z: number, keep: JobKind): number {
    let best = -1;
    let bestD = Infinity;
    for (let i = 0; i < tanks.length && i < this.given.length; i++) {
      const t = tanks[i];
      if (this.given[i] || t.team !== this.team || !t.present || !t.alive || !t.ai) continue;
      const persona = t.persona ?? 'steady';
      if (PERSONA.never[persona][keep]) continue;
      if (persona === 'defender' && Math.hypot(x - this.ctfHome[0], z - this.ctfHome[1]) > PERSONA.defenderReach) continue;
      // One already on the job keeps it, unless another is much nearer.
      const d = Math.hypot(t.x - x, t.z - z) - (t.job.kind === keep ? TEAM_AI.keepJob : 0) + (PERSONA.lean[persona][keep] ?? 0);
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    }
    return best;
  }

  /** Job `kind` scores `score`: the best yet? */
  private consider(kind: JobKind, score: number): void {
    if (score > this.bestScore) {
      this.best = kind;
      this.bestScore = score;
    }
  }

  /** The cost of driving to position `p` (or to `fallback` if none). */
  private cost(t: BrainTank, p: number, fallback: readonly [number, number]): number {
    const x = p >= 0 ? this.positions[p].x : fallback[0];
    const z = p >= 0 ? this.positions[p].z : fallback[1];
    return (TEAM_AI.perKm * Math.hypot(x - t.x, z - t.z)) / 1000;
  }

  /**
   * The free position of `team` (this team's unless said) nearest `to`:
   * home's (within homeReach of it) or forward ones (beyond it, nearest the
   * middle), preferring the one the tank already has.
   */
  private nearestPosition(t: BrainTank, to: readonly [number, number], home: boolean, team: number = this.team): number {
    const own = this.homes[team];
    let best = -1;
    let bestD = Infinity;
    for (let p = 0; p < this.positions.length; p++) {
      const pos = this.positions[p];
      if (this.taken[p] || (pos.team !== undefined && pos.team !== team)) continue;
      const fromHome = Math.hypot(pos.x - own[0], pos.z - own[1]);
      if (home !== fromHome <= TEAM_AI.homeReach) continue;
      let d = Math.hypot(pos.x - to[0], pos.z - to[1]) + 0.3 * Math.hypot(pos.x - t.x, pos.z - t.z);
      if (p === t.job.pos) d -= 60;
      if (d < bestD) {
        bestD = d;
        best = p;
      }
    }
    return best;
  }

  /** The friend of `t` fighting furthest from support, beyond supportFrom, or -1. */
  private fighting(tanks: readonly BrainTank[], t: BrainTank): number {
    let best = -1;
    let bestD: number = TEAM_AI.supportFrom;
    for (let i = 0; i < tanks.length; i++) {
      const f = tanks[i];
      if (f === t || f.team !== this.team || !f.present || !f.alive || !f.tracking) continue;
      const d = Math.hypot(f.x - t.x, f.z - t.z);
      if (d > bestD) {
        best = i;
        bestD = d;
      }
    }
    return best;
  }

  /** The nearest live enemy tank to `t` (index in `tanks`), only those the team knows of if `known`; -1 none. */
  private nearestEnemy(tanks: readonly BrainTank[], t: BrainTank, known = false): number {
    let best = -1;
    let bestD = Infinity;
    for (let i = 0; i < tanks.length; i++) {
      const e = tanks[i];
      if (e.team === this.team || !e.present || !e.alive || (known && !e.known)) continue;
      const d = Math.hypot(e.x - t.x, e.z - t.z);
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    }
    return best;
  }

  /** Tank `t` to position `p` as job `kind`, or (no position free) to a spot near `fallback` facing `face`. */
  private takePosition(t: BrainTank, kind: JobKind, p: number, fallback: readonly [number, number], face: readonly [number, number]): void {
    if (p >= 0) {
      this.taken[p] = 1;
      const pos = this.positions[p];
      this.give(t, kind, pos.x, pos.z, pos.heading, p);
      return;
    }
    // No position: a spot near the place, spread by the tank's slot.
    const spread = ((t.slot % 5) - 2) * 30;
    const h = headingTo(fallback[0], fallback[1], face[0], face[1]);
    const x = fallback[0] + Math.cos(h) * spread;
    const z = fallback[1] - Math.sin(h) * spread;
    this.give(t, kind, x, z, h, -1);
  }

  private give(t: BrainTank, kind: JobKind, x: number, z: number, heading: number, pos: number): void {
    const j = t.job;
    const moved = Math.hypot(j.x - x, j.z - z) > 15 || j.kind !== kind;
    j.kind = kind;
    j.heading = heading;
    j.pos = pos;
    if (moved) {
      j.x = x;
      j.z = z;
      j.key = this.key++ + this.team * 100000;
    }
  }
}

/** How far (x, z) is along the way from `home` towards `away`, m. */
export function along(x: number, z: number, home: readonly [number, number], away: readonly [number, number]): number {
  const dx = away[0] - home[0];
  const dz = away[1] - home[1];
  const d = Math.hypot(dx, dz) || 1;
  return ((x - home[0]) * dx + (z - home[1]) * dz) / d;
}

/** The heading (0 north, + left) from (x, z) to (tx, tz). */
export function headingTo(x: number, z: number, tx: number, tz: number): number {
  return Math.atan2(-(tx - x), -(tz - z));
}
