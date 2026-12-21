/**
 * Where to halt for a flag, and the countdown (docs/ctf-zone.md): the ring's
 * marks, the flag coming down and the ring filling at the take's pace, the
 * guest's countdown running on between messages, and the orders board's
 * lines for the crew at a flag.
 */

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { useMap } from '../src/sim/maps/active-map.js';
import { DEFAULT_MAP } from '../src/sim/maps/map-list.js';
import { TWO_FARMS } from '../src/sim/maps/two-farms.js';
import { CaptureTheFlag, CTF, type CtfShared, defaultCtfSettings, flagHomes, noCtf, parseCtf } from '../src/sim/ctf.js';
import {
  crewCue,
  ctfBoard,
  ctfClock,
  cueLine,
  DROP_MARK,
  droppedDown,
  flagDown,
  RING_MARK,
  ringFilled,
  runOnProgress,
  secondsLeft,
} from '../src/sim/ctf-zone.js';
import { AiFight, type FightCrew, MAX_FIGHT, MAX_SIDE } from '../src/sim/tank-ai.js';
import {
  mastParts,
  MAST_FLAG_TRAVEL,
  ringFillParts,
  dropRingParts,
  MARKER_FLAG_VERTICES,
  FILL_PIECE_VERTICES,
  dropStakeAt,
} from '../src/scene-assets/ctf-flag.scene-asset.js';
import { mergeParts } from '../src/scene-assets/lowpoly.js';

beforeAll(() => useMap(TWO_FARMS));
afterAll(() => useMap(DEFAULT_MAP));

const homes = flagHomes(TWO_FARMS);
const THEIR_FLAG = homes[1];
const OUR_FLAG = homes[0];

function crewAt(x: number, z: number, speed = 0): FightCrew {
  return { in: true, alive: true, x, z, heading: 0, speed, turretYaw: 0, firedAgo: Infinity };
}

/** A 3 a side match with every AI tank knocked out, so the crew's moves alone count. */
function emptyMatch(practice?: 'carrying'): CaptureTheFlag {
  const c = new CaptureTheFlag(new AiFight());
  c.start(TWO_FARMS, { ...defaultCtfSettings(), size: 3 }, { crew: true, seed: 7, practice });
  for (let i = 1; i < MAX_FIGHT; i++) c.fight.kill(i, -1);
  return c;
}

function run(c: CaptureTheFlag, crew: FightCrew, seconds: number): void {
  const ctx = { crew, clear: () => true, hold: true };
  for (let t = 0; t < seconds - 1e-9; t += 0.1) c.step(0.1, ctx, []);
}

/** The match as a page shows it, with each flag's progress live (UnitsSystem copies it each step). */
function shown(c: CaptureTheFlag): CtfShared {
  return c.shared();
}

describe('capture the flag: where to halt (docs/ctf-zone.md)', () => {
  it("marks the ring with a continuous kerb CTF.ring out and small flags in the team's colour just outside it", () => {
    const g = mergeParts(mastParts(1));
    g.computeBoundingBox();
    const box = g.boundingBox!;
    // The kerb reaches past the ring's edge, and the flags stand above the grass seen from the seat.
    expect(box.max.x).toBeGreaterThan(CTF.ring + RING_MARK.kerb.width / 2);
    expect(box.max.x).toBeLessThan(CTF.ring + 1.2);
    // Every kerb piece's outer corners meet the next's: no gaps round the ring.
    const { pieces, width } = RING_MARK.kerb;
    const outer = CTF.ring + width / 2;
    const length = 2 * outer * Math.tan(Math.PI / pieces);
    expect(length * pieces).toBeGreaterThanOrEqual(2 * Math.PI * outer - 1e-6);
    expect(RING_MARK.flags.height).toBeGreaterThan(1);
  });

  it('builds the fill a piece at a time and the dropped ring a stake at a time, so the system can draw or stand each', () => {
    const fill = mergeParts(ringFillParts(0));
    expect(fill.getAttribute('position').count).toBe(RING_MARK.kerb.pieces * FILL_PIECE_VERTICES);
    // Piece 0 sits at +Z (bearing 0), piece 12 at +X (a quarter round).
    const pos = fill.getAttribute('position');
    const middle = (k: number) => {
      let x = 0;
      let z = 0;
      for (let i = k * FILL_PIECE_VERTICES; i < (k + 1) * FILL_PIECE_VERTICES; i++) {
        x += pos.getX(i);
        z += pos.getZ(i);
      }
      return Math.atan2(x, z);
    };
    expect(middle(0)).toBeCloseTo(Math.PI / RING_MARK.kerb.pieces, 2);
    expect(middle(12)).toBeCloseTo(Math.PI / 2 + Math.PI / RING_MARK.kerb.pieces, 2);
    const ring = mergeParts(dropRingParts(1));
    const rp = ring.getAttribute('position');
    expect(rp.count).toBe(12 * MARKER_FLAG_VERTICES);
    for (let k = 0; k < 12; k++) {
      const [sx, sz] = dropStakeAt(k);
      for (let i = k * MARKER_FLAG_VERTICES; i < (k + 1) * MARKER_FLAG_VERTICES; i++)
        expect(Math.hypot(rp.getX(i) - sx, rp.getZ(i) - sz)).toBeLessThan(DROP_MARK.length + 0.1);
    }
  });

  it("brings their flag down its mast and fills the ring as the crew's tank halts in it, all the way at the take", () => {
    const c = emptyMatch();
    const crew = crewAt(THEIR_FLAG[0], THEIR_FLAG[1] + CTF.ring - 3);
    expect(flagDown(shown(c), 1, MAST_FLAG_TRAVEL)).toBe(0);
    run(c, crew, CTF.takeFor / 2);
    const half = shown(c);
    expect(flagDown(half, 1, MAST_FLAG_TRAVEL)).toBeCloseTo(MAST_FLAG_TRAVEL / 2, 1);
    expect(ringFilled(half, 1)).toBeGreaterThanOrEqual(RING_MARK.kerb.pieces / 2 - 1);
    expect(ringFilled(half, 1)).toBeLessThanOrEqual(RING_MARK.kerb.pieces / 2);
    expect(ringFilled(half, 0)).toBe(0);
    // Driving off: the take starts again, the flag back up, the ring empty.
    crew.speed = 2;
    run(c, crew, 0.2);
    expect(flagDown(shown(c), 1, MAST_FLAG_TRAVEL)).toBe(0);
    expect(ringFilled(shown(c), 1)).toBe(0);
  });

  it('counts down whole seconds, 3 to 1 for a take (5 to 1 before 21 December 2026) and for a pick-up', () => {
    const s = noCtf();
    s.phase = 'on';
    s.flags[1].by = 0;
    const seen: number[] = [];
    for (let p = 0; p < 1; p += 0.01) {
      s.flags[1].progress = p;
      const n = secondsLeft(s, 1);
      if (seen[seen.length - 1] !== n) seen.push(n);
    }
    expect(seen).toEqual([3, 2, 1]);
    s.flags[1].at = 'dropped';
    seen.length = 0;
    for (let p = 0; p < 1; p += 0.01) {
      s.flags[1].progress = p;
      const n = secondsLeft(s, 1);
      if (seen[seen.length - 1] !== n) seen.push(n);
    }
    expect(seen).toEqual([3, 2, 1]);
    expect(droppedDown(s, 1)).toBeCloseTo(0.99, 2);
  });

  it("runs the guest's countdown on between the host's messages, short of done, and only while someone is at the flag", () => {
    const c = emptyMatch();
    const crew = crewAt(THEIR_FLAG[0], THEIR_FLAG[1] + 4);
    run(c, crew, 1);
    // The host's message as the take began (it is sent when who is at the flag changes).
    const guest = parseCtf(JSON.parse(JSON.stringify(c.shared())))!;
    for (let k = 0; k < 20; k++) runOnProgress(guest, 0.1);
    run(c, crew, 2);
    expect(guest.flags[1].progress).toBeCloseTo(c.flags[1].progress, 1);
    for (let k = 0; k < 100; k++) runOnProgress(guest, 0.1);
    expect(guest.flags[1].progress).toBeLessThan(1);
    expect(guest.flags[1].at).toBe('home');
    // Our flag, nobody at it: stays at 0.
    expect(guest.flags[0].progress).toBe(0);
  });
});

describe("capture the flag: the orders board's lines (docs/ctf-zone.md)", () => {
  it('tells the crew to halt in their ring, then counts the take down, and says when the flag is aboard', () => {
    const c = emptyMatch();
    const crew = crewAt(THEIR_FLAG[0], THEIR_FLAG[1] + CTF.ring + 20);
    run(c, crew, 0.2);
    const far = ctfBoard(shown(c), homes, crew)!;
    expect(far.objective).toBe('Capture the flag: us 0, them 0');
    expect(far.tasks[0]).toBe(`Halt ${CTF.takeFor} s in their ring to take it`);
    expect(far.tasks[1]).toBe(`Their flag: home, ${Math.round((CTF.ring + 20) / 10) * 10} m`);
    expect(far.tasks[2]).toMatch(/^Our flag: home, \d+ m$/);
    // Rolling through the ring: halt.
    crew.z = THEIR_FLAG[1] + 5;
    crew.speed = 2;
    run(c, crew, 0.5);
    expect(ctfBoard(shown(c), homes, crew)!.tasks[0]).toBe('In their ring: halt to take their flag');
    // Halted: 3, then 2 ...
    crew.speed = 0;
    run(c, crew, 0.2);
    expect(ctfBoard(shown(c), homes, crew)!.tasks[0]).toBe(`Taking their flag: ${CTF.takeFor} s, stay halted`);
    run(c, crew, 1);
    expect(ctfBoard(shown(c), homes, crew)!.tasks[0]).toBe('Taking their flag: 2 s, stay halted');
    expect(ctfBoard(shown(c), homes, crew)!.tasks[1]).toMatch(/^Their flag: being taken/);
    run(c, crew, 3);
    const aboard = ctfBoard(shown(c), homes, crew)!;
    expect(aboard.tasks[1]).toBe('Their flag: aboard');
    expect(aboard.tasks[0]).toMatch(/^Into our ring to score, \d+ m$/);
  });

  it("asks the carrier to hold in our ring while our flag is away, and counts down a dropped flag's return or pick-up", () => {
    const c = emptyMatch('carrying');
    const crew = crewAt(OUR_FLAG[0], OUR_FLAG[1] + 3);
    // Our flag away (as if taken): the carrier waits in our ring.
    c.flags[0].at = 'carried';
    c.flags[0].carrier = MAX_SIDE;
    c.fight.revive(MAX_SIDE, 0, 0, 0);
    run(c, crew, 0.2);
    expect(cueLine(crewCue(shown(c), homes, crew))).toBe("In our ring: hold here till our flag's back");

    // Their flag dropped by us: halting by it picks it up, 3 s.
    const d = emptyMatch('carrying');
    const crew2 = crewAt(0, 200);
    run(d, crew2, 0.2);
    crew2.alive = false;
    run(d, crew2, 0.2);
    expect(d.flags[1].at).toBe('dropped');
    // The crew back (as a replacement would be), halted beside it.
    crew2.alive = true;
    const s = shown(d);
    s.crewDown = -1;
    s.flags[1].by = 0;
    s.flags[1].progress = 0.4;
    expect(cueLine(crewCue(s, homes, { x: 5, z: 200, speed: 0 }))).toBe('Picking up their flag: 2 s, stay halted');
    s.flags[1].by = -1;
    s.flags[1].progress = 0;
    expect(cueLine(crewCue(s, homes, { x: 5, z: 200, speed: 0 }))).toBe('By their flag: halt to pick it up');
    expect(cueLine(crewCue(s, homes, { x: 30, z: 200, speed: 0 }))).toBe('');
    expect(ctfBoard(s, homes, { x: 30, z: 200, speed: 0 })!.tasks[1]).toMatch(/^Their flag: dropped 30 m off, home in \d+ s$/);
    // Our own flag dropped: sending it home.
    s.flags[0] = { ...s.flags[1], x: 0, z: 100, by: 0, progress: 0.1 };
    s.flags[1] = { ...s.flags[1], at: 'home', x: THEIR_FLAG[0], z: THEIR_FLAG[1], by: -1 };
    expect(cueLine(crewCue(s, homes, { x: 0, z: 110, speed: 0 }))).toBe('Sending our flag home: 3 s, stay halted');
  });

  it('counts down to a new tank on the board, disabled (still able to take a flag where it stands) or knocked out (docs/ctf.md "Disabled")', () => {
    const s = parseCtf(JSON.parse(JSON.stringify(emptyMatch().shared())))!;
    const away = { x: 0, z: 0, speed: 0 };
    s.crewDown = 4.2;
    s.crewOut = false;
    expect(ctfBoard(s, homes, away)!.tasks[0]).toBe('Disabled, keep firing: a new tank in 26 s');
    // Disabled halted in their ring: it can still take their flag.
    expect(cueLine(crewCue(s, homes, { x: THEIR_FLAG[0], z: THEIR_FLAG[1] + 5, speed: 0 }))).toBe('In their ring: halt to take their flag');
    s.crewOut = true;
    s.crewDown = 12.5;
    expect(ctfBoard(s, homes, away)!.tasks[0]).toBe('Knocked out: a new tank in 18 s');
    expect(cueLine(crewCue(s, homes, { x: THEIR_FLAG[0], z: THEIR_FLAG[1] + 5, speed: 0 }))).toBe('');
  });

  it("names an ally already at the flag, shows the match's time left on the clock, and the debrief when it is over", () => {
    const s = parseCtf(JSON.parse(JSON.stringify(emptyMatch().shared())))!;
    s.flags[1].by = 1;
    s.flags[1].progress = 0.3;
    expect(cueLine(crewCue(s, homes, { x: THEIR_FLAG[0], z: THEIR_FLAG[1] + 5, speed: 0 }))).toBe('Baker is taking their flag');
    // An enemy at their own flag isn't someone the crew waits for.
    s.flags[1].by = MAX_SIDE;
    expect(cueLine(crewCue(s, homes, { x: THEIR_FLAG[0], z: THEIR_FLAG[1] + 5, speed: 0 }))).toBe('In their ring: halt to take their flag');
    s.time = 100;
    expect(ctfClock(s)).toBe(s.limit - 100);
    s.phase = 'won';
    s.score = [2, 1];
    const over = ctfBoard(s, homes, { x: 0, z: 0, speed: 0 })!;
    expect(over.objective).toMatch(/^Won 2 to 1 in /);
    expect(ctfBoard(noCtf(), homes, { x: 0, z: 0, speed: 0 })).toBeNull();
  });
});
