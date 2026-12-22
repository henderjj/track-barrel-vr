import { createSystem, InputComponent, type UIKitMLAsset, Vector3, VisibilityState } from '@iwsdk/core';
import {
  calibrationShown,
  FIRST_MENU_TAB,
  MENU_TABS,
  type MenuTab,
  menuCrewLine,
  menuTab,
  parseMenuTab,
  practiceStatusShown,
  raiseShown,
  stepRaise,
} from '../game-flow.js';
import { changeSetting, type LiveItem, LIVE_ITEMS, MAX_OPTIONS, onSettingChange, VOLUME_ITEMS } from '../live-settings.js';
import { crewControls, onCrewChange } from '../net/crew-controls.js';
import { CREW_COLORS } from '../scene-assets/avatar.scene-asset.js';
import { settings } from '../settings.js';
import { EYE_RAISE_STEP, MAX_EYE_DROP, MAX_EYE_RAISE } from '../sim/body-height.js';
import { otherSeat, parseSeat } from '../sim/cabin.js';
import { body, chooseBody } from './body-height-system.js';
import { OPEN_MENU_EVENT } from './net-system.js';
import { PanelUi, pressables } from './panel-ui.js';
import { driveStatus, heatStatus, resetTank, setEngineHeat, startDriving } from './drive-system.js';
import { damageStatus, repairTank, TEST_HITS, testHit } from './damage-system.js';
import { enemyStatus, meetGun, meetTank, moveGunsNow, startEnemies } from './enemy-system.js';
import { escortAmbush, escortStatus, shownEscort, startEscort, stopEscort } from './escort-system.js';
import {
  resetCombatTuning,
  scenarioStatus,
  setAllySkill,
  setCombatTune,
  shownScenario,
  startScenario,
  stopScenario,
  TROOP_SIZE,
  tuningStatus,
} from './combat-system.js';
import {
  ctfSettings,
  ctfShown,
  ctfStatus,
  setCtfSetting,
  setSkirmishSize,
  skirmishShown,
  skirmishStatus,
  startCtf,
  startSkirmish,
  stopCtf,
  stopSkirmish,
  troopShown,
  troopStatus,
  unitsSkirmishSize,
} from './units-system.js';
import { CTF, CTF_STYLES, type CtfLength, type CtfPractice } from '../sim/ctf.js';
import { SKIRMISH } from '../sim/skirmish.js';
import { ALLY_SKILLS } from '../sim/units.js';
import { goToHedge } from './hedge-gap-system.js';
import { hillStatus, hullDownPractice, shownHill, startHill, stopHill } from './hill-system.js';
import { TUNE_ROWS } from '../sim/combat.js';
import { ambushStatus, shownAmbush, startMissionRun, stopMissionRun } from './missions-system.js';
import { clearStats, markQueasy, saveStatsCsv, statsStatus } from './play-stats-system.js';
import { goUpTheRange, rangeStatus } from './range-system.js';
import {
  finishRace,
  practiseLine,
  raceStatus,
  readyAtLine,
  readyToFire,
  runStatus,
  shownRun,
  startRace,
  startRun,
  stopRun,
} from './range-run-system.js';
import { courseStatus, goToCourse, goToObstacle } from './course-system.js';
import { OBSTACLES } from '../sim/course.js';
import { turretToHour } from './turret-dial-system.js';
import { steerACourse } from './compass-system.js';
import { readTheMap } from './map-case-system.js';
import { spotOnTheMap } from './map-marks-system.js';
import { startMapCourse, stopMapCourse } from './nav-course-system.js';
import { marchStatus, startMarch, stopMarch } from './report-points-system.js';
import { watchTheLamp } from './firing-lamp-system.js';
import { startGunning, turretForward } from './turret-system.js';
import { ride, rideStatus, setRideOption, startRide, stopRide } from './ride-system.js';
import { headOut } from './convoy-seat-system.js';
import { crewIn, seating } from './seating.js';
import { PERISCOPE_BUTTONS, periscopeStatus } from './periscope-system.js';
import { SIGHT_BUTTONS, sightStatus } from './sight-system.js';
import { firingStatus } from './firing-system.js';
import { ammoRack, ammoStatus, loadingStatus, setAmmoRack, startLoading } from './loading-system.js';
import { audioStatus, playEachSound, playSoundTour } from './tank-audio-system.js';
import { hideLeverTest, showLeverTest } from './lever-system.js';
import { hideMechanismBench, showMechanismBench } from './mechanism-bench-system.js';
import { openReplay } from './replay-system.js';
import { startScreen } from './start-screen-system.js';
import { goToMap, mapShown, mapStatus, mapSwitching, stopModesNow } from './map-system.js';
import { DEFAULT_MAP, MAPS } from '../sim/maps/map-list.js';
import { benchScenes, benchStatus, startBench } from './perf-hud-system.js';
import { BENCH_RUN_S, BENCH_SETTLE_S } from '../perf/bench.js';
import { crewCallStatus, sendCrewCall } from './crew-bot-system.js';
import type { CrewCall } from '../sim/crew-bot.js';
import { AMMO_KINDS, RACK_CHOICES } from '../sim/ammo.js';
import { stepVolume, volumeAt, volumeText } from '../sim/volume.js';
import {
  chooseTrainingSetting,
  LESSON_BUTTON_IDS,
  shownLesson,
  skipStep,
  startLesson,
  startNextLesson,
  stopLesson,
  trainingChoice,
  trainingStatus,
  trainingWantsCalls,
  yourTankLine,
} from './training-system.js';
import { WEATHER, WEATHER_PICKS, type WeatherPick, weatherNow } from '../sim/weather.js';
import { chooseWeather } from './weather-system.js';

/** The range's anti-tank gun's board (src/sim/range.ts RANGE_TARGETS, the 250 m one): the Combat tab's Ready on the gun lays on it, a soft target for HE's blast. */
const GUN_TARGET = 1;

/** The Calls section's buttons: `call-<call>`. */
const CALL_BUTTONS: readonly CrewCall[] = [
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

/** Where the menu stands in VR when opened: ahead of the head and a little below the eyes, m. */
const DISTANCE = 1.3;
const DROP = 0.2;

/** The ring round the coat colour in effect, and round the others. */
const SWATCH_ON = '#1d1d1d';
const SWATCH_OFF = 'rgba(0, 0, 0, 0)';

/**
 * A row of choice buttons in the menu (`row-<id>-0` to `-3` in
 * public/ui/menu.uikitml): its choices, the one in effect, and what picking
 * one does.
 */
interface ChoiceRow {
  id: string;
  label: string;
  options: readonly (readonly [value: string, label: string])[];
  current: () => string;
  choose: (value: string) => void;
}

const yesNo = (on: boolean) => (on ? '1' : '0');

/** Capture the flag's practice shortcuts and match lengths, as the Missions tab's buttons (F5.22). */
const CTF_PRACTICES: readonly CtfPractice[] = ['their-flag', 'carrying', 'defend'];
const CTF_LENGTHS: readonly CtfLength[] = ['short', 'standard', 'long'];

/** The rows of choice buttons: the crew's, standing or seated play, the live settings, then Practice's. */
const CHOICE_ROWS: readonly ChoiceRow[] = [
  {
    id: 'mic',
    label: 'My microphone',
    options: [
      ['0', 'On'],
      ['1', 'Muted'],
    ],
    current: () => yesNo(crewControls.micMuted),
    choose: (value) => {
      if ((value === '1') !== crewControls.micMuted) {
        crewControls.toggleMute();
      }
    },
  },
  {
    id: 'crew',
    label: "Crewmate's voice",
    options: [
      ['0', 'On'],
      ['1', 'Muted'],
    ],
    current: () => yesNo(crewControls.crewMuted),
    choose: (value) => crewControls.setCrewMuted(value === '1'),
  },
  {
    id: 'seated',
    label: 'Playing',
    options: [
      ['0', 'Standing'],
      ['1', 'Seated'],
    ],
    current: () => yesNo(body.choice.seated),
    choose: (value) => chooseBody({ raise: body.choice.raise, seated: value === '1' }),
  },
  // Spike S2's options, shown only while riding (docs/spikes/s2-riding.md).
  {
    id: 'ride-vignette',
    label: 'Vignette',
    options: [
      ['1', 'On'],
      ['0', 'Off'],
    ],
    current: () => yesNo(ride.vignette),
    choose: (value) => setRideOption('vignette', value === '1'),
  },
  {
    id: 'ride-cabin',
    label: 'Cabin',
    options: [
      ['open', 'Open top'],
      ['closed', 'Closed'],
    ],
    current: () => ride.cabin,
    choose: (value) => setRideOption('cabin', value as typeof ride.cabin),
  },
  {
    id: 'ride-tank',
    label: 'Driven by',
    options: [
      ['route', 'Crewmate'],
      ['stick', 'Left stick'],
      ['parked', 'Parked'],
    ],
    current: () => ride.tank,
    choose: (value) => setRideOption('tank', value as typeof ride.tank),
  },
  {
    id: 'ride-turret',
    label: 'Turret',
    options: [
      ['scan', 'Crewmate'],
      ['stick', 'Right stick'],
      ['still', 'Still'],
    ],
    current: () => ride.turret,
    choose: (value) => setRideOption('turret', value as typeof ride.turret),
  },
  ...LIVE_ITEMS.map((item): ChoiceRow => ({
    id: item.key,
    label: item.label,
    options: item.options,
    current: () => item.current(settings),
    choose: (value) => changeSetting(item, value),
  })),
  {
    // Practice → Maps (F5.13): drive any map freely, the tank at its start; a mode's own buttons go to its map themselves.
    id: 'map',
    label: 'Map',
    // Each map's short name or first word, so they fit three to a line ("Training" for the Training area, "Farms" for Two Farms).
    options: MAPS.map((m) => [m.id, m.short ?? m.name.split(' ')[0]] as const),
    current: () => mapShown(),
    choose: (value) => {
      stopRide();
      goToMap(value);
    },
  },
  {
    // Practice → Weather (F5.11, docs/weather.md): the conditions at once, for both, to compare them; HQ's briefings pick them for a game.
    id: 'weather',
    label: 'Weather',
    options: WEATHER_PICKS.map((p) => [p, p === 'random' ? 'Random' : WEATHER[p].label] as const),
    current: () => weatherNow(),
    choose: (value) => chooseWeather(value as WeatherPick, true),
  },
];

/** What the Swap seats button says: an ask waiting for the crewmate, one waiting for this player, or neither. */
const SWAP_LABELS: Record<typeof seating.swap, string> = { none: 'Swap seats', asked: 'Asked...', offered: 'Agree to swap' };

/** What a ray's (or the mouse's) pointer event on a volume slider's track carries (@pmndrs/pointer-events). */
interface TrackPointerEvent {
  readonly pointerId: number;
  /** Where it hit, in the world. */
  readonly point: Vector3;
  readonly target?: { setPointerCapture?: (pointerId: number) => void } | null;
  stopPropagation?: () => void;
}

/** The Practice page's status lines, `menu-<name>-status`, shown only with news. */
const PRACTICE_NEWS = ['map', 'loading', 'run', 'course', 'race'] as const;

/**
 * Situations the Practice tab had buttons for until John's cut (2026-12-01,
 * docs/menu-pointer.md): a seat is taken from You → Swap seats, the gun
 * laid and loaded from the gunner's seat by hand, the range tried with
 * Range run or Ready to fire. The browser tests still use them to get
 * somewhere quickly, so they stay as `window.__practice`, doing what the
 * buttons did.
 */
interface PracticeShortcuts {
  /** The driver's seat, with the sign saying how to drive. */
  drive(): void;
  /** The tank parked on the range road short of the middle target. */
  upTheRange(): void;
  /** The firing lamp (F2.5) from the driver's seat, laid and loaded. */
  driversLamp(): void;
  /** The gunner's seat, the engine started, the sign saying how to lay. */
  gunner(): void;
  turretForward(): void;
  /** The convoy position (F2.8). */
  headOut(): void;
  /** The compasses (F2.9): an order to steer a new course. */
  steerACourse(): void;
  /** The driver's turret dial (F2.3): the driver's seat, the turret to 3 o'clock. */
  turretToThree(): void;
  /** The gunner's seat, every shell in the rack, the breech open, the stats cleared. */
  loadAndFire(): void;
  /** Straight into `seat` (in a crew, an ask the host decides). */
  sitIn(seat: string): void;
}

/** The Benchmark row's line before a run (docs/perf-tools.md). */
const BENCH_HINT = `Measures ${BENCH_RUN_S} s after ${BENCH_SETTLE_S} s to settle; the result shows on the wrist HUD.`;

/** Whether the game menu is open, for the systems that stand aside while it is. */
export const gameMenu = { open: false };

interface GameMenuDebug {
  readonly open: boolean;
  /** The tab showing. */
  readonly tab: MenuTab;
  toggle(open?: boolean): void;
  /** Show tab `id`, as pressing it would. */
  showTab(id: string): void;
  click(id: string): boolean;
  text(id: string): string | undefined;
  shown(id: string): boolean;
  /** Whether choice button or swatch `id` shows as the one in effect. */
  selected(id: string): boolean;
  /** Set volume slider `key` (Master is `sound`) to `level`, 0 to 1, as touching its track there would. */
  slide(key: string, level: number): boolean;
  position(): number[];
}

/**
 * The game menu, opened and closed with Y on the left controller (the menu
 * button, ≡, does it too where the browser passes it on; SteamVR and others
 * often keep it), or M or the panel's Game menu button on the flat page.
 * Nothing pauses while it is open. It stands in front of the player where
 * they were looking when they opened it. Its settings are grouped into tabs
 * down its left side (MENU_TABS in src/game-flow.ts), one page showing at a
 * time; it opens on the tab picked last. Every setting shows all its
 * choices, the one in effect highlighted, so one press picks any of them:
 *
 * - Crew (the tab shows only in a crew): the crew's state, this player's
 *   microphone on or muted, the crewmate's voice on or muted (for this
 *   player only), and calls for the crewmate's seat;
 * - You: coat colour as swatches, seated or standing play, eye height in
 *   5 cm steps either side of the seat's eye point, back in their seat
 *   (facing forward, with their eyes where the seat puts them), swap seats
 *   (in a crew, once the crewmate agrees) and calibrate again;
 * - Comfort (F1.14): the vignette's strength and reduced bumps
 *   (live settings), I feel queasy (a row in the play-test stats), and
 *   saving or clearing the stats CSV;
 * - Sound and view: the volume sliders, Master, Engine, Effects and
 *   Commander (VOLUME_ITEMS, src/sim/volume.ts), then the settings that
 *   apply straight away (LIVE_ITEMS, src/live-settings.ts), all kept in
 *   this browser;
 * - Tank: driving (not while riding: who drives and how fast, and the
 *   gearbox, F1.16), the range, and riding (only
 *   while riding the tank, spike S2: the ride's options);
 * - Practice: shortcuts straight to a situation to test (any map, the
 *   tank back at its start, the commander's map, a range run or ready to
 *   fire on a target, the biathlon course, its obstacles and its race),
 *   with status lines at its foot that show only with news; seats are
 *   taken from You (the cut shortcuts live on as `window.__practice`);
 * - Sights: the gunsight's and the periscope's shortcuts and render choices;
 * - Test rigs: ride the tank (spike S2), the lever test, the mechanism kit and the tank's sounds;
 * - Back to HQ (the front menu, src/systems/start-screen-system.ts; the crew stays) and Exit VR.
 *
 * Since HQ (docs/game-menu.md) this is the Dev menu: every option, for testing.
 */
export class GameMenuSystem extends createSystem({}) {
  private ui: PanelUi | null = null;
  private open = false;
  /** The tab picked last; the one showing is `menuTab` of it (Crew's falls back out of a crew). */
  private wantedTab: MenuTab = FIRST_MENU_TAB;
  private tab: MenuTab = FIRST_MENU_TAB;
  private statusAt = 0;
  private selected = new Map<string, boolean>();
  /** The seat and swap the menu last showed, so it redraws when the host moves this player or the crewmate asks. */
  private shownSeat = seating.mine;
  private shownSwap = seating.swap;
  private shownEye = Number.NaN;
  /** The seat system's placements the menu last stood in front of (`seating.placements`). */
  private shownPlacements = seating.placements;
  /** Each volume slider's fill as last drawn, percent. */
  private shownFill = new Map<string, number>();
  /** Where a ray touched a volume slider's track, in the track's own frame. */
  private trackPoint = new Vector3();

  init(): void {
    const asset = this.world.getSceneObject<UIKitMLAsset>('menu-panel');
    const entity = this.world.getSceneEntity('menu-panel');
    if (asset == null || entity == null) {
      console.warn('[Menu] no game menu in the scene');
      return;
    }
    const ui = new PanelUi(asset, entity, 'menu-root', this.cleanupFuncs);
    this.ui = ui;

    ui.on('menu-close', () => this.setOpen(false));
    const practice = {} as PracticeShortcuts;
    for (const tab of MENU_TABS) {
      ui.on(`tab-${tab}`, () => this.showTab(tab));
    }
    for (const row of CHOICE_ROWS) {
      ui.setText(`row-${row.id}-label`, row.label);
      // The map row has a button for each map (six since F5.21), three to a line; the rest MAX_OPTIONS.
      for (let i = 0; i < Math.max(MAX_OPTIONS, row.options.length); i++) {
        const option = row.options[i];
        ui.show(`row-${row.id}-${i}`, option !== undefined);
        if (option === undefined) {
          continue;
        }
        ui.setText(`row-${row.id}-${i}`, option[1]);
        ui.on(`row-${row.id}-${i}`, () => {
          if (row.current() !== option[0]) {
            row.choose(option[0]);
          }
          this.render();
        });
      }
    }
    for (const item of VOLUME_ITEMS) this.wireVolume(ui, item);
    CREW_COLORS.forEach((color, i) => {
      asset.getElementById(`coat-${i}-dot`)?.setProperties({ backgroundColor: `#${color.toString(16).padStart(6, '0')}` });
      ui.on(`coat-${i}`, () => {
        crewControls.setColor(i);
        this.render();
      });
    });
    const step = (direction: 1 | -1) => {
      chooseBody({
        raise: stepRaise(body.choice.raise, direction, EYE_RAISE_STEP, MAX_EYE_RAISE, MAX_EYE_DROP),
        seated: body.choice.seated,
      });
      this.render();
    };
    ui.on('height-down', () => step(-1));
    ui.on('height-up', () => step(1));
    ui.on('height-own', () => {
      chooseBody({ raise: 0, seated: body.choice.seated });
      this.render();
    });
    ui.on('menu-start', () => {
      this.setOpen(false);
      startScreen.show();
    });
    // HQ's and the field menu's Dev menu buttons open this menu.
    startScreen.openMenu = (tab) => {
      if (tab !== undefined) this.wantedTab = tab;
      this.setOpen(true);
      this.render();
    };
    ui.on('menu-reseat', () => {
      this.setOpen(false);
      stopRide();
      seating.reseat();
    });
    practice.drive = () => {
      this.setOpen(false);
      stopRide();
      startDriving();
    };
    ui.on('menu-drive-reset', () => {
      resetTank();
      this.render();
    });
    // Plain hedges (docs/hedge-gaps.md): the tank short of one on the training area, to push through in 2nd.
    ui.on('menu-hedge', () => {
      this.setOpen(false);
      stopRide();
      goToHedge();
    });
    // The benchmark (docs/perf-tools.md): each scene as its own button sets it up; the HUD shows the run and its result.
    benchScenes.set('range', {
      setup: () => {
        stopModesNow();
        goToMap(DEFAULT_MAP.id);
      },
      waiting: mapSwitching,
    });
    benchScenes.set('battle', { setup: () => startScenario(TROOP_SIZE), waiting: mapSwitching });
    benchScenes.set('flag', { setup: () => startCtf(), waiting: mapSwitching });
    for (const name of ['here', 'range', 'battle', 'flag']) {
      ui.on(`menu-bench-${name}`, () => {
        this.setOpen(false);
        stopRide();
        startBench(name);
      });
    }
    practice.upTheRange = () => {
      // Either seat gets something out of this, so it leaves the seats alone.
      this.setOpen(false);
      stopRide();
      goUpTheRange();
    };
    ui.on('menu-run-start', () => {
      // Out of a spike's ride; the run puts the tank back at the start and leaves the seats alone.
      this.setOpen(false);
      stopRide();
      startRun();
    });
    ui.on('menu-run-stop', () => {
      stopRun();
      this.render();
    });
    for (let i = 0; i < 3; i++) {
      ui.on(`menu-ready-${i}`, () => {
        this.setOpen(false);
        stopRide();
        readyToFire(i);
      });
    }
    practice.driversLamp = () => {
      // The firing lamp (F2.5): laid and loaded with the player in the driver's seat; alone, the gun fires by itself.
      this.setOpen(false);
      stopRide();
      watchTheLamp();
    };
    ui.on('menu-course-go', () => {
      this.setOpen(false);
      stopRide();
      goToCourse();
    });
    for (let k = 0; k < 2; k++) {
      ui.on(`menu-course-line-${k}`, () => {
        this.setOpen(false);
        stopRide();
        // With no race on, line practice there: the line's boards fall and fly their flags as in a race.
        practiseLine(k);
      });
    }
    for (const name of OBSTACLES) {
      // The driving challenge (F5.3d): parked short of one obstacle, engine running.
      ui.on(`menu-obstacle-${name}`, () => {
        this.setOpen(false);
        stopRide();
        goToObstacle(name);
      });
    }
    ui.on('menu-race-start', () => {
      // The biathlon race (F5.3b): the tank short of the course's start line; the seats stay.
      this.setOpen(false);
      stopRide();
      startRace();
    });
    ui.on('menu-race-stop', () => {
      stopRun();
      this.render();
    });
    ui.on('menu-race-finish', () => {
      // The race over now, assisted (docs/biathlon-results.md): the tank stops and the score board opens.
      this.setOpen(false);
      finishRace();
    });
    // The biathlon replay (docs/biathlon-replay.md): the last race this page recorded, or the crewmate's sample race.
    ui.on('menu-replay-last', () => {
      this.setOpen(false);
      openReplay('last');
    });
    ui.on('menu-replay-sample', () => {
      this.setOpen(false);
      openReplay('sample');
    });
    for (let k = 0; k < 2; k++) {
      ui.on(`menu-race-ready-${k}`, () => {
        this.setOpen(false);
        stopRide();
        readyAtLine(k);
      });
    }
    practice.gunner = () => {
      this.setOpen(false);
      stopRide();
      startGunning();
    };
    practice.turretForward = () => {
      turretForward();
      this.render();
    };
    practice.headOut = () => {
      // The convoy position (docs/convoy-seat.md): alone, into the driver's seat; the seat goes up, or down again.
      this.setOpen(false);
      stopRide();
      headOut();
    };
    practice.steerACourse = () => {
      // The compasses (F2.9): alone, into the driver's seat, with an order to steer a new course.
      this.setOpen(false);
      stopRide();
      steerACourse();
    };
    ui.on('menu-map', () => {
      // The map case (F2.10): alone, into the gunner's seat, told where the case hangs.
      this.setOpen(false);
      stopRide();
      readTheMap();
    });
    ui.on('menu-map-spot', () => {
      // Enemies seen on the map (F2.11): alone, the gunner's seat, the guns out holding their fire, gun A ahead.
      this.setOpen(false);
      stopRide();
      spotOnTheMap();
    });
    ui.on('menu-nav-start', () => {
      // The map-reading course (F2.12): five checkpoints only the map shows; alone, the driver's seat.
      this.setOpen(false);
      stopRide();
      startMapCourse();
    });
    ui.on('menu-nav-stop', () => {
      this.setOpen(false);
      stopMapCourse();
    });
    practice.turretToThree = () => {
      // The driver's turret dial (F2.3): alone, into the driver's seat, and the turret turns to 3 o'clock.
      this.setOpen(false);
      stopRide();
      turretToHour(3);
    };
    ui.on('menu-swap', () => {
      // Alone, straight into the other seat; in a crew, an ask (or the answer to theirs).
      stopRide();
      const seat = seating.mine;
      seating.ask(otherSeat(seating.mine));
      // Swapped at once (alone, or agreeing to the crewmate's ask): close the menu, as Back in my seat does. Left open it
      // stayed behind at the old seat, and the driver's accelerator ignores the trigger while the menu is open (John's
      // play-test, 1 December 2026: the trigger did nothing back in the driver's seat until Back in my seat).
      if (seating.mine !== seat) this.setOpen(false);
      this.render();
    });
    ui.on('menu-calibrate', () => {
      this.setOpen(false);
      stopRide();
      seating.reseat();
      body.calibrate();
    });
    ui.on('menu-ride-driver', () => {
      this.setOpen(false);
      startRide('driver');
    });
    ui.on('menu-ride-gunner', () => {
      this.setOpen(false);
      startRide('gunner');
    });
    ui.on('menu-ride-stop', () => {
      stopRide();
      this.render();
    });
    // The gunsight (F1.9) and the periscope (F1.6): going to them and laying the gun close the menu (to look); the render choices cycle and show it.
    for (const button of [...SIGHT_BUTTONS, ...PERISCOPE_BUTTONS]) {
      ui.on(button.id, () => {
        if (button.closes) {
          this.setOpen(false);
          stopRide();
        }
        button.press();
        this.render();
      });
    }
    // The Training tab (F4.5, docs/training.md): a lesson starts with the menu closed, to look at the board and the controls.
    for (const id of LESSON_BUTTON_IDS) {
      ui.on(id, () => {
        this.setOpen(false);
        startLesson(id.slice('menu-lesson-'.length));
      });
    }
    ui.on('menu-lesson-next', () => {
      this.setOpen(false);
      startNextLesson();
    });
    ui.on('menu-lesson-skip', () => {
      skipStep();
      this.render();
    });
    ui.on('menu-lesson-stop', () => {
      stopLesson();
      this.render();
    });
    for (let i = 0; i < MAX_OPTIONS; i++) {
      ui.on(`row-trainchoice-${i}`, () => {
        chooseTrainingSetting(i);
        this.render();
      });
    }
    for (const call of CALL_BUTTONS) {
      ui.on(`call-${call}`, () => {
        sendCrewCall(call);
        this.render();
      });
    }
    // The Combat tab (F3.1): the rack's rounds stay a choice in effect; Ready on the gun parks, lays on the 250 m gun and loads that round.
    for (const choice of RACK_CHOICES) {
      ui.on(`menu-rack-${choice}`, () => {
        setAmmoRack(choice);
        this.render();
      });
    }
    for (const kind of AMMO_KINDS) {
      ui.on(`menu-ammo-ready-${kind}`, () => {
        this.setOpen(false);
        stopRide();
        readyToFire(GUN_TARGET, 'gunner', kind);
      });
    }
    // Engine heat (F3.7): the menu stays open, its line showing the coolant.
    for (const heat of ['hot', 'normal'] as const) {
      ui.on(`menu-heat-${heat}`, () => {
        setEngineHeat(heat);
        this.render();
      });
    }
    // Enemy guns (F3.2): Start and Meet close the menu, to drive at them.
    ui.on('menu-enemy-start', () => {
      this.setOpen(false);
      startEnemies(true);
    });
    ui.on('menu-enemy-stop', () => {
      startEnemies(false);
      this.render();
    });
    for (let i = 0; i < 3; i++) {
      ui.on(`menu-enemy-meet-${i}`, () => {
        this.setOpen(false);
        stopRide();
        meetGun(i);
      });
    }
    // Move (F5.7b): the guns dug in at other places, drawn afresh; the menu stays open for a Meet.
    ui.on('menu-enemy-move', () => {
      moveGunsNow();
      this.render();
    });
    // Enemy tanks (F3.3): the same.
    ui.on('menu-tanks-start', () => {
      this.setOpen(false);
      startEnemies(true, 'tanks');
    });
    ui.on('menu-tanks-stop', () => {
      startEnemies(false, 'tanks');
      this.render();
    });
    for (let j = 0; j < 2; j++) {
      ui.on(`menu-tanks-meet-${j}`, () => {
        this.setOpen(false);
        stopRide();
        meetTank(j);
      });
    }
    // Damage (F3.4): the menu stays open, its line saying what is damaged.
    ui.on('menu-damage-repair', () => {
      repairTank();
      this.render();
    });
    for (const kind of TEST_HITS) {
      ui.on(`menu-damage-${kind}`, () => {
        testHit(kind);
        this.render();
      });
    }
    // The Battle tab (F3.10): Start closes the menu, to drive; the tuning buttons leave it open, their line saying what differs.
    // Its status lines sit below every button: the scenario's grows to two lines once it runs and would otherwise move the buttons under a ray.
    ui.on('menu-battle-start', () => {
      this.setOpen(false);
      stopRide();
      startScenario();
    });
    ui.on('menu-battle-stop', () => {
      stopScenario();
      this.render();
    });
    // Advance with a troop (F5.19): Start and Contact close the menu, to fight; Stop and the allies' skill leave it open.
    ui.on('menu-troop-start', () => {
      this.setOpen(false);
      stopRide();
      startScenario(TROOP_SIZE);
    });
    ui.on('menu-troop-contact', () => {
      this.setOpen(false);
      stopRide();
      startScenario(TROOP_SIZE, true);
    });
    ui.on('menu-troop-stop', () => {
      stopScenario();
      this.render();
    });
    for (const skill of ALLY_SKILLS) {
      ui.on(`menu-skill-${skill}`, () => {
        setAllySkill(skill);
        this.render();
      });
    }
    // Skirmish (F5.20): Start and Contact close the menu, to fight (on Two Farms); Stop and the size leave it open.
    ui.on('menu-skirmish-start', () => {
      this.setOpen(false);
      stopRide();
      startSkirmish();
    });
    ui.on('menu-skirmish-contact', () => {
      this.setOpen(false);
      stopRide();
      startSkirmish(undefined, true);
    });
    ui.on('menu-skirmish-stop', () => {
      stopSkirmish();
      this.render();
    });
    for (const size of SKIRMISH.sizes) {
      ui.on(`menu-skirmish-size-${size}`, () => {
        setSkirmishSize(size);
        this.render();
      });
    }
    // Capture the flag (F5.22): Start and the practice shortcuts close the menu, to fight (on Two Farms); Stop and the settings leave it open.
    ui.on('menu-ctf-start', () => {
      this.setOpen(false);
      stopRide();
      startCtf();
    });
    ui.on('menu-ctf-stop', () => {
      stopCtf();
      this.render();
    });
    for (const practice of CTF_PRACTICES) {
      ui.on(`menu-ctf-practice-${practice}`, () => {
        this.setOpen(false);
        stopRide();
        startCtf(practice);
      });
    }
    for (const size of CTF.sizes) {
      ui.on(`menu-ctf-size-${size}`, () => {
        setCtfSetting({ size });
        this.render();
      });
    }
    for (const length of CTF_LENGTHS) {
      ui.on(`menu-ctf-length-${length}`, () => {
        setCtfSetting({ length });
        this.render();
      });
    }
    for (const on of [true, false]) {
      ui.on(`menu-ctf-guns-${on ? 'on' : 'off'}`, () => {
        setCtfSetting({ guns: on });
        this.render();
      });
      ui.on(`menu-ctf-reinforce-${on ? 'on' : 'off'}`, () => {
        setCtfSetting({ reinforce: on });
        this.render();
      });
      ui.on(`menu-ctf-remains-${on ? 'on' : 'off'}`, () => {
        setCtfSetting({ remains: on });
        this.render();
      });
    }
    for (const style of CTF_STYLES) {
      ui.on(`menu-ctf-style-${style}`, () => {
        setCtfSetting({ style });
        this.render();
      });
    }
    // The Missions tab (F5.8): Start and Ambush close the menu, to fight; the status line sits below the buttons.
    ui.on('menu-escort-start', () => {
      this.setOpen(false);
      stopRide();
      startEscort();
    });
    ui.on('menu-escort-ambush', () => {
      this.setOpen(false);
      stopRide();
      escortAmbush();
    });
    ui.on('menu-escort-stop', () => {
      stopEscort();
      this.render();
    });
    // The Missions tab (F5.9): Start and Hull down close the menu, to drive or look over the crest; Stop leaves it open.
    ui.on('menu-hill-start', () => {
      this.setOpen(false);
      stopRide();
      startHill();
    });
    // F2.12b: March starts the crew at SP, to cross the SL and pass the report points to the hill.
    ui.on('menu-hill-march', () => {
      this.setOpen(false);
      stopRide();
      startMarch('hill');
    });
    ui.on('menu-hill-stop', () => {
      if (marchStatus('hill') !== '') stopMarch();
      stopHill();
      this.render();
    });
    ui.on('menu-hill-hulldown', () => {
      this.setOpen(false);
      stopRide();
      hullDownPractice();
    });
    for (const row of TUNE_ROWS) {
      row.options.forEach(([value], i) => {
        ui.on(`menu-tune-${row.key.toLowerCase()}-${i}`, () => {
          setCombatTune(row.key, value);
          this.render();
        });
      });
    }
    ui.on('menu-tune-reset', () => {
      resetCombatTuning();
      this.render();
    });
    // The Missions tab (F5.10): Start closes the menu, to play; Stop leaves it open. Status lines below every button, as Battle's.
    ui.on('menu-ambush-start', () => {
      this.setOpen(false);
      stopRide();
      startMissionRun('ambush');
    });
    ui.on('menu-ambush-march', () => {
      this.setOpen(false);
      stopRide();
      startMarch('ambush');
    });
    ui.on('menu-ambush-stop', () => {
      if (marchStatus('ambush') !== '') stopMarch();
      stopMissionRun('ambush');
      this.render();
    });
    practice.loadAndFire = () => {
      this.setOpen(false);
      startLoading();
    };
    practice.sitIn = (seat) => {
      const want = parseSeat(seat, seating.mine);
      if (want === seating.mine) return;
      stopRide();
      const was = seating.mine;
      seating.ask(want);
      // Moved at once: close the menu, as You → Swap seats does.
      if (seating.mine !== was) this.setOpen(false);
      this.render();
    };
    (window as unknown as { __practice: PracticeShortcuts }).__practice = practice;
    ui.on('menu-audio-play', () => {
      // The menu stays open: the status line under it says whether sound is on.
      playEachSound();
      this.render();
    });
    ui.on('menu-audio-tour', () => {
      // The engine, tracks, traverse and handwheels put through their paces, half a minute, the menu still open.
      playSoundTour();
      this.render();
    });
    ui.on('menu-levers', () => {
      this.setOpen(false);
      showLeverTest();
    });
    ui.on('menu-levers-away', () => {
      this.setOpen(false);
      hideLeverTest();
    });
    ui.on('menu-bench', () => {
      this.setOpen(false);
      showMechanismBench();
    });
    ui.on('menu-bench-away', () => {
      this.setOpen(false);
      hideMechanismBench();
    });
    // Comfort and stats (F1.14): the menu stays open, its line says what happened.
    ui.on('menu-queasy', () => {
      markQueasy();
      this.render();
    });
    ui.on('menu-stats-save', () => {
      saveStatsCsv();
      this.render();
    });
    ui.on('menu-stats-clear', () => {
      clearStats();
      this.render();
    });
    ui.on('menu-exit', () => {
      this.setOpen(false);
      this.world.exitXR();
    });

    const onOpenEvent = () => this.setOpen(true);
    window.addEventListener(OPEN_MENU_EVENT, onOpenEvent);
    const onKey = (event: KeyboardEvent) => {
      if ((event.target as Element | null)?.closest?.('input, textarea, select') || event.repeat) {
        return;
      }
      if (event.key === 'm' || event.key === 'M') {
        this.setOpen(!this.open);
      } else if (event.key === 'Escape' && this.open) {
        this.setOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    this.cleanupFuncs.push(
      () => window.removeEventListener(OPEN_MENU_EVENT, onOpenEvent),
      () => window.removeEventListener('keydown', onKey),
      onCrewChange(() => this.render()),
      onSettingChange(() => this.render()),
      this.world.visibilityState.subscribe((visibility) => {
        const immersive = visibility !== VisibilityState.NonImmersive;
        ui.show('menu-exit', immersive);
        if (!immersive) {
          // Back on the flat page: a menu opened in VR closes with it.
          this.setOpen(false);
        }
      }),
    );
    ui.setVisible(false);
    this.render();

    const self = this;
    (window as unknown as { __gameMenu: GameMenuDebug }).__gameMenu = {
      get open() {
        return self.open;
      },
      get tab() {
        return self.tab;
      },
      toggle: (open) => this.setOpen(open ?? !this.open),
      showTab: (id) => this.showTab(parseMenuTab(id, this.wantedTab)),
      click: (id) => ui.click(id),
      text: (id) => ui.text(id),
      shown: (id) => ui.isShown(id),
      selected: (id) => this.selected.get(id) ?? false,
      slide: (key, level) => {
        const item = VOLUME_ITEMS.find((i) => i.key === key);
        if (item) this.setVolume(item, volumeAt(level));
        return item !== undefined;
      },
      position: () => ui.object.position.toArray(),
    };
  }

  update(_delta: number, time: number): void {
    if (seating.mine !== this.shownSeat || seating.swap !== this.shownSwap || !Object.is(body.calibratedEye, this.shownEye)) {
      this.shownSeat = seating.mine;
      this.shownSwap = seating.swap;
      this.shownEye = body.calibratedEye;
      this.render();
    }
    if (seating.placements !== this.shownPlacements) {
      this.shownPlacements = seating.placements;
      // The player was sat down afresh (another seat, the crewmate's swap, the headset's recentre) with the menu open:
      // it comes with them, in front of their eyes, rather than staying where they were. It runs after SeatSystem, so
      // the play space has already moved.
      if (this.open && this.world.visibilityState.peek() !== VisibilityState.NonImmersive) {
        this.ui?.place(this.player.head, DISTANCE, DROP);
      }
    }
    if (this.open && time > this.statusAt) {
      // The ride's clock and the tank's speed tick on while the menu is open.
      this.statusAt = time + 0.5;
      if (ride.active) {
        this.ui?.setText('menu-ride-status', rideStatus());
      } else {
        this.ui?.setText('menu-drive-status', driveStatus());
        this.ui?.setText('menu-range-status', rangeStatus());
      }
      this.ui?.setText('menu-loading-status', `${loadingStatus()}. ${firingStatus()}`);
      this.ui?.setText('menu-ammo-status', ammoStatus());
      this.ui?.setText('menu-heat-status', heatStatus());
      this.ui?.setText('menu-enemy-status', enemyStatus());
      this.ui?.setText('menu-tanks-status', enemyStatus('tanks'));
      this.ui?.setText('menu-damage-status', damageStatus());
      this.ui?.setText('menu-battle-status', scenarioStatus());
      this.ui?.setText('menu-troop-status', troopStatus());
      this.ui?.setText('menu-skirmish-status', skirmishStatus());
      this.ui?.setText('menu-ctf-status', ctfStatus());
      this.ui?.setText('menu-hill-status', marchStatus('hill') || hillStatus());
      this.ui?.setText('menu-tune-status', tuningStatus());
      this.ui?.setText('menu-escort-status', escortStatus());
      this.renderTuning();
      this.ui?.setText('menu-ambush-status', marchStatus('ambush') || ambushStatus());
      this.ui?.setText('menu-run-status', runStatus());
      this.renderTraining();
      this.ui?.setText('menu-map-status', mapStatus());
      this.ui?.setText('menu-bench-status', benchStatus() || BENCH_HINT);
      this.ui?.setText('menu-course-status', courseStatus());
      this.ui?.setText('menu-race-status', raceStatus());
      this.showPracticeNews();
      this.ui?.setText('menu-stats-status', statsStatus());
      this.ui?.setText('menu-audio-status', audioStatus());
      this.ui?.setText('menu-calls-status', crewCallStatus());
    }
    const left = this.input.xr.gamepads.left;
    if (left && (left.getButtonDown(InputComponent.Y_Button) || left.getButtonDown(InputComponent.Menu))) {
      // Y shuts this menu; with it shut, Y is HQ's field menu (docs/game-menu.md), or this menu with the `devmenu` setting.
      if (this.open || settings.devmenu) this.setOpen(!this.open);
      else startScreen.onY();
    } else if (this.input.xr.gamepads.right?.getButtonDown(InputComponent.B_Button)) {
      // B backs out of the menu, as it does elsewhere on the headset; with it shut, a page back on HQ.
      if (this.open) this.setOpen(false);
      else startScreen.onB();
    }
  }

  private setOpen(open: boolean): void {
    const ui = this.ui;
    if (ui == null || open === this.open) {
      return;
    }
    this.open = open;
    gameMenu.open = open;
    startScreen.devMenuOpen = open;
    if (open) {
      this.render();
      if (this.world.visibilityState.peek() !== VisibilityState.NonImmersive) {
        ui.place(this.player.head, DISTANCE, DROP);
      }
    }
    ui.setVisible(open);
    console.info(`[Menu] ${open ? 'opened' : 'closed'}`);
  }

  private render(): void {
    const ui = this.ui;
    if (ui == null) {
      return;
    }
    const c = crewControls;
    const crewLine = menuCrewLine(c.state, c.room, c.crewmate, settings.bot);
    // The Calls lesson (F4.5c) shows the Crew tab's Calls even alone, to practise them on.
    const callsLesson = trainingWantsCalls();
    // The AI crewmate aboard (docs/ai-crewmate.md) hears the Calls too.
    const callsTab = callsLesson || seating.ai;
    ui.show('menu-crew', crewLine !== '');
    ui.show('tab-crew', crewLine !== '' || callsTab);
    this.tab = menuTab(this.wantedTab, crewLine !== '' || callsTab);
    for (const tab of MENU_TABS) {
      ui.show(`page-${tab}`, tab === this.tab);
      this.select(`tab-${tab}`, tab === this.tab);
    }
    ui.setText('menu-crew-status', crewLine);
    // Calls go to the crewmate in the other seat: the gunner calls the driver, the driver the gunner.
    const calls = (c.state === 'connected' && !settings.bot) || callsTab;
    ui.show('menu-calls', calls);
    ui.show('row-calls-drive', seating.mine === 'gunner');
    ui.show('row-calls-turn', seating.mine === 'gunner');
    ui.show('row-calls-gun', seating.mine === 'driver');
    ui.show('row-calls-ammo', seating.mine === 'driver');
    ui.setText('menu-calls-status', crewCallStatus());
    // Mute is offered only while the microphone is open.
    const micNote = c.micError ? 'Unavailable' : !c.micOn ? 'Off (allow it on the page)' : '';
    ui.show('row-mic-note', micNote !== '');
    ui.setText('row-mic-note', micNote);
    for (const row of CHOICE_ROWS) {
      const current = row.current();
      row.options.forEach(([value], i) => {
        const id = `row-${row.id}-${i}`;
        ui.show(id, row.id !== 'mic' || micNote === '');
        this.select(id, value === current);
      });
    }
    for (const item of VOLUME_ITEMS) {
      const level = Number(item.current(settings));
      ui.setText(`vol-${item.key}-value`, volumeText(level));
      const fill = Math.round(level * 100);
      if (this.shownFill.get(item.key) !== fill) {
        this.shownFill.set(item.key, fill);
        ui.asset.getElementById(`vol-${item.key}-fill`)?.setProperties({ width: `${fill}%` });
      }
    }
    this.renderTraining();
    CREW_COLORS.forEach((_, i) => this.select(`coat-${i}`, i === c.color));
    ui.show('menu-drive', !ride.active);
    ui.setText('menu-drive-status', driveStatus());
    ui.show('menu-range', !ride.active);
    ui.setText('menu-range-status', rangeStatus());
    ui.setText('menu-loading-status', `${loadingStatus()}. ${firingStatus()}`);
    const rack = ammoRack();
    for (const choice of RACK_CHOICES) this.select(`menu-rack-${choice}`, choice === rack);
    ui.setText('menu-ammo-status', ammoStatus());
    ui.setText('menu-heat-status', heatStatus());
    ui.setText('menu-enemy-status', enemyStatus());
    ui.setText('menu-tanks-status', enemyStatus('tanks'));
    ui.setText('menu-damage-status', damageStatus());
    ui.setText('menu-battle-status', scenarioStatus());
    ui.setText('menu-battle-start', shownScenario().phase === 'on' && shownScenario().troop === 0 ? 'Restart' : 'Start');
    ui.setText('menu-troop-start', shownScenario().phase === 'on' && shownScenario().troop > 0 ? 'Restart' : 'Start');
    ui.setText('menu-troop-status', troopStatus());
    ui.setText('menu-skirmish-status', skirmishStatus());
    const skirmishOn = skirmishShown().phase === 'hold' || skirmishShown().phase === 'meet';
    ui.setText('menu-skirmish-start', skirmishOn ? 'Restart' : 'Start');
    ui.setText('menu-hill-status', marchStatus('hill') || hillStatus());
    ui.setText('menu-hill-start', shownHill().phase === 'on' ? 'Restart' : 'Start');
    ui.setText('menu-ctf-status', ctfStatus());
    ui.setText('menu-ctf-start', ctfShown().phase === 'on' ? 'Restart' : 'Start');
    const cs = ctfSettings();
    for (const size of CTF.sizes) this.select(`menu-ctf-size-${size}`, size === cs.size);
    for (const length of CTF_LENGTHS) this.select(`menu-ctf-length-${length}`, length === cs.length);
    this.select('menu-ctf-guns-on', cs.guns);
    this.select('menu-ctf-guns-off', !cs.guns);
    this.select('menu-ctf-reinforce-on', cs.reinforce);
    this.select('menu-ctf-reinforce-off', !cs.reinforce);
    this.select('menu-ctf-remains-on', cs.remains);
    this.select('menu-ctf-remains-off', !cs.remains);
    for (const style of CTF_STYLES) this.select(`menu-ctf-style-${style}`, style === cs.style);
    ui.setText('menu-tune-status', tuningStatus());
    ui.setText('menu-escort-status', escortStatus());
    ui.setText('menu-escort-start', shownEscort().phase === 'on' ? 'Restart' : 'Start');
    this.renderTuning();
    ui.setText('menu-ambush-status', marchStatus('ambush') || ambushStatus());
    ui.setText('menu-ambush-start', shownAmbush().phase === 'on' ? 'Restart' : 'Start');
    ui.setText('menu-run-status', runStatus());
    ui.setText('menu-map-status', mapStatus());
    ui.setText('menu-bench-status', benchStatus() || BENCH_HINT);
    const run = shownRun();
    ui.setText('menu-run-start', run.phase === 'running' && run.mode === 'range' ? 'Restart' : 'Start');
    ui.setText('menu-course-status', courseStatus());
    ui.setText('menu-race-status', raceStatus());
    ui.setText('menu-race-start', run.phase === 'running' && run.mode === 'biathlon' ? 'Restart' : 'Start');
    ui.setText('menu-stats-status', statsStatus());
    ui.setText('menu-audio-status', audioStatus());
    ui.show('menu-ride', ride.active);
    ui.show('menu-ride-stop', ride.active);
    ui.setText('menu-ride-status', rideStatus());
    for (const button of SIGHT_BUTTONS) {
      ui.setText(button.id, button.label());
    }
    ui.setText('menu-sight-status', sightStatus() || 'Lean in to the eyepiece to look');
    for (const button of PERISCOPE_BUTTONS) {
      ui.setText(button.id, button.label());
    }
    ui.setText(
      'menu-periscope-status',
      `${periscopeStatus()}. Sit up and lean in to its window to look; turn it with the crank on its right`,
    );
    ui.setText('height-value', raiseShown(body.choice.raise));
    this.select('height-own', body.choice.raise === 0);
    ui.setText('menu-swap', SWAP_LABELS[seating.swap]);
    this.select('menu-swap', seating.swap === 'offered');
    ui.setText('menu-calib-status', calibrationShown(body.calibratedEye));
  }

  /**
   * A volume slider (src/sim/volume.ts): − and + step by a tenth, and the
   * track sets the level where the ray (or the mouse) touches it, following
   * it while the trigger is held, as the Horizon kit's slider does: the
   * track's own frame runs from −0.5 at its left end to 0.5 at its right.
   */
  private wireVolume(ui: PanelUi, item: LiveItem): void {
    const level = () => Number(item.current(settings));
    ui.on(`vol-${item.key}-down`, () => this.setVolume(item, stepVolume(level(), -1)));
    ui.on(`vol-${item.key}-up`, () => this.setVolume(item, stepVolume(level(), 1)));
    const track = ui.asset.getElementById(`vol-${item.key}-track`);
    if (track == null) {
      console.warn(`[Menu] no slider for ${item.key}`);
      return;
    }
    pressables.set(track, `vol-${item.key}-track`);
    let held: number | undefined;
    const touch = (e: TrackPointerEvent) => {
      this.trackPoint.copy(e.point);
      track.worldToLocal(this.trackPoint);
      this.setVolume(item, volumeAt(this.trackPoint.x + 0.5));
      e.stopPropagation?.();
    };
    const down = (e: TrackPointerEvent) => {
      if (held !== undefined) return;
      held = e.pointerId;
      touch(e);
      e.target?.setPointerCapture?.(e.pointerId);
    };
    const move = (e: TrackPointerEvent) => {
      if (held !== undefined && held === e.pointerId) touch(e);
    };
    const up = () => {
      held = undefined;
    };
    const on = track.addEventListener.bind(track) as unknown as (type: string, listener: (e: TrackPointerEvent) => void) => void;
    const off = track.removeEventListener.bind(track) as unknown as (type: string, listener: (e: TrackPointerEvent) => void) => void;
    on('pointerdown', down);
    on('pointermove', move);
    on('pointerup', up);
    this.cleanupFuncs.push(
      () => off('pointerdown', down),
      () => off('pointermove', move),
      () => off('pointerup', up),
    );
  }

  /** Set volume `item` to `level` if that changes it, and redraw. */
  private setVolume(item: LiveItem, level: number): void {
    if (Number(item.current(settings)) !== level) {
      changeSetting(item, String(level));
    }
    this.render();
  }

  /** Show tab `tab`'s page, and keep it for the next time the menu opens. */
  private showTab(tab: MenuTab): void {
    this.wantedTab = tab;
    this.render();
  }

  /** Show choice `id` as the one in effect, or not. */
  /** The Battle tab's tuning buttons: the host's value in each row selected (F3.10). */
  /** Show only the Practice page's status lines with news (practiceStatusShown), at the foot of the page so rows above don't move. */
  private showPracticeNews(): void {
    const ui = this.ui;
    if (ui == null) return;
    const run = shownRun();
    const shown = practiceStatusShown({
      switchingMap: mapSwitching(),
      gunnerTaken: seating.mine === 'gunner' || crewIn('gunner'),
      run,
      map: mapShown(),
    });
    for (const name of PRACTICE_NEWS) ui.show(`menu-${name}-status`, shown[name]);
  }

  /** The Training page: the lesson on highlighted, its status, the setting it offers to choose, and the choices so far. */
  private renderTraining(): void {
    const ui = this.ui;
    if (ui == null) return;
    const on = shownLesson();
    for (const id of LESSON_BUTTON_IDS) this.select(id, id === `menu-lesson-${on}`);
    ui.setText('menu-training-status', trainingStatus());
    ui.setText('menu-training-tank', yourTankLine());
    const item = trainingChoice();
    ui.show('row-trainchoice', item !== null);
    if (item === null) return;
    ui.setText('row-trainchoice-label', `Your ${item.label.toLowerCase()}`);
    const current = item.current();
    for (let i = 0; i < MAX_OPTIONS; i++) {
      const option = item.options[i];
      ui.show(`row-trainchoice-${i}`, option !== undefined);
      if (option === undefined) continue;
      ui.setText(`row-trainchoice-${i}`, option[1]);
      this.select(`row-trainchoice-${i}`, option[0] === current);
    }
  }

  private renderTuning(): void {
    const skill = troopShown().skill;
    for (const s of ALLY_SKILLS) this.select(`menu-skill-${s}`, s === skill);
    const size = unitsSkirmishSize();
    for (const n of SKIRMISH.sizes) this.select(`menu-skirmish-size-${n}`, n === size);
    const tune = shownScenario().tune;
    for (const row of TUNE_ROWS) {
      row.options.forEach(([value], i) => this.select(`menu-tune-${row.key.toLowerCase()}-${i}`, tune[row.key] === value));
    }
  }

  private select(id: string, on: boolean): void {
    if (this.selected.get(id) === on) {
      return;
    }
    this.selected.set(id, on);
    const element = this.ui?.asset.getElementById(id);
    if (id.startsWith('coat-')) {
      element?.setProperties({ borderColor: on ? SWATCH_ON : SWATCH_OFF });
    } else {
      element?.setProperties({ variant: on ? 'primary' : 'secondary' } as never);
    }
  }
}
