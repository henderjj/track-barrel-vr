import { createSystem } from '@iwsdk/core';
import { settings } from '../settings.js';
import { activeMap } from '../sim/maps/active-map.js';
import { sightLimit } from '../sim/range.js';
import {
  onWeatherChange,
  parseWeather,
  parseWeatherPick,
  resolveWeather,
  useWeather,
  type Weather,
  WEATHER,
  type WeatherPick,
  lookNow,
  weatherNow,
} from '../sim/weather.js';
import { netLink } from './net-system.js';
import { reticleInk, setReticleInk } from './scope-lens.js';

/** Where HQ keeps the Weather pick between visits (the page itself always opens on a clear day, or the URL's `weather`). */
export const WEATHER_PICK_KEY = 'track-barrel.weather-pick';

function savedPick(): WeatherPick {
  try {
    return parseWeatherPick(localStorage.getItem(WEATHER_PICK_KEY), 'clear');
  } catch {
    return 'clear';
  }
}

/** The pick HQ's briefings and the dev menu show: the host's, which the guest is told. */
let pick: WeatherPick = settings.weather !== 'clear' ? settings.weather : savedPick();
let active: WeatherSystem | null = null;

/** The briefing's Weather pick in effect (the host's). */
export function weatherPick(): WeatherPick {
  return pick;
}

/**
 * Pick the weather for the games to come (HQ's Weather row): the host keeps
 * it and tells the guest; a guest's press asks the host. With `now` (the
 * dev menu's row) it comes in at once, Random drawn now; otherwise as the
 * next game starts (weatherForGame).
 */
export function chooseWeather(value: WeatherPick, now = false): void {
  if (netLink.connected && !netLink.isHost) {
    netLink.sendEvent({ t: 'weather-ask', p: value, now } as { t: string });
    return;
  }
  setPick(value);
  if (now) applyWeather(resolveWeather(value, Math.random(), settings.random));
  else active?.send();
}

/**
 * A game starts (HQ's MOUNT UP, Start again): the host draws its weather
 * from the pick (Random a new draw each game), or puts `only` on (a lesson
 * is always clear), and tells the guest. A guest does nothing: the host's
 * word comes.
 */
export function weatherForGame(only?: Weather): void {
  if (netLink.connected && !netLink.isHost) return;
  applyWeather(only ?? resolveWeather(pick, Math.random(), settings.random));
}

function setPick(value: WeatherPick): void {
  if (value === pick) return;
  pick = value;
  // Kept for the next visit's briefings.
  try {
    localStorage.setItem(WEATHER_PICK_KEY, value);
  } catch {
    // Private browsing: forgotten.
  }
}

/** Put `w` on here and, on the host, tell the guest. */
function applyWeather(w: Weather): void {
  if (w !== weatherNow()) console.info(`[Weather] ${w}`);
  useWeather(w);
  active?.send();
}

interface WeatherDebug {
  state(): {
    now: Weather;
    pick: WeatherPick;
    sight: number;
    flashSight: number;
    spot: number;
    fog: { color: number; near: number; far: number };
    sightLimit: number;
    sun: { color: number; intensity: number; sky: number };
    /** The sights' reticle ink, linear RGB. */
    ink: number[];
    sent: number;
    received: number;
  };
  /** Put a condition on at once (the host's, sent to the guest), as the dev menu's row does. */
  set(w: Weather): void;
  pick(value: WeatherPick): void;
  /** A game's start: the pick drawn. */
  forGame(): void;
}

/**
 * Weather and the time of day (F5.7, F5.11; docs/weather.md). The host
 * decides the condition and sends it as the `weather` event {w, p} (the
 * condition, and the pick HQ shows), at once to a guest who joins; a
 * guest's pick is a `weather-ask` {p, now}. The drawing follows by itself:
 * MapSystem's sky, RangeSystem's fog, SunSystem's sun and blob shadows,
 * CabinLightSystem's daylight and SightSystem's reticle each listen with
 * onWeatherChange, and the AI crews' spotting reads it (src/sim/weather.ts).
 */
export class WeatherSystem extends createSystem({}) {
  private wasConnected = false;
  private sent = 0;
  private received = 0;

  init(): void {
    active = this;
    // The page opens in the weather its URL or saved settings ask for (Random drawn now), until a host says otherwise.
    useWeather(resolveWeather(settings.weather, Math.random(), settings.random));
    // The sights' reticle lit at night (src/systems/scope-lens.ts); the rest of the drawing follows by itself.
    setReticleInk(WEATHER[weatherNow()].reticle);
    this.cleanupFuncs.push(onWeatherChange((w) => setReticleInk(WEATHER[w].reticle)));
    netLink.events.set('weather', (e) => {
      this.received++;
      if (netLink.isHost) return;
      const w = parseWeather(e.w);
      if (w !== null) useWeather(w);
      pick = parseWeatherPick(e.p, pick);
    });
    netLink.events.set('weather-ask', (e) => {
      if (!netLink.isHost) return;
      const value = parseWeatherPick(e.p, pick);
      chooseWeather(value, e.now === true);
    });
    this.cleanupFuncs.push(() => {
      netLink.events.delete('weather');
      netLink.events.delete('weather-ask');
      if (active === this) active = null;
    });
    (window as unknown as { __weather: WeatherDebug }).__weather = {
      state: () => {
        const spec = WEATHER[weatherNow()];
        const look = lookNow(activeMap());
        return {
          now: weatherNow(),
          pick,
          sight: spec.sight,
          flashSight: spec.flashSight,
          spot: spec.spot,
          fog: { ...look.fog },
          sightLimit: sightLimit(),
          sun: { color: look.sun.color, intensity: look.sun.intensity, sky: look.sun.sky },
          ink: reticleInk(),
          sent: this.sent,
          received: this.received,
        };
      },
      set: (w) => {
        if (netLink.connected && !netLink.isHost) return;
        applyWeather(w);
      },
      pick: (value) => chooseWeather(value),
      forGame: () => weatherForGame(),
    };
  }

  update(): void {
    // A guest who joins hears the weather at once.
    const connected = netLink.connected;
    if (connected && !this.wasConnected) this.send();
    this.wasConnected = connected;
  }

  /** The host's weather and pick to the guest. */
  send(): void {
    if (!netLink.connected || !netLink.isHost) return;
    netLink.sendEvent({ t: 'weather', w: weatherNow(), p: pick } as { t: string });
    this.sent++;
  }
}
