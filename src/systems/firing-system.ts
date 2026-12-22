import { createSystem, type Mesh, Vector3 } from '@iwsdk/core';
import { createBurst, createTracer } from '../scene-assets/loading.scene-asset.js';
import { AMMO, type AmmoKind, ammoIndex, parseAmmo } from '../sim/ammo.js';
import {
  aimAt,
  armouredTargets,
  createShotResult,
  decideShot,
  boardMissCall,
  COURSE_TARGET_FIRST,
  describeRound,
  ENEMY_TARGET_FIRST,
  flyShell,
  SCATTER,
  scatterDir,
  syncCourseFaces,
  type HitFace,
  hullDirToWorld,
  hullToWorld,
  shellAt,
  shellVelocity,
  type ShotDecision,
  type ShotResult,
  softTargets,
  TARGET_NAMES,
  targetFaces,
  type Vec3,
} from '../sim/ballistics.js';
import { wrapTile } from '../sim/terrain.js';
import { onMapChange } from '../sim/maps/active-map.js';
import { commander, missCue } from '../sim/commander-voice.js';
import { settings } from '../settings.js';
import { barrelDirection, muzzlePoint } from '../sim/turret.js';
import { tankState } from './drive-system.js';
import { netLink } from './net-system.js';
import { aimTurret, turretState } from './turret-system.js';
import { frameDelta } from '../sim/frame-clock.js';
import type { StrikeKind } from '../sim/effects.js';
import { hideInsideHull } from './hull-clip.js';
import { effectsGunFired, effectsShellStruck } from './effects-system.js';

/** Shots followed at once: a tracer and a burst each. A gun that loads in about 5 s never has more than one or two in the air. */
const SHOTS = 4;
/** The tracer's length behind the shell, m (about a hundredth of a second of flight), and how far away it stops growing thinner, m. */
const TRACER_LENGTH = 7;
const TRACER_FULL_SIZE = 40;
/** The burst where a shell lands: how big it gets (m), how long it takes to grow and then to die away, s. An HE burst (F3.1) is bigger and lasts longer. */
const BURST = { dirt: 1.6, hit: 1.2, he: 4, grow: 0.12, fade: 0.7, heFade: 1.1 } as const;
/** A burst stays at least this big as seen, for each this many metres away (a 1.6 m burst would be a dot at 500 m), m. */
const BURST_FULL_SIZE = 250;

/** One shot as both pages follow it. */
interface Shot {
  /** Its id: the firing page's count, odd from a guest, even from the host. Negative for a free slot. */
  id: number;
  /** Its round (F3.1). */
  ammo: AmmoKind;
  origin: Vec3;
  dir: Vec3;
  /** Local time it left the muzzle, s. */
  firedAt: number;
  /** Where it goes, flown on this page for drawing (the host's word decides hits). */
  flight: ShotResult;
  /** Whether its burst has been set off. */
  landed: boolean;
  tracer: Mesh;
  burst: Mesh;
  hitBurst: Mesh;
  heBurst: Mesh;
}

/** What a shot's result says, kept for the board, the menu and the tests. */
export interface ShotRecord {
  id: number;
  /** Its round (F3.1). */
  ammo: AmmoKind;
  /** What the shell struck: a target (its index in `target`), the ground or nothing. */
  kind: ShotResult['kind'];
  target: number;
  /** The target it counts as hit (F3.1: a direct hit with AP or HE, or an HE burst beside a soft target; never smoke), or -1. */
  counted: number;
  /** How far from that target an HE round burst, m (NaN for a direct hit or none). */
  blast: number;
  point: Vec3;
  time: number;
  line: string;
}

/** Things that want to hear of every shot, this page's or the crewmate's (LoadingSystem recoils the gun and throws the casing). */
export const shotListeners = new Set<(own: boolean) => void>();

/** Things that want to hear where every shell lands, on both pages as each draws it: its round and the point, world space (SmokeSystem lays a smoke round's screen, F3.1). */
export const landedListeners = new Set<(ammo: AmmoKind, point: Readonly<Vec3>) => void>();

/**
 * The host's word on every shot, its own page's or the crewmate's: the
 * target it hit (an index into ballistics' targetFaces(): the range's three
 * targets first, as RANGE_TARGETS, then the biathlon course's boards; or
 * -1) and how long the shell
 * flies, s. Only the host hears these (F1.11's range run counts them).
 */
export const decidedListeners = new Set<(target: number, flight: number) => void>();

let active: FiringSystem | null = null;

/**
 * Whether target `i` (of targetFaces) is there to be hit (F3.2: an enemy
 * gun is only while its battery is on and the gun not yet knocked out).
 */
export function setFaceOff(i: number, off: boolean): void {
  const f = active?.faces[i];
  if (f) f.off = off;
}

/** Target `i` as the shells find it now (F3.3: an enemy tank's face moves as it drives), or null. */
export function liveFace(i: number): Readonly<HitFace> | null {
  return active?.faces[i] ?? null;
}

/** Move target `i` (F3.3: an enemy tank as it drives, its silhouette turned square to the crew's tank). */
export function setFacePose(i: number, pose: Readonly<Omit<HitFace, 'off'>>): void {
  const f = active?.faces[i];
  if (!f) return;
  f.x = pose.x;
  f.y = pose.y;
  f.z = pose.z;
  f.halfWidth = pose.halfWidth;
  f.halfHeight = pose.halfHeight;
  f.yaw = pose.yaw;
}

/** The gunner's page fires the gun: the shell, round `ammo`, leaves the muzzle as this page draws the tank and turret. LoadingSystem calls it once the breech has fired. */
export function fireShell(ammo: AmmoKind = 'ap'): void {
  active?.fire(ammo);
}

/** The last shot's result as a line ("Hit: the 250 m gun", "Miss the 500 m tank: 20 m short"), or '' before any. */
export function lastShotLine(): string {
  return active?.records[active.records.length - 1]?.line ?? '';
}

/** The last shot's result as this page has it (on a guest, once the host's word came), or null before any. */
export function lastShot(): Readonly<ShotRecord> | null {
  return active?.records[active.records.length - 1] ?? null;
}

/** One line for the menu: shots, hits and the last result. */
export function firingStatus(): string {
  const a = active;
  if (a == null || a.records.length === 0) return 'No shots yet';
  const hits = a.hits.reduce((n, h) => n + h, 0);
  return `${a.records.length} shots, ${hits} hits. ${lastShotLine()}`;
}

interface FiringDebug {
  /** Every shot's result so far, oldest first (on a guest, as the host decided it). */
  records(): ShotRecord[];
  /** Hits on each target, the range's three then the course's six (the host counts; a guest copies its word). */
  hits(): number[];
  /** Shots in the air now. */
  flying(): number;
  /** The commander's call on the last board miss that landed on this page, its lines joined ("missed-just-high just-right"), or ''. */
  missCall(): string;
  /** Fire a shell as if the breech had fired (tests): it leaves the muzzle as the turret is laid; AP unless `ammo` says. */
  fire(ammo?: AmmoKind): void;
  /** Where a shell (AP unless `ammo` says) from the muzzle as laid now would land, world space, and what it would hit. */
  predict(ammo?: AmmoKind): ShotRecord;
  /** The first course board's and the first enemy's index among the targets, on the map the crew is on (F5.13: the training area has no boards, the biathlon ground no range targets). */
  readonly boardFirst: number;
  readonly enemyFirst: number;
  /** Lay the gun on target `i` (the map's range targets, then its course's boards, then its enemies) from where the tank stands (tests; the page that owns the turret), for round `ammo` (AP unless said); `aboveBy` m higher or `rightBy` m right of its middle. */
  aimAt(i: number, ammo?: AmmoKind, rightBy?: number, aboveBy?: number): { yaw: number; elevation: number };
  /** Turn the gun's scatter on or off on this page (the tests load with `scatter=0`); returns whether it is on. */
  scatter(on?: boolean): boolean;
  readonly sent: number;
  readonly received: number;
}

/**
 * Firing (F1.10, docs/loading-firing.md): the shell's flight, its tracer
 * and where it lands. The gunner's page fires (LoadingSystem calls
 * fireShell when the trigger fires a loaded breech): the shell leaves the
 * muzzle as that page draws the tank and turret, so it goes where the
 * gunner aimed, and the shot goes to the other page as a reliable `shot`
 * event with its origin and direction in world space.
 *
 * Both pages fly every shot (src/sim/ballistics.ts is deterministic) and
 * draw its tracer and the burst where it lands; the host alone decides what
 * it hit and counts hits (plan §4.6), and tells a guest with `shot-hit`.
 * The tracers and bursts are children of the ground, so they stay put in
 * the world as the tank drives. Runs after TurretSystem and LoadingSystem.
 */
export class FiringSystem extends createSystem({}) {
  readonly records: ShotRecord[] = [];
  /** The last board miss's call (callMiss), for the tests. */
  private missCall = '';
  readonly hits: number[] = targetFaces().map(() => 0);
  readonly faces = targetFaces();
  /** The boards' version (src/sim/course.ts boardsVersion) the faces were last brought to: a race moves them. */
  private boardsSeen = -1;
  private soft = softTargets();
  private armoured = armouredTargets();
  private decision: ShotDecision = { target: -1, blast: Number.NaN };
  private shots: Shot[] = [];
  private count = 0;
  private time = 0;
  private sent = 0;
  private received = 0;
  private p: Vec3 = [0, 0, 0];
  private v: Vec3 = [0, 0, 0];
  private hull: Vec3 = [0, 0, 0];
  private dir = new Vector3();
  private back = new Vector3(0, 0, 1);
  private eye = new Vector3();
  private at = new Vector3();

  init(): void {
    active = this;
    const ground = this.world.getSceneEntity('ground') ?? null;
    if (ground == null) console.warn('[Firing] no ground in the scene');
    for (let i = 0; i < SHOTS; i++) {
      const tracer = createTracer();
      const burst = createBurst(false);
      const hitBurst = createBurst(true);
      const heBurst = createBurst('he');
      for (const mesh of [tracer, burst, hitBurst, heBurst]) {
        mesh.visible = false;
        mesh.frustumCulled = false;
        hideInsideHull(mesh);
        if (ground) this.world.createTransformEntity(mesh, { parent: ground });
      }
      this.shots.push({
        id: -1,
        ammo: 'ap',
        origin: [0, 0, 0],
        dir: [0, 0, -1],
        firedAt: 0,
        flight: createShotResult(),
        landed: true,
        tracer,
        burst,
        hitBurst,
        heBurst,
      });
    }

    // A new map has its own targets (F5.13): the faces and their kinds afresh, and nothing of the old map's still flying.
    this.cleanupFuncs.push(onMapChange(() => this.remap()));

    netLink.events.set('shot', (e) => this.onShot(e));
    netLink.events.set('shot-hit', (e) => this.onShotHit(e));
    this.cleanupFuncs.push(
      () => netLink.events.delete('shot'),
      () => netLink.events.delete('shot-hit'),
      () => {
        if (active === this) active = null;
      },
    );

    const self = this;
    (window as unknown as { __firing: FiringDebug }).__firing = {
      records: () => self.records.map((r) => ({ ...r, point: [...r.point] as Vec3 })),
      hits: () => [...self.hits],
      flying: () => self.shots.filter((s) => s.id >= 0 && !s.landed).length,
      missCall: () => self.missCall,
      get boardFirst() {
        return COURSE_TARGET_FIRST;
      },
      get enemyFirst() {
        return ENEMY_TARGET_FIRST;
      },
      fire: (ammo = 'ap') => self.fire(ammo),
      predict: (ammo = 'ap') => {
        const origin: Vec3 = [0, 0, 0];
        const dir: Vec3 = [0, 0, 0];
        self.aimNow(origin, dir);
        const result = flyShell(origin, dir, self.faces, createShotResult(), undefined, AMMO[ammo].speed);
        decideShot(ammo, result, self.faces, self.soft, self.decision, self.armoured);
        return self.record(-1, ammo, result, self.decision, origin, dir);
      },
      aimAt: (i, ammo = 'ap', rightBy = 0, aboveBy = 0) => {
        const f = self.faces[i];
        // Off the face's middle by `rightBy` to the right as the gun sees it, (cos yaw, 0, -sin yaw).
        const face = { ...f, x: f.x + Math.cos(f.yaw) * rightBy, y: f.y + aboveBy, z: f.z - Math.sin(f.yaw) * rightBy };
        const aim = aimAt(tankState(), face, muzzlePoint, undefined, AMMO[ammo].speed);
        aimTurret(aim.yaw, aim.elevation);
        return aim;
      },
      scatter: (on) => {
        if (on !== undefined) settings.scatter = on;
        return settings.scatter;
      },
      get sent() {
        return self.sent;
      },
      get received() {
        return self.received;
      },
    };
  }

  /** The active map's targets in place of the old map's (F5.13); every shell and burst put away. */
  private remap(): void {
    this.faces.splice(0, this.faces.length, ...targetFaces());
    this.hits.splice(0, this.hits.length, ...this.faces.map(() => 0));
    this.soft = softTargets();
    this.armoured = armouredTargets();
    this.boardsSeen = -1;
    for (const shot of this.shots) {
      shot.id = -1;
      shot.landed = true;
      for (const mesh of [shot.tracer, shot.burst, shot.hitBurst, shot.heBurst]) mesh.visible = false;
    }
  }

  /** The gun fires on this page, round `ammo`: from the muzzle as drawn, along the bore. */
  fire(ammo: AmmoKind = 'ap'): void {
    const id = 2 * this.count++ + (netLink.isHost ? 0 : 1);
    const shot = this.start(id, this.time, ammo);
    if (shot == null) return;
    this.aimNow(shot.origin, shot.dir);
    // The gun's scatter: this page turns the shell off the bore's line, and sends the line it flew (`scatter=0`: none).
    if (settings.scatter) scatterDir(shot.dir, 1 - Math.random(), Math.random(), SCATTER, shot.dir);
    this.fly(shot);
    // Its flash, smoke and the dust its blast raises (F6.2, docs/effects.md).
    effectsGunFired(shot.origin, shot.dir, 'tank', true);
    if (netLink.connected) {
      const event = { t: 'shot', id, k: ammoIndex(ammo), o: [...shot.origin], d: [...shot.dir] };
      netLink.sendEvent(event);
      this.sent++;
    }
    for (const listener of shotListeners) listener(true);
    if (netLink.isHost) this.decide(shot);
    console.info(`[Firing] shot ${id} (${AMMO[ammo].short}) from (${shot.origin.map((v) => v.toFixed(1)).join(', ')})`);
  }

  /** Where the shell leaves from and which way, world space, as this page draws the tank and the turret. */
  private aimNow(origin: Vec3, dir: Vec3): void {
    const turret = turretState();
    const tank = tankState();
    hullToWorld(tank, muzzlePoint(turret.yaw, turret.elevation, this.hull), origin);
    hullDirToWorld(tank, barrelDirection(turret.yaw, turret.elevation, this.hull), dir);
  }

  /** The crewmate's gun fired. */
  private onShot(e: Record<string, unknown>): void {
    const id = Number(e.id);
    const o = e.o as number[] | undefined;
    const d = e.d as number[] | undefined;
    if (!Number.isFinite(id) || !Array.isArray(o) || !Array.isArray(d) || o.length !== 3 || d.length !== 3) return;
    this.received++;
    // A page on a build before F3.1 sends no round: armour piercing, its only one.
    const shot = this.start(id, this.time, parseAmmo(e.k));
    if (shot == null) return;
    for (let k = 0; k < 3; k++) {
      shot.origin[k] = Number(o[k]);
      shot.dir[k] = Number(d[k]);
    }
    this.fly(shot);
    effectsGunFired(shot.origin, shot.dir, 'tank', true);
    for (const listener of shotListeners) listener(false);
    if (netLink.isHost) this.decide(shot);
  }

  /** The host's word on a guest's or its own shot. */
  private onShotHit(e: Record<string, unknown>): void {
    if (netLink.isHost) return;
    const p = e.p as number[] | undefined;
    const kind = e.kind === 'target' || e.kind === 'ground' ? e.kind : 'none';
    const target = Number(e.target);
    const result = createShotResult();
    result.kind = kind;
    result.target = kind === 'target' && target >= 0 && target < this.hits.length ? target : -1;
    if (Array.isArray(p) && p.length === 3) for (let k = 0; k < 3; k++) result.point[k] = Number(p[k]);
    result.time = Number(e.time) || 0;
    const shot = this.shots.find((s) => s.id === Number(e.id));
    const ammo = shot?.ammo ?? parseAmmo(e.k);
    // A host on a build before F3.1 counted every direct hit, and sends no `counted`.
    const counted = e.counted === undefined ? result.target : Number(e.counted);
    const decision: ShotDecision = {
      target: Number.isInteger(counted) && counted >= 0 && counted < this.hits.length ? counted : -1,
      blast: e.blast == null ? Number.NaN : Number(e.blast),
    };
    if (decision.target >= 0) this.hits[decision.target] = Number(e.hits) || this.hits[decision.target] + 1;
    this.record(Number(e.id), ammo, result, decision, shot?.origin ?? result.point, shot?.dir ?? [0, 0, -1]);
  }

  /** The host decides what a shot hit (F3.1: by its round), counts it, and tells the guest. */
  private decide(shot: Shot): void {
    const result = shot.flight;
    const decision = decideShot(shot.ammo, result, this.faces, this.soft, this.decision, this.armoured);
    if (decision.target >= 0) this.hits[decision.target]++;
    this.record(shot.id, shot.ammo, result, decision, shot.origin, shot.dir);
    for (const listener of decidedListeners) listener(decision.target, result.time);
    if (netLink.connected) {
      const event = {
        t: 'shot-hit',
        id: shot.id,
        k: ammoIndex(shot.ammo),
        kind: result.kind,
        target: result.target,
        counted: decision.target,
        blast: Number.isFinite(decision.blast) ? decision.blast : null,
        hits: decision.target >= 0 ? this.hits[decision.target] : 0,
        p: [...result.point],
        time: result.time,
      };
      netLink.sendEvent(event);
    }
  }

  private record(
    id: number,
    ammo: AmmoKind,
    result: ShotResult,
    decision: Readonly<ShotDecision>,
    origin: Readonly<Vec3>,
    dir: Readonly<Vec3>,
  ): ShotRecord {
    const record: ShotRecord = {
      id,
      ammo,
      kind: result.kind,
      target: result.target,
      counted: decision.target,
      blast: decision.blast,
      point: [...result.point] as Vec3,
      time: result.time,
      line: describeRound(ammo, result, decision, origin, dir, this.faces, TARGET_NAMES),
    };
    if (id >= 0) {
      this.records.push(record);
      if (this.records.length > 50) this.records.shift();
      console.info(`[Firing] shot ${id}: ${record.line}`);
    }
    return record;
  }

  /** A free slot for a new shot (the oldest if all are busy). */
  private start(id: number, time: number, ammo: AmmoKind): Shot | null {
    let shot = this.shots.find((s) => s.id < 0 || (s.landed && time - s.firedAt - s.flight.time > BURST.grow + BURST.heFade));
    if (shot == null) shot = this.shots.reduce((a, b) => (a.firedAt < b.firedAt ? a : b));
    shot.id = id;
    shot.ammo = ammo;
    shot.firedAt = time;
    shot.landed = false;
    shot.burst.visible = false;
    shot.hitBurst.visible = false;
    shot.heBurst.visible = false;
    return shot;
  }

  /** What a landed shell throws up (F6.2): HE its fire and smoke, a smoke round a little dirt, AP sparks off armour or dirt off the rest. */
  private strikeKind(shot: Shot): StrikeKind {
    if (shot.ammo === 'he') return 'he';
    if (shot.ammo === 'smoke') return 'smoke';
    return shot.flight.kind === 'target' && this.armoured[shot.flight.target] ? 'armour' : 'ground';
  }

  private fly(shot: Shot): void {
    this.boardsSeen = syncCourseFaces(this.faces, this.boardsSeen);
    flyShell(shot.origin, shot.dir, this.faces, shot.flight, undefined, AMMO[shot.ammo].speed);
  }

  update(iwsdkDelta: number, time: number): void {
    const delta = frameDelta(iwsdkDelta, time);
    this.time += Math.min(delta, 0.25);
    this.boardsSeen = syncCourseFaces(this.faces, this.boardsSeen);
    const tank = tankState();
    // The ground is drawn at the tank's position less whole tiles: world points are drawn that much nearer.
    const offX = tank.x - wrapTile(tank.x);
    const offZ = tank.z - wrapTile(tank.z);
    this.player.head.getWorldPosition(this.eye);
    for (const shot of this.shots) {
      if (shot.id < 0) continue;
      const t = this.time - shot.firedAt;
      const end = shot.flight.time;
      if (!shot.landed && t >= end) {
        shot.landed = true;
        shot.tracer.visible = false;
        if (shot.flight.kind !== 'none') {
          for (const listener of landedListeners) listener(shot.ammo, shot.flight.point);
          effectsShellStruck(shot.flight.point, this.strikeKind(shot));
        }
        this.callMiss(shot);
      }
      if (!shot.landed) this.drawTracer(shot, t, offX, offZ);
      else this.drawBurst(shot, t - end, offX, offZ);
    }
  }

  /**
   * A shell that missed a biathlon board, landed: the commander calls where it
   * passed the board ("Missed! Just high! Left!"), on each page from the shell
   * it flew, as the loading board's line says it. Each shot its own call, so
   * two misses the same way are both called.
   */
  private callMiss(shot: Shot): void {
    if (shot.ammo === 'smoke') return;
    const parts = boardMissCall(shot.flight, shot.origin, shot.dir, this.faces, AMMO[shot.ammo].speed);
    if (parts == null) return;
    const cue = missCue(parts);
    this.missCall = cue.join(' ');
    commander.ask(cue, `miss-${shot.id}`);
  }

  private drawTracer(shot: Shot, t: number, offX: number, offZ: number): void {
    const speed = AMMO[shot.ammo].speed;
    const p = shellAt(shot.origin, shot.dir, t, this.p, speed);
    const v = shellVelocity(shot.dir, t, this.v, speed);
    const tracer = shot.tracer;
    tracer.position.set(p[0] - offX, p[1], p[2] - offZ);
    this.dir.set(v[0], v[1], v[2]).normalize();
    // The rod runs back from the shell along -Z of its own: point its +Z along the flight.
    tracer.quaternion.setFromUnitVectors(this.back, this.dir);
    const flown = t * speed;
    tracer.getWorldPosition(this.at);
    const thick = Math.max(1, this.at.distanceTo(this.eye) / TRACER_FULL_SIZE);
    tracer.scale.set(thick, thick, Math.min(TRACER_LENGTH, Math.max(0.1, flown)));
    tracer.visible = true;
  }

  /**
   * Where it landed: AP a bright flash on a target or a dirt burst on the
   * ground; HE (F3.1) a big orange burst either way; smoke a small dirt
   * puff (its screen is SmokeSystem's).
   */
  private drawBurst(shot: Shot, since: number, offX: number, offZ: number): void {
    const he = shot.ammo === 'he';
    const hit = shot.flight.kind === 'target' && shot.ammo === 'ap';
    const mesh = he ? shot.heBurst : hit ? shot.hitBurst : shot.burst;
    const fade = he ? BURST.heFade : BURST.fade;
    if (shot.flight.kind === 'none' || since > BURST.grow + fade) {
      if (mesh.visible) mesh.visible = false;
      return;
    }
    const size = he ? BURST.he : hit ? BURST.hit : shot.ammo === 'smoke' ? BURST.dirt * 0.6 : BURST.dirt;
    const grow = since < BURST.grow ? since / BURST.grow : 1 - (since - BURST.grow) / fade;
    const p = shot.flight.point;
    mesh.position.set(p[0] - offX, p[1], p[2] - offZ);
    mesh.getWorldPosition(this.at);
    const seen = Math.max(1, this.at.distanceTo(this.eye) / BURST_FULL_SIZE);
    const s = Math.max(0.01, size * grow * seen);
    mesh.scale.set(s, s * 0.8, s);
    mesh.visible = true;
  }
}
