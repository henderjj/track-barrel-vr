import { CTF_STYLES, type CtfStyle } from './ctf.js';
import { OBSTACLES } from './course.js';
import { MAPS } from './maps/map-list.js';
import { SKIRMISH } from './skirmish.js';
import { ALLY_SKILLS } from './units.js';

/**
 * HQ, the game's front menu (docs/game-menu.md): what it offers and how its
 * pages lead from one to the next. Pure TypeScript, so the catalogue and the
 * words are tested; the start screen system (src/systems/start-screen-system.ts)
 * draws it and starts each game through the same calls the dev menu uses.
 *
 * John's picks (2026-12-13): flow B, the game first and the crew on its
 * briefing; the look "orders on the map table". Rows a player doesn't need
 * (capture the flag's base guns, reinforcements and wrecks; the enemy's six
 * tuning dials) stay in the dev menu only.
 */

/** HQ's pages. `crew` and `join` keep the start screen's old names, which the browser tests read. */
export type HqPage = 'home' | 'list' | 'brief' | 'training' | 'crew' | 'join';

/** The groups of games on HQ's front page that open a list. Free drive opens its briefing straight away. */
export type HqGroup = 'missions' | 'battle' | 'range' | 'free';

/** A row of choices on a briefing: up to six, each `[value, label]`. */
export interface HqRow {
  key: string;
  label: string;
  options: readonly (readonly [value: string, label: string])[];
}

/** One game HQ can start. */
export interface HqGame {
  id: string;
  group: HqGroup;
  title: string;
  /** One line on its card. */
  line: string;
  /** Its map and size, under the line. */
  foot: string;
  /** What the briefing says, typed on the orders. */
  brief: string;
  rows: readonly HqRow[];
}

/** Most choices a briefing row shows (hq-row-<r>-0 to -5 in public/ui/start.uikitml). */
export const MAX_HQ_CHOICES = 6;
/** Most rows a briefing shows (hq-row-0 to -2). */
export const MAX_HQ_ROWS = 3;
/** Most games a list shows (hq-item-0 to -3). */
export const MAX_HQ_ITEMS = 4;

const CTF_STYLE_LABELS: Readonly<Record<CtfStyle, string>> = { standard: 'Standard', race: 'Flag race', brawl: 'Brawl', hunt: 'Tank hunt' };
const SKILL_LABELS: Readonly<Record<string, string>> = { green: 'Green', regular: 'Regular', veteran: 'Veteran' };
const OBSTACLE_LABELS: Readonly<Record<string, string>> = { slalom: 'Slalom', hill: 'Hill', bridge: 'Bridge', mud: 'Mud', ford: 'Ford' };

/** Every game, in the order the lists show them. */
export const HQ_GAMES: readonly HqGame[] = [
  {
    id: 'ctf',
    group: 'missions',
    title: 'Capture the flag',
    line: "Take the enemy's flag from their farm and bring it home. AI tanks fight on both sides.",
    foot: 'Two Farms, 3 to 5 a side',
    brief: 'Their flag is at the north farm. Cross by the bridge or the fords, take it and bring it home to ours.',
    rows: [
      { key: 'style', label: 'Style', options: CTF_STYLES.map((s) => [s, CTF_STYLE_LABELS[s]] as const) },
      { key: 'size', label: 'Tanks a side', options: [['3', '3'], ['4', '4'], ['5', '5']] },
      { key: 'length', label: 'Length', options: [['short', 'Short'], ['standard', 'Standard'], ['long', 'Long']] },
    ],
  },
  {
    id: 'escort',
    group: 'missions',
    title: 'Escort a convoy',
    line: 'Lead the trucks down the road. Guns in the woods aim for the trucks first.',
    foot: 'Convoy road',
    brief: 'Lead four trucks down the convoy road. Anti-tank guns wait in the woods, and they fire on the trucks first.',
    rows: [],
  },
  {
    id: 'ambush',
    group: 'missions',
    title: 'Ambush a column',
    line: 'Get to the wall, wait unseen, then knock out the column as it passes.',
    foot: 'Ambush ground',
    brief: 'An enemy column comes along the road. Get behind the wall before it does, and knock it out as it passes.',
    rows: [],
  },
  {
    id: 'hill',
    group: 'missions',
    title: 'Hold the hill',
    line: 'Drive up, find a hull-down spot on the ridge and hold it against tanks.',
    foot: 'Hill ridge',
    brief: 'Drive up to the ridge and find a spot with only the turret over the crest. Hold it against the tanks that come.',
    rows: [],
  },
  {
    id: 'contact',
    group: 'battle',
    title: 'Advance to contact',
    line: 'Drive up the range road past hidden anti-tank guns and tanks.',
    foot: 'Training area',
    brief: 'Advance up the range road. Guns and tanks are hidden ahead: find them before they find you.',
    rows: [],
  },
  {
    id: 'troop',
    group: 'battle',
    title: 'Advance with a troop',
    line: 'The same advance, with two allied tanks beside you.',
    foot: 'Training area, two allies',
    brief: 'Advance up the range road with two more tanks of your troop. They spot and fire as well as their skill allows.',
    rows: [{ key: 'skill', label: "Allies' skill", options: ALLY_SKILLS.map((s) => [s, SKILL_LABELS[s] ?? s] as const) }],
  },
  {
    id: 'skirmish',
    group: 'battle',
    title: 'Skirmish',
    line: 'AI tanks on both sides fight across the farms. Yours is one of them.',
    foot: 'Two Farms, 2 to 5 a side',
    brief: 'Two troops meet across Two Farms. Knock out the enemy tanks before they knock out yours.',
    rows: [{ key: 'size', label: 'Tanks a side', options: SKIRMISH.sizes.map((n) => [String(n), String(n)] as const) }],
  },
  {
    id: 'run',
    group: 'range',
    title: 'Range run',
    line: 'Three targets at 100, 250 and 500 m, against the clock.',
    foot: 'Training area',
    brief: 'Hit the three targets as fast as you can: 100, 250 and 500 m down the range. The clock starts when you move.',
    rows: [],
  },
  {
    id: 'race',
    group: 'range',
    title: 'Biathlon race',
    line: 'Drive the course and shoot at two firing lines. A miss costs a penalty loop.',
    foot: 'Biathlon ground',
    brief: 'Drive the course, stop in a firing box at each line and knock down the boards. Each miss is a lap of the penalty loop.',
    rows: [],
  },
  {
    id: 'course',
    group: 'range',
    title: 'Biathlon course',
    line: 'The biathlon course at your own pace, no clock.',
    foot: 'Biathlon ground',
    brief: 'The tank waits at the start line. Drive the course and stop at the firing lines when you like; nothing is timed.',
    rows: [],
  },
  {
    id: 'drills',
    group: 'range',
    title: 'Driving drills',
    line: 'Slalom, hill, bridge, mud or ford, one at a time.',
    foot: 'Biathlon ground',
    brief: 'The tank waits just short of the drill you pick, engine running.',
    rows: [{ key: 'drill', label: 'Drill', options: OBSTACLES.map((o) => [o, OBSTACLE_LABELS[o] ?? o] as const) }],
  },
  {
    id: 'free',
    group: 'free',
    title: 'Free drive',
    line: 'Any map, no enemies.',
    foot: 'Any map',
    brief: 'No enemies and no clock. Pick a map and take your time.',
    rows: [{ key: 'map', label: 'Map', options: MAPS.map((m) => [m.id, m.name] as const) }],
  },
];

/** The title over each group's list, and over Free drive's briefing. */
export const HQ_GROUP_TITLES: Readonly<Record<HqGroup, string>> = {
  missions: 'MISSIONS',
  battle: 'BATTLE',
  range: 'RANGE & BIATHLON',
  free: 'FREE DRIVE',
};

/** The games in `group`, in list order. */
export function gamesIn(group: HqGroup): HqGame[] {
  return HQ_GAMES.filter((g) => g.group === group);
}

/** The game with id `id`, or null. */
export function gameById(id: string): HqGame | null {
  return HQ_GAMES.find((g) => g.id === id) ?? null;
}

/** Where HQ's header Back goes from `page`: a briefing to its group's list (Free drive's to the front page), the keypad to the crew page, the rest to the front page. */
export function hqBack(page: HqPage, game: HqGame | null): HqPage {
  if (page === 'brief') {
    return game !== null && game.group !== 'free' ? 'list' : 'home';
  }
  return page === 'join' ? 'crew' : 'home';
}

/** The header's title on `page`. */
export function hqTitle(page: HqPage, group: HqGroup | null, game: HqGame | null): string {
  switch (page) {
    case 'home':
      return 'TRACK & BARREL';
    case 'list':
      return group === null ? '' : HQ_GROUP_TITLES[group];
    case 'brief':
      return game === null ? '' : game.title.toUpperCase();
    case 'training':
      return 'TRAINING';
    case 'crew':
      return 'YOUR CREW';
    case 'join':
      return 'JOIN A CREW';
  }
}

/** What HQ knows about the crew, to say who takes the other seat. */
export interface CrewNow {
  /** The crew's code, '' alone. */
  room: string;
  /** How this player made or joined it. */
  mode: 'solo' | 'practice' | 'host' | 'join' | 'link' | null;
  /** The crewmate is aboard. */
  aboard: boolean;
  /** The crewmate's name, '' if not known. */
  crewmate: string;
  /** The AI crewmate (docs/ai-crewmate.md) sits in the other seat. */
  ai: boolean;
}

/** Who sits in the seat that isn't this player's, as the seat cards say it. */
export function otherSeatWho(c: CrewNow): string {
  if (c.room === '') {
    return c.ai ? 'AI crewmate' : 'Nobody';
  }
  if (c.aboard) {
    return c.crewmate || (c.mode === 'practice' ? 'Practice crewmate' : 'Your crewmate');
  }
  if (c.mode === 'practice') {
    return 'Practice crewmate (waiting)';
  }
  return c.mode === 'host' ? `Friend (code ${c.room})` : 'Joining...';
}

/** A seat card's small capitals: the seat, and what pressing it does when the player sits in the other one. (Only plain ASCII draws on HQ: UIKit draws a middle dot, an en dash or even an underscore as a square.) */
export function seatRole(seat: 'driver' | 'gunner', mine: boolean, aboard: boolean): string {
  const name = seat === 'driver' ? 'DRIVER' : 'GUNNER';
  if (mine) {
    return name;
  }
  return `${name} - ${aboard ? 'ASK TO SWAP' : 'SIT HERE'}`;
}

/** A lesson button's words: done lessons say so, the next one is marked. */
export function lessonLabel(title: string, done: boolean, next: boolean): string {
  if (next) {
    return `Next: ${title}`;
  }
  return done ? `${title} (done)` : title;
}

/** The Training card's line on the front page. */
export function trainingLine(done: number, total: number): string {
  if (done === 0) {
    return 'Driver, gunner and commander courses';
  }
  return done >= total ? `All ${total} lessons done` : `${done} of ${total} lessons done`;
}

/** localStorage key for the game started last, for HQ's Last time card. */
export const HQ_LAST_KEY = 'track-barrel.hq-last';
