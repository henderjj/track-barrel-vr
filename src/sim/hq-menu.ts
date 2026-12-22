import { CTF, CTF_DIFFICULTIES, CTF_STYLES, type CtfDifficulty, type CtfLength, type CtfStyle } from './ctf.js';
import { type ObstacleName, OBSTACLES } from './course.js';
import { MAPS } from './maps/map-list.js';
import { SKIRMISH } from './skirmish.js';
import { ALLY_SKILLS, type AllySkill } from './units.js';
import { WEATHER, WEATHER_PICKS, type WeatherPick } from './weather.js';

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

/**
 * HQ's pages. `crew` and `join` keep the start screen's old names, which the
 * browser tests read. `settings` opens from HQ or from the field menu;
 * `field` (Y in the tank) and `calls` are the field menu's; `lesson` opens
 * in the tank as a training lesson ends (its time, its choice, what next);
 * `race` in the tank as a biathlon race ends (its score board, race again
 * or leave, docs/biathlon-results.md).
 */
export type HqPage = 'home' | 'list' | 'brief' | 'training' | 'crew' | 'join' | 'settings' | 'field' | 'calls' | 'lesson' | 'race';

/** The pages a crew shares: the host's choice shows on both, and either player's press on them goes through the host. */
export type SharedPage = 'home' | 'list' | 'brief' | 'training';
const SHARED_PAGES: readonly HqPage[] = ['home', 'list', 'brief', 'training'];

/** Whether `page` is one the crew shares (the rest are each player's own). */
export function isShared(page: HqPage | null): page is SharedPage {
  return page !== null && SHARED_PAGES.includes(page);
}

/** The groups of games on HQ's front page that open a list. Free drive opens its briefing straight away. */
export type HqGroup = 'missions' | 'battle' | 'range' | 'free';

/**
 * A row of choices on a briefing: up to six, each `[value, label, help]`.
 * The help is a line or two in plain words that the briefing shows under
 * the row for the choice in effect (John, 21 December 2026: every option
 * explained in a player-friendly way).
 */
export interface HqRow {
  key: string;
  label: string;
  options: readonly HqOption[];
}

/** One choice on a briefing row: its value, its button's word, and its help line. */
export type HqOption = readonly [value: string, label: string, help: string];

/** Longest help line, in characters: two lines under a row at the briefing's width. */
export const MAX_HELP = 110;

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
/** Most rows a briefing shows (hq-row-0 to -4). */
export const MAX_HQ_ROWS = 5;
/** Most games a list shows (hq-item-0 to -3). */
export const MAX_HQ_ITEMS = 4;

const CTF_STYLE_OPTIONS: Readonly<Record<CtfStyle, readonly [label: string, help: string]>> = {
  standard: ['Standard', 'Every AI tank plays a steady game: most go for the flag, one or two stay back to guard home.'],
  race: ['Flag race', 'Half the AI tanks race for the flag and will not stop to fight. The quickest matches.'],
  brawl: ['Brawl', 'Some AI tanks hunt enemy tanks, the rest race for the flag. Most of the fighting is in the middle.'],
  hunt: ['Tank hunt', 'Most AI tanks hunt enemy tanks instead of the flag. A slow, hard fight that often ends in a draw.'],
};

const CTF_DIFFICULTY_OPTIONS: Readonly<Record<CtfDifficulty, readonly [label: string, help: string]>> = {
  easy: ['Easy', 'Green enemy crews: slow to spot you, wide with their shots, slow to reload. Your armour stops more shells.'],
  normal: ['Normal', 'Trained crews on both sides, evenly matched. The game as it was tuned.'],
  hard: ['Hard', 'Veteran enemy crews: they spot you sooner, shoot straighter and reload faster than your side.'],
  veryhard: ['Very hard', 'Veteran enemy crews against green crews on your side. Your tank has to carry the team.'],
};

const NUMBER_WORDS: readonly string[] = ['None', 'One', 'Two', 'Three', 'Four', 'Five', 'Six'];

/** A "Tanks a side" choice's help: `n` tanks on each side, the players' own among its side's. */
function sideHelp(n: number): string {
  const extra = n <= 3 ? ' A small fight: you are a big part of your side.' : n >= 5 ? ' The biggest battle, with more to watch for.' : '';
  return `${NUMBER_WORDS[n] ?? String(n)} tanks on each side, yours included.${extra}`;
}

/** A capture the flag length's help: its captures to win and its time limit. */
function lengthHelp(length: CtfLength): string {
  const { captures, limit } = CTF.lengths[length];
  const first = captures === 1 ? 'The first flag brought home wins' : `First side to bring home ${captures} flags wins`;
  return `${first}. After ${Math.round(limit / 60)} minutes the side with more flags wins; level is a draw.`;
}

const SKILL_OPTIONS: Readonly<Record<AllySkill, readonly [label: string, help: string]>> = {
  green: ['Green', 'New crews: slow to spot the enemy, wide with their shots and slow to reload.'],
  regular: ['Regular', 'Trained crews: they spot, aim and reload as well as the enemy does.'],
  veteran: ['Veteran', 'Old hands: they spot the enemy sooner, shoot straighter and reload faster.'],
};

const OBSTACLE_OPTIONS: Readonly<Record<ObstacleName, readonly [label: string, help: string]>> = {
  slalom: ['Slalom', 'Weave through four gates of posts. A post knocked down or a gate missed is a fault.'],
  hill: ['Hill', 'Climb a steep ridge and come down the far side. Pick a low gear before the climb.'],
  bridge: ['Bridge', 'Cross a ditch on two narrow steel treads. A track off the edge drops the tank in.'],
  mud: ['Mud', 'Get through deep mud. Too much throttle spins the tracks and bogs the tank.'],
  ford: ['Ford', 'Drive through a stream. Faster than a walk and the water drowns the engine.'],
};

/** Random's button and help on the Weather row (F5.7). */
const RANDOM_WEATHER = ['Random', 'Drawn as you mount up: mostly clear or grey days, now and then fog, dusk or night.'] as const;

/**
 * The Weather row (F5.7, F5.11; docs/weather.md), last on every game's
 * briefing: the conditions the game is played in, or Random. One pick for
 * every game, kept between visits.
 */
export const WEATHER_ROW: HqRow = {
  key: 'weather',
  label: 'Weather',
  options: WEATHER_PICKS.map((p: WeatherPick) =>
    p === 'random' ? ([p, ...RANDOM_WEATHER] as const) : ([p, WEATHER[p].label, WEATHER[p].help] as const),
  ),
};

/** Free drive's help for each map, by its id. */
export const MAP_HELP: Readonly<Record<string, string>> = {
  training: 'Open fields round the gunnery range, with a long road north. The ground goes on for ever.',
  biathlon: 'The biathlon loop: slalom, hill, bridge, mud and ford, with the firing lines beside it.',
  hill: 'A long ridge over a wide valley, with dead ground and a far ridge across it.',
  escort: 'A winding road through woods, over a river and past farms.',
  ambush: 'A road through woods, with a long stone wall beside it and a way out to the south.',
  'two-farms': 'Two farms across a river, joined by a bridge and two fords. The capture the flag ground.',
};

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
      { key: 'difficulty', label: 'Difficulty', options: CTF_DIFFICULTIES.map((d) => [d, ...CTF_DIFFICULTY_OPTIONS[d]] as const) },
      { key: 'style', label: 'Style', options: CTF_STYLES.map((s) => [s, ...CTF_STYLE_OPTIONS[s]] as const) },
      { key: 'size', label: 'Tanks a side', options: CTF.sizes.map((n) => [String(n), String(n), sideHelp(n)] as const) },
      {
        key: 'length',
        label: 'Length',
        options: [
          ['short', 'Short', lengthHelp('short')],
          ['standard', 'Standard', lengthHelp('standard')],
          ['long', 'Long', lengthHelp('long')],
        ],
      },
      WEATHER_ROW,
    ],
  },
  {
    id: 'escort',
    group: 'missions',
    title: 'Escort a convoy',
    line: 'Lead the trucks down the road. Guns in the woods aim for the trucks first.',
    foot: 'Convoy road',
    brief: 'Lead four trucks down the convoy road. Anti-tank guns wait in the woods, and they fire on the trucks first.',
    rows: [WEATHER_ROW],
  },
  {
    id: 'ambush',
    group: 'missions',
    title: 'Ambush a column',
    line: 'Get to the wall, wait unseen, then knock out the column as it passes.',
    foot: 'Ambush ground',
    brief: 'An enemy column comes along the road. Get behind the wall before it does, and knock it out as it passes.',
    rows: [WEATHER_ROW],
  },
  {
    id: 'hill',
    group: 'missions',
    title: 'Hold the hill',
    line: 'Drive up, find a hull-down spot on the ridge and hold it against tanks.',
    foot: 'Hill ridge',
    brief: 'Drive up to the ridge and find a spot with only the turret over the crest. Hold it against the tanks that come.',
    rows: [WEATHER_ROW],
  },
  {
    id: 'contact',
    group: 'battle',
    title: 'Advance to contact',
    line: 'Drive up the range road past hidden anti-tank guns and tanks.',
    foot: 'Training area',
    brief: 'Advance up the range road. Guns and tanks are hidden ahead: find them before they find you.',
    rows: [WEATHER_ROW],
  },
  {
    id: 'troop',
    group: 'battle',
    title: 'Advance with a troop',
    line: 'The same advance, with two allied tanks beside you.',
    foot: 'Training area, two allies',
    brief: 'Advance up the range road with two more tanks of your troop. They spot and fire as well as their skill allows.',
    rows: [{ key: 'skill', label: "Allies' skill", options: ALLY_SKILLS.map((s) => [s, ...SKILL_OPTIONS[s]] as const) }, WEATHER_ROW],
  },
  {
    id: 'skirmish',
    group: 'battle',
    title: 'Skirmish',
    line: 'AI tanks on both sides fight across the farms. Yours is one of them.',
    foot: 'Two Farms, 2 to 5 a side',
    brief: 'Two troops meet across Two Farms. Knock out the enemy tanks before they knock out yours.',
    rows: [
      { key: 'size', label: 'Tanks a side', options: SKIRMISH.sizes.map((n) => [String(n), String(n), sideHelp(n)] as const) },
      WEATHER_ROW,
    ],
  },
  {
    id: 'run',
    group: 'range',
    title: 'Range run',
    line: 'Three targets at 100, 250 and 500 m, against the clock.',
    foot: 'Training area',
    brief: 'Hit the three targets as fast as you can: 100, 250 and 500 m down the range. The clock starts when you move.',
    rows: [WEATHER_ROW],
  },
  {
    id: 'race',
    group: 'range',
    title: 'Biathlon race',
    line: 'Drive the course and shoot at two firing lines. A miss costs a penalty loop.',
    foot: 'Biathlon ground',
    brief: 'Drive the course, stop in a firing box at each line and knock down the boards. Each miss is a lap of the penalty loop.',
    rows: [WEATHER_ROW],
  },
  {
    id: 'course',
    group: 'range',
    title: 'Biathlon course',
    line: 'The biathlon course at your own pace, no clock.',
    foot: 'Biathlon ground',
    brief: 'The tank waits at the start line. Drive the course and stop at the firing lines when you like; nothing is timed.',
    rows: [WEATHER_ROW],
  },
  {
    id: 'drills',
    group: 'range',
    title: 'Driving drills',
    line: 'Slalom, hill, bridge, mud or ford, one at a time.',
    foot: 'Biathlon ground',
    brief: 'The tank waits just short of the drill you pick, engine running.',
    rows: [{ key: 'drill', label: 'Drill', options: OBSTACLES.map((o) => [o, ...OBSTACLE_OPTIONS[o]] as const) }, WEATHER_ROW],
  },
  {
    id: 'free',
    group: 'free',
    title: 'Free drive',
    line: 'Any map, no enemies.',
    foot: 'Any map',
    brief: 'No enemies and no clock. Pick a map and take your time.',
    rows: [{ key: 'map', label: 'Map', options: MAPS.map((m) => [m.id, m.name, MAP_HELP[m.id] ?? ''] as const) }, WEATHER_ROW],
  },
];

/** The help line for `value` in `row`, or '' if it has none. */
export function optionHelp(row: Readonly<HqRow>, value: string): string {
  return row.options.find(([v]) => v === value)?.[2] ?? '';
}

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

/**
 * Where HQ's header Back (or B) goes from `page`: a briefing to its group's
 * list (Free drive's to the front page), the keypad to the crew page, the
 * calls to the field menu, Settings to where it was opened from, the rest
 * to the front page. Null closes the panel (the field menu's Back to the tank).
 */
export function hqBack(page: HqPage, game: HqGame | null, settingsFrom: HqPage = 'home'): HqPage | null {
  switch (page) {
    case 'brief':
      return game !== null && game.group !== 'free' ? 'list' : 'home';
    case 'join':
      return 'crew';
    case 'calls':
      return 'field';
    case 'settings':
      return settingsFrom;
    case 'field':
    case 'lesson':
    case 'race':
      return null;
    default:
      return 'home';
  }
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
    case 'settings':
      return 'SETTINGS';
    case 'field':
      return 'FIELD MENU';
    case 'calls':
      return 'CALLS';
    case 'lesson':
      return 'TRAINING';
    case 'race':
      return 'BIATHLON';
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
    return 'Driver, gunner and commander courses, and crew drills';
  }
  return done >= total ? `All ${total} lessons done` : `${done} of ${total} lessons done`;
}

/** localStorage key for the game started last, for HQ's Last time card. */
export const HQ_LAST_KEY = 'track-barrel.hq-last';

/** The Settings page's tabs, in order. */
export const SETTINGS_TABS = ['comfort', 'sound', 'you', 'tank', 'picture', 'crew'] as const;
export type SettingsTab = (typeof SETTINGS_TABS)[number];
export const SETTINGS_TAB_TITLES: Readonly<Record<SettingsTab, string>> = {
  comfort: 'Comfort',
  sound: 'Sound',
  you: 'You',
  tank: 'Tank',
  picture: 'Picture',
  crew: 'Crew',
};

/**
 * Each tab's rows of choices, by the live setting's key (LIVE_ITEMS in
 * src/live-settings.ts), or `seated`, `mic` and `crewvoice`, which the
 * system makes itself. Sound's sliders, You's coat, eye height and
 * Calibrate are drawn apart. John's rule (2026-12-12): only what a player
 * needs; Pop-ups, the cabin's lights, the perf HUD, fog and the rest stay
 * in the Dev menu.
 */
export const SETTINGS_ROWS: Readonly<Record<SettingsTab, readonly string[]>> = {
  comfort: ['vignette', 'bumps'],
  sound: [],
  you: ['seated'],
  tank: ['gearbox', 'engine', 'mapnav', 'card', 'hullmark'],
  picture: ['hz', 'foveation'],
  crew: ['mic', 'crewvoice'],
};

/** Most rows a Settings tab shows (set-row-0 to -4), and choices in a row (set-row-<r>-0 to -3). */
export const MAX_SETTINGS_ROWS = 5;
export const MAX_SETTINGS_CHOICES = 4;

/** The eye height as the Settings page shows it, in plain ASCII (UIKit draws a minus sign as a square). */
export function eyeShown(raise: number): string {
  const cm = Math.round(raise * 100);
  return cm === 0 ? '0 cm' : `${cm > 0 ? '+' : '-'}${Math.abs(cm)} cm`;
}

/**
 * What the host's HQ shows, sent to the guest as the `hq` event whenever it
 * changes: the shared page (null when the host is in the tank), the list's
 * group, the briefing's game, and the picks HQ keeps itself.
 */
export interface HqShared {
  page: SharedPage | null;
  group: HqGroup | null;
  game: string;
  drill: string;
  map: string;
}

const GROUPS: readonly HqGroup[] = ['missions', 'battle', 'range', 'free'];

/** `raw` (an `hq` event) as HqShared, or null if it isn't one. */
export function parseHqShared(raw: Record<string, unknown>): HqShared | null {
  const page =
    raw.page === null
      ? null
      : typeof raw.page === 'string' && SHARED_PAGES.includes(raw.page as HqPage)
        ? (raw.page as SharedPage)
        : undefined;
  if (page === undefined) return null;
  const group = typeof raw.group === 'string' && GROUPS.includes(raw.group as HqGroup) ? (raw.group as HqGroup) : null;
  const game = typeof raw.game === 'string' && gameById(raw.game) !== null ? raw.game : '';
  const drill = typeof raw.drill === 'string' ? raw.drill : '';
  const map = typeof raw.map === 'string' ? raw.map : '';
  return { page, group, game, drill, map };
}

/** What a guest's press on a shared page asks the host to do (the `hq-ask` event). */
export type HqAsk =
  | { go: SharedPage; group: HqGroup | null; game: string }
  | { pick: 'drill' | 'map'; value: string }
  | { launch: string; pick: string }
  | { again: true }
  | { leave: true };

/** `raw` (an `hq-ask` event) as HqAsk, or null if it isn't one. */
export function parseHqAsk(raw: Record<string, unknown>): HqAsk | null {
  if (typeof raw.go === 'string' && SHARED_PAGES.includes(raw.go as HqPage)) {
    const group = typeof raw.group === 'string' && GROUPS.includes(raw.group as HqGroup) ? (raw.group as HqGroup) : null;
    const game = typeof raw.game === 'string' && gameById(raw.game) !== null ? raw.game : '';
    return { go: raw.go as SharedPage, group, game };
  }
  if ((raw.pick === 'drill' || raw.pick === 'map') && typeof raw.value === 'string') {
    return { pick: raw.pick, value: raw.value };
  }
  if (typeof raw.launch === 'string' && gameById(raw.launch) !== null) {
    return { launch: raw.launch, pick: typeof raw.pick === 'string' ? raw.pick : '' };
  }
  if (raw.again === true) return { again: true };
  if (raw.leave === true) return { leave: true };
  return null;
}
