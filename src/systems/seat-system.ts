import { BackSide, createSystem, Euler, Mesh, MeshBasicMaterial, Quaternion, SphereGeometry, Vector3 } from '@iwsdk/core';
import { tankState } from './drive-system.js';
import { groundHeight } from '../sim/terrain.js';
import { SEATED_EYE } from '../sim/body-height.js';
import { saveSettings, settings } from '../settings.js';
import {
  headDrop,
  headFade,
  headFix,
  type HeadFix,
  GROUND_Y,
  otherSeat,
  OUTSIDE,
  outsideSpot,
  parseSeat,
  placeHead,
  placeInSeat,
  OUT_OF_SEAT_SIGN_AFTER,
  type RigPlace,
  type SeatId,
  seatingWith,
  seatToHull,
  type SwapAsks,
  swapAgreed,
  SWAP_WAIT_SECONDS,
} from '../sim/cabin.js';
import { CONVOY_MOVE, type ConvoyMove, seatAs, stepConvoyMove } from '../sim/convoy-seat.js';
import { body } from './body-height-system.js';
import { drawSignBackground, FloatingSign } from './floating-sign.js';
import { gameMenu } from './game-menu-system.js';
import { netLink } from './net-system.js';
import { seating } from './seating.js';
import { frameDelta } from '../sim/frame-clock.js';

/** How long the sign about a swap of seats stays up, s. */
const SWAP_SIGN_SECONDS = 8;
/** Each half of the fade out of the tank to HQ and back in, s. */
const OUTSIDE_FADE_SECONDS = 0.25;

interface SeatDebug {
  readonly mine: SeatId;
  readonly crew: SeatId;
  ask(seat: SeatId): void;
  reseat(): void;
  /** A seat's eye point, hull space. */
  eye(seat: SeatId): number[];
  /** This player's head, hull space. */
  head(): number[];
  /**
   * How often the view faded with the head past its box's edge and over the roof stop, the head left the seat, the
   * player was put back in the seat, and the headset recentred (the reference space's `reset`).
   */
  readonly fixes: { walls: number; roof: number; out: number; reseat: number; recentres: number };
  /** Make the headset's reference space say it recentred, as a headset does (for the tests). */
  recentre(): boolean;
  /** What the sign over the black says while the head is out of the seat, or '' while it isn't up. */
  readonly outSign: string;
  /** How dark the view is now, 0 to 1, from the head past its box or over the roof stop. */
  readonly fade: number;
  /** The player stands outside the tank while HQ is up (docs/game-menu.md), and the floor there, hull y. */
  readonly outside: { wanted: boolean; shown: boolean; floor: number };
  /** A swap waiting for a word: 'asked', 'offered' or 'none'. */
  readonly swap: string;
  /** The sign about a swap is showing, and what it says. */
  readonly swapSign: string;
}

/**
 * Sits each player in their seat (src/sim/cabin.ts, docs/cabin.md). There
 * is no walking: the play space is placed so the player's eyes are over
 * their seat's eye point, facing the seat's way, when VR starts, when they
 * change seats, and from the menu (Back in my seat). Its floor goes at the
 * seat's floor, with the body-height system's offset on top.
 *
 * After that the player moves their head freely within the seat's head
 * box. Leaning past its edge, as the eyes come up to a wall or the hood,
 * fades the whole view to black over 4 cm (`headFade`), and rising up to
 * the roof does the same: the play space stays where the player was
 * calibrated, so the seat never shifts under them, and leaning back clears
 * the view. Nothing a head does moves the seat: a head far outside the box
 * (the player stood up and walked, or leant a long way) keeps the view black
 * and, after a second, puts up a sign over the black saying how to get back.
 * The game menu lifts the fade while it is open, so its Back in my seat can
 * be chosen. Only that, VR starting, a change of seats and the headset's own
 * recentre (the reference space's `reset` event) place the play space (John's
 * play-test, 2026-11-15: a far lean used to reseat him, a jump of the view,
 * and leaning again jumped it back).
 *
 * Seats are shared: the host decides who sits where (`seats` event). Alone,
 * or before the crewmate is aboard, the player sits where they like. In a
 * crew, seats change only when both want to swap (docs/seat-choice.md): a
 * guest's ask goes to the host (`seat-ask`), a host's to the guest
 * (`seat-offer`), a sign tells the other player, and the host swaps both
 * once both have asked within `SWAP_WAIT_SECONDS`. The practice crewmate
 * always agrees. The crewmate's seat decides where NetSystem draws their
 * legs.
 *
 * While HQ is up (`seating.outside`, docs/game-menu.md "HQ outside the
 * tank") the player stands outside instead, off the tank's front corner on
 * the ground, with no head box; the move out and back in goes through a
 * short fade.
 */
export class SeatSystem extends createSystem({}) {
  private inVr = false;
  private needsPlace = true;
  private wasConnected = false;
  private head = new Vector3();
  private headQuat = new Quaternion();
  private euler = new Euler(0, 0, 0, 'YXZ');
  private headHull: [number, number, number] = [0, 0, 0];
  private fix: [number, number] = [0, 0];
  private place: RigPlace = { x: 0, z: 0, yaw: 0 };
  private fixes = { walls: 0, roof: 0, out: 0, reseat: 0, recentres: 0 };
  private lastFix: HeadFix = 'inside';
  private overRoof = false;
  /** How long the head has been far outside its box, s. */
  private farFor = 0;
  /** Over the black while the head is out of the seat: how to get back. */
  private outSign!: FloatingSign;
  /** The reference space listened to for the headset's recentre, while in VR. */
  private space: XRReferenceSpace | null = null;
  private onRecentre = (event: Event): void => {
    // The headset moved its origin under the player (they held the Meta button, or its tracking started afresh): the
    // seat's placement no longer fits, so sit them down again where their head is now.
    const transform = (event as Event & { transform?: XRRigidTransform | null }).transform;
    this.fixes.recentres++;
    this.needsPlace = true;
    console.info(`[Seat] the headset recentred (${transform ? 'its move given' : 'no move given'}): back in the seat`);
  };
  private fade = 0;
  /** Black round the eyes, as dark as `fade`. */
  private blind!: Mesh<SphereGeometry, MeshBasicMaterial>;
  private wasAway = false;
  /** Host: when each player last asked to swap, s (performance clock). */
  private asks: SwapAsks = { host: -Infinity, guest: -Infinity };
  /** When the swap waiting for a word started, s. */
  private swapSince = 0;
  private sign!: FloatingSign;
  private signUntil = 0;
  private signText = '';
  /** The driver's seat on its way up to the convoy position or down (docs/convoy-seat.md). */
  private convoyMove: ConvoyMove = { shown: false, t: -1 };
  /** How dark the move out of the tank to HQ, or back in, has made the view, 0 to 1. */
  private outsideDark = 0;
  /** The ground under the spot outside, hull y, m: worked out as the player is placed there. */
  private outsideFloor = GROUND_Y;
  private spot: RigPlace = { x: 0, z: 0, yaw: 0 };
  private poseEuler = new Euler(0, 0, 0, 'YXZ');
  private poseQuat = new Quaternion();
  private posePos = new Vector3();
  private ground = new Vector3();

  init(): void {
    this.sign = new FloatingSign('Seat Sign', 0.7, [560, 160], 1.1, 0.3);
    // Half a metre out: a shell much nearer than that crosses the near clipping plane (5 cm) towards the edges of each
    // eye's view, which blacked out only the middle of the view (John's headset check, 2026-10-31). Drawn last, without
    // the depth test, it covers everything nearer too.
    this.blind = new Mesh(
      new SphereGeometry(0.5, 16, 12),
      new MeshBasicMaterial({ color: 0x000000, side: BackSide, transparent: true, opacity: 0, depthTest: false, depthWrite: false }),
    );
    this.blind.name = 'Head Fade';
    this.blind.frustumCulled = false;
    this.blind.renderOrder = 1000;
    this.blind.visible = false;
    this.camera.add(this.blind);
    this.world.createTransformEntity(this.sign.mesh);
    this.outSign = new FloatingSign('Out of Seat Sign', 0.8, [640, 200], 1.1, 0.1);
    // Over the black round the eyes (the Head Fade, renderOrder 1000): both skip the depth test, so the order decides.
    this.outSign.mesh.renderOrder = 1001;
    this.world.createTransformEntity(this.outSign.mesh);
    this.drawOutSign();
    seating.ask = (seat) => this.ask(seat);
    seating.reseat = () => {
      seating.away = false;
      this.needsPlace = true;
    };
    netLink.events.set('seats', (e) => {
      // The host's word on who sits where; a host never takes it from a guest.
      if (netLink.isHost) return;
      this.setSwap('none');
      this.sit(parseSeat(e.guest, seating.mine), parseSeat(e.host, seating.crew));
    });
    netLink.events.set('seats-please', () => {
      // A guest who has just joined asks where to sit. A host that hasn't seen its own connection yet sends on seeing it.
      if (netLink.isHost && netLink.connected) this.sendSeats();
    });
    netLink.events.set('seat-ask', (e) => {
      // The guest wants a seat: their own is no change, the host's is an ask to swap.
      if (!netLink.isHost || parseSeat(e.seat, seating.crew) === seating.crew) return;
      this.asks.guest = now();
      if (settings.bot) {
        // The practice crewmate always agrees.
        this.asks.host = now();
      }
      if (!this.trySwap()) {
        this.offered();
      }
    });
    netLink.events.set('seat-offer', () => {
      // The host asks to swap.
      if (netLink.isHost) return;
      if (settings.bot) {
        this.ask(otherSeat(seating.mine));
        return;
      }
      this.offered();
    });
    this.cleanupFuncs.push(() => {
      this.listenForRecentre(null);
      this.blind.removeFromParent();
      this.blind.geometry.dispose();
      this.blind.material.dispose();
      netLink.events.delete('seats');
      netLink.events.delete('seat-ask');
      netLink.events.delete('seat-offer');
    });
    const self = this;
    const debug: SeatDebug = {
      get mine() {
        return seating.mine;
      },
      get crew() {
        return seating.crew;
      },
      ask: (seat) => this.ask(seat),
      reseat: () => seating.reseat(),
      eye: (seat) => {
        // The driver's seat as it stands: raised in the convoy position (docs/convoy-seat.md).
        const s = seatAs(seat, seat === 'driver' && this.convoyMove.shown);
        // Where the eyes rest: the gunner's seat sits a little above the eye point.
        return seatToHull(s, seating.turretYaw, [s.eye[0], s.eye[1] + s.sitUp, s.eye[2]], [0, 0, 0]);
      },
      head: () => this.player.head.getWorldPosition(new Vector3()).toArray(),
      get fixes() {
        return self.fixes;
      },
      recentre: () => {
        const space = this.renderer.xr.getReferenceSpace();
        if (!space) return false;
        space.dispatchEvent(new Event('reset'));
        return true;
      },
      get outSign() {
        return self.outSign.visible ? OUT_SIGN_LINES.join(' / ') : '';
      },
      get fade() {
        return self.fade;
      },
      get outside() {
        return { wanted: seating.outside, shown: seating.outsideShown, floor: self.outsideFloor };
      },
      get swap() {
        return seating.swap;
      },
      get swapSign() {
        return self.sign.visible ? self.signText : '';
      },
    };
    (window as unknown as { __seats: SeatDebug }).__seats = debug;
  }

  update(iwsdkDelta: number, time: number): void {
    const delta = frameDelta(iwsdkDelta, time);
    this.shareSeats();
    this.updateSwap(delta);
    const player = this.player;
    const convoyDark = this.stepConvoy(delta);
    const seat = seatAs(seating.mine, this.convoyMove.shown);
    netLink.feet = seat.floorY;
    if (seating.away !== this.wasAway) {
      // Back from a spike's seat: sit down here afresh.
      this.wasAway = seating.away;
      this.needsPlace = true;
    }
    if (seating.away) {
      this.setFade(Math.max(seating.fallDark, seating.mapDark));
      this.showOutSign(false);
      return;
    }
    const outsideDark = this.stepOutside(delta);
    if (!this.world.session) {
      // A fall off the bridge, or a map loading, darkens the flat page too.
      this.setFade(Math.max(seating.fallDark, seating.mapDark));
      this.showOutSign(false);
      this.listenForRecentre(null);
      if (this.inVr) {
        // Back on the flat page: the play space goes back where it started.
        this.inVr = false;
        player.position.set(0, 0, 0);
        player.rotation.set(0, 0, 0);
      }
      return;
    }
    if (!this.inVr) {
      this.inVr = true;
      this.needsPlace = true;
    }
    this.listenForRecentre(this.renderer.xr.getReferenceSpace());
    if (seating.outsideShown) {
      this.standOutside(outsideDark);
      return;
    }
    // On top of the body-height system's offset (it runs just before this).
    player.position.y = seat.floorY + seat.sitUp + body.offset;
    const local = player.head.position;
    if (local.x === 0 && local.y === 0 && local.z === 0) {
      return; // no head pose yet
    }
    // Standing up out of the seat: the head is over the roof stop. The play space only turns about the vertical, so its height adds straight on.
    const over = -headDrop(seat, player.position.y + local.y);
    if (over > 0 && !this.overRoof) this.fixes.roof++;
    this.overRoof = over > 0;
    let out = 0;
    if (!this.needsPlace) {
      player.head.getWorldPosition(this.head);
      this.headHull[0] = this.head.x;
      this.headHull[1] = this.head.y;
      this.headHull[2] = this.head.z;
      const fix = headFix(seat, seating.turretYaw, this.headHull, this.fix);
      if (fix === 'fade') {
        out = Math.hypot(this.fix[0], this.fix[1]);
        if (this.lastFix === 'inside') this.fixes.walls++;
      }
      if (fix === 'out') {
        // Far out: black, and the seat stays put. Leaning back clears it; the sign says how else to get back.
        out = Infinity;
        if (this.lastFix !== 'out') this.fixes.out++;
        this.farFor += delta;
      } else {
        this.farFor = 0;
      }
      this.lastFix = fix;
    }
    // A map loading has its own words over the black; the out-of-seat sign waits for the view to come back.
    this.showOutSign(!this.needsPlace && this.farFor >= OUT_OF_SEAT_SIGN_AFTER && seating.mapDark === 0, delta);
    // The game menu lifts the fade while it is open, so a player out of the seat can see it to choose Back in my seat.
    const wallDark = this.needsPlace || gameMenu.open ? 0 : headFade(Math.max(out, over));
    this.setFade(Math.max(convoyDark, outsideDark, seating.fallDark, seating.mapDark, wallDark));
    if (this.needsPlace) {
      this.needsPlace = false;
      this.farFor = 0;
      this.lastFix = 'inside';
      this.fixes.reseat++;
      this.headQuat.copy(player.head.quaternion);
      this.euler.setFromQuaternion(this.headQuat, 'YXZ');
      placeInSeat(seat, seating.turretYaw, local.x, local.z, this.euler.y, this.place);
      player.rotation.set(0, this.place.yaw, 0);
      player.position.x = this.place.x;
      player.position.z = this.place.z;
      seating.placements++;
      console.info(`[Seat] in the ${seat.label.toLowerCase()}'s seat`);
    }
  }

  /**
   * Follow `seating.outside` (HQ is up): in VR the view fades out, the play
   * space moves outside the tank or back into the seat, and the view fades
   * back in. As VR starts, or before the first placement, it moves at once.
   * Off VR the player stays in the cabin. Returns how dark the move has made the view.
   */
  private stepOutside(delta: number): number {
    const inVr = this.world.session != null;
    const wanted = seating.outside && inVr;
    if (wanted === seating.outsideShown) {
      this.outsideDark = Math.max(0, this.outsideDark - Math.min(delta, 0.1) / OUTSIDE_FADE_SECONDS);
      return this.outsideDark;
    }
    if (!inVr || !this.inVr || this.needsPlace) {
      seating.outsideShown = wanted;
      this.needsPlace = true;
      this.outsideDark = 0;
      return 0;
    }
    this.outsideDark = Math.min(1, this.outsideDark + Math.min(delta, 0.1) / OUTSIDE_FADE_SECONDS);
    if (this.outsideDark >= 1) {
      seating.outsideShown = wanted;
      this.needsPlace = true;
      console.info(`[Seat] ${wanted ? 'out of the tank to HQ' : 'into the tank'}`);
    }
    return this.outsideDark;
  }

  /** HQ is up: the player stands off the tank's front corner (`outsideSpot`), on the ground there, nothing to lean into. */
  private standOutside(dark: number): void {
    const player = this.player;
    this.setFade(Math.max(dark, seating.fallDark, seating.mapDark));
    this.showOutSign(false);
    this.overRoof = false;
    const local = player.head.position;
    if (this.needsPlace && !(local.x === 0 && local.y === 0 && local.z === 0)) {
      this.needsPlace = false;
      this.farFor = 0;
      this.lastFix = 'inside';
      this.headQuat.copy(player.head.quaternion);
      this.euler.setFromQuaternion(this.headQuat, 'YXZ');
      outsideSpot(seating.mine, this.spot);
      this.outsideFloor = this.groundUnder(this.spot.x, this.spot.z);
      placeHead(this.spot.x, this.spot.z, this.spot.yaw, local.x, local.z, this.euler.y, this.place);
      player.rotation.set(0, this.place.yaw, 0);
      player.position.x = this.place.x;
      player.position.z = this.place.z;
      seating.placements++;
      console.info('[Seat] outside the tank, at HQ');
    }
    // Standing eyes over the ground, on top of the body-height system's offset (which puts the eyes SEATED_EYE over a floor).
    player.position.y = this.outsideFloor + OUTSIDE.eye - SEATED_EYE + body.offset;
  }

  /** The ground's height in hull space under hull point (x, z), m, as the tank stands now (the ground is drawn by its inverse pose). */
  private groundUnder(x: number, z: number): number {
    const t = tankState();
    this.poseEuler.set(t.pitch, t.heading, t.roll, 'YXZ');
    this.poseQuat.setFromEuler(this.poseEuler);
    this.posePos.set(t.x, t.y, t.z);
    const g = this.ground.set(x, GROUND_Y, z).applyQuaternion(this.poseQuat).add(this.posePos);
    g.y = groundHeight(g.x, g.z);
    g.sub(this.posePos).applyQuaternion(this.poseQuat.invert());
    return Number.isFinite(g.y) ? g.y : GROUND_Y;
  }

  /**
   * Raise or lower the driver's seat to match `seating.convoy`: in VR the
   * view fades out, the seat moves (the play space with it, so the player
   * keeps their place on the seat) and the view fades back in; on a flat page
   * at once. Returns how dark the move has made the view.
   */
  private stepConvoy(delta: number): number {
    const move = this.convoyMove;
    if (seating.mine !== 'driver') seating.convoy = false;
    const wanted = seating.mine === 'driver' && seating.convoy;
    const inVr = this.world.session != null && !seating.away;
    const was = move.shown;
    let dark = 0;
    if (inVr && seating.mine === 'driver') {
      dark = stepConvoyMove(move, wanted, Math.min(delta, 0.1));
    } else {
      move.shown = wanted;
      move.t = -1;
    }
    if (move.shown !== was) {
      if (inVr && seating.mine === 'driver' && !this.needsPlace) {
        // The driver's frame is the hull's: the play space moves with the seat. Its height follows the seat's floor.
        const sign = move.shown ? 1 : -1;
        this.player.position.x += sign * CONVOY_MOVE[0];
        this.player.position.z += sign * CONVOY_MOVE[2];
      }
      console.info(`[Seat] driver's seat ${move.shown ? 'raised to the convoy position' : 'lowered'}`);
    }
    seating.convoyShown = move.shown;
    return dark;
  }

  /** Listen for `space`'s recentre (null: stop listening). */
  private listenForRecentre(space: XRReferenceSpace | null): void {
    if (space === this.space) return;
    this.space?.removeEventListener('reset', this.onRecentre);
    this.space = space;
    space?.addEventListener('reset', this.onRecentre);
  }

  /** Show or hide the sign over the black while the head is out of the seat, keeping it in front of the player. */
  private showOutSign(show: boolean, delta = 0): void {
    if (show !== this.outSign.visible) this.outSign.setVisible(show);
    if (show) this.outSign.follow(this.player.head, delta);
  }

  private drawOutSign(): void {
    const { ctx, width, height } = this.outSign;
    drawSignBackground(ctx, width, height);
    ctx.fillStyle = '#f4ead8';
    ctx.textAlign = 'center';
    ctx.font = 'bold 40px sans-serif';
    ctx.fillText(OUT_SIGN_LINES[0], width / 2, 72);
    ctx.font = '30px sans-serif';
    ctx.fillText(OUT_SIGN_LINES[1], width / 2, 124);
    ctx.fillText(OUT_SIGN_LINES[2], width / 2, 166);
    this.outSign.refresh();
  }

  /** Darken the view to `fade` (0 clear, 1 black). */
  private setFade(fade: number): void {
    if (fade === this.fade) return;
    this.fade = fade;
    this.blind.material.opacity = fade;
    this.blind.visible = fade > 0;
  }

  /**
   * Ask for `seat`. Alone (or before the crewmate is aboard), take it. In a
   * crew, the player's own seat just puts them back in it; the crewmate's
   * asks to swap: a host notes it and tells the guest, a guest asks the
   * host. Either way the choice is kept for the next visit.
   */
  private ask(seat: SeatId): void {
    seating.away = false;
    this.needsPlace = true;
    if (!settings.bot && seat !== settings.seat) {
      settings.seat = seat;
      saveSettings({ seat: seat === 'driver' ? null : seat });
    }
    if (!netLink.connected) {
      this.sit(seat, otherSeat(seat));
      return;
    }
    if (seat === seating.mine) {
      return;
    }
    if (netLink.isHost) {
      this.asks.host = now();
      if (!this.trySwap()) {
        netLink.sendEvent({ t: 'seat-offer' });
        this.asked();
      }
    } else {
      const event = { t: 'seat-ask', seat };
      netLink.sendEvent(event);
      if (seating.swap !== 'offered') this.asked();
    }
  }

  /** Host: swap both players if both have asked lately. */
  private trySwap(): boolean {
    if (!swapAgreed(this.asks, now())) {
      return false;
    }
    this.asks.host = -Infinity;
    this.asks.guest = -Infinity;
    this.setSwap('none');
    const wanted = seatingWith('host', seating.crew);
    this.sit(wanted.host, wanted.guest);
    this.sendSeats();
    console.info('[Seat] swapped seats with the crewmate');
    return true;
  }

  /** This player asked to swap: wait for the crewmate's word. */
  private asked(): void {
    this.setSwap('asked');
    this.say(['Asked your crewmate to swap seats', 'You swap when they agree from their game menu']);
  }

  /** The crewmate asked to swap: tell this player how to agree. */
  private offered(): void {
    this.setSwap('offered');
    this.say(['Your crewmate asks to swap seats', 'To agree: game menu (Y), Swap seats']);
  }

  private setSwap(swap: typeof seating.swap): void {
    seating.swap = swap;
    this.swapSince = now();
    if (swap === 'none' && this.sign.visible) {
      this.sign.setVisible(false);
    }
  }

  /** Forget an ask nobody answered, and keep the sign in front of the player while it shows. */
  private updateSwap(delta: number): void {
    if (seating.swap !== 'none' && (!netLink.connected || now() - this.swapSince > SWAP_WAIT_SECONDS)) {
      this.setSwap('none');
    }
    if (this.sign.visible) {
      if (now() > this.signUntil) this.sign.setVisible(false);
      else this.sign.follow(this.player.head, delta);
    }
  }

  private say(lines: [string, string]): void {
    const { ctx, width, height } = this.sign;
    drawSignBackground(ctx, width, height);
    ctx.fillStyle = '#f4ead8';
    ctx.textAlign = 'center';
    ctx.font = 'bold 38px sans-serif';
    ctx.fillText(lines[0], width / 2, 66);
    ctx.font = '28px sans-serif';
    ctx.fillText(lines[1], width / 2, 116);
    this.sign.refresh();
    this.sign.setVisible(true);
    this.signText = lines.join(' / ');
    this.signUntil = now() + SWAP_SIGN_SECONDS;
  }

  /** Sit this player in `mine` and the crewmate in `crew`. */
  private sit(mine: SeatId, crew: SeatId): void {
    seating.crew = crew;
    if (mine !== seating.mine) {
      seating.mine = mine;
      this.needsPlace = true;
    }
  }

  /** Host: tell the guest who sits where. */
  private sendSeats(): void {
    const event = { t: 'seats', host: seating.mine, guest: seating.crew };
    netLink.sendEvent(event);
  }

  /**
   * A host tells a guest who has just joined where to sit: the host keeps their seat and the guest takes the other.
   * The guest asks as well, since the host's `seats` can arrive before the guest's page has seen its own connection,
   * while it still counts itself a host and drops it.
   */
  private shareSeats(): void {
    if (netLink.connected === this.wasConnected) {
      return;
    }
    this.wasConnected = netLink.connected;
    this.asks.host = -Infinity;
    this.asks.guest = -Infinity;
    if (netLink.connected && netLink.isHost) {
      const wanted = seatingWith('host', seating.mine);
      this.sit(wanted.host, wanted.guest);
      this.sendSeats();
    } else if (netLink.connected) {
      netLink.sendEvent({ t: 'seats-please' });
    }
  }
}

/** What the sign over the black says while the head is out of the seat. */
const OUT_SIGN_LINES = ['You have left your seat', 'Lean back to your seat, or open the game', 'menu (Y): You, Back in my seat'] as const;

/** Seconds on the page's clock. */
function now(): number {
  return performance.now() / 1000;
}
