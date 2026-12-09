import { ConeGeometry, CylinderGeometry, Mesh, MeshBasicMaterial, PlaneGeometry } from '@iwsdk/core';
import { MARKER } from '../sim/training.js';
import { mergeParts } from './lowpoly.js';

/**
 * The training marker (F4.5, docs/training.md): an amber arrow pointing down
 * at the control a lesson's step is about, and a tag above it with the
 * step's words. One colour, unlit so it glows in the dark cabin, and drawn
 * over the cabin so a lever's housing never hides it. Its own mesh (not
 * merged into the cabin) so TrainingSystem moves and hides it.
 *
 * The arrow's tip is at the origin, its shaft rising MARKER.arrow above it;
 * the tag (a child named 'Training Tag', whose material TrainingSystem
 * gives its canvas) stands MARKER.tagUp above the tip, facing +Z.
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
  return arrow;
}
