import { BufferAttribute, type BufferGeometry, type Material, MeshStandardMaterial, Vector3, Vector4 } from '@iwsdk/core';
import { BAKE_CHANNELS, type BakeFrame, bakeSlot } from '../sim/cabin-bake.js';
import { GLACIS, HULL, TURRET } from '../sim/cabin.js';
import {
  ambientScale,
  BAKE_SKY_AMBIENT,
  BAKE_SKY_DIRECT,
  type CabinLook,
  cabinLook,
  FLOOR_SHADE,
  FLOOR_SHADE_HEIGHT,
  INTERIOR_AMBIENT,
  INTERIOR_LIGHTS,
  lightScale,
  TURRET_INSIDE,
  turretToHull,
  WRAP,
} from '../sim/interior.js';

/**
 * The cabin's lighting in the shader (docs/interior.md): a material given
 * `litInside` darkens the sky's image-based light wherever its surface is
 * inside the hull or the turret, and adds the pools of light from the open
 * hatches, the vision slit and the dome lamps, the sum in
 * src/sim/interior.ts (`interiorLight`). Outside the cabin it is drawn as
 * before. No real-time lights, no shadows: a few multiplies a pixel.
 *
 * Positions are taken in world space, which is hull space: the tank stays
 * at the origin and the world moves round it (plan decision 4). The turret
 * lights and the turret's inside turn with `setInteriorTurret`, which
 * CabinLightSystem calls each frame.
 */

const N = INTERIOR_LIGHTS.length;

/** Shared by every material given `litInside`, so one update reaches them all. */
export const interiorUniforms = {
  cabinOn: { value: 1 },
  cabinYaw: { value: 0 },
  cabinAmbient: { value: new Vector3(...INTERIOR_AMBIENT) },
  /** Each light's hull-space position, and in w its cone (0 for none). */
  cabinLightAt: { value: INTERIOR_LIGHTS.map(() => new Vector4()) },
  /** Each light's colour times strength, and its range in w. */
  cabinLightColor: { value: INTERIOR_LIGHTS.map((l) => new Vector4(l.color[0], l.color[1], l.color[2], l.range)) },
  /** 1 draws the baked shading (docs/cabin-bake.md), 0 draws as without it, for comparing. */
  cabinBakeOn: { value: 1 },
};

const turned: [number, number, number] = [0, 0, 0];

/** Turn the turret's lights and inside to `yaw` (rad, as src/sim/cabin.ts). Allocation-free. */
export function setInteriorTurret(yaw: number): void {
  interiorUniforms.cabinYaw.value = yaw;
  INTERIOR_LIGHTS.forEach((light, i) => {
    const at = light.frame === 'turret' ? turretToHull(light.at, yaw, turned) : light.at;
    interiorUniforms.cabinLightAt.value[i].set(at[0], at[1], at[2], light.cone);
  });
}
setInteriorTurret(0);

/** Light the cabin as `look` has it: its hatches open or shut, its ambient and lamps scaled (src/sim/interior.ts). */
export function setCabinLook(look: Readonly<CabinLook>): void {
  if (look !== cabinLook) Object.assign(cabinLook, look);
  const a = ambientScale(cabinLook);
  interiorUniforms.cabinAmbient.value.set(INTERIOR_AMBIENT[0] * a, INTERIOR_AMBIENT[1] * a, INTERIOR_AMBIENT[2] * a);
  INTERIOR_LIGHTS.forEach((light, i) => {
    const k = lightScale(light, cabinLook);
    interiorUniforms.cabinLightColor.value[i].set(light.color[0] * k, light.color[1] * k, light.color[2] * k, light.range);
  });
}

/** Draw the baked shading (docs/cabin-bake.md), or not, for comparing. */
export function setBakedShading(on: boolean): void {
  interiorUniforms.cabinBakeOn.value = on ? 1 : 0;
}

/** Turn the interior lighting on (1) or off (0, the sky's light everywhere, as before), for comparing. */
export function setInteriorLighting(on: boolean): void {
  interiorUniforms.cabinOn.value = on ? 1 : 0;
}

const f = (v: number) => v.toFixed(4);

const VERTEX_PARS = /* glsl */ `
varying vec3 vCabinWorld;
varying vec3 vCabinNormal;
#ifdef CABIN_FINISH
attribute vec2 finish;
varying vec2 vCabinFinish;
#endif
#ifdef CABIN_BAKE
attribute vec4 cabinBake;
varying vec4 vCabinBake;
#endif
`;
// After skinning, so a skinned glove is lit where it is drawn.
const VERTEX = /* glsl */ `
vCabinWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;
vCabinNormal = mat3(modelMatrix) * objectNormal;
#ifdef CABIN_FINISH
vCabinFinish = finish;
#endif
#ifdef CABIN_BAKE
vCabinBake = cabinBake;
#endif
`;

// Each vertex's finish (src/scene-assets/finish.ts): gloss off the material's roughness, and its metalness.
const FINISH_PARS = /* glsl */ `
#ifdef CABIN_FINISH
varying vec2 vCabinFinish;
#endif
`;
const ROUGHNESS = /* glsl */ `
#ifdef CABIN_FINISH
roughnessFactor = clamp(roughnessFactor - vCabinFinish.x, 0.05, 1.0);
#endif
`;
const METALNESS = /* glsl */ `
#ifdef CABIN_FINISH
metalnessFactor = max(metalnessFactor, vCabinFinish.y);
#endif
`;

const CHANNEL = ['x', 'y', 'z', 'w'];
/** Each baked light's channel in a mesh of `frame` (src/sim/cabin-bake.ts's bakeSlot). */
const visibilityCases = (frame: BakeFrame) =>
  INTERIOR_LIGHTS.map((light, i) => [i, bakeSlot(light, frame)] as const)
    .filter(([, slot]) => slot > 0)
    .map(([i, slot]) => `  if (i == ${i}) return b.${CHANNEL[slot]};`)
    .join('\n');

// The baked shading (docs/cabin-bake.md): the sky's light let in, and each baked light's visibility.
const BAKE_PARS = /* glsl */ `
uniform float cabinBakeOn;
#ifdef CABIN_BAKE
varying vec4 vCabinBake;
#endif
float cabinSky() {
#ifdef CABIN_BAKE
  return mix(1.0, vCabinBake.x, cabinBakeOn);
#else
  return 1.0;
#endif
}
float cabinVisibility(int i) {
#ifdef CABIN_BAKE
  vec4 b = mix(vec4(1.0), vCabinBake, cabinBakeOn);
#ifdef CABIN_BAKE_HULL
${visibilityCases('hull')}
#endif
#ifdef CABIN_BAKE_TURRET
${visibilityCases('turret')}
#endif
#endif
  return 1.0;
}
`;

const FRAGMENT_PARS = /* glsl */ `
uniform float cabinOn;
uniform float cabinYaw;
uniform vec3 cabinAmbient;
uniform vec4 cabinLightAt[${N}];
uniform vec4 cabinLightColor[${N}];
varying vec3 vCabinWorld;
varying vec3 vCabinNormal;

float cabinFrontAt(float y) {
  return y <= ${f(GLACIS.noseTop)} ? ${f(HULL.front)}
    : y >= ${f(GLACIS.hoodBottom)} ? ${f(GLACIS.face)}
    : ${f(HULL.front)} + (y - ${f(GLACIS.noseTop)}) * ${f((GLACIS.face - HULL.front) / (GLACIS.hoodBottom - GLACIS.noseTop))};
}

bool cabinInside(vec3 p) {
  if (abs(p.x) < ${f(HULL.halfWidth + 0.03)} && p.y > -0.03 && p.y < ${f(HULL.roof + 0.03)} && p.z > cabinFrontAt(p.y) - 0.03 && p.z < ${f(HULL.rear + 0.03)}) return true;
  float c = cos(cabinYaw);
  float s = sin(cabinYaw);
  float z = p.z - ${f(TURRET.z)};
  vec2 t = vec2(p.x * c - z * s, p.x * s + z * c);
  // The rounded box of src/sim/interior.ts's turretInsideDistance.
  vec3 q = max(vec3(abs(t.x), p.y, abs(t.y)) - vec3(${f(TURRET_INSIDE.halfWidth - TURRET_INSIDE.rounding)}, ${f(TURRET_INSIDE.roof - TURRET_INSIDE.rounding)}, ${f(TURRET_INSIDE.halfWidth - TURRET_INSIDE.rounding)}), 0.0);
  return p.y > ${f(TURRET_INSIDE.floor)} && length(q) < ${f(TURRET_INSIDE.rounding + 0.03)};
}

${BAKE_PARS}
vec3 cabinLight(vec3 p, vec3 n) {
  float low = mix(${f(FLOOR_SHADE)}, 1.0, smoothstep(0.0, ${f(FLOOR_SHADE_HEIGHT)}, p.y));
  float sky = cabinSky();
  vec3 light = cabinAmbient * low * (1.0 - ${f(BAKE_SKY_AMBIENT)} * (1.0 - sky));
  float contact = 1.0 - ${f(BAKE_SKY_DIRECT)} * (1.0 - sky);
  for (int i = 0; i < ${N}; i++) {
    vec3 d = cabinLightAt[i].xyz - p;
    float d2 = dot(d, d);
    float r = cabinLightColor[i].w;
    float inv = inversesqrt(d2);
    float facing = ${f(WRAP)} + ${f(1 - WRAP)} * max(dot(n, d) * inv, 0.0);
    float cone = cabinLightAt[i].w > 0.0 ? pow(max(d.y * inv, 0.0), cabinLightAt[i].w) : 1.0;
    light += cabinLightColor[i].rgb * facing * cone * contact * cabinVisibility(i) / (1.0 + d2 / (r * r));
  }
  return light;
}
`;
const FRAGMENT = /* glsl */ `
if (cabinOn > 0.5 && cabinInside(vCabinWorld)) {
  vec3 cabinLit = cabinLight(vCabinWorld, normalize(vCabinNormal));
  // The sun (docs/sun.md) casts no real-time shadow, so it would shine through the armour: none inside.
  reflectedLight.directDiffuse = vec3(0.0);
  reflectedLight.directSpecular = vec3(0.0);
#ifdef USE_ENVMAP
  // The cabin's light is its own: the sky's strength, turned down beside the sun, doesn't dim it.
  cabinLit /= max(envMapIntensity, 0.01);
#endif
  reflectedLight.indirectDiffuse *= cabinLit;
  reflectedLight.indirectSpecular *= cabinLit;
}
`;

/**
 * Tone mapping (F6.2, docs/effects.md#tone-mapping) everywhere but inside the
 * cabin: the cabin's own light was tuned by eye without it (John's default
 * look, PR #48, and the bake), so inside it draws as it always has, while
 * the hull's outside, the ground and everything else outside roll their
 * highlights off.
 */
const TONE = /* glsl */ `
#if defined( TONE_MAPPING )
if (!(cabinOn > 0.5 && cabinInside(vCabinWorld))) gl_FragColor.rgb = toneMapping( gl_FragColor.rgb );
#endif
`;

/**
 * Light `material` (a MeshStandardMaterial) as inside the tank where it is
 * inside the tank. With `finish`, each vertex's gloss and metalness come
 * from its geometry's `finish` attribute (mergeParts with a `finishOf`,
 * src/scene-assets/finish.ts), which every mesh drawn with it must have.
 * With `bake`, it draws the baked shading of a mesh fixed in that frame
 * (docs/cabin-bake.md) from its geometry's `cabinBake` attribute, which
 * every mesh drawn with it must have (`unbaked` gives one that changes
 * nothing). Returns it.
 */
export function litInside<M extends Material>(material: M, options: { finish?: boolean; bake?: BakeFrame } = {}): M {
  if (!(material instanceof MeshStandardMaterial)) return material;
  const finish = options.finish === true;
  const bake = options.bake;
  const defines: Record<string, unknown> = { ...(material as { defines?: Record<string, unknown> }).defines };
  if (finish) defines.CABIN_FINISH = '';
  if (bake) {
    defines.CABIN_BAKE = '';
    defines[bake === 'hull' ? 'CABIN_BAKE_HULL' : 'CABIN_BAKE_TURRET'] = '';
  }
  if (finish || bake) (material as { defines?: Record<string, unknown> }).defines = defines;
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, interiorUniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${VERTEX_PARS}`)
      .replace('#include <fog_vertex>', `#include <fog_vertex>\n${VERTEX}`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${FRAGMENT_PARS}\n${FINISH_PARS}`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>\n${ROUGHNESS}`)
      .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>\n${METALNESS}`)
      .replace('#include <aomap_fragment>', `${FRAGMENT}\n#include <aomap_fragment>`)
      .replace('#include <tonemapping_fragment>', TONE);
  };
  const key = `cabin-light${finish ? '-finish' : ''}${bake ? `-bake-${bake}` : ''}`;
  material.customProgramCacheKey = () => key;
  return material;
}

/** The `cabinBake` attribute of a mesh not baked (yet): everything let in, so it draws as without the bake. */
export function unbaked(geometry: BufferGeometry): BufferGeometry {
  const values = new Uint8Array(geometry.getAttribute('position').count * BAKE_CHANNELS).fill(255);
  geometry.setAttribute('cabinBake', new BufferAttribute(values, BAKE_CHANNELS, true));
  return geometry;
}
