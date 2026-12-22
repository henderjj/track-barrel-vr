import {
  CanvasTexture,
  createSystem,
  type Entity,
  type Mesh,
  MeshBasicMaterial,
  type Object3D,
  SRGBColorSpace,
  Vector3,
} from '@iwsdk/core';
import { createCrewBoard } from '../scene-assets/crew-board.scene-asset.js';
import { AMMO_KINDS, type AmmoKind } from '../sim/ammo.js';
import { SEAT_IDS, type SeatId } from '../sim/cabin.js';
import { courseLine } from '../sim/course.js';
import {
  BOARD_CALLS,
  type BoardCall,
  type BoardInput,
  boardKey,
  BOARD_PX,
  BOARDS,
  type BoardText,
  boardText,
  type CallTone,
  CLOCK_PX,
  crewLog,
  type EnemyCount,
  toGo,
} from '../sim/crew-board.js';
import { FIRST_TANK, groupOf } from '../sim/enemy-guns.js';
import { missionBoard, shownAmbush } from './missions-system.js';
import { clockLines } from '../sim/range-run.js';
import { shownScenario } from './combat-system.js';
import { shownEscort } from './escort-system.js';
import { convoyToGo, escortBoard } from '../sim/escort.js';
import { shownHill } from './hill-system.js';
import { hillDebrief, hillTasks } from '../sim/hill.js';
import { shownCourse } from './course-system.js';
import { damageState } from './damage-system.js';
import { tankState } from './drive-system.js';
import { enemyShared } from './enemy-system.js';
import { loadedRound, loadingShown } from './loading-system.js';
import { shownRun } from './range-run-system.js';
import { shownNav } from './nav-course-system.js';
import { navDone, navResult, navTasks } from '../sim/nav-course.js';
import { shownReport } from './report-points-system.js';
import { reportNextLine, reportTasks, ROUTES } from '../sim/report-points.js';
import { frameDelta } from '../sim/frame-clock.js';
import { trainingBar, trainingBoardV, trainingShown } from './training-system.js';
import { drawPad, PAPER_INK } from './training-pictures.js';
import type { TrainingBoard } from '../sim/training.js';
import { ctfBoard, ctfClock } from '../sim/ctf-zone.js';
import { flagHomes } from '../sim/ctf.js';
import { activeMap } from '../sim/maps/active-map.js';
import { ctfShown } from './units-system.js';

interface CrewBoardDebug {
  /** What the boards say now. */
  text(): BoardText;
  /** The digest of what was last drawn. */
  key(): string;
  /** How many times the face has been drawn. */
  readonly draws: number;
  /** Whether the board's fonts have loaded (the face is drawn in fallback fonts until they have). */
  readonly fonts: boolean;
  /** The calls in the log, oldest first. */
  calls(): readonly BoardCall[];
  /** Log a call as a system would (tests). */
  post(text: string, tone?: CallTone): void;
  /** The middle of `seat`'s board's paper in world space, and the way it faces (a unit vector). */
  face(seat: SeatId): { at: number[]; normal: number[] };
}

const PX_W = BOARD_PX.width;
const PX_H = BOARD_PX.height;
const PHASES = ['off', 'on', 'won', 'lost'];
/** How often the board looks for a change, s. */
const LOOK_EVERY = 0.25;

const PAPER = '#efe6cc';
const RULE = '#3c3a30';
const LABEL = '#4a463a';
const INK = '#1a2a55';
/** The tasks' lowest line, canvas px: above ROUND IN GUN's label. */
const TASKS_BOTTOM = 452;
const RED = '#b0261b';
const OLD = '#4f566e';
const DONE = '#6d6a5e';
/** The training layout's (docs/training.md "The training board"): a step done, a hint, and the bar's fill as it goes and once done. */
const GREEN = '#2f7a2a';
const HINT = '#7a4a00';
const BAR_GOING = 0xf0a000;
const BAR_DONE = 0x3f9a38;

const STENCIL = "'Stardos Stencil', 'Arial Black', sans-serif";
const TYPE = "'Special Elite', 'Courier New', monospace";
const HAND = "'Kalam', 'Comic Sans MS', sans-serif";

const FONTS: readonly (readonly [family: string, file: string, weight: string])[] = [
  ['Stardos Stencil', 'fonts/StardosStencil-Bold.woff2', '700'],
  ['Special Elite', 'fonts/SpecialElite-Regular.woff2', '400'],
  ['Kalam', 'fonts/Kalam-Bold.woff2', '700'],
];

/**
 * Clips a crew board up in each seat (F6.5, docs/crew-board.md): the
 * driver's to their front right, the gunner's on the turret wall to their
 * right, turning with it. Both papers show one canvas, drawn for this
 * page's seat (the gunner's calls carry their traverse). Four times a
 * second it checks what the board would show, and redraws only when that
 * has changed: the distance to go, a call, a hit, the round in the gun.
 * The clock in the corner is its own small canvas on a clear sheet over the
 * paper, so its second ticking over doesn't send the whole face to the GPU
 * again (each upload of the face cost a dropped frame on the Quest).
 */
export class CrewBoardSystem extends createSystem({}) {
  private boards: { seat: SeatId; mesh: Mesh }[] = [];
  private canvas!: HTMLCanvasElement;
  private ctx!: CanvasRenderingContext2D;
  private texture!: CanvasTexture;
  private clockCtx!: CanvasRenderingContext2D;
  private clockTexture!: CanvasTexture;
  private clockSheets: Object3D[] = [];
  /** Each board's training progress bar fill (scaled from its left end), its material, and the fill as last set. */
  private barFills: Object3D[] = [];
  private barFrames: Object3D[] = [];
  private barMaterial = new MeshBasicMaterial({ color: BAR_GOING, toneMapped: false });
  private barShown = -2;
  /** The paper's digest without the clock, and the clock, as last drawn. */
  private drawnFace = '';
  private drawnClock: string | null = null;
  private time = 0;
  private lookAt = 0;
  private drawnKey = '';
  private draws = 0;
  private fontsReady = false;
  /** The last numbers looked at: a change in any means the board is built again. */
  private seen = new Float64Array(18).fill(Number.NaN);
  private now = new Float64Array(18);
  private rack: Record<AmmoKind, number> = { ap: 0, he: 0, smoke: 0 };
  private guns: EnemyCount = { out: 0, total: 0, in: false };
  private tanks: EnemyCount = { out: 0, total: 0, in: false };

  init(): void {
    this.canvas = document.createElement('canvas');
    this.canvas.width = PX_W;
    this.canvas.height = PX_H;
    this.ctx = this.canvas.getContext('2d')!;
    this.texture = new CanvasTexture(this.canvas);
    this.texture.colorSpace = SRGBColorSpace;
    this.texture.anisotropy = 4;
    const material = new MeshBasicMaterial({ map: this.texture, toneMapped: false });
    const clockCanvas = document.createElement('canvas');
    clockCanvas.width = CLOCK_PX.width;
    clockCanvas.height = CLOCK_PX.height;
    this.clockCtx = clockCanvas.getContext('2d')!;
    this.clockTexture = new CanvasTexture(clockCanvas);
    this.clockTexture.colorSpace = SRGBColorSpace;
    this.clockTexture.anisotropy = 4;
    const clockMaterial = new MeshBasicMaterial({ map: this.clockTexture, transparent: true, depthWrite: false, toneMapped: false });
    for (const seat of SEAT_IDS) {
      const place = BOARDS[seat];
      const mesh = createCrewBoard(place, material, clockMaterial, this.barMaterial);
      this.clockSheets.push(mesh.getObjectByName('Crew Board Clock')!);
      this.barFills.push(mesh.getObjectByName('Crew Board Bar')!);
      this.barFrames.push(mesh.getObjectByName('Crew Board Bar Frame')!);
      mesh.name = `Crew Board ${seat}`;
      const parent: Entity | undefined = this.world.getSceneEntity(place.frame) ?? undefined;
      if (parent === undefined) console.warn(`[CrewBoard] no ${place.frame} in the scene: the ${seat}'s board hangs in the world`);
      this.world.createTransformEntity(mesh, parent ? { parent } : undefined);
      this.boards.push({ seat, mesh });
    }
    this.cleanupFuncs.push(() => {
      this.texture.dispose();
      material.dispose();
      this.clockTexture.dispose();
      clockMaterial.dispose();
      this.barMaterial.dispose();
      crewLog.now = () => 0;
    });
    crewLog.now = () => this.clock();
    this.loadFonts();

    const at = new Vector3();
    const normal = new Vector3();
    const paper = (seat: SeatId): Object3D => this.boards.find((b) => b.seat === seat)!.mesh.getObjectByName('Crew Board Paper')!;
    const self = this;
    (window as unknown as { __crewBoard: CrewBoardDebug }).__crewBoard = {
      text: () => boardText(this.boardInput()),
      key: () => this.drawnKey,
      get draws() {
        return self.draws;
      },
      get fonts() {
        return self.fontsReady;
      },
      calls: () => crewLog.entries,
      post: (text, tone) => {
        crewLog.post(text, tone);
      },
      face: (seat) => {
        const p = paper(seat);
        p.updateWorldMatrix(true, false);
        p.getWorldPosition(at);
        p.getWorldDirection(normal);
        return { at: at.toArray(), normal: normal.toArray() };
      },
    };
    this.redraw();
  }

  update(iwsdkDelta: number, time: number): void {
    const delta = frameDelta(iwsdkDelta, time);
    this.time += Math.min(delta, 0.25);
    this.updateBar();
    if (this.time < this.lookAt) return;
    this.lookAt = this.time + LOOK_EVERY;
    // A capture the flag match's lines change with the tank's place and the take's countdown: build them and draw only if they differ.
    if (this.changed() || ctfShown().phase !== 'off') this.redraw();
  }

  /** Load the board's three faces from public/fonts, then draw again in them. A page that can't load them keeps the fallbacks. */
  private loadFonts(): void {
    if (typeof FontFace === 'undefined') return;
    const loads = FONTS.map(([family, file, weight]) =>
      new FontFace(family, `url(${import.meta.env.BASE_URL}${file})`, { weight }).load().then((face) => {
        document.fonts.add(face);
      }),
    );
    Promise.all(loads)
      .then(() => {
        this.fontsReady = true;
        this.drawnFace = '';
        this.drawnClock = null;
        this.redraw();
      })
      .catch((error: unknown) => console.warn(`[CrewBoard] fonts didn't load, drawing in the fallbacks: ${String(error)}`));
  }

  /** The board's clock, s: the fight's or the run's time while one is on, else the time since the game started. */
  private clock(): number {
    // Capture the flag (docs/ctf-zone.md): the match's time left.
    const ctf = ctfShown();
    if (ctf.phase !== 'off') return ctfClock(ctf);
    const s = shownScenario();
    if (s.phase !== 'off') return s.time;
    // An approach march (F2.12b): its time since leaving SP.
    const march = shownReport();
    if (march.march) return march.time;
    const escort = shownEscort();
    if (escort.phase !== 'off') return escort.time;
    // The ambush (F5.10), running or just over.
    if (shownAmbush().phase !== 'off') return shownAmbush().time;
    const hill = shownHill();
    if (hill.phase !== 'off') return hill.time;
    const r = shownRun();
    if (r.phase !== 'idle') return Math.max(0, r.clock);
    // The map-reading course (F2.12): its time, held at the last checkpoint's.
    const nav = shownNav();
    if (nav.cps.length > 0) return navDone(nav) ? nav.splits[nav.splits.length - 1] : nav.time;
    return this.time;
  }

  private timed(): boolean {
    return (
      ctfShown().phase !== 'off' ||
      shownScenario().phase !== 'off' ||
      shownEscort().phase !== 'off' ||
      shownHill().phase !== 'off' ||
      shownRun().phase !== 'idle' ||
      shownAmbush().phase !== 'off' ||
      shownNav().cps.length > 0 ||
      shownReport().march
    );
  }

  /** The numbers the board depends on, into `now`; whether any differs from last time. */
  private changed(): boolean {
    const n = this.now;
    const s = shownScenario();
    const run = shownRun();
    const course = shownCourse();
    const e = enemyShared();
    const loaded = loadedRound();
    const shells = loadingShown();
    let rack = 0;
    if (shells)
      for (let i = 0; i < shells.shells.length; i++)
        if (shells.shells[i].place === 'rack') rack += 1 + 8 * AMMO_KINDS.indexOf(shells.kinds[i]);
    n[0] = crewLog.v;
    n[1] = damageState().v;
    n[2] = s.v * 4 + PHASES.indexOf(s.phase);
    n[3] = e.v;
    n[4] = loaded ? AMMO_KINDS.indexOf(loaded) : -1;
    n[5] = rack;
    n[6] = s.phase === 'on' ? toGo(tankState().z) : -1;
    n[7] = this.timed() ? Math.floor(this.clock()) : -1;
    let hits = 0;
    for (const at of run.hitAt) if (at >= 0) hits++;
    n[8] = run.phase === 'idle' ? -1 : run.shots * 16 + hits;
    n[9] = course.started ? course.laps * 1000 + course.passed + course.penalties * 100 : -1;
    n[10] = this.fontsReady ? 1 : 0;
    // The convoy (F5.8): its state, and how far the lead truck has to go.
    const escort = shownEscort();
    n[11] = escort.phase === 'off' ? -1 : escort.v * 4 + PHASES.indexOf(escort.phase);
    n[12] = escort.phase === 'on' ? convoyToGo(escort) : -1;
    // The ambush (F5.10).
    n[13] = shownAmbush().v * 4 + PHASES.indexOf(shownAmbush().phase);
    // Hold the hill (F5.9).
    n[14] = shownHill().v;
    // The map-reading course (F2.12).
    n[15] = shownNav().v;
    // Mission report points (F2.12b).
    n[16] = shownReport().v;
    // A training lesson (F4.5, docs/training.md): its step, hint and why.
    n[17] = trainingBoardV();
    let differs = false;
    for (let i = 0; i < 18; i++) {
      if (n[i] !== this.seen[i]) {
        differs = true;
        this.seen[i] = n[i];
      }
    }
    return differs;
  }

  /** What the board is built from, as this page shows the shared state. */
  private boardInput(): BoardInput {
    const run = shownRun();
    const course = shownCourse();
    const e = enemyShared();
    this.guns.out = 0;
    this.guns.total = 0;
    this.guns.in = false;
    this.tanks.out = 0;
    this.tanks.total = 0;
    this.tanks.in = false;
    e.present.forEach((present, i) => {
      if (!present) return;
      // The ambush's column (F5.10) has its own lines.
      if (groupOf(i) === 'column') return;
      const c = i < FIRST_TANK ? this.guns : this.tanks;
      c.total++;
      c.in = true;
      if (!e.alive[i]) c.out++;
    });
    for (const k of AMMO_KINDS) this.rack[k] = 0;
    const shells = loadingShown();
    if (shells) shells.shells.forEach((shell, i) => shell.place === 'rack' && this.rack[shells.kinds[i]]++);
    let drill = '';
    let drillTasks: string[] = [];
    let drillDone: boolean[] | undefined;
    const escort = shownEscort();
    const training = trainingShown();
    const mission = missionBoard();
    const hill = shownHill();
    const nav = shownNav();
    const report = shownReport();
    const ctf = training ? null : ctfBoard(ctfShown(), flagHomes(activeMap()), tankState());
    if (ctf) {
      // Capture the flag (docs/ctf-zone.md): the score, what the crew's tank is doing at a flag, and each flag.
      drill = ctf.objective;
      drillTasks = ctf.tasks;
    } else if (training) {
      // A training lesson (F4.5): the step just done crossed off, the step on now, then its hint or the last one's why.
      drill = training.objective;
      drillTasks = training.tasks.map((t) => t.text);
      drillDone = training.tasks.map((t) => t.done);
    } else if (report.march && report.mission !== '') {
      // An approach march (F2.12b): what to report next, and the tally.
      drill = `Approach march: ${ROUTES[report.mission].name}`;
      drillTasks = reportTasks(report);
    } else if (escort.phase !== 'off') {
      const board = escortBoard(escort);
      drill = board.objective;
      drillTasks = board.tasks.map((t) => t.text);
      // The convoy's next report point (F2.12b) in place of the hint, while one is left.
      const next = escort.phase === 'on' && report.mission === 'escort' ? reportNextLine(report) : '';
      if (next !== '') drillTasks[drillTasks.length - 1] = next;
    } else if (mission) {
      drill = mission.drill;
      drillTasks = mission.tasks.map((t) => t.text);
    } else if (hill.phase === 'on') {
      // Hold the hill (F5.9): where the tank stands, and the tanks knocked out.
      drill = 'Hold the hill';
      drillTasks = hillTasks(hill);
    } else if (hill.phase !== 'off') {
      drill = hillDebrief(hill)[0];
    } else if (nav.cps.length > 0) {
      // The map-reading course (F2.12): the next checkpoints' references, or the result.
      drill = navDone(nav) ? 'Map reading: done' : 'Map reading';
      drillTasks = navDone(nav) ? [navResult(nav).replace('Map reading: ', '')] : navTasks(nav);
    } else if (run.phase !== 'idle') {
      const [heading, time, count] = clockLines(run);
      drill = heading;
      drillTasks = [count, time].filter((t) => t !== '');
    } else if (course.started) {
      drill = 'Driving course';
      drillTasks = courseLine(course).split('. ').slice(0, 3);
    }
    return {
      clock: this.clock(),
      timed: this.timed(),
      scenario: shownScenario(),
      tankZ: tankState().z,
      guns: this.guns,
      tanks: this.tanks,
      damage: damageState(),
      loaded: loadedRound(),
      rack: this.rack,
      drill,
      drillTasks,
      drillDone,
      calls: crewLog.latest(BOARD_CALLS),
    };
  }

  /**
   * A lesson's progress bar (docs/training.md "The training board"): its
   * fill a sheet in front of the paper, scaled to how far the step is
   * towards done each frame, green once done; hidden with no lesson or no
   * measure. Only a scale and a colour change: the paper isn't drawn again.
   */
  private updateBar(): void {
    const bar = trainingBar();
    const fill = bar.fill < 0 ? -1 : Math.max(0.002, Math.min(1, bar.fill));
    const shown = bar.done ? 2 : fill;
    if (shown === this.barShown) return;
    this.barShown = shown;
    this.barMaterial.color.setHex(bar.done ? BAR_DONE : BAR_GOING);
    for (const sheet of this.barFills) {
      sheet.visible = bar.done || fill >= 0;
      sheet.scale.x = bar.done ? 1 : Math.max(fill, 0.002);
    }
    for (const frame of this.barFrames) frame.visible = bar.done || fill >= 0;
  }

  private redraw(): void {
    const text = boardText(this.boardInput());
    // A lesson on (F4.5, docs/training.md): the board is the lesson's, drawn as its own layout.
    const training = trainingShown();
    const face = training ? `training|${this.fontsReady}|${JSON.stringify(training)}` : boardKey(text, false);
    const faceChanged = face !== this.drawnFace;
    const clockChanged = text.clock !== this.drawnClock;
    if (faceChanged) {
      this.drawnFace = face;
      if (training) this.drawTraining(training);
      else this.draw(text);
      this.texture.needsUpdate = true;
    }
    if (clockChanged) {
      this.drawnClock = text.clock;
      this.drawClock(text.clock);
    }
    if (faceChanged || clockChanged) {
      this.drawnKey = boardKey(text);
      this.draws++;
    }
  }

  /** The clock's corner: the time in type, on a clear canvas; its sheet hidden while nothing is timed. */
  private drawClock(clock: string): void {
    const ctx = this.clockCtx;
    ctx.clearRect(0, 0, CLOCK_PX.width, CLOCK_PX.height);
    for (const sheet of this.clockSheets) sheet.visible = clock !== '';
    if (clock === '') return;
    // Where the face drew it: right-aligned 26 px in from the paper's edge, on the header's baseline.
    ctx.textBaseline = 'alphabetic';
    ctx.textAlign = 'right';
    ctx.fillStyle = '#222';
    ctx.font = `40px ${TYPE}`;
    ctx.fillText(clock, PX_W - 26 - CLOCK_PX.x, 54 - CLOCK_PX.y);
    this.clockTexture.needsUpdate = true;
  }

  /** The paper: the orders on the left, the tank and its damage on the right, the latest calls along the bottom. */
  private draw(t: BoardText): void {
    const ctx = this.ctx;
    ctx.fillStyle = PAPER;
    ctx.fillRect(0, 0, PX_W, PX_H);
    ctx.textBaseline = 'alphabetic';

    // Header.
    ctx.fillStyle = RULE;
    ctx.fillRect(0, 72, PX_W, 3);
    ctx.fillRect(0, 540, PX_W, 3);
    ctx.fillRect(520, 75, 3, 465);
    ctx.textAlign = 'left';
    ctx.fillStyle = '#222';
    ctx.font = `700 46px ${STENCIL}`;
    ctx.fillText('ORDERS', 26, 56);
    // The clock is drawn on its own canvas (drawClock).

    // The orders.
    const label = (text: string, x: number, y: number) => {
      ctx.textAlign = 'left';
      ctx.fillStyle = LABEL;
      ctx.font = `25px ${TYPE}`;
      ctx.fillText(text, x, y);
    };
    const hand = (text: string, x: number, y: number, maxWidth: number, colour: string, size = 38) => {
      ctx.textAlign = 'left';
      ctx.fillStyle = colour;
      ctx.font = `700 ${size}px ${HAND}`;
      ctx.fillText(text, x, y, maxWidth);
    };
    let y = 108;
    label('OBJECTIVE', 26, y);
    const objective = wrap(ctx, t.objective, 470, `700 38px ${HAND}`).slice(0, 2);
    for (const line of objective) {
      y += 44;
      hand(line, 26, y, 470, INK);
    }
    y += 40;
    label('TASKS', 26, y);
    // A task too long for a line wraps onto the next (a training lesson's steps and hints, F4.5), down to the round's label; one done keeps its first line.
    for (const task of t.tasks.slice(0, 3)) {
      const lines = wrap(ctx, task.text, 470, `700 36px ${HAND}`);
      for (let k = 0; k < (task.done ? 1 : lines.length); k++) {
        const step = k === 0 ? 46 : 38;
        if (y + step > TASKS_BOTTOM) break;
        y += step;
        hand(lines[k], 26, y, 470, task.done ? DONE : INK, 36);
        if (task.done) {
          ctx.fillStyle = DONE;
          ctx.fillRect(24, y - 12, Math.min(470, ctx.measureText(lines[k]).width) + 4, 4);
        }
      }
    }
    label('ROUND IN GUN', 26, 470);
    hand(t.round, 26, 514, 120, INK, 40);
    hand(t.rack, 150, 512, 360, INK, 30);

    // The tank from above, hatched where it's damaged.
    label('OUR TANK', 540, 108);
    this.drawTank(t, 560, 124);
    label('DAMAGE', 760, 108);
    y = 108;
    for (const line of t.damage) {
      for (const part of wrap(ctx, line.text, 240, `700 32px ${HAND}`)) {
        y += 38;
        hand(part, 760, y, 240, line.bad ? RED : INK, 32);
      }
    }
    y += 40;
    label('CREW', 760, y);
    for (const line of t.crew) {
      y += 38;
      hand(line.text, 760, y, 240, line.bad ? RED : INK, 32);
    }
    y += 40;
    label('HITS', 760, y);
    y += 38;
    hand(t.hits, 760, y, 240, INK, 32);

    // The latest calls, newest first, the newest dark and with its detail.
    label('LAST CALLS', 26, 576);
    t.calls.forEach((call, i) => {
      const text = `${call.time}  ${call.text}${call.detail ? `  · ${call.detail}` : ''}`;
      const colour = i > 0 ? OLD : call.tone === 'bad' ? RED : INK;
      ctx.textAlign = 'left';
      ctx.fillStyle = colour;
      ctx.font = i === 0 ? `700 36px ${HAND}` : `30px ${HAND}`;
      ctx.fillText(text, 26, 624 + i * 52, PX_W - 52);
    });
    if (t.calls.length === 0) hand('None yet', 26, 624, 400, OLD, 32);
  }

  /**
   * A lesson's layout (docs/training.md "The training board"): the lesson
   * and its step dots; the step in big words; IN THE TANK, the control's
   * name; ON THE CONTROLLER, the controller's words with its picture beside
   * them; in a crew drill what the crewmate does; the progress bar's frame;
   * a note (the last step's why, a hint, what is wrong, done) in its colour;
   * and what comes next. Nothing else on the board shows meanwhile.
   */
  private drawTraining(t: TrainingBoard): void {
    const ctx = this.ctx;
    ctx.fillStyle = PAPER;
    ctx.fillRect(0, 0, PX_W, PX_H);
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = RULE;
    ctx.fillRect(0, 72, PX_W, 3);
    ctx.fillRect(0, 540, PX_W, 3);
    ctx.fillRect(620, 75, 3, 465);
    const label = (text: string, x: number, y: number) => {
      ctx.textAlign = 'left';
      ctx.fillStyle = LABEL;
      ctx.font = `25px ${TYPE}`;
      ctx.fillText(text, x, y);
    };
    const lines = (text: string, x: number, y: number, width: number, size: number, gap: number, most: number, colour: string): number => {
      const parts = wrap(ctx, text, width, `700 ${size}px ${HAND}`).slice(0, most);
      ctx.textAlign = 'left';
      ctx.fillStyle = colour;
      parts.forEach((line, i) => ctx.fillText(line, x, y + i * gap, width));
      return parts.length;
    };

    // Header: TRAINING, the course and the lesson.
    ctx.textAlign = 'left';
    ctx.fillStyle = '#222';
    ctx.font = `700 46px ${STENCIL}`;
    ctx.fillText('TRAINING', 26, 56);
    label(t.course.toUpperCase(), 300, 30);
    lines(t.title, 300, 62, 440, 34, 0, 1, INK);

    // The step and its dots: done green, now amber, to come open.
    label(t.state === 'setup' ? 'GETTING READY' : t.state === 'done' ? 'LESSON' : `STEP ${t.step} OF ${t.steps}`, 26, 108);
    for (let i = 0; i < t.steps; i++) {
      const x = 300 + i * 34;
      ctx.beginPath();
      ctx.arc(x, 99, 11, 0, Math.PI * 2);
      const done = i < t.doneSteps;
      const now = !done && i === t.step - 1 && t.state === 'on';
      ctx.fillStyle = done ? GREEN : now ? '#f0a000' : PAPER;
      ctx.fill();
      ctx.lineWidth = 3;
      ctx.strokeStyle = done ? GREEN : RULE;
      ctx.stroke();
    }

    // The step in big words: green with a tick once done, red if the lesson failed.
    const failed = t.state === 'done' && t.note?.kind === 'wrong';
    const ticked = t.state === 'rest' || (t.state === 'done' && !failed);
    const nowColour = failed ? RED : ticked ? GREEN : INK;
    const nowLines = lines(t.now, 26, 164, 570, 48, 52, 3, nowColour);
    let y = 164 + nowLines * 52 + 18;
    if (t.state === 'on') {
      label('IN THE TANK', 26, y);
      y += 40;
      y += lines(t.tank, 26, y, 570, 34, 38, 2, INK) * 38 + 8;
      if (t.pad && y < 500) {
        label('ON THE CONTROLLER', 26, y);
        y += 38;
        lines(t.pad.words, 26, y, 570, 32, 36, 2, INK);
      }
    }

    // The right: the controller's picture, or a big tick (done) or cross (failed).
    if (t.state === 'on' && t.pad) {
      drawPad(ctx, t.pad, 640, 84, 368, t.crew || t.hits ? 330 : 440, PAPER_INK);
    } else if (t.state === 'rest' || t.state === 'done') {
      ctx.lineWidth = 22;
      ctx.lineCap = 'round';
      ctx.strokeStyle = failed ? RED : GREEN;
      ctx.beginPath();
      if (failed) {
        ctx.moveTo(740, 190);
        ctx.lineTo(900, 350);
        ctx.moveTo(900, 190);
        ctx.lineTo(740, 350);
      } else {
        ctx.moveTo(730, 280);
        ctx.lineTo(790, 345);
        ctx.lineTo(910, 190);
      }
      ctx.stroke();
      ctx.lineCap = 'butt';
    }
    // A crew drill: what the crewmate does, and the hits on the tank.
    let right = 440;
    if (t.crew) {
      label('YOUR CREWMATE', 640, right);
      right += 38;
      right += lines(t.crew.replace('Your crewmate: ', ''), 640, right, 360, 30, 34, 2, INK) * 34;
    }
    if (t.hits) lines(t.hits, 640, Math.max(right + 4, 520), 360, 30, 0, 1, RED);

    // The progress bar (BAR_PX) is sheets in front of the paper, set each frame: nothing drawn here.

    // The note in its colour, then what comes next.
    if (t.note) {
      const colour = { why: INK, hint: HINT, wrong: RED, done: GREEN, intro: INK, next: INK }[t.note.kind];
      const text = t.note.kind === 'hint' ? `Hint: ${t.note.text}` : t.note.text;
      lines(text, 26, 630, 972, 36, 42, 2, colour);
    }
    if (t.next) {
      label(t.state === 'done' ? 'THEN' : 'NEXT', 26, 736);
      lines(t.next, 110, 738, 888, 32, 0, 1, OLD);
    }
  }

  /** The tank seen from above, front up: tracks, hull, turret and gun, the engine bay behind a dashed line; damaged parts hatched red. */
  private drawTank(t: BoardText, x: number, y: number): void {
    const ctx = this.ctx;
    const w = 180;
    const h = 270;
    const track = 30;
    const z = t.zones;
    const hatch = (rx: number, ry: number, rw: number, rh: number) => {
      ctx.save();
      ctx.beginPath();
      ctx.rect(rx, ry, rw, rh);
      ctx.clip();
      ctx.strokeStyle = RED;
      ctx.lineWidth = 5;
      for (let d = -rh; d < rw + rh; d += 11) {
        ctx.beginPath();
        ctx.moveTo(rx + d, ry + rh);
        ctx.lineTo(rx + d + rh, ry);
        ctx.stroke();
      }
      ctx.restore();
    };
    const engineTop = y + h * 0.7;
    if (z.leftTrack) hatch(x, y + 6, track, h - 12);
    if (z.rightTrack) hatch(x + w - track, y + 6, track, h - 12);
    if (z.engine) hatch(x + track + 2, engineTop, w - 2 * track - 4, y + h - 10 - engineTop);
    if (z.transmission) hatch(x + track + 2, y + 18, w - 2 * track - 4, 30);
    ctx.strokeStyle = '#2a2a24';
    ctx.lineWidth = 4;
    ctx.strokeRect(x, y + 6, track, h - 12);
    ctx.strokeRect(x + w - track, y + 6, track, h - 12);
    ctx.strokeRect(x + track, y + 16, w - 2 * track, h - 26);
    ctx.setLineDash([8, 6]);
    ctx.beginPath();
    ctx.moveTo(x + track, engineTop);
    ctx.lineTo(x + w - track, engineTop);
    ctx.stroke();
    ctx.setLineDash([]);
    const cx = x + w / 2;
    const cy = y + h * 0.42;
    if (z.turret) {
      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, cy, 38, 0, Math.PI * 2);
      ctx.clip();
      hatch(cx - 40, cy - 40, 80, 80);
      ctx.restore();
    }
    ctx.strokeStyle = '#2a2a24';
    ctx.beginPath();
    ctx.arc(cx, cy, 38, 0, Math.PI * 2);
    ctx.stroke();
    ctx.lineWidth = 8;
    ctx.beginPath();
    ctx.moveTo(cx, cy - 38);
    ctx.lineTo(cx, y - 8);
    ctx.stroke();
    ctx.font = `18px ${TYPE}`;
    ctx.textAlign = 'center';
    // On a patch of paper, so the hatching doesn't hide it.
    ctx.fillStyle = PAPER;
    ctx.fillRect(cx - 38, engineTop + 24, 76, 22);
    ctx.fillStyle = LABEL;
    ctx.fillText('ENGINE', cx, engineTop + 40);
    // The two seats: the driver front left, the gunner in the turret right of the gun; a red cross on a wounded one.
    const seatMark = (sx: number, sy: number, name: string, hurt: boolean) => {
      ctx.fillStyle = LABEL;
      ctx.fillText(name, sx, sy);
      if (hurt) {
        ctx.strokeStyle = RED;
        ctx.lineWidth = 5;
        ctx.beginPath();
        ctx.moveTo(sx - 14, sy - 26);
        ctx.lineTo(sx + 14, sy + 2);
        ctx.moveTo(sx + 14, sy - 26);
        ctx.lineTo(sx - 14, sy + 2);
        ctx.stroke();
      }
    };
    seatMark(x + track + 26, y + 50, 'DRV', z.driver);
    seatMark(cx + 18, cy + 6, 'GNR', z.gunner);
  }
}

/** `text` split into lines no wider than `maxWidth` in `font`. */
function wrap(ctx: CanvasRenderingContext2D, text: string, maxWidth: number, font: string): string[] {
  ctx.font = font;
  const words = text.split(' ');
  const lines: string[] = [];
  let line = '';
  for (const word of words) {
    const next = line ? `${line} ${word}` : word;
    if (line && ctx.measureText(next).width > maxWidth) {
      lines.push(line);
      line = word;
    } else {
      line = next;
    }
  }
  if (line) lines.push(line);
  return lines;
}
