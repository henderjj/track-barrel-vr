/**
 * Weather and the time of day (F5.7's weather and F5.11's night and fog,
 * docs/weather.md): the conditions a game is played in. Each is the map's
 * own look retinted (its sky, the sky's light, the sun or moon and the fog)
 * with no new light, the cabin's daylight through the hatches and the slit,
 * and how far and how fast the AI crews on both sides can see. Clear is the
 * map as it always was, number for number.
 *
 * One condition is in effect at a time, at module level like the active map
 * (src/sim/maps/active-map.ts): the host decides it as a game starts and
 * tells the guest (WeatherSystem, the `weather` event), and every module that
 * draws or spots by it reads `weatherNow()` or listens with onWeatherChange.
 *
 * Engine-free, with no imports but types: most of src/sim loads in a cycle
 * through the maps, and modules call onWeatherChange as they load.
 */

import type { MapLook, Rgba } from './maps/map-def.js';

/** The conditions, in the order the briefing's Weather row shows them (after Random). */
export const WEATHERS = ['clear', 'overcast', 'fog', 'dusk', 'night'] as const;
export type Weather = (typeof WEATHERS)[number];

/** A briefing's pick: one condition, or a random one drawn as the game starts. */
export type WeatherPick = Weather | 'random';
export const WEATHER_PICKS: readonly WeatherPick[] = ['random', ...WEATHERS];

/** `raw` as a pick, or `fallback`. */
export function parseWeatherPick(raw: unknown, fallback: WeatherPick = 'clear'): WeatherPick {
  return typeof raw === 'string' && (WEATHER_PICKS as readonly string[]).includes(raw) ? (raw as WeatherPick) : fallback;
}

/** `raw` as a condition, or null. */
export function parseWeather(raw: unknown): Weather | null {
  return typeof raw === 'string' && (WEATHERS as readonly string[]).includes(raw) ? (raw as Weather) : null;
}

/** What a condition changes. */
export interface WeatherSpec {
  /** The briefing's button. */
  label: string;
  /** The briefing's help line under the row (plain ASCII, at most MAX_HELP characters: src/sim/hq-menu.ts). */
  help: string;
  /** The sky, its light and the fog; null keeps the map's own (Clear). */
  look: Omit<MapLook, 'light'> | null;
  /**
   * The daylight that reaches the cabin, a share of a clear day's: the
   * sky's light left inside and the pools under the open hatches and the
   * slit (src/sim/interior.ts). The dome lamps are the cabin's own.
   */
  daylight: number;
  /** The dome lamps times this: brighter at night, as a crew would turn them up. */
  lamps: number;
  /**
   * Furthest an AI crew can make out a tank or a gun, m: past it a target
   * is out of sight whatever the line. Infinity leaves each spotter's own
   * spot range (Clear). About where the fog has taken three quarters of it.
   */
  sight: number;
  /** Furthest a gun's flash gives it away, m (for SPOTTING.firedFor s after it fires): at night much further than the eye sees. */
  flashSight: number;
  /** Spotting speed times this: a tank is harder to pick out in grey light. */
  spot: number;
  /** The blob shadows' darkness times this: soft and faint with no sun. */
  shadow: number;
  /** The gunsight's reticle, linear RGB: near black by day; lit dim red at night, as a sight's instrument lamp lights it. */
  reticle: readonly [number, number, number];
  /** How often a Random pick draws it, against the others. */
  weight: number;
}

/** The reticle's ink by day: the lens's near black. */
const INK = [0.01, 0.01, 0.01] as const;

const rgba = (r: number, g: number, b: number): Rgba => [r, g, b, 1] as const;
/** The fog's colour from the dome's horizon, so the ground fades into the sky with no line. */
const hex = (c: Rgba): number => (Math.round(c[0] * 255) << 16) | (Math.round(c[1] * 255) << 8) | Math.round(c[2] * 255);

const OVERCAST_HORIZON = rgba(0.76, 0.78, 0.8);
const FOG_HORIZON = rgba(0.78, 0.8, 0.81);
const DUSK_HORIZON = rgba(0.84, 0.6, 0.46);
const NIGHT_HORIZON = rgba(0.07, 0.085, 0.13);

export const WEATHER: Readonly<Record<Weather, WeatherSpec>> = {
  clear: {
    label: 'Clear',
    help: 'A clear summer day. You can see across the whole map.',
    look: null,
    daylight: 1,
    lamps: 1,
    sight: Infinity,
    flashSight: Infinity,
    spot: 1,
    shadow: 1,
    reticle: INK,
    weight: 3,
  },
  overcast: {
    label: 'Overcast',
    help: 'Grey cloud, flat light and haze. You see about 550 m, and tanks are a little harder to pick out.',
    look: {
      dome: { sky: rgba(0.58, 0.62, 0.66), equator: OVERCAST_HORIZON, ground: rgba(0.38, 0.43, 0.34) },
      fog: { color: hex(OVERCAST_HORIZON), near: 300, far: 650 },
      // The sun behind cloud: a weak white light from high up, the sky's light doing most of the work.
      sun: { color: 0xe6eaee, intensity: 0.55, from: [-10, 100, 15], sky: 0.95 },
    },
    daylight: 0.8,
    lamps: 1,
    sight: 560,
    flashSight: 1200,
    spot: 0.85,
    shadow: 0.35,
    reticle: INK,
    weight: 2,
  },
  fog: {
    label: 'Fog',
    help: 'Thick fog: you see about 170 m. Enemies are on you before you know it; listen and watch for flashes.',
    look: {
      dome: { sky: rgba(0.74, 0.76, 0.78), equator: FOG_HORIZON, ground: rgba(0.6, 0.63, 0.6) },
      fog: { color: hex(FOG_HORIZON), near: 15, far: 220 },
      sun: { color: 0xf0f0ee, intensity: 0.3, from: [-20, 100, 20], sky: 0.95 },
    },
    daylight: 0.7,
    lamps: 1,
    sight: 170,
    flashSight: 350,
    spot: 0.8,
    shadow: 0.15,
    reticle: INK,
    weight: 1,
  },
  dusk: {
    label: 'Dusk',
    help: 'The sun low in the west and the light going. You see about 500 m; aiming into the sunset is hard.',
    look: {
      dome: { sky: rgba(0.22, 0.27, 0.46), equator: DUSK_HORIZON, ground: rgba(0.22, 0.26, 0.18) },
      fog: { color: hex(DUSK_HORIZON), near: 200, far: 600 },
      // Low in the west, warm.
      sun: { color: 0xffa868, intensity: 1.3, from: [-100, 14, 10], sky: 0.45 },
    },
    daylight: 0.5,
    lamps: 1.2,
    sight: 500,
    flashSight: 1500,
    spot: 0.8,
    shadow: 0.6,
    reticle: [0.06, 0.02, 0.01],
    weight: 2,
  },
  night: {
    label: 'Night',
    help: 'Moonlight only: you see about 220 m. A gun firing shows its flash much further off, theirs and yours.',
    look: {
      dome: { sky: rgba(0.015, 0.02, 0.05), equator: NIGHT_HORIZON, ground: rgba(0.02, 0.03, 0.02) },
      fog: { color: hex(NIGHT_HORIZON), near: 20, far: 280 },
      // The moon: cold and dim, high in the south-east.
      sun: { color: 0x8aa4dd, intensity: 0.4, from: [40, 70, 50], sky: 0.1 },
    },
    daylight: 0.06,
    lamps: 1.6,
    sight: 220,
    flashSight: 2000,
    spot: 0.6,
    shadow: 0.3,
    reticle: [0.85, 0.16, 0.06],
    weight: 1,
  },
};

/** The condition a Random pick draws for `roll` (0 to 1), by the conditions' weights. */
export function drawWeather(roll: number): Weather {
  let total = 0;
  for (const w of WEATHERS) total += WEATHER[w].weight;
  let at = roll * total;
  for (const w of WEATHERS) {
    at -= WEATHER[w].weight;
    if (at < 0) return w;
  }
  return 'clear';
}

/** A pick as a condition: Random draws one with `roll`, or Clear when random parts are off (`random=0`, the tests). */
export function resolveWeather(pick: WeatherPick, roll: number, random = true): Weather {
  if (pick !== 'random') return pick;
  return random ? drawWeather(roll) : 'clear';
}

let now: Weather = 'clear';
const listeners: ((w: Weather) => void)[] = [];
/** The looks made, by map id then condition: asked for every frame, so nothing is made twice. */
const looks = new Map<string, Map<Weather, MapLook>>();

/** The condition in effect. */
export function weatherNow(): Weather {
  return now;
}

/** The condition in effect's numbers. */
export function weatherSpec(): Readonly<WeatherSpec> {
  return WEATHER[now];
}

/** Call `changed` whenever the condition changes; returns the function that takes it off. */
export function onWeatherChange(changed: (w: Weather) => void): () => void {
  listeners.push(changed);
  return () => {
    const i = listeners.indexOf(changed);
    if (i >= 0) listeners.splice(i, 1);
  };
}

/** Make `w` the condition in effect. Nothing happens if it already is. */
export function useWeather(w: Weather): void {
  if (w === now) return;
  now = w;
  // oxlint-disable-next-line unicorn/no-useless-spread
  for (const changed of [...listeners]) changed(w);
}

/**
 * `map`'s look in condition `w`: Clear gives the map's own (the same
 * object); any other keeps the map's sky light (the IBL gradient's colours,
 * which the cabin's light is drawn through) and puts the condition's sky,
 * fog and sun on it. Made once a map (by `key`, its id) and condition.
 */
export function weatherLook(map: MapLook, w: Weather, key = ''): MapLook {
  const spec = WEATHER[w].look;
  if (spec === null) return map;
  let byWeather = key === '' ? undefined : looks.get(key);
  const made = byWeather?.get(w);
  if (made !== undefined && made.light === map.light) return made;
  const look: MapLook = { ...spec, light: map.light };
  if (key !== '') {
    if (byWeather === undefined) {
      byWeather = new Map();
      looks.set(key, byWeather);
    }
    byWeather.set(w, look);
  }
  return look;
}

/** `map` (the active map, as a caller has it from activeMap()) as it looks in the condition in effect. */
export function lookNow(map: { readonly id: string; readonly look: MapLook }): MapLook {
  return weatherLook(map.look, now, map.id);
}

/**
 * How far a spotter whose own reach is `reach` m can see a target now:
 * no further than the condition lets it, unless the target has just fired
 * (its flash, SPOTTING.firedFor s), when the flash carries further.
 */
export function seeRange(reach: number, flashing = false): number {
  const spec = WEATHER[now];
  return Math.min(reach, flashing ? Math.max(spec.sight, spec.flashSight) : spec.sight);
}
