import { BoxGeometry, Mesh, MeshBasicMaterial, MeshStandardMaterial, PlaneGeometry } from '@iwsdk/core';
import { litInside } from './cabin-light.js';
import { CASE_CLIPPED, CASE_HALF, clippedEdges, MAP_CASE, rightWallAt } from '../sim/map-case.js';
import { STRIP } from '../sim/troop-orders.js';
import { mergeParts, type Part } from './lowpoly.js';

/**
 * The commander's map case (F2.10, docs/map-case.md): a stiff board in a
 * leather frame, the field map in its window, and the clips on the
 * turret's right wall it hangs on. Sizes from src/sim/map-case.ts. The case
 * is its own mesh (MapCaseSystem moves it between the wall and the hand);
 * the map is a separate unlit sheet MapCaseSystem paints; the clips are
 * merged into the turret's mesh (cabin.scene-asset.ts). Low-poly,
 * vertex-coloured.
 */

const LEATHER = 0x5b3c22;
const BOARD = 0x3e2a17;
const CLIP = 0x2b2e2a;

/** The frame's front, case z: in front of the map by frameGap. */
export function frameFront(): number {
  return MAP_CASE.thick / 2 + MAP_CASE.sheetGap + MAP_CASE.frameGap;
}

/** The case, in its own space: the board and the leather frame round the map's window. */
export function createMapCase(): Mesh {
  const { sheet, border, thick } = MAP_CASE;
  const half = CASE_HALF;
  const front = frameFront();
  const back = -thick / 2;
  const depth = front - back;
  const mid = (front + back) / 2;
  const bar = (w: number, h: number, x: number, y: number): Part => ({
    geometry: new BoxGeometry(w, h, depth),
    color: LEATHER,
    position: [x, y, mid],
  });
  const parts: Part[] = [
    { geometry: new BoxGeometry(sheet, sheet, thick), color: BOARD, position: [0, 0, 0] },
    bar(2 * half, border, 0, sheet / 2 + border / 2),
    bar(2 * half, border, 0, -sheet / 2 - border / 2),
    bar(border, sheet, sheet / 2 + border / 2, 0),
    bar(border, sheet, -sheet / 2 - border / 2, 0),
  ];
  const mesh = new Mesh(
    mergeParts(parts),
    litInside(new MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 1, metalness: 0 }), { finish: true }),
  );
  mesh.name = 'Map Case';
  return mesh;
}

/** The map's sheet, in the case's space: facing +Z, sheetGap in front of the board. MapCaseSystem gives it the painted map. */
export function createMapSheet(): Mesh {
  const geometry = new PlaneGeometry(MAP_CASE.sheet, MAP_CASE.sheet);
  geometry.translate(0, 0, MAP_CASE.thick / 2 + MAP_CASE.sheetGap);
  const mesh = new Mesh(geometry, new MeshBasicMaterial({ color: 0xe6e6e6, toneMapped: false }));
  mesh.name = 'Map Sheet';
  return mesh;
}

/** The order strip's middle under the case, case y (F5.23): its board's top STRIP.gap below the frame's bottom edge. */
export const STRIP_Y = -CASE_HALF - STRIP.gap - STRIP.border - STRIP.height / 2;

/**
 * The order strip (F5.23, docs/troop-orders.md), in the case's space: a
 * leather-edged board hung under the held case, its tabs on a sheet
 * MapCaseSystem paints (createStripSheet). Shown only in an AI fight.
 */
export function createOrderStrip(): Mesh {
  const { thick } = MAP_CASE;
  const w = STRIP.width + 2 * STRIP.border;
  const h = STRIP.height + 2 * STRIP.border;
  const mesh = new Mesh(
    mergeParts([{ geometry: new BoxGeometry(w, h, thick), color: LEATHER, position: [0, STRIP_Y, 0] }]),
    litInside(new MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 1, metalness: 0 }), { finish: true }),
  );
  mesh.name = 'Map Order Strip';
  return mesh;
}

/** The order strip's tab sheet, in the case's space: facing +Z, sheetGap in front of the strip's board. */
export function createStripSheet(): Mesh {
  const geometry = new PlaneGeometry(STRIP.width, STRIP.height);
  geometry.translate(0, STRIP_Y, MAP_CASE.thick / 2 + MAP_CASE.sheetGap);
  const mesh = new Mesh(geometry, new MeshBasicMaterial({ color: 0xe6e6e6, toneMapped: false }));
  mesh.name = 'Map Order Tabs';
  return mesh;
}

/**
 * The clips the case hangs on, in turret space, for the turret's mesh: two
 * small shelves under its bottom edge, from the wall out past the case's
 * front, and a spring clip over its top edge from the roof's rounding (the
 * case's top leans in from the wall, CASE_CLIPPED.tilt).
 */
export function mapClipParts(): Part[] {
  const c = CASE_CLIPPED;
  const e = clippedEdges(frameFront());
  const thick = 0.008;
  // Each from 1 cm into the wall to 4 mm past the case's frame, 5 mm clear of the case's lowest (highest) corner.
  const clip = (y: number, front: number, z: number, width: number): Part => {
    const inner = front - 0.004;
    const wall = rightWallAt(y) + 0.01;
    return { geometry: new BoxGeometry(wall - inner, thick, width), color: CLIP, position: [(wall + inner) / 2, y, z] };
  };
  const under = Math.min(e.bottomBack[1], e.bottomFront[1]) - 0.005 - thick / 2;
  const over = Math.max(e.topBack[1], e.topFront[1]) + 0.005 + thick / 2;
  const bottomFront = Math.min(e.bottomBack[0], e.bottomFront[0]);
  const topFront = Math.min(e.topBack[0], e.topFront[0]);
  return [
    clip(under, bottomFront, c.z - CASE_HALF * 0.6, 0.03),
    clip(under, bottomFront, c.z + CASE_HALF * 0.6, 0.03),
    clip(over, topFront, c.z, 0.04),
  ];
}
