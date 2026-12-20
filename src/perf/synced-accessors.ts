import { SyncedQuaternion, SyncedVector3 } from '@iwsdk/core';

/**
 * IWSDK 1.2.0 ties each entity's `position`, `scale` and `quaternion` to the
 * ECS's Float32Arrays with SyncedVector3 and SyncedQuaternion
 * (@iwsdk/core dist/transform). Each instance defines its own x/y/z (or
 * _x/_y/_z/_w) accessors, as new closures, in its constructor. So no two
 * entities' vectors share a shape, every read of `x` is a slow generic
 * property lookup, and each one returns its float as a new heap number.
 * three.js reads them for every entity every frame (`updateMatrix`
 * composes position, quaternion and scale), which made about 40 KB of the
 * game's 120 KB of garbage a frame (headless, 2026-12-20): garbage the
 * collector stops the page to clear, and a likely cause of the headset's
 * occasional dropped frames.
 *
 * This defines the same accessors once, on the classes' prototypes, and
 * turns the per-instance ones off, so V8 can inline the reads. Their
 * behaviour is IWSDK's: read and write the target array when bound,
 * private fields otherwise, and the quaternion's setters call its change
 * callback. Call it before `World.create()`, so every entity's vectors are
 * made after it. Remove it once IWSDK defines these on the prototype.
 *
 * One difference from IWSDK's: its constructors reset the private fields
 * after the base class's constructor has set them, which their own
 * accessors survived (they were defined last) and prototype accessors
 * don't, so values given to the constructor are kept in `__ix` and friends
 * and put back. IWSDK itself always constructs them with the defaults.
 */

interface SyncedFields {
  target: Float32Array | null | undefined;
  targetOffset: number;
  [field: string]: unknown;
}

let patched = false;

/** Whether the patch is in place (tests). */
export function syncedAccessorsPatched(): boolean {
  return patched;
}

export function patchSyncedAccessors(): void {
  if (patched) return;
  patched = true;
  defineSynced(SyncedVector3.prototype, ['x', 'y', 'z'], false);
  defineSynced(SyncedQuaternion.prototype, ['_x', '_y', '_z', '_w'], true);
}

function defineSynced(proto: object, keys: readonly string[], onChange: boolean): void {
  const names = keys.map((key) => key.replace(/^_/, ''));
  for (let k = 0; k < keys.length; k++) {
    const own = `__${names[k]}`;
    const early = `__i${names[k]}`;
    Object.defineProperty(proto, keys[k], {
      get(this: SyncedFields): number {
        const target = this.target;
        return target ? target[this.targetOffset + k] : (this[own] as number);
      },
      set(this: SyncedFields, value: number) {
        const target = this.target;
        if (target) {
          target[this.targetOffset + k] = value;
        } else {
          // Before IWSDK's constructor has set `target` (null), the base class's constructor is setting the starting value.
          if (target === undefined) this[early] = value;
          this[own] = value;
        }
        if (onChange) (this as unknown as { _onChangeCallback(): void })._onChangeCallback();
      },
      enumerable: true,
      configurable: true,
    });
  }
  // IWSDK's constructor ends by calling setupProperties(), which defined the per-instance accessors.
  (proto as { setupProperties(): void }).setupProperties = function setupProperties(this: SyncedFields): void {
    for (const name of names) {
      const early = this[`__i${name}`];
      if (early !== undefined) this[`__${name}`] = early;
    }
  };
}
