import { type Object3D, PanelDocument, PanelUISystem, UIKitDocument, type World } from '@iwsdk/core';
import { panels } from './panel-ui.js';

/**
 * IWSDK 1.2.0's PanelUISystem finds the UIKit documents to tick by walking
 * the whole scene and the camera every frame, into a new Set (its
 * `update`, @iwsdk/core dist/ui/ui.js). The scene holds over 3,000
 * objects, most of them the menus' elements, so the walk was the single
 * biggest per-frame cost measured (docs/perf-tools.md).
 *
 * The first version of this patch walked again every half second, which
 * left a 2 to 3 ms spike twice a second (headless, 2026-12-20): enough to
 * drop a frame on the headset. Now nothing walks once the documents are
 * known. They are the game's panels (`panels` in panel-ui.ts, the start
 * screen and the game menu, each a UIKitML asset with its document) and
 * any panel IWSDK made from a PanelUI component (its PanelDocument). The
 * list is rebuilt only when either count changes, and the scene is walked
 * only while neither has given a document yet (the first frames). Each
 * frame ticks the listed documents exactly as IWSDK does, skipping any
 * disposed since. Remove this once IWSDK caches its documents itself.
 */
export function patchPanelUiScan(world: World): void {
  const system = world.getSystem(PanelUISystem);
  if (!system) return;
  const configured = (system.queries as { configuredPanels?: { entities: Set<{ index: number }> } }).configuredPanels;
  const docs: UIKitDocument[] = [];
  let panelCount = -1;
  let configuredCount = -1;
  const add = (doc: UIKitDocument | null | undefined): void => {
    if (doc instanceof UIKitDocument && !doc.disposed && !docs.includes(doc)) docs.push(doc);
  };
  const collect = (object: Object3D): void => {
    if (object instanceof UIKitDocument) add(object);
  };
  const rebuild = (): void => {
    docs.length = 0;
    for (const panel of panels) add(panel.asset.document);
    if (configured) {
      for (const entity of configured.entities) add(PanelDocument.data.document[entity.index] as UIKitDocument | undefined);
    }
    if (docs.length === 0) {
      world.scene.traverse(collect);
      world.camera.traverse(collect);
    }
  };
  system.update = (delta: number): void => {
    const configuredNow = configured?.entities.size ?? 0;
    if (docs.length === 0 || panels.size !== panelCount || configuredNow !== configuredCount) {
      panelCount = panels.size;
      configuredCount = configuredNow;
      rebuild();
    }
    for (let i = 0; i < docs.length; i++) {
      const doc = docs[i];
      if (doc.disposed) continue;
      (doc.rootElement as { update?: (ms: number) => void }).update?.(delta * 1000);
    }
  };
}
