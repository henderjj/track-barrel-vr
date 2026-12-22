import { readFileSync } from 'node:fs';
import { parse } from '@drawcall/uikitml';
import { describe, expect, it } from 'vitest';
import { CTF, CTF_DIFFICULTIES, CTF_STYLES } from '../src/sim/ctf.js';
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
  MAX_HELP,
  MAX_HQ_ROWS,
  optionHelp,
  otherSeatWho,
  seatRole,
  trainingLine,
} from '../src/sim/hq-menu.js';
import { LESSONS } from '../src/sim/training.js';
import { LIVE_ITEMS, VOLUME_ITEMS } from '../src/live-settings.js';
import {
  eyeShown,
  isShared,
  MAX_SETTINGS_CHOICES,
  MAX_SETTINGS_ROWS,
  parseHqAsk,
  parseHqShared,
  SETTINGS_ROWS,
  SETTINGS_TABS,
} from '../src/sim/hq-menu.js';

const markup = readFileSync(new URL('../public/ui/start.uikitml', import.meta.url), 'utf8');
const ids = new Set([...markup.matchAll(/id="([^"]+)"/g)].map((m) => m[1]));

describe('the HQ panel', () => {
  it('parses as UIKitML, so the start panel loads (a bad value such as nowrap stops the whole level loading)', () => {
    const result = parse(markup);
    const errors = result.success ? [] : result.errors.map((e) => e.message);
    expect(errors).toEqual([]);
  });
});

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
    const wanted = [
      'hq-back',
      'hq-title',
      'hq-note',
      'hq-stamp',
      'hq-missions',
      'hq-battle',
      'hq-range',
      'hq-training',
      'hq-training-line',
      'hq-free',
      'hq-last',
      'hq-last-title',
      'hq-last-none',
      'hq-settings',
      'hq-dev',
      'hq-exit',
      'hq-crew',
      'hq-go',
      'hq-brief-line',
      'hq-brief-foot',
      'hq-brief-none',
      'hq-lesson-next',
      'hq-nobody',
      'hq-ai',
      'hq-seconds',
      'hq-crew-box',
      'hq-join-box',
    ];
    for (let i = 0; i < MAX_HQ_ITEMS; i++) wanted.push(`hq-item-${i}`, `hq-item-${i}-title`, `hq-item-${i}-line`, `hq-item-${i}-foot`);
    for (let r = 0; r < MAX_HQ_ROWS; r++) {
      wanted.push(`hq-row-${r}`, `hq-row-${r}-label`, `hq-row-${r}-help`);
      for (let c = 0; c < MAX_HQ_CHOICES; c++) wanted.push(`hq-row-${r}-${c}`);
    }
    for (const lesson of LESSONS) wanted.push(`hq-lesson-${lesson.id}`);
    // The race's score board (docs/biathlon-results.md).
    wanted.push('hq-race-page', 'race-title', 'race-time', 'race-place', 'race-sum', 'race-shooting', 'race-penalties', 'race-medals');
    wanted.push('race-best-none', 'race-again', 'race-hq', 'race-back');
    for (let i = 0; i < 3; i++) wanted.push(`race-lap-${i}`);
    for (let i = 0; i < 5; i++) wanted.push(`race-best-${i}`);
    for (const at of ['start', 'hq-brief']) {
      for (const seat of ['driver', 'gunner']) wanted.push(`${at}-seat-${seat}`, `${at}-seat-${seat}-role`, `${at}-seat-${seat}-who`);
    }
    // The ids the browser tests press keep their old names.
    wanted.push(
      'start-join',
      'start-host',
      'start-practice',
      'start-join-go',
      'start-join-bot',
      'start-crew-title',
      'start-crew-status',
      'start-crew-back',
      'start-crew-play',
      'key-A',
      'key-del',
    );
    expect(wanted.filter((id) => !ids.has(id))).toEqual([]);
  });

  it("offers capture the flag's difficulty and leaves its dev-only settings out of its briefing (John, 2026-12-12 and 12-21)", () => {
    const ctf = gameById('ctf')!;
    expect(ctf.rows.map((r) => r.label)).toEqual(['Difficulty', 'Style', 'Tanks a side', 'Length', 'Weather']);
    expect(ctf.rows[0].options.map(([v]) => v)).toEqual([...CTF_DIFFICULTIES]);
    expect(ctf.rows[0].options.map(([, l]) => l)).toEqual(['Easy', 'Normal', 'Hard', 'Very hard']);
    expect(ctf.rows[1].options.map(([v]) => v)).toEqual([...CTF_STYLES]);
    expect(ctf.rows[2].options.map(([v]) => Number(v))).toEqual([...CTF.sizes]);
    expect(ctf.rows[3].options.map(([v]) => v)).toEqual(Object.keys(CTF.lengths));
  });

  it('explains every choice on every briefing in a line or two of plain words (John, 2026-12-21)', () => {
    for (const game of HQ_GAMES) {
      for (const row of game.rows) {
        const helps = row.options.map(([, , help]) => help);
        for (const [value, label, help] of row.options) {
          const at = `${game.id} ${row.key} ${value}`;
          expect(help.length, at).toBeGreaterThan(20);
          expect(help.length, at).toBeLessThanOrEqual(MAX_HELP);
          // A sentence, not the button's word again.
          expect(help, at).toMatch(/^[A-Z].*\.$/);
          expect(help.toLowerCase(), at).not.toBe(label.toLowerCase());
          expect(optionHelp(row, value)).toBe(help);
        }
        // Each choice says something of its own.
        expect(new Set(helps).size, `${game.id} ${row.key}`).toBe(helps.length);
      }
    }
    expect(optionHelp(gameById('ctf')!.rows[0], 'nightmare')).toBe('');
    // The lengths' help comes from their numbers.
    expect(optionHelp(gameById('ctf')!.rows[3], 'long')).toContain(`${CTF.lengths.long.limit / 60} minutes`);
  });

  it('writes only plain ASCII, the only glyphs that draw on HQ', () => {
    const words = [
      ...HQ_GAMES.flatMap((g) => [
        g.title,
        g.line,
        g.foot,
        g.brief,
        ...g.rows.flatMap((r) => [r.label, ...r.options.flatMap(([, l, h]) => [l, h])]),
      ]),
      seatRole('gunner', false, true),
      seatRole('driver', false, false),
      lessonLabel('Gears', true, false),
      trainingLine(3, 14),
      otherSeatWho({ room: 'QRST', mode: 'host', aboard: false, crewmate: '', ai: false }),
      ...LESSONS.map((l) => l.title),
    ];
    expect(words.filter((w) => !/^[\x20-\x7e]*$/.test(w))).toEqual([]);
    // The panel's own words too, after its opening comment.
    // oxlint-disable-next-line no-control-regex -- the whole ASCII range on purpose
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
    expect(hqBack('race', null)).toBeNull();
    expect(hqTitle('race', null, null)).toBe('BIATHLON');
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
    expect(trainingLine(0, 14)).toBe('Driver, gunner and commander courses, and crew drills');
    expect(trainingLine(3, 14)).toContain('3 of 14');
    expect(trainingLine(14, 14)).toBe('All 14 lessons done');
  });

  it('has a row, in plain words, for every setting the Settings page offers', () => {
    const own = ['seated', 'mic', 'crewvoice'];
    for (const tab of SETTINGS_TABS) {
      expect(SETTINGS_ROWS[tab].length, tab).toBeLessThanOrEqual(MAX_SETTINGS_ROWS);
      expect(ids.has(`set-tab-${tab}`), tab).toBe(true);
      for (const key of SETTINGS_ROWS[tab]) {
        if (own.includes(key)) continue;
        const item = LIVE_ITEMS.find((i) => i.key === key);
        expect(item, key).toBeDefined();
        expect(item!.options.length, key).toBeLessThanOrEqual(MAX_SETTINGS_CHOICES);
        expect(
          [item!.label, ...item!.options.map(([, l]) => l)].filter((w) => !/^[\x20-\x7e]*$/.test(w)),
          key,
        ).toEqual([]);
      }
    }
    for (let r = 0; r < MAX_SETTINGS_ROWS; r++) {
      for (let c = 0; c < MAX_SETTINGS_CHOICES; c++) expect(ids.has(`set-row-${r}-${c}`), `set-row-${r}-${c}`).toBe(true);
    }
    for (const item of VOLUME_ITEMS) for (const part of ['down', 'value', 'up']) expect(ids.has(`set-vol-${item.key}-${part}`)).toBe(true);
    for (let i = 0; i < 8; i++) expect(ids.has(`set-coat-${i}`)).toBe(true);
    // John's rule: what only testers need stays in the Dev menu.
    const offered = Object.values(SETTINGS_ROWS).flat();
    for (const devOnly of ['popups', 'cabin', 'lamps', 'hud', 'fog', 'devmenu']) expect(offered).not.toContain(devOnly);
    expect(eyeShown(-0.05)).toBe('-5 cm');
    expect(eyeShown(0.1)).toBe('+10 cm');
  });

  it('has the field menu and calls in the panel', () => {
    for (const id of [
      'field-back',
      'field-again',
      'field-swap',
      'field-reseat',
      'field-calls',
      'field-mic',
      'field-settings',
      'field-hq',
      'field-dev',
      'field-exit',
      'field-crew',
      'calls-status',
      'calls-drive',
      'calls-gun',
    ]) {
      expect(ids.has(id), id).toBe(true);
    }
    for (const call of ['advance', 'halt', 'reverse', 'left', 'right', 'route', 'course', 'fire', 'hold', 'ap', 'he', 'smoke'])
      expect(ids.has(`hq-call-${call}`), call).toBe(true);
  });

  it('goes back from the pages of its own', () => {
    expect(hqBack('settings', null, 'field')).toBe('field');
    expect(hqBack('settings', null, 'brief')).toBe('brief');
    expect(hqBack('calls', null)).toBe('field');
    expect(hqBack('field', null)).toBeNull();
    expect(isShared('brief')).toBe(true);
    expect(isShared('settings')).toBe(false);
    expect(isShared(null)).toBe(false);
  });

  it("reads the host's HQ and a guest's asks, and nothing else", () => {
    expect(parseHqShared({ page: 'brief', group: 'range', game: 'drills', drill: 'mud', map: '' })).toEqual({
      page: 'brief',
      group: 'range',
      game: 'drills',
      drill: 'mud',
      map: '',
    });
    expect(parseHqShared({ page: null })).toEqual({ page: null, group: null, game: '', drill: '', map: '' });
    expect(parseHqShared({ page: 'settings' })).toBeNull();
    expect(parseHqShared({ page: 'brief', game: 'nonsense' })?.game).toBe('');
    expect(parseHqAsk({ go: 'list', group: 'missions' })).toEqual({ go: 'list', group: 'missions', game: '' });
    expect(parseHqAsk({ go: 'field' })).toBeNull();
    expect(parseHqAsk({ pick: 'map', value: 'two-farms' })).toEqual({ pick: 'map', value: 'two-farms' });
    expect(parseHqAsk({ launch: 'ctf' })).toEqual({ launch: 'ctf', pick: '' });
    expect(parseHqAsk({ launch: 'nope' })).toBeNull();
    expect(parseHqAsk({ again: true })).toEqual({ again: true });
    expect(parseHqAsk({ leave: true })).toEqual({ leave: true });
    expect(parseHqAsk({})).toBeNull();
  });
});
