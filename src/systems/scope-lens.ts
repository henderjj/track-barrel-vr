import {
  BufferAttribute,
  BufferGeometry,
  type Camera,
  LinearFilter,
  type Material,
  Matrix4,
  type Mesh,
  Object3D,
  Quaternion,
  type Scene,
  ShaderMaterial,
  SRGBColorSpace,
  type Texture,
  Vector2,
  Vector3,
  WebGLRenderTarget,
  type WebGLRenderer,
} from '@iwsdk/core';
import type { GpuTimer } from '../perf/gpu-timer.js';
import { MARK_LAYERS, type MarkPlace } from '../sim/hull-direction.js';
import { type InsideTest, outsideTriangles } from '../sim/lens-cull.js';
import { HALF_IPD, lensSetback, sightOpen } from '../sim/sight.js';

/**
 * A magnified lens that shows a second camera's picture as an image at
 * infinity (spike S1's renderer, docs/spikes/s1-sight-render.md), shared by
 * the gunsight (F1.9) and the driver's periscope (F1.6). The owner makes a
 * render target, a lens mesh with this material, and a camera; while an eye
 * is at the lens (`eyesAtLens`) it renders the camera into the target
 * (`renderScope`) and the lens shows it.
 */

/** What a lens shows and how. */
export interface LensOptions {
  /** How much bigger things look through it. */
  magnification: number;
  /** Half the true field across and up, radians: the camera's picture covers it. */
  halfFieldX: number;
  halfFieldY: number;
  /** Ink drawn over the picture (its alpha is the ink), or null for none. */
  reticle: Texture | null;
  /** The field stop's shape: round (a gunsight's) or a rectangle (a periscope's window). */
  stop: 'round' | 'rectangle';
  /**
   * The hull direction mark (F2.4, src/sim/hull-direction.ts) drawn over the
   * picture, or none: its texture (MARK_LAYERS square layers side by side)
   * and where it sits. Turn it with `setMarkTurn`, hide it with `showMark`.
   */
  mark?: { texture: Texture; place: MarkPlace } | null;
}

/** A render target for a lens's picture, `width` × `height` texels, with `samples`× multisampling. */
export function createScopeTarget(width: number, height: number, samples = 4): WebGLRenderTarget {
  const target = new WebGLRenderTarget(width, height, { samples, minFilter: LinearFilter, magFilter: LinearFilter });
  target.texture.colorSpace = SRGBColorSpace;
  target.texture.generateMipmaps = false;
  return target;
}

/** Change a lens's magnification (its picture's true field stays). */
export function setLensMagnification(material: ShaderMaterial, magnification: number): void {
  material.uniforms.uMagnification.value = magnification;
}

/**
 * Turn the hull direction mark's drawings (F2.4): the hull by `hull` and the
 * gun by `gun`, radians anticlockwise (src/sim/hull-direction.ts, hullTurn
 * and gunTurn). No allocation: call it every frame.
 */
export function setMarkTurn(material: ShaderMaterial, hull: number, gun: number): void {
  (material.uniforms.uMarkTurn.value as Vector2).set(hull, gun);
}

/** Show or hide the hull direction mark (the Hull outline setting). */
export function showMark(material: ShaderMaterial, shown: boolean): void {
  material.uniforms.uMarkShown.value = shown ? 1 : 0;
}

/** The hull direction mark's turns as the shader draws them (hull, gun), radians, and whether it is shown: for the tests. */
export function markDrawn(material: ShaderMaterial): { hull: number; gun: number; shown: boolean } {
  const turn = material.uniforms.uMarkTurn.value as Vector2;
  return { hull: turn.x, gun: turn.y, shown: material.uniforms.uMarkShown.value > 0.5 };
}

/**
 * Tell the lens's shader which eye is being drawn where each eye is drawn
 * in a pass of its own (no multiview), so it can be shown to one eye only.
 */
export function watchLensView(lens: Mesh, material: ShaderMaterial): void {
  const uniforms = material.uniforms;
  lens.onBeforeRender = (renderer, _scene, camera) => {
    const xr = renderer.xr;
    uniforms.uView.value = !xr.isPresenting ? -1 : camera === xr.getCamera().cameras[1] ? 1 : 0;
  };
}

// Scratch for LensPlacer, made once.
const headAt = new Vector3();
const headQuat = new Quaternion();
const right = new Vector3();
const restInverse = new Matrix4();

/**
 * Places a lens each frame for the eyes looking into it, and says whether
 * one of them is at it. The headset draws nothing closer than its 5 cm
 * near plane, and a seat's head box can let the head get closer than that
 * to the lens, which then vanished: the eye looked straight past it. So
 * with an eye close, the lens moves back along its axis to stay
 * LENS_MIN_GAP from the nearer eye (src/sim/sight.ts, lensSetback), drawn
 * over the eyepiece parts it is then behind. Its picture is at infinity, so
 * it looks the same.
 */
export class LensPlacer {
  /** The lens's middle and its inverse world matrix, as placed this frame. */
  readonly lensAt = new Vector3();
  readonly worldToLens = new Matrix4();
  /** How far the lens has moved back from where it rests, m. */
  setback = 0;
  private readonly rest: Vector3;
  /** Each eye (left, right) in the frame of the lens at rest: +Z towards the eye. */
  private readonly eyes = [new Vector3(), new Vector3()] as const;
  /** The way the head looks, a unit vector in the frame of the lens at rest. */
  private readonly look = new Vector3();

  /** `lens` rests where it is now in its parent. */
  constructor(
    private readonly lens: Mesh,
    private readonly material: ShaderMaterial,
  ) {
    this.rest = lens.position.clone();
  }

  /** Find the eyes from `head`, move the lens back from the nearer of those in `mask` (1 left, 2 right) if need be, and tell the shader. */
  update(head: Object3D, mask: number): void {
    const lens = this.lens;
    lens.position.copy(this.rest);
    lens.updateWorldMatrix(true, false);
    restInverse.copy(lens.matrixWorld).invert();
    head.getWorldPosition(headAt);
    head.getWorldQuaternion(headQuat);
    right.set(1, 0, 0).applyQuaternion(headQuat);
    this.look.set(0, 0, -1).applyQuaternion(headQuat).transformDirection(restInverse);
    let nearest = Infinity;
    this.eyes.forEach((eye, i) => {
      eye
        .copy(headAt)
        .addScaledVector(right, (i === 0 ? -1 : 1) * HALF_IPD)
        .applyMatrix4(restInverse);
      if ((mask & (1 << i)) !== 0 && Math.hypot(eye.x, eye.y) < 0.1) nearest = Math.min(nearest, eye.z);
    });
    this.setback = lensSetback(nearest);
    if (this.setback > 0) {
      lens.translateZ(-this.setback);
      lens.updateWorldMatrix(false, false);
    }
    this.material.depthTest = this.setback === 0;
    lens.renderOrder = this.setback === 0 ? 0 : 10;
    lens.getWorldPosition(this.lensAt);
    this.worldToLens.copy(lens.matrixWorld).invert();
    this.material.uniforms.uWorldToLens.value.copy(this.worldToLens);
  }

  /**
   * Whether one of the eyes in `mask` is at the lens, measured from where it
   * rests, with its hysteresis: nearer when looking into it (src/sim/sight.ts,
   * sightOpen). Call after `update`.
   */
  eyesAt(mask: number, wasOpen: boolean): boolean {
    let open = false;
    this.eyes.forEach((eye, i) => {
      if ((mask & (1 << i)) === 0) return;
      const distance = eye.length();
      // The cosine of the angle between the way the head looks and the line from this eye to the lens's middle (-eye).
      const aim = distance > 1e-6 ? -eye.dot(this.look) / distance : 1;
      open ||= sightOpen(wasOpen, distance, eye.z, aim);
    });
    return open;
  }

  /** How far the nearer of the eyes in `mask` is from the lens's middle at rest, m. Call after `update`. */
  eyeDistance(mask: number): number {
    let nearest = Infinity;
    this.eyes.forEach((eye, i) => {
      if ((mask & (1 << i)) !== 0) nearest = Math.min(nearest, eye.length());
    });
    return nearest;
  }

  /** Where the lens rests, world space. */
  restAt(out: Vector3): Vector3 {
    const parent = this.lens.parent;
    out.copy(this.rest);
    return parent ? parent.localToWorld(out) : out;
  }
}

/**
 * Lens pictures waiting to be drawn this frame. A lens's system asks with
 * `drawWithFrame` in its update; the pictures are drawn at the start of the
 * frame's own render, once three.js has brought every object's place up to
 * date, so drawing them doesn't work the whole scene's matrices out again
 * (a third of a picture's main-thread time before, 2026-12-22) and they show
 * everything where this frame puts it.
 */
const waiting = new Set<() => void>();
let hooked: Scene | null = null;
let drawing = false;
const drawOne = (draw: () => void): void => draw();

/** Draw a lens picture (`draw` calls `renderScope`) at the start of this frame's render of `scene`. Pass the same function each frame. */
export function drawWithFrame(scene: Scene, draw: () => void): void {
  if (hooked !== scene) hookFrame(scene);
  // Still waiting from the last update: no frame was drawn since (IWSDK's on-demand render mode, as the headless
  // test runtime runs, updates the systems without drawing). Draw it now, as it was before, so the picture keeps up.
  if (waiting.has(draw)) drawAlone(draw);
  else waiting.add(draw);
}

/** Draw a picture outside a frame, so the render of it doesn't draw the waiting ones (itself too) inside it. */
function drawAlone(draw: () => void): void {
  const was = drawing;
  drawing = true;
  try {
    draw();
  } finally {
    drawing = was;
  }
}

function hookFrame(scene: Scene): void {
  hooked = scene;
  const before = scene.onBeforeRender;
  scene.onBeforeRender = function (...args) {
    before.apply(this, args);
    // A lens picture is itself a render of the scene: it comes through here too and must not draw the others.
    if (drawing || waiting.size === 0) return;
    drawing = true;
    // render() has just updated the scene's matrices (unless the app turned that off): the pictures needn't.
    const update = scene.matrixWorldAutoUpdate;
    scene.matrixWorldAutoUpdate = false;
    try {
      waiting.forEach(drawOne);
    } finally {
      waiting.clear();
      scene.matrixWorldAutoUpdate = update;
      drawing = false;
    }
  };
}

/**
 * The lens pictures' own copies of the scene's materials. three.js keeps
 * one compiled shader per material at a time, and a lens picture needs other
 * ones than the headset's view (no multiview, no tone mapping, its own colour
 * space), so drawing both with one material swapped every material's shader
 * twice a frame, working out its settings and re-sending its uniforms each
 * time: a third of a picture's main-thread time (2026-12-22). A copy is a
 * Proxy: it reads everything from the material, so it always matches it, but
 * three.js files it as a material of its own, with its own compiled shader
 * that stays put.
 */
const twins = new WeakMap<Material, Material>();
const handler: ProxyHandler<Material> = {};

function twinOf(material: Material): Material {
  let twin = twins.get(material);
  if (twin === undefined) {
    const made = new Proxy(material, handler);
    twin = made;
    twins.set(material, made);
    // Disposing the material lets three.js free the copy's shader too: its dispose listeners are the material's.
    const onDispose = (event: { target: unknown }): void => {
      if (event.target !== material) return;
      material.removeEventListener('dispose', onDispose);
      twins.delete(material);
      made.dispatchEvent({ type: 'dispose' });
    };
    material.addEventListener('dispose', onDispose);
  }
  return twin;
}

/** The renderer's own draw call, and the same with each material's copy, swapped in while a lens picture draws. */
type DrawDirect = WebGLRenderer['renderBufferDirect'];
const directs = new WeakMap<WebGLRenderer, { own: DrawDirect; twin: DrawDirect }>();

function directsOf(renderer: WebGLRenderer): { own: DrawDirect; twin: DrawDirect } {
  let d = directs.get(renderer);
  if (d === undefined) {
    const own = renderer.renderBufferDirect;
    const twin: DrawDirect = (camera, scene, geometry, material, object, group) =>
      own.call(renderer, camera, scene, geometry, twinOf(material), object, group);
    d = { own, twin };
    directs.set(renderer, d);
  }
  return d;
}

/**
 * Compile the shaders the lens pictures draw `scene` with, for any lens
 * (they share them: no multiview, no tone mapping), so the first look
 * through one doesn't wait for them (John, 2026-12-22: a delay the first
 * time through the periscope). three.js keeps compiled shaders by their
 * settings, so the lens's copies of the materials (`twinOf`) find these
 * ready; the materials themselves go back to the headset's at the next
 * frame. Call it when the scene's ground changes, while the view is
 * covered, as IWSDK warms the headset's shaders for a level.
 *
 * Only what is shown now is compiled: `renderer.compile` alone takes every
 * mesh in the scene, hidden ones too (menus, test rigs, other seats' things),
 * which made 33 shaders where a look through the sight needs 8.
 */
export function warmLensShaders(renderer: WebGLRenderer, scene: Scene, camera: Camera, target: WebGLRenderTarget): void {
  readyLensGeometries();
  scene.traverseVisible(collectShown);
  const xrEnabled = renderer.xr.enabled;
  const previous = renderer.getRenderTarget();
  renderer.xr.enabled = false;
  renderer.setRenderTarget(target);
  try {
    // The stand-in hands compile() the shown meshes; the scene's lights still come from `scene`.
    renderer.compile(shownMeshes, camera, scene);
  } finally {
    renderer.setRenderTarget(previous);
    renderer.xr.enabled = xrEnabled;
    shown.length = 0;
  }
}

/** The meshes `warmLensShaders` compiles, gathered by `collectShown`. */
const shown: Object3D[] = [];
function collectShown(object: Object3D): void {
  const drawn = object as Partial<Mesh> & { isPoints?: boolean; isLine?: boolean };
  if (drawn.isMesh === true || drawn.isPoints === true || drawn.isLine === true) shown.push(object);
}
/** Stands in for the scene in `renderer.compile`, which walks it with traverse() (materials) and traverseVisible() (lights, taken from the scene instead). */
const shownMeshes = new Object3D();
shownMeshes.traverse = (callback: (object: Object3D) => void): void => {
  for (const object of shown) callback(object);
};
shownMeshes.traverseVisible = (): void => {};

/** A mesh the lens pictures draw with only its triangles not wholly `inside` (`drawOutsideOnly`), and the geometry it had before a picture. */
interface OutsideOnly {
  mesh: Mesh;
  inside: InsideTest;
  /** Whether its insides are out of every lens's sight now (not while a hatch above them is open). */
  hidden: () => boolean;
  drawn: BufferGeometry | null;
  /** The picture whose render swapped in the lens's geometry, which puts it back. */
  swappedBy: WebGLRenderTarget | null;
  /** The geometry it had while `showLensCull` shows the lens's in the main view too, else null. */
  held: BufferGeometry | null;
}
const outsideOnly: OutsideOnly[] = [];
/** Each drawn geometry's copy for the lenses: the same attributes (the same GPU buffers), an index of only the triangles a lens can see. */
const lensGeometries = new WeakMap<BufferGeometry, BufferGeometry>();

/**
 * Draw `mesh` in the lens pictures with only its triangles not wholly
 * `inside` (src/sim/lens-cull.ts): the cabin's insides, which no lens sees
 * but the GPU would still shade (docs/gunsight.md "Less for the GPU"),
 * while `hidden()` says so: with the driver's hatch open, the driver's
 * periscope looking back sees down through it into the hull.
 */
export function drawOutsideOnly(mesh: Mesh, inside: InsideTest, hidden: () => boolean): void {
  if (!outsideOnly.some((o) => o.mesh === mesh)) outsideOnly.push({ mesh, inside, hidden, drawn: null, swappedBy: null, held: null });
}

/**
 * The geometry the lenses draw `mesh` with, made the first time for each
 * geometry it has (the cabin bake swaps in its own once loaded): its
 * attributes and only the triangles not wholly `inside`.
 */
export function lensGeometryOf(mesh: Mesh, inside: InsideTest): BufferGeometry {
  const source = mesh.geometry;
  let lens = lensGeometries.get(source);
  if (lens) return lens;
  const position = source.getAttribute('position');
  if (!(position instanceof BufferAttribute) || position.itemSize !== 3) return source;
  const made = new BufferGeometry();
  for (const name of Object.keys(source.attributes)) made.setAttribute(name, source.getAttribute(name));
  made.setIndex(new BufferAttribute(outsideTriangles(position.array, source.index?.array ?? null, inside), 1));
  if (!source.boundingSphere) source.computeBoundingSphere();
  if (!source.boundingBox) source.computeBoundingBox();
  made.boundingSphere = source.boundingSphere;
  made.boundingBox = source.boundingBox;
  // Its attributes are the source's, so it goes only with it.
  source.addEventListener('dispose', () => made.dispose());
  lensGeometries.set(source, made);
  lens = made;
  return lens;
}

/** Each `drawOutsideOnly` mesh: its name, its triangles and how many of them the lenses draw (the test hook, `__sight.lensCull()`). */
export function lensCull(): { name: string; triangles: number; drawn: number }[] {
  return outsideOnly.map((o) => {
    const g = o.mesh.geometry;
    const triangles = (g.index ? g.index.count : g.getAttribute('position').count) / 3;
    return { name: o.mesh.name, triangles, drawn: (lensGeometryOf(o.mesh, o.inside).index?.count ?? 3 * triangles) / 3 };
  });
}

/** Draw the `drawOutsideOnly` meshes as the lenses would now in every view (`shown`), or as they were (the test hook, to compare pictures). */
export function showLensCull(shown: boolean): void {
  for (const o of outsideOnly) {
    if (shown && !o.held && o.hidden()) {
      o.held = o.mesh.geometry;
      o.mesh.geometry = lensGeometryOf(o.mesh, o.inside);
    } else if (!shown && o.held) {
      o.mesh.geometry = o.held;
      o.held = null;
    }
  }
}

/** Ready each `drawOutsideOnly` mesh's lens geometry ahead of a picture (with `warmLensShaders`). */
function readyLensGeometries(): void {
  for (const o of outsideOnly) lensGeometryOf(o.mesh, o.inside);
}

/**
 * Render `camera`'s view of `scene` into `target`, with `hidden` left out
 * (the lens itself, and whatever the camera sits inside), and put the
 * renderer back as it was. Returns the render call's main-thread time, ms.
 */
export function renderScope(
  renderer: WebGLRenderer,
  scene: Scene,
  camera: Camera,
  target: WebGLRenderTarget,
  hidden: readonly (Object3D | null)[],
  gpu: GpuTimer | null,
): number {
  const xrEnabled = renderer.xr.enabled;
  const previous = renderer.getRenderTarget();
  // With XR on, render() would swap our camera for the headset's.
  renderer.xr.enabled = false;
  for (const o of hidden) if (o) o.visible = false;
  renderer.setRenderTarget(target);
  const direct = directsOf(renderer);
  renderer.renderBufferDirect = direct.twin;
  const start = performance.now();
  gpu?.begin();
  for (const o of outsideOnly) {
    // Not twice: a picture drawn inside another's render would put back the lens's geometry as the mesh's own.
    if (o.drawn || !o.hidden()) continue;
    o.drawn = o.mesh.geometry;
    o.mesh.geometry = lensGeometryOf(o.mesh, o.inside);
    o.swappedBy = target;
  }
  try {
    renderer.render(scene, camera);
  } finally {
    renderer.renderBufferDirect = direct.own;
    for (const o of outsideOnly) {
      if (o.swappedBy !== target || !o.drawn) continue;
      o.mesh.geometry = o.drawn;
      o.drawn = null;
      o.swappedBy = null;
    }
  }
  gpu?.end();
  const cpu = performance.now() - start;
  renderer.setRenderTarget(previous);
  renderer.xr.enabled = xrEnabled;
  for (const o of hidden) if (o) o.visible = true;
  return cpu;
}

/**
 * The reticle's ink, shared by every lens: near black by day, lit dim red at
 * night (the weather's, F5.11: src/sim/weather.ts), linear RGB.
 */
const lensInk = { value: new Vector3(0.01, 0.01, 0.01) };

/** Draw every lens's reticle in `rgb` (linear). */
export function setReticleInk(rgb: readonly [number, number, number]): void {
  lensInk.value.set(rgb[0], rgb[1], rgb[2]);
}

/** The reticle's ink as drawn now, for the test hook. */
export function reticleInk(): number[] {
  return lensInk.value.toArray();
}

/**
 * The lens: shows the camera's picture as an image at infinity
 * (src/sim/sight.ts, fieldPoint, does the same sums), the reticle over it,
 * the hull direction mark if it has one, a soft field stop at the edge, and
 * dark glass while it is closed or for an eye it isn't shown to.
 */
export function createLensMaterial(target: WebGLRenderTarget, options: LensOptions): ShaderMaterial {
  const mark = options.mark ?? null;
  const defines: Record<string, number> = {};
  if (options.reticle) defines.RETICLE = 1;
  if (mark) defines.HULL_MARK = 1;
  return new ShaderMaterial({
    name: 'ScopeLens',
    defines,
    uniforms: {
      uScene: { value: target.texture },
      uReticle: { value: options.reticle },
      uInk: lensInk,
      uWorldToLens: { value: new Matrix4() },
      uMagnification: { value: options.magnification },
      uTanHalf: { value: new Vector2(Math.tan(options.halfFieldX), Math.tan(options.halfFieldY)) },
      uRect: { value: options.stop === 'rectangle' ? 1 : 0 },
      uOpen: { value: 0 },
      uEyes: { value: 3 },
      uView: { value: -1 },
      uMark: { value: mark?.texture ?? null },
      uMarkAt: { value: new Vector2(mark?.place.at[0] ?? 0, mark?.place.at[1] ?? 0) },
      uMarkRadius: { value: mark?.place.radius ?? 1 },
      uMarkTurn: { value: new Vector2() },
      uMarkShown: { value: mark ? 1 : 0 },
    },
    vertexShader: /* glsl */ `
      uniform mat4 uWorldToLens;
      varying vec3 vRay;
      void main() {
        // This view's eye, from its view matrix (one per eye under multiview).
        vec3 eye = -transpose(mat3(viewMatrix)) * viewMatrix[3].xyz;
        vec3 eyeLocal = (uWorldToLens * vec4(eye, 1.0)).xyz;
        vRay = position - eyeLocal;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uScene;
      uniform sampler2D uReticle;
      uniform vec3 uInk;
      uniform float uMagnification;
      uniform vec2 uTanHalf;
      uniform float uRect;
      uniform float uOpen;
      uniform int uEyes;
      uniform int uView;
      uniform sampler2D uMark;
      uniform vec2 uMarkAt;
      uniform float uMarkRadius;
      uniform vec2 uMarkTurn;
      uniform float uMarkShown;
      varying vec3 vRay;
      // The hull direction mark's square for a layer at mark point q, drawn turned anticlockwise by turn (src/sim/hull-direction.ts, markUv).
      vec2 markUv(vec2 q, float turn, float layer) {
        float c = cos(turn);
        float s = sin(turn);
        vec2 r = vec2(q.x * c + q.y * s, -q.x * s + q.y * c);
        return vec2((r.x * 0.5 + 0.5 + layer) / ${MARK_LAYERS.toFixed(1)}, r.y * 0.5 + 0.5);
      }
      void main() {
        vec3 d = normalize(vRay);
        float apparent = acos(clamp(-d.z, -1.0, 1.0));
        float across = length(d.xy);
        vec2 dir = across > 1e-6 ? d.xy / across : vec2(0.0);
        vec2 p = dir * tan(min(apparent / uMagnification, 1.5)) / uTanHalf;
        vec2 uv = p * 0.5 + 0.5;
        vec3 scene = texture2D(uScene, uv).rgb;
        #ifdef RETICLE
          float ink = texture2D(uReticle, uv).a;
        #else
          float ink = 0.0;
        #endif
        float edge = uRect > 0.5 ? max(abs(p.x), abs(p.y)) : length(p);
        vec3 inked = mix(scene, uInk, ink);
        #ifdef HULL_MARK
          // Mark space: its middle at the origin, 1 at its edge, round in the eye (src/sim/hull-direction.ts, fieldToMark).
          vec2 q = (p - uMarkAt) * uTanHalf / uMarkRadius;
          float inMark = (1.0 - smoothstep(0.97, 1.0, length(q))) * uMarkShown;
          vec4 face = texture2D(uMark, markUv(q, 0.0, 0.0));
          vec4 hull = texture2D(uMark, markUv(q, uMarkTurn.x, 1.0));
          vec4 gun = texture2D(uMark, markUv(q, uMarkTurn.y, 2.0));
          vec3 mark = mix(mix(face.rgb, hull.rgb, hull.a), gun.rgb, gun.a);
          inked = mix(inked, mark, max(face.a, max(hull.a, gun.a)) * inMark);
        #endif
        vec3 picture = inked * smoothstep(1.0, 0.94, edge);
        #ifdef VIEW_ID
          int view = int(VIEW_ID);
        #else
          int view = uView;
        #endif
        bool shown = uOpen > 0.5 && (view < 0 || (uEyes & (1 << view)) != 0);
        vec3 glass = vec3(0.012, 0.02, 0.026) + 0.04 * pow(1.0 - abs(d.z), 3.0);
        gl_FragColor = vec4(shown ? picture : glass, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
}
