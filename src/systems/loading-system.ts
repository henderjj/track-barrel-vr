import {
  CanvasTexture,
  createSystem,
  type Entity,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  type Object3D,
  PlaneGeometry,
  Quaternion,
  SRGBColorSpace,
  Vector3,
} from '@iwsdk/core';
import { decodeLoadingState, encodeLoadingState, LOADING_STATE_BYTES } from '../net/loading-codec.js';
import { PacketType } from '../net/pose-codec.js';
import { StateBuffer } from '../net/state-buffer.js';
import type { TankHeader } from '../net/tank-codec.js';
import {
  BLOCK_CLOSED_Y,
  BLOCK_OPEN_Y,
  BLOCK_Z,
  BOARD,
  createBoardBacking,
  createBreechBlock,
  createBreechLever,
  createCasing,
  createMuzzleFlash,
  createShell,
  shellGeometry,
} from '../scene-assets/loading.scene-asset.js';
import { AMMO, AMMO_KINDS, type AmmoKind, parseRackChoice, type RackChoice } from '../sim/ammo.js';
import { GUN, SEATS, seatToHull, TURRET } from '../sim/cabin.js';
import {
  boardLines,
  BREECH_MOUTH,
  CASINGS_KEPT,
  copyLoadingSnapshot,
  createDrillHand,
  createLoadingSnapshot,
  type DrillHand,
  extrapolateLoadingSnapshot,
  GunAction,
  gunToTurret,
  HOLD_LEVER,
  HOLD_NONE,
  LEVER_CLOSED,
  LEVER_HANDLE_X,
  LEVER_LENGTH,
  LEVER_PIVOT,
  leverHandle,
  lerpLoadingSnapshot,
  LoadingDrill,
  type LoadingSnapshot,
  RACK_SLOTS,
  type Side,
  spentShells,
  type Vec3,
} from '../sim/loading.js';
import { MANTLET_DEPTH, TRUNNION } from '../sim/turret.js';
import { fireShell, lastShotLine, shotListeners } from './firing-system.js';
import { reportFumble } from './fumbles.js';
import { grip, handUse } from './grip-system.js';
import { HoldKind, lockResolvers } from './hand-lock.js';
import { buzz } from './haptics.js';
import { bufferDelayMs, netLink } from './net-system.js';
import { ride } from './ride-system.js';
import { crewIn, seating } from './seating.js';
import { takeTriggerPulls, turretState } from './turret-system.js';
import { frameDelta } from '../sim/frame-clock.js';

const SIDES = ['left', 'right'] as const;
const SEND_HZ = 45;

/** What a hand holding part of the loading puts in `handUse` (mapped to a HoldKind in holdKindOf, net-system.ts). */
export const SHELL_USE = 'shell';
export const LEVER_USE = 'breech-lever';

/** A scripted hand for tests without a headset: grip position in hull space and squeeze (held level, turned with the turret). */
export interface DrillTestHand {
  x: number;
  y: number;
  z: number;
  squeeze: boolean;
}
/**
 * `nowMs` is the loading's own clock, ms: it moves on by at most 0.1 s a frame, so a script keyed to it gets a
 * frame every 0.1 s of its time however slowly the page draws (a software-rendered test page can take 0.4 s a
 * frame, which would pass a half-second key by in one frame).
 */
type DrillTestHandFn = (nowMs: number) => DrillTestHand | null;

let active: LoadingSystem | null = null;

/**
 * Whether the loading board (its loads, times, fumbles and streak) shows:
 * only for the tests that time the loading, never in ordinary play (John,
 * 21 December 2026). Load and fire's drill turns it on until the loading
 * is next reset (a run's start, a new map, the tank parked for HQ, a
 * lesson); RangeRunSystem turns `boardForRun` on while a range run, a
 * biathlon race or a line's practice is on.
 */
let boardForDrill = false;
let boardForRun = false;

/** The game menu's Practice → Load and fire: into the gunner's seat with every shell in the rack, the breech open and the stats cleared. */
export function startLoading(): void {
  seating.ask('gunner');
  active?.start();
  boardForDrill = true;
}

/** A range run's start (F1.11): every shell back in the rack, the breech open and the stats cleared, on the gunner's page; the seats stay. */
export function resetLoading(): void {
  active?.start();
  boardForDrill = false;
}

/** RangeRunSystem: whether a run (a range run, a race or a line's practice) is on, so the loading board shows. */
export function showLoadingBoardForRun(on: boolean): void {
  boardForRun = on;
  // At once, not at LoadingSystem's next update: the board shows in the same frame as the clocks.
  active?.showBoard();
}

/** Practice → Ready to fire (F1.11): a shell rammed and the breech closed at once, on the gunner's page; `kind` (F3.1) asks for that round. */
export function loadForPractice(kind: AmmoKind | null = null): void {
  active?.loadNow(kind);
}

/**
 * The Combat tab's Ammunition rack (F3.1): fill the rack with `choice` on
 * both pages (the gunner's page loads from it; the other keeps it for a
 * swap of seats), sent as the reliable event `rack`.
 */
export function setAmmoRack(choice: RackChoice): void {
  active?.setRack(choice, true);
}

/** What the rack holds on this page (F3.1). */
export function ammoRack(): RackChoice {
  return active?.drill.rack ?? 'mixed';
}

/** The round in the breech (F3.1), or null: the drill's on the page that loads, as drawn on the other. */
export function loadedRound(): AmmoKind | null {
  if (active?.isOwner()) return active.drill.loadedKind();
  const s = active?.shown;
  return s != null && s.breechShell >= 0 ? s.kinds[s.breechShell] : null;
}

/**
 * A biathlon line's rounds (F5.3b): the rack holds only `n` (Infinity for
 * no limit), and a fired shell's slot stays empty. The gunner's page does it.
 */
export function limitRounds(n: number): void {
  if (active?.isOwner()) active.drill.setRounds(n);
}

/** The rounds the loading on this page allows (Infinity: no limit), or NaN if this page doesn't load. */
export function loadingRounds(): number {
  return active?.isOwner() ? active.drill.rounds : Number.NaN;
}

/**
 * How many times Practice → Ready to fire has loaded the gun on this page:
 * the firing lamp (F2.5) takes a load made for a lone player as the
 * gunner's hand on the trigger until it fires.
 */
export function practiceLoads(): number {
  return active?.practiceLoads ?? 0;
}

/** The loading as drawn on this page (the gunner's own, or the gunner's packets): the practice crewmate reads it, and the tank sounds hear the breech and the ram in it (F1.12). */
export function loadingShown(): Readonly<LoadingSnapshot> | null {
  return active?.shown ?? null;
}

/**
 * Give one of the loading's hands a script in place of the real hand (the
 * practice crewmate's, the tests'), or null to give it back. Only the page
 * that does the loading reads it. What the scripted hand holds goes in
 * `uses` (the AI crewmate's own, docs/ai-crewmate.md), or this player's
 * `handUse`.
 */
export function scriptLoadingHand(side: Side, hand: DrillTestHandFn | null, uses: Record<Side, string | null> | null = null): void {
  active?.scriptHand(side, hand, uses);
}

/** One line for the Combat tab (F3.1): the rack's rounds, what is loaded, and where the last shot went. */
export function ammoStatus(): string {
  const a = active;
  if (a == null) return '';
  const s = a.shown;
  const rack = s.kinds.map((k, i) => (s.shells[i].place === 'spent' ? '-' : AMMO[k].short)).join(', ');
  const loaded = s.loaded && s.breechShell >= 0 ? `loaded ${AMMO[s.kinds[s.breechShell]].short}` : 'not loaded';
  const shot = lastShotLine();
  return `Rack ${rack}; ${loaded}.${shot ? ` ${shot}` : ''}`;
}

/** One line for the menu: who loads, and the loads so far. */
export function loadingStatus(): string {
  const a = active;
  if (a == null) return '';
  const s = a.shown;
  const who =
    seating.mine === 'gunner'
      ? 'You load'
      : crewIn('gunner')
        ? seating.ai
          ? 'The AI crewmate loads'
          : 'Your crewmate loads'
        : 'Nobody loads';
  const best = Number.isNaN(s.best) ? '' : `, best ${s.best.toFixed(1)} s`;
  return `${who}: ${s.loads} loads${best}${s.loaded ? ', loaded' : ''}`;
}

/**
 * Loading the gun (F1.10, docs/loading-firing.md; spike S4's drill moved
 * into the turret). Feeds the gunner's hands to the loading rules
 * (src/sim/loading.ts) each frame: take a shell from the ready rack on the
 * right, swing it to the breech, ram it, close the breech with the lever.
 * The power grip's trigger (TurretSystem) then fires a loaded gun: the
 * breech opens, the casing flies into the bin, the barrel recoils, and
 * FiringSystem flies the shell. Buzzes as the shell snaps onto the bore,
 * goes home, as the breech closes, and as the gun fires.
 *
 * The gunner's page does the loading, as it owns the turret (plan decision
 * 2): it sends where the lever, the breech and the shells are 45 times a
 * second (PacketType 8), and the other page draws them from those, a little
 * in the past (StateBuffer), so the crewmate sees the shell in the
 * gunner's hand. Every shot (FiringSystem's `shot` event) recoils the gun
 * and throws a casing on both pages. Alone, this page loads whichever seat
 * it sits in.
 *
 * Everything is drawn in the turret: the shells and casings as its
 * children, the block, the lever and the muzzle flash on the gun's
 * recoiling part. Runs after TurretSystem (it reads the gun's elevation and
 * the trigger) and before FiringSystem and the throwables, which skip a
 * hand that holds a shell or the lever.
 */
export class LoadingSystem extends createSystem({}) {
  readonly drill = new LoadingDrill();
  readonly gun = new GunAction();
  /** What is drawn: the drill's own, or the gunner's packets. */
  readonly shown = createLoadingSnapshot();
  /** Loads made by Practice → Ready to fire on this page (practiceLoads). */
  practiceLoads = 0;
  private hands: Record<Side, DrillHand> = { left: createDrillHand(), right: createDrillHand() };
  private testHands: Record<Side, DrillTestHandFn | null> = { left: null, right: null };
  /** Where a scripted hand's holds go, or null for this player's handUse. */
  private testUses: Record<Side, Record<Side, string | null> | null> = { left: null, right: null };
  private turret: Entity | null = null;
  private recoilPart: Object3D | null = null;
  private shells: Mesh[] = [];
  /** Each shell's round as drawn, so its geometry is swapped only when that changes (F3.1). */
  private kindDrawn: AmmoKind[] = [];
  /** Whether each shell was last drawn spent (hidden), so only a change of it touches `visible`. */
  private spentDrawn: boolean[] = [];
  private casings: Mesh[] = [];
  private block: Mesh | null = null;
  private lever: Mesh | null = null;
  private flash: Mesh | null = null;
  private board!: { ctx: CanvasRenderingContext2D; texture: CanvasTexture };
  /** The board's backing, with the board's face on it: shown only while a test times the loading (undefined until init). */
  private boardBacking: Mesh | undefined;
  /** What the board shows now. */
  private boardKey = { loads: -1, last: 0, best: 0, fumbles: 0, streak: 0, bestStreak: 0, phase: -1, shot: '', spent: 0, round: -1 };
  private boardText: [string, string, string] = ['', '', ''];
  private wasOwner = true;
  private time = 0;
  private buffer = new StateBuffer<LoadingSnapshot>({
    create: createLoadingSnapshot,
    copy: copyLoadingSnapshot,
    lerp: lerpLoadingSnapshot,
    extrapolate: extrapolateLoadingSnapshot,
  });
  private incoming = createLoadingSnapshot();
  private header: TankHeader = { seq: 0, timeMs: 0 };
  private packet = new ArrayBuffer(LOADING_STATE_BYTES);
  private seq = 0;
  private sendAccumulator = 0;
  private sent = 0;
  private received = 0;
  private pos = new Vector3();
  private quat = new Quaternion();
  private turretQuat = new Quaternion();
  private toTurret = new Matrix4();
  private axis = new Vector3();

  init(): void {
    active = this;
    const turret = this.world.getSceneEntity('turret') ?? null;
    this.turret = turret;
    if (turret == null) {
      console.warn('[Loading] no turret in the scene');
    } else {
      this.build(turret);
    }

    // Grip locking: a hand on the lever is drawn closed round its handle, which runs along the gun's X.
    lockResolvers.set(HoldKind.BreechLever, (_hand, point, axis) => {
      const lever = this.lever;
      if (lever == null) return;
      point.set(LEVER_HANDLE_X, LEVER_LENGTH, 0);
      lever.localToWorld(point);
      axis.set(1, 0, 0).transformDirection(lever.matrixWorld);
    });
    netLink.handlers.set(PacketType.LoadingState, (view) => this.onLoadingState(view));
    netLink.events.set('rack', (e) => {
      const choice = parseRackChoice(e.rack);
      if (choice !== null) this.setRack(choice, false);
    });
    const onShot = () => this.gunFired();
    shotListeners.add(onShot);
    this.cleanupFuncs.push(
      () => {
        lockResolvers.delete(HoldKind.BreechLever);
        if (active === this) active = null;
      },
      () => netLink.handlers.delete(PacketType.LoadingState),
      () => netLink.events.delete('rack'),
      () => shotListeners.delete(onShot),
    );

    const self = this;
    (window as unknown as { __loading: unknown }).__loading = {
      /** The loading as drawn, positions in hull space with the turret as drawn. */
      state: () => {
        const s = self.shown;
        return {
          shells: s.shells.map((shell, i) => ({
            place: shell.place,
            centre: self.hull(shell.centre),
            nose: self.hull([0, 1, 2].map((k) => shell.centre[k] + shell.axis[k] * 0.3) as Vec3),
            heldBy: self.isOwner() ? self.drill.shells[i].heldBy : null,
          })),
          holds: { ...self.drill.holds },
          lever: s.lever,
          leverHandle: self.hull(gunToTurret(leverHandle(s.lever, [0, 0, 0]), turretState().elevation, self.gun.recoil, [0, 0, 0])),
          breechShell: s.breechShell,
          kinds: [...s.kinds],
          rack: self.drill.rack,
          loadedRound: s.breechShell >= 0 ? s.kinds[s.breechShell] : null,
          depth: s.depth,
          rammed: s.rammed,
          loaded: s.loaded,
          board: [...self.boardText],
          boardShown: self.boardBacking?.visible ?? false,
          owner: self.isOwner(),
          recoil: self.gun.recoil,
          kick: self.gun.kick,
          casings: self.gun.thrown,
          casingInBin: self.gun.thrown > 0 ? self.hull(self.gun.casings[(self.gun.thrown - 1) % CASINGS_KEPT].centre) : null,
          sent: self.sent,
          received: self.received,
        };
      },
      stats: self.drill.stats,
      start: () => self.start(),
      setRack: (choice: RackChoice) => self.setRack(choice, true),
      loadNow: (kind: AmmoKind | null = null) => self.loadNow(kind),
      reset: () => self.drill.reset(),
      setTestHand: (side: Side, hand: DrillTestHandFn | null) => self.scriptHand(side, hand, null),
      /** Where the breech mouth and the lever's pivot are, hull space, with the gun as drawn; the lever's sizes; the seated eye point. */
      layout: () => {
        const e = turretState().elevation;
        return {
          mouth: self.hull(gunToTurret(BREECH_MOUTH, e, 0, [0, 0, 0])),
          bore: self.hullDir(gunToTurret([0, 0, -1], e, 0, [0, 0, 0]), gunToTurret([0, 0, 0], e, 0, [0, 0, 0])),
          pivot: self.hull(gunToTurret(LEVER_PIVOT, e, 0, [0, 0, 0])),
          leverLength: LEVER_LENGTH,
          handleX: LEVER_HANDLE_X,
          elevation: e,
          rack: RACK_SLOTS.map((slot) => self.hull(slot)),
          eye: self.hull(SEATS.gunner.eye),
        };
      },
    };
  }

  /** The shells and casings in the turret; the block, lever and muzzle flash on the gun's recoiling part; the board on the wall. */
  private build(turret: Entity): void {
    for (let i = 0; i < this.drill.shells.length; i++) {
      const kind = this.drill.kinds[i];
      const shell = createShell(i, kind);
      this.shells.push(shell);
      this.kindDrawn.push(kind);
      this.spentDrawn.push(false);
      this.world.createTransformEntity(shell, { parent: turret });
    }
    for (let i = 0; i < CASINGS_KEPT; i++) {
      const casing = createCasing(i);
      casing.visible = false;
      this.casings.push(casing);
      this.world.createTransformEntity(casing, { parent: turret });
    }
    const recoil = turret.object3D?.getObjectByName('Gun Recoil') ?? null;
    this.recoilPart = recoil;
    if (recoil == null) {
      console.warn('[Loading] no gun in the turret');
    } else {
      // Parts of the gun's own mesh, moving with it as it elevates and recoils.
      this.block = createBreechBlock();
      this.block.position.set(0, BLOCK_OPEN_Y, BLOCK_Z);
      this.lever = createBreechLever();
      this.lever.position.set(...LEVER_PIVOT);
      this.flash = createMuzzleFlash();
      this.flash.position.set(0, 0, TURRET.front - MANTLET_DEPTH - GUN.barrelLength - TRUNNION.z - 0.05);
      this.flash.visible = false;
      recoil.add(this.block, this.lever, this.flash);
    }
    this.createBoard(turret);
  }

  scriptHand(side: Side, hand: DrillTestHandFn | null, uses: Record<Side, string | null> | null): void {
    // Let go of what the old script held, in whichever hands it was kept.
    const was = this.testUses[side] ?? handUse;
    if (was[side] === SHELL_USE || was[side] === LEVER_USE) was[side] = null;
    this.testHands[side] = hand;
    this.testUses[side] = hand ? uses : null;
  }

  /** The gunner's page loads, as it owns the turret; alone, this page does whichever seat it sits in. */
  isOwner(): boolean {
    return !netLink.connected || seating.mine === 'gunner';
  }

  /** Practice: every shell back in the rack, the breech open and the stats cleared (the gunner's page does it). */
  start(): void {
    if (this.isOwner()) this.drill.reset();
    console.info('[Loading] Practice: load and fire');
  }

  /** The rack's choice (F3.1), here and, if `send`, on the other page. */
  setRack(choice: RackChoice, send: boolean): void {
    this.drill.setRack(choice);
    if (send && netLink.connected) {
      const event = { t: 'rack', rack: choice };
      netLink.sendEvent(event);
    }
    console.info(`[Loading] rack: ${choice}`);
  }

  /** Practice: loaded at once (the gunner's page does it), with round `kind` if asked. */
  loadNow(kind: AmmoKind | null = null): void {
    if (!this.isOwner()) return;
    this.drill.loadNow(kind);
    this.practiceLoads++;
    this.clearHandUse();
    console.info('[Loading] Practice: loaded');
  }

  update(iwsdkDelta: number, time: number): void {
    const delta = frameDelta(iwsdkDelta, time);
    const dt = Math.min(delta, 0.1);
    this.time += dt;
    const owner = this.isOwner();
    if (owner && !this.wasOwner) {
      // The gunner's seat came to this page: carry on from the loading as it was drawn.
      this.restore(this.shown);
      console.info('[Loading] loading here now');
    } else if (!owner && this.wasOwner) {
      this.drill.releaseAll();
      this.clearHandUse();
      this.buffer.clear();
    }
    this.wasOwner = owner;

    if (owner) {
      this.load(dt);
    } else {
      this.followGunner();
      // A pull of the trigger on this page fires nothing: it isn't the gunner's.
      takeTriggerPulls();
    }
    this.gun.update(this.time);
    this.send(delta);
    this.draw();
  }

  /** The gunner: step the loading from the hands, and fire a loaded gun on the trigger. */
  private load(dt: number): void {
    const now = this.time * 1000;
    for (const side of SIDES) this.readHand(side, now);
    const drill = this.drill;
    drill.elevation = turretState().elevation;
    drill.update(dt, this.hands.left, this.hands.right);
    const pulls = takeTriggerPulls();
    if (pulls > 0) {
      const round = drill.loadedKind() ?? 'ap';
      if (drill.fire()) {
        fireShell(round);
      } else {
        // A dry click: nothing in the breech.
        this.pulse('right', 0.2, 15);
      }
    }
    for (const side of SIDES) {
      const hold = drill.holds[side];
      const use = hold === HOLD_LEVER ? LEVER_USE : hold === HOLD_NONE ? null : SHELL_USE;
      const uses = this.testUses[side] ?? handUse;
      if (use !== null) {
        uses[side] = use;
      } else if (uses[side] === SHELL_USE || uses[side] === LEVER_USE) {
        uses[side] = null;
      }
    }
    this.handleEvents();
    drill.snapshot(this.shown);
  }

  /** Not the gunner: draw the gunner's loading a little in the past. */
  private followGunner(): void {
    const b = this.buffer;
    if (b.count > 0) {
      const delay = Math.max(0, b.transit) + bufferDelayMs(b.interval, b.jitter);
      b.sample(performance.now() - delay, this.shown);
    }
  }

  /** Take over the loading from what was drawn (the seats swapped): a shell that was in the crewmate's hand goes back in the rack. */
  private restore(s: LoadingSnapshot): void {
    const d = this.drill;
    d.reset();
    d.lever = s.lever;
    d.breechShell = s.breechShell;
    d.depth = s.depth;
    d.rammed = s.rammed;
    d.loaded = s.loaded;
    for (let i = 0; i < d.shells.length; i++) {
      const from = s.shells[i];
      const to = d.shells[i];
      if (from.place === 'breech' && i === s.breechShell) {
        to.place = 'breech';
        to.centre[0] = from.centre[0];
        to.centre[1] = from.centre[1];
        to.centre[2] = from.centre[2];
        to.axis[0] = from.axis[0];
        to.axis[1] = from.axis[1];
        to.axis[2] = from.axis[2];
      }
    }
    if (d.breechShell >= 0 && d.shells[d.breechShell].place !== 'breech') {
      d.breechShell = -1;
      d.rammed = false;
      d.loaded = false;
    }
    Object.assign(d.stats, { loads: s.loads, last: s.last, best: s.best, fumbles: s.fumbles, streak: s.streak, bestStreak: s.bestStreak });
  }

  private clearHandUse(): void {
    for (const side of SIDES) {
      const uses = this.testUses[side] ?? handUse;
      if (uses[side] === SHELL_USE || uses[side] === LEVER_USE) uses[side] = null;
    }
  }

  /** A shot left the gun (this page's or the crewmate's): the barrel recoils, the flash, the casing, a buzz. */
  private gunFired(): void {
    this.gun.fire(this.time, turretState().elevation);
    this.pulse('left', 1, 150);
    this.pulse('right', 1, 150);
  }

  /** A hand's grip pose in turret space. */
  private readHand(side: Side, now: number): void {
    const hand = this.hands[side];
    const turret = this.turret?.object3D;
    const test = this.testHands[side];
    if (turret == null || ride.active) {
      hand.present = false;
      return;
    }
    turret.updateMatrixWorld();
    this.toTurret.copy(turret.matrixWorld).invert();
    if (test) {
      const h = test(now);
      hand.present = h !== null;
      hand.pressed = h?.squeeze ?? false;
      hand.busy = false;
      if (h) {
        this.pos.set(h.x, h.y, h.z).applyMatrix4(this.toTurret);
        hand.pos[0] = this.pos.x;
        hand.pos[1] = this.pos.y;
        hand.pos[2] = this.pos.z;
        hand.quat[0] = 0;
        hand.quat[1] = 0;
        hand.quat[2] = 0;
        hand.quat[3] = 1;
      }
      return;
    }
    hand.present = !!this.input.xr.gamepads[side];
    hand.pressed = grip[side].pressed;
    const use = handUse[side];
    hand.busy = use !== null && use !== SHELL_USE && use !== LEVER_USE;
    if (hand.present) {
      const space = this.player.gripSpaces[side];
      space.getWorldPosition(this.pos);
      space.getWorldQuaternion(this.quat);
      this.pos.applyMatrix4(this.toTurret);
      turret.getWorldQuaternion(this.turretQuat).invert();
      this.quat.premultiply(this.turretQuat);
      hand.pos[0] = this.pos.x;
      hand.pos[1] = this.pos.y;
      hand.pos[2] = this.pos.z;
      hand.quat[0] = this.quat.x;
      hand.quat[1] = this.quat.y;
      hand.quat[2] = this.quat.z;
      hand.quat[3] = this.quat.w;
    }
  }

  private handleEvents(): void {
    const drill = this.drill;
    for (let e = 0; e < drill.eventCount; e++) {
      const { kind, side } = drill.events[e];
      switch (kind) {
        case 'grab-shell':
        case 'grab-lever':
          this.pulse(side, 0.4, 30);
          break;
        case 'capture':
          this.pulse(side, 0.5, 40);
          break;
        case 'rammed':
          this.pulse(side, 0.9, 60);
          break;
        case 'closed':
        case 'opened':
          this.pulse(side, 0.7, 40);
          break;
        case 'blocked':
          this.pulse(side, 1, 120);
          console.info('[Loading] fumble: the breech closed on a shell not rammed home');
          reportFumble(LEVER_USE, 'blocked');
          break;
        case 'dropped':
          console.info('[Loading] fumble: shell dropped');
          reportFumble(SHELL_USE, 'drop');
          break;
        case 'loaded': {
          const st = drill.stats;
          console.info(
            `[Loading] load ${st.loads} in ${st.last.toFixed(2)} s (handling ${st.lastHandling.toFixed(2)} s), ${st.fumblesThisLoad} fumbles, ${st.streak} in a row`,
          );
          break;
        }
        case 'fired':
          console.info(`[Loading] fired, shot ${drill.stats.shots}`);
          break;
        default:
          break;
      }
    }
  }

  private pulse(side: Side | null, intensity: number, ms: number): void {
    if (side === null || this.testHands[side]) {
      return;
    }
    buzz(this.input.xr.gamepads[side]?.gamepad, side, intensity, ms);
  }

  /** 45 times a second, the gunner's page sends the loading. */
  private send(delta: number): void {
    if (!netLink.connected || !this.isOwner()) return;
    this.sendAccumulator += delta;
    if (this.sendAccumulator < 1 / SEND_HZ) return;
    this.sendAccumulator = Math.min(this.sendAccumulator - 1 / SEND_HZ, 1 / SEND_HZ);
    netLink.send(this.packet, encodeLoadingState(this.packet, this.seq, performance.now(), this.shown));
    this.seq = (this.seq + 1) & 0xffff;
    this.sent++;
  }

  private onLoadingState(view: DataView): void {
    if (this.isOwner() || !decodeLoadingState(view, this.header, this.incoming)) return;
    this.received++;
    if (!netLink.clockSynced) return;
    this.buffer.push(netLink.toLocal(this.header.timeMs), performance.now(), this.incoming);
  }

  private draw(): void {
    const s = this.shown;
    for (let i = 0; i < this.shells.length; i++) {
      const shell = s.shells[i];
      const mesh = this.shells[i];
      // A biathlon line's spent round (F5.3b): its rack slot stands empty. Only a change of
      // spent touches `visible`, so a shell hidden by something else (the ride hides the cabin) stays hidden.
      const spent = shell.place === 'spent';
      if (spent !== this.spentDrawn[i]) {
        this.spentDrawn[i] = spent;
        mesh.visible = !spent;
      }
      const kind = s.kinds[i];
      if (kind !== this.kindDrawn[i]) {
        this.kindDrawn[i] = kind;
        mesh.geometry = shellGeometry(kind);
      }
      mesh.position.set(shell.centre[0], shell.centre[1], shell.centre[2]);
      // The model's nose points to -Z; shells are round, so their roll doesn't show.
      this.axis.set(shell.axis[0], shell.axis[1], shell.axis[2]);
      mesh.quaternion.setFromUnitVectors(FORWARD, this.axis);
    }
    const g = this.gun;
    for (let i = 0; i < this.casings.length; i++) {
      const c = g.casings[i];
      const mesh = this.casings[i];
      mesh.visible = c.n >= 0;
      if (c.n < 0) continue;
      mesh.position.set(c.centre[0], c.centre[1], c.centre[2]);
      // The casing's model has its mouth to -Z; its axis runs base to mouth.
      this.axis.set(c.axis[0], c.axis[1], c.axis[2]);
      mesh.quaternion.setFromUnitVectors(FORWARD, this.axis);
    }
    if (this.recoilPart) this.recoilPart.position.z = g.recoil;
    if (this.flash && this.flash.visible !== g.flash) this.flash.visible = g.flash;
    if (this.lever) this.lever.rotation.x = s.lever;
    if (this.block) this.block.position.y = BLOCK_OPEN_Y + (BLOCK_CLOSED_Y - BLOCK_OPEN_Y) * (s.lever / LEVER_CLOSED);
    this.showBoard();
    this.drawBoard();
  }

  /** The loading board on the turret wall, on its backing: a canvas, redrawn only when what it says changes; hidden until a test needs it. */
  private createBoard(turret: Entity): void {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 256;
    const ctx = canvas.getContext('2d')!;
    const texture = new CanvasTexture(canvas);
    texture.colorSpace = SRGBColorSpace;
    this.board = { ctx, texture };
    const mesh = new Mesh(new PlaneGeometry(BOARD.width, BOARD.height), new MeshBasicMaterial({ map: texture }));
    mesh.name = 'Loading Board';
    mesh.position.set(BOARD.x, BOARD.y, BOARD.z);
    mesh.rotation.y = BOARD.yaw;
    // The backing stands at the turret's origin (its parts are in turret space), so the face keeps its place on it.
    const backing = createBoardBacking();
    backing.add(mesh);
    backing.visible = false;
    this.boardBacking = backing;
    this.world.createTransformEntity(backing, { parent: turret });
  }

  /** The board and its backing show only while a test times the loading (Load and fire's drill, or a run). */
  showBoard(): void {
    if (this.boardBacking === undefined) return;
    const on = boardForDrill || boardForRun;
    if (this.boardBacking.visible !== on) this.boardBacking.visible = on;
  }

  private drawBoard(): void {
    const s = this.shown;
    const shot = lastShotLine();
    // Drawn only when a number on it changed (a few times a load).
    if (this.boardKeyUnchanged(s, shot)) return;
    const { ctx, texture } = this.board;
    const lines = boardLines(s, shot);
    this.boardText = lines;
    ctx.fillStyle = s.loaded ? '#3f5a2a' : '#2b2622';
    ctx.fillRect(0, 0, 512, 256);
    ctx.strokeStyle = '#c9a03a';
    ctx.lineWidth = 6;
    ctx.strokeRect(3, 3, 506, 250);
    ctx.fillStyle = '#f4ead8';
    ctx.textAlign = 'center';
    ctx.font = 'bold 34px sans-serif';
    ctx.fillText('Loading', 256, 52);
    ctx.font = '28px sans-serif';
    ctx.fillText(lines[0], 256, 112);
    ctx.fillText(lines[1], 256, 160);
    ctx.font = 'bold 28px sans-serif';
    ctx.fillStyle = '#e8c86a';
    ctx.fillText(lines[2], 256, 222, 490);
    texture.needsUpdate = true;
  }

  /** Whether the board already shows `s` and `shot`; remembers them if not. */
  private boardKeyUnchanged(s: LoadingSnapshot, shot: string): boolean {
    const phase = s.loaded ? 3 : s.breechShell >= 0 ? (s.rammed ? 2 : 1) : s.lever > 0.3 ? 4 : 0;
    const spent = spentShells(s);
    const round = s.breechShell >= 0 ? AMMO_KINDS.indexOf(s.kinds[s.breechShell]) : -1;
    const k = this.boardKey;
    if (
      k.loads === s.loads &&
      Object.is(k.last, s.last) &&
      Object.is(k.best, s.best) &&
      k.fumbles === s.fumbles &&
      k.streak === s.streak &&
      k.bestStreak === s.bestStreak &&
      k.phase === phase &&
      k.shot === shot &&
      k.spent === spent &&
      k.round === round
    ) {
      return true;
    }
    k.loads = s.loads;
    k.last = s.last;
    k.best = s.best;
    k.fumbles = s.fumbles;
    k.streak = s.streak;
    k.bestStreak = s.bestStreak;
    k.phase = phase;
    k.shot = shot;
    k.spent = spent;
    k.round = round;
    return false;
  }

  /** A turret-space point in hull space with the turret as drawn (the test hook's). */
  private hull(p: Readonly<Vec3>): number[] {
    return seatToHull(SEATS.gunner, turretState().yaw, p, [0, 0, 0]);
  }

  /** The turret-space direction from `from` to `to`, in hull space (the test hook's). */
  private hullDir(to: Readonly<Vec3>, from: Readonly<Vec3>): number[] {
    const a = this.hull(to);
    const b = this.hull(from);
    return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  }
}

const FORWARD = new Vector3(0, 0, -1);
