/**
 * The blob shadows' mesh (docs/sun.md): one instanced soft dark patch, each
 * instance stretched to a vehicle's footprint by its matrix. Black with the
 * darkness in each vertex's alpha, blended over the ground, not writing
 * depth. The fog fades it with the ground under it.
 *
 * A flat patch a few centimetres over the ground would flicker against it
 * far off, where the depth buffer's steps grow (about 11 cm at 300 m with
 * the 5 cm near plane), so the vertex shader pulls each point towards the
 * eye by more the further it is: along the line of sight, so it is drawn in
 * the same place, only nearer in depth.
 */

import { BufferAttribute, BufferGeometry, InstancedMesh, MeshBasicMaterial } from '@iwsdk/core';
import { BLOB, blobShape } from '../sim/sun.js';

/** Pulled towards the eye by this many m, plus `PULL_SQUARE` times the distance squared. */
const PULL_NEAR = 0.02;
const PULL_SQUARE = 3e-6;

const PULL = /* glsl */ `
#include <project_vertex>
{
  float blobDist = max(length(mvPosition.xyz), 0.1);
  mvPosition.xyz *= 1.0 - min((${PULL_NEAR.toFixed(3)} + blobDist * blobDist * ${PULL_SQUARE.toExponential()}) / blobDist, 0.5);
  gl_Position = projectionMatrix * mvPosition;
}
`;

/** The blob's unit shape (±1 in x and z, flat), its darkness in the colour's alpha. */
export function createBlobGeometry(): BufferGeometry {
  const { positions, alphas, indices } = blobShape();
  const colors = new Float32Array(alphas.length * 4);
  for (let i = 0; i < alphas.length; i++) colors[i * 4 + 3] = alphas[i];
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(positions, 3));
  geometry.setAttribute('color', new BufferAttribute(colors, 4));
  geometry.setIndex(new BufferAttribute(indices, 1));
  return geometry;
}

/** The blobs: `BLOB.capacity` instances, none drawn until the system counts them in. */
export function createBlobShadows(): InstancedMesh {
  const material = new MeshBasicMaterial({ color: 0x000000, vertexColors: true, transparent: true, depthWrite: false });
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader.replace('#include <project_vertex>', PULL);
  };
  material.customProgramCacheKey = () => 'blob-shadow';
  const mesh = new InstancedMesh(createBlobGeometry(), material, BLOB.capacity);
  mesh.name = 'Blob Shadows';
  mesh.count = 0;
  mesh.frustumCulled = false;
  // Before the other see-through things (smoke, signs), so smoke drawn over a blob isn't darkened by it.
  mesh.renderOrder = -1;
  return mesh;
}
