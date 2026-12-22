import {
  CanvasTexture,
  createSystem,
  Mesh,
  type Object3D,
  PerspectiveCamera,
  Quaternion,
  type ShaderMaterial,
  SRGBColorSpace,
  Vector3,
  type WebGLRenderTarget,
} from '@iwsdk/core';
import { GpuTimer } from '../perf/gpu-timer.js';
import { createSightEyepiece, createSightHead, createSightLensGeometry } from '../scene-assets/sight.scene-asset.js';
import { AMMO } from '../sim/ammo.js';
import { turnAboutHead } from '../sim/cabin.js';
import { CrankDrill, DRILL_STARTS, type DrillResult, drillSummary } from '../sim/crank-drill.js';
import {
  type AimPoint,
  createLay,
  createSightError,
  EYEPIECE,
  layOn,
  onRangeAhead,
  OBJECTIVE,
  type SightError,
  sightError,
} from '../sim/gunsight.js';
import { RANGE_TARGETS, targetFace } from '../sim/range.js';
import {
  DRAW_MODES,
  type DrawMode,
  eyeMask,
  MAGNIFICATION,
  rangeMarks,
  SIGHT_EYES,
  SIGHT_SIZE,
  SIGHT_SIZES,
  type SightEye,
  type SightSize,
  superelevation,
  TRUE_HALF_FIELD,
} from '../sim/sight.js';
import { groundHeight, wrapTile } from '../sim/terrain.js';
import { MIL } from '../sim/turret.js';
import { markPlace } from '../sim/hull-direction.js';
import { tankState } from './drive-system.js';
import { buzz } from './haptics.js';
import { acquireMarkTexture, hullToHour, markLens, releaseMarkTexture } from './hull-direction-system.js';
import { netLink } from './net-system.js';
import { groundGeneration } from './map-system.js';
import {
  createLensMaterial,
  createScopeTarget,
  drawWithFrame,
  LensPlacer,
  renderScope,
  drawOutsideOnly,
  lensCull,
  showLensCull,
  warmLensShaders,
  watchLensView,
} from './scope-lens.js';
import { seating } from './seating.js';
import { lidsOpen } from './hatch-system.js';
import { bakedMeshIn } from '../scene-assets/baked-mesh.js';
import { insideHull, insideTurret } from '../sim/lens-cull.js';
import { aimTurret, gunEntity, ownsTurret, sayAboutTheGun, turretForward, turretState } from './turret-system.js';
import { frameDelta } from '../sim/frame-clock.js';

/** The reticle's texture, texels square: as fine as the view at its default 1024². */
const RETICLE_SIZE = 1024;
/** The sight camera's near and far planes, m: past the muzzle brake's reach beside it, and beyond the fog. */
const NEAR = 0.5;
const FAR = 1500;
/** How far behind the lens "Go to it" puts the head, m: lean in 6 cm and it opens. */
const APPROACH = 0.15;
/** Log the sight's cost this often while it renders, ms. */
const LOG_EVERY = 10000;

/** What the sight is doing, for the perf HUD and the tests. */
export const sightStats = {
  size: SIGHT_SIZE,
  mode: 'auto' as DrawMode,
  eye: 'both' as SightEye,
  /** An eye is at the eyepiece (or the mode is "always"). */
  open: false,
  /** How far the nearer eye is from the gunner's periscope window over the sight, m, while the periscope would open for them, else Infinity (PeriscopeSystem sets it each frame): the sight stays shut while the eyes are nearer that window than its own (F1.19). */
  periscopeEye: Infinity,
  /** Frames rendered since load. */
  renders: 0,
  /** When the last one was, performance.now() ms. */
  lastRender: 0,
  /** Main-thread time of the sight's render call, ms (smoothed). */
  cpuMs: 0,
  /** GPU time of the sight's render, ms (smoothed), or NaN where the browser has no timer queries. */
  gpuMs: Number.NaN,
  /** Draw calls and triangles in the sight's last render. */
  calls: 0,
  triangles: 0,
};

/** One line for the perf HUD: the sight's texture and its own cost while it renders. */
export function sightSummary(now: number): string {
  const s = sightStats;
  if (now - s.lastRender > 1000) {
    return `sight ${s.size}² ${s.mode === 'off' ? 'off' : 'closed'}`;
  }
  const gpu = Number.isNaN(s.gpuMs) ? '-' : `${s.gpuMs.toFixed(2)}`;
  return `sight ${s.size}² ${s.eye} cpu ${s.cpuMs.toFixed(2)} gpu ${gpu} ms ${s.calls} calls ${(s.triangles / 1000).toFixed(0)}k`;
}

/** What Practice can lay the gun on: straight ahead, or one of the range's targets (by its index in RANGE_TARGETS). */
export type SightAim = 'ahead' | number;

/** A Practice button in the game menu (public/ui/menu.uikitml): its id, its label now, what pressing it does, and whether it closes the menu. */
export interface PracticeButton {
  id: string;
  label: () => string;
  press: () => void;
  closes?: boolean;
}

let active: SightSystem | null = null;

const next = <T>(list: readonly T[], value: T): T => list[(list.indexOf(value) + 1) % list.length];

/** One line for the menu: what the gun was last laid on from here, and which mark to read. */
export function sightStatus(): string {
  return active?.status ?? '';
}

/** The range's boards' aim points, made once a map (RANGE_TARGETS is replaced on a map switch). */
const boardAims: AimPoint[] = [];
let boardAimsFor: readonly unknown[] | null = null;

/**
 * Where range board `i` sits from the mark for its range, by the sums, as
 * this page draws the tank and the turret: mils right and up, and its
 * range, into `out` (false: no such board on this map). The training
 * path's gunner lessons tick laying off by it (F4.5b). Allocates nothing
 * once the map's boards are known.
 */
export function boardError(i: number, out: SightError): boolean {
  if (boardAimsFor !== RANGE_TARGETS) {
    boardAimsFor = RANGE_TARGETS;
    boardAims.length = 0;
    for (let k = 0; k < RANGE_TARGETS.length; k++) boardAims.push(aimPoint(k));
  }
  const aim = boardAims[i];
  if (aim == null) return false;
  const t = turretState();
  sightError(tankState(), t.yaw, t.elevation, aim, out);
  return true;
}

/** The game menu's Practice buttons for the gunsight. */
export const SIGHT_BUTTONS: readonly PracticeButton[] = [
  { id: 'menu-sight-go', label: () => 'Go to it', press: () => active?.goTo(), closes: true },
  { id: 'menu-sight-lay-ahead', label: () => 'Ahead', press: () => active?.lay('ahead'), closes: true },
  ...RANGE_TARGETS.map((t, i): PracticeButton => ({
    id: `menu-sight-lay-${i}`,
    label: () => `${t.range} m`,
    press: () => active?.lay(i),
    closes: true,
  })),
  // The crank drill (docs/turret.md "Laying blind"): the gun off a board, the eye at the sight, timed back on by the cranks.
  {
    id: 'menu-sight-drill',
    label: () => (active?.drill.running ? 'Stop drill' : 'Crank drill'),
    press: () => active?.toggleDrill(),
    closes: true,
  },
  {
    id: 'menu-sight-draw',
    label: () => ({ auto: 'Draw: near', always: 'Draw: always', off: 'Draw: off' })[sightStats.mode],
    press: () => active?.setMode(next(DRAW_MODES, sightStats.mode)),
  },
  // The hull direction mark (F2.4): to the gunsight, and the turret turns itself so the hull's nose swings round the mark.
  { id: 'menu-hull-3', label: () => 'Turret to 3', press: () => hullToHour(3), closes: true },
  { id: 'menu-hull-7', label: () => 'Turret to 7', press: () => hullToHour(7), closes: true },
  { id: 'menu-hull-forward', label: () => 'Forward', press: () => turretForward() },
  { id: 'menu-sight-size', label: () => `${sightStats.size} px`, press: () => active?.setSize(next(SIGHT_SIZES, sightStats.size)) },
  {
    id: 'menu-sight-eye',
    label: () => ({ both: 'Both eyes', left: 'Left eye', right: 'Right eye' })[sightStats.eye],
    press: () => active?.setEye(next(SIGHT_EYES, sightStats.eye)),
  },
];

/** The hatches' lids shut: the cabin's insides are out of every lens's sight (`drawOutsideOnly`). */
const driverLidShut = (): boolean => lidsOpen.driver === 0;
const gunnerLidShut = (): boolean => lidsOpen.gunner === 0;

interface SightDebug {
  state(): typeof sightStats & { aim: SightAim; status: string };
  goTo(): void;
  setMode(mode: DrawMode): void;
  setSize(size: SightSize): void;
  setEye(eye: SightEye): void;
  /** Lay the gun ahead, or on target `i` (its index in RANGE_TARGETS) from wherever the tank stands. */
  lay(aim: SightAim): void;
  /** Where target `i` sits from the mark for its range by the sums (the tank and turret as drawn), mils right and up, and its range. */
  error(i: number): SightError;
  /** The same, measured from the sight camera as it is drawn and the target as the ground draws it. */
  drawnError(i: number): SightError;
  /** Where the lens rests (the eyepiece) and the way it faces (towards the eye), world space, and how far it has moved back inside, m. */
  lens(): { at: number[]; facing: number[]; setback: number };
  /** The sight camera's position and the way it looks, world space. */
  view(): { at: number[]; looking: number[] };
  /** Spread of the rendered picture's brightness in a few texels (0 for a blank picture). */
  pictureSpread(): number;
  /** The tank's meshes the lenses draw only the outsides of: their triangles and how many the lenses draw. */
  lensCull(): { name: string; triangles: number; drawn: number }[];
  /** Draw those meshes as the lenses do in every view (true), or as they were (false), to compare pictures. */
  showLensCull(shown: boolean): void;
  /** The crank drill: start it (or stop it if running), and how it stands (the board's error now, mils, and the last result). */
  drill: {
    toggle(): void;
    state(): { running: boolean; time: number; target: number; error: SightError; result: DrillResult | null };
  };
}

/**
 * The gunsight (F1.9, docs/gunsight.md), built on spike S1's renderer
 * (docs/spikes/s1-sight-render.md). An articulated sight: the eyepiece is
 * fixed in the turret where the seated gunner leans in to it, and the
 * objective rides on the gun beside the bore, so the sight looks wherever
 * the gun points while the eye stays put. Put an eye within about 9 cm of
 * the eyepiece (13 cm looking into it) and a camera at the objective
 * renders the scene into a 1024² texture that the lens shows at 3×, with a
 * reticle and range marks; further away the lens is dark glass and nothing
 * extra is drawn.
 *
 * The lens's shader turns each eye's ray into a true angle (src/sim/sight.ts)
 * so the picture sits at infinity for both eyes; it can be shown to one eye
 * only. Practice buttons go to the sight, lay the gun on each of the
 * range's targets from wherever the tank stands (on the page that owns the
 * turret; the other page asks it), and change when the sight draws, its
 * texture size and its eyes; the perf HUD shows its own cost. Nothing about
 * the sight goes over the network: each page draws its own view, and the
 * gun it follows is the turret's.
 */
export class SightSystem extends createSystem({}) {
  aim: SightAim = 'ahead';
  status = '';
  private eyepiece: Mesh | null = null;
  private lens!: Mesh;
  private gun: Object3D | null = null;
  private ground: Object3D | null = null;
  private material!: ShaderMaterial;
  private camera3 = new PerspectiveCamera((2 * TRUE_HALF_FIELD * 180) / Math.PI, 1, NEAR, FAR);
  private target!: WebGLRenderTarget;
  private reticle!: CanvasTexture;
  private gpu: GpuTimer | null = null;
  private lastLog = 0;
  private readonly drawSight = (): void => this.renderSight();
  /** The ground the lenses' shaders were last compiled for (`warmLensShaders`), or -1. */
  private warmedGround = -1;
  private head = new Vector3();
  private headQuat = new Quaternion();
  private lensAt = new Vector3();
  private lensQuat = new Quaternion();
  private placer: LensPlacer | null = null;
  private forward = new Vector3();
  private turned: [number, number] = [0, 0];
  private laid = createLay();
  private pixels = new Uint8Array(4 * 9);
  /** "Go to it" is waiting for the seat system to sit the player in the gunner's seat (the placement count it waits to pass), or -1. */
  private approachAfter = -1;
  /** The crank drill (docs/turret.md "Laying blind"), the board it is laid on (its index in RANGE_TARGETS), and how many have been started. */
  readonly drill = new CrankDrill();
  private drillTarget = 0;
  private drillRuns = 0;
  private drillAim: AimPoint = { x: 0, above: 0, z: 0 };
  private drillError = createSightError();

  init(): void {
    active = this;
    this.cleanupFuncs.push(() => {
      if (active === this) active = null;
    });

    this.target = createScopeTarget(sightStats.size, sightStats.size);
    this.reticle = createReticle();
    const field = { magnification: MAGNIFICATION, halfFieldX: TRUE_HALF_FIELD, halfFieldY: TRUE_HALF_FIELD, stop: 'round' } as const;
    // The hull direction mark (F2.4) in the view's lower left: HullDirectionSystem turns it.
    this.material = createLensMaterial(this.target, {
      ...field,
      reticle: this.reticle,
      mark: { texture: acquireMarkTexture(), place: markPlace(field) },
    });
    this.cleanupFuncs.push(
      markLens('sight', { material: this.material, fromGun: () => 0, open: () => sightStats.open, goTo: () => this.goTo() }),
      releaseMarkTexture,
    );
    this.lens = new Mesh(createSightLensGeometry(), this.material);
    this.lens.name = 'Sight Lens';
    watchLensView(this.lens, this.material);

    // The eyepiece half is fixed in the turret; the objective half and the camera ride on the gun (TurretSystem makes it, before this).
    const turret = this.world.getSceneEntity('turret');
    const gun = gunEntity();
    if (turret == null || gun == null) {
      console.warn('[Sight] no turret or gun in the scene: the gunsight is missing');
    } else {
      this.eyepiece = createSightEyepiece();
      this.eyepiece.position.set(EYEPIECE[0], EYEPIECE[1], EYEPIECE[2]);
      const eyepieceEntity = this.world.createTransformEntity(this.eyepiece, { parent: turret });
      this.world.createTransformEntity(this.lens, { parent: eyepieceEntity });
      this.placer = new LensPlacer(this.lens, this.material);
      this.world.createTransformEntity(createSightHead(), { parent: gun });
      this.gun = gun.object3D ?? null;
      this.camera3.position.set(OBJECTIVE[0], OBJECTIVE[1], OBJECTIVE[2]);
      this.gun?.add(this.camera3);
    }
    this.ground = this.world.getSceneEntity('ground')?.object3D ?? null;

    netLink.events.set('sight-lay', (event) => {
      const aim = (event as { aim?: unknown }).aim;
      if (ownsTurret() && (aim === 'ahead' || (typeof aim === 'number' && RANGE_TARGETS[aim] != null))) this.lay(aim);
    });
    this.cleanupFuncs.push(() => netLink.events.delete('sight-lay'));

    const gl = this.renderer.getContext();
    if (typeof WebGL2RenderingContext !== 'undefined' && gl instanceof WebGL2RenderingContext) {
      this.gpu = new GpuTimer(gl);
    }
    this.cleanupFuncs.push(() => {
      this.target.dispose();
      this.reticle.dispose();
      this.material.dispose();
      this.lens.geometry.dispose();
      this.gpu?.dispose();
    });
    this.setEye(sightStats.eye);

    (window as unknown as { __sight: SightDebug }).__sight = {
      state: () => ({ ...sightStats, aim: this.aim, status: this.status }),
      goTo: () => this.goTo(),
      setMode: (mode) => this.setMode(mode),
      setSize: (size) => this.setSize(size),
      setEye: (eye) => this.setEye(eye),
      lay: (aim) => this.lay(aim),
      error: (i) => {
        const t = turretState();
        return sightError(tankState(), t.yaw, t.elevation, aimPoint(i), createSightError());
      },
      drawnError: (i) => this.drawnError(i),
      lens: () => {
        const at = this.placer?.restAt(new Vector3()) ?? this.lens.getWorldPosition(new Vector3());
        this.lens.getWorldQuaternion(this.lensQuat);
        return {
          at: at.toArray(),
          facing: new Vector3(0, 0, 1).applyQuaternion(this.lensQuat).toArray(),
          setback: this.placer?.setback ?? 0,
        };
      },
      view: () => {
        this.camera3.updateWorldMatrix(true, false);
        return {
          at: new Vector3().setFromMatrixPosition(this.camera3.matrixWorld).toArray(),
          looking: this.camera3.getWorldDirection(new Vector3()).toArray(),
        };
      },
      lensCull: () => lensCull(),
      showLensCull: (shown) => showLensCull(shown),
      pictureSpread: () => this.pictureSpread(),
      drill: {
        toggle: () => this.toggleDrill(),
        state: () => ({
          running: this.drill.running,
          time: this.drill.time,
          target: this.drillTarget,
          error: { ...this.drillError },
          result: this.drill.result,
        }),
      },
    };
  }

  update(iwsdkDelta: number, time: number): void {
    const delta = frameDelta(iwsdkDelta, time);
    this.stepDrill(delta);
    if (this.approachAfter >= 0 && seating.mine === 'gunner' && seating.placements > this.approachAfter) {
      this.approachAfter = -1;
      this.approach();
    }
    this.gpu?.poll();
    if (this.gpu && !Number.isNaN(this.gpu.ms)) {
      sightStats.gpuMs = Number.isNaN(sightStats.gpuMs) ? this.gpu.ms : sightStats.gpuMs * 0.9 + this.gpu.ms * 0.1;
    }
    if (this.eyepiece == null || this.placer == null) return;
    // Every lens's shaders compiled before anyone looks through one: on the first frame and each new ground (the view
    // black while it is swapped in), so the first look doesn't wait. One lens's do for all of them.
    const ground = groundGeneration();
    if (ground !== this.warmedGround) {
      this.warmedGround = ground;
      // The cabin's insides left out of every lens's picture (src/sim/lens-cull.ts).
      const hull = bakedMeshIn(this.world.getSceneEntity('hull')?.object3D, 'hull');
      const turret = bakedMeshIn(this.world.getSceneEntity('turret')?.object3D, 'turret');
      if (hull) drawOutsideOnly(hull, insideHull, driverLidShut);
      if (turret) drawOutsideOnly(turret, insideTurret, gunnerLidShut);
      warmLensShaders(this.renderer, this.world.scene, this.camera3, this.target);
    }

    const eyes = this.material.uniforms.uEyes.value as number;
    this.placer.update(this.player.head, eyes);

    const was = sightStats.open;
    // The eye at the eyepiece, for the gun's cranks, whatever the draw mode.
    seating.atSight = this.placer.eyesAt(eyes, seating.atSight) && this.placer.eyeDistance(eyes) <= sightStats.periscopeEye;
    const open =
      sightStats.mode === 'always' ||
      (sightStats.mode === 'auto' && this.placer.eyesAt(eyes, was) && this.placer.eyeDistance(eyes) <= sightStats.periscopeEye);
    sightStats.open = open;
    this.material.uniforms.uOpen.value = open ? 1 : 0;
    if (open !== was) {
      console.info(`[Sight] ${open ? 'open' : 'closed'}`);
    }
    if (open) {
      // Drawn as the frame's render begins, with every object's place already up to date.
      drawWithFrame(this.world.scene, this.drawSight);
    }
  }

  private renderSight(): void {
    const renderer = this.renderer;
    // The barrel runs alongside the objective: leave the gun out of its own sight's picture.
    const cpu = renderScope(renderer, this.world.scene, this.camera3, this.target, [this.lens, this.gun], this.gpu);

    // The first render compiles the scene's shaders for the texture, so start averaging from the second.
    sightStats.cpuMs = sightStats.renders < 2 ? cpu : sightStats.cpuMs * 0.9 + cpu * 0.1;
    sightStats.calls = renderer.info.render.calls;
    sightStats.triangles = renderer.info.render.triangles;
    sightStats.renders++;
    const now = performance.now();
    sightStats.lastRender = now;
    if (now - this.lastLog > LOG_EVERY) {
      this.lastLog = now;
      console.info(
        `[Sight] ${sightStats.size}² ${MAGNIFICATION}× ${sightStats.eye}: cpu ${sightStats.cpuMs.toFixed(2)} ms, gpu ${Number.isNaN(sightStats.gpuMs) ? '-' : sightStats.gpuMs.toFixed(2) + ' ms'}, ${sightStats.calls} calls, ${sightStats.triangles} tris`,
      );
    }
  }

  /**
   * Practice: sit the player in the gunner's seat with their head just
   * behind the eyepiece, facing along the sight. From the driver's seat it
   * waits for the seat system to move them first (in a crew, the host swaps
   * both players).
   */
  goTo(): void {
    if (seating.mine === 'gunner') {
      this.approach();
      return;
    }
    this.approachAfter = seating.placements;
    seating.ask('gunner');
  }

  private approach(): void {
    const player = this.player;
    player.head.getWorldPosition(this.head);
    player.head.getWorldQuaternion(this.headQuat);
    this.forward.set(0, 0, -1).applyQuaternion(this.headQuat);
    const headYaw = Math.atan2(-this.forward.x, -this.forward.z);
    // The eyepiece faces straight back down the turret.
    const yaw = seating.turretYaw;
    const turn = yaw - headYaw;
    turnAboutHead(player.position.x, player.position.z, this.head.x, this.head.z, turn, this.turned);
    player.rotateY(turn);
    player.position.x = this.turned[0];
    player.position.z = this.turned[1];
    if (this.placer) this.placer.restAt(this.lensAt);
    else this.lens.getWorldPosition(this.lensAt);
    player.position.x += this.lensAt.x + Math.sin(yaw) * APPROACH - this.head.x;
    player.position.z += this.lensAt.z + Math.cos(yaw) * APPROACH - this.head.z;
    console.info('[Sight] player moved to the eyepiece');
  }

  /**
   * Practice: lay the gun straight ahead, or on target `aim` so it sits on
   * the reticle's mark for its range, from wherever the tank stands now.
   * The page that owns the turret lays it; the other asks that one.
   */
  lay(aim: SightAim): void {
    this.aim = aim === 'ahead' || RANGE_TARGETS[aim] == null ? 'ahead' : aim;
    if (!ownsTurret()) {
      netLink.sendEvent({ t: 'sight-lay', aim: this.aim } as { t: string });
      this.status = 'Asked the gunner to lay';
      return;
    }
    if (this.aim === 'ahead') {
      turretForward();
      this.status = 'Laid straight ahead';
    } else {
      const lay = layOn(tankState(), aimPoint(this.aim), this.laid);
      aimTurret(lay.yaw, lay.elevation);
      const range = Math.round(lay.range / 10) * 10;
      this.status = lay.limited
        ? `The ${RANGE_TARGETS[this.aim].range} m target is out of the gun's reach`
        : `Laid on the ${RANGE_TARGETS[this.aim].range} m target, ${range} m off: read the ${range} m mark`;
    }
    console.info(`[Sight] ${this.status}`);
  }

  /**
   * Practice's crank drill (docs/turret.md "Laying blind"): lay the gun on
   * the next of the range's boards, then off it by the next of DRILL_STARTS,
   * put the gunner's eye at the sight and start the clock; the gunner lays
   * it back on with the cranks. Pressed while it runs, it stops. Only the
   * page that lays the gun runs it.
   */
  toggleDrill(): void {
    if (this.drill.running) {
      this.drill.stop();
      this.status = 'Crank drill stopped';
      console.info('[Sight] crank drill stopped');
      return;
    }
    if (!ownsTurret()) {
      this.status = "The gunner's page runs the crank drill";
      return;
    }
    const run = this.drillRuns++;
    this.drillTarget = run % RANGE_TARGETS.length;
    const [across, up] = DRILL_STARTS[run % DRILL_STARTS.length];
    this.drillAim = aimPoint(this.drillTarget);
    const lay = layOn(tankState(), this.drillAim, this.laid);
    // The board right of the mark: the turret turned left (its yaw is positive left). Above it: the gun lowered.
    aimTurret(lay.yaw + across * MIL, lay.elevation - up * MIL);
    const t = turretState();
    sightError(tankState(), t.yaw, t.elevation, this.drillAim, this.drillError);
    this.drill.start(this.drillError.across, this.drillError.up);
    this.goTo();
    this.status = `Crank drill: lay on the ${RANGE_TARGETS[this.drillTarget].range} m board with the cranks`;
    console.info(
      `[Sight] crank drill on the ${RANGE_TARGETS[this.drillTarget].range} m board, ${this.drillError.across.toFixed(1)} mils across, ${this.drillError.up.toFixed(1)} up`,
    );
  }

  /** Step a running crank drill `dt` on: where the board is from its mark, and the result once it is laid. */
  private stepDrill(dt: number): void {
    if (!this.drill.running) return;
    if (!ownsTurret()) {
      this.drill.stop();
      return;
    }
    const t = turretState();
    sightError(tankState(), t.yaw, t.elevation, this.drillAim, this.drillError);
    const result = this.drill.step(dt, this.drillError.across, this.drillError.up);
    if (result === null) return;
    this.status = drillSummary(result);
    console.info(`[Sight] crank drill: ${this.status}`);
    sayAboutTheGun(result.laid ? `Laid in ${result.seconds.toFixed(1)} s` : 'Not laid', [
      `Overshoots: ${result.overshootsUp} up/down, ${result.overshootsAcross} across`,
      'Dev menu, Sights: Crank drill for another',
    ]);
    if (result.laid) {
      // On: a firm pulse in both hands, felt with the eye still at the sight.
      buzz(this.input.xr.gamepads.left?.gamepad, 'left', 0.6, 120);
      buzz(this.input.xr.gamepads.right?.gamepad, 'right', 0.6, 120);
    }
  }

  /** Target `i` as the ground draws it and the sight camera sees it, against the mark for its range. */
  private drawnError(i: number): SightError {
    const out = createSightError();
    const ground = this.ground;
    if (ground == null) return out;
    const s = tankState();
    const p = onRangeAhead(s, aimPoint(i), { x: 0, above: 0, z: 0 });
    // The ground's own space is world space less whole tiles round the tank (DriveSystem).
    const x = wrapTile(s.x) + p.x - s.x;
    const z = wrapTile(s.z) + p.z - s.z;
    ground.updateWorldMatrix(true, false);
    this.camera3.updateWorldMatrix(true, false);
    const at = ground.localToWorld(new Vector3(x, groundHeight(p.x, p.z) + p.above, z));
    const seen = this.camera3.worldToLocal(at);
    out.range = seen.length();
    out.across = Math.atan2(seen.x, -seen.z) * 1000;
    out.up = (Math.atan2(seen.y, Math.hypot(seen.x, seen.z)) + superelevation(out.range)) * 1000;
    return out;
  }

  setMode(mode: DrawMode): void {
    sightStats.mode = DRAW_MODES.includes(mode) ? mode : 'auto';
    console.info(`[Sight] draw ${sightStats.mode}`);
  }

  setSize(size: SightSize): void {
    if (!SIGHT_SIZES.includes(size) || size === sightStats.size) {
      return;
    }
    sightStats.size = size;
    this.target.setSize(size, size);
    console.info(`[Sight] ${size}²`);
  }

  setEye(eye: SightEye): void {
    sightStats.eye = SIGHT_EYES.includes(eye) ? eye : 'both';
    this.material.uniforms.uEyes.value = eyeMask(sightStats.eye);
  }

  /** For the tests: how much the brightness varies over nine texels across the picture's middle (0 for a blank one). */
  private pictureSpread(): number {
    const size = sightStats.size;
    let min = 255;
    let max = 0;
    for (let i = 0; i < 9; i++) {
      const x = Math.round(size * (0.1 + 0.1 * i));
      const y = Math.round(size * (0.3 + 0.05 * i));
      this.renderer.readRenderTargetPixels(this.target, x, y, 1, 1, this.pixels.subarray(i * 4, i * 4 + 4));
      const v = this.pixels[i * 4] + this.pixels[i * 4 + 1] + this.pixels[i * 4 + 2];
      min = Math.min(min, v);
      max = Math.max(max, v);
    }
    return max - min;
  }
}

/** The middle of target `i`'s face, to lay on. */
function aimPoint(i: number): AimPoint {
  const face = targetFace(i);
  return { x: face.x, above: face.y, z: face.z };
}

/** The reticle: an aiming chevron, lead marks either side and the range marks below, black on clear. */
function createReticle(): CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = RETICLE_SIZE;
  canvas.height = RETICLE_SIZE;
  const ctx = canvas.getContext('2d')!;
  const half = RETICLE_SIZE / 2;
  /** Field units (1 = the edge, y up) to canvas pixels. */
  const px = (x: number) => half + x * half;
  const py = (y: number) => half - y * half;
  const mrad = half / (Math.tan(TRUE_HALF_FIELD) * 1000);
  ctx.strokeStyle = '#000';
  ctx.fillStyle = '#000';
  ctx.lineCap = 'round';

  // The aiming chevron, its point on the gun's line, 4 mils across.
  ctx.lineWidth = 4;
  chevron(ctx, px(0), py(0), 2 * mrad);
  // Lead marks every 4 mils either side: smaller chevrons.
  ctx.lineWidth = 3;
  for (const side of [-1, 1]) {
    for (let k = 1; k <= 4; k++) {
      chevron(ctx, px(0) + side * k * 4 * mrad, py(0), mrad);
    }
  }
  // Range marks below the chevron either side of a stem from it: long and
  // labelled in hundreds of metres every 200 m. The AP's on the right; the
  // slower HE's and smoke's on the left (F3.1, src/sim/ammo.ts), headed
  // "AP" and "HE". At 600 m/s the AP's are only about 1.4 mils per 100 m
  // apart, so the labels are only as tall as the gap between two long
  // marks allows.
  const scales = [
    { side: 1, marks: rangeMarks(TRUE_HALF_FIELD, AMMO.ap.speed), name: AMMO.ap.short },
    { side: -1, marks: rangeMarks(TRUE_HALF_FIELD, AMMO.he.speed), name: AMMO.he.short },
  ];
  const deepest = Math.max(...scales.map((sc) => sc.marks[sc.marks.length - 1].drop));
  const apMarks = scales[0].marks;
  const gap = (apMarks[1].drop - apMarks[0].drop) * half;
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.moveTo(px(0), py(0) + 3 * mrad);
  ctx.lineTo(px(0), py(-deepest));
  ctx.stroke();
  ctx.font = `bold ${Math.round(Math.min(7 * mrad, gap * 1.8))}px sans-serif`;
  ctx.textBaseline = 'middle';
  for (const { side, marks, name } of scales) {
    ctx.textAlign = side > 0 ? 'left' : 'right';
    for (const mark of marks) {
      const y = py(-mark.drop);
      const length = (mark.major ? 5 : 2.5) * mrad;
      ctx.lineWidth = mark.major ? 3 : 2.5;
      ctx.beginPath();
      ctx.moveTo(px(0), y);
      ctx.lineTo(px(0) + side * length, y);
      ctx.stroke();
      if (mark.major) {
        ctx.fillText(`${mark.range / 100}`, px(0) + side * (length + mrad), y);
      }
    }
    // The scale's name above its first mark, out beside the stem.
    ctx.fillText(name, px(0) + side * 2 * mrad, py(-marks[0].drop) - 3 * mrad);
  }
  ctx.textAlign = 'left';
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  return texture;
}

/** A chevron (an upturned V) with its point at x, y and arms `size` px out and down. */
function chevron(ctx: CanvasRenderingContext2D, x: number, y: number, size: number): void {
  ctx.beginPath();
  ctx.moveTo(x - size, y + size);
  ctx.lineTo(x, y);
  ctx.lineTo(x + size, y + size);
  ctx.stroke();
}
