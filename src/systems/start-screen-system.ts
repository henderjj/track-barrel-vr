import { createSystem, type UIKitMLAsset, VisibilityState } from '@iwsdk/core';
import { codeShown, crewScreen, menuCrewLine, type MenuTab, type PlayMode, seatsLine, stepRaise, typeCode } from '../game-flow.js';
import { changeSetting, LIVE_ITEMS, onSettingChange, VOLUME_ITEMS } from '../live-settings.js';
import { crewControls, onCrewChange } from '../net/crew-controls.js';
import { makeRoomCode, normaliseRoomCode } from '../net/lobby-protocol.js';
import { CREW_COLORS } from '../scene-assets/avatar.scene-asset.js';
import { settings } from '../settings.js';
import { EYE_RAISE_STEP, MAX_EYE_DROP, MAX_EYE_RAISE } from '../sim/body-height.js';
import { otherSeat, SEAT_IDS, type SeatId } from '../sim/cabin.js';
import type { CtfDifficulty, CtfLength, CtfStyle } from '../sim/ctf.js';
import type { ObstacleName } from '../sim/course.js';
import type { CrewCall } from '../sim/crew-bot.js';
import {
  eyeShown,
  gameById,
  gamesIn,
  HQ_LAST_KEY,
  type HqAsk,
  type HqGame,
  type HqGroup,
  type HqPage,
  hqBack,
  hqTitle,
  isShared,
  lessonLabel,
  MAX_HQ_CHOICES,
  MAX_HQ_ITEMS,
  MAX_HQ_ROWS,
  MAX_SETTINGS_CHOICES,
  MAX_SETTINGS_ROWS,
  optionHelp,
  otherSeatWho,
  parseHqAsk,
  parseHqShared,
  seatRole,
  SETTINGS_ROWS,
  SETTINGS_TABS,
  type SettingsTab,
  type SharedPage,
  trainingLine,
} from '../sim/hq-menu.js';
import { LESSONS, nextLesson } from '../sim/training.js';
import type { AllySkill } from '../sim/units.js';
import { stepVolume, volumeText } from '../sim/volume.js';
import { body, chooseBody } from './body-height-system.js';
import { setAllySkill, startScenario, TROOP_SIZE } from './combat-system.js';
import { goToCourse, goToObstacle } from './course-system.js';
import { crewCallStatus, sendCrewCall } from './crew-bot-system.js';
import { startEscort } from './escort-system.js';
import { startHill } from './hill-system.js';
import { goToMap, mapShown, stopModesNow } from './map-system.js';
import { listenForTankPark, parkTank, tankParks } from './tank-park.js';
import { engineAsSetUp, tankState } from './drive-system.js';
import { startMissionRun } from './missions-system.js';
import { netLink } from './net-system.js';
import { PanelUi } from './panel-ui.js';
import { closeReplay, hasRaceReplay, openReplay, replayOpen } from './replay-system.js';
import { crewRaces, lastRacePlace, shownRun, startRace, startRun } from './range-run-system.js';
import { formatRunTime } from '../sim/range-run.js';
import { BEST_RACES, boardLine, crewBest, crewStandings, placeNote, raceCard, rankNote, standingLine } from '../sim/race-results.js';
import { currentCrew } from './crew-identity.js';
import { stopRide } from './ride-system.js';
import { seating } from './seating.js';
import {
  chooseTrainingSetting,
  lessonAfter,
  lessonEnd,
  lessonEnds,
  lessonsDone,
  restartLesson,
  shownLesson,
  skipStep,
  startLesson,
  startNextLesson,
  stopLesson,
  trainingChoice,
  trainingWantsCalls,
} from './training-system.js';
import {
  ctfSettings,
  ctfShown,
  setCtfSetting,
  setSkirmishSize,
  skirmishShown,
  startCtf,
  startSkirmish,
  stopCtf,
  stopSkirmish,
  troopShown,
  unitsSkirmishSize,
} from './units-system.js';
import { chooseWeather, weatherForGame, weatherPick } from './weather-system.js';
import type { WeatherPick } from '../sim/weather.js';

/** Where HQ stands in VR: ahead of the head and a little below the eyes, m. It is 720 px (about 1.37 m) wide, so further than the old start screen's 1.0 m. */
const DISTANCE = 1.4;
const DROP = 0.2;
/** Turned further than this from the screen, the player gets it put back in front of them, rad. */
const REPLACE_ANGLE = 1.2;
/** How long "your crewmate is aboard" shows before the crew page moves on, ms. */
const READY_MS = 1500;
/** How often the briefing's choices, the calls' line and the field menu's crew line are read again, s. */
const REFRESH_S = 0.25;
const KEYS = 'ABCDEFGHJKMNPQRSTUVWXYZ';
const PAGE_IDS: Record<HqPage, string> = {
  home: 'start-home',
  list: 'hq-list',
  brief: 'hq-brief',
  training: 'hq-training-page',
  crew: 'start-crew-page',
  join: 'start-join-page',
  settings: 'hq-settings-page',
  field: 'hq-field-page',
  calls: 'hq-calls-page',
  lesson: 'hq-lesson-page',
  race: 'hq-race-page',
};
/**
 * A race over: its score board opens once the tank has stopped and the
 * finish has had RACE_PAGE_AFTER s on the sign, or RACE_PAGE_LATEST s after
 * the finish whatever (docs/biathlon-results.md), s; the tank counts as
 * stopped below RACE_PAGE_STILL m/s.
 */
const RACE_PAGE_AFTER = 3;
const RACE_PAGE_LATEST = 12;
const RACE_PAGE_STILL = 0.3;
/** A lesson ended: its page opens this long after, once its last step's chime and the board's "done" have had a moment, s. */
const LESSON_PAGE_AFTER = 3.5;
/** The lesson page's choice buttons. */
const LESSON_CHOICES = 4;
const GROUP_BUTTONS: readonly (readonly [id: string, group: HqGroup])[] = [
  ['hq-missions', 'missions'],
  ['hq-battle', 'battle'],
  ['hq-range', 'range'],
];
/** The calls page's buttons (`hq-call-<call>`), as the Dev menu's Crew tab has them. */
export const HQ_CALLS: readonly CrewCall[] = [
  'advance',
  'halt',
  'reverse',
  'as-you-were',
  'left',
  'right',
  'route',
  'course',
  'fire',
  'hold',
  'ap',
  'he',
  'smoke',
];
const NO_CALL_YET = "Calls show on your crewmate's sign.";

/** A picked choice: dark olive with buff words; the rest buff paper. */
const PICKED = { backgroundColor: '#3f4a26', borderColor: '#3f4a26', color: '#f3ead2' };
const UNPICKED = { backgroundColor: '#f3ead2', borderColor: '#8c7a52', color: '#2b2618' };
/** The ring round the coat colour worn, and round the rest. */
const RING_ON = { borderColor: '#2b2618' };
const RING_OFF = { borderColor: '#e8dcbc' };

interface StartScreenDebug {
  readonly page: HqPage | null;
  readonly mode: PlayMode | null;
  readonly visible: boolean;
  readonly typed: string;
  /** The game whose briefing or list item was opened last. */
  readonly game: string;
  /** The page the crew shares (the host's), null in the tank. */
  readonly shared: SharedPage | null;
  /** The Settings page's tab. */
  readonly tab: SettingsTab;
  /** How many times this page has parked its share of the tank on leaving a game for HQ (docs/tank-park.md). */
  readonly parks: number;
  click(id: string): boolean;
  text(id: string): string | undefined;
  shown(id: string): boolean;
  /** Whether button `id` shows as the one in effect (the seat cards, the briefing's and Settings' choices, the coat). */
  selected(id: string): boolean;
  /** Where the screen stands in VR, hull space. */
  position(): number[];
  /** Y and B on the controllers, as the game menu passes them on. */
  y(): void;
  b(): void;
}

/** Lets the game menu bring HQ back and pass on Y and B, and other systems wait while it shows. */
export const startScreen = {
  /** HQ's page the crew is on (the Dev menu's Back to HQ). The crew stays. */
  show: (): void => undefined,
  /** The start screen is showing. */
  open: true,
  /** Set by the game menu: open it, on tab `tab` if given (the Dev menu buttons). */
  openMenu: (_tab?: MenuTab): void => undefined,
  /** Y on the left controller with the Dev menu shut: the field menu in the tank, or shut it. */
  onY: (): void => undefined,
  /** B on the right controller with the Dev menu shut: back a page. */
  onB: (): void => undefined,
  /** The Dev menu is open (the game menu sets it): the lesson page waits rather than open over it. */
  devMenuOpen: false,
};

/** What `Last time` remembers: the game and, for those HQ keeps itself, the pick. */
interface LastGame {
  id: string;
  pick?: string;
}

/** A row of choices on the Settings page. */
interface SettingsRow {
  label: string;
  options: readonly (readonly [value: string, label: string])[];
  current: () => string;
  choose: (value: string) => void;
}

const yesNo = (b: boolean) => (b ? '1' : '0');

/**
 * HQ, the game's front menu, its Settings and the field menu (docs/game-menu.md),
 * chosen in VR with a controller ray or on the flat page with the mouse.
 * John's flow B: pick the game first (Missions, Battle, Range and biathlon,
 * Training, Free drive), read its briefing and set its few choices, then
 * MOUNT UP; the crew (who takes the other seat: the AI crewmate, nobody, a
 * friend or the practice crewmate on a PC) is a strip on the front page and
 * on each briefing, its own page one press away.
 *
 * A crew shares HQ: the host's front page, list, briefing or Training page
 * shows on both, and a guest's press there asks the host (the `hq` and
 * `hq-ask` events), so either player can pick and MOUNT UP for both. Crew,
 * the keypad, Settings and the field menu are each player's own.
 *
 * In the tank, Y opens the field menu: back to the tank, start again, swap
 * seats, back in my seat, calls to the crewmate, the microphone, Settings,
 * Leave to HQ (for both), the Dev menu and Exit VR. With the `devmenu`
 * setting (the Dev menu's Test rigs tab, and the tests) Y opens the Dev
 * menu straight away, as before.
 *
 * Every game starts through the same calls as the Dev menu's buttons, so a
 * guest's start asks the host and each game switches to its map. The old
 * tabbed menu lives on as the Dev menu. The practice crewmate's own page
 * never shows HQ.
 */
export class StartScreenSystem extends createSystem({}) {
  private ui: PanelUi | null = null;
  private page: HqPage | null = 'home';
  /** The page the crew shares (the host decides it); null in the tank. */
  private sharedPage: SharedPage | null = 'home';
  private mode: PlayMode | null = null;
  private typed = '';
  private needsPlace = true;
  private readySince = 0;
  private group: HqGroup | null = null;
  private game: HqGame | null = null;
  /** Free drive's map and the drill picked, which HQ keeps itself (the host's, in a crew). */
  private freeMap = '';
  private drill: ObstacleName = 'slalom';
  private settingsFrom: HqPage = 'home';
  private tab: SettingsTab = 'comfort';
  private refreshAt = 0;
  /** Lessons ended as last seen, and when the lesson page is due to open (-1 not). */
  private lessonEndsSeen = 0;
  private lessonPageAt = -1;
  private lessonSeen = '';
  /** The race whose finish this page saw (and when, s), and the last whose score board it opened. */
  private raceDoneId = -1;
  private raceDoneAt = 0;
  private raceShownId = -1;
  /** The replay was opened from the race's score board, which comes back when it shuts. */
  private backToRace = false;
  private wasConnected = false;
  /** What the seat cards last showed, so they redraw when the host moves this player, a swap is asked or the crew changes. */
  private shownSeats = '';
  /** The seat system's placements the panel last stood in front of. */
  private shownPlacements = seating.placements;
  private selected = new Map<string, boolean>();
  private rows = new Map<string, SettingsRow>();

  init(): void {
    const asset = this.world.getSceneObject<UIKitMLAsset>('start-panel');
    const entity = this.world.getSceneEntity('start-panel');
    if (asset == null || entity == null) {
      console.warn('[Start] no start screen in the scene');
      return;
    }
    const ui = new PanelUi(asset, entity, 'start-root', this.cleanupFuncs);
    this.ui = ui;

    ui.on('hq-back', () => this.back());
    for (const [id, group] of GROUP_BUTTONS) {
      ui.on(id, () => this.navTo('list', group, ''));
    }
    ui.on('hq-free', () => this.navTo('brief', 'free', 'free'));
    ui.on('hq-training', () => this.navTo('training', null, ''));
    ui.on('hq-last', () => {
      const last = this.readLast();
      if (last !== null) this.launchIntent(last.game, last.pick);
    });
    ui.on('hq-settings', () => this.openSettings());
    ui.on('hq-dev', () => this.toMenu());
    ui.on('hq-exit', () => this.world.exitXR());
    ui.on('hq-crew', () => this.go('crew'));
    for (let i = 0; i < MAX_HQ_ITEMS; i++) {
      ui.on(`hq-item-${i}`, () => {
        const game = this.group === null ? undefined : gamesIn(this.group)[i];
        if (game !== undefined) this.navTo('brief', game.group, game.id);
      });
    }
    for (let r = 0; r < MAX_HQ_ROWS; r++) {
      for (let c = 0; c < MAX_HQ_CHOICES; c++) {
        ui.on(`hq-row-${r}-${c}`, () => this.choose(r, c));
      }
    }
    ui.on('hq-go', () => {
      if (this.game !== null) this.launchIntent(this.game, this.pickOf(this.game));
    });
    for (const lesson of LESSONS) {
      ui.on(`hq-lesson-${lesson.id}`, () => {
        this.close();
        stopRide();
        // Lessons are taught on a clear day.
        weatherForGame('clear');
        startLesson(lesson.id);
      });
    }
    ui.on('hq-lesson-next', () => {
      this.close();
      stopRide();
      weatherForGame('clear');
      startNextLesson();
    });

    // The crew page: who takes the other seat.
    ui.on('hq-nobody', () => this.alone(false));
    // The AI crewmate (F4.8, docs/ai-crewmate.md) is a live setting; a crewmate who joins takes its place.
    ui.on('hq-ai', () => this.alone(true));
    ui.on('start-practice', () => this.startCrew('practice'));
    ui.on('start-host', () => this.startCrew('host'));
    ui.on('start-join', () => {
      this.typed = '';
      this.showJoinError(false);
      this.go('join');
    });
    for (const key of KEYS) {
      ui.on(`key-${key}`, () => this.type(key));
    }
    ui.on('key-del', () => this.type('del'));
    ui.on('start-join-back', () => this.go('crew'));
    ui.on('start-join-go', () => this.joinTyped(false));
    ui.on('start-join-bot', () => this.joinTyped(true));
    ui.on('start-crew-back', () => {
      crewControls.leave();
      this.mode = null;
      this.go('crew');
    });
    ui.on('start-crew-play', () => this.backToShared());
    // Seat choice (F1.2): alone or before the crewmate is aboard it is taken at once; once aboard it asks to swap.
    for (const seat of SEAT_IDS) {
      for (const at of ['start', 'hq-brief']) {
        ui.on(`${at}-seat-${seat}`, () => {
          seating.ask(seat);
          this.showSeats();
        });
      }
    }

    this.initSettings(ui);
    this.initField(ui);

    startScreen.show = () => {
      // The Dev menu's Back to HQ leaves the game as Leave to HQ does.
      if (this.sharedPage === null && !this.isGuest()) {
        this.stopGames();
        this.setShared('home');
      }
      this.go(this.sharedPage ?? 'home');
    };
    startScreen.onY = () => this.onY();
    startScreen.onB = () => this.back();

    // A crew shares HQ: the host says what it shows, a guest's presses ask the host.
    netLink.events.set('hq', (event) => {
      if (netLink.isHost) return;
      const shared = parseHqShared(event);
      if (shared === null) return;
      this.group = shared.group;
      this.game = gameById(shared.game);
      if (shared.drill) this.drill = shared.drill as ObstacleName;
      if (shared.map) this.freeMap = shared.map;
      this.applyShared(shared.page);
    });
    netLink.events.set('hq-ask', (event) => {
      if (!netLink.isHost) return;
      const ask = parseHqAsk(event);
      if (ask !== null) this.answer(ask);
    });

    // Typing a crew code on the flat page. Captured ahead of the game's own
    // keys (P, B, V and the rest), which would otherwise act on the letters.
    const onKey = (event: KeyboardEvent) => {
      if (this.page !== 'join' || event.ctrlKey || event.metaKey || event.altKey) {
        return;
      }
      const key = event.key.toUpperCase();
      if (key === 'BACKSPACE') {
        this.type('del');
      } else if (key === 'ENTER') {
        this.joinTyped(false);
      } else if (key === 'ESCAPE') {
        this.go('crew');
      } else if (/^[A-Z]$/.test(key)) {
        this.type(key);
      } else {
        return;
      }
      event.preventDefault();
      event.stopImmediatePropagation();
    };
    window.addEventListener('keydown', onKey, { capture: true });

    this.cleanupFuncs.push(
      () => window.removeEventListener('keydown', onKey, { capture: true }),
      () => netLink.events.delete('hq'),
      () => netLink.events.delete('hq-ask'),
      listenForTankPark(),
      onCrewChange(() => {
        this.showCrew();
        this.shownSeats = '';
        if (this.page === 'settings') this.showSettings();
        if (this.page === 'field') this.showField();
      }),
      onSettingChange(() => {
        if (this.page === 'settings') this.showSettings();
        this.shownSeats = '';
      }),
      this.world.visibilityState.subscribe((visibility) => {
        // Put the screen in front of the player each time VR starts.
        this.needsPlace = true;
        const flat = visibility === VisibilityState.NonImmersive;
        ui.show('start-join-bot', flat);
        ui.show('hq-exit', !flat);
        ui.show('field-exit', !flat);
      }),
    );

    if (settings.bot) {
      // The practice crewmate's page plays from the PC; there's no one to choose.
      this.page = null;
      this.sharedPage = null;
    } else if (crewControls.room) {
      // Opened from a link with a crew code: NetSystem has joined it already.
      this.mode = 'link';
      this.page = 'crew';
      this.sharedPage = null;
    }
    this.render();

    const self = this;
    (window as unknown as { __startScreen: StartScreenDebug }).__startScreen = {
      get page() {
        return self.page;
      },
      get mode() {
        return self.mode;
      },
      get visible() {
        return ui.visible;
      },
      get typed() {
        return self.typed;
      },
      get game() {
        return self.game?.id ?? '';
      },
      get shared() {
        return self.sharedPage;
      },
      get tab() {
        return self.tab;
      },
      get parks() {
        return tankParks();
      },
      click: (id) => ui.click(id),
      text: (id) => ui.text(id),
      shown: (id) => ui.isShown(id),
      selected: (id) => self.selected.get(id) ?? false,
      position: () => ui.object.position.toArray(),
      y: () => this.onY(),
      b: () => this.back(),
    };
  }

  update(_delta: number, time: number): void {
    const ui = this.ui;
    if (ui == null) {
      return;
    }
    if (netLink.connected !== this.wasConnected) {
      this.wasConnected = netLink.connected;
      // A crewmate aboard sees what the host's HQ shows.
      if (netLink.connected && netLink.isHost) this.broadcast();
    }
    // HQ is picked standing outside the tank (John, 2026-12-13); the field menu, and Settings opened from it, stay in the cabin.
    seating.outside =
      this.page !== null &&
      this.page !== 'field' &&
      this.page !== 'calls' &&
      this.page !== 'lesson' &&
      this.page !== 'race' &&
      !(this.page === 'settings' && this.settingsFrom === 'field');
    this.lessonPage(time);
    this.racePage(time);
    this.replayPage();
    // The Dev menu opened over it: the lesson page goes (the Dev menu's Training tab has the same).
    if ((this.page === 'lesson' || this.page === 'race') && startScreen.devMenuOpen) this.close();
    // A lesson started here (a crew drill the crewmate started from their HQ too): into the tank for it.
    const lesson = shownLesson();
    if (lesson !== this.lessonSeen) {
      this.lessonSeen = lesson;
      if (lesson !== '' && this.page !== null && isShared(this.page)) {
        stopRide();
        this.close();
      }
    }
    if (this.page === null) {
      return;
    }
    this.showSeats();
    if (this.readySince > 0 && performance.now() - this.readySince > READY_MS) {
      this.readySince = 0;
      this.crewAboard();
      return;
    }
    if (time > this.refreshAt) {
      this.refreshAt = time + REFRESH_S;
      // The host decides capture the flag's and the battles' choices: a guest's press shows once the host's word is back.
      if (this.page === 'brief') this.showChoices();
      if (this.page === 'calls') ui.setText('calls-status', crewCallStatus() || NO_CALL_YET);
      if (this.page === 'field') this.showField();
    }
    if (seating.placements !== this.shownPlacements) {
      // Sat down afresh (a swap, the headset's recentre) with the panel up: it comes too, in front of the eyes.
      this.shownPlacements = seating.placements;
      this.needsPlace = true;
    }
    if (this.world.visibilityState.peek() !== VisibilityState.Visible) {
      return;
    }
    const head = this.player.head;
    if (this.needsPlace || ui.angleFromHead(head) > REPLACE_ANGLE) {
      this.needsPlace = false;
      ui.place(head, DISTANCE, DROP);
    }
  }

  // ---- Shared pages: the host decides, a guest asks -------------------------------------------

  private isGuest(): boolean {
    return netLink.connected && !netLink.isHost;
  }

  /** Go to shared page `page` (with the list's group and the briefing's game): a guest asks the host. */
  private navTo(page: SharedPage, group: HqGroup | null, game: string): void {
    if (this.isGuest()) {
      this.ask({ go: page, group, game });
      return;
    }
    if (page === 'list') this.group = group;
    if (page === 'brief') {
      this.game = gameById(game);
      this.group = this.game?.group ?? null;
      if (this.game?.id === 'free') this.freeMap = mapShown();
    }
    this.setShared(page);
  }

  /** Host or alone: the crew's page is now `page` (null in the tank); this page follows unless it is on one of its own. */
  private setShared(page: SharedPage | null): void {
    this.sharedPage = page;
    this.broadcast();
    this.applyShared(page);
  }

  /** The crew's page changed: follow it from a shared page or the tank; a page of this player's own stays. */
  private applyShared(page: SharedPage | null): void {
    this.sharedPage = page;
    if (this.page === null || isShared(this.page)) {
      if (page === null) {
        if (this.page !== null) this.close();
      } else {
        this.go(page);
      }
    }
  }

  /** Host: tell the guest what HQ shows. */
  private broadcast(): void {
    if (!netLink.connected || !netLink.isHost) return;
    const event = { t: 'hq', page: this.sharedPage, group: this.group, game: this.game?.id ?? '', drill: this.drill, map: this.freeMap };
    netLink.sendEvent(event);
  }

  /** Guest: ask the host to do what a press on a shared page does. */
  private ask(fields: Record<string, unknown>): void {
    const event = { t: 'hq-ask', ...fields };
    netLink.sendEvent(event);
  }

  /** Host: a guest's press on a shared page. */
  private answer(ask: HqAsk): void {
    if ('go' in ask) {
      this.navTo(ask.go, ask.group, ask.game);
    } else if ('launch' in ask) {
      const game = gameById(ask.launch);
      if (game !== null) this.launch(game, ask.pick || undefined);
    } else if ('value' in ask) {
      if (ask.pick === 'drill') this.drill = ask.value as ObstacleName;
      else this.freeMap = ask.value;
      this.broadcast();
      if (this.page === 'brief') this.showChoices();
    } else if ('again' in ask) {
      this.again();
    } else if ('leave' in ask) {
      this.leaveToHq();
    }
  }

  /** Back to the crew's page from one of this player's own (the front page if there is none; a guest with none goes to the tank). */
  private backToShared(): void {
    if (this.sharedPage === null && !this.isGuest()) {
      this.setShared('home');
    }
    if (this.sharedPage !== null) this.go(this.sharedPage);
    else this.close();
  }

  /** Header Back, or B: a page up. */
  private back(): void {
    const page = this.page;
    if (page === null || page === 'home') return;
    const target = hqBack(page, this.game, this.settingsFrom);
    if (target === null) {
      this.close();
    } else if (isShared(page)) {
      this.navTo(target as SharedPage, this.group, this.game?.id ?? '');
    } else if (isShared(target)) {
      this.backToShared();
    } else {
      this.go(target);
    }
  }

  private choose(r: number, c: number): void {
    const game = this.game;
    const row = game?.rows[r];
    const value = row?.options[c]?.[0];
    if (game == null || row == null || value === undefined) return;
    if (row.key === 'weather') {
      // Every game's last row (F5.7, docs/weather.md): the host keeps the pick; a guest's asks the host.
      chooseWeather(value as WeatherPick);
      this.showChoices();
      return;
    }
    if (game.id === 'ctf') {
      if (row.key === 'difficulty') setCtfSetting({ difficulty: value as CtfDifficulty });
      else if (row.key === 'style') setCtfSetting({ style: value as CtfStyle });
      else if (row.key === 'size') setCtfSetting({ size: Number(value) });
      else setCtfSetting({ length: value as CtfLength });
    } else if (game.id === 'troop') {
      setAllySkill(value as AllySkill);
    } else if (game.id === 'skirmish') {
      setSkirmishSize(Number(value));
    } else if (game.id === 'drills' || game.id === 'free') {
      if (this.isGuest()) {
        this.ask({ pick: game.id === 'drills' ? 'drill' : 'map', value });
        return;
      }
      if (game.id === 'drills') this.drill = value as ObstacleName;
      else this.freeMap = value;
      this.broadcast();
    }
    this.showChoices();
  }

  /** The value in effect in row `key` of the briefing. */
  private current(game: HqGame, key: string): string {
    if (key === 'weather') return weatherPick();
    if (game.id === 'ctf') {
      const s = ctfSettings();
      return key === 'difficulty' ? s.difficulty : key === 'style' ? s.style : key === 'size' ? String(s.size) : s.length;
    }
    if (game.id === 'troop') return troopShown().skill;
    if (game.id === 'skirmish') return String(unitsSkirmishSize());
    if (game.id === 'drills') return this.drill;
    if (game.id === 'free') return this.freeMap;
    return '';
  }

  /** The pick HQ keeps itself for `game` (the drill, free drive's map), for Last time. */
  private pickOf(game: HqGame): string | undefined {
    return game.id === 'drills' ? this.drill : game.id === 'free' ? this.freeMap : undefined;
  }

  /** MOUNT UP (or Last time): a guest asks the host, who starts it for both. */
  private launchIntent(game: HqGame, pick?: string): void {
    if (this.isGuest()) {
      this.ask({ launch: game.id, pick: pick ?? '' });
      return;
    }
    this.launch(game, pick);
  }

  /** Start `game` as the Dev menu's buttons do, and get both players out of HQ. */
  private launch(game: HqGame, pick?: string): void {
    if (!crewControls.room) this.mode = 'solo';
    this.setShared(null);
    this.close();
    stopRide();
    console.info(`[Start] ${game.id}${pick ? ` (${pick})` : ''}`);
    // The game's weather, drawn now if Random (F5.7), before its map comes in.
    weatherForGame();
    switch (game.id) {
      case 'ctf':
        startCtf();
        break;
      case 'escort':
        startEscort();
        break;
      case 'ambush':
        startMissionRun('ambush');
        break;
      case 'hill':
        startHill();
        break;
      case 'contact':
        startScenario();
        break;
      case 'troop':
        startScenario(TROOP_SIZE);
        break;
      case 'skirmish':
        startSkirmish();
        break;
      case 'run':
        startRun();
        break;
      case 'race':
        startRace();
        break;
      case 'course':
        goToCourse();
        break;
      case 'drills':
        goToObstacle((pick ?? 'slalom') as ObstacleName);
        break;
      case 'free':
        goToMap(pick || mapShown());
        break;
    }
    // Parked at HQ with the engine off: a driver whose Engine start is Running gets in to it running.
    engineAsSetUp();
    const last: LastGame = pick === undefined ? { id: game.id } : { id: game.id, pick };
    try {
      localStorage.setItem(HQ_LAST_KEY, JSON.stringify(last));
    } catch {
      // Private browsing: no Last time.
    }
  }

  private readLast(): { game: HqGame; pick?: string } | null {
    try {
      const raw = JSON.parse(localStorage.getItem(HQ_LAST_KEY) ?? 'null') as LastGame | null;
      const game = raw && typeof raw.id === 'string' ? gameById(raw.id) : null;
      if (game === null || raw === null) return null;
      const options = game.rows[0]?.options ?? [];
      const pick = typeof raw.pick === 'string' && options.some(([v]) => v === raw.pick) ? raw.pick : undefined;
      return { game, pick };
    } catch {
      return null;
    }
  }

  /** The field menu's Start again: the host's last game, for both. */
  private again(): void {
    const last = this.readLast();
    if (last !== null) this.launch(last.game, last.pick);
  }

  /** Leave to HQ: every game stops and both players go to HQ's front page (a guest asks the host). */
  private leaveToHq(): void {
    if (this.isGuest()) {
      this.ask({ leave: true });
      // Out of the field menu, so the host's word opens HQ here.
      this.close();
      return;
    }
    this.stopGames();
    this.page = null;
    this.setShared('home');
  }

  /** Host (or alone): every game stops and the tank goes back to how it is found, so nothing runs on behind HQ (docs/tank-park.md). */
  private stopGames(): void {
    stopRide();
    stopModesNow();
    if (ctfShown().phase !== 'off') stopCtf();
    if (skirmishShown().phase !== 'off') stopSkirmish();
    if (shownLesson() !== '') stopLesson();
    parkTank();
  }

  // ---- This player's own pages -----------------------------------------------------------------

  /** Play without a second player: the AI crewmate in the other seat, or nobody. */
  private alone(ai: boolean): void {
    if (crewControls.room) crewControls.leave();
    const item = LIVE_ITEMS.find((i) => i.key === 'aicrew');
    if (item) changeSetting(item, ai ? '1' : '0');
    this.mode = null;
    this.backToShared();
  }

  /** The crewmate is aboard: a crew made here goes on to pick a game; a guest follows the host's HQ (or the tank). */
  private crewAboard(): void {
    if (this.mode === 'join' || this.mode === 'link') {
      if (this.sharedPage !== null) this.go(this.sharedPage);
      else this.close();
    } else {
      this.backToShared();
    }
  }

  private toMenu(tab?: MenuTab): void {
    this.close();
    startScreen.openMenu(tab);
  }

  private openSettings(): void {
    if (this.page !== 'settings') this.settingsFrom = this.page ?? 'field';
    this.go('settings');
  }

  /** A lesson just ended on this page: its page opens LESSON_PAGE_AFTER s later, unless another page is up by then. */
  private lessonPage(time: number): void {
    const ends = lessonEnds();
    if (ends !== this.lessonEndsSeen) {
      this.lessonEndsSeen = ends;
      this.lessonPageAt = time + LESSON_PAGE_AFTER;
    }
    if (this.lessonPageAt < 0 || time < this.lessonPageAt) return;
    this.lessonPageAt = -1;
    if (this.page === null && !settings.bot && !startScreen.devMenuOpen && lessonEnd() !== null) this.go('lesson');
  }

  /**
   * A race just finished (docs/biathlon-results.md): its score board opens
   * once the tank has stopped, unless another page is up (it opens when that
   * shuts). It shuts once the race is started again or stopped, and follows
   * the crew to HQ when the host leaves for it.
   */
  private racePage(time: number): void {
    const s = shownRun();
    const over = s.mode === 'biathlon' && s.phase === 'done';
    if (this.page === 'race') {
      if (this.sharedPage !== null) this.go(this.sharedPage);
      else if (!over || s.id !== this.raceShownId) this.close();
      return;
    }
    if (!over) return;
    if (s.id !== this.raceDoneId) {
      this.raceDoneId = s.id;
      this.raceDoneAt = time;
    }
    if (s.id === this.raceShownId || this.page !== null || settings.bot || startScreen.devMenuOpen || replayOpen()) return;
    const doneFor = time - this.raceDoneAt;
    const still = Math.abs(tankState().speed) < RACE_PAGE_STILL;
    if ((doneFor >= RACE_PAGE_AFTER && still) || doneFor >= RACE_PAGE_LATEST) {
      this.raceShownId = s.id;
      this.go('race');
    }
  }

  /**
   * The biathlon replay (docs/biathlon-replay.md) takes the place of any
   * page while it is open; once shut, the race's score board comes back if
   * the replay was watched from there.
   */
  private replayPage(): void {
    if (replayOpen()) {
      if (this.page !== null) {
        this.backToRace = this.page === 'race';
        this.close();
      }
      return;
    }
    if (!this.backToRace) return;
    this.backToRace = false;
    const s = shownRun();
    if (this.page === null && s.mode === 'biathlon' && s.phase === 'done' && s.id === this.raceShownId) this.go('race');
  }

  private onY(): void {
    if (settings.bot) return;
    // Y shuts the replay, as it shuts the field menu.
    if (replayOpen()) {
      closeReplay();
      return;
    }
    const page = this.page;
    if (page === null) {
      this.go('field');
    } else if (
      page === 'field' ||
      page === 'calls' ||
      page === 'lesson' ||
      page === 'race' ||
      (page === 'settings' && this.settingsFrom === 'field')
    ) {
      this.close();
    }
  }

  private startCrew(mode: 'practice' | 'host'): void {
    this.mode = mode;
    console.info(`[Start] ${mode === 'practice' ? 'practice crewmate' : 'new crew'}`);
    crewControls.join(makeRoomCode());
    this.go('crew');
  }

  private type(key: string): void {
    this.typed = typeCode(this.typed, key);
    this.showJoinError(false);
    this.ui?.setText('start-code', codeShown(this.typed));
  }

  private joinTyped(asBot: boolean): void {
    const code = normaliseRoomCode(this.typed);
    if (code === null) {
      this.showJoinError(true);
      return;
    }
    if (asBot) {
      // The practice crewmate is set up as the page loads.
      const url = new URL(location.href);
      url.searchParams.set('room', code);
      url.searchParams.set('bot', '1');
      location.replace(url);
      return;
    }
    this.mode = 'join';
    crewControls.join(code);
    this.go('crew');
  }

  private showJoinError(visible: boolean): void {
    this.ui?.show('start-join-error', visible);
  }

  private close(): void {
    this.page = null;
    this.readySince = 0;
    this.render();
  }

  private go(page: HqPage): void {
    this.page = page;
    this.readySince = 0;
    this.render();
  }

  // ---- Settings ---------------------------------------------------------------------------------

  private initSettings(ui: PanelUi): void {
    const live = (key: string): SettingsRow | null => {
      const item = LIVE_ITEMS.find((i) => i.key === key);
      if (item === undefined) return null;
      return { label: item.label, options: item.options, current: () => item.current(settings), choose: (v) => changeSetting(item, v) };
    };
    const custom: Record<string, SettingsRow> = {
      seated: {
        label: 'Playing',
        options: [
          ['1', 'Seated'],
          ['0', 'Standing'],
        ],
        current: () => yesNo(body.choice.seated),
        choose: (v) => chooseBody({ raise: body.choice.raise, seated: v === '1' }),
      },
      mic: {
        label: 'My microphone',
        options: [
          ['0', 'On'],
          ['1', 'Muted'],
        ],
        current: () => yesNo(crewControls.micMuted),
        choose: (v) => {
          if ((v === '1') !== crewControls.micMuted) crewControls.toggleMute();
        },
      },
      crewvoice: {
        label: "Crewmate's voice",
        options: [
          ['0', 'On'],
          ['1', 'Muted'],
        ],
        current: () => yesNo(crewControls.crewMuted),
        choose: (v) => crewControls.setCrewMuted(v === '1'),
      },
    };
    for (const tab of SETTINGS_TABS) {
      for (const key of SETTINGS_ROWS[tab]) {
        const row = custom[key] ?? live(key);
        if (row !== null) this.rows.set(key, row);
        else console.warn(`[Start] no setting ${key}`);
      }
      ui.on(`set-tab-${tab}`, () => {
        this.tab = tab;
        this.showSettings();
      });
    }
    for (let r = 0; r < MAX_SETTINGS_ROWS; r++) {
      for (let c = 0; c < MAX_SETTINGS_CHOICES; c++) {
        ui.on(`set-row-${r}-${c}`, () => {
          const row = this.rows.get(SETTINGS_ROWS[this.tab][r] ?? '');
          const value = row?.options[c]?.[0];
          if (row === undefined || value === undefined) return;
          if (row.current() !== value) row.choose(value);
          this.showSettings();
        });
      }
    }
    for (const item of VOLUME_ITEMS) {
      const step = (direction: 1 | -1) => {
        const now = Number(item.current(settings));
        const level = stepVolume(now, direction);
        if (now !== level) changeSetting(item, String(level));
        this.showSettings();
      };
      ui.on(`set-vol-${item.key}-down`, () => step(-1));
      ui.on(`set-vol-${item.key}-up`, () => step(1));
    }
    CREW_COLORS.forEach((color, i) => {
      ui.asset.getElementById(`set-coat-${i}-dot`)?.setProperties({ backgroundColor: `#${color.toString(16).padStart(6, '0')}` } as never);
      ui.on(`set-coat-${i}`, () => {
        crewControls.setColor(i);
        this.showSettings();
      });
    });
    const eye = (direction: 1 | -1) => {
      chooseBody({
        raise: stepRaise(body.choice.raise, direction, EYE_RAISE_STEP, MAX_EYE_RAISE, MAX_EYE_DROP),
        seated: body.choice.seated,
      });
      this.showSettings();
    };
    ui.on('set-eye-down', () => eye(-1));
    ui.on('set-eye-up', () => eye(1));
    ui.on('set-eye-own', () => {
      chooseBody({ raise: 0, seated: body.choice.seated });
      this.showSettings();
    });
    ui.on('set-calibrate', () => {
      this.close();
      stopRide();
      seating.reseat();
      body.calibrate();
    });
  }

  private showSettings(): void {
    const ui = this.ui;
    if (ui == null || this.page !== 'settings') return;
    const inCrew = crewControls.room !== '';
    if (this.tab === 'crew' && !inCrew) this.tab = 'comfort';
    for (const tab of SETTINGS_TABS) {
      ui.show(`set-tab-${tab}`, tab !== 'crew' || inCrew);
      this.select(`set-tab-${tab}`, tab === this.tab);
    }
    const keys = SETTINGS_ROWS[this.tab];
    for (let r = 0; r < MAX_SETTINGS_ROWS; r++) {
      const row = this.rows.get(keys[r] ?? '');
      ui.show(`set-row-${r}`, row !== undefined);
      if (row === undefined) continue;
      ui.setText(`set-row-${r}-label`, row.label);
      const now = row.current();
      for (let c = 0; c < MAX_SETTINGS_CHOICES; c++) {
        const option = row.options[c];
        ui.show(`set-row-${r}-${c}`, option !== undefined);
        if (option === undefined) continue;
        ui.setText(`set-row-${r}-${c}`, option[1]);
        this.select(`set-row-${r}-${c}`, option[0] === now);
      }
    }
    ui.show('set-sound', this.tab === 'sound');
    for (const item of VOLUME_ITEMS) ui.setText(`set-vol-${item.key}-value`, volumeText(Number(item.current(settings))));
    ui.show('set-you', this.tab === 'you');
    ui.setText('set-eye-value', eyeShown(body.choice.raise));
    CREW_COLORS.forEach((_, i) => this.ring(`set-coat-${i}`, i === crewControls.color));
  }

  /** Ring coat swatch `id` as the colour worn, or not. */
  private ring(id: string, on: boolean): void {
    if (this.selected.get(id) === on) return;
    this.selected.set(id, on);
    this.ui?.asset.getElementById(id)?.setProperties((on ? RING_ON : RING_OFF) as never);
  }

  // ---- The field menu and calls -------------------------------------------------------------------

  private initField(ui: PanelUi): void {
    ui.on('field-back', () => this.close());
    ui.on('field-again', () => {
      if (this.isGuest()) {
        this.ask({ again: true });
        this.close();
      } else {
        this.again();
      }
    });
    ui.on('field-swap', () => {
      // Alone, straight into the other seat; in a crew, an ask (or the answer to theirs).
      stopRide();
      const seat = seating.mine;
      seating.ask(otherSeat(seating.mine));
      // Swapped at once: close, as Back in my seat does, or the driver's accelerator ignores the trigger while it's open.
      if (seating.mine !== seat) this.close();
      else this.showField();
    });
    ui.on('field-reseat', () => {
      this.close();
      stopRide();
      seating.reseat();
    });
    ui.on('field-calls', () => this.go('calls'));
    // A lesson on (docs/training.md): skip the step, start it over, or stop.
    ui.on('field-skip', () => {
      skipStep();
      this.close();
    });
    ui.on('field-restart', () => {
      restartLesson();
      this.close();
    });
    ui.on('field-stop', () => {
      stopLesson();
      this.close();
    });
    // The lesson page, as a lesson ends.
    for (let i = 0; i < LESSON_CHOICES; i++) {
      ui.on(`lesson-choice-${i}`, () => {
        chooseTrainingSetting(i);
        this.showLesson();
      });
    }
    ui.on('lesson-next', () => {
      const next = lessonAfter();
      this.close();
      if (next) startLesson(next.id);
    });
    ui.on('lesson-again', () => {
      restartLesson();
      this.close();
    });
    ui.on('lesson-all', () => {
      stopLesson();
      this.navTo('training', null, '');
    });
    ui.on('lesson-back', () => this.close());
    // The race's score board, as a race ends (docs/biathlon-results.md): again for both, back to HQ for both, or stay.
    ui.on('race-again', () => {
      const race = gameById('race');
      if (race !== null) this.launchIntent(race);
      this.close();
    });
    ui.on('race-hq', () => this.leaveToHq());
    ui.on('race-back', () => this.close());
    ui.on('race-replay', () => openReplay('last'));
    ui.on('field-mic', () => {
      crewControls.toggleMute();
      this.showField();
    });
    ui.on('field-settings', () => this.openSettings());
    ui.on('field-hq', () => this.leaveToHq());
    ui.on('field-dev', () => this.toMenu());
    ui.on('field-exit', () => {
      this.close();
      this.world.exitXR();
    });
    for (const call of HQ_CALLS) {
      ui.on(`hq-call-${call}`, () => {
        sendCrewCall(call);
        ui.setText('calls-status', crewCallStatus() || NO_CALL_YET);
      });
    }
  }

  private showField(): void {
    const ui = this.ui;
    if (ui == null) return;
    const c = crewControls;
    const crewLine = menuCrewLine(c.state, c.room, c.crewmate, settings.bot);
    const line = crewLine || (seating.ai ? 'Playing with the AI crewmate.' : 'Playing alone.');
    ui.setText('field-crew', `${line} Your crew: ${currentCrew().name}.`);
    const last = this.readLast();
    // A lesson on: its own buttons, and nothing about the last game.
    const lesson = shownLesson() !== '';
    ui.show('field-skip', lesson);
    ui.show('field-restart', lesson);
    ui.show('field-stop', lesson);
    ui.show('field-again', !lesson && (this.isGuest() || last !== null));
    ui.setText('field-again', !this.isGuest() && last !== null ? `Start again: ${last.game.title}` : 'Start again');
    ui.setText(
      'field-swap',
      seating.swap === 'offered' ? 'Swap seats (they asked)' : seating.swap === 'asked' ? 'Swap seats (asked)' : 'Swap seats',
    );
    // Calls go somewhere with a crewmate aboard or the AI crewmate.
    ui.show('field-calls', (netLink.connected && !settings.bot) || seating.ai || trainingWantsCalls());
    ui.show('field-mic', c.micOn && !c.micError);
    ui.setText('field-mic', c.micMuted ? 'My microphone: Muted' : 'My microphone: On');
  }

  /** The lesson page: the lesson just ended, its time, the setting it offers with what each option means, and what next. */
  private showLesson(): void {
    const ui = this.ui;
    if (ui == null) return;
    const end = lessonEnd();
    if (end === null) {
      this.close();
      return;
    }
    ui.setText('lesson-title', end.failed ? `${end.lesson.title}: stopped` : `${end.lesson.title}: done!`);
    ui.setText('lesson-time', end.time || '-');
    const item = end.failed ? null : trainingChoice();
    ui.show('lesson-choice', item !== null);
    if (item !== null) {
      const now = item.current();
      ui.setText('lesson-choice-label', `Choose your ${item.label.toLowerCase()}. You can change it later in Settings.`);
      for (let i = 0; i < LESSON_CHOICES; i++) {
        const option = item.options[i];
        ui.show(`lesson-choice-${i}`, option !== undefined);
        if (option === undefined) continue;
        ui.setText(`lesson-choice-${i}`, option[1]);
        this.select(`lesson-choice-${i}`, option[0] === now);
      }
      ui.setText('lesson-choice-help', item.help(now) || '-');
    }
    const next = lessonAfter();
    ui.show('lesson-next', next !== null && !end.failed);
    if (next !== null) ui.setText('lesson-next', `Next: ${next.title}`);
    ui.setText('lesson-again', end.failed ? 'Try again' : 'Do it again');
  }

  /**
   * The race's score board: its time and medal, each lap, the shooting and
   * penalties, the medal times, the crew's best races and the crews' board
   * on this headset (docs/crew-names.md).
   */
  private showRace(): void {
    const ui = this.ui;
    if (ui == null) return;
    const s = shownRun();
    const card = raceCard(s, formatRunTime);
    ui.setText('race-title', card.title);
    ui.setText('race-time', card.time);
    const crew = currentCrew();
    const races = crewRaces();
    const board = crewBest(races, crew.key);
    const crews = crewStandings(races);
    const rank = crews.findIndex((c) => c.crew === crew.key);
    ui.setText('race-best-label', `${crew.name}: best races`);
    for (let i = 0; i < BEST_RACES; i++) {
      const c = crews[i];
      ui.show(`race-crew-${i}`, c !== undefined);
      if (c === undefined) continue;
      ui.setText(`race-crew-${i}`, standingLine(c, i, formatRunTime));
      this.select(`race-crew-${i}`, i === rank);
    }
    ui.setText('race-crew-rank', rankNote(crew.name, rank, crews.length));
    const last = lastRacePlace();
    const place = last.id === s.id ? last.place : -1;
    ui.setText('race-place', settings.bot ? '-' : placeNote(place, s.assisted, board.length));
    card.laps.forEach((line, i) => ui.setText(`race-lap-${i}`, line));
    ui.setText('race-sum', card.sum);
    ui.setText('race-shooting', card.shooting);
    ui.setText('race-penalties', card.penalties);
    ui.setText('race-medals', card.medals);
    ui.show('race-replay', hasRaceReplay());
    ui.show('race-best-none', board.length === 0);
    for (let i = 0; i < BEST_RACES; i++) {
      const e = board[i];
      ui.show(`race-best-${i}`, e !== undefined);
      if (e === undefined) continue;
      ui.setText(`race-best-${i}`, boardLine(e, i, formatRunTime));
      this.select(`race-best-${i}`, i === place);
    }
  }

  private showCalls(): void {
    const ui = this.ui;
    if (ui == null) return;
    // The gunner calls the driver, the driver the gunner.
    ui.show('calls-drive', seating.mine === 'gunner');
    ui.show('calls-gun', seating.mine === 'driver');
    ui.setText('calls-status', crewCallStatus() || NO_CALL_YET);
  }

  // ---- Drawing ------------------------------------------------------------------------------------

  private render(): void {
    const ui = this.ui;
    if (ui == null) {
      return;
    }
    startScreen.open = this.page !== null;
    // At HQ (not the field menu, nor the Dev menu over it): the AI crewmate keeps out of the tank until MOUNT UP.
    seating.atHq = this.page !== null && this.sharedPage !== null;
    if (this.page === null) {
      ui.setVisible(false);
      return;
    }
    if (!ui.visible) {
      this.needsPlace = true;
    }
    ui.setVisible(true);
    const page = this.page;
    for (const p of Object.keys(PAGE_IDS) as HqPage[]) {
      ui.show(PAGE_IDS[p], p === page);
    }
    ui.show('hq-back', page !== 'home');
    ui.setText('hq-title', hqTitle(page, this.group, this.game));
    ui.show('hq-stamp', page === 'home');
    ui.setText('hq-note', crewControls.room ? `Crew ${crewControls.room}` : '');
    ui.show('hq-note', page !== 'home' && crewControls.room !== '');
    if (page === 'home') this.showHome();
    if (page === 'list') this.showList();
    if (page === 'brief') this.showBrief();
    if (page === 'training') this.showTraining();
    if (page === 'join') ui.setText('start-code', codeShown(this.typed));
    if (page === 'settings') this.showSettings();
    if (page === 'field') this.showField();
    if (page === 'calls') this.showCalls();
    if (page === 'lesson') this.showLesson();
    if (page === 'race') this.showRace();
    this.showCrew();
    this.shownSeats = '';
    this.showSeats();
  }

  private showHome(): void {
    const ui = this.ui!;
    const done = lessonsDone();
    ui.setText('hq-training-line', trainingLine(LESSONS.filter((l) => done.has(l.id)).length, LESSONS.length));
    const last = this.readLast();
    ui.show('hq-last', last !== null);
    ui.show('hq-last-none', last === null);
    if (last !== null) {
      const label = last.pick === undefined ? '' : (last.game.rows[0]?.options.find(([v]) => v === last.pick)?.[1] ?? '');
      ui.setText('hq-last-title', label ? `${last.game.title}: ${label}` : last.game.title);
    }
  }

  private showList(): void {
    const ui = this.ui!;
    const games = this.group === null ? [] : gamesIn(this.group);
    for (let i = 0; i < MAX_HQ_ITEMS; i++) {
      const game = games[i];
      ui.show(`hq-item-${i}`, game !== undefined);
      if (game === undefined) continue;
      ui.setText(`hq-item-${i}-title`, game.title);
      ui.setText(`hq-item-${i}-line`, game.line);
      ui.setText(`hq-item-${i}-foot`, game.foot);
    }
  }

  private showBrief(): void {
    const ui = this.ui!;
    const game = this.game;
    if (game === null) return;
    ui.setText('hq-brief-line', game.brief);
    ui.setText('hq-brief-foot', game.foot);
    ui.show('hq-brief-none', game.rows.length === 0);
    for (let r = 0; r < MAX_HQ_ROWS; r++) {
      const row = game.rows[r];
      ui.show(`hq-row-${r}`, row !== undefined);
      if (row === undefined) continue;
      ui.setText(`hq-row-${r}-label`, row.label);
      for (let c = 0; c < MAX_HQ_CHOICES; c++) {
        const option = row.options[c];
        ui.show(`hq-row-${r}-${c}`, option !== undefined);
        if (option !== undefined) ui.setText(`hq-row-${r}-${c}`, option[1]);
      }
    }
    this.showChoices();
  }

  /** Fill the briefing's choice in effect in each row. */
  private showChoices(): void {
    const game = this.game;
    if (game === null) return;
    game.rows.forEach((row, r) => {
      const now = this.current(game, row.key);
      row.options.forEach(([value], c) => this.select(`hq-row-${r}-${c}`, value === now));
      // What the choice in effect means, in plain words.
      this.ui!.setText(`hq-row-${r}-help`, optionHelp(row, now) || '-');
    });
  }

  private showTraining(): void {
    const ui = this.ui!;
    const done = lessonsDone();
    const next = nextLesson(done);
    for (const lesson of LESSONS) {
      const id = `hq-lesson-${lesson.id}`;
      ui.setText(id, lessonLabel(lesson.title, done.has(lesson.id), lesson === next));
      this.select(id, lesson === next);
    }
  }

  /** Show element `id` filled as the choice in effect, or not; only when that changed. */
  private select(id: string, on: boolean): void {
    if (this.selected.get(id) === on) return;
    this.selected.set(id, on);
    this.ui?.asset.getElementById(id)?.setProperties((on ? PICKED : UNPICKED) as never);
  }

  /** The seat cards (front page and briefing): which is this player's, who sits in the other, and the crew page's line. */
  private showSeats(): void {
    const ui = this.ui;
    if (ui == null || this.page === null) {
      return;
    }
    const c = crewControls;
    const aboard = netLink.connected;
    const ai = settings.aicrew && !settings.bot;
    const crew = currentCrew();
    const key = `${seating.mine}:${seating.crew}:${aboard}:${seating.swap}:${c.room}:${c.crewmate}:${this.mode}:${ai}:${crew.key}`;
    if (key === this.shownSeats) {
      return;
    }
    this.shownSeats = key;
    ui.setText('hq-crew-name', crew.name);
    const other = otherSeatWho({ room: c.room, mode: this.mode, aboard, crewmate: c.crewmate, ai });
    this.select('hq-ai', ai && c.room === '');
    this.select('hq-nobody', !ai && c.room === '');
    for (const seat of SEAT_IDS as readonly SeatId[]) {
      const mine = seat === seating.mine;
      for (const at of ['start', 'hq-brief']) {
        const id = `${at}-seat-${seat}`;
        this.select(id, mine);
        ui.setText(`${id}-role`, seatRole(seat, mine, aboard));
        ui.setText(`${id}-who`, mine ? 'You' : other);
      }
    }
    ui.setText('start-crew-seats', seatsLine(seating.mine, seating.crew, aboard, seating.swap));
  }

  /** Fill in the crew page, and move on once the crewmate is aboard. */
  private showCrew(): void {
    const ui = this.ui;
    if (ui == null || this.page !== 'crew') {
      return;
    }
    const c = crewControls;
    const inCrew = c.room !== '';
    ui.show('hq-seconds', !inCrew);
    ui.show('hq-join-box', !inCrew);
    ui.show('hq-crew-box', inCrew);
    if (!inCrew) {
      this.readySince = 0;
      return;
    }
    const mode = this.mode ?? 'link';
    const screen = crewScreen(mode, c.state, c.room, c.detail, c.crewmate, `${location.host}${location.pathname.replace(/\/$/, '')}`);
    ui.setText('start-crew-title', screen.title);
    ui.setText('start-crew-status', screen.status);
    ui.setText('start-crew-help', screen.help);
    ui.show('start-crew-help', screen.help !== '');
    ui.setText('start-crew-play', 'Pick a game');
    ui.show('start-crew-play', mode === 'host' || mode === 'practice');
    if (screen.ready && this.readySince === 0) {
      this.readySince = performance.now();
    } else if (!screen.ready) {
      this.readySince = 0;
    }
  }
}
