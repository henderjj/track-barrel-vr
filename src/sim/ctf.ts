/**
 * Capture the flag (F5.22, docs/ctf.md; the plan is docs/ctf-plan.md, "The
 * rules"): two teams of tanks on Two Farms, the crew's Sherman and its AI
 * allies at the south farm, an AI team at the north, each with a flag on a
 * mast in its farmyard and two guns dug in round it. A team scores by
 * halting in the other team's flag's ring to take it, and driving it into
 * its own flag's ring while its own flag is at home.
 *
 * - **Taking**: halted (under CTF.halted m/s) within CTF.ring of their mast
 *   for CTF.takeFor s. "Flag aboard."
 * - **Carrying**: the carrier is spotted quicker and every enemy takes it
 *   first (src/sim/tank-ai.ts); AI carriers drive home by the lane their
 *   team has seen fewest enemies near. Taking it, a carrier's smoke mortar
 *   lays a screen behind it, and again CTF.mortar.volleys s later
 *   (docs/ctf.md, "Getting away"): the crew's too.
 * - **Scoring**: the carrier inside its own flag's ring while its own flag
 *   is home. Otherwise it waits there.
 * - **Dropped**: a carrier knocked out drops the flag where it stopped. Its
 *   own side halting within CTF.reach for CTF.pickFor s returns it home; the
 *   other side picks it up. Left alone CTF.dropReturn s, it goes home.
 * - **Spawns** (docs/ctf-spawns.md): each team's spawns behind its farm
 *   (MapTeam.spawns: back, left, right). A match starts with the crew at
 *   the back spawn and each AI tank at its lane's spawn.
 * - **Replacements**: the crew's tank CTF.crewBack s after it is knocked
 *   out, mended (John's choice, docs/ctf-plan.md decision 1), or after it
 *   is disabled (a track or the transmission broken, or the engine knocked
 *   out): it fights on where it stands, then the crew bails out to a new
 *   tank, and knocked out meanwhile still waits only from the disablement
 *   (John, 12 December 2026, docs/ctf.md "Disabled"); an AI tank after CTF.reinforce s,
 *   if reinforcements are on. Each at a spawn no enemy tank is within
 *   CTF.spawn.clear of (its own lane's if that is clear, else the
 *   farthest from them), so a watched spawn isn't used. The knocked-out tank stays
 *   a whole wreck until then; as its replacement comes, it gives way to
 *   smaller remains, a burnt patch with low scraps (the `remains` setting,
 *   on by default), or with it off goes altogether (docs/ctf.md, "Wrecks").
 * - **Match**: first to the length's captures, or most captures at its
 *   limit (level is a draw).
 *
 * Engine-free over an AiFight: the host steps it; both pages show its
 * shared state (the `ctf` event).
 */

import { SMOKE, SMOKE_LIFE, smokeBlocks, type SmokeCloud } from './ammo.js';
import type { Vec3 } from './ballistics.js';
import { clock } from './combat.js';
import type { MapDef, MapPosition } from './maps/map-def.js';
import { lineAbreast, teamStarts } from './skirmish.js';
import {
  AiFight,
  type AiTank,
  DEFAULT_FIGHT_TUNING,
  type FightContext,
  type FightShot,
  type FightTuning,
  fightName,
  MAX_FIGHT,
  MAX_SIDE,
  type Team,
} from './tank-ai.js';
import { along, type BrainFlags, headingTo, parseMix, type Persona } from './team-ai.js';
import { driveHeight } from './course.js';
import { allyBlocked, type AllySkill, SKILL } from './units.js';

export type CtfLength = 'short' | 'standard' | 'long';

/**
 * A match's style (John, 12 December 2026, docs/ctf.md "Match styles"):
 * both teams' AI tanks play the same mix of personalities
 * (src/sim/team-ai.ts, Persona), so the match stays fair but plays
 * differently. Standard: every tank steady, as before.
 */
export type CtfStyle = 'standard' | 'race' | 'brawl' | 'hunt';
export const CTF_STYLES: readonly CtfStyle[] = ['standard', 'race', 'brawl', 'hunt'];

/**
 * Each style's mix by team size (3, 4 and 5 a side), one letter a tank in
 * its team's AI order (S steady, R runner, H hunter; parseMix). A team with
 * the crew in it has one AI tank fewer: it takes the first letters, the
 * crew standing in for the last. Measured headless, 100 matches each
 * (captures a match, knock-outs a match, at 3/4/5 a side): Standard
 * 1.79/1.46/1.17 and 14/22/29; Flag race 2.00/2.00/1.90 and 11/16/19, the
 * quickest; Brawl 1.62/1.94/1.70 and 14/20/29, most fights in the middle;
 * Tank hunt 0.89/0.51/0.44 and 21/31/40, a slogging match, often drawn.
 */
export const CTF_STYLE_MIX: Readonly<Record<CtfStyle, readonly [string, string, string]>> = {
  standard: ['SSS', 'SSSS', 'SSSSS'],
  race: ['RSR', 'RSRS', 'RSRSR'],
  brawl: ['HRR', 'HRHR', 'HRHRH'],
  hunt: ['HRH', 'HRHH', 'HRHHR'],
};

/** Style `style`'s personalities for a team of `size` tanks (the crew's counted), in AI order. */
export function styleMix(style: CtfStyle, size: number): Persona[] {
  const mixes = CTF_STYLE_MIX[style] ?? CTF_STYLE_MIX.standard;
  return parseMix(mixes[Math.max(0, Math.min(2, Math.floor(size) - 3))]);
}
/**
 * How hard a match is (John, 21 December 2026: difficulty on the briefing):
 * how good each side's AI crews are (SKILL, src/sim/units.ts: spotting,
 * aim and reactions), and how well the players' own tank's armour holds
 * on Easy. Normal is the match as it was before. Measured headless, all-AI
 * at 4 a side, 80 matches each (docs/ctf.md, "Difficulty"): the players'
 * side won 62/80 against green crews, 27 (32 lost) against regulars, 8
 * against veterans and 1 with green crews of its own against veterans.
 */
export type CtfDifficulty = 'easy' | 'normal' | 'hard' | 'veryhard';
export const CTF_DIFFICULTIES: readonly CtfDifficulty[] = ['easy', 'normal', 'hard', 'veryhard'];
export const CTF_DIFFICULTY: Readonly<Record<CtfDifficulty, { enemy: AllySkill; ours: AllySkill; armour: number }>> = {
  easy: { enemy: 'green', ours: 'regular', armour: 0.8 },
  normal: { enemy: 'regular', ours: 'regular', armour: 1 },
  hard: { enemy: 'veteran', ours: 'regular', armour: 1 },
  veryhard: { enemy: 'veteran', ours: 'green', armour: 1 },
};

/**
 * A match's fight tuning at `difficulty`: the players' side's AI crews at
 * its skill, the enemy's spotting, aim and reactions at theirs, and the
 * players' tank's armour. `dev` (the Battle tab's enemy tuning, all 1 by
 * default) multiplies on top, so the dev menu still tunes a match.
 */
export function ctfTuning(difficulty: CtfDifficulty, dev: Readonly<FightTuning> = DEFAULT_FIGHT_TUNING): FightTuning {
  const d = CTF_DIFFICULTY[difficulty] ?? CTF_DIFFICULTY.normal;
  const e = SKILL[d.enemy];
  return {
    skill: d.ours,
    spot: e.spot * dev.spot,
    aim: e.aim * dev.aim,
    react: e.react * dev.react,
    box: dev.box,
    armour: d.armour * dev.armour,
  };
}

export type CtfPhase = 'off' | 'on' | 'won' | 'lost' | 'draw';
/** The menu's shortcuts for a headset check (docs/ctf-plan.md, "What players experience"). */
export type CtfPractice = 'their-flag' | 'carrying' | 'defend';

/** Capture the flag's numbers. */
export const CTF = {
  /** Tanks a side the menu offers, the crew's included, and the default. */
  sizes: [3, 4, 5] as const,
  size: 4,
  /** Each match length: captures to win, and its limit, s. */
  lengths: {
    short: { captures: 1, limit: 12 * 60 },
    standard: { captures: 2, limit: 20 * 60 },
    long: { captures: 3, limit: 30 * 60 },
  } as Readonly<Record<CtfLength, { captures: number; limit: number }>>,
  length: 'standard' as CtfLength,
  /** A flag's ring: within this of its mast, m (Two Farms' FLAG_RING is 25 m across). */
  ring: 12.5,
  /** Halted: slower than this, m/s. */
  halted: 0.5,
  /** Taking a flag from its mast: halted in the ring this long, s (John, 21 December 2026: was 5 s, before tanks were solid). */
  takeFor: 3,
  /** A dropped flag: within this of it, m, halted this long, s, returns it (its own side) or picks it up (the other). */
  reach: 15,
  pickFor: 3,
  /** Left alone this long, s, a dropped flag goes home by itself. */
  dropReturn: 60,
  /**
   * The crew's replacement tank this long after its tank is knocked out or
   * disabled, whichever came first, s (John, 12 December 2026: was 15 s
   * after knocked out); the view fades for the last `fadeFor` s and back in after.
   */
  crewBack: 30,
  fadeFor: 1.5,
  /** An AI tank's replacement drives out after this, s (reinforcements on). */
  reinforce: 90,
  /**
   * An AI tank's wreck burns out to its remains (or is cleared, remains off)
   * this long after it is knocked out, s, or at once when a shell hits it
   * again, so wrecks don't block the way for long (John, 21 December 2026).
   */
  burnOut: 30,
  /**
   * The spawns (docs/ctf-spawns.md): a spawn with an enemy tank within
   * `clear` m isn't used for a replacement; its slots are `gap` m apart in
   * a line across its way out; a slot with a tank within `room` m is taken.
   */
  spawn: { clear: 300, gap: 28, room: 15 },
  /** Remains kept on the ground (each replacement leaves one, `remains` on), the oldest going. */
  wrecks: 16,
  seed: 5220,
  /** The practice shortcuts: the crew this far from their flag (At their flag), m; carrying, this far from home with two enemies this far behind (Carrying home); defending, two enemies this far out from our flag (Defend). */
  practice: { flag: 22, home: 300, chasers: 250, attackers: 220 },
  /**
   * The carrier's smoke mortar (the 2-inch bomb thrower in a Sherman's
   * turret roof): as it takes the flag, and again at each of `volleys` s
   * after, it throws two bombs `side` m either side of the way to the
   * nearest enemy its team knows of within `threat` m, `out` m towards it
   * (no nearer than half way), or with none known `back` m behind it:
   * each a smoke round's cloud (SMOKE, src/sim/ammo.ts), so the enemy
   * loses sight of it as it leaves. Measured headless: docs/ctf.md.
   */
  mortar: { volleys: [0, 15] as readonly number[], back: 15, side: 12, out: 35, threat: 400 },
  /**
   * Smoke on the farm (docs/ctf.md, "Breaking a defence"): once a team's
   * takers go in together and the first is within `at` m of the flag (so
   * the clouds still hang when they all get there), they fire `rounds` of
   * 75 mm smoke: onto the other team's base guns still in action (dug in
   * where everyone knows, if `guns`), the enemy tanks they know of within
   * `near` m of the flag, and the rest onto the fighting positions nearest
   * it (where defenders sit), so the farm's defenders can't see them come.
   * The AI's teams only: the players' tank fires its own smoke.
   */
  screen: { on: true, rounds: 6, at: 250, near: 350, guns: true },
  /** A page briefs a match only this soon after its start, s (a guest joining later isn't briefed). */
  briefWithin: 10,
} as const;

/** One flag as both pages share it. */
export interface CtfFlag {
  at: 'home' | 'carried' | 'dropped';
  /** Who carries it (a fight id; 0 the crew), -1. */
  carrier: number;
  /** Where it is now, m. */
  x: number;
  z: number;
  /** Dropped: until it goes home by itself, s. */
  left: number;
  /** Who is taking, returning or picking it up (a fight id), -1, and how far they are, 0 to 1. */
  by: number;
  progress: number;
  /** Carried into its carrier's own ring while the carrier's own flag is away: waiting there. */
  waiting: boolean;
}

/** The match's tallies for the debrief. */
export interface CtfStats {
  /** Flags each team returned home. */
  returns: [number, number];
  /** Tanks each team lost (the crew's counted in team 0's). */
  lost: [number, number];
  /** AI tanks each team had replaced (reinforcements on). */
  reinforced: [number, number];
  /** Knocked out by the crew, and by its allies (tanks and guns). */
  crewKills: number;
  allyKills: number;
  /** Times the crew's tank was knocked out, and how long it carried their flag, s. */
  crewLost: number;
  carried: number;
}

/** Capture the flag as both pages share it (the `ctf` event). */
export interface CtfShared {
  phase: CtfPhase;
  size: number;
  length: CtfLength;
  guns: boolean;
  reinforce: boolean;
  remains: boolean;
  style: CtfStyle;
  difficulty: CtfDifficulty;
  /** Since it started, s (the guest's runs on between messages), and its limit, s. */
  time: number;
  limit: number;
  /** Captures to win. */
  captures: number;
  score: [number, number];
  flags: [CtfFlag, CtfFlag];
  /** Since the crew's tank was disabled or knocked out, whichever came first, s; -1 in action. */
  crewDown: number;
  /** The crew's tank is knocked out (else, with crewDown >= 0, disabled and still fighting). */
  crewOut: boolean;
  /** The remains left by replaced tanks: x, z, heading and team, four numbers each. */
  wrecks: number[];
  /** The carriers' smoke clouds still hanging: x, z and when each was laid (the match's time, s), three numbers each. */
  smoke: number[];
  stats: CtfStats;
  v: number;
}

/** The settings the next match starts with (the menu's rows). */
export interface CtfSettings {
  size: number;
  length: CtfLength;
  guns: boolean;
  reinforce: boolean;
  /** A replaced tank leaves smaller remains where it was knocked out (true), or nothing (false). */
  remains: boolean;
  /** Both AI teams' mix of personalities (CTF_STYLE_MIX). */
  style: CtfStyle;
  /** How good each side's crews are (CTF_DIFFICULTY). */
  difficulty: CtfDifficulty;
}

export function defaultCtfSettings(): CtfSettings {
  return { size: CTF.size, length: CTF.length, guns: false, reinforce: true, remains: true, style: 'standard', difficulty: 'normal' };
}

function freshFlag(x: number, z: number): CtfFlag {
  return { at: 'home', carrier: -1, x, z, left: 0, by: -1, progress: 0, waiting: false };
}

function freshStats(): CtfStats {
  return { returns: [0, 0], lost: [0, 0], reinforced: [0, 0], crewKills: 0, allyKills: 0, crewLost: 0, carried: 0 };
}

export function noCtf(): CtfShared {
  return {
    phase: 'off',
    ...defaultCtfSettings(),
    time: 0,
    limit: CTF.lengths[CTF.length].limit,
    captures: CTF.lengths[CTF.length].captures,
    score: [0, 0],
    flags: [freshFlag(0, 0), freshFlag(0, 0)],
    crewDown: -1,
    crewOut: false,
    wrecks: [],
    smoke: [],
    stats: freshStats(),
    v: 0,
  };
}

/** Each team's flag's mast on `map`. */
export function flagHomes(map: Readonly<MapDef>): [[number, number], [number, number]] {
  const t = map.teams;
  // A map without teams: the start, and 1,100 m ahead of it (as the skirmish's homes).
  if (!t)
    return [
      [map.start.x, map.start.z],
      [map.start.x - Math.sin(map.start.heading) * 1100, map.start.z - Math.cos(map.start.heading) * 1100],
    ];
  return [
    [t[0].flag.x, t[0].flag.z],
    [t[1].flag.x, t[1].flag.z],
  ];
}

/** A team's spawn as a match keeps it: its name, its place facing the way out, and its slots (clear ground, CTF.spawn.gap apart). */
export interface CtfSpawn {
  name: string;
  x: number;
  z: number;
  heading: number;
  slots: readonly (readonly [number, number, number])[];
}

/** Each team's spawns on `map`: its teams' spawns, else its start alone (teamStarts). */
export function ctfSpawns(map: Readonly<MapDef>): [CtfSpawn[], CtfSpawn[]] {
  const starts = teamStarts(map);
  const out: [CtfSpawn[], CtfSpawn[]] = [[], []];
  for (let t = 0; t < 2; t++) {
    const list = map.teams?.[t].spawns ?? [{ name: 'start', ...starts[t] }];
    for (const s of list) out[t].push({ name: s.name, x: s.x, z: s.z, heading: s.heading, slots: spawnSlots(s.x, s.z, s.heading) });
  }
  return out;
}

/**
 * A spawn's MAX_SIDE slots at (x, z) facing `heading`: a column out along
 * its way out, CTF.spawn.gap apart, the first on the spawn itself, so the
 * tanks of one spawn drive out one after another, the front one first (an
 * AI tank follows a friend driving ahead, no faster). A slot an AI tank
 * couldn't stand on (in a wood, by a wall, in the river) gives way to the
 * next free place in a line abreast.
 */
export function spawnSlots(x: number, z: number, heading: number): [number, number, number][] {
  const g = CTF.spawn.gap;
  // Ahead of heading h is (−sin h, −cos h).
  const ax = -Math.sin(heading);
  const az = -Math.cos(heading);
  const spare = lineAbreast(x, z, heading, 2 * MAX_SIDE, g);
  const out: [number, number, number][] = [];
  const far = (px: number, pz: number) => out.every((p) => Math.hypot(p[0] - px, p[1] - pz) >= g * 0.9);
  for (let k = 0; k < MAX_SIDE; k++) {
    const px = x + ax * k * g;
    const pz = z + az * k * g;
    if (!allyBlocked(px, pz) && far(px, pz)) out.push([px, pz, heading]);
    else {
      const p = spare.find((q) => far(q[0], q[1]));
      if (p) out.push([p[0], p[1], heading]);
    }
  }
  return out;
}

/**
 * Which spawn each of a team's `size` tanks (0 the crew's when `crew`)
 * starts a match at: each AI tank at its lane's (its slot in the team
 * brain, k less the crew, round the spawns) while that side spawn has no
 * one yet, else the back spawn, the crew at the back; then a side spawn
 * left empty takes the last AI tank from the back. So the side spawns take
 * one each and the back the rest (John, 2026-12-12: 3, 1 and 1 at five a
 * side, both teams alike).
 */
export function startSpawns(size: number, crew: boolean, count: number): number[] {
  const at: number[] = [];
  const taken = new Array<number>(count).fill(0);
  for (let k = 0; k < size; k++) {
    const lane = count <= 1 || (crew && k === 0) ? 0 : (crew ? k - 1 : k) % count;
    const s = lane > 0 && taken[lane] === 0 ? lane : 0;
    at.push(s);
    taken[s]++;
  }
  for (let s = 1; s < count; s++) {
    if (taken[s] > 0) continue;
    for (let k = size - 1; k >= (crew ? 1 : 0); k--) {
      if (at[k] !== 0 || taken[0] <= 1) continue;
      at[k] = s;
      taken[0]--;
      taken[s]++;
      break;
    }
  }
  return at;
}

/**
 * Each team's tanks at their spawns (startSpawns), `size` a side: each
 * spawn's in a column out along its way (spawnSlots), the AI tanks in
 * order from the front and the crew's at the back of it, so it never holds
 * them up.
 */
export function ctfStartPlaces(spawns: readonly (readonly CtfSpawn[])[], size: number, crew: boolean): [number, number, number][][] {
  return spawns.map((list, t) => {
    const withCrew = crew && t === 0;
    const at = startSpawns(size, withCrew, list.length);
    const taken = new Array<number>(list.length).fill(0);
    for (const s of at) taken[s]++;
    const out: [number, number, number][] = [];
    const placed = new Array<number>(list.length).fill(0);
    for (let k = 0; k < size; k++) {
      const s = list[at[k]];
      // The crew last in its column; each AI tank in order from the front.
      const j = withCrew && k === 0 ? taken[at[k]] - 1 : placed[at[k]]++;
      const slot = s.slots[Math.min(taken[at[k]] - 1 - j, s.slots.length - 1)];
      out.push([slot[0], slot[1], s.heading]);
    }
    return out;
  });
}

/** Options for a match's start. */
export interface CtfStart {
  /** The crew in it (false in the headless AI-against-AI test). */
  crew?: boolean;
  seed?: number;
  /** The dev menu's tuning, on top of the difficulty's (ctfTuning); its `skill` isn't used. */
  tuning?: Readonly<FightTuning>;
  /** A practice shortcut's layout. */
  practice?: CtfPractice;
  /** Each team's AI tanks' personalities in AI order, if not the style's (the headless probes). */
  personas?: readonly (readonly Persona[])[];
  /** Each team's size, if not the setting's (the headless outnumbered-defence test). */
  sizes?: readonly [number, number];
}

/** A match: its fight, its flags, its clock and score. The host steps it. */
export class CaptureTheFlag {
  phase: CtfPhase = 'off';
  settings: CtfSettings = defaultCtfSettings();
  time = 0;
  readonly score: [number, number] = [0, 0];
  readonly flags: [CtfFlag, CtfFlag] = [freshFlag(0, 0), freshFlag(0, 0)];
  crewDown = -1;
  crewOut = false;
  /** Remains: x, z, heading, team for each, oldest first. */
  readonly wrecks: number[] = [];
  stats: CtfStats = freshStats();
  /** Bumped on every change both pages must agree on. */
  version = 0;
  /** Set when the crew's replacement tank is due: where it stands (the caller places, mends and fades). Cleared by the caller. */
  crewBack: { x: number; z: number; heading: number; spawn: string } | null = null;
  /** The brains' view of the flags (the fight's `flags` while a match is on). */
  readonly brainFlags: BrainFlags = { x: [0, 0], z: [0, 0], homeX: [0, 0], homeZ: [0, 0], home: [true, true], carrier: [-1, -1] };
  private homes: [[number, number], [number, number]] = [
    [0, 0],
    [0, 0],
  ];
  /** Each team's spawns (ctfSpawns). */
  private spawns: [CtfSpawn[], CtfSpawn[]] = [[], []];
  private crew = true;
  /** Each tank down since, s (-1 in action). */
  private readonly down = new Float32Array(MAX_FIGHT).fill(-1);
  /** The carriers' smoke clouds (laidAt on the match's time), oldest first. */
  readonly smoke: SmokeCloud[] = [];
  /** Each tank carrying since, s, and the mortar's volleys it has fired since. */
  private readonly carryingFor = new Float32Array(MAX_FIGHT);
  private readonly volleys = new Uint8Array(MAX_FIGHT);
  /** Each team has smoked the other's farm this push (CTF.screen). */
  private readonly screened = [false, false];
  private positions: readonly MapPosition[] = [];
  /** The step's context for the fight: the caller's, its sight check also stopped by the carriers' smoke. */
  private outer: Readonly<FightContext> | null = null;
  private readonly inner: FightContext = {
    crew: { in: false, alive: false, x: 0, z: 0, heading: 0, speed: 0, turretYaw: 0, firedAgo: Infinity },
    clear: (a: Readonly<Vec3>, b: Readonly<Vec3>) => (this.outer === null || this.outer.clear(a, b)) && this.smokeClear(a, b),
    hold: false,
  };

  constructor(readonly fight: AiFight) {}

  get on(): boolean {
    return this.phase === 'on';
  }

  get lengthOf(): { captures: number; limit: number } {
    return CTF.lengths[this.settings.length];
  }

  /** Start a match on `map` with `settings`. */
  start(map: Readonly<MapDef>, settings: Readonly<CtfSettings>, opts: CtfStart = {}): void {
    this.settings = { ...settings, size: Math.max(1, Math.min(MAX_SIDE, Math.floor(settings.size))) };
    this.crew = opts.crew ?? true;
    const n = this.settings.size;
    this.homes = flagHomes(map);
    this.spawns = ctfSpawns(map);
    const sizes: [number, number] = opts.sizes ? [Math.min(MAX_SIDE, opts.sizes[0]), Math.min(MAX_SIDE, opts.sizes[1])] : [n, n];
    const placesFor = ctfStartPlaces(this.spawns, Math.max(sizes[0], sizes[1]), this.crew);
    const places = sizes.map((m, t) => placesFor[t].slice(0, m));
    const guns = this.settings.guns && map.teams ? [map.teams[0].guns, opts.practice === 'their-flag' ? [] : map.teams[1].guns] : undefined;
    const practice = opts.practice;
    if (practice) this.practicePlaces(places, practice);
    this.fight.start({
      sizes,
      crew: this.crew,
      places,
      positions: (this.positions = map.positions ?? []),
      homes: this.homes,
      graph: map.roadGraph,
      seed: opts.seed ?? CTF.seed,
      tuning: ctfTuning(this.settings.difficulty, opts.tuning),
      guns,
      personas: opts.personas ?? [styleMix(this.settings.style, sizes[0]), styleMix(this.settings.style, sizes[1])],
      wreckShots: true,
    });
    this.fight.stance[0] = 'ctf';
    this.fight.stance[1] = 'ctf';
    this.fight.flags = this.brainFlags;
    this.time = 0;
    this.score[0] = this.score[1] = 0;
    for (let t = 0; t < 2; t++) this.flags[t] = freshFlag(this.homes[t][0], this.homes[t][1]);
    this.crewDown = -1;
    this.crewOut = false;
    this.crewBack = null;
    this.wrecks.length = 0;
    this.smoke.length = 0;
    this.volleys.fill(0);
    this.screened[0] = this.screened[1] = false;
    this.stats = freshStats();
    this.down.fill(-1);
    if (practice === 'carrying' && this.crew) this.carry(1, 0);
    this.phase = 'on';
    this.syncBrains();
    this.version++;
  }

  /** The practice shortcuts' layouts (docs/ctf.md, Headset check). */
  private practicePlaces(places: [number, number, number][][], practice: CtfPractice): void {
    const [h0, h1] = this.homes;
    const toHome = headingTo(h1[0], h1[1], h0[0], h0[1]);
    const toThem = headingTo(h0[0], h0[1], h1[0], h1[1]);
    const d = Math.hypot(h1[0] - h0[0], h1[1] - h0[1]) || 1;
    const ux = (h1[0] - h0[0]) / d;
    const uz = (h1[1] - h0[1]) / d;
    const P = CTF.practice;
    const put = (team: Team, k: number, x: number, z: number, h: number) => {
      const p = lineAbreast(x, z, h, 1, 8)[0] ?? [x, z, h];
      places[team][k] = [p[0], p[1], h];
    };
    if (practice === 'their-flag') {
      // Parked by their flag, on our side of its mast, facing home.
      put(0, 0, h1[0] - ux * P.flag, h1[1] - uz * P.flag, toHome);
    } else if (practice === 'carrying') {
      // Their flag aboard, 300 m from home; two of theirs 250 m behind, coming on.
      const x = h0[0] + ux * P.home;
      const z = h0[1] + uz * P.home;
      put(0, 0, x, z, toHome);
      const chase = lineAbreast(x + ux * P.chasers, z + uz * P.chasers, toHome, 2, 40);
      for (let k = 0; k < chase.length && k < places[1].length; k++) places[1][k] = chase[k];
    } else {
      // Defend: the crew at our farm, two of theirs 220 m out, coming for our flag.
      put(0, 0, h0[0] + ux * 45, h0[1] + uz * 45, toThem);
      const raid = lineAbreast(h0[0] + ux * P.attackers, h0[1] + uz * P.attackers, toHome, 2, 50);
      for (let k = 0; k < raid.length && k < places[1].length; k++) places[1][k] = raid[k];
    }
  }

  /** Stop it: every AI tank and gun goes. */
  stop(): void {
    // The fight is shared with the skirmish: only this match's own is stopped.
    this.crewBack = null;
    if (this.phase !== 'off') {
      this.fight.stop();
      this.fight.flags = null;
      this.phase = 'off';
      this.version++;
    }
  }

  /** `dt` s on: the fight, the flags, the replacements and the result. */
  step(dt: number, ctx: Readonly<FightContext>, out: FightShot[]): void {
    out.length = 0;
    if (!this.on) return;
    this.time += dt;
    const inner = this.inner;
    this.outer = ctx;
    inner.crew = ctx.crew;
    inner.hold = ctx.hold;
    this.fight.step(dt, inner, out);
    this.losses(dt);
    this.rules(dt, ctx);
    this.mortars(dt);
    this.screens();
    this.syncBrains();
    const win = this.lengthOf.captures;
    let result: CtfPhase | null = null;
    if (this.score[0] >= win) result = 'won';
    else if (this.score[1] >= win) result = 'lost';
    else if (this.time >= this.lengthOf.limit)
      result = this.score[0] > this.score[1] ? 'won' : this.score[1] > this.score[0] ? 'lost' : 'draw';
    if (result) {
      this.phase = result;
      this.fight.stance[0] = this.fight.stance[1] = 'hold';
      this.fight.flags = null;
      this.version++;
    }
  }

  /** Tanks knocked out (a carrier drops its flag), and their replacements when due. */
  private losses(dt: number): void {
    const f = this.fight;
    for (let i = 0; i < MAX_FIGHT; i++) {
      const u = f.units[i];
      // A burnt-out wreck (not there) still waits for its replacement.
      if (!u.present && (!u.ai || this.down[i] < 0)) continue;
      if (!u.ai) {
        this.crewLoss(i, u, dt);
        continue;
      }
      if (u.alive) {
        this.down[i] = -1;
        continue;
      }
      if (this.down[i] < 0) {
        // Just knocked out.
        this.down[i] = 0;
        this.lose(u);
        this.version++;
        continue;
      }
      this.down[i] += dt;
      // The wreck burns out to its remains, after a while or hit again (docs/ctf.md, "Wrecks").
      if (u.present && (this.down[i] >= CTF.burnOut || u.hitAgain)) {
        this.wreck(u.x, u.z, u.heading, u.team);
        f.burnOut(i);
        this.version++;
      }
      if (this.settings.reinforce && this.down[i] >= CTF.reinforce) {
        const s = this.spawnFor(i, u.team, u.slot);
        if (!s) continue;
        const p = this.slotAt(s, i);
        if (u.present) this.wreck(u.x, u.z, u.heading, u.team);
        f.revive(i, p[0], p[1], s.heading);
        this.stats.reinforced[u.team]++;
        this.down[i] = -1;
        this.version++;
      }
    }
    this.stats.crewKills = this.crew ? f.units[0].kills : 0;
    this.stats.allyKills = f.kills(0, true);
  }

  /** Tank `u` lost: counted, and its flag dropped where it stands. */
  private lose(u: Readonly<AiTank>): void {
    this.stats.lost[u.team]++;
    if (!u.ai) this.stats.crewLost++;
    if (u.carrying) this.drop(1 - u.team, u.x, u.z);
  }

  /**
   * The crew's tank (fight id `i`): its clock runs from when it was
   * disabled (still fighting where it stands) or knocked out, whichever came
   * first, and at CTF.crewBack s the crew has a new tank. Knocked out, it
   * is lost then (its flag dropped); only disabled, as the crew bails out.
   * Mended meanwhile (Combat → Damage → Repair), the clock stops.
   */
  private crewLoss(i: number, u: Readonly<AiTank>, dt: number): void {
    const disabled = u.alive && this.inner.crew.disabled === true;
    if (u.alive && !disabled) {
      if (this.down[i] >= 0) this.version++;
      this.down[i] = -1;
      this.crewDown = -1;
      this.crewOut = false;
      return;
    }
    if (!u.alive && !this.crewOut) {
      // Just knocked out.
      this.crewOut = true;
      this.lose(u);
      this.version++;
    }
    if (this.down[i] < 0) {
      // Just disabled or knocked out: the clock starts.
      this.down[i] = 0;
      this.version++;
    } else this.down[i] += dt;
    this.crewDown = this.down[i];
    if (this.down[i] < CTF.crewBack || this.crewBack !== null) return;
    // Bailing out of a disabled tank: it is lost too.
    if (!this.crewOut) this.lose(u);
    const s = this.spawnFor(i, 0, 0);
    const p = this.slotAt(s, i);
    this.wreck(u.x, u.z, u.heading, 0);
    this.fight.revive(i, p[0], p[1], s.heading);
    this.crewBack = { x: p[0], z: p[1], heading: s.heading, spawn: s.name };
    this.crewDown = -1;
    this.crewOut = false;
    this.down[i] = -1;
    this.version++;
  }

  /**
   * Where tank `i` of `team` (its lane `lane`) comes back: among the spawns
   * no live enemy tank is within CTF.spawn.clear of, its lane's, else the
   * one farthest from them; none clear, the farthest anyway.
   */
  spawnFor(i: number, team: Team, lane: number): CtfSpawn {
    const list = this.spawns[team];
    const own = list.length > 0 ? lane % list.length : 0;
    let best = own;
    let bestD = -1;
    for (let s = 0; s < list.length; s++) {
      const d = this.nearestEnemy(team, list[s].x, list[s].z, i);
      if (s === own && d >= CTF.spawn.clear) return list[s];
      if (d > bestD) {
        bestD = d;
        best = s;
      }
    }
    return list[best];
  }

  /** The distance from (x, z) to the nearest live tank not of `team` (but `skip`), m (Infinity none). */
  private nearestEnemy(team: Team, x: number, z: number, skip: number): number {
    let d = Infinity;
    for (let k = 0; k < MAX_FIGHT; k++) {
      const e = this.fight.units[k];
      if (k === skip || !e.present || !e.alive || e.team === team) continue;
      d = Math.min(d, Math.hypot(e.x - x, e.z - z));
    }
    return d;
  }

  /** Spawn `s`'s first slot no other live tank is within CTF.spawn.room of (else the roomiest), for tank `i`. */
  private slotAt(s: CtfSpawn, i: number): readonly [number, number, number] {
    let best = s.slots[0] ?? ([s.x, s.z, s.heading] as const);
    let room = -1;
    for (const slot of s.slots) {
      let near = Infinity;
      for (let k = 0; k < MAX_FIGHT; k++) {
        const u = this.fight.units[k];
        if (k === i || !u.present || !u.alive) continue;
        near = Math.min(near, Math.hypot(u.x - slot[0], u.z - slot[1]));
      }
      if (near >= CTF.spawn.room) return slot;
      if (near > room) {
        room = near;
        best = slot;
      }
    }
    return best;
  }

  /** A tank replaced: the remains it leaves where it was knocked out (none with `remains` off). */
  private wreck(x: number, z: number, heading: number, team: Team): void {
    if (!this.settings.remains) return;
    if (this.wrecks.length >= 4 * CTF.wrecks) this.wrecks.splice(0, 4);
    this.wrecks.push(Math.round(x * 10) / 10, Math.round(z * 10) / 10, Math.round(heading * 1000) / 1000, team);
  }

  /** Team `t`'s flag dropped at (x, z). */
  private drop(t: number, x: number, z: number): void {
    const flag = this.flags[t];
    const c = this.fight.units[flag.carrier];
    if (c) c.carrying = false;
    flag.at = 'dropped';
    flag.carrier = -1;
    flag.x = x;
    flag.z = z;
    flag.left = CTF.dropReturn;
    flag.by = -1;
    flag.progress = 0;
    flag.waiting = false;
    this.version++;
  }

  /** Team `t`'s flag home at its mast. */
  private home(t: number): void {
    const flag = this.flags[t];
    const c = this.fight.units[flag.carrier];
    if (c) c.carrying = false;
    flag.at = 'home';
    flag.carrier = -1;
    flag.x = this.homes[t][0];
    flag.z = this.homes[t][1];
    flag.by = -1;
    flag.progress = 0;
    flag.waiting = false;
    this.version++;
  }

  /** Team `t`'s flag taken by tank `id`. */
  private carry(t: number, id: number): void {
    const flag = this.flags[t];
    const c = this.fight.units[id];
    flag.at = 'carried';
    flag.carrier = id;
    flag.x = c.x;
    flag.z = c.z;
    flag.by = -1;
    flag.progress = 0;
    flag.waiting = false;
    c.carrying = true;
    c.treeIn = 0;
    this.carryingFor[id] = 0;
    this.volleys[id] = 0;
    this.version++;
  }

  /** Whether the line from `a` to `b` (world space) passes clear of the carriers' smoke now. */
  smokeClear(a: Readonly<Vec3>, b: Readonly<Vec3>): boolean {
    return !smokeBlocks(this.smoke, this.time, a, b);
  }

  /** The carriers' smoke mortars: each volley when it is due, and the clouds gone thin cleared away. */
  private mortars(dt: number): void {
    const M = CTF.mortar;
    for (let k = this.smoke.length - 1; k >= 0; k--) {
      if (this.time - this.smoke[k].laidAt >= SMOKE_LIFE) {
        this.smoke.splice(k, 1);
        this.version++;
      }
    }
    const units = this.fight.units;
    for (let i = 0; i < MAX_FIGHT; i++) {
      const u = units[i];
      if (!u.present || !u.alive || !u.carrying) continue;
      this.carryingFor[i] += dt;
      const v = this.volleys[i];
      if (v >= M.volleys.length || this.carryingFor[i] < M.volleys[v]) continue;
      this.volleys[i] = v + 1;
      // Towards the nearest enemy known, else behind (heading 0 faces −z: behind is +z).
      const e = this.fight.nearestKnown(u, M.threat);
      const foe = e >= 0 ? units[e] : null;
      const away = foe ? Math.atan2(foe.x - u.x, foe.z - u.z) : Math.atan2(Math.sin(u.heading), Math.cos(u.heading));
      const reach = foe ? Math.min(M.out, Math.hypot(foe.x - u.x, foe.z - u.z) / 2) : M.back;
      // A unit way out (dx, dz) and across it (dz, −dx).
      const dx = Math.sin(away);
      const dz = Math.cos(away);
      for (const side of [-M.side, M.side]) {
        const x = u.x + dx * reach + dz * side;
        const z = u.z + dz * reach - dx * side;
        this.smoke.push({ x, y: driveHeight(x, z), z, laidAt: this.time });
      }
      this.version++;
    }
  }

  /** Smoke on the farm as a team's takers go in (CTF.screen). */
  private screens(): void {
    const S = CTF.screen as { on: boolean; rounds: number; at: number; near: number; guns: boolean };
    if (!S.on) return;
    const units = this.fight.units;
    for (let t = 0; t < 2; t++) {
      const brain = this.fight.brains[t];
      if (!brain.pushing) {
        this.screened[t] = false;
        continue;
      }
      if (this.screened[t]) continue;
      const other = 1 - t;
      const fx = this.homes[other][0];
      const fz = this.homes[other][1];
      let near = false;
      for (const u of units)
        if (u.present && u.alive && u.team === t && !u.gun && u.job.kind === 'take' && Math.hypot(u.x - fx, u.z - fz) < S.at) near = true;
      if (!near) continue;
      this.screened[t] = true;
      let rounds = S.rounds;
      // Their guns first (dug in where everyone knows), then the tanks we know of near the flag.
      for (let k = 0; k < 2 * units.length; k++) {
        const e = units[k % units.length];
        if (rounds <= 0) break;
        if (e.gun !== k < units.length) continue;
        if (
          !e.present ||
          !e.alive ||
          e.team !== other ||
          !(e.gun ? S.guns : e.known) ||
          Math.hypot(e.x - fx, e.z - fz) > (e.gun ? Infinity : S.near)
        )
          continue;
        this.smoke.push({ x: e.x, y: driveHeight(e.x, e.z), z: e.z, laidAt: this.time });
        rounds--;
      }
      // The rest onto the fighting positions nearest the flag, nearest first.
      let last = -1;
      for (; rounds > 0; rounds--) {
        let best = -1;
        let bestD: number = S.near;
        for (let p = 0; p < this.positions.length; p++) {
          const pos = this.positions[p];
          const d = Math.hypot(pos.x - fx, pos.z - fz);
          if (d < bestD && d > (last >= 0 ? Math.hypot(this.positions[last].x - fx, this.positions[last].z - fz) : -1)) {
            best = p;
            bestD = d;
          }
        }
        if (best < 0) break;
        last = best;
        const pos = this.positions[best];
        this.smoke.push({ x: pos.x, y: driveHeight(pos.x, pos.z), z: pos.z, laidAt: this.time });
      }
      while (this.smoke.length > SMOKE.max) this.smoke.shift();
      this.version++;
    }
  }

  /** The flags' rules this step. */
  private rules(dt: number, ctx: Readonly<FightContext>): void {
    const units = this.fight.units;
    for (let i = 0; i < MAX_FIGHT; i++) units[i].atFlag = false;
    if (this.crew && this.flags[1].carrier === 0) this.stats.carried += dt;
    for (let t = 0; t < 2; t++) {
      const flag = this.flags[t];
      const other = 1 - t;
      if (flag.at === 'carried') {
        const c = units[flag.carrier];
        if (!c?.present || !c.alive) {
          this.drop(t, c ? c.x : flag.x, c ? c.z : flag.z);
          continue;
        }
        flag.x = c.x;
        flag.z = c.z;
        // Into its own ring: a capture, if its own flag is at home; else it waits there.
        const own = this.homes[other];
        const inRing = Math.hypot(c.x - own[0], c.z - own[1]) < CTF.ring;
        const waiting = inRing && this.flags[other].at !== 'home';
        if (waiting !== flag.waiting) {
          flag.waiting = waiting;
          this.version++;
        }
        if (inRing && !waiting) {
          this.score[other]++;
          this.home(t);
        }
        continue;
      }
      const home = flag.at === 'home';
      if (!home) {
        flag.left -= dt;
        if (flag.left <= 0) {
          this.home(t);
          continue;
        }
      }
      const reach = home ? CTF.ring : CTF.reach;
      // Who is at it: the one already at it if still there, else the nearest halted there.
      let by = flag.by >= 0 && this.atIt(units[flag.by], flag, reach, home, t, ctx) ? flag.by : -1;
      if (by < 0) {
        let bestD = Infinity;
        for (let i = 0; i < MAX_FIGHT; i++) {
          const u = units[i];
          if (!this.atIt(u, flag, reach, home, t, ctx)) continue;
          const d = Math.hypot(u.x - flag.x, u.z - flag.z);
          if (d < bestD) {
            bestD = d;
            by = i;
          }
        }
      }
      if (by !== flag.by) {
        flag.by = by;
        flag.progress = 0;
        this.version++;
      }
      if (by < 0) continue;
      units[by].atFlag = units[by].ai;
      flag.progress += dt / (home ? CTF.takeFor : CTF.pickFor);
      if (flag.progress < 1) continue;
      const u = units[by];
      if (!home && u.team === t) {
        this.stats.returns[t]++;
        this.home(t);
      } else {
        this.carry(t, by);
      }
    }
  }

  /** Whether tank `u` is halted at team `t`'s flag, able to take it from home (the other side) or return or pick it up dropped. */
  private atIt(u: AiTank | undefined, flag: CtfFlag, reach: number, home: boolean, t: number, ctx: Readonly<FightContext>): boolean {
    if (!u?.present || !u.alive || u.gun) return false;
    if (home && u.team === t) return false;
    // A tank already carrying a flag can't take another; the crew's speed is its own.
    if (u.carrying && u.team !== t) return false;
    const speed = u.ai ? u.speed : ctx.crew.speed;
    if (Math.abs(speed) >= CTF.halted) return false;
    return Math.hypot(u.x - flag.x, u.z - flag.z) < reach;
  }

  /** The brains' view of the flags; a change makes both think again at once. */
  private syncBrains(): void {
    const b = this.brainFlags;
    let changed = false;
    for (let t = 0; t < 2; t++) {
      const f = this.flags[t];
      const home = f.at === 'home';
      if (b.home[t] !== home || b.carrier[t] !== f.carrier) changed = true;
      b.x[t] = f.x;
      b.z[t] = f.z;
      b.homeX[t] = this.homes[t][0];
      b.homeZ[t] = this.homes[t][1];
      b.home[t] = home;
      b.carrier[t] = f.carrier;
    }
    if (changed) for (const brain of this.fight.brains) brain.thinkIn = 0;
  }

  /** As both pages share it. */
  shared(): CtfShared {
    const L = this.lengthOf;
    return {
      phase: this.phase,
      ...this.settings,
      time: this.time,
      limit: L.limit,
      captures: L.captures,
      score: [this.score[0], this.score[1]],
      flags: [{ ...this.flags[0] }, { ...this.flags[1] }],
      crewDown: this.crewDown,
      crewOut: this.crewOut,
      wrecks: [...this.wrecks],
      smoke: this.smoke.flatMap((c) => [Math.round(c.x * 10) / 10, Math.round(c.z * 10) / 10, Math.round(c.laidAt * 100) / 100]),
      stats: { ...this.stats, returns: [...this.stats.returns], lost: [...this.stats.lost], reinforced: [...this.stats.reinforced] },
      v: this.version,
    };
  }
}

/** Read capture the flag's shared state, or null if it is malformed. */
export function parseCtf(raw: unknown): CtfShared | null {
  const e = raw as Partial<Record<keyof CtfShared, unknown>>;
  const phases: readonly CtfPhase[] = ['off', 'on', 'won', 'lost', 'draw'];
  if (!phases.includes(e?.phase as CtfPhase)) return null;
  const num = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
  const pair = (v: unknown): [number, number] => (Array.isArray(v) ? [num(v[0], 0), num(v[1], 0)] : [0, 0]);
  const flag = (v: unknown): CtfFlag => {
    const f = (v ?? {}) as Partial<Record<keyof CtfFlag, unknown>>;
    const at = f.at === 'carried' || f.at === 'dropped' ? f.at : 'home';
    return {
      at,
      carrier: at === 'carried' ? num(f.carrier, -1) : -1,
      x: num(f.x, 0),
      z: num(f.z, 0),
      left: num(f.left, 0),
      by: num(f.by, -1),
      progress: Math.max(0, Math.min(1, num(f.progress, 0))),
      waiting: f.waiting === true,
    };
  };
  const flags = Array.isArray(e.flags) ? e.flags : [];
  const lengths: readonly CtfLength[] = ['short', 'standard', 'long'];
  const length = lengths.includes(e.length as CtfLength) ? (e.length as CtfLength) : CTF.length;
  const st = (e.stats ?? {}) as Partial<Record<keyof CtfStats, unknown>>;
  const wrecks = Array.isArray(e.wrecks) ? e.wrecks.slice(0, 4 * CTF.wrecks).map((v) => num(v, 0)) : [];
  wrecks.length -= wrecks.length % 4;
  const smoke = Array.isArray(e.smoke) ? e.smoke.slice(0, 3 * 4 * MAX_FIGHT).map((v) => num(v, 0)) : [];
  smoke.length -= smoke.length % 3;
  return {
    phase: e.phase as CtfPhase,
    size: num(e.size, CTF.size),
    length,
    guns: e.guns === true,
    reinforce: e.reinforce !== false,
    remains: e.remains !== false,
    style: CTF_STYLES.includes(e.style as CtfStyle) ? (e.style as CtfStyle) : 'standard',
    difficulty: CTF_DIFFICULTIES.includes(e.difficulty as CtfDifficulty) ? (e.difficulty as CtfDifficulty) : 'normal',
    time: num(e.time, 0),
    limit: num(e.limit, CTF.lengths[length].limit),
    captures: num(e.captures, CTF.lengths[length].captures),
    score: pair(e.score),
    flags: [flag(flags[0]), flag(flags[1])],
    crewDown: num(e.crewDown, -1),
    crewOut: e.crewOut === true,
    wrecks,
    smoke,
    stats: {
      returns: pair(st.returns),
      lost: pair(st.lost),
      reinforced: pair(st.reinforced),
      crewKills: num(st.crewKills, 0),
      allyKills: num(st.allyKills, 0),
      crewLost: num(st.crewLost, 0),
      carried: num(st.carried, 0),
    },
    v: num(e.v, 0),
  };
}

const LENGTH_NAMES: Readonly<Record<CtfLength, string>> = { short: 'short', standard: 'standard', long: 'long' };

/** Where a flag is, in a few words for the board's status. */
export function flagWhere(s: Readonly<CtfShared>, t: Team, homes?: readonly (readonly [number, number])[]): string {
  const f = s.flags[t];
  if (f.at === 'home') return f.by >= 0 && f.progress > 0 ? `being taken by ${who(f.by)}` : 'home';
  if (f.at === 'dropped') return `dropped, home in ${Math.ceil(Math.max(0, f.left))} s`;
  const name = who(f.carrier);
  if (!homes) return `${name} has it`;
  // How far the carrier is from its own home.
  const home = homes[1 - t];
  const d = Math.round(Math.hypot(f.x - home[0], f.z - home[1]) / 10) * 10;
  return `${name} has it, ${d} m out`;
}

function who(id: number): string {
  return id === 0 ? 'we' : fightName(id);
}

/** One line for the menu. */
export function ctfLine(s: Readonly<CtfShared>): string {
  const score = `Us ${s.score[0]}, them ${s.score[1]}`;
  switch (s.phase) {
    case 'off':
      return `${s.size} a side on Two Farms, ${LENGTH_NAMES[s.length]} (first to ${s.captures}, ${clock(s.limit)}). Not running`;
    case 'on': {
      const ours = flagWhere(s, 0);
      const theirs = flagWhere(s, 1);
      const down = s.crewDown >= 0 ? `. ${s.crewOut ? 'Knocked out' : 'Disabled'}: a new tank in ${crewBackIn(s.crewDown)} s` : '';
      return `${score}, ${clock(Math.max(0, s.limit - s.time))} left. Our flag: ${ours}. Theirs: ${theirs}${down}`;
    }
    default:
      return ctfDebrief(s);
  }
}

/** The debrief (docs/ctf-plan.md): the result, captures, flags returned, knocked out by the crew and allies, the crew's losses and time carrying. */
export function ctfDebrief(s: Readonly<CtfShared>): string {
  const result = s.phase === 'won' ? 'Won' : s.phase === 'lost' ? 'Lost' : 'A draw';
  const st = s.stats;
  return `${result} ${s.score[0]} to ${s.score[1]} in ${clock(s.time)}. Flags returned ${st.returns[0]}. Knocked out: you ${st.crewKills}, allies ${st.allyKills}. You were knocked out ${st.crewLost} ${st.crewLost === 1 ? 'time' : 'times'}, carried their flag ${clock(st.carried)}`;
}

/** The briefing on the board as it starts. */
export function ctfBrief(s: Readonly<CtfShared>, homes: readonly (readonly [number, number])[]): string {
  const d = Math.round(Math.hypot(homes[1][0] - homes[0][0], homes[1][1] - homes[0][1]) / 100) * 100;
  const allies = ['Baker', 'Charlie', 'Dog', 'Easy'].slice(0, Math.max(0, s.size - 1));
  const with_ =
    allies.length === 0
      ? ''
      : ` ${allies.length === 1 ? allies[0] : `${allies.slice(0, -1).join(', ')} and ${allies[allies.length - 1]}`} with us.`;
  return `Capture the flag: their flag is at the north farm, ${d.toLocaleString('en-GB')} m. Bring it home to ours.${with_} First to ${s.captures}`;
}

/**
 * A note for the board: its words, whether it is good or bad news, and the
 * commander's call for it (docs/ctf.md, "The commander": clips in
 * public/audio/commander, words in LINES in src/sim/commander-voice.ts).
 */
export interface CtfNote {
  text: string;
  tone?: 'good' | 'bad';
  say?: readonly string[];
}

/** The allies whose "has it" the commander can say (TEAM_NAMES[0] after Able). */
const SAID_NAMES: ReadonlySet<string> = new Set(['Baker', 'Charlie', 'Dog', 'Easy']);

/** Most captures the commander can count ("That's three to us"): the long match's. */
const SAID_SCORES = 3;

const score = (side: 'us' | 'them', n: number): readonly string[] => [`ctf-score-${side}-${Math.max(1, Math.min(SAID_SCORES, n))}`];

/** The brief's call; the board's words are ctfBrief's. */
export const CTF_BRIEF_SAY: readonly string[] = ['ctf-brief'];

/**
 * Whether a match has just begun, so the brief goes on this page's board
 * and is called: on now, and either off before or its clock gone back (a
 * new match over the old one). A guest who joins long after the start
 * isn't briefed.
 */
export function ctfBegun(was: Readonly<CtfShared>, now: Readonly<CtfShared>): boolean {
  if (now.phase !== 'on' || now.time > CTF.briefWithin) return false;
  return was.phase !== 'on' || now.time < was.time - CTF.briefWithin / 5;
}

/**
 * What changed between two of the match's states, as notes for the crew
 * board (docs/ctf.md, "The board"): flags taken, dropped, returned and
 * scored, our carrier waiting for our flag, the crew's replacement tank,
 * reinforcements, the result. Each says its commander's call, except our
 * own carrier dropping their flag (the knock-out is called instead).
 */
export function ctfNews(was: Readonly<CtfShared>, now: Readonly<CtfShared>): CtfNote[] {
  const out: CtfNote[] = [];
  if (now.phase !== 'on' && now.phase !== was.phase && was.phase === 'on') {
    const end = now.phase === 'won' ? 'ctf-won' : now.phase === 'lost' ? 'ctf-lost' : 'ctf-draw';
    out.push({ text: ctfDebrief(now), tone: now.phase === 'won' ? 'good' : now.phase === 'lost' ? 'bad' : undefined, say: [end] });
    return out;
  }
  if (now.phase !== 'on' || was.phase !== 'on') return out;
  for (let t = 0; t < 2; t++) {
    const a = was.flags[t];
    const b = now.flags[t];
    const ours = t === 0;
    const scoredBy = 1 - t;
    if (now.score[scoredBy] > was.score[scoredBy]) {
      const n = now.score[scoredBy];
      out.push(
        scoredBy === 0
          ? { text: `Flag home! That's ${n} to us`, tone: 'good', say: score('us', n) }
          : { text: `They've brought our flag home: ${n} to them`, tone: 'bad', say: score('them', n) },
      );
      continue;
    }
    if (a.at !== 'carried' && b.at === 'carried') {
      if (ours) out.push({ text: `They've got our flag! ${fightName(b.carrier)} has it`, tone: 'bad', say: ['ctf-our-flag-taken'] });
      else if (b.carrier === 0) out.push({ text: 'Flag aboard! Drive it home', tone: 'good', say: ['ctf-flag-aboard'] });
      else {
        const name = fightName(b.carrier);
        const say = SAID_NAMES.has(name) ? ['ctf-ally-has-it', `ctf-${name.toLowerCase()}-has-it`] : ['ctf-ally-has-it'];
        out.push({ text: `Their flag's ours! ${name} has it`, tone: 'good', say });
      }
    } else if (a.at === 'carried' && b.at === 'dropped') {
      if (ours) out.push({ text: 'Our flag is dropped: get to it to send it home', tone: 'good', say: ['ctf-our-flag-dropped'] });
      else if (a.carrier === 0) out.push({ text: 'We dropped their flag', tone: 'bad' });
      else out.push({ text: `${fightName(a.carrier)} dropped their flag`, tone: 'bad', say: ['ctf-carrier-down'] });
    } else if (a.at !== 'home' && b.at === 'home') {
      out.push(
        ours
          ? { text: "Our flag's back home", tone: 'good', say: ['ctf-our-flag-back'] }
          : { text: 'Their flag has gone back home', tone: 'bad', say: ['ctf-their-flag-back'] },
      );
    }
    if (!ours && b.at === 'carried' && b.waiting && !a.waiting)
      out.push({ text: "Our flag is taken: hold here until it's back", tone: 'bad', say: ['ctf-hold-here'] });
  }
  if (now.crewDown >= 0 && now.crewOut && !(was.crewDown >= 0 && was.crewOut)) {
    out.push({ text: `Knocked out! A new tank behind our farm in ${crewBackIn(now.crewDown)} s`, tone: 'bad', say: ['ctf-knocked-out'] });
  } else if (was.crewDown < 0 && now.crewDown >= 0) {
    out.push({ text: `Disabled! Keep firing: a new tank in ${crewBackIn(now.crewDown)} s`, tone: 'bad', say: ['ctf-disabled'] });
  }
  if (was.crewDown >= 0 && now.crewDown < 0) out.push({ text: 'New tank: back in the fight', tone: 'good', say: ['ctf-back-in'] });
  if (now.stats.reinforced[0] > was.stats.reinforced[0])
    out.push({ text: 'Reinforcements: a new tank of ours coming up', tone: 'good', say: ['ctf-reinforcements'] });
  if (now.stats.reinforced[1] > was.stats.reinforced[1])
    out.push({ text: 'Enemy reinforcements: another of theirs coming', tone: 'bad', say: ['ctf-enemy-reinforcements'] });
  return out;
}

/** The match clock's warnings, latest first: this long before the limit, s, and their note. */
const CLOCK_NOTES: readonly (readonly [number, CtfNote])[] = [
  [60, { text: 'One minute left', say: ['ctf-one-minute'] }],
  [300, { text: 'Five minutes left', say: ['ctf-five-minutes'] }],
];

/**
 * The clock's warning as the match's time passes from `was` to `now`, s,
 * against its `limit`, or null. Called every frame on both pages, so it
 * allocates nothing.
 */
export function ctfClockNote(was: number, now: number, limit: number): CtfNote | null {
  for (const [before, note] of CLOCK_NOTES) {
    const at = limit - before;
    if (at > 0 && was < at && now >= at) return note;
  }
  return null;
}

/** Whole seconds until the crew's new tank, from its time down (CtfShared.crewDown). */
export function crewBackIn(crewDown: number): number {
  return Math.ceil(Math.max(0, CTF.crewBack - crewDown));
}

/** How far through the replacement's fade the view is, 0 (clear) to 1 (black), from the crew's time down. */
export function crewFade(crewDown: number, sinceBack: number): number {
  if (crewDown >= 0) return Math.max(0, Math.min(1, (crewDown - (CTF.crewBack - CTF.fadeFor)) / CTF.fadeFor));
  return Math.max(0, Math.min(1, 1 - sinceBack / CTF.fadeFor));
}

/** How far the crew's team has got towards their flag, for the tests: along the way from home, m. */
export function towardThem(x: number, z: number, homes: readonly (readonly [number, number])[]): number {
  return along(x, z, homes[0], homes[1]);
}
