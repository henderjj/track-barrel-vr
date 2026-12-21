import {
  createSystem,
  DirectionalLight,
  IBLGradient,
  type InstancedMesh,
  Matrix4,
  type MeshBasicMaterial,
  type Object3D,
  Vector3,
} from '@iwsdk/core';
import { onSettingChange } from '../live-settings.js';
import { createBlobShadows } from '../scene-assets/blob-shadows.js';
import { settings } from '../settings.js';
import { activeMap } from '../sim/maps/active-map.js';
import { BLOB, BLOB_FOOTPRINTS, type BlobKind, blobAway, blobScale, type SunLook } from '../sim/sun.js';
import { lookNow, weatherSpec } from '../sim/weather.js';

/** A thing on the ground that lies on a blob shadow: one mesh, or every drawn instance of an instanced one. */
interface Caster {
  object: Object3D;
  kind: BlobKind;
  instanced: boolean;
}

const casters: Caster[] = [];

/**
 * `object` (a child of the ground, posed by its system) lies on a blob
 * shadow of `kind` whenever it is shown; an InstancedMesh's drawn
 * instances (its `count`) each lie on one. Call once, when it is made;
 * dropped once it leaves the ground.
 */
export function castsBlob(object: Object3D, kind: BlobKind): void {
  casters.push({ object, kind, instanced: (object as InstancedMesh).isInstancedMesh === true });
}

interface SunDebug {
  state(): {
    sun: boolean;
    blobs: boolean;
    intensity: number;
    sky: number;
    /** The light's direction (towards the sun) in the scene's frame, which turns as the tank turns. */
    towards: number[];
    /** Blobs drawn last frame, by kind. */
    drawn: Record<string, number>;
    count: number;
  };
}

/**
 * The sun and the blob shadows (docs/sun.md). The sun is one directional
 * light, made once at the start and never hidden (adding or hiding a light
 * later would recompile every lit shader), placed each frame where the
 * ground's turn puts it, so it stays put in the sky as the world turns
 * round the tank; the Sun setting turns its intensity down to nothing
 * rather than taking it away. Inside the cabin the shader drops it (src/scene-assets/cabin-light.ts).
 *
 * Each frame it lays a blob under the crew's tank and under every shown
 * thing given `castsBlob`, all in one instanced mesh on the ground. After
 * every system that poses them, before the sights draw their pictures.
 */
export class SunSystem extends createSystem({}) {
  private ground: Object3D | null = null;
  private light!: DirectionalLight;
  private blobs!: InstancedMesh;
  private look: SunLook | null = null;
  private sunOn = true;
  /** The level whose sky's strength was set. */
  private level: unknown = null;
  private readonly matrix = new Matrix4();
  private readonly local = new Matrix4();
  private readonly own = new Matrix4();
  private readonly scale = new Vector3();
  /** Towards the sun in the ground's frame, 100 m. */
  private readonly from = new Vector3();
  private readonly towards = new Vector3();
  private readonly size: [number, number] = [0, 0];
  private readonly away: [number, number] = [0, 0];
  private readonly drawn: Record<BlobKind, number> = { own: 0, ally: 0, enemyTank: 0, truck: 0, gun: 0, remains: 0 };
  /** Each kind's blob in its thing's frame: to the footprint's middle, lifted, stretched. */
  private readonly shapes = new Map<BlobKind, Matrix4>();

  init(): void {
    const groundEntity = this.world.getSceneEntity('ground') ?? null;
    this.ground = groundEntity?.object3D ?? null;
    for (const kind of Object.keys(BLOB_FOOTPRINTS) as BlobKind[]) {
      const f = BLOB_FOOTPRINTS[kind];
      blobScale(kind, this.size);
      this.shapes.set(kind, new Matrix4().makeScale(this.size[0], 1, this.size[1]).setPosition(0, f.y + BLOB.lift, f.z));
    }
    this.light = new DirectionalLight(0xffffff, 0);
    this.light.name = 'Sun';
    // Not on the ground, though it turns with it: MapSystem hides the ground while it switches maps, and a light
    // hidden for a frame changes every lit shader's light count, which compiles them all again (twice).
    // It shines from its place towards its target, left at the origin.
    this.world.createTransformEntity(this.light, { persistent: true });
    this.blobs = createBlobShadows();
    if (groundEntity) this.world.createTransformEntity(this.blobs, { parent: groundEntity });
    else console.warn('[Sun] no ground in the scene');
    this.applyLook();
    this.cleanupFuncs.push(
      onSettingChange((key) => {
        if (key === 'sun') this.applyLook();
      }),
    );
    (window as unknown as { __sun: SunDebug }).__sun = {
      state: () => {
        this.towards.copy(this.light.position).normalize();
        return {
          sun: settings.sun,
          blobs: settings.blobs,
          intensity: this.light.intensity,
          sky: this.world.scene.environmentIntensity,
          towards: this.towards.toArray().map((v) => Math.round(v * 1000) / 1000),
          drawn: { ...this.drawn },
          count: this.blobs.count,
        };
      },
    };
  }

  update(): void {
    // A new map's sun, the setting, or the level (loaded after init, its sky's strength from the scene file).
    // The weather's sun or moon (F5.11) is a look of its own.
    if (this.look !== lookNow(activeMap()).sun || this.sunOn !== settings.sun || this.level !== this.world.activeLevel.peek())
      this.applyLook();
    // The sun stays put in the sky as the ground turns round the tank: its place turns with the ground.
    if (this.ground) this.light.position.copy(this.from).applyQuaternion(this.ground.quaternion);
    this.layBlobs();
  }

  /** The active map's sun, or none with the setting off; the sky's light beside it. */
  private applyLook(): void {
    const look = lookNow(activeMap()).sun;
    this.look = look;
    this.sunOn = settings.sun;
    // 100 m up its line, in the ground's frame; only the direction counts.
    this.from.set(look.from[0], look.from[1], look.from[2]).setLength(100);
    this.light.position.copy(this.from);
    this.light.color.setHex(look.color);
    this.light.intensity = this.sunOn ? look.intensity : 0;
    // Faint shadows under a grey sky, none to speak of in fog (F5.11): the material's opacity scales the blobs' darkness.
    (this.blobs.material as MeshBasicMaterial).opacity = weatherSpec().shadow;
    const sky = this.sunOn ? look.sky : 1;
    const level = this.world.activeLevel.peek();
    this.level = level;
    if (level?.hasComponent(IBLGradient) && level.getValue(IBLGradient, 'intensity') !== sky) {
      level.setValue(IBLGradient, 'intensity', sky);
      level.setValue(IBLGradient, '_needsUpdate', true);
    }
  }

  /** A blob under the crew's tank and each shown caster, pushed away from the sun. */
  private layBlobs(): void {
    for (const kind in this.drawn) this.drawn[kind as BlobKind] = 0;
    const ground = this.ground;
    if (ground == null || !settings.blobs || !ground.visible) {
      this.blobs.count = 0;
      return;
    }
    blobAway(lookNow(activeMap()).sun.from, this.away);
    let n = 0;
    // The crew's tank sits at the origin: in the ground's frame it is where the ground's inverse puts it.
    this.own.compose(ground.position, ground.quaternion, this.scale.set(1, 1, 1)).invert();
    n = this.lay(n, this.own, 'own');
    for (let i = casters.length - 1; i >= 0; i--) {
      const c = casters[i];
      if (c.object.parent !== ground) {
        // Gone with its map (or never on the ground): forget it.
        if (c.object.parent == null) casters.splice(i, 1);
        continue;
      }
      if (!c.object.visible) continue;
      if (c.instanced) {
        const mesh = c.object as InstancedMesh;
        for (let k = 0; k < mesh.count && n < BLOB.capacity; k++) {
          mesh.getMatrixAt(k, this.local);
          n = this.lay(n, this.local, c.kind);
        }
      } else {
        const o = c.object;
        this.local.compose(o.position, o.quaternion, o.scale);
        n = this.lay(n, this.local, c.kind);
      }
    }
    this.blobs.count = n;
    if (n > 0) this.blobs.instanceMatrix.needsUpdate = true;
  }

  /** Blob `n` under a thing of `kind` posed by `pose` (in the ground's frame); the next free index. */
  private lay(n: number, pose: Matrix4, kind: BlobKind): number {
    if (n >= BLOB.capacity) return n;
    this.matrix.multiplyMatrices(pose, this.shapes.get(kind)!);
    const e = this.matrix.elements;
    e[12] += this.away[0];
    e[14] += this.away[1];
    this.blobs.setMatrixAt(n, this.matrix);
    this.drawn[kind]++;
    return n + 1;
  }
}
