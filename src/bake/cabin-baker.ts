/**
 * The cabin's bake (docs/cabin-bake.md), run in the built game by
 * `npm run bake:cabin` (scripts/bake-cabin.mjs) with the turret ahead and
 * both hatches open: from each vertex of the hull's and the turret's
 * insides, rays to each of the frame's lights and over the half-sphere for
 * the sky's light let in, cast against everything in and round the cabin.
 * Big faces are split where the result changes across them. Loaded only
 * when baking (a dynamic import), so the game never ships the ray caster's
 * cost to players.
 */

import {
  Box3,
  BufferGeometry,
  DoubleSide,
  Float32BufferAttribute,
  type Mesh,
  Matrix3,
  type Object3D,
  Ray,
  type Scene,
  Vector3,
} from '@iwsdk/core';
import { MeshBVH } from 'three-mesh-bvh';
import { createHull, createTurret } from '../scene-assets/cabin.scene-asset.js';
import {
  BAKE,
  BAKE_CHANNELS,
  BAKED_MESHES,
  type BakeFrame,
  bakeSlot,
  bitWriter,
  type Corners,
  encodeBake,
  hashPositions,
  lightSpread,
  type MeshBake,
  samplePattern,
  subdivide,
  vertexKey,
  vertexSlots,
} from '../sim/cabin-bake.js';
import { INTERIOR_LIGHTS, insideCabin, turretToHull } from '../sim/interior.js';
import { bakedMeshIn, soupOf } from '../scene-assets/baked-mesh.js';
import { seating } from '../systems/seating.js';

/** What the bake did, for the script's log. */
export interface BakeReport {
  yaw: number;
  occluderTriangles: number;
  meshes: {
    name: string;
    trianglesBefore: number;
    trianglesAfter: number;
    vertices: number;
    ms: number;
    /** Why faces were split: too long, or the bake changing across them in each channel; and whether the cap was reached. */
    splits: { long: number; channel: number[]; capped: boolean };
  }[];
}

/** Everything round the cabin that can block light: the visible, unskinned meshes within this box of the hull, hull space, m. */
const NEAR_CABIN = new Box3(new Vector3(-2.5, -0.6, -3.6), new Vector3(2.5, 3.6, 4));

/** The triangles that can block light, hull space; each `replace` mesh counted with its geometry as built, not as the game split it. */
function occluders(scene: Scene, replace: ReadonlyMap<Mesh, BufferGeometry>): BufferGeometry {
  const positions: number[] = [];
  const v = new Vector3();
  const bounds = new Box3();
  const size = new Vector3();
  scene.traverseVisible((o: Object3D) => {
    const mesh = o as Mesh;
    // The lamps' glowing lenses are the light itself.
    if (
      !mesh.isMesh ||
      mesh.name === 'Dome Lamp' ||
      (mesh as { isSkinnedMesh?: boolean }).isSkinnedMesh ||
      (mesh as { isInstancedMesh?: boolean }).isInstancedMesh
    )
      return;
    const material = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
    if (material && material.transparent && material.opacity < 0.6) return;
    const geometry = replace.get(mesh) ?? mesh.geometry;
    const position = geometry.getAttribute('position');
    if (!position) return;
    if (!geometry.boundingBox) geometry.computeBoundingBox();
    bounds.copy(geometry.boundingBox!).applyMatrix4(mesh.matrixWorld);
    // The ground and the sky dome are far bigger than the tank, and never in the way inside.
    if (!bounds.intersectsBox(NEAR_CABIN) || bounds.getSize(size).length() > 40) return;
    const index = geometry.index;
    const n = index ? index.count : position.count;
    for (let i = 0; i < n; i++) {
      v.fromBufferAttribute(position, index ? index.getX(i) : i).applyMatrix4(mesh.matrixWorld);
      positions.push(v.x, v.y, v.z);
    }
  });
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
  return geometry;
}

/** Bake the cabin as it stands. `meshFor` finds each frame's baked mesh as placed (for where it is). */
export function bakeCabin(scene: Scene, meshFor: (frame: BakeFrame) => Mesh | null): { file: Uint8Array; report: BakeReport } {
  scene.updateMatrixWorld(true);
  const yaw = seating.turretYaw;
  // The geometry as built, not as the game split it: the bake is made for the asset's own triangles, the same each run.
  const fresh: Record<BakeFrame, Object3D> = { hull: createHull(), turret: createTurret() };
  const replace = new Map<Mesh, BufferGeometry>();
  for (const { frame } of BAKED_MESHES) {
    const placed = meshFor(frame);
    const source = bakedMeshIn(fresh[frame], frame);
    if (placed && source) replace.set(placed, source.geometry);
  }
  const blockers = occluders(scene, replace);
  const bvh = new MeshBVH(blockers);
  const report: BakeReport = { yaw, occluderTriangles: blockers.getAttribute('position').count / 3, meshes: [] };
  const lightPattern = samplePattern(BAKE.lightRays);
  const skyPattern = samplePattern(BAKE.skyRays);
  const ray = new Ray();
  const origin = new Vector3();
  const dir = new Vector3();
  const p = new Vector3();
  const n = new Vector3();
  const t1 = new Vector3();
  const t2 = new Vector3();
  const at = new Vector3();
  const hullAt: [number, number, number] = [0, 0, 0];
  const world: [number, number, number] = [0, 0, 0];

  const blocked = (from: Vector3, towards: Vector3, far: number): boolean => {
    ray.origin.copy(from);
    ray.direction.copy(towards);
    return bvh.raycastFirst(ray, DoubleSide, 0, far) != null;
  };

  const meshes: MeshBake[] = [];
  for (const { name, frame } of BAKED_MESHES) {
    const placed = meshFor(frame);
    const source = bakedMeshIn(fresh[frame], frame);
    if (!placed || !source) throw new Error(`bake: no ${name} mesh`);
    const started = performance.now();
    const matrix = placed.matrixWorld;
    const normalMatrix = new Matrix3().getNormalMatrix(matrix);
    const lights = INTERIOR_LIGHTS.map((light) => ({ light, slot: bakeSlot(light, frame), spread: lightSpread(light) })).filter(
      (l) => l.slot > 0,
    );
    const cache = new Map<string, Uint8Array>();
    const OUTSIDE = new Uint8Array(BAKE_CHANNELS).fill(255);

    /** The bake at a point on a face, both in the mesh's own space. */
    const bakeAt = (x: number, y: number, z: number, nx: number, ny: number, nz: number): Uint8Array => {
      const key = vertexKey(x, y, z, nx, ny, nz);
      const known = cache.get(key);
      if (known) return known;
      p.set(x, y, z).applyMatrix4(matrix);
      world[0] = p.x;
      world[1] = p.y;
      world[2] = p.z;
      if (!insideCabin(world, yaw)) {
        cache.set(key, OUTSIDE);
        return OUTSIDE;
      }
      n.set(nx, ny, nz).applyMatrix3(normalMatrix).normalize();
      origin.copy(p).addScaledVector(n, BAKE.lift);
      const out = new Uint8Array(BAKE_CHANNELS);
      // The sky's light let in: cosine-weighted rays over the half-sphere, a fixed pattern turned to the face.
      t1.set(Math.abs(n.x) < 0.9 ? 1 : 0, Math.abs(n.x) < 0.9 ? 0 : 1, 0)
        .cross(n)
        .normalize();
      t2.copy(n).cross(t1);
      let open = 0;
      for (let s = 0; s < BAKE.skyRays; s++) {
        const r = Math.sqrt(skyPattern[s * 2]);
        const phi = 2 * Math.PI * skyPattern[s * 2 + 1];
        const up = Math.sqrt(Math.max(0, 1 - r * r));
        dir
          .copy(t1)
          .multiplyScalar(r * Math.cos(phi))
          .addScaledVector(t2, r * Math.sin(phi))
          .addScaledVector(n, up);
        if (!blocked(origin, dir, BAKE.skyReach)) open++;
      }
      out[0] = Math.round((255 * open) / BAKE.skyRays);
      // Each light: rays to points spread over its opening or bulb. A face turned away keeps its little wrap-round light.
      for (const { light, slot, spread } of lights) {
        const from = light.frame === 'turret' ? turretToHull(light.at, yaw, hullAt) : light.at;
        let seen = 0;
        for (let s = 0; s < BAKE.lightRays; s++) {
          // Across the opening: x with the pattern's first number, y and z (whichever it spreads in) with its second.
          const u = lightPattern[s * 2] * 2 - 1;
          const w = lightPattern[s * 2 + 1] * 2 - 1;
          at.set(from[0] + u * spread[0], from[1] + w * spread[1], from[2] + w * spread[2]);
          dir.subVectors(at, origin);
          const far = dir.length() - BAKE.stopShort;
          dir.normalize();
          if (dir.dot(n) <= 0 || far <= 0 || !blocked(origin, dir, far)) seen++;
        }
        out[slot] = Math.round((255 * seen) / BAKE.lightRays);
      }
      cache.set(key, out);
      return out;
    };

    const soup = soupOf(source.geometry);
    const position = soup.attributes.find((a) => a.name === 'position')!;
    const hash = hashPositions(position.array);
    const before = position.array.length / 9;
    let triangles = before;
    const bits = bitWriter();
    const a = new Vector3();
    const b = new Vector3();
    const c = new Vector3();
    const faceNormal = new Vector3();
    const splits = { long: 0, channel: [0, 0, 0, 0], capped: false };
    const decide = (k: Corners): boolean => {
      const answer = shouldSplit(k);
      if (answer) triangles++;
      bits.push(answer);
      return answer;
    };
    const shouldSplit = (k: Corners): boolean => {
      if (triangles >= BAKE.maxTriangles) {
        splits.capped = true;
        return false;
      }
      a.set(k[0], k[1], k[2]);
      b.set(k[3], k[4], k[5]);
      c.set(k[6], k[7], k[8]);
      p.set((k[0] + k[3] + k[6]) / 3, (k[1] + k[4] + k[7]) / 3, (k[2] + k[5] + k[8]) / 3).applyMatrix4(matrix);
      world[0] = p.x;
      world[1] = p.y;
      world[2] = p.z;
      if (!insideCabin(world, yaw)) return false;
      const ab = a.distanceTo(b);
      const bc = b.distanceTo(c);
      const ca = c.distanceTo(a);
      if (Math.max(ab, bc, ca) > BAKE.maxEdge) {
        splits.long++;
        return true;
      }
      faceNormal.subVectors(b, a).cross(t1.subVectors(c, a));
      if (faceNormal.lengthSq() === 0) return false;
      faceNormal.normalize();
      const fx = faceNormal.x;
      const fy = faceNormal.y;
      const fz = faceNormal.z;
      const va = bakeAt(a.x, a.y, a.z, fx, fy, fz);
      const vb = bakeAt(b.x, b.y, b.z, fx, fy, fz);
      const vc = bakeAt(c.x, c.y, c.z, fx, fy, fz);
      // The longest edge's middle, as the split would put it, and the middle of the face.
      const [e0, e1] = ab >= bc && ab >= ca ? [a, b] : bc >= ca ? [b, c] : [c, a];
      const [w0, w1] = e0 === a ? [va, vb] : e0 === b ? [vb, vc] : [vc, va];
      const vm = bakeAt((e0.x + e1.x) / 2, (e0.y + e1.y) / 2, (e0.z + e1.z) / 2, fx, fy, fz);
      const vg = bakeAt((a.x + b.x + c.x) / 3, (a.y + b.y + c.y) / 3, (a.z + b.z + c.z) / 3, fx, fy, fz);
      for (let ch = 0; ch < BAKE_CHANNELS; ch++) {
        const limit = (ch === 0 ? BAKE.skyThreshold : BAKE.threshold) * 255;
        if (Math.abs(vm[ch] - (w0[ch] + w1[ch]) / 2) > limit || Math.abs(vg[ch] - (va[ch] + vb[ch] + vc[ch]) / 3) > limit) {
          splits.channel[ch]++;
          return true;
        }
      }
      return false;
    };
    const split = subdivide(soup, decide);
    const splitPos = split.attributes.find((x) => x.name === 'position')!.array;
    const splitNor = split.attributes.find((x) => x.name === 'normal')?.array;
    const { slots, count } = vertexSlots(split);
    const values = new Uint8Array(count * BAKE_CHANNELS);
    const done = new Uint8Array(count);
    for (let i = 0; i < slots.length; i++) {
      const slot = slots[i];
      if (done[slot]) continue;
      done[slot] = 1;
      const v = bakeAt(
        splitPos[i * 3],
        splitPos[i * 3 + 1],
        splitPos[i * 3 + 2],
        splitNor ? splitNor[i * 3] : 0,
        splitNor ? splitNor[i * 3 + 1] : 1,
        splitNor ? splitNor[i * 3 + 2] : 0,
      );
      values.set(v, slot * BAKE_CHANNELS);
    }
    meshes.push({ name, hash, bitCount: bits.count(), bits: bits.bytes(), vertexCount: count, values });
    report.meshes.push({
      name,
      trianglesBefore: before,
      trianglesAfter: splitPos.length / 9,
      vertices: count,
      ms: Math.round(performance.now() - started),
      splits,
    });
  }
  return { file: encodeBake(meshes), report };
}
