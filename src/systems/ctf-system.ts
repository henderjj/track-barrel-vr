import { BackSide, createSystem, Mesh, MeshBasicMaterial, SphereGeometry } from '@iwsdk/core';
import {
  AERIAL_AT,
  createDropRing,
  createDroppedFlag,
  createMast,
  createMastFlag,
  createPennant,
  createRingFill,
  DROP_FLAG_TRAVEL,
  dropStakeAt,
  FILL_PIECE_VERTICES,
  MARKER_FLAG_VERTICES,
  MAST_FLAG_TRAVEL,
} from '../scene-assets/ctf-flag.scene-asset.js';
import { DROP_MARK, droppedDown, FLAG_RAISE_SPEED, flagDown, RING_MARK, ringFilled } from '../sim/ctf-zone.js';
import { createEnemyGun } from '../scene-assets/enemy-gun.scene-asset.js';
import { SMOKE_LIFE } from '../sim/ammo.js';
import { type CtfPractice, type CtfSettings, type CtfShared, crewFade } from '../sim/ctf.js';
import { frameDelta } from '../sim/frame-clock.js';
import { activeMap } from '../sim/maps/active-map.js';
import { GUN_FIRST, MAX_GUNS } from '../sim/tank-ai.js';
import { groundHeight, wrapTile } from '../sim/terrain.js';
import { tankState } from './drive-system.js';
import { laySmoke } from './smoke-system.js';
import { ctfSettings, ctfShown, ctfStatus, fightRosterShown, setCtfSetting, startCtf, stopCtf, unitDrawn } from './units-system.js';
import { hideInsideHull } from './hull-clip.js';
import { castsBlob } from './sun-system.js';

interface CtfDebug {
  /** The match as this page shows it, its settings and line, and what is drawn: each flag's mast flag shown, its pennant's place, the guns. */
  state(): CtfShared & {
    settings: CtfSettings;
    line: string;
    drawn: {
      mastFlag: boolean[];
      pennant: (null | { x: number; z: number })[];
      guns: { team: number; alive: boolean }[];
      /** How far each mast's flag is shown down from where it flies, m; how many of each ring's kerb pieces are filled; whether each dropped flag's ring of stakes shows, and how far its pennant is down, m. */
      flagDown: number[];
      ringFill: number[];
      dropRing: boolean[];
      droppedDown: number[];
    };
    fade: number;
  };
  /** Missions → Capture the flag → Start, or a practice shortcut; Stop; a setting. */
  start(practice?: CtfPractice): void;
  stop(): void;
  set(change: Partial<CtfSettings>): void;
}

/** The ring's kerb pieces. */
const RING_PIECES = RING_MARK.kerb.pieces;

/** The fade's sphere round the eyes, m. */
const FADE_RADIUS = 0.4;

/**
 * Capture the flag as both pages draw it (F5.22, docs/ctf.md): each farm's
 * mast and ring, its flag on the mast while it is home, the flag on its
 * carrier's aerial or standing where it was dropped, both teams' guns dug
 * in round the farms while a match is on, and the fade to black and back
 * when the crew's tank is replaced. The match itself (src/sim/ctf.ts) is
 * run and shared by UnitsSystem, after which this is registered.
 */
export class CtfSystem extends createSystem({}) {
  private masts: Mesh[] = [];
  private mastFlags: Mesh[] = [];
  private pennants: Mesh[] = [];
  private dropped: Mesh[] = [];
  private droppedStakes: Mesh[] = [];
  /** Each ring's fill as the flag is taken, each dropped flag's ring of stakes (docs/ctf-zone.md). */
  private ringFills: Mesh[] = [];
  private dropRings: Mesh[] = [];
  /** The stakes' own heights, to stand each on the ground where a flag drops; where each ring last stood, world. */
  private stakeBase: Float32Array[] = [];
  private readonly dropRingAt = [
    { x: Number.NaN, z: Number.NaN },
    { x: Number.NaN, z: Number.NaN },
  ];
  /** How far each mast's flag is shown down, m, eased back up when a take is given up; each dropped pennant's, m. */
  private readonly shownDown = [0, 0];
  private readonly shownDroppedDown = [0, 0];
  /** Who each ring's fill was turned towards (a fight id), -1. */
  private readonly fillBy = [-1, -1];
  private guns: Mesh[] = [];
  private gunWrecks: Mesh[] = [];
  private black!: Mesh;
  private time = 0;
  /** When the crew's replacement tank arrived (this page's clock), for the fade back in. */
  private backAt = -100;
  private wasDown = false;
  private fade = 0;
  private readonly at = { x: 0, z: 0, heading: 0, carrying: false, alive: false };
  private readonly pennantAt: (null | { x: number; z: number })[] = [null, null];
  /** Each pennant's place, made once and pointed to by pennantAt while it flies: set every frame. */
  private readonly pennantPlace = [
    { x: 0, z: 0 },
    { x: 0, z: 0 },
  ];
  /** The carriers' smoke this page has laid: up to this match time, s, and the match's time last frame (a new match starts it again). */
  private smokeTo = -1;
  private matchTime = 0;

  init(): void {
    const ground = this.world.getSceneEntity('ground') ?? null;
    const add = <T extends Mesh>(mesh: T): T => {
      mesh.visible = false;
      if (ground) this.world.createTransformEntity(mesh, { parent: ground });
      return mesh;
    };
    // What the tank drives through (masts, flags, stakes) or into (the guns) is cut away inside it (docs/hull-inside.md); the rings lie on the ground, under it.
    const hidden = <T extends Mesh>(mesh: T): T => {
      hideInsideHull(mesh);
      return mesh;
    };
    for (let t = 0; t < 2; t++) {
      this.masts.push(hidden(add(createMast(t))));
      this.mastFlags.push(hidden(add(createMastFlag(t))));
      this.pennants.push(hidden(add(createPennant(t))));
      this.dropped.push(hidden(add(createDroppedFlag(t, 'flag'))));
      this.droppedStakes.push(hidden(add(createDroppedFlag(t, 'stake'))));
      this.ringFills.push(add(createRingFill(t)));
      const ring = add(createDropRing(t));
      this.dropRings.push(ring);
      this.stakeBase.push(Float32Array.from(ring.geometry.getAttribute('position').array as Float32Array));
    }
    for (let g = 0; g < 2 * MAX_GUNS; g++) {
      this.guns.push(hidden(add(createEnemyGun(g))));
      this.gunWrecks.push(hidden(add(createEnemyGun(g, true))));
      castsBlob(this.guns[g], 'gun');
      castsBlob(this.gunWrecks[g], 'gun');
    }
    // Black round the eyes, drawn over everything, as the map switch's fade.
    this.black = new Mesh(
      new SphereGeometry(FADE_RADIUS, 16, 12),
      new MeshBasicMaterial({ color: 0x000000, side: BackSide, transparent: true, opacity: 0, depthTest: false, depthWrite: false }),
    );
    this.black.name = 'CTF Fade';
    this.black.frustumCulled = false;
    this.black.renderOrder = 998;
    this.black.visible = false;
    this.camera.add(this.black);
    this.cleanupFuncs.push(() => this.black.removeFromParent());

    const self = this;
    (window as unknown as { __ctf: CtfDebug }).__ctf = {
      state: () => {
        const s = ctfShown();
        return {
          ...s,
          score: [...s.score] as [number, number],
          flags: [{ ...s.flags[0] }, { ...s.flags[1] }],
          wrecks: [...s.wrecks],
          smoke: [...s.smoke],
          stats: { ...s.stats, returns: [...s.stats.returns] as [number, number], lost: [...s.stats.lost] as [number, number] },
          settings: { ...ctfSettings() },
          line: ctfStatus(),
          drawn: {
            mastFlag: self.mastFlags.map((m) => m.visible),
            pennant: self.pennantAt.map((p) => (p ? { ...p } : null)),
            guns: self.guns.map((m, g) => ({ team: g < MAX_GUNS ? 0 : 1, alive: m.visible })),
            flagDown: [...self.shownDown],
            ringFill: self.ringFills.map((m) => (m.visible ? m.geometry.drawRange.count / FILL_PIECE_VERTICES : 0)),
            dropRing: self.dropRings.map((m) => m.visible),
            droppedDown: [...self.shownDroppedDown],
          },
          fade: self.fade,
        };
      },
      start: (practice) => startCtf(practice),
      stop: () => stopCtf(),
      set: (change) => setCtfSetting(change),
    };
  }

  update(iwsdkDelta: number, time: number): void {
    const delta = frameDelta(iwsdkDelta, time);
    this.time += Math.min(delta, 0.25);
    const map = activeMap();
    const teams = map.teams;
    const s = ctfShown();
    // The ground is drawn at the tank's position less whole tiles: world points are drawn that much nearer.
    const tank = tankState();
    const offX = tank.x - wrapTile(tank.x);
    const offZ = tank.z - wrapTile(tank.z);
    const ease = Math.min(delta, 0.1);
    for (let t = 0; t < 2; t++) {
      const team = teams?.[t];
      this.masts[t].visible = !!team;
      this.mastFlags[t].visible = false;
      this.pennants[t].visible = false;
      this.dropped[t].visible = false;
      this.droppedStakes[t].visible = false;
      this.ringFills[t].visible = false;
      this.dropRings[t].visible = false;
      this.pennantAt[t] = null;
      if (!team) continue;
      const y = groundHeight(team.flag.x, team.flag.z);
      this.masts[t].position.set(team.flag.x - offX, y, team.flag.z - offZ);
      const match = s.phase !== 'off';
      const flag = s.flags[t];
      // The flag comes down its mast as it is taken, and goes back up if the taker gives up (docs/ctf-zone.md).
      const down = match ? flagDown(s, t, MAST_FLAG_TRAVEL) : 0;
      // Back up at once once it has left its mast: it is hidden till it comes home, and then flies at the top.
      this.shownDown[t] =
        flag.at !== 'home' ? 0 : down >= this.shownDown[t] ? down : Math.max(down, this.shownDown[t] - FLAG_RAISE_SPEED * ease);
      this.mastFlags[t].position.copy(this.masts[t].position);
      this.mastFlags[t].position.y -= this.shownDown[t];
      // Home (or no match): on the mast, the ring filling with the taker's colour. Carried by an AI tank: on its aerial. Dropped: on a stake where it lies.
      if (!match || flag.at === 'home') {
        this.mastFlags[t].visible = true;
        if (match) this.drawFill(t, s, team.flag.x, team.flag.z);
        continue;
      }
      if (flag.at === 'carried') {
        // The crew's own tank is drawn from inside: its flag is on the board.
        if (flag.carrier === 0 || !unitDrawn(flag.carrier, this.at)) continue;
        const yaw = this.at.heading + Math.PI;
        const c = Math.cos(yaw);
        const sn = Math.sin(yaw);
        const x = this.at.x + AERIAL_AT[0] * c + AERIAL_AT[2] * sn;
        const z = this.at.z - AERIAL_AT[0] * sn + AERIAL_AT[2] * c;
        const p = this.pennants[t];
        p.position.set(x - offX, groundHeight(x, z), z - offZ);
        p.rotation.set(0, yaw, 0);
        p.visible = true;
        this.pennantAt[t] = this.placePennant(t, x, z);
      } else {
        const d = this.dropped[t];
        const stake = this.droppedStakes[t];
        stake.position.set(flag.x - offX, groundHeight(flag.x, flag.z), flag.z - offZ);
        stake.visible = true;
        // Its pennant comes down the stake as it is picked up or sent home.
        const target = droppedDown(s, t) * DROP_FLAG_TRAVEL;
        this.shownDroppedDown[t] =
          target >= this.shownDroppedDown[t] ? target : Math.max(target, this.shownDroppedDown[t] - FLAG_RAISE_SPEED * ease);
        d.position.copy(stake.position);
        d.position.y -= this.shownDroppedDown[t];
        d.visible = true;
        this.pennantAt[t] = this.placePennant(t, flag.x, flag.z);
        this.drawDropRing(t, flag.x, flag.z, stake.position.x, stake.position.y, stake.position.z);
      }
      if (flag.at !== 'dropped') this.shownDroppedDown[t] = 0;
    }
    this.drawGuns(offX, offZ);
    this.drawFade(s);
    this.laySmoke(s);
  }

  /**
   * Team `t`'s ring's fill (docs/ctf-zone.md): as many kerb pieces in the
   * taker's colour as the take has done, from the piece nearest the taker
   * on round, so a full ring means the flag is taken.
   */
  private drawFill(t: number, s: Readonly<CtfShared>, fx: number, fz: number): void {
    const fill = this.ringFills[t];
    const n = ringFilled(s, t);
    const by = s.flags[t].by;
    if (n <= 0 || by < 0) {
      this.fillBy[t] = -1;
      return;
    }
    if (this.fillBy[t] !== by) {
      // Turned once, as the take starts, to begin where the taker sits.
      this.fillBy[t] = by;
      let x = fx;
      let z = fz;
      if (by === 0) {
        const tank = tankState();
        x = tank.x;
        z = tank.z;
      } else if (unitDrawn(by, this.at)) {
        x = this.at.x;
        z = this.at.z;
      }
      // A whole number of pieces round, so each cap sits on its own kerb piece (else the kerb's joints show through).
      const step = (2 * Math.PI) / RING_PIECES;
      fill.rotation.set(0, Math.round((Math.atan2(x - fx, z - fz) - step / 2) / step) * step, 0);
    }
    fill.position.copy(this.masts[t].position);
    fill.geometry.setDrawRange(0, n * FILL_PIECE_VERTICES);
    fill.visible = true;
  }

  /** A dropped flag's ring of stakes round it, each stood on the ground where it is (moved only when the flag drops somewhere new). */
  /** Team `t`'s pennant at (x, z), in its own object: no allocation. */
  private placePennant(t: number, x: number, z: number): { x: number; z: number } {
    const place = this.pennantPlace[t];
    place.x = x;
    place.z = z;
    return place;
  }

  private drawDropRing(t: number, wx: number, wz: number, x: number, y: number, z: number): void {
    const ring = this.dropRings[t];
    const at = this.dropRingAt[t];
    if (at.x !== wx || at.z !== wz) {
      at.x = wx;
      at.z = wz;
      const position = ring.geometry.getAttribute('position');
      const array = position.array as Float32Array;
      const base = this.stakeBase[t];
      for (let k = 0; k < DROP_MARK.count; k++) {
        const [sx, sz] = dropStakeAt(k);
        const dy = groundHeight(wx + sx, wz + sz) - y;
        for (let i = k * MARKER_FLAG_VERTICES; i < (k + 1) * MARKER_FLAG_VERTICES; i++) array[i * 3 + 1] = base[i * 3 + 1] + dy;
      }
      position.needsUpdate = true;
      ring.geometry.computeBoundingSphere();
    }
    ring.position.set(x, y, z);
    ring.visible = true;
  }

  /** The carriers' smoke mortars (docs/ctf.md, "Getting away"): each new cloud the match lists, laid on this page as a smoke round's, as old as the match says. */
  private laySmoke(s: Readonly<CtfShared>): void {
    if (s.phase === 'off' || s.time < this.matchTime - 1) this.smokeTo = -1;
    this.matchTime = s.time;
    const smoke = s.smoke;
    const from = this.smokeTo;
    for (let k = 0; k + 2 < smoke.length; k += 3) {
      const laidAt = smoke[k + 2];
      if (laidAt <= from) continue;
      this.smokeTo = Math.max(this.smokeTo, laidAt);
      const age = Math.max(0, s.time - laidAt);
      if (age >= SMOKE_LIFE) continue;
      laySmoke(smoke[k], groundHeight(smoke[k], smoke[k + 1]), smoke[k + 1], age);
    }
  }

  /** Both teams' guns while a match has them: whole or wrecked, as the fight's roster says. */
  private drawGuns(offX: number, offZ: number): void {
    const teams = activeMap().teams;
    const s = ctfShown();
    for (let g = 0; g < 2 * MAX_GUNS; g++) {
      const team = g < MAX_GUNS ? 0 : 1;
      const spot = teams?.[team].guns[g % MAX_GUNS];
      const state = s.phase !== 'off' ? gunState(GUN_FIRST + g) : null;
      const whole = this.guns[g];
      const wreck = this.gunWrecks[g];
      whole.visible = !!spot && state === 'alive';
      wreck.visible = !!spot && state === 'out';
      if (!spot || state === null) continue;
      const mesh = state === 'alive' ? whole : wreck;
      mesh.position.set(spot.x - offX, groundHeight(spot.x, spot.z), spot.z - offZ);
      mesh.rotation.set(0, spot.yaw, 0);
    }
  }

  /** The fade to black before the crew's replacement tank, and back in after. */
  private drawFade(s: Readonly<CtfShared>): void {
    const down = s.phase === 'on' && s.crewDown >= 0;
    if (this.wasDown && !down && s.phase === 'on') this.backAt = this.time;
    this.wasDown = down;
    const fade = down ? crewFade(s.crewDown, 0) : crewFade(-1, this.time - this.backAt);
    this.fade = fade;
    const material = this.black.material as MeshBasicMaterial;
    if (material.opacity !== fade) material.opacity = fade;
    this.black.visible = fade > 0;
  }
}

/** Gun `id`'s state from the fight's roster as this page has it: in action, knocked out, or not there. */
function gunState(id: number): 'alive' | 'out' | null {
  const f = fightRosterShown();
  const j = f.on ? f.ids.indexOf(id) : -1;
  if (j < 0) return null;
  return f.alive[j] ? 'alive' : 'out';
}
