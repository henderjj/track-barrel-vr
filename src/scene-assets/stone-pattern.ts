import type { Material } from '@iwsdk/core';

/**
 * Masonry drawn by the GPU over a merged mesh's colours
 * (docs/rustic-stone.md): a wall's faces get courses of rubble stones in
 * lime mortar, a bridge's dressed blocks, a coping its joints, at no
 * triangles' cost. Each part names its pattern (`Part.pattern`); a merge
 * asked for patterns writes it to a `pattern` attribute, a byte a vertex
 * (src/scene-assets/lowpoly.ts mergeParts), and a material given
 * `stonePatterned` shades each pixel of a patterned triangle by the stone
 * it falls on. Everything else is drawn as before, for one comparison a
 * pixel.
 *
 * The pattern is laid in the mesh's own space, so it stays put on a ground
 * that moves (the drive system moves the ground, not the tank). Each joint
 * is drawn as wide as a pixel at least and smoothed by the pixel's size,
 * and the pattern fades to its mean colour once a course is only a few
 * pixels high, so it never shimmers in the distance.
 */

/** The patterns a part can ask for: its value in the `pattern` attribute. */
export const StonePattern = {
  /** No pattern: the part's own colours. */
  none: 0,
  /** Rubble in courses 14 to 32 cm high, stones of many lengths, in wide lime-mortar joints: a farm or field wall. */
  rubble: 1,
  /** Dressed blocks 75 by 34 cm in fine joints: a bridge's faces and piers. */
  ashlar: 2,
  /** Long dressed stones 60 cm long, joints across only: a coping, a string course, a pier's cap. */
  coping: 3,
} as const;

const GLSL_COMMON = /* glsl */ `
// The mesh-space position, and the face's normal scaled by its pattern (0: none).
varying vec3 vStonePos;
varying vec3 vStoneFace;

float stoneHash( vec2 p ) {
  vec3 p3 = fract( vec3( p.xyx ) * 0.1031 );
  p3 += dot( p3, p3.yzx + 33.33 );
  return fract( ( p3.x + p3.y ) * p3.z );
}

// The shade a patterned pixel's colour is multiplied by: its stone's, or the mortar's in a joint.
vec3 stoneShade( vec3 p, vec3 n, float kind ) {
  // Where on its face the pixel is, m: along the face and up it, or across a flat top.
  float level = length( n.xz );
  vec2 f = level > 0.2 ? vec2( dot( p.xz, vec2( -n.z, n.x ) / level ), p.y ) : p.xz;
  bool rubble = kind < 1.5;
  bool coping = kind > 2.5;
  // The course the pixel is in: its number, foot and height. Rubble is laid in courses of
  // three heights from 14 to 32 cm, three to every 60 cm; dressed stone in even courses.
  float row;
  float foot;
  float high;
  if ( rubble ) {
    float band = floor( f.y / 0.6 );
    float h1 = 0.14 + 0.1 * stoneHash( vec2( band, 1.3 ) );
    float h2 = 0.14 + 0.1 * stoneHash( vec2( band, 2.9 ) );
    float y = f.y - band * 0.6;
    float second = step( h1, y );
    float third = step( h1 + h2, y );
    row = band * 3.0 + second + third;
    foot = band * 0.6 + second * h1 + third * h2;
    high = mix( mix( h1, h2, second ), 0.6 - h1 - h2, third );
  } else {
    high = coping ? 1.0e4 : 0.34;
    row = floor( f.y / high );
    foot = row * high;
  }
  // The stones along the course: rubble from 1.6 to 2.8 times as long as the course is high,
  // some split in two; dressed stone 75 cm, a coping's 60 cm.
  float len = rubble ? high * ( 1.6 + 1.2 * stoneHash( vec2( row, 7.0 ) ) ) : coping ? 0.6 : 0.75;
  float u = f.x + stoneHash( vec2( row, kind ) ) * len;
  float col = floor( u / len );
  float from = col * len;
  float to = from + len;
  if ( rubble && stoneHash( vec2( col, row ) + 9.1 ) > 0.5 ) {
    float cut = from + len * ( 0.35 + 0.3 * stoneHash( vec2( row, col ) + 4.3 ) );
    float right = step( cut, u );
    from = mix( from, cut, right );
    to = mix( cut, to, right );
    col = col * 2.0 + right;
  }
  float edge = min( u - from, to - u );
  if ( !coping ) edge = min( edge, min( f.y - foot, foot + high - f.y ) );
  // A pixel's size here, m: joints at least that wide, edges smoothed over it.
  float pixel = max( fwidth( f.x ), fwidth( f.y ) );
  float joint = rubble ? 0.02 : 0.01;
  float mortar = 1.0 - smoothstep( joint - pixel, joint + pixel, edge );
  float pick = stoneHash( vec2( col, row ) + kind * 17.0 );
  float tone = rubble ? 0.78 + 0.36 * pick : 0.88 + 0.22 * pick;
  // Some stones warmer, some greyer.
  vec3 stone = tone * mix( vec3( 0.96, 1.0, 1.04 ), vec3( 1.06, 1.0, 0.9 ), stoneHash( vec2( row, col ) * 1.7 + 0.5 ) );
  // A rubble stone's rounded edges fall into shade.
  if ( rubble ) stone *= 0.82 + 0.18 * smoothstep( 0.0, 0.06, edge );
  vec3 shade = mix( stone, vec3( 1.13, 1.1, 1.0 ), mortar );
  // Far off, where a course is only a few pixels high, the mean colour.
  float far = smoothstep( 0.12, 0.4, pixel / min( high, len ) );
  return mix( shade, vec3( 0.98 ), far );
}
`;

const patched = new WeakSet<Material>();
const CACHE_KEY = 'stone-pattern';

/**
 * Draw masonry on `material`'s patterned triangles (once): every mesh
 * drawn with it must carry a `pattern` attribute (mergeParts with
 * patterns). Returns the material.
 */
export function stonePatterned<M extends Material>(material: M): M {
  if (patched.has(material)) return material;
  patched.add(material);
  const before = material.onBeforeCompile;
  const key = material.customProgramCacheKey;
  material.onBeforeCompile = (shader, renderer) => {
    before.call(material, shader, renderer);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float pattern;\nvarying vec3 vStonePos;\nvarying vec3 vStoneFace;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvStonePos = position;\nvStoneFace = normal * pattern;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${GLSL_COMMON}`)
      .replace(
        '#include <color_fragment>',
        '#include <color_fragment>\nfloat stoneKind = length( vStoneFace );\nif ( stoneKind > 0.5 ) diffuseColor.rgb *= stoneShade( vStonePos, vStoneFace / stoneKind, stoneKind );',
      );
  };
  material.customProgramCacheKey = () => `${key.call(material)}|${CACHE_KEY}`;
  material.needsUpdate = true;
  return material;
}

/** Whether `material` draws stone patterns. */
export function isStonePatterned(material: Material): boolean {
  return patched.has(material);
}
