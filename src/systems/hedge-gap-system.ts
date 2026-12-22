import { type BufferAttribute, createSystem, type Mesh } from '@iwsdk/core';
import {
  gapsAt,
  gapsEvent,
  hedgeGaps,
  mendGaps,
  openGaps,
  plainHedges,
  practiceSpot,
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
 * host's list. On both pages each broken piece is then drawn flattened in
 * the ground's chunks, its vertices found by the tags the ground model left
 * (terrain.scene-asset.ts), and put back as it stood if mended.
 */
export class HedgeGapSystem extends createSystem({}) {
  private readonly found: number[] = [];
  private wasConnected = false;
  private sendNow = false;
  /** The gaps and the ground the drawing was last brought in line with. */
  private drawnVersion = -1;
  private drawnGround = -1;
  private readonly flattened = new Map<Mesh, Flattened[]>();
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
    };
    (window as unknown as { __hedges: HedgesDebug }).__hedges = debug;
  }

  update(): void {
    if (netLink.isHost && plainHedges()) {
      // Where the crew's tank's middle goes through a plain hedge, the piece breaks.
      const tank = tankState();
      const n = gapsAt(tank.x, tank.z, this.found);
      if (n > 0 && openGaps(this.found, n)) this.sendNow = true;
    }
    this.share();
    const ground = groundGeneration();
    if (hedgeGaps.version !== this.drawnVersion || ground !== this.drawnGround) {
      if (ground !== this.drawnGround) this.flattened.clear();
      this.drawnVersion = hedgeGaps.version;
      this.drawnGround = ground;
      this.draw();
    }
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

  /** Each broken piece flattened in every chunk that draws it; any mended stood up again. */
  private draw(): void {
    // None while the ground drawn is another map's (a switch building behind the black): it is brought in line once swapped in.
    for (const mesh of groundChunks()) {
      const ranges = mesh.userData.hedgePieces as number[] | undefined;
      if (ranges == null) continue;
      const position = mesh.geometry.getAttribute('position') as BufferAttribute;
      const normal = mesh.geometry.getAttribute('normal') as BufferAttribute;
      let list = this.flattened.get(mesh);
      // Mended: back as it stood.
      if (list) {
        for (let i = list.length - 1; i >= 0; i--) {
          const f = list[i];
          if (hedgeGaps.pieces.has(f.piece)) continue;
          (position.array as Float32Array).set(f.positions, f.start * 3);
          (normal.array as Float32Array).set(f.normals, f.start * 3);
          this.changed(position, normal, f.start, f.positions.length / 3);
          list.splice(i, 1);
        }
      }
      for (let r = 0; r < ranges.length; r += 3) {
        const piece = ranges[r];
        if (!hedgeGaps.pieces.has(piece)) continue;
        const start = ranges[r + 1];
        const count = ranges[r + 2];
        if (list?.some((f) => f.piece === piece && f.start === start)) continue;
        const p = position.array as Float32Array;
        const n = normal.array as Float32Array;
        list ??= [];
        this.flattened.set(mesh, list);
        list.push({
          piece,
          start,
          positions: p.slice(start * 3, (start + count) * 3),
          normals: n.slice(start * 3, (start + count) * 3),
        });
        for (let v = start; v < start + count; v++) {
          const x = p[v * 3];
          const z = p[v * 3 + 2];
          const g = groundHeight(x, z);
          p[v * 3 + 1] = g + FLAT_LIFT + Math.max(0, p[v * 3 + 1] - g) * FLAT_SHARE;
          n[v * 3] = 0;
          n[v * 3 + 1] = 1;
          n[v * 3 + 2] = 0;
        }
        this.changed(position, normal, start, count);
      }
    }
  }

  private changed(position: BufferAttribute, normal: BufferAttribute, start: number, count: number): void {
    position.addUpdateRange(start * 3, count * 3);
    normal.addUpdateRange(start * 3, count * 3);
    position.needsUpdate = true;
    normal.needsUpdate = true;
  }
}
