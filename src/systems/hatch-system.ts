import { createSystem, type Entity, Group, Matrix4, type Object3D, Vector3 } from '@iwsdk/core';
import { announceSetting, onSettingChange } from '../live-settings.js';
import { HATCH_LID_NAMES } from '../scene-assets/cabin.scene-asset.js';
import { createHatchLatchBase, createHatchLatchHandle } from '../scene-assets/hatch.scene-asset.js';
import { settings } from '../settings.js';
import {
  choiceFor,
  driverLidTurn,
  gunnerLidTurn,
  HATCH_IDS,
  HATCH_LATCH,
  HATCH_LATCHES,
  type HatchId,
  type HatchState,
  hatchesFrom,
  KNOB_DROP,
  LATCH,
  LATCH_AXES,
  latchNotch,
  latchPivot,
  latchWantsOpen,
  mayShut,
  readHatchAsk,
  readHatches,
  settleLatch,
  swingLid,
} from '../sim/hatches.js';
import { Lever } from '../sim/mechanism.js';
import { convoyUp } from './convoy-seat-system.js';
import { HoldKind } from './hand-lock.js';
import { addControl } from './mechanism-system.js';
import { netLink } from './net-system.js';
import { seating } from './seating.js';
import { frameDelta } from '../sim/frame-clock.js';

/** How often the host repeats the hatches while in a crew, s: a crewmate who joins late or missed one still sees them. */
const RESEND_SECONDS = 2;
/** A guest keeps its own word on a hatch it has just asked for this long, s, so the host's repeat sent before the ask arrived doesn't flick it back. */
const ASK_GRACE = 1;

/**
 * The hatches as wanted, the host's word (its own wish alone, a guest's
 * once it has heard; a guest's own ask at once, until the host answers).
 * The driver's hatch also stands open while their seat is raised (`hatchOpen`).
 */
export const hatchesWanted: HatchState = { driver: false, gunner: false };
/** How open each lid is drawn on this page, 0 (shut) to 1 (open): it swings over LID_SWING_TIME. */
export const lidsOpen: Record<HatchId, number> = { driver: 0, gunner: 0 };

/** Whether `hatch` is to stand open: wanted open, or the driver's head is out through it. */
export function hatchOpen(hatch: HatchId): boolean {
  return hatchesWanted[hatch] || (hatch === 'driver' && convoyUp());
}

/** Whether the daylight comes in through `hatch` on this page: its lid half open or more (CabinLightSystem). */
export function hatchLetsLightIn(hatch: HatchId): boolean {
  return lidsOpen[hatch] >= 0.5;
}

interface HatchesDebug {
  /** The hatches as wanted and as drawn, each latch's angle and whether a hand holds it, the events counted. */
  state(): {
    wanted: HatchState;
    open: HatchState;
    lids: Record<HatchId, number>;
    latches: Record<HatchId, number>;
    drawn: Record<HatchId, number>;
    held: Record<HatchId, boolean>;
    choice: string;
    sent: number;
    received: number;
    asked: number;
  };
  /** Open or shut a hatch as its latch would (alone, or the host; a guest asks). Returns whether it was allowed. */
  set(hatch: HatchId, open: boolean): boolean;
  /** A latch's knob's middle, scene space, at its angle now or at `deg`, for the tests' hands. */
  latch(hatch: HatchId, deg?: number): number[];
}

interface HatchLatch {
  mech: Lever;
  /** Fixed at the boss's axis on the roof's underside, upright: holds the base and the mount. */
  holder: Group;
  /** The kit lever's frame, stood on its side: its axis upright at the knob's height, 0 along the rim pointing back. */
  mount: Group;
  /** The handle's mesh turns in this, inside the mount. */
  turning: Group;
}

/**
 * The hatches (docs/hatches.md): a latch on the roof just outside each
 * hatch's rim, a short handle with a round knob turning flat under the
 * roof; turned a quarter turn out from the hatch it opens it, turned back
 * along the rim it shuts it, and the lid swings to match. The game menu's
 * Open hatches row sets both, as before, and shows them as they stand.
 *
 * The host decides: its page keeps `hatchesWanted` and sends `hatches`
 * {driver, gunner} on any change and every RESEND_SECONDS while in a crew;
 * a guest's latch or menu asks with `hatch-ask` {hatch, open}, showing its
 * own wish at once. Each page swings the lids and settles each latch let go
 * into the notch of its hatch as it stands, so a latch always shows its
 * hatch, whoever moved it. The latches are kit levers and `LocalControl`s,
 * as the seat lever is: no HoldKind is left to send (they are 4 bits a
 * hand, and all fifteen are taken), so the crewmate sees the hand at the
 * latch, not closed on it.
 *
 * The driver's hatch opens when their seat goes up into the convoy position
 * (their head comes out through it) and can't be shut while it is up.
 */
export class HatchSystem extends createSystem({}) {
  private latches = {} as Record<HatchId, HatchLatch>;
  private lids = {} as Record<HatchId, { open: Object3D | null; closed: Object3D | null }>;
  /** When this page last asked the host for each hatch, s on `clock`. */
  private askedAt: Record<HatchId, number> = { driver: -Infinity, gunner: -Infinity };
  private clock = 0;
  private sinceSent = RESEND_SECONDS;
  private sendNow = false;
  private wasConnected = false;
  private convoyWas = false;
  private sent = 0;
  private received = 0;
  private asked = 0;

  init(): void {
    hatchesFrom(settings.hatches, hatchesWanted);
    for (const hatch of HATCH_IDS) lidsOpen[hatch] = hatchesWanted[hatch] ? 1 : 0;
    const roots: Record<'hull' | 'turret', Entity | null> = {
      hull: this.world.getSceneEntity('hull') ?? null,
      turret: this.world.getSceneEntity('turret') ?? null,
    };
    // The kit lever stood on its side (src/sim/mechanism.ts's lever space): its axis (X) upright, angle 0 (+Y) along the
    // rim pointing back, a positive angle (towards -Z) turning out from the hatch.
    const basis = new Matrix4().makeBasis(new Vector3(...LATCH_AXES.x), new Vector3(...LATCH_AXES.y), new Vector3(...LATCH_AXES.z));
    for (const hatch of HATCH_IDS) {
      const spec = HATCH_LATCHES[hatch];
      const root = roots[spec.frame];
      const names = HATCH_LID_NAMES[hatch];
      this.lids[hatch] = {
        open: root?.object3D?.getObjectByName(names.open) ?? null,
        closed: root?.object3D?.getObjectByName(names.closed) ?? null,
      };
      if (!root) console.warn(`[Hatches] no ${spec.frame} in the scene: the ${hatch}'s hatch latch isn't drawn`);
      const mech = new Lever(HATCH_LATCH);
      mech.reachRadius = LATCH.reach;
      mech.angle = latchNotch(hatchesWanted[hatch]);
      const holder = new Group();
      holder.name = `${hatch === 'driver' ? 'Driver' : 'Gunner'} Hatch Latch`;
      holder.position.fromArray(latchPivot(hatch, [0, 0, 0]));
      holder.add(createHatchLatchBase());
      const mount = new Group();
      mount.position.y = -KNOB_DROP;
      mount.quaternion.setFromRotationMatrix(basis);
      const turning = new Group();
      turning.add(createHatchLatchHandle());
      mount.add(turning);
      holder.add(mount);
      if (root) this.world.createTransformEntity(holder, { parent: root });
      this.latches[hatch] = { mech, holder, mount, turning };
      this.cleanupFuncs.push(
        addControl({
          name: `${hatch}-hatch-latch`,
          mech,
          frame: mount,
          kind: HoldKind.LocalControl,
          active: () => root !== null && seating.mine === hatch && !seating.away,
        }),
        () => holder.removeFromParent(),
      );
    }
    this.draw();

    netLink.events.set('hatches', (e) => {
      this.received++;
      if (netLink.isHost) return;
      const state = readHatches(e as Record<string, unknown>);
      if (!state) return;
      for (const hatch of HATCH_IDS) {
        if (this.clock - this.askedAt[hatch] >= ASK_GRACE) hatchesWanted[hatch] = state[hatch];
      }
      this.showInMenu();
    });
    netLink.events.set('hatch-ask', (e) => {
      if (!netLink.isHost) return;
      const ask = readHatchAsk(e as Record<string, unknown>);
      if (ask) this.set(ask.hatch, ask.open);
    });
    this.cleanupFuncs.push(
      () => {
        netLink.events.delete('hatches');
        netLink.events.delete('hatch-ask');
      },
      // The menu's Open hatches row: both, either or neither, as asked.
      onSettingChange((key) => {
        if (key !== 'hatches' || settings.hatches === choiceFor(hatchesWanted)) return;
        const want = hatchesFrom(settings.hatches, { driver: false, gunner: false });
        for (const hatch of HATCH_IDS) this.set(hatch, want[hatch]);
        this.showInMenu();
      }),
    );

    const self = this;
    const debug: HatchesDebug = {
      state: () => ({
        wanted: { ...hatchesWanted },
        open: { driver: hatchOpen('driver'), gunner: hatchOpen('gunner') },
        lids: { ...lidsOpen },
        latches: { driver: self.latches.driver.mech.angle, gunner: self.latches.gunner.mech.angle },
        drawn: { driver: -self.latches.driver.turning.rotation.x, gunner: -self.latches.gunner.turning.rotation.x },
        held: { driver: self.latches.driver.mech.anyHeld, gunner: self.latches.gunner.mech.anyHeld },
        choice: settings.hatches,
        sent: self.sent,
        received: self.received,
        asked: self.asked,
      }),
      set: (hatch, open) => self.set(hatch, open),
      latch: (hatch, deg) => {
        const { mech, mount } = self.latches[hatch];
        const angle = deg === undefined ? mech.angle : (deg * Math.PI) / 180;
        const r = LATCH.arm;
        mount.updateMatrixWorld(true);
        const p = mount.localToWorld(new Vector3(0, r * Math.cos(angle), -r * Math.sin(angle)));
        return [p.x, p.y, p.z];
      },
    };
    (window as unknown as { __hatches: HatchesDebug }).__hatches = debug;
  }

  update(iwsdkDelta: number, time: number): void {
    const delta = frameDelta(iwsdkDelta, time);
    this.clock += delta;
    // Raising the seat puts the driver's head out through their hatch: it opens, and stays open when they come down.
    const up = convoyUp();
    if (up && !this.convoyWas) this.set('driver', true);
    this.convoyWas = up;

    for (const hatch of HATCH_IDS) {
      const { mech } = this.latches[hatch];
      if (mech.anyHeld) {
        // Past half way the latch asks for its hatch the other way (it won't shut the driver's while they are head out).
        const wants = latchWantsOpen(mech.angle);
        if (wants !== hatchesWanted[hatch] && seating.mine === hatch) this.set(hatch, wants);
      } else {
        mech.angle = settleLatch(mech.angle, latchNotch(hatchOpen(hatch)), delta);
      }
      lidsOpen[hatch] = swingLid(lidsOpen[hatch], hatchOpen(hatch), delta);
    }
    this.draw();
    this.share(delta);
  }

  /**
   * Open or shut `hatch`: the host (or a page alone) decides at once and
   * tells the crewmate; a guest shows its wish and asks the host. Returns
   * whether it may (the driver's hatch can't shut while their head is out).
   */
  private set(hatch: HatchId, open: boolean): boolean {
    if (!mayShut(hatch, open, convoyUp())) return false;
    if (hatchesWanted[hatch] === open) return true;
    hatchesWanted[hatch] = open;
    if (netLink.connected && !netLink.isHost) {
      this.askedAt[hatch] = this.clock;
      netLink.sendEvent({ t: 'hatch-ask', hatch, open } as { t: string });
      this.asked++;
    } else {
      this.sendNow = true;
    }
    this.showInMenu();
    return true;
  }

  /** The host tells the crewmate the hatches on any change, on joining, and every RESEND_SECONDS. */
  private share(delta: number): void {
    const connected = netLink.connected;
    if (connected && !this.wasConnected) this.sendNow = true;
    this.wasConnected = connected;
    if (!connected || !netLink.isHost) {
      this.sinceSent = 0;
      this.sendNow = false;
      return;
    }
    this.sinceSent += delta;
    if (!this.sendNow && this.sinceSent < RESEND_SECONDS) return;
    netLink.sendEvent({ t: 'hatches', driver: hatchesWanted.driver, gunner: hatchesWanted.gunner } as { t: string });
    this.sent++;
    this.sinceSent = 0;
    this.sendNow = false;
  }

  /** The menu's Open hatches row shows the hatches as wanted (not kept for next time: only the menu's own choice is). */
  private showInMenu(): void {
    const choice = choiceFor(hatchesWanted);
    if (settings.hatches === choice) return;
    settings.hatches = choice;
    announceSetting('hatches');
  }

  /** Each latch at its angle; each lid swung as far open as it is, the shut plug drawn once it is all the way shut. */
  private draw(): void {
    for (const hatch of HATCH_IDS) {
      const { mech, turning } = this.latches[hatch];
      turning.rotation.x = -mech.angle;
      const lid = this.lids[hatch];
      const openness = lidsOpen[hatch];
      if (lid.open) {
        lid.open.visible = openness > 0;
        if (hatch === 'driver') lid.open.rotation.y = driverLidTurn(openness);
        else lid.open.rotation.x = gunnerLidTurn(openness);
      }
      if (lid.closed) lid.closed.visible = openness <= 0;
    }
  }
}
