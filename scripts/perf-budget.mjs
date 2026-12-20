/**
 * The performance budget check (docs/testing.md#performance-budget): loads
 * the built game in a few fixed scenes and counts what the renderer draws
 * and holds (draw calls, triangles, shader programs, geometries, textures,
 * scene objects). Counts don't depend on how fast the runner is, unlike
 * frame times, so this can run on CI's software-rendering runners.
 *
 * Each count must stay under its scene's budget in test/perf-budget.json:
 * the count when the budget was last set, plus HEADROOM, and never above
 * the house limits (150 draw calls, 500,000 triangles; the
 * build-coop-vr-feature skill). A change that needs more raises the budget
 * on purpose, in the same pull request: `npm run test:budget -- --update`
 * rewrites the file from this run's counts, so the diff shows what grew.
 *
 * Run `npm run build` first. Locally, CHROMIUM_PATH can name a Chromium to
 * use (in a cloud container, /opt/pw-browsers/chromium).
 */
import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { chromium } from 'playwright';

const PORT = 4183;
const BASE = `https://localhost:${PORT}/`;
const BUDGET_FILE = new URL('../test/perf-budget.json', import.meta.url);
/** How much more than the measured count a budget allows. */
const HEADROOM = 0.15;
/** The house limits, whatever a budget says. */
const LIMITS = { drawCalls: 150, triangles: 500000 };
/** Seconds the counts are sampled over once a scene is set up; the highest count is kept (AI tanks move). */
const SAMPLE_SECONDS = 6;
const UPDATE = process.argv.includes('--update');

/** The scenes, each in a fresh page from the driver's seat: the training area, a battle with the troop, capture the flag on Two Farms. */
const SCENES = [
  { name: 'range', seat: 'driver', map: 'training', setup: null },
  { name: 'battle', seat: 'driver', map: 'training', setup: 'window.__combat.start(2, false)' },
  { name: 'flag', seat: 'driver', map: 'two-farms', setup: 'window.__ctf.start()' },
];

/** What is counted, and what each means, for the report. */
const METRICS = {
  drawCalls: 'draw calls in the main view',
  triangles: 'triangles drawn in the main view',
  sceneTriangles: 'triangles of every visible mesh, wherever the camera looks',
  visibleMeshes: 'visible meshes, wherever the camera looks',
  programs: 'shader programs compiled',
  geometries: 'geometries on the GPU',
  textures: 'textures on the GPU',
  objects: 'objects in the scene graph',
};

const children = [];

function start(command, args, readyText) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: ['ignore', 'pipe', 'pipe'], env: process.env, detached: true });
    children.push(child);
    let output = '';
    const timer = setTimeout(() => reject(new Error(`${command} ${args.join(' ')} did not start:\n${output}`)), 30000);
    const onData = (data) => {
      output += data;
      if (output.includes(readyText)) {
        clearTimeout(timer);
        resolve(child);
      }
    };
    child.stdout.on('data', onData);
    child.stderr.on('data', onData);
    child.on('exit', (code) => reject(new Error(`${command} exited with ${code}:\n${output}`)));
  });
}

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

/** Counted in the page: the renderer's last main-view render, and the scene graph. */
function countInPage() {
  const world = window.__debug.world;
  const renderer = world.renderer;
  let objects = 0;
  let visibleMeshes = 0;
  let sceneTriangles = 0;
  const shown = (o) => {
    for (let p = o; p; p = p.parent) if (!p.visible) return false;
    return true;
  };
  world.scene.traverse((o) => {
    objects++;
    if (!(o.isMesh || o.isLine || o.isPoints) || !shown(o)) return;
    visibleMeshes++;
    const g = o.geometry;
    const vertices = g.index ? g.index.count : (g.attributes.position?.count ?? 0);
    const drawn = Number.isFinite(g.drawRange?.count) ? Math.min(vertices, g.drawRange.count) : vertices;
    if (o.isMesh) sceneTriangles += Math.floor(drawn / 3) * (o.isInstancedMesh ? o.count : 1);
  });
  return {
    drawCalls: renderer.info.render.calls,
    triangles: renderer.info.render.triangles,
    sceneTriangles,
    visibleMeshes,
    programs: renderer.info.programs?.length ?? 0,
    geometries: renderer.info.memory.geometries,
    textures: renderer.info.memory.textures,
    objects,
  };
}

async function measure(browser, scene) {
  const context = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 640, height: 360 } });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  // The HUD off (it is drawn after the view and would be counted); the parking brake off and the engine running, as the tests have it.
  await page.goto(`${BASE}?hud=0&brake=0&engine=running`);
  await waitFor('the game to load', () => page.evaluate(() => (window.__net?.session.state ?? 'loading') !== 'loading'), 90000);
  await page.evaluate((seat) => window.__practice.sitIn(seat), scene.seat);
  if (scene.setup) await page.evaluate(scene.setup);
  // Set up: on the scene's map with any switch over (its fade done), then a moment for the first frames.
  await waitFor(
    `the ${scene.map} map`,
    () =>
      page.evaluate((map) => {
        const s = window.__map.state();
        return s.id === map && s.drawn === map && s.phase === 'shown';
      }, scene.map),
    120000,
  );
  await page.waitForTimeout(3000);
  const counts = {};
  const deadline = Date.now() + SAMPLE_SECONDS * 1000;
  do {
    const now = await page.evaluate(countInPage);
    for (const [key, value] of Object.entries(now)) counts[key] = Math.max(counts[key] ?? 0, value);
    await page.waitForTimeout(500);
  } while (Date.now() < deadline);
  await context.close();
  return { counts, errors };
}

/** The budget for a measured count: the count plus headroom, capped by the house limit. */
function budgetFor(key, count) {
  const budget = Math.ceil(count * (1 + HEADROOM));
  return LIMITS[key] ? Math.min(budget, LIMITS[key]) : budget;
}

async function main() {
  let budgets = {};
  try {
    budgets = JSON.parse(readFileSync(BUDGET_FILE, 'utf8')).scenes ?? {};
  } catch {
    if (!UPDATE) throw new Error('test/perf-budget.json is missing: run with --update to make it');
  }
  await start('npx', ['vite', 'preview', '--port', String(PORT), '--strictPort'], 'Local');
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH || undefined,
    args: [
      '--use-angle=swiftshader',
      '--enable-unsafe-swiftshader',
      '--ignore-gpu-blocklist',
      '--autoplay-policy=no-user-gesture-required',
    ],
  });
  const report = {};
  const failures = [];
  try {
    for (const scene of SCENES) {
      const { counts, errors } = await measure(browser, scene);
      report[scene.name] = counts;
      const budget = budgets[scene.name] ?? {};
      console.log(`\n${scene.name}`);
      for (const key of Object.keys(METRICS)) {
        const count = counts[key];
        const limit = Math.min(budget[key] ?? Infinity, LIMITS[key] ?? Infinity);
        const over = !UPDATE && count > limit;
        if (over) failures.push(`${scene.name}: ${METRICS[key]} ${count}, budget ${limit}`);
        console.log(
          `  ${over ? 'OVER' : 'ok  '}  ${key.padEnd(15)} ${String(count).padStart(8)}  budget ${Number.isFinite(limit) ? limit : '-'}`,
        );
      }
      if (errors.length > 0) failures.push(`${scene.name}: console errors: ${errors.slice(0, 3).join(' | ')}`);
    }
  } finally {
    await browser.close();
  }
  mkdirSync('artifacts', { recursive: true });
  writeFileSync('artifacts/perf-budget-report.json', `${JSON.stringify(report, null, 2)}\n`);
  if (UPDATE) {
    const scenes = {};
    for (const [name, counts] of Object.entries(report)) {
      scenes[name] = Object.fromEntries(Object.entries(counts).map(([key, count]) => [key, budgetFor(key, count)]));
    }
    const file = {
      about: `Per-scene budgets for scripts/perf-budget.mjs: each is the count when last set plus ${HEADROOM * 100}%, capped at ${LIMITS.drawCalls} draw calls and ${LIMITS.triangles} triangles. Raise one on purpose with npm run test:budget -- --update (docs/testing.md#performance-budget).`,
      scenes,
    };
    writeFileSync(BUDGET_FILE, `${JSON.stringify(file, null, 2)}\n`);
    console.log('\nBudgets written to test/perf-budget.json.');
  }
  if (failures.length > 0) {
    console.log(`\n${failures.length} over budget:`);
    for (const f of failures) {
      console.log(`  ${f}`);
      if (process.env.GITHUB_ACTIONS) console.log(`::error title=Over the performance budget::${f}`);
    }
    process.exitCode = 1;
  } else {
    console.log('\nEvery count is within its budget.');
  }
}

main()
  .catch((error) => {
    console.error(`ERROR  ${error.message}`);
    process.exitCode = 1;
  })
  .finally(() => {
    for (const child of children) {
      try {
        process.kill(-child.pid);
      } catch {
        // Already gone.
      }
    }
  });
