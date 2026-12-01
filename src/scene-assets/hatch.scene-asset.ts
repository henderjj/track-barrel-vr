import { BoxGeometry, CylinderGeometry, Mesh, MeshStandardMaterial } from '@iwsdk/core';
import { HATCH_LEVERS, type HatchId } from '../sim/hatches.js';
import { litInside } from './cabin-light.js';
import { INTERIOR_COLORS, interiorFinish } from './finish.js';
import { mergeParts, type Part } from './lowpoly.js';

const material = litInside(new MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 1, metalness: 0 }), { finish: true });

/**
 * The hatch lever's bracket (docs/hatches.md): a plate fixed under the roof
 * (the driver's) or the hatch's collar (the gunner's), two cheeks hanging
 * from it either side of the lever's rod, and the pin through them that
 * the lever turns on. The pin and its washers are steel; plate and cheeks
 * are painted ivory as the cabin's fittings are.
 */
export const LEVER_BRACKET = {
  /** The plate: across (x), thick (y), fore and aft (z), m; it reaches 2 mm up into what it is fixed to. */
  plate: [0.07, 0.012, 0.075] as const,
  /** The cheeks' middles either side of the lever's line, their thickness and depth fore and aft, m. */
  cheekOut: 0.024,
  cheekThick: 0.008,
  cheekDepth: 0.045,
  /** How far the cheeks reach under the pivot, m. */
  cheekBelow: 0.022,
  /** The pin through the pivot: its radius, and how far it stands out past each cheek, m. */
  pinRadius: 0.007,
  pinProud: 0.008,
} as const;

/**
 * A hatch lever's bracket, upright (not hanging like the lever's frame), its
 * pivot at the origin: drawn round the lever where HatchSystem hangs it.
 */
export function createHatchLeverBracket(hatch: HatchId): Mesh {
  const b = LEVER_BRACKET;
  const { pivot, hangFrom } = HATCH_LEVERS[hatch];
  const top = hangFrom - pivot[1];
  const plateY = top - b.plate[1] / 2 + 0.002;
  const cheekTop = plateY - b.plate[1] / 2 + 0.002;
  const cheekBottom = -b.cheekBelow;
  const parts: Part[] = [
    { geometry: new BoxGeometry(b.plate[0], b.plate[1], b.plate[2]), color: INTERIOR_COLORS.casting, position: [0, plateY, 0] },
  ];
  for (const side of [-1, 1]) {
    parts.push({
      geometry: new BoxGeometry(b.cheekThick, cheekTop - cheekBottom, b.cheekDepth),
      color: INTERIOR_COLORS.casting,
      position: [side * b.cheekOut, (cheekTop + cheekBottom) / 2, 0],
    });
  }
  const pinLength = 2 * (b.cheekOut + b.cheekThick / 2 + b.pinProud);
  parts.push({ geometry: new CylinderGeometry(b.pinRadius, b.pinRadius, pinLength, 8, 1), color: INTERIOR_COLORS.steel, position: [0, 0, 0], rotation: [0, 0, Math.PI / 2] });
  // A nut on each end, wider than the pin.
  for (const side of [-1, 1]) {
    parts.push({
      geometry: new CylinderGeometry(b.pinRadius + 0.004, b.pinRadius + 0.004, 0.006, 6, 1),
      color: INTERIOR_COLORS.steelLight,
      position: [side * (b.cheekOut + b.cheekThick / 2 + 0.003), 0, 0],
      rotation: [0, 0, Math.PI / 2],
    });
  }
  const mesh = new Mesh(mergeParts(parts, interiorFinish), material);
  mesh.name = 'Hatch Lever Bracket';
  return mesh;
}
