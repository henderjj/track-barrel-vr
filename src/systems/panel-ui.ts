import { type Entity, type Object3D, Quaternion, type UIKitMLAsset, Vector3 } from '@iwsdk/core';
import { ButtonPress } from '../sim/button-press.js';

/** What a ray's (or the mouse's) pointer event on a panel element carries (@pmndrs/pointer-events). */
interface PanelPointerEvent {
  readonly pointerId: number;
  /** 0 for the trigger or the mouse's left button. */
  readonly button: number;
}

/** The panels' render order: drawn after the world. The pointer's beam and reticle go after them (MenuPointerSystem). */
export const PANEL_RENDER_ORDER = 20;

/**
 * A UIKitML panel the game shows and hides: the start screen and the game
 * menu. Each is a scene node with RayInteractable (clicked with a controller
 * ray in VR, or the mouse on the flat page) and ScreenSpace (pinned to the
 * flat page's screen outside VR; in VR it stands where `place` puts it).
 *
 * Hidden panels keep their size (UIKit `visibility`, which also turns off
 * their pointer events), so ScreenSpace never lays out an empty document.
 * Clicks go through `on`, so tests can press the same handlers by id.
 */
/** Every panel the game has made, for the controller pointer (MenuPointerSystem), which draws a beam while one is shown. */
export const panels = new Set<PanelUi>();

/**
 * The elements a ray press does something on (each `on` button, each volume
 * slider's track): the pointer's reticle grows over them and the controller
 * buzzes on moving onto one. Their texts and backgrounds are children, so
 * the pointer looks up the hit object's parents for one. Each maps to its id.
 */
export const pressables = new WeakMap<object, string>();

/** Whether any of the game's panels is showing. */
export function anyPanelShown(): boolean {
  for (const panel of panels) {
    if (panel.visible) return true;
  }
  return false;
}

export class PanelUi {
  readonly handlers = new Map<string, () => void>();
  private texts = new Map<string, string>();
  private shown = new Map<string, boolean>();
  private isVisible = true;
  private headPos = new Vector3();
  private headQuat = new Quaternion();
  private scale = new Vector3();
  private forward = new Vector3();
  private toPanel = new Vector3();

  constructor(
    readonly asset: UIKitMLAsset,
    readonly entity: Entity,
    private readonly rootId: string,
    private readonly cleanups: (() => void)[],
  ) {
    // Drawn over the world, as the game's floating signs are, so the
    // game's props never cut through it in VR.
    asset.getElementById(rootId)?.setProperties({ depthTest: false, renderOrder: PANEL_RENDER_ORDER });
    panels.add(this);
    cleanups.push(() => panels.delete(this));
  }

  /** The panel's placed object (its position in VR). */
  get object(): Object3D {
    return this.entity.object3D!;
  }

  get visible(): boolean {
    return this.isVisible;
  }

  /**
   * Call `handler` when element `id` is pressed: pressed on it and let go
   * anywhere on it (src/sim/button-press.ts). Not the pointer library's
   * `click`, which needs the press and release on the same piece of the
   * button (a word, or the card behind it) within 0.8 s, and lost presses
   * whose dot slid off a word as the trigger was squeezed.
   */
  on(id: string, handler: () => void): void {
    const element = this.asset.getElementById(id);
    if (element == null) {
      console.warn(`[UI] no element ${id}`);
      return;
    }
    const press = new ButtonPress();
    const down = (e: PanelPointerEvent) => press.press(e.pointerId, e.button);
    const up = (e: PanelPointerEvent) => {
      if (press.release(e.pointerId, e.button)) handler();
    };
    const drop = (e: PanelPointerEvent) => press.drop(e.pointerId);
    const on = element.addEventListener.bind(element) as unknown as (type: string, listener: (e: PanelPointerEvent) => void) => void;
    const off = element.removeEventListener.bind(element) as unknown as (type: string, listener: (e: PanelPointerEvent) => void) => void;
    on('pointerdown', down);
    on('pointerup', up);
    // Leave fires only on moving off the whole button, not between its pieces.
    on('pointerleave', drop);
    on('pointercancel', drop);
    pressables.set(element, id);
    this.handlers.set(id, handler);
    this.cleanups.push(
      () => off('pointerdown', down),
      () => off('pointerup', up),
      () => off('pointerleave', drop),
      () => off('pointercancel', drop),
    );
  }

  /** Press element `id` as a click would (tests). */
  click(id: string): boolean {
    const handler = this.handlers.get(id);
    handler?.();
    return handler !== undefined;
  }

  /** Set element `id`'s text, if it changed. */
  setText(id: string, text: string): void {
    if (this.texts.get(id) === text) {
      return;
    }
    this.texts.set(id, text);
    this.asset.getElementById(id)?.setProperties({ text });
  }

  /** The text last set on element `id` (tests). */
  text(id: string): string | undefined {
    return this.texts.get(id);
  }

  /** Show or hide element `id`, if that changed. */
  show(id: string, visible: boolean): void {
    if (this.shown.get(id) === visible) {
      return;
    }
    this.shown.set(id, visible);
    this.asset.getElementById(id)?.setProperties({ display: visible ? 'flex' : 'none' });
  }

  /** Whether element `id` was last shown (true if never set). */
  isShown(id: string): boolean {
    return this.shown.get(id) ?? true;
  }

  /** Show or hide the whole panel. */
  setVisible(visible: boolean): void {
    if (visible === this.isVisible) {
      return;
    }
    this.isVisible = visible;
    this.asset.getElementById(this.rootId)?.setProperties({ visibility: visible ? 'visible' : 'hidden' });
    this.object.visible = visible;
    // The controller rays test every element under a panel, hidden or not
    // (@pmndrs/pointer-events doesn't look at `visible`): a hidden panel's
    // elements are left out altogether.
    (this.object as Object3D & { intersectChildren?: boolean }).intersectChildren = visible;
  }

  /**
   * Stand the panel `distance` m in front of `head` and `drop` m below eye
   * level, facing it, using only the head's heading so looking down doesn't
   * put the panel in the floor.
   */
  place(head: Object3D, distance: number, drop: number): void {
    this.readHead(head);
    const object = this.object;
    object.position.copy(this.headPos).addScaledVector(this.forward, distance);
    object.position.y -= drop;
    // A UIKit panel faces +Z, which lookAt turns towards the head.
    object.lookAt(this.headPos.x, object.position.y, this.headPos.z);
  }

  /** How far the head's heading is turned away from the panel, rad. */
  angleFromHead(head: Object3D): number {
    this.readHead(head);
    this.toPanel.copy(this.object.position).sub(this.headPos);
    this.toPanel.y = 0;
    if (this.toPanel.lengthSq() < 1e-6) {
      return 0;
    }
    return this.toPanel.normalize().angleTo(this.forward);
  }

  private readHead(head: Object3D): void {
    head.updateWorldMatrix(true, false);
    head.matrixWorld.decompose(this.headPos, this.headQuat, this.scale);
    this.forward.set(0, 0, -1).applyQuaternion(this.headQuat);
    this.forward.y = 0;
    if (this.forward.lengthSq() < 1e-6) {
      this.forward.set(0, 0, -1);
    }
    this.forward.normalize();
  }
}
