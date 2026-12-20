/**
 * Draws the top-down map of each of the game's maps for the docs
 * (docs/world-map.md) from the game's own numbers: bundles
 * scripts/world-map.ts with esbuild, renders the page it builds for each
 * map in headless Chromium and saves a PNG.
 *
 *   node scripts/draw-map.mjs [out-dir]
 *
 * (`CHROMIUM_PATH=/path/to/chrome` to use a Chromium other than Playwright's own.)
 *
 * The default is docs/images/: world-map.png for the training area,
 * world-map-<id>.png for each other map. Run it again after moving
 * anything on the ground (the range, the course, the lanes, the enemies,
 * the obstacles) and commit the new pictures with the change.
 */

import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import { chromium } from 'playwright';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = resolve(process.argv[2] ?? join(root, 'docs/images'));
const work = mkdtempSync(join(tmpdir(), 'world-map-'));

try {
  const bundle = join(work, 'world-map.mjs');
  await build({
    entryPoints: [join(root, 'scripts/world-map.ts')],
    bundle: true,
    platform: 'node',
    format: 'esm',
    outfile: bundle,
    logLevel: 'warning',
  });
  const { worldMapPage, mapSize, MAPS } = await import(pathToFileURL(bundle).href);

  // CHROMIUM_PATH: a Chromium of another version than Playwright's own download, if that is what the machine has.
  const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
  try {
    for (const map of MAPS) {
      const page = join(work, `${map.id}.html`);
      writeFileSync(page, worldMapPage(map));
      const size = mapSize(map);
      // A finite map is drawn whole: at one pixel a metre it is big enough as it is.
      const tab = await browser.newPage({ viewport: size, deviceScaleFactor: map.repeats ? 2 : 1 });
      await tab.goto(pathToFileURL(page).href);
      await tab.waitForSelector('body[data-ready="1"]');
      const out = join(outDir, map.id === 'training' ? 'world-map.png' : `world-map-${map.id}.png`);
      await tab.locator('#map').screenshot({ path: out });
      await tab.close();
      console.log(`${map.name}: ${out}`);
    }
  } finally {
    await browser.close();
  }
} finally {
  rmSync(work, { recursive: true, force: true });
}
