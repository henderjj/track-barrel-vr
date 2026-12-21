import type { BufferAttribute, BufferGeometry, Mesh, Object3D } from '@iwsdk/core';
import type { BakeFrame, TriangleSoup } from '../sim/cabin-bake.js';

// Finding and reading the meshes the cabin's bake is for (docs/cabin-bake.md), for CabinBakeSystem, the baker and the tests.

/** The mesh drawn with `frame`'s baked material in `root`'s tree (its material's program key names it). */
export function bakedMeshIn(root: Object3D | null | undefined, frame: BakeFrame): Mesh | null {
  let found: Mesh | null = null;
  root?.traverse((o) => {
    const mesh = o as Mesh;
    if (found || !mesh.isMesh || Array.isArray(mesh.material)) return;
    const key = mesh.material.customProgramCacheKey?.() ?? '';
    if (key.endsWith(`-bake-${frame}`)) found = mesh;
  });
  return found;
}

/** A geometry's attributes as plain numbers, without `cabinBake`, for splitting. */
export function soupOf(geometry: BufferGeometry): TriangleSoup {
  const attributes: TriangleSoup['attributes'] = [];
  for (const [name, attribute] of Object.entries(geometry.attributes)) {
    if (name === 'cabinBake') continue;
    const a = attribute as BufferAttribute;
    const array = new Float32Array(a.count * a.itemSize);
    for (let i = 0; i < a.count; i++) {
      for (let c = 0; c < a.itemSize; c++) array[i * a.itemSize + c] = a.getComponent(i, c);
    }
    attributes.push({ name, itemSize: a.itemSize, array });
  }
  return { attributes };
}
