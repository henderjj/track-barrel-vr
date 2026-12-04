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

/** What a tank has been given to do. */
export type JobKind = 'none' | 'hold' | 'advance' | 'attack' | 'support' | 'follow';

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
}

/** What a mode asks of a team: hold at home, or go and meet the enemy. */
export type Stance = 'hold' | 'meet';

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
} as const;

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
  think(tanks: BrainTank[], stance: Stance, crew: number): void {
    this.taken.fill(0);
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
      const homeFree = this.nearestFree(t, home, true);
      const forwardFree = this.nearestFree(t, this.mid, false);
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
          const theirs = this.nearestFree(t, away, true, 1 - this.team);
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
  private nearestFree(t: BrainTank, to: readonly [number, number], home: boolean, team: number = this.team): number {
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

  /** The nearest live enemy tank to `t` (index in `tanks`), -1 none. */
  private nearestEnemy(tanks: readonly BrainTank[], t: BrainTank): number {
    let best = -1;
    let bestD = Infinity;
    for (let i = 0; i < tanks.length; i++) {
      const e = tanks[i];
      if (e.team === this.team || !e.present || !e.alive) continue;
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
