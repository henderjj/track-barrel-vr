import {
  BufferAttribute,
  BufferGeometry,
  createSystem,
  type Entity,
  type InstancedMesh,
  Line,
  LineBasicMaterial,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  type Object3D,
  PerspectiveCamera,
  PlaneGeometry,
  Quaternion,
  type UIKitMLAsset,
  Vector3,
  VisibilityState,
  type WebGLRenderTarget,
} from '@iwsdk/core';
import { ALLY_TURRET_RING, createAllyTankMeshes } from '../scene-assets/ally-tank.scene-asset.js';
import { boardsDown } from '../sim/biathlon.js';
import { frameDelta } from '../sim/frame-clock.js';
import {
  type Chapter,
  chapterAt,
  chapterLabel,
  CHAPTER_NAMES,
  createReplayPlay,
  createReplayPose,
  createReplayShot,
  createReplayWatchInput,
  eventNear,
  findChapters,
  nextChapter,
  overheadUp,
  playhead,
  previousChapter,
  readReplayEvent,
  REPLAY_AFTER_FINISH,
  REPLAY_SPEEDS,
  REPLAY_VIEWS,
  replayClock,
  replayEvent,
  replayShot,
  type ReplayPlay,
  type ReplayPose,
  type ReplayView,
  ReplayTape,
  ReplayWatch,
  seek,
  sightingAt,
} from '../sim/replay.js';
import { SAMPLE_KEY, SampleRace } from '../sim/replay-sample.js';
import { CLEARANCE } from '../sim/tank-drive.js';
import { wrapTile } from '../sim/terrain.js';
import { RACE } from '../sim/biathlon.js';
import { BIATHLON } from '../sim/maps/biathlon.js';
import { settings } from '../settings.js';
import { shownCourse } from './course-system.js';
import { tankState } from './drive-system.js';
import { lastShotLine } from './firing-system.js';
import { hideInsideHull } from './hull-clip.js';
import { needMap } from './map-need.js';
import { netLink } from './net-system.js';
import { panels, PanelUi, PANEL_RENDER_ORDER } from './panel-ui.js';
import { shownRun } from './range-run-system.js';
import { createScopeTarget } from './scope-lens.js';
import { seating } from './seating.js';
import { turretState } from './turret-system.js';

/**
 * The biathlon replay (docs/biathlon-replay.md). Each page records the race
 * it shows (src/sim/replay.ts: the tank's pose, the turret and the gun ten
 * times a second, and its moments: a post knocked down, a miss, a thrown
 * track) from the tank, the course and the race as they are drawn here, so
 * nothing new goes over the network while racing. After the race a screen
 * in front of each player films it with a replay camera (chase, overhead,
 * trackside or the crew's own eye, each player's own pick) and a panel
 * under it skips to any obstacle on any lap; the host keeps the playhead
 * (a reliable `replay` event; a guest's press is a `replay-ask`), so both
 * watch the same moment and can talk it through.
 *
 * The replay tank is an allied Sherman (the troop's model), drawn in the
 * world only while the replay camera renders, with the line it drove; the
 * crew's own tank, the panels and the players are hidden from that camera.
 */

/** The screen: its size, how far ahead of the eyes, and how high its middle stands over them, m. */
const SCREEN = { width: 1.28, height: 0.72, distance: 1.6, rise: 0.25 } as const;
/** The gunsight's cross on the screen: its arms' length and its lines' width, m (in the screen's own size). */
const SIGHT_CROSS = { length: 0.14, line: 0.003 } as const;
/** The panel: how far ahead and how far below the eyes, m. */
const PANEL = { distance: 1.4, drop: 0.58 } as const;
/** On the flat page the screen stands this far ahead of the camera and this high in its view, m (the panel is pinned below it). */
const FLAT_SCREEN = { distance: 1.25, rise: 0.1, scale: 0.55 } as const;
/** The replay picture's size, texels. */
const PICTURE = { width: 960, height: 540 } as const;
/** Turned further than this from the screen, it is put back in front of the player, rad. */
const REPLACE_ANGLE = 1.2;
/** The chase camera turns after the tank at this rate, 1/s. */
const CHASE_EASE = 1.6;
/** A moment shows on the panel this long after it happened, s. */
const EVENT_SHOWN = 5;
/** The host sends the playhead again this often while the replay is open (a guest who joined, clocks drifting), s. */
const RESEND_S = 2;
/**
 * The sample race is made a second of race time at a go (about 1 ms each),
 * for up to SAMPLE_MS ms a frame, or SAMPLE_SHARE of the last frame's time
 * on a page drawing slowly (the tests' software renderer), so it takes a
 * few seconds anywhere.
 */
const SAMPLE_MS = 5;
const SAMPLE_SHARE = 0.3;
/** Buttons in a lap's row of chapters. */
const LAP_BUTTONS = 12;
/** The trail's points: one each half second of the longest race. */
const TRAIL_POINTS = 40 * 60 * 2;
/** The trail stands this far above the ground (over the track's gravel), m. */
const TRAIL_LIFT = 0.25;

const PICKED = { backgroundColor: '#3f4a26', borderColor: '#3f4a26', color: '#f3ead2' };
const UNPICKED = { backgroundColor: '#f3ead2', borderColor: '#8c7a52', color: '#2b2618' };
const MISTAKE = { backgroundColor: '#f3ead2', borderColor: '#9c2b1f', color: '#9c2b1f' };

/** Which recording: the last race this page saw, or the sample race. */
export type ReplayWhich = 'last' | 'sample';

let active: ReplaySystem | null = null;

/** Open the replay of the last race (from its score board or the Dev menu). For both players: the host decides. */
export function openReplay(which: ReplayWhich = 'last'): void {
  active?.openTape(which);
}

/** Close the replay for both players. */
export function closeReplay(): void {
  active?.closeReplay();
}

/** Whether there is a race recorded to replay. */
export function hasRaceReplay(): boolean {
  return (active?.raceTape.count ?? 0) > 0;
}

/** Whether the replay is showing. */
export function replayOpen(): boolean {
  return active?.playState.open ?? false;
}

/** The replay's state for the menu: what is recorded. */
export function replayStatus(): string {
  return active?.status() ?? 'Replay';
}

interface ReplayHook {
  state(): {
    open: boolean;
    at: number;
    playing: boolean;
    speed: number;
    key: number;
    view: ReplayView;
    recording: boolean;
    raceSamples: number;
    sampleSamples: number;
    making: number;
    chapters: { kind: string; lap: number; from: number; enter: number; leave: number; mistakes: number; label: string }[];
    chapter: number;
    clock: string;
    event: string;
    frames: number;
    panel: boolean;
    screen: boolean;
    sighting: boolean;
  };
  open(which?: ReplayWhich): void;
  close(): void;
  press(id: string): boolean;
  seek(t: number): void;
  chapter(k: number): void;
  view(v: ReplayView): void;
  events(): { t: number; text: string; tone: string }[];
  /** The camera's world position and where it looks, as last rendered. */
  camera(): number[];
  /** What the replay camera hides, by name. */
  hidden(): string[];
}

export class ReplaySystem extends createSystem({}) {
  /** The last race this page saw (or the one it is recording), and the sample race once made. */
  readonly raceTape = new ReplayTape();
  private sampleTape: ReplayTape | null = null;
  readonly playState = createReplayPlay();
  private view: ReplayView = 'chase';
  private chapters: Chapter[] = [];
  /** The tape and version the chapters were cut from. */
  private chaptersOf: ReplayTape | null = null;
  private chaptersV = -1;

  // Recording.
  private readonly watch = new ReplayWatch();
  private readonly watchInput = createReplayWatchInput();
  private readonly pose = createReplayPose();
  private recording = false;
  private recKey = Number.NaN;
  private recClock = 0;
  private recAfter = -1;

  // The sample race, being made, and whether to open it once made.
  private making: SampleRace | null = null;
  private openWhenMade = false;

  // Drawing.
  private ui: PanelUi | null = null;
  private target: WebGLRenderTarget | null = null;
  private replayCamera = new PerspectiveCamera(55, PICTURE.width / PICTURE.height, 0.3, 1500);
  private screen: Mesh | null = null;
  private readonly cross: Mesh[] = [];
  private ground: Object3D | null = null;
  private hullObject: Object3D | null = null;
  private turretObject: Object3D | null = null;
  private tankHull: InstancedMesh | null = null;
  private tankTurret: InstancedMesh | null = null;
  private trail: Line | null = null;
  private trailOf: ReplayTape | null = null;
  private trailV = -1;
  private readonly trailPositions = new Float32Array(TRAIL_POINTS * 3);
  /** What the replay camera mustn't see (the crew's tank, the players, the panels, the signs), found as the replay opens, and whether each was shown. */
  private hidden: Object3D[] = [];
  private wasVisible: boolean[] = [];
  private needsPlace = true;
  private shownPlacements = seating.placements;
  private frames = 0;
  private chaseHeading = 0;
  private lastAt = Number.NaN;
  private resendAt = 0;
  private selected = new Map<string, typeof PICKED>();
  private shownText = '';
  private shownChapter = -2;
  private shownLayout = '';
  private shot = createReplayShot();
  private readonly shown = createReplayPose();
  private readonly scratch = createReplayPose();
  private readonly incoming = createReplayPlay();
  private readonly local = new Matrix4();
  private readonly eye = new Vector3();
  private readonly look = new Vector3();
  private readonly up = new Vector3();
  private readonly position = new Vector3();
  private readonly quaternion = new Quaternion();
  private readonly turn = new Matrix4();
  private readonly ring = new Matrix4();
  private readonly tankMatrix = new Matrix4();
  private readonly turretMatrix = new Matrix4();
  private readonly headPos = new Vector3();
  private readonly headQuat = new Quaternion();
  private readonly forward = new Vector3();
  private readonly scale = new Vector3();
  private readonly yawQuat = new Quaternion();
  private readonly yAxis = new Vector3(0, 1, 0);

  init(): void {
    active = this;
    this.cleanupFuncs.push(() => {
      if (active === this) active = null;
    });
    this.initPanel();
    this.initScreen();
    this.initWorld();
    netLink.events.set('replay', (e) => this.onReplay(e));
    netLink.events.set('replay-ask', (e) => this.onAsk(e));
    this.cleanupFuncs.push(
      () => netLink.events.delete('replay'),
      () => netLink.events.delete('replay-ask'),
    );
    this.hook();
  }

  // ---------------------------------------------------------------- Set up

  private initPanel(): void {
    const asset = this.world.getSceneObject<UIKitMLAsset>('replay-panel');
    const entity = this.world.getSceneEntity('replay-panel');
    if (asset == null || entity == null) {
      console.warn('[Replay] no replay panel in the scene');
      return;
    }
    const ui = new PanelUi(asset, entity, 'replay-root', this.cleanupFuncs);
    this.ui = ui;
    ui.setVisible(false);
    ui.on('replay-close', () => this.closeReplay());
    ui.on('replay-play', () =>
      this.change((p, at, start, end) => {
        if (!p.playing && at >= end - 0.05) seek(p, start, performance.now());
        p.playing = !p.playing;
      }),
    );
    ui.on('replay-back', () => this.seekTo((at) => at - 10));
    ui.on('replay-speed', () =>
      this.change((p) => {
        const i = REPLAY_SPEEDS.indexOf(p.speed);
        p.speed = REPLAY_SPEEDS[(i + 1) % REPLAY_SPEEDS.length];
      }),
    );
    ui.on('replay-prev', () => this.seekTo((at) => this.chapters[previousChapter(this.chapters, at)]?.from ?? at));
    ui.on('replay-next', () => this.seekTo((at) => this.chapters[nextChapter(this.chapters, at)]?.from ?? at));
    ui.on('replay-mistake', () => this.seekTo((at) => this.chapters[nextChapter(this.chapters, at, true)]?.from ?? at));
    for (const view of REPLAY_VIEWS) ui.on(`replay-view-${view}`, () => this.setView(view));
    for (let lap = 0; lap < RACE.laps; lap++) {
      for (let k = 0; k < LAP_BUTTONS; k++) {
        ui.on(`replay-chap-${lap}-${k}`, () => this.pressChapter(lap, k));
      }
    }
  }

  private initScreen(): void {
    this.target = createScopeTarget(PICTURE.width, PICTURE.height);
    const material = new MeshBasicMaterial({ map: this.target.texture, depthTest: false, depthWrite: false, toneMapped: false });
    const screen = new Mesh(new PlaneGeometry(SCREEN.width, SCREEN.height), material);
    screen.name = 'Replay Screen';
    screen.renderOrder = PANEL_RENDER_ORDER;
    screen.frustumCulled = false;
    screen.visible = false;
    this.screen = screen;
    const screenEntity = this.world.createTransformEntity(screen);
    // The gunsight's cross, over the picture's middle while the crew's eye looks through the sight.
    const ink = new MeshBasicMaterial({ color: 0x101010, depthTest: false, depthWrite: false, toneMapped: false });
    for (const [w, h] of [
      [SIGHT_CROSS.length, SIGHT_CROSS.line],
      [SIGHT_CROSS.line, SIGHT_CROSS.length],
    ]) {
      const bar = new Mesh(new PlaneGeometry(w, h), ink);
      bar.name = 'Replay Sight Cross';
      bar.renderOrder = PANEL_RENDER_ORDER + 1;
      bar.position.z = 0.002;
      bar.visible = false;
      this.cross.push(bar);
      this.world.createTransformEntity(bar, { parent: screenEntity });
    }
    this.replayCamera.matrixAutoUpdate = false;
    this.replayCamera.matrixWorldAutoUpdate = false;
  }

  private initWorld(): void {
    const ground: Entity | null = this.world.getSceneEntity('ground') ?? null;
    this.ground = ground?.object3D ?? null;
    this.hullObject = this.world.getSceneEntity('hull')?.object3D ?? null;
    this.turretObject = this.world.getSceneEntity('turret')?.object3D ?? null;
    if (ground == null) return;
    const { hulls, turrets } = createAllyTankMeshes(1);
    for (const mesh of [hulls, turrets]) {
      mesh.count = 1;
      mesh.visible = false;
      mesh.name = `Replay ${mesh.name}`;
      // Like everything on the ground, cut away inside the crew's hull (src/systems/hull-clip.ts).
      hideInsideHull(mesh);
      this.world.createTransformEntity(mesh, { parent: ground });
    }
    this.tankHull = hulls;
    this.tankTurret = turrets;
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(this.trailPositions, 3));
    geometry.setDrawRange(0, 0);
    const trail = new Line(geometry, new LineBasicMaterial({ color: 0xffd23a, depthWrite: false }));
    trail.name = 'Replay Trail';
    trail.frustumCulled = false;
    trail.visible = false;
    this.trail = trail;
    hideInsideHull(trail);
    this.world.createTransformEntity(trail, { parent: ground });
  }

  // ---------------------------------------------------------------- Recording

  /** Record the race this page shows: from its countdown to REPLAY_AFTER_FINISH s after the finish. */
  private record(delta: number): void {
    const run = shownRun();
    const racing = run.mode === 'biathlon' && run.phase === 'running';
    if (racing && run.id !== this.recKey) {
      // A race started (or started again): a fresh tape, and any replay of the old one shuts.
      if (this.playState.open && this.playState.key !== SAMPLE_KEY) this.closeLocal();
      this.raceTape.clear(run.id);
      this.watch.reset();
      this.recKey = run.id;
      this.recording = true;
      this.recAfter = -1;
    }
    if (racing && this.playState.open && this.playState.key === SAMPLE_KEY) this.closeLocal();
    if (!this.recording) return;
    if (racing) {
      if (run.paused) return;
      this.recClock = run.clock;
    } else if (run.phase === 'done' && run.id === this.recKey) {
      this.recAfter = Math.max(0, this.recAfter) + delta;
      this.recClock += delta;
    } else {
      // Stopped part way: what was recorded stays to be watched.
      this.recording = false;
      return;
    }
    const tank = tankState();
    const turret = turretState();
    const p = this.pose;
    p.x = tank.x;
    p.y = tank.y;
    p.z = tank.z;
    p.heading = tank.heading;
    p.pitch = tank.pitch;
    p.roll = tank.roll;
    p.turret = turret.yaw;
    p.elevation = turret.elevation;
    p.speed = tank.speed;
    this.raceTape.record(this.recClock, p);
    const course = shownCourse();
    const w = this.watchInput;
    w.laps = course.laps;
    w.faults = course.faults;
    w.falls = course.falls;
    w.penalties = course.penalties;
    w.courseNote = course.note;
    w.boardsDown = boardsDown(run);
    w.misses = run.misses;
    w.shotLine = lastShotLine();
    w.thrown = tank.thrown;
    w.bogged = tank.sink >= 1;
    w.stalls = tank.stalls;
    this.watch.step(this.recClock, w, this.raceTape);
    if (this.recAfter >= REPLAY_AFTER_FINISH || this.raceTape.full) this.recording = false;
  }

  // ---------------------------------------------------------------- Opening, closing, the playhead

  private tapeOf(key: number): ReplayTape | null {
    if (key === SAMPLE_KEY) return this.sampleTape;
    return this.raceTape.key === key && this.raceTape.count > 0 ? this.raceTape : null;
  }

  private shownTape(): ReplayTape | null {
    return this.tapeOf(this.playState.key);
  }

  /** Open a recording for both players: the host's word, a guest's ask. */
  openTape(which: ReplayWhich): void {
    if (which === 'sample') {
      if (this.sampleTape === null) {
        this.makeSample(true);
        return;
      }
      this.openKey(SAMPLE_KEY);
      return;
    }
    if (this.raceTape.count === 0) {
      console.info('[Replay] no race recorded yet');
      return;
    }
    this.openKey(this.raceTape.key);
  }

  private openKey(key: number): void {
    const tape = this.tapeOf(key);
    if (tape === null) return;
    const p = this.incoming;
    p.open = true;
    p.key = key;
    p.at = tape.start;
    p.stamp = performance.now();
    p.playing = true;
    p.speed = 1;
    this.apply(p, true);
  }

  closeReplay(): void {
    const p = this.incoming;
    Object.assign(p, this.playState);
    p.open = false;
    p.playing = false;
    p.stamp = performance.now();
    this.apply(p, true);
  }

  /** Shut this page's replay only (a race starting shuts it on both pages by itself). */
  private closeLocal(): void {
    this.playState.open = false;
    this.playState.playing = false;
  }

  /** Change the playhead (its playing, speed or place) as `f` does, for both players. */
  private change(f: (p: ReplayPlay, at: number, start: number, end: number) => void): void {
    const tape = this.shownTape();
    if (tape === null || !this.playState.open) return;
    const now = performance.now();
    const p = this.incoming;
    Object.assign(p, this.playState);
    seek(p, playhead(this.playState, now, tape.start, tape.end), now);
    f(p, p.at, tape.start, tape.end);
    p.at = Math.min(tape.end, Math.max(tape.start, p.at));
    this.apply(p, true);
  }

  private seekTo(where: (at: number) => number): void {
    this.change((p, at) => seek(p, where(at), performance.now()));
  }

  private pressChapter(lap: number, k: number): void {
    const index = this.lapButtons[lap]?.[k];
    const c = index === undefined ? undefined : this.chapters[index];
    if (c === undefined) return;
    this.change((p) => {
      seek(p, c.from, performance.now());
      p.playing = true;
    });
  }

  /**
   * Take a new playhead: the host (or a page playing alone) takes it and
   * tells the guest; a guest shows it at once and asks the host, whose word
   * comes back and stands.
   */
  private apply(p: ReplayPlay, own: boolean): void {
    const wasOpen = this.playState.open;
    const jumped = Math.abs(p.at - playhead(this.playState, performance.now(), -1e9, 1e9)) > 1;
    Object.assign(this.playState, p);
    if (this.playState.open && !wasOpen) this.opened();
    if (jumped) this.lastAt = Number.NaN;
    if (!own || !netLink.connected) return;
    const tape = this.shownTape();
    const event = replayEvent(this.playState, performance.now(), tape?.start ?? -1e9, tape?.end ?? 1e9);
    if (netLink.isHost) {
      netLink.sendEvent(event);
      this.resendAt = performance.now() + RESEND_S * 1000;
    } else {
      netLink.sendEvent({ ...event, t: 'replay-ask' });
    }
  }

  private onReplay(e: Record<string, unknown>): void {
    if (netLink.isHost) return;
    if (!readReplayEvent(e, (ms) => netLink.toLocal(ms), this.incoming)) return;
    // The host opened the sample race: this page makes its own (it comes out the same).
    if (this.incoming.open && this.incoming.key === SAMPLE_KEY && this.sampleTape === null && this.making === null) this.makeSample(false);
    this.apply(this.incoming, false);
  }

  private onAsk(e: Record<string, unknown>): void {
    if (!netLink.isHost) return;
    if (!readReplayEvent(e, (ms) => netLink.toLocal(ms), this.incoming)) return;
    if (this.incoming.open && this.incoming.key === SAMPLE_KEY && this.sampleTape === null) {
      // Asked for the sample race: make it here too, then open it for both.
      this.makeSample(true);
      return;
    }
    this.apply(this.incoming, true);
  }

  /** The replay has just opened: in front of the player, and what its camera mustn't see found afresh. */
  private opened(): void {
    this.needsPlace = true;
    this.lastAt = Number.NaN;
    this.findHidden();
    console.info(`[Replay] open: ${this.playState.key === SAMPLE_KEY ? 'the sample race' : `race ${this.playState.key}`}`);
  }

  /** Start making the sample race (on the biathlon ground: going there first if the crew is elsewhere). */
  private makeSample(openWhenMade: boolean): void {
    this.openWhenMade ||= openWhenMade;
    if (this.making !== null) return;
    needMap(BIATHLON.id, () => {
      if (this.making === null && this.sampleTape === null) this.making = new SampleRace();
    });
  }

  private makeStep(delta: number): void {
    const job = this.making;
    if (job === null) return;
    const start = performance.now();
    const budget = Math.max(SAMPLE_MS, delta * 1000 * SAMPLE_SHARE);
    let done = false;
    while (!done && performance.now() - start < budget) done = job.step(1);
    if (!done) return;
    this.making = null;
    this.sampleTape = job.tape;
    console.info(`[Replay] sample race made: ${replayClock(job.tape.end)}, ${job.tape.events.length} moments`);
    if (this.openWhenMade && (netLink.isHost || !netLink.connected)) this.openKey(SAMPLE_KEY);
    else if (this.openWhenMade)
      this.apply(
        { ...this.playState, open: true, key: SAMPLE_KEY, at: job.tape.start, stamp: performance.now(), playing: true, speed: 1 },
        true,
      );
    this.openWhenMade = false;
  }

  status(): string {
    if (this.making !== null) return `Making the sample race: ${Math.round(this.making.progressShare * 100)}%`;
    if (this.recording) return `Recording the race: ${replayClock(this.raceTape.end)}`;
    if (this.raceTape.count > 0) return `Last race recorded: ${replayClock(this.raceTape.end)}`;
    return 'No race recorded yet';
  }

  private readonly stopAtEnd = (p: ReplayPlay): void => {
    p.playing = false;
  };

  /** This player's own camera view. */
  private setView(view: ReplayView): void {
    this.view = view;
    this.lastAt = Number.NaN;
  }

  // ---------------------------------------------------------------- Each frame

  update(iwsdkDelta: number, time: number): void {
    const delta = frameDelta(iwsdkDelta, time);
    this.record(Math.min(delta, 0.25));
    this.makeStep(delta);
    const ui = this.ui;
    const screen = this.screen;
    if (ui === null || screen === null) return;
    const tape = this.shownTape();
    const open = this.playState.open && !settings.bot && (tape !== null || this.making !== null);
    ui.setVisible(open);
    screen.visible = open && tape !== null;
    if (!open) {
      for (const bar of this.cross) bar.visible = false;
      return;
    }
    if (seating.placements !== this.shownPlacements) {
      this.shownPlacements = seating.placements;
      this.needsPlace = true;
    }
    this.place();
    if (tape === null) {
      this.ui?.setText('replay-clock', this.status());
      return;
    }
    const now = performance.now();
    if (netLink.connected && netLink.isHost && now > this.resendAt) {
      this.resendAt = now + RESEND_S * 1000;
      netLink.sendEvent(replayEvent(this.playState, now, tape.start, tape.end));
    }
    const at = playhead(this.playState, now, tape.start, tape.end);
    // Played to the end: it stops there.
    if (this.playState.playing && at >= tape.end && (netLink.isHost || !netLink.connected)) {
      this.change(this.stopAtEnd);
    }
    this.cutChapters(tape);
    this.showPanel(tape, at);
    if (this.world.visibilityState.peek() === VisibilityState.VisibleBlurred) return;
    this.film(tape, at, Math.min(delta, 0.1));
  }

  /** The panel and screen in front of the player as the replay opens, and again if they turn well away. */
  private place(): void {
    const ui = this.ui;
    const screen = this.screen;
    if (ui === null || screen === null) return;
    const flat = this.world.visibilityState.peek() === VisibilityState.NonImmersive;
    const head = flat ? this.world.camera : this.player.head;
    if (!flat && !this.needsPlace && ui.angleFromHead(head) <= REPLACE_ANGLE) return;
    this.needsPlace = false;
    head.updateWorldMatrix(true, false);
    head.matrixWorld.decompose(this.headPos, this.headQuat, this.scale);
    this.forward.set(0, 0, -1).applyQuaternion(this.headQuat);
    this.forward.y = 0;
    if (this.forward.lengthSq() < 1e-6) this.forward.set(0, 0, -1);
    this.forward.normalize();
    if (!flat) ui.place(head, PANEL.distance, PANEL.drop);
    const d = flat ? FLAT_SCREEN.distance : SCREEN.distance;
    screen.position.copy(this.headPos).addScaledVector(this.forward, d);
    screen.position.y += flat ? FLAT_SCREEN.rise : SCREEN.rise;
    this.yawQuat.setFromAxisAngle(this.yAxis, Math.atan2(-this.forward.x, -this.forward.z));
    screen.quaternion.copy(this.yawQuat);
    screen.scale.setScalar(flat ? FLAT_SCREEN.scale : 1);
  }

  /** The tape's chapters, cut again whenever it changed. */
  private cutChapters(tape: ReplayTape): void {
    if (this.chaptersOf === tape && this.chaptersV === tape.v) return;
    this.chaptersOf = tape;
    this.chaptersV = tape.v;
    this.chapters = findChapters(tape);
    this.layoutChapters();
  }

  /** Which chapter each lap's buttons stand for. */
  private lapButtons: number[][] = [];

  private layoutChapters(): void {
    const ui = this.ui;
    if (ui === null) return;
    this.lapButtons = [];
    for (let lap = 0; lap < RACE.laps; lap++) this.lapButtons.push([]);
    this.chapters.forEach((c, i) => {
      const row = this.lapButtons[Math.min(RACE.laps, Math.max(1, c.lap)) - 1];
      if (row.length < LAP_BUTTONS) row.push(i);
    });
    const layout = this.chapters.map((c) => `${c.lap}${c.kind}${c.mistakes}`).join(',');
    if (layout === this.shownLayout) return;
    this.shownLayout = layout;
    this.shownChapter = -2;
    for (let lap = 0; lap < RACE.laps; lap++) {
      const row = this.lapButtons[lap];
      ui.show(`replay-lap-${lap}`, row.length > 0);
      for (let k = 0; k < LAP_BUTTONS; k++) {
        const id = `replay-chap-${lap}-${k}`;
        const c = row[k] === undefined ? undefined : this.chapters[row[k]];
        ui.show(id, c !== undefined);
        if (c !== undefined) ui.setText(id, chapterLabel(c));
      }
    }
  }

  private showPanel(tape: ReplayTape, at: number): void {
    const ui = this.ui;
    if (ui === null) return;
    const k = chapterAt(this.chapters, at);
    const c = this.chapters[k];
    const where = c === undefined ? '' : `Lap ${c.lap} - ${CHAPTER_NAMES[c.kind]} - `;
    const text = `${where}${replayClock(at)} / ${replayClock(tape.end)}`;
    if (text !== this.shownText) {
      this.shownText = text;
      ui.setText('replay-clock', text);
      const e = eventNear(tape, at, EVENT_SHOWN);
      ui.setText('replay-event', e === null ? ' ' : `${replayClock(e.t)}  ${e.text}`);
      ui.asset
        .getElementById('replay-event')
        ?.setProperties({ color: e?.tone === 'bad' ? '#9c2b1f' : e?.tone === 'good' ? '#3f4a26' : '#5b4f36' } as never);
      ui.setText('replay-play', this.playState.playing ? 'Pause' : 'Play');
      ui.setText('replay-speed', `Speed ${this.playState.speed === 0.5 ? '1/2' : this.playState.speed}x`);
    }
    for (const view of REPLAY_VIEWS) this.select(`replay-view-${view}`, view === this.view ? PICKED : UNPICKED);
    if (k !== this.shownChapter) {
      this.shownChapter = k;
      for (let lap = 0; lap < RACE.laps; lap++) {
        const row = this.lapButtons[lap] ?? [];
        for (let b = 0; b < row.length; b++) {
          const chapter = this.chapters[row[b]];
          this.select(`replay-chap-${lap}-${b}`, row[b] === k ? PICKED : chapter.mistakes > 0 ? MISTAKE : UNPICKED);
        }
      }
    }
  }

  private select(id: string, look: typeof PICKED): void {
    if (this.selected.get(id) === look) return;
    this.selected.set(id, look);
    this.ui?.asset.getElementById(id)?.setProperties(look as never);
  }

  // ---------------------------------------------------------------- Filming

  /** Everything the replay camera mustn't see: the crew's tank and the players, the panels, and anything drawn over the world (signs, the pointer). */
  private findHidden(): void {
    const hidden: Object3D[] = [];
    const add = (o: Object3D | null | undefined) => {
      if (o && !hidden.includes(o)) hidden.push(o);
    };
    add(this.hullObject);
    add(this.turretObject);
    add(this.player);
    for (const panel of panels) add(panel.object);
    add(this.screen);
    const ground = this.ground;
    this.world.scene.traverse((o) => {
      // The sky's dome is drawn first, without depth, behind everything: it stays.
      if (o === ground || o.renderOrder < 0) return;
      const material = (o as Mesh).material as { depthTest?: boolean } | undefined;
      if (material && !Array.isArray(material) && material.depthTest === false) add(o);
    });
    this.hidden = hidden;
    this.wasVisible = hidden.map(() => true);
  }

  /** Render the replay camera's picture of the tape at `at` into the screen. */
  private film(tape: ReplayTape, at: number, dt: number): void {
    const ground = this.ground;
    const target = this.target;
    if (ground === null || target === null) return;
    const p = tape.poseAt(at, this.shown);
    const jumped = Number.isNaN(this.lastAt) || Math.abs(at - this.lastAt) > 1;
    this.lastAt = at;
    if (jumped) this.chaseHeading = p.heading;
    else {
      const d = Math.atan2(Math.sin(p.heading - this.chaseHeading), Math.cos(p.heading - this.chaseHeading));
      this.chaseHeading += d * Math.min(1, dt * CHASE_EASE * (1 + Math.abs(this.playState.speed - 1)));
    }
    const sighting = sightingAt(this.chapters, at);
    for (const bar of this.cross) bar.visible = sighting && this.view === 'crew';
    const shot = replayShot(this.view, tape, at, p, this.chaseHeading, sighting, this.shot, this.scratch);
    // The ground is drawn at the crew's tank's position less whole tiles: world points are drawn that much nearer.
    const tank = tankState();
    const offX = tank.x - wrapTile(tank.x);
    const offZ = tank.z - wrapTile(tank.z);
    this.eye.set(shot.x - offX, shot.y, shot.z - offZ);
    this.look.set(shot.lookX - offX, shot.lookY, shot.lookZ - offZ);
    if (this.view === 'overhead') {
      const h = overheadUp(tape, this.chapters, at, this.scratch);
      this.up.set(-Math.sin(h), 0, -Math.cos(h));
    } else this.up.set(0, 1, 0);
    this.local.lookAt(this.eye, this.look, this.up);
    this.local.setPosition(this.eye);
    ground.updateWorldMatrix(true, false);
    this.replayCamera.matrixWorld.multiplyMatrices(ground.matrixWorld, this.local);
    this.replayCamera.matrixWorldInverse.copy(this.replayCamera.matrixWorld).invert();
    if (this.replayCamera.fov !== shot.fov) {
      this.replayCamera.fov = shot.fov;
      this.replayCamera.updateProjectionMatrix();
    }
    this.placeTank(p, offX, offZ);
    this.drawTrail(tape, offX, offZ);
    this.render(target);
  }

  /** The replay tank where the tape has it: an allied Sherman (front along +Z in its own space, so turned half round). */
  private placeTank(p: Readonly<ReplayPose>, offX: number, offZ: number): void {
    const hull = this.tankHull;
    const turret = this.tankTurret;
    if (hull === null || turret === null) return;
    this.quaternion.setFromAxisAngle(this.yAxis, p.heading);
    // Pitch about the hull's own X then roll about its own Z (as the ground's YXZ turn), then turned to the model's +Z front.
    this.turn.makeRotationFromQuaternion(this.quaternion);
    this.tankMatrix.makeRotationX(p.pitch);
    this.turn.multiply(this.tankMatrix);
    this.tankMatrix.makeRotationZ(p.roll);
    this.turn.multiply(this.tankMatrix);
    this.tankMatrix.makeRotationY(Math.PI);
    this.turn.multiply(this.tankMatrix);
    this.position.set(p.x - offX, p.y - CLEARANCE, p.z - offZ);
    this.turn.setPosition(this.position);
    hull.setMatrixAt(0, this.turn);
    hull.instanceMatrix.needsUpdate = true;
    this.ring.makeTranslation(0, ALLY_TURRET_RING[1], ALLY_TURRET_RING[2]);
    this.tankMatrix.makeRotationY(p.turret);
    this.turretMatrix.multiplyMatrices(this.turn, this.ring).multiply(this.tankMatrix);
    turret.setMatrixAt(0, this.turretMatrix);
    turret.instanceMatrix.needsUpdate = true;
  }

  /** The line the tank drove, built once for each tape. */
  private drawTrail(tape: ReplayTape, offX: number, offZ: number): void {
    const trail = this.trail;
    if (trail === null || (this.trailOf === tape && this.trailV === tape.v)) return;
    this.trailOf = tape;
    this.trailV = tape.v;
    const step = 5;
    let n = 0;
    for (let i = 0; i < tape.count && n < TRAIL_POINTS; i += step) {
      this.trailPositions[n * 3] = tape.get(i, 1) - offX;
      this.trailPositions[n * 3 + 1] = tape.get(i, 2) - CLEARANCE + TRAIL_LIFT;
      this.trailPositions[n * 3 + 2] = tape.get(i, 3) - offZ;
      n++;
    }
    const geometry = trail.geometry;
    (geometry.getAttribute('position') as BufferAttribute).needsUpdate = true;
    geometry.setDrawRange(0, n);
  }

  /** Render the replay camera into the screen's picture, with the replay tank and trail shown and everything near the crew hidden. */
  private render(target: WebGLRenderTarget): void {
    const renderer = this.world.renderer;
    const hidden = this.hidden;
    for (let i = 0; i < hidden.length; i++) {
      this.wasVisible[i] = hidden[i].visible;
      hidden[i].visible = false;
    }
    // From the crew's own eye the tank's hull and gun would fill the view.
    const tankShown = this.view !== 'crew';
    if (this.tankHull) this.tankHull.visible = tankShown;
    if (this.tankTurret) this.tankTurret.visible = tankShown;
    if (this.trail) this.trail.visible = this.view !== 'crew';
    const xrEnabled = renderer.xr.enabled;
    const previous = renderer.getRenderTarget();
    // With XR on, render() would swap our camera for the headset's.
    renderer.xr.enabled = false;
    renderer.setRenderTarget(target);
    renderer.render(this.world.scene, this.replayCamera);
    renderer.setRenderTarget(previous);
    renderer.xr.enabled = xrEnabled;
    if (this.tankHull) this.tankHull.visible = false;
    if (this.tankTurret) this.tankTurret.visible = false;
    if (this.trail) this.trail.visible = false;
    for (let i = 0; i < hidden.length; i++) hidden[i].visible = this.wasVisible[i];
    this.frames++;
  }

  // ---------------------------------------------------------------- The test hook

  private hook(): void {
    const hook: ReplayHook = {
      state: () => {
        const tape = this.shownTape();
        const now = performance.now();
        const at = tape ? playhead(this.playState, now, tape.start, tape.end) : this.playState.at;
        return {
          open: this.playState.open,
          at,
          playing: this.playState.playing,
          speed: this.playState.speed,
          key: this.playState.key,
          view: this.view,
          recording: this.recording,
          raceSamples: this.raceTape.count,
          sampleSamples: this.sampleTape?.count ?? 0,
          making: this.making?.progressShare ?? (this.sampleTape ? 1 : 0),
          chapters: this.chapters.map((c) => ({
            kind: c.kind,
            lap: c.lap,
            from: c.from,
            enter: c.enter,
            leave: c.leave,
            mistakes: c.mistakes,
            label: chapterLabel(c),
          })),
          chapter: chapterAt(this.chapters, at),
          clock: this.ui?.text('replay-clock') ?? '',
          event: this.ui?.text('replay-event') ?? '',
          frames: this.frames,
          panel: this.ui?.visible ?? false,
          screen: this.screen?.visible ?? false,
          sighting: sightingAt(this.chapters, at),
        };
      },
      open: (which = 'last') => this.openTape(which),
      close: () => this.closeReplay(),
      press: (id) => this.ui?.click(id) ?? false,
      seek: (t) => this.seekTo(() => t),
      chapter: (k) => {
        const c = this.chapters[k];
        if (c) this.seekTo(() => c.from);
      },
      view: (v) => this.setView(v),
      events: () => (this.shownTape()?.events ?? this.raceTape.events).map((e) => ({ ...e })),
      hidden: () => this.hidden.map((o) => `${o.name || o.type}:${o.renderOrder}`),
      camera: () => {
        const m = this.replayCamera.matrixWorld.elements;
        return [m[12], m[13], m[14], this.shot.x, this.shot.y, this.shot.z, this.shot.lookX, this.shot.lookY, this.shot.lookZ];
      },
    };
    (window as unknown as { __replay: ReplayHook }).__replay = hook;
  }
}
