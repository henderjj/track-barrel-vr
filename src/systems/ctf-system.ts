import { BackSide, createSystem, Mesh, MeshBasicMaterial, SphereGeometry } from '@iwsdk/core';
import { createDroppedFlag, createMast, createMastFlag, createPennant, AERIAL_AT } from '../scene-assets/ctf-flag.scene-asset.js';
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

interface CtfDebug {
  /** The match as this page shows it, its settings and line, and what is drawn: each flag's mast flag shown, its pennant's place, the guns. */
  state(): CtfShared & {
    settings: CtfSettings;
    line: string;
    drawn: { mastFlag: boolean[]; pennant: (null | { x: number; z: number })[]; guns: { team: number; alive: boolean }[] };
    fade: number;
  };
  /** Missions → Capture the flag → Start, or a practice shortcut; Stop; a setting. */
  start(practice?: CtfPractice): void;
  stop(): void;
  set(change: Partial<CtfSettings>): void;
}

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
    for (let t = 0; t < 2; t++) {
      this.masts.push(add(createMast(t)));
      this.mastFlags.push(add(createMastFlag(t)));
      this.pennants.push(add(createPennant(t)));
      this.dropped.push(add(createDroppedFlag(t)));
    }
    for (let g = 0; g < 2 * MAX_GUNS; g++) {
      this.guns.push(add(createEnemyGun(g)));
      this.gunWrecks.push(add(createEnemyGun(g, true)));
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
    for (let t = 0; t < 2; t++) {
      const team = teams?.[t];
      this.masts[t].visible = !!team;
      this.mastFlags[t].visible = false;
      this.pennants[t].visible = false;
      this.dropped[t].visible = false;
      this.pennantAt[t] = null;
      if (!team) continue;
      const y = groundHeight(team.flag.x, team.flag.z);
      this.masts[t].position.set(team.flag.x - offX, y, team.flag.z - offZ);
      this.mastFlags[t].position.copy(this.masts[t].position);
      const match = s.phase !== 'off';
      const flag = s.flags[t];
      // Home (or no match): on the mast. Carried by an AI tank: on its aerial. Dropped: on a stake where it lies.
      if (!match || flag.at === 'home') {
        this.mastFlags[t].visible = true;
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
        this.pennantAt[t] = { x, z };
      } else {
        const d = this.dropped[t];
        d.position.set(flag.x - offX, groundHeight(flag.x, flag.z), flag.z - offZ);
        d.visible = true;
        this.pennantAt[t] = { x: flag.x, z: flag.z };
      }
    }
    this.drawGuns(offX, offZ);
    this.drawFade(s);
    this.laySmoke(s);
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
