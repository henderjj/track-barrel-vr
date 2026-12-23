import { describe, expect, it } from 'vitest';
import { BOARD_FIRST, MEDAL_TIMES, medalFor, RACE } from '../src/sim/biathlon.js';
import { type CourseFeed, createRunSnapshot, formatRunTime, RangeRun, readRunEvent, runEvent } from '../src/sim/range-run.js';
import {
  addCrewRace,
  addToBoard,
  crewBest,
  crewRank,
  type CrewRace,
  crewStandings,
  earlierRaces,
  EARLIER_CREW,
  MAX_CREWS,
  parseCrewRaces,
  rankNote,
  standingLine,
  BEST_RACES,
  boardLine,
  dayOf,
  lapTimes,
  medalsLine,
  parseBoard,
  placeNote,
  raceCard,
  raceEntry,
  type RaceEntry,
} from '../src/sim/race-results.js';
import { useMap } from '../src/sim/maps/active-map.js';
import { BIATHLON } from '../src/sim/maps/biathlon.js';

useMap(BIATHLON);

const DT = 1 / 10;

function feed(): CourseFeed {
  return { laps: 0, missed: 0, penalties: 0, box: -1, halted: false, faults: 0, falls: 0 };
}

function step(r: RangeRun, c: CourseFeed, seconds: number): void {
  for (let i = 0; i < Math.round(seconds / DT); i++) {
    r.course(c);
    r.step(DT);
  }
}

/**
 * A race: lap 1 in 300 s with line 1 shot 2 of 3 and its loop driven, lap 2
 * in 310 s with line 2 shot clean and one slalom fault, lap 3 in 290 s.
 */
function race(): RangeRun {
  const r = new RangeRun();
  const c = feed();
  r.start('biathlon');
  step(r, c, 3);
  step(r, c, 290);
  c.box = 0;
  c.halted = true;
  step(r, c, 0.2);
  for (const j of [0, 1, 0]) r.shot(BOARD_FIRST + j, 0.5);
  step(r, c, 2);
  c.box = -1;
  c.halted = false;
  c.penalties = 1;
  step(r, c, 0.2);
  step(r, c, 300 - r.s.clock - 0.1);
  c.laps = 1;
  step(r, c, 0.1);
  step(r, c, 300);
  c.box = 1;
  c.halted = true;
  step(r, c, 0.2);
  for (const j of [3, 4, 5]) r.shot(BOARD_FIRST + j, 0.5);
  step(r, c, 2);
  c.box = -1;
  c.halted = false;
  c.faults = 1;
  step(r, c, 610 - r.s.clock - 0.1);
  c.laps = 2;
  step(r, c, 0.1);
  step(r, c, 900 - r.s.clock - 0.1);
  c.laps = 3;
  step(r, c, 0.1);
  return r;
}

describe('biathlon score board (docs/biathlon-results.md)', () => {
  it("keeps when each lap was counted, and each lap's own time from them", () => {
    const r = race();
    expect(r.s.phase).toBe('done');
    expect(r.s.lapAt[0]).toBeCloseTo(300, 0);
    expect(r.s.lapAt[1]).toBeCloseTo(610, 0);
    expect(r.s.lapAt[2]).toBeCloseTo(900, 0);
    const laps = lapTimes(r.s);
    expect(laps[0]).toBeCloseTo(300, 0);
    expect(laps[1]).toBeCloseTo(310, 0);
    expect(laps[2]).toBeCloseTo(290, 0);
    // The race's time is the driving time and the fault's 10 s.
    expect(r.s.time).toBeCloseTo(910, 0);
    // A new race forgets them.
    r.start('biathlon');
    expect(r.s.lapAt).toEqual([-1, -1, -1]);
    expect(lapTimes(r.s)).toEqual([-1, -1, -1]);
  });

  it('writes the end screen: the time and medal, each lap, the shooting, the penalties and the medal times', () => {
    const r = race();
    const card = raceCard(r.s, formatRunTime);
    expect(r.s.time).toBeLessThan(MEDAL_TIMES.gold);
    expect(card.title).toBe('Gold medal!');
    expect(card.time).toBe(formatRunTime(r.s.time));
    expect(card.laps).toHaveLength(RACE.laps);
    expect(card.laps[0]).toMatch(/^Lap 1 {3}(4:59|5:00)\.\d$/);
    expect(card.laps[2]).toMatch(/^Lap 3 {3}4:(49|50)\.\d$/);
    expect(card.sum).toMatch(/^Driving (14:59|15:00)\.\d, penalties \+0:10$/);
    expect(card.shooting).toBe('Shooting: line 1 2/3, line 2 3/3 (1 miss)');
    expect(card.penalties).toBe('Penalties: 1 penalty loop driven, 1 slalom fault +0:10');
    expect(card.medals).toBe('Gold 17:00, silver 18:00, bronze 20:15.');
  });

  it('names the medal and how far the time was from the next one up', () => {
    const s = createRunSnapshot();
    s.mode = 'biathlon';
    s.phase = 'done';
    s.time = MEDAL_TIMES.bronze + 5;
    expect(raceCard(s, formatRunTime).title).toBe('Finished');
    s.time = MEDAL_TIMES.silver + 5;
    expect(raceCard(s, formatRunTime).title).toBe('Bronze medal');
    s.time = MEDAL_TIMES.gold - 5;
    expect(raceCard(s, formatRunTime).title).toBe('Gold medal!');
    expect(raceCard(s, formatRunTime).penalties).toBe('Penalties: none, a clean race');
    expect(medalsLine(s.time, formatRunTime)).toBe('Gold 17:00, silver 18:00, bronze 20:15.');
    expect(medalsLine(MEDAL_TIMES.gold + 12.5, formatRunTime)).toMatch(/0:12\.5 off gold\.$/);
    expect(medalsLine(MEDAL_TIMES.bronze + 60, formatRunTime)).toMatch(/1:00\.0 off bronze\.$/);
    s.assisted = true;
    expect(raceCard(s, formatRunTime).title).toBe('Finished (assisted)');
  });

  it('sends the lap times in the run event, and reads a page from before them as none', () => {
    const r = race();
    const event = JSON.parse(JSON.stringify(runEvent(r.s, 1)));
    const copy = createRunSnapshot();
    expect(readRunEvent(event, copy)).not.toBeNull();
    expect(copy.lapAt).toEqual(r.s.lapAt);
    delete event.lapAt;
    readRunEvent(event, copy);
    expect(copy.lapAt).toEqual([-1, -1, -1]);
  });

  it("finishes a race from the Dev menu: every lap left counted now, what wasn't shot owed, assisted", () => {
    const r = new RangeRun();
    const c = feed();
    expect(r.finishNow()).toBe(false);
    r.start('biathlon');
    step(r, c, 3 + 60);
    expect(r.finishNow()).toBe(true);
    expect(r.s.phase).toBe('done');
    expect(r.s.assisted).toBe(true);
    expect(r.s.laps).toBe(RACE.laps);
    // Six boards left standing: six loops not driven, six minutes on.
    expect(r.s.skipped).toBe(6);
    expect(r.s.time).toBeCloseTo(60 + 6 * RACE.penaltySeconds, 0);
    expect(r.s.best).toBe(-1);
    expect(r.s.lapAt.every((t) => Math.abs(t - 60) < 0.2)).toBe(true);
    expect(r.finishNow()).toBe(false);
  });

  it("keeps a player's best five races, quickest first, and says where a race came", () => {
    const entry = (time: number): RaceEntry => ({ time, medal: '', boards: 6, date: '2026-12-22' });
    let board: RaceEntry[] = [];
    let place = -1;
    for (const t of [1100, 1000, 1200, 1050, 1300]) ({ board, place } = addToBoard(board, entry(t)));
    expect(board.map((e) => e.time)).toEqual([1000, 1050, 1100, 1200, 1300]);
    expect(place).toBe(4);
    ({ board, place } = addToBoard(board, entry(990)));
    expect(place).toBe(0);
    expect(board).toHaveLength(BEST_RACES);
    expect(board.map((e) => e.time)).toEqual([990, 1000, 1050, 1100, 1200]);
    ({ board, place } = addToBoard(board, entry(1250)));
    expect(place).toBe(-1);
    expect(board.at(-1)!.time).toBe(1200);
    expect(placeNote(0, false, 5)).toBe("Your crew's best race yet!");
    expect(placeNote(0, false, 1)).toBe("Your crew's first race on the board.");
    expect(placeNote(2, false, 5)).toBe("Number 3 of your crew's best races.");
    expect(placeNote(-1, false, 5)).toBe("Not quick enough for your crew's best 5.");
    expect(placeNote(-1, true, 5)).toBe("Assisted: not on your crew's best races.");
  });

  it('reads a board back from storage, dropping anything malformed, and writes its lines', () => {
    const board = parseBoard([
      { time: 1300, medal: 'gold', boards: 9, date: '2026-12-22' },
      { time: 1050, boards: 5, date: 'yesterday' },
      { time: 'quick' },
      null,
      { time: -4 },
    ]);
    expect(board).toHaveLength(2);
    expect(board[0]).toEqual({ time: 1050, medal: 'silver', boards: 5, date: '' });
    // The medal comes from the time, not what was stored; boards at most six.
    expect(board[1]).toEqual({ time: 1300, medal: '', boards: 6, date: '2026-12-22' });
    expect(parseBoard('nonsense')).toEqual([]);
    expect(boardLine(board[1], 1, formatRunTime)).toBe('2.  21:40.0   No medal   6/6 down   22 Dec');
    expect(boardLine(board[0], 0, formatRunTime)).toBe('1.  17:30.0   Silver   5/6 down');
    expect(dayOf(new Date(2026, 0, 5))).toBe('2026-01-05');
    const r = race();
    expect(raceEntry(r.s, '2026-12-22')).toEqual({ time: r.s.time, medal: 'gold', boards: 5, date: '2026-12-22' });
  });

  it('writes only plain ASCII, the only glyphs that draw on HQ', () => {
    const r = race();
    const card = raceCard(r.s, formatRunTime);
    const words = [
      card.title,
      card.time,
      ...card.laps,
      card.sum,
      card.shooting,
      card.penalties,
      card.medals,
      boardLine({ time: 1000, medal: 'gold', boards: 6, date: '2026-12-22' }, 0, formatRunTime),
      placeNote(1, false, 3),
    ];
    expect(words.filter((w) => !/^[\x20-\x7e]*$/.test(w))).toEqual([]);
  });

  describe('crew boards (docs/crew-names.md)', () => {
    const race = (crew: string, time: number, date = '2026-12-23'): CrewRace => ({
      time,
      medal: medalFor(time),
      boards: 6,
      date,
      crew,
      name: `Crew ${crew}`,
    });

    it("keeps each crew's own best races, and ranks the crews by their best", () => {
      let races: CrewRace[] = [];
      let place = -2;
      for (const t of [1100, 1000, 1200, 1050, 1300]) ({ races, place } = addCrewRace(races, race('a', t)));
      ({ races, place } = addCrewRace(races, race('b', 1020)));
      expect(place).toBe(0);
      ({ races, place } = addCrewRace(races, race('a', 1250)));
      // Crew a's sixth race: quicker than its slowest, so on at number 5; b's board is untouched.
      expect(place).toBe(4);
      expect(crewBest(races, 'a').map((e) => e.time)).toEqual([1000, 1050, 1100, 1200, 1250]);
      expect(crewBest(races, 'b').map((e) => e.time)).toEqual([1020]);
      ({ place } = addCrewRace(races, race('a', 1400)));
      expect(place).toBe(-1);
      const standings = crewStandings(races);
      expect(standings.map((s) => [s.crew, s.best.time])).toEqual([
        ['a', 1000],
        ['b', 1020],
      ]);
      expect(crewRank(races, 'b')).toBe(1);
      expect(crewRank(races, 'c')).toBe(-1);
      expect(standingLine(standings[0], 0, formatRunTime)).toBe(`1.  Crew a   ${formatRunTime(1000)}   Gold`);
    });

    it('keeps MAX_CREWS crews, dropping the one that raced longest ago, never the one racing now', () => {
      let races: CrewRace[] = [];
      // One crew a day from 1 November, c0 longest ago.
      for (let i = 0; i < MAX_CREWS; i++) races = addCrewRace(races, race(`c${i}`, 1000, dayOf(new Date(2026, 10, 1 + i)))).races;
      races = addCrewRace(races, race('new', 1500, '2026-12-29')).races;
      const crews = new Set(races.map((r) => r.crew));
      expect(crews.size).toBe(MAX_CREWS);
      expect(crews.has('new')).toBe(true);
      expect(crews.has('c0')).toBe(false);
      // The crew racing now stays even when it raced longest ago.
      const old = addCrewRace(races, race('older', 1500, '2026-01-01')).races;
      expect(new Set(old.map((r) => r.crew)).has('older')).toBe(true);
    });

    it('reads every crew back from storage, and the old board as earlier races', () => {
      const kept = parseCrewRaces([
        { time: 1100, boards: 5, date: '2026-12-22', crew: 'a', name: 'Cobra King' },
        { time: 1000, boards: 6, date: '2026-12-23', crew: 'a', name: 'Cobra King\u2013' },
        { time: 900, crew: '' },
        { time: -1, crew: 'b' },
        'nonsense',
      ]);
      expect(kept.map((r) => [r.time, r.name])).toEqual([
        [1000, 'Cobra King'],
        [1100, 'Cobra King'],
      ]);
      expect(parseCrewRaces({})).toEqual([]);
      const earlier = earlierRaces(parseBoard([{ time: 1200, boards: 6, date: '2026-12-20' }]));
      expect(earlier).toEqual([
        { time: 1200, medal: medalFor(1200), boards: 6, date: '2026-12-20', crew: EARLIER_CREW, name: 'Earlier races' },
      ]);
    });

    it("says where the crew stands on the headset's board", () => {
      expect(rankNote('Cobra King', -1, 0)).toBe('Cobra King: no race on this headset yet.');
      expect(rankNote('Cobra King', 0, 1)).toBe('Cobra King is the only crew on this headset so far.');
      expect(rankNote('Cobra King', 0, 4)).toBe('Cobra King is the quickest of 4 crews here.');
      expect(rankNote('Cobra King', 1, 4)).toBe('Cobra King is 2nd of 4 crews here.');
      expect(rankNote('Cobra King', 10, 12)).toBe('Cobra King is 11th of 12 crews here.');
      expect(rankNote('Cobra King', 21, 30)).toBe('Cobra King is 22nd of 30 crews here.');
    });
  });
});
