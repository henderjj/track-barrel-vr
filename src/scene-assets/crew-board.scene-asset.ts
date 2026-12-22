import { BoxGeometry, CylinderGeometry, Mesh, MeshBasicMaterial, MeshStandardMaterial, PlaneGeometry } from '@iwsdk/core';
import { BAR_PX, BOARD_BORDER, BOARD_PX, BOARD_THICK, type BoardPlace, CLIP, CLOCK_PROUD, CLOCK_PX, PAPER_GAP } from '../sim/crew-board.js';
import { litInside } from './cabin-light.js';
import { mergeParts, type Part } from './lowpoly.js';

/** The training bar's frame: the paper's rule ink. */
const BAR_FRAME = 0x3c3a30;

/**
 * The crew board (F6.5, docs/crew-board.md): an olive-drab clipboard with
 * the orders paper on it and a steel clip over the paper's top, standing on
 * two brackets off what it is fixed to. Low-poly and vertex-coloured; the
 * paper is a plane whose canvas CrewBoardSystem draws. Its own mesh, not
 * merged into the cabin.
 */

const BOARD = 0x4d5434;
const CLIP_STEEL = 0x8a8c84;
const BRACKET = 0x3a3d33;

const boardMaterial = litInside(new MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 1, metalness: 0 }));

/**
 * The board's parts in its own space: the paper's middle at the origin,
 * looking along +Z; the board behind the paper, the clip in front of its
 * top edge, two brackets from the board's back to what it hangs on.
 */
export function crewBoardParts(place: BoardPlace): Part[] {
  const w = place.width + 2 * BOARD_BORDER;
  const h = place.height + 2 * BOARD_BORDER;
  // The board's front face is PAPER_GAP behind the paper; the clip at the top stands out over both.
  const parts: Part[] = [{ geometry: new BoxGeometry(w, h, BOARD_THICK), color: BOARD, position: [0, 0, -PAPER_GAP - BOARD_THICK / 2] }];
  // The clip: a steel bar across the top border, standing proud of the paper, its lower edge just over the paper's top.
  const clipY = place.height / 2 + BOARD_BORDER / 2;
  parts.push({
    geometry: new BoxGeometry(CLIP.width, CLIP.height, CLIP.proud + PAPER_GAP),
    color: CLIP_STEEL,
    position: [0, clipY, (CLIP.proud - PAPER_GAP) / 2],
  });
  // Its hinge roll, a little proud of the bar.
  const roll = new CylinderGeometry(0.006, 0.006, CLIP.width * 0.7, 8, 1);
  roll.rotateZ(Math.PI / 2);
  parts.push({ geometry: roll, color: CLIP_STEEL, position: [0, clipY + CLIP.height / 2 - 0.002, CLIP.proud + 0.003] });
  // Two brackets behind the board, so it stands off what it is fixed to.
  for (const sx of [-1, 1]) {
    parts.push({
      geometry: new BoxGeometry(0.02, 0.04, 0.03),
      color: BRACKET,
      position: [sx * w * 0.3, 0, -PAPER_GAP - BOARD_THICK - 0.015],
    });
  }
  return parts;
}

/**
 * A crew board at `place`, in its seat's frame: the board (this mesh) with
 * the paper as its child, named 'Crew Board Paper', and the clock's clear
 * sheet over the paper's top right corner as the paper's child, named
 * 'Crew Board Clock'. The paper's material is `paper` and the clock's
 * `clock` (CrewBoardSystem gives them the board's two canvases). A training
 * step's progress bar's fill ('Crew Board Bar', in `bar`, hidden until a
 * lesson shows it) stands as far in front as the clock, its left end at
 * BAR_PX's.
 */
export function createCrewBoard(
  place: BoardPlace,
  paper: MeshBasicMaterial = new MeshBasicMaterial({ color: 0xefe6cc }),
  clock: MeshBasicMaterial = new MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }),
  bar: MeshBasicMaterial = new MeshBasicMaterial({ color: 0xf0a000 }),
): Mesh {
  const board = new Mesh(mergeParts(crewBoardParts(place)), boardMaterial);
  board.name = 'Crew Board';
  board.position.set(place.x, place.y, place.z);
  board.rotation.set(-place.tilt, place.yaw, 0, 'YXZ');
  const sheet = new Mesh(new PlaneGeometry(place.width, place.height), paper);
  sheet.name = 'Crew Board Paper';
  board.add(sheet);
  // The clock's sheet: the same metres a canvas pixel as the paper, a few millimetres in front of it.
  const mx = place.width / BOARD_PX.width;
  const my = place.height / BOARD_PX.height;
  const corner = new Mesh(new PlaneGeometry(CLOCK_PX.width * mx, CLOCK_PX.height * my), clock);
  corner.name = 'Crew Board Clock';
  corner.position.set(
    (CLOCK_PX.x + CLOCK_PX.width / 2) * mx - place.width / 2,
    place.height / 2 - (CLOCK_PX.y + CLOCK_PX.height / 2) * my,
    CLOCK_PROUD,
  );
  sheet.add(corner);
  // The bar's fill, inside its frame (3 px in all round), its left end at the origin so scaling x fills it.
  const fillW = (BAR_PX.width - 6) * mx;
  const fillGeometry = new PlaneGeometry(fillW, (BAR_PX.height - 6) * my);
  fillGeometry.translate(fillW / 2, 0, 0);
  const fill = new Mesh(fillGeometry, bar);
  fill.name = 'Crew Board Bar';
  fill.position.set((BAR_PX.x + 3) * mx - place.width / 2, place.height / 2 - (BAR_PX.y + BAR_PX.height / 2) * my, CLOCK_PROUD);
  fill.visible = false;
  sheet.add(fill);
  // Its frame: four thin strips round the fill (not behind it, so nothing of another colour lies under it), shown with it.
  const bw = BAR_PX.width * mx;
  const bh = BAR_PX.height * my;
  const tx = 3 * mx;
  const ty = 3 * my;
  const frame = new Mesh(
    mergeParts([
      { geometry: new PlaneGeometry(bw, ty), color: BAR_FRAME, position: [0, (bh - ty) / 2, 0] },
      { geometry: new PlaneGeometry(bw, ty), color: BAR_FRAME, position: [0, -(bh - ty) / 2, 0] },
      { geometry: new PlaneGeometry(tx, bh - 2 * ty), color: BAR_FRAME, position: [-(bw - tx) / 2, 0, 0] },
      { geometry: new PlaneGeometry(tx, bh - 2 * ty), color: BAR_FRAME, position: [(bw - tx) / 2, 0, 0] },
    ]),
    new MeshBasicMaterial({ vertexColors: true, toneMapped: false }),
  );
  frame.name = 'Crew Board Bar Frame';
  frame.position.set(
    (BAR_PX.x + BAR_PX.width / 2) * mx - place.width / 2,
    place.height / 2 - (BAR_PX.y + BAR_PX.height / 2) * my,
    CLOCK_PROUD,
  );
  frame.visible = false;
  sheet.add(frame);
  return board;
}
