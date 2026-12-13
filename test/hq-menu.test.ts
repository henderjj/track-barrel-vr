import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CTF } from '../src/sim/ctf.js';
import { MAPS } from '../src/sim/maps/map-list.js';
import {
  gameById,
  gamesIn,
  HQ_GAMES,
  hqBack,
  hqTitle,
  lessonLabel,
  MAX_HQ_CHOICES,
  MAX_HQ_ITEMS,
  MAX_HQ_ROWS,
  otherSeatWho,
  seatRole,
  trainingLine,
} from '../src/sim/hq-menu.js';
import { LESSONS } from '../src/sim/training.js';

const markup = readFileSync(new URL('../public/ui/start.uikitml', import.meta.url), 'utf8');
const ids = new Set([...markup.matchAll(/id="([^"]+)"/g)].map((m) => m[1]));

describe('HQ menu', () => {
  it('fits every list and briefing into the panel', () => {
    for (const group of ['missions', 'battle', 'range', 'free'] as const) {
      expect(gamesIn(group).length).toBeGreaterThan(0);
      expect(gamesIn(group).length).toBeLessThanOrEqual(MAX_HQ_ITEMS);
    }
    for (const game of HQ_GAMES) {
      expect(game.rows.length, game.id).toBeLessThanOrEqual(MAX_HQ_ROWS);
      for (const row of game.rows) {
        expect(row.options.length, `${game.id} ${row.key}`).toBeGreaterThan(0);
        expect(row.options.length, `${game.id} ${row.key}`).toBeLessThanOrEqual(MAX_HQ_CHOICES);
      }
    }
    expect(new Set(HQ_GAMES.map((g) => g.id)).size).toBe(HQ_GAMES.length);
  });

  it('has an element in the panel for every id the system sets', () => {
    const wanted = ['hq-back', 'hq-title', 'hq-note', 'hq-stamp', 'hq-missions', 'hq-battle', 'hq-range', 'hq-training', 'hq-training-line', 'hq-free', 'hq-last', 'hq-last-title', 'hq-last-none', 'hq-settings', 'hq-dev', 'hq-exit', 'hq-crew', 'hq-go', 'hq-brief-line', 'hq-brief-foot', 'hq-brief-none', 'hq-lesson-next', 'hq-nobody', 'hq-ai', 'hq-seconds', 'hq-crew-box', 'hq-join-box'];
    for (let i = 0; i < MAX_HQ_ITEMS; i++) wanted.push(`hq-item-${i}`, `hq-item-${i}-title`, `hq-item-${i}-line`, `hq-item-${i}-foot`);
    for (let r = 0; r < MAX_HQ_ROWS; r++) {
      wanted.push(`hq-row-${r}`, `hq-row-${r}-label`);
      for (let c = 0; c < MAX_HQ_CHOICES; c++) wanted.push(`hq-row-${r}-${c}`);
    }
    for (const lesson of LESSONS) wanted.push(`hq-lesson-${lesson.id}`);
    for (const at of ['start', 'hq-brief']) {
      for (const seat of ['driver', 'gunner']) wanted.push(`${at}-seat-${seat}`, `${at}-seat-${seat}-role`, `${at}-seat-${seat}-who`);
    }
    // The ids the browser tests press keep their old names.
    wanted.push('start-join', 'start-host', 'start-practice', 'start-join-go', 'start-join-bot', 'start-crew-title', 'start-crew-status', 'start-crew-back', 'start-crew-play', 'key-A', 'key-del');
    expect(wanted.filter((id) => !ids.has(id))).toEqual([]);
  });

  it("leaves capture the flag's dev-only settings out of its briefing (John, 2026-12-12)", () => {
    const ctf = gameById('ctf')!;
    expect(ctf.rows.map((r) => r.label)).toEqual(['Style', 'Tanks a side', 'Length']);
    expect(ctf.rows[1].options.map(([v]) => Number(v))).toEqual([...CTF.sizes]);
    expect(ctf.rows[2].options.map(([v]) => v)).toEqual(Object.keys(CTF.lengths));
  });

  it('writes only plain ASCII, the only glyphs that draw on HQ', () => {
    const words = [
      ...HQ_GAMES.flatMap((g) => [g.title, g.line, g.foot, g.brief, ...g.rows.flatMap((r) => [r.label, ...r.options.map(([, l]) => l)])]),
      seatRole('gunner', false, true),
      seatRole('driver', false, false),
      lessonLabel('Gears', true, false),
      trainingLine(3, 14),
      otherSeatWho({ room: 'QRST', mode: 'host', aboard: false, crewmate: '', ai: false }),
      ...LESSONS.map((l) => l.title),
    ];
    expect(words.filter((w) => !/^[\x20-\x7e]*$/.test(w))).toEqual([]);
    // The panel's own words too, after its opening comment.
    expect(markup.slice(markup.indexOf('-->') + 3).match(/[^\x00-\x7e]/g)).toBeNull();
  });

  it('offers every map to free drive', () => {
    expect(gameById('free')!.rows[0].options.map(([v]) => v)).toEqual(MAPS.map((m) => m.id));
  });

  it('goes back a page at a time', () => {
    expect(hqBack('brief', gameById('ctf'))).toBe('list');
    expect(hqBack('brief', gameById('free'))).toBe('home');
    expect(hqBack('join', null)).toBe('crew');
    expect(hqBack('list', null)).toBe('home');
    expect(hqBack('training', null)).toBe('home');
    expect(hqTitle('list', 'range', null)).toBe('RANGE & BIATHLON');
    expect(hqTitle('brief', null, gameById('hill'))).toBe('HOLD THE HILL');
  });

  it('says who takes the other seat', () => {
    expect(otherSeatWho({ room: '', mode: 'solo', aboard: false, crewmate: '', ai: false })).toBe('Nobody');
    expect(otherSeatWho({ room: '', mode: 'solo', aboard: false, crewmate: '', ai: true })).toBe('AI crewmate');
    expect(otherSeatWho({ room: 'QRST', mode: 'host', aboard: false, crewmate: '', ai: false })).toBe('Friend (code QRST)');
    expect(otherSeatWho({ room: 'QRST', mode: 'host', aboard: true, crewmate: 'Ann', ai: false })).toBe('Ann');
    expect(otherSeatWho({ room: 'QRST', mode: 'practice', aboard: false, crewmate: '', ai: false })).toContain('Practice crewmate');
    expect(seatRole('driver', true, false)).toBe('DRIVER');
    expect(seatRole('gunner', false, false)).toContain('SIT HERE');
    expect(seatRole('gunner', false, true)).toContain('SWAP');
  });

  it('marks lessons done and the next one', () => {
    expect(lessonLabel('Gears', true, false)).toBe('Gears (done)');
    expect(lessonLabel('Gears', false, true)).toBe('Next: Gears');
    expect(trainingLine(0, 14)).toBe('Driver, gunner and commander courses');
    expect(trainingLine(3, 14)).toContain('3 of 14');
    expect(trainingLine(14, 14)).toBe('All 14 lessons done');
  });
});
