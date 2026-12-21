import { afterEach, describe, expect, it } from 'vitest';
import { DEFAULT_TUNING, type SpotSituation, spotTime } from '../src/sim/combat.js';
import { ENEMY_GUNS, EnemyBattery, type TankTarget } from '../src/sim/enemy-guns.js';
import { gameById, HQ_GAMES, MAX_HELP, WEATHER_ROW } from '../src/sim/hq-menu.js';
import { inField, createViewer } from '../src/sim/map-marks.js';
import { activeMap } from '../src/sim/maps/active-map.js';
import { MAPS } from '../src/sim/maps/map-list.js';
import { FOG, sightLimit } from '../src/sim/range.js';
import { SUMMER_SUN } from '../src/sim/sun.js';
import { groundHeight } from '../src/sim/terrain.js';
import { ambientScale, type CabinLook, INTERIOR_LIGHTS, lightScale, lookFor } from '../src/sim/interior.js';
import {
  drawWeather,
  lookNow,
  onWeatherChange,
  parseWeather,
  parseWeatherPick,
  resolveWeather,
  seeRange,
  useWeather,
  WEATHER,
  WEATHER_PICKS,
  weatherLook,
  weatherNow,
  WEATHERS,
} from '../src/sim/weather.js';
import { DEFAULT_SETTINGS, parseSettings } from '../src/settings.js';

afterEach(() => useWeather('clear'));

const open: SpotSituation = { range: 300, view: 'full', moving: false, fired: false, alert: false, driving: false };

/** The horizon's colour as a hex number, as the fog must match it. */
const hexOf = (c: readonly number[]) => (Math.round(c[0] * 255) << 16) | (Math.round(c[1] * 255) << 8) | Math.round(c[2] * 255);

describe('the weather (F5.7, F5.11)', () => {
  it('starts clear, and Clear is every map exactly as it was', () => {
    expect(weatherNow()).toBe('clear');
    expect(DEFAULT_SETTINGS.weather).toBe('clear');
    for (const map of MAPS) expect(weatherLook(map.look, 'clear', map.id)).toBe(map.look);
    expect(lookNow(activeMap()).sun).toBe(SUMMER_SUN);
    expect(seeRange(600)).toBe(600);
    expect(seeRange(600, true)).toBe(600);
  });

  it('fogs each condition into its own horizon, short of the drawn ground, with the eye reaching about where the fog has taken three quarters', () => {
    for (const w of WEATHERS) {
      const spec = WEATHER[w];
      if (spec.look === null) continue;
      const { fog, dome } = spec.look;
      expect(fog.color, w).toBe(hexOf(dome.equator));
      expect(fog.near, w).toBeLessThan(fog.far);
      expect(fog.far, w).toBeLessThan(800);
      const limit = fog.near + 0.75 * (fog.far - fog.near);
      expect(Math.abs(spec.sight - limit) / limit, w).toBeLessThan(0.15);
      expect(spec.flashSight, w).toBeGreaterThanOrEqual(spec.sight);
    }
    // Thicker as it goes: fog and night see least.
    expect(WEATHER.fog.sight).toBeLessThan(WEATHER.night.sight);
    expect(WEATHER.night.sight).toBeLessThan(WEATHER.dusk.sight);
    expect(WEATHER.dusk.sight).toBeLessThan(WEATHER.overcast.sight);
  });

  it("keeps the map's sky light (the cabin's light is drawn through it) and makes each map's look once", () => {
    for (const map of MAPS) {
      for (const w of WEATHERS) {
        const look = weatherLook(map.look, w, map.id);
        expect(look.light).toBe(map.look.light);
        expect(weatherLook(map.look, w, map.id)).toBe(look);
      }
    }
  });

  it('tells its listeners, moves the range fog and the sight limit with it, and puts them back', () => {
    const heard: string[] = [];
    const off = onWeatherChange((w) => heard.push(w));
    const clearFar = FOG.far;
    useWeather('night');
    useWeather('night');
    expect(heard).toEqual(['night']);
    expect(FOG.far).toBe(WEATHER.night.look!.fog.far);
    expect(sightLimit()).toBeLessThan(300);
    useWeather('clear');
    expect(FOG.far).toBe(clearFar);
    off();
    useWeather('fog');
    expect(heard).toEqual(['night', 'clear']);
  });

  it('draws Random by the weights, mostly clear or grey, and draws Clear with random parts off', () => {
    const counts: Record<string, number> = {};
    for (let i = 0; i < 900; i++) {
      const w = drawWeather((i + 0.5) / 900);
      counts[w] = (counts[w] ?? 0) + 1;
    }
    expect(Object.keys(counts).sort()).toEqual([...WEATHERS].sort());
    expect(counts.clear).toBeGreaterThan(counts.night);
    expect(counts.clear + counts.overcast).toBeGreaterThan(450);
    expect(resolveWeather('random', 0.99, false)).toBe('clear');
    expect(resolveWeather('night', 0.5, false)).toBe('night');
    expect(resolveWeather('random', 0.999)).not.toBe('random');
  });

  it('reads picks and conditions from the URL and the network, and nothing else', () => {
    expect(parseSettings('?weather=night').weather).toBe('night');
    expect(parseSettings('?weather=random').weather).toBe('random');
    expect(parseSettings('?weather=snow').weather).toBe('clear');
    expect(parseSettings('?random=0').random).toBe(false);
    expect(parseWeatherPick('dusk')).toBe('dusk');
    expect(parseWeatherPick(3, 'fog')).toBe('fog');
    expect(parseWeather('random')).toBeNull();
    expect(parseWeather('overcast')).toBe('overcast');
  });
});

describe('seeing in the weather (F5.11)', () => {
  it('stops the AI crews seeing past what the weather lets them, except a flash at night', () => {
    useWeather('night');
    expect(seeRange(600)).toBe(WEATHER.night.sight);
    expect(seeRange(600, true)).toBe(600);
    expect(seeRange(1500, true)).toBe(1500);
    useWeather('fog');
    expect(seeRange(600, true)).toBe(WEATHER.fog.flashSight);
  });

  it('spots a tank more slowly in grey light, fog and the dark', () => {
    const clear = spotTime(open);
    for (const w of ['overcast', 'fog', 'dusk', 'night'] as const) {
      useWeather(w);
      expect(spotTime(open), w).toBeCloseTo(clear / WEATHER[w].spot, 5);
    }
  });

  it('hides the tank from a gun past the night, until the crew fires', () => {
    const gun = ENEMY_GUNS[0];
    // Up the lane, about 233 m from gun A with its turret in view over the wall.
    const z = -100;
    const tank: TankTarget = { x: 0, ground: groundHeight(0, z), z, heading: 0, speed: 0 };
    const range = Math.hypot(gun.x, gun.z - z);
    expect(range).toBeGreaterThan(WEATHER.night.sight);
    expect(range).toBeLessThan(WEATHER.night.flashSight);
    const b = new EnemyBattery(3, DEFAULT_TUNING);
    b.start(3);
    const seeAll = () => true;
    expect(b.viewOf(0, tank, seeAll)).toBe('turret');
    useWeather('night');
    expect(b.canSee(0, tank, seeAll)).toBe(false);
    b.crewFired();
    expect(b.canSee(0, tank, seeAll)).toBe(true);
  });

  it("keeps the commander's marks to what the eye can make out", () => {
    const v = createViewer();
    v.halfX = 1;
    v.halfY = 1;
    expect(inField(v, 0, 0, -400)).toBe(true);
    useWeather('night');
    expect(inField(v, 0, 0, -400)).toBe(false);
    expect(inField(v, 0, 0, -150)).toBe(true);
  });
});

describe('the cabin in the weather (F5.11)', () => {
  it('dims the daylight through the hatches, the slit and the ambient, and leaves the dome lamps', () => {
    const look: CabinLook = lookFor('both', 0.5, 1, { driverHatch: false, gunnerHatch: false, ambient: 0, lamps: 0, daylight: 1 });
    const day = INTERIOR_LIGHTS.map((l) => lightScale(l, look));
    const dayAmbient = ambientScale(look);
    lookFor('both', 0.5, 1, look, WEATHER.night.daylight);
    INTERIOR_LIGHTS.forEach((l, i) => {
      const k = lightScale(l, look);
      if (l.id.endsWith('-lamp')) expect(k, l.id).toBe(day[i]);
      else expect(k, l.id).toBeCloseTo(day[i] * WEATHER.night.daylight, 6);
    });
    expect(ambientScale(look)).toBeCloseTo(dayAmbient * WEATHER.night.daylight, 6);
  });
});

describe("the briefing's Weather row (F5.7)", () => {
  it('ends every briefing with Random then the five conditions, each with a help line', () => {
    for (const game of HQ_GAMES) expect(game.rows.at(-1), game.id).toBe(WEATHER_ROW);
    expect(WEATHER_ROW.options.map(([v]) => v)).toEqual([...WEATHER_PICKS]);
    expect(WEATHER_ROW.options.map(([, l]) => l)).toEqual(['Random', 'Clear', 'Overcast', 'Fog', 'Dusk', 'Night']);
    for (const [v, , help] of WEATHER_ROW.options) {
      expect(help.length, v).toBeGreaterThan(20);
      expect(help.length, v).toBeLessThanOrEqual(MAX_HELP);
      expect(help, v).toMatch(/^[\x20-\x7e]*$/);
    }
    expect(gameById('ctf')!.rows).toHaveLength(5);
  });
});
