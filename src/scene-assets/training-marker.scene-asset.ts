import { ConeGeometry, CylinderGeometry, Mesh, MeshBasicMaterial, PlaneGeometry } from '@iwsdk/core';
import { MARKER } from '../sim/training.js';
import { mergeParts } from './lowpoly.js';

/**
 * The training marker (F4.5, docs/training.md): an amber arrow pointing down
 * at the control a lesson's step is about, a tag above it with the step's
 * words and the controller's picture, and a progress bar between them. One
 * colour, unlit so it glows in the dark cabin, and drawn over the cabin so
 * a lever's housing never hides it. Its own mesh (not merged into the
 * cabin) so TrainingSystem moves and hides it.
 *
 * The arrow's tip is at the origin, its shaft rising MARKER.arrow above it;
 * the tag (a child named 'Training Tag', whose material TrainingSystem
 * gives its canvas) stands MARKER.tagUp above the tip, facing +Z; the bar
 * ('Training Bar', with 'Training Bar Fill' standing MARKER.barProud in
 * front, its left end at the bar's, scaled along x by the progress) just
 * under the tag.
 */
export function createTrainingMarker(tag: MeshBasicMaterial = new MeshBasicMaterial({ color: 0xf2e7c4 })): Mesh {
  const head = MARKER.arrow * 0.45;
  const cone = new ConeGeometry(MARKER.width / 2, head, 8, 1);
  // Tip down at the origin.
  cone.rotateX(Math.PI);
  const shaft = new CylinderGeometry(MARKER.width / 6, MARKER.width / 6, MARKER.arrow - head, 6, 1);
  const geometry = mergeParts([
    { geometry: cone, color: MARKER.color, position: [0, head / 2, 0] },
    { geometry: shaft, color: MARKER.color, position: [0, head + (MARKER.arrow - head) / 2 - 0.002, 0] },
  ]);
  const arrow = new Mesh(geometry, new MeshBasicMaterial({ vertexColors: true, depthTest: false, toneMapped: false }));
  arrow.name = 'Training Marker';
  arrow.renderOrder = 9;
  arrow.raycast = () => {};
  tag.depthTest = false;
  tag.transparent = true;
  tag.toneMapped = false;
  const plate = new Mesh(new PlaneGeometry(MARKER.tagWidth, MARKER.tagHeight), tag);
  plate.name = 'Training Tag';
  plate.position.y = MARKER.tagUp;
  plate.renderOrder = 9;
  plate.raycast = () => {};
  arrow.add(plate);
  // The progress bar, its top just under the tag.
  const barY = MARKER.tagUp - MARKER.tagHeight / 2 - MARKER.bar / 2 - 0.004;
  const back = new Mesh(
    new PlaneGeometry(MARKER.tagWidth, MARKER.bar),
    new MeshBasicMaterial({ color: 0x18140c, depthTest: false, toneMapped: false, transparent: true, opacity: 0.85 }),
  );
  back.name = 'Training Bar';
  back.position.y = barY;
  back.renderOrder = 9;
  back.raycast = () => {};
  arrow.add(back);
  const fillGeometry = new PlaneGeometry(MARKER.tagWidth - 0.004, MARKER.bar - 0.004);
  // Its left end at the origin, so scaling x fills it from the left.
  fillGeometry.translate((MARKER.tagWidth - 0.004) / 2, 0, 0);
  const fill = new Mesh(fillGeometry, new MeshBasicMaterial({ color: MARKER.color, depthTest: false, toneMapped: false }));
  fill.name = 'Training Bar Fill';
  fill.position.set(-(MARKER.tagWidth - 0.004) / 2, 0, MARKER.barProud);
  fill.renderOrder = 10;
  fill.raycast = () => {};
  back.add(fill);
  return arrow;
}
