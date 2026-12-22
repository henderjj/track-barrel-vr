import { readdirSync, readFileSync } from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import { BRIDGE, COURSE, deckHeight, goingAt, onGravel, onMud, waterDepth } from '../src/sim/course.js';
import { MAP_CASE, MAP_SCALE } from '../src/sim/map-case.js';
import {
  BUILD_BUDGET_MS,
  buildBudget,
  FADE_SECONDS,
  GUEST_WAIT_SECONDS,
  MAP_EVENTS,
  mapAskEvent,
  mapEvent,
  mapReadyEvent,
  MapSwitch,
  mapVersion,
  readMapAsk,
  readMapEvent,
  readMapReady,
  staleEvent,
} from '../src/sim/map-switch.js';
import { useMap } from '../src/sim/maps/active-map.js';
import { BIATHLON, STREAM } from '../src/sim/maps/biathlon.js';
import { SUMMER_DAY } from '../src/sim/maps/looks.js';
import { DEFAULT_MAP, MAPS } from '../src/sim/maps/map-list.js';
import { TRAINING } from '../src/sim/maps/training.js';
import { MUD } from '../src/sim/mud-bypass.js';
import { pathBlocked } from '../src/sim/nav-path.js';
import { needMap } from '../src/systems/map-need.js';

const DT = 1 / 72;

/** Step `sw` for `seconds`, counting the frames on which the build should start. */
function run(sw: MapSwitch, seconds: number): number {
  let starts = 0;
  for (let i = 0; i < Math.round(seconds / DT); i++) if (sw.step(DT)) starts++;
  return starts;
}

afterEach(() => useMap(DEFAULT_MAP));

describe('switching maps (F5.13)', () => {
  it('fades out, builds behind the black, waits for the guest, and fades back in', () => {
    const sw = new MapSwitch();
    expect(sw.busy).toBe(false);
    sw.begin(BIATHLON);
    expect(sw.phase).toBe('out');
    expect(sw.target).toBe(BIATHLON);
    run(sw, FADE_SECONDS / 2);
    expect(sw.fade).toBeCloseTo(0.5, 1);
    // The build starts once, on the frame the view is black.
    expect(run(sw, FADE_SECONDS)).toBe(1);
    expect(sw.phase).toBe('build');
    expect(sw.fade).toBe(1);
    run(sw, 2);
    expect(sw.phase).toBe('build');
    sw.built();
    expect(sw.phase).toBe('wait');
    // The host waits for the guest...
    run(sw, 3);
    expect(sw.waitOver(false)).toBe(false);
    expect(sw.waitOver(true)).toBe(true);
    // ...but not for ever.
    run(sw, GUEST_WAIT_SECONDS);
    expect(sw.waitOver(false)).toBe(true);
    sw.show();
    expect(sw.phase).toBe('in');
    run(sw, FADE_SECONDS + 0.05);
    expect(sw.phase).toBe('shown');
    expect(sw.fade).toBe(0);
    expect(sw.target).toBeNull();
    expect(sw.lastTook).toBeGreaterThan(2 * FADE_SECONDS + 2 + 3 + GUEST_WAIT_SECONDS - 0.1);
  });

  it('turns to a new map part-way, and starts behind the black for a page opened on another map', () => {
    const sw = new MapSwitch();
    sw.begin(BIATHLON);
    run(sw, 1);
    expect(sw.phase).toBe('build');
    // Building already: it builds the new one instead, still black.
    sw.begin(TRAINING);
    expect(sw.phase).toBe('build');
    expect(sw.target).toBe(TRAINING);
    sw.built();
    sw.show();
    run(sw, FADE_SECONDS / 2);
    // Fading in: it fades out again from where it is.
    const fade = sw.fade;
    sw.begin(BIATHLON);
    expect(sw.phase).toBe('out');
    expect(sw.fade).toBe(fade);
    expect(run(sw, FADE_SECONDS)).toBe(1);

    const opened = new MapSwitch();
    opened.begin(BIATHLON, true);
    expect(opened.phase).toBe('build');
    expect(opened.fade).toBe(1);
  });

  it("agrees on the map by events both pages can read, and refuses another build's map", () => {
    const sent = JSON.parse(JSON.stringify(mapEvent(BIATHLON, 3)));
    expect(sent).toEqual({ t: 'map', id: 'biathlon', gen: 3, v: mapVersion(BIATHLON) });
    expect(readMapEvent(sent)).toEqual({ map: BIATHLON, id: 'biathlon', gen: 3, same: true });
    // A build whose biathlon ground differs: its version does.
    expect(readMapEvent({ ...sent, v: 'abc' })?.same).toBe(false);
    // A map this build hasn't got.
    expect(readMapEvent({ ...sent, id: 'moon' })).toEqual({ map: null, id: 'moon', gen: 3, same: false });
    expect(readMapEvent({ ...sent, gen: -1 })).toBeNull();
    expect(readMapEvent({ ...sent, gen: 1.5 })).toBeNull();
    expect(readMapEvent({ t: 'map', id: 'biathlon' })).toBeNull();

    expect(readMapReady(JSON.parse(JSON.stringify(mapReadyEvent(4))))).toBe(4);
    expect(readMapReady({ t: 'map-ready', gen: 'soon' })).toBeNull();
    expect(readMapAsk(JSON.parse(JSON.stringify(mapAskEvent(TRAINING))))).toBe(TRAINING);
    expect(readMapAsk({ t: 'map-ask', id: 'moon' })).toBeNull();
  });

  it('gives every map its own version, the same each time', () => {
    const versions = MAPS.map(mapVersion);
    expect(new Set(versions).size).toBe(MAPS.length);
    expect(mapVersion(BIATHLON)).toBe(versions[MAPS.indexOf(BIATHLON)]);
    // A changed map is a different version.
    expect(mapVersion({ ...BIATHLON, start: { ...BIATHLON.start, x: BIATHLON.start.x + 1 } })).not.toBe(mapVersion(BIATHLON));
  });

  it("drops a mode's event from an older map, never the crew's own", () => {
    expect(staleEvent({ t: 'course', g: 1 }, 2)).toBe(true);
    expect(staleEvent({ t: 'enemy-shot', g: 0 }, 1)).toBe(true);
    expect(staleEvent({ t: 'drive-place', g: 2 }, 3)).toBe(true);
    // The same map, or newer, or a page from before maps: kept.
    expect(staleEvent({ t: 'course', g: 2 }, 2)).toBe(false);
    expect(staleEvent({ t: 'course', g: 3 }, 2)).toBe(false);
    expect(staleEvent({ t: 'course' }, 2)).toBe(false);
    // The crew's own: kept whatever their map.
    for (const t of ['look', 'convoy', 'seats', 'seat-ask', 'presence', 'comfort', 'map', 'map-ready', 'map-ask'])
      expect(staleEvent({ t, g: 0 }, 5)).toBe(false);
  });

  it('names every event the game has as about the map or about the crew', () => {
    // A new event must be put in MAP_EVENTS (dropped from an older map) or here (never dropped).
    const CREW_EVENTS = new Set([
      'bot-status',
      'claim',
      'comfort',
      'convoy',
      'crew-call',
      'engine-heat',
      'engine-start',
      'hatch-ask',
      'hatches',
      'hq',
      'hq-ask',
      'look',
      'map',
      'map-ask',
      'map-ready',
      'own',
      'platform',
      'presence',
      'rack',
      'replay',
      'replay-ask',
      'run-stats',
      'seat-ask',
      'seat-offer',
      'seats',
      'seats-please',
      'sight-lay',
      'tank-park',
      'training',
      'training-ask',
      'turret-forward',
      'weather',
      'weather-ask',
    ]);
    const names = new Set<string>();
    const walk = (dir: string) => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const path = `${dir}/${entry.name}`;
        if (entry.isDirectory()) walk(path);
        else if (path.endsWith('.ts'))
          for (const m of readFileSync(path, 'utf8').matchAll(/events\.set\(\s*[`'"]([a-z0-9-]+)[`'"]/g)) names.add(m[1]);
      }
    };
    walk(new URL('../src', import.meta.url).pathname);
    // The missions' asks are set as `${mission}-ask`.
    names.add('ambush-ask');
    expect(names.size).toBeGreaterThan(40);
    for (const name of names) expect(MAP_EVENTS.has(name) || CREW_EVENTS.has(name), `${name} is in neither list`).toBe(true);
    for (const name of MAP_EVENTS) expect(CREW_EVENTS.has(name), `${name} is in both lists`).toBe(false);
  });

  it("starts from the scene's own sky: the level's dome and light are the summer day's", () => {
    const scene = JSON.parse(readFileSync(new URL('../public/scenes/main.iwsdk.scene.json', import.meta.url), 'utf8'));
    const dome = scene.root?.components?.['com.iwsdk.components.DomeGradient'] ?? scene.components?.['com.iwsdk.components.DomeGradient'];
    const ibl = scene.root?.components?.['com.iwsdk.components.IBLGradient'] ?? scene.components?.['com.iwsdk.components.IBLGradient'];
    expect(dome).toBeDefined();
    for (const k of ['sky', 'equator', 'ground'] as const) {
      dome[k].forEach((v: number, i: number) => expect(v).toBeCloseTo(SUMMER_DAY.dome[k][i], 3));
      ibl[k].forEach((v: number, i: number) => expect(v).toBeCloseTo(SUMMER_DAY.light[k][i], 3));
    }
    for (const map of MAPS) expect(map.look).toBeDefined();
  });

  it('builds a few milliseconds a frame in a headset, and faster on a page drawing a few frames a second', () => {
    expect(buildBudget(1 / 90)).toBe(BUILD_BUDGET_MS);
    expect(buildBudget(1 / 72)).toBeLessThan(11);
    // A hitch in a headset doesn't open the budget; the tests' software rendering does.
    expect(buildBudget(0.05)).toBe(BUILD_BUDGET_MS);
    expect(buildBudget(0.6)).toBe(300);
    expect(buildBudget(5)).toBe(500);
  });

  it('does a choice at once when nothing switches maps', () => {
    let done = 0;
    needMap('biathlon', () => done++);
    needMap('moon', () => done++);
    expect(done).toBe(2);
  });

  it("keeps the crewmate's ways inside a finite map's edge, and sizes the commander's map to each map", () => {
    useMap(BIATHLON);
    const half = BIATHLON.size / 2;
    const line = half - BIATHLON.edge!.barrier;
    expect(pathBlocked(line + 4, 0)).toBe(true);
    expect(pathBlocked(0, -line - 4)).toBe(true);
    expect(pathBlocked(half - 1, half - 1)).toBe(true);
    const biathlonScale = MAP_SCALE;
    useMap(TRAINING);
    // The training area repeats: no edge to keep inside.
    expect(pathBlocked(line + 4, 300)).toBe(false);
    // Each field map fills the case's sheet: the biathlon ground's is smaller, so drawn larger.
    expect(biathlonScale).toBeGreaterThan(MAP_SCALE);
    expect(MAP_CASE.sheet).toBeGreaterThan(0);
  });

  it("takes the course's mud, ford, bridge and gravel with it: none is left, unseen, on the training area", () => {
    const mud = [(MUD.from + MUD.to) / 2, COURSE.south] as const;
    const ford = [COURSE.west, STREAM.at] as const;
    useMap(BIATHLON);
    expect(onMud(...mud)).toBe(true);
    expect(waterDepth(...ford)).toBeGreaterThan(0.3);
    expect(goingAt(...ford)).toBe(2);
    expect(deckHeight(BRIDGE.x, BRIDGE.z)).toBe(BRIDGE.height);
    expect(onGravel(COURSE.east, -150)).toBe(true);
    useMap(TRAINING);
    expect(onMud(...mud)).toBe(false);
    expect(waterDepth(...ford)).toBe(0);
    expect(goingAt(...ford)).toBe(0);
    expect(deckHeight(BRIDGE.x, BRIDGE.z)).toBe(-Infinity);
    expect(onGravel(COURSE.east, -150)).toBe(false);
  });
});
