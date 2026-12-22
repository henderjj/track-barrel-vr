import {
  type BufferGeometry,
  createSystem,
  DomeGradient,
  type Group,
  IBLGradient,
  Mesh,
  type MeshBasicMaterial,
  type Object3D,
  VisibilityState,
} from '@iwsdk/core';
import { terrainSteps } from '../scene-assets/terrain.scene-asset.js';
import { settings } from '../settings.js';
import { activeMap, useMap } from '../sim/maps/active-map.js';
import { lookNow } from '../sim/weather.js';
import type { MapDef, MapLook } from '../sim/maps/map-def.js';
import { MAPS, mapById } from '../sim/maps/map-list.js';
import { SUMMER_DAY } from '../sim/maps/looks.js';
import {
  buildBudget,
  mapAskEvent,
  mapEvent,
  mapGeneration,
  mapReadyEvent,
  MapSwitch,
  mapVersion,
  readMapAsk,
  readMapEvent,
  readMapReady,
} from '../sim/map-switch.js';
import { OBSTACLES, SCENERY } from '../sim/terrain.js';
import { crewControls } from '../net/crew-controls.js';
import { stopScenario, shownScenario } from './combat-system.js';
import { repairTank } from './damage-system.js';
import { resetTank } from './drive-system.js';
import { shownEscort, stopEscort } from './escort-system.js';
import { drawSignBackground, FloatingSign } from './floating-sign.js';
import { shownHill, stopHill } from './hill-system.js';
import { resetLoading } from './loading-system.js';
import { shownAmbush, stopMissionRun } from './missions-system.js';
import { shownNav, stopMapCourse } from './nav-course-system.js';
import { mapNeed, needMap } from './map-need.js';
import { netLink } from './net-system.js';
import { shownRun, stopRun } from './range-run-system.js';
import { shownReport, stopMarch } from './report-points-system.js';
import { stopRide } from './ride-system.js';
import { seating } from './seating.js';
import { parkTank } from './tank-park.js';
import { frameDelta } from '../sim/frame-clock.js';

/** How often the loading line's dots move on, s: something in the black keeps moving, so a long build never reads as a hang. */
const DOT_SECONDS = 0.4;

let active: MapSystem | null = null;

/** A map's name in a sentence: "the training area". */
function theMap(map: MapDef): string {
  return `the ${map.name.toLowerCase()}`;
}

/** Practice → Maps: go to map `id` (the tank at its start), or stay if already there. */
export function goToMap(id: string): void {
  needMap(id, () => undefined);
}

/** The map the crew is on (or going to) for the menu, and where a switch has got to. */
export function mapStatus(): string {
  return active?.status() ?? `On ${theMap(activeMap())}`;
}

/** The map the menu shows the crew on: the one a switch is going to, else the active one. */
export function mapShown(): string {
  return (active?.sw.busy ? active.sw.target : null)?.id ?? activeMap().id;
}

/** The active map's ground chunks as drawn, or none while the ground drawn is still another map's (docs/hedge-gaps.md). */
export function groundChunks(): Mesh[] {
  return active?.chunksOf(activeMap().id) ?? [];
}

/** Goes up each time a map's ground is swapped in: its chunks are new meshes. */
export function groundGeneration(): number {
  return groundSwaps;
}
let groundSwaps = 0;

/** Whether a switch is under way (the view black or fading): modes wait for it. */
/** Host: whatever mode is on stops, as a map switch stops it (HQ's Leave to HQ, docs/game-menu.md). */
export function stopModesNow(): void {
  if (netLink.isHost) active?.stopModesNow();
}

export function mapSwitching(): boolean {
  return active?.sw.busy ?? false;
}

interface MapDebug {
  /** The map the crew is on, and every map there is. */
  state(): {
    id: string;
    name: string;
    size: number;
    repeats: boolean;
    fixtures: string[];
    obstacles: number;
    /** Its scenery (F6.6, docs/scenery.md): hedge runs, trees and buildings standing, and the fog colour of its look now (0xrrggbb). */
    scenery: { hedges: number; trees: number; buildings: number };
    fog: number;
    maps: string[];
    /** The switch: its phase, the fade (the whole view, cabin and all, is this dark), the generation and the map it is going to. */
    phase: string;
    fade: number;
    gen: number;
    target: string | null;
    /** The ground as drawn: its map, and its meshes and triangles. */
    drawn: string;
    meshes: number;
    triangles: number;
    /** The last switch: how long from its start to the view clear, s, and its longest frame of building, ms. */
    took: number;
    longestStep: number;
    steps: number;
    version: string;
    /** Host: the generation the guest last said it had built. */
    guestReady: number;
    status: string;
    /** The words in the black (or a note over the view), and whether they are on the black or a board. */
    sign: string;
    signOnBlack: boolean;
  };
  /** Go to map `id` as the Maps row would. */
  go(id: string): void;
}

/**
 * Switching maps (F5.13, docs/map-switching.md). The host picks the map;
 * the guest follows. A switch fades the view to black round the tank (the
 * cabin and the crew stay lit and drawn), stops whatever mode was on,
 * makes the new map active (every table a map decides rebuilds itself,
 * src/sim/maps/active-map.ts), builds its ground a few pieces a frame,
 * swaps it in for the old ground's meshes (disposing them), sets the map's
 * sky and fog, puts the tank at the map's start, waits for the guest to
 * have built it too (at most 10 s), and fades back.
 *
 * The host sends `map` (its id, the switch's generation and the map's
 * version) on every switch and when a guest joins; the guest builds it and
 * answers `map-ready`. A guest's menu choice on another map asks the host
 * (`map-ask`). Every event carries its page's generation, and NetSystem
 * drops a mode's event from an older map. Runs right after NetSystem, so
 * the `map` event goes out before any mode's own when a guest joins.
 */
export class MapSystem extends createSystem({}) {
  readonly sw = new MapSwitch();
  private steps: Generator<void, Group, void> | null = null;
  /** The words in the black while a map loads (or, rarely, a note on a board over the view). */
  private sign!: FloatingSign;
  private signMaterial!: MeshBasicMaterial;
  private signText = '';
  /** The sign shows the loading words on the black (no board), not a note. */
  private onBlack = false;
  /** How many of the loading line's dots are lit, and how long they have been. */
  private dots = 0;
  private dotTime = 0;
  private ground: Object3D | null = null;
  /** The map the drawn ground is of. */
  private drawn = activeMap().id;
  /** A choice waiting for its map (needMap). */
  private pending: { map: MapDef; action: () => void } | null = null;
  /** Host: the generation the guest has built (-1 none yet). */
  private guestReady = -1;
  private wasConnected = false;
  /** The look the level shows (the scene's is the summer day's). */
  private look: MapLook = SUMMER_DAY;
  private longestStep = 0;
  private stepCount = 0;
  /** The page opened on another map than its first frame's ground: the tank is at the map's start already, as the page opened it. */
  private opening = false;

  init(): void {
    active = this;
    mapNeed.need = (id, action) => {
      // An id no map has does it here.
      const map = mapById(id);
      if (map == null) action();
      else this.need(map, action);
    };
    // The view goes black through the seat's Head Fade (seating.mapDark), the cabin and the hands with it. The words
    // float over that black (renderOrder 1000; both skip the depth test, so the order decides), a little further out
    // than a sign so they rest in the dark rather than in the player's face, and ease round after the head.
    this.sign = new FloatingSign('Map Sign', 0.9, [640, 200], 1.6, 0.05, 2);
    this.sign.mesh.renderOrder = 1001;
    this.signMaterial = this.sign.mesh.material as MeshBasicMaterial;
    this.world.createTransformEntity(this.sign.mesh);
    this.ground = this.world.getSceneEntity('ground')?.object3D ?? null;
    if (this.ground == null) console.warn('[Map] no ground in the scene');
    // The `ground` asset is the default map's; a page opened on another (`?map=`) builds its own behind the black.
    this.drawn = this.groundGroup()?.userData.map ?? activeMap().id;
    if (this.drawn !== activeMap().id) {
      this.opening = true;
      this.sw.begin(activeMap(), true);
    }

    netLink.events.set('map', (e) => this.onMap(e));
    netLink.events.set('map-ready', (e) => {
      const gen = readMapReady(e);
      if (netLink.isHost && gen != null) this.guestReady = Math.max(this.guestReady, gen);
    });
    netLink.events.set('map-ask', (e) => {
      const map = readMapAsk(e);
      if (netLink.isHost && map) this.go(map);
    });
    this.cleanupFuncs.push(
      () => netLink.events.delete('map'),
      () => netLink.events.delete('map-ready'),
      () => netLink.events.delete('map-ask'),
      () => {
        if (active === this) active = null;
        mapNeed.need = (_id, action) => action();
        seating.mapDark = 0;
      },
    );

    const self = this;
    (window as unknown as { __map: MapDebug }).__map = {
      state: () => {
        const map = activeMap();
        let meshes = 0;
        let triangles = 0;
        for (const mesh of self.groundMeshes()) {
          meshes++;
          const g = mesh.geometry as BufferGeometry;
          triangles += (g.index ? g.index.count : g.attributes.position.count) / 3;
        }
        return {
          id: map.id,
          name: map.name,
          size: map.size,
          repeats: map.repeats,
          fixtures: [...map.fixtures],
          obstacles: OBSTACLES.length,
          scenery: { hedges: SCENERY.hedges.length, trees: SCENERY.trees.length, buildings: SCENERY.buildings.length },
          fog: lookNow(map).fog.color,
          maps: MAPS.map((m) => m.id),
          phase: self.sw.phase,
          fade: self.sw.fade,
          gen: mapGeneration.value,
          target: self.sw.target?.id ?? null,
          drawn: self.drawn,
          meshes,
          triangles,
          took: self.sw.lastTook,
          longestStep: self.longestStep,
          steps: self.stepCount,
          version: mapVersion(map),
          guestReady: self.guestReady,
          status: self.status(),
          sign: self.sign.visible ? self.signText : '',
          signOnBlack: self.sign.visible && self.onBlack,
        };
      },
      go: (id) => goToMap(id),
    };
  }

  /** needMap: now if on `map`, else once there. */
  need(map: MapDef, action: () => void): void {
    if (map === activeMap() && !this.sw.busy) {
      action();
      return;
    }
    this.pending = { map, action };
    if (netLink.isHost) this.go(map);
    else netLink.sendEvent(mapAskEvent(map));
  }

  /** Host: switch to `map` (nothing if there already, or on the way). */
  private go(map: MapDef): void {
    if (!netLink.isHost) return;
    if (this.sw.busy ? this.sw.target === map : map === activeMap()) {
      this.runPending();
      return;
    }
    mapGeneration.value++;
    if (netLink.connected) netLink.sendEvent(mapEvent(map, mapGeneration.value));
    console.info(`[Map] to ${theMap(map)} (switch ${mapGeneration.value})`);
    this.sw.begin(map);
  }

  /** The host's word on the map. */
  private onMap(e: Record<string, unknown>): void {
    // Only the host sends `map`. Not `netLink.isHost` alone: that reads true until this page's next frame marks it
    // connected, and the host's word on joining can land before then (a rejoining guest kept its old switch's number).
    if (netLink.isHost && netLink.connected) return;
    const read = readMapEvent(e);
    if (read == null || read.gen < mapGeneration.value) return;
    if (read.map == null || !read.same) {
      // Two builds whose maps differ would drive on different ground: stop rather than drift (docs/map-switching.md).
      console.warn(`[Map] the crewmate's ${read.id} map is not this game's: leaving the crew`);
      this.say(`Your crewmate's game is a different version`);
      crewControls.leave();
      return;
    }
    mapGeneration.value = read.gen;
    if (read.map === activeMap() && !this.sw.busy) {
      netLink.sendEvent(mapReadyEvent(read.gen));
      this.runPending();
      return;
    }
    console.info(`[Map] the host goes to ${read.map.name} (switch ${read.gen})`);
    this.sw.begin(read.map);
  }

  update(iwsdkDelta: number, time: number): void {
    const delta = frameDelta(iwsdkDelta, time);
    const dt = Math.min(delta, 0.1);
    if (netLink.isHost && netLink.connected && !this.wasConnected) {
      // A guest joins: they play on the host's map (the one it is going to, if switching).
      this.guestReady = -1;
      netLink.sendEvent(mapEvent(this.sw.target ?? activeMap(), mapGeneration.value));
    }
    this.wasConnected = netLink.connected;

    if (this.sw.step(dt)) this.startBuild();
    if (this.sw.phase === 'build') this.build(buildBudget(delta));
    if (this.sw.phase === 'wait') {
      const ready = !netLink.isHost || !netLink.connected || this.guestReady >= mapGeneration.value;
      if (this.sw.waitOver(ready)) {
        if (!ready) console.warn(`[Map] the crewmate hasn't built ${activeMap().name} after ${this.sw.waited.toFixed(0)} s: going on`);
        this.runPending();
        this.sw.show();
      }
    }
    this.setFade(this.sw.fade);
    this.showSign(delta);
    // The weather's sky (F5.11, docs/weather.md), and the first frame's once the level has loaded; during a switch the
    // new map's goes on as its ground does (finish).
    if (this.drawn === activeMap().id) this.applyLook(lookNow(activeMap()));
  }

  /** Behind the black: the modes stopped (host), the new map active, its ground started. */
  private startBuild(): void {
    const map = this.sw.target;
    if (map == null) return;
    if (netLink.isHost) this.stopModes();
    useMap(map);
    // Nothing of the old map (the ground near the tank, its enemies and flags) pokes through the black while it builds.
    if (this.ground) this.ground.visible = false;
    // The ground is drawn already if the switch came back to the map it shows; with `?ground=0` it isn't drawn at all.
    this.steps = settings.ground && map.id !== this.drawn ? terrainSteps() : null;
    this.longestStep = 0;
    this.stepCount = 0;
  }

  /** A few pieces of the ground this frame, within the budget; the swap when it is done. */
  private build(budget: number): void {
    const map = this.sw.target;
    if (map !== activeMap()) {
      // Pointed at another map while building: start that one.
      this.startBuild();
      return;
    }
    const steps = this.steps;
    if (steps == null) {
      this.finish(null);
      return;
    }
    const start = performance.now();
    for (;;) {
      const next = steps.next();
      this.stepCount++;
      if (next.done) {
        this.longestStep = Math.max(this.longestStep, performance.now() - start);
        this.finish(next.value);
        return;
      }
      if (performance.now() - start > budget) break;
    }
    this.longestStep = Math.max(this.longestStep, performance.now() - start);
  }

  /** The new ground in, the old disposed, the map's look; the tank at its start; then wait for the guest or fade in. */
  private finish(group: Group | null): void {
    this.steps = null;
    const map = activeMap();
    if (group) this.swapGround(group);
    this.drawn = map.id;
    if (this.ground) this.ground.visible = settings.ground;
    this.applyLook(lookNow(map));
    if (netLink.isHost && !this.opening) {
      // As a mode's Start does (docs/maps-plan.md): the tank at the map's start, mended, warm; the rack full.
      repairTank();
      // Left for HQ while the map was building: parked, as HQ keeps it (docs/tank-park.md).
      if (seating.atHq) parkTank();
      else resetTank('warm');
    }
    if (!this.opening) resetLoading();
    this.opening = false;
    console.info(`[Map] ${map.name} built (${this.stepCount} steps, longest ${this.longestStep.toFixed(1)} ms)`);
    this.sw.built();
    if (!netLink.isHost) {
      netLink.sendEvent(mapReadyEvent(mapGeneration.value));
      this.runPending();
      this.sw.show();
    }
  }

  stopModesNow(): void {
    this.stopModes();
    // A game picked just before (waiting for its map) doesn't start behind HQ.
    this.pending = null;
  }

  /** Host: whatever mode is on stops, as Stop would (its word goes to the guest). */
  private stopModes(): void {
    stopRide();
    if (shownRun().phase !== 'idle') stopRun();
    if (shownScenario().phase !== 'off') stopScenario();
    if (shownEscort().phase !== 'off') stopEscort();
    if (shownHill().phase !== 'off') stopHill();
    if (shownAmbush().phase !== 'off') stopMissionRun('ambush');
    if (shownNav().on) stopMapCourse();
    if (shownReport().mission !== '') stopMarch();
  }

  /** The choice waiting for this map, if any. */
  private runPending(): void {
    const pending = this.pending;
    if (pending == null || pending.map !== activeMap() || this.sw.phase === 'build') return;
    this.pending = null;
    pending.action();
  }

  /** The group the ground's chunk meshes hang in. */
  private groundGroup(): Object3D | null {
    let found: Object3D | null = null;
    this.ground?.traverse((o) => {
      if (found == null && o.name === 'Ground' && o.children.some((c) => c instanceof Mesh && c.name.startsWith('Ground '))) found = o;
    });
    return found ?? (this.ground?.name === 'Ground' ? this.ground : null);
  }

  /** The ground's chunks if they are map `id`'s. */
  chunksOf(id: string): Mesh[] {
    return this.drawn === id ? this.groundMeshes() : [];
  }

  private groundMeshes(): Mesh[] {
    const group = this.groundGroup();
    return group ? (group.children.filter((c) => c instanceof Mesh && c.name.startsWith('Ground ')) as Mesh[]) : [];
  }

  /** The new map's chunks in place of the old's, in the same group (systems hang their own things on the ground beside them). */
  private swapGround(next: Group): void {
    const group = this.groundGroup();
    if (group == null) return;
    for (const mesh of this.groundMeshes()) {
      mesh.removeFromParent();
      // The ground's material is shared by every map's chunks; only the geometry goes.
      mesh.geometry.dispose();
    }
    // A copy: add() takes each mesh out of next.children.
    // oxlint-disable-next-line unicorn/no-useless-spread
    for (const mesh of [...next.children]) group.add(mesh);
    group.userData.map = next.userData.map;
    groundSwaps++;
  }

  /** The map's sky and the light it casts (the level root's DomeGradient and IBLGradient, with _needsUpdate: AGENTS.md). */
  private applyLook(look: MapLook): void {
    if (look === this.look) return;
    const level = this.world.activeLevel.peek();
    if (level == null) return;
    if (level.hasComponent(DomeGradient)) {
      level.getVectorView(DomeGradient, 'sky').set(look.dome.sky);
      level.getVectorView(DomeGradient, 'equator').set(look.dome.equator);
      level.getVectorView(DomeGradient, 'ground').set(look.dome.ground);
      level.setValue(DomeGradient, '_needsUpdate', true);
    }
    if (level.hasComponent(IBLGradient)) {
      level.getVectorView(IBLGradient, 'sky').set(look.light.sky);
      level.getVectorView(IBLGradient, 'equator').set(look.light.equator);
      level.getVectorView(IBLGradient, 'ground').set(look.light.ground);
      level.setValue(IBLGradient, '_needsUpdate', true);
    }
    this.look = look;
  }

  /** The whole view as dark as `fade`: the seat's Head Fade takes it (SeatSystem), on the flat page too. */
  private setFade(fade: number): void {
    seating.mapDark = fade;
  }

  /** The menu's line. */
  status(): string {
    const target = this.sw.target;
    if (target && this.sw.busy) return `Going to ${theMap(target)}`;
    return `On ${theMap(activeMap())}`;
  }

  /**
   * The words in the black while a switch is under way: what is loading, or
   * who is waited for. They come and go with the fade, and a row of dots
   * under them moves on while the ground builds. A note (another version's
   * game) shows on a board over the view for a few seconds.
   */
  private showSign(delta: number): void {
    const sw = this.sw;
    const target = sw.target;
    if (sw.busy && target) {
      // Fading back in, the last words stay as they fade.
      if (sw.phase !== 'in') {
        const text = sw.phase === 'wait' && netLink.isHost ? 'Waiting for your crewmate' : `Loading ${theMap(target)}`;
        this.dotTime += delta;
        const step = this.dotTime >= DOT_SECONDS;
        if (step) {
          this.dotTime = 0;
          this.dots = (this.dots + 1) % 4;
        }
        if (text !== this.signText || !this.onBlack || step) this.sayOnBlack(text);
      }
      if (this.signMaterial.opacity !== sw.fade) this.signMaterial.opacity = sw.fade;
    } else if (this.onBlack) {
      this.onBlack = false;
      this.signText = '';
      this.dots = 0;
      this.dotTime = 0;
    }
    const show = this.onBlack || this.sayUntil > performance.now();
    if (show !== this.sign.visible) this.sign.setVisible(show, 'setup');
    if (show) this.sign.follow(this.world.visibilityState.peek() !== VisibilityState.NonImmersive ? this.player.head : this.camera, delta);
  }

  /** The loading words, light on the black with no board, and the dots under them. */
  private sayOnBlack(text: string): void {
    this.signText = text;
    this.onBlack = true;
    this.sayUntil = 0;
    const { ctx, width, height } = this.sign;
    ctx.clearRect(0, 0, width, height);
    ctx.fillStyle = '#e8e0d0';
    ctx.textAlign = 'center';
    ctx.font = '44px sans-serif';
    ctx.fillText(text, width / 2, 92, width - 40);
    for (let i = 0; i < 3; i++) {
      ctx.globalAlpha = i < this.dots ? 0.9 : 0.25;
      ctx.beginPath();
      ctx.arc(width / 2 + (i - 1) * 34, 146, 7, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    this.sign.refresh();
  }

  private sayUntil = 0;

  /** A note on a board over the view that stays a few seconds (another version's game). */
  private say(text: string): void {
    this.signText = text;
    this.onBlack = false;
    this.sayUntil = performance.now() + 4000;
    this.signMaterial.opacity = 1;
    const { ctx, width, height } = this.sign;
    drawSignBackground(ctx, width, height);
    ctx.fillStyle = '#f4ead8';
    ctx.textAlign = 'center';
    ctx.font = 'bold 40px sans-serif';
    ctx.fillText(text, width / 2, height / 2 + 14, width - 30);
    this.sign.refresh();
  }
}
