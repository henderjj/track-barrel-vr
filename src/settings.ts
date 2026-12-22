import { clampEyeRaise } from './sim/body-height.js';
import { parseSeat, type SeatId } from './sim/cabin.js';
import { type Bumps, parseBumps, VIGNETTE_STRENGTHS } from './sim/comfort.js';
import { type EngineStart, parseEngineStart } from './sim/engine.js';
import { type GearboxMode, parseGearbox } from './sim/gearbox.js';
import { type OpenHatches, parseHatches } from './sim/interior.js';
import { DEFAULT_MAP, mapById } from './sim/maps/map-list.js';
import { MAP_NAVS, type MapNav } from './sim/navigator.js';
import { DEFAULT_TONE, parseTone, type Tone } from './sim/tone.js';
import { parseWeatherPick, type WeatherPick } from './sim/weather.js';

/**
 * Runtime settings, read once when the page loads: first the ones saved from
 * the in-game menu (src/live-settings.ts) and the page's start-up settings
 * (src/settings-menu.ts), then any in the
 * page URL on top, so a test build can still be tuned from the address bar
 * without a rebuild. Example: `?hz=72&hud=1&netlag=75`.
 */
export interface Settings {
  /** Requested XR frame rate; the nearest supported rate at or below is used. */
  hz: number;
  /** One shadow-casting directional light limited to the play area. */
  shadows: boolean;
  /** Fixed foveation, 0 (off) to 1 (maximum). */
  foveation: number;
  /** WebXR framebuffer scale; 1 is the browser default. */
  framebufferScale: number;
  /** Show the perf HUD from the start. */
  hud: boolean;
  /** Crew room code to join on load (four letters), or '' to stay solo. */
  room: string;
  /** Lobby base URL (ws:// or wss://); '' uses the build default. */
  lobby: string;
  /** Player name shown to the crewmate. */
  name: string;
  /** Simulated extra one-way latency on received packets, ms (testing only). */
  netLag: number;
  /** Simulated random extra delay on received packets, 0 to this many ms. */
  netJitter: number;
  /** Simulated loss of received pose packets, 0 to 1. */
  netLoss: number;
  /** Crewmate voice: 'plain' (the intercom, not positioned; the default since F1.12), 'spatial' (HRTF at their head) or 'off'. */
  voice: 'spatial' | 'plain' | 'off';
  /** Route spatial voice through a loopback peer connection so echo cancellation sees it. */
  voiceLoop: boolean;
  /** Tracked hands grip when the fingers' average curl falls below this (1 straight, about 0.4 a fist). */
  fist: number;
  /** Tracked hands grip when the thumb and index tips are closer than this, cm; 0 turns pinch-to-grip off. */
  pinch: number;
  /** A tag for this session (tester or variant) written into the perf log. */
  label: string;
  /**
   * This page plays as the practice crewmate, a bot that joins the crew as
   * the second player so one person can test the two-player parts.
   */
  bot: boolean;
  /**
   * Playing alone, the AI crewmate sits in the other seat and does its job
   * on this page (docs/ai-crewmate.md): `aicrew=1`, or the game menu's You
   * tab. Off leaves the other seat empty, as before. A crew that joins takes
   * its place.
   */
  aicrew: boolean;
  /**
   * Y opens the Dev menu (the old tabbed menu) instead of the field menu
   * (docs/game-menu.md): `devmenu=1`, or the Dev menu's Test rigs tab. Off
   * for players; the browser tests turn it on.
   */
  devmenu: boolean;
  /** How far to raise (+) or drop (-) the player's eyes from their seat's eye point, m (src/sim/body-height.ts). */
  raise: number;
  /** Playing seated (the default) or standing: either way the eyes land on the seat's eye point; it changes what calibration asks. */
  seated: boolean;
  /** The seat a player starts in when playing alone or starting a crew (a guest is given the other one), src/sim/cabin.ts. */
  seat: SeatId;
  /**
   * Draw the drive's ground (F1.4). `ground=0` hides it, for the network
   * test: its software renderer slows to about half the frame rate drawing
   * the ground's triangles, too few frames for the motion checks.
   */
  ground: boolean;
  /**
   * The test range's fog (F1.7, src/sim/range.ts). `fog=0` turns it off at
   * load; the game menu's Range section turns it off at once.
   */
  fog: boolean;
  /**
   * Master volume (src/sim/volume.ts, docs/volume.md), 0 off to 1 full: every
   * game sound, the tank and the commander. Its key is `sound` because it
   * began as the Tank sounds setting, so a choice saved then still holds.
   * The game menu's Sound and view tab changes it at once, with a slider.
   */
  sound: number;
  /** Engine volume, 0 to 1: the engine and gearbox (src/sim/volume.ts). Sound and view tab. */
  enginevol: number;
  /** Effects volume, 0 to 1: the tracks, the gun and the rest of the tank (src/sim/volume.ts). Sound and view tab. */
  effectsvol: number;
  /**
   * The commander's voice over the intercom (docs/commander-voice.md), 0
   * off to 1 full, under Master. The game menu's Sound and view tab changes it at once.
   */
  commander: number;
  /**
   * How dark the comfort vignette gets at its strongest while the tank
   * moves (F1.14, src/sim/comfort.ts): 0 off, 0.3 light, 0.5 normal (the
   * default), 0.8 strong. The game menu's Comfort section changes it at once.
   */
  vignette: number;
  /**
   * Reduced bumps (F1.14): 'reduced' asks for the hull to take less of the
   * ground's tilt, more slowly; the tank rides reduced if either player
   * asks. 'full' (the default) is every bump within the comfort caps.
   */
  bumps: Bumps;
  /**
   * How this player drives the tank's gearbox (F1.16, src/sim/gearbox.ts):
   * 'auto' (the default; tillers push to drive), 'stick' (the right stick
   * changes gear) or 'clutch' (the left trigger is the clutch). With 'stick'
   * and 'clutch' the right trigger is the accelerator and the tillers are
   * brakes. The game menu's Driving section changes it at once.
   */
  gearbox: GearboxMode;
  /**
   * How much of the engine's start-up this player does as the driver
   * (F1.17, src/sim/engine.ts): 'running' (the engine is already running),
   * 'starter' (the default; hold the starter button) or 'full' (battery,
   * ignition, choke, hand throttle and starter, then a warm-up). The game
   * menu's Driving section changes it at once.
   */
  engine: EngineStart;
  /**
   * The cabin's look (src/sim/interior.ts's CabinLook): which hatches stand
   * open ('both', 'driver', 'gunner' or 'none', the default); the ambient
   * light inside times `cabin` (0.5 the default); the dome lamps times
   * `lamps` (0 off, 1 the default). The defaults are the look John picked at
   * his headset check of 2026-10-31. The game menu's Sound and view tab
   * changes them at once.
   */
  hatches: OpenHatches;
  cabin: number;
  lamps: number;
  /**
   * Draw the cabin's baked shading (docs/cabin-bake.md): its corners and
   * crevices darkened and its lights' shadows (on, the default) or not, for
   * comparing. The game menu's Sound and view tab changes it at once.
   */
  bake: boolean;
  /**
   * The callout card in each seat (F2.6, src/sim/callout-card.ts): shown
   * (the default) or hidden. The game menu's Sound and view tab changes it
   * at once.
   */
  card: boolean;
  /**
   * The hull direction mark in the gunsight and the gunner's periscope
   * (F2.4, src/sim/hull-direction.ts): shown (the default) or hidden. The
   * game menu's Sights tab changes it at once.
   */
  hullmark: boolean;
  /** The sun (docs/sun.md): one directional light outside, the sky's light turned down beside it. On by default; Off draws the sky's light alone, as before. */
  sun: boolean;
  /** Soft blob shadows under the tanks, trucks and guns (docs/sun.md). On by default. */
  blobs: boolean;
  /** The tone mapper (F6.2, docs/effects.md#tone-mapping, src/sim/tone.ts): `neutral` by default; `off` draws as before F6.2. */
  tone: Tone;
  /** The battle effects (F6.2, docs/effects.md): dust, gun smoke, what shells throw up. On by default. */
  effects: boolean;
  /**
   * How the commander's map orders are measured (docs/navigator.md, John
   * 2026-12-01): `easy` (the default), one touch on the goal, measured from
   * where the tank really is; `real`, two touches, the fix then the goal,
   * measured between them. The game menu's Tank tab changes it at once.
   */
  mapnav: MapNav;
  /**
   * Pop-ups (F6.5, docs/crew-board.md): news of the fight and the drills
   * (hits, enemies firing, a thrown track) goes on the crew board in each
   * seat; with this on it also floats in front of the player as it used to.
   * Off by default. The game menu's Sound and view tab changes it at once.
   */
  popups: boolean;
  /**
   * The biathlon's harder shooting (docs/biathlon-race.md): each race picks
   * its firing lines' ranges afresh (the default); `boardranges=0` keeps
   * them at LINE_RANGES (400 and 550 m), for the tests.
   */
  boardRanges: boolean;
  /**
   * The gun's scatter (src/sim/ballistics.ts SCATTER): on by default;
   * `scatter=0` fires every round exactly along the bore, for the tests.
   */
  scatter: boolean;
  /**
   * The parking brake at the start (F1.18): on by default, as a parked
   * tank is found (John, 4 December 2026); `brake=0` starts with it off,
   * for the browser tests that drive at once.
   */
  brake: boolean;
  /**
   * The map to start on (F5.12, docs/map-framework.md): `map=<id>`, for
   * development and the browser tests; an id no map has starts on the
   * training area. Only the training area so far: F5.13 builds any other
   * map's ground when it is chosen.
   */
  map: string;
  /**
   * The weather to start in (F5.11, docs/weather.md): `weather=night` and
   * the like, for development, screenshots and the browser tests (never
   * saved). Clear by default; HQ's briefings pick it for each game after that.
   */
  weather: WeatherPick;
  /**
   * Random parts of a game (F5.7, docs/weather.md): on by default; `random=0`
   * turns them off for the tests, so a Random weather pick is Clear.
   */
  random: boolean;
}

export const DEFAULT_SETTINGS: Settings = {
  hz: 90,
  shadows: false,
  foveation: 1,
  framebufferScale: 1,
  hud: true,
  room: '',
  lobby: '',
  name: '',
  netLag: 0,
  netJitter: 0,
  netLoss: 0,
  voice: 'plain',
  voiceLoop: false,
  fist: 0.6,
  pinch: 2,
  label: '',
  bot: false,
  aicrew: false,
  devmenu: false,
  raise: 0,
  seated: true,
  seat: 'driver',
  ground: true,
  fog: true,
  sound: 1,
  enginevol: 1,
  effectsvol: 1,
  commander: 1,
  vignette: VIGNETTE_STRENGTHS.normal,
  bumps: 'full',
  gearbox: 'auto',
  engine: 'starter',
  hatches: 'none',
  cabin: 0.5,
  lamps: 1,
  bake: true,
  card: true,
  hullmark: true,
  sun: true,
  blobs: true,
  tone: DEFAULT_TONE,
  effects: true,
  mapnav: 'easy',
  popups: false,
  boardRanges: true,
  scatter: true,
  brake: true,
  map: DEFAULT_MAP.id,
  weather: 'clear',
  random: true,
};

function num(params: URLSearchParams, key: string, fallback: number, min: number, max: number): number {
  const raw = params.get(key);
  if (raw === null || raw.trim() === '') {
    return fallback;
  }
  const value = Number(raw);
  return Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback;
}

function bool(params: URLSearchParams, key: string, fallback: boolean): boolean {
  const raw = params.get(key);
  if (raw === null) {
    return fallback;
  }
  return raw === '1' || raw === 'true' || raw === 'on' || raw === '';
}

function voiceMode(raw: string | null, fallback: Settings['voice']): Settings['voice'] {
  return raw === 'spatial' || raw === 'plain' || raw === 'off' ? raw : fallback;
}

export function parseSettings(search: string): Settings {
  const params = new URLSearchParams(search);
  const d = DEFAULT_SETTINGS;
  return {
    hz: num(params, 'hz', d.hz, 60, 120),
    shadows: bool(params, 'shadows', d.shadows),
    foveation: num(params, 'foveation', d.foveation, 0, 1),
    framebufferScale: num(params, 'fbscale', d.framebufferScale, 0.5, 1.5),
    hud: bool(params, 'hud', d.hud),
    room: params.get('room') ?? d.room,
    lobby: params.get('lobby') ?? d.lobby,
    name: (params.get('name') ?? d.name).slice(0, 24),
    netLag: num(params, 'netlag', d.netLag, 0, 2000),
    netJitter: num(params, 'netjitter', d.netJitter, 0, 1000),
    netLoss: num(params, 'netloss', d.netLoss, 0, 1),
    voice: voiceMode(params.get('voice'), d.voice),
    voiceLoop: bool(params, 'voiceloop', d.voiceLoop),
    fist: num(params, 'fist', d.fist, 0.2, 0.95),
    pinch: num(params, 'pinch', d.pinch, 0, 6),
    label: (params.get('label') ?? d.label).slice(0, 40),
    bot: bool(params, 'bot', d.bot),
    aicrew: bool(params, 'aicrew', d.aicrew),
    devmenu: bool(params, 'devmenu', d.devmenu),
    raise: clampEyeRaise(num(params, 'raise', d.raise, -1, 1)),
    seated: bool(params, 'seated', d.seated),
    seat: parseSeat(params.get('seat'), d.seat),
    ground: bool(params, 'ground', d.ground),
    fog: bool(params, 'fog', d.fog),
    sound: num(params, 'sound', d.sound, 0, 1),
    enginevol: num(params, 'enginevol', d.enginevol, 0, 1),
    effectsvol: num(params, 'effectsvol', d.effectsvol, 0, 1),
    commander: num(params, 'commander', d.commander, 0, 1),
    vignette: num(params, 'vignette', d.vignette, 0, 1),
    bumps: parseBumps(params.get('bumps'), d.bumps),
    gearbox: parseGearbox(params.get('gearbox'), d.gearbox),
    engine: parseEngineStart(params.get('engine'), d.engine),
    hatches: parseHatches(params.get('hatches'), d.hatches),
    cabin: num(params, 'cabin', d.cabin, 0.1, 8),
    lamps: num(params, 'lamps', d.lamps, 0, 4),
    bake: bool(params, 'bake', d.bake),
    card: bool(params, 'card', d.card),
    hullmark: bool(params, 'hullmark', d.hullmark),
    sun: bool(params, 'sun', d.sun),
    blobs: bool(params, 'blobs', d.blobs),
    tone: parseTone(params.get('tone'), d.tone),
    effects: bool(params, 'effects', d.effects),
    mapnav: (MAP_NAVS as readonly string[]).includes(params.get('mapnav') ?? '') ? (params.get('mapnav') as MapNav) : d.mapnav,
    popups: bool(params, 'popups', d.popups),
    boardRanges: bool(params, 'boardranges', d.boardRanges),
    scatter: bool(params, 'scatter', d.scatter),
    brake: bool(params, 'brake', d.brake),
    map: mapById(params.get('map') ?? '')?.id ?? d.map,
    weather: parseWeatherPick(params.get('weather'), d.weather),
    random: bool(params, 'random', d.random),
  };
}

/** Where the Settings menu keeps its choices, as a URL query string. */
export const SAVED_SETTINGS_KEY = 'track-barrel.settings';

/** The saved settings with the URL's on top, as one query string. */
export function mergeSettings(saved: string, search: string): string {
  const params = new URLSearchParams(saved);
  new URLSearchParams(search).forEach((value, key) => params.set(key, value));
  return params.toString();
}

/**
 * Keep settings chosen while playing (null drops one, back to its default)
 * for the next load, as the Settings menu would. The URL still wins.
 */
export function saveSettings(changes: Readonly<Record<string, string | null>>): void {
  try {
    const params = new URLSearchParams(savedSettings());
    for (const [key, value] of Object.entries(changes)) {
      if (value === null) {
        params.delete(key);
      } else {
        params.set(key, value);
      }
    }
    localStorage.setItem(SAVED_SETTINGS_KEY, params.toString());
  } catch {
    // Private browsing: the choice lasts until the page is closed.
  }
}

function savedSettings(): string {
  try {
    return localStorage.getItem(SAVED_SETTINGS_KEY) ?? '';
  } catch {
    return '';
  }
}

export const settings: Settings =
  typeof location === 'undefined' ? DEFAULT_SETTINGS : parseSettings(mergeSettings(savedSettings(), location.search));
