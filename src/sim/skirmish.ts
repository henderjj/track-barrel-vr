/**
 * Battle → Skirmish (F5.20, docs/tank-ai.md): the tank AI's own practice
 * mode, before capture the flag. Two equal teams on Two Farms, the crew's
 * Sherman and its allies at the south farm, the enemy at the north. Each
 * team first holds the positions in front of its farm (`hold`), then both
 * go to meet in the middle (`meet`): their brains send them to the forward
 * positions, the ridges, the ford copses and the village, and on to attack
 * if the line goes quiet. It ends when one side has no tank left in action,
 * or at the time limit (a draw). No flags yet: that is F5.22.
 *
 * Engine-free: the layout, the phases and the result, over an AiFight
 * (src/sim/tank-ai.ts). The host runs it; both pages show it.
 */

import { nerveWord } from './tank-tactics.js';
import { type MapDef, type MapStart } from './maps/map-def.js';
import { AiFight, type FightContext, type FightSetup, type FightShot, type FightTuning, MAX_SIDE, type Team } from './tank-ai.js';
import { headingTo } from './team-ai.js';
import { clock } from './combat.js';
import { allyBlocked } from './units.js';

/** The skirmish's numbers. */
export const SKIRMISH = {
  /** Tanks a side the menu offers, the crew's included, and the default. */
  sizes: [2, 3, 4, 5] as const,
  size: 3,
  /** Each team holds at home this long before they go to meet, s. */
  holdFor: 30,
  /** No result by then: a draw, s. */
  limit: 12 * 60,
  /** The tanks' start, m: in a line abreast this far apart, centred on the team's start. */
  spacing: 30,
  /** Contact: each team is put this far apart along the way between the homes, at the forward line, m. */
  contactGap: 520,
  seed: 5200,
} as const;

export type SkirmishPhase = 'off' | 'hold' | 'meet' | 'won' | 'lost' | 'draw';

/** The skirmish as both pages share it (part of the `units` event). */
export interface SkirmishShared {
  phase: SkirmishPhase;
  size: number;
  /** Since it started, s (the host's; the guest's runs on between messages). */
  time: number;
  /** Tanks in action each side, the crew's counted on its own. */
  ours: number;
  theirs: number;
  crewOut: boolean;
  /** Knocked out by the crew, and by its allies. */
  crewKills: number;
  allyKills: number;
}

export function noSkirmish(): SkirmishShared {
  return { phase: 'off', size: SKIRMISH.size, time: 0, ours: 0, theirs: 0, crewOut: false, crewKills: 0, allyKills: 0 };
}

/** Read the skirmish's shared state, or null if it is malformed. */
export function parseSkirmish(raw: unknown): SkirmishShared | null {
  const e = raw as Partial<Record<keyof SkirmishShared, unknown>>;
  const phases: readonly SkirmishPhase[] = ['off', 'hold', 'meet', 'won', 'lost', 'draw'];
  if (!phases.includes(e?.phase as SkirmishPhase)) return null;
  const num = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
  return {
    phase: e.phase as SkirmishPhase,
    size: num(e.size, SKIRMISH.size),
    time: num(e.time, 0),
    ours: num(e.ours, 0),
    theirs: num(e.theirs, 0),
    crewOut: e.crewOut === true,
    crewKills: num(e.crewKills, 0),
    allyKills: num(e.allyKills, 0),
  };
}

/** Where each team's home is on `map`: its teams' flags, or (no teams) its start and a point 1,100 m ahead of it. */
export function homesOf(map: Readonly<MapDef>): [[number, number], [number, number]] {
  if (map.teams)
    return [
      [map.teams[0].flag.x, map.teams[0].flag.z],
      [map.teams[1].flag.x, map.teams[1].flag.z],
    ];
  const s = map.start;
  return [
    [s.x, s.z],
    [s.x - Math.sin(s.heading) * 1100, s.z - Math.cos(s.heading) * 1100],
  ];
}

/** Each team's start: map.teams', or the map's start and a start facing it 1,100 m on. */
export function teamStarts(map: Readonly<MapDef>): [MapStart, MapStart] {
  if (map.teams) return [map.teams[0].start, map.teams[1].start];
  const homes = homesOf(map);
  return [map.start, { x: homes[1][0], z: homes[1][1], heading: headingTo(homes[1][0], homes[1][1], homes[0][0], homes[0][1]) }];
}

/** Each team's tanks in a line abreast at its start (teamStarts), `size` a side. */
export function startPlaces(map: Readonly<MapDef>, size: number): [number, number, number][][] {
  return teamStarts(map).map((s) => lineAbreast(s.x, s.z, s.heading, size, SKIRMISH.spacing));
}

/**
 * Contact (a headset check's shortcut): each team at its forward line,
 * `contactGap` apart across the middle, facing each other: in sight within
 * a minute or so.
 */
export function contactPlaces(map: Readonly<MapDef>, size: number): [number, number, number][][] {
  const [h0, h1] = homesOf(map);
  const dx = h1[0] - h0[0];
  const dz = h1[1] - h0[1];
  const d = Math.hypot(dx, dz) || 1;
  const mx = (h0[0] + h1[0]) / 2;
  const mz = (h0[1] + h1[1]) / 2;
  const half = SKIRMISH.contactGap / 2;
  const out: [number, number, number][][] = [];
  for (const side of [-1, 1]) {
    const x = mx + (side * half * dx) / d;
    const z = mz + (side * half * dz) / d;
    const h = side < 0 ? headingTo(h0[0], h0[1], h1[0], h1[1]) : headingTo(h1[0], h1[1], h0[0], h0[1]);
    out.push(lineAbreast(x, z, h, size, SKIRMISH.spacing * 2));
  }
  return out;
}

/**
 * `n` places in a line abreast through (x, z) across heading `h`, `gap` m
 * apart, the first in the middle, then left and right in turn; a place an
 * AI tank couldn't stand (in a wood, by a wall, in the river) is skipped
 * for the next one out, or one a gap further back.
 */
export function lineAbreast(x: number, z: number, h: number, n: number, gap: number): [number, number, number][] {
  const out: [number, number, number][] = [];
  // Right of heading h is (cos h, −sin h); behind it is (sin h, cos h).
  const rx = Math.cos(h);
  const rz = -Math.sin(h);
  const bx = Math.sin(h);
  const bz = Math.cos(h);
  for (let row = 0; row < 4 && out.length < n; row++) {
    for (let k = 0; k < 2 * n + 1 && out.length < n; k++) {
      const off = k === 0 ? 0 : Math.ceil(k / 2) * gap * (k % 2 === 1 ? -1 : 1);
      const px = x + rx * off + bx * row * gap;
      const pz = z + rz * off + bz * row * gap;
      if (allyBlocked(px, pz) || out.some((p) => Math.hypot(p[0] - px, p[1] - pz) < gap * 0.9)) continue;
      out.push([px, pz, h]);
    }
  }
  return out;
}

/** The fight's setup for a skirmish of `size` a side on `map`. */
export function skirmishSetup(
  map: Readonly<MapDef>,
  size: number,
  crew: boolean,
  seed: number,
  contact = false,
  tuning?: Readonly<FightTuning>,
): FightSetup {
  const n = Math.max(1, Math.min(MAX_SIDE, Math.floor(size)));
  return {
    sizes: [n, n],
    crew,
    places: contact ? contactPlaces(map, n) : startPlaces(map, n),
    positions: map.positions ?? [],
    homes: homesOf(map),
    graph: map.roadGraph,
    seed,
    tuning,
  };
}

/** A skirmish: its fight, its phase and its clock. The host steps it. */
export class Skirmish {
  constructor(readonly fight: AiFight = new AiFight()) {}
  phase: SkirmishPhase = 'off';
  size: number = SKIRMISH.size;
  time = 0;
  /** Bumped when the phase changes. */
  version = 0;
  /** The crew in this one (false in the headless AI-against-AI test). */
  private crew = true;

  get on(): boolean {
    return this.phase === 'hold' || this.phase === 'meet';
  }

  /** Start a skirmish of `size` a side on `map`; `contact` puts both teams at their forward lines, meeting at once. */
  start(
    map: Readonly<MapDef>,
    size: number,
    opts: { crew?: boolean; seed?: number; contact?: boolean; tuning?: Readonly<FightTuning> } = {},
  ): void {
    this.crew = opts.crew ?? true;
    this.size = Math.max(1, Math.min(MAX_SIDE, Math.floor(size)));
    this.fight.start(skirmishSetup(map, this.size, this.crew, opts.seed ?? SKIRMISH.seed, opts.contact, opts.tuning));
    this.time = 0;
    this.phase = opts.contact ? 'meet' : 'hold';
    this.setStance();
    this.version++;
  }

  /** Stop it: every AI tank goes. */
  stop(): void {
    // The fight is shared with capture the flag (F5.22): only this skirmish's own is stopped.
    if (this.phase !== 'off') {
      this.fight.stop();
      this.phase = 'off';
      this.version++;
    }
  }

  /** `dt` s on: the fight, the phase and the result. */
  step(dt: number, ctx: Readonly<FightContext>, out: FightShot[]): void {
    out.length = 0;
    if (!this.on) return;
    this.time += dt;
    if (this.phase === 'hold' && this.time >= SKIRMISH.holdFor) {
      this.phase = 'meet';
      this.setStance();
      this.version++;
    }
    this.fight.step(dt, ctx, out);
    const ours = this.fight.alive(0);
    const theirs = this.fight.alive(1);
    let result: SkirmishPhase | null = null;
    if (theirs === 0) result = 'won';
    else if (ours === 0) result = 'lost';
    else if (this.time >= SKIRMISH.limit) result = 'draw';
    if (result) {
      this.phase = result;
      this.fight.stance[0] = this.fight.stance[1] = 'hold';
      this.version++;
    }
  }

  private setStance(): void {
    const s = this.phase === 'meet' ? 'meet' : 'hold';
    this.fight.stance[0] = s;
    this.fight.stance[1] = s;
  }

  /** As both pages share it. */
  shared(): SkirmishShared {
    const f = this.fight;
    const crewUnit = f.units[0];
    return {
      phase: this.phase,
      size: this.size,
      time: this.time,
      ours: f.alive(0),
      theirs: f.alive(1),
      crewOut: this.crew && crewUnit.present && !crewUnit.alive,
      crewKills: this.crew ? crewUnit.kills : 0,
      allyKills: f.kills(0, true),
    };
  }
}

/** Which team won, or -1 (a draw or still on). */
export function winner(phase: SkirmishPhase): Team | -1 {
  return phase === 'won' ? 0 : phase === 'lost' ? 1 : -1;
}

/** One line for the menu. */
export function skirmishLine(s: Readonly<SkirmishShared>): string {
  const kills = `you ${s.crewKills}, allies ${s.allyKills} knocked out`;
  switch (s.phase) {
    case 'off':
      return `${s.size} against ${s.size} on Two Farms. Not running`;
    case 'hold':
      return `Holding at the farm, ${clock(Math.max(0, SKIRMISH.holdFor - s.time))} to go. Us ${s.ours}, them ${s.theirs}`;
    case 'meet':
      return `Meeting in the middle, ${clock(s.time)}. Us ${s.ours}, them ${s.theirs}${s.crewOut ? ' (you are knocked out)' : ''}. ${kills}`;
    case 'won':
      return `Won in ${clock(s.time)}: ${kills}${s.crewOut ? ', though you were knocked out' : ''}`;
    case 'lost':
      return `Lost in ${clock(s.time)}: ${kills}`;
    case 'draw':
      return `A draw at ${clock(s.time)}: us ${s.ours}, them ${s.theirs}. ${kills}`;
  }
}

/** The briefing on the board as it starts; with the allies' nerves (0 wary to 1 bold, docs/tank-tactics.md), each named with its word. */
export function skirmishBrief(size: number, nerves?: readonly number[]): string {
  const allies = ['Baker', 'Charlie', 'Dog', 'Easy']
    .slice(0, Math.max(0, size - 1))
    .map((name, k) => (nerves && k < nerves.length ? `${name} (${nerveWord(nerves[k])})` : name));
  const who =
    allies.length === 0
      ? 'You are alone'
      : allies.length === 1
        ? `${allies[0]} is with you`
        : `${allies.slice(0, -1).join(', ')} and ${allies[allies.length - 1]} are with you`;
  return `Skirmish, ${size} a side. ${who}. Hold at the farm, then meet them in the middle`;
}
