import {
  CanvasTexture,
  createSystem,
  InputComponent,
  type Entity,
  Group,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  Quaternion,
  SphereGeometry,
  SRGBColorSpace,
  Vector3,
  VisibilityState,
} from '@iwsdk/core';
import { FIST_AXIS, FIST_CENTRE } from '../scene-assets/hand.scene-asset.js';
import { createMapCase, createMapSheet, createOrderStrip, createStripSheet, STRIP_Y } from '../scene-assets/map-case.scene-asset.js';
import {
  driverTakes,
  ORDER_LABELS,
  ORDER_MARK,
  ORDER_WHATS,
  type OrderTabs,
  type OrderWhat,
  type OrderWho,
  STRIP,
  stripTab,
  tapTab,
  type TroopReport,
  whoChoices,
} from '../sim/troop-orders.js';
import { onMapChange } from '../sim/maps/active-map.js';
import {
  contours,
  FIELD_MAP,
  gridLines,
  gridRef,
  type MapFeature,
  mapFeatures,
  MAP_HEIGHT,
  MAP_WIDTH,
  sampleGround,
} from '../sim/field-map.js';
import {
  canGrab,
  MAP_CASE,
  sheetToWorld,
  MAP_LEFT,
  MAP_PX,
  MAP_SCALE,
  MAP_TOP,
  mapPx,
  mapPy,
  clippedPose,
  createHeldPose,
  gripHold,
  type HeldPose,
  heldPose,
  RELAXED_HOLD,
  relaxedGripOrigin,
  SPRING_BACK,
  TO_HAND,
} from '../sim/map-case.js';
import type { MapMark } from '../sim/map-marks.js';
import { drawSignBackground, FloatingSign } from './floating-sign.js';
import { grip, handUse } from './grip-system.js';
import { netLink } from './net-system.js';
import { seating } from './seating.js';
import { HoldKind } from './hand-lock.js';
import { frameDelta } from '../sim/frame-clock.js';
import { aiFightShown, liveAllies, troopReport, troopReportVersion } from './units-system.js';

/** The map case's `handUse` name; holdKindOf maps it to HoldKind.MapCase. */
export const MAP_USE = 'map-case';
/** On a PC page, G holds the map up this far in front of the eyes, m. */
const FLAT_AWAY = 0.42;
const SIGN_SECONDS = 8;

type Side = 'left' | 'right';
const SIDES: readonly Side[] = ['left', 'right'];

/** Who holds the case this frame: this player's hand, the crewmate's, held up on a PC page, or nobody (on its clips, or springing back to them). */
type Holder = Side | 'crew-left' | 'crew-right' | 'flat' | null;

let active: MapCaseSystem | null = null;

/** The marks the map shows (F2.11, MapMarksSystem), and their version: the sheet is painted again when it changes. */
let shownMarks: readonly MapMark[] = [];
let marksVersion = 0;

/** Show these marks on the map (MapMarksSystem, on every change of the book). */
export function showMapMarks(marks: readonly MapMark[]): void {
  shownMarks = marks.map((m) => ({ ...m }));
  marksVersion++;
}

/** A map-reading checkpoint as the map shows it (F2.12, NavCourseSystem): a red circle, numbered, ticked once reached. */
export interface MapCheckpoint {
  x: number;
  z: number;
  n: number;
  done: boolean;
  /** Its name on the map; CPn if none. */
  label?: string;
}

/** A mission's route (F2.12b, ReportPointsSystem): its start line, crossed or not, and its report points, ticked when passed. */
export interface MapRoute {
  sl: { a: readonly number[]; b: readonly number[]; crossed: boolean };
  points: MapCheckpoint[];
}

let shownRoute: MapRoute | null = null;

/** Show a mission's route on the map, or rub it out (null). */
export function showMapRoute(route: MapRoute | null): void {
  if (route === null && shownRoute === null) return;
  shownRoute = route ? { sl: { ...route.sl }, points: route.points.map((p) => ({ ...p })) } : null;
  marksVersion++;
}

let shownCheckpoints: readonly MapCheckpoint[] = [];

/** The spot the commander sent the driver to (F2.13, NavigatorSystem), pencilled in blue, or none; in Realistic, with the fix it was measured from and the leg's figures. */
export interface MapGoal {
  x: number;
  z: number;
  from: { x: number; z: number } | null;
  /** The leg's bearing and distance, pencilled beside its line ("045° 320 m"); '' with no fix. */
  label: string;
}
let shownGoal: MapGoal | null = null;

/** Show the commander's goal on the map, or rub it out (null). */
export function showMapGoal(goal: MapGoal | null): void {
  if (goal === null && shownGoal === null) return;
  shownGoal = goal ? { x: goal.x, z: goal.z, from: goal.from ? { ...goal.from } : null, label: goal.label } : null;
  marksVersion++;
}

/** Realistic map orders: the fix the commander touched first, waiting for its goal, pencilled in blue, or none. */
let shownFix: { x: number; z: number } | null = null;

/** Show the commander's fix on the map, or rub it out (null). */
export function showMapFix(fix: { x: number; z: number } | null): void {
  if (fix === null && shownFix === null) return;
  shownFix = fix ? { x: fix.x, z: fix.z } : null;
  marksVersion++;
}

/** Who hears a touch on the map (F2.13): NavigatorSystem. */
let touchHandler: ((x: number, z: number) => void) | null = null;

/** Hear the commander touching a spot on the map: world x and z, on the map's copy of the ground. */
export function onMapTouch(handler: ((x: number, z: number) => void) | null): void {
  touchHandler = handler;
}

/** Show these checkpoints on the map (NavCourseSystem, on every change of the run); none clears them. */
export function showMapCheckpoints(cps: readonly MapCheckpoint[]): void {
  shownCheckpoints = cps.map((c) => ({ ...c }));
  marksVersion++;
}

/**
 * The order strip's tabs (F5.23, docs/troop-orders.md): who the next order
 * is for and what it is. The driver and Go there unless the commander picks
 * other tabs; NavigatorSystem puts them back after each order to an ally.
 */
export const orderTabs: OrderTabs = { who: 'driver', what: 'go' };
let tabsVersion = 0;
export function setOrderTabs(who: OrderWho, what: OrderWhat): void {
  if (orderTabs.who === who && orderTabs.what === what) return;
  orderTabs.who = who;
  orderTabs.what = what;
  tabsVersion++;
}

/** NavigatorSystem's handler for a tab that gives its order at once (one with no spot to touch: Follow me, Attack, Defend, As you were). */
let tabHandler: ((what: OrderWhat) => void) | null = null;
export function onOrderTab(handler: ((what: OrderWhat) => void) | null): void {
  tabHandler = handler;
}

/** The map case as this page has it, for the training path (F4.5c): in this player's hand (or held up on a PC page), and the free hand's pencil point on the map, world x and z. */
export const mapCaseNow = { held: false, pencil: false, x: 0, z: 0 };

/** Practice → Commander → Read the map (F2.10): into the gunner's seat, with a sign saying where the map case is. */
export function readTheMap(): void {
  active?.practice();
}

interface MapCaseDebug {
  /** Who holds it, whether it is on its clips, its middle and the way its face looks (turret space), how square its face is to this player's eyes (1 square on), and the sign. */
  state(): {
    holder: Holder;
    clipped: boolean;
    centre: number[];
    facing: number[];
    facesEyes: number;
    sign: string;
    lastSign: string;
    checkpoints: MapCheckpoint[];
    route: MapRoute | null;
  };
  /** The middle of the case on its clips, `out` m in front of its face, scene space (with the turret as drawn): where a hand goes to take it. */
  at(out?: number): number[];
  /** Hold it up in front of the eyes on a PC page (G), or put it back. */
  holdUp(on: boolean): void;
  /** A map reference for a world point, as the map's grid gives it. */
  gridRef(x: number, z: number, figures?: 4 | 6): string;
  /** The painted map, as a PNG data URL. */
  image(): string;
  /** Touch the map at a world point, as a finger or a click on it would (F2.13). */
  touch(x: number, z: number): void;
  /** The world point a ray (scene space) points at on the map, or null (F2.13). */
  rayAt(origin: number[], direction: number[]): number[] | null;
  /** The middle of the map's face, and the way it faces, scene space (F2.13). */
  face(): { centre: number[]; facing: number[] };
  /** Hold the case in this page's hand (`side`) as if squeezed on it, or let go (null): for tests on a page without controllers. */
  holdFor(side: Side | null): void;
  /** Where a right controller (its grip space) goes, and its turn, to hold the map up as a relaxed hand does (RELAXED_HOLD), for eyes at `eye` looking down −Z: scene space. */
  relaxedGrip(eye: number[]): { position: number[]; quaternion: { x: number; y: number; z: number; w: number } };
  /** The held case's turn relative to the holding hand's grip space (a quaternion), or null when this page's hand isn't holding it: fixed while held (John, 2026-12-04). */
  inHand(): number[] | null;
  /** The order strip (F5.23): shown or not, its picked tabs, the who row's labels, and the allies' report as the map paints it. */
  tabs(): {
    shown: boolean;
    who: OrderWho;
    what: OrderWhat;
    choices: string[];
    allies: TroopReport['allies'];
    enemies: number;
  };
  /** Tap the order strip's tab in `row` (0 who, 1 what) and column, as the free hand's trigger on it would. */
  tap(row: 0 | 1, col: number): void;
}

/**
 * The commander's map case (F2.10, docs/map-case.md): the field map
 * (src/sim/field-map.ts), painted once, in a leather case clipped to the
 * turret's right wall beside the gunner, over the ready rack. A hand that squeezes at it takes
 * it, held by its edge with its face to the eyes and turned by the wrist's
 * roll; let go, it springs back to its clips. The crewmate's page draws it
 * in their hand from the hand they hold it in (`HoldKind.MapCase` in the
 * pose packet) and their head, so nothing new is sent. On a PC page G holds
 * it up in front of the eyes. Runs after TurretSystem (the turret's turn
 * this frame) and before OwnHandsSystem.
 */
export class MapCaseSystem extends createSystem({}) {
  private texture!: CanvasTexture;
  /** The map as painted at load, and the sheet shown: the map with the marks over it (F2.11). */
  private base!: HTMLCanvasElement;
  private canvas!: HTMLCanvasElement;
  private paintedMarks = -1;
  private group = new Group();
  private caseMesh!: Mesh;
  private sheet!: Mesh;
  private turret: Entity | null = null;
  private holder: Holder = null;
  private wasPressed: Record<Side, boolean> = { left: false, right: false };
  private flat = false;
  private keyDown = (event: KeyboardEvent) => {
    if (event.key.toLowerCase() === 'g' && !event.repeat && this.world.visibilityState.peek() === VisibilityState.NonImmersive)
      this.flat = !this.flat;
  };
  /** Blending from `from` (turret space) to where it should be, over `blendTime` s; 1 when there. */
  private blend = 1;
  private blendTime = SPRING_BACK;
  private fromPos = new Vector3();
  private fromQuat = new Quaternion();
  private target: HeldPose = createHeldPose();
  private axisU = new Vector3();
  private axisV = new Vector3();
  private axisW = new Vector3();
  private toTurret = new Matrix4();
  private basis = new Matrix4();
  private tmpPos = new Vector3();
  private tmpQuat = new Quaternion();
  private tmpVec = new Vector3();
  private fist: [number, number, number] = [0, 0, 0];
  private axis: [number, number, number] = [0, 0, 0];
  /** The held case's pose in a right hand's grip space (gripHold): fixed, so it turns with the hand (John, 2026-12-04). */
  private hold: HeldPose = gripHold(FIST_CENTRE);
  /** The holding hand's grip space this frame, turret space: its origin and axes. */
  private gripPos: [number, number, number] = [0, 0, 0];
  private gripX: [number, number, number] = [0, 0, 0];
  private gripY: [number, number, number] = [0, 0, 0];
  private gripZ: [number, number, number] = [0, 0, 0];
  private goalPos = new Vector3();
  private goalQuat = new Quaternion();
  private sign!: FloatingSign;
  private signText = '';
  private signUntil = 0;
  private time = 0;
  /** F2.13: the free hand's pencil point on the sheet, the trigger as last seen, a held-for-tests side, and scratch for the ray. */
  private pencil!: Mesh;
  private wasTrigger: Record<Side, boolean> = { left: false, right: false };
  private heldFor: Side | null = null;
  private toSheet = new Matrix4();
  private rayO = new Vector3();
  private rayD = new Vector3();
  private hit: [number, number] = [0, 0];
  private hitLocal = new Vector3();
  private clickAt: [number, number] | null = null;
  /** The order strip (F5.23): its board and painted tabs, shown while held here in an AI fight; the who row's choices and the allies they were made for (a mask of fight ids). */
  private strip!: Mesh;
  private stripSheet!: Mesh;
  private stripCanvas!: HTMLCanvasElement;
  private stripTexture!: CanvasTexture;
  private choices: { who: OrderWho; label: string }[] = whoChoices([]);
  private choicesFor = 0;
  private allies: { id: number; name: string }[] = [];
  private paintedTabs = -1;
  private paintedReport = -1;
  private tabAt: { row: 0 | 1; col: number } | null = null;
  private stripShown = false;
  private pointerDown = (event: PointerEvent) => {
    if (this.holder !== 'flat' || !(event.target instanceof HTMLCanvasElement)) return;
    const r = event.target.getBoundingClientRect();
    this.clickAt = [((event.clientX - r.left) / r.width) * 2 - 1, -(((event.clientY - r.top) / r.height) * 2 - 1)];
  };

  init(): void {
    active = this;
    this.base = paintFieldMap();
    this.canvas = document.createElement('canvas');
    this.canvas.width = MAP_PX;
    this.canvas.height = MAP_PX;
    this.canvas.getContext('2d')!.drawImage(this.base, 0, 0);
    this.texture = new CanvasTexture(this.canvas);
    this.texture.colorSpace = SRGBColorSpace;
    this.texture.anisotropy = 8;
    this.caseMesh = createMapCase();
    this.sheet = createMapSheet();
    const material = this.sheet.material as MeshBasicMaterial;
    material.map = this.texture;
    material.needsUpdate = true;
    this.group.name = 'Map Case Mount';
    this.group.add(this.caseMesh, this.sheet);
    this.turret = this.world.getSceneEntity('turret') ?? null;
    clippedPose(this.target);
    this.place(this.target);
    if (this.turret) this.world.createTransformEntity(this.group, { parent: this.turret });
    else {
      console.warn('[MapCase] no turret in the scene');
      this.world.createTransformEntity(this.group);
    }
    // The free hand's pencil point on the map (F2.13): a small ball where its ray meets the sheet, while it is held.
    this.pencil = new Mesh(new SphereGeometry(0.004, 10, 8), new MeshBasicMaterial({ color: 0x1c4f9c }));
    this.pencil.name = 'Map Pencil Point';
    this.pencil.visible = false;
    this.group.add(this.pencil);
    // The order strip under the held case (F5.23).
    this.strip = createOrderStrip();
    this.stripSheet = createStripSheet();
    this.stripCanvas = document.createElement('canvas');
    this.stripCanvas.width = STRIP.px[0];
    this.stripCanvas.height = STRIP.px[1];
    this.stripTexture = new CanvasTexture(this.stripCanvas);
    this.stripTexture.colorSpace = SRGBColorSpace;
    this.stripTexture.anisotropy = 8;
    const stripMaterial = this.stripSheet.material as MeshBasicMaterial;
    stripMaterial.map = this.stripTexture;
    stripMaterial.needsUpdate = true;
    this.strip.visible = false;
    this.stripSheet.visible = false;
    this.group.add(this.strip, this.stripSheet);
    this.sign = new FloatingSign('Map Case Sign', 0.75, [600, 200], 1.1, 0.3);
    this.world.createTransformEntity(this.sign.mesh);
    window.addEventListener('keydown', this.keyDown);
    window.addEventListener('pointerdown', this.pointerDown);
    // Each map has its own field map (F5.13): painted afresh, its marks over it.
    this.cleanupFuncs.push(
      onMapChange(() => {
        this.base = paintFieldMap();
        this.paintedMarks = -1;
      }),
    );
    this.cleanupFuncs.push(() => {
      window.removeEventListener('keydown', this.keyDown);
      window.removeEventListener('pointerdown', this.pointerDown);
      this.pencil.geometry.dispose();
      (this.pencil.material as MeshBasicMaterial).dispose();
      this.texture.dispose();
      this.stripTexture.dispose();
      this.strip.geometry.dispose();
      (this.strip.material as MeshBasicMaterial).dispose();
      this.stripSheet.geometry.dispose();
      stripMaterial.dispose();
      onOrderTab(null);
      this.caseMesh.geometry.dispose();
      this.sheet.geometry.dispose();
      material.dispose();
      for (const side of SIDES) if (handUse[side] === MAP_USE) handUse[side] = null;
      if (active === this) active = null;
    });

    const self = this;
    (window as unknown as { __mapCase: MapCaseDebug }).__mapCase = {
      state: () => {
        const p = self.group.position;
        const f = new Vector3(0, 0, 1).applyQuaternion(self.group.quaternion);
        const eyes = new Vector3();
        (self.world.visibilityState.peek() !== VisibilityState.NonImmersive ? self.player.head : self.camera).getWorldPosition(eyes);
        if (self.turret) eyes.applyMatrix4(self.turret.object3D!.matrixWorld.clone().invert());
        const toEyes = eyes.sub(p).normalize();
        return {
          holder: self.holder,
          clipped: self.holder === null && self.blend >= 1,
          centre: [p.x, p.y, p.z],
          facing: [f.x, f.y, f.z],
          facesEyes: f.dot(toEyes),
          sign: self.sign.visible ? self.signText : '',
          lastSign: self.signText,
          checkpoints: self.paintedMarks === marksVersion ? shownCheckpoints.map((c) => ({ ...c })) : [],
          // The mission's route as painted (F2.12b): null until the paper shows it.
          route:
            self.paintedMarks === marksVersion && shownRoute
              ? { sl: { ...shownRoute.sl }, points: shownRoute.points.map((c) => ({ ...c })) }
              : null,
        };
      },
      touch: (x, z) => touchHandler?.(x, z),
      rayAt: (origin, direction) => {
        const o = new Vector3().fromArray(origin);
        const d = new Vector3().fromArray(direction);
        return self.sheetHit(o, d) ? [self.hit[0], self.hit[1]] : null;
      },
      face: () => {
        self.sheet.updateWorldMatrix(true, false);
        const c = new Vector3(0, 0, MAP_CASE.thick / 2 + MAP_CASE.sheetGap).applyMatrix4(self.sheet.matrixWorld);
        const f = new Vector3(0, 0, 1).transformDirection(self.sheet.matrixWorld);
        return { centre: c.toArray(), facing: f.toArray() };
      },
      holdFor: (side) => {
        self.heldFor = side;
      },
      relaxedGrip: (eye) => {
        const o = relaxedGripOrigin(FIST_CENTRE);
        const half = RELAXED_HOLD.pitch / 2;
        return {
          position: [eye[0] + o[0], eye[1] + o[1], eye[2] + o[2]],
          quaternion: { x: Math.sin(half), y: 0, z: 0, w: Math.cos(half) },
        };
      },
      inHand: () => {
        const h = self.holder;
        const space = h === 'left' || h === 'right' ? self.player.gripSpaces[h] : null;
        if (!space) return null;
        space.updateWorldMatrix(true, false);
        self.group.updateWorldMatrix(true, false);
        const grip = space.getWorldQuaternion(new Quaternion());
        const held = self.group.getWorldQuaternion(new Quaternion());
        return grip.invert().multiply(held).toArray();
      },
      at: (out = 0) => {
        const t = self.turret?.object3D;
        const pose = clippedPose(createHeldPose());
        const v = new Vector3(pose.centre[0] + pose.out[0] * out, pose.centre[1] + pose.out[1] * out, pose.centre[2] + pose.out[2] * out);
        if (t) {
          t.updateMatrixWorld(true);
          v.applyMatrix4(t.matrixWorld);
        }
        return [v.x, v.y, v.z];
      },
      holdUp: (on) => {
        self.flat = on;
      },
      gridRef: (x, z, figures) => gridRef(x, z, figures),
      tabs: () => ({
        shown: self.stripShown,
        who: orderTabs.who,
        what: orderTabs.what,
        choices: self.choices.map((c) => c.label),
        allies: troopReport().allies.map((a) => ({ ...a })),
        enemies: troopReport().enemies.length,
      }),
      tap: (row, col) => self.tapAt(row, col),
      image: () => self.canvas.toDataURL('image/png'),
    };
  }

  practice(): void {
    if (!netLink.connected) seating.ask('gunner');
    const vr = this.world.visibilityState.peek() !== VisibilityState.NonImmersive;
    this.say(
      'Read the map',
      vr ? 'Map case on the wall to your right, over the shells: squeeze to take it' : 'G: hold the map up, G again to put it back',
      vr
        ? "North up, 100 m squares. Other hand's trigger on it: send the driver there"
        : 'North up, 100 m squares. Click on it: send the driver there',
    );
  }

  update(iwsdkDelta: number, time: number): void {
    const delta = frameDelta(iwsdkDelta, time);
    this.time += delta;
    // The allies' report (F5.23) is painted in only while held here: each repaint uploads the whole sheet.
    const heldHere = this.holder === 'left' || this.holder === 'right' || this.holder === 'flat';
    if (marksVersion !== this.paintedMarks || (heldHere && troopReportVersion() !== this.paintedReport)) this.paintMarks();
    this.stripUpdate(heldHere);
    const turret = this.turret?.object3D;
    if (!turret) return;
    turret.updateMatrixWorld();
    this.toTurret.copy(turret.matrixWorld).invert();
    const vr = this.world.visibilityState.peek() !== VisibilityState.NonImmersive;
    if (vr) this.flat = false;

    // This player's hands: take it with a squeeze at it, let go to put it back.
    let holder: Holder = this.holder === 'left' || this.holder === 'right' ? this.holder : null;
    for (const side of SIDES) {
      const pressed = grip[side].pressed;
      const down = pressed && !this.wasPressed[side];
      this.wasPressed[side] = pressed;
      if (holder === side && !pressed) holder = null;
      if (
        holder === null &&
        down &&
        handUse[side] === null &&
        vr &&
        this.input.xr.gamepads[side] &&
        this.fistInTurret(side) &&
        canGrab(this.fist)
      )
        holder = side;
    }
    // A test's hand on it (no controllers on the page).
    if (this.heldFor !== null) holder = this.heldFor;
    for (const side of SIDES) {
      if (holder === side) handUse[side] = MAP_USE;
      else if (handUse[side] === MAP_USE) handUse[side] = null;
    }
    if (holder === null && this.flat) holder = 'flat';
    // Else the crewmate's hand, as their pose packets say.
    if (holder === null && netLink.connected && netLink.haveRemote) {
      const holds = netLink.remote.holds;
      if ((holds & 15) === HoldKind.MapCase) holder = 'crew-left';
      else if (((holds >> 4) & 15) === HoldKind.MapCase) holder = 'crew-right';
    }
    if (holder !== this.holder) {
      // Blend from where it is drawn now: to the hand quickly, back to the clips more slowly.
      this.fromPos.copy(this.group.position);
      this.fromQuat.copy(this.group.quaternion);
      this.blend = 0;
      this.blendTime = holder === null ? SPRING_BACK : TO_HAND;
      this.holder = holder;
    }

    if (holder === null) clippedPose(this.target);
    else this.heldTarget(holder);
    this.blend = Math.min(1, this.blend + delta / this.blendTime);
    this.toGoal(this.target);
    if (this.blend >= 1) {
      this.group.position.copy(this.goalPos);
      this.group.quaternion.copy(this.goalQuat);
    } else {
      const t = smooth(this.blend);
      this.group.position.copy(this.fromPos).lerp(this.goalPos, t);
      this.group.quaternion.copy(this.fromQuat).slerp(this.goalQuat, t);
    }

    this.touchInput(vr);

    if (this.sign.visible) {
      if (this.time > this.signUntil) this.sign.setVisible(false);
      else this.sign.follow(vr ? this.player.head : this.camera, delta);
    }
  }

  /**
   * Touching the map (F2.13): holding the case in one hand, the other hand's
   * ray shows a pencil point on the map and its trigger touches there; on a
   * PC page with the map held up (G), a click on it. The spot goes to
   * NavigatorSystem.
   */
  private touchInput(vr: boolean): void {
    let point: [number, number] | null = null;
    let aiming = false;
    const holder = this.holder;
    if (vr && (holder === 'left' || holder === 'right') && this.blend >= 1) {
      const free: Side = holder === 'left' ? 'right' : 'left';
      const space = this.player.raySpaces[free];
      const pressed = (this.input.xr.gamepads[free]?.getButtonValue(InputComponent.Trigger) ?? 0) > 0.6;
      const down = pressed && !this.wasTrigger[free];
      this.wasTrigger[free] = pressed;
      if (space && handUse[free] === null) {
        space.updateWorldMatrix(true, false);
        this.rayO.setFromMatrixPosition(space.matrixWorld);
        this.rayD.set(-space.matrixWorld.elements[8], -space.matrixWorld.elements[9], -space.matrixWorld.elements[10]);
        if (this.sheetHit(this.rayO, this.rayD)) {
          aiming = true;
          if (down) point = this.hit;
        } else if (this.tabAt) {
          aiming = true;
          if (down) this.tapAt(this.tabAt.row, this.tabAt.col);
        }
      }
    } else {
      this.wasTrigger.left = false;
      this.wasTrigger.right = false;
    }
    if (this.clickAt && holder === 'flat' && this.blend >= 1) {
      this.camera.getWorldPosition(this.rayO);
      this.rayD.set(this.clickAt[0], this.clickAt[1], 0.5).unproject(this.camera).sub(this.rayO);
      if (this.sheetHit(this.rayO, this.rayD)) point = this.hit;
      else if (this.tabAt) this.tapAt(this.tabAt.row, this.tabAt.col);
    }
    this.clickAt = null;
    this.pencil.visible = aiming;
    mapCaseNow.held = holder === 'left' || holder === 'right' || holder === 'flat';
    mapCaseNow.pencil = aiming;
    if (aiming) {
      mapCaseNow.x = this.hit[0];
      mapCaseNow.z = this.hit[1];
    }
    if (aiming) this.pencil.position.set(this.hitLocal.x, this.hitLocal.y, MAP_CASE.thick / 2 + MAP_CASE.sheetGap + 0.006);
    if (point) {
      console.info(`[MapCase] touched at ${point[0].toFixed(0)}, ${point[1].toFixed(0)}`);
      touchHandler?.(point[0], point[1]);
    }
  }

  /** Where a scene-space ray meets the map's window: the world point into `hit` and the case-space point into `hitLocal`; false if it misses. */
  private sheetHit(origin: Vector3, direction: Vector3): boolean {
    this.sheet.updateWorldMatrix(true, false);
    this.toSheet.copy(this.sheet.matrixWorld).invert();
    origin.applyMatrix4(this.toSheet);
    direction.transformDirection(this.toSheet);
    const z = MAP_CASE.thick / 2 + MAP_CASE.sheetGap;
    if (Math.abs(direction.z) < 1e-6) return false;
    const t = (z - origin.z) / direction.z;
    if (t <= 0 || t > 3) return false;
    this.hitLocal.copy(direction).multiplyScalar(t).add(origin);
    // The order strip's tabs lie in the same plane (F5.23).
    this.tabAt = this.stripShown ? stripTab(this.hitLocal.x, this.hitLocal.y - STRIP_Y, this.choices.length) : null;
    return sheetToWorld(this.hitLocal.x, this.hitLocal.y, this.hit) !== null;
  }

  /** The order strip this frame (F5.23): shown while held here in an AI fight, its who row kept to the allies alive, painted when the tabs change. */
  private stripUpdate(heldHere: boolean): void {
    const shown = heldHere && aiFightShown();
    if (shown !== this.stripShown) {
      this.stripShown = shown;
      this.strip.visible = shown;
      this.stripSheet.visible = shown;
      if (!shown) this.tabAt = null;
    }
    if (!shown) return;
    liveAllies(this.allies);
    let mask = 0;
    for (const a of this.allies) mask |= 1 << a.id;
    if (mask !== this.choicesFor) {
      this.choicesFor = mask;
      this.choices = whoChoices(this.allies);
      // An ally gone (knocked out): the tabs go back to the driver.
      if (typeof orderTabs.who === 'number' && (mask & (1 << orderTabs.who)) === 0) setOrderTabs('driver', 'go');
      this.paintedTabs = -1;
    }
    if (this.paintedTabs !== tabsVersion) this.paintTabs();
  }

  /** A tap on the order strip's tab in `row`, `col` (F5.23): the new tabs, and an order that needs no spot goes at once. */
  private tapAt(row: 0 | 1, col: number): void {
    if (!this.stripShown) return;
    const pick = row === 0 ? this.choices[col]?.who : ORDER_WHATS[col];
    if (pick === undefined) return;
    const r = tapTab(orderTabs, row, pick);
    setOrderTabs(r.tabs.who, r.tabs.what);
    console.info(`[MapCase] tab ${row === 0 ? 'who' : 'what'} ${String(pick)}${r.now ? `: ${r.now} now` : ''}`);
    if (r.now) tabHandler?.(r.now);
  }

  /** The order strip's tabs: who above, what below, the picked ones inked in, the orders the driver doesn't take faint while the driver is picked. */
  private paintTabs(): void {
    this.paintedTabs = tabsVersion;
    const ctx = this.stripCanvas.getContext('2d')!;
    const [w, h] = STRIP.px;
    ctx.fillStyle = '#efe6cf';
    ctx.fillRect(0, 0, w, h);
    const row = (y: number, count: number, label: (k: number) => string, picked: (k: number) => boolean, faint: (k: number) => boolean) => {
      const tw = w / count;
      for (let k = 0; k < count; k++) {
        const x = k * tw;
        ctx.fillStyle = picked(k) ? BLUE_PENCIL : '#efe6cf';
        ctx.fillRect(x + 4, y + 4, tw - 8, h / 2 - 8);
        ctx.strokeStyle = BLUE_PENCIL;
        ctx.lineWidth = 4;
        ctx.strokeRect(x + 4, y + 4, tw - 8, h / 2 - 8);
        ctx.fillStyle = picked(k) ? '#f2ead4' : faint(k) ? '#a9b4c4' : BLUE_PENCIL;
        ctx.font = 'bold 40px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(label(k), x + tw / 2, y + h / 4 + 2, tw - 16);
      }
    };
    row(
      0,
      this.choices.length,
      (k) => this.choices[k].label,
      (k) => this.choices[k].who === orderTabs.who,
      () => false,
    );
    row(
      h / 2,
      ORDER_WHATS.length,
      (k) => ORDER_LABELS[ORDER_WHATS[k]],
      (k) => ORDER_WHATS[k] === orderTabs.what,
      (k) => orderTabs.who === 'driver' && !driverTakes(ORDER_WHATS[k]),
    );
    this.stripTexture.needsUpdate = true;
  }

  /** The middle of this player's fist and the handle's way through it, turret space, into `fist` and `axis`; false with no hand. */
  private fistInTurret(side: Side): boolean {
    const space = this.player.gripSpaces[side];
    if (!space) return false;
    space.updateWorldMatrix(true, false);
    space.getWorldPosition(this.tmpPos);
    space.getWorldQuaternion(this.tmpQuat);
    this.fistFrom(side, this.tmpPos, this.tmpQuat);
    return true;
  }

  /** From a grip pose in scene space: the fist's middle and the handle's way, turret space. */
  private fistFrom(side: Side, pos: Vector3, quat: Quaternion): void {
    const m = side === 'left' ? -1 : 1;
    this.tmpVec
      .set(FIST_CENTRE[0] * m, FIST_CENTRE[1], FIST_CENTRE[2])
      .applyQuaternion(quat)
      .add(pos)
      .applyMatrix4(this.toTurret);
    this.fist[0] = this.tmpVec.x;
    this.fist[1] = this.tmpVec.y;
    this.fist[2] = this.tmpVec.z;
    this.tmpVec
      .set(FIST_AXIS[0] * m, FIST_AXIS[1], FIST_AXIS[2])
      .normalize()
      .applyQuaternion(quat)
      .transformDirection(this.toTurret);
    this.axis[0] = this.tmpVec.x;
    this.axis[1] = this.tmpVec.y;
    this.axis[2] = this.tmpVec.z;
  }

  /** Where it should be held this frame, turret space, into `target`. */
  private heldTarget(holder: Exclude<Holder, null>): void {
    if (holder === 'flat') {
      // Held up in front of the camera, square to the view.
      const cam = this.camera;
      cam.getWorldPosition(this.tmpPos);
      cam.getWorldQuaternion(this.tmpQuat);
      this.tmpVec.set(0, -0.02, -FLAT_AWAY).applyQuaternion(this.tmpQuat).add(this.tmpPos).applyMatrix4(this.toTurret);
      this.tmpVec.toArray(this.target.centre);
      this.axisU.set(1, 0, 0).applyQuaternion(this.tmpQuat).transformDirection(this.toTurret).toArray(this.target.right);
      this.axisV.set(0, 1, 0).applyQuaternion(this.tmpQuat).transformDirection(this.toTurret).toArray(this.target.up);
      this.axisW.set(0, 0, 1).applyQuaternion(this.tmpQuat).transformDirection(this.toTurret).toArray(this.target.out);
      return;
    }
    let side: Side;
    if (holder === 'crew-left' || holder === 'crew-right') {
      side = holder === 'crew-left' ? 'left' : 'right';
      const r = netLink.remote;
      const p = side === 'left' ? r.left : r.right;
      this.tmpPos.set(p.px, p.py, p.pz);
      this.tmpQuat.set(p.qx, p.qy, p.qz, p.qw);
    } else {
      side = holder;
      const space = this.player.gripSpaces[side];
      if (!space) return;
      space.updateWorldMatrix(true, false);
      space.getWorldPosition(this.tmpPos);
      space.getWorldQuaternion(this.tmpQuat);
    }
    this.tmpPos.applyMatrix4(this.toTurret).toArray(this.gripPos);
    this.axisU.set(1, 0, 0).applyQuaternion(this.tmpQuat).transformDirection(this.toTurret).toArray(this.gripX);
    this.axisU.set(0, 1, 0).applyQuaternion(this.tmpQuat).transformDirection(this.toTurret).toArray(this.gripY);
    this.axisU.set(0, 0, 1).applyQuaternion(this.tmpQuat).transformDirection(this.toTurret).toArray(this.gripZ);
    heldPose(this.hold, side, this.gripPos, this.gripX, this.gripY, this.gripZ, this.target);
  }

  /** A pose's middle and axes as a position and turn, into goalPos and goalQuat. */
  private toGoal(p: HeldPose): void {
    this.goalPos.set(p.centre[0], p.centre[1], p.centre[2]);
    this.basis.makeBasis(this.axisU.fromArray(p.right), this.axisV.fromArray(p.up), this.axisW.fromArray(p.out));
    this.goalQuat.setFromRotationMatrix(this.basis);
  }

  private place(p: HeldPose): void {
    this.toGoal(p);
    this.group.position.copy(this.goalPos);
    this.group.quaternion.copy(this.goalQuat);
  }

  /** The enemies seen, pencilled over the map (F2.11): the map as painted, then each mark. */
  private paintMarks(): void {
    this.paintedMarks = marksVersion;
    const ctx = this.canvas.getContext('2d')!;
    ctx.drawImage(this.base, 0, 0);
    if (shownRoute) paintRoute(ctx, shownRoute);
    for (const c of shownCheckpoints) paintCheckpoint(ctx, c);
    if (shownGoal) paintGoal(ctx, shownGoal);
    if (shownFix) paintFix(ctx, shownFix, 'Here?');
    for (const m of shownMarks) paintMark(ctx, m);
    this.paintedReport = troopReportVersion();
    paintReport(ctx, troopReport());
    this.texture.needsUpdate = true;
  }

  private say(title: string, line1: string, line2: string): void {
    const { ctx, width, height } = this.sign;
    drawSignBackground(ctx, width, height);
    ctx.fillStyle = '#f4ead8';
    ctx.textAlign = 'center';
    ctx.font = 'bold 44px sans-serif';
    ctx.fillText(title, width / 2, 64);
    ctx.font = '26px sans-serif';
    ctx.fillText(line1, width / 2, 118, width - 30);
    ctx.fillText(line2, width / 2, 160, width - 30);
    this.sign.refresh();
    this.sign.setVisible(true, 'setup');
    this.signText = `${title}. ${line1} ${line2}`;
    this.signUntil = this.time + SIGN_SECONDS;
    console.info(`[MapCase] sign: ${this.signText}`);
  }
}

/** The red pencil's colour. */
const PENCIL = '#c0262d';

/**
 * One enemy seen, in red pencil (F2.11): the map's symbol for it (an
 * anti-tank gun's arrow on its bar, a tank's track oval, a lorry's box on
 * wheels), dashed if only its flash was seen, its number beside it, and a
 * cross through it if knocked out.
 */
function paintMark(ctx: CanvasRenderingContext2D, m: Readonly<MapMark>): void {
  const x = mapPx(m.x);
  const y = mapPy(m.z);
  ctx.save();
  ctx.strokeStyle = PENCIL;
  ctx.fillStyle = PENCIL;
  ctx.lineWidth = 5;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.setLineDash(m.how === 'flash' ? [10, 8] : []);
  ctx.beginPath();
  if (m.kind === 'gun') {
    ctx.moveTo(x - 20, y + 14);
    ctx.lineTo(x + 20, y + 14);
    ctx.moveTo(x, y + 14);
    ctx.lineTo(x, y - 22);
    ctx.moveTo(x - 10, y - 10);
    ctx.lineTo(x, y - 22);
    ctx.lineTo(x + 10, y - 10);
  } else if (m.kind === 'tank') {
    ctx.roundRect(x - 32, y - 17, 64, 34, 17);
  } else {
    ctx.rect(x - 28, y - 18, 56, 28);
    ctx.moveTo(x - 10, y + 17);
    ctx.arc(x - 16, y + 17, 6, 0, 2 * Math.PI);
    ctx.moveTo(x + 22, y + 17);
    ctx.arc(x + 16, y + 17, 6, 0, 2 * Math.PI);
  }
  ctx.stroke();
  ctx.setLineDash([]);
  if (m.out) {
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(x - 34, y - 34);
    ctx.lineTo(x + 34, y + 34);
    ctx.moveTo(x + 34, y - 34);
    ctx.lineTo(x - 34, y + 34);
    ctx.stroke();
  }
  ctx.font = 'bold italic 44px serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'bottom';
  ctx.fillText(m.how === 'flash' ? `${m.n}?` : `${m.n}`, x + 34, y - 14);
  ctx.restore();
}

/** The blue pencil for map-reading checkpoints (F2.12), so they never read as the red of the objectives or the enemy. */
const BLUE_PENCIL = '#1c4f9c';

/**
 * A map-reading checkpoint (F2.12) as a commander would ring it in pencil:
 * a blue circle round the place with CPn beside it, ticked through once
 * the tank has been there. The label has a halo of paper so it reads over
 * whatever is drawn beneath.
 */
function paintCheckpoint(ctx: CanvasRenderingContext2D, c: Readonly<MapCheckpoint>): void {
  const x = mapPx(c.x);
  const y = mapPy(c.z);
  ctx.save();
  ctx.strokeStyle = BLUE_PENCIL;
  ctx.fillStyle = BLUE_PENCIL;
  ctx.lineWidth = 6;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.arc(x, y, 28, 0, 2 * Math.PI);
  ctx.stroke();
  if (c.done) {
    ctx.lineWidth = 8;
    ctx.beginPath();
    ctx.moveTo(x - 16, y);
    ctx.lineTo(x - 4, y + 14);
    ctx.lineTo(x + 20, y - 18);
    ctx.stroke();
  }
  ctx.font = 'bold italic 48px serif';
  ctx.textAlign = 'right';
  ctx.textBaseline = 'bottom';
  ctx.strokeStyle = '#f2ead4';
  ctx.lineWidth = 10;
  const label = c.label ?? `CP${c.n}`;
  ctx.strokeText(label, x - 24, y - 20);
  ctx.fillText(label, x - 24, y - 20);
  ctx.restore();
}

/** A mission's route (F2.12b): the start line as a blue bar with SL beside it (ticked once crossed), and each report point as a checkpoint ring. */
function paintRoute(ctx: CanvasRenderingContext2D, r: Readonly<MapRoute>): void {
  const ax = mapPx(r.sl.a[0]);
  const ay = mapPy(r.sl.a[1]);
  const bx = mapPx(r.sl.b[0]);
  const by = mapPy(r.sl.b[1]);
  ctx.save();
  ctx.strokeStyle = BLUE_PENCIL;
  ctx.fillStyle = BLUE_PENCIL;
  ctx.lineWidth = 7;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(ax, ay);
  ctx.lineTo(bx, by);
  ctx.stroke();
  ctx.font = 'bold italic 48px serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.strokeStyle = '#f2ead4';
  ctx.lineWidth = 10;
  const label = r.sl.crossed ? 'SL ✓' : 'SL';
  ctx.strokeText(label, Math.max(ax, bx) + 14, (ay + by) / 2);
  ctx.fillText(label, Math.max(ax, bx) + 14, (ay + by) / 2);
  ctx.restore();
  for (const p of r.points) paintCheckpoint(ctx, p);
}

/** A fix (Realistic map orders): a blue pencilled dot in a small ring, as a navigator marks where he reckons he is, and a word beside it. */
function paintFix(ctx: CanvasRenderingContext2D, f: { x: number; z: number }, word: string): void {
  const x = mapPx(f.x);
  const y = mapPy(f.z);
  ctx.save();
  ctx.strokeStyle = BLUE_PENCIL;
  ctx.fillStyle = BLUE_PENCIL;
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.arc(x, y, 20, 0, 2 * Math.PI);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(x, y, 6, 0, 2 * Math.PI);
  ctx.fill();
  if (word) {
    ctx.font = 'bold italic 44px serif';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'top';
    ctx.strokeStyle = '#f2ead4';
    ctx.lineWidth = 10;
    ctx.strokeText(word, x - 22, y + 14);
    ctx.fillText(word, x - 22, y + 14);
  }
  ctx.restore();
}

/**
 * A measured leg (Realistic map orders): a ruled blue line from the fix to
 * the goal, stopping short of both marks, with its bearing and distance
 * pencilled along it, upright whichever way it runs.
 */
function paintLeg(ctx: CanvasRenderingContext2D, from: { x: number; z: number }, g: { x: number; z: number }, label: string): void {
  const ax = mapPx(from.x);
  const ay = mapPy(from.z);
  const bx = mapPx(g.x);
  const by = mapPy(g.z);
  const len = Math.hypot(bx - ax, by - ay);
  if (len < 1) return;
  const ux = (bx - ax) / len;
  const uy = (by - ay) / len;
  ctx.save();
  ctx.strokeStyle = BLUE_PENCIL;
  ctx.fillStyle = BLUE_PENCIL;
  ctx.lineWidth = 4;
  ctx.lineCap = 'round';
  if (len > 60) {
    ctx.beginPath();
    ctx.moveTo(ax + ux * 26, ay + uy * 26);
    ctx.lineTo(bx - ux * 34, by - uy * 34);
    ctx.stroke();
  }
  if (label) {
    // Along the line, the right way up, on the paper's halo just above it.
    let angle = Math.atan2(uy, ux);
    if (angle > Math.PI / 2) angle -= Math.PI;
    else if (angle < -Math.PI / 2) angle += Math.PI;
    ctx.translate((ax + bx) / 2, (ay + by) / 2);
    ctx.rotate(angle);
    ctx.font = 'bold italic 40px serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    ctx.strokeStyle = '#f2ead4';
    ctx.lineWidth = 10;
    ctx.strokeText(label, 0, -8);
    ctx.fillText(label, 0, -8);
  }
  ctx.restore();
}

/** The commander's goal for the driver (F2.13): a blue pencilled cross in a ring, and "Go"; in Realistic, the fix and the measured leg too. */
function paintGoal(ctx: CanvasRenderingContext2D, g: MapGoal): void {
  if (g.from) {
    paintLeg(ctx, g.from, g, g.label);
    paintFix(ctx, g.from, '');
  }
  const x = mapPx(g.x);
  const y = mapPy(g.z);
  ctx.save();
  ctx.strokeStyle = BLUE_PENCIL;
  ctx.fillStyle = BLUE_PENCIL;
  ctx.lineWidth = 6;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(x - 18, y - 18);
  ctx.lineTo(x + 18, y + 18);
  ctx.moveTo(x + 18, y - 18);
  ctx.lineTo(x - 18, y + 18);
  ctx.stroke();
  ctx.setLineDash([8, 7]);
  ctx.beginPath();
  ctx.arc(x, y, 30, 0, 2 * Math.PI);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.font = 'bold italic 44px serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.strokeStyle = '#f2ead4';
  ctx.lineWidth = 10;
  ctx.strokeText('Go', x + 28, y + 14);
  ctx.fillText('Go', x + 28, y + 14);
  ctx.restore();
}

/**
 * The allies' report (F5.23, docs/troop-orders.md): each ally as a blue
 * track oval with its name, its order's word beneath and a dashed line to
 * its order's spot; each enemy tank the side knows of as a dashed red oval.
 */
function paintReport(ctx: CanvasRenderingContext2D, r: Readonly<TroopReport>): void {
  if (!r.on) return;
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = PENCIL;
  ctx.lineWidth = 5;
  ctx.setLineDash([10, 8]);
  for (const e of r.enemies) {
    ctx.beginPath();
    ctx.roundRect(mapPx(e.x) - 26, mapPy(e.z) - 14, 52, 28, 14);
    ctx.stroke();
  }
  ctx.strokeStyle = BLUE_PENCIL;
  ctx.fillStyle = BLUE_PENCIL;
  for (const a of r.allies) {
    const x = mapPx(a.x);
    const y = mapPy(a.z);
    if (a.what === 'go' || a.what === 'hold') {
      const ox = mapPx(a.ox);
      const oy = mapPy(a.oz);
      ctx.lineWidth = 4;
      ctx.setLineDash([12, 10]);
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(ox, oy);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.beginPath();
      ctx.arc(ox, oy, 14, 0, 2 * Math.PI);
      ctx.stroke();
    }
    ctx.setLineDash([]);
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.roundRect(x - 26, y - 14, 52, 28, 14);
    ctx.stroke();
    ctx.font = 'bold italic 40px serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'bottom';
    ctx.strokeStyle = '#f2ead4';
    ctx.lineWidth = 10;
    ctx.strokeText(a.name, x + 30, y - 6);
    ctx.fillText(a.name, x + 30, y - 6);
    const word = a.what ? ORDER_MARK[a.what] : '';
    if (word) {
      ctx.font = 'italic 34px serif';
      ctx.textBaseline = 'top';
      ctx.strokeText(word, x + 30, y + 2);
      ctx.fillText(word, x + 30, y + 2);
    }
    ctx.strokeStyle = BLUE_PENCIL;
  }
  ctx.restore();
}

function smooth(t: number): number {
  return t * t * (3 - 2 * t);
}

/**
 * The field map, painted once: a 1944-style sheet, north up. The sheet's
 * margins carry the title, the grid's numbers, a scale and a north arrow;
 * the map has the contours, the water, the roads and the course's track,
 * houses and walls, the range's markers and targets, spot heights and
 * names, and the objectives pencilled in red.
 */
export function paintFieldMap(): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = MAP_PX;
  canvas.height = MAP_PX;
  const ctx = canvas.getContext('2d')!;
  const left = MAP_LEFT;
  const top = MAP_TOP;
  const scale = MAP_SCALE;
  const mapH = MAP_HEIGHT * scale;
  const px = mapPx;
  const py = mapPy;
  const ink = '#1d1a14';
  const red = PENCIL;

  ctx.fillStyle = '#e9dfc4';
  ctx.fillRect(0, 0, MAP_PX, MAP_PX);
  ctx.fillStyle = '#f2ead4';
  ctx.fillRect(left, top, MAP_WIDTH * scale, mapH);
  ctx.save();
  ctx.beginPath();
  ctx.rect(left, top, MAP_WIDTH * scale, mapH);
  ctx.clip();

  // The water: the ford's stream.
  const field = sampleGround();
  ctx.fillStyle = '#9cc4dc';
  for (let r = 0; r < field.rows; r++) {
    for (let c = 0; c < field.cols; c++) {
      if (field.water[r * field.cols + c]) {
        const x = FIELD_MAP.west + c * field.step;
        const z = FIELD_MAP.north + r * field.step;
        ctx.fillRect(px(x - field.step / 2), py(z - field.step / 2), field.step * scale + 1, field.step * scale + 1);
      }
    }
  }

  // The contours: brown, every index contour heavier.
  ctx.strokeStyle = '#b5773f';
  ctx.lineCap = 'round';
  for (const index of [false, true]) {
    ctx.lineWidth = index ? 2.4 : 1.3;
    ctx.beginPath();
    for (const s of contours(field)) {
      if (s.index !== index) continue;
      ctx.moveTo(px(s.x0), py(s.z0));
      ctx.lineTo(px(s.x1), py(s.z1));
    }
    ctx.stroke();
  }

  // The grid.
  const grid = gridLines();
  ctx.strokeStyle = 'rgba(29, 26, 20, 0.55)';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  for (const e of grid.eastings) {
    ctx.moveTo(px(e.x), top);
    ctx.lineTo(px(e.x), top + mapH);
  }
  for (const n of grid.northings) {
    ctx.moveTo(left, py(n.z));
    ctx.lineTo(left + MAP_WIDTH * scale, py(n.z));
  }
  ctx.stroke();

  for (const f of mapFeatures()) paintFeature(ctx, f, px, py, scale, ink, red);
  ctx.restore();

  // The neat line, the grid's numbers in the margins, the title, the scale and the north arrow.
  ctx.strokeStyle = ink;
  ctx.lineWidth = 4;
  ctx.strokeRect(left, top, MAP_WIDTH * scale, mapH);
  ctx.fillStyle = ink;
  ctx.font = 'bold 34px serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (const e of grid.eastings) {
    ctx.fillText(e.label, px(e.x), top - 26);
    ctx.fillText(e.label, px(e.x), top + mapH + 30);
  }
  for (const n of grid.northings) {
    ctx.fillText(n.label, left / 2, py(n.z));
    ctx.fillText(n.label, MAP_PX - left / 2, py(n.z));
  }
  ctx.textAlign = 'left';
  ctx.font = 'bold 56px serif';
  ctx.fillText('TRAINING AREA', left, 64);
  ctx.font = 'italic 30px serif';
  ctx.fillText('Sheet 1  ·  1:3,500  ·  Grid 100 m squares  ·  Contours every 1 m', left, 116);
  // The scale bar: 200 m, in 50 m steps, bottom right.
  const barX = MAP_PX - left - 200 * scale;
  const barY = top + mapH + 58;
  if (barY + 30 < MAP_PX) {
    for (let i = 0; i < 4; i++) {
      ctx.fillStyle = i % 2 === 0 ? ink : '#f2ead4';
      ctx.fillRect(barX + i * 50 * scale, barY, 50 * scale, 12);
    }
    ctx.strokeRect(barX, barY, 200 * scale, 12);
    ctx.fillStyle = ink;
    ctx.font = '24px serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    for (const m of [0, 100, 200]) ctx.fillText(m === 200 ? '200 m' : String(m), barX + m * scale, barY + 16);
  }
  // The north arrow, top right.
  const nx = MAP_PX - left - 40;
  const ny = 70;
  ctx.fillStyle = ink;
  ctx.beginPath();
  ctx.moveTo(nx, ny - 50);
  ctx.lineTo(nx + 22, ny + 30);
  ctx.lineTo(nx, ny + 14);
  ctx.lineTo(nx - 22, ny + 30);
  ctx.closePath();
  ctx.fill();
  ctx.font = 'bold 40px serif';
  ctx.textAlign = 'center';
  ctx.fillText('N', nx - 60, ny);
  return canvas;
}

function paintFeature(
  ctx: CanvasRenderingContext2D,
  f: MapFeature,
  px: (x: number) => number,
  py: (z: number) => number,
  scale: number,
  ink: string,
  red: string,
): void {
  const line = (points: readonly (readonly [number, number])[]) => {
    ctx.beginPath();
    points.forEach(([x, z], i) => (i === 0 ? ctx.moveTo(px(x), py(z)) : ctx.lineTo(px(x), py(z))));
  };
  switch (f.kind) {
    case 'road': {
      const w = Math.max(10, f.width * scale);
      line([f.from, f.to]);
      ctx.strokeStyle = ink;
      ctx.lineWidth = w + 5;
      ctx.stroke();
      ctx.strokeStyle = '#e29a4c';
      ctx.lineWidth = w;
      ctx.stroke();
      break;
    }
    case 'track': {
      // A cart track: two dashed lines.
      line(f.points);
      ctx.strokeStyle = '#6b4f33';
      ctx.lineWidth = Math.max(8, f.width * scale);
      ctx.setLineDash([16, 10]);
      ctx.stroke();
      ctx.strokeStyle = '#f2ead4';
      ctx.lineWidth = Math.max(8, f.width * scale) - 5;
      ctx.setLineDash([]);
      ctx.stroke();
      break;
    }
    case 'mud': {
      ctx.strokeStyle = '#6b4f2e';
      ctx.lineWidth = 2;
      const x0 = px(f.west);
      const x1 = px(f.east);
      const y0 = py(f.north);
      const y1 = py(f.south);
      ctx.beginPath();
      for (let x = x0; x < x1; x += 9) {
        ctx.moveTo(x, (y0 + y1) / 2 - 3);
        ctx.lineTo(x + 5, (y0 + y1) / 2 - 3);
        ctx.moveTo(x + 4, (y0 + y1) / 2 + 4);
        ctx.lineTo(x + 9, (y0 + y1) / 2 + 4);
      }
      ctx.stroke();
      ctx.strokeRect(x0, y0, x1 - x0, y1 - y0);
      break;
    }
    case 'bridge': {
      const x = px(f.x);
      const y0 = py(f.z - f.length / 2);
      const y1 = py(f.z + f.length / 2);
      ctx.strokeStyle = ink;
      ctx.lineWidth = 3;
      ctx.beginPath();
      for (const dx of [-7, 7]) {
        ctx.moveTo(x + dx, y0);
        ctx.lineTo(x + dx, y1);
      }
      ctx.moveTo(x - 12, y0 - 5);
      ctx.lineTo(x - 7, y0);
      ctx.moveTo(x + 12, y0 - 5);
      ctx.lineTo(x + 7, y0);
      ctx.moveTo(x - 12, y1 + 5);
      ctx.lineTo(x - 7, y1);
      ctx.moveTo(x + 12, y1 + 5);
      ctx.lineTo(x + 7, y1);
      ctx.stroke();
      break;
    }
    case 'wood': {
      // A wood (F5.16): a pale green fill, an inked edge and little tree rings over it, as a 1944 sheet shows one.
      ctx.save();
      ctx.beginPath();
      f.outline.forEach(([x, z], k) => (k === 0 ? ctx.moveTo(px(x), py(z)) : ctx.lineTo(px(x), py(z))));
      ctx.closePath();
      ctx.fillStyle = '#cfe0b4';
      ctx.fill();
      ctx.strokeStyle = '#4f7a3a';
      ctx.lineWidth = 2;
      ctx.stroke();
      // The rings, on a grid over its outline's box, kept inside it.
      ctx.clip();
      let x0 = Infinity;
      let x1 = -Infinity;
      let y0 = Infinity;
      let y1 = -Infinity;
      for (const [x, z] of f.outline) {
        x0 = Math.min(x0, px(x));
        x1 = Math.max(x1, px(x));
        y0 = Math.min(y0, py(z));
        y1 = Math.max(y1, py(z));
      }
      ctx.beginPath();
      for (let y = y0 + 12, row = 0; y < y1 - 6; y += 22, row++) {
        for (let x = x0 + 12 + (row % 2 === 0 ? 0 : 11); x < x1 - 6; x += 22) {
          ctx.moveTo(x + 4, y);
          ctx.arc(x, y, 4, 0, Math.PI * 2);
        }
      }
      ctx.stroke();
      ctx.restore();
      break;
    }
    case 'building':
    case 'wall': {
      ctx.save();
      ctx.translate(px(f.x), py(f.z));
      ctx.rotate(-f.yaw);
      ctx.fillStyle = ink;
      const w = Math.max(f.kind === 'building' ? 7 : 3, 2 * f.hx * scale);
      const h = Math.max(f.kind === 'building' ? 7 : 3, 2 * f.hz * scale);
      ctx.fillRect(-w / 2, -h / 2, w, h);
      ctx.restore();
      break;
    }
    case 'hedge': {
      // A hedgerow (F6.6): a row of little tufts along its line, in the woods' green.
      ctx.save();
      ctx.translate(px(f.x), py(f.z));
      ctx.rotate(-f.yaw);
      ctx.strokeStyle = '#4f7a3a';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      const half = f.hx * scale;
      for (let t = -half; t < half; t += 5) {
        ctx.moveTo(t + 2, 0);
        ctx.arc(t, 0, 2, 0, Math.PI * 2);
      }
      ctx.stroke();
      ctx.restore();
      break;
    }
    case 'tree': {
      ctx.strokeStyle = '#4f7a3a';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(px(f.x), py(f.z), 3, 0, Math.PI * 2);
      ctx.stroke();
      break;
    }
    case 'fence': {
      ctx.save();
      ctx.translate(px(f.x), py(f.z));
      ctx.rotate(-f.yaw);
      ctx.strokeStyle = ink;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(-f.hx * scale, 0);
      ctx.lineTo(f.hx * scale, 0);
      ctx.stroke();
      ctx.restore();
      break;
    }
    case 'marker': {
      ctx.fillStyle = ink;
      ctx.fillRect(px(f.x) - 4, py(f.z) - 4, 8, 8);
      ctx.font = '22px serif';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(f.text, px(f.x) + 10, py(f.z));
      break;
    }
    case 'target': {
      ctx.strokeStyle = ink;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(px(f.x) - 8, py(f.z) + 6);
      ctx.lineTo(px(f.x), py(f.z) - 8);
      ctx.lineTo(px(f.x) + 8, py(f.z) + 6);
      ctx.closePath();
      ctx.stroke();
      break;
    }
    case 'box': {
      ctx.strokeStyle = ink;
      ctx.lineWidth = 2;
      ctx.strokeRect(px(f.x - f.width / 2), py(f.z - f.length / 2), f.width * scale, f.length * scale);
      break;
    }
    case 'spot': {
      ctx.fillStyle = ink;
      ctx.beginPath();
      ctx.arc(px(f.x), py(f.z), 4, 0, 2 * Math.PI);
      ctx.fill();
      ctx.font = 'italic 28px serif';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(f.height), px(f.x) + 9, py(f.z) - 2);
      break;
    }
    case 'name': {
      ctx.fillStyle = ink;
      ctx.font = f.size === 'large' ? 'italic 44px serif' : 'italic 30px serif';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(f.text, px(f.x), py(f.z));
      break;
    }
    case 'objective-line': {
      line(f.points);
      ctx.strokeStyle = red;
      ctx.lineWidth = 6;
      ctx.setLineDash(f.dashed ? [22, 14] : []);
      ctx.stroke();
      ctx.setLineDash([]);
      const [x0, z0] = f.points[f.points.length - 2];
      const [x1, z1] = f.points[f.points.length - 1];
      if (f.arrow) {
        const a = Math.atan2(py(z1) - py(z0), px(x1) - px(x0));
        ctx.beginPath();
        ctx.moveTo(px(x1), py(z1));
        ctx.lineTo(px(x1) - 26 * Math.cos(a - 0.45), py(z1) - 26 * Math.sin(a - 0.45));
        ctx.moveTo(px(x1), py(z1));
        ctx.lineTo(px(x1) - 26 * Math.cos(a + 0.45), py(z1) - 26 * Math.sin(a + 0.45));
        ctx.stroke();
      }
      const [sx, sz] = f.points[0];
      ctx.fillStyle = red;
      ctx.font = 'bold italic 34px serif';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'bottom';
      ctx.fillText(f.text, Math.min(px(sx), px(x1)) + 4, Math.min(py(sz), py(z1)) - 10);
      break;
    }
    case 'objective-point': {
      ctx.strokeStyle = red;
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.arc(px(f.x), py(f.z), 16, 0, 2 * Math.PI);
      ctx.stroke();
      ctx.fillStyle = red;
      ctx.font = 'bold italic 34px serif';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.textBaseline = 'bottom';
      ctx.fillText(f.text, px(f.x) + 18, py(f.z) - 12);
      break;
    }
  }
}
