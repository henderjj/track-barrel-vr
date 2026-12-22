import { createSystem, type InstancedBufferAttribute, type InstancedMesh } from '@iwsdk/core';
import { onSettingChange } from '../live-settings.js';
import { createPuffs } from '../scene-assets/puff.scene-asset.js';
import { settings } from '../settings.js';
import type { Vec3 } from '../sim/ballistics.js';
import { driveHeight } from '../sim/course.js';
import {
  createDustTrail,
  type DustTrail,
  type GunSize,
  gunBlast,
  PUFF_KINDS,
  PUFF_MAX,
  type PuffKind,
  Puffs,
  shellStrike,
  type StrikeKind,
  trackDust,
  type TrackFootprint,
} from '../sim/effects.js';
import { HULL_REAR, TRACK } from '../sim/exterior.js';
import { frameDelta } from '../sim/frame-clock.js';
import { surfaceAt } from '../sim/ground-surface.js';
import { onMapChange } from '../sim/maps/active-map.js';
import { wrapTile } from '../sim/terrain.js';
import { tankState } from './drive-system.js';
import { hideInsideHull } from './hull-clip.js';

/** Dust trails kept at once: the crew's tank (0), the AI tanks (UNIT_TRAILS + k), the enemies' (ENEMY_TRAILS + i). */
const TRAILS = 96;
export const UNIT_TRAILS = 1;
export const ENEMY_TRAILS = 40;

/** The crew's Sherman's tracks: their middles either side and their ends behind and ahead of the hull's middle, m. */
const OWN_TRACKS: TrackFootprint = { gauge: TRACK.x, rear: HULL_REAR.bellyEnd, front: 2.75 };
/** A trail not fed for this long starts afresh, s. */
const TRAIL_STALE = 0.5;
/** A track's surface is looked up again once it has moved this far, m, or this long has passed, s. */
const SURFACE_EVERY = { metres: 2, seconds: 0.6 } as const;

let active: EffectsSystem | null = null;

/** A gun fired from world point `from` along unit `dir`: its smoke, the dust its blast raises, and a fireball at the muzzle if `flash`. */
export function effectsGunFired(from: Readonly<Vec3>, dir: Readonly<Vec3>, size: GunSize, flash = false): void {
  active?.gunFired(from, dir, size, flash);
}

/** A shell struck at world point `at`: what it throws up by `kind` and the ground there. */
export function effectsShellStruck(at: Readonly<Vec3>, kind: StrikeKind): void {
  active?.shellStruck(at, kind);
}

/**
 * Tank `trail` (UNIT_TRAILS + its index, or ENEMY_TRAILS + its) is drawn at
 * world (x, z) facing `heading` (forward −z turned by it): call each frame
 * it is drawn, and its tracks throw up dust by how fast it moves and turns
 * (worked out from where it was drawn before, so a guest's copy does too).
 */
export function effectsTrackDust(trail: number, x: number, z: number, heading: number, foot: TrackFootprint): void {
  active?.follow(trail, x, z, heading, foot);
}

interface EffectsDebug {
  state(): { on: boolean; count: number; drawn: number; laid: Record<PuffKind, number>; byKind: Record<string, number> };
  /** A gun firing from world (x, y, z) towards heading `yaw` (rad, forward −z turned by it), as the crew's own does unless `size` says. */
  fire(x: number, y: number, z: number, yaw: number, size?: GunSize): void;
  /** A shell striking at world (x, y, z). */
  strike(x: number, y: number, z: number, kind: StrikeKind): void;
  /** A tank `trail` drawn at world (x, z) facing `heading` this frame, as the AI tanks' systems tell it (tests: call it each frame as it moves). */
  follow(trail: number, x: number, z: number, heading: number): void;
  clear(): void;
}

/**
 * The battle effects (F6.2, docs/effects.md): every puff of dust, gun smoke,
 * dirt, spray, fire and every spark, as one instanced mesh of low-poly
 * balls on the ground (one draw call), so they stay put in the world as the
 * tank drives and the sights and periscopes see them as the eye does.
 *
 * Other systems lay puffs through `effectsGunFired`, `effectsShellStruck`
 * and `effectsTrackDust`; this system throws up the crew's own tank's dust,
 * moves every puff on and draws them. Nothing goes over the network: each
 * page lays its own puffs for the shots, strikes and tanks it shows. After
 * every system that lays puffs, before the sights draw.
 */
export class EffectsSystem extends createSystem({}) {
  readonly puffs = new Puffs();
  private mesh!: InstancedMesh;
  private look!: InstancedBufferAttribute;
  private color!: InstancedBufferAttribute;
  private time = 0;
  private readonly trails: DustTrail[] = Array.from({ length: TRAILS }, () => createDustTrail());
  private readonly trailAt = new Float64Array(TRAILS).fill(-1);
  private readonly surfaceAt = new Float64Array(TRAILS).fill(-100);
  private readonly surfaceX = new Float64Array(TRAILS);
  private readonly surfaceZ = new Float64Array(TRAILS);
  /** Each trail's last place and heading, and its speed and turn worked out from them (eased). */
  private readonly lastX = new Float64Array(TRAILS);
  private readonly lastZ = new Float64Array(TRAILS);
  private readonly lastHeading = new Float64Array(TRAILS);
  private readonly lastTime = new Float64Array(TRAILS).fill(-1);
  private readonly speed = new Float64Array(TRAILS);
  private readonly yawRate = new Float64Array(TRAILS);
  private drawn = 0;

  init(): void {
    active = this;
    this.mesh = createPuffs();
    this.look = this.mesh.geometry.getAttribute('puffLook') as InstancedBufferAttribute;
    this.color = this.mesh.instanceColor!;
    hideInsideHull(this.mesh);
    this.mesh.visible = settings.effects;
    const ground = this.world.getSceneEntity('ground') ?? null;
    if (ground) this.world.createTransformEntity(this.mesh, { parent: ground });
    else console.warn('[Effects] no ground in the scene');
    this.cleanupFuncs.push(
      // The old map's dust doesn't hang over the new one.
      onMapChange(() => this.puffs.clear()),
      onSettingChange((key) => {
        if (key !== 'effects') return;
        this.mesh.visible = settings.effects;
        if (!settings.effects) this.puffs.clear();
      }),
      () => {
        if (active === this) active = null;
      },
    );

    const self = this;
    (window as unknown as { __effects: EffectsDebug }).__effects = {
      state: () => {
        const byKind: Record<string, number> = {};
        for (let i = 0; i < PUFF_MAX; i++) {
          if (!self.puffs.alive(i)) continue;
          const kind = PUFF_KINDS[self.puffs.kind[i]];
          byKind[kind] = (byKind[kind] ?? 0) + 1;
        }
        return { on: settings.effects, count: self.puffs.count(), drawn: self.drawn, laid: { ...self.puffs.laid }, byKind };
      },
      fire: (x, y, z, yaw, size = 'tank') => self.gunFired([x, y, z], [-Math.sin(yaw), 0, -Math.cos(yaw)], size, size === 'tank'),
      strike: (x, y, z, kind) => self.shellStruck([x, y, z], kind),
      follow: (trail, x, z, heading) => self.follow(trail, x, z, heading, OWN_TRACKS),
      clear: () => self.puffs.clear(),
    };
  }

  gunFired(from: Readonly<Vec3>, dir: Readonly<Vec3>, size: GunSize, flash: boolean): void {
    if (!settings.effects) return;
    gunBlast(this.puffs, from, dir, driveHeight(from[0], from[2]), surfaceAt(from[0], from[2]), size, flash);
  }

  shellStruck(at: Readonly<Vec3>, kind: StrikeKind): void {
    if (!settings.effects) return;
    shellStrike(this.puffs, at, kind, surfaceAt(at[0], at[2]));
  }

  /** A tank drawn at (x, z) facing `heading`: its speed and turn from where it was drawn last, then its dust. */
  follow(trail: number, x: number, z: number, heading: number, foot: TrackFootprint): void {
    if (trail < 0 || trail >= TRAILS) return;
    const dt = this.time - this.lastTime[trail];
    const fresh = this.lastTime[trail] < 0 || dt > TRAIL_STALE;
    if (!fresh && dt <= 0) return;
    const dx = x - this.lastX[trail];
    const dz = z - this.lastZ[trail];
    this.lastX[trail] = x;
    this.lastZ[trail] = z;
    const turned = Math.atan2(Math.sin(heading - this.lastHeading[trail]), Math.cos(heading - this.lastHeading[trail]));
    this.lastHeading[trail] = heading;
    this.lastTime[trail] = this.time;
    // A tank put somewhere new (a new life, the map's wrap) jumps: no speed from that.
    if (fresh || dx * dx + dz * dz > 400) {
      this.speed[trail] = 0;
      this.yawRate[trail] = 0;
      return;
    }
    // Along its heading (forward is −z turned by it), eased over a few frames against a guest's jitter.
    const along = (-Math.sin(heading) * dx - Math.cos(heading) * dz) / dt;
    const ease = Math.min(1, dt * 8);
    this.speed[trail] += (along - this.speed[trail]) * ease;
    this.yawRate[trail] += (turned / dt - this.yawRate[trail]) * ease;
    this.dust(trail, x, z, heading, this.speed[trail], this.yawRate[trail], foot);
  }

  dust(trail: number, x: number, z: number, heading: number, speed: number, yawRate: number, foot: TrackFootprint): void {
    if (!settings.effects || trail < 0 || trail >= TRAILS) return;
    const last = this.trailAt[trail];
    const dt = last < 0 || this.time - last > TRAIL_STALE ? 0 : this.time - last;
    this.trailAt[trail] = this.time;
    if (dt <= 0) return;
    const t = this.trails[trail];
    // What each track runs on, looked up now and then (the roads' tests aren't free).
    const moved = Math.abs(x - this.surfaceX[trail]) + Math.abs(z - this.surfaceZ[trail]);
    if (moved > SURFACE_EVERY.metres || this.time - this.surfaceAt[trail] > SURFACE_EVERY.seconds) {
      this.surfaceAt[trail] = this.time;
      this.surfaceX[trail] = x;
      this.surfaceZ[trail] = z;
      // Right is forward (−sin, −cos) turned a quarter clockwise: (cos, −sin).
      const rx = Math.cos(heading) * foot.gauge;
      const rz = -Math.sin(heading) * foot.gauge;
      t.surface[0] = surfaceAt(x - rx, z - rz);
      t.surface[1] = surfaceAt(x + rx, z + rz);
    }
    trackDust(this.puffs, t, foot, x, driveHeight(x, z), z, heading, speed, yawRate, dt);
  }

  update(iwsdkDelta: number, time: number): void {
    const delta = frameDelta(iwsdkDelta, time);
    const dt = Math.min(delta, 0.25);
    this.time += dt;
    const tank = tankState();
    this.dust(0, tank.x, tank.z, tank.heading, tank.speed, tank.yawRate, OWN_TRACKS);
    this.puffs.step(dt);
    this.draw(tank.x - wrapTile(tank.x), tank.z - wrapTile(tank.z));
  }

  /** Every puff into the instanced mesh, in the ground's frame (the ground is drawn at the tank's place less whole tiles). */
  private draw(offX: number, offZ: number): void {
    const p = this.puffs;
    const m = this.mesh.instanceMatrix.array as Float32Array;
    const c = this.color.array as Float32Array;
    const l = this.look.array as Float32Array;
    let n = 0;
    if (this.mesh.visible) {
      for (let i = 0; i < PUFF_MAX; i++) {
        if (!p.alive(i)) continue;
        const r = p.radius(i);
        // Each puff turned its own way about the upright, so no two show the same facets.
        const turn = p.seed[i] * 6.2832;
        const cos = Math.cos(turn) * r;
        const sin = Math.sin(turn) * r;
        const e = n * 16;
        m[e] = cos;
        m[e + 1] = 0;
        m[e + 2] = -sin;
        m[e + 3] = 0;
        m[e + 4] = 0;
        m[e + 5] = r * p.squash[i];
        m[e + 6] = 0;
        m[e + 7] = 0;
        m[e + 8] = sin;
        m[e + 9] = 0;
        m[e + 10] = cos;
        m[e + 11] = 0;
        m[e + 12] = p.x[i] - offX;
        m[e + 13] = p.y[i];
        m[e + 14] = p.z[i] - offZ;
        m[e + 15] = 1;
        const k = n * 3;
        c[k] = p.red[i];
        c[k + 1] = p.green[i];
        c[k + 2] = p.blue[i];
        l[k] = p.fade(i);
        l[k + 1] = p.glow[i];
        l[k + 2] = p.seed[i];
        n++;
      }
    }
    if (n > 0 || this.drawn > 0) {
      this.mesh.instanceMatrix.clearUpdateRanges();
      this.mesh.instanceMatrix.addUpdateRange(0, n * 16);
      this.mesh.instanceMatrix.needsUpdate = true;
      this.color.clearUpdateRanges();
      this.color.addUpdateRange(0, n * 3);
      this.color.needsUpdate = true;
      this.look.clearUpdateRanges();
      this.look.addUpdateRange(0, n * 3);
      this.look.needsUpdate = true;
    }
    this.mesh.count = n;
    this.drawn = n;
  }
}
