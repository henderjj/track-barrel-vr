import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  calibrationShown,
  codeShown,
  crewScreen,
  MENU_TABS,
  menuCrewLine,
  menuTab,
  parseMenuTab,
  practiceStatusShown,
  raiseShown,
  seatsLine,
  stepRaise,
  typeCode,
} from '../src/game-flow.js';

describe('start screen', () => {
  it('types a four-letter crew code', () => {
    let typed = '';
    for (const key of ['A', 'B', 'del', 'C', 'D', 'E', 'F']) {
      typed = typeCode(typed, key);
    }
    expect(typed).toBe('ACDE');
    expect(codeShown('AC')).toBe('A C - -');
    expect(typeCode('', 'del')).toBe('');
    expect(typeCode('A', '1')).toBe('A');
  });

  it('says how to bring in the practice crewmate', () => {
    const s = crewScreen('practice', 'waiting', 'QRST', '', '', 'example.com/game');
    expect(s.status).toBe('Waiting for the practice crewmate.');
    expect(s.help).toContain('example.com/game/?room=QRST&bot=1');
    expect(s.ready).toBe(false);
  });

  it('tells a host to share the code, and starts once the crewmate is aboard', () => {
    expect(crewScreen('host', 'waiting', 'QRST', '', '', 'x').help).toContain('QRST');
    const aboard = crewScreen('host', 'connected', 'QRST', '', 'Ann', 'x');
    expect(aboard.status).toBe('Ann is aboard.');
    expect(aboard.ready).toBe(true);
    expect(aboard.help).toContain('pick a game');
    expect(crewScreen('join', 'connected', 'QRST', '', 'Bo', 'x').help).toContain('Your crewmate picks');
  });

  it('explains a full crew or a failed join', () => {
    expect(crewScreen('join', 'full', 'QRST', '', '', 'x').status).toContain('already has two players');
    expect(crewScreen('join', 'error', 'QRST', 'lobby unreachable', '', 'x').status).toContain('lobby unreachable');
  });
});

describe('game menu', () => {
  it('says nothing about a crew when playing solo', () => {
    expect(menuCrewLine('idle', '', '', false)).toBe('');
    expect(menuCrewLine('closed', 'QRST', '', false)).toBe('');
  });

  it('names the crew and the crewmate', () => {
    expect(menuCrewLine('connected', 'QRST', 'Ann', false)).toBe('Crew QRST: playing with Ann.');
    expect(menuCrewLine('waiting', 'QRST', '', true)).toBe('Crew QRST: waiting for the practice crewmate.');
  });
});

describe("the game menu's tabs", () => {
  const menu = readFileSync(new URL('../public/ui/menu.uikitml', import.meta.url), 'utf8');
  const ids = (prefix: string) => [...menu.matchAll(new RegExp(`id="${prefix}-([a-z]+)"`, 'g'))].map((m) => m[1]);

  it('has a tab button and a page for each tab, in order, and no others', () => {
    expect(ids('tab')).toEqual([...MENU_TABS]);
    expect(ids('page')).toEqual([...MENU_TABS]);
  });

  it('closes every div it opens (a stray one stops the whole panel loading)', () => {
    expect((menu.match(/<div\b/g) ?? []).length).toBe((menu.match(/<\/div>/g) ?? []).length);
  });

  it('puts every setting, shortcut and status line on a page', () => {
    const outside = new Set(['menu-root', 'menu-close', 'menu-start', 'menu-exit', 'menu-hint']);
    const firstPage = menu.indexOf('id="page-');
    const lastPageEnd = menu.indexOf('<Divider>', firstPage);
    for (const m of menu.matchAll(/id="((?:menu|row|call|coat|height|vol)-[a-z0-9-]+)"/g)) {
      const inPages = m.index > firstPage && m.index < lastPageEnd;
      expect(inPages, m[1]).toBe(!outside.has(m[1]));
    }
  });

  it('keeps the tab picked last, except Crew out of a crew', () => {
    expect(menuTab('practice', false)).toBe('practice');
    expect(menuTab('crew', true)).toBe('crew');
    expect(menuTab('crew', false)).toBe('you');
  });

  it('reads a tab id, falling back for anything else', () => {
    expect(parseMenuTab('sights', 'you')).toBe('sights');
    expect(parseMenuTab('nope', 'tank')).toBe('tank');
  });
});

describe("the Practice page's status lines", () => {
  const quiet = { switchingMap: false, gunnerTaken: false, run: { mode: 'range', phase: 'idle' }, map: 'training' } as const;

  it('shows none when nothing is going on', () => {
    expect(Object.values(practiceStatusShown(quiet)).some(Boolean)).toBe(false);
  });

  it('shows the loading line while someone is in the gunner seat', () => {
    const s = practiceStatusShown({ ...quiet, gunnerTaken: true });
    expect(s.loading).toBe(true);
    expect(s.run || s.race || s.course || s.map).toBe(false);
  });

  it("shows a run's line while it is on and once it is over, and the race's likewise", () => {
    expect(practiceStatusShown({ ...quiet, run: { mode: 'range', phase: 'running' } }).run).toBe(true);
    expect(practiceStatusShown({ ...quiet, run: { mode: 'range', phase: 'done' } }).run).toBe(true);
    const race = practiceStatusShown({ ...quiet, run: { mode: 'biathlon', phase: 'running' } });
    expect(race.race && !race.run).toBe(true);
    expect(practiceStatusShown({ ...quiet, run: { mode: 'line', phase: 'running' } }).race).toBe(false);
  });

  it("shows the course's line on the biathlon ground and the map's while switching", () => {
    expect(practiceStatusShown({ ...quiet, map: 'biathlon' }).course).toBe(true);
    expect(practiceStatusShown({ ...quiet, switchingMap: true }).map).toBe(true);
  });

  it('keeps every status line at the foot of the page, after its last button', () => {
    const menu = readFileSync(new URL('../public/ui/menu.uikitml', import.meta.url), 'utf8');
    const page = menu.slice(menu.indexOf('id="page-practice"'), menu.indexOf('id="page-combat"'));
    const lastButton = page.lastIndexOf('<Button');
    for (const name of ['map', 'loading', 'run', 'course', 'race']) {
      expect(page.indexOf(`id="menu-${name}-status"`), name).toBeGreaterThan(lastButton);
    }
  });
});

describe('eye height in the game menu', () => {
  const step = (raise: number, direction: 1 | -1) => stepRaise(raise, direction, 0.05, 0.15);

  it('steps 5 cm at a time either side of the eye point and stays in range', () => {
    expect(step(0, 1)).toBe(0.05);
    expect(step(0.05, -1)).toBe(0);
    expect(step(0, -1)).toBe(-0.05);
    expect(step(0.15, 1)).toBe(0.15);
    expect(step(-0.15, -1)).toBe(-0.15);
    expect(step(0.1, 1)).toBe(0.15);
  });

  it('can stop higher steps sooner than lower ones', () => {
    expect(stepRaise(0.05, 1, 0.05, 0.05, 0.15)).toBe(0.05);
    expect(stepRaise(-0.1, -1, 0.05, 0.05, 0.15)).toBe(-0.15);
    expect(stepRaise(-0.15, -1, 0.05, 0.05, 0.15)).toBe(-0.15);
  });

  it('shows how far above or below the eye point', () => {
    expect(raiseShown(0)).toBe('0 cm');
    expect(raiseShown(0.05)).toBe('+5 cm');
    expect(raiseShown(-0.1)).toBe('−10 cm');
  });

  it('says what the last calibration found', () => {
    expect(calibrationShown(Number.NaN)).toBe('Not calibrated yet: eyes measured as you play.');
    expect(calibrationShown(1.183)).toBe('Calibrated: eyes 1.18 m above your floor.');
  });
});

describe('seats on the crew page', () => {
  it('says where this player sits, and who keeps a seat both pick', () => {
    expect(seatsLine('driver', 'gunner', false, 'none')).toBe(
      'You drive. If your crewmate picks the same seat, whoever started the crew keeps it.',
    );
    expect(seatsLine('gunner', 'driver', true, 'none')).toBe('You lay and fire the gun; your crewmate is the driver.');
  });

  it('says when a swap waits for a word', () => {
    expect(seatsLine('driver', 'gunner', true, 'asked')).toBe('Asked your crewmate to swap seats.');
    expect(seatsLine('driver', 'gunner', true, 'offered')).toBe('Your crewmate asks to swap seats: pick their seat to agree.');
  });
});
