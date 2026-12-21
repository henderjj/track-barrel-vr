/**
 * Cuts the world's things away inside the crew's tank (src/sim/hull-inside.ts,
 * docs/hull-inside.md): a flag's mast, a sign's post, smoke or another tank
 * the tank drives into stops at the armour instead of showing in the cabin.
 *
 * `hideInsideHull(object)` patches every material under `object` once: its
 * vertex shader passes the scene-space position on (the tank stays at the
 * origin, so scene space is hull space), and its fragment shader drops a
 * fragment inside the hull or the turret. The turret's turn is one uniform
 * shared by all of them, set by `setHullTurretYaw` as the turret turns.
 * Only the things placed on the ground are patched: never the tank's own
 * models, nor the ground itself (a discard costs the GPU its early depth
 * test, which matters only for small things).
 */

import type { Camera, Material, Object3D, Scene, WebGLRenderer } from '@iwsdk/core';
import { BufferAttribute, BufferGeometry, Mesh, MeshLambertMaterial, Vector2 } from '@iwsdk/core';
import { hullInsideGlsl, insideHull } from '../sim/hull-inside.js';

/** The turret's turn as (cos, sin), shared by every patched material. */
const turn = { value: new Vector2(1, 0) };
const patched = new WeakSet<Material>();
const GLSL = hullInsideGlsl();
const CACHE_KEY = 'hull-inside';

/** The turret has turned to `yaw` (seating.turretYaw): the cut's turret part turns with it. */
export function setHullTurretYaw(yaw: number): void {
  turn.value.set(Math.cos(yaw), Math.sin(yaw));
}

/** The turret's turn the cut uses, as (cos, sin): for the tests. */
export function hullTurretTurn(): readonly [number, number] {
  return [turn.value.x, turn.value.y];
}

/** Whether `material` is cut inside the hull. */
export function hiddenInsideHull(material: Material): boolean {
  return patched.has(material);
}

/** Cut every material under `root` away inside the crew's tank (once each). */
export function hideInsideHull(root: Object3D): void {
  root.traverse((o) => {
    const m = (o as { material?: Material | Material[] }).material;
    if (m == null) return;
    if (Array.isArray(m)) for (const one of m) patch(one);
    else patch(m);
  });
}

function patch(material: Material): void {
  if (patched.has(material)) return;
  patched.add(material);
  const before = material.onBeforeCompile;
  const key = material.customProgramCacheKey;
  material.onBeforeCompile = (shader, renderer) => {
    before.call(material, shader, renderer);
    shader.uniforms.uHullTurn = turn;
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vHullPos;').replace(
      '#include <project_vertex>',
      `#include <project_vertex>
  vec4 hullPos = vec4( transformed, 1.0 );
  #ifdef USE_BATCHING
    hullPos = batchingMatrix * hullPos;
  #endif
  #ifdef USE_INSTANCING
    hullPos = instanceMatrix * hullPos;
  #endif
  vHullPos = ( modelMatrix * hullPos ).xyz;`,
    );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vHullPos;\nuniform vec2 uHullTurn;\n${GLSL}`)
      .replace(
        '#include <clipping_planes_fragment>',
        'if ( hullInside( vHullPos, uHullTurn ) ) discard;\n#include <clipping_planes_fragment>',
      );
  };
  material.customProgramCacheKey = () => `${key.call(material)}|${CACHE_KEY}`;
  material.needsUpdate = true;
}

/**
 * The tests' handle, `window.__hullClip`: the turret's turn the cut uses,
 * whether a hull-space point is cut, and `compiles()`, which builds a
 * patched material's program on this page's GPU and says whether it links.
 */
export function hullClipHook(renderer: WebGLRenderer, camera: Camera, scene: Scene) {
  return {
    turn: () => hullTurretTurn(),
    inside: (x: number, y: number, z: number) => insideHull(x, y, z, Math.atan2(turn.value.y, turn.value.x)),
    compiles(): boolean {
      const geometry = new BufferGeometry();
      geometry.setAttribute('position', new BufferAttribute(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]), 3));
      const material = new MeshLambertMaterial({ vertexColors: true });
      const mesh = new Mesh(geometry, material);
      hideInsideHull(mesh);
      const before = renderer.info.programs?.length ?? 0;
      // Compiled for the world's scene and its lights, though not in it.
      renderer.compile(mesh, camera, scene);
      const programs = renderer.info.programs ?? [];
      const ours = programs.filter((p) => String((p as { cacheKey?: string }).cacheKey).includes(CACHE_KEY));
      // A program is checked for errors on its first use (Three.js's onFirstUse): fetching its uniforms is one.
      const ok =
        ours.length > 0 &&
        ours.every((p) => {
          const program = p as { getUniforms?: () => unknown; diagnostics?: { runnable: boolean } };
          program.getUniforms?.();
          return program.diagnostics?.runnable !== false;
        });
      geometry.dispose();
      material.dispose();
      return ok && programs.length >= before;
    },
  };
}
