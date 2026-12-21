/**
 * Capture the flag (F5.22, docs/ctf.md): the flags' rules (taking, carrying,
 * scoring, dropping, returning, picking up, going home alone), the
 * replacement tanks, the match's result, the team brain's flag jobs, the
 * base guns, the practice layouts, the shared state and the board's news,
 * and the headless AI-against-AI match on Two Farms.
 */

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { useMap } from '../src/sim/maps/active-map.js';
import { DEFAULT_MAP } from '../src/sim/maps/map-list.js';
import { TWO_FARMS, TWO_FARMS_POSITIONS } from '../src/sim/maps/two-farms.js';

const TWO_FARMS_TEAMS = TWO_FARMS.teams!;
import {
  CaptureTheFlag,
  CTF,
  CTF_BRIEF_SAY,
  ctfBegun,
  ctfBrief,
  ctfClockNote,
  ctfDebrief,
  ctfLine,
  ctfNews,
  ctfSpawns,
  ctfStartPlaces,
  type CtfSpawn,
  type CtfFlag,
  type CtfSettings,
  crewBackIn,
  crewFade,
  defaultCtfSettings,
  flagHomes,
  noCtf,
  parseCtf,
  CTF_STYLES,
  CTF_DIFFICULTIES,
  CTF_DIFFICULTY,
  ctfTuning,
  styleMix,
} from '../src/sim/ctf.js';
import {
  AiFight,
  AI_GUN,
  type FightContext,
  type FightCrew,
  type FightShot,
  GUN_FIRST,
  isGun,
  MAX_FIGHT,
  MAX_GUNS,
  MAX_SIDE,
  fightShared,
  firingShots,
  movingAim,
  TANK_AI,
  teamOf,
} from '../src/sim/tank-ai.js';
import { SMOKE, SMOKE_LIFE } from '../src/sim/ammo.js';
import { groundHeight } from '../src/sim/terrain.js';
import { type BrainFlags, type BrainTank, noJob, TEAM_AI, TeamBrain, TOGETHER } from '../src/sim/team-ai.js';
import { homesOf } from '../src/sim/skirmish.js';
import { allyBlocked, SKILL } from '../src/sim/units.js';
import { LINES } from '../src/sim/commander-voice.js';

beforeAll(() => useMap(TWO_FARMS));
afterAll(() => useMap(DEFAULT_MAP));

const homes = flagHomes(TWO_FARMS);
const OUR_FLAG = homes[0];
const THEIR_FLAG = homes[1];

function crewAt(x: number, z: number, heading = 0): FightCrew {
  return { in: true, alive: true, x, z, heading, speed: 0, turretYaw: 0, firedAgo: Infinity };
}

function ctxOf(crew: FightCrew, hold = true): FightContext {
  return { crew, clear: () => true, hold };
}

function settings(change: Partial<CtfSettings> = {}): CtfSettings {
  return { ...defaultCtfSettings(), ...change };
}

/** A match with the crew, `size` a side; nobody fires unless `hold` is false. */
function matchOf(size = 3, change: Partial<CtfSettings> = {}, practice?: 'their-flag' | 'carrying' | 'defend'): CaptureTheFlag {
  const c = new CaptureTheFlag(new AiFight());
  c.start(TWO_FARMS, settings({ size, ...change }), { crew: true, seed: 7, practice });
  return c;
}

/** Step `c` for `seconds`, the crew as `crew` says. */
function run(c: CaptureTheFlag, crew: FightCrew, seconds: number, hold = true, dt = 0.1, each?: () => void): FightShot[] {
  const all: FightShot[] = [];
  const out: FightShot[] = [];
  const ctx = ctxOf(crew, hold);
  for (let t = 0; t < seconds - 1e-9; t += dt) {
    c.step(dt, ctx, out);
    all.push(...out);
    each?.();
  }
  return all;
}

/** Take every AI tank out of the way (knocked out, no reinforcements), so the crew's moves alone count. */
function emptyField(c: CaptureTheFlag): void {
  for (let i = 1; i < MAX_FIGHT; i++) c.fight.kill(i, -1);
}

describe('capture the flag (F5.22): the flags', () => {
  it('starts both flags at home on their masts, the crew at its start among its team, the guns dug in at both farms', () => {
    const c = matchOf(4, { guns: true });
    expect(c.on).toBe(true);
    expect(c.flags[0]).toMatchObject({ at: 'home', carrier: -1, x: OUR_FLAG[0], z: OUR_FLAG[1] });
    expect(c.flags[1]).toMatchObject({ at: 'home', carrier: -1, x: THEIR_FLAG[0], z: THEIR_FLAG[1] });
    expect(c.fight.count(0)).toBe(4);
    expect(c.fight.count(1)).toBe(4);
    expect(c.fight.units[0].ai).toBe(false);
    expect(c.fight.stance).toEqual(['ctf', 'ctf']);
    for (let g = GUN_FIRST; g < GUN_FIRST + 2 * MAX_GUNS; g++) {
      const u = c.fight.units[g];
      expect(u.present).toBe(true);
      expect(u.gun).toBe(true);
      const spot = TWO_FARMS_TEAMS[teamOf(g)].guns[(g - GUN_FIRST) % MAX_GUNS];
      expect([u.x, u.z]).toEqual([spot.x, spot.z]);
    }
    // Guns aren't tanks: a team with every tank out has lost them all, guns or no.
    expect(c.fight.alive(1)).toBe(4);
    const off = matchOf(3, { guns: false });
    expect(off.fight.units.filter((u) => u.gun && u.present)).toHaveLength(0);
  });

  it('takes their flag after halting in its ring for 5 s, not while moving or outside it', () => {
    const c = matchOf(3);
    emptyField(c);
    const crew = crewAt(THEIR_FLAG[0], THEIR_FLAG[1] + CTF.ring + 2);
    run(c, crew, 6);
    expect(c.flags[1].at).toBe('home');
    // Inside, but moving.
    crew.z = THEIR_FLAG[1] + CTF.ring - 3;
    crew.speed = 1;
    run(c, crew, 6);
    expect(c.flags[1].at).toBe('home');
    expect(c.flags[1].progress).toBe(0);
    // Halted inside: taken after 5 s.
    crew.speed = 0;
    run(c, crew, CTF.takeFor - 0.5);
    expect(c.flags[1].at).toBe('home');
    expect(c.flags[1].by).toBe(0);
    expect(c.flags[1].progress).toBeGreaterThan(0.8);
    run(c, crew, 0.6);
    expect(c.flags[1]).toMatchObject({ at: 'carried', carrier: 0 });
    expect(c.fight.units[0].carrying).toBe(true);
    // Our own flag can't be taken by us.
    crew.x = OUR_FLAG[0];
    crew.z = OUR_FLAG[1] + 30;
    run(c, crew, 1);
    expect(c.flags[1].x).toBeCloseTo(crew.x, 5);
  });

  it('scores when the carrier drives into its own ring with its own flag home; waits there while its own flag is away', () => {
    const c = matchOf(3, {}, 'carrying');
    emptyField(c);
    expect(c.flags[1]).toMatchObject({ at: 'carried', carrier: 0 });
    // Our flag taken meanwhile: hold in the ring until it is back.
    c.flags[0].at = 'dropped';
    c.flags[0].x = 0;
    c.flags[0].z = 0;
    c.flags[0].left = 5;
    const crew = crewAt(OUR_FLAG[0], OUR_FLAG[1] - 5);
    crew.speed = 3;
    run(c, crew, 1);
    expect(c.score[0]).toBe(0);
    expect(c.flags[1].waiting).toBe(true);
    // It goes home by itself: then the carrier scores (moving through the ring is enough).
    run(c, crew, 5);
    expect(c.flags[0].at).toBe('home');
    expect(c.score[0]).toBe(1);
    expect(c.flags[1]).toMatchObject({ at: 'home', carrier: -1, x: THEIR_FLAG[0], z: THEIR_FLAG[1] });
    expect(c.fight.units[0].carrying).toBe(false);
  });

  it('drops the flag where its carrier is knocked out; its own side halting by it returns it, the other picks it up; alone it goes home', () => {
    const c = matchOf(3, {}, 'carrying');
    emptyField(c);
    const crew = crewAt(0, 200);
    run(c, crew, 0.2);
    crew.alive = false;
    run(c, crew, 0.2);
    expect(c.flags[1]).toMatchObject({ at: 'dropped', carrier: -1, x: 0, z: 200 });
    expect(c.stats.crewLost).toBe(1);
    // Left alone, it goes home after a minute.
    run(c, crew, CTF.dropReturn - 1);
    expect(c.flags[1].at).toBe('dropped');
    run(c, crew, 1.2);
    expect(c.flags[1].at).toBe('home');

    // Their tank halting within 15 m returns it in 3 s; ours picks it up.
    const d = matchOf(3, {}, 'carrying');
    emptyField(d);
    const crew2 = crewAt(0, 200);
    run(d, crew2, 0.2);
    crew2.alive = false;
    run(d, crew2, 0.2);
    const e = d.fight.units[MAX_SIDE];
    d.fight.revive(e.id, 10, 200, 0);
    d.fight.place(e.id, 10, 200, 0);
    run(d, crew2, CTF.pickFor + 0.3, true, 0.1, () => d.fight.place(e.id, 10, 200, 0));
    expect(d.flags[1].at).toBe('home');
    expect(d.stats.returns[1]).toBe(1);
  });

  it('lets the other side pick a dropped flag up by halting by it for 3 s', () => {
    const c = matchOf(3);
    emptyField(c);
    // Their tank carrying our flag, knocked out at (0, 300).
    c.fight.revive(MAX_SIDE, 0, 300, Math.PI);
    const e = c.fight.units[MAX_SIDE];
    const crew = crewAt(0, 700);
    c.flags[0].at = 'carried';
    c.flags[0].carrier = e.id;
    e.carrying = true;
    run(c, crew, 0.2);
    c.fight.kill(e.id, 0);
    run(c, crew, 0.2);
    expect(c.flags[0].at).toBe('dropped');
    // Our crew halts by it: it is ours, so it goes home.
    crew.x = 5;
    crew.z = 305;
    run(c, crew, CTF.pickFor + 0.2);
    expect(c.flags[0].at).toBe('home');
    expect(c.stats.returns[0]).toBe(1);
    // Theirs dropped by us: we pick it up again.
    const d = matchOf(3, {}, 'carrying');
    emptyField(d);
    const crew2 = crewAt(0, 200);
    run(d, crew2, 0.2);
    d.flags[1].at = 'dropped';
    d.flags[1].carrier = -1;
    d.flags[1].left = 30;
    d.fight.units[0].carrying = false;
    d.flags[1].x = 4;
    d.flags[1].z = 204;
    run(d, crew2, CTF.pickFor + 0.2);
    expect(d.flags[1]).toMatchObject({ at: 'carried', carrier: 0 });
  });
});

describe('capture the flag (F5.22): replacements and the result', () => {
  it('gives the crew a new tank at its start 30 s after it is knocked out, its wreck left where it was', () => {
    const c = matchOf(3);
    const crew = crewAt(0, 300);
    run(c, crew, 0.2);
    crew.alive = false;
    run(c, crew, 1);
    expect(c.crewDown).toBeGreaterThan(0.5);
    expect(c.shared().crewDown).toBeGreaterThan(0.5);
    run(c, crew, CTF.crewBack - 1.2);
    expect(c.crewBack).toBeNull();
    // The caller repairs the crew's tank the step the replacement comes.
    run(c, crew, 0.4, true, 0.1, () => {
      if (c.crewBack) crew.alive = true;
    });
    expect(c.crewBack).not.toBeNull();
    const start = TWO_FARMS_TEAMS[0].start;
    expect(Math.hypot(c.crewBack!.x - start.x, c.crewBack!.z - start.z)).toBeLessThan(40);
    expect(c.fight.units[0].alive).toBe(true);
    expect(c.crewDown).toBe(-1);
    expect(c.wrecks.slice(0, 2)).toEqual([0, 300]);
    expect(c.wrecks[3]).toBe(0);
    // The fade: black for the last moments before, back in after.
    expect(crewFade(CTF.crewBack - CTF.fadeFor - 0.1, 0)).toBe(0);
    expect(crewFade(CTF.crewBack, 0)).toBe(1);
    expect(crewFade(-1, 0)).toBe(1);
    expect(crewFade(-1, CTF.fadeFor)).toBe(0);
    expect(c.stats.crewLost).toBe(1);
  });

  it('gives a disabled crew 30 s to fight on, then a new tank; knocked out meanwhile, still 30 s from the disablement (John, 12 December 2026)', () => {
    expect(CTF.crewBack).toBe(30);
    const c = matchOf(3);
    const crew = crewAt(0, 300);
    run(c, crew, 0.2);
    // A track broken: still in the fight (it can be fired on and fire), the clock running.
    crew.disabled = true;
    run(c, crew, 10);
    expect(c.fight.units[0].alive).toBe(true);
    expect(c.crewDown).toBeGreaterThan(9.5);
    expect(c.crewOut).toBe(false);
    expect(c.stats.crewLost).toBe(0);
    let s = c.shared();
    expect(s.crewOut).toBe(false);
    expect(ctfLine(s)).toMatch(/Disabled: a new tank in 2\d s$/);
    // Knocked out 10 s in: the clock runs on from the disablement, not again from 30.
    crew.alive = false;
    run(c, crew, 1);
    expect(c.crewOut).toBe(true);
    expect(c.crewDown).toBeGreaterThan(10.5);
    expect(c.stats.crewLost).toBe(1);
    s = c.shared();
    expect(ctfLine(s)).toMatch(/Knocked out: a new tank in (1\d|20) s$/);
    expect(crewBackIn(s.crewDown)).toBeLessThanOrEqual(20);
    run(c, crew, CTF.crewBack - 11 - 0.6);
    expect(c.crewBack).toBeNull();
    run(c, crew, 0.8, true, 0.1, () => {
      if (c.crewBack) {
        crew.alive = true;
        crew.disabled = false;
      }
    });
    expect(c.crewBack).not.toBeNull();
    expect(c.crewDown).toBe(-1);
    expect(c.crewOut).toBe(false);
    expect(c.stats.crewLost).toBe(1);
    expect(c.wrecks.slice(0, 2)).toEqual([0, 300]);
  });

  it('bails the crew out of a tank only disabled after 30 s: lost, its flag dropped where it stands, remains left; mended first, the clock stops', () => {
    const c = matchOf(3, {}, 'carrying');
    expect(c.flags[1]).toMatchObject({ at: 'carried', carrier: 0 });
    const u = c.fight.units[0];
    const crew = crewAt(u.x, u.z, u.heading);
    emptyField(c);
    run(c, crew, 0.2);
    const lostBefore = c.stats.lost[0];
    crew.disabled = true;
    run(c, crew, CTF.crewBack - 0.5);
    expect(c.crewBack).toBeNull();
    expect(c.flags[1].at).toBe('carried');
    expect(crewFade(c.crewDown, 0)).toBeGreaterThan(0.5);
    run(c, crew, 0.8, true, 0.1, () => {
      if (c.crewBack) crew.disabled = false;
    });
    expect(c.crewBack).not.toBeNull();
    expect(c.stats.crewLost).toBe(1);
    expect(c.stats.lost[0]).toBe(lostBefore + 1);
    expect(c.flags[1].at).toBe('dropped');
    expect(Math.hypot(c.flags[1].x - crew.x, c.flags[1].z - crew.z)).toBeLessThan(1);
    // The crew's remains, the last (the AI wrecks burnt out first).
    const w = c.wrecks.length - 4;
    expect(Math.hypot(c.wrecks[w] - crew.x, c.wrecks[w + 1] - crew.z)).toBeLessThan(1);
    expect(c.fight.units[0].alive).toBe(true);

    // Mended (Combat → Damage → Repair) before the 30 s are up: no new tank, the clock gone.
    const d = matchOf(3);
    const crew2 = crewAt(0, 300);
    crew2.disabled = true;
    run(d, crew2, 12);
    expect(d.crewDown).toBeGreaterThan(11);
    crew2.disabled = false;
    run(d, crew2, 0.2);
    expect(d.crewDown).toBe(-1);
    run(d, crew2, CTF.crewBack);
    expect(d.crewBack).toBeNull();
    expect(d.stats.crewLost).toBe(0);
  });

  it('sends an AI tank out again after the reinforcement time with its wreck left, never with reinforcements off', () => {
    const c = matchOf(3);
    const crew = crewAt(0, 700);
    const e = c.fight.units[MAX_SIDE + 1];
    c.fight.kill(e.id, 0);
    run(c, crew, CTF.reinforce - 1);
    expect(c.fight.units[e.id].alive).toBe(false);
    run(c, crew, 1.5);
    expect(c.fight.units[e.id].alive).toBe(true);
    expect(c.wrecks[3]).toBe(1);
    expect(c.stats.lost[1]).toBe(1);
    expect(c.stats.reinforced).toEqual([0, 1]);
    expect(c.fight.units[0].kills).toBe(1);

    const off = matchOf(3, { reinforce: false });
    off.fight.kill(MAX_SIDE + 1, 0);
    run(off, crew, CTF.reinforce + 5);
    expect(off.fight.units[MAX_SIDE + 1].alive).toBe(false);
    expect(off.stats.reinforced).toEqual([0, 0]);
  });

  it('burns an AI wreck out to smaller remains after a while, or with Wrecks: Clear away to nothing at all; its replacement leaves no more', () => {
    expect(defaultCtfSettings().remains).toBe(true);
    expect(CTF.burnOut).toBeLessThan(CTF.reinforce);
    for (const remains of [true, false]) {
      const c = matchOf(3, { remains });
      const crew = crewAt(0, 300);
      const e = c.fight.units[MAX_SIDE + 1];
      c.fight.kill(e.id, 0);
      run(c, crew, CTF.burnOut - 1);
      // Knocked out, it is a whole wreck (drawn from the fight's roster, solid) until it burns out.
      expect(c.wrecks).toEqual([]);
      expect(c.fight.units[e.id].present).toBe(true);
      run(c, crew, 1.5);
      expect(c.fight.units[e.id].present).toBe(false);
      expect(c.wrecks.length).toBe(remains ? 4 : 0);
      if (remains) expect(c.wrecks.slice(0, 2)).toEqual([e.x, e.z]);
      // Gone from the roster the guest draws; its kill still counts.
      expect(fightShared(c.fight).ids).not.toContain(e.id);
      expect(c.fight.kills(0, false)).toBe(1);
      run(c, crew, CTF.reinforce - CTF.burnOut + 1);
      expect(c.fight.units[e.id].alive).toBe(true);
      expect(c.fight.units[e.id].present).toBe(true);
      expect(c.stats.reinforced).toEqual([0, 1]);
      expect(c.wrecks.length).toBe(remains ? 4 : 0);
      expect(c.shared().remains).toBe(remains);
    }
    // Reinforcements off: it burns out all the same.
    const off = matchOf(3, { reinforce: false });
    off.fight.kill(MAX_SIDE + 1, 0);
    run(off, crewAt(0, 300), CTF.burnOut + 1);
    expect(off.fight.units[MAX_SIDE + 1].present).toBe(false);
    expect(off.wrecks.length).toBe(4);
  });

  it("burns a wreck out at once when a shell hits it again, the crew's or a tank's", () => {
    const c = matchOf(3);
    const crew = crewAt(0, 300);
    const e = c.fight.units[MAX_SIDE + 1];
    c.fight.kill(e.id, 0);
    run(c, crew, 1);
    expect(c.fight.units[e.id].present).toBe(true);
    // A tank alive, a gun and the crew's tank are no wrecks.
    expect(c.fight.hitWreck(MAX_SIDE + 2)).toBe(false);
    expect(c.fight.hitWreck(0)).toBe(false);
    expect(c.fight.hitWreck(e.id)).toBe(true);
    run(c, crew, 0.2);
    expect(c.fight.units[e.id].present).toBe(false);
    expect(c.wrecks.slice(0, 2)).toEqual([e.x, e.z]);
    expect(c.fight.hitWreck(e.id)).toBe(false);
  });

  it('has an AI tank with no enemy in sight shoot a wreck in its way, which burns out', () => {
    const c = matchOf(3, { reinforce: false });
    const crew = crewAt(0, 300);
    // Everyone else knocked out; one of theirs drives on to its job, nobody about.
    const shooter = c.fight.units[MAX_SIDE + 1];
    const wreck = c.fight.units[MAX_SIDE + 2];
    for (let i = 1; i < MAX_FIGHT; i++) if (i !== shooter.id) c.fight.kill(i, -1);
    run(c, crew, 10);
    expect(Math.abs(shooter.speed)).toBeGreaterThan(2);
    // A wreck put 30 m ahead of it, loaded: it lays on it and fires, and the wreck burns out to its remains.
    const before = c.wrecks.length;
    c.fight.place(wreck.id, shooter.x - Math.sin(shooter.heading) * 30, shooter.z - Math.cos(shooter.heading) * 30, shooter.heading);
    shooter.ready = 0;
    const shots = run(c, crew, 10, false);
    expect(shots.filter((s) => s.at === wreck.id).length).toBeGreaterThan(0);
    expect(c.fight.units[wreck.id].present).toBe(false);
    expect(c.wrecks.length).toBe(before + 4);
    // With hold (nobody fires), it doesn't.
    const d = matchOf(3, { reinforce: false });
    const s2 = d.fight.units[MAX_SIDE + 1];
    for (let i = 1; i < MAX_FIGHT; i++) if (i !== s2.id) d.fight.kill(i, -1);
    run(d, crew, 10);
    d.fight.place(MAX_SIDE + 2, s2.x - Math.sin(s2.heading) * 30, s2.z - Math.cos(s2.heading) * 30, s2.heading);
    expect(run(d, crew, 5).filter((s) => s.at === MAX_SIDE + 2)).toEqual([]);
    expect(d.fight.units[MAX_SIDE + 2].present).toBe(true);
  });

  it('keeps no more than CTF.wrecks remains, the oldest going', () => {
    const c = matchOf(3);
    const crew = crewAt(0, 300);
    for (let k = 0; k < CTF.wrecks + 3; k++) {
      crew.alive = false;
      run(c, crew, CTF.crewBack + 0.2, true, 0.1, () => {
        if (c.crewBack) {
          c.crewBack = null;
          crew.alive = true;
        }
      });
    }
    expect(c.wrecks.length).toBe(4 * CTF.wrecks);
  });

  it("is won at the length's captures, lost if they get there first, and at the limit goes to the most captures or a draw", () => {
    for (const length of ['short', 'standard', 'long'] as const) {
      const c = matchOf(3, { length });
      const need = CTF.lengths[length].captures;
      c.score[0] = need;
      run(c, crewAt(0, 700), 0.1);
      expect(c.phase).toBe('won');
      const d = matchOf(3, { length });
      d.score[1] = need;
      run(d, crewAt(0, 700), 0.1);
      expect(d.phase).toBe('lost');
    }
    const c = matchOf(3, { length: 'short' });
    c.time = CTF.lengths.short.limit - 0.05;
    run(c, crewAt(0, 700), 0.1);
    expect(c.phase).toBe('draw');
    // Once over, nothing moves on.
    const t = c.time;
    run(c, crewAt(0, 700), 1);
    expect(c.time).toBe(t);
    c.stop();
    expect(c.phase).toBe('off');
    expect(c.fight.on).toBe(false);
  });
});

describe('capture the flag: the spawns (docs/ctf-spawns.md)', () => {
  const spawns = ctfSpawns(TWO_FARMS);
  const near = (p: readonly number[], s: CtfSpawn) => Math.hypot(p[0] - s.x, p[1] - s.z) < CTF.spawn.gap * (MAX_SIDE - 1) + 1;
  const spawnOf = (t: number, p: readonly number[]) =>
    spawns[t].findIndex((s) => near(p, s) && Math.abs((p[0] - s.x) * Math.cos(s.heading) - (p[1] - s.z) * Math.sin(s.heading)) < 1);

  it("has three spawns a side behind each farm, the north's the south's turned half round, every slot clear ground in a column out", () => {
    expect(spawns[0].map((s) => s.name)).toEqual(['back spawn', 'west spawn', 'east spawn']);
    expect(spawns[1].map((s) => s.name)).toEqual(['back spawn', 'east spawn', 'west spawn']);
    for (let k = 0; k < 3; k++) {
      const [a, b] = [spawns[0][k], spawns[1][k]];
      expect(b.x).toBeCloseTo(-a.x, 6);
      expect(b.z).toBeCloseTo(-a.z, 6);
      expect(Math.cos(b.heading - a.heading)).toBeCloseTo(-1, 6);
    }
    for (const [t, list] of spawns.entries()) {
      const flag = TWO_FARMS_TEAMS[t].flag;
      for (const s of list) {
        // Behind the flag: no nearer the middle than it.
        expect(Math.abs(s.z)).toBeGreaterThanOrEqual(Math.abs(flag.z));
        expect(s.slots).toHaveLength(MAX_SIDE);
        for (const [i, p] of s.slots.entries()) {
          expect(allyBlocked(p[0], p[1])).toBe(false);
          // Out along its way: each next slot gap m further ahead.
          expect(-(p[0] - s.x) * Math.sin(s.heading) - (p[1] - s.z) * Math.cos(s.heading)).toBeCloseTo(i * CTF.spawn.gap, 3);
        }
      }
    }
    // Spawns far enough apart that one enemy can't watch two (the replacement rule's 300 m).
    for (const list of spawns)
      for (let a = 0; a < 3; a++)
        for (let b = a + 1; b < 3; b++) expect(Math.hypot(list[a].x - list[b].x, list[a].z - list[b].z)).toBeGreaterThan(CTF.spawn.clear);
  });

  it('starts a match with one tank at each side spawn and the rest in a column at the back, the crew at its rear, both teams alike', () => {
    for (const size of [3, 4, 5]) {
      for (const crew of [true, false]) {
        const places = ctfStartPlaces(spawns, size, crew);
        for (let t = 0; t < 2; t++) {
          const at = places[t].map((p) => spawnOf(t, p));
          expect(at.every((s) => s >= 0)).toBe(true);
          expect([0, 1, 2].map((s) => at.filter((x) => x === s).length)).toEqual([size - 2, 1, 1]);
          // A column, the front one first: lower ids (each AI tank follows a friend of a lower id ahead) further out.
          const back = places[t].filter((_, k) => at[k] === 0 && !(crew && t === 0 && k === 0));
          for (let k = 1; k < back.length; k++)
            expect(back[k][1] * Math.sign(back[k][1])).toBeGreaterThan(back[k - 1][1] * Math.sign(back[k - 1][1]));
        }
        if (crew) expect(places[0][0].slice(0, 2)).toEqual([spawns[0][0].x, spawns[0][0].z]);
      }
    }
    // The crew's tank where the match puts it.
    const c = matchOf(5);
    expect([c.fight.units[0].x, c.fight.units[0].z]).toEqual([0, 730]);
  });

  it('opens with no two tanks of a side within 20 m of each other for the first 25 s', () => {
    for (const size of [4, 5]) {
      const c = matchOf(size);
      const crew = crewAt(0, 730);
      let closest = Infinity;
      run(c, crew, 25, true, 0.1, () => {
        const tanks = c.fight.tanks.filter((u) => u.present && u.alive);
        for (const a of tanks)
          for (const b of tanks) if (a.id < b.id && a.team === b.team) closest = Math.min(closest, Math.hypot(a.x - b.x, a.z - b.z));
      });
      expect(closest).toBeGreaterThan(20);
    }
  });

  it('brings the crew back at a spawn with no enemy tank within 300 m, the farthest from them, in a free slot', () => {
    const c = matchOf(3, { reinforce: false });
    const crew = crewAt(0, 300);
    // An enemy tank parked by our back spawn, the others far off in their farm.
    const watcher = MAX_SIDE;
    const park = () => {
      const e = c.fight.units[watcher];
      e.x = -40;
      e.z = 640;
      e.speed = 0;
    };
    run(c, crew, 0.2, true, 0.1, park);
    crew.alive = false;
    run(c, crew, CTF.crewBack + 0.4, true, 0.1, () => {
      park();
      if (c.crewBack) crew.alive = true;
    });
    expect(c.crewBack).not.toBeNull();
    // West is nearer the watcher than east: east it is.
    expect(c.crewBack!.spawn).toBe('east spawn');
    expect(Math.hypot(c.crewBack!.x - spawns[0][2].x, c.crewBack!.z - spawns[0][2].z)).toBeLessThan(CTF.spawn.gap * MAX_SIDE);
    expect(Math.hypot(c.crewBack!.x + 40, c.crewBack!.z - 640)).toBeGreaterThan(CTF.spawn.clear);
  });

  it("sends an AI tank's replacement out at its own lane's spawn while that is clear, else away from the enemy, never on a friend", () => {
    const c = matchOf(3);
    const crew = crewAt(0, 730);
    // The north's slot 1: its left lane, the north's east spawn (x 330, z -660).
    const id = MAX_SIDE + 1;
    expect(c.fight.units[id].slot).toBe(1);
    c.fight.kill(id, 0);
    run(c, crew, CTF.reinforce + 0.5);
    let u = c.fight.units[id];
    expect(u.alive).toBe(true);
    expect(spawnOf(1, [u.x, u.z])).toBe(1);

    // Again, with our crew parked by that spawn: the clear spawn farthest from it, the north's west one (645 m; the back is 345 m).
    const d = matchOf(3);
    const parked = crewAt(300, -560);
    d.fight.kill(id, 0);
    run(d, parked, CTF.reinforce + 0.5);
    u = d.fight.units[id];
    expect(u.alive).toBe(true);
    const at = spawnOf(1, [u.x, u.z]);
    expect(at).toBe(2);
    expect(Math.hypot(u.x - 300, u.z + 560)).toBeGreaterThan(CTF.spawn.clear);
    for (const o of d.fight.tanks)
      if (o.id !== id && o.present && o.alive) expect(Math.hypot(o.x - u.x, o.z - u.z)).toBeGreaterThan(CTF.spawn.room - 1);
  });
});

describe("capture the flag (F5.22): the team brain's flag jobs", () => {
  function tank(team: 0 | 1, x: number, z: number, slot = 0, ai = true): BrainTank {
    return {
      team,
      ai,
      present: true,
      alive: true,
      immobile: false,
      x,
      z,
      heading: team === 0 ? 0 : Math.PI,
      speed: 0,
      tracking: false,
      job: noJob(),
      slot,
    };
  }
  function flags(): BrainFlags {
    return {
      x: [homes[0][0], homes[1][0]],
      z: [homes[0][1], homes[1][1]],
      homeX: [homes[0][0], homes[1][0]],
      homeZ: [homes[0][1], homes[1][1]],
      home: [true, true],
      carrier: [-1, -1],
    };
  }

  it('sends the rest to their flag by three lanes, keeping one home to defend; the takers go in together from their posts', () => {
    const b = new TeamBrain(0, TWO_FARMS_POSITIONS, homesOf(TWO_FARMS), MAX_SIDE);
    const tanks = [tank(0, 0, 730, 0, false), tank(0, -30, 730, 0), tank(0, 30, 730, 1), tank(0, 60, 730, 2)];
    b.think(tanks, 'ctf', 0, flags());
    const kinds = tanks
      .slice(1)
      .map((t) => t.job.kind)
      .sort();
    expect(kinds).toEqual(['defend', 'take', 'take']);
    expect(tanks[0].job.kind).toBe('none');
    // Three lanes: the middle (its village), its left (the ford copse) and right (the ridge's end).
    const names = Array.from(b.lanes, (p) => TWO_FARMS_POSITIONS[p].name);
    expect(names).toEqual(['village', 'ford copse', 'ridge 4']);
    for (const t of tanks.filter((t) => t.job.kind === 'take')) {
      // Out to the lane's post first.
      expect(TWO_FARMS_POSITIONS.some((p) => p.x === t.job.x && p.z === t.job.z)).toBe(true);
    }
    // All at their posts: on to the flag together.
    for (const t of tanks.filter((t) => t.job.kind === 'take')) {
      t.x = t.job.x;
      t.z = t.job.z;
    }
    b.think(tanks, 'ctf', 0, flags());
    expect(b.pushing).toBe(true);
    for (const t of tanks.filter((t) => t.job.kind === 'take')) expect([t.job.x, t.job.z]).toEqual(THEIR_FLAG);
  });

  it('has a taker well ahead of the others halt till they come up level, then all go in (docs/ctf.md, "Breaking a defence")', () => {
    const b = new TeamBrain(0, TWO_FARMS_POSITIONS, homesOf(TWO_FARMS), MAX_SIDE);
    // Two takers on their way in together: Baker 300 m from their flag, Charlie 700 m.
    const tanks = [tank(0, THEIR_FLAG[0], THEIR_FLAG[1] + 300, 0), tank(0, THEIR_FLAG[0] + 100, THEIR_FLAG[1] + 693, 1)];
    for (const t of tanks) {
      t.job.kind = 'take';
      t.job.x = THEIR_FLAG[0];
      t.job.z = THEIR_FLAG[1];
    }
    b.pushing = true;
    b.think(tanks, 'ctf', -1, flags());
    expect(b.pushing).toBe(true);
    expect(tanks[0].job.kind).toBe('regroup');
    expect(Math.hypot(tanks[0].job.x - tanks[0].x, tanks[0].job.z - tanks[0].z)).toBeLessThan(1);
    expect(tanks[1].job.kind).toBe('take');
    // Charlie comes up level: both go in.
    tanks[1].z = THEIR_FLAG[1] + 330;
    tanks[1].x = THEIR_FLAG[0] + 40;
    b.think(tanks, 'ctf', -1, flags());
    for (const t of tanks) expect([t.job.kind, t.job.x, t.job.z]).toEqual(['take', ...THEIR_FLAG]);
    // Already in (within TOGETHER.near of the flag), or a runner: never held back.
    tanks[0].z = THEIR_FLAG[1] + TOGETHER.near - 10;
    tanks[1].z = THEIR_FLAG[1] + 700;
    b.think(tanks, 'ctf', -1, flags());
    expect(tanks[0].job.kind).toBe('take');
    tanks[0].z = THEIR_FLAG[1] + 300;
    tanks[0].persona = 'runner';
    b.think(tanks, 'ctf', -1, flags());
    expect(tanks[0].job.kind).toBe('take');
  });

  it('carries home, chases the enemy carrying ours, recovers a dropped flag, and escorts our carrier', () => {
    const b = new TeamBrain(0, TWO_FARMS_POSITIONS, homesOf(TWO_FARMS), MAX_SIDE);
    const tanks: BrainTank[] = [
      tank(0, 0, 0, 0, false),
      tank(0, 0, -400, 0),
      tank(0, 100, 300, 1),
      tank(0, -300, 100, 2),
      tank(0, 0, 650, 3),
    ];
    for (let k = 0; k < 5; k++) tanks.push(tank(1, 500 + k * 10, -500));
    // Baker has their flag; their tank 6 has ours.
    tanks[1].carrying = true;
    const f = flags();
    f.home = [false, false];
    f.carrier = [6, 1];
    tanks[6].x = 120;
    tanks[6].z = 250;
    f.x[0] = 120;
    f.z[0] = 250;
    b.think(tanks, 'ctf', 0, f);
    expect(tanks[1].job.kind).toBe('carry');
    expect([tanks[1].job.x, tanks[1].job.z]).toEqual(OUR_FLAG);
    // The nearest two after their carrier.
    expect(tanks[2].job.kind).toBe('chase');
    expect([tanks[2].job.x, tanks[2].job.z]).toEqual([120, 250]);
    expect(tanks.filter((t) => t.job.kind === 'chase')).toHaveLength(TEAM_AI.chasers);
    // Our flag dropped instead: the nearest goes to it.
    const g = flags();
    g.home = [false, true];
    g.x[0] = -280;
    g.z[0] = 120;
    for (const t of tanks) t.job = noJob();
    tanks[1].carrying = false;
    b.think(tanks, 'ctf', 0, g);
    expect(tanks[3].job.kind).toBe('recover');
    expect([tanks[3].job.x, tanks[3].job.z]).toEqual([-280, 120]);
    // The crew carrying their flag: one goes with it, behind it.
    const h = flags();
    h.home = [true, false];
    h.carrier = [-1, 0];
    for (const t of tanks) t.job = noJob();
    b.think(tanks, 'ctf', 0, h);
    const escorts = tanks.filter((t) => t.job.kind === 'escort');
    expect(escorts).toHaveLength(TEAM_AI.escorts);
    expect(escorts[0].job.z).toBeGreaterThan(tanks[0].z);
  });
});

describe('capture the flag (F5.22): the guns, the carrier and the AI tanks at a flag', () => {
  it('has each gun lay only within its arc, fire, and go out of action to one hit', () => {
    const c = matchOf(3, { reinforce: false, guns: true });
    emptyField(c);
    const gun = c.fight.units[GUN_FIRST + MAX_GUNS];
    // Their gun 1, at (205, −565), laid towards the south-east of their farm; the crew 120 m in front of it.
    expect(isGun(gun.id)).toBe(true);
    const ahead = { x: gun.x - Math.sin(gun.heading) * 120, z: gun.z - Math.cos(gun.heading) * 120 };
    const crew = crewAt(ahead.x, ahead.z, gun.heading + Math.PI);
    c.fight.spotNow(gun.id, 0);
    const shots = run(c, crew, 25, false);
    expect(shots.some((s) => s.by === gun.id && s.at === 0)).toBe(true);
    // Behind it: nothing.
    const d = matchOf(3, { reinforce: false });
    emptyField(d);
    const g2 = d.fight.units[GUN_FIRST + MAX_GUNS];
    const behind = crewAt(g2.x + Math.sin(g2.heading) * 120, g2.z + Math.cos(g2.heading) * 120);
    d.fight.spotNow(g2.id, 0);
    const none = run(d, behind, 25, false);
    expect(none.filter((s) => s.by === g2.id)).toHaveLength(0);
    expect(AI_GUN.arc).toBeLessThan(Math.PI / 2);
    // One of our tanks hitting it puts it out.
    const b = d.fight.units[1];
    d.fight.revive(b.id, g2.x, g2.z + 200, 0);
    let out = false;
    for (let n = 0; n < 60 && !out; n++) out = d.fight.fire(d.fight.units[b.id], g2).result === 'out';
    expect(out).toBe(true);
  });

  it('takes the carrier first and spots it quicker; an AI tank in a ring holds there until it has the flag', () => {
    const c = matchOf(3, { reinforce: false }, 'defend');
    // Our other tanks out of it: fire is held here, so a raider that saw one would halt to fight it for good (from Two Farms' road past the farmstead it can).
    for (let i = 1; i < MAX_SIDE; i++) c.fight.kill(i, -1);
    const crew = crewAt(0, 700);
    run(c, crew, 0.1);
    // Their raiders head for our flag and halt there to take it.
    run(c, crew, 120, true, 0.1);
    const raider = c.fight.units.find((u) => u.team === 1 && u.atFlag);
    const taken = c.flags[0].at === 'carried';
    expect(raider !== undefined || taken).toBe(true);
    if (raider) expect(raider.branch).toBe('hold at the flag');
    expect(TANK_AI.carrierSpot).toBeGreaterThan(1);
  });
});

describe('capture the flag: the carrier picks the safer lane home', () => {
  /** A match of AI tanks only, everyone knocked out but our tank 1, which carries their flag from their farm. */
  function carrierMatch(): CaptureTheFlag {
    const c = new CaptureTheFlag(new AiFight());
    c.start(TWO_FARMS, settings({ size: 3 }), { crew: false, seed: 7 });
    for (let i = 0; i < MAX_FIGHT; i++) if (i !== 1) c.fight.kill(i, -1);
    c.fight.revive(1, THEIR_FLAG[0], THEIR_FLAG[1], Math.PI);
    c.flags[1].at = 'carried';
    c.flags[1].carrier = 1;
    c.fight.units[1].carrying = true;
    return c;
  }

  /** Its trip's furthest point from the farms' line (x 0), m: about 50 on the road by the bridge, 440 by a ford. */
  function wide(c: CaptureTheFlag): number {
    const u = c.fight.units[1];
    let most = 0;
    for (let k = u.tripAt; k < u.trip.count; k++) most = Math.max(most, Math.abs(u.trip.x[k]));
    return most;
  }

  /** An enemy tank held at (x, z), known to tank 1's team. */
  function enemyAt(c: CaptureTheFlag, x: number, z: number): () => void {
    const e = MAX_SIDE;
    c.fight.revive(e, x, z, 0);
    return () => {
      c.fight.place(e, x, z, 0);
      c.fight.spotNow(1, e);
    };
  }

  const crew = crewAt(0, -900);
  crew.in = false;
  crew.alive = false;

  it('goes by the bridge with no enemy known, by a ford when the enemy is on the bridge', () => {
    const c = carrierMatch();
    run(c, crew, 3);
    expect(c.fight.units[1].job.kind).toBe('carry');
    expect(wide(c)).toBeLessThan(100);

    const d = carrierMatch();
    const hold = enemyAt(d, 10, 20);
    hold();
    run(d, crew, 3, true, 0.1, hold);
    expect(d.fight.units[1].job.kind).toBe('carry');
    expect(wide(d)).toBeGreaterThan(350);
  });

  it('only counts an enemy its team has spotted', () => {
    const c = carrierMatch();
    const e = MAX_SIDE;
    c.fight.revive(e, 10, 20, 0);
    run(c, crew, 3, true, 0.1, () => c.fight.place(e, 10, 20, 0));
    expect(wide(c)).toBeLessThan(100);
  });

  it('changes lane on its way when the enemy turns up on the bridge, and keeps its trip while the way it has is still best', () => {
    const c = carrierMatch();
    run(c, crew, 3);
    const u = c.fight.units[1];
    expect(wide(c)).toBeLessThan(100);
    // Planning again with nothing new: the same trip (same object, not restarted).
    const trip = u.trip;
    run(c, crew, TANK_AI.carryReplan + 1);
    expect(c.fight.units[1].trip).toBe(trip);
    expect(wide(c)).toBeLessThan(100);
    // The enemy on the bridge: at its next plan it turns off for a ford.
    const hold = enemyAt(c, 10, 20);
    run(c, crew, TANK_AI.carryReplan + 1, true, 0.1, hold);
    expect(wide(c)).toBeGreaterThan(350);
  });
});

describe('capture the flag: getting away (docs/ctf.md, "Getting away")', () => {
  /** The crew halted in their flag's ring, facing home (heading 0 faces −z; home is south, +z): taken after CTF.takeFor s. */
  function takeIt(c: CaptureTheFlag): FightCrew {
    const crew = crewAt(THEIR_FLAG[0], THEIR_FLAG[1] + 4, Math.PI);
    run(c, crew, CTF.takeFor + 0.2);
    expect(c.flags[1]).toMatchObject({ at: 'carried', carrier: 0 });
    return crew;
  }

  it("lays the carrier's smoke behind it as it takes the flag (no enemy known), again after each volley's wait, and lets it thin away", () => {
    const c = matchOf(3, { guns: false });
    emptyField(c);
    expect(c.smoke).toHaveLength(0);
    const crew = takeIt(c);
    const M = CTF.mortar;
    expect(c.smoke).toHaveLength(2);
    // Facing home (+z), behind is −z, towards their farm: one bomb either side.
    const xs = c.smoke.map((k) => k.x - crew.x).sort((a, b) => a - b);
    expect(xs[0]).toBeCloseTo(-M.side, 3);
    expect(xs[1]).toBeCloseTo(M.side, 3);
    for (const k of c.smoke) {
      expect(k.z - crew.z).toBeCloseTo(-M.back, 3);
      expect(k.y).toBeCloseTo(groundHeight(k.x, k.z), 5);
    }
    expect(c.shared().smoke).toHaveLength(6);
    // The next volley where the carrier is by then.
    crew.z += 60;
    run(c, crew, M.volleys[1] + 0.2);
    expect(c.smoke).toHaveLength(2 * M.volleys.length);
    expect(c.smoke[3].z - crew.z).toBeCloseTo(-M.back, 3);
    // No more than its volleys a carry.
    run(c, crew, 30);
    expect(c.smoke).toHaveLength(2 * M.volleys.length);
    // Gone once thinned away, off the shared state too.
    run(c, crew, SMOKE_LIFE);
    expect(c.smoke).toHaveLength(0);
    expect(c.shared().smoke).toEqual([]);
    // Every cloud a match's carriers can have at once fits the page's smoke (with the crew's own rounds).
    expect(SMOKE.max).toBeGreaterThanOrEqual(2 * M.volleys.length * 2);
  });

  it('throws it towards the nearest enemy its team knows of, between the carrier and it', () => {
    const c = matchOf(3, { guns: false });
    // One enemy tank left, 150 m off to the carrier's side across open ground, and one ally beside the carrier to see it.
    for (let i = 1; i < MAX_FIGHT; i++) if (i !== 1 && i !== 5) c.fight.kill(i, -1);
    const foe = c.fight.units[5];
    const ally = c.fight.units[1];
    const crew = crewAt(THEIR_FLAG[0], THEIR_FLAG[1] + 4, Math.PI);
    let seen = false;
    // Its team has it in sight as the flag comes aboard (Baker, near their flag, doesn't smoke the farm: only the carrier's here).
    const screen = CTF.screen as { on: boolean };
    screen.on = false;
    run(c, crew, CTF.takeFor + 0.2, true, 0.1, () => {
      ally.x = crew.x - 15;
      ally.z = crew.z + 10;
      ally.speed = 0;
      foe.x = crew.x + 150;
      foe.z = crew.z - 40;
      foe.speed = 0;
      seen ||= c.fight.nearestKnown(c.fight.units[0], CTF.mortar.threat) === 5;
    });
    expect(c.flags[1].at).toBe('carried');
    screen.on = true;
    expect(seen).toBe(true);
    expect(c.smoke).toHaveLength(2);
    const mx = (c.smoke[0].x + c.smoke[1].x) / 2 - crew.x;
    const mz = (c.smoke[0].z + c.smoke[1].z) / 2 - crew.z;
    expect(Math.hypot(mx, mz)).toBeCloseTo(CTF.mortar.out, 0);
    // Out towards it, not behind.
    expect(
      (mx * (foe.x - crew.x) + mz * (foe.z - crew.z)) / (Math.hypot(mx, mz) * Math.hypot(foe.x - crew.x, foe.z - crew.z)),
    ).toBeGreaterThan(0.95);
  });

  it('hides the carrier from the farm behind it once the smoke has grown, and from nobody before the take', () => {
    const c = matchOf(3, { guns: false });
    emptyField(c);
    const behind: [number, number, number] = [THEIR_FLAG[0], groundHeight(THEIR_FLAG[0], THEIR_FLAG[1] - 80) + 2.4, THEIR_FLAG[1] - 80];
    const carrier = (crew: FightCrew): [number, number, number] => [crew.x, groundHeight(crew.x, crew.z) + 1.5, crew.z];
    const before = crewAt(THEIR_FLAG[0], THEIR_FLAG[1] + 4, Math.PI);
    expect(c.smokeClear(behind, carrier(before))).toBe(true);
    const crew = takeIt(c);
    // Driving off home, 40 m on, the screen grown.
    crew.z += 40;
    run(c, crew, 5);
    expect(c.smokeClear(behind, carrier(crew))).toBe(false);
    // Seen from the side, well clear of the screen.
    const side: [number, number, number] = [crew.x + 150, groundHeight(crew.x + 150, crew.z) + 2.4, crew.z];
    expect(c.smokeClear(side, carrier(crew))).toBe(true);
  });

  it("shares its smoke, so the guest lays the same clouds as old as the host's", () => {
    const c = matchOf(3);
    emptyField(c);
    takeIt(c);
    run(c, crewAt(THEIR_FLAG[0], THEIR_FLAG[1] + 30, Math.PI), 2);
    const s = c.shared();
    const back = parseCtf(JSON.parse(JSON.stringify({ t: 'ctf', ...s })));
    expect(back?.smoke).toHaveLength(6);
    for (let k = 0; k < 2; k++) {
      expect(back!.smoke[3 * k]).toBeCloseTo(c.smoke[k].x, 1);
      expect(back!.smoke[3 * k + 1]).toBeCloseTo(c.smoke[k].z, 1);
      expect(back!.time - back!.smoke[3 * k + 2]).toBeCloseTo(c.time - c.smoke[k].laidAt, 1);
    }
    expect(parseCtf({ phase: 'on', smoke: [1, 2] })?.smoke).toEqual([]);
  });

  it('aims worse the faster the AI tank firing is going, not a flat penalty on the move', () => {
    expect(movingAim(0)).toBe(1);
    expect(movingAim(0.4)).toBe(1);
    expect(movingAim(2)).toBeCloseTo(2.2, 5);
    expect(movingAim(4.5)).toBeCloseTo(3.7, 5);
    expect(movingAim(9)).toBeCloseTo(6.4, 5);
    expect(movingAim(-3)).toBe(movingAim(3));
    // Each shot's fall corrects the next only from the halt.
    expect(firingShots(3, 0)).toBe(3);
    expect(firingShots(3, 4)).toBe(0);
  });
});

describe('capture the flag: breaking a defence (docs/ctf.md, "Breaking a defence")', () => {
  it('starts with the base guns off (John, 2026-12-12), on when the row says', () => {
    expect(defaultCtfSettings().guns).toBe(false);
    expect(matchOf(3).fight.units.filter((g) => g.gun && g.present)).toHaveLength(0);
    expect(matchOf(3, { guns: true }).fight.units.filter((g) => g.gun && g.present)).toHaveLength(2 * MAX_GUNS);
    expect(parseCtf({ ...noCtf(), guns: undefined })?.guns).toBe(false);
  });

  it('has a taker halt to fight near their farm, and drive on past further out', () => {
    const c = matchOf(3);
    const u = c.fight.units[1];
    u.job.kind = 'take';
    u.job.x = THEIR_FLAG[0];
    u.job.z = THEIR_FLAG[1];
    c.fight.place(1, THEIR_FLAG[0], THEIR_FLAG[1] + TANK_AI.takerFights - 50, Math.PI);
    expect(c.fight.fightsHere(u)).toBe(true);
    c.fight.place(1, THEIR_FLAG[0], THEIR_FLAG[1] + TANK_AI.takerFights + 200, Math.PI);
    expect(c.fight.fightsHere(u)).toBe(false);
    // A runner never halts for it; nor does a chaser (as before).
    c.fight.place(1, THEIR_FLAG[0], THEIR_FLAG[1] + 200, Math.PI);
    u.persona = 'runner';
    expect(c.fight.fightsHere(u)).toBe(false);
    u.persona = 'steady';
    u.job.kind = 'chase';
    expect(c.fight.fightsHere(u)).toBe(false);
  });

  it('smokes their guns, the defenders it knows of and the places nearest their flag once, as its takers go in', () => {
    const c = matchOf(3, { guns: true, reinforce: false });
    emptyField(c);
    // Baker alone, pushing for their flag from 300 m out; their Tank A by its flag, known to us.
    const kept = [1, 5];
    for (const i of kept) c.fight.revive(i, 0, 0, 0);
    const b = c.fight.units[1];
    const a = c.fight.units[5];
    c.fight.place(1, THEIR_FLAG[0], THEIR_FLAG[1] + 300, Math.PI);
    c.fight.place(5, THEIR_FLAG[0] + 30, THEIR_FLAG[1] - 20, 0);
    const brain = c.fight.brains[0];
    const crew = crewAt(OUR_FLAG[0], OUR_FLAG[1]);
    let laid = -1;
    const aAt = [0, 0];
    // Half a minute: Baker gets within CTF.screen.at, and the clouds still hang (SMOKE_LIFE).
    run(c, crew, 30, true, 0.1, () => {
      // Keep Baker going in and Tank A where it is, known to us.
      brain.pushing = true;
      b.job.kind = 'take';
      b.job.x = THEIR_FLAG[0];
      b.job.z = THEIR_FLAG[1];
      c.fight.spotNow(1, 5);
      if (laid < 0 && c.smoke.length > 0) {
        laid = c.time;
        aAt[0] = a.x;
        aAt[1] = a.z;
      }
    });
    expect(laid).toBeGreaterThan(0);
    // Laid once Baker was within CTF.screen.at of the flag, and only once for the push.
    const at = c.smoke.filter((k) => k.laidAt === laid);
    expect(at).toHaveLength(Math.min(CTF.screen.rounds, SMOKE.max));
    expect(c.smoke.filter((k) => k.laidAt !== laid)).toHaveLength(0);
    // Their two guns first, then on Tank A, then the places nearest the flag.
    const guns = c.fight.units.filter((g) => g.gun && g.team === 1);
    for (const g of guns) expect(at.some((k) => Math.hypot(k.x - g.x, k.z - g.z) < 1)).toBe(true);
    expect(at.some((k) => Math.hypot(k.x - aAt[0], k.z - aAt[1]) < 1)).toBe(true);
    for (const k of at)
      expect(
        guns.some((g) => Math.hypot(k.x - g.x, k.z - g.z) < 1) || Math.hypot(k.x - THEIR_FLAG[0], k.z - THEIR_FLAG[1]) < CTF.screen.near,
      ).toBe(true);
  });
});

describe('capture the flag: match styles (docs/ctf.md, "Match styles")', () => {
  it("gives both teams the style's mix by team size, the crew standing in for the last letter of ours", () => {
    expect(defaultCtfSettings().style).toBe('standard');
    for (const style of CTF_STYLES) for (const size of CTF.sizes) expect(styleMix(style, size)).toHaveLength(size);
    expect(styleMix('race', 4)).toEqual(['runner', 'steady', 'runner', 'steady']);
    for (const size of CTF.sizes) {
      const c = matchOf(size, { style: 'hunt' });
      const mix = styleMix('hunt', size);
      const ours = c.fight.units.filter((u) => u.present && u.ai && !u.gun && u.team === 0).map((u) => u.persona);
      const theirs = c.fight.units.filter((u) => u.present && u.ai && !u.gun && u.team === 1).map((u) => u.persona);
      expect(ours).toEqual(mix.slice(0, size - 1));
      expect(theirs).toEqual(mix);
    }
    // Standard: every tank steady, as before.
    expect(matchOf(4).fight.units.every((u) => u.persona === 'steady')).toBe(true);
  });

  it('shares the style with the guest, a stranger read as standard', () => {
    const c = matchOf(3, { style: 'brawl' });
    expect(parseCtf(JSON.parse(JSON.stringify(c.shared())))?.style).toBe('brawl');
    expect(parseCtf({ ...noCtf(), style: 'chess' })?.style).toBe('standard');
  });
});

describe('capture the flag: difficulty (docs/ctf.md, "Difficulty")', () => {
  it('starts at Normal, the match as it was before: both sides regular, the armour as it was', () => {
    expect(defaultCtfSettings().difficulty).toBe('normal');
    expect(ctfTuning('normal')).toEqual({ skill: 'regular', spot: 1, aim: 1, react: 1, box: 1, armour: 1 });
  });

  it('gets harder a step at a time: the enemy never worse, our side never better, our armour never tougher', () => {
    const rank = { green: 0, regular: 1, veteran: 2 } as const;
    for (let i = 1; i < CTF_DIFFICULTIES.length; i++) {
      const easier = CTF_DIFFICULTY[CTF_DIFFICULTIES[i - 1]];
      const harder = CTF_DIFFICULTY[CTF_DIFFICULTIES[i]];
      expect(rank[harder.enemy] - rank[harder.ours]).toBeGreaterThan(rank[easier.enemy] - rank[easier.ours]);
      expect(harder.armour).toBeGreaterThanOrEqual(easier.armour);
    }
  });

  it("sets each side's crews by the difficulty, the dev menu's enemy tuning on top", () => {
    const hard = ctfTuning('hard');
    expect(hard.skill).toBe('regular');
    expect([hard.spot, hard.aim, hard.react]).toEqual([SKILL.veteran.spot, SKILL.veteran.aim, SKILL.veteran.react]);
    expect(ctfTuning('veryhard').skill).toBe('green');
    expect(ctfTuning('easy').armour).toBeLessThan(1);
    expect(ctfTuning('easy').spot).toBe(SKILL.green.spot);
    const dev = ctfTuning('hard', { skill: 'veteran', spot: 2, aim: 0.5, react: 1.5, box: 1.2, armour: 0.9 });
    expect(dev.skill).toBe('regular');
    expect(dev.spot).toBeCloseTo(SKILL.veteran.spot * 2);
    expect(dev.aim).toBeCloseTo(SKILL.veteran.aim * 0.5);
    expect(dev.react).toBeCloseTo(SKILL.veteran.react * 1.5);
    expect(dev.box).toBe(1.2);
    expect(dev.armour).toBe(0.9);
  });

  it("starts a match's fight at its difficulty and shares it with the guest, a stranger read as normal", () => {
    for (const difficulty of CTF_DIFFICULTIES) {
      const c = matchOf(4, { difficulty });
      expect(c.fight.tuning).toEqual(ctfTuning(difficulty));
      expect(parseCtf(JSON.parse(JSON.stringify(c.shared())))?.difficulty).toBe(difficulty);
    }
    expect(parseCtf({ ...noCtf(), difficulty: 'nightmare' })?.difficulty).toBe('normal');
    expect(parseCtf({ ...noCtf(), difficulty: undefined })?.difficulty).toBe('normal');
  });
});

describe('capture the flag (F5.22): practice layouts, sharing and the board', () => {
  it('lays out each shortcut: by their flag (their guns off), carrying home with two behind, and two raiders on our flag', () => {
    const a = matchOf(4, { guns: true }, 'their-flag');
    const u = a.fight.units[0];
    expect(Math.hypot(u.x - THEIR_FLAG[0], u.z - THEIR_FLAG[1])).toBeLessThan(CTF.practice.flag + 10);
    expect(a.fight.units.filter((g) => g.gun && g.present && g.team === 1)).toHaveLength(0);
    expect(a.fight.units.filter((g) => g.gun && g.present && g.team === 0)).toHaveLength(MAX_GUNS);
    const b = matchOf(4, {}, 'carrying');
    expect(b.flags[1]).toMatchObject({ at: 'carried', carrier: 0 });
    const crew = b.fight.units[0];
    expect(Math.abs(Math.hypot(crew.x - OUR_FLAG[0], crew.z - OUR_FLAG[1]) - CTF.practice.home)).toBeLessThan(40);
    for (const k of [0, 1]) {
      const e = b.fight.units[MAX_SIDE + k];
      expect(Math.hypot(e.x - crew.x, e.z - crew.z)).toBeLessThan(CTF.practice.chasers + 80);
    }
    const d = matchOf(4, {}, 'defend');
    for (const k of [0, 1]) {
      const e = d.fight.units[MAX_SIDE + k];
      expect(Math.hypot(e.x - OUR_FLAG[0], e.z - OUR_FLAG[1])).toBeLessThan(CTF.practice.attackers + 80);
    }
  });

  it('shares its state and reads back what it sent, and refuses what is malformed', () => {
    const c = matchOf(4, { length: 'long', guns: false });
    c.score[0] = 1;
    c.flags[1].at = 'dropped';
    c.flags[1].left = 22;
    c.wrecks.push(1, 2, 3, 1);
    const s = c.shared();
    const back = parseCtf(JSON.parse(JSON.stringify({ t: 'ctf', ...s })));
    expect(back).toEqual(JSON.parse(JSON.stringify(s)));
    expect(parseCtf({ phase: 'later' })).toBeNull();
    expect(parseCtf(null)).toBeNull();
    const odd = parseCtf({ phase: 'on', flags: [{ at: 'carried' }], wrecks: [1, 2, 3], length: 'huge' });
    expect(odd?.flags[0]).toMatchObject({ at: 'carried', carrier: -1 });
    expect(odd?.wrecks).toEqual([]);
    expect(odd?.length).toBe('standard');
    expect(odd?.remains).toBe(true);
    expect(parseCtf({ phase: 'on', remains: false })?.remains).toBe(false);
    expect(noCtf().phase).toBe('off');
  });

  it("puts the flags' news on the board, and its line and debrief in the menu", () => {
    const c = matchOf(4);
    const was = c.shared();
    const now = { ...was, flags: [{ ...was.flags[0] }, { ...was.flags[1], at: 'carried' as const, carrier: 0 }] as typeof was.flags };
    expect(ctfNews(was, now)).toEqual([{ text: 'Flag aboard! Drive it home', tone: 'good', say: ['ctf-flag-aboard'] }]);
    const taken = {
      ...was,
      flags: [{ ...was.flags[0], at: 'carried' as const, carrier: MAX_SIDE + 1 }, { ...was.flags[1] }] as typeof was.flags,
    };
    expect(ctfNews(was, taken)[0].text).toBe("They've got our flag! Tank B has it");
    const scored = { ...now, score: [1, 0] as [number, number], flags: [{ ...was.flags[0] }, { ...was.flags[1] }] as typeof was.flags };
    expect(ctfNews(now, scored)[0]).toEqual({ text: "Flag home! That's 1 to us", tone: 'good', say: ['ctf-score-us-1'] });
    const down = { ...was, crewDown: 0.1, crewOut: true };
    expect(ctfNews(was, down)[0].text).toBe('Knocked out! A new tank behind our farm in 30 s');
    const disabled = { ...was, crewDown: 0.1 };
    expect(ctfNews(was, disabled)[0].text).toBe('Disabled! Keep firing: a new tank in 30 s');
    // Knocked out 12 s after it was disabled: the new tank still comes 30 s from the disablement.
    expect(ctfNews({ ...was, crewDown: 12 }, { ...was, crewDown: 12.1, crewOut: true })[0].text).toBe(
      'Knocked out! A new tank behind our farm in 18 s',
    );
    expect(ctfNews({ ...was, crewDown: 12 }, { ...was, crewDown: 12.1 })).toEqual([]);
    const won = { ...scored, phase: 'won' as const };
    expect(ctfNews(scored, won)[0].text).toBe(ctfDebrief(won));
    expect(ctfLine(was)).toMatch(/^Us 0, them 0, 20:00 left. Our flag: home. Theirs: home$/);
    expect(ctfLine({ ...noCtf() })).toMatch(/Not running/);
    expect(ctfBrief(was, homes)).toMatch(
      /^Capture the flag: their flag is at the north farm, 1,100 m. Bring it home to ours. Baker, Charlie and Dog with us. First to 2$/,
    );
  });

  it('has the commander call each piece of news (docs/ctf.md, "The commander"), every call a line John approved', () => {
    const c = matchOf(5);
    const was = c.shared();
    const flags = (ours: Partial<CtfFlag>, theirs: Partial<CtfFlag>) =>
      [
        { ...was.flags[0], ...ours },
        { ...was.flags[1], ...theirs },
      ] as typeof was.flags;
    const say = (now: typeof was, from = was) => ctfNews(from, now).map((n) => n.say);
    // Their flag: taken by us, by each ally (named), dropped by an ally, by us (no call: the knock-out is called), gone home.
    expect(say({ ...was, flags: flags({}, { at: 'carried', carrier: 0 }) })).toEqual([['ctf-flag-aboard']]);
    expect(say({ ...was, flags: flags({}, { at: 'carried', carrier: 1 }) })).toEqual([['ctf-ally-has-it', 'ctf-baker-has-it']]);
    expect(say({ ...was, flags: flags({}, { at: 'carried', carrier: 4 }) })).toEqual([['ctf-ally-has-it', 'ctf-easy-has-it']]);
    const allyCarrying = { ...was, flags: flags({}, { at: 'carried', carrier: 2 }) };
    expect(say({ ...was, flags: flags({}, { at: 'dropped' }) }, allyCarrying)).toEqual([['ctf-carrier-down']]);
    const weCarry = { ...was, flags: flags({}, { at: 'carried', carrier: 0 }) };
    expect(ctfNews(weCarry, { ...was, flags: flags({}, { at: 'dropped' }) })).toEqual([{ text: 'We dropped their flag', tone: 'bad' }]);
    expect(say(was, { ...was, flags: flags({}, { at: 'dropped' }) })).toEqual([['ctf-their-flag-back']]);
    expect(say({ ...weCarry, flags: flags({}, { at: 'carried', carrier: 0, waiting: true }) }, weCarry)).toEqual([['ctf-hold-here']]);
    // Our flag: taken, dropped, back home.
    const taken = { ...was, flags: flags({ at: 'carried', carrier: MAX_SIDE }, {}) };
    expect(say(taken)).toEqual([['ctf-our-flag-taken']]);
    expect(say({ ...was, flags: flags({ at: 'dropped' }, {}) }, taken)).toEqual([['ctf-our-flag-dropped']]);
    expect(say(was, { ...was, flags: flags({ at: 'dropped' }, {}) })).toEqual([['ctf-our-flag-back']]);
    // The score, up to three, either way.
    for (const n of [1, 2, 3]) {
      expect(say({ ...was, score: [n, 0] }, { ...was, score: [n - 1, 0] })).toEqual([[`ctf-score-us-${n}`]]);
      expect(say({ ...was, score: [0, n] }, { ...was, score: [0, n - 1] })).toEqual([[`ctf-score-them-${n}`]]);
    }
    // The crew knocked out and back; reinforcements either side.
    expect(say({ ...was, crewDown: 0.1, crewOut: true })).toEqual([['ctf-knocked-out']]);
    expect(say({ ...was, crewDown: 0.1 })).toEqual([['ctf-disabled']]);
    expect(say({ ...was, crewDown: 8, crewOut: true }, { ...was, crewDown: 7.9 })).toEqual([['ctf-knocked-out']]);
    expect(say(was, { ...was, crewDown: 29.9, crewOut: true })).toEqual([['ctf-back-in']]);
    expect(say(was, { ...was, crewDown: 29.9 })).toEqual([['ctf-back-in']]);
    const st = was.stats;
    expect(say({ ...was, stats: { ...st, reinforced: [1, 0] } })).toEqual([['ctf-reinforcements']]);
    expect(say({ ...was, stats: { ...st, reinforced: [0, 2] } })).toEqual([['ctf-enemy-reinforcements']]);
    // The result.
    expect(say({ ...was, phase: 'won' })).toEqual([['ctf-won']]);
    expect(say({ ...was, phase: 'lost' })).toEqual([['ctf-lost']]);
    expect(say({ ...was, phase: 'draw' })).toEqual([['ctf-draw']]);
    expect(CTF_BRIEF_SAY).toEqual(['ctf-brief']);
    // Every call is a line with words (and so a clip: test/commander-voice.test.ts).
    const all = [CTF_BRIEF_SAY, ['ctf-five-minutes', 'ctf-one-minute']].flat();
    for (const id of all) expect(LINES[id], id).toBeTruthy();
    for (const n of [1, 2, 3]) expect(LINES[`ctf-score-us-${n}`] && LINES[`ctf-score-them-${n}`]).toBeTruthy();
    for (const name of ['baker', 'charlie', 'dog', 'easy']) expect(LINES[`ctf-${name}-has-it`]).toBeTruthy();
  });

  it('briefs a match as it begins on a page, not one joined late; warns at five minutes and one minute left', () => {
    const off = noCtf();
    const on = { ...matchOf(4).shared(), time: 0.2 };
    expect(ctfBegun(off, on)).toBe(true);
    expect(ctfBegun(on, { ...on, time: 0.4 })).toBe(false);
    // A guest's clock runs on between messages: the host's a little behind isn't a new match, a restart is.
    expect(ctfBegun({ ...on, time: 6 }, { ...on, time: 5.5 })).toBe(false);
    expect(ctfBegun({ ...on, time: 300 }, { ...on, time: 0.1 })).toBe(true);
    expect(ctfBegun(off, { ...on, time: 400 })).toBe(false);
    const limit = 20 * 60;
    expect(ctfClockNote(899, 900.02, limit)?.say).toEqual(['ctf-five-minutes']);
    expect(ctfClockNote(900.02, 900.04, limit)).toBeNull();
    expect(ctfClockNote(1139.99, 1140, limit)?.say).toEqual(['ctf-one-minute']);
    expect(ctfClockNote(10, 11, limit)).toBeNull();
    // A short match (12 minutes) still warns at five; a limit under five minutes only at one.
    expect(ctfClockNote(419.9, 420, 12 * 60)?.text).toBe('Five minutes left');
    expect(ctfClockNote(0, 0.1, 4 * 60)).toBeNull();
  });
});

describe('capture the flag (F5.22): AI against AI on Two Farms', () => {
  /**
   * Equal AI teams play standard matches with no crew. Captures should
   * happen in most matches, both sides should score, and no tank with a job
   * should sit stuck. AI_MATCHES=50 gives the design note's numbers.
   */
  it('plays standard matches to captures, both sides scoring, no tank stuck, within the work caps', () => {
    const matches = Number(process.env.AI_MATCHES ?? 24);
    const lines: string[] = [];
    for (const size of CTF.sizes) {
      let captures = [0, 0];
      let taken = 0;
      let decided = 0;
      let time = 0;
      let stalls = 0;
      let worst = { lines: 0, trees: 0, plans: 0, looks: 0, brains: 0 };
      for (let r = 0; r < matches; r++) {
        const c = new CaptureTheFlag(new AiFight());
        c.start(TWO_FARMS, settings({ size }), { crew: false, seed: 2000 + r });
        const out: FightShot[] = [];
        const ctx: FightContext = {
          crew: { in: false, alive: false, x: 0, z: 0, heading: 0, speed: 0, turretYaw: 0, firedAgo: Infinity },
          clear: () => true,
          hold: false,
        };
        const was = c.fight.units.map((u) => [u.x, u.z, u.job.key]);
        const busy = new Uint8Array(MAX_FIGHT);
        let check = 0;
        let carried = [false, false];
        while (c.on) {
          c.step(0.1, ctx, out);
          for (let t = 0; t < 2; t++) {
            const now = c.flags[t].at === 'carried';
            if (now && !carried[t]) taken++;
            carried[t] = now;
          }
          const w = c.fight.work;
          worst = {
            lines: Math.max(worst.lines, w.lines),
            trees: Math.max(worst.trees, w.trees),
            plans: Math.max(worst.plans, w.plans),
            looks: Math.max(worst.looks, w.looks),
            brains: Math.max(worst.brains, w.brains),
          };
          for (const u of c.fight.tanks) if (u.tracking || u.backing > 0 || u.atFlag) busy[u.id] = 1;
          check += 0.1;
          if (check >= 30) {
            check = 0;
            for (const u of c.fight.tanks) {
              const fought = busy[u.id] === 1;
              busy[u.id] = 0;
              const same = was[u.id][2] === u.job.key;
              const far = Math.hypot(u.job.x - u.x, u.job.z - u.z) > 30;
              if (
                u.present &&
                u.alive &&
                !u.immobile &&
                !fought &&
                same &&
                far &&
                u.job.kind !== 'none' &&
                Math.hypot(u.x - was[u.id][0], u.z - was[u.id][1]) < 10
              )
                stalls++;
              was[u.id][0] = u.x;
              was[u.id][1] = u.z;
              was[u.id][2] = u.job.key;
            }
          }
        }
        captures = [captures[0] + c.score[0], captures[1] + c.score[1]];
        if (c.phase !== 'draw') decided++;
        time += c.time;
      }
      lines.push(
        `${size} a side: captures south ${captures[0]}, north ${captures[1]}, flags taken ${taken}, decided ${decided} of ${matches}, ${Math.round(time / matches)} s, stalls ${stalls}`,
      );
      const said = lines.join('; ');
      expect(captures[0] + captures[1], said).toBeGreaterThanOrEqual(matches * 0.25);
      expect(taken, said).toBeGreaterThanOrEqual(matches);
      expect(stalls, said).toBeLessThanOrEqual(matches * 0.5);
      expect(worst.lines, said).toBeLessThanOrEqual(TANK_AI.lines);
      expect(worst.trees, said).toBeLessThanOrEqual(TANK_AI.trees);
      expect(worst.plans, said).toBeLessThanOrEqual(TANK_AI.plans);
      expect(worst.brains, said).toBeLessThanOrEqual(1);
    }
    process.stderr.write(`[CTF] ${lines.join('; ')}\n`);
  }, 600_000);
});
