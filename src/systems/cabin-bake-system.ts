import { BufferAttribute, BufferGeometry, createSystem, type Mesh } from '@iwsdk/core';
import { bakedMeshIn, soupOf } from '../scene-assets/baked-mesh.js';
import { onSettingChange } from '../live-settings.js';
import { setBakedShading } from '../scene-assets/cabin-light.js';
import { settings } from '../settings.js';
import { applyBake, BAKE_CHANNELS, BAKED_MESHES, type BakeFrame, decodeBake, type MeshBake } from '../sim/cabin-bake.js';

/** Where the bake is shipped (`npm run bake:cabin` writes it). */
export const BAKE_FILE = 'bake/cabin.bin';

interface CabinBakeDebug {
  /** The bake file read, the meshes it was applied to, those it no longer fits (re-bake), triangles drawn, and whether it is shown. */
  state(): { loaded: boolean; applied: string[]; stale: string[]; missing: string[]; triangles: Record<string, number>; on: boolean };
  /** Show the baked shading or not (the `bake` setting does the same). */
  setOn(on: boolean): void;
  /** Bake the cabin as it stands now (turret ahead, hatches open: scripts/bake-cabin.mjs) and return the file, base64. */
  bake(): Promise<{ file: string; report: unknown }>;
}

/**
 * The baked cabin shading (docs/cabin-bake.md, src/sim/cabin-bake.ts):
 * reads public/bake/cabin.bin and gives the hull's and the turret's insides
 * their split faces and the `cabinBake` attribute the shader reads. A mesh
 * the bake no longer fits (changed since `npm run bake:cabin`) keeps its
 * unbaked look and is named in the console and the test hook. The `bake`
 * setting shows it or not, for comparing. Nothing per frame.
 */
export class CabinBakeSystem extends createSystem({}) {
  private loaded = false;
  private readonly applied: string[] = [];
  private readonly stale: string[] = [];
  private readonly missing: string[] = [];
  private readonly triangles: Record<string, number> = {};

  init(): void {
    setBakedShading(settings.bake);
    this.cleanupFuncs.push(
      onSettingChange((key) => {
        if (key === 'bake') setBakedShading(settings.bake);
      }),
    );
    const debug: CabinBakeDebug = {
      state: () => ({
        loaded: this.loaded,
        applied: [...this.applied],
        stale: [...this.stale],
        missing: [...this.missing],
        triangles: { ...this.triangles },
        on: settings.bake,
      }),
      setOn: (on) => setBakedShading(on),
      bake: async () => {
        const { bakeCabin } = await import('../bake/cabin-baker.js');
        const { file, report } = bakeCabin(this.world.scene, (frame) => this.meshFor(frame));
        let text = '';
        for (let i = 0; i < file.length; i += 0x8000) text += String.fromCharCode(...file.subarray(i, i + 0x8000));
        return { file: btoa(text), report };
      },
    };
    (window as unknown as { __cabinBake: CabinBakeDebug }).__cabinBake = debug;
    void this.load();
  }

  /** The baked mesh of `frame` as placed in the scene. */
  private meshFor(frame: BakeFrame): Mesh | null {
    return bakedMeshIn(this.world.getSceneEntity(frame)?.object3D, frame);
  }

  private async load(): Promise<void> {
    let bakes: MeshBake[] | null = null;
    try {
      const res = await fetch(`${import.meta.env.BASE_URL}${BAKE_FILE}`);
      if (res.ok) bakes = decodeBake(new Uint8Array(await res.arrayBuffer()));
    } catch (error) {
      console.warn('[CabinBake] could not read the bake', error);
    }
    this.loaded = bakes !== null;
    if (!bakes) {
      console.warn('[CabinBake] no bake: the cabin draws unbaked (npm run bake:cabin)');
      return;
    }
    for (const { name, frame } of BAKED_MESHES) {
      const mesh = this.meshFor(frame);
      const bake = bakes.find((b) => b.name === name);
      if (!mesh || !bake) {
        this.missing.push(name);
        continue;
      }
      const result = applyBake(soupOf(mesh.geometry), bake);
      if (!result) {
        this.stale.push(name);
        console.warn(`[CabinBake] ${name} has changed since it was baked: drawn unbaked (npm run bake:cabin)`);
        continue;
      }
      const geometry = new BufferGeometry();
      for (const a of result.soup.attributes) geometry.setAttribute(a.name, new BufferAttribute(a.array, a.itemSize));
      geometry.setAttribute('cabinBake', new BufferAttribute(result.bake, BAKE_CHANNELS, true));
      geometry.computeBoundingBox();
      geometry.computeBoundingSphere();
      // The old geometry is the asset's, shared with its prototype: the world disposes it.
      mesh.geometry = geometry;
      this.applied.push(name);
      this.triangles[name] = result.soup.attributes[0].array.length / (3 * result.soup.attributes[0].itemSize);
    }
    console.info(`[CabinBake] applied ${this.applied.join(', ') || 'none'}${this.stale.length ? `; stale ${this.stale.join(', ')}` : ''}`);
  }
}
