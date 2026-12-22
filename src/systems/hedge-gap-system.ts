import { type BufferAttribute, createSystem, type Mesh } from '@iwsdk/core';
import { frameDelta } from '../sim/frame-clock.js';
import {
  fallAway,
  gapsAt,
  gapsEvent,
  hedgeGaps,
  mendGaps,
  openGaps,
  plainHedges,
  practiceSpot,
  pressedAt,
  pressSpot,
  readGapsEvent,
  softPieces,
  takeGaps,
} from '../sim/hedge-gaps.js';
import { TRAINING } from '../sim/maps/training.js';
import { groundHeight, OBSTACLES } from '../sim/terrain.js';
import { placeTank, startEngine, tankState } from './drive-system.js';
import { groundChunks, groundGeneration } from './map-system.js';
import { needMap } from './map-need.js';
import { netLink } from './net-system.js';
import { seating } from './seating.js';

/** A flattened piece's leaves lie this high over the ground, m, plus this share of how high they stood: a trampled, broken mound. */
const FLAT_LIFT = 0.1;
const FLAT_SHARE = 0.08;
/** A falling piece's leaves land this share of how high they stood further away from the tank: it goes over, not straight down. */
const FALL_LEAN = 0.9;
/** A pressed piece goes down in this long, s; one the tank backs off from stands up again in this long, unless it broke. */
const FALL_S = 0.45;
const RISE_S = 1.2;

/** A piece going over or lying down: how far (0 standing to 1 down), which way it falls ([x, z] across it, away from the tank), and how far it was last drawn. */
interface Fall {
  fall: number;
  ax: number;
  az: number;
  drawn: number;
  /** Broken (a gap) when last looked at: if mended, it stands at once. */
  broken: boolean;
}

/** A piece flattened in one ground chunk: where its vertices start, and their positions and normals as they stood. */
interface Flattened {
  piece: number;
  start: number;
  positions: Float32Array;
  normals: Float32Array;
}

interface HedgesDebug {
  /** The active map's plain hedges: whether it has them, how many pieces, the gaps (as the host has them, or its word on a guest), and how many pieces are drawn flattened. */
  state(): {
    map: string;
    plain: boolean;
    pieces: number;
    gaps: number[];
    flattened: number;
    obstacles: number;
    version: number;
    sent: number;
    received: number;
  };
  /** The Practice shortcut: the tank short of a plain hedge on the training area, engine running. */
  place(): void;
  /** The host breaks piece `piece` (index in the scenery's obstacles), as a tank pushing through does. */
  open(piece: number): boolean;
  /** The host mends every gap. */
  mend(): void;
  /** Where the Practice shortcut would park the tank now. */
  spot(): ReturnType<typeof practiceSpot>;
  /** The pieces going over or down on this page, and how far (0 to 1). */
  falls(): [piece: number, fall: number][];
  /** The host puts the tank square to the Practice spot's piece, its nose just pressing in: the piece goes over but doesn't break. */
  press(): number;
}

/** Practice → Tank → Push a hedge: the tank short of a plain hedge on the training area, square to it, the engine running. */
export function goToHedge(): void {
  needMap(TRAINING.id, () => {
    const spot = practiceSpot(TRAINING.start.x, TRAINING.start.z);
    if (spot == null) return;
    if (!netLink.connected) seating.ask('driver');
    placeTank(spot.x, spot.z, spot.heading);
    startEngine();
  });
}

/**
 * Gaps pushed through plain hedges (docs/hedge-gaps.md, src/sim/hedge-gaps.ts).
 * The host looks each frame for the plain hedge pieces the crew's tank's
 * middle is in, breaks them and sends the whole list as a `hedge-gaps`
 * event (on every change and when a crewmate joins); a guest takes the
 * host's list. On both pages a piece the tank's nose presses into (worked
 * out from the tank each page draws) falls over away from it, and stands
 * up again if the tank backs off before breaking it; a broken piece lies
 * down for good. Drawn in the ground's chunks, its vertices found by the
 * tags the ground model left (terrain.scene-asset.ts), and put back as it
 * stood if mended.
 */
export class HedgeGapSystem extends createSystem({}) {
  private readonly found: number[] = [];
  private wasConnected = false;
  private sendNow = false;
  /** The gaps and the ground the drawing was last brought in line with. */
  private drawnVersion = -1;
  private drawnGround = -1;
  private readonly flattened = new Map<Mesh, Flattened[]>();
  /** The pieces going over or down on this page, by index in the scenery's obstacles; the map they are on. */
  private readonly falls = new Map<number, Fall>();
  private fallsMap = '';
  private readonly pressed: number[] = [];
  private pressedCount = 0;
  private readonly away: [number, number] = [0, 0];
  private sent = 0;
  private received = 0;

  init(): void {
    netLink.events.set('hedge-gaps', (e) => {
      this.received++;
      if (netLink.isHost) return;
      const gaps = readGapsEvent(e as Record<string, unknown>);
      if (gaps) takeGaps(gaps.map, gaps.pieces);
    });
    this.cleanupFuncs.push(() => netLink.events.delete('hedge-gaps'));
    const debug: HedgesDebug = {
      state: () => {
        let flattened = 0;
        for (const list of this.flattened.values()) flattened += list.length;
        return {
          map: hedgeGaps.map,
          plain: plainHedges(),
          pieces: softPieces(),
          gaps: gapsEvent().pieces,
          flattened,
          obstacles: OBSTACLES.length,
          version: hedgeGaps.version,
          sent: this.sent,
          received: this.received,
        };
      },
      place: goToHedge,
      open: (piece) => {
        if (!netLink.isHost) return false;
        const opened = openGaps([piece]);
        if (opened) this.sendNow = true;
        return opened;
      },
      mend: () => {
        if (!netLink.isHost) return;
        mendGaps();
        this.sendNow = true;
      },
      spot: () => practiceSpot(TRAINING.start.x, TRAINING.start.z),
      falls: () => [...this.falls].map(([piece, f]) => [piece, f.fall]),
      press: () => {
        const spot = practiceSpot(TRAINING.start.x, TRAINING.start.z);
        if (!netLink.isHost || spot == null) return -1;
        const at = pressSpot(spot.piece, spot.x, spot.z);
        placeTank(at.x, at.z, at.heading);
        return spot.piece;
      },
    };
    (window as unknown as { __hedges: HedgesDebug }).__hedges = debug;
  }

  update(iwsdkDelta: number, time: number): void {
    const delta = frameDelta(iwsdkDelta, time);
    const plain = plainHedges();
    const tank = tankState();
    if (netLink.isHost && plain) {
      // Where the crew's tank's middle goes through a plain hedge, the piece breaks.
      const n = gapsAt(tank.x, tank.z, this.found);
      if (n > 0 && openGaps(this.found, n)) this.sendNow = true;
    }
    this.share();
    if (hedgeGaps.map !== this.fallsMap) {
      this.falls.clear();
      this.fallsMap = hedgeGaps.map;
    }
    const ground = groundGeneration();
    if (ground !== this.drawnGround) {
      // A ground drawn afresh stands every piece as built: draw the fallen ones down again.
      this.flattened.clear();
      this.drawnGround = ground;
      for (const f of this.falls.values()) f.drawn = -1;
    }
    if (hedgeGaps.version !== this.drawnVersion) {
      this.drawnVersion = hedgeGaps.version;
      // Broken: down (at once if this page didn't see it go over, a crewmate joining or a test). Mended: up at once.
      for (const piece of hedgeGaps.pieces) {
        const f = this.falls.get(piece);
        // oxlint-disable-next-line house/no-update-allocation -- only when the gaps change
        if (!f) this.falls.set(piece, { fall: 1, ax: 0, az: 0, drawn: -1, broken: true });
        else f.broken = true;
      }
      for (const [piece, f] of this.falls) {
        if (!f.broken || hedgeGaps.pieces.has(piece)) continue;
        f.broken = false;
        f.fall = 0;
      }
    }
    this.pressedCount = plain ? pressedAt(tank.x, tank.z, tank.heading, this.pressed) : 0;
    for (let i = 0; i < this.pressedCount; i++) {
      const piece = this.pressed[i];
      const f = this.falls.get(piece);
      fallAway(piece, tank.x, tank.z, this.away);
      // oxlint-disable-next-line house/no-update-allocation -- only as the tank first meets a piece
      if (!f) this.falls.set(piece, { fall: 0, ax: this.away[0], az: this.away[1], drawn: 0, broken: false });
      else if (f.fall === 0) {
        f.ax = this.away[0];
        f.az = this.away[1];
      }
    }
    // Capped as for easing: a long frame doesn't drop a piece in one step.
    this.delta = Math.min(0.1, delta);
    this.moved = false;
    this.falls.forEach(this.step);
    if (this.moved) this.draw();
  }

  private delta = 0;
  private moved = false;
  /** A piece's fall a frame on: down while pressed or broken, else up again. */
  private readonly step = (f: Fall, piece: number): void => {
    const down = hedgeGaps.pieces.has(piece) || this.isPressed(piece);
    f.fall = down ? Math.min(1, f.fall + this.delta / FALL_S) : Math.max(0, f.fall - this.delta / RISE_S);
    if (f.fall !== f.drawn) this.moved = true;
  };

  private isPressed(piece: number): boolean {
    for (let i = 0; i < this.pressedCount; i++) if (this.pressed[i] === piece) return true;
    return false;
  }

  /** The host tells the crewmate every gap on a change and when it joins. */
  private share(): void {
    const connected = netLink.connected;
    if (connected && !this.wasConnected) this.sendNow = true;
    this.wasConnected = connected;
    if (!connected || !netLink.isHost) {
      this.sendNow = false;
      return;
    }
    if (!this.sendNow) return;
    netLink.sendEvent(gapsEvent() as unknown as { t: string });
    this.sent++;
    this.sendNow = false;
  }

  /** Each piece whose fall moved drawn that far over in every chunk that draws it; any back up put as it stood. */
  private draw(): void {
    // None while the ground drawn is another map's (a switch building behind the black): it is brought in line once swapped in.
    for (const mesh of groundChunks()) {
      const ranges = mesh.userData.hedgePieces as number[] | undefined;
      if (ranges == null) continue;
      const position = mesh.geometry.getAttribute('position') as BufferAttribute;
      const normal = mesh.geometry.getAttribute('normal') as BufferAttribute;
      const p = position.array as Float32Array;
      const n = normal.array as Float32Array;
      let list = this.flattened.get(mesh);
      for (let r = 0; r < ranges.length; r += 3) {
        const piece = ranges[r];
        const f = this.falls.get(piece);
        if (!f || f.fall === f.drawn) continue;
        const start = ranges[r + 1];
        const count = ranges[r + 2];
        let saved = list?.find((s) => s.piece === piece && s.start === start);
        if (f.fall === 0) {
          // Standing: back as it was.
          if (saved && list) {
            p.set(saved.positions, start * 3);
            n.set(saved.normals, start * 3);
            this.changed(position, normal, start, count);
            list.splice(list.indexOf(saved), 1);
          }
          continue;
        }
        if (!saved) {
          saved = { piece, start, positions: p.slice(start * 3, (start + count) * 3), normals: n.slice(start * 3, (start + count) * 3) };
          list ??= [];
          this.flattened.set(mesh, list);
          list.push(saved);
        }
        // Over and down, faster as it goes: each leaf from where it stood to where it lands, away from the tank.
        const e = f.fall * f.fall;
        for (let i = 0; i < count; i++) {
          const x = saved.positions[i * 3];
          const y = saved.positions[i * 3 + 1];
          const z = saved.positions[i * 3 + 2];
          const h = Math.max(0, y - groundHeight(x, z));
          const fx = x + f.ax * h * FALL_LEAN;
          const fz = z + f.az * h * FALL_LEAN;
          const fy = groundHeight(fx, fz) + FLAT_LIFT + h * FLAT_SHARE;
          const v = (start + i) * 3;
          p[v] = x + (fx - x) * e;
          p[v + 1] = y + (fy - y) * e;
          p[v + 2] = z + (fz - z) * e;
          const nx = saved.normals[i * 3] * (1 - e);
          const ny = saved.normals[i * 3 + 1] * (1 - e) + e;
          const nz = saved.normals[i * 3 + 2] * (1 - e);
          const l = Math.hypot(nx, ny, nz) || 1;
          n[v] = nx / l;
          n[v + 1] = ny / l;
          n[v + 2] = nz / l;
        }
        this.changed(position, normal, start, count);
      }
    }
    for (const [piece, f] of this.falls) {
      f.drawn = f.fall;
      if (f.fall === 0 && !hedgeGaps.pieces.has(piece)) this.falls.delete(piece);
    }
  }

  private changed(position: BufferAttribute, normal: BufferAttribute, start: number, count: number): void {
    position.addUpdateRange(start * 3, count * 3);
    normal.addUpdateRange(start * 3, count * 3);
    position.needsUpdate = true;
    normal.needsUpdate = true;
  }
}
