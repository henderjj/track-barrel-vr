import { Object3D, SyncedQuaternion, SyncedVector3 } from '@iwsdk/core';
import { describe, expect, it } from 'vitest';
import { patchSyncedAccessors, syncedAccessorsPatched } from '../src/perf/synced-accessors.js';

/**
 * src/perf/synced-accessors.ts moves IWSDK's per-instance accessors onto the
 * prototypes. The synced vectors and quaternions must behave exactly as
 * before: private values until bound, the bound array after, and the
 * quaternion's change callback on every write.
 */
describe('synced accessors on the prototype', () => {
  patchSyncedAccessors();

  it('is in place, and twice is once', () => {
    patchSyncedAccessors();
    expect(syncedAccessorsPatched()).toBe(true);
  });

  it('leaves no accessors of their own on the instances', () => {
    const v = new SyncedVector3();
    const q = new SyncedQuaternion();
    expect(Object.getOwnPropertyDescriptor(v, 'x')).toBeUndefined();
    expect(Object.getOwnPropertyDescriptor(q, '_x')).toBeUndefined();
  });

  it('keeps the values given to the constructor, and the defaults', () => {
    expect(new SyncedVector3(1, 2, 3).toArray()).toEqual([1, 2, 3]);
    expect(new SyncedVector3().toArray()).toEqual([0, 0, 0]);
    expect(new SyncedQuaternion(0.5, 0.5, 0.5, 0.5).toArray()).toEqual([0.5, 0.5, 0.5, 0.5]);
    expect(new SyncedQuaternion().toArray()).toEqual([0, 0, 0, 1]);
  });

  it('reads and writes its own fields until bound, then the array at its offset', () => {
    const v = new SyncedVector3();
    v.set(4, 5, 6);
    expect([v.x, v.y, v.z]).toEqual([4, 5, 6]);
    const store = new Float32Array([9, 9, 1, 2, 3, 9]);
    v.setTarget(store, 2);
    expect(v.toArray()).toEqual([1, 2, 3]);
    v.set(7, 8, 0.5);
    expect(Array.from(store)).toEqual([9, 9, 7, 8, 0.5, 9]);
    store[3] = -1;
    expect(v.y).toBe(-1);
  });

  it('calls the quaternion change callback on writes, bound or not', () => {
    const q = new SyncedQuaternion();
    let changes = 0;
    q._onChange(() => changes++);
    q.set(0, 0, 0, 1);
    expect(changes).toBeGreaterThan(0);
    const store = new Float32Array(4);
    q.setTarget(store, 0);
    changes = 0;
    q.setFromAxisAngle({ x: 0, y: 1, z: 0 } as never, Math.PI / 2);
    expect(changes).toBeGreaterThan(0);
    expect(store[1]).toBeCloseTo(Math.SQRT1_2, 6);
    expect(store[3]).toBeCloseTo(Math.SQRT1_2, 6);
  });

  it('composes an object matrix from bound vectors as from plain ones', () => {
    const plain = new Object3D();
    plain.position.set(1, 2, 3);
    plain.quaternion.set(0, Math.SQRT1_2, 0, Math.SQRT1_2);
    plain.scale.set(2, 2, 2);
    plain.updateMatrix();
    const position = new SyncedVector3().setTarget(new Float32Array([1, 2, 3]));
    const quaternion = new SyncedQuaternion().setTarget(new Float32Array([0, Math.SQRT1_2, 0, Math.SQRT1_2]));
    const scale = new SyncedVector3().setTarget(new Float32Array([2, 2, 2]));
    const synced = new Object3D();
    synced.matrix.compose(position, quaternion, scale);
    for (let i = 0; i < 16; i++) expect(synced.matrix.elements[i]).toBeCloseTo(plain.matrix.elements[i], 6);
  });
});
