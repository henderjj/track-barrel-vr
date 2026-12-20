import { type Object3D, PanelUISystem, UIKitDocument, type World } from '@iwsdk/core';

/**
 * IWSDK 1.2.0's PanelUISystem finds the UIKit documents to tick by walking
 * the whole scene and the camera every frame, into a new Set (its
 * `update`, @iwsdk/core dist/ui/ui.js). The scene holds over 2,000
 * objects, most of them the closed menus' elements, so the walk was the
 * single biggest per-frame cost measured (docs/perf-tools.md).
 *
 * This keeps the documents in a list instead, walked again every frame
 * until it finds one (the start screen and menu panels arrive with the
 * scene) and then every RESCAN_MS, so a panel added later is ticked within
 * half a second, at any frame rate. Each frame it ticks the listed
 * documents exactly as IWSDK does, skipping any disposed since. Remove this
 * once IWSDK caches its documents itself.
 */

/** Time between walks once a document has been found, ms. */
const RESCAN_MS = 500;

export function patchPanelUiScan(world: World): void {
  const system = world.getSystem(PanelUISystem);
  if (!system) return;
  const docs: UIKitDocument[] = [];
  let lastScan = -Infinity;
  const collect = (object: Object3D): void => {
    if (object instanceof UIKitDocument && !object.disposed && !docs.includes(object)) docs.push(object);
  };
  const rescan = (): void => {
    docs.length = 0;
    world.scene.traverse(collect);
    world.camera.traverse(collect);
  };
  system.update = (delta: number): void => {
    const now = performance.now();
    if (docs.length === 0 || now - lastScan >= RESCAN_MS) {
      rescan();
      lastScan = now;
    }
    for (let i = 0; i < docs.length; i++) {
      const doc = docs[i];
      if (doc.disposed) continue;
      (doc.rootElement as { update?: (ms: number) => void }).update?.(delta * 1000);
    }
  };
}
