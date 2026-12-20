import { CylinderGeometry, Mesh, MeshStandardMaterial, SphereGeometry, BoxGeometry } from '@iwsdk/core';
import { KNOB_DROP, LATCH } from '../sim/hatches.js';
import { litInside } from './cabin-light.js';
import { INTERIOR_COLORS, interiorFinish } from './finish.js';
import { mergeParts, type Part } from './lowpoly.js';

const material = litInside(new MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 1, metalness: 0 }), {
  finish: true,
});

/** The kit levers' colours (src/scene-assets/mechanism.scene-asset.ts), so the latch matches the cabin's other levers. */
const STEEL = 0x55595e;
const STEEL_DARK = 0x3d4145;
const RUBBER = 0x1c1c1c;

/** The latch's base (docs/hatches.md): a round plate fixed under the roof and the boss the handle turns on, m. */
export const LATCH_BASE = {
  /** The plate: its radius and thickness; it reaches 2 mm up into the roof. */
  plateRadius: 0.04,
  plateThick: 0.012,
  /** The boss under it, down to the arm's top. */
  bossRadius: 0.02,
} as const;

/** Along the latch's turning axis (lever space's X, upright here): a cylinder's own Y turned onto X. */
const ALONG_X: [number, number, number] = [0, 0, Math.PI / 2];

/**
 * A hatch latch's fixed base, upright, the boss's axis at the origin on
 * the roof's underside: an ivory casting plate as the cabin's brackets are,
 * and a steel boss down to the handle.
 */
export function createHatchLatchBase(): Mesh {
  const b = LATCH_BASE;
  const bossTop = -b.plateThick + 0.002;
  const bossBottom = -(LATCH.armDrop - LATCH.armThick / 2) + 0.002;
  const parts: Part[] = [
    {
      geometry: new CylinderGeometry(b.plateRadius, b.plateRadius + 0.002, b.plateThick, 12, 1),
      color: INTERIOR_COLORS.casting,
      position: [0, 0.002 - b.plateThick / 2, 0],
    },
    {
      geometry: new CylinderGeometry(b.bossRadius, b.bossRadius + 0.002, bossTop - bossBottom, 12, 1),
      color: STEEL_DARK,
      position: [0, (bossTop + bossBottom) / 2, 0],
    },
  ];
  const mesh = new Mesh(mergeParts(parts, interiorFinish), material);
  mesh.name = 'Hatch Latch Base';
  return mesh;
}

/**
 * The latch's handle in the kit's lever space (src/sim/mechanism.ts), as
 * HatchSystem stands it: its axis (X) upright, the origin on it at the
 * knob's height, the arm along +Y. A steel hub round the axis, the flat
 * steel arm out to the knob, a stem down and the round black knob, a little
 * flatter than a ball.
 */
export function createHatchLatchHandle(): Mesh {
  const L = LATCH.arm;
  // Heights (lever space X, up) above the knob's middle.
  const armX = KNOB_DROP - LATCH.armDrop;
  const stemTop = armX - LATCH.armThick / 2 + 0.002;
  const stemBottom = LATCH.knob * LATCH.knobFlat - 0.004;
  const knob = new SphereGeometry(LATCH.knob, 14, 8);
  knob.scale(1, LATCH.knobFlat, 1);
  const parts: Part[] = [
    {
      geometry: new CylinderGeometry(0.019, 0.019, LATCH.armThick + 0.004, 12, 1),
      color: STEEL,
      position: [armX, 0, 0],
      rotation: ALONG_X,
    },
    { geometry: new BoxGeometry(LATCH.armThick, L, LATCH.armWidth), color: STEEL, position: [armX, L / 2, 0] },
    {
      geometry: new CylinderGeometry(0.008, 0.009, stemTop - stemBottom, 8, 1),
      color: STEEL_DARK,
      position: [(stemTop + stemBottom) / 2, L, 0],
      rotation: ALONG_X,
    },
    { geometry: new CylinderGeometry(0.012, 0.014, 0.005, 12, 1), color: STEEL, position: [stemBottom + 0.0025, L, 0], rotation: ALONG_X },
    // The knob: its own Y (flattened) turned onto lever space's X, upright.
    { geometry: knob, color: RUBBER, position: [0, L, 0], rotation: ALONG_X },
  ];
  const mesh = new Mesh(mergeParts(parts, interiorFinish), material);
  mesh.name = 'Hatch Latch';
  return mesh;
}
