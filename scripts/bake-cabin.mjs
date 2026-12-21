/**
 * Bake the cabin's shading (docs/cabin-bake.md): loads the built game with
 * both hatches open and the turret ahead, runs the bake in the page
 * (window.__cabinBake.bake(), src/bake/cabin-baker.ts) and writes
 * public/bake/cabin.bin. Re-run it after changing the hull's or the
 * turret's insides, or anything that stands in them: test/cabin-bake.test.ts
 * fails while the bake is stale.
 *
 *   npm run bake:cabin            (builds first)
 *
 * Locally, CHROMIUM_PATH can name a Chromium to use (in a cloud container,
 * /opt/pw-browsers/chromium).
 */
import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { chromium } from 'playwright';

const PORT = 4185;
const BASE = `https://localhost:${PORT}/`;
const OUT = new URL('../public/bake/cabin.bin', import.meta.url);

const build = spawnSync('npx', ['vite', 'build'], { stdio: 'inherit' });
if (build.status !== 0) process.exit(build.status ?? 1);

const server = spawn('npx', ['vite', 'preview', '--port', String(PORT), '--strictPort'], {
  stdio: ['ignore', 'pipe', 'pipe'],
  detached: true,
});
const stop = () => {
  if (server.pid === undefined) return;
  try {
    process.kill(-server.pid, 'SIGTERM');
  } catch {
    // Already gone.
  }
};
process.on('exit', stop);
await new Promise((resolve, reject) => {
  let output = '';
  const timer = setTimeout(() => reject(new Error(`vite preview did not start:\n${output}`)), 30000);
  const onData = (data) => {
    output += data;
    if (output.includes('Local')) {
      clearTimeout(timer);
      resolve();
    }
  };
  server.stdout.on('data', onData);
  server.stderr.on('data', onData);
});

async function waitFor(label, fn, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  let last;
  while (Date.now() < deadline) {
    last = await fn();
    if (last) return last;
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error(`Timed out waiting for ${label} (last: ${JSON.stringify(last)})`);
}

const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || undefined,
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-certificate-errors'],
});
try {
  const page = await browser.newPage({ ignoreHTTPSErrors: true, viewport: { width: 640, height: 360 } });
  page.on('pageerror', (e) => console.error('page error:', e.message));
  await page.goto(`${BASE}?hud=0&brake=0&engine=running&hatches=both&scatter=0`);
  await waitFor('the game to load', () => page.evaluate(() => (window.__net?.session.state ?? 'loading') !== 'loading'), 90000);
  // Both lids swung open (their plugs hidden), the turret dead ahead.
  await waitFor(
    'the hatches open and the turret ahead',
    () =>
      page.evaluate(() => {
        const h = window.__hatches?.state();
        const yaw = window.__interior?.state().yaw ?? 1;
        return h && h.lids.driver === 1 && h.lids.gunner === 1 && Math.abs(yaw) < 1e-6;
      }),
    60000,
  );
  await page.waitForTimeout(1000);
  console.info('Baking (a minute or two)...');
  const { file, report } = await page.evaluate(() => window.__cabinBake.bake());
  const bytes = Buffer.from(file, 'base64');
  mkdirSync(new URL('../public/bake/', import.meta.url), { recursive: true });
  writeFileSync(OUT, bytes);
  console.info(JSON.stringify(report, null, 2));
  console.info(`Wrote public/bake/cabin.bin (${(bytes.length / 1024).toFixed(0)} KB)`);
} finally {
  await browser.close();
  stop();
}
