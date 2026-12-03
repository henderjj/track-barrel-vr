import { createSystem, type Entity, type InstancedMesh, Matrix4, type Mesh, Quaternion, Euler, Vector3 } from '@iwsdk/core';
import { crewPresence } from '../net/crew-presence.js';
import { PacketType } from '../net/pose-codec.js';
import { StateBuffer } from '../net/state-buffer.js';
import type { TankHeader } from '../net/tank-codec.js';
import { createUnitsFrame, decodeUnits, encodeUnits, UnitFlag, unitsKind, type UnitsFrame, UNITS_MAX_BYTES } from '../net/units-codec.js';
import { ALLY_MUZZLE, ALLY_TURRET_RING, createAllyTankMeshes } from '../scene-assets/ally-tank.scene-asset.js';
import { createBurst, createMuzzleFlash, createTracer } from '../scene-assets/loading.scene-asset.js';
import { smokeBlocks } from '../sim/ammo.js';
import type { Vec3 } from '../sim/ballistics.js';
import { crewLog } from '../sim/crew-board.js';
import { enemyName, type SightCheck } from '../sim/enemy-guns.js';
import { onMapChange } from '../sim/maps/active-map.js';
import { groundHeight, wrapTile } from '../sim/terrain.js';
import {
  ALLY,
  type AllySkill,
  type CrewTank,
  MAX_ALLIES,
  noTroop,
  parseTroop,
  parseUnitShot,
  Troop,
  type TroopShared,
  troopLine,
  troopShared,
  type UnitShot,
} from '../sim/units.js';
import { damageState } from './damage-system.js';
import { tankState } from './drive-system.js';
import { aimEnemyAt, creditKill, enemyBattery, enemyFiredAt, enemyHoldingFire, enemyShotListeners } from './enemy-system.js';
import { netLink } from './net-system.js';
import { smokeClouds, smokeNow } from './smoke-system.js';
import { frameDelta } from '../sim/frame-clock.js';

/** The host sends the units packet this often, Hz (docs/ctf-plan.md: 15 Hz, about 1.6 KB/s for ten tanks). */
const SEND_HZ = 15;
/** The host sends the roster again this often while a troop is out, s, in case a guest missed it. */
const RESYNC_SECONDS = 5;
/** The guest draws the tanks at least this far in the past, ms, between the last two packets. */
const MIN_DELAY_MS = 100;
/** Shells of the troop's fight followed at once. */
const SHELLS = 8;
/** The tracer's length, m, and how far away it stops growing thinner, m (as EnemySystem's). */
const TRACER_LENGTH = 9;
const TRACER_FULL_SIZE = 40;
/** A muzzle's flash lasts this long, s. */
const FLASH_SECONDS = 0.12;
const FLASH_SCALE = 1.6;
/** Where a shell strikes: the dirt or the bright hit, m, and how it dies away, s. */
const STRIKE = { dirt: 1.8, hit: 1.4, grow: 0.12, fade: 0.8 } as const;
/** A burst stays at least this big as seen, per this many metres away. */
const FULL_SIZE = 250;
/** An ally's hull is tilted to the ground between points this far ahead of and behind its middle, m. */
const PITCH_SPAN = 2.5;

/** A shell of the troop's fight as this page draws it. */
interface Shell {
  shot: UnitShot | null;
  firedAt: number;
  tracer: Mesh;
  dirt: Mesh;
  hit: Mesh;
  struck: boolean;
}

let active: UnitsSystem | null = null;

/** The troop as this page shows it (F5.19). */
export function troopShown(): Readonly<TroopShared> {
  return active?.shown ?? noTroop();
}

/** One line for the menu. */
export function troopStatus(): string {
  return troopLine(troopShown());
}

/** Host: allies knocked out, and enemies they have knocked out (the combat scenario's debrief). */
export function troopCounts(): { allies: number; lost: number; kills: number } {
  const t = active?.troop;
  return t?.on ? { allies: t.count, lost: t.lost(), kills: t.kills() } : { allies: 0, lost: 0, kills: 0 };
}

/** Host: `count` allies out in their wedge behind the crew's tank as it stands now (Battle → Advance with a troop), with `seed` for the dice. */
export function startTroop(count: number, seed: number, skill?: AllySkill): void {
  if (!netLink.isHost || !active) return;
  active.troop.start(count, active.crew(), seed, skill ?? active.skill);
  active.afterChange();
  console.info(`[Units] troop of ${count} out`);
}

/** Host: the troop goes. */
export function stopTroop(): void {
  if (!netLink.isHost || !active?.troop.on) return;
  active.troop.stop();
  active.afterChange();
  console.info('[Units] troop gone');
}

/** Host: every ally back at its place behind the crew's tank as it stands now, with enemy `spotted` (a battery index) spotted already (Contact). */
export function placeTroop(spotted?: number): void {
  if (!netLink.isHost || !active?.troop.on) return;
  active.troop.placeAll(active.crew());
  if (spotted !== undefined) active.troop.spotNow(spotted);
  active.afterChange();
}

/** Host: the allies' skill (Battle → Allies' skill), for this troop and the next. */
export function setTroopSkill(skill: AllySkill): void {
  if (!netLink.isHost || !active) return;
  active.skill = skill;
  active.troop.skill = skill;
  active.troop.version++;
  active.afterChange();
}

interface UnitsDebug {
  state(): TroopShared & {
    drawn: { name: string; x: number; z: number; heading: number; turret: number; alive: boolean; moving: boolean }[];
    /** Host: each ally's target (a battery index, -1), whether it is laying on it, and its speed. */
    fight: { target: number; tracking: boolean; speed: number; ready: number }[];
    linesLast: number;
    packets: number;
  };
  /** Host: what ally `k` sees of enemy `e`, and what enemy `e` sees of ally `k`. */
  sees(k: number, e: number): { ally: { view: string; spot: number }; foe: { view: string; spot: number; tracking: boolean } };
  /** Host: ally `k` fires at enemy `e` now, or enemy `e` at ally `k`. */
  fire(k: number, e: number): void;
  foeFire(e: number, k: number): void;
  /** The shots this page has seen, oldest first. */
  shots(): UnitShot[];
}

/**
 * Sides and allied tanks (F5.19, docs/allied-tanks.md). The host runs the
 * troop (src/sim/units.ts) against the enemy's battery: the allies follow
 * the crew's tank in a wedge, spot, lay and fire on the battery's enemies,
 * and those fight back. It sends every AI tank's place at 15 Hz
 * (PacketType.Units), the roster on any change (`units`, reliable) and each
 * shot between AI units (`unit-shot`, reliable); a guest draws what it is
 * told, 100 ms or so behind, between the last two packets. Both pages draw
 * the allies instanced (three draw calls however many), each shot's flash,
 * tracer and strike, and put the troop's news on the crew board. Registered
 * after EnemySystem, whose battery it fights.
 */
export class UnitsSystem extends createSystem({}) {
  readonly troop = new Troop();
  skill: AllySkill = 'regular';
  shown: TroopShared = noTroop();
  private time = 0;
  private shots: UnitShot[] = [];
  private seen: UnitShot[] = [];
  private sentV = -1;
  private sentAt = 0;
  private sendIn = 0;
  private seq = 0;
  private packets = 0;
  private wasConnected = false;
  private readonly sendBuffer = new ArrayBuffer(UNITS_MAX_BYTES);
  private readonly frame: UnitsFrame = createUnitsFrame();
  private readonly incoming: UnitsFrame = createUnitsFrame();
  private readonly drawnFrame: UnitsFrame = createUnitsFrame();
  private readonly header: TankHeader = { seq: 0, timeMs: 0 };
  private readonly buffer = new StateBuffer<UnitsFrame>(unitsKind);
  private readonly crewTank: CrewTank = { x: 0, z: 0, heading: 0, speed: 0 };
  /** Each ally as this page draws it, world x and z (its copy nearest the crew's tank). */
  private readonly drawnX = new Float64Array(MAX_ALLIES);
  private readonly drawnZ = new Float64Array(MAX_ALLIES);
  private readonly drawnHeading = new Float64Array(MAX_ALLIES);
  private readonly drawnTurret = new Float64Array(MAX_ALLIES);
  private readonly drawnFlags = new Uint8Array(MAX_ALLIES);
  private drawnCount = 0;
  private entities: Entity[] = [];
  private hulls!: InstancedMesh;
  private turrets!: InstancedMesh;
  private wrecks!: InstancedMesh;
  private flashes: Mesh[] = [];
  private flashedAt: number[] = Array.from({ length: MAX_ALLIES }, () => -100);
  private shells: Shell[] = [];
  private readonly matrix = new Matrix4();
  private readonly turretMatrix = new Matrix4();
  private readonly ring = new Matrix4().makeTranslation(ALLY_TURRET_RING[0], ALLY_TURRET_RING[1], ALLY_TURRET_RING[2]);
  private readonly turn = new Matrix4();
  private readonly quaternion = new Quaternion();
  private readonly euler = new Euler(0, 0, 0, 'YXZ');
  private readonly position = new Vector3();
  private readonly one = new Vector3(1, 1, 1);
  private readonly eye = new Vector3();
  private readonly seenAt = new Vector3();
  private readonly dir = new Vector3();
  private readonly back = new Vector3(0, 0, 1);
  private clear: SightCheck = (a, b) => !smokeBlocks(smokeClouds(), smokeNow(), a as Vec3, b as Vec3);

  init(): void {
    active = this;
    const ground = this.world.getSceneEntity('ground') ?? null;
    const add = <T extends Mesh>(mesh: T): T => {
      mesh.frustumCulled = false;
      if (ground) this.entities.push(this.world.createTransformEntity(mesh, { parent: ground }));
      return mesh;
    };
    const { hulls, turrets, wrecks } = createAllyTankMeshes(MAX_ALLIES);
    this.hulls = add(hulls);
    this.turrets = add(turrets);
    this.wrecks = add(wrecks);
    for (let k = 0; k < MAX_ALLIES; k++) {
      const flash = add(createMuzzleFlash());
      flash.visible = false;
      this.flashes.push(flash);
    }
    for (let k = 0; k < SHELLS; k++) {
      const shell: Shell = { shot: null, firedAt: 0, tracer: add(createTracer()), dirt: add(createBurst(false)), hit: add(createBurst(true)), struck: true };
      shell.tracer.visible = shell.dirt.visible = shell.hit.visible = false;
      this.shells.push(shell);
    }

    // A new map: the troop goes (the host's switch stopped every fight first), and nothing of it is drawn or flying.
    this.cleanupFuncs.push(
      onMapChange(() => {
        this.troop.stop();
        this.shown = noTroop();
        this.drawnCount = 0;
        this.buffer.clear();
        for (const s of this.shells) {
          s.shot = null;
          s.struck = true;
        }
      }),
    );
    netLink.handlers.set(PacketType.Units, (view) => this.onPacket(view));
    netLink.events.set('units', (e) => {
      if (netLink.isHost) return;
      const s = parseTroop(e);
      if (s) this.show(s);
    });
    netLink.events.set('unit-shot', (e) => {
      if (netLink.isHost) return;
      const shot = parseUnitShot(e);
      if (shot) this.showShot(shot);
    });
    // An enemy's shot at the crew: its flash gives it away to the allies, and it reloads before firing at one (host).
    const onEnemyShot = (gun: number) => {
      if (netLink.isHost && this.troop.on) this.troop.enemyFired(gun, (enemyBattery()?.tuning.react ?? 1) * ALLY.reload);
    };
    enemyShotListeners.add(onEnemyShot);
    this.cleanupFuncs.push(
      () => netLink.handlers.delete(PacketType.Units),
      () => netLink.events.delete('units'),
      () => netLink.events.delete('unit-shot'),
      () => enemyShotListeners.delete(onEnemyShot),
      () => {
        if (active === this) active = null;
      },
    );

    const self = this;
    (window as unknown as { __units: UnitsDebug }).__units = {
      state: () => ({
        ...self.shown,
        names: [...self.shown.names],
        alive: [...self.shown.alive],
        immobile: [...self.shown.immobile],
        kills: [...self.shown.kills],
        by: [...self.shown.by],
        drawn: Array.from({ length: self.drawnCount }, (_, k) => ({
          name: self.shown.names[k] ?? '',
          x: self.drawnX[k],
          z: self.drawnZ[k],
          heading: self.drawnHeading[k],
          turret: self.drawnTurret[k],
          alive: (self.drawnFlags[k] & UnitFlag.Alive) !== 0,
          moving: (self.drawnFlags[k] & UnitFlag.Moving) !== 0,
        })),
        fight: self.troop.units.slice(0, self.troop.count).map((u) => ({ target: u.target, tracking: u.tracking, speed: u.speed, ready: u.ready })),
        linesLast: self.troop.linesLast,
        packets: self.packets,
      }),
      sees: (k, e) => ({ ally: self.troop.allySees(k, e), foe: self.troop.foeSees(e, k) }),
      fire: (k, e) => {
        const b = enemyBattery();
        if (netLink.isHost && b && self.troop.units[k]?.present && b.guns[e]?.present) self.sendShot(self.troop.allyFire(k, e, b));
      },
      foeFire: (e, k) => {
        const b = enemyBattery();
        if (netLink.isHost && b && self.troop.units[k]?.present && b.guns[e]?.present) self.sendShot(self.troop.foeFire(e, k, b));
      },
      shots: () => self.seen.map((s) => ({ ...s, from: [...s.from] as Vec3, to: [...s.to] as Vec3 })),
    };
  }

  /** The crew's tank as the troop follows it. */
  crew(): CrewTank {
    const t = tankState();
    this.crewTank.x = t.x;
    this.crewTank.z = t.z;
    this.crewTank.heading = t.heading;
    this.crewTank.speed = t.speed;
    return this.crewTank;
  }

  /** Host: the troop changed; show it here (the guest hears it in update). */
  afterChange(): void {
    this.show(troopShared(this.troop));
  }

  /** Take the troop as the host has it: news on the board for an ally knocked out or its track broken. */
  private show(s: TroopShared): void {
    const was = this.shown;
    if (s.on && was.on && s.names.length === was.names.length) {
      for (let k = 0; k < s.names.length; k++) {
        if (was.alive[k] && !s.alive[k]) {
          const by = s.by[k] >= 0 ? ` by ${enemyName(s.by[k])}` : '';
          crewLog.post(`${s.names[k]} knocked out${by}`, 'bad');
        } else if (!was.immobile[k] && s.immobile[k] && s.alive[k]) {
          crewLog.post(`${s.names[k]}: track broken, fighting where it stands`, 'bad');
        }
      }
    }
    this.shown = s;
  }

  update(iwsdkDelta: number, time: number): void {
    const delta = frameDelta(iwsdkDelta, time);
    const dt = Math.min(delta, 0.25);
    this.time += dt;
    const paused = netLink.connected && crewPresence.paused;
    if (netLink.isHost) this.host(dt, paused);
    else this.guest();
    this.draw();
  }

  /** The host's part: step the troop, send its shots, its roster and its places. */
  private host(dt: number, paused: boolean): void {
    const battery = enemyBattery();
    const t = this.troop;
    if (t.on && battery && !paused) {
      const hold = damageState().out || enemyHoldingFire();
      t.step(dt, { battery, crew: this.crew(), clear: this.clear, hold }, this.shots);
      for (const shot of this.shots) this.sendShot(shot);
      // An enemy laying on an ally turns its gun there (on both pages through the shots; here at once).
      for (let e = 0; e < battery.guns.length; e++) {
        const k = t.foeTargetOf(e);
        if (k >= 0) aimEnemyAt(e, t.units[k].x, t.units[k].z);
      }
    }
    if (t.version !== this.shown.v) this.afterChange();
    const joined = netLink.connected && !this.wasConnected;
    const resync = t.on && this.time - this.sentAt >= RESYNC_SECONDS;
    if (netLink.connected && (joined || resync || this.sentV !== t.version)) {
      const event = { t: 'units', ...troopShared(t) };
      netLink.sendEvent(event);
      this.sentV = t.version;
      this.sentAt = this.time;
    }
    this.wasConnected = netLink.connected;
    // The places, as this page draws them and as the packet sends them.
    const f = this.frame;
    f.count = t.count;
    for (let k = 0; k < t.count; k++) {
      const u = t.units[k];
      f.id[k] = k;
      f.flags[k] = (u.alive ? UnitFlag.Alive : 0) | (u.moving ? UnitFlag.Moving : 0) | (u.immobile ? UnitFlag.Immobile : 0);
      f.x[k] = wrapTile(u.x);
      f.z[k] = wrapTile(u.z);
      f.heading[k] = u.heading;
      f.turret[k] = u.turret;
    }
    this.takeFrame(f);
    this.sendIn -= dt;
    if (netLink.connected && this.sendIn <= 0 && (t.on || this.drawnCount > 0)) {
      this.sendIn = 1 / SEND_HZ;
      netLink.send(this.sendBuffer, encodeUnits(this.sendBuffer, this.seq++, performance.now(), f));
      this.packets++;
    }
  }

  /** A guest's part: the host's places, drawn a little in the past. */
  private guest(): void {
    if (!this.shown.on) {
      this.drawnCount = 0;
      return;
    }
    const b = this.buffer;
    if (b.count === 0) return;
    const delay = Math.max(MIN_DELAY_MS, b.interval * 1.5 + 2 * b.jitter);
    b.sample(performance.now() - delay, this.drawnFrame);
    this.takeFrame(this.drawnFrame);
  }

  private onPacket(view: DataView): void {
    if (netLink.isHost || !decodeUnits(view, this.header, this.incoming)) return;
    this.buffer.push(netLink.toLocal(this.header.timeMs), performance.now(), this.incoming);
    this.packets++;
  }

  /** The places to draw from a frame: each ally's copy nearest the crew's tank. */
  private takeFrame(f: Readonly<UnitsFrame>): void {
    const tank = tankState();
    let n = 0;
    for (let k = 0; k < f.count && n < MAX_ALLIES; k++) {
      const id = f.id[k];
      if (id >= MAX_ALLIES) continue;
      this.drawnX[id] = tank.x + wrapTile(f.x[k] - tank.x);
      this.drawnZ[id] = tank.z + wrapTile(f.z[k] - tank.z);
      this.drawnHeading[id] = f.heading[k];
      this.drawnTurret[id] = f.turret[k];
      this.drawnFlags[id] = f.flags[k];
      n = Math.max(n, id + 1);
    }
    this.drawnCount = n;
  }

  /** Host: a shot of the troop's fight: shown here and told to the guest. */
  sendShot(shot: UnitShot): void {
    this.showShot(shot);
    if (netLink.connected) {
      const event = { t: 'unit-shot', ...shot, from: [...shot.from], to: [...shot.to] };
      netLink.sendEvent(event);
    }
  }

  /** A shot of the troop's fight: its flash now, its shell on the way, and who gets the credit for a knock-out. */
  private showShot(shot: UnitShot): void {
    this.seen.push(shot);
    if (this.seen.length > 50) this.seen.shift();
    if (shot.side === 'ally') {
      this.flashedAt[shot.by] = this.time;
      if (shot.result === 'out') creditKill(shot.at, this.shown.names[shot.by] ?? '');
    } else {
      // The enemy's flash and its gun turned on the ally it fired at.
      enemyFiredAt(shot.by, this.drawnX[shot.at] ?? 0, this.drawnZ[shot.at] ?? 0);
    }
    let slot = this.shells.find((s) => s.shot === null || (s.struck && this.time - s.firedAt > s.shot.flight + STRIKE.grow + STRIKE.fade));
    if (!slot) slot = this.shells.reduce((a, b) => (a.firedAt < b.firedAt ? a : b));
    slot.shot = shot;
    slot.firedAt = this.time;
    slot.struck = false;
    const who = shot.side === 'ally' ? (this.shown.names[shot.by] ?? 'Ally') : enemyName(shot.by);
    const what = shot.side === 'ally' ? enemyName(shot.at) : (this.shown.names[shot.at] ?? 'ally');
    console.info(`[Units] ${who} fired at ${what} from ${Math.round(shot.range)} m: ${shot.result}`);
  }

  /** The allies where they are, their flashes, and the troop's shells on their way. */
  private draw(): void {
    const tank = tankState();
    // The ground is drawn at the tank's position less whole tiles: world points are drawn that much nearer.
    const offX = tank.x - wrapTile(tank.x);
    const offZ = tank.z - wrapTile(tank.z);
    this.player.head.getWorldPosition(this.eye);
    let hulls = 0;
    let wrecks = 0;
    const on = netLink.isHost ? this.troop.on : this.shown.on;
    const count = on ? this.drawnCount : 0;
    for (let k = 0; k < count; k++) {
      const x = this.drawnX[k];
      const z = this.drawnZ[k];
      const y = groundHeight(x, z);
      const yaw = this.drawnHeading[k] + Math.PI;
      const fx = Math.sin(yaw);
      const fz = Math.cos(yaw);
      const front = groundHeight(x + fx * PITCH_SPAN, z + fz * PITCH_SPAN);
      const rear = groundHeight(x - fx * PITCH_SPAN, z - fz * PITCH_SPAN);
      this.euler.set(Math.atan2(rear - front, 2 * PITCH_SPAN), yaw, 0);
      this.quaternion.setFromEuler(this.euler);
      this.position.set(x - offX, y, z - offZ);
      this.matrix.compose(this.position, this.quaternion, this.one);
      const alive = (this.drawnFlags[k] & UnitFlag.Alive) !== 0;
      if (!alive) {
        this.wrecks.setMatrixAt(wrecks++, this.matrix);
        this.flashes[k].visible = false;
        continue;
      }
      this.hulls.setMatrixAt(hulls, this.matrix);
      this.turn.makeRotationY(this.drawnTurret[k]);
      this.turretMatrix.multiplyMatrices(this.matrix, this.ring).multiply(this.turn);
      this.turrets.setMatrixAt(hulls, this.turretMatrix);
      hulls++;
      // The flash at the muzzle as it fires.
      const flash = this.flashes[k];
      flash.visible = this.time - this.flashedAt[k] < FLASH_SECONDS;
      if (flash.visible) {
        this.position.set(ALLY_MUZZLE[0], ALLY_MUZZLE[1], ALLY_MUZZLE[2]).applyMatrix4(this.turretMatrix);
        flash.position.copy(this.position);
        flash.rotation.set(0, yaw + this.drawnTurret[k] + Math.PI, 0);
        flash.scale.setScalar(FLASH_SCALE * this.seenScale(flash));
      }
    }
    for (let k = count; k < MAX_ALLIES; k++) this.flashes[k].visible = false;
    this.hulls.count = hulls;
    this.turrets.count = hulls;
    this.wrecks.count = wrecks;
    this.hulls.instanceMatrix.needsUpdate = true;
    this.turrets.instanceMatrix.needsUpdate = true;
    this.wrecks.instanceMatrix.needsUpdate = true;
    for (const shell of this.shells) this.drawShell(shell, offX, offZ);
  }

  /** How much bigger a burst is drawn so it still shows far away. */
  private seenScale(mesh: Mesh): number {
    mesh.getWorldPosition(this.seenAt);
    return Math.max(1, this.seenAt.distanceTo(this.eye) / FULL_SIZE);
  }

  private drawShell(slot: Shell, offX: number, offZ: number): void {
    const shot = slot.shot;
    if (!shot) return;
    const t = this.time - slot.firedAt;
    if (t < shot.flight) {
      const k = shot.flight > 0 ? t / shot.flight : 1;
      slot.tracer.position.set(
        shot.from[0] + (shot.to[0] - shot.from[0]) * k - offX,
        shot.from[1] + (shot.to[1] - shot.from[1]) * k,
        shot.from[2] + (shot.to[2] - shot.from[2]) * k - offZ,
      );
      this.dir.set(shot.to[0] - shot.from[0], shot.to[1] - shot.from[1], shot.to[2] - shot.from[2]).normalize();
      slot.tracer.quaternion.setFromUnitVectors(this.back, this.dir);
      slot.tracer.getWorldPosition(this.seenAt);
      const thick = Math.max(1, this.seenAt.distanceTo(this.eye) / TRACER_FULL_SIZE);
      slot.tracer.scale.set(thick, thick, Math.min(TRACER_LENGTH, Math.max(0.1, t * ALLY.muzzleSpeed)));
      slot.tracer.visible = true;
      slot.dirt.visible = false;
      slot.hit.visible = false;
      return;
    }
    slot.tracer.visible = false;
    slot.struck = true;
    const since = t - shot.flight;
    const mesh = shot.hit ? slot.hit : slot.dirt;
    (shot.hit ? slot.dirt : slot.hit).visible = false;
    if (since > STRIKE.grow + STRIKE.fade) {
      mesh.visible = false;
      return;
    }
    const grow = since < STRIKE.grow ? since / STRIKE.grow : 1 - (since - STRIKE.grow) / STRIKE.fade;
    mesh.position.set(shot.to[0] - offX, shot.to[1], shot.to[2] - offZ);
    const s = Math.max(0.01, (shot.hit ? STRIKE.hit : STRIKE.dirt) * grow * this.seenScale(mesh));
    mesh.scale.set(s, s * 0.8, s);
    mesh.visible = true;
  }
}
