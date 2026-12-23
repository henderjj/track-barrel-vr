/**
 * How an AI tank sizes up a fight and the tactics it chooses from
 * (docs/tank-tactics.md). Engine-free sums the fight (src/sim/tank-ai.ts)
 * reads: how much of a tank a gun sees from where it stands, how likely an
 * AP hit there is to get through, each tank's nerve, and the numbers of
 * the tactics (taking cover, flanking, shoot and move, pulling back, smoke).
 *
 * The idea is a gunner's rough reckoning: "I see his whole side at 400 m;
 * he sees only my turret's front" is a good fight, "he is hull-down with
 * his glacis to me and two of them are laid on me" is a bad one.
 */
import { ARMOUR, DAMAGE, armourMet, penetration, type HitZone } from './damage.js';
import { TANK_SILHOUETTE } from './enemy-guns.js';

/** What a tank's gun sees of another: nothing, only the turret (hull-down) or all of it. */
export type Seen = 'none' | 'turret' | 'full';

/** What a tank in a fight is doing about it (the hook and the tests read it). */
export type Tactic = 'none' | 'fight' | 'cover' | 'flank' | 'shift' | 'pull back' | 'low';

const DEG = Math.PI / 180;

/** The tactics' numbers. A pair is [wary, bold]: a tank's nerve picks between them. */
export const TACTICS = {
  /** An enemy on the move fires seldom (AI tanks fire from the halt): its threat counts this much. */
  movingThreat: 0.3,
  /** A dug-in gun's threat against a tank's (its shield is small and it can't come after you, but its shot is as good). */
  gunThreat: 1,
  /** Friends laid on the same enemy add this share of their own chance to a tank's side of the reckoning. */
  friendShare: 0.5,
  /** Hit chance falls off with range: halved at this range, m. */
  halfAt: 600,
  /** It stays and fights while its edge (its chance against theirs) is at least this. */
  hold: [1.1, 0.35] as const,
  /** Below this edge it pulls back (when hit in the last `hitFor` s, this much higher). */
  pull: [0.5, 0.12] as const,
  hitFor: 10,
  hitPull: 0.3,
  /** A friend working round its target's side: it holds the enemy's eye, its nerve this much higher. */
  baitNerve: 0.3,
  /** Better cover: a fighting position this far off at most, m, facing the enemy within `coverFacing` rad, no more than `coverCloser` m nearer it. */
  coverReach: [140, 50] as const,
  coverFacing: 0.8,
  coverCloser: 40,
  /** Flanking: only a tank with at least `flankNerve` goes round, while a friend holds the enemy's eye; one with `soloFlank` goes alone. */
  flankNerve: 0.35,
  soloFlank: 0.7,
  /** Worth going round: its target shows it the front within this off its nose, rad (or is hull-down). */
  flankAspect: 50 * DEG,
  /** It has got round once it sees the target this far off its nose, rad. */
  flankDone: 60 * DEG,
  /** Where it heads: off the target's side this far from its nose, rad, at this range from it, m. */
  flankBearing: 80 * DEG,
  flankRange: [250, 450] as const,
  /** A leg of driving at most this long, m, for at most `flankFor` s, then `flankRest` s before going round again; not for a target further than `flankReach` m. */
  flankLeg: 200,
  flankFor: 35,
  flankRest: 25,
  flankReach: 700,
  /** Shoot and move: after this many shots from one spot while the enemy can see it, it drops back `shiftBack` m out of sight and comes up `shiftSide` m along. */
  shotsHere: [2, 4] as const,
  shiftBack: 10,
  shiftSide: 18,
  /** A fighting position within this of where it shoots from, facing the enemy, is where it comes up instead, m. */
  shiftReach: 45,
  /** At most this long backing, s, and the whole move; then `shiftRest` s before it moves again. */
  shiftBackFor: 5,
  shiftFor: 14,
  shiftRest: 25,
  /** It counts its shots from one spot until it moves this far, m. */
  spot: 8,
  /** Pulling back: it reverses this far, m, for at most `pullFor` s, front to the enemy, then lies low `lowFor` s; not again for `pullRest` s unless hit. */
  pullBack: [35, 20] as const,
  pullFor: 12,
  lowFor: 10,
  pullRest: 20,
  /** Smoke mortar (the 2-inch bomb thrower in a Sherman's turret): this many bombs a tank, one at a time `smokeRest` s apart, `smokeOut` m towards the enemy (at most half way), flying `smokeFlight` s. */
  smokeBombs: 2,
  smokeRest: 15,
  smokeOut: 35,
  smokeFlight: 1.5,
} as const;

/** Between a pair's wary and bold values by `nerve` (0 wary, 1 bold). */
export function byNerve(pair: readonly [number, number], nerve: number): number {
  const n = Math.max(0, Math.min(1, nerve));
  return pair[0] + (pair[1] - pair[0]) * n;
}

/** A nerve's word for the board and the hook. */
export function nerveWord(nerve: number): 'wary' | 'steady' | 'bold' {
  return nerve < 1 / 3 ? 'wary' : nerve > 2 / 3 ? 'bold' : 'steady';
}

/**
 * A team's nerves, one a tank: evenly spread from wary to bold, in an order
 * drawn from `random`. Both teams draw from the same spread, so neither is
 * braver than the other, only its tanks differ.
 */
export function nerveSpread(n: number, random: () => number): number[] {
  const out: number[] = [];
  for (let k = 0; k < n; k++) out.push(n === 1 ? 0.5 : (k + 0.5) / n);
  for (let k = n - 1; k > 0; k--) {
    const j = Math.floor(random() * (k + 1));
    const t = out[k];
    out[k] = out[j];
    out[j] = t;
  }
  return out;
}

/** How far off its nose a tank at (x, z) heading `heading` (0 faces −z) sees a point at (fx, fz), rad, 0 to π. */
export function aspectOf(x: number, z: number, heading: number, fx: number, fz: number): number {
  const dx = fx - x;
  const dz = fz - z;
  const n = Math.hypot(dx, dz) || 1;
  const ahead = (-Math.sin(heading) * dx - Math.cos(heading) * dz) / n;
  return Math.acos(Math.max(-1, Math.min(1, ahead)));
}

const HULL_TOP = DAMAGE.hullTop;
const TURRET_H = TANK_SILHOUETTE.height - HULL_TOP;

/** How much of a tank a gun sees, m²: its hull (width or side, by `aspect`) and turret, or the turret alone hull-down. */
export function shownArea(seen: Seen, aspect: number): number {
  if (seen === 'none') return 0;
  const turret = TANK_SILHOUETTE.turret * TURRET_H;
  if (seen === 'turret') return turret;
  const width = Math.abs(Math.cos(aspect)) * TANK_SILHOUETTE.width + Math.abs(Math.sin(aspect)) * TANK_SILHOUETTE.length;
  return width * HULL_TOP + turret;
}

/** The standard normal's cumulative share below `x`. */
function belowNormal(x: number): number {
  // Abramowitz and Stegun 7.1.26, good to 1e-7.
  const t = 1 / (1 + 0.3275911 * (Math.abs(x) / Math.SQRT2));
  const y = 1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-(x * x) / 2);
  return x >= 0 ? 0.5 * (1 + y) : 0.5 * (1 - y);
}

/** The chance an AP shell from `range` m gets through plate `zone` struck at `aspect` off the tank's (or turret's) nose. */
export function plateThrough(zone: Exclude<HitZone, 'running-gear'>, aspect: number, range: number): number {
  const across = aspect < 45 * DEG ? aspect : aspect > 135 * DEG ? Math.PI - aspect : Math.abs(Math.PI / 2 - aspect);
  const plate = ARMOUR[zone];
  const met = armourMet(plate.mm, plate.slope, across);
  if (met.off >= DAMAGE.ricochet) return 0;
  const pen = penetration(range);
  if (pen <= 0) return 0;
  return 1 - belowNormal((met.mm - pen) / (pen * DAMAGE.penSpread));
}

function zoneOf(aspect: number, turret: boolean): Exclude<HitZone, 'running-gear'> {
  if (aspect < 45 * DEG) return turret ? 'turret-front' : 'hull-front';
  if (aspect > 135 * DEG) return turret ? 'turret-rear' : 'hull-rear';
  return turret ? 'turret-side' : 'hull-side';
}

/**
 * The chance an AP hit on a tank seen `seen`, at `aspect` off its hull's
 * nose and `turretAspect` off its turret's, from `range` m, puts it out of
 * the fight: through the hull or turret (an AI tank hit through is out),
 * or half a chance for a broken track on the running gear.
 */
export function throughShare(seen: Seen, aspect: number, turretAspect: number, range: number): number {
  if (seen === 'none') return 0;
  const turretArea = TANK_SILHOUETTE.turret * TURRET_H;
  const turretP = plateThrough(zoneOf(turretAspect, true), turretAspect, range);
  if (seen === 'turret') return turretP;
  const width = Math.abs(Math.cos(aspect)) * TANK_SILHOUETTE.width + Math.abs(Math.sin(aspect)) * TANK_SILHOUETTE.length;
  const hullArea = width * HULL_TOP;
  const zone = zoneOf(aspect, false);
  let hullP = plateThrough(zone, aspect, range);
  if (zone === 'hull-side') {
    // The lower part of a side is the running gear: a broken track there, as half a kill.
    const gear = DAMAGE.runningGear / HULL_TOP;
    hullP = gear * DAMAGE.trackChance * 0.5 + (1 - gear) * hullP;
  }
  return (hullArea * hullP + turretArea * turretP) / (hullArea + turretArea);
}

/**
 * How dangerous a gun is to a tank, a number to compare (not a chance):
 * how much of it the gun sees, falling off with range, times the chance a
 * hit there puts it out.
 */
export function killChance(seen: Seen, aspect: number, turretAspect: number, range: number): number {
  if (seen === 'none') return 0;
  const far = range / TACTICS.halfAt;
  return (shownArea(seen, aspect) / (1 + far * far)) * throughShare(seen, aspect, turretAspect, range);
}

/**
 * Tactics and nerve on (the game) or off (every tank steady and only
 * halting to fire, as before docs/tank-tactics.md): the balance probes and
 * tests compare the two.
 */
export const tacticsSwitch = { on: true, cover: true, flank: true, shift: true, pull: true, smoke: true };
