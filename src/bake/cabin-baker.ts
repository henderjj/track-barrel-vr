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
  encodeBake,
  hashPositions,
  lightSpread,
  type MeshBake,
  neighbours,
  pickFaces,
  samplePattern,
  smoothBake,
  subdivide,
  UNBAKED_BLOCKERS,
  VERTEX_BURIED,
  VERTEX_OUTSIDE,
  VERTEX_SEEN,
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
    /** Faces split (inside the cabin), and vertices found buried under a fitting (given their neighbours' bake). */
    picked: number;
    buried: number;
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
    if (!mesh.isMesh || (mesh as { isSkinnedMesh?: boolean }).isSkinnedMesh || (mesh as { isInstancedMesh?: boolean }).isInstancedMesh)
      return;
    // What a player carries off or loads, and the lamps' glowing lenses (the light itself).
    for (let up: Object3D | null = mesh; up; up = up.parent) if (UNBAKED_BLOCKERS.includes(up.name)) return;
    const material = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
    if (material && material.transparent && material.opacity < 0.6) return;
    // The sky's dome is a 1 m ball round the origin, drawn behind everything: it writes no depth, and blocks nothing.
    if (material && !material.depthWrite) return;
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

  /** Cast a ray: whether it meets anything within `far`; if so `hit` says how far, and whether it met that face from behind (it started inside something). */
  const hit = { distance: 0, behind: false };
  const cast = (from: Vector3, towards: Vector3, far: number): boolean => {
    ray.origin.copy(from);
    ray.direction.copy(towards);
    const found = bvh.raycastFirst(ray, DoubleSide, 0, far);
    if (!found) return false;
    hit.distance = found.distance;
    hit.behind = found.face != null && found.face.normal.dot(towards) > 0;
    return true;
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

    /** The bake at a vertex, both in the mesh's own space: its values, whether it is inside the cabin, and whether it is buried. */
    const bakeAt = (
      x: number,
      y: number,
      z: number,
      nx: number,
      ny: number,
      nz: number,
      out: Uint8Array,
    ): 'outside' | 'buried' | 'seen' => {
      p.set(x, y, z).applyMatrix4(matrix);
      world[0] = p.x;
      world[1] = p.y;
      world[2] = p.z;
      if (!insideCabin(world, yaw)) {
        out.fill(255);
        return 'outside';
      }
      n.set(nx, ny, nz).applyMatrix3(normalMatrix).normalize();
      origin.copy(p).addScaledVector(n, BAKE.lift);
      // The sky's light let in: cosine-weighted rays over the half-sphere, a fixed pattern turned to the face. A
      // blocker darkens by how near it is.
      t1.set(Math.abs(n.x) < 0.9 ? 1 : 0, Math.abs(n.x) < 0.9 ? 0 : 1, 0)
        .cross(n)
        .normalize();
      t2.copy(n).cross(t1);
      let open = 0;
      let inside = 0;
      for (let s = 0; s < BAKE.skyRays; s++) {
        const r = Math.sqrt(skyPattern[s * 2]);
        const phi = 2 * Math.PI * skyPattern[s * 2 + 1];
        const up = Math.sqrt(Math.max(0, 1 - r * r));
        dir
          .copy(t1)
          .multiplyScalar(r * Math.cos(phi))
          .addScaledVector(t2, r * Math.sin(phi))
          .addScaledVector(n, up);
        if (!cast(origin, dir, BAKE.skyReach)) open++;
        else {
          open += hit.distance / BAKE.skyReach;
          if (hit.behind) inside++;
        }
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
          if (dir.dot(n) <= 0 || far <= 0 || !cast(origin, dir, far)) seen++;
        }
        out[slot] = Math.round((255 * seen) / BAKE.lightRays);
      }
      return inside >= BAKE.buried * BAKE.skyRays ? 'buried' : 'seen';
    };

    const soup = soupOf(source.geometry);
    const position = soup.attributes.find((a) => a.name === 'position')!;
    const hash = hashPositions(position.array);
    const before = position.array.length / 9;
    const bits = bitWriter();
    let picked = 0;
    // A face is split where its middle is inside the cabin, and so is any neighbour in its plane whose shared edge
    // reaches into the cabin: one left whole there would leave T-junctions along that edge.
    const answers = pickFaces(soup, (x, y, z) => {
      p.set(x, y, z).applyMatrix4(matrix);
      world[0] = p.x;
      world[1] = p.y;
      world[2] = p.z;
      return insideCabin(world, yaw);
    });
    let asked = 0;
    const split = subdivide(soup, () => {
      const answer = answers[asked++];
      if (answer) picked++;
      bits.push(answer);
      return answer;
    });
    const splitPos = split.attributes.find((x) => x.name === 'position')!.array;
    const splitNor = split.attributes.find((x) => x.name === 'normal')?.array;
    const { slots, count } = vertexSlots(split);

    // Each distinct vertex's bake as cast.
    const raw = new Uint8Array(count * BAKE_CHANNELS);
    const state = new Uint8Array(count); // 0 not yet, then VERTEX_OUTSIDE, VERTEX_BURIED or VERTEX_SEEN
    const sample = new Uint8Array(BAKE_CHANNELS);
    for (let i = 0; i < slots.length; i++) {
      const slot = slots[i];
      if (state[slot]) continue;
      const result = bakeAt(
        splitPos[i * 3],
        splitPos[i * 3 + 1],
        splitPos[i * 3 + 2],
        splitNor ? splitNor[i * 3] : 0,
        splitNor ? splitNor[i * 3 + 1] : 1,
        splitNor ? splitNor[i * 3 + 2] : 0,
        sample,
      );
      raw.set(sample, slot * BAKE_CHANNELS);
      state[slot] = result === 'outside' ? VERTEX_OUTSIDE : result === 'buried' ? VERTEX_BURIED : VERTEX_SEEN;
    }
    const values = smoothBake(raw, state, neighbours(slots, count), count);
    const buried = state.reduce((sum, s) => sum + (s === VERTEX_BURIED ? 1 : 0), 0);
    meshes.push({ name, hash, bitCount: bits.count(), bits: bits.bytes(), vertexCount: count, values });
    report.meshes.push({
      name,
      trianglesBefore: before,
      trianglesAfter: splitPos.length / 9,
      vertices: count,
      ms: Math.round(performance.now() - started),
      picked,
      buried,
    });
  }
  return { file: encodeBake(meshes), report };
}
