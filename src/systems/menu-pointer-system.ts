import {
  CircleGeometry,
  Color,
  createSystem,
  CylinderGeometry,
  DoubleSide,
  Group,
  Mesh,
  MeshBasicMaterial,
  type Object3D,
  Quaternion,
  RingGeometry,
  ShaderMaterial,
  Vector3,
  VisibilityState,
} from '@iwsdk/core';
import {
  BEAM_END_ON_HIT,
  BEAM_END_ON_MISS,
  BEAM_FADE_IN,
  BEAM_OPACITY,
  BEAM_RADIUS,
  BEAM_SEARCH_LENGTH,
  BEAM_TIP_RADIUS,
  HOVER_BUZZ,
  hoverBuzz,
  pointerLook,
  type PointerLook,
  PRESS_BUZZ,
  RETICLE_LIFT,
  reticleRadius,
} from '../sim/menu-pointer.js';
import { buzz } from './haptics.js';
import { anyPanelShown, PANEL_RENDER_ORDER, pressables } from './panel-ui.js';

const SIDES = ['left', 'right'] as const;
type Side = (typeof SIDES)[number];

/** Drawn after the panels (PANEL_RENDER_ORDER), the beam first and the reticle over it. */
const BEAM_ORDER = PANEL_RENDER_ORDER + 1;
const RETICLE_ORDER = PANEL_RENDER_ORDER + 2;

/** The beam's colour: white, blue over something to press, a deeper blue while pressing. */
const BEAM_IDLE = new Color(0xffffff);
const BEAM_HOVER = new Color(0x8fb8ff);
const BEAM_PRESSED = new Color(0x3383e6);
/** The reticle: a white dot in a dark ring, so it shows on the light panel and on a dark one; the dot turns blue while pressing. */
const DOT_IDLE = new Color(0xffffff);
const DOT_PRESSED = new Color(0x3383e6);

const beamVertex = `
  varying float vAlong;
  void main() {
    vAlong = -position.z;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;
const beamFragment = `
  uniform vec3 color;
  uniform float opacity;
  uniform float fadeIn;
  uniform float endAlpha;
  varying float vAlong;
  void main() {
    float alpha = smoothstep(0.0, fadeIn, vAlong) * mix(1.0, endAlpha, vAlong);
    gl_FragColor = vec4(color, alpha * opacity);
  }
`;

/** One hand's pointer: its beam, its reticle, and what it last showed. */
interface HandPointer {
  beam: Mesh<CylinderGeometry, ShaderMaterial>;
  reticle: Group;
  dot: Mesh<CircleGeometry, MeshBasicMaterial>;
  look: PointerLook;
  /** The pressable element under the ray, or null. */
  hover: object | null;
  hoverId: string | null;
  length: number;
  radius: number;
  pressed: boolean;
}

/** What IWSDK's own ray pointer gives (MultiPointer, @iwsdk/xr-input). */
interface RayIntersection {
  object: Object3D & { isVoidObject?: boolean };
  point: Vector3;
  distance: number;
}
interface IwsdkMultiPointer {
  getActiveKind(): string | null;
  getPointer(kind: 'ray'): { getEnabled(): boolean; getIntersection(): RayIntersection | undefined };
  /** Turns one of the hand's pointers on or off; false if it already was (IWSDK 1.2.0). */
  toggleSubPointer?(kind: 'ray', enabled: boolean): boolean;
  /** IWSDK's own ray and cursor visuals, hidden here (private in IWSDK 1.2.0; both looked for before use). */
  ray?: { visual?: { ray?: Object3D } };
  cursorVisual?: { cursor?: Object3D };
}

/**
 * The controller pointer for the game's panels (docs/menu-pointer.md): while
 * the start screen or the game menu is showing in VR, each controller (or
 * tracked hand) draws a beam from its ray to the point it hits on the panel,
 * and a reticle there; both are drawn over the panel, as the panel is drawn
 * over the world. The reticle grows over a button and shrinks while the
 * trigger is held; the beam turns blue over a button and deeper blue while
 * pressing; the controller buzzes lightly on moving onto a new button and on
 * pressing one. Missing the panel, the beam reaches out 60 cm and fades, to
 * show where it points. IWSDK still does the pointing (its ray pointer finds
 * the hit and presses the panel); this only replaces how it is drawn: its
 * stub of a ray and its cursor are hidden.
 */
export class MenuPointerSystem extends createSystem({}) {
  private hands!: Record<Side, HandPointer>;
  private eye = new Vector3();
  private origin = new Vector3();
  private quat = new Quaternion();
  private scale = new Vector3();
  private lift = new Vector3();
  /** What pointerLook() is asked, refilled for each hand every frame. */
  private lookAsk: Parameters<typeof pointerLook>[0] = {
    immersive: false,
    connected: false,
    rayEnabled: false,
    activeKind: null,
    hit: false,
    panelShown: false,
  };

  init(): void {
    const multi = this.input.xr.multiPointers as unknown as Record<Side, IwsdkMultiPointer>;
    for (const side of SIDES) {
      // Hidden by layers, which IWSDK never sets, so its per-frame visibility and opacity changes don't bring them back.
      multi[side].ray?.visual?.ray?.layers.disableAll();
      multi[side].cursorVisual?.cursor?.layers.disableAll();
    }
    this.hands = { left: this.makeHand('left'), right: this.makeHand('right') };
    this.cleanupFuncs.push(() => {
      for (const side of SIDES) {
        const hand = this.hands[side];
        hand.beam.geometry.dispose();
        hand.beam.material.dispose();
        for (const child of hand.reticle.children) {
          const mesh = child as Mesh;
          mesh.geometry.dispose();
          (mesh.material as MeshBasicMaterial).dispose();
        }
      }
    });
    (window as unknown as { __menuPointer: unknown }).__menuPointer = {
      state: (side: Side) => {
        const h = this.hands[side];
        return {
          look: h.look,
          length: h.length,
          beamShown: h.beam.visible,
          reticleShown: h.reticle.visible,
          reticleAt: h.reticle.position.toArray(),
          radius: h.radius,
          hover: h.hoverId,
          pressed: h.pressed,
          drawnOver:
            !h.beam.material.depthTest &&
            h.beam.renderOrder > PANEL_RENDER_ORDER &&
            h.reticle.children.every((c) => c.renderOrder > PANEL_RENDER_ORDER),
          iwsdkHidden: (multi[side].ray?.visual?.ray?.layers.mask ?? 0) === 0 && (multi[side].cursorVisual?.cursor?.layers.mask ?? 0) === 0,
        };
      },
    };
  }

  private makeHand(side: Side): HandPointer {
    // A tapering tube along −Z from 0 to −1, stretched to the hit each frame.
    const geometry = new CylinderGeometry(BEAM_TIP_RADIUS, BEAM_RADIUS, 1, 8, 1, true).translate(0, 0.5, 0).rotateX(-Math.PI / 2);
    const beam = new Mesh(
      geometry,
      new ShaderMaterial({
        vertexShader: beamVertex,
        fragmentShader: beamFragment,
        transparent: true,
        depthTest: false,
        depthWrite: false,
        uniforms: {
          color: { value: BEAM_IDLE.clone() },
          opacity: { value: BEAM_OPACITY },
          fadeIn: { value: BEAM_FADE_IN },
          endAlpha: { value: BEAM_END_ON_HIT },
        },
      }),
    );
    beam.name = `Menu Pointer Beam (${side})`;
    beam.renderOrder = BEAM_ORDER;
    beam.frustumCulled = false;
    beam.visible = false;
    this.world.createTransformEntity(beam);

    // A unit reticle (outer radius 1), scaled to its radius each frame: a dark ring with a white dot in it.
    const ring = new Mesh(
      new RingGeometry(0.62, 1, 32),
      new MeshBasicMaterial({ color: 0x111111, transparent: true, opacity: 0.6, depthTest: false, depthWrite: false, side: DoubleSide }),
    );
    const dot = new Mesh(
      new CircleGeometry(0.62, 32),
      new MeshBasicMaterial({
        color: DOT_IDLE.clone(),
        transparent: true,
        opacity: 0.95,
        depthTest: false,
        depthWrite: false,
        side: DoubleSide,
      }),
    );
    ring.renderOrder = RETICLE_ORDER;
    dot.renderOrder = RETICLE_ORDER;
    ring.frustumCulled = false;
    dot.frustumCulled = false;
    const reticle = new Group();
    reticle.name = `Menu Pointer Reticle (${side})`;
    reticle.add(ring, dot);
    reticle.visible = false;
    this.world.createTransformEntity(reticle);
    return { beam, reticle, dot, look: 'off', hover: null, hoverId: null, length: 0, radius: 0, pressed: false };
  }

  update(): void {
    const immersive = this.world.visibilityState.peek() !== VisibilityState.NonImmersive;
    const panelShown = anyPanelShown();
    const multi = this.input.xr.multiPointers as unknown as Record<Side, IwsdkMultiPointer>;
    const head = this.player.head;
    head.getWorldPosition(this.eye);
    for (const side of SIDES) {
      const hand = this.hands[side];
      const pointer = multi[side];
      // The ray only does something over a panel. Off, IWSDK stops aiming it at
      // the panels every frame (their whole element trees, shown or not: IWSDK's
      // InputSystem was the busiest system on the Quest, 1.2 ms a frame,
      // 2026-12-20). It comes back on, a frame later, when a panel shows.
      pointer.toggleSubPointer?.('ray', panelShown);
      const ray = pointer.getPointer('ray');
      const hit = ray.getIntersection();
      const valid = hit !== undefined && hit.object.isVoidObject !== true;
      const ask = this.lookAsk;
      ask.immersive = immersive;
      ask.connected = this.input.xr.getPrimaryInputSource(side) !== undefined;
      ask.rayEnabled = ray.getEnabled();
      ask.activeKind = pointer.getActiveKind();
      ask.hit = valid;
      ask.panelShown = panelShown;
      const look = pointerLook(ask);
      hand.look = look;
      const gamepad = this.input.xr.gamepads[side];
      const pressed = look !== 'off' && (gamepad?.getSelecting() ?? false);
      const target = look === 'hit' && valid ? pressableOf(hit.object) : null;
      if (hoverBuzz(hand.hover, target)) buzz(gamepad?.gamepad, side, HOVER_BUZZ[0], HOVER_BUZZ[1]);
      if (target !== null && gamepad?.getSelectStart()) buzz(gamepad.gamepad, side, PRESS_BUZZ[0], PRESS_BUZZ[1]);
      if (target !== hand.hover) {
        hand.hover = target;
        hand.hoverId = target === null ? null : (pressables.get(target) ?? null);
      }
      hand.pressed = pressed;
      if (look === 'off') {
        hand.beam.visible = false;
        hand.reticle.visible = false;
        hand.length = 0;
        continue;
      }
      // The beam from the ray's origin along its −Z, to the hit or a short way out.
      const space = this.player.raySpaces[side];
      space.updateWorldMatrix(true, false);
      space.matrixWorld.decompose(this.origin, this.quat, this.scale);
      hand.length = look === 'hit' && valid ? Math.max(0.01, hit.distance) : BEAM_SEARCH_LENGTH;
      const beam = hand.beam;
      beam.position.copy(this.origin);
      beam.quaternion.copy(this.quat);
      beam.scale.set(1, 1, hand.length);
      const u = beam.material.uniforms;
      u.color.value.copy(pressed ? BEAM_PRESSED : target !== null ? BEAM_HOVER : BEAM_IDLE);
      u.endAlpha.value = look === 'hit' ? BEAM_END_ON_HIT : BEAM_END_ON_MISS;
      u.fadeIn.value = Math.min(0.5, BEAM_FADE_IN / hand.length);
      beam.visible = true;
      if (look !== 'hit' || !valid) {
        hand.reticle.visible = false;
        hand.radius = 0;
        continue;
      }
      // The reticle on the hit, facing the way the panel faces (a UIKit panel faces its +Z), lifted off it towards the eye.
      const reticle = hand.reticle;
      hit.object.getWorldQuaternion(reticle.quaternion);
      this.lift.set(0, 0, RETICLE_LIFT).applyQuaternion(reticle.quaternion);
      reticle.position.copy(hit.point).add(this.lift);
      hand.radius = reticleRadius(this.eye.distanceTo(hit.point), pressed, target !== null);
      reticle.scale.setScalar(hand.radius);
      hand.dot.material.color.copy(pressed ? DOT_PRESSED : DOT_IDLE);
      reticle.visible = true;
    }
  }
}

/** The pressable element `object` is part of (it, or the nearest of its parents that is one), or null. */
function pressableOf(object: Object3D): object | null {
  let o: Object3D | null = object;
  for (let i = 0; o !== null && i < 12; i++, o = o.parent) {
    if (pressables.has(o)) return o;
  }
  return null;
}
