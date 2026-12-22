import { IcosahedronGeometry, InstancedBufferAttribute, InstancedMesh, MeshStandardMaterial } from '@iwsdk/core';
import { PUFF_MAX } from '../sim/effects.js';

/**
 * The battle effects' puffs (F6.2, docs/effects.md): every puff of dust,
 * smoke, dirt, spray, fire and every spark is one instance of a low-poly
 * ball, all of them one instanced mesh, one draw call. EffectsSystem poses
 * each (its place, size and turn), colours it (`instanceColor`) and sets
 * `puffLook`: how solid it is now, how much it glows, and its own grain.
 *
 * Soft like the smoke screen's puffs (src/scene-assets/smoke.scene-asset.ts):
 * each ball's rim breaks up into a ragged fringe, and it thins as it ages,
 * by alpha-to-coverage, the headset's own anti-aliasing samples standing in
 * for transparency. The material stays opaque (no blending, no sorting, it
 * writes depth). A glowing puff (fire, a spark) adds its colour as its own
 * light, so it shows at night and through the fog.
 */

/** Icosahedron detail for a puff: 80 faces. */
export const PUFF_DETAIL = 1;

/** Rim fade, by how square to the eye a ball's surface is (1 facing it, 0 edge on): clear below `clear`, solid above `solid`, ± half `grain` of ragged noise. */
export const PUFF_EDGE = { clear: 0.08, solid: 0.6, grain: 0.45 } as const;

const VERTEX_PARS = /* glsl */ `
attribute vec3 puffLook;
varying vec3 vPuffLook;
varying vec3 vPuffNormal;
varying vec3 vPuffView;
varying vec3 vPuffLocal;
`;
const VERTEX = /* glsl */ `
vPuffLook = puffLook;
vPuffNormal = normalize(normalMatrix * mat3(instanceMatrix) * position);
vPuffView = -mvPosition.xyz;
vPuffLocal = position + puffLook.z * 17.0;
`;
const FRAGMENT_PARS = /* glsl */ `
varying vec3 vPuffLook;
varying vec3 vPuffNormal;
varying vec3 vPuffView;
varying vec3 vPuffLocal;
float puffHash(vec3 p) {
  return fract(sin(dot(p, vec3(12.9898, 78.233, 37.719))) * 43758.5453);
}
float puffNoise(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(mix(puffHash(i), puffHash(i + vec3(1, 0, 0)), f.x), mix(puffHash(i + vec3(0, 1, 0)), puffHash(i + vec3(1, 1, 0)), f.x), f.y),
    mix(mix(puffHash(i + vec3(0, 0, 1)), puffHash(i + vec3(1, 0, 1)), f.x), mix(puffHash(i + vec3(0, 1, 1)), puffHash(i + vec3(1, 1, 1)), f.x), f.y),
    f.z);
}
`;
/** Square on to the eye a ball is solid; towards its rim it thins to nothing, ragged by a grain fixed in the ball; all of it thinned by its age. */
const FRAGMENT = /* glsl */ `
float puffFacing = abs(dot(normalize(vPuffNormal), normalize(vPuffView)));
float puffGrain = 0.65 * puffNoise(vPuffLocal * 2.5) + 0.35 * puffNoise(vPuffLocal * 6.0);
float puffRim = smoothstep(${PUFF_EDGE.clear.toFixed(2)}, ${PUFF_EDGE.solid.toFixed(2)}, puffFacing + (puffGrain - 0.5) * ${PUFF_EDGE.grain.toFixed(2)});
diffuseColor.a = puffRim * vPuffLook.x;
`;
const GLOW = /* glsl */ `
totalEmissiveRadiance += diffuseColor.rgb * vPuffLook.y;
`;

/** The puffs' material: lit by the sun and sky like the ground, so dust and smoke sit in the scene. */
export function createPuffMaterial(): MeshStandardMaterial {
  const material = new MeshStandardMaterial({
    color: 0xffffff,
    roughness: 1,
    metalness: 0,
    flatShading: true,
    alphaToCoverage: true,
  });
  material.name = 'Puffs';
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${VERTEX_PARS}`)
      .replace('#include <project_vertex>', `#include <project_vertex>\n${VERTEX}`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${FRAGMENT_PARS}`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\n${GLOW}`)
      .replace('#include <opaque_fragment>', `${FRAGMENT}\n#include <opaque_fragment>`);
  };
  material.customProgramCacheKey = () => 'puffs';
  return material;
}

/** One unit ball, the puffs' shape. */
export function createPuffGeometry(): IcosahedronGeometry {
  return new IcosahedronGeometry(1, PUFF_DETAIL);
}

/** The puffs' instanced mesh: PUFF_MAX balls, none drawn until EffectsSystem lays some. */
export function createPuffs(): InstancedMesh {
  const mesh = new InstancedMesh(createPuffGeometry(), createPuffMaterial(), PUFF_MAX);
  mesh.name = 'Puffs';
  mesh.count = 0;
  // Its puffs move every frame and fly far apart: never culled as one.
  mesh.frustumCulled = false;
  // Colours and looks per puff, written by EffectsSystem.
  mesh.instanceColor = new InstancedBufferAttribute(new Float32Array(PUFF_MAX * 3), 3);
  mesh.geometry.setAttribute('puffLook', new InstancedBufferAttribute(new Float32Array(PUFF_MAX * 3), 3));
  return mesh;
}
