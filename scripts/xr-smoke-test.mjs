#!/usr/bin/env node
/**
 * Headless XR smoke test.
 *
 * Drives the IWSDK managed browser (an emulated Meta Quest 3, through IWER,
 * IWSDK's browser-based XR emulator) with the @iwsdk/cli surface:
 *
 *  0. enters an immersive session, picks a seat and then Free drive on HQ, the
 *     start screen with a controller ray, and works the game menu (Y) with
 *     the ray, its tabs included (later steps show a control's tab through
 *     the menu's hook before ray-clicking the control);
 *  0b. calibrates (F1.2): seated, the head held still puts the eyes on the
 *     seat's eye point and the sign goes by itself; standing,
 *     the eyes land on the same point;
 *  1. checks this player's own hands are drawn and posed by the controller
 *     (flat, fist, point, thumbs-up);
 *  1b. sits in the driver's seat (the cabin, F1.1): the eyes over its eye
 *     point, a lean past the head box's edge fading the view, a recentre put back in
 *     the seat, and the game menu's Practice row moving them to the
 *     gunner's seat in the turret basket and back;
 *  1c. raises the eyes from the menu's eye height, and stops a head that
 *     stands up out of the seat under the roof;
 *  2. checks the 90 Hz request ran and the platform report (spike S8);
 *  2c. looks through the gunsight (spike S1, F1.9): it opens as the head
 *     leans in, renders a picture of the range, closes as it leans back;
 *  5b. opens Practice > Lever test (spike S3) and works a tiller with a
 *     controller: it follows the hand, stops at its limit with the hand
 *     kept on it, lets go when the hand is pulled off, springs back, and
 *     both tillers forwards drive the tank up the board's lane;
 *  5c. opens Practice > Mechanism kit (F1.3) and works its bench: a crank
 *     round a turn, the notched lever into a notch, the yoke in one hand,
 *     the twist grip and its trigger, the button and the switch;
 *  6. switches to tracked hands (spike S9) and grips with a pinch, then
 *     works a tiller with a pinch (6a);
 *  6c. rides the tank (spike S2) from the game menu's Practice section: the
 *     driver's seat holds the head in the hull while the ground moves round
 *     it, the vignette darkens with the motion and turns off from the menu,
 *     the gunner's seat turns with the turret, and Stop brings the cabin back;
 *  6d. drives the tank (F1.4): Practice → Drive the tank, both sticks drive
 *     it and the ground moves round the hull, one stick turns it, letting go
 *     stops it, the automatic box changes up, the Clutch's gears grind
 *     without the clutch and shift with it, the accelerator pulls away and
 *     the sticks brake (F1.16), the boulder stops it, and Back to start parks it;
 *  6e'. John's headset notes (31 October 2026): the starter pressed by a
 *     fingertip, the battery toggle flicked, the accelerator only from a hand
 *     on a tiller, the gear indicator, the hand throttle cruising and Stick
 *     shift refusing a change down at speed (driverFeedback).
 *  6e-clutch. On Clutch, 1st goes in at speed with the clutch held, and
 *     crunches out of gear as the clutch comes out (theClutchDownshift);
 *  6e. works the driver's station (F1.5): both tillers drive the tank and
 *     the gauges read it, letting go stops it, the gear lever by hand grinds
 *     without the clutch and then shifts, and the hand throttle raises the idle;
 *  6f. lays the gun (F1.8): Practice → Lay the gun, the power grip
 *     traverses the turret with the gunner turning with it, the crank turns
 *     it 2°, the elevation handwheel raises the gun and its trigger bar
 *     pulls, and Forward puts it back;
 *  6g. loads and fires (F1.10): Practice → Load and fire, the right
 *     controller loads a shell from the turret's rack (breech, ram, lever),
 *     the power grip's trigger fires it at the 100 m target, which it hits;
 *     the gun recoils and the casing lands in the bin; a dropped shell is a
 *     fumble;
 *  6h. looks over the test range (F1.7): the targets stand at 100, 250 and
 *     500 m with markers up the road, the fog is on and turns off from the
 *     menu, and Practice → Up the range parks the tank 200 m up the road
 *     facing the far target;
 *  6i. lays the gun with the gunsight (F1.9): from up the range, Practice →
 *     Gunsight → Go to it and Lay on 500 m turn the turret and gun so the
 *     far target sits on its 300 m mark, by the sums and as the sight camera
 *     is drawn; elevating the gun tilts the sight's view but leaves the
 *     eyepiece still; leaning in shows the target;
 *  6j. listens to the tank (F1.12): the earlier steps' shifts, loading and
 *     shot made their sounds, the engine note climbs with the revs and the
 *     tracks rumble as it drives, Practice → Tank sounds → Play each plays
 *     every short sound, and the Sound and view tab's volume sliders turn
 *     Master off and on and Engine down by itself;
 *  6k. runs the range (F1.11): Practice → Range run → Start parks the tank
 *     at the start with a countdown sign, the clocks in both seats run,
 *     Ready to fire on each target lays and loads the gun so the trigger
 *     hits it, a red flag goes up by each target hit, and the third hit
 *     stops the clock on the crew's time (marked assisted); Stop clears it;
 *  6l. turns both crew's periscopes (F1.6, F1.19): Sights → Periscopes →
 *     Driver's (then Gunner's) sits the player in that seat behind its
 *     window, above the eyes and facing down to them; sitting up and
 *     looking up into it renders the view (the gunner's
 *     with the gunsight under it shut); the crank on its right turns it,
 *     a quarter of the way round a turn, the view and the head on the roof
 *     with it while the window stays still; Ahead works from the menu
 *     (run in part 2);
 *  6m. comfort and stats (F1.14): the menu's Vignette row makes the
 *     vignette strong or turns it off, Bumps → Reduced makes the tank ride
 *     on reduced bumps, and during a range run a squeeze that misses the
 *     gear lever is a fumble against it, a grind is counted, I feel queasy
 *     marks the moment, and stopping the run writes its row to the stats
 *     CSV;
 *  7. checks the perf CSV has rows, then re-enters XR with the frame-rate
 *     API removed, as desktop Chrome and Edge over Link may have it, and
 *     checks the game measures the refresh rate instead; IWSDK's controller
 *     models never loaded and no console errors were logged.
 *
 * Add a numbered step for each feature you add (see the building skill in
 * .claude/skills/), with a screenshot where it helps a review.
 *
 * CI runs the steps in six parts at once, on six runners (partOne to
 * partSix below say which steps each holds). Each part ends with step 7
 * (its frame-rate checks only in part 1). Put a new feature's steps in
 * whichever part is shortest on CI. TEST_EXTRAS=1, as the nightly run sets,
 * adds the Phase 0 spike rigs' steps to part 1.
 *
 * Usage: npm run test:xr   (starts the dev runtime headless if needed)
 *        XR_PART=2 npm run test:xr   (only part 2, as one CI runner does)
 *        TEST_EXTRAS=1 npm run test:xr   (everything, as the nightly run does)
 * Exit code 0 = all checks passed. Screenshots go to artifacts/.
 */

import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Worker } from 'node:worker_threads';

const CLI = fileURLToPath(new URL('../node_modules/@iwsdk/cli/dist/cli.js', import.meta.url));
const ROOT = fileURLToPath(new URL('..', import.meta.url));

// CLI calls and page evaluations go through a worker thread that keeps the
// CLI loaded and one browser connection open (see scripts/iwsdk-worker.mjs);
// a fresh process per call cost about a second each. IWSDK_SPAWN=1 goes back
// to a process per call.
const shared = new SharedArrayBuffer(8 + 32 * 1024 * 1024);
const header = new Int32Array(shared, 0, 2);
const worker = process.env.IWSDK_SPAWN
  ? null
  : new Worker(new URL('./iwsdk-worker.mjs', import.meta.url), { workerData: { root: ROOT, shared } });
worker?.unref();

/**
 * An error from the emulated browser no longer answering (a command timing
 * out, an empty or garbled reply, the page gone), as opposed to a check
 * failing. If one stops the test before any check has failed, the script
 * exits with STALLED, and CI runs that part once more (.github/workflows/ci.yml).
 */
const STALLED = 75;
const BROWSER_GONE =
  /evaluation timed out|browser_command_timeout|browser_not_launched|browser_relaunched|outcome_unknown|automation is not available|managed application page|frame is unavailable|has been closed|Target closed/i;
function stalled(message) {
  return Object.assign(new Error(message), { stalled: true });
}

/** Sends a request to the worker and waits for its answer: { stdout } or { error }. */
function ask(request) {
  Atomics.store(header, 0, 0);
  worker.postMessage(request);
  if (Atomics.wait(header, 0, 0, 300000) === 'timed-out') throw stalled(`no answer to ${JSON.stringify(request)} in 300 s`);
  const text = new TextDecoder().decode(new Uint8Array(shared, 8, Atomics.load(header, 1)).slice());
  return JSON.parse(text);
}

const SQUEEZE = 1; // gamepad button index for proximity grab

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function iwsdk(args, input) {
  // A screenshot waits for the page to draw; on a runner at a frame or more
  // a second one through the gunsight has outlasted the browser's 27 s limit
  // and left the page stuck. On CI the frames hover around 600 ms, and three
  // runs in a row lost the browser to a screenshot let through at just under
  // that (31 October 2026). Screenshots are pictures, not checks: skip them
  // well before the page is that slow.
  if (args[1] === 'screenshot' && slowestFrameMs() > 400) {
    console.log(`      (no screenshot for ${args.at(-1)}: the page is drawing a frame every ${Math.round(slowestFrameMs())} ms)`);
    return null;
  }
  const argv = [CLI, ...args];
  if (input !== undefined) argv.push('--input-json', JSON.stringify(input));
  let stdout;
  let stderr = '';
  if (worker) {
    const reply = ask({ kind: 'cli', argv: argv.slice(1) });
    if (reply.error) {
      const message = `iwsdk ${args.join(' ')}: ${reply.error}`;
      throw BROWSER_GONE.test(reply.error) ? stalled(message) : new Error(message);
    }
    stdout = reply.stdout;
    stderr = reply.stderr ?? '';
  } else
    try {
      stdout = execFileSync(process.execPath, argv, {
        cwd: ROOT,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
        maxBuffer: 32 * 1024 * 1024,
      });
    } catch (error) {
      stdout = error.stdout ?? '';
      stderr = error.stderr ?? '';
    }
  let parsed;
  try {
    parsed = JSON.parse(stdout);
  } catch {
    // A screenshot is a picture for people to look at, not a check: on a slow
    // runner one has failed with the page still working, so say so and go on.
    if (args[1] === 'screenshot') {
      console.log(`      (no screenshot for ${args.at(-1)}: ${`${stdout}${stderr}`.replace(/\s+/g, ' ').slice(0, 600)})`);
      return null;
    }
    throw stalled(`iwsdk ${args.join(' ')}: unparseable output\n${stdout}${stderr ? `\nstderr: ${stderr.slice(0, 2000)}` : ''}`);
  }
  if (!parsed.ok) {
    if (args[1] === 'screenshot') {
      console.log(`      (no screenshot for ${args.at(-1)}: ${JSON.stringify(parsed.error).slice(0, 600)})`);
      return null;
    }
    const message = `iwsdk ${args.join(' ')} failed: ${JSON.stringify(parsed.error)}`;
    throw BROWSER_GONE.test(message) ? stalled(message) : new Error(message);
  }
  return parsed.data;
}

/** Evaluate an expression in the app frame (needs --allow-browser-automation). */
function evalInApp(expression) {
  if (worker) {
    let reply = ask({ kind: 'eval', expression });
    // Straight after a screenshot that timed out, the page can still be busy
    // and an evaluation through the CLI comes back empty: try again.
    for (let retry = 0; retry < 6 && !reply.error && !reply.stdout; retry++) {
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 5000);
      reply = ask({ kind: 'eval', expression });
    }
    if (reply.error) {
      const message = `evaluating ${expression.slice(0, 80)}: ${reply.error}`;
      throw BROWSER_GONE.test(reply.error) ? stalled(message) : new Error(message);
    }
    if (!reply.stdout) throw stalled(`evaluating ${expression.slice(0, 80)}: no answer`);
    const data = JSON.parse(reply.stdout);
    if (!data.ok) throw new Error(`iwsdk browser run failed: ${JSON.stringify(data.error)}`);
    return data.data.result?.value ?? data.data.result;
  }
  const file = 'artifacts/.eval.mjs';
  writeFileSync(
    `${ROOT}/${file}`,
    `export default async function run({ page, frame }) {\n` +
      `  const target = frame ?? page;\n` +
      `  return await target.evaluate(() => (${expression}));\n}\n`,
  );
  try {
    const data = iwsdk(['browser', 'run', file, '--timeout', '20000']);
    return data.result?.value ?? data.result;
  } finally {
    rmSync(`${ROOT}/${file}`, { force: true });
  }
}

const results = [];
function check(name, pass, detail) {
  results.push({ name, pass });
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
  if (!pass && process.env.GITHUB_ACTIONS) {
    // An annotation shows on the run summary without needing the full log.
    console.log(`::error title=XR check failed::${name}${detail ? ` (${detail})` : ''}`.replace(/\r?\n/g, ' '));
  }
}

async function waitFor(label, fn, timeoutMs = 60000, intervalMs = 500) {
  // Timeouts are set for a page drawing a few frames a second; on a runner
  // drawing slower than that (software rendering, up to a second a frame),
  // allow proportionally longer.
  const deadline = Date.now() + timeoutMs * Math.min(4, Math.max(1, slowestFrameMs() / 300));
  let lastError;
  while (Date.now() < deadline) {
    try {
      const value = await fn();
      if (value) return value;
    } catch (error) {
      lastError = error;
    }
    await sleep(intervalMs);
  }
  const message = `Timed out waiting for ${label}${lastError ? `: ${lastError.message}` : ''}`;
  throw lastError?.stalled ? stalled(message) : new Error(message);
}

/**
 * Controller and headset poses are in the XR origin's space; the seat
 * system (or a spike's seat) moves and turns the origin to put the player in
 * their seat, so convert world (hull space) targets into it.
 */
function toOrigin(p) {
  const o = evalInApp(
    `(() => { const rig = window.__debug.world.player; rig.updateMatrixWorld(); return rig.worldToLocal(rig.position.clone().set(${p[0]}, ${p[1]}, ${p[2]})).toArray(); })()`,
  );
  return { x: o[0], y: o[1], z: o[2] };
}

const fmt = (p) => p.map((v) => v.toFixed(3)).join(', ');
async function ensureRuntime() {
  console.log('Starting (or attaching to) the headless dev runtime...');
  iwsdk(['dev', 'up', '--headless', '--allow-browser-automation', '--timeout', '120000']);
  await waitFor('managed browser', () => iwsdk(['dev', 'status']).state?.browserCommandReady === true, 180000, 2000);
  try {
    evalInApp('1');
  } catch (error) {
    if (!String(error.message).includes('automation')) throw error;
    console.log('Restarting the runtime with browser automation enabled...');
    iwsdk(['dev', 'down']);
    iwsdk(['dev', 'up', '--headless', '--allow-browser-automation', '--timeout', '120000']);
    await waitFor('managed browser', () => iwsdk(['dev', 'status']).state?.browserCommandReady === true, 180000, 2000);
  }
}

/** World position of element `id` on scene panel `panel`. */
function elementPosition(panel, id) {
  return evalInApp(
    `(() => { const w = window.__debug.world; const p = w.getSceneObject('${panel}').getElementById('${id}').getWorldPosition(w.player.head.position.clone()); return [p.x, p.y, p.z]; })()`,
  );
}

/** Set once XR has started, so the app's frame times can be read. */
let appRunning = false;
/** When the test started, for the console and frame-rate logs since then. */
let startedAt = Date.now();

/**
 * The test comes in six parts of about the same length, which CI runs on
 * six runners at once (XR_PART=1 to 6); with no XR_PART all six run one
 * after another. Parts 2 to 6 start the game with Free drive on HQ (playSolo) and
 * every part ends with lastChecks. A new feature's steps go in the part
 * that is shortest on CI.
 */
const PARTS = 6;
const XR_PART = Number(process.env.XR_PART ?? 0);
if (!Number.isInteger(XR_PART) || XR_PART < 0 || XR_PART > PARTS) throw new Error(`XR_PART is 1 to ${PARTS}, not ${process.env.XR_PART}`);
const inPart = (n) => XR_PART === 0 || XR_PART === n;
/**
 * TEST_EXTRAS=1 (the nightly run) adds the checks that cost a pull request
 * more than they tell it: the Phase 0 spike rigs (the lever test, the
 * mechanism kit's bench, riding the tank, the gunsight spike's measuring
 * tools), each of whose controls is tested on the real tank too.
 */
const EXTRAS = Boolean(process.env.TEST_EXTRAS);

/** The slowest frame a ray click has had to wait for so far, to log when it grows. */
let slowestClickFrameMs = 400;

/** Point the right controller's ray at `target` from a little in front of the head, and pull the trigger. */
async function rayClick(target, yaw = 0) {
  // Below, right of and in front of the target, for a panel turned `yaw` (radians, about +Y) from facing +Z.
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  const from = [target[0] + 0.2 * c + 0.55 * s, target[1] - 0.45, target[2] - 0.2 * s + 0.55 * c];
  iwsdk(['xr', 'set-transform'], { device: 'controller-right', position: toOrigin(from) });
  const o = toOrigin(target);
  iwsdk(['xr', 'look-at'], { device: 'controller-right', target: o });
  // Clicks closer together than the slow CLI calls used to space them (a
  // couple of seconds) were sometimes lost on CI runners, so aim, wait,
  // click and wait about as long as before. Software rendering can drop to a
  // frame or two a second with the menu open, and a press shorter than a
  // frame is never seen, so the trigger is held for two and a half of the
  // slowest recent frames (at least half a second; a frame can run longer
  // than the last second's slowest), the waits stretched to match. The
  // panels count a press however long it is held (src/sim/button-press.ts),
  // so the pointer library's 0.8 s click window doesn't drop these.
  const frameMs = slowestFrameMs();
  const holdMs = Math.min(4000, Math.max(500, 2.5 * frameMs));
  const settleMs = Math.max(1000, 3 * frameMs);
  if (frameMs > slowestClickFrameMs + 100) {
    slowestClickFrameMs = frameMs;
    console.log(`      (ray clicks: frames up to ${Math.round(frameMs)} ms, so the trigger is held ${Math.round(holdMs)} ms)`);
  }
  await sleep(settleMs);
  iwsdk(['xr', 'select'], { device: 'controller-right', duration: emulatorSeconds(holdMs, frameMs) });
  await sleep(holdMs + settleMs);
}

/** The id of the panel element the right controller's ray is on (its innermost element with an id), or null. */
function rayOn() {
  return evalInApp(`(() => { const i = window.__debug.world.input.xr.multiPointers.right.ray.pointer.getIntersection();
    if (!i || i.object.isVoidObject) return null;
    for (let o = i.object; o; o = o.parent) { const id = o.properties?.peek?.().id; if (id) return id; }
    return null; })()`);
}

/** The point `right` m along scene panel `panel`'s own right from world point `p` (to its left for a negative distance). */
function panelPoint(panel, p, right) {
  const yaw = panelYaw(panel);
  return [p[0] + right * Math.cos(yaw), p[1], p[2] - right * Math.sin(yaw)];
}

/**
 * Press the right trigger with its ray on `from`, turn the controller until
 * the ray is on `to`, and let go there, as a hand tipping on the squeeze
 * does. Returns the elements the ray pressed and let go on.
 */
async function raySlide(from, to, yaw = 0) {
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  const at = [from[0] + 0.2 * c + 0.55 * s, from[1] - 0.45, from[2] - 0.2 * s + 0.55 * c];
  iwsdk(['xr', 'set-transform'], { device: 'controller-right', position: toOrigin(at) });
  iwsdk(['xr', 'look-at'], { device: 'controller-right', target: toOrigin(from) });
  const frameMs = slowestFrameMs();
  const holdMs = Math.min(4000, Math.max(500, 2.5 * frameMs));
  const settleMs = Math.max(1000, 3 * frameMs);
  await sleep(settleMs);
  const pressedOn = rayOn();
  iwsdk(['xr', 'set-select-value'], { device: 'controller-right', value: 1 });
  await sleep(holdMs);
  iwsdk(['xr', 'look-at'], { device: 'controller-right', target: toOrigin(to) });
  await sleep(settleMs);
  const letGoOn = rayOn();
  iwsdk(['xr', 'set-select-value'], { device: 'controller-right', value: 0 });
  await sleep(holdMs + settleMs);
  return { from: pressedOn, to: letGoOn };
}

/**
 * The emulator's own clock moves on by a frame's time, but by no more than
 * 100 ms a frame (IWER as bundled by @iwsdk/vite-plugin-dev 1.2.0). A hold
 * of `wallMs` on a page drawing a frame every `frameMs` is then this many of
 * the emulator's seconds: at 600 ms a frame a 1.5 s hold is 250 ms of its time.
 * Asked for 1.5 s instead, it held for 15 frames, 9 s, past the 5 s click
 * window the test then gave the ray, and every ray click was lost (the
 * panels have counted a press however long it is held since 2026-12-15).
 */
function emulatorSeconds(wallMs, frameMs) {
  const EMULATOR_FRAME_CAP_MS = 100;
  return (wallMs * Math.min(1, EMULATOR_FRAME_CAP_MS / Math.max(frameMs, 1))) / 1000;
}

/** The slowest frame the page drew in its last full second, in ms (0 if not known yet). */
function slowestFrameMs() {
  // Not before the app is up: an evaluation during a reload can wait 20 s.
  if (!appRunning) return 0;
  try {
    const ms = Number(evalInApp('window.__perf?.recorder.latest.frameMax ?? 0'));
    // A frame over 2 s is a stall (a reload, a screenshot), not the pace to click at.
    return Number.isFinite(ms) ? Math.min(ms, 2000) : 0;
  } catch {
    return 0;
  }
}

/** The game menu's tab each of its elements is on: the page (page-<tab> in public/ui/menu.uikitml) it sits in. */
const MENU_TAB_OF = (() => {
  const source = readFileSync(new URL('../public/ui/menu.uikitml', import.meta.url), 'utf8');
  const pages = source.slice(0, source.indexOf('class="footer"'));
  const tabOf = new Map();
  let tab = null;
  for (const [, id] of pages.matchAll(/id="([a-z0-9-]+)"/g)) {
    if (id.startsWith('page-')) {
      tab = id.slice('page-'.length);
    } else if (tab !== null) {
      tabOf.set(id, tab);
    }
  }
  return tabOf;
})();

/**
 * Ray-click element `id` on the open game menu, showing its tab first if
 * another is showing (step 0 presses the tabs themselves with the ray).
 */
/**
 * Do what a Practice shortcut cut from the menu on 2026-12-01 did
 * (`window.__practice`, docs/menu-pointer.md): its handler runs as the
 * button's did, closing the menu, then the page is given a moment.
 */
async function practice(name) {
  evalInApp(`(window.__practice.${name}(), true)`);
  await sleep(Math.max(600, 2 * slowestFrameMs()));
}

async function menuClick(id) {
  const tab = MENU_TAB_OF.get(id);
  if (tab !== undefined && evalInApp('window.__gameMenu.tab') !== tab) {
    evalInApp(`window.__gameMenu.showTab('${tab}')`);
    // The page lays out on the next frames, which can be slow with the menu open
    // (a slow runner draws a frame every 600 ms or more).
    await sleep(Math.max(600, 3 * slowestFrameMs()));
  }
  await rayClick(elementPosition('menu-panel', id), panelYaw('menu-panel'));
}

/** Which way scene panel `panel` faces, radians about +Y from +Z: the menu opens wherever the player looks (a gunner turned with the turret). */
function panelYaw(panel) {
  return evalInApp(
    `(() => { const w = window.__debug.world; const o = w.getSceneObject('${panel}'); o.updateWorldMatrix(true, false); ` +
      `const e = o.matrixWorld.elements; return Math.atan2(e[8], e[10]); })()`,
  );
}

/** Ray-touch the menu's element `id` (a volume slider's track) `fraction` of the way from its left end to its right. */
async function menuTouch(id, fraction) {
  const tab = MENU_TAB_OF.get(id);
  if (tab !== undefined && evalInApp('window.__gameMenu.tab') !== tab) {
    evalInApp(`window.__gameMenu.showTab('${tab}')`);
    await sleep(600);
  }
  const at = evalInApp(
    `(() => { const w = window.__debug.world; const el = w.getSceneObject('menu-panel').getElementById('${id}'); ` +
      `const p = el.localToWorld(w.player.head.position.clone().set(${fraction} - 0.5, 0, 0)); return [p.x, p.y, p.z]; })()`,
  );
  await rayClick(at);
}

/**
 * 0. HQ, the start screen, stands in front of the player as VR starts, and a
 *    controller ray opens Missions, comes back, and mounts up for Free drive
 *    (the solo game), after which nothing is left in
 *    front of them. Y on the left controller opens the game menu in front
 *    of them, the ray turns the perf HUD off and on again, picks seated
 *    play, steps the height and picks a coat, and another press closes it.
 */
async function startScreenAndMenu() {
  const start = await waitFor(
    'the start screen in front of the player',
    () => {
      const s = evalInApp(
        '({ page: window.__startScreen.page, visible: window.__startScreen.visible, at: window.__startScreen.position() })',
      );
      return s.visible && s.at[2] < -0.5 ? s : null;
    },
    10000,
  ).catch(() =>
    evalInApp('({ page: window.__startScreen.page, visible: window.__startScreen.visible, at: window.__startScreen.position() })'),
  );
  // HQ is picked standing outside the tank, off its front corner, on the ground (docs/game-menu.md "HQ outside the tank").
  const outsideNow = () => evalInApp('({ outside: window.__seats.outside, head: window.__seats.head(), mine: window.__seats.mine })');
  const outside = await waitFor(
    'the player outside the tank at HQ',
    () => {
      const o = outsideNow();
      return o.outside.shown && Math.hypot(o.head[0], o.head[2]) > 6 ? o : null;
    },
    10000,
  ).catch(() => outsideNow());
  iwsdk(['browser', 'screenshot', '--output-file', 'artifacts/xr-start-screen.png'], {});
  check(
    'At HQ the player stands outside the tank, off its front corner, with standing eyes over the ground',
    outside.outside.shown &&
      Math.hypot(outside.head[0], outside.head[2]) > 6 &&
      outside.head[2] < -4 &&
      outside.head[1] - outside.outside.floor > 1.4 &&
      outside.head[1] - outside.outside.floor < 1.9,
    `head ${fmt(outside.head)}, ground ${outside.outside.floor.toFixed(2)}`,
  );
  // Seat choice (F1.2): Gunner, then back to Driver.
  const seatPick = () =>
    evalInApp(
      '({ mine: window.__seats.mine, saved: localStorage.getItem("track-barrel.settings") ?? "", driverLit: window.__startScreen.selected("start-seat-driver"), gunnerLit: window.__startScreen.selected("start-seat-gunner") })',
    );
  await rayClick(elementPosition('start-panel', 'start-seat-gunner'), panelYaw('start-panel'));
  const gunnerPick = seatPick();
  await rayClick(elementPosition('start-panel', 'start-seat-driver'), panelYaw('start-panel'));
  const driverPick = seatPick();
  check(
    'The start screen picks the seat, lights it and keeps it for next time',
    gunnerPick.mine === 'gunner' &&
      gunnerPick.gunnerLit &&
      !gunnerPick.driverLit &&
      gunnerPick.saved.includes('seat=gunner') &&
      driverPick.mine === 'driver' &&
      driverPick.driverLit &&
      !driverPick.saved.includes('seat='),
    `${JSON.stringify(gunnerPick)} then ${JSON.stringify(driverPick)}`,
  );
  // A press that slides off a button's word onto the card behind it still counts; one that slides onto another button doesn't
  // (docs/game-menu.md "Pressing a button"; John 2026-12-15: the crewmate button sometimes needed two trigger pulls).
  const crewPage = () => evalInApp('window.__startScreen.page');
  const word = elementPosition('start-panel', 'hq-crew-who');
  const offCard = await raySlide(word, panelPoint('start-panel', word, -0.2), panelYaw('start-panel'));
  const offPage = crewPage();
  const onCard = await raySlide(word, panelPoint('start-panel', word, 0.085), panelYaw('start-panel'));
  const onPage = crewPage();
  check(
    'A trigger press that slides off a word onto its own card counts; one that slides onto another button is cancelled',
    offCard.from === 'hq-crew-who' &&
      offCard.to === 'start-seat-gunner-who' &&
      offPage === 'home' &&
      evalInApp('window.__seats.mine') === 'driver' &&
      onCard.from === 'hq-crew-who' &&
      onCard.to === 'hq-crew' &&
      onPage === 'crew',
    `slid ${offCard.from} -> ${offCard.to}: ${offPage}; ${onCard.from} -> ${onCard.to}: ${onPage}`,
  );
  await rayClick(elementPosition('start-panel', 'hq-back'), panelYaw('start-panel'));
  // HQ (docs/game-menu.md): Missions opens its list, Back comes home, Free drive opens its briefing and MOUNT UP starts it.
  const hqState = () =>
    evalInApp(
      '({ page: window.__startScreen.page, game: window.__startScreen.game, first: window.__startScreen.text("hq-item-0-title"), title: window.__startScreen.text("hq-title"), mapLit: window.__startScreen.selected("hq-row-0-0") })',
    );
  await rayClick(elementPosition('start-panel', 'hq-missions'), panelYaw('start-panel'));
  const list = hqState();
  await rayClick(elementPosition('start-panel', 'hq-back'), panelYaw('start-panel'));
  const home = hqState();
  await rayClick(elementPosition('start-panel', 'hq-free'), panelYaw('start-panel'));
  const brief = hqState();
  check(
    "HQ opens a list of missions, goes back, and opens Free drive's briefing on the map the tank is on",
    list.page === 'list' &&
      list.first === 'Capture the flag' &&
      home.page === 'home' &&
      brief.page === 'brief' &&
      brief.game === 'free' &&
      brief.mapLit,
    `${JSON.stringify(list)} then ${JSON.stringify(home)} then ${JSON.stringify(brief)}`,
  );
  iwsdk(['browser', 'screenshot', '--output-file', 'artifacts/xr-hq-briefing.png'], {});
  await rayClick(elementPosition('start-panel', 'hq-go'), panelYaw('start-panel'));
  const after = evalInApp('({ page: window.__startScreen.page, mode: window.__startScreen.mode, visible: window.__startScreen.visible })');
  check(
    'HQ stands in front of the player in VR, and a ray click on MOUNT UP starts free drive',
    start.page === 'home' && start.visible && after.page === null && after.mode === 'solo' && !after.visible,
    `shown ${start.page} at ${fmt(start.at)}, then ${after.page ?? 'closed'} (${after.mode})`,
  );
  const inSeat = await waitFor(
    'the player back in the seat after MOUNT UP',
    () => {
      const o = evalInApp(
        '({ outside: window.__seats.outside, head: window.__seats.head(), eye: window.__seats.eye(window.__seats.mine), fade: window.__seats.fade })',
      );
      return !o.outside.shown && o.fade === 0 && Math.hypot(o.head[0] - o.eye[0], o.head[2] - o.eye[2]) < 0.1 ? o : null;
    },
    10000,
  ).catch(() =>
    evalInApp(
      '({ outside: window.__seats.outside, head: window.__seats.head(), eye: window.__seats.eye(window.__seats.mine), fade: window.__seats.fade })',
    ),
  );
  check(
    'MOUNT UP fades the view and puts the player in their seat',
    !inSeat.outside.shown && inSeat.fade === 0 && Math.hypot(inSeat.head[0] - inSeat.eye[0], inSeat.head[2] - inSeat.eye[2]) < 0.1,
    `head ${fmt(inSeat.head)}, seat's eye ${fmt(inSeat.eye)}, fade ${inSeat.fade}`,
  );
  await parkOnLeaving();

  const menuButton = async () => {
    iwsdk(['xr', 'set-gamepad-state'], { device: 'controller-left', buttons: [{ index: 4, value: 1 }] });
    await sleep(300);
    iwsdk(['xr', 'set-gamepad-state'], { device: 'controller-left', buttons: [{ index: 4, value: 0 }] });
    await sleep(300);
  };
  await menuButton();
  const opened = evalInApp(
    '({ open: window.__gameMenu.open, at: window.__gameMenu.position(), exit: window.__gameMenu.shown("menu-exit") })',
  );
  iwsdk(['browser', 'screenshot', '--output-file', 'artifacts/xr-game-menu.png'], {});
  // The menu opens on its You tab; the ray presses Sound and view, then You again.
  const tabNow = () =>
    evalInApp(
      '({ tab: window.__gameMenu.tab, lit: window.__gameMenu.selected("tab-" + window.__gameMenu.tab), you: window.__gameMenu.shown("page-you"), view: window.__gameMenu.shown("page-view") })',
    );
  const firstTab = tabNow();
  await rayClick(elementPosition('menu-panel', 'tab-view'));
  const viewTab = tabNow();
  iwsdk(['browser', 'screenshot', '--output-file', 'artifacts/xr-game-menu-view.png'], {});
  const hud = () => evalInApp('({ on: window.__settings.hud, offLit: window.__gameMenu.selected("row-hud-1") })');
  await menuClick('row-hud-1');
  const off = hud();
  await menuClick('row-hud-0');
  const on = hud();
  await rayClick(elementPosition('menu-panel', 'tab-you'));
  const youTab = tabNow();
  const seatedNow = () => evalInApp('window.__body.state.choice.seated');
  const seatedFirst = seatedNow();
  await menuClick('row-seated-0');
  const standing = !seatedNow();
  await menuClick('row-seated-1');
  const seated = seatedNow();
  const raiseNow = () => evalInApp('({ raise: window.__body.state.choice.raise, shown: window.__gameMenu.text("height-value") })');
  await menuClick('height-up');
  const up1 = raiseNow();
  await menuClick('height-up');
  const up2 = raiseNow();
  await menuClick('height-own');
  const own = raiseNow();
  const swatches = () =>
    evalInApp(
      `(() => { const a = window.__debug.world.getSceneObject('menu-panel'); const out = []; for (let i = 0; i < 8; i++) { const e = a.getElementById('coat-' + i); const size = e.size.peek(); out.push({ ring: String(e.properties.peek().borderColor) !== 'rgba(0, 0, 0, 0)', round: Math.abs(size[0] - size[1]) < 0.5 }); } return out; })()`,
    );
  await menuClick('coat-2');
  await menuClick('coat-5');
  const coats = swatches();
  const ringed = coats.map((c, i) => (c.ring ? i : -1)).filter((i) => i >= 0);
  await theMenuPointer();
  await menuButton();
  const closed = evalInApp('window.__gameMenu.open');
  check(
    'The coat swatches are round, and only the colour picked last has a ring',
    coats.every((c) => c.round) && ringed.length === 1 && ringed[0] === 5,
    `ringed ${ringed.join(', ') || 'none'}, ${coats.filter((c) => !c.round).length} not round`,
  );
  check(
    'The game menu opens on its You tab, and the ray picks the Sound and view tab and back, one page showing at a time',
    firstTab.tab === 'you' &&
      firstTab.lit &&
      firstTab.you &&
      !firstTab.view &&
      viewTab.tab === 'view' &&
      viewTab.lit &&
      viewTab.view &&
      !viewTab.you &&
      youTab.tab === 'you' &&
      youTab.you &&
      !youTab.view,
    `${JSON.stringify(firstTab)}, then ${JSON.stringify(viewTab)}, then ${JSON.stringify(youTab)}`,
  );
  check(
    'Y opens the game menu in front of the player, its ray turns the perf HUD off and on, and it closes again',
    opened.open && opened.at[2] < -0.5 && opened.exit && !off.on && off.offLit && on.on && !on.offLit && !closed,
    `opened ${opened.open} at ${fmt(opened.at)}, HUD ${off.on ? 'on' : 'off'} then ${on.on ? 'on' : 'off'}, closed ${!closed}`,
  );
  check(
    "The game menu picks standing or seated play (seated by default), and steps the eye height 5 cm at a time, up to +5 cm under a Sherman's roof",
    seatedFirst &&
      standing &&
      seated &&
      up1.raise === 0.05 &&
      up1.shown === '+5 cm' &&
      up2.raise === 0.05 &&
      own.raise === 0 &&
      own.shown === '0 cm',
    `seated first ${seatedFirst}, standing ${standing}, seated ${seated}, eyes ${up1.shown} then ${up2.shown}, then ${own.shown}`,
  );

  // B on the right controller closes the menu too.
  const bButton = async () => {
    iwsdk(['xr', 'set-gamepad-state'], { device: 'controller-right', buttons: [{ index: 4, value: 1 }] });
    await sleep(300);
    iwsdk(['xr', 'set-gamepad-state'], { device: 'controller-right', buttons: [{ index: 4, value: 0 }] });
    await sleep(300);
  };
  await menuButton();
  const reopened = evalInApp('({ open: window.__gameMenu.open, swap: window.__gameMenu.shown("menu-swap") })');
  await bButton();
  const backedOut = evalInApp('window.__gameMenu.open');
  check(
    'B closes the game menu',
    reopened.open && reopened.swap && !backedOut,
    `reopened ${JSON.stringify(reopened)}, open after B ${backedOut}`,
  );
  iwsdk(['xr', 'set-device-state'], {});
}

/**
 * 0a. Leaving a game for HQ parks the tank (docs/tank-park.md): played a
 *     little (the engine running, the tank moved and hot, a shell in the
 *     breech, the turret turned, the brake the other way), the field menu's
 *     Leave to HQ puts it back at the map's start with the engine off and
 *     cold, in neutral, the brake as the game starts, the turret forward and
 *     the breech empty; Free drive → MOUNT UP takes the player back in.
 */
async function parkOnLeaving() {
  const start = evalInApp(
    '(() => { const s = window.__drive.state(); return { x: s.x, z: s.z, brake: window.__drive.controls().parkingBrake, parks: window.__startScreen.parks }; })()',
  );
  evalInApp(
    `(window.__drive.engine('start'), window.__drive.coolant(100), window.__drive.place(${start.x + 30}, ${start.z + 20}, 1.2), window.__drive.parkingBrake(${!start.brake}), window.__turret.aim(60, 6), window.__loading.loadNow(), true)`,
  );
  const played = await waitFor(
    'the tank played with',
    () => {
      const p = evalInApp(
        '({ running: window.__drive.state().running, yaw: window.__turret.state().yawDeg, breech: window.__loading.state().breechShell })',
      );
      return p.running && Math.abs(p.yaw - 60) < 1 && p.breech >= 0 ? p : null;
    },
    8000,
  ).catch(() => null);
  // The fight's news stops at HQ (John, 23 December 2026): a hit called and a fire order waiting or under way as the
  // crew leaves, and the park's repair after it, are not heard there.
  evalInApp(
    '(window.__commander.reset(), window.__damage.test("engine"), window.__commander.say(["traverse-left", "anti-tank-gun", "clock-10", "range-300"]), true)',
  );
  await waitFor('the hit asked to be called', () => evalInApp('window.__commander.askedKeys()').includes('hit-engine'), 5000).catch(
    () => null,
  );
  const askedAtLeave = evalInApp('window.__commander.asked()');
  evalInApp("(window.__startScreen.click('field-hq'), true)");
  const parkedNow = () =>
    evalInApp(
      '(() => { const s = window.__drive.state(); const c = window.__drive.controls(); return { page: window.__startScreen.page, parks: window.__startScreen.parks, x: s.x, z: s.z, running: s.running, gear: s.gear, coolant: Math.round(s.coolant), brake: c.parkingBrake, yaw: Math.round(window.__turret.state().yawDeg * 10) / 10, breech: window.__loading.state().breechShell }; })()',
    );
  const parked = await waitFor(
    'the tank parked at HQ',
    () => {
      const p = parkedNow();
      return p.page === 'home' &&
        p.parks > start.parks &&
        !p.running &&
        p.gear === 0 &&
        p.coolant < 40 &&
        p.brake === start.brake &&
        Math.hypot(p.x - start.x, p.z - start.z) < 0.5 &&
        Math.abs(p.yaw) < 0.5 &&
        p.breech < 0
        ? p
        : null;
    },
    8000,
  ).catch(() => null);
  check(
    'Leave to HQ parks the tank: at the start, engine off and cold, neutral, brake as at the start, turret forward, breech empty',
    played !== null && parked !== null,
    JSON.stringify({ played, parked: parked ?? parkedNow(), start }),
  );
  const quietNow = () =>
    evalInApp(
      '({ speaking: window.__commander.speaking(), waiting: window.__commander.waiting(), said: window.__commander.said().length, lastSaid: (window.__commander.said().at(-1) ?? []).join(" "), sign: window.__damage.sign, asked: window.__commander.asked(), keys: window.__commander.askedKeys() })',
    );
  // A frame or two at HQ for the commander's system to hear of it.
  await sleep(Math.max(300, 2 * slowestFrameMs()));
  const hushed = quietNow();
  await sleep(Math.max(1500, 3 * slowestFrameMs()));
  const later = quietNow();
  const askedAtHq = later.keys.slice(later.keys.length - Math.min(later.keys.length, Math.max(0, later.asked - askedAtLeave)));
  check(
    'At HQ the commander is quiet: the call under way cut, none waiting, no "Repairs done" from the park on the board, sign or intercom',
    !hushed.speaking &&
      !later.speaking &&
      later.waiting === 0 &&
      later.lastSaid === hushed.lastSaid &&
      later.said === hushed.said &&
      later.sign === '' &&
      !askedAtHq.includes('repaired'),
    JSON.stringify({ hushed: { ...hushed, keys: undefined }, later: { ...later, keys: undefined }, askedAtHq }),
  );
  // Back in, as the steps after expect.
  await rayClick(elementPosition('start-panel', 'hq-free'), panelYaw('start-panel'));
  await waitFor("Free drive's briefing", () => evalInApp('window.__startScreen.page') === 'brief', 5000).catch(() => null);
  await rayClick(elementPosition('start-panel', 'hq-go'), panelYaw('start-panel'));
  await waitFor(
    'the player back in the seat',
    () =>
      evalInApp('window.__startScreen.page') === null &&
      !evalInApp('window.__seats.outside.shown') &&
      evalInApp('window.__seats.fade') === 0,
    10000,
  ).catch(() => null);
}

/** The pages' fixed height in public/ui/menu.uikitml (`.pages` min-height): no page may be taller, or the panel grows and moves its buttons. */
const PAGES_HEIGHT = (() => {
  const source = readFileSync(new URL('../public/ui/menu.uikitml', import.meta.url), 'utf8');
  return Number(/\.pages \{[^}]*min-height: (\d+)px/.exec(source)?.[1] ?? NaN);
})();

/**
 * 0b. The controller pointer on the game menu (docs/menu-pointer.md): the
 *     Practice page is no taller than the pages' fixed height; a ray aimed at
 *     its Range run → Start button draws a beam all the way to it and a
 *     reticle on it, both drawn over the panel (IWSDK's own short ray and
 *     dot hidden), the button named as hovered; aimed off the panel, the beam
 *     is a short one and the reticle goes.
 */
async function theMenuPointer() {
  evalInApp("window.__gameMenu.showTab('practice')");
  await sleep(Math.max(600, 3 * slowestFrameMs()));
  const page = evalInApp("window.__debug.world.getSceneObject('menu-panel').getElementById('page-practice').size.value[1]");
  check(`The Practice page fits the menu's ${PAGES_HEIGHT} px page height`, page <= PAGES_HEIGHT + 0.5, `${Math.round(page)} px`);

  const target = elementPosition('menu-panel', 'menu-run-start');
  const yaw = panelYaw('menu-panel');
  const from = [
    target[0] + 0.2 * Math.cos(yaw) + 0.55 * Math.sin(yaw),
    target[1] - 0.45,
    target[2] - 0.2 * Math.sin(yaw) + 0.55 * Math.cos(yaw),
  ];
  iwsdk(['xr', 'set-transform'], { device: 'controller-right', position: toOrigin(from) });
  iwsdk(['xr', 'look-at'], { device: 'controller-right', target: toOrigin(target) });
  const want = Math.hypot(target[0] - from[0], target[1] - from[1], target[2] - from[2]);
  const pointer = () => evalInApp('window.__menuPointer.state("right")');
  const on = await waitFor(
    'the pointer on Range run → Start',
    () => {
      const p = pointer();
      return p.hover === 'menu-run-start' && p.reticleShown && p;
    },
    8000,
  ).catch(pointer);
  const off = Math.hypot(on.reticleAt[0] - target[0], on.reticleAt[1] - target[1], on.reticleAt[2] - target[2]);
  check(
    'Aimed at a menu button, the beam reaches it and the reticle sits on it, drawn over the panel, the button hovered',
    on.look === 'hit' &&
      on.beamShown &&
      Math.abs(on.length - want) < 0.03 &&
      on.reticleShown &&
      off < 0.03 &&
      on.hover === 'menu-run-start' &&
      on.drawnOver &&
      on.iwsdkHidden,
    `${on.look}, beam ${on.length.toFixed(3)} m of ${want.toFixed(3)}, reticle ${(off * 100).toFixed(1)} cm off, radius ${(on.radius * 1000).toFixed(1)} mm, hover ${on.hover}, over ${on.drawnOver}, IWSDK's hidden ${on.iwsdkHidden}`,
  );

  // Aimed up past the panel's top: a short beam to find it with, no reticle.
  iwsdk(['xr', 'look-at'], { device: 'controller-right', target: toOrigin([target[0], target[1] + 3, target[2]]) });
  const miss = await waitFor(
    'the pointer off the panel',
    () => {
      const p = pointer();
      return p.look === 'search' && p;
    },
    8000,
  ).catch(pointer);
  check(
    'Aimed off the open menu, the pointer draws a short beam and no reticle',
    miss.look === 'search' && miss.beamShown && !miss.reticleShown && miss.hover === null && miss.length < 1,
    `${miss.look}, beam ${miss.length.toFixed(2)} m, reticle ${miss.reticleShown}, hover ${miss.hover}`,
  );
}

const toRig = toOrigin;

/** Calibration's state, and where the head is in hull space. */
const calState = () =>
  evalInApp(
    '({ step: window.__calibration.step, eye: window.__calibration.eye, sign: window.__calibration.sign, calibrated: window.__body.state.calibratedEye, head: window.__seats.head(), seatEye: window.__seats.eye(window.__seats.mine), status: window.__gameMenu.text("menu-calib-status") })',
  );

/**
 * 0b. Calibration (F1.2): once the start screen and the menu are out of the
 *     way a sign asks the player to sit back and look ahead. Held still at a
 *     chair's height, the head's height is taken, the eyes land on the
 *     driver's eye point, and the sign says so and goes (the reach step was
 *     dropped on 5 December 2026). Standing, calibrating again puts the eyes
 *     on the same point.
 */
async function calibrationStep() {
  iwsdk(['xr', 'set-device-state'], {});
  iwsdk(['xr', 'set-transform'], { device: 'headset', position: { x: 0, y: 1.2, z: 0 } });
  evalInApp('(window.__seats.reseat(), window.__calibration.start(), true)');
  const asking = await waitFor(
    'the eyes taken',
    () => {
      const c = calState();
      return c.step === 'done' && Math.abs(c.head[1] - c.seatEye[1]) < 0.005 ? c : null;
    },
    8000,
  ).catch(() => calState());
  check(
    "Calibration: a seated head held still is taken as the eye height, the eyes land on the seat's eye point and the sign says so",
    asking.step === 'done' &&
      Math.abs(asking.eye - 1.2) < 0.005 &&
      Math.abs(asking.calibrated - 1.2) < 0.005 &&
      Math.abs(asking.head[1] - asking.seatEye[1]) < 0.005 &&
      asking.sign.startsWith('Calibrated'),
    `step ${asking.step}, eyes taken ${asking.eye?.toFixed?.(3)} m, head at ${fmt(asking.head)} for ${fmt(asking.seatEye)}, sign "${asking.sign}"`,
  );
  iwsdk(['browser', 'screenshot', '--output-file', 'artifacts/xr-calibration.png'], {});
  const gone = await waitFor(
    'the calibration sign to go',
    () => {
      const c = calState();
      return c.step === 'off' && c.sign === '' ? c : null;
    },
    6000,
  ).catch(() => calState());
  check(
    'Calibration: no reach step; the sign goes by itself and the menu gives the eye height',
    gone.step === 'off' && gone.sign === '' && gone.status === `Calibrated: eyes ${asking.eye.toFixed(2)} m above your floor.`,
    `then ${gone.step}, sign "${gone.sign}", menu says "${gone.status}"`,
  );

  // Standing mode: calibrated standing, the eyes land on the same point.
  iwsdk(['xr', 'set-transform'], { device: 'headset', position: { x: 0, y: 1.68, z: 0 } });
  evalInApp('(window.__body.choose({ raise: 0, seated: false }), true)');
  const standing = await waitFor(
    'the standing eyes taken',
    () => {
      const c = calState();
      return c.step === 'done' && Math.abs(c.eye - 1.68) < 0.005 && Math.abs(c.head[1] - c.seatEye[1]) < 0.005 ? c : null;
    },
    8000,
  ).catch(() => calState());
  check(
    'Calibration: standing, choosing standing play calibrates again and the eyes land on the same eye point',
    standing.step === 'done' &&
      Math.abs(standing.eye - 1.68) < 0.005 &&
      Math.abs(standing.head[1] - standing.seatEye[1]) < 0.005 &&
      standing.sign.startsWith('Calibrated'),
    `step ${standing.step}, eyes taken ${standing.eye?.toFixed?.(3)} m, head at ${fmt(standing.head)} for ${fmt(standing.seatEye)}`,
  );
  // Back to seated play with the headset where the later steps put it. The reset
  // lands a frame or more later: wait for it, or on a slow runner the seated eyes are taken at the standing 1.68 m
  // and every later seat check finds the head 8 cm low.
  iwsdk(['xr', 'set-device-state'], {});
  await waitFor(
    'the headset back from standing',
    () => Math.abs(evalInApp('window.__debug.world.player.head.position.y') - 1.68) > 0.01,
    8000,
  ).catch(() => null);
  evalInApp('(window.__body.choose({ raise: 0, seated: true }), true)');
  await waitFor(
    'the seated eyes again',
    () => {
      const c = calState();
      return (c.step === 'done' || c.step === 'off') && Math.abs(c.eye - 1.68) > 0.01;
    },
    8000,
  ).catch(() => null);
  await waitFor('calibration finished', () => calState().step === 'off', 6000).catch(() => null);
  await sleep(300);
}

/**
 * Parts 2 and 3 start the game the quick way (part 1 checks each of these):
 * Free drive → MOUNT UP on HQ, then the eyes taken at the headset's height,
 * as part 1 leaves them.
 */
async function playSolo() {
  await waitFor(
    'the start screen in front of the player',
    () => {
      const s = evalInApp('({ visible: window.__startScreen.visible, at: window.__startScreen.position() })');
      return s.visible && s.at[2] < -0.5;
    },
    10000,
  ).catch(() => null);
  await rayClick(elementPosition('start-panel', 'hq-free'), panelYaw('start-panel'));
  await waitFor("Free drive's briefing", () => evalInApp('window.__startScreen.page') === 'brief', 5000).catch(() => null);
  await rayClick(elementPosition('start-panel', 'hq-go'), panelYaw('start-panel'));
  const solo = await waitFor(
    'solo play',
    () => {
      const s = evalInApp('({ mode: window.__startScreen.mode, visible: window.__startScreen.visible })');
      return s.mode === 'solo' && !s.visible && s;
    },
    10000,
  ).catch(() => evalInApp('({ mode: window.__startScreen.mode, visible: window.__startScreen.visible })'));
  check('Free drive on HQ starts the game', solo.mode === 'solo' && !solo.visible, JSON.stringify(solo));
  // MOUNT UP fades the view and moves the player from outside the tank into their seat.
  await waitFor(
    'the player in the seat',
    () => !evalInApp('window.__seats.outside.shown') && evalInApp('window.__seats.fade') === 0,
    8000,
  ).catch(() => null);
  iwsdk(['xr', 'set-device-state'], {});
  await waitFor(
    'the eyes taken',
    () => {
      const c = calState();
      return (c.step === 'done' || c.step === 'off') && Number.isFinite(c.eye);
    },
    15000,
  ).catch(() => null);
  await waitFor('calibration finished', () => calState().step === 'off', 8000).catch(() => null);
  await sleep(300);
}

/** Where this player sits: their seat, head and its eye point (hull space), and the play space's height. */
const seated = () =>
  evalInApp(
    '({ mine: window.__seats.mine, head: window.__seats.head(), eye: window.__seats.eye(window.__seats.mine), rigY: window.__debug.world.player.position.y, offset: window.__body.state.offset, fixes: { ...window.__seats.fixes }, fade: window.__seats.fade })',
  );
const flatGap = (a, b) => Math.hypot(a[0] - b[0], a[2] - b[2]);

/**
 * 1b. The cabin (F1.1): playing solo the player sits in the driver's seat,
 *     eyes over its eye point; a lean forward past the head box's edge fades the view
 *     (the controls and the front plate are beyond); a head out of the seat
 *     keeps the view black and the seat put, with a sign, until leaning back,
 *     the menu's Back in my seat or the headset's recentre; the game menu's Practice
 *     row moves them to the gunner's seat in the turret basket, its floor
 *     80 cm up, and back.
 */
async function seatStep() {
  // Wait for the reseat itself (it happens on the next frame), so the checks below count reseats from after it.
  const reseatsBefore = seated().fixes.reseat;
  evalInApp('(window.__seats.reseat(), true)');
  const start = await waitFor(
    "the driver's seat",
    () => {
      const s = seated();
      return s.mine === 'driver' && s.fixes.reseat > reseatsBefore && flatGap(s.head, s.eye) < 0.01 ? s : null;
    },
    5000,
  ).catch(() => seated());
  check(
    "Solo, the player sits in the driver's seat with their eyes on its eye point",
    start.mine === 'driver' &&
      flatGap(start.head, start.eye) < 0.01 &&
      Math.abs(start.head[1] - start.eye[1]) < 0.005 &&
      Math.abs(start.rigY - start.offset) < 1e-6,
    `${start.mine}, head ${fmt(start.head)}, eye point ${fmt(start.eye)}, floor at ${(start.rigY - start.offset).toFixed(3)} m`,
  );
  const eye = start.eye;
  iwsdk(['xr', 'look-at'], { device: 'headset', target: toOrigin([eye[0] + 0.1, eye[1] - 0.15, eye[2] - 3]) });
  await sleep(500);
  iwsdk(['browser', 'screenshot', '--output-file', 'artifacts/xr-driver-seat.png'], {});

  // Lean 26 cm forward in the room, 6 cm past the head box's front edge (20 cm ahead of the eye point, where the eyes come
  // up to the hood, src/sim/cabin.ts) and 2 cm past black: the view fades to black and the seat stays put; leaning back clears it.
  const lean = 0.26;
  iwsdk(['xr', 'set-transform'], { device: 'headset', position: toOrigin([eye[0], eye[1], eye[2] - lean]) });
  const leant = await waitFor(
    'the view to fade',
    () => {
      const s = seated();
      return s.fixes.walls > start.fixes.walls && s.fade > 0.99 ? s : null;
    },
    5000,
  ).catch(() => seated());
  check(
    'Leaning past the head box fades the view to black, the seat staying where it was',
    leant.fixes.walls > start.fixes.walls &&
      leant.fade > 0.99 &&
      Math.abs(leant.head[2] - (eye[2] - lean)) < 0.01 &&
      Math.abs(leant.rigY - start.rigY) < 1e-6,
    `head at ${fmt(leant.head)}, fade ${leant.fade.toFixed(2)}, box edge at z ${(eye[2] - 0.2).toFixed(3)}`,
  );
  iwsdk(['xr', 'set-transform'], { device: 'headset', position: toOrigin([eye[0], eye[1], eye[2] - 0.05]) });
  const clear = await waitFor(
    'the view to clear',
    () => {
      const s = seated();
      return s.fade === 0 ? s : null;
    },
    5000,
  ).catch(() => seated());
  check(
    'Leaning back inside the box clears the view, the eyes back where they were',
    clear.fade === 0 && Math.abs(clear.head[2] - (eye[2] - 0.05)) < 0.01 && clear.fixes.reseat === start.fixes.reseat,
    `head at ${fmt(clear.head)}, fade ${clear.fade}`,
  );

  // Out of the seat: the head 1.5 m sideways in the room (stood up and walked, or a long lean; John's play-test,
  // 2026-11-15). The view stays black and the seat stays put however long it is out there; a sign over the black says
  // how to get back. Leaning back clears it, the seat still where it was.
  const rig = () => evalInApp('[window.__debug.world.player.position.x, window.__debug.world.player.position.z]');
  const rigBefore = rig();
  const now = iwsdk(['xr', 'get-transform'], { device: 'headset' }).result.position;
  iwsdk(['xr', 'set-transform'], { device: 'headset', position: { x: now.x + 1.5, y: now.y, z: now.z } });
  const away = await waitFor(
    'the sign over the black',
    () => {
      const s = { ...seated(), sign: evalInApp('window.__seats.outSign') };
      return s.fixes.out > start.fixes.out && s.sign ? s : null;
    },
    8000,
  ).catch(() => ({ ...seated(), sign: evalInApp('window.__seats.outSign') }));
  await sleep(2500);
  const stillAway = seated();
  const rigAway = rig();
  check(
    'A head out of the seat keeps the view black and the seat put, with a sign saying how to get back',
    away.fixes.out > start.fixes.out &&
      away.sign.includes('Back in my seat') &&
      stillAway.fade > 0.99 &&
      stillAway.fixes.reseat === start.fixes.reseat &&
      flatGap([rigAway[0], 0, rigAway[1]], [rigBefore[0], 0, rigBefore[1]]) < 1e-6,
    `fade ${stillAway.fade.toFixed(2)}, sign "${away.sign}", ${stillAway.fixes.reseat - start.fixes.reseat} reseat(s), play space moved ${flatGap([rigAway[0], 0, rigAway[1]], [rigBefore[0], 0, rigBefore[1]]).toFixed(3)} m`,
  );
  iwsdk(['xr', 'set-transform'], { device: 'headset', position: now });
  const backIn = await waitFor(
    'the view to clear',
    () => {
      const s = { ...seated(), sign: evalInApp('window.__seats.outSign') };
      return s.fade === 0 && !s.sign ? s : null;
    },
    5000,
  ).catch(() => ({ ...seated(), sign: evalInApp('window.__seats.outSign') }));
  const rigBack = rig();
  check(
    'Leaning back from out of the seat clears the view, the seat where it was',
    backIn.fade === 0 &&
      !backIn.sign &&
      backIn.fixes.reseat === start.fixes.reseat &&
      flatGap([rigBack[0], 0, rigBack[1]], [rigBefore[0], 0, rigBefore[1]]) < 1e-6,
    `fade ${backIn.fade}, sign "${backIn.sign}", ${backIn.fixes.reseat - start.fixes.reseat} reseat(s)`,
  );

  // Out of the seat again: the game menu lifts the black, and its Back in my seat sits the player down where they are.
  iwsdk(['xr', 'set-transform'], { device: 'headset', position: { x: now.x + 1.5, y: now.y, z: now.z } });
  await waitFor('the view black', () => seated().fade > 0.99, 5000).catch(() => null);
  evalInApp('(window.__gameMenu.toggle(true), true)');
  const menuView = await waitFor(
    'the black lifted',
    () => {
      const s = seated();
      return s.fade === 0 ? s : null;
    },
    5000,
  ).catch(() => seated());
  evalInApp("window.__gameMenu.click('menu-reseat')");
  const reseated = await waitFor(
    'back in the seat',
    () => {
      const s = seated();
      return s.fixes.reseat > start.fixes.reseat && flatGap(s.head, s.eye) < 0.01 && s.fade === 0 ? s : null;
    },
    5000,
  ).catch(() => seated());
  check(
    'With the head out of the seat, the game menu lifts the black and Back in my seat sits the player down',
    menuView.fade === 0 &&
      reseated.fixes.reseat > start.fixes.reseat &&
      flatGap(reseated.head, reseated.eye) < 0.01 &&
      reseated.fade === 0 &&
      !evalInApp('window.__gameMenu.open'),
    `fade with the menu open ${menuView.fade}, head ${fmt(reseated.head)}, eye point ${fmt(reseated.eye)}`,
  );

  // The headset's own recentre (the reference space's reset event): the player is sat down where their head is.
  const mid = iwsdk(['xr', 'get-transform'], { device: 'headset' }).result.position;
  iwsdk(['xr', 'set-transform'], { device: 'headset', position: { x: mid.x + 0.3, y: mid.y, z: mid.z } });
  await waitFor('the head moved', () => flatGap(seated().head, reseated.eye) > 0.25, 5000).catch(() => null);
  const before = seated();
  evalInApp('window.__seats.recentre()');
  const recentred = await waitFor(
    'back in the seat',
    () => {
      const s = seated();
      return s.fixes.recentres > before.fixes.recentres && flatGap(s.head, s.eye) < 0.01 ? s : null;
    },
    5000,
  ).catch(() => seated());
  check(
    "The headset's recentre puts the player back in the seat",
    recentred.fixes.recentres > before.fixes.recentres && flatGap(recentred.head, recentred.eye) < 0.01,
    `head ${fmt(recentred.head)}, eye point ${fmt(recentred.eye)}, ${recentred.fixes.recentres - before.fixes.recentres} recentre(s)`,
  );
  iwsdk(['xr', 'set-device-state'], {});
  await sleep(300);

  await menuButtonPress();
  await menuClick('menu-swap');
  const gunner = await waitFor(
    "the gunner's seat",
    () => {
      const s = seated();
      return s.mine === 'gunner' && flatGap(s.head, s.eye) < 0.01 ? s : null;
    },
    5000,
  ).catch(() => seated());
  const swapClosed = await waitFor('the menu to close', () => !evalInApp('window.__gameMenu.open'), 3000).catch(() => false);
  check(
    "The game menu's You → Swap seats sits the player in the gunner's seat, on the turret basket's floor, and closes the menu",
    gunner.mine === 'gunner' &&
      flatGap(gunner.head, gunner.eye) < 0.01 &&
      Math.abs(gunner.head[1] - gunner.eye[1]) < 0.005 &&
      Math.abs(gunner.rigY - gunner.offset - 0.75) < 0.01 &&
      swapClosed,
    `${gunner.mine}, head ${fmt(gunner.head)}, eye point ${fmt(gunner.eye)}, floor at ${(gunner.rigY - gunner.offset).toFixed(3)} m (the basket's 0.71 and the seat's 4 cm sit-up), menu ${swapClosed ? 'closed' : 'still open'}`,
  );
  if (evalInApp('window.__gameMenu.open')) await menuButtonPress();
  const g = gunner.eye;
  iwsdk(['xr', 'look-at'], { device: 'headset', target: toOrigin([g[0] - 1.2, g[1] - 0.5, g[2] - 2.5]) });
  await sleep(500);
  iwsdk(['browser', 'screenshot', '--output-file', 'artifacts/xr-gunner-seat.png'], {});
  iwsdk(['xr', 'look-at'], { device: 'headset', target: toOrigin([g[0] - 0.6, g[1] - 1.3, g[2] - 2.2]) });
  await sleep(500);
  iwsdk(['browser', 'screenshot', '--output-file', 'artifacts/xr-gunner-to-driver.png'], {});

  // The menu comes with a player sat down afresh while it is open (a crewmate's swap, a recentre): in front of their eyes
  // in the new seat, not left at the old one.
  iwsdk(['xr', 'set-device-state'], {});
  await sleep(300);
  await menuButtonPress();
  const menuFollows = () => {
    const s = evalInApp(
      '({ open: window.__gameMenu.open, at: window.__gameMenu.position(), head: window.__seats.head(), mine: window.__seats.mine })',
    );
    return { ...s, gap: flatGap(s.at, s.head) };
  };
  const opened = menuFollows();
  evalInApp("(window.__seats.ask('driver'), true)");
  const followed = await waitFor(
    'the menu in front of the driver',
    () => {
      const m = menuFollows();
      return m.mine === 'driver' && m.open && flatGap(m.at, opened.at) > 0.3 && Math.abs(m.gap - opened.gap) < 0.05 ? m : null;
    },
    5000,
  ).catch(() => menuFollows());
  check(
    'A player moved to another seat with the game menu open finds it open in front of them there',
    opened.open &&
      followed.mine === 'driver' &&
      followed.open &&
      flatGap(followed.at, opened.at) > 0.3 &&
      Math.abs(followed.gap - opened.gap) < 0.05,
    `${followed.mine}, menu ${followed.open ? 'open' : 'closed'}, moved ${flatGap(followed.at, opened.at).toFixed(2)} m, ${followed.gap.toFixed(2)} m from the head (${opened.gap.toFixed(2)} m when opened)`,
  );

  // Swap seats from the menu (John's play-test, 1 December 2026): the player moves and the menu closes, so the driver's
  // accelerator, which ignores the trigger while the menu is open, works at once.
  evalInApp("(window.__seats.ask('gunner'), true)");
  // The seat changes at once but the menu follows on the next frame: click it only once it is in front of the gunner.
  await waitFor(
    "the gunner's seat, the menu in front of them",
    () => {
      const m = menuFollows();
      return m.mine === 'gunner' && m.open && flatGap(m.at, followed.at) > 0.3 && Math.abs(m.gap - opened.gap) < 0.05 ? m : null;
    },
    5000,
  ).catch(() => null);
  await menuClick('menu-swap');
  const swappedBack = await waitFor(
    "the driver's seat again, the menu closed",
    () => {
      const s = { mine: seated().mine, open: evalInApp('window.__gameMenu.open') };
      return s.mine === 'driver' && !s.open ? s : null;
    },
    5000,
  ).catch(() => ({ mine: seated().mine, open: evalInApp('window.__gameMenu.open') }));
  check(
    "The game menu's Swap seats moves a lone player to the other seat and closes the menu",
    swappedBack.mine === 'driver' && !swappedBack.open,
    `${swappedBack.mine}, menu ${swappedBack.open ? 'still open' : 'closed'}`,
  );
  if (swappedBack.open) await menuButtonPress();
  iwsdk(['xr', 'set-device-state'], {});
  await sleep(300);
}

async function sightStep() {
  // From the driver's seat, "Go to it" first moves the player to the gunner's.
  evalInApp('(window.__sight.goTo(), true)');
  const lens = evalInApp('window.__sight.lens()');
  const behindLens = (head) => (head[0] - lens.at[0]) * lens.facing[0] + (head[2] - lens.at[2]) * lens.facing[2];
  const there = await waitFor(
    'the eyepiece',
    () => {
      const s = seated();
      return s.mine === 'gunner' && behindLens(s.head) > 0.1 && behindLens(s.head) < 0.2 ? s : null;
    },
    5000,
  ).catch(() => seated());
  const head = there.head;
  const behind = behindLens(head);
  const before = evalInApp('window.__sight.state()');
  check(
    'Practice "Go to it" sits the player in the gunner\'s seat with their head just behind the eyepiece, the sight still closed',
    there.mine === 'gunner' && behind > 0.1 && behind < 0.2 && !before.open,
    `${there.mine}, head ${fmt(head)}, lens ${fmt(lens.at)}, ${(behind * 100).toFixed(0)} cm behind, open ${before.open}`,
  );

  const along = (d) => lens.at.map((v, i) => v + lens.facing[i] * d);
  const lookDown = () => iwsdk(['xr', 'look-at'], { device: 'headset', target: toRig(along(-20)) });

  // 12 cm out, 3 cm further than it opens for an eye looking anywhere: looking
  // away it stays dark, looking into it it opens (John, 2026-12-21: sooner).
  // Away is up, not sideways: turned sideways one eye would come 3 cm nearer.
  const lookUp = () => iwsdk(['xr', 'look-at'], { device: 'headset', target: toRig(along(0.12).map((v, i) => v + (i === 1 ? 20 : 0))) });
  lookUp();
  iwsdk(['xr', 'set-transform'], { device: 'headset', position: toRig(along(0.12)) });
  lookUp();
  await sleep(Math.max(800, 3 * slowestFrameMs()));
  const lookingAway = evalInApp('window.__sight.state()');
  lookDown();
  const lookingIn = await waitFor(
    'the sight to open from 12 cm',
    () => {
      const s = evalInApp('window.__sight.state()');
      return s.open && s;
    },
    10000,
  ).catch(() => evalInApp('window.__sight.state()'));
  check(
    'Coming up to 12 cm from the eyepiece opens the sight looking into it, not looking away',
    !lookingAway.open && lookingIn.open,
    `looking away ${lookingAway.open ? 'open' : 'shut'}, looking in ${lookingIn.open ? 'open' : 'shut'}`,
  );

  iwsdk(['xr', 'set-transform'], { device: 'headset', position: toRig(along(0.06)) });
  lookDown();
  const open = await waitFor(
    'the sight to open and render',
    () => {
      const s = evalInApp('window.__sight.state()');
      return s.open && s.renders > before.renders + 5 ? s : null;
    },
    10000,
  ).catch(() => evalInApp('window.__sight.state()'));
  const spread = evalInApp('window.__sight.pictureSpread()');
  iwsdk(['browser', 'screenshot', '--output-file', 'artifacts/xr-sight.png'], {});
  check(
    'Leaning in to the eyepiece opens the sight, which renders a picture of the range',
    open.open && open.renders > before.renders && spread > 20,
    `open ${open.open}, ${open.renders - before.renders} frames rendered, ${open.size}², ${open.calls} calls, cpu ${open.cpuMs?.toFixed(2)} ms, picture spread ${spread}`,
  );

  // Pressed right up to the eyecup (3 cm, inside the headset's 5 cm near
  // plane): the lens moves back into the eyepiece, 7 cm from the eye, and
  // the picture stays (it used to vanish, clipped by the near plane).
  iwsdk(['xr', 'set-transform'], { device: 'headset', position: toRig(along(0.03)) });
  lookDown();
  const pressed = await waitFor(
    'the lens to move back',
    () => {
      const l = evalInApp('window.__sight.lens()');
      return l.setback > 0.02 ? l : null;
    },
    5000,
  ).catch(() => evalInApp('window.__sight.lens()'));
  const pressedState = evalInApp('window.__sight.state()');
  // The cabin's head box may hold the head a little short of where the headset was put.
  const pressedHead = behindLens(seated().head);
  iwsdk(['browser', 'screenshot', '--output-file', 'artifacts/xr-sight-close.png'], {});
  check(
    'With the eye pressed to the eyecup the lens moves back past the near plane and the sight stays open',
    pressedState.open && pressed.setback > 0.02 && Math.abs(pressedHead + pressed.setback - 0.07) < 0.005,
    `open ${pressedState.open}, head ${(pressedHead * 100).toFixed(1)} cm behind the eyecup, lens ${(pressed.setback * 100).toFixed(1)} cm back`,
  );

  iwsdk(['xr', 'set-transform'], { device: 'headset', position: toRig(along(0.3)) });
  lookDown();
  const shut = await waitFor(
    'the sight to close',
    () => {
      const s = evalInApp('window.__sight.state()');
      return !s.open ? s : null;
    },
    5000,
  ).catch(() => evalInApp('window.__sight.state()'));
  await sleep(1000);
  const later = evalInApp('window.__sight.state()');
  check(
    'Leaning back closes the sight and it stops rendering',
    !shut.open && later.renders === shut.renders,
    `open ${shut.open}, ${later.renders - shut.renders} frames rendered after closing`,
  );

  if (EXTRAS) await sightSpikeTools(later);

  evalInApp("(window.__seats.ask('driver'), true)");
  iwsdk(['xr', 'set-device-state'], {});
  await waitFor("the driver's seat again", () => seated().mine === 'driver', 5000).catch(() => null);
  await sleep(300);
}

/**
 * Spike S1's measuring tools (nightly only, TEST_EXTRAS): "Draw: always"
 * renders the sight from anywhere, and the game menu's Practice button
 * changes its texture size.
 */
async function sightSpikeTools(later) {
  evalInApp("(window.__sight.setMode('always'), true)");
  await sleep(1000);
  const always = evalInApp('window.__sight.state()');
  evalInApp("(window.__sight.setMode('auto'), true)");
  check(
    '"Draw: always" renders the sight from anywhere, to measure its cost',
    always.open && always.renders > later.renders,
    `${always.renders - later.renders} frames rendered from 30 cm away`,
  );

  // Drawn in software the page can lag a frame or two behind the button
  // press, so wait for the menu to open and for the size to change.
  await menuButtonPress();
  await waitFor('the game menu open', () => evalInApp('window.__gameMenu.open'), 5000).catch(() => null);
  await menuClick('menu-sight-size');
  const sizeNow = () => evalInApp("({ size: window.__sight.state().size, label: window.__gameMenu.text('menu-sight-size') })");
  const sized = await waitFor(
    'the sight size to change',
    () => {
      const s = sizeNow();
      return s.size !== 1024 && s;
    },
    5000,
  ).catch(() => sizeNow());
  await menuButtonPress();
  evalInApp('(window.__sight.setSize(1024), true)');
  check(
    "The game menu's Practice button changes the sight's texture size",
    sized.size === 1536 && sized.label === '1536 px',
    `size ${sized.size}, label ${sized.label}`,
  );
}

/**
 * 6g. Loading and firing (F1.10): Practice → Load and fire puts the player
 *     in the gunner's seat. The right controller takes a shell from the
 *     ready rack on the turret wall, swings it across to the breech where it
 *     snaps onto the bore, pushes it home, and pulls the lever back to close
 *     the breech: the load counts and is timed. The gun is laid on the
 *     100 m target, the right hand takes the power grip and pulls its
 *     trigger: the gun fires and recoils, the breech opens, the casing
 *     lands in the bin, the rack refills, and the shell's flight hits the
 *     target. The trigger with nothing loaded fires nothing. A shell let go
 *     away from the breech is a fumble and goes back in the rack.
 */
async function loadingAndFiring() {
  iwsdk(['xr', 'set-device-state'], {});
  await sleep(300);
  evalInApp('(window.__drive.reset(), true)');
  await menuButtonPress();
  await practice('loadAndFire');
  const drill = () => evalInApp('window.__loading.state()');
  const seatedHere = await waitFor("the gunner's seat", () => evalInApp('window.__seats.mine') === 'gunner', 5000).catch(() => false);
  evalInApp('(window.__turret.forward(), window.__loading.reset(), true)');
  await sleep(500);
  const layout = evalInApp('window.__loading.layout()');
  const fresh = drill();
  check(
    "Practice → Load and fire puts the player in the gunner's seat, every shell in the rack and the breech open",
    seatedHere && fresh.owner && fresh.shells.every((s) => s.place === 'rack') && fresh.lever === 0,
    `seat ${evalInApp('window.__seats.mine')}; shells ${fresh.shells.map((s) => s.place).join(', ')}, lever ${fresh.lever}`,
  );

  // Grip poses are where the loading takes hold; put the right one at a point by moving the controller.
  iwsdk(['xr', 'set-transform'], { device: 'controller-right', orientation: { pitch: 0, yaw: 0, roll: 0 } });
  await sleep(200);
  const gripWorld = () =>
    evalInApp('window.__debug.world.player.gripSpaces.right.getWorldPosition(window.__debug.world.player.position.clone()).toArray()');
  const { result: ctrl } = iwsdk(['xr', 'get-transform'], { device: 'controller-right' });
  const g = toOrigin(gripWorld());
  const off = { x: ctrl.position.x - g.x, y: ctrl.position.y - g.y, z: ctrl.position.z - g.z };
  const gripTo = async (p, duration = 0.4) => {
    const o = toOrigin(p);
    iwsdk(['xr', 'animate-to'], { device: 'controller-right', position: { x: o.x + off.x, y: o.y + off.y, z: o.z + off.z }, duration });
    await sleep(duration * 1000 + 400);
  };
  const squeeze = (on) =>
    iwsdk(['xr', 'set-gamepad-state'], { device: 'controller-right', buttons: [{ index: SQUEEZE, value: on ? 1 : 0 }] });
  const trigger = (on) => iwsdk(['xr', 'set-gamepad-state'], { device: 'controller-right', buttons: [{ index: 0, value: on ? 1 : 0 }] });
  const rest = [layout.eye[0] + 0.15, layout.eye[1] - 0.45, layout.eye[2] - 0.15];

  const shell = fresh.shells[0];
  await gripTo([shell.centre[0], shell.centre[1], shell.centre[2] + 0.2], 0.5);
  squeeze(true);
  const took = await waitFor('a shell in the right hand', () => drill().holds.right === 0, 4000).catch(() => false);
  const held = drill();
  const nose0 = held.shells[0].nose;
  const grip0 = gripWorld();
  const noseAt = (n) => [grip0[0] + n[0] - nose0[0], grip0[1] + n[1] - nose0[1], grip0[2] + n[2] - nose0[2]];
  const m = layout.mouth;
  await gripTo(noseAt([m[0] + 0.25, m[1] + 0.05, m[2] + 0.05]), 0.5);
  await gripTo(noseAt([m[0], m[1], m[2] + 0.03]), 0.4);
  const captured = await waitFor('the shell on the bore', () => drill().breechShell === 0, 4000).catch(() => false);
  iwsdk(['xr', 'look-at'], { device: 'headset', target: toOrigin(m) });
  iwsdk(['browser', 'screenshot', '--output-file', 'artifacts/xr-loading-breech.png'], {});
  const here = gripWorld();
  await gripTo([here[0], here[1], here[2] - 0.66], 0.6);
  const rammed = await waitFor(
    'the shell rammed home',
    () => {
      const d = drill();
      return d.rammed && d.holds.right === -1 && d;
    },
    4000,
  ).catch(() => drill());
  squeeze(false);
  check(
    'A shell taken from the rack on the turret wall and swung to the breech snaps onto the bore and pushes home',
    took && captured && rammed.rammed && rammed.holds.right === -1,
    `took ${took}, on the bore ${captured}, depth ${rammed.depth.toFixed(3)} m, rammed ${rammed.rammed}`,
  );

  // The lever: take its handle open (up) and pull it back towards the seat a quarter turn.
  const handleAt = (a) => [
    layout.pivot[0] + layout.handleX,
    layout.pivot[1] + layout.leverLength * Math.cos(a),
    layout.pivot[2] + layout.leverLength * Math.sin(a),
  ];
  await gripTo(handleAt(0), 0.5);
  squeeze(true);
  const onLever = await waitFor('the lever in the right hand', () => drill().holds.right === -2, 4000).catch(() => false);
  for (const a of [0.4, 0.8, 1.2, 1.6, 1.8]) {
    await gripTo(handleAt(a), 0.25);
  }
  const loaded = await waitFor('the load counted', () => evalInApp('window.__loading.stats.loads') === 1, 4000).catch(() => false);
  const closed = drill();
  squeeze(false);
  await gripTo(rest, 0.3);
  iwsdk(['xr', 'look-at'], { device: 'headset', target: toOrigin([m[0] + 0.1, m[1] - 0.1, m[2]]) });
  iwsdk(['browser', 'screenshot', '--output-file', 'artifacts/xr-loading-closed.png'], {});
  const stats = evalInApp('({ ...window.__loading.stats })');
  check(
    'Pulling the lever back closes the breech on the rammed shell; the load counts and waits for the trigger',
    onLever &&
      loaded &&
      closed.loaded &&
      Math.abs(closed.lever - Math.PI / 2) < 1e-6 &&
      stats.last > 0 &&
      stats.fumbles === 0 &&
      closed.board[2] === 'Loaded AP: fire!',
    `lever ${closed.lever.toFixed(2)} rad, loads ${stats.loads}, ${stats.last?.toFixed(1)} s, board "${closed.board.join(' | ')}"`,
  );

  // Lay the gun on the 100 m target, take the power grip and pull its trigger.
  evalInApp('(window.__firing.aimAt(0), true)');
  await sleep(300);
  const names = evalInApp('window.__turret.names');
  const fist = evalInApp('window.__ownHands.fist("right")');
  const gripNow = gripWorld();
  const twistHandle = evalInApp(`window.__mechanisms.handle(${JSON.stringify(names.twist)}, 1)`);
  await gripTo(
    [twistHandle[0] - (fist[0] - gripNow[0]), twistHandle[1] - (fist[1] - gripNow[1]), twistHandle[2] - (fist[2] - gripNow[2])],
    0.5,
  );
  squeeze(true);
  const onGrip = await waitFor(
    'the power grip in the right hand',
    () => evalInApp(`window.__mechanisms.state(${JSON.stringify(names.twist)})`).heldBy === 'right',
    4000,
  ).catch(() => false);
  trigger(true);
  const fired = await waitFor(
    'the gun to fire',
    () => {
      const d = drill();
      return !d.loaded && d.casings === 1 && d;
    },
    4000,
  ).catch(() => drill());
  trigger(false);
  const landed = await waitFor(
    'the shot to land',
    () => {
      const r = evalInApp('window.__firing.records()');
      return r.length === 1 && evalInApp('window.__firing.flying()') === 0 && r[0];
    },
    4000,
  ).catch(() => null);
  const after = await waitFor(
    'the gun back in battery and the casing in the bin',
    () => {
      const d = drill();
      return d.recoil === 0 && d;
    },
    3000,
  ).catch(() => drill());
  // The CLI's calls are slower than the recoil (and the first look can be the frame it fired): read how far it went.
  const recoiled = after.kick;
  check(
    "The power grip's trigger fires the loaded gun: it recoils, the breech opens and the rack refills",
    onGrip && !fired.loaded && fired.lever === 0 && fired.breechShell === -1 && recoiled > 0 && after.shells[0].place === 'rack',
    `held ${onGrip}, loaded ${fired.loaded}, lever ${fired.lever.toFixed(2)}, recoil ${(100 * recoiled).toFixed(0)} cm, shell ${after.shells[0].place}`,
  );
  const bin = after.casingInBin;
  check(
    'The casing flies out of the breech into the bin under it',
    bin !== null && bin[1] < layout.eye[1] - 1 && after.recoil === 0,
    `casing at ${bin ? fmt(bin) : 'none'}`,
  );
  check(
    'The shell flies to the 100 m target and hits it (the host decides)',
    landed !== null && landed.kind === 'target' && landed.target === 0 && evalInApp('window.__firing.hits()')[0] === 1,
    landed ? `${landed.line}, after ${landed.time.toFixed(2)} s` : 'no shot recorded',
  );
  iwsdk(['xr', 'look-at'], { device: 'headset', target: toOrigin([layout.eye[0], layout.eye[1], layout.eye[2] - 5]) });
  trigger(true);
  await sleep(400);
  trigger(false);
  check(
    'The trigger with nothing loaded fires nothing',
    evalInApp('window.__firing.records()').length === 1,
    `${evalInApp('window.__firing.records()').length} shots`,
  );
  squeeze(false);
  await sleep(300);

  // A shell let go away from the breech: a fumble, and back to the rack.
  const second = drill().shells[1];
  await gripTo([second.centre[0], second.centre[1], second.centre[2] + 0.2], 0.5);
  squeeze(true);
  await waitFor('a second shell in the hand', () => drill().holds.right === 1, 4000).catch(() => false);
  await gripTo(rest, 0.4);
  squeeze(false);
  const dropped = await waitFor('the fumble', () => evalInApp('window.__loading.stats.dropped') === 1, 4000).catch(() => false);
  const back = await waitFor('the dropped shell back in the rack', () => drill().shells[1].place === 'rack', 6000).catch(() => false);
  check(
    'A shell let go away from the breech counts as a fumble and goes back in the rack',
    dropped && back,
    `fumbles ${evalInApp('window.__loading.stats.fumbles')}, shell ${drill().shells[1].place}`,
  );

  evalInApp("(window.__loading.reset(), window.__turret.forward(), window.__seats.ask('driver'), true)");
  await sleep(500);
  iwsdk(['xr', 'set-device-state'], {});
  await sleep(300);
}

/** Press Y on the left controller: opens or closes the game menu. */
async function mechanismBench() {
  evalInApp('(window.__lever.hide(), true)');
  await menuButtonPress();
  await menuClick('menu-bench');
  iwsdk(['xr', 'set-device-state'], {});
  const shown = await waitFor('the mechanism bench', () => evalInApp('window.__bench.shown'), 5000).catch(() => false);
  const names = evalInApp('window.__bench.names');
  const state = (key) => evalInApp(`window.__mechanisms.state(${JSON.stringify(names[key])})`);
  const scene = (key, p) => evalInApp(`window.__mechanisms.toScene(${JSON.stringify(names[key])}, ${JSON.stringify(p)})`);
  const handle = (key, which = 1) => evalInApp(`window.__mechanisms.handle(${JSON.stringify(names[key])}, ${which})`);
  check('Practice > Mechanism kit puts the bench in front of the player', shown, `crank knob at ${fmt(handle('crank'))}`);
  const squeeze = (value, device = 'controller-right') =>
    iwsdk(['xr', 'set-gamepad-state'], { device, buttons: [{ index: SQUEEZE, value }] });
  // Where to put the controller so the middle of its fist, where a handle runs through it, is at `p`.
  // The fist's offset from the controller is measured with the hand holding nothing (a held hand is
  // drawn on the handle), and kept while the controller's orientation stays the same.
  let fistOffset = [0, 0, 0];
  const measureFist = () => {
    const fist = evalInApp('window.__ownHands.fist("right")');
    const grip = evalInApp(
      'window.__debug.world.player.gripSpaces.right.getWorldPosition(window.__debug.world.player.position.clone()).toArray()',
    );
    fistOffset = [fist[0] - grip[0], fist[1] - grip[1], fist[2] - grip[2]];
  };
  const gripFor = (p) => toOrigin([p[0] - fistOffset[0], p[1] - fistOffset[1], p[2] - fistOffset[2]]);
  const take = async (key, label) => {
    measureFist();
    const goal = gripFor(handle(key));
    iwsdk(['xr', 'animate-to'], { device: 'controller-right', position: goal, duration: 0.4 });
    await sleep(600);
    // The emulator moves the hand at most 100 ms of the animation a frame: at a runner's 1 s frames the 0.4 s move
    // takes four, and the squeeze after a fixed 600 ms closed on nothing (the button, nightly 2026-12-20 and -28).
    await waitFor(
      `the hand at the ${key}`,
      () => {
        const at = iwsdk(['xr', 'get-transform'], { device: 'controller-right' }).result.position;
        return Math.hypot(at.x - goal.x, at.y - goal.y, at.z - goal.z) < 0.005;
      },
      15000,
    ).catch(() => false);
    await sleep(2.5 * slowestFrameMs());
    squeeze(1);
    return waitFor(
      label,
      () => {
        const s = state(key);
        return s.heldBy === 'right' && s;
      },
      4000,
    ).catch(() => state(key));
  };
  const letGoOf = async (key) => {
    squeeze(0);
    await waitFor(`${key} let go`, () => state(key).heldBy === null, 3000).catch(() => false);
  };

  // The crank: round once, anticlockwise as seen from the front, a point every 45°.
  const crank = await take('crank', 'the crank taken hold of');
  const knob = 0.035;
  for (let k = 1; k <= 9; k++) {
    const a = (k * Math.PI) / 4;
    iwsdk(['xr', 'animate-to'], {
      device: 'controller-right',
      position: gripFor(scene('crank', [-0.09 * Math.sin(a), 0.09 * Math.cos(a), knob])),
      duration: 0.15,
    });
    await sleep(200);
  }
  const turned = await waitFor(
    'the crank to turn once',
    () => {
      const s = state('crank');
      return s.turns > 0.9 && s;
    },
    4000,
  ).catch(() => state('crank'));
  check(
    'A gripped crank follows the hand round a full turn, ticking each quarter',
    crank.heldBy === 'right' && turned.turns > 0.9 && turned.turns < 1.4 && turned.detents >= 3,
    `${turned.turns.toFixed(2)} turns, ${turned.detents} ticks`,
  );
  await letGoOf('crank');

  // The notched lever: pushed 12 cm forwards, past its front notch, and let go, it settles into that notch.
  await take('lever', 'the lever taken hold of');
  const leverAt = handle('lever');
  iwsdk(['xr', 'animate-to'], { device: 'controller-right', position: gripFor(scene('lever', [0, 0.21, -0.12])), duration: 0.4 });
  await waitFor('the lever past its front notch', () => state('lever').angle > 26, 4000).catch(() => false);
  await letGoOf('lever');
  const settled = await waitFor(
    'the lever to settle',
    () => {
      const s = state('lever');
      return Math.abs(s.angle - 25) < 0.5 && s;
    },
    4000,
  ).catch(() => state('lever'));
  check(
    'The notched lever, let go past halfway, settles into the next notch with a tick',
    Math.abs(settled.angle - 25) < 0.5 && settled.notch === 2 && settled.detents >= 1,
    `angle ${settled.angle.toFixed(1)}° in notch ${settled.notch + 1}, from ${fmt(leverAt)}`,
  );

  // The yoke in one hand: the hand swings its right handle 10 cm forwards; the yoke follows at 30°/s.
  await take('yoke', 'the yoke taken hold of');
  iwsdk(['xr', 'animate-to'], { device: 'controller-right', position: gripFor(scene('yoke', [0.09, 0, -0.08])), duration: 0.2 });
  await sleep(300);
  const early = state('yoke');
  const swung = await waitFor(
    'the yoke to catch up',
    () => {
      const s = state('yoke');
      return s.angle > 35 && s;
    },
    5000,
  ).catch(() => state('yoke'));
  check(
    'One hand turns the yoke, slower than the hand goes, and feels the strain',
    early.angle < 35 && Math.max(...early.strain) > 2 && swung.angle > 35 && swung.heldBy === 'right',
    `${early.angle.toFixed(0)}° then ${swung.angle.toFixed(0)}°, strain ${Math.max(...early.strain).toFixed(0)}°`,
  );
  await letGoOf('yoke');

  // The twist grip: take hold, roll the wrist 30° about the upright, pull the trigger.
  iwsdk(['xr', 'set-transform'], { device: 'controller-right', orientation: { pitch: 0, yaw: 0, roll: 0 } });
  await sleep(200);
  measureFist();
  const twistAt = gripFor(handle('twist'));
  await take('twist', 'the twist grip taken hold of');
  iwsdk(['xr', 'animate-to'], {
    device: 'controller-right',
    position: twistAt,
    orientation: { pitch: 0, yaw: 30, roll: 0 },
    duration: 0.4,
  });
  const twisted = await waitFor(
    'the grip to twist',
    () => {
      const s = state('twist');
      return Math.abs(s.angle) > 15 && s;
    },
    4000,
  ).catch(() => state('twist'));
  iwsdk(['xr', 'set-gamepad-state'], { device: 'controller-right', buttons: [{ index: 0, value: 1 }] });
  const fired = await waitFor('the trigger to fire', () => evalInApp('window.__bench.pulls') >= 1, 3000).catch(() => false);
  iwsdk(['xr', 'set-gamepad-state'], { device: 'controller-right', buttons: [{ index: 0, value: 0 }] });
  check(
    'The twist grip twists with the wrist and fires with the trigger',
    Math.abs(twisted.angle) > 15 && fired,
    `twist ${twisted.angle.toFixed(1)}°, demand ${twisted.demand.toFixed(2)}, pulls ${evalInApp('window.__bench.pulls')}`,
  );
  await letGoOf('twist');
  iwsdk(['xr', 'set-transform'], { device: 'controller-right', orientation: { pitch: 0, yaw: 0, roll: 0 } });

  // The button and the switch, each by a squeeze.
  await take('button', 'the button pressed');
  const pressed = state('button');
  await letGoOf('button');
  const out = state('button');
  await take('switch', 'the switch pressed');
  await letGoOf('switch');
  const on = state('switch');
  iwsdk(['xr', 'set-transform'], { device: 'headset', position: { x: 0, y: 1.6, z: 0 } });
  iwsdk(['xr', 'look-at'], { device: 'headset', target: toOrigin(scene('yoke', [0, -0.25, 0])) });
  await sleep(400);
  iwsdk(['browser', 'screenshot', '--output-file', 'artifacts/xr-mechanism-bench.png'], {});
  const lines = evalInApp('window.__bench.lines()');
  check(
    'A squeeze presses the button while held and turns the switch on until pressed again',
    pressed.on && pressed.presses >= 1 && !out.on && on.on && on.heldBy === null,
    `board "${lines.join(' | ')}"`,
  );
  evalInApp('(window.__bench.hide(), true)');
  await waitFor('the bench put away', () => !evalInApp('window.__bench.shown'), 3000).catch(() => false);
  iwsdk(['xr', 'set-device-state'], {});
}

async function menuButtonPress() {
  const wasOpen = evalInApp('window.__gameMenu.open');
  // A press shorter than a frame is never seen: hold Y for two and a half of
  // the slowest recent frames (at least 0.3 s), then wait for the menu to
  // open or close.
  const holdMs = Math.max(300, 2.5 * slowestFrameMs());
  iwsdk(['xr', 'set-gamepad-state'], { device: 'controller-left', buttons: [{ index: 4, value: 1 }] });
  await sleep(holdMs);
  iwsdk(['xr', 'set-gamepad-state'], { device: 'controller-left', buttons: [{ index: 4, value: 0 }] });
  await waitFor('the game menu to open or close', () => evalInApp('window.__gameMenu.open') !== wasOpen, 3000).catch(() => null);
  await sleep(300);
}

// Mirrors src/sim/ride.ts.
const RIDE = { tile: 240, driverEye: [-0.75, -1.95], gunnerEye: [-0.42, -0.4], turret: [0, 0.1] };

/**
 * 6c. Spike S2, riding the tank: Practice → As driver seats the player's
 *     head at the driver's eyes wherever they sit in their room; driving
 *     with the left stick moves the ground round the still hull (the hull
 *     floor stays where the tank is in the ground's space), and the
 *     vignette darkens as it speeds up until the menu turns it off. As
 *     gunner, the right stick traverses the turret and the head goes round
 *     with it. Stop puts the cabin back, with the player in their seat.
 */
async function ridingTheTank() {
  iwsdk(['xr', 'set-device-state'], {});
  await sleep(300);
  const state = () => evalInApp('window.__ride.state()');
  const thumbstick = (device, x, y) =>
    iwsdk(['xr', 'set-gamepad-state'], {
      device,
      axes: [
        { index: 0, value: x },
        { index: 1, value: y },
      ],
    });
  // Seated off the room's middle, looking a little left.
  iwsdk(['xr', 'set-transform'], { device: 'headset', position: { x: 0.3, y: 1.2, z: 0.2 } });
  iwsdk(['xr', 'look-at'], { device: 'headset', target: { x: -0.5, y: 1.2, z: -3 } });
  await sleep(300);
  await menuButtonPress();
  await menuClick('menu-ride-driver');
  evalInApp("(window.__ride.set('tank', 'stick'), window.__ride.set('turret', 'still'), true)");
  const seated = await waitFor(
    "the driver's seat",
    () => {
      const s = state();
      return s.active && Math.hypot(s.head[0] - RIDE.driverEye[0], s.head[2] - RIDE.driverEye[1]) < 0.02 && s;
    },
    5000,
  ).catch(() => state());
  check(
    "Practice → As driver seats the head at the driver's eyes, the cabin hidden",
    seated.active &&
      seated.seat === 'driver' &&
      !seated.demoShown &&
      seated.worldShown &&
      Math.hypot(seated.head[0] - RIDE.driverEye[0], seated.head[2] - RIDE.driverEye[1]) < 0.02,
    `riding ${seated.active} as ${seated.seat}, head at ${fmt(seated.head)}, cabin ${seated.demoShown ? 'shown' : 'hidden'}`,
  );

  // Drive forward: the tank moves through the ground, the hull stays put, the vignette darkens.
  thumbstick('controller-left', 0, -1);
  const moving = await waitFor(
    'the tank to get going',
    () => {
      const s = state();
      return s.tank.speed > 1 && s;
    },
    8000,
  ).catch(() => state());
  const placed = evalInApp(`(() => {
    const s = window.__ride.state();
    const w = (v) => v - ${RIDE.tile} * Math.round(v / ${RIDE.tile});
    const f = [-Math.sin(s.tank.heading), -Math.cos(s.tank.heading)];
    return {
      floor: window.__ride.drawnAt(w(s.tank.x), s.tank.y, w(s.tank.z)),
      ahead: window.__ride.drawnAt(w(s.tank.x) + 10 * f[0], s.tank.y, w(s.tank.z) + 10 * f[1]),
      alpha: s.vignetteAlpha,
    };
  })()`);
  iwsdk(['browser', 'screenshot', '--output-file', 'artifacts/xr-ride-driver.png'], {});
  check(
    "Driving moves the ground round the hull: the tank's spot stays under the hull floor, 10 m ahead stays ahead",
    moving.tank.odometer > 0.3 &&
      Math.hypot(...placed.floor) < 0.01 &&
      Math.abs(placed.ahead[0]) < 0.05 &&
      Math.abs(placed.ahead[2] + 10) < 0.1,
    `${moving.tank.speed.toFixed(1)} m/s after ${moving.tank.odometer.toFixed(1)} m, the tank's spot drawn at ${fmt(placed.floor)}, 10 m ahead at ${fmt(placed.ahead)}`,
  );
  check('The vignette darkens while the tank speeds up', placed.alpha > 0.2, `alpha ${placed.alpha.toFixed(2)}`);
  await menuButtonPress();
  const status = evalInApp('window.__gameMenu.text("menu-ride-status")');
  await menuClick('row-ride-vignette-1');
  const unshaded = await waitFor(
    'the vignette to go',
    () => {
      const s = state();
      return !s.vignetteShown && s;
    },
    3000,
  ).catch(() => state());
  // Still moving fast enough that a vignette left on would show (40% at top speed).
  check(
    'The menu shows the ride and turns the vignette off',
    status.startsWith('Riding as driver') && !unshaded.vignette && !unshaded.vignetteShown && unshaded.tank.speed > 5,
    `"${status}", vignette ${unshaded.vignette ? 'on' : 'off'} (alpha ${unshaded.vignetteAlpha.toFixed(2)}) at ${unshaded.tank.speed.toFixed(1)} m/s`,
  );
  thumbstick('controller-left', 0, 0);

  // The gunner's seat goes round with the turret.
  await menuClick('menu-ride-gunner');
  evalInApp("(window.__ride.set('turret', 'stick'), window.__ride.set('cabin', 'closed'), true)");
  thumbstick('controller-right', 1, 0);
  const turned = await waitFor(
    'the turret to turn',
    () => {
      const s = state();
      return s.turret.angle < -0.5 && s;
    },
    8000,
  ).catch(() => state());
  thumbstick('controller-right', 0, 0);
  const a = turned.turret.angle;
  const eye = [
    RIDE.turret[0] + RIDE.gunnerEye[0] * Math.cos(a) + RIDE.gunnerEye[1] * Math.sin(a),
    RIDE.turret[1] - RIDE.gunnerEye[0] * Math.sin(a) + RIDE.gunnerEye[1] * Math.cos(a),
  ];
  iwsdk(['browser', 'screenshot', '--output-file', 'artifacts/xr-ride-gunner-closed.png'], {});
  check(
    'As gunner, the right stick turns the turret right and the head goes round with it, under the closed roof',
    turned.seat === 'gunner' && turned.roofShown && Math.hypot(turned.head[0] - eye[0], turned.head[2] - eye[1]) < 0.03,
    `turret at ${((a * 180) / Math.PI).toFixed(0)}°, head at ${fmt(turned.head)} for the seat at ${fmt(eye)}`,
  );

  await menuButtonPress();
  await menuClick('menu-ride-stop');
  await menuButtonPress();
  const backInSeat = () => {
    const s = state();
    const seat = evalInApp('({ eye: window.__seats.eye(window.__seats.mine), head: window.__seats.head() })');
    return { ...s, gap: Math.hypot(seat.head[0] - seat.eye[0], seat.head[2] - seat.eye[2]) };
  };
  const stopped = await waitFor(
    'the player back in their seat',
    () => {
      const s = backInSeat();
      return !s.active && s.gap < 0.02 && s;
    },
    5000,
  ).catch(() => backInSeat());
  check(
    'Stop ends the ride, brings the cabin back and puts the player back in their seat',
    !stopped.active && stopped.demoShown && !stopped.worldShown && stopped.gap < 0.02,
    `riding ${stopped.active}, cabin ${stopped.demoShown ? 'shown' : 'hidden'}, head ${(stopped.gap * 100).toFixed(1)} cm from the seat's eye point`,
  );
  evalInApp(
    "(window.__ride.set('vignette', true), window.__ride.set('cabin', 'open'), window.__ride.set('tank', 'route'), window.__ride.set('turret', 'scan'), true)",
  );
  // The head was seated off the room's middle, so putting the headset back moves it a lean forwards and
  // left of the driver's eyes, where a window that opens (F1.6 put the driver's periscope there) would,
  // drawn in software, slow the page to a couple of frames a second. Seat it again where the headset now is.
  iwsdk(['xr', 'set-device-state'], {});
  await sleep(300);
  evalInApp('(window.__seats.reseat(), true)');
  await sleep(300);
}

/** Mirrors src/sim/terrain.ts and src/sim/tank-drive.ts. */
const DRIVE = { tile: 800, front: -3.0, rock: [-10, -45, 1.5] };

/**
 * 6d. The tank drive (F1.4): Practice → Drive the tank puts the player in
 *     the driver's seat with a sign; both sticks forwards drive the tank and
 *     the ground moves round the still hull (the tank's spot stays under the
 *     hull floor), the vignette darkens and S1's range rides out of sight;
 *     one stick turns the tank the other way; letting go stops it; the
 *     automatic box changes up by itself (F1.16); with the menu's Gearbox
 *     on Clutch, A moves the lever into 1st and it grinds until the clutch
 *     (left trigger) goes in, A changes up, the accelerator (right trigger)
 *     pulls away as the clutch comes out, and both sticks back brake it to a
 *     stop; driven at the boulder, the tank stops against it without going
 *     in; Back to start parks it where it began.
 */
/** Where to put the right controller so the middle of its fist is at `p` (scene space), the hand holding nothing. */
function rightGripFor(p) {
  const fist = evalInApp('window.__ownHands.fist("right")');
  const grip = evalInApp(
    'window.__debug.world.player.gripSpaces.right.getWorldPosition(window.__debug.world.player.position.clone()).toArray()',
  );
  return toOrigin([p[0] - (fist[0] - grip[0]), p[1] - (fist[1] - grip[1]), p[2] - (fist[2] - grip[2])]);
}

/** Hold the instrument box's `id` button in with a squeeze of the right fist (F1.17); `until` is checked while it is held. */
async function holdEngineButton(id, until, label, timeoutMs = 6000) {
  const name = evalInApp(`window.__driverStation.engine().names.${id}`);
  const cap = evalInApp(`window.__mechanisms.handle(${JSON.stringify(name)}, 1)`);
  iwsdk(['xr', 'animate-to'], { device: 'controller-right', position: rightGripFor(cap), duration: 0.3 });
  await sleep(500);
  iwsdk(['xr', 'set-gamepad-state'], { device: 'controller-right', buttons: [{ index: SQUEEZE, value: 1 }] });
  const seen = await waitFor(label, until, timeoutMs).catch(() => null);
  iwsdk(['xr', 'set-gamepad-state'], { device: 'controller-right', buttons: [{ index: SQUEEZE, value: 0 }] });
  await sleep(300);
  return seen;
}

/**
 * 6e'. John's headset notes on the driver's controls (31 October 2026):
 *     the starter pressed in by the index fingertip alone cranks and
 *     starts the engine; on the Full procedure the battery toggle is
 *     flicked up and down by a fingertip, and the choke's T-handle is drawn
 *     half out by a fist, isn't moved by a fingertip, and is pushed in by a
 *     fist; with Stick shift the tillers can't be pushed forwards; the right trigger works the
 *     accelerator only from the hand on a tiller (not a hand off it, nor
 *     with the menu open); the gear indicator shows the gear engaged; the
 *     hand throttle drives the tank with the accelerator let go; and with
 *     Stick shift a change down too low for the speed grinds, the box
 *     keeping its gear and the lever going back.
 */
async function driverFeedback() {
  const station = () => evalInApp('window.__driverStation.state()');
  const tank = () => evalInApp('window.__drive.state()');
  const controls = () => evalInApp('window.__drive.controls()');
  const box = () => evalInApp('window.__driverStation.engine()');
  const handle = (id, deg) => evalInApp(`window.__driverStation.handle(${JSON.stringify(id)}${deg === undefined ? '' : `, ${deg}`})`);
  const squeeze = (device, value) => iwsdk(['xr', 'set-gamepad-state'], { device, buttons: [{ index: SQUEEZE, value }] });
  const trigger = (device, value) => iwsdk(['xr', 'set-gamepad-state'], { device, buttons: [{ index: 0, value }] });
  const handTo = (device, p, duration = 0.4) => iwsdk(['xr', 'animate-to'], { device, position: toOrigin(p), duration });
  const take = async (device, id) => {
    handTo(device, handle(id));
    await sleep(600);
    squeeze(device, 1);
    const hand = device.replace('controller-', '');
    await waitFor(`the ${hand} hand on the ${id}`, () => station().heldBy[id] === hand, 3000, 100).catch(() => {});
  };
  // Put the drawn index fingertip at a point: the controller moves without turning, so the tip keeps its offset from
  // the controller's own position (which isn't its grip space's). Measured where it stands, then corrected once.
  const settle = () => sleep(Math.max(300, 2.5 * slowestFrameMs()));
  const tipTo = async (device, target, duration = 0.3) => {
    const side = device.replace('controller-', '');
    const goal = toOrigin(target);
    for (let pass = 0; pass < 2; pass++) {
      const tip = evalInApp(`window.__mechanisms.tip(${JSON.stringify(side)})`);
      if (!tip) return false;
      const at = toOrigin(tip);
      const pos = iwsdk(['xr', 'get-transform'], { device }).result.position;
      const to = { x: goal.x - (at.x - pos.x), y: goal.y - (at.y - pos.y), z: goal.z - (at.z - pos.z) };
      iwsdk(['xr', 'animate-to'], { device, position: to, duration: pass === 0 ? duration : 0.1 });
      // A slow runner draws a frame every few hundred ms: let one or two land at the point.
      await sleep((pass === 0 ? duration : 0.1) * 1000);
      await settle();
      const now = toOrigin(evalInApp(`window.__mechanisms.tip(${JSON.stringify(side)})`) ?? tip);
      if (Math.hypot(now.x - goal.x, now.y - goal.y, now.z - goal.z) < 0.002) break;
    }
    return true;
  };
  const on = (cap, out, up = 0) => [0, 1, 2].map((i) => cap.at[i] + cap.out[i] * out + cap.up[i] * up);

  iwsdk(['xr', 'set-device-state'], {});
  await sleep(300);
  evalInApp(
    '(window.__drive.set(null), window.__drive.parkingBrake(false), window.__drive.place(0, 0, 0), window.__drive.engine("stop"), true)',
  );
  await waitFor("the driver's seat", () => station().usable, 5000).catch(() => null);

  // The starter by the index fingertip alone: in front of its cap, then in.
  const starter = evalInApp('window.__driverStation.cap("starter")');
  const pointed = await tipTo('controller-right', on(starter, 0.03));
  await tipTo('controller-right', on(starter, -0.006));
  const caught = await waitFor(
    'the engine to catch on the fingertip',
    () => {
      const t = tank();
      return t.running && t;
    },
    6000,
  ).catch(() => tank());
  const pressed = box();
  check(
    'The starter pressed in by the right index fingertip, without a squeeze, cranks the engine and it catches',
    pointed && caught.running && pressed.presses.starter >= 1 && evalInApp('window.__mechanisms.holding().right') === null,
    `fingertip ${pointed ? 'pointing' : 'not pointing'}, ${pressed.presses.starter} press(es), engine ${caught.running ? 'running' : 'stopped'}`,
  );
  await tipTo('controller-right', on(starter, 0.06));

  // The battery toggle, flicked up and down by a fingertip (Engine start: Full procedure).
  evalInApp('(window.__gameMenu.click("row-engine-2"), window.__drive.engine("stop"), true)');
  await sleep(300);
  const battery = evalInApp('window.__driverStation.cap("battery")');
  const was = box();
  await tipTo('controller-right', on(battery, 0.012, -0.014));
  await tipTo('controller-right', on(battery, 0.012, 0.016));
  const up = await waitFor(
    'the battery on',
    () => {
      const b = box();
      return b.on.battery && b;
    },
    3000,
  ).catch(() => box());
  await tipTo('controller-right', on(battery, 0.04, 0.016));
  await tipTo('controller-right', on(battery, 0.012, 0.016));
  await tipTo('controller-right', on(battery, 0.012, -0.016));
  const down = await waitFor(
    'the battery off',
    () => {
      const b = box();
      return !b.on.battery && b;
    },
    3000,
  ).catch(() => box());
  check(
    'On the Full procedure the battery toggle flicked up by a fingertip goes on (the lamps light), flicked down goes off',
    !was.on.battery && up.on.battery && up.lamps.oil && !down.on.battery && down.presses.battery === was.presses.battery + 2,
    `on ${up.on.battery} (lamps ${up.lamps.oil}), then on ${down.on.battery}, ${down.presses.battery - was.presses.battery} flick(s)`,
  );
  await tipTo('controller-right', on(battery, 0.06));

  // The choke's T-handle (John, 31 October 2026; on its own plate, gripped both ways, 1 November): a fist draws it half
  // out and it stays; a fingertip doesn't move it; a fist pushes it back in.
  iwsdk(['xr', 'set-device-state'], {});
  await sleep(300);
  const knobName = evalInApp('window.__driverStation.engine().names.choke');
  const knob = evalInApp('window.__driverStation.cap("choke")');
  const travel = 0.05;
  const depth = 0.016;
  // Grip the handle, then move the controller `by` metres out of the plate, and let go.
  const drawChoke = async (by) => {
    iwsdk(['xr', 'animate-to'], {
      device: 'controller-right',
      position: rightGripFor(evalInApp(`window.__mechanisms.handle(${JSON.stringify(knobName)}, 1)`)),
      duration: 0.3,
    });
    await sleep(600);
    squeeze('controller-right', 1);
    const held = await waitFor(
      'the right hand on the choke',
      () => evalInApp('window.__mechanisms.holding().right') === knobName,
      3000,
      100,
    ).catch(() => false);
    const from = iwsdk(['xr', 'get-transform'], { device: 'controller-right' }).result.position;
    const a0 = toOrigin(knob.at);
    const a1 = toOrigin(on(knob, by));
    iwsdk(['xr', 'animate-to'], {
      device: 'controller-right',
      position: { x: from.x + a1.x - a0.x, y: from.y + a1.y - a0.y, z: from.z + a1.z - a0.z },
      duration: 0.4,
    });
    await sleep(700);
    await settle();
    squeeze('controller-right', 0);
    await settle();
    iwsdk(['xr', 'animate-to'], { device: 'controller-right', position: toOrigin(on(knob, 0.2)), duration: 0.3 });
    await sleep(500);
    return held;
  };
  const tookChoke = await drawChoke(travel / 2);
  const pulled = { box: box(), c: controls() };
  const share = pulled.box.choke;
  const face = (z) => on(knob, share * travel + depth + z);
  await tipTo('controller-right', face(0.01));
  await tipTo('controller-right', face(-0.02));
  const tipped = box();
  await tipTo('controller-right', face(0.06));
  await drawChoke(-share * travel - 0.01);
  const pushed = { box: box(), c: controls() };
  check(
    "The choke's T-handle drawn out by a fist stays half out; a fingertip doesn't move it; a fist pushes it back in",
    tookChoke &&
      share > 0.35 &&
      share < 0.65 &&
      Math.abs(pulled.c.choke - share) < 0.01 &&
      Math.abs(tipped.choke - share) < 0.01 &&
      pushed.box.choke < 0.05 &&
      pushed.c.choke < 0.05,
    `out ${(share * 100).toFixed(0)}% (choke ${pulled.c.choke.toFixed(2)}), after a fingertip ${(tipped.choke * 100).toFixed(0)}%, pushed in to ${(pushed.box.choke * 100).toFixed(0)}%`,
  );
  evalInApp('(window.__gameMenu.click("row-engine-1"), window.__drive.engine("start"), true)');
  iwsdk(['xr', 'set-device-state'], {});
  await sleep(300);

  // Stick shift in 2nd: the right trigger accelerates from the hand on the right tiller only.
  evalInApp('(window.__gameMenu.click("row-gearbox-1"), true)');
  await sleep(300);
  evalInApp('(window.__drive.set({ gear: 2 }), window.__drive.set(null), true)');
  await take('controller-left', 'tillerLeft');
  await take('controller-right', 'tillerRight');
  // With a Sherman's controls the tillers only brake: pushed forwards they stay against their stop (1 November 2026).
  handTo('controller-left', handle('tillerLeft', 20));
  handTo('controller-right', handle('tillerRight', 20));
  await sleep(700);
  await settle();
  const pushedTillers = station();
  check(
    'With Stick shift the tillers rest against a forward stop: pushed forwards they stay upright and ask nothing',
    pushedTillers.heldBy.tillerLeft === 'left' &&
      pushedTillers.heldBy.tillerRight === 'right' &&
      pushedTillers.angles.tillerLeft < 0.5 &&
      pushedTillers.angles.tillerRight < 0.5 &&
      pushedTillers.left === 0 &&
      pushedTillers.right === 0,
    `held by ${pushedTillers.heldBy.tillerLeft} and ${pushedTillers.heldBy.tillerRight}, at ${pushedTillers.angles.tillerLeft.toFixed(1)}° and ${pushedTillers.angles.tillerRight.toFixed(1)}°, asking ${pushedTillers.left} and ${pushedTillers.right}`,
  );
  handTo('controller-left', handle('tillerLeft', 0));
  handTo('controller-right', handle('tillerRight', 0));
  await sleep(500);
  trigger('controller-right', 1);
  const onTiller = await waitFor(
    'the accelerator from the hand on the tiller',
    () => {
      const c = controls();
      return c.accel > 0.9 && c;
    },
    3000,
  ).catch(() => controls());
  trigger('controller-right', 0);
  // Holding the tillers, the right stick flicked forwards changes up a gear, and B changes down (John's Rift play-test,
  // 15 November 2026: the Rift's stick changed no gears, A and B did; A and B now work with the tillers held too).
  // Held for two and a half of the slowest recent frames (at least 0.3 s): a shorter push is never seen.
  const hold = () => sleep(Math.max(300, 2.5 * slowestFrameMs()));
  const stickY = (y) =>
    iwsdk(['xr', 'set-gamepad-state'], {
      device: 'controller-right',
      axes: [
        { index: 0, value: 0 },
        { index: 1, value: y },
      ],
    });
  const before = station().gear;
  stickY(-1);
  await hold();
  stickY(0);
  const flicked = await waitFor(
    'the flick to change up',
    () => {
      const s = station();
      return s.gear === before + 1 && s;
    },
    3000,
    100,
  ).catch(() => station());
  iwsdk(['xr', 'set-gamepad-state'], { device: 'controller-right', buttons: [{ index: 4, value: 1 }] });
  await hold();
  iwsdk(['xr', 'set-gamepad-state'], { device: 'controller-right', buttons: [{ index: 4, value: 0 }] });
  const pressedB = await waitFor(
    'B to change down',
    () => {
      const s = station();
      return s.gear === before && s;
    },
    3000,
    100,
  ).catch(() => station());
  check(
    'Holding the tillers, the right stick flicked forwards changes up a gear and B changes down',
    flicked.gear === before + 1 && pressedB.gear === before && pressedB.heldBy.tillerRight === 'right',
    `lever in ${before}, after the flick ${flicked.gear}, after B ${pressedB.gear}, right tiller held by ${pressedB.heldBy.tillerRight}`,
  );
  squeeze('controller-right', 0);
  await waitFor('the right hand off its tiller', () => station().heldBy.tillerRight === null, 3000, 100).catch(() => null);
  iwsdk(['xr', 'animate-to'], { device: 'controller-right', position: toOrigin(on(starter, 0.25)), duration: 0.3 });
  await sleep(500);
  trigger('controller-right', 1);
  await sleep(500);
  const offTiller = controls();
  trigger('controller-right', 0);
  squeeze('controller-left', 0);
  // Its ray down at the floor, so the trigger pulled with the menu open clicks none of the menu's buttons
  // (Practice → Range run → Start once lay in its path: it closed the menu, so later steps' menu presses opened it when they meant to close it).
  const below = on(starter, 0.25);
  iwsdk(['xr', 'look-at'], { device: 'controller-right', target: toOrigin([below[0], below[1] - 1, below[2]]) });
  await menuButtonPress();
  trigger('controller-right', 1);
  await sleep(500);
  const menuOpen = controls();
  trigger('controller-right', 0);
  await menuButtonPress();
  check(
    'The right trigger works the accelerator from the hand on a tiller, not from a hand off it or with the menu open',
    onTiller.accel > 0.9 && offTiller.accel === 0 && menuOpen.accel === 0,
    `on the tiller ${onTiller.accel.toFixed(2)}, off it (the other on its tiller) ${offTiller.accel.toFixed(2)}, menu open ${menuOpen.accel.toFixed(2)}`,
  );
  iwsdk(['xr', 'set-device-state'], {});
  await sleep(300);

  // The gear indicator, and the hand throttle driving with the accelerator let go.
  const shows = station();
  check(
    'The gear indicator shows the gear engaged',
    shows.readout === String(tank().gear) && shows.readout === '2',
    `indicator "${shows.readout}" in gear ${tank().gear}`,
  );
  evalInApp('(window.__drive.place(0, 0, 0), true)');
  await take('controller-left', 'throttle');
  handTo('controller-left', handle('throttle', 20));
  await sleep(600);
  squeeze('controller-left', 0);
  const cruising = await waitFor(
    'the tank to cruise on the hand throttle',
    () => {
      const t = tank();
      return t.speed > 1.2 && t.rpm > 1500 && t;
    },
    15000,
  ).catch(() => tank());
  check(
    'The hand throttle half open drives the tank in 2nd with the accelerator let go',
    cruising.speed > 1.2 && controls().accel === 0 && cruising.rpm > 1500,
    `${cruising.speed.toFixed(1)} m/s at ${cruising.rpm.toFixed(0)} rpm, accelerator ${controls().accel}`,
  );

  // Stick shift: from 3rd at speed, 2nd is refused with a grind, the box stays in 3rd and the lever goes back.
  iwsdk(['xr', 'set-device-state'], {});
  await sleep(300);
  evalInApp('(window.__drive.set({ gear: 3, accel: 1 }), true)');
  await waitFor(
    '3rd at speed',
    () => {
      const t = tank();
      return t.gear === 3 && t.speed > 3.2 && t;
    },
    15000,
  ).catch(() => null);
  const ground = station().grinds;
  evalInApp('(window.__drive.set({ gear: 2, accel: 1 }), window.__drive.set(null), true)');
  const refused = await waitFor(
    'the change down refused',
    () => {
      const s = station();
      const t = tank();
      return s.grinds > ground && { s, t };
    },
    3000,
  ).catch(() => ({ s: station(), t: tank() }));
  await sleep(500);
  const after = { s: station(), t: tank() };
  check(
    'With Stick shift a change down too low for the speed grinds: the box stays in 3rd, the indicator says 3 and the lever goes back',
    refused.s.grinds > ground && after.t.gear === 3 && after.s.gear === 3 && after.s.readout === '3',
    `${after.s.grinds - ground} grind(s), box in ${after.t.gear}, lever in ${after.s.gear}, indicator "${after.s.readout}"`,
  );
  await take('controller-left', 'throttle');
  handTo('controller-left', handle('throttle', 0));
  await sleep(600);
  squeeze('controller-left', 0);
  evalInApp('(window.__gameMenu.click("row-gearbox-0"), window.__drive.set(null), window.__drive.place(0, 0, 0), true)');
  iwsdk(['xr', 'set-device-state'], {});
  await sleep(300);
}

/**
 * 6e-clutch. Changing down with the clutch (John's note, 15 December 2026,
 *     docs/gearbox.md): on Clutch, rolling at over 7 km/h in 2nd, with the
 *     clutch held 1st goes in without a grind; let out, the gears crunch,
 *     the box jumps out of gear and the sign says to put the clutch in and
 *     slow down; clutch back in, 1st goes in again.
 */
async function theClutchDownshift() {
  const tank = () => evalInApp('window.__drive.state()');
  const grinds = () => evalInApp('window.__driverStation.state().grinds');
  const set = (gear, clutch, accel) =>
    evalInApp(`(window.__drive.set({ mode: 'clutch', gear: ${gear}, clutch: ${clutch}, accel: ${accel} }), true)`);
  evalInApp("(window.__drive.place(0, 0, 0), window.__drive.engine('start'), true)");
  set(2, 1, 0);
  await waitFor('2nd to go in with the clutch', () => tank().gear === 2, 5000).catch(() => null);
  set(2, 0, 1);
  await waitFor(
    '2nd to pull up to speed',
    () => {
      const t = tank();
      return t.speed > 2 && t;
    },
    15000,
  ).catch(() => null);
  const before = grinds();
  set(1, 1, 0);
  const first = await waitFor(
    '1st to go in with the clutch held',
    () => {
      const t = tank();
      return t.gear === 1 && t;
    },
    5000,
  ).catch(() => tank());
  const ground = grinds() - before;
  // Let out at once, while it still rolls too fast for 1st.
  set(1, 0, 0);
  check(
    'With the Clutch held, 1st goes in at speed without a grind',
    first.gear === 1 && ground === 0 && first.speed > 1,
    `gear ${first.gear} at ${first.speed.toFixed(2)} m/s, ${ground} grind(s)`,
  );
  const crunched = await waitFor(
    'the crunch as the clutch comes out',
    () => {
      const t = { ...tank(), sign: evalInApp('window.__drive.sign') };
      return t.grinding && t;
    },
    5000,
  ).catch(() => ({ ...tank(), sign: evalInApp('window.__drive.sign') }));
  check(
    'Let out too fast for 1st, the gears crunch and it jumps out of gear, the sign saying clutch in and slow down',
    crunched.grinding && crunched.gear === 0 && crunched.sign.includes('clutch in and slow down'),
    `grinding ${crunched.grinding}, gear ${crunched.gear} at ${crunched.speed.toFixed(2)} m/s, sign "${crunched.sign}"`,
  );
  set(1, 1, 0);
  const again = await waitFor(
    '1st back in with the clutch',
    () => {
      const t = tank();
      return t.gear === 1 && !t.grinding && t;
    },
    5000,
  ).catch(() => tank());
  check('Clutch back in, 1st goes in again', again.gear === 1 && !again.grinding, `gear ${again.gear}, grinding ${again.grinding}`);
  set(0, 1, 0);
  evalInApp('(window.__drive.set(null), window.__drive.place(0, 0, 0), true)');
  await sleep(300);
}

/**
 * 6d'. Starting the engine (F1.17): the tank begins with its engine
 *     stopped, the oil and generator lamps lit and the voltmeter on the
 *     battery's 24 V; held in, the starter cranks it (the voltmeter
 *     dipping) and it catches, the lamps going out and the voltmeter
 *     reading 28 V; the gunner's power traverse has nothing while it is off.
 */
async function startingTheEngine() {
  // One evaluation, so the voltmeter is read in the same frame as the engine's state: on a slow runner the engine can
  // catch between two evaluations, and a crank seen in one would meet the generator's 28 V in the next.
  const engine = () =>
    evalInApp(`(() => {
    const { running, cranking, rpm, power, stalls } = window.__drive.state();
    return { running, cranking, rpm, power, stalls, box: window.__driverStation.engine(), volts: window.__driverStation.gauges().volts, zones: window.__driverStation.zones().at };
  })()`);
  const off = engine();
  check(
    'The tank starts with its engine stopped: the oil and generator lamps lit, the voltmeter at 24 V',
    !off.running && off.rpm < 50 && off.box.lamps.oil && off.box.lamps.generator && Math.abs(off.volts - 24) < 0.5,
    `running ${off.running}, ${off.rpm.toFixed(0)} rpm, lamps ${JSON.stringify(off.box.lamps)}, ${off.volts} V`,
  );
  iwsdk(['xr', 'look-at'], {
    device: 'headset',
    target: toOrigin(evalInApp('window.__mechanisms.handle(window.__driverStation.engine().names.starter, 1)')),
  });
  await sleep(300);
  iwsdk(['browser', 'screenshot', '--output-file', 'artifacts/xr-engine-off.png'], {});
  let cranked = null;
  const caught = await holdEngineButton(
    'starter',
    () => {
      const e = engine();
      if (e.cranking && cranked === null) cranked = e;
      return e.running && e;
    },
    'the engine to catch',
  );
  check(
    'Held in by a squeeze, the starter cranks the engine (the voltmeter dipping) and it catches',
    cranked !== null && cranked.volts < 24 && caught !== null && caught.running,
    `cranking at ${cranked?.rpm.toFixed(0)} rpm and ${cranked?.volts} V, then ${caught ? `running at ${caught.rpm.toFixed(0)} rpm` : 'never caught'}`,
  );
  const running = await waitFor(
    'the lamps out and the voltmeter up',
    () => {
      const e = engine();
      return !e.box.lamps.oil && !e.box.lamps.generator && e.volts > 27 && e;
    },
    4000,
  ).catch(() => engine());
  check(
    "Running, the lamps go out and the voltmeter reads the generator's 28 V",
    running.running && !running.box.lamps.oil && running.volts > 27,
    `lamps ${JSON.stringify(running.box.lamps)}, ${running.volts.toFixed(1)} V`,
  );
  // The gauges' coloured bands (docs/gauge-zones.md): stopped, the oil in the red and the voltmeter on the battery's amber;
  // running (once the revs have risen to idle), both green.
  const banded = await waitFor(
    'the oil and volts bands green',
    () => {
      const e = engine();
      return e.zones.oil === 'normal' && e.zones.volts === 'normal' && e;
    },
    3000,
  ).catch(() => engine());
  check(
    'The bands say what the readings mean: oil red and volts amber stopped, both green running',
    off.zones.oil === 'danger' && off.zones.volts === 'caution' && banded.zones.oil === 'normal' && banded.zones.volts === 'normal',
    `stopped oil ${off.zones.oil}, volts ${off.zones.volts}; running (${banded.rpm.toFixed(0)} rpm) oil ${banded.zones.oil}, volts ${banded.zones.volts}`,
  );
  iwsdk(['xr', 'set-device-state'], {});
  await sleep(300);
}

async function drivingTheTank() {
  const state = () => evalInApp('window.__drive.state()');
  const thumbstick = (device, x, y) =>
    iwsdk(['xr', 'set-gamepad-state'], {
      device,
      axes: [
        { index: 0, value: x },
        { index: 1, value: y },
      ],
    });
  const sticks = (left, right) => {
    thumbstick('controller-left', 0, -left);
    thumbstick('controller-right', 0, -right);
  };
  iwsdk(['xr', 'set-device-state'], {});
  await sleep(300);
  await menuButtonPress();
  await practice('drive');
  const seated = await waitFor(
    "the driver's seat and the sign",
    () => {
      const s = evalInApp('({ seat: window.__seats.mine, sign: window.__drive.sign, driver: window.__drive.driver() })');
      return s.seat === 'driver' && s.sign.startsWith('Start the engine') && s;
    },
    5000,
  ).catch(() => evalInApp('({ seat: window.__seats.mine, sign: window.__drive.sign, driver: window.__drive.driver() })'));
  check(
    "Practice → Drive the tank puts the player in the driver's seat with a sign saying how to start the engine (F1.17)",
    seated.seat === 'driver' && seated.driver === 'me' && seated.sign.startsWith('Start the engine'),
    `seat ${seated.seat}, sign "${seated.sign}"`,
  );
  evalInApp('(window.__drive.reset(), true)');
  await startingTheEngine();

  sticks(1, 1);
  const moving = await waitFor(
    'the tank to get going',
    () => {
      const s = state();
      return s.speed > 1.5 && s;
    },
    10000,
  ).catch(() => state());
  const placed = evalInApp(`(() => {
    const s = window.__drive.state();
    const w = (v) => v - ${DRIVE.tile} * Math.round(v / ${DRIVE.tile});
    const f = [-Math.sin(s.heading), -Math.cos(s.heading)];
    return {
      floor: window.__drive.drawnAt(w(s.x), s.y, w(s.z)),
      ahead: window.__drive.drawnAt(w(s.x) + 10 * f[0], s.y, w(s.z) + 10 * f[1]),
      alpha: window.__drive.vignetteAlpha,
      range: window.__range.drawnRange(0),
    };
  })()`);
  iwsdk(['browser', 'screenshot', '--output-file', 'artifacts/xr-drive.png'], {});
  check(
    'Both sticks forwards drive the tank straight ahead and the ground moves round the hull',
    moving.speed > 1.5 &&
      moving.z < -0.5 &&
      Math.abs(moving.yawRate) < 1e-3 &&
      Math.hypot(...placed.floor) < 0.01 &&
      Math.abs(placed.ahead[0]) < 0.05 &&
      Math.abs(placed.ahead[2] + 10) < 0.1,
    `${moving.speed.toFixed(1)} m/s at ${moving.rpm.toFixed(0)} rpm after ${moving.odometer.toFixed(1)} m, the tank's spot drawn at ${fmt(placed.floor)}, 10 m ahead at ${fmt(placed.ahead)}`,
  );
  check(
    "The vignette darkens as the tank pulls away, and the range's 100 m target comes nearer as it drives at it",
    placed.alpha > 0.1 && placed.range < 100 - moving.odometer + 1,
    `alpha ${placed.alpha.toFixed(2)}, the 100 m target drawn ${placed.range.toFixed(1)} m away after ${moving.odometer.toFixed(1)} m`,
  );

  sticks(1, 0);
  const turning = await waitFor(
    'the tank to turn right',
    () => {
      const s = state();
      return s.yawRate < -0.1 && s;
    },
    6000,
  ).catch(() => state());
  check(
    'One stick forwards turns the tank the other way',
    turning.yawRate < -0.1 && turning.leftTrack > turning.rightTrack,
    `turning ${((turning.yawRate * 180) / Math.PI).toFixed(1)}°/s, tracks ${turning.leftTrack.toFixed(2)} and ${turning.rightTrack.toFixed(2)} m/s`,
  );
  sticks(0, 0);
  const stopped = await waitFor(
    'the tank to stop',
    () => {
      const s = state();
      return Math.abs(s.speed) < 0.01 && Math.abs(s.yawRate) < 0.01 && s;
    },
    10000,
  ).catch(() => state());
  check('Letting go of the sticks stops the tank', Math.abs(stopped.speed) < 0.01, `${stopped.speed.toFixed(2)} m/s`);

  // The automatic box (F1.16, the default) changes up by itself as the tank speeds up. From the start, facing up the road:
  // on a slow runner the turn above can go on long enough to leave the tank facing something that holds it still.
  evalInApp('(window.__drive.place(0, 0, 0), true)');
  await sleep(300);
  sticks(1, 1);
  const upshifted = await waitFor(
    'the automatic box to change up',
    () => {
      const s = state();
      return s.gear >= 3 && s;
    },
    15000,
  ).catch(() => state());
  check(
    'With the automatic box the tank changes up by itself as it speeds up',
    upshifted.gear >= 3 && !upshifted.grinding,
    `${upshifted.speed.toFixed(1)} m/s in gear ${upshifted.gear} at ${upshifted.rpm.toFixed(0)} rpm at ${upshifted.x.toFixed(1)}, ${upshifted.z.toFixed(1)} heading ${((upshifted.heading * 180) / Math.PI).toFixed(0)}°, sign "${evalInApp('window.__drive.sign')}", controls ${JSON.stringify(evalInApp('window.__drive.controls()'))}`,
  );
  sticks(0, 0);
  await waitFor('the tank to stop again', () => Math.abs(state().speed) < 0.01, 15000).catch(() => null);

  // The Clutch (menu → Tank → Gearbox): A changes up; without the clutch (the left trigger) the gears grind; with it the
  // gear goes in; the right trigger is the accelerator; the sticks pulled back brake.
  // Each change held for two and a half of the slowest recent frames (at least 0.3 s): a shorter press is never seen.
  const button = async (device, index, value) => {
    iwsdk(['xr', 'set-gamepad-state'], { device, buttons: [{ index, value }] });
    await sleep(Math.max(300, 2.5 * slowestFrameMs()));
  };
  // The CLI counts the gamepad's buttons without the empty slot: 3 is A (4 is B, as bButton presses).
  const pressA = async () => {
    await button('controller-right', 3, 1);
    await button('controller-right', 3, 0);
  };
  // Back at the start first: on a slow runner the drive so far can end up near the wall 70 m up, which would hold
  // the tank still when it pulls away.
  evalInApp('(window.__drive.place(0, 0, 0), true)');
  await menuButtonPress();
  await menuClick('row-gearbox-2');
  await menuButtonPress();
  await pressA();
  const grinding = await waitFor(
    'the gears to grind',
    () => {
      const s = { ...state(), sign: evalInApp('window.__drive.sign'), lever: evalInApp('window.__driverStation.state().gear') };
      return s.grinding && s;
    },
    5000,
  ).catch(() => ({ ...state(), sign: evalInApp('window.__drive.sign'), lever: evalInApp('window.__driverStation.state().gear') }));
  check(
    'With the Clutch, A moves the gear lever into 1st, and without the clutch it grinds: out of gear, with a sign',
    grinding.grinding && grinding.gear === 0 && grinding.lever === 1 && grinding.sign.startsWith('Gears grinding'),
    `lever in ${grinding.lever}, gear ${grinding.gear}, sign "${grinding.sign}"`,
  );
  await button('controller-left', 0, 1);
  await waitFor('1st to go in', () => state().gear === 1, 5000).catch(() => null);
  await pressA();
  const second = await waitFor(
    '2nd to go in',
    () => {
      const s = state();
      return s.gear === 2 && s;
    },
    5000,
  ).catch(() => state());
  check('Holding the clutch, the gear goes in and A changes up', second.gear === 2 && !second.grinding, `gear ${second.gear}`);
  await button('controller-right', 0, 1);
  await button('controller-left', 0, 0);
  const pulling = await waitFor(
    'the accelerator to pull away',
    () => {
      const s = state();
      return s.speed > 1 && s;
    },
    8000,
  ).catch(() => state());
  check(
    'Letting out the clutch with the right trigger (the accelerator) down pulls away in 2nd',
    pulling.speed > 1 && pulling.gear === 2,
    `${pulling.speed.toFixed(2)} m/s in gear ${pulling.gear} at ${pulling.rpm.toFixed(0)} rpm${pulling.bogging ? ', bogging' : ''}, controls ${JSON.stringify(evalInApp('window.__drive.controls()'))}`,
  );
  await button('controller-right', 0, 0);
  sticks(-1, -1);
  const braked = await waitFor(
    'the brakes to stop the tank',
    () => {
      const s = state();
      return Math.abs(s.speed) < 0.01 && s;
    },
    8000,
  ).catch(() => state());
  check('Both sticks pulled back brake it to a stop', Math.abs(braked.speed) < 0.01, `${braked.speed.toFixed(2)} m/s`);
  sticks(0, 0);
  // Stopped in 2nd with the clutch out, the engine labours and stalls (F1.17); with the clutch held the starter restarts it.
  const stalled = await waitFor(
    'the engine to stall',
    () => {
      const s = { ...state(), sign: evalInApp('window.__drive.sign') };
      return !s.running && s;
    },
    8000,
  ).catch(() => ({ ...state(), sign: evalInApp('window.__drive.sign') }));
  check(
    'Stopped in gear with the clutch out, the engine stalls, with a sign saying why',
    !stalled.running && stalled.stallCause === 'bog' && stalled.sign.startsWith('Engine stalled'),
    `running ${stalled.running}, cause ${stalled.stallCause}, ${stalled.stalls} stall(s), sign "${stalled.sign}"`,
  );
  iwsdk(['xr', 'set-gamepad-state'], { device: 'controller-left', buttons: [{ index: 0, value: 1 }] });
  const restarted = await holdEngineButton(
    'starter',
    () => {
      const s = state();
      return s.running && s;
    },
    'the engine to restart',
  );
  check(
    'With the clutch held, the starter restarts it in gear',
    restarted !== null && restarted.gear === 2,
    `${restarted ? `running in gear ${restarted.gear}` : 'not running'}`,
  );
  await menuButtonPress();
  // The menu's Driving line ticks on only while the menu is open.
  await sleep(700);
  const status = evalInApp('window.__gameMenu.text("menu-drive-status")');
  check("The menu's Driving line says the gear", status.includes('2nd gear'), `"${status}"`);
  await menuClick('row-gearbox-0');
  await menuButtonPress();
  iwsdk(['xr', 'set-gamepad-state'], { device: 'controller-left', buttons: [{ index: 0, value: 0 }] });

  // Into the boulder: the tank stops against it, never in it.
  const [rx, rz, rr] = DRIVE.rock;
  const stopAt = rz + rr - DRIVE.front;
  evalInApp(`(window.__drive.place(${rx}, ${stopAt + 6}, 0), true)`);
  sticks(1, 1);
  const bumped = await waitFor(
    'the tank to stop at the boulder',
    () => {
      const s = state();
      return s.touching && Math.abs(s.speed) < 0.1 && s;
    },
    15000,
  ).catch(() => state());
  sticks(0, 0);
  check(
    'Driven at the boulder, the tank stops against it without going in',
    bumped.touching && Math.abs(bumped.speed) < 0.1 && bumped.z > stopAt - 0.02 && bumped.z < stopAt + 0.3,
    `stopped at z ${bumped.z.toFixed(2)} for the boulder's edge at ${stopAt.toFixed(2)}, ${bumped.speed.toFixed(2)} m/s, ${bumped.bumps} bump(s)`,
  );

  await menuButtonPress();
  await menuClick('menu-drive-reset');
  await menuButtonPress();
  const atStart = () => ({ ...state(), ranges: evalInApp('window.__range.targets().map((t, i) => window.__range.drawnRange(i))') });
  const home = await waitFor(
    'the tank back at its start',
    () => {
      const s = atStart();
      return Math.hypot(s.x, s.z) < 0.01 && Math.abs(s.ranges[0] - 100) < 3 && s;
    },
    5000,
  ).catch(() => atStart());
  check(
    'Back to start parks the tank where it began, with the three targets back at 100, 250 and 500 m, its engine stopped and cold (F1.17)',
    Math.hypot(home.x, home.z) < 0.01 &&
      home.speed === 0 &&
      [100, 250, 500].every((r, i) => Math.abs(home.ranges[i] - r) < 3) &&
      !home.running &&
      home.coolant < 20,
    `at ${home.x.toFixed(2)}, ${home.z.toFixed(2)}, targets drawn at ${home.ranges.map((r) => r.toFixed(1)).join(', ')} m, engine ${home.running ? 'running' : 'off'} at ${home.coolant.toFixed(0)} °C`,
  );
  // The rest of the test drives: start it again as a Practice shortcut does.
  evalInApp("(window.__drive.engine('start'), true)");
  iwsdk(['xr', 'set-device-state'], {});
}

/**
 * 6h. The test range (F1.7): the three targets stand out at 100, 250 and
 *     500 m with a marker every 100 m up the road, the fog is on with the
 *     range's numbers and turns off and on from the menu's settings, and
 *     Practice → Test range → Up the range parks the tank 200 m up the road
 *     facing the far target, with the gun target the nearest and the menu
 *     naming it.
 */
async function theTestRange() {
  const range = () =>
    evalInApp(
      '({ targets: window.__range.targets(), markers: window.__range.markers(), fog: window.__range.fog(), tank: window.__range.tank() })',
    );
  iwsdk(['xr', 'set-device-state'], {});
  evalInApp('(window.__drive.reset(), true)');
  const laid = await waitFor(
    'the range laid out round the parked tank',
    () => {
      const r = range();
      return Math.hypot(r.tank.x, r.tank.z) < 0.5 && r;
    },
    5000,
  ).catch(() => range());
  check(
    'The range stands three targets at 100, 250 and 500 m, with a marker every 100 m up the road',
    laid.targets.map((t) => t.range).join() === '100,250,500' &&
      laid.markers.join() === '100,200,300,400,500,600' &&
      laid.tank.nearest === 0 &&
      Math.abs(laid.tank.distance - 100) < 12,
    `targets ${laid.targets.map((t) => `${t.kind} at ${t.range} m`).join(', ')}; nearest ${Math.round(laid.tank.distance)} m away; markers ${laid.markers.join(', ')} m`,
  );
  // The map framework (F5.12, docs/map-framework.md): the page starts on the training area, today's world.
  const map = evalInApp('window.__map.state()');
  check(
    'The crew is on the training area, the repeating map with the range (the biathlon has its own map since F5.13)',
    map.id === 'training' &&
      map.repeats &&
      map.size === 800 &&
      map.fixtures.join() === 'range' &&
      map.obstacles > 50 &&
      map.maps.includes('training') &&
      map.maps.includes('biathlon'),
    `${map.name} (${map.id}), ${map.size} m ${map.repeats ? 'repeating' : 'finite'}, ${map.fixtures.join(' and ')}, ${map.obstacles} obstacles; maps ${map.maps.join(', ')}`,
  );
  check(
    "The fog is on, thick enough to hide the ground's drawn edge and thin enough to leave the 500 m target clear",
    laid.fog.on && laid.fog.at500 < 0.25 && laid.fog.far < 800 && laid.fog.limit > 650 && laid.fog.limit < 750,
    `fog ${laid.fog.near}–${laid.fog.far} m, ${(laid.fog.at500 * 100).toFixed(0)}% of the 500 m target, seen to about ${Math.round(laid.fog.limit)} m`,
  );

  // Look down the range from the gunner's seat and photograph it.
  evalInApp("(window.__seats.ask('gunner'), true)");
  await sleep(600);
  iwsdk(['browser', 'screenshot', '--output-file', 'artifacts/xr-range.png'], {});

  // The fog is a live setting: off and on again from the menu.
  await menuButtonPress();
  await menuClick('row-fog-1');
  const fogOff = await waitFor(
    'the fog off',
    () => {
      const f = evalInApp('window.__range.fog()');
      return !f.on && f;
    },
    5000,
  ).catch(() => evalInApp('window.__range.fog()'));
  iwsdk(['browser', 'screenshot', '--output-file', 'artifacts/xr-range-clear.png'], {});
  check("The menu's Range fog setting clears the air at once", fogOff.on === false, `fog ${fogOff.on ? 'on' : 'off'}`);
  await menuClick('row-fog-0');
  await waitFor('the fog back on', () => evalInApp('window.__range.fog().on'), 5000).catch(() => null);

  // The sun and the blob shadows (docs/sun.md): on at the start, a blob under the crew's tank; the menu turns each off and on.
  const sun = () => evalInApp('window.__sun.state()');
  const sunFirst = await waitFor('the sun up', () => (sun().drawn.own === 1 ? sun() : null), 5000).catch(() => sun());
  await menuClick('row-sun-1');
  const sunOff = await waitFor('the sun off', () => (sun().intensity === 0 ? sun() : null), 5000).catch(() => sun());
  await menuClick('row-sun-0');
  await menuClick('row-blobs-1');
  const blobsOff = await waitFor('the blobs off', () => (sun().count === 0 ? sun() : null), 5000).catch(() => sun());
  await menuClick('row-blobs-0');
  const sunOn = await waitFor('the sun and blobs back', () => (sun().intensity > 0 && sun().count > 0 ? sun() : null), 5000).catch(() =>
    sun(),
  );
  check(
    "The sun shines with the sky turned down beside it and a blob under the tank, and the menu's Sun and Ground shadows turn them off and on",
    sunFirst.sun &&
      sunFirst.intensity > 0 &&
      sunFirst.sky < 1 &&
      sunFirst.towards[1] > 0.5 &&
      sunFirst.drawn.own === 1 &&
      sunOff.intensity === 0 &&
      sunOff.sky === 1 &&
      blobsOff.count === 0 &&
      sunOn.intensity === sunFirst.intensity &&
      sunOn.sky === sunFirst.sky &&
      sunOn.count > 0,
    JSON.stringify({
      first: sunFirst,
      off: { intensity: sunOff.intensity, sky: sunOff.sky },
      blobsOff: blobsOff.count,
      on: { intensity: sunOn.intensity, sky: sunOn.sky, count: sunOn.count },
    }),
  );

  // Tone mapping and the battle effects (F6.2, docs/effects.md): Filmic at the start, the menu switches it off and back;
  // a gun's blast, a strike and a moving tank lay puffs, drawn in one instanced mesh; Dust and smoke off clears them.
  const toneNow = () => evalInApp('window.__tone.state()');
  const effectsNow = () => evalInApp('window.__effects.state()');
  const toneFirst = toneNow();
  await menuClick('row-tone-0');
  const toneOff = await waitFor('no tone mapping', () => (toneNow().mapping === 0 ? toneNow() : null), 5000).catch(() => toneNow());
  await menuClick('row-tone-2');
  const toneBack = await waitFor('filmic again', () => (toneNow().tone === 'filmic' ? toneNow() : null), 5000).catch(() => toneNow());
  evalInApp(`(() => {
    const t = window.__drive.state();
    window.__effects.fire(t.x, t.y + 1.8, t.z - 6, t.heading);
    window.__effects.strike(t.x + 5, t.y - 0.55, t.z - 40, 'he');
    let k = 0;
    const timer = setInterval(() => {
      k++;
      window.__effects.follow(5, t.x + 12, t.z - k * 0.1, 0);
      if (k > 60) clearInterval(timer);
    }, 20);
    return true;
  })()`);
  const puffsLaid = await waitFor(
    'puffs laid and drawn',
    () => {
      const e = effectsNow();
      return e.laid.dust > 0 && e.drawn > 0 && e;
    },
    8000,
  ).catch(() => effectsNow());
  iwsdk(['browser', 'screenshot', '--output-file', 'artifacts/xr-effects.png'], {});
  await menuClick('row-effects-1');
  const effectsOff = await waitFor('effects off', () => (effectsNow().count === 0 && !effectsNow().on ? effectsNow() : null), 5000).catch(
    () => effectsNow(),
  );
  await menuClick('row-effects-0');
  check(
    "Filmic tone mapping at the start and the menu's Tone mapping switches it; a gun's blast, a strike and a moving tank lay puffs, and Dust and smoke off clears them",
    toneFirst.tone === 'filmic' &&
      toneFirst.mapping === 4 &&
      toneOff.mapping === 0 &&
      toneBack.mapping === 4 &&
      puffsLaid.laid.muzzle > 0 &&
      puffsLaid.laid.black > 0 &&
      puffsLaid.laid.dust > 0 &&
      puffsLaid.drawn > 0 &&
      effectsOff.count === 0 &&
      effectsOff.drawn === 0,
    JSON.stringify({
      toneFirst,
      toneOff: toneOff.mapping,
      toneBack: toneBack.mapping,
      laid: puffsLaid.laid,
      drawn: puffsLaid.drawn,
      off: effectsOff.count,
    }),
  );

  // The weather (docs/weather.md): clear at the start; Dev menu → Practice → Weather → Night closes the fog in, puts the
  // moon up, dims the cabin's daylight and lights the reticle; Clear puts it all back.
  const weather = () =>
    evalInApp(
      '({ w: window.__weather.state(), fog: window.__range.fog(), sun: window.__sun.state(), cabin: window.__interior.state().look })',
    );
  const dayFirst = weather();
  await menuClick('row-weather-5');
  const night = await waitFor('night', () => (weather().w.now === 'night' && weather().sun.intensity < 1 ? weather() : null), 5000).catch(
    () => weather(),
  );
  await sleep(400);
  iwsdk(['browser', 'screenshot', '--output-file', 'artifacts/xr-night.png'], {});
  await menuClick('row-weather-1');
  const dayAgain = await waitFor(
    'clear again',
    () => (weather().w.now === 'clear' && weather().fog.far > 700 ? weather() : null),
    5000,
  ).catch(() => weather());
  check(
    "Dev menu → Practice → Weather → Night closes the fog in, puts a dim moon up, dims the cabin's daylight and lights the reticle; Clear puts the day back",
    dayFirst.w.now === 'clear' &&
      night.w.now === 'night' &&
      night.fog.far < 300 &&
      night.fog.limit < 250 &&
      night.sun.intensity < dayFirst.sun.intensity &&
      night.sun.sky < dayFirst.sun.sky &&
      night.cabin.daylight < 0.2 &&
      night.w.ink[0] > 0.5 &&
      dayAgain.w.now === 'clear' &&
      dayAgain.fog.far === dayFirst.fog.far &&
      dayAgain.sun.intensity === dayFirst.sun.intensity &&
      dayAgain.cabin.daylight === 1 &&
      dayAgain.w.ink[0] < 0.05,
    JSON.stringify({
      first: { fog: dayFirst.fog.far, sun: dayFirst.sun.intensity },
      night: {
        fog: night.fog.far,
        limit: night.fog.limit,
        sun: night.sun.intensity,
        sky: night.sun.sky,
        daylight: night.cabin.daylight,
        ink: night.w.ink,
      },
      again: { now: dayAgain.w.now, fog: dayAgain.fog.far, sun: dayAgain.sun.intensity, daylight: dayAgain.cabin.daylight },
    }),
  );

  // The cabin's look (docs/interior.md): the hatches start shut; open both from the menu, then shut them again.
  const interior = () => evalInApp('window.__interior.state()');
  const shutFirst = interior();
  await menuClick('row-hatches-0');
  const opened = await waitFor(
    'the hatches open',
    () => {
      const s = interior();
      return s.lids.driver && s.lids.gunner && s;
    },
    5000,
  ).catch(() => interior());
  await menuClick('row-hatches-3');
  const shut = await waitFor(
    'the hatches shut',
    () => {
      const s = interior();
      return !s.lids.driver && !s.lids.gunner && s;
    },
    5000,
  ).catch(() => interior());
  check(
    "The hatches start shut, and the menu's Open hatches opens both lids to let the daylight in, and shuts them again",
    !shutFirst.lids.driver &&
      !shutFirst.lids.gunner &&
      opened.lids.driver &&
      opened.lids.gunner &&
      opened.look.driverHatch &&
      opened.look.gunnerHatch &&
      !shut.lids.driver &&
      !shut.lids.gunner &&
      !shut.look.driverHatch &&
      !shut.look.gunnerHatch,
    `first ${JSON.stringify(shutFirst.lids)}, opened ${JSON.stringify(opened.lids)}, shut ${JSON.stringify(shut.lids)}`,
  );

  // The cabin's baked shading (docs/cabin-bake.md): the shipped bake fits both meshes; the menu's row turns it off and on.
  const bake = () => evalInApp('window.__cabinBake.state()');
  const baked = await waitFor('the bake applied', () => (bake().applied.length === 2 ? bake() : null), 10000).catch(() => bake());
  await menuClick('row-bake-1');
  const bakeOff = await waitFor('the baked shading off', () => (!bake().on ? bake() : null), 5000).catch(() => bake());
  await menuClick('row-bake-0');
  const bakeOn = await waitFor('the baked shading on', () => (bake().on ? bake() : null), 5000).catch(() => bake());
  check(
    "The cabin's bake fits the hull and the turret, and the menu's Baked shading turns it off and on",
    baked.loaded &&
      baked.applied.includes('Hull') &&
      baked.applied.includes('Turret') &&
      baked.stale.length === 0 &&
      !bakeOff.on &&
      bakeOn.on,
    JSON.stringify({
      applied: baked.applied,
      stale: baked.stale,
      missing: baked.missing,
      triangles: baked.triangles,
      off: bakeOff.on,
      on: bakeOn.on,
    }),
  );

  // Practice → Up the range: parked 200 m up the road facing the far target.
  await practice('upTheRange');
  const up = await waitFor(
    'the tank parked up the range',
    () => {
      const r = range();
      return r.tank.nearest === 1 && Math.abs(r.tank.distance - 51) < 10 && r;
    },
    8000,
  ).catch(() => range());
  const facing = evalInApp('window.__drive.state()');
  const toTarget = [up.targets[2].x - up.tank.x, up.targets[2].z - up.tank.z];
  const forward = [-Math.sin(facing.heading), -Math.cos(facing.heading)];
  const length = Math.hypot(...toTarget);
  const aligned = (forward[0] * toTarget[0] + forward[1] * toTarget[1]) / length;
  await sleep(400);
  iwsdk(['browser', 'screenshot', '--output-file', 'artifacts/xr-range-up.png'], {});
  check(
    'Practice → Up the range parks the tank 200 m up the road facing the far target, the gun target nearest',
    up.tank.nearest === 1 &&
      Math.abs(up.tank.distance - 51) < 10 &&
      Math.abs(up.tank.x) < 1 &&
      aligned > 0.99 &&
      facing.speed === 0 &&
      Math.abs(length - 300) < 10,
    `parked ${Math.round(length)} m from the ${up.targets[2].range} m target and ${Math.round(up.tank.distance)} m from the ${up.targets[1].range} m one, at x ${up.tank.x.toFixed(1)}, facing the far one within ${((Math.acos(Math.min(1, aligned)) * 180) / Math.PI).toFixed(1)}°`,
  );
  // The menu's line redraws twice a second while it is open.
  await menuButtonPress();
  const status = await waitFor(
    'the range line to name the target ahead',
    () => {
      const text = evalInApp("window.__gameMenu.text('menu-range-status')");
      return text.includes(`${up.targets[1].range} m`) ? text : null;
    },
    5000,
  ).catch(() => evalInApp("window.__gameMenu.text('menu-range-status')"));
  check(
    "The menu's range line names the nearest target and how far the fog lets the crew see",
    status.includes(`${up.targets[1].range} m`) && /fog to about \d+ m/.test(status),
    `"${status}"`,
  );
  await menuButtonPress();
  evalInApp('(window.__drive.reset(), true)');
  evalInApp("(window.__seats.ask('driver'), true)");
  iwsdk(['xr', 'set-device-state'], {});
}

/**
 * 6m. Comfort and stats (F1.14): in the driver's seat, Comfort and stats →
 *     Vignette → Strong darkens the view more than Normal can while the
 *     tank pulls away, and Off leaves it clear; Bumps → Reduced makes the
 *     tank ride on reduced bumps. A range run then counts what the player
 *     does while its clock runs, on the Clutch gearbox (F1.16) so the gear
 *     lever can be taken hold of: a squeeze 14 cm wide of the gear lever
 *     takes hold of nothing and is a fumble against it, shifting without
 *     the clutch grinds, I feel queasy writes a mark with the run's
 *     time; Stop writes the run's row, and the menu and the CSV show it.
 */
async function comfortAndStats() {
  const station = () => evalInApp('window.__driverStation.state()');
  const tally = () => evalInApp('window.__stats.tally()');
  const GEAR = 1; // FUMBLE_GROUPS' 'gear', src/sim/play-stats.ts
  iwsdk(['xr', 'set-device-state'], {});
  evalInApp("(window.__seats.ask('driver'), window.__drive.set(null), window.__drive.reset(), window.__stats.clear(), true)");
  await waitFor("the driver's seat", () => station().usable, 5000).catch(() => false);
  await sleep(300);

  // The vignette's strength.
  await menuButtonPress();
  await menuClick('row-vignette-3');
  const strong = evalInApp("window.__gameMenu.selected('row-vignette-3')");
  evalInApp('(window.__drive.set({ left: 1, right: 1 }), true)');
  const dark = await waitFor(
    'the strong vignette',
    () => {
      const a = evalInApp('window.__drive.vignetteAlpha');
      return a > 0.55 && a;
    },
    6000,
  ).catch(() => evalInApp('window.__drive.vignetteAlpha'));
  check(
    'Comfort → Vignette → Strong darkens the view further than Normal can while the tank pulls away',
    strong && dark > 0.55,
    `selected ${strong}, alpha ${dark.toFixed(2)} (normal tops out at 0.5)`,
  );
  await menuClick('row-vignette-0');
  const clear = await waitFor(
    'the vignette to go',
    () => {
      const a = evalInApp('window.__drive.vignetteAlpha');
      return a < 0.01 && { a, speed: evalInApp('window.__drive.state().speed') };
    },
    4000,
  ).catch(() => ({ a: evalInApp('window.__drive.vignetteAlpha'), speed: evalInApp('window.__drive.state().speed') }));
  check(
    'Vignette → Off leaves the view clear while the tank still drives',
    clear.a < 0.01 && clear.speed > 1,
    `alpha ${clear.a.toFixed(3)} at ${clear.speed.toFixed(1)} m/s`,
  );
  await menuClick('row-vignette-2');
  // Reduced bumps.
  await menuClick('row-bumps-1');
  const bumps = await waitFor('reduced bumps', () => evalInApp('window.__drive.bumps') === 'reduced', 3000).catch(() => false);
  check(
    'Comfort → Bumps → Reduced makes the tank ride on reduced bumps',
    bumps && evalInApp("window.__gameMenu.selected('row-bumps-1')"),
    `the tank rides on ${evalInApp('window.__drive.bumps')} bumps`,
  );
  await menuButtonPress();
  evalInApp('(window.__drive.set(null), true)');

  // A range run, in the driver's seat.
  evalInApp('(window.__rangeRun.start(), true)');
  await waitFor("the run's clock to run", () => evalInApp('window.__stats.counting'), 8000).catch(() => false);
  // With the automatic box the lever can't be taken hold of (F1.16): drive on the Clutch.
  evalInApp("(window.__drive.set({ mode: 'clutch' }), true)");
  await sleep(300);
  // A squeeze 14 cm wide of the gear lever's handle: out of reach, so nothing is taken hold of.
  const handle = evalInApp("window.__driverStation.handle('gear')");
  iwsdk(['xr', 'animate-to'], { device: 'controller-right', position: toOrigin([handle[0] + 0.14, handle[1], handle[2]]), duration: 0.3 });
  await sleep(600);
  iwsdk(['xr', 'set-gamepad-state'], { device: 'controller-right', buttons: [{ index: SQUEEZE, value: 1 }] });
  const missed = await waitFor(
    'the miss counted',
    () => {
      const t = tally();
      return t.fumbles[GEAR] > 0 && t;
    },
    3000,
    100,
  ).catch(() => tally());
  const holding = evalInApp('window.__mechanisms.holding().right');
  iwsdk(['xr', 'set-gamepad-state'], { device: 'controller-right', buttons: [{ index: SQUEEZE, value: 0 }] });
  check(
    'During a run, a squeeze that misses the gear lever is a fumble against it',
    missed.fumbles[GEAR] === 1 && holding === null,
    `fumbles ${JSON.stringify(missed.fumbles)}, right hand holding ${holding}`,
  );
  // Shifting without the clutch grinds.
  evalInApp("(window.__drive.set({ mode: 'clutch', clutch: 0, gear: 2 }), true)");
  const ground = await waitFor(
    'a grind counted',
    () => {
      const t = tally();
      return t.grinds > 0 && t;
    },
    4000,
  ).catch(() => tally());
  evalInApp("(window.__drive.set({ mode: 'clutch', clutch: 1, gear: 0 }), true)");
  check('A grind during the run is counted', ground.grinds >= 1, `${ground.grinds} grinds`);
  evalInApp('(window.__drive.set(null), true)');
  // I feel queasy, from the menu.
  iwsdk(['xr', 'set-device-state'], {});
  await sleep(300);
  await menuButtonPress();
  await menuClick('menu-queasy');
  const marks = evalInApp("window.__stats.rows().filter((r) => r.kind === 'queasy')");
  const run = evalInApp('window.__rangeRun.state()');
  check(
    'I feel queasy marks the moment in the stats with the run and its clock',
    marks.length === 1 && marks[0].run === run.id && marks[0].time > 0 && marks[0].seat === 'driver',
    JSON.stringify(marks.map((m) => ({ run: m.run, time: m.time, seat: m.seat }))),
  );
  await menuClick('menu-run-stop');
  const row = await waitFor("the run's row", () => evalInApp("window.__stats.rows().find((r) => r.kind === 'run') ?? null"), 4000).catch(
    () => null,
  );
  const line = await waitFor(
    'the menu line',
    () => {
      const t = evalInApp("window.__gameMenu.text('menu-stats-status')");
      return t.startsWith('Last: run') && t;
    },
    3000,
  ).catch(() => evalInApp("window.__gameMenu.text('menu-stats-status')"));
  const csv = evalInApp('window.__stats.csv()').trim().split('\n');
  check(
    "Stopping the run writes its row: stopped, the miss, the grind, the queasy mark and time in the driver's seat",
    row !== null &&
      row.run === run.id &&
      row.result === 'stopped' &&
      row.fumbles[GEAR] === 1 &&
      row.grinds >= 1 &&
      row.queasy === 1 &&
      row.driver > 1 &&
      row.bumps === 'reduced',
    row
      ? `run ${row.run} ${row.result} at ${row.time.toFixed(1)} s, gear fumbles ${row.fumbles[GEAR]}, grinds ${row.grinds}, queasy ${row.queasy}, driver ${row.driver.toFixed(1)} s, bumps ${row.bumps}`
      : 'no row',
  );
  check(
    "The menu's stats line and the CSV show it",
    /^Last: run \d+ stopped at \d:\d\d\.\d, 0 shots, \d+ grinds?, 1 fumble \(most: gear\)/.test(line) &&
      csv[0].startsWith('kind,run,at,seat') &&
      csv.filter((l) => l.startsWith('run,')).length === 1 &&
      csv.at(-1).startsWith('visit,'),
    `"${line}"; CSV ${csv.length - 1} rows`,
  );
  await menuClick('row-bumps-0');
  await menuButtonPress();
  evalInApp('(window.__stats.clear(), window.__drive.set(null), window.__drive.reset(), true)');
  iwsdk(['xr', 'set-device-state'], {});
  await sleep(300);
}

/**
 * 6k. The range run (F1.11): Practice → Range run → Start puts the tank
 *     back at the start and counts down on a sign; the clocks in both seats
 *     say "Get ready", then the clock runs. Practice → Ready to fire → 100 m
 *     puts a solo player in the gunner's seat with the gun laid on the 100 m
 *     target and loaded; the trigger hits it, its flag goes up and the count
 *     says one target. The 250 m and 500 m the same way; the third hit stops
 *     the clock on the run's time, marked assisted (Ready to fire was used),
 *     with a sign. Stop takes the flags down.
 */
async function theRangeRun() {
  const run = () => evalInApp('window.__rangeRun.state()');
  iwsdk(['xr', 'set-device-state'], {});
  evalInApp("(window.__seats.ask('driver'), window.__drive.place(0, -150, 0), true)");
  await sleep(300);
  await menuButtonPress();
  // The page notes the run, the sign, the clocks and the tank the first time it sees the countdown: on a slow
  // runner the ray click and each call to the page take long enough for the 3 s countdown to be over before
  // the test could look.
  // No run on: the run clocks are hidden (John, 21 December 2026: test panels only while their test is on).
  const clocksBefore = evalInApp('window.__rangeRun.clocksShown()');
  const read =
    '({ r: window.__rangeRun.state(), sign: window.__rangeRun.sign, clocks: window.__rangeRun.clock(), shown: window.__rangeRun.clocksShown(), board: window.__loading.state().boardShown, tank: window.__drive.state() })';
  evalInApp(`(() => {
    window.__countdownSeen = null;
    const id = setInterval(() => {
      const v = ${read};
      if (v.r.phase === 'running' && v.r.clock < 0) { window.__countdownSeen = JSON.parse(JSON.stringify(v)); clearInterval(id); }
    }, 20);
    // Long enough to outlast the ray click: on a runner drawing a frame a second or slower, aiming and holding the
    // trigger can take more than 20 s, and a watch stopped by then misses the countdown.
    setTimeout(() => clearInterval(id), 120000);
    return true;
  })()`);
  await menuClick('menu-run-start');
  const seen = await waitFor('the countdown', () => evalInApp('window.__countdownSeen'), 8000).catch(() => evalInApp(read));
  const { r: counting, sign, clocks, shown: clocksShown, board, tank } = seen;
  iwsdk(['browser', 'screenshot', '--output-file', 'artifacts/xr-run-countdown.png'], {});
  check(
    'Practice → Range run → Start parks the tank at the start and counts down on a sign and the run clock',
    counting.phase === 'running' &&
      counting.clock < 0 &&
      /^Range run: [123]$/.test(sign) &&
      clocks[0] === 'Get ready' &&
      Math.hypot(tank.x, tank.z) < 0.5,
    `clock ${counting.clock.toFixed(1)} s, sign "${sign}", clock board "${clocks.join(' | ')}", tank at ${tank.x.toFixed(1)}, ${tank.z.toFixed(1)}`,
  );
  check(
    'The run clocks and the loading board are hidden with no run on, and show once the run starts',
    !clocksBefore.some(Boolean) && clocksShown.every(Boolean) && board === true,
    `before ${clocksBefore.join('/')}, during clocks ${clocksShown?.join('/')}, loading board ${board}`,
  );
  const going = await waitFor(
    'the clock to run',
    () => {
      const r = run();
      return r.clock > 0.5 && r;
    },
    6000,
  ).catch(() => run());
  const shown = evalInApp('window.__rangeRun.clock()');
  check(
    'After the countdown the clock runs and the clocks in both seats show it',
    going.clock > 0.5 && /^\d+:\d\d\.\d$/.test(shown[1]) && shown[2] === 'Targets 0/3   Shots 0',
    `clock ${going.clock.toFixed(1)} s, board "${shown.join(' | ')}"`,
  );

  // Practice → Ready to fire → 100 m: alone, into the gunner's seat, laid and loaded.
  await menuButtonPress();
  await menuClick('menu-ready-0');
  const ready = await waitFor(
    'laid and loaded',
    () =>
      evalInApp('window.__rangeRun.pending') === -1 &&
      evalInApp('window.__loading.state().loaded') &&
      evalInApp('window.__seats.mine') === 'gunner',
    6000,
  ).catch(() => false);
  const predicted = evalInApp('window.__firing.predict()');
  check(
    "Practice → Ready to fire → 100 m puts a solo player in the gunner's seat with the gun laid on the target and loaded",
    ready && predicted.kind === 'target' && predicted.target === 0,
    `seat ${evalInApp('window.__seats.mine')}, loaded ${evalInApp('window.__loading.state().loaded')}, the shot would: ${predicted.line}`,
  );
  const shots0 = evalInApp('window.__firing.records().length');
  evalInApp('(window.__turret.pullTrigger(), true)');
  const one = await waitFor(
    'the first target counted',
    () => {
      const r = run();
      return r.targets === 1 && r;
    },
    5000,
  ).catch(() => run());
  const flags1 = evalInApp('window.__rangeRun.flags()');
  check(
    'The trigger hits the 100 m target: its flag goes up and the run counts one target and one shot',
    one.targets === 1 &&
      one.shots === 1 &&
      one.hitAt[0] > 0 &&
      flags1.join() === 'true,false,false' &&
      one.assisted &&
      evalInApp('window.__firing.records().length') === shots0 + 1,
    `${one.targets} targets, ${one.shots} shots, flags ${flags1.join(', ')}, assisted ${one.assisted}`,
  );
  // The flag stands by the target in the world as drawn.
  const flagAt = evalInApp('window.__rangeRun.flagAt(0)');
  const target = evalInApp('window.__range.targets()[0]');
  check(
    'The hit flag stands beside the target, away from the road',
    flagAt !== null && Math.abs(flagAt[2] - target.z) < 0.01 && flagAt[0] < target.x - 1.5,
    `flag at ${flagAt ? fmt(flagAt) : 'none'}, target at ${target.x}, ${target.z}`,
  );

  for (const i of [1, 2]) {
    evalInApp(`(window.__rangeRun.ready(${i}), true)`);
    await waitFor(
      `laid and loaded on target ${i}`,
      () => evalInApp('window.__rangeRun.pending') === -1 && evalInApp('window.__loading.state().loaded'),
      6000,
    ).catch(() => false);
    await sleep(200);
    evalInApp('(window.__turret.pullTrigger(), true)');
    await waitFor(`target ${i} counted`, () => run().targets === i + 1, 5000).catch(() => null);
  }
  const done = await waitFor(
    'the run done',
    () => {
      const r = run();
      return r.phase === 'done' && r;
    },
    5000,
  ).catch(() => run());
  const doneSign = evalInApp('window.__rangeRun.sign');
  const doneClock = evalInApp('window.__rangeRun.clock()');
  evalInApp('(window.__turret.forward(), true)');
  iwsdk(['xr', 'look-at'], {
    device: 'headset',
    target: toOrigin(evalInApp('window.__loading.layout()').rack[0].map((v, k) => v + [0, 0.45, 0][k])),
  });
  await sleep(500);
  iwsdk(['browser', 'screenshot', '--output-file', 'artifacts/xr-run-done.png'], {});
  check(
    "The third hit stops the clock on the crew's time, marked assisted, with a sign",
    done.phase === 'done' &&
      done.targets === 3 &&
      done.shots === 3 &&
      done.time > 0 &&
      done.assisted &&
      done.best < 0 &&
      evalInApp('window.__rangeRun.flags()').every(Boolean) &&
      /^Three targets in \d:\d\d\.\d, 3 shots/.test(doneSign) &&
      doneClock[0] === 'Three hits (assisted)',
    `${done.targets} targets in ${done.time.toFixed(1)} s, ${done.shots} shots, sign "${doneSign}", board "${doneClock.join(' | ')}"`,
  );

  // Look ahead again (the menu opens where the head looks), then open it: it redraws its lines as it opens.
  const eye = evalInApp('window.__loading.layout()').eye;
  iwsdk(['xr', 'look-at'], { device: 'headset', target: toOrigin([eye[0], eye[1], eye[2] - 5]) });
  await sleep(300);
  await menuButtonPress();
  const menuLine = await waitFor(
    'the menu to say the time',
    () => {
      const text = evalInApp("window.__gameMenu.text('menu-run-status')");
      return text.startsWith('Three targets in') ? text : null;
    },
    3000,
  ).catch(() => evalInApp("window.__gameMenu.text('menu-run-status')"));
  check(
    "The menu's range run line gives the run's time and shots",
    /^Three targets in \d:\d\d\.\d, 3 shots \(assisted\)\./.test(menuLine),
    `"${menuLine}"`,
  );
  await menuClick('menu-run-stop');
  const stopped = await waitFor(
    'the run stopped',
    () => {
      const r = run();
      return r.phase === 'idle' && r;
    },
    4000,
  ).catch(() => run());
  await menuButtonPress();
  const after = evalInApp('({ clocks: window.__rangeRun.clocksShown(), board: window.__loading.state().boardShown })');
  check(
    'Stop ends the run, takes the flags down and hides the run clocks and the loading board',
    stopped.phase === 'idle' && !evalInApp('window.__rangeRun.flags()').some(Boolean) && !after.clocks.some(Boolean) && !after.board,
    `phase ${stopped.phase}, flags ${evalInApp('window.__rangeRun.flags()').join(', ')}, clocks ${after.clocks.join('/')}, loading board ${after.board}`,
  );
  evalInApp("(window.__loading.reset(), window.__turret.forward(), window.__drive.reset(), window.__seats.ask('driver'), true)");
  iwsdk(['xr', 'set-device-state'], {});
  await sleep(300);
}

/**
 * 6i. The gunsight (F1.9): up the range, Practice → Gunsight → Go to it puts
 *     the head behind the eyepiece and Lay on → 500 m lays the gun so the far
 *     target (300 m off from there) sits on the reticle's mark for its range,
 *     both by the sums and as the sight camera and the ground are drawn.
 *     Elevating the gun tilts the sight's view with it while the eyepiece
 *     stays still (an articulated sight). Leaning in renders the target.
 */
async function layingWithTheSight() {
  const sight = (expr) => evalInApp(`window.__sight.${expr}`);
  const fmtError = (e) => `${e.across.toFixed(3)} mil right, ${e.up.toFixed(3)} mil up at ${Math.round(e.range)} m`;
  iwsdk(['xr', 'set-device-state'], {});
  await sleep(300);
  await menuButtonPress();
  await practice('upTheRange');
  await waitFor('the tank parked up the range', () => evalInApp('window.__range.tank().nearest') === 1, 8000).catch(() => null);
  await menuButtonPress();
  await menuClick('menu-sight-go');
  const lens0 = sight('lens()');
  const behindLens = (head, lens) => (head[0] - lens.at[0]) * lens.facing[0] + (head[2] - lens.at[2]) * lens.facing[2];
  const there = await waitFor(
    'the eyepiece',
    () => {
      const s = seated();
      const lens = sight('lens()');
      return s.mine === 'gunner' && behindLens(s.head, lens) > 0.1 && behindLens(s.head, lens) < 0.2 ? s : null;
    },
    5000,
  ).catch(() => seated());
  check(
    "Practice → Gunsight → Go to it sits the player in the gunner's seat just behind the eyepiece",
    there.mine === 'gunner',
    `${there.mine}, head ${fmt(there.head)}, lens ${fmt(lens0.at)}`,
  );

  await menuButtonPress();
  await menuClick('menu-sight-lay-2');
  const laid = await waitFor(
    'the gun laid on the far target',
    () => {
      const e = sight('error(2)');
      return Math.abs(e.across) < 0.05 && Math.abs(e.up) < 0.05 && e;
    },
    5000,
  ).catch(() => sight('error(2)'));
  const drawn = sight('drawnError(2)');
  const status = sight('state()').status;
  const turret = evalInApp('window.__turret.state()');
  check(
    'Lay on → 500 m turns the turret and gun so the far target, 300 m off up the range, sits on its range mark',
    Math.abs(laid.across) < 0.05 && Math.abs(laid.up) < 0.05 && Math.abs(laid.range - 300) < 10 && status.includes('500 m target'),
    `${fmtError(laid)}; turret ${turret.yawDeg.toFixed(2)}°, gun ${turret.elevationDeg.toFixed(2)}°; "${status}"`,
  );
  check(
    'The sight camera as drawn sees the far target on its mark too',
    Math.abs(drawn.across) < 0.3 && Math.abs(drawn.up) < 0.3 && Math.abs(drawn.range - laid.range) < 1,
    fmtError(drawn),
  );

  // Elevate the gun 10° more: the sight's view tilts with it, the eyepiece stays where it was.
  const before = { lens: sight('lens()'), view: sight('view()') };
  evalInApp(`(window.__turret.set({ elevation: ${turret.elevationDeg + 10} }), true)`);
  const raised = await waitFor(
    'the gun raised',
    () => {
      const t = evalInApp('window.__turret.state()');
      return t.elevationDeg > turret.elevationDeg + 9.9 && t;
    },
    4000,
  ).catch(() => evalInApp('window.__turret.state()'));
  await sleep(200);
  const after = { lens: sight('lens()'), view: sight('view()') };
  evalInApp('(window.__turret.set(null), true)');
  const pitch = (v) => (Math.asin(v.looking[1]) * 180) / Math.PI;
  const lensMoved = Math.hypot(...after.lens.at.map((v, i) => v - before.lens.at[i]));
  check(
    "Elevating the gun tilts the sight's view with it, while the eyepiece stays still",
    raised.elevationDeg > turret.elevationDeg + 9.9 && Math.abs(pitch(after.view) - pitch(before.view) - 10) < 0.5 && lensMoved < 0.002,
    `view ${pitch(before.view).toFixed(2)}° to ${pitch(after.view).toFixed(2)}°, eyepiece moved ${(lensMoved * 1000).toFixed(1)} mm`,
  );

  // Lay again and lean in: the far target in the picture.
  evalInApp('(window.__sight.lay(2), true)');
  await sleep(300);
  const lens = sight('lens()');
  const rendersBefore = sight('state()').renders;
  iwsdk(['xr', 'set-transform'], { device: 'headset', position: toRig(lens.at.map((v, i) => v + lens.facing[i] * 0.06)) });
  iwsdk(['xr', 'look-at'], { device: 'headset', target: toRig(lens.at.map((v, i) => v - lens.facing[i] * 20)) });
  const open = await waitFor(
    'the sight to open',
    () => {
      const s = sight('state()');
      return s.open && s.renders > rendersBefore + 5 ? s : null;
    },
    10000,
  ).catch(() => sight('state()'));
  await sleep(500);
  const spread = sight('pictureSpread()');
  iwsdk(['browser', 'screenshot', '--output-file', 'artifacts/xr-gunsight-500m.png'], {});
  check(
    'Leaning in to the laid sight renders the range',
    open.open && spread > 20,
    `open ${open.open}, ${open.renders - rendersBefore} frames, picture spread ${spread}, ${open.calls} calls, ${Math.round(open.triangles / 1000)}k triangles`,
  );

  // The crank drill (docs/turret.md "Laying blind"): the gun put off a board, then laid back on (here by Practice's lay), timed.
  await menuButtonPress();
  await menuClick('menu-sight-drill');
  const started = sight('drill.state()');
  evalInApp(`(window.__sight.lay(${started.target}), true)`);
  const drilled = await waitFor(
    'the drill laid',
    () => {
      const d = sight('drill.state()');
      return !d.running && d.result && d;
    },
    8000,
  ).catch(() => sight('drill.state()'));
  const drillSaid = sight('state()').status;
  check(
    'Practice → Sights → Crank drill puts the gun 12 mils left and 30 low of a board, and times it laid back on',
    started.running &&
      Math.abs(started.error.across - 12) < 2 &&
      Math.abs(started.error.up + 30) < 2 &&
      drilled.result?.laid === true &&
      drillSaid.startsWith('Laid in'),
    `started ${started.error.across.toFixed(1)} mils across, ${started.error.up.toFixed(1)} up on board ${started.target}; "${drillSaid}"`,
  );

  evalInApp("(window.__sight.lay('ahead'), true)");
  const ahead = await waitFor(
    'the turret ahead',
    () => {
      const t = evalInApp('window.__turret.state()');
      return Math.abs(t.yaw) < 1e-6 && t;
    },
    4000,
  ).catch(() => evalInApp('window.__turret.state()'));
  check(
    'Lay on → Ahead turns the turret and gun straight ahead',
    Math.abs(ahead.yaw) < 1e-6 && ahead.elevation === 0,
    `turret ${ahead.yawDeg.toFixed(2)}°, gun ${ahead.elevationDeg.toFixed(2)}°`,
  );
  evalInApp('(window.__drive.reset(), true)');
  evalInApp("(window.__seats.ask('driver'), true)");
  iwsdk(['xr', 'set-device-state'], {});
  await waitFor("the driver's seat again", () => seated().mine === 'driver', 5000).catch(() => null);
}

/**
 * 6l. The crew's periscopes (F1.6, both crew since F1.19): Sights →
 *     Periscopes → Driver's sits the player in the driver's seat just
 *     behind its window, 12 cm over the eyes; sitting up and leaning in
 *     opens it and renders a picture; a turn of the crank on its right
 *     turns it 90° left, the view and the head on the roof turning with it
 *     while the window stays put. Gunner's does the same in the gunner's
 *     seat over the gunsight, a half turn looking 45° left of the gun, with
 *     the gunsight left shut. Ahead turns both back and Power cycles.
 */
async function thePeriscopes() {
  const squeeze = (value) => iwsdk(['xr', 'set-gamepad-state'], { device: 'controller-right', buttons: [{ index: SQUEEZE, value }] });
  // Where to put the right controller so the middle of its fist, as the mechanism kit takes it, is at `p`: the
  // kit's fist is FIST_CENTRE (src/scene-assets/hand.scene-asset.ts) in the grip space, and the grip space isn't
  // where the emulator puts the controller. So the controller is put at a known point and the kit's fist read
  // there. The crank measures the hand's angle round its axle, so the offset must be right to a centimetre or
  // two. It holds while the controller's orientation stays the same.
  let fistOffset = [0, 0, 0];
  const measureFist = async (near) => {
    iwsdk(['xr', 'set-transform'], { device: 'controller-right', position: toOrigin(near) });
    await sleep(400);
    const fist = evalInApp(`(() => {
      const w = window.__debug.world;
      const space = w.player.gripSpaces.right;
      space.updateWorldMatrix(true, false);
      const q = space.getWorldQuaternion(w.player.quaternion.clone());
      return w.player.position.clone().set(0.016, -0.019, 0.011).applyQuaternion(q)
        .add(space.getWorldPosition(w.player.position.clone())).toArray();
    })()`);
    fistOffset = fist.map((v, i) => v - near[i]);
  };
  const handTo = (p, duration = 0.4) => {
    iwsdk(['xr', 'animate-to'], {
      device: 'controller-right',
      position: toOrigin([p[0] - fistOffset[0], p[1] - fistOffset[1], p[2] - fistOffset[2]]),
      duration,
    });
  };
  const behindLens = (head, lens) => (head[0] - lens.at[0]) * lens.facing[0] + (head[2] - lens.at[2]) * lens.facing[2];
  const flatAngle = (a, b) => Math.atan2(a[2] * b[0] - a[0] * b[2], a[0] * b[0] + a[2] * b[2]) * (180 / Math.PI);

  for (const id of ['driver', 'gunner']) {
    const scope = (expr) => evalInApp(`window.__periscope.${id}.${expr}`);
    const label = id === 'driver' ? "driver's" : "gunner's";
    iwsdk(['xr', 'set-device-state'], {});
    await sleep(300);
    evalInApp(`(window.__periscope.${id}.turn(0), true)`);
    await menuButtonPress();
    await menuClick(`menu-periscope-${id}`);
    const there = await waitFor(
      `the ${label} periscope's window`,
      () => {
        const s = seated();
        const lens = scope('lens()');
        return s.mine === id && behindLens(s.head, lens) > 0.1 && behindLens(s.head, lens) < 0.2 ? s : null;
      },
      8000,
    ).catch(() => seated());
    const lens0 = scope('lens()');
    // Tipped 15° towards the seat since John found 30° too steep (2026-11-08, docs/crew-heights.md).
    check(
      `Sights → Periscopes → ${id === 'driver' ? "Driver's" : "Gunner's"} sits the player in the ${label} seat just behind its window, above the eyes and facing down to them`,
      there.mine === id &&
        behindLens(there.head, lens0) > 0.1 &&
        behindLens(there.head, lens0) < 0.2 &&
        lens0.at[1] - there.eye[1] > 0.07 &&
        lens0.facing[1] < -0.2 &&
        lens0.facing[1] > -0.3,
      `${there.mine}, head ${fmt(there.head)}, eye point ${fmt(there.eye)}, window ${fmt(lens0.at)}`,
    );

    // Sit up and lean in, looking up into the window (it faces down towards the seat): it opens on the view.
    const rendersBefore = scope('state()').renders;
    iwsdk(['xr', 'set-transform'], { device: 'headset', position: toRig(lens0.at.map((v, i) => v + lens0.facing[i] * 0.06)) });
    iwsdk(['xr', 'look-at'], { device: 'headset', target: toRig(lens0.at.map((v, i) => v - lens0.facing[i] * 20)) });
    const open = await waitFor(
      `the ${label} periscope to open`,
      () => {
        const s = scope('state()');
        return s.open && s.renders > rendersBefore + 5 ? s : null;
      },
      10000,
    ).catch(() => scope('state()'));
    await sleep(500);
    const spread = scope('pictureSpread()');
    const sightOpen = evalInApp('window.__sight.state().open');
    iwsdk(['browser', 'screenshot', '--output-file', `artifacts/xr-periscope-${id}-ahead.png`], {});
    check(
      `Sitting up to the ${label} periscope's window renders the view ahead${id === 'gunner' ? ', the gunsight under it shut' : ''}`,
      open.open && spread > 20 && !sightOpen,
      `open ${open.open}, ${open.renders - rendersBefore} frames, picture spread ${spread}, ${open.calls} calls, ${Math.round(open.triangles / 1000)}k triangles, gunsight ${sightOpen ? 'open' : 'shut'}`,
    );
    if (id === 'driver') {
      // The cabin's insides left out of the lens pictures (docs/gunsight.md "Less for the GPU"), the hatches shut.
      const cull = evalInApp('window.__sight.lensCull()');
      const lids = evalInApp('window.__hatches.state().lids');
      check(
        "The lenses draw the hull's and turret's outsides only, with the hatches shut",
        cull.length === 2 && cull.every((m) => m.drawn > 0 && m.drawn < m.triangles) && lids.driver === 0 && lids.gunner === 0,
        `${cull.map((m) => `${m.name} ${m.drawn} of ${m.triangles}`).join(', ')}; lids ${JSON.stringify(lids)}`,
      );
    }

    // The right hand on the crank's knob, turned anticlockwise (as the player sees it) a full turn for the driver's, half for the gunner's.
    const turns = id === 'driver' ? 1 : 0.5;
    const start = scope('state()').crankDeg;
    const knob = (deg) => scope(`knob(${deg})`);
    await measureFist(knob(start).map((v, i) => v + (i === 2 ? 0.1 : 0)));
    handTo(knob(start));
    await sleep(600);
    squeeze(1);
    const held = await waitFor(
      `a hand on the ${label} crank`,
      () => {
        const s = scope('state()');
        return s.held && s;
      },
      3000,
      100,
    ).catch(() => scope('state()'));
    check(`Squeezing at the ${label} periscope's crank takes hold of it`, held.held === true, `held ${held.held}`);
    const before = { lens: scope('lens()'), view: scope('view()') };
    for (let deg = 30; deg <= 360 * turns; deg += 30) {
      handTo(knob(start + deg), 0.25);
      await sleep(450);
    }
    const want = 90 * turns;
    const turned = await waitFor(
      `the ${label} periscope turned ${want}° left`,
      () => {
        const s = scope('state()');
        return Math.abs(s.angleDeg - want) < 4 && s;
      },
      6000,
    ).catch(() => scope('state()'));
    squeeze(0);
    const after = { lens: scope('lens()'), view: scope('view()'), head: scope('head()') };
    const lensMoved = Math.hypot(...after.lens.at.map((v, i) => v - before.lens.at[i]));
    const swung = flatAngle(before.view.looking, after.view.looking);
    check(
      `${turns === 1 ? 'A turn' : 'Half a turn'} of the crank turns the ${label} periscope ${want}° left: the view and the head on the roof with it, the window still`,
      Math.abs(turned.angleDeg - want) < 4 && Math.abs(swung - want) < 5 && lensMoved < 0.002,
      `${turned.angleDeg.toFixed(1)}° (${turned.status}), crank ${(turned.crankDeg - start).toFixed(0)}°, view swung ${swung.toFixed(1)}°, head facing ${fmt(after.head.facing)}, window moved ${(lensMoved * 1000).toFixed(1)} mm`,
    );
    iwsdk(['browser', 'screenshot', '--output-file', `artifacts/xr-periscope-${id}-left.png`], {});
    if (id === 'driver') {
      // Turned blind like the gun's cranks (John, 2026-11-22): with the eye at the window, the right hand's squeeze
      // 15 cm above the knob takes the crank; with the eye away from it, the same squeeze doesn't.
      await waitFor('the crank let go', () => !scope('state()').held, 3000, 100).catch(() => false);
      handTo(knob(turned.crankDeg).map((v, i) => v + (i === 1 ? 0.15 : 0)));
      await sleep(600);
      squeeze(1);
      const blind = await waitFor(
        'the crank taken blind',
        () => {
          const s = scope('state()');
          return s.held && s;
        },
        3000,
        100,
      ).catch(() => scope('state()'));
      squeeze(0);
      await waitFor('the crank let go', () => !scope('state()').held, 3000, 100).catch(() => false);
      iwsdk(['xr', 'set-transform'], { device: 'headset', position: toRig(lens0.at.map((v, i) => v + lens0.facing[i] * 0.35)) });
      await waitFor(`the ${label} periscope shut`, () => !scope('state()').open, 5000).catch(() => false);
      squeeze(1);
      await sleep(Math.max(800, 2 * slowestFrameMs()));
      const away = scope('state()');
      squeeze(0);
      check(
        `With the eye at the ${label} periscope, a right-hand squeeze 15 cm from its crank takes it (and not with the eye away)`,
        blind.held === true && !away.open && !away.held,
        `at the window: held ${blind.held}; away: open ${away.open}, held ${away.held}`,
      );
    }
    iwsdk(['xr', 'set-device-state'], {});
    await sleep(300);
  }

  // The menu: Ahead turns both back.
  await menuButtonPress();
  await menuClick('menu-periscope-ahead');
  await menuButtonPress();
  const ahead = await waitFor(
    'both periscopes ahead',
    () => {
      const d = evalInApp('window.__periscope.driver.state()');
      const g = evalInApp('window.__periscope.gunner.state()');
      return Math.abs(d.angleDeg) < 0.01 && Math.abs(g.angleDeg) < 0.01 && { d, g };
    },
    4000,
  ).catch(() => ({ d: evalInApp('window.__periscope.driver.state()'), g: evalInApp('window.__periscope.gunner.state()') }));
  check(
    'Sights → Periscopes → Ahead turns both straight ahead',
    Math.abs(ahead.d.angleDeg) < 0.01 && Math.abs(ahead.g.angleDeg) < 0.01,
    `driver's ${ahead.d.angleDeg.toFixed(2)}°, gunner's ${ahead.g.angleDeg.toFixed(2)}°, "${evalInApp('window.__periscope.status()')}"`,
  );
  evalInApp('(window.__seats.reseat(), true)');
  iwsdk(['xr', 'set-device-state'], {});
  await sleep(300);
}

/**
 * 6f. The turret (F1.8): Practice → Lay the gun → Gunner puts the player in
 *     the gunner's seat with a sign; the power grip twisted left traverses
 *     the turret left and the gunner's play space turns with it (the head
 *     stays put in the turret), the vignette darkening; let go, it stops;
 *     a turn of the crank traverses about 2°; a turn clockwise of the
 *     sideways elevation handwheel raises the gun about 0.75° and the
 *     trigger bar on its handle pulls; Forward puts it back.
 */
async function layingTheGun() {
  const turret = () => evalInApp('window.__turret.state()');
  const names = evalInApp('window.__turret.names');
  const state = (key) => evalInApp(`window.__mechanisms.state(${JSON.stringify(names[key])})`);
  const scene = (key, p) => evalInApp(`window.__mechanisms.toScene(${JSON.stringify(names[key])}, ${JSON.stringify(p)})`);
  const handle = (key, which = 1) => evalInApp(`window.__mechanisms.handle(${JSON.stringify(names[key])}, ${which})`);
  const squeeze = (value) => iwsdk(['xr', 'set-gamepad-state'], { device: 'controller-right', buttons: [{ index: SQUEEZE, value }] });
  let fistOffset = [0, 0, 0];
  const measureFist = () => {
    const fist = evalInApp('window.__ownHands.fist("right")');
    const grip = evalInApp(
      'window.__debug.world.player.gripSpaces.right.getWorldPosition(window.__debug.world.player.position.clone()).toArray()',
    );
    fistOffset = [fist[0] - grip[0], fist[1] - grip[1], fist[2] - grip[2]];
  };
  const gripFor = (p) => toOrigin([p[0] - fistOffset[0], p[1] - fistOffset[1], p[2] - fistOffset[2]]);
  const take = async (key, which = 1) => {
    measureFist();
    iwsdk(['xr', 'animate-to'], { device: 'controller-right', position: gripFor(handle(key, which)), duration: 0.4 });
    await sleep(600);
    squeeze(1);
    return waitFor(
      `the ${key} taken hold of`,
      () => {
        const s = state(key);
        return s.heldBy === 'right' && s;
      },
      4000,
    ).catch(() => state(key));
  };
  const letGoOf = async (key) => {
    squeeze(0);
    await waitFor(`${key} let go`, () => state(key).heldBy === null, 3000).catch(() => false);
  };

  iwsdk(['xr', 'set-device-state'], {});
  await sleep(300);
  await menuButtonPress();
  await practice('gunner');
  const seated = await waitFor(
    "the gunner's seat and the sign",
    () => {
      const s = evalInApp('({ seat: window.__seats.mine, sign: window.__turret.sign, owner: window.__turret.owner() })');
      return s.seat === 'gunner' && s.sign.startsWith('Laying') && s;
    },
    5000,
  ).catch(() => evalInApp('({ seat: window.__seats.mine, sign: window.__turret.sign, owner: window.__turret.owner() })'));
  check(
    "Practice → Lay the gun puts the player in the gunner's seat with a sign saying how to lay the gun",
    seated.seat === 'gunner' && seated.owner && seated.sign.startsWith('Laying'),
    `seat ${seated.seat}, sign "${seated.sign}"`,
  );
  evalInApp('(window.__turret.forward(), true)');
  await sleep(300);

  // The power grip: twisted left (anticlockwise seen from above) traverses left, and the basket turns the gunner with it.
  iwsdk(['xr', 'set-transform'], { device: 'controller-right', orientation: { pitch: 0, yaw: 0, roll: 0 } });
  await sleep(200);
  measureFist();
  const gripAt = gripFor(handle('twist'));
  const held = await take('twist');
  const headBefore = evalInApp('window.__turret.headInTurret()');
  iwsdk(['xr', 'animate-to'], { device: 'controller-right', position: gripAt, orientation: { pitch: 0, yaw: 35, roll: 0 }, duration: 0.4 });
  const traversing = await waitFor(
    'the turret to traverse left',
    () => {
      const s = turret();
      return s.yawDeg > 8 && s.rateDeg > 4 && s;
    },
    8000,
  ).catch(() => turret());
  const turning = evalInApp(
    '({ head: window.__turret.headInTurret(), drawn: window.__turret.drawn(), alpha: window.__drive.vignetteAlpha, grip: window.__mechanisms.state(window.__turret.names.twist) })',
  );
  iwsdk(['browser', 'screenshot', '--output-file', 'artifacts/xr-turret.png'], {});
  check(
    'Twisting the power grip left traverses the turret left, at about the idle rate',
    held.heldBy === 'right' &&
      traversing.yawDeg > 8 &&
      traversing.rateDeg > 4 &&
      traversing.rateDeg < 9 &&
      Math.abs(turning.drawn.yaw - traversing.yawDeg) < 3,
    `turret ${traversing.yawDeg.toFixed(1)}° at ${traversing.rateDeg.toFixed(1)}°/s (drawn ${turning.drawn.yaw.toFixed(1)}°), grip ${turning.grip.angle.toFixed(1)}°`,
  );
  check(
    'The gunner turns with the basket: the head stays put in the turret, and the vignette darkens',
    Math.hypot(turning.head[0] - headBefore[0], turning.head[2] - headBefore[2]) < 0.03 && turning.alpha > 0.05,
    `head moved ${(100 * Math.hypot(turning.head[0] - headBefore[0], turning.head[2] - headBefore[2])).toFixed(1)} cm in the turret, vignette ${turning.alpha.toFixed(2)}`,
  );
  await letGoOf('twist');
  iwsdk(['xr', 'set-transform'], { device: 'controller-right', orientation: { pitch: 0, yaw: 0, roll: 0 } });
  const stopped = await waitFor(
    'the turret to stop',
    () => {
      const s = turret();
      return s.rate === 0 && s;
    },
    4000,
  ).catch(() => turret());
  check('Let go, the power grip springs back and the turret stops', stopped.rate === 0, `${stopped.rateDeg.toFixed(2)}°/s`);

  // The crank: once round anticlockwise traverses 2° left.
  const yaw0 = turret().yawDeg;
  await take('crank');
  const r = 0.08;
  const knob = 0.03;
  for (let k = 1; k <= 9; k++) {
    const a = (k * Math.PI) / 4;
    iwsdk(['xr', 'animate-to'], {
      device: 'controller-right',
      position: gripFor(scene('crank', [-r * Math.sin(a), r * Math.cos(a), knob])),
      duration: 0.15,
    });
    await sleep(200);
  }
  const cranked = await waitFor(
    'the crank to turn once',
    () => {
      const s = state('crank');
      return s.turns > 0.9 && s;
    },
    4000,
  ).catch(() => state('crank'));
  const afterCrank = turret().yawDeg;
  check(
    'A turn of the crank traverses the turret about 2° left',
    cranked.turns > 0.9 && afterCrank - yaw0 > 1.6 && afterCrank - yaw0 < 2.9,
    `${cranked.turns.toFixed(2)} turns: ${yaw0.toFixed(2)}° to ${afterCrank.toFixed(2)}°`,
  );
  await letGoOf('crank');

  // The elevation handwheel: taken by its handle and turned once clockwise as the gunner sees it from the seat (its top
  // going forward; anticlockwise seen from its face, which is turned away from them), the gun rises.
  const e0 = turret().elevationDeg;
  await take('elevation');
  const rr = 0.08;
  const out = 0.03;
  for (let k = 1; k <= 24; k++) {
    const a = (k * Math.PI) / 12;
    iwsdk(['xr', 'animate-to'], {
      device: 'controller-right',
      position: gripFor(scene('elevation', [-rr * Math.sin(a), rr * Math.cos(a), out])),
      duration: 0.15,
    });
    await sleep(200);
  }
  const raised = await waitFor(
    'the gun to rise',
    () => {
      const s = turret();
      return s.elevationDeg - e0 > 0.6 && s;
    },
    4000,
  ).catch(() => turret());
  const drawn = evalInApp('window.__turret.drawn()');
  check(
    'A turn clockwise of the elevation handwheel raises the gun about 0.75°',
    raised.elevationDeg - e0 > 0.6 && raised.elevationDeg - e0 < 0.9 && Math.abs(drawn.elevation - raised.elevationDeg) < 0.05,
    `gun ${e0.toFixed(2)}° to ${raised.elevationDeg.toFixed(2)}°, drawn ${drawn.elevation.toFixed(2)}°`,
  );
  // The trigger bar on its handle pulls like the power grip's trigger.
  const pressesBefore = state('elevation').presses;
  iwsdk(['xr', 'set-gamepad-state'], { device: 'controller-right', buttons: [{ index: 0, value: 1 }] });
  const pulled = await waitFor(
    'the trigger bar pulled',
    () => {
      const s = state('elevation');
      return s.firing && s;
    },
    3000,
    100,
  ).catch(() => state('elevation'));
  iwsdk(['xr', 'set-gamepad-state'], { device: 'controller-right', buttons: [{ index: 0, value: 0 }] });
  const eased = await waitFor(
    'the trigger bar let go',
    () => {
      const s = state('elevation');
      return !s.firing && s;
    },
    3000,
    100,
  ).catch(() => state('elevation'));
  check(
    "The trigger on the elevation handwheel's handle pulls while it is held",
    pulled.firing && !eased.firing && eased.presses === pressesBefore + 1,
    `firing ${pulled.firing} then ${eased.firing}, presses ${pressesBefore} to ${eased.presses}`,
  );

  // Laying blind (docs/turret.md): the hand wandering 7 cm out along the handle's axle, off its end, buzzes and turns nothing.
  const driftsBefore = state('elevation').drifts;
  const gunBefore = turret().elevationDeg;
  iwsdk(['xr', 'animate-to'], { device: 'controller-right', position: gripFor(scene('elevation', [0, rr, 0.06 + 0.07])), duration: 0.3 });
  const drifted = await waitFor(
    'the drift buzz',
    () => {
      const s = state('elevation');
      return s.drifts > driftsBefore && s;
    },
    4000,
  ).catch(() => state('elevation'));
  const gunDrifted = turret().elevationDeg;
  check(
    'A hand holding the elevation handle and wandering off it feels a buzz, still holds it, and turns nothing',
    drifted.drifts > driftsBefore && drifted.heldBy === 'right' && Math.abs(gunDrifted - gunBefore) < 0.01,
    `${drifted.drifts - driftsBefore} buzzes, held by ${drifted.heldBy}, gun ${gunBefore.toFixed(3)}° to ${gunDrifted.toFixed(3)}°`,
  );
  iwsdk(['xr', 'animate-to'], { device: 'controller-right', position: gripFor(scene('elevation', [0, rr, out])), duration: 0.3 });
  await sleep(500);
  // A grip eased off to a third holds on.
  squeeze(0.3);
  await sleep(1000);
  const eased3 = state('elevation');
  squeeze(1);
  check('The elevation handle stays held through a grip eased off to a third', eased3.heldBy === 'right', `held by ${eased3.heldBy}`);
  await letGoOf('elevation');
  // An open hand coming back onto the handle feels a tap, before it squeezes:
  // 15 cm off it until a frame has seen it away (frames can be a second or
  // more apart on CI), then onto the handle where it is drawn. The fist is
  // steered by where the controls read it, since in the turning turret a
  // controller lands a few cm from where it was sent.
  const fistNow = () => evalInApp('window.__mechanisms.fist("right")');
  const fistTo = async (p) => {
    let aim = p;
    for (let k = 0; k < 4; k++) {
      iwsdk(['xr', 'animate-to'], { device: 'controller-right', position: gripFor(aim), duration: 0.2 });
      await sleep(Math.max(800, 2 * slowestFrameMs()));
      const f = fistNow();
      const miss = [p[0] - f[0], p[1] - f[1], p[2] - f[2]];
      if (Math.hypot(...miss) < 0.01) return;
      aim = [aim[0] + miss[0], aim[1] + miss[1], aim[2] + miss[2]];
    }
  };
  const tapsBefore = state('elevation').taps;
  const elevationKnob = handle('elevation');
  const aboveKnob = [elevationKnob[0], elevationKnob[1] + 0.15, elevationKnob[2]];
  await fistTo(aboveKnob);
  const away = await waitFor(
    'the hand seen away from the handle',
    () => {
      const s = state('elevation');
      return !s.touching[1] && s;
    },
    5000,
  ).catch(() => state('elevation'));
  await fistTo(elevationKnob);
  const tapped = await waitFor(
    'the touch tap',
    () => {
      const s = state('elevation');
      return s.taps > tapsBefore && s;
    },
    5000,
  ).catch(() => state('elevation'));
  check(
    'An open hand coming onto the elevation handle feels a tap',
    tapped.taps > tapsBefore && tapped.heldBy === null,
    `${tapped.taps - tapsBefore} taps, away ${away.touching[1] ? 'not seen' : 'seen'} (${Number(away.off?.[1]).toFixed(3)} m off), then ${Number(tapped.off?.[1]).toFixed(3)} m off`,
  );

  // With the eye at the sight, the right hand's squeeze 15 cm above the traverse crank's knob takes it; away from the sight it doesn't.
  const crankKnob = handle('crank');
  const above = [crankKnob[0], crankKnob[1] + 0.15, crankKnob[2]];
  iwsdk(['xr', 'animate-to'], { device: 'controller-right', position: gripFor(above), duration: 0.4 });
  await sleep(600);
  squeeze(1);
  await sleep(600);
  const notTaken = { crank: state('crank').heldBy, holding: evalInApp('window.__mechanisms.holding()').right };
  squeeze(0);
  await sleep(300);
  const lens = evalInApp('window.__sight.lens()');
  iwsdk(['xr', 'set-transform'], { device: 'headset', position: toRig(lens.at.map((v, i) => v + lens.facing[i] * 0.06)) });
  iwsdk(['xr', 'look-at'], { device: 'headset', target: toRig(lens.at.map((v, i) => v - lens.facing[i] * 20)) });
  await waitFor('the eye at the sight', () => evalInApp('window.__sight.state()').open, 6000).catch(() => null);
  squeeze(1);
  const blindTaken = await waitFor(
    'the crank taken blind',
    () => {
      const s = state('crank');
      return s.heldBy === 'right' && s;
    },
    3000,
  ).catch(() => state('crank'));
  check(
    'With the eye at the sight, a right-hand squeeze 15 cm from the traverse crank takes it (and not with the eye away)',
    notTaken.crank === null && notTaken.holding !== names.crank && blindTaken.heldBy === 'right',
    `away: ${notTaken.crank ?? 'not taken'}; at the sight: held by ${blindTaken.heldBy}`,
  );
  await letGoOf('crank');
  iwsdk(['xr', 'set-device-state'], {});
  await sleep(300);
  evalInApp('(window.__seats.reseat(), true)');
  await sleep(300);

  await menuButtonPress();
  await practice('turretForward');
  await menuButtonPress();
  const home = await waitFor(
    'the turret forward',
    () => {
      const s = turret();
      return Math.abs(s.yaw) < 1e-6 && s.elevation === 0 && s;
    },
    5000,
  ).catch(() => turret());
  const headHome = evalInApp('window.__turret.headInTurret()');
  check(
    'Forward turns the turret and the gun straight ahead, with the gunner still in the seat',
    Math.abs(home.yaw) < 1e-6 && home.elevation === 0 && Math.hypot(headHome[0] - headBefore[0], headHome[2] - headBefore[2]) < 0.05,
    `turret ${home.yawDeg.toFixed(2)}°, gun ${home.elevationDeg.toFixed(2)}°`,
  );
  // Back in the driver's seat for what follows.
  evalInApp("(window.__seats.ask('driver'), true)");
  await sleep(500);
  iwsdk(['xr', 'set-device-state'], {});
}

/**
 * 6j. The tank's sounds (F1.12): the driving, loading and firing steps
 *     before this one made their short sounds on the way (a gear going in,
 *     a shell rammed, the breech slammed, the shot and its casing). Driving
 *     raises the engine's note and roar, the gears whine and the tracks
 *     rumble (F6.1), each track sounding of what it is on (dirt road,
 *     grass, gravel); the pins squeak now and then, and in a hard turn at
 *     speed the tracks strain and squeak more; the traverse crank ticks; Practice → Tank sounds →
 *     Play each plays every short sound and Run through revs the engine;
 *     the volume sliders turn Master off and on and Engine down by itself. The emulator can't listen, so this checks what
 *     the page sends to Web Audio.
 */
async function tankSounds() {
  const audio = () => evalInApp('window.__audio.state()');
  const before = audio();
  const h = before.heard;
  // The drive's sounds (gears, the engine catching and stalling) are
  // checked at the end of part 2.
  check(
    'Loading and firing were heard: a shell rammed, the breech closing, the shot and its casing',
    h.ram >= 1 && h.breech >= 1 && h.shot >= 1 && h.casing >= 1,
    `${Object.entries(h)
      .map(([id, n]) => `${id} ${n}`)
      .join(', ')}; audio ${before.context}`,
  );

  iwsdk(['xr', 'set-device-state'], {});
  // Warm, so the engine is running whichever steps ran before (part 3 on
  // CI never starts it by hand).
  evalInApp("(window.__seats.ask('driver'), window.__drive.reset('warm'), true)");
  await sleep(400);
  const idle = audio();
  evalInApp('(window.__drive.set({ left: 1, right: 1, gear: 1, throttle: 0 }), true)');
  const driving = await waitFor(
    'the engine note to climb',
    () => {
      const a = audio();
      return a.engineHz > 80 && a.rumble > 0.2 && a;
    },
    8000,
  ).catch(() => audio());
  evalInApp('(window.__drive.set(null), window.__drive.reset(), true)');
  check(
    "Driving off raises the multibank's beat (40 Hz a bank at idle, 130 flat out) and its roar, the gears whine and each track rumbles and clatters",
    idle.engineHz >= 39 &&
      idle.engineHz < 60 &&
      idle.rumble < 0.01 &&
      idle.finalDrive === 0 &&
      driving.engineHz > 80 &&
      driving.engineHz <= 131 &&
      driving.load > 0.5 &&
      driving.roar > idle.roar * 2 &&
      driving.finalDrive > 0 &&
      driving.rumble > 0.2 &&
      driving.leftHz > 3 &&
      driving.rightHz > 3,
    `engine ${idle.engineHz.toFixed(0)} Hz at idle, ${driving.engineHz.toFixed(0)} Hz driving (throttle ${driving.load.toFixed(2)}, roar ${idle.roar.toFixed(2)} to ${driving.roar.toFixed(2)}); ` +
      `final drives ${driving.finalDrive.toFixed(2)}, rumble ${driving.rumble.toFixed(2)}, links ${driving.leftHz.toFixed(1)} and ${driving.rightHz.toFixed(1)} a second`,
  );

  // What each track is on (docs/audio.md, "What the tracks run on"): the tank put on the road up the range, astride
  // its east edge, on the grass beside it and on the course's gravel (on the biathlon ground since F5.13), facing north each time.
  const groundAt = async (x, z, want) => {
    evalInApp(`(window.__drive.place(${x}, ${z}, 0), true)`);
    return waitFor(
      `the tracks on ${want}`,
      () => {
        const a = audio();
        return `${a.ground.left}/${a.ground.right}` === want && a;
      },
      5000,
    ).catch(() => audio());
  };
  const onRoad = await groundAt(0, -100, 'dirt/dirt');
  const astride = await groundAt(4, -100, 'dirt/grass');
  const onGrass = await groundAt(30, -100, 'grass/grass');
  await toMap('biathlon');
  const onGravel = await groundAt(-256, -60, 'gravel/gravel');
  const grounds = [onRoad, astride, onGrass, onGravel].map((a) => `${a.ground.left}/${a.ground.right}`);
  check(
    'Each track sounds of what it is on: the dirt road, one track on the road and one on the verge, grass, and the gravel of the course',
    grounds.join(' ') === 'dirt/dirt dirt/grass grass/grass gravel/gravel' &&
      astride.top.left === onRoad.top.left &&
      astride.top.right === onGrass.top.right &&
      astride.gritHz.left > astride.gritHz.right * 1.5 &&
      onGrass.top.left < onRoad.top.left * 0.7 &&
      onGravel.top.left > onRoad.top.left &&
      onGravel.gritHz.left > onRoad.gritHz.left * 1.5,
    `${grounds.join(', ')}; clink ${onGrass.top.left.toFixed(2)} on grass, ${onRoad.top.left.toFixed(2)} on dirt, ${onGravel.top.left.toFixed(2)} on gravel; ` +
      `the ground's noise about ${onGrass.gritHz.left.toFixed(0)}, ${onRoad.gritHz.left.toFixed(0)} and ${onGravel.gritHz.left.toFixed(0)} Hz`,
  );
  // Driving up the course's east side: the gravel crunches under both tracks.
  evalInApp('(window.__drive.set({ left: 1, right: 1, gear: 1, throttle: 0 }), true)');
  const crunching = await waitFor(
    'the gravel to crunch',
    () => {
      const a = audio();
      return a.grit.left > 0.1 && a.grit.right > 0.1 && a;
    },
    8000,
  ).catch(() => audio());
  evalInApp('(window.__drive.set(null), true)');
  await toMap('training');
  evalInApp('(window.__drive.reset(), true)');
  check(
    "Driving on the gravel, the ground's own noise comes in under both tracks",
    crunching.ground.left === 'gravel' &&
      crunching.ground.right === 'gravel' &&
      crunching.grit.left > 0.1 &&
      crunching.grit.right > 0.1 &&
      onGravel.grit.left === 0,
    `standing ${onGravel.grit.left.toFixed(2)}, driving ${crunching.grit.left.toFixed(2)} and ${crunching.grit.right.toFixed(2)} on ${crunching.ground.left}`,
  );

  // A hard turn at speed: the tracks strain, the outer one most (the sideways push that, past THROW_WARN, puts up the
  // driver's sign), and the pins squeak far more often than driving straight. The run through held at its left turn at
  // speed, so slow frames can't miss it.
  const squeaks0 = audio().squeaks;
  evalInApp('(window.__audio.tour(25.6, true), true)');
  const straining = await waitFor(
    'the tracks to strain in the turn',
    () => {
      const a = audio();
      return a.strain > 0.8 && a.squeaks > squeaks0 && a;
    },
    10000,
  ).catch(() => audio());
  evalInApp('(window.__audio.state().tour && window.__audio.tour(), true)');
  check(
    'Driving straight the pins squeak now and then; in a hard turn at speed the tracks strain, the outer one most, and squeak far more',
    driving.strain === 0 &&
      driving.squeakRate > 0.2 &&
      driving.squeakRate < 1 &&
      straining.strain > 0.8 &&
      straining.strainSides.right > straining.strainSides.left &&
      straining.squeakRate > driving.squeakRate * 3 &&
      straining.squeaks > squeaks0,
    `straight: strain ${driving.strain.toFixed(2)}, ${driving.squeakRate.toFixed(2)} squeaks a second; turning: push ${straining.side.toFixed(2)} m/s², ` +
      `strain ${straining.strain.toFixed(2)} (left ${straining.strainSides.left.toFixed(2)}, right ${straining.strainSides.right.toFixed(2)}), ` +
      `${straining.squeakRate.toFixed(2)} squeaks a second, ${straining.squeaks - squeaks0} heard`,
  );

  // The gunner's traverse crank ticks as it turns: 0.3 of a turn a second, as a slow hand would (by the clock,
  // since a timer only gets a turn between the emulator's slow frames).
  evalInApp(
    '(window.__crankAt = performance.now(), window.__crankTimer = setInterval(() => { const now = performance.now(); window.__turret.crank(0.3 * (now - window.__crankAt) / 1000); window.__crankAt = now; }, 30), true)',
  );
  const ticking = await waitFor(
    'the crank to tick',
    () => {
      const a = audio();
      return a.handHz > 1 && a;
    },
    8000,
  ).catch(() => audio());
  evalInApp('(clearInterval(window.__crankTimer), true)');
  const quiet = await waitFor(
    'the crank to fall quiet',
    () => {
      const a = audio();
      return a.handHz < 0.5 && a;
    },
    8000,
  ).catch(() => audio());
  const ear = ticking.ear;
  check(
    "The handwheels' gears tick while the crank turns, and the sounds are heard from the player's head in the tank",
    ticking.handHz > 1 && quiet.handHz < 0.5 && Math.abs(ear[0]) < 1.2 && ear[1] > 0.8 && ear[1] < 2.6 && Math.abs(ear[2]) < 2.6,
    `${ticking.handHz.toFixed(1)} ticks a second turning, ${quiet.handHz.toFixed(1)} after; ear at (${ear.map((v) => v.toFixed(2)).join(', ')})`,
  );

  await menuButtonPress();
  const heard0 = audio().heard;
  await menuClick('menu-audio-play');
  const played = await waitFor(
    'every short sound played',
    () => {
      const now = audio().heard;
      return Object.keys(now).every((id) => now[id] > heard0[id]) && now;
    },
    16000,
  ).catch(() => audio().heard);
  const line = evalInApp("window.__gameMenu.text('menu-audio-status')");
  check(
    'Practice → Tank sounds → Play each plays every short sound, and the menu says whether sound is on',
    Object.keys(played).every((id) => played[id] > heard0[id]) && line.length > 0,
    `${Object.keys(played)
      .filter((id) => played[id] > heard0[id])
      .join(', ')}; "${line}"`,
  );

  // Run through: the tour takes the engine up out of gear within a few seconds; pressed again, it stops. The rev
  // standing still lasts about 3 s of the tour's wall clock, which a slow runner's ray click (up to 3 s held) and
  // polls through the CLI can step right over, so the page itself keeps the highest standing reading it sees.
  evalInApp(
    '(window.__tourPeak = null, window.__tourTimer = setInterval(() => { const a = window.__audio.state(); ' +
      'if (a.tour && a.rumble < 0.01 && !(window.__tourPeak && window.__tourPeak.engineHz >= a.engineHz)) window.__tourPeak = a; }, 50), true)',
  );
  await menuClick('menu-audio-tour');
  const touring = await waitFor(
    'the tour to rev the engine',
    () => {
      const a = evalInApp('window.__tourPeak');
      return a && a.engineHz > 100 && a;
    },
    12000,
  ).catch(() => evalInApp('window.__tourPeak') ?? audio());
  evalInApp('(clearInterval(window.__tourTimer), true)');
  const tourLine = evalInApp("window.__gameMenu.text('menu-audio-status')");
  await menuClick('menu-audio-tour');
  const toured = await waitFor(
    'the tour to stop',
    () => {
      const a = audio();
      return !a.tour && a.engineHz < 60 && a;
    },
    8000,
  ).catch(() => audio());
  check(
    'Practice → Tank sounds → Run through revs the engine with the tank standing still, and stops when pressed again',
    touring.tour && touring.engineHz > 100 && touring.rumble < 0.01 && !toured.tour && toured.engineHz < 60,
    `touring: engine ${touring.engineHz.toFixed(0)} Hz, "${tourLine}"; after: ${toured.tour ? 'still touring' : 'stopped'}, engine ${toured.engineHz.toFixed(0)} Hz`,
  );

  // The volume sliders (docs/volume.md): - steps Master down a tenth, a touch at the track's left end turns it off
  // (the audio stopped), at its right end full again; a touch half way along Engine turns the engine's group down to
  // a quarter of its gain and leaves Effects alone.
  await menuClick('vol-sound-down');
  const stepped = await waitFor(
    'Master down a step',
    () => {
      const a = audio();
      return a.sound === 0.9 && a;
    },
    5000,
  ).catch(() => audio());
  const steppedText = evalInApp("window.__gameMenu.text('vol-sound-value')");
  await menuTouch('vol-sound-track', 0.01);
  const off = await waitFor(
    'the sounds off',
    () => {
      const a = audio();
      return a.sound === 0 && a.context === 'suspended' && a;
    },
    5000,
  ).catch(() => audio());
  const offText = evalInApp("window.__gameMenu.text('vol-sound-value')");
  await menuTouch('vol-sound-track', 0.99);
  const on = await waitFor(
    'the sounds back on',
    () => {
      const a = audio();
      return a.sound === 1 && a;
    },
    5000,
  ).catch(() => audio());
  await menuTouch('vol-enginevol-track', 0.5);
  const half = await waitFor(
    'the engine at half',
    () => {
      const a = audio();
      return Math.abs(a.engineVolume - 0.25) < 0.02 && a;
    },
    5000,
  ).catch(() => audio());
  const halfText = evalInApp("window.__gameMenu.text('vol-enginevol-value')");
  await menuTouch('vol-enginevol-track', 0.99);
  const engineBack = await waitFor(
    'the engine back to full',
    () => {
      const a = audio();
      return a.engineVolume > 0.98 && a;
    },
    5000,
  ).catch(() => audio());
  check(
    'Sound and view → the volume sliders: - steps Master down, its track turns the sound off and full again, and Engine half way quarters only the engine',
    stepped.sound === 0.9 &&
      steppedText === '90%' &&
      off.sound === 0 &&
      offText === 'Off' &&
      off.context === 'suspended' &&
      on.sound === 1 &&
      Math.abs(half.engineVolume - 0.25) < 0.02 &&
      half.effectsVolume > 0.98 &&
      halfText === '50%' &&
      engineBack.engineVolume > 0.98,
    `master ${stepped.sound} ("${steppedText}"), then ${off.sound} ("${offText}", ${off.context}), then ${on.sound} (${on.context}); ` +
      `engine slider "${halfText}": gains engine ${half.engineVolume.toFixed(3)}, effects ${half.effectsVolume.toFixed(3)}; back ${engineBack.engineVolume.toFixed(3)}`,
  );
  await menuButtonPress();
  iwsdk(['xr', 'set-device-state'], {});
}

/**
 * 6e. The driver's station (F1.5): in the driver's seat, both hands take
 *     the tillers and push them forwards: the tank drives on them (not the
 *     sticks), the gloves closed on the handles and the gauges reading
 *     speed and RPM; let go, they spring back and the tank stops. With the
 *     Gearbox on Clutch, the hand moves the gear lever from 2nd to 3rd
 *     without the clutch: the gears grind; the clutch in, 3rd goes in; let
 *     go near 1st, the lever drops into its notch (F1.16). The
 *     hand throttle pushed forwards raises the idle and stays where it is
 *     left.
 */
async function driverStation() {
  const station = () => evalInApp('window.__driverStation.state()');
  const gauges = () => evalInApp('window.__driverStation.gauges()');
  const tank = () => evalInApp('window.__drive.state()');
  const handle = (id, deg) => evalInApp(`window.__driverStation.handle(${JSON.stringify(id)}${deg === undefined ? '' : `, ${deg}`})`);
  const squeeze = (device, value) => iwsdk(['xr', 'set-gamepad-state'], { device, buttons: [{ index: SQUEEZE, value }] });
  const handTo = (device, p, duration = 0.4) => iwsdk(['xr', 'animate-to'], { device, position: toOrigin(p), duration });
  // A slow runner can take a few hundred ms to draw the frame the grab lands on: wait for it.
  const take = async (device, id) => {
    handTo(device, handle(id));
    await sleep(600);
    squeeze(device, 1);
    const hand = device.replace('controller-', '');
    await waitFor(`the ${hand} hand on the ${id}`, () => station().heldBy[id] === hand, 3000, 100).catch(() => {});
  };

  iwsdk(['xr', 'set-device-state'], {});
  await sleep(300);
  evalInApp('(window.__drive.set(null), window.__drive.reset(), true)');
  const usable = await waitFor(
    "the driver's seat",
    () => {
      const s = station();
      return s.usable && s;
    },
    5000,
  ).catch(() => station());
  check("In the driver's seat the station's controls can be used", usable.usable, JSON.stringify(usable.angles));

  // Both tillers forwards.
  await take('controller-left', 'tillerLeft');
  await take('controller-right', 'tillerRight');
  const held = station();
  // The second glove is still closing on its handle a frame or two after the grab.
  const gloves = () => evalInApp('[window.__ownHands.locked("left"), window.__ownHands.locked("right")]');
  const locked = await waitFor(
    'both gloves on the tillers',
    () => {
      const g = gloves();
      return g[0] > 0.9 && g[1] > 0.9 && g;
    },
    3000,
    100,
  ).catch(() => gloves());
  check(
    'Squeezing at the tillers takes hold of both, the gloves closed on them',
    held.heldBy.tillerLeft === 'left' && held.heldBy.tillerRight === 'right' && locked[0] > 0.9 && locked[1] > 0.9,
    `held by ${held.heldBy.tillerLeft} and ${held.heldBy.tillerRight}, gloves ${locked.map((v) => v.toFixed(2)).join(' and ')} on`,
  );
  handTo('controller-right', handle('tillerRight', 25));
  handTo('controller-left', handle('tillerLeft', 25));
  const pushed = await waitFor(
    'both tillers forwards',
    () => {
      const s = station();
      return s.left > 0.8 && s.right > 0.8 && s;
    },
    5000,
  ).catch(() => station());
  // The CLI moves one controller after the other: start the run once both are forwards.
  evalInApp('(window.__drive.reset(), true)');
  const driving = await waitFor(
    'the tank to drive on the tillers',
    () => {
      const t = tank();
      return t.speed > 1.5 && t;
    },
    10000,
  ).catch(() => tank());
  const readings = gauges();
  check(
    'Both tillers pushed forwards drive the tank straight ahead',
    pushed.tillersHeld && driving.speed > 1.5 && Math.abs(driving.yawRate) < 0.02,
    `tillers ${pushed.left.toFixed(2)} and ${pushed.right.toFixed(2)} (${pushed.angles.tillerLeft.toFixed(1)}° and ${pushed.angles.tillerRight.toFixed(1)}°), ${driving.speed.toFixed(1)} m/s`,
  );
  check(
    'The gauges read the tank: speed and RPM up, coolant, oil and fuel in range',
    Math.abs(readings.speed - driving.speed * 3.6) < 2 &&
      readings.rpm > 1500 &&
      readings.coolant > 10 &&
      readings.coolant < 120 &&
      readings.oil > 2 &&
      readings.fuel > 0.9,
    `${readings.speed.toFixed(1)} km/h, ${readings.rpm.toFixed(0)} rpm, ${readings.coolant.toFixed(0)} °C, ${readings.oil.toFixed(1)} bar, fuel ${readings.fuel.toFixed(2)}`,
  );
  iwsdk(['xr', 'set-transform'], { device: 'headset', position: toOrigin([-0.35, 1.55, -1.45]) });
  iwsdk(['xr', 'look-at'], { device: 'headset', target: toOrigin([-0.45, 0.95, -2.2]) });
  await sleep(300);
  iwsdk(['browser', 'screenshot', '--output-file', 'artifacts/xr-driver-station.png'], {});
  squeeze('controller-left', 0);
  squeeze('controller-right', 0);
  const stopped = await waitFor(
    'the tank to stop',
    () => {
      const s = station();
      const t = tank();
      return (
        !s.tillersHeld && Math.abs(s.angles.tillerLeft) < 1 && Math.abs(s.angles.tillerRight) < 1 && Math.abs(t.speed) < 0.01 && { s, t }
      );
    },
    10000,
  ).catch(() => ({ s: station(), t: tank() }));
  check(
    'Let go, the tillers spring back upright and the tank stops',
    !stopped.s.tillersHeld && Math.abs(stopped.s.angles.tillerLeft) < 1 && Math.abs(stopped.t.speed) < 0.01,
    `tillers at ${stopped.s.angles.tillerLeft.toFixed(1)}° and ${stopped.s.angles.tillerRight.toFixed(1)}°, ${stopped.t.speed.toFixed(2)} m/s`,
  );
  iwsdk(['xr', 'set-device-state'], {});
  await sleep(300);

  // The gear lever by hand (F1.16): with the automatic box it moves by itself; with the Clutch (the menu's Gearbox
  // row) the hand works it, from 2nd up to 3rd without the clutch grinds, the clutch (left trigger) puts it in, and let
  // go near 1st it drops into the notch.
  const before = station();
  evalInApp('(window.__gameMenu.click("row-gearbox-2"), true)');
  await sleep(300);
  // Taken over from the automatic box the lever starts in neutral: put it in 2nd.
  evalInApp('(window.__drive.set({ gear: 2 }), window.__drive.set(null), true)');
  await sleep(300);
  const trigger = (device, value) => iwsdk(['xr', 'set-gamepad-state'], { device, buttons: [{ index: 0, value }] });
  trigger('controller-left', 1);
  await waitFor('2nd in with the clutch held', () => tank().gear === 2, 5000).catch(() => null);
  trigger('controller-left', 0);
  await take('controller-left', 'gear');
  const onLever = station();
  handTo('controller-left', handle('gear', 4), 0.3);
  await sleep(400);
  // The clutch let out in 2nd at a halt has stalled the engine by now, and with the engine stopped and the tank still
  // nothing in the box turns, so a gear goes in without grinding (John's note, 20 November 2026). Out of gear between
  // 2nd and 3rd, start it again: the gears grind against a running engine.
  evalInApp('(window.__drive.engine("start"), true)');
  await waitFor('the engine running', () => tank().running, 3000).catch(() => null);
  handTo('controller-left', handle('gear', 8), 0.3);
  // Read in one go: the station counts a grind on the frame the tank starts grinding.
  const both = () => evalInApp('({ s: window.__driverStation.state(), t: window.__drive.state(), sign: window.__drive.sign })');
  const grinding = await waitFor(
    'the gears to grind',
    () => {
      const b = both();
      return b.t.grinding && b.s.gear === 3 && b.s.grinds > before.grinds && b;
    },
    6000,
  ).catch(() => both());
  check(
    'With the Clutch, moving the gear lever from 2nd to 3rd without the clutch grinds the gears',
    onLever.heldBy.gear === 'left' &&
      grinding.t.grinding &&
      grinding.t.gear === 0 &&
      grinding.s.grinds > before.grinds &&
      grinding.sign.startsWith('Gears grinding'),
    `lever held by ${onLever.heldBy.gear} at ${grinding.s.angles.gear.toFixed(1)}° (gear ${grinding.s.gear}), box in gear ${grinding.t.gear}, ${grinding.s.grinds - before.grinds} grind(s), sign "${grinding.sign}"`,
  );
  trigger('controller-left', 1);
  const shifted = await waitFor(
    '3rd to go in',
    () => {
      const t = tank();
      return t.gear === 3 && !t.grinding && t;
    },
    6000,
  ).catch(() => tank());
  check(
    'The clutch (left trigger) in, 3rd goes in',
    shifted.gear === 3 && !shifted.grinding && station().shifts > before.shifts,
    `gear ${shifted.gear}, ${station().shifts - before.shifts} shift(s)`,
  );
  // The clutch pedal goes down with it (John's headset note, 20 November 2026).
  const pedal = await waitFor(
    'the clutch pedal down',
    () => {
      const s = station();
      return s.pedals.clutch > 0.5 && s;
    },
    3000,
  ).catch(() => station());
  check(
    'The clutch pedal is drawn pressed while the clutch (left trigger) is held',
    pedal.pedals.clutch > 0.5,
    `clutch pedal ${pedal.pedals.clutch.toFixed(2)}, accelerator ${pedal.pedals.accelerator.toFixed(2)}`,
  );
  // Back past 2nd, let go near 1st: it drops into its notch and 1st goes in.
  handTo('controller-left', handle('gear', 0), 0.3);
  await sleep(400);
  handTo('controller-left', handle('gear', -10), 0.3);
  await sleep(500);
  squeeze('controller-left', 0);
  const first = await waitFor(
    '1st',
    () => {
      const s = station();
      const t = tank();
      return t.gear === 1 && Math.abs(s.angles.gear + 8) < 1 && { s, t };
    },
    6000,
  ).catch(() => ({ s: station(), t: tank() }));
  check(
    'The gear lever let go near 1st drops into its notch and 1st goes in',
    first.t.gear === 1 && Math.abs(first.s.angles.gear + 8) < 1,
    `lever at ${first.s.angles.gear.toFixed(1)}°, gear ${first.t.gear}`,
  );
  trigger('controller-left', 0);
  evalInApp('(window.__gameMenu.click("row-gearbox-0"), true)');
  iwsdk(['xr', 'set-device-state'], {});
  await sleep(300);
  // The clutch let out in 1st at a halt stalls the engine (F1.17): start it again for the hand throttle.
  evalInApp('(window.__drive.engine("start"), true)');

  // The hand throttle: forwards raises the idle, and it stays where it is left.
  await take('controller-left', 'throttle');
  handTo('controller-left', handle('throttle', 40));
  await sleep(600);
  squeeze('controller-left', 0);
  const revving = await waitFor(
    'the idle to rise',
    () => {
      const t = tank();
      return t.rpm > 1400 && t;
    },
    6000,
  ).catch(() => tank());
  await sleep(500);
  const left = station();
  check(
    'The hand throttle pushed forwards raises the idle and stays there when let go',
    left.throttle > 0.95 && left.angles.throttle > 38 && revving.rpm > 1400 && Math.abs(revving.speed) < 0.01,
    `throttle ${left.throttle.toFixed(2)} at ${left.angles.throttle.toFixed(1)}°, ${revving.rpm.toFixed(0)} rpm at ${revving.speed.toFixed(2)} m/s`,
  );
  iwsdk(['xr', 'set-device-state'], {});
  await sleep(300);
  await take('controller-left', 'throttle');
  handTo('controller-left', handle('throttle', 0));
  await sleep(600);
  squeeze('controller-left', 0);
  iwsdk(['xr', 'set-device-state'], {});
  await sleep(300);

  // The parking brake (F1.18): pulled up, it ratchets on, lights its lamp and holds the tank against the tillers;
  // pushed down without the trigger the ratchet holds it; with the trigger held it goes down and comes off.
  evalInApp('(window.__drive.parkingBrake(false), window.__drive.place(0, 0, 0), true)');
  await take('controller-left', 'brake');
  handTo('controller-left', handle('brake', 0), 0.5);
  const braked = await waitFor(
    'the parking brake on',
    () => {
      const s = station();
      return s.parkingBrake && s;
    },
    4000,
  ).catch(() => station());
  squeeze('controller-left', 0);
  await sleep(300);
  const lamp = () => evalInApp('window.__driverStation.engine().lamps.brake');
  check(
    'The parking brake lever pulled up by the left hand ratchets on and lights its lamp',
    braked.parkingBrake && braked.angles.brake < 20 && lamp(),
    `lever at ${braked.angles.brake.toFixed(1)}°, ${braked.parkingBrake ? 'on' : 'off'}, lamp ${lamp()}`,
  );
  evalInApp('(window.__drive.set({ left: 1, right: 1 }), true)');
  await sleep(1500);
  const against = evalInApp('({ t: window.__drive.state(), sign: window.__drive.sign })');
  evalInApp('(window.__drive.set(null), true)');
  // No pop-up says so any more (John, 4 December 2026): the lever and its lamp do.
  check(
    "With the parking brake on the tillers don't move the tank, and no pop-up says so",
    Math.abs(against.t.speed) < 0.01 && against.t.running && !against.sign.includes('Parking brake'),
    `${against.t.speed.toFixed(2)} m/s, sign "${against.sign}"`,
  );
  await take('controller-left', 'brake');
  handTo('controller-left', handle('brake', 30), 0.4);
  await sleep(700);
  const ratcheted = station();
  trigger('controller-left', 1);
  handTo('controller-left', handle('brake', 35), 0.4);
  const off = await waitFor(
    'the parking brake off',
    () => {
      const s = station();
      return !s.parkingBrake && s.angles.brake > 30 && s;
    },
    4000,
  ).catch(() => station());
  trigger('controller-left', 0);
  squeeze('controller-left', 0);
  await sleep(300);
  check(
    'Pushed down, the ratchet holds it until the trigger frees it, squeezing the release latch; then it goes down and the lamp goes out',
    ratcheted.parkingBrake && ratcheted.latch < 0.5 && !off.parkingBrake && off.latch > 0.5 && !lamp(),
    `pushed without the trigger ${ratcheted.angles.brake.toFixed(1)}° (${ratcheted.parkingBrake ? 'on' : 'off'}, latch ${ratcheted.latch.toFixed(2)}), with it ${off.angles.brake.toFixed(1)}° (latch ${off.latch.toFixed(2)}), lamp ${lamp()}`,
  );
  iwsdk(['xr', 'set-device-state'], {});
}

async function main() {
  mkdirSync(`${ROOT}/artifacts`, { recursive: true });
  await ensureRuntime();
  startedAt = Date.now();
  // Start from the game's defaults: settings a run saves (an Engine start of
  // Full procedure, a seat) stay in the managed browser's profile, and the
  // rerun after a stalled browser (or a local run after one stopped part
  // way) would start with them.
  // The gun's scatter, the biathlon's ranges picked afresh each race and
  // where a fight puts the enemy (F5.7b) are random: the test turns them off
  // (as `scatter=0&boardranges=0&random=0` in the URL would), and its own
  // checks of them set them on purpose. The parking
  // brake starts on in the game (F1.18): the test starts with it off
  // (`brake=0`), as its driving steps drive at once, and its own check of
  // the brake sets it.
  evalInApp(
    '(localStorage.clear(), localStorage.setItem("track-barrel.settings", "scatter=0&boardranges=0&brake=0&devmenu=1&random=0"), true)',
  );

  try {
    iwsdk(['browser', 'reload'], {});
  } catch (error) {
    // On CI the first reload after start-up has died with no output, and the managed browser has not come back by
    // itself (runtime status and wait never relaunch it): relaunch it explicitly, wait for its bridge, retry once.
    console.log(`Reload failed, relaunching the managed browser and retrying once: ${error.message}`);
    const lifecycle = () => {
      try {
        const { state, failures, nextAction, history } = iwsdk(['runtime', 'status'], {}).result.browser.lifecycle;
        return JSON.stringify({ state, failures, nextAction, last: history?.at(-1) });
      } catch (statusError) {
        return statusError.message;
      }
    };
    console.log(`Runtime: ${lifecycle()}`);
    try {
      iwsdk(['runtime', 'recover'], {});
    } catch (recoverError) {
      console.log(`Recover: ${recoverError.message}`);
    }
    await waitFor('managed browser', () => iwsdk(['dev', 'status']).state?.browserCommandReady === true, 180000, 2000).catch(
      (waitError) => {
        console.log(`Runtime: ${lifecycle()}`);
        throw waitError;
      },
    );
    iwsdk(['browser', 'reload'], {});
  }
  if (process.env.THROTTLE) {
    // Slow the page's CPU, to see how the checks fare on a slow CI runner.
    const file = 'artifacts/.throttle.mjs';
    writeFileSync(
      `${ROOT}/${file}`,
      `export default async function run({ cdp }) {\n  await cdp.send('Emulation.setCPUThrottlingRate', { rate: ${Number(process.env.THROTTLE)} });\n  return true;\n}\n`,
    );
    try {
      iwsdk(['browser', 'run', file]);
    } finally {
      rmSync(`${ROOT}/${file}`, { force: true });
    }
  }
  await waitFor('XR offer after reload', () => {
    const { result } = iwsdk(['xr', 'status'], {});
    return result.sessionOffered || result.sessionActive;
  });
  if (!iwsdk(['xr', 'status'], {}).result.sessionActive) {
    iwsdk(['xr', 'enter'], {});
  }
  // Reset the emulated headset and controllers (buttons, poses) left over
  // from any earlier session.
  iwsdk(['xr', 'set-device-state'], {});
  iwsdk(['xr', 'set-gamepad-state'], { device: 'controller-right', buttons: [{ index: SQUEEZE, value: 0 }] });
  appRunning = true;
  check('XR session active', iwsdk(['xr', 'status'], {}).result.sessionActive);
  await sleep(500);
  if (inPart(1)) await partOne();
  else await playSolo();
  if (inPart(2)) await partTwo();
  if (inPart(3)) await partThree();
  if (inPart(4)) await partFour();
  if (inPart(5)) await partFive();
  if (inPart(6)) await partSix();
  await lastChecks();
}

/**
 * Part 1: the start screen and menu, calibration, the hands, the seats and
 * eye height, the frame rate, the gunsight spike, tracked hands, the
 * biathlon race and the ammunition types (and, nightly, the lever test,
 * the mechanism kit and riding the tank).
 */
/**
 * 0c. The field menu (docs/game-menu.md): with the `devmenu` setting off, Y
 *     opens HQ's field menu in front of the player instead of the Dev menu;
 *     its Settings page changes the vignette at a ray click; B goes back to
 *     the field menu and Y shuts it. (The other steps keep `devmenu` on, so
 *     Y opens the Dev menu as before.)
 */
async function theFieldMenu() {
  const press = async (device) => {
    const holdMs = Math.max(300, 2.5 * slowestFrameMs());
    iwsdk(['xr', 'set-gamepad-state'], { device, buttons: [{ index: 4, value: 1 }] });
    await sleep(holdMs);
    iwsdk(['xr', 'set-gamepad-state'], { device, buttons: [{ index: 4, value: 0 }] });
    await sleep(300);
  };
  const hq = () =>
    evalInApp(
      '({ page: window.__startScreen.page, visible: window.__startScreen.visible, tab: window.__startScreen.tab, dev: window.__gameMenu.open, crew: window.__startScreen.text("field-crew") })',
    );
  evalInApp('(window.__settings.devmenu = false, true)');
  await press('controller-left');
  const field = await waitFor(
    'the field menu',
    () => {
      const s = hq();
      return s.page === 'field' && s.visible ? s : null;
    },
    5000,
  ).catch(() => hq());
  iwsdk(['browser', 'screenshot', '--output-file', 'artifacts/xr-field-menu.png'], {});
  await rayClick(elementPosition('start-panel', 'field-settings'), panelYaw('start-panel'));
  const settingsPage = hq();
  const vignette = () => evalInApp('({ v: window.__settings.vignette, lit: window.__startScreen.selected("set-row-0-1") })');
  const before = evalInApp('window.__settings.vignette');
  await rayClick(elementPosition('start-panel', 'set-row-0-1'), panelYaw('start-panel'));
  const light = vignette();
  await press('controller-right');
  const backed = hq();
  await press('controller-left');
  const shut = hq();
  // Put the vignette back as it was, and Y back on the Dev menu for the steps after.
  evalInApp(
    `(() => { const s = window.__startScreen; s.y(); s.click('field-settings'); const i = [0, 0.3, 0.5, 0.8].indexOf(${before}); if (i >= 0) s.click('set-row-0-' + i); s.y(); window.__settings.devmenu = true; return true; })()`,
  );
  check(
    'Y opens the field menu in front of the player, its Settings set the vignette, B goes back and Y shuts it',
    field.page === 'field' &&
      field.visible &&
      !field.dev &&
      // The crew line names the crew too (docs/crew-names.md).
      field.crew === `Playing alone. Your crew: ${evalInApp('window.__net.crew().name')}.` &&
      settingsPage.page === 'settings' &&
      settingsPage.tab === 'comfort' &&
      light.v === 0.3 &&
      light.lit &&
      backed.page === 'field' &&
      shut.page === null &&
      !shut.visible,
    `${JSON.stringify(field)}, then ${JSON.stringify(settingsPage)}, vignette ${JSON.stringify(light)}, after B ${backed.page}, after Y ${shut.page}`,
  );
}

async function partOne() {
  await startScreenAndMenu();
  await theFieldMenu();
  await calibrationStep();
  const ownHands = evalInApp('({ shown: window.__ownHands.shown(), right: window.__ownHands.position("right") })');
  check(
    'This player sees their own hands',
    ownHands.shown.length === 2,
    `shown: ${ownHands.shown.join(', ') || 'none'}, right at ${fmt(ownHands.right)}`,
  );
  // 1a. Phase 3 posed hands: the fingers follow the controller's trigger,
  //     grip and touch sensors. A picture of each named pose, held up in
  //     front of the face against the sky.
  iwsdk(['xr', 'set-transform'], { device: 'headset', position: { x: 0.5, y: 1.6, z: 0 } });
  iwsdk(['xr', 'look-at'], { device: 'headset', target: { x: 2, y: 1.75, z: 0 } });
  iwsdk(['xr', 'set-transform'], {
    device: 'controller-right',
    position: { x: 0.8, y: 1.6, z: 0.09 },
    orientation: { pitch: -45, yaw: 0, roll: 0 },
  });
  iwsdk(['xr', 'set-transform'], {
    device: 'controller-left',
    position: { x: 0.8, y: 1.6, z: -0.09 },
    orientation: { pitch: -45, yaw: 0, roll: 0 },
  });
  const handPoses = {
    // Trigger (0) and thumbstick (2) touch sensors, trigger and grip (1) pulls.
    flat: [
      { index: 0, value: 0, touched: false },
      { index: 1, value: 0 },
      { index: 2, value: 0, touched: false },
    ],
    fist: [
      { index: 0, value: 1, touched: true },
      { index: 1, value: 1 },
      { index: 2, value: 0, touched: true },
    ],
    point: [
      { index: 0, value: 0, touched: false },
      { index: 1, value: 1 },
      { index: 2, value: 0, touched: true },
    ],
    'thumbs-up': [
      { index: 0, value: 1, touched: true },
      { index: 1, value: 1 },
      { index: 2, value: 0, touched: false },
    ],
  };
  // Touch something first: until a controller reports a touch, its sensors
  // count as unknown and the hand rests on the controller.
  iwsdk(['xr', 'set-gamepad-state'], { device: 'controller-right', buttons: [{ index: 2, value: 0, touched: true }] });
  iwsdk(['xr', 'set-gamepad-state'], { device: 'controller-left', buttons: [{ index: 2, value: 0, touched: true }] });
  await sleep(200);
  const posesSeen = [];
  for (const [name, buttons] of Object.entries(handPoses)) {
    iwsdk(['xr', 'set-gamepad-state'], { device: 'controller-right', buttons });
    iwsdk(['xr', 'set-gamepad-state'], { device: 'controller-left', buttons });
    const seen = await waitFor(
      `the ${name} pose`,
      () => {
        const p = evalInApp('[window.__ownHands.pose("left"), window.__ownHands.pose("right")]');
        return p[0] === name && p[1] === name && p;
      },
      5000,
    ).catch(() => evalInApp('[window.__ownHands.pose("left"), window.__ownHands.pose("right")]'));
    posesSeen.push(`${name}: ${seen.join('/')}`);
    iwsdk(['browser', 'screenshot', '--output-file', `artifacts/xr-hands-${name}.png`], {});
  }
  check(
    'The controllers pose the hands: flat, fist, pointing and thumbs-up',
    posesSeen.every((line) => {
      const [name, seen] = line.split(': ');
      return seen === `${name}/${name}`;
    }),
    posesSeen.join(', '),
  );
  for (const device of ['controller-right', 'controller-left']) {
    iwsdk(['xr', 'set-gamepad-state'], {
      device,
      buttons: [
        { index: 0, value: 0, touched: false },
        { index: 1, value: 0 },
        { index: 2, value: 0, touched: false },
      ],
    });
  }
  iwsdk(['xr', 'set-device-state'], {});

  await seatStep();

  // 1c. Eye height (F1.2): the menu's +5 cm raises the eyes above the
  //     driver's eye point, hands too; standing up out of the chair fades
  //     the view under the roof.
  const bodyState = () =>
    evalInApp(
      '({ ...window.__body.state, head: window.__seats.head(), eye: window.__seats.eye("driver"), roof: window.__seats.fixes.roof, fade: window.__seats.fade, hand: window.__ownHands.position("right") })',
    );
  const level = bodyState();
  evalInApp('(window.__body.choose({ raise: 0.05, seated: true }), true)');
  const raised = await waitFor(
    'the eyes 5 cm up',
    () => {
      const b = bodyState();
      return Math.abs(b.head[1] - (b.eye[1] + 0.05)) < 0.005 && b;
    },
    5000,
  ).catch(() => bodyState());
  check(
    "The menu's eye height raises the eyes 5 cm above the seat's eye point, hands too",
    Math.abs(raised.head[1] - (raised.eye[1] + 0.05)) < 0.005 && Math.abs(raised.hand[1] - level.hand[1] - 0.05) < 0.005,
    `head at ${raised.head[1].toFixed(3)} m for ${(raised.eye[1] + 0.05).toFixed(3)}, right hand ${(raised.hand[1] - level.hand[1]).toFixed(3)} m higher`,
  );
  evalInApp('(window.__body.choose({ raise: 0, seated: true }), true)');
  const now1c = iwsdk(['xr', 'get-transform'], { device: 'headset' }).result.position;
  iwsdk(['xr', 'set-transform'], { device: 'headset', position: { x: now1c.x, y: now1c.y + 0.32, z: now1c.z } });
  // Mirrors the driver's headUp in src/sim/cabin.ts: the hull roof (1.8 m) less EYE_CLEARANCE (9 cm); black 4 cm above.
  const top = 1.8 - 0.09;
  const stood = await waitFor(
    'the view to fade under the roof',
    () => {
      const b = bodyState();
      return b.roof > level.roof && b.fade > 0.99 && b;
    },
    5000,
  ).catch(() => bodyState());
  check(
    'Standing up out of the seat fades the view under the roof, the seat staying where it was',
    stood.roof > level.roof && stood.fade > 0.99 && Math.abs(stood.head[1] - (level.head[1] + 0.32)) < 0.005,
    `head at ${stood.head[1].toFixed(3)} m, roof stop at ${top.toFixed(3)} m, fade ${stood.fade.toFixed(2)}, ${stood.roof - level.roof} time(s)`,
  );
  iwsdk(['xr', 'set-device-state'], {});
  await sleep(300);

  // 2. The frame-rate system ran when the session started.
  const rateLog = await waitFor(
    'frame-rate log',
    () => iwsdk(['browser', 'logs'], { count: 200, since: startedAt }).result.find((e) => e.message.includes('[FrameRate]')),
    15000,
  ).catch(() => null);
  check('90 Hz requested on session start', rateLog !== null, rateLog?.message);

  // 2b. The platform report (spike S8) describes the emulated Quest 3.
  const platform = await waitFor(
    'platform report',
    () => evalInApp('window.__platform.mine && window.__platform.mine.inputs.length > 0 ? window.__platform.mine : null'),
    10000,
  ).catch(() => null);
  check(
    'Platform report lists the session',
    platform !== null && platform.hzSource === 'reported' && platform.canSetRate && platform.inputs.some((i) => i.includes('controller')),
    platform
      ? `${platform.hz} Hz ${platform.hzSource}, multiview ${platform.multiview}, layers ${platform.layers}, ${platform.buffer}, [${platform.inputs.join('; ')}], features [${platform.features.join(', ')}]`
      : 'none',
  );

  // 2c. Spike S1, the gunsight: Practice "Go to it" puts the head just
  //     behind the eyepiece; leaning in to 6 cm opens it and the second
  //     camera renders a picture with something in it (screenshots straight
  //     ahead and laid on the 500 m target); leaning back closes it and the
  //     rendering stops; "Draw: always" renders from anywhere; the menu's
  //     size button changes the texture.
  await sightStep();

  // 5b-5c. The lever test and the mechanism kit's bench (nightly only).
  if (EXTRAS) await leverTestAndBench();

  const tillers = () => evalInApp('window.__lever.tillers()');
  // 6. Spike S9: tracked hands, gripping by pinching (the emulator's hands
  //    can pinch but not make a fist; fists are unit-tested).
  iwsdk(['xr', 'set-input-mode'], { mode: 'hand' });
  await sleep(500);
  const pinching = () => evalInApp('({ ...window.__grip.state.right })');
  const open = pinching();
  iwsdk(['xr', 'set-select-value'], { device: 'hand-right', value: 1 });
  const pinched = await waitFor(
    'the pinch to grip',
    () => {
      const g = pinching();
      return g.pressed ? g : null;
    },
    3000,
  ).catch(() => pinching());
  iwsdk(['xr', 'set-select-value'], { device: 'hand-right', value: 0 });
  const letGo = await waitFor(
    'the grip to let go',
    () => {
      const g = pinching();
      return !g.pressed ? g : null;
    },
    3000,
  ).catch(() => pinching());
  check(
    'A tracked hand grips with a pinch and lets go',
    !open.pressed && pinched.pressed && pinched.hand && !letGo.pressed,
    `before ${JSON.stringify(open)}, pinched ${JSON.stringify(pinched)}, released ${JSON.stringify(letGo)}`,
  );
  await sleep(500);
  const handOffset = (side) => {
    const { result } = iwsdk(['xr', 'get-transform'], { device: `hand-${side}` });
    const grip = evalInApp(
      `window.__debug.world.player.gripSpaces.${side}.getWorldPosition(window.__debug.world.player.position.clone()).toArray()`,
    );
    const o = toOrigin(grip);
    return { x: result.position.x - o.x, y: result.position.y - o.y, z: result.position.z - o.z };
  };
  const handTo = (side, target, duration, offset) => {
    const o = toOrigin(target);
    iwsdk(['xr', 'animate-to'], {
      device: `hand-${side}`,
      position: { x: o.x + offset.x, y: o.y + offset.y, z: o.z + offset.z },
      duration,
    });
  };
  const rightOffset = handOffset('right');
  // 6a. Spike S3 with tracked hands: a pinch at the handle takes hold of a
  //     tiller and it follows the hand; letting go of the pinch lets go.
  evalInApp('(window.__lever.show(), true)');
  await sleep(500);
  const handHandle = evalInApp('window.__lever.handle("right")');
  handTo('right', handHandle, 0.5, rightOffset);
  await sleep(700);
  iwsdk(['xr', 'set-select-value'], { device: 'hand-right', value: 1 });
  await sleep(300);
  handTo('right', [handHandle[0], handHandle[1], handHandle[2] - 0.12], 0.5, rightOffset);
  const pinchedTiller = await waitFor(
    'the tiller to follow the tracked hand',
    () => {
      const t = tillers();
      return t.right.angle > 10 && t;
    },
    5000,
  ).catch(() => tillers());
  iwsdk(['xr', 'set-select-value'], { device: 'hand-right', value: 0 });
  const unpinched = await waitFor(
    'the tracked hand to let go',
    () => {
      const t = tillers();
      return t.right.heldBy === null && t;
    },
    3000,
  ).catch(() => tillers());
  check(
    'A pinching tracked hand works a tiller and lets go with the pinch',
    pinchedTiller.right.heldBy === 'right' && pinchedTiller.right.angle > 10 && unpinched.right.heldBy === null,
    `held by ${pinchedTiller.right.heldBy} at ${pinchedTiller.right.angle.toFixed(1)}°, then ${unpinched.right.heldBy ?? 'let go'}`,
  );
  evalInApp('(window.__lever.hide(), true)');
  await sleep(300);
  iwsdk(['xr', 'set-input-mode'], { mode: 'controller' });
  await sleep(300);

  // 6c. Spike S2: riding the tank (nightly only).
  if (EXTRAS) await ridingTheTank();

  // 6r. The biathlon race (F5.3b).
  await toMap('biathlon');
  await theBiathlonRace();
  // 6r'. The race's finish and score board (docs/biathlon-results.md).
  await theRaceScoreBoard();
  await toMap('training');

  // 6s. Ammunition types (F3.1).
  await theAmmunition();

  // 6zi. Touching the map: an order to the driver (F2.13).
  await touchingTheMap();

  // 6zk. The training path (F4.5): Training → Engine.
  await theTrainingPath();

  // 6zl. The training path's Gunner course (F4.5b): Training → Load, fire, then The sight's choice.
  await theGunnerCourse();

  // 6zm. The training path's Commander course (F4.5c): Directions, then Orders.
  await theCommanderCourse();

  // 6zn. The crew drills (F4.5d): Range run together and Under fire, alone with the AI crewmate.
  await theCrewDrills();
}

/**
 * 5b. Spike S3, lever feel (nightly only, TEST_EXTRAS; the real tillers are
 *     tested at the driver's station): Practice > Lever test puts two
 *     tillers in front of the player. A gripped tiller follows the hand,
 *     stops at its limit with the drawn hand kept on the handle, lets go
 *     when the hand is pulled 45 cm off, springs back, and both forwards
 *     drive the tank up the lane on the board.
 * 5c. The mechanism kit's bench (F1.3), each of whose controls is tested on
 *     the real tank and in test/mechanism.test.ts.
 */
async function leverTestAndBench() {
  // 5b. Spike S3, lever feel: Practice > Lever test puts two tillers in
  //     front of the player. A gripped tiller follows the hand, stops at its
  //     limit with the drawn hand kept on the handle, lets go when the hand
  //     is pulled 45 cm off, springs back, and both forwards drive the tank
  //     up the lane on the board.
  await menuButtonPress();
  await menuClick('menu-levers');
  iwsdk(['xr', 'set-device-state'], {});
  const leverShown = await waitFor('the lever test rig', () => evalInApp('window.__lever.shown'), 5000).catch(() => false);
  check(
    'Practice > Lever test puts the tillers in front of the player',
    leverShown,
    `handles at ${fmt(evalInApp('window.__lever.handle("left")'))} and ${fmt(evalInApp('window.__lever.handle("right")'))}`,
  );
  const tillers = () => evalInApp('window.__lever.tillers()');
  const handleR = evalInApp('window.__lever.handle("right")');
  const at = (p, dz, dy = 0) => toOrigin([p[0], p[1] + dy, p[2] + dz]);
  iwsdk(['xr', 'animate-to'], { device: 'controller-right', position: at(handleR, 0), duration: 0.4 });
  await sleep(600);
  iwsdk(['xr', 'set-gamepad-state'], { device: 'controller-right', buttons: [{ index: SQUEEZE, value: 1 }] });
  const gripped = await waitFor(
    'the right tiller gripped',
    () => {
      const t = tillers();
      return t.right.heldBy === 'right' && evalInApp('window.__ownHands.locked("right")') > 0.9 && t;
    },
    5000,
  ).catch(() => tillers());
  check(
    'Squeezing at a tiller’s handle takes hold of it, the drawn hand closed on it',
    gripped.right.heldBy === 'right',
    `held by ${gripped.right.heldBy}, angle ${gripped.right.angle.toFixed(1)}°`,
  );
  // 15 cm forwards at the handle's height is about 21° round the pivot.
  iwsdk(['xr', 'animate-to'], { device: 'controller-right', position: at(handleR, -0.15), duration: 0.5 });
  const pushed = await waitFor(
    'the tiller to follow',
    () => {
      const t = tillers();
      return t.right.angle > 15 && t;
    },
    5000,
  ).catch(() => tillers());
  check(
    'The tiller follows the hand forwards',
    pushed.right.angle > 15 && pushed.right.angle < 25 && pushed.right.demand > 0.5,
    `angle ${pushed.right.angle.toFixed(1)}°, demand ${pushed.right.demand.toFixed(2)}`,
  );
  iwsdk(['xr', 'animate-to'], { device: 'controller-right', position: at(handleR, -0.32), duration: 0.5 });
  const limited = await waitFor(
    'the tiller at its limit',
    () => {
      const t = tillers();
      return t.right.overshoot > 8 && t;
    },
    5000,
  ).catch(() => tillers());
  const gapAtLimit = evalInApp('window.__lever.handleGap("right", window.__ownHands.fist("right"))');
  check(
    'Pushed past its limit, the tiller stops there with a tick and the drawn hand stays on the handle',
    Math.abs(limited.right.angle - 25) < 0.5 && limited.right.limits >= 1 && limited.right.heldBy === 'right' && gapAtLimit < 0.02,
    `angle ${limited.right.angle.toFixed(1)}°, hand ${limited.right.overshoot.toFixed(1)}° past it, ${limited.right.limits} limit tick(s), drawn fist ${(gapAtLimit * 100).toFixed(1)} cm from the handle`,
  );
  iwsdk(['xr', 'set-transform'], { device: 'headset', position: { x: 0.6, y: 1.5, z: 0.3 } });
  iwsdk(['xr', 'look-at'], { device: 'headset', target: toOrigin(evalInApp('window.__lever.handle("right")')) });
  await sleep(300);
  iwsdk(['browser', 'screenshot', '--output-file', 'artifacts/xr-lever-limit.png'], {});
  iwsdk(['xr', 'set-device-state'], {});
  // Pull the hand 45 cm back off the handle with the grip still squeezed.
  iwsdk(['xr', 'animate-to'], { device: 'controller-right', position: at(handleR, 0.3, 0.2), duration: 0.4 });
  const slipped = await waitFor(
    'the hand to let go',
    () => {
      const t = tillers();
      return t.right.heldBy === null && Math.abs(t.right.angle) < 1 && t;
    },
    5000,
  ).catch(() => tillers());
  check(
    'A hand pulled well off the tiller lets go, and the tiller springs back upright',
    slipped.right.heldBy === null && Math.abs(slipped.right.angle) < 1,
    `held by ${slipped.right.heldBy}, angle ${slipped.right.angle.toFixed(1)}°`,
  );
  iwsdk(['xr', 'set-gamepad-state'], { device: 'controller-right', buttons: [{ index: SQUEEZE, value: 0 }] });
  await sleep(300);
  // Both tillers forwards: the tank drives straight up the lane.
  const handleL = evalInApp('window.__lever.handle("left")');
  evalInApp('(window.__lever.resetLane(), true)');
  iwsdk(['xr', 'animate-to'], { device: 'controller-right', position: at(handleR, 0), duration: 0.4 });
  iwsdk(['xr', 'animate-to'], { device: 'controller-left', position: at(handleL, 0), duration: 0.4 });
  await sleep(600);
  for (const device of ['controller-right', 'controller-left'])
    iwsdk(['xr', 'set-gamepad-state'], { device, buttons: [{ index: SQUEEZE, value: 1 }] });
  await sleep(300);
  iwsdk(['xr', 'animate-to'], { device: 'controller-right', position: at(handleR, -0.25), duration: 0.4 });
  iwsdk(['xr', 'animate-to'], { device: 'controller-left', position: at(handleL, -0.25), duration: 0.4 });
  // The CLI moves one controller after the other, so the tank turns while
  // only one tiller is forwards: start the lane again once both are.
  await waitFor(
    'both tillers forwards',
    () => {
      const t = tillers();
      return t.left.demand > 0.9 && t.right.demand > 0.9;
    },
    5000,
  ).catch(() => false);
  evalInApp('(window.__lever.resetLane(), true)');
  const driven = await waitFor(
    'the tank to drive up the lane',
    () => {
      const l = evalInApp('window.__lever.lane()');
      return l.y > 4 && l;
    },
    10000,
  ).catch(() => evalInApp('window.__lever.lane()'));
  check(
    'Both tillers forwards drive the tank straight up the lane',
    driven.started && driven.y > 4 && Math.abs(driven.heading) < 0.1 && !driven.off,
    `tank at ${driven.x.toFixed(2)}, ${driven.y.toFixed(2)} m heading ${((driven.heading * 180) / Math.PI).toFixed(1)}° after ${driven.time.toFixed(1)} s`,
  );
  iwsdk(['xr', 'set-transform'], { device: 'headset', position: { x: 0, y: 1.6, z: 0 } });
  iwsdk(['xr', 'look-at'], { device: 'headset', target: { x: 0, y: 0.9, z: -0.8 } });
  await sleep(300);
  iwsdk(['browser', 'screenshot', '--output-file', 'artifacts/xr-lever-lane.png'], {});
  for (const device of ['controller-right', 'controller-left'])
    iwsdk(['xr', 'set-gamepad-state'], { device, buttons: [{ index: SQUEEZE, value: 0 }] });
  const released = await waitFor(
    'both tillers let go',
    () => {
      const t = tillers();
      return !t.left.heldBy && !t.right.heldBy && t;
    },
    3000,
  ).catch(() => tillers());
  check('Letting go of both grips lets go of both tillers', !released.left.heldBy && !released.right.heldBy);
  iwsdk(['xr', 'set-device-state'], {});

  // 5c. The mechanism kit (F1.3): Practice > Mechanism kit puts a bench of
  //     controls in front of the player. A crank follows the hand round a
  //     full turn ticking each quarter, the notched lever settles into the
  //     notch it is let go nearest, one hand turns the yoke (slowly), the
  //     twist grip twists with the wrist and fires with the trigger, and a
  //     squeeze presses the button and turns the switch on.
  await mechanismBench();
}

/**
 * 6zk. The training path (F4.5, docs/training.md): Training → Engine
 * (lesson D1) by a ray click seats the player as driver with the engine
 * off, the lesson's first step on the board and an arrow over the starter;
 * each step ticks itself off as the controls are worked (through the
 * drive's test controls), the full procedure's step stopping the engine
 * and trying the setting; done, the setting goes back, the lesson is kept,
 * and the Training page offers the choice.
 */
async function theTrainingPath() {
  const training = () => evalInApp('window.__training.state()');
  const engineSetting = () => evalInApp('window.__settings.engine');
  evalInApp('(window.__training.clear(), window.__drive.set(null), window.__gameMenu.toggle(true), true)');
  const before = engineSetting();
  await menuClick('menu-lesson-d1');
  const on = await waitFor(
    'lesson D1 under way',
    () => {
      const t = training();
      return t.phase === 'on' && t;
    },
    20000,
  ).catch(() => training());
  const board = evalInApp('window.__crewBoard.text()');
  check(
    "Training → Engine starts lesson D1 in the driver's seat, the engine off, its first step on the crew board",
    on.lesson === 'd1' &&
      on.step === 0 &&
      on.probe.seat === 'driver' &&
      !on.probe.running &&
      board.objective.startsWith('Training: Start the engine (1 of') &&
      board.tasks[0]?.text === on.do &&
      !evalInApp('window.__gameMenu.open'),
    `phase ${on.phase}, step ${on.step}, seat ${on.probe.seat}, running ${on.probe.running}, board "${board.objective}" / ${board.tasks.map((t) => t.text).join(' | ')}`,
  );
  await sleep(300);
  const marker = training().marker;
  const starter = evalInApp("window.__mechanisms.handle('driver-starter')");
  const gap = Math.hypot(marker.at[0] - starter[0], marker.at[2] - starter[2]);
  const above = marker.at[1] - starter[1];
  check(
    'An arrow points down at the starter button, just above it',
    marker.shown && on.target === 'driver-starter' && gap < 0.01 && above > 0.02 && above < 0.06,
    `shown ${marker.shown}, ${(gap * 100).toFixed(1)} cm across, ${(above * 100).toFixed(1)} cm above`,
  );
  iwsdk(['xr', 'look-at'], { device: 'headset', target: toOrigin(starter) });
  await sleep(300);
  iwsdk(['browser', 'screenshot', '--output-file', 'artifacts/xr-training-starter.png'], {});

  // Worked through the drive's test controls, each step ticks off on its own.
  const stepTo = async (index, controls) => {
    evalInApp(`(window.__drive.set(${JSON.stringify(controls)}), true)`);
    return waitFor(
      `training step ${index + 1}`,
      () => {
        const t = training();
        return (t.step >= index || t.phase === 'done') && t;
      },
      20000,
    ).catch(() => training());
  };
  evalInApp('(window.__drive.set({ starter: true }), true)');
  const resting = await waitFor(
    'the starter step done, resting',
    () => {
      const t = training();
      return (t.resting || t.step >= 1) && t;
    },
    20000,
  ).catch(() => training());
  const restBoard = evalInApp('window.__crewBoard.text()');
  check(
    'Done, a step rests on the board crossed off with its why before the next shows, the arrow staying with its tag saying Done',
    resting.resting &&
      resting.step === 0 &&
      resting.marker.shown &&
      restBoard.tasks.length === 2 &&
      restBoard.tasks[0].done &&
      restBoard.tasks[1].text.startsWith('Why:'),
    `resting ${resting.resting}, step ${resting.step}, arrow ${resting.marker.shown}, board ${restBoard.tasks.map((t) => `${t.done ? '~' : ''}${t.text}`).join(' | ')}`,
  );
  await stepTo(1, { starter: true });
  const full = await waitFor(
    'the full procedure tried, the engine stopped',
    () => {
      const t = training();
      return engineSetting() === 'full' && !t.probe.running && t.target === 'driver-battery' && t;
    },
    20000,
  ).catch(() => training());
  check(
    'The starter catches the engine; the next step tries the full procedure with the engine stopped, the arrow on the battery switch',
    full.step === 1 && engineSetting() === 'full' && !full.probe.running && full.target === 'driver-battery',
    `step ${full.step}, setting ${engineSetting()}, running ${full.probe.running}, target ${full.target}`,
  );
  await stepTo(2, { battery: true });
  await stepTo(3, { battery: true, ignition: true });
  await stepTo(4, { battery: true, ignition: true, choke: 1 });
  await stepTo(5, { battery: true, ignition: true, choke: 1, starter: true });
  await stepTo(6, { battery: true, ignition: true, choke: 0.5 });
  const done = await stepTo(7, { battery: true, ignition: true, choke: 0 });
  const doneBoard = evalInApp('window.__crewBoard.text()');
  check(
    'Battery, ignition, choke out, starter, half choke, choke in: the lesson is done, kept, and the engine runs',
    done.phase === 'done' &&
      done.done.includes('d1') &&
      done.skipped === 0 &&
      done.probe.running &&
      doneBoard.tasks[0]?.text.startsWith('Done in'),
    `phase ${done.phase}, step ${done.step}, done [${done.done}], skipped ${done.skipped}, running ${done.probe.running}, board ${doneBoard.tasks.map((t) => t.text).join(' | ')}`,
  );
  check("The engine start setting goes back to the player's own", engineSetting() === before, `${engineSetting()} (was ${before})`);

  // The Training page offers the lesson's choice: picking one keeps it.
  evalInApp('(window.__gameMenu.toggle(true), window.__gameMenu.showTab("training"), true)');
  await sleep(Math.max(600, 3 * slowestFrameMs()));
  const offered = evalInApp(
    "({ row: window.__gameMenu.shown('row-trainchoice'), label: window.__gameMenu.text('row-trainchoice-label'), full: window.__gameMenu.text('row-trainchoice-2') })",
  );
  await menuClick('row-trainchoice-2');
  const chosen = await waitFor('Full procedure chosen', () => engineSetting() === 'full', 5000).catch(() => false);
  check(
    'Training then offers Your engine start; choosing Full procedure keeps it',
    offered.row && offered.label === 'Your engine start' && offered.full === 'Full procedure' && chosen,
    `${JSON.stringify(offered)}, setting ${engineSetting()}`,
  );
  evalInApp(
    `(window.__gameMenu.click('row-trainchoice-${before === 'running' ? 0 : before === 'starter' ? 1 : 2}'), window.__training.stop(), window.__drive.set(null), window.__gameMenu.toggle(false), true)`,
  );
  check(
    'Stop puts the Training page back',
    engineSetting() === before && training().phase === 'idle',
    `setting ${engineSetting()}, phase ${training().phase}`,
  );
}

/**
 * 6zn. The crew drills (F4.5d, docs/training.md "The crew drills"): alone,
 * Range run together brings the AI crewmate into the other seat (the AI
 * crewmate setting off), starts the range run and puts the drill on the
 * crew board in its training layout, with what the crewmate does; every
 * pop-up it isn't about is quiet; the field menu offers its Calls and
 * Skip, Restart and Stop; Stop puts the run away and the AI crewmate out.
 * Under fire meets gun A with the tank lasting five hits through; stopped,
 * the guns go and the knock-out is the Battle tab's again.
 */
async function theCrewDrills() {
  const training = () => evalInApp('window.__training.state()');
  evalInApp('(window.__training.clear(), window.__drive.set(null), window.__training.start("x1"), true)');
  const on = await waitFor(
    'Range run together under way',
    () => {
      const t = training();
      return t.phase === 'on' && t;
    },
    30000,
  ).catch(() => training());
  const run = evalInApp('window.__rangeRun.state()');
  const bot = evalInApp('({ ai: window.__bot?.ai === true, seat: window.__bot?.seat ?? "", aicrew: window.__settings.aicrew })');
  check(
    'Crew drills → Range run together: alone, the AI crewmate takes the other seat and the range run starts',
    on.lesson === 'x1' &&
      on.phase === 'on' &&
      run.phase !== 'idle' &&
      run.mode === 'range' &&
      bot.ai &&
      bot.seat !== on.probe.seat &&
      !bot.aicrew,
    `lesson ${on.lesson} ${on.phase}, run ${run.phase}/${run.mode}, AI ${bot.ai} in ${bot.seat}, player ${on.probe.seat}, aicrew ${bot.aicrew}`,
  );
  check(
    "The crew board shows the drill's step for this seat, the tank control, the controller and what the crewmate does",
    on.board?.course === 'Crew drill' &&
      on.board.state === 'on' &&
      on.board.now === on.do &&
      on.board.tank.length > 0 &&
      on.board.pad !== null &&
      on.board.crew.startsWith('Your crewmate: '),
    JSON.stringify({ course: on.board?.course, now: on.board?.now, tank: on.board?.tank, crew: on.board?.crew }),
  );
  evalInApp('(window.__startScreen.y(), true)');
  await sleep(Math.max(600, 3 * slowestFrameMs()));
  const field = evalInApp(
    "({ calls: window.__startScreen.shown('field-calls'), skip: window.__startScreen.shown('field-skip'), stop: window.__startScreen.shown('field-stop'), again: window.__startScreen.shown('field-again') })",
  );
  check(
    'Its field menu offers the Calls, Skip this step and Stop the lesson, not the last game',
    field.calls && field.skip && field.stop && !field.again,
    JSON.stringify(field),
  );
  evalInApp('(window.__startScreen.click("field-skip"), true)');
  const skipped = await waitFor('the first step skipped', () => training().step >= 1 && training(), 10000).catch(() => training());
  check(
    'Skip this step moves on to the second',
    skipped.step === 1 && skipped.skipped === 1,
    `step ${skipped.step}, skipped ${skipped.skipped}`,
  );
  evalInApp('(window.__training.stop(), true)');
  const stopped = await waitFor(
    'the drill stopped',
    () => evalInApp('window.__rangeRun.state().phase') === 'idle' && !evalInApp('window.__bot?.ai === true') && true,
    15000,
  ).catch(() => false);
  check(
    'Stop puts the range run away and the AI crewmate out',
    stopped && training().phase === 'idle',
    `run ${evalInApp('window.__rangeRun.state().phase')}, AI ${evalInApp('window.__bot?.ai === true')}`,
  );

  evalInApp('(window.__training.start("x2"), true)');
  const fight = await waitFor(
    'Under fire under way',
    () => {
      const t = training();
      return t.phase === 'on' && t;
    },
    30000,
  ).catch(() => training());
  check(
    'Under fire meets gun A, alive and in the drill, on the board with the hits on us',
    fight.lesson === 'x2' && fight.probe.crew.foeAlive && fight.board?.hits.startsWith('Hits on us: 0'),
    `lesson ${fight.lesson} ${fight.phase}, gun A ${fight.probe.crew.foeAlive}, hits "${fight.board?.hits}"`,
  );
  evalInApp('(window.__training.stop(), true)');
  const away = await waitFor('the guns gone', () => !evalInApp('window.__enemy.state().on') && true, 15000).catch(() => false);
  check('Stop puts the enemy guns away', away && training().phase === 'idle', `guns on ${evalInApp('window.__enemy.state().on')}`);
  evalInApp('(window.__startScreen.b?.(), window.__drive.set(null), true)');
}

/**
 * 6zm. The training path's Commander course (F4.5c, docs/training.md):
 * Training → Directions (C1) by a ray click seats the player as gunner with
 * the gun ahead and an arrow over the gunner's compass; looking at it, the
 * gun laid to 090, 9 and 12 o'clock and a look at the callout card tick
 * each step off, the last trying the card off; done, the card is back and
 * Training offers Your callout card. Then Training → Orders (C3): with the
 * map case held, Easy's touch on the 400 m marker, Realistic's fix and the
 * leg to the house by the range road, and the map let go; Map orders back
 * to the player's own.
 */
async function theCommanderCourse() {
  const training = () => evalInApp('window.__training.state()');
  // Where a cabin object is in the world; the script names are fixed, so no value is built into the code.
  const WORLD_OF = {
    compass:
      "(() => { const o = window.__debug.world.scene.getObjectByName('Compass gunner'); o.updateWorldMatrix(true, false); const m = o.matrixWorld.elements; return [m[12], m[13], m[14]]; })()",
    card: "(() => { const o = window.__debug.world.scene.getObjectByName('Callout Card gunner'); o.updateWorldMatrix(true, false); const m = o.matrixWorld.elements; return [m[12], m[13], m[14]]; })()",
  };
  const worldOf = (which) => evalInApp(WORLD_OF[which]);
  const stepTo = (index, label) =>
    waitFor(
      label,
      () => {
        const t = training();
        return (t.step >= index || t.phase === 'done') && t;
      },
      15000,
      100,
    ).catch(() => training());
  iwsdk(['xr', 'set-device-state'], {});
  evalInApp(
    '(window.__turret.set(null), window.__drive.set(null), window.__gameMenu.toggle(true), window.__gameMenu.showTab("training"), true)',
  );
  const cardBefore = evalInApp('window.__settings.card');
  await sleep(Math.max(600, 3 * slowestFrameMs()));
  await menuClick('menu-lesson-c1');
  const on = await waitFor(
    'lesson C1 under way',
    () => {
      const t = training();
      return t.phase === 'on' && t;
    },
    20000,
  ).catch(() => training());
  const board = evalInApp('window.__crewBoard.text()');
  check(
    "Training → Directions starts lesson C1 in the gunner's seat, the gun ahead, its first step on the crew board",
    on.lesson === 'c1' &&
      on.step === 0 &&
      on.probe.seat === 'gunner' &&
      Math.abs(on.probe.commander.turretYaw) < 0.02 &&
      board.objective.startsWith('Training: Directions (1 of 6)'),
    `phase ${on.phase}, seat ${on.probe.seat}, turret ${on.probe.commander.turretYaw?.toFixed?.(3)}, board "${board.objective}"`,
  );
  await sleep(300);
  const compass = worldOf('compass');
  const marker = training().marker;
  check(
    "An arrow points down at the gunner's compass, just above it",
    marker.shown &&
      Math.hypot(marker.at[0] - compass[0], marker.at[2] - compass[2]) < 0.01 &&
      marker.at[1] - compass[1] > 0.04 &&
      marker.at[1] - compass[1] < 0.12,
    `shown ${marker.shown}, marker ${fmt(marker.at)}, compass ${fmt(compass)}`,
  );
  // Eyes at the seat, looking at the compass.
  const eye = evalInApp('window.__seats.eye("gunner")');
  iwsdk(['xr', 'set-transform'], { device: 'headset', position: toOrigin(eye) });
  iwsdk(['xr', 'look-at'], { device: 'headset', target: toOrigin(compass) });
  const looked = await stepTo(1, 'the compass looked at');
  check(
    'Looking at the compass for a second ticks the first step off',
    looked.step === 1,
    `step ${looked.step}, looking ${looked.probe.commander.looking}`,
  );
  iwsdk(['xr', 'look-at'], { device: 'headset', target: toOrigin([eye[0], eye[1] - 0.2, eye[2] - 1]) });
  evalInApp('(window.__turret.aim(-90, 0), true)');
  const east = await stepTo(2, 'the gun on 090');
  evalInApp('(window.__turret.aim(90, 0), true)');
  const nine = await stepTo(3, "the gun on 9 o'clock");
  // The world is cut away inside the hull and the turret (docs/hull-inside.md): the cut turns with the turret, and its shader links.
  const cut = evalInApp(
    '(() => { const c = window.__hullClip; const t = c.turn(); return { t, compiles: c.compiles(), seat: c.inside(0.4, 1.98, -0.2), deck: c.inside(1.5, 1.8, -1.2), roof: c.inside(0, 2.5, 0.2) }; })()',
  );
  check(
    'Things the tank drives through are cut away inside it, the cut turning with the turret',
    cut.compiles && Math.abs(Math.hypot(cut.t[0], cut.t[1]) - 1) < 1e-3 && Math.abs(cut.t[1]) > 0.9 && cut.seat && !cut.deck && !cut.roof,
    JSON.stringify(cut),
  );
  evalInApp('(window.__turret.aim(0, 0), true)');
  const twelve = await stepTo(4, "the gun on 12 o'clock");
  check(
    "The gun laid to 090 on the compass, then 9 and 12 o'clock from the hull, ticks each step off",
    east.step >= 2 && nine.step >= 3 && twelve.step === 4,
    `steps ${east.step}, ${nine.step}, ${twelve.step}; bearing ${east.probe.commander.gunBearing.toFixed(1)}`,
  );
  await sleep(300);
  const card = worldOf('card');
  iwsdk(['xr', 'look-at'], { device: 'headset', target: toOrigin(card) });
  await sleep(Math.max(600, 2 * slowestFrameMs()));
  iwsdk(['browser', 'screenshot', '--output-file', 'artifacts/xr-training-card.png'], {});
  const off = await waitFor(
    'the card tried off',
    () => {
      const t = training();
      return t.step === 5 && evalInApp('window.__settings.card') === false && t;
    },
    15000,
    100,
  ).catch(() => training());
  // The card-off step waits for a look away (to read it on the board), then back at the bare wall.
  iwsdk(['xr', 'look-at'], { device: 'headset', target: toOrigin(compass) });
  await sleep(Math.max(600, 2 * slowestFrameMs()));
  iwsdk(['xr', 'look-at'], { device: 'headset', target: toOrigin(card) });
  const done = await stepTo(6, 'lesson C1 done');
  check(
    'Reading the callout card ticks off; the last step tries it off; done, it is back and the lesson kept',
    off.step === 5 && done.phase === 'done' && done.done.includes('c1') && evalInApp('window.__settings.card') === cardBefore,
    `step ${off.step}, phase ${done.phase}, done [${done.done}], card ${evalInApp('window.__settings.card')} (was ${cardBefore})`,
  );
  evalInApp('(window.__gameMenu.toggle(true), window.__gameMenu.showTab("training"), true)');
  await sleep(Math.max(600, 3 * slowestFrameMs()));
  const offered = evalInApp(
    "({ row: window.__gameMenu.shown('row-trainchoice'), label: window.__gameMenu.text('row-trainchoice-label') })",
  );
  check('Training then offers Your callout card', offered.row && offered.label === 'Your callout card', JSON.stringify(offered));

  // C3: orders to the driver on the map, Easy then Realistic.
  const mapnavBefore = evalInApp('window.__settings.mapnav');
  await menuClick('menu-lesson-c3');
  await waitFor('lesson C3 under way', () => training().phase === 'on', 20000).catch(() => null);
  iwsdk(['xr', 'set-transform'], { device: 'controller-right', position: toOrigin([eye[0] + 0.15, eye[1] - 0.2, eye[2] - 0.35]) });
  evalInApp("(window.__mapCase.holdFor('right'), true)");
  const held = await stepTo(1, 'the map taken');
  evalInApp('(window.__mapCase.touch(15, -398), true)');
  const easy = await stepTo(2, "Easy's order");
  const real = await waitFor(
    'Realistic tried',
    () => {
      const t = training();
      return t.step === 2 && !t.entering && evalInApp('window.__navigator.state().mode') === 'real';
    },
    8000,
    100,
  ).catch(() => false);
  evalInApp('(window.__mapCase.touch(0, 0), true)');
  const fixed = await stepTo(3, 'the fix');
  evalInApp('(window.__mapCase.touch(50, -320), true)');
  const leg = await stepTo(4, 'the leg');
  const order = evalInApp('window.__navigator.state().lastOrder');
  evalInApp('(window.__mapCase.holdFor(null), true)');
  const ordered = await stepTo(5, 'lesson C3 done');
  check(
    "Orders: the map taken, Easy's touch on the 400 m marker, Realistic's fix and the leg to the house, the map put back",
    held.step >= 1 &&
      easy.step >= 2 &&
      real &&
      fixed.step >= 3 &&
      leg.step >= 4 &&
      /steer \d{3}°, \d+ m$/.test(order) &&
      ordered.phase === 'done' &&
      ordered.done.includes('c3'),
    `steps ${held.step}, ${easy.step}, ${fixed.step}, ${leg.step}; real ${real}; "${order}"; phase ${ordered.phase}`,
  );
  check(
    "Map orders go back to the player's own",
    evalInApp('window.__settings.mapnav') === mapnavBefore,
    `${evalInApp('window.__settings.mapnav')} (was ${mapnavBefore})`,
  );
  evalInApp('(window.__training.stop(), window.__gameMenu.toggle(false), true)');
  iwsdk(['xr', 'set-device-state'], {});
}

/**
 * 6zl. The Gunner course (F4.5b, docs/training.md): Training → Load, fire
 * (lesson G3) by a ray click seats the player as gunner with the breech
 * open, the first step on the board and an arrow over a shell in the rack;
 * a Practice load ticks the four loading steps off in turn, the sight's lay
 * on the 100 m tank the fifth, and the trigger the last. Then The sight
 * (G2), skipped through, tries Hull in sights off, puts the player's own
 * back and offers Your hull in sights.
 */
async function theGunnerCourse() {
  const training = () => evalInApp('window.__training.state()');
  evalInApp('(window.__training.clear(), window.__gameMenu.toggle(true), window.__gameMenu.showTab("training"), true)');
  await sleep(Math.max(600, 3 * slowestFrameMs()));
  await menuClick('menu-lesson-g3');
  const on = await waitFor(
    'lesson G3 under way',
    () => {
      const t = training();
      return t.phase === 'on' && t;
    },
    20000,
  ).catch(() => training());
  const board = evalInApp('window.__crewBoard.text()');
  check(
    "Training → Load, fire starts lesson G3 in the gunner's seat, the breech open, its first step on the crew board",
    on.lesson === 'g3' &&
      on.step === 0 &&
      on.probe.seat === 'gunner' &&
      !on.probe.loaded &&
      !on.probe.inBreech &&
      board.objective.startsWith('Training: Load and fire (1 of') &&
      board.tasks[0]?.text === on.do &&
      !evalInApp('window.__gameMenu.open'),
    `phase ${on.phase}, step ${on.step}, seat ${on.probe.seat}, loaded ${on.probe.loaded}, board "${board.objective}" / ${board.tasks.map((t) => t.text).join(' | ')}`,
  );
  await sleep(300);
  const marker = training().marker;
  const shell = evalInApp(
    "(() => { const o = window.__debug.world.scene.getObjectByName('Shell 1'); o.updateWorldMatrix(true, false); if (!o.geometry.boundingSphere) o.geometry.computeBoundingSphere(); return o.geometry.boundingSphere.center.clone().applyMatrix4(o.matrixWorld).toArray(); })()",
  );
  const gap = Math.hypot(marker.at[0] - shell[0], marker.at[2] - shell[2]);
  const above = marker.at[1] - shell[1];
  check(
    'An arrow points down at a shell in the rack, just above it',
    marker.shown && on.target === 'Shell 1' && gap < 0.01 && above > 0.02 && above < 0.06,
    `shown ${marker.shown}, at the sight ${training().probe.atSight}, ${(gap * 100).toFixed(1)} cm across, ${(above * 100).toFixed(1)} cm above`,
  );
  iwsdk(['xr', 'look-at'], { device: 'headset', target: toOrigin(shell) });
  await sleep(300);
  iwsdk(['browser', 'screenshot', '--output-file', 'artifacts/xr-training-rack.png'], {});
  // A see-through shell shows the load: it leaves the rack and, a moment later, is off towards the breech.
  const ghostAt = [];
  const ghostSeen = await waitFor(
    'the ghost shell moving',
    () => {
      const g = training().ghost;
      if (g.shown) ghostAt.push(g.at);
      const moved = ghostAt.length > 1 && Math.hypot(...ghostAt[ghostAt.length - 1].map((x, k) => x - ghostAt[0][k])) > 0.1;
      return moved && g;
    },
    10000,
    100,
  ).catch(() => training().ghost);
  check(
    "Load and fire's first step shows a ghost shell moving from the rack towards the breech",
    ghostSeen.shown && ghostAt.length > 1,
    `shown ${ghostSeen.shown}, ${ghostAt.length} samples, last ${ghostAt.length ? fmt(ghostAt[ghostAt.length - 1]) : '-'}`,
  );

  // A Practice load goes straight to loaded: each loading step counts the ones after it, so they tick off one a frame.
  evalInApp("(window.__loading.loadNow('ap'), true)");
  const loaded = await waitFor(
    'the loading steps ticked off',
    () => {
      const t = training();
      return t.step >= 4 && t;
    },
    10000,
  ).catch(() => training());
  check(
    'A Practice load ticks off take, breech, ram and close in turn; the next step lays on the 100 m tank with the handwheel',
    loaded.step === 4 && loaded.probe.loaded && loaded.target === 'turret-elevation',
    `step ${loaded.step}, loaded ${loaded.probe.loaded}, target ${loaded.target}`,
  );
  evalInApp('(window.__sight.lay(0), true)');
  const laid = await waitFor(
    'laid on the 100 m tank',
    () => {
      const t = training();
      return t.step >= 5 && t;
    },
    10000,
  ).catch(() => training());
  check(
    "Laid on the 100 m tank by the sight's sums, the step ticks off; the last says to fire",
    laid.step === 5 && Math.abs(laid.probe.across[0]) <= 1 && Math.abs(laid.probe.up[0]) <= 1 && laid.target === 'turret-twist',
    `step ${laid.step}, ${laid.probe.across[0]?.toFixed(2)} mils across, ${laid.probe.up[0]?.toFixed(2)} up, target ${laid.target}`,
  );
  evalInApp('(window.__turret.pullTrigger(), true)');
  const done = await waitFor(
    'lesson G3 done',
    () => {
      const t = training();
      return t.phase === 'done' && t;
    },
    10000,
  ).catch(() => training());
  check(
    'The trigger fires the gun: the shot ticks the last step off and the lesson is done and kept',
    done.phase === 'done' && done.done.includes('g3') && done.skipped === 0 && done.probe.shots > on.probe.shots,
    `phase ${done.phase}, step ${done.step}, done [${done.done}], shots ${on.probe.shots} → ${done.probe.shots}`,
  );

  // The sight (G2) tries Hull in sights each way, then offers it.
  const hullmark = () => Boolean(evalInApp('window.__settings.hullmark'));
  const before = hullmark();
  evalInApp("(window.__training.start('g2'), true)");
  const g2 = await waitFor(
    'lesson G2 under way',
    () => {
      const t = training();
      return t.phase === 'on' && t;
    },
    20000,
  ).catch(() => training());
  for (let i = g2.step; i < g2.steps - 1; i++) evalInApp('(window.__training.skip(), true)');
  const without = await waitFor('Hull in sights off', () => !hullmark() && training().step === g2.steps - 1, 5000).catch(() => false);
  check(
    "The sight's last step tries the sight without the hull mark",
    without && !hullmark(),
    `step ${training().step} of ${g2.steps}, hull mark ${hullmark()}`,
  );
  evalInApp('(window.__training.skip(), true)');
  await waitFor('lesson G2 done', () => training().phase === 'done', 5000).catch(() => false);
  check(
    "Done, Hull in sights goes back to the player's own",
    hullmark() === before && training().phase === 'done',
    `hull mark ${hullmark()} (was ${before}), phase ${training().phase}`,
  );
  evalInApp('(window.__gameMenu.toggle(true), window.__gameMenu.showTab("training"), true)');
  await sleep(Math.max(600, 3 * slowestFrameMs()));
  const offered = evalInApp(
    "({ row: window.__gameMenu.shown('row-trainchoice'), label: window.__gameMenu.text('row-trainchoice-label'), on: window.__gameMenu.text('row-trainchoice-0'), off: window.__gameMenu.text('row-trainchoice-1') })",
  );
  check(
    'Training then offers Your hull in sights: On or Off',
    offered.row && offered.label === 'Your hull in sights' && offered.on === 'On' && offered.off === 'Off',
    JSON.stringify(offered),
  );
  evalInApp('(window.__training.stop(), window.__gameMenu.toggle(false), true)');
}

/**
 * Part 2: overheating, the enemy's guns and tanks, the damage model, the
 * combat scenario, the crew board, the commander and the hull direction
 * mark.
 */
async function partTwo() {
  // 6t. Overheating (F3.7).
  await theEngineHeat();

  // 6u. Enemy anti-tank guns (F3.2).
  await theEnemyGuns();

  // 6v. Enemy tanks on fixed routes (F3.3).
  await theEnemyTanks();

  // 6w. The tank damage model (F3.4).
  await theDamage();

  // 6y. The combat scenario and the fight's tuning (F3.10).
  await theCombatScenario();

  // 6z. The crew board (F6.5).
  await theCrewBoard();

  // 6za. The commander's voice.
  await theCommander();

  // 6zb. The hull direction mark in the gunner's sights (F2.4).
  await theHullDirection();
}

/**
 * 6w. The tank damage model (F3.4): Combat → Damage → Me wounds this
 *     player's crewman: the view flashes red and dims, and the sign says
 *     so. Hit engine once: it runs on, weaker; twice: it stops and won't
 *     start. Repair starts it again. Track: the tank won't move under full
 *     throttle until repaired. Turret: the power traverse does nothing, the
 *     hand crank still turns the turret. A shot from an enemy gun that hits
 *     says what it did. Three hits through the armour knock the tank out
 *     and the guns hold their fire; Repair puts it all right.
 */
async function theDamage() {
  const damage = () => evalInApp('window.__damage.state()');
  const tank = () => evalInApp('window.__drive.state()');
  iwsdk(['xr', 'set-device-state'], {});
  evalInApp('(window.__drive.reset("warm"), true)');
  // The enemy tanks' shells in the step before did what damage they did (a driver hit twice can't be hit again, and
  // a knocked-out tank says nothing of a new hit): this step starts from a mended tank, whatever came before it.
  evalInApp('(window.__damage.repair(), true)');
  await waitFor(
    'a mended tank',
    () => {
      const d = damage();
      return d.hits === 0 && d.driver === 0 && d.gunner === 0 && !d.out;
    },
    5000,
  ).catch(() => null);
  await sleep(500);

  await menuButtonPress();
  await menuClick('menu-damage-crew');
  const seat = evalInApp('window.__seats.mine');
  const hurt = await waitFor(
    'the wound',
    () => {
      const d = damage();
      return d[seat] === 1 && d.dark > 0 && d;
    },
    5000,
  ).catch(() => damage());
  const hurtSign = evalInApp('window.__damage.sign');
  check(
    "Combat → Damage → Me: this player's crewman is wounded, the view flashes red and dims, and the sign says so",
    hurt[seat] === 1 && hurt.dark > 0 && new RegExp(`${seat} hit`).test(hurtSign),
    `seat ${seat}, wounds ${hurt[seat]}, dark ${hurt.dark?.toFixed?.(2)}, sign "${hurtSign}"`,
  );
  await waitFor('the view to clear', () => damage().dark === 0, 10000).catch(() => null);
  await menuClick('menu-damage-repair');
  await waitFor('the wound mended', () => damage().hits === 0, 5000).catch(() => null);

  await menuClick('menu-damage-engine');
  const weak = await waitFor('the engine damaged', () => damage().engine === 1, 5000)
    .then(() => tank())
    .catch(() => tank());
  await menuClick('menu-damage-engine');
  const dead = await waitFor(
    'the engine knocked out',
    () => {
      const t = tank();
      return !t.running && t.stallCause === 'hit' && t;
    },
    5000,
  ).catch(() => tank());
  check(
    'Hit engine: once it runs on damaged; twice it stops, knocked out',
    weak.running &&
      dead.running === false &&
      dead.stallCause === 'hit' &&
      /engine knocked out/i.test(evalInApp("window.__gameMenu.text('menu-damage-status')") ?? ''),
    `once running ${weak.running}, twice running ${dead.running} (${dead.stallCause}), "${evalInApp("window.__gameMenu.text('menu-damage-status')")}"`,
  );
  evalInApp('(window.__drive.set({ start: "starter", starter: true }), true)');
  await sleep(4000);
  const still = tank().running;
  evalInApp('(window.__drive.set(null), true)');
  await menuClick('menu-damage-repair');
  const fixed = await waitFor(
    'the engine running again',
    () => {
      const t = tank();
      return t.running && damage().hits === 0 && t;
    },
    5000,
  ).catch(() => tank());
  check(
    "A knocked-out engine won't start; Repair mends it and starts it again",
    !still && fixed.running && damage().engine === 0,
    `started on the starter ${still}, after Repair running ${fixed.running}, "${evalInApp('window.__damage.sign')}"`,
  );

  await menuClick('menu-damage-track');
  await waitFor('the track broken', () => damage().immobile !== '', 5000).catch(() => null);
  await menuButtonPress();
  const at = tank();
  evalInApp('(window.__drive.set({ mode: "auto", left: 1, right: 1 }), true)');
  await sleep(3000);
  const held = tank();
  evalInApp('(window.__drive.set(null), true)');
  check(
    "Track: the tank won't move under full throttle",
    Math.hypot(held.x - at.x, held.z - at.z) < 0.3,
    `moved ${Math.hypot(held.x - at.x, held.z - at.z).toFixed(2)} m, "${evalInApp("window.__gameMenu.text('menu-damage-status')")}"`,
  );

  await menuButtonPress();
  await menuClick('menu-damage-turret');
  await waitFor('the traverse out', () => damage().traverse, 5000).catch(() => null);
  await menuButtonPress();
  const owner = evalInApp('window.__turret.owner()');
  const yaw0 = evalInApp('window.__turret.state().yaw');
  evalInApp('(window.__turret.set({ traverse: 1 }), true)');
  await sleep(1500);
  const yaw1 = evalInApp('window.__turret.state().yaw');
  evalInApp('(window.__turret.set(null), window.__turret.crank(1), true)');
  await sleep(500);
  const yaw2 = evalInApp('window.__turret.state().yaw');
  check(
    'Turret: the power traverse does nothing, the hand crank still turns it',
    owner && Math.abs(yaw1 - yaw0) < 1e-3 && Math.abs(yaw2 - yaw1) > 0.01,
    `power ${(yaw1 - yaw0).toFixed(4)} rad, crank ${(yaw2 - yaw1).toFixed(3)} rad`,
  );
  evalInApp('(window.__turret.forward(), window.__damage.repair(), true)');
  await sleep(500);

  // A hit from gun A says what it did.
  evalInApp('(window.__enemy.start(3), window.__drive.place(0, -80, 0), true)');
  await sleep(500);
  let struck = null;
  for (let n = 0; n < 8 && !struck; n++) {
    const before = damage().hits;
    evalInApp('(window.__enemy.fireNow(0), true)');
    struck = await waitFor(
      "gun A's hit taken",
      () => {
        const d = damage();
        return d.hits > before && d;
      },
      2500,
    ).catch(() => null);
  }
  const line = evalInApp('window.__damage.sign');
  check(
    "An enemy gun's hit is taken when the shell gets there, and the sign says where and what it did",
    struck !== null && struck.last !== null && /^(Bounced off|Through|Struck)/.test(line),
    `"${line}", ${evalInApp("window.__gameMenu.text('menu-damage-status')")}`,
  );

  // Knocked out: the guns hold their fire.
  evalInApp(
    '(window.__damage.repair(), [0, 1, 2].forEach(() => window.__damage.take({ zone: "hull-side", through: true, armour: 38, pen: 110, effects: [], right: true })), true)',
  );
  const out = await waitFor(
    'knocked out',
    () => {
      const d = damage();
      return d.out && d;
    },
    3000,
  ).catch(() => damage());
  const outSign = await waitFor(
    'the knock-out sign',
    () => /^Knocked out/.test(evalInApp('window.__damage.sign')) && evalInApp('window.__damage.sign'),
    3000,
  ).catch(() => evalInApp('window.__damage.sign'));
  const shots = evalInApp('window.__enemy.state().shots');
  await sleep(6000);
  const later = evalInApp('window.__enemy.state().shots');
  check(
    'Three hits through the armour knock the tank out: its engine stops, the guns hold their fire, and the sign says so',
    out.out && !tank().running && later === shots && /^Knocked out/.test(outSign),
    `shots ${shots} → ${later}, sign "${outSign}"`,
  );
  // Stop the guns first: repaired, the tank is a target again, and on a slow runner gun A's next shell can land before the check reads.
  evalInApp('(window.__enemy.stop(), true)');
  await menuButtonPress();
  await menuClick('menu-damage-repair');
  const mended = await waitFor(
    'repaired',
    () => {
      const d = damage();
      return !d.out && d.hits === 0 && tank().running && d;
    },
    5000,
  ).catch(() => damage());
  check(
    'Damage → Repair puts it all right',
    !mended.out && mended.hits === 0,
    `"${evalInApp("window.__gameMenu.text('menu-damage-status')")}"`,
  );
  await menuButtonPress();
  evalInApp('(window.__drive.reset("keep"), true)');
}

/**
 * 6v. Enemy tanks on fixed routes (F3.3): Combat → Enemy tanks → Meet A
 *     draws both tanks and parks the tank on the lane where tank A sees it,
 *     and tank A halts for it. Its shots (fired at once through the hook)
 *     strike and a hit is called. HE laid on tank A bursts on its armour to
 *     no effect; AP knocks it out (its wreck drawn, the sign). With the
 *     tank back at the start, out of its sight, tank B drives along its
 *     route. Stop takes the tanks away.
 */
async function theEnemyTanks() {
  const enemy = () => evalInApp('window.__enemy.state()');
  const A = 3;
  const B = 4;
  iwsdk(['xr', 'set-device-state'], {});
  await menuButtonPress();
  await menuClick('menu-tanks-meet-0');
  const met = await waitFor(
    'the tanks drawn and tank A halted for the tank',
    () => {
      const e = enemy();
      const t = evalInApp('window.__drive.state()');
      return (
        e.present[A] &&
        e.guns[A].drawn &&
        e.guns[B].drawn &&
        !e.faceOff[A] &&
        Math.abs(t.z + 230) < 1 &&
        e.guns[A].sees &&
        !e.guns[A].moving &&
        e
      );
    },
    15000,
  ).catch(() => enemy());
  check(
    'Combat → Enemy tanks → Meet A: both tanks are drawn, and tank A sees the tank and halts for it',
    met.guns[A].drawn && met.guns[B].drawn && met.guns[A].sees && !met.guns[A].moving && !met.faceOff[A],
    `drawn ${met.guns[A].drawn}/${met.guns[B].drawn}, A sees ${met.guns[A].sees}, moving ${met.guns[A].moving}, at (${Math.round(met.guns[A].x)}, ${Math.round(met.guns[A].z)}), "${evalInApp("window.__gameMenu.text('menu-tanks-status')")}"`,
  );
  evalInApp(`(window.__enemy.hold(${A}, true), true)`);

  // Tank A fires until it hits.
  let hit = null;
  let fired = 0;
  for (let n = 0; n < 6 && !hit; n++) {
    const before = evalInApp('window.__enemy.shots().length');
    evalInApp(`(window.__enemy.fireNow(${A}), true)`);
    fired++;
    // Tank B may fire too: take tank A's shot.
    const shot = await waitFor(
      "tank A's shot to strike",
      () =>
        evalInApp('window.__enemy.shots()')
          .slice(before)
          .find((x) => x.gun === 3),
      5000,
    ).catch(() => null);
    if (shot?.hit) hit = shot;
    else await sleep(800);
  }
  // Read the sign as soon as the hit lands: tank B's own firing puts its sign up over it a moment later.
  const hitSign = hit
    ? await waitFor(
        'the hit on the sign',
        () => /^Hit! Tank A/.test(evalInApp('window.__enemy.sign')) && evalInApp('window.__enemy.sign'),
        5000,
        100,
      ).catch(() => evalInApp('window.__enemy.sign'))
    : '';
  check(
    "Tank A's shells strike the tank, and a hit is called on the sign",
    hit !== null && /^Hit! Tank A, \d+ o'clock, \d+ m$/.test(hitSign),
    `${fired} shots, sign "${hitSign}"`,
  );

  // HE on its armour does nothing; AP knocks it out.
  const target = evalInApp('window.__firing.enemyFirst') + A;
  const fireAt = async (round) => {
    const records = evalInApp('window.__firing.records().length');
    evalInApp(`(window.__loading.loadNow('${round}'), window.__firing.aimAt(${target}, '${round}'), true)`);
    await sleep(300);
    evalInApp(`(window.__firing.fire('${round}'), true)`);
    return waitFor(`the ${round} shot's result`, () => evalInApp('window.__firing.records()')[records], 10000).catch(() => null);
  };
  const he = await fireAt('he');
  await sleep(1500);
  check(
    'HE on tank A bursts on its armour to no effect',
    he?.counted === -1 && /no effect on its armour/.test(he?.line ?? '') && enemy().alive[A],
    he ? `"${he.line}"` : 'no shot',
  );
  const ap = await fireAt('ap');
  const out = await waitFor(
    'tank A knocked out',
    () => {
      const e = enemy();
      return !e.alive[A] && e;
    },
    10000,
  ).catch(() => enemy());
  const outSign = await waitFor(
    'the knock-out on the sign',
    () => /^Tank A knocked out/.test(evalInApp('window.__enemy.sign')) && evalInApp('window.__enemy.sign'),
    5000,
  ).catch(() => evalInApp('window.__enemy.sign'));
  check(
    'AP on tank A knocks it out: its wreck is drawn, shells pass where it stood, and the sign says so',
    !out.alive[A] && out.alive[B] && out.guns[A].drawn && out.faceOff[A] && ap?.counted === target && /^Tank A knocked out/.test(outSign),
    `${ap ? `"${ap.line}"` : 'no shot'}, alive ${out.alive.join('/')}, sign "${outSign}"`,
  );

  // Back at the start, out of its sight, tank B drives along its route.
  evalInApp('window.__drive.place(0, 0, 0)');
  // It loses the tank after 4 s out of sight, then drives on.
  await waitFor('tank B to drive on', () => enemy().guns[B].moving, 20000).catch(() => null);
  const from = enemy().guns[B];
  await sleep(3000);
  const to = enemy().guns[B];
  check(
    'Out of its sight, tank B drives along its route',
    to.moving && Math.hypot(to.x - from.x, to.z - from.z) > 0.5,
    `moved ${Math.hypot(to.x - from.x, to.z - from.z).toFixed(1)} m, along ${from.along.toFixed(1)} → ${to.along.toFixed(1)} m`,
  );

  await menuButtonPress();
  await menuClick('menu-tanks-stop');
  const stopped = await waitFor(
    'the tanks gone',
    () => {
      const e = enemy();
      return !e.present[A] && !e.present[B] && !e.guns[A].drawn && !e.guns[B].drawn && e;
    },
    5000,
  ).catch(() => enemy());
  check(
    'Enemy tanks → Stop takes the tanks away',
    !stopped.present[B] && stopped.faceOff[B] && !stopped.guns[B].drawn,
    `"${evalInApp("window.__gameMenu.text('menu-tanks-status')")}"`,
  );
  await menuButtonPress();
  evalInApp('(window.__drive.reset("keep"), true)');
}

/**
 * 6t. Overheating (F3.7): Combat → Engine heat → Hot seats a solo player
 *     as driver with the engine running past knocking: the TEMP lamp lit,
 *     the coolant gauge in the red, the engine rough, the driver's sign
 *     and the menu's line saying so. Held hotter than the stall point and
 *     flat out in 1st with the Stick shift, it stalls from the heat and
 *     the sign says why; Engine heat → Normal starts it again warm with
 *     the lamp out.
 */
async function theEngineHeat() {
  const tank = () => evalInApp('window.__drive.state()');
  const box = () => evalInApp('window.__driverStation.engine()');
  iwsdk(['xr', 'set-device-state'], {});
  await menuButtonPress();
  await menuClick('menu-heat-hot');
  const hot = await waitFor(
    'the engine hot',
    () => {
      const s = tank();
      return s.running && s.coolant >= 112 && box().lamps.temp && s;
    },
    8000,
  ).catch(() => tank());
  await sleep(1500);
  const zone = evalInApp('window.__driverStation.zones().at.coolant');
  const status = evalInApp("window.__gameMenu.text('menu-heat-status')");
  const sign = evalInApp('window.__drive.sign');
  check(
    'Combat → Engine heat → Hot: the driver sees the TEMP lamp lit, the coolant gauge in the red, the engine knocking and a sign to idle it',
    hot.running &&
      hot.coolant >= 112 &&
      box().lamps.temp &&
      zone === 'danger' &&
      tank().rough &&
      evalInApp('window.__seats.mine') === 'driver' &&
      /^Engine overheating/.test(sign) &&
      /knocking/.test(status ?? ''),
    `seat ${evalInApp('window.__seats.mine')}, ${Math.round(hot.coolant)} °C, lamp ${box().lamps.temp}, gauge ${zone}, rough ${tank().rough}, sign "${sign}", menu "${status}"`,
  );
  await menuButtonPress();

  // Hotter than the stall point and labouring flat out in 1st: it dies within HEAT_STALL_SECONDS (8 s).
  const stalls = tank().stalls;
  evalInApp('(window.__drive.coolant(125), window.__drive.set({ mode: "stick", gear: 1, accel: 1 }), true)');
  const stalled = await waitFor(
    'the engine to stall from the heat',
    () => {
      const s = tank();
      return !s.running && s.stalls > stalls && s;
    },
    15000,
  ).catch(() => tank());
  await sleep(500);
  const why = evalInApp('window.__drive.sign');
  check(
    'Held too hot, the engine stalls from the heat and the driver is told to let it cool',
    !stalled.running && stalled.stallCause === 'heat' && /^Engine stalled\. Overheated/.test(why),
    `running ${stalled.running}, cause ${stalled.stallCause}, sign "${why}"`,
  );
  evalInApp('(window.__drive.set(null), true)');
  await menuButtonPress();
  await menuClick('menu-heat-normal');
  const normal = await waitFor(
    'the engine back to normal',
    () => {
      const s = tank();
      return s.running && s.coolant < 100 && !box().lamps.temp && s;
    },
    8000,
  ).catch(() => tank());
  check(
    'Engine heat → Normal starts it again, warm, with the TEMP lamp out',
    normal.running && normal.coolant < 100 && !box().lamps.temp,
    `running ${normal.running}, ${Math.round(normal.coolant)} °C, lamp ${box().lamps.temp}`,
  );
  await menuButtonPress();
  evalInApp('(window.__drive.reset("keep"), true)');
}

/**
 * 6u. Enemy anti-tank guns (F3.2): Combat → Enemy guns → Meet A parks the
 *     tank on the lane where gun A first sees it, with the guns drawn and
 *     their shields there to hit; gun A sees the tank there. A shot from
 *     gun A strikes (fired at once through the hook: the emulator's slow
 *     frames stretch its 6 s lay); a hit puts a "Hit!" note on the sign.
 *     AP laid on gun A's shield knocks it out: its wreck is drawn, its
 *     shield no longer hit, and the sign says so. Smoke laid between the
 *     tank and gun B hides the tank from it. Stop takes the guns away.
 */
async function theEnemyGuns() {
  const enemy = () => evalInApp('window.__enemy.state()');
  iwsdk(['xr', 'set-device-state'], {});
  await menuButtonPress();
  await menuClick('menu-enemy-meet-0');
  const met = await waitFor(
    'the guns drawn and the tank where gun A sees it',
    () => {
      const e = enemy();
      const t = evalInApp('window.__drive.state()');
      return e.on && e.guns.slice(0, 3).every((g) => g.drawn) && e.faceOff.slice(0, 3).every((off) => !off) && Math.abs(t.z + 80) < 1 && e;
    },
    10000,
  ).catch(() => enemy());
  const sees = evalInApp('window.__enemy.canSee(0)');
  check(
    'Combat → Enemy guns → Meet A: the three guns are drawn, their shields there to hit, and gun A sees the tank',
    met.on && met.guns.slice(0, 3).every((g) => g.drawn) && met.faceOff.slice(0, 3).every((off) => !off) && sees,
    `on ${met.on}, drawn ${met.guns.map((g) => g.drawn).join('/')}, gun A sees ${sees}, "${evalInApp("window.__gameMenu.text('menu-enemy-status')")}"`,
  );

  // Gun A fires until it hits (each shot corrects the last).
  let hit = null;
  let fired = 0;
  for (let n = 0; n < 6 && !hit; n++) {
    const before = evalInApp('window.__enemy.shots().length');
    evalInApp('(window.__enemy.fireNow(0), true)');
    fired++;
    const shot = await waitFor(
      "gun A's shot to strike",
      () => {
        const s = evalInApp('window.__enemy.shots()');
        return s.length > before && s[s.length - 1];
      },
      5000,
    ).catch(() => null);
    if (shot?.hit) hit = shot;
    await sleep(800);
  }
  const hitSign = hit
    ? await waitFor(
        'the hit on the sign',
        () => /^Hit! Gun A/.test(evalInApp('window.__enemy.sign')) && evalInApp('window.__enemy.sign'),
        5000,
      ).catch(() => evalInApp('window.__enemy.sign'))
    : '';
  check(
    "Gun A's shells strike the tank, and a hit is counted and called on the sign",
    hit !== null && enemy().hits >= 1 && /^Hit! Gun A, \d+ o'clock, \d+ m$/.test(hitSign),
    `${fired} shots, hits ${enemy().hits}, sign "${hitSign}"`,
  );

  // John's play test (14 November 2026): the notice follows the tank. Turned 90° left where it stands, gun A
  // moves from 10 o'clock round to 1, on the sign that is up; the gunner is told which way to traverse.
  let fresh = false;
  for (let n = 0; n < 6 && hit && !fresh; n++) {
    const hits = enemy().hits;
    evalInApp('(window.__enemy.fireNow(0), true)');
    fresh = await waitFor(
      'a fresh hit on the sign',
      () => enemy().hits > hits && /^Hit! Gun A/.test(evalInApp('window.__enemy.sign')),
      3000,
      50,
    ).catch(() => false);
  }
  const before = evalInApp('({ sign: window.__enemy.sign, line: window.__enemy.signLine, mine: window.__seats.mine })');
  evalInApp('(window.__drive.place(0, -80, Math.PI / 2), true)');
  const turned = await waitFor(
    'the notice to follow the tank',
    () => {
      const s = evalInApp('({ sign: window.__enemy.sign, line: window.__enemy.signLine })');
      return / 1 o'clock/.test(s.sign) && s;
    },
    3000,
    50,
  ).catch(() => evalInApp('({ sign: window.__enemy.sign, line: window.__enemy.signLine })'));
  evalInApp('(window.__drive.place(0, -80, 0), window.__damage.repair(), true)');
  const lineOk = before.mine === 'gunner' ? /^(Traverse (left|right) \d+°|Dead ahead of your gun)$/.test(turned.line) : turned.line === '';
  check(
    "The enemy notice's clock follows the tank as it turns, and only the gunner is told which way to traverse",
    !hit || (fresh && / 10 o'clock/.test(before.sign) && / 1 o'clock/.test(turned.sign) && lineOk),
    `${before.mine}: "${before.sign}" / "${before.line}" then turned "${turned.sign}" / "${turned.line}"`,
  );

  // The gunner's AP on gun A's shield.
  const records = evalInApp('window.__firing.records().length');
  const gunA = evalInApp('window.__firing.enemyFirst');
  evalInApp(`(window.__loading.loadNow('ap'), window.__firing.aimAt(${gunA}, 'ap'), true)`);
  await sleep(300);
  evalInApp("(window.__firing.fire('ap'), true)");
  const out = await waitFor(
    'gun A knocked out',
    () => {
      const e = enemy();
      return !e.alive[0] && e;
    },
    10000,
  ).catch(() => enemy());
  const shot = evalInApp('window.__firing.records()')[records];
  const outSign = await waitFor(
    'the knock-out on the sign',
    () => /^Gun A knocked out/.test(evalInApp('window.__enemy.sign')) && evalInApp('window.__enemy.sign'),
    5000,
  ).catch(() => evalInApp('window.__enemy.sign'));
  check(
    "AP on gun A's shield knocks it out: its wreck is drawn, shells pass where it stood, and the sign says so",
    !out.alive[0] &&
      out.alive[1] &&
      out.alive[2] &&
      out.guns[0].drawn &&
      out.faceOff[0] &&
      shot?.counted === gunA &&
      /^Gun A knocked out/.test(outSign),
    `${shot ? `"${shot.line}"` : 'no shot'}, alive ${out.alive.join('/')}, sign "${outSign}"`,
  );

  // Smoke between the tank and gun B hides it from the gun.
  evalInApp('window.__drive.place(0, -160, 0)');
  await sleep(500);
  const bSees = evalInApp('window.__enemy.canSee(1)');
  evalInApp('(window.__smoke.lay(-45, 0, -265), true)');
  const hidden = await waitFor('the smoke to hide the tank from gun B', () => !evalInApp('window.__enemy.canSee(1)'), 20000).catch(
    () => false,
  );
  check('Smoke laid between the tank and gun B hides the tank from it', bSees && hidden, `sees before ${bSees}, hidden ${hidden}`);

  await menuButtonPress();
  await menuClick('menu-enemy-stop');
  const stopped = await waitFor(
    'the guns gone',
    () => {
      const e = enemy();
      return !e.on && e.guns.every((g) => !g.drawn) && e;
    },
    5000,
  ).catch(() => enemy());
  check(
    'Enemy guns → Stop takes the guns away and their shields with them',
    !stopped.on && stopped.faceOff.every(Boolean),
    `"${evalInApp("window.__gameMenu.text('menu-enemy-status')")}"`,
  );
  await menuButtonPress();

  // F5.7b: Move digs the guns in at other places, drawn afresh, and the menu says where. Meet A from one of
  // gun A's other places (its third, 460 m off on the lane's right) parks the tank where it sees it from there,
  // and AP on its shield there knocks it out: the shield moved with it.
  await menuButtonPress();
  await menuClick('menu-enemy-meet-0');
  await waitFor('the guns back', () => enemy().on, 10000).catch(() => false);
  await menuButtonPress();
  await menuClick('menu-enemy-move');
  const moved = await waitFor(
    'the guns dug in elsewhere',
    () => {
      const e = enemy();
      const line = evalInApp("window.__gameMenu.text('menu-enemy-status')");
      return e.places.some((k) => k > 0) && /Guns at places \d, \d, \d$/.test(line) && { places: e.places, line };
    },
    5000,
  ).catch(() => ({ places: enemy().places, line: evalInApp("window.__gameMenu.text('menu-enemy-status')") }));
  await menuButtonPress();
  evalInApp('(window.__enemy.placeGuns([2, 0, 0]), window.__damage.repair(), true)');
  await menuButtonPress();
  await menuClick('menu-enemy-meet-0');
  const there = await waitFor(
    'the tank where gun A sees it from its third place',
    () => {
      const e = enemy();
      const t = evalInApp('window.__drive.state()');
      const a = e.guns[0];
      return (
        e.places[0] === 2 &&
        a.drawn &&
        Math.abs(a.x - 290) < 1 &&
        // Drawn tile-local: 460 m north is 340 m south of the start's tile.
        Math.abs(a.z - 340) < 1 &&
        !e.faceOff[0] &&
        Math.abs(t.z + 100) < 1 &&
        e
      );
    },
    10000,
  ).catch(() => enemy());
  const seesThere = evalInApp('window.__enemy.canSee(0)');
  check(
    'Combat → Enemy guns → Move digs the guns in elsewhere and says where; Meet A then parks the tank where gun A sees it from its other place',
    moved.places.some((k) => k > 0) && /Guns at places \d, \d, \d$/.test(moved.line) && there.places[0] === 2 && seesThere,
    `moved to ${moved.places.join('/')} "${moved.line}", then gun A at ${there.guns[0].x.toFixed(0)}, ${there.guns[0].z.toFixed(0)}, sees ${seesThere}`,
  );
  const placedRecords = evalInApp('window.__firing.records().length');
  evalInApp(`(window.__loading.loadNow('ap'), window.__firing.aimAt(${gunA}, 'ap'), true)`);
  await sleep(300);
  evalInApp("(window.__firing.fire('ap'), true)");
  const outThere = await waitFor('gun A knocked out at its other place', () => !enemy().alive[0], 10000).catch(() => false);
  const placedShot = evalInApp('window.__firing.records()')[placedRecords];
  const struck = placedShot ? Math.hypot(placedShot.point[0] - 290, placedShot.point[2] + 460) : Infinity;
  check(
    "AP on gun A's shield at its other place knocks it out there",
    outThere && placedShot?.counted === gunA && struck < 3,
    `${placedShot ? `"${placedShot.line}", ${struck.toFixed(1)} m from the gun` : 'no shot'}`,
  );
  evalInApp('(window.__enemy.placeGuns([0, 0, 0]), window.__enemy.stop(), window.__damage.repair(), true)');
  evalInApp('(window.__drive.reset("keep"), true)');
}

/**
 * 6s. Ammunition types (F3.1): Combat → Ammunition rack → All HE fills
 *     every rack slot with HE and Mixed puts the mixed rack back; Combat →
 *     Ready on the gun → HE seats a solo player as gunner laid on the 250 m
 *     gun and loaded with HE, whose shot hits it; an HE round laid to burst
 *     on the ground 3 m beside the gun counts by its blast; Ready on the
 *     gun → Smoke fires a smoke round that counts no hit and lays a screen
 *     that grows and hides the gun from the tank (screenshot from the
 *     gunner's eyes).
 */
async function theAmmunition() {
  const loading = () => evalInApp('window.__loading.state()');
  iwsdk(['xr', 'set-device-state'], {});
  await menuButtonPress();
  await menuClick('menu-rack-he');
  const allHe = await waitFor(
    'the rack all HE',
    () => {
      const s = loading();
      return s.kinds.every((k) => k === 'he') && s;
    },
    5000,
  ).catch(() => loading());
  check(
    'Combat → Ammunition rack → All HE fills every rack slot with HE, and the button shows it',
    allHe.rack === 'he' && allHe.kinds.every((k) => k === 'he') && evalInApp("window.__gameMenu.selected('menu-rack-he')"),
    `rack ${allHe.rack}: ${allHe.kinds.join(', ')}`,
  );
  await menuClick('menu-rack-mixed');
  const mixed = await waitFor(
    'the mixed rack',
    () => {
      const s = loading();
      return s.rack === 'mixed' && s;
    },
    5000,
  ).catch(() => loading());
  check('Mixed puts back AP in the lower row, HE and smoke above', mixed.kinds.join() === 'ap,ap,he,smoke', mixed.kinds.join(', '));

  await menuClick('menu-ammo-ready-he');
  const ready = await waitFor(
    'laid on the gun and loaded with HE',
    () =>
      evalInApp('window.__rangeRun.pending') === -1 &&
      loading().loaded &&
      loading().loadedRound === 'he' &&
      evalInApp('window.__seats.mine') === 'gunner',
    8000,
  ).catch(() => false);
  const predicted = evalInApp("window.__firing.predict('he')");
  check(
    'Combat → Ready on the gun → HE seats a solo player as gunner, loaded with HE and laid for its drop on the 250 m gun',
    ready && predicted.kind === 'target' && predicted.target === 1,
    `seat ${evalInApp('window.__seats.mine')}, loaded ${loading().loadedRound}, the shot would: ${predicted.line}; board "${loading().board[2]}"`,
  );
  const fireAndWait = async (label) => {
    const n = evalInApp('window.__firing.records().length');
    evalInApp('(window.__turret.pullTrigger(), true)');
    return waitFor(
      label,
      () => {
        const r = evalInApp('window.__firing.records()');
        return r.length > n && evalInApp('window.__firing.flying()') === 0 && r[r.length - 1];
      },
      6000,
    ).catch(() => null);
  };
  const hits0 = evalInApp('window.__firing.hits()[1]');
  const he = await fireAndWait('the HE round to land');
  check(
    'The HE round hits the gun',
    he !== null && he.ammo === 'he' && he.counted === 1 && evalInApp('window.__firing.hits()[1]') === hits0 + 1,
    he ? `"${he.line}"` : 'no shot',
  );

  // Laid 3 m right of the gun's middle and down at its foot: it bursts on the ground beside it.
  evalInApp("(window.__loading.loadNow('he'), window.__firing.aimAt(1, 'he', 3, -1.15), true)");
  await sleep(300);
  const blast = await fireAndWait('the HE round to burst beside the gun');
  check(
    'An HE round bursting on the ground beside the gun counts by its blast',
    blast !== null && blast.kind === 'ground' && blast.counted === 1 && /^HE burst \d m from the 250 m gun: hit$/.test(blast.line),
    blast ? `"${blast.line}"` : 'no shot',
  );

  await menuButtonPress();
  await menuClick('menu-ammo-ready-smoke');
  await waitFor('loaded with smoke', () => evalInApp('window.__rangeRun.pending') === -1 && loading().loadedRound === 'smoke', 8000).catch(
    () => null,
  );
  const clouds0 = evalInApp('window.__smoke.clouds().length');
  const smoke = await fireAndWait('the smoke round to land');
  const grown = await waitFor(
    'the screen to grow',
    () => {
      const c = evalInApp('window.__smoke.clouds()');
      return c.length > clouds0 && c[c.length - 1].radius > 8 && c[c.length - 1];
    },
    15000,
  ).catch(() => null);
  // From the muzzle's height at the tank to the gun's middle, world space.
  const hidden = evalInApp(`(() => {
    const t = window.__drive.state();
    const g = window.__range.targets()[1];
    return window.__smoke.blocks([t.x, (t.y ?? 0) + 2.4, t.z], [g.x, 1.2, g.z]);
  })()`);
  const eye = evalInApp('window.__seats.eye("gunner")');
  iwsdk(['xr', 'set-transform'], { device: 'headset', position: toOrigin(eye) });
  iwsdk(['xr', 'look-at'], { device: 'headset', target: toOrigin([eye[0] + 2, eye[1], eye[2] - 30]) });
  await sleep(300);
  iwsdk(['browser', 'screenshot', '--output-file', 'artifacts/xr-smoke-screen.png'], {});
  check(
    'A smoke round on the gun counts no hit and lays a screen that grows and hides the gun',
    smoke !== null && smoke.ammo === 'smoke' && smoke.counted === -1 && grown !== null && hidden,
    `${smoke ? `"${smoke.line}"` : 'no shot'}, cloud ${grown ? `radius ${grown.radius.toFixed(1)} m at (${grown.x.toFixed(0)}, ${grown.z.toFixed(0)})` : 'none'}, hides the gun ${hidden}`,
  );

  // The bank stays where it landed: its upwind end holds while the wind draws it out downwind.
  const upwind = (c) => {
    const n = Math.hypot(c.x - c.laidX, c.z - c.laidZ) || 1;
    return [c.x - ((c.x - c.laidX) / n) * c.halfLength, c.z - ((c.z - c.laidZ) / n) * c.halfLength];
  };
  const last = () => {
    const c = evalInApp('window.__smoke.clouds()');
    return c[c.length - 1];
  };
  // Fully grown first (4 s): while it grows its upwind edge spreads too.
  const before = await waitFor(
    'the bank fully grown',
    () => {
      const c = last();
      return c && c.age > 4.5 && c;
    },
    20000,
  ).catch(() => last());
  await waitFor(
    'the wind to draw the bank out',
    () => {
      const c = last();
      return c && c.halfLength > before.halfLength + 2 && c;
    },
    20000,
  ).catch(() => null);
  const after = last();
  const held = Math.hypot(upwind(after)[0] - upwind(before)[0], upwind(after)[1] - upwind(before)[1]);
  iwsdk(['browser', 'screenshot', '--output-file', 'artifacts/xr-smoke-stretched.png'], {});
  check(
    'The smoke bank stays where it landed, its upwind end put, while the wind draws it out downwind',
    after.halfLength > before.halfLength + 2 && held < 0.5,
    `half length ${before.halfLength.toFixed(1)} → ${after.halfLength.toFixed(1)} m over ${(after.age - before.age).toFixed(1)} s, upwind end moved ${held.toFixed(2)} m`,
  );
  iwsdk(['xr', 'set-device-state'], {});
}

/**
 * 6r. The biathlon race (F5.3b): Practice → Biathlon race → Start parks
 *     the tank short of the course's start line and counts down, the
 *     gunner's rack holding the line's three rounds (its fourth slot
 *     empty); after Go, Ready line 1 puts a solo player in the gunner's
 *     seat halted in firing box 1, laid on a board and loaded. Each trigger
 *     pull brings a board down (its white cover over the disc) and spends a
 *     round; after the third the line is shot clean (a sign says so), the
 *     rack is empty and the loading board says no rounds are left
 *     (screenshot from the gunner's eyes). Stop ends the race: the covers
 *     go and the rack is full again.
 */
async function theBiathlonRace() {
  const run = () => evalInApp('window.__rangeRun.state()');
  const tank = () => evalInApp('window.__drive.state()');
  const places = () => evalInApp('window.__loading.state().shells.map((s) => s.place)');
  iwsdk(['xr', 'set-device-state'], {});
  // This race picks its lines' ranges, as a player's does (the test loads with them fixed).
  evalInApp('(window.__rangeRun.pickRanges(true), true)');
  await menuButtonPress();
  await menuClick('menu-race-start');
  const started = await waitFor(
    'the race counting down at the course start',
    () => {
      const s = run();
      const t = tank();
      return s.mode === 'biathlon' && s.phase === 'running' && Math.abs(t.x - 37) < 0.5 && Math.abs(t.z) < 0.5 && s;
    },
    10000,
  ).catch(() => run());
  const rack = await waitFor(
    "the line's three rounds in the rack",
    () => {
      const p = places();
      return p.filter((x) => x === 'spent').length === 1 && p;
    },
    8000,
  ).catch(() => places());
  check(
    "Practice → Biathlon race → Start parks the tank short of the course's start line and counts down, three rounds in the rack",
    started.mode === 'biathlon' &&
      started.phase === 'running' &&
      started.rounds === 3 &&
      started.laps === 0 &&
      evalInApp('window.__rangeRun.rounds()') === 3 &&
      rack.filter((x) => x === 'rack').length === 3,
    `${started.mode} ${started.phase}, clock ${started.clock?.toFixed(1)}, rounds ${started.rounds}, rack ${rack.join('/')}, "${started.line}"`,
  );
  const ranges = started.ranges ?? [];
  const drawn = evalInApp('window.__rangeRun.boardAt(4)');
  const layout = evalInApp('window.__course.layout().boards[4]');
  const [box2x, box2z] = evalInApp('window.__course.layout().boxes[1]');
  check(
    "The race stands each line's boards at a range of its own picking: line 1 350 to 450 m, line 2 450 to 550 m, drawn there",
    ranges.length === 2 &&
      ranges[0] >= 350 &&
      ranges[0] <= 450 &&
      ranges[1] >= 450 &&
      ranges[1] <= 550 &&
      ranges.every((r) => r % 10 === 0) &&
      JSON.stringify(evalInApp('window.__rangeRun.ranges()')) === JSON.stringify(ranges) &&
      drawn !== null &&
      Math.hypot(drawn[0] - box2x, drawn[2] - box2z) > ranges[1] - 1 &&
      Math.abs(Math.hypot(layout.x - box2x, layout.z - box2z) - ranges[1]) < 1,
    `ranges ${ranges.join(' and ')} m, board 5 drawn at (${drawn?.map((v) => v.toFixed(0)).join(', ')})`,
  );
  // Go! (the run's clock steps at most 0.25 s a frame, so a slow runner takes a while over the countdown).
  await waitFor('Go', () => run().clock >= 0.2, 60000).catch(() => null);

  await menuButtonPress();
  await menuClick('menu-race-ready-0');
  const fallen = [];
  // The board flags (docs/biathlon-race.md): yellow over the board to shoot next, green over each one down.
  let flagsBefore = [];
  for (let k = 0; k < 3; k++) {
    if (k > 0) evalInApp('(window.__rangeRun.readyLine(0), true)');
    const loaded = await waitFor(
      `laid on board ${k + 1} and loaded`,
      () => {
        const l = evalInApp('window.__loading.state()');
        return l.loaded && evalInApp('window.__rangeRun.lineNow()') === 0 && evalInApp('window.__seats.mine') === 'gunner' && l;
      },
      15000,
    ).catch(() => null);
    if (loaded === null) break;
    if (k === 0) flagsBefore = evalInApp('window.__rangeRun.boardFlags()');
    evalInApp('(window.__turret.pullTrigger(), true)');
    const down = await waitFor(
      `board ${k + 1} down`,
      () => {
        const s = run();
        return s.boardAt[k] >= 0 && evalInApp('window.__firing.flying()') === 0 && s;
      },
      15000,
    ).catch(() => null);
    fallen.push(down !== null);
  }
  const shot = await waitFor(
    'the line shot clean',
    () => {
      const s = run();
      return s.closed === 1 && s.owed === 0 && s;
    },
    10000,
  ).catch(() => run());
  const covers = evalInApp('window.__rangeRun.covers()');
  check(
    'Ready line 1 lays and loads in firing box 1; each round fired brings a line 1 board down under its cover; the third shoots the line clean',
    fallen.length === 3 &&
      fallen.every(Boolean) &&
      shot.closed === 1 &&
      shot.owed === 0 &&
      shot.rounds === 0 &&
      shot.shots === 3 &&
      covers.slice(0, 3).every(Boolean) &&
      !covers.slice(3).some(Boolean) &&
      evalInApp('window.__rangeRun.coverAt(0)') !== null,
    `boards down ${fallen.join('/')}, covers ${covers.join('/')}, rounds ${shot.rounds}, owed ${shot.owed}, note "${shot.note}", "${shot.line}"`,
  );
  const flagsAfter = evalInApp('window.__rangeRun.boardFlags()');
  check(
    "A yellow flag stands over line 1's first board before the first round, and a green one over each board once the line is shot clean; line 2 has none",
    flagsBefore.join() === 'aim,none,none,none,none,none' && flagsAfter.join() === 'hit,hit,hit,none,none,none',
    `before ${flagsBefore.join('/')}, after ${flagsAfter.join('/')}`,
  );
  const sign = await waitFor(
    "the line's sign",
    () => {
      const t = evalInApp('window.__rangeRun.sign');
      return t === 'Line 1: clean!' && t;
    },
    5000,
  ).catch(() => evalInApp('window.__rangeRun.sign'));
  const empty = await waitFor(
    'the rack empty',
    () => {
      const l = evalInApp('window.__loading.state()');
      return l.shells.every((x) => x.place === 'spent') && /No rounds left$/.test(l.board[2]) && l;
    },
    8000,
  ).catch(() => evalInApp('window.__loading.state()'));
  const eye = evalInApp('window.__seats.eye("gunner")');
  iwsdk(['xr', 'set-transform'], { device: 'headset', position: toOrigin(eye) });
  await sleep(300);
  iwsdk(['browser', 'screenshot', '--output-file', 'artifacts/xr-race-line.png'], {});
  check(
    'With the line shot a sign says so, the rack is empty and the loading board says no rounds are left',
    sign === 'Line 1: clean!' && empty.shells.every((x) => x.place === 'spent') && /No rounds left$/.test(empty.board[2]),
    `sign "${sign}", rack ${empty.shells.map((x) => x.place).join('/')}, board "${empty.board[2]}"`,
  );

  // The boards are at 3 o'clock, and the seated gunner turns with the turret: face forward again for the menu's ray.
  evalInApp('(window.__turret.forward(), true)');
  await sleep(500);
  await menuButtonPress();
  await menuClick('menu-race-stop');
  const stopped = await waitFor(
    'the race stopped, the rack full',
    () => {
      const s = run();
      return s.phase === 'idle' && places().every((x) => x !== 'spent') && evalInApp('window.__rangeRun.rounds()') === null && s;
    },
    8000,
  ).catch(() => run());
  const after = evalInApp('window.__rangeRun.covers()');
  check(
    'Biathlon race → Stop ends the race: the covers come down and the rack is full again',
    stopped.phase === 'idle' && !after.some(Boolean) && places().every((x) => x === 'rack'),
    `${stopped.phase}, covers ${after.join('/')}, rack ${places().join('/')}`,
  );
  await menuButtonPress();
  evalInApp("(window.__rangeRun.pickRanges(false), window.__drive.reset(), window.__turret.forward(), window.__seats.ask('driver'), true)");
  iwsdk(['xr', 'set-device-state'], {});
}

/**
 * 6r'. The race's finish and score board (docs/biathlon-results.md): a race
 *     started, the tank driven on, and the Dev menu's Finish ends it. The
 *     host holds the tank, braked to a stop though the driver still pushes,
 *     then parks it where it stands: engine off, neutral, the parking brake
 *     as a game starts. The score board opens in the tank with the race's
 *     time, its laps and its place (assisted: not on the best races)
 *     (screenshot from the driver's eyes); Race again starts a new race at
 *     the start line and shuts it.
 */
async function theRaceScoreBoard() {
  const run = () => evalInApp('window.__rangeRun.state()');
  const tank = () => evalInApp('window.__drive.state()');
  const ui = () =>
    evalInApp(
      "(() => { const t = (id) => window.__startScreen.text(id); return { page: window.__startScreen.page, title: t('race-title'), time: t('race-time'), lap: t('race-lap-0'), place: t('race-place'), shooting: t('race-shooting'), best: window.__startScreen.shown('race-best-none') }; })()",
    );
  evalInApp("(window.__seats.ask('driver'), window.__rangeRun.race(), true)");
  const started = await waitFor('a race past its countdown', () => {
    const s = run();
    return s.mode === 'biathlon' && s.phase === 'running' && s.clock >= 0.2 && s;
  }).catch(() => run());
  // Driven on up the straight, the brake off, pushing hard.
  evalInApp("(window.__drive.engine('start'), window.__drive.set({ mode: 'auto', left: 0.8, right: 0.8, parkingBrake: false }), true)");
  const moving = await waitFor(
    'the tank moving',
    () => {
      const t = tank();
      return t.speed > 2 && t;
    },
    30000,
  ).catch(() => tank());
  evalInApp('(window.__rangeRun.finish(), true)');
  const held = await waitFor(
    'the race over and the tank held',
    () => {
      const s = run();
      return s.phase === 'done' && evalInApp('window.__drive.held') === 'hold' && s;
    },
    10000,
  ).catch(() => run());
  const parked = await waitFor(
    'the tank stopped and parked',
    () => {
      const t = tank();
      return Math.abs(t.speed) < 0.05 && !t.running && t;
    },
    40000,
  ).catch(() => tank());
  // Let go of the sticks: the driver's own controls, as the park left them.
  evalInApp('(window.__drive.set(null), true)');
  const brake = evalInApp('window.__settings.brake');
  const controls = await waitFor(
    'the hold let go and the controls as a game starts',
    () => {
      const c = evalInApp('window.__drive.controls()');
      return evalInApp('window.__drive.held') === 'off' && c.gear === 0 && c.parkingBrake === brake && !c.battery && !c.ignition && c;
    },
    15000,
  ).catch(() => evalInApp('window.__drive.controls()'));
  check(
    "The race's finish brakes the tank to a stop though the driver pushes on, then parks it there: engine off, neutral, switches off, brake as at the start",
    started.phase === 'running' &&
      moving.speed > 2 &&
      held.phase === 'done' &&
      held.assisted &&
      Math.abs(parked.speed) < 0.05 &&
      !parked.running &&
      controls.gear === 0 &&
      controls.parkingBrake === brake &&
      !controls.battery,
    `moving ${moving.speed?.toFixed(1)} m/s, ${held.phase}${held.assisted ? ' (assisted)' : ''}, then ${parked.speed?.toFixed(2)} m/s engine ${parked.running ? 'on' : 'off'}, gear ${controls.gear}, brake ${controls.parkingBrake}, held ${evalInApp('window.__drive.held')}`,
  );
  const board = await waitFor(
    'the score board',
    () => {
      const u = ui();
      return u.page === 'race' && u;
    },
    20000,
  ).catch(() => ui());
  const s = run();
  check(
    "The race's score board opens in the tank: its time, each lap, the shooting, and why an assisted race isn't on the best races",
    board.page === 'race' &&
      board.title === 'Finished (assisted)' &&
      board.time === s.line.match(/Finished in ([0-9:.]+)/)?.[1] &&
      /^Lap 1 {3}\d+:\d\d\.\d$/.test(board.lap) &&
      board.shooting === 'Shooting: line 1 0/3, line 2 0/3, no misses' &&
      board.place === "Assisted: not on your crew's best races.",
    `${board.page}: "${board.title}" ${board.time}, "${board.lap}", "${board.shooting}", "${board.place}"`,
  );
  // The boards go by crew (docs/crew-names.md): this player alone is a crew of one, named on the board and the HQ strip.
  const crew = evalInApp('window.__net.crew()');
  const named = evalInApp(
    "(() => { const t = (id) => window.__startScreen.text(id); return { label: t('race-best-label'), rank: t('race-crew-rank'), strip: t('hq-crew-name') }; })()",
  );
  check(
    "The score board's boards are the crew's: its name over its best races, and where it stands among the crews on this headset",
    crew.who === 'you alone' &&
      crew.key === crew.me &&
      named.label === `${crew.name}: best races` &&
      named.rank.startsWith(crew.name) &&
      named.strip === crew.name,
    `crew ${crew.name} (${crew.key}, ${crew.who}): "${named.label}", "${named.rank}", strip "${named.strip}"`,
  );
  const eye = evalInApp('window.__seats.eye("driver")');
  iwsdk(['xr', 'set-transform'], { device: 'headset', position: toOrigin(eye) });
  await sleep(500);
  iwsdk(['browser', 'screenshot', '--output-file', 'artifacts/xr-race-score-board.png'], {});
  // Watch replay (docs/biathlon-replay.md): the race just run, from its start, in place of the board, which comes back as it shuts.
  const replay = () =>
    evalInApp(
      '(() => { const r = window.__replay.state(); return { open: r.open, key: r.key, screen: r.screen, samples: r.raceSamples, first: r.chapters[0]?.kind, page: window.__startScreen.page }; })()',
    );
  const watchShown = evalInApp("window.__startScreen.shown('race-replay')");
  evalInApp("(window.__startScreen.click('race-replay'), true)");
  const watching = await waitFor(
    'the race’s replay open',
    () => {
      const r = replay();
      return r.open && r.screen && r.page === null && r;
    },
    10000,
  ).catch(() => replay());
  evalInApp('(window.__replay.close(), true)');
  const boardBack = await waitFor(
    'the score board back',
    () => {
      const r = replay();
      return !r.open && r.page === 'race' && r;
    },
    10000,
  ).catch(() => replay());
  check(
    'Watch replay on the score board plays the race just run in place of the board, which comes back as the replay shuts',
    watchShown &&
      watching.open &&
      watching.key === s.id &&
      watching.samples > 50 &&
      watching.first === 'start' &&
      boardBack.page === 'race',
    `shown ${watchShown}; race ${watching.key} (this race ${s.id}), ${watching.samples} samples, first chapter ${watching.first}, page ${watching.page}; then ${boardBack.open ? 'still open' : 'shut'}, page ${boardBack.page}`,
  );
  evalInApp("(window.__startScreen.click('race-again'), true)");
  const again = await waitFor(
    'a new race at the start line',
    () => {
      const r = run();
      const t = tank();
      return r.id > s.id && r.phase === 'running' && Math.abs(t.x - 37) < 0.5 && Math.abs(t.z) < 0.5 && r;
    },
    15000,
  ).catch(() => run());
  check(
    'Race again on the score board starts a new race at the start line and shuts the board',
    again.id > s.id && again.phase === 'running' && evalInApp('window.__startScreen.page') === null,
    `race ${s.id} -> ${again.id} ${again.phase}, page ${evalInApp('window.__startScreen.page')}`,
  );
  evalInApp('(window.__rangeRun.stop(), true)');
  await waitFor('the race stopped', () => run().phase === 'idle', 8000).catch(() => null);
  evalInApp("(window.__drive.reset(), window.__turret.forward(), window.__seats.ask('driver'), true)");
  iwsdk(['xr', 'set-device-state'], {});
}

/**
 * 6e''. The driver's convoy position (docs/convoy-seat.md): Practice → Drive
 *     the tank → Head out raises the driver's seat through a fade: the eyes
 *     come up over the roof in the hatch's middle, the hatch's lid lies open
 *     beside it, the periscope is down, and the view clears (screenshot from
 *     the eyes); both hands take the tillers by their convoy grips and pull
 *     them back; Head out again lowers the seat. Then the seat lever, pulled
 *     back, raises it, and pulled again lowers it.
 */
async function theConvoySeat() {
  const convoy = () => evalInApp('window.__convoy.state()');
  const station = () => evalInApp('window.__driverStation.state()');
  const handle = (id, deg) => evalInApp(`window.__driverStation.handle(${JSON.stringify(id)}${deg === undefined ? '' : `, ${deg}`})`);
  const squeeze = (device, value) => iwsdk(['xr', 'set-gamepad-state'], { device, buttons: [{ index: SQUEEZE, value }] });
  const handTo = (device, p, duration = 0.4) => iwsdk(['xr', 'animate-to'], { device, position: toOrigin(p), duration });
  const take = async (device, id) => {
    handTo(device, handle(id));
    await sleep(600);
    squeeze(device, 1);
    const hand = device.replace('controller-', '');
    await waitFor(`the ${hand} hand on the ${id}`, () => station().heldBy[id] === hand, 3000, 100).catch(() => {});
  };
  const roofTop = 1.47 + 0.08;

  iwsdk(['xr', 'set-device-state'], {});
  await sleep(300);
  evalInApp('(window.__drive.set(null), window.__drive.reset(), true)');
  const downEye = evalInApp('window.__seats.eye("driver")');
  await menuButtonPress();
  await practice('headOut');
  const up = await waitFor(
    'the seat raised and the view clear',
    () => {
      const c = convoy();
      const s = seated();
      return c.shown && s.fade === 0 && s.head[1] > roofTop + 0.01 && { c, s };
    },
    10000,
  ).catch(() => ({ c: convoy(), s: seated() }));
  const looks = evalInApp(
    '({ lid: window.__interior.state().lids.driver, scope: window.__periscope.driver.head().at, eye: window.__seats.eye("driver") })',
  );
  check(
    "Practice → Head out raises the driver's seat: the eyes come up over the roof in the hatch, the lid lies open, the periscope is down, the view clear",
    up.c.shown &&
      up.s.mine === 'driver' &&
      up.s.head[1] > roofTop + 0.01 &&
      up.s.fade === 0 &&
      looks.lid &&
      looks.scope[1] < roofTop + 0.04 &&
      looks.eye[1] - downEye[1] > 0.25 &&
      flatGap(up.s.head, looks.eye) < 0.08,
    `seat ${up.s.mine}, head ${fmt(up.s.head)}, eye point ${fmt(looks.eye)} (down ${fmt(downEye)}), fade ${up.s.fade}, lid open ${looks.lid}, periscope head at ${looks.scope[1].toFixed(3)}`,
  );
  iwsdk(['xr', 'look-at'], { device: 'headset', target: toOrigin([looks.eye[0], looks.eye[1] - 0.4, looks.eye[2] - 6]) });
  await sleep(300);
  iwsdk(['browser', 'screenshot', '--output-file', 'artifacts/xr-convoy.png'], {});

  // The tillers by their convoy grips: pulled back, they steer as from the seat below.
  const gripAt = handle('tillerLeft');
  await take('controller-left', 'tillerLeft');
  await take('controller-right', 'tillerRight');
  handTo('controller-left', handle('tillerLeft', -15));
  handTo('controller-right', handle('tillerRight', -15));
  const pulled = await waitFor(
    'both tillers pulled back by their convoy grips',
    () => {
      const s = station();
      return s.left < -0.4 && s.right < -0.4 && s;
    },
    5000,
  ).catch(() => station());
  check(
    'Raised, both hands take the tillers by their convoy grips, up where the hands rest, and pull them back',
    pulled.heldBy.tillerLeft === 'left' &&
      pulled.heldBy.tillerRight === 'right' &&
      pulled.left < -0.4 &&
      pulled.right < -0.4 &&
      looks.eye[1] - gripAt[1] < 0.55,
    `held by ${pulled.heldBy.tillerLeft} and ${pulled.heldBy.tillerRight}, tillers ${pulled.left.toFixed(2)} and ${pulled.right.toFixed(2)}, grip ${(looks.eye[1] - gripAt[1]).toFixed(2)} m under the eyes`,
  );
  squeeze('controller-left', 0);
  squeeze('controller-right', 0);
  iwsdk(['xr', 'set-device-state'], {});
  await sleep(300);

  // No gun stop for now (John, 2026-11-08): with the driver's head out, the turret still turns past their hatch.
  evalInApp('(window.__turret.forward(), true)');
  await sleep(200);
  evalInApp('(window.__turret.crank(10), true)');
  const turned = await waitFor(
    'the turret turned 20° left',
    () => {
      const t = evalInApp('({ yaw: window.__turret.state().yawDeg, stops: window.__turret.headOutStops })');
      return t.yaw > 19 && t;
    },
    3000,
    100,
  ).catch(() => evalInApp('({ yaw: window.__turret.state().yawDeg, stops: window.__turret.headOutStops })'));
  check(
    "Head out, the crank still turns the turret 20° left, past the driver's hatch (the gun stop is off)",
    turned.yaw > 19 && turned.stops === 0,
    `turret ${turned.yaw.toFixed(1)}° left, stops ${turned.stops}`,
  );
  evalInApp('(window.__turret.forward(), true)');

  await menuButtonPress();
  await practice('headOut');
  const down = await waitFor(
    'the seat lowered',
    () => {
      const c = convoy();
      const s = seated();
      return !c.shown && s.fade === 0 && s.head[1] < roofTop - 0.1 && { c, s };
    },
    10000,
  ).catch(() => ({ c: convoy(), s: seated() }));
  // Raising the seat opened the hatch (docs/hatches.md): it stays open until its lever shuts it ("Lower seat ... Close hatch").
  check(
    'Head out again lowers the seat: the eyes back under the roof, the hatch left open for its latch to shut',
    !down.c.shown &&
      down.s.head[1] < roofTop - 0.1 &&
      evalInApp('window.__interior.state().lids.driver') &&
      evalInApp('window.__hatches.state().wanted.driver'),
    `head ${fmt(down.s.head)}, lid open ${evalInApp('window.__interior.state().lids.driver')}`,
  );

  // The seat lever, right of the cushion: drawn leaning forward where the hand finds it; pull it back to raise the seat, and again to lower it.
  const resting = convoy();
  check(
    'The seat lever is drawn leaning forward at rest, where its grip is',
    Math.abs(resting.drawn - resting.lever) < 0.01 && resting.lever > (40 * Math.PI) / 180,
    `lever ${((resting.lever * 180) / Math.PI).toFixed(1)}°, drawn ${((resting.drawn * 180) / Math.PI).toFixed(1)}°`,
  );
  const settled = [];
  for (const want of [true, false]) {
    const lever = evalInApp('window.__convoy.lever()');
    handTo('controller-right', lever);
    await sleep(600);
    squeeze('controller-right', 1);
    await waitFor('the hand on the seat lever', () => convoy().held, 3000, 100).catch(() => {});
    handTo('controller-right', [lever[0], lever[1] + 0.045, lever[2] + 0.085]);
    const moved = await waitFor(
      `the seat ${want ? 'up' : 'down'} by its lever`,
      () => {
        const c = convoy();
        return c.shown === want && c;
      },
      8000,
    ).catch(() => convoy());
    squeeze('controller-right', 0);
    check(
      `Pulling the seat lever back ${want ? 'raises' : 'lowers'} the seat, the lever drawn where the hand has it`,
      moved.shown === want && Math.abs(moved.drawn - moved.lever) < 0.01,
      `lever ${((moved.lever * 180) / Math.PI).toFixed(1)}°, drawn ${((moved.drawn * 180) / Math.PI).toFixed(1)}°, held ${moved.held}, seat ${moved.shown ? 'up' : 'down'}`,
    );
    iwsdk(['xr', 'set-device-state'], {});
    await waitFor('the view clear', () => seated().fade === 0, 5000).catch(() => {});
    // One pull, one move: the seat moving under the hand still holding the lever doesn't move it back.
    await sleep(1000);
    settled.push(convoy());
  }
  check(
    'Each pull of the seat lever moves the seat once: it stays where the pull left it once let go',
    settled[0].wanted && settled[0].shown && !settled[1].wanted && !settled[1].shown,
    `after raising: wanted ${settled[0].wanted}, shown ${settled[0].shown}; after lowering: wanted ${settled[1].wanted}, shown ${settled[1].shown}`,
  );
}

/**
 * 6e‴. The hatch latches (docs/hatches.md): the driver's hatch, left open by
 *     the convoy seat, is shut by turning its latch's knob back along the
 *     rim and opened again by turning it out, the lid swinging and the latch
 *     left in its notch; it can't be shut with the seat raised. Then in the
 *     gunner's seat, their latch opens and shuts theirs. Back to the
 *     driver's seat.
 */
async function theHatchLatches() {
  const hatches = () => evalInApp('window.__hatches.state()');
  const lids = () => evalInApp('window.__interior.state()');
  const latch = (hatch, deg) => evalInApp(`window.__hatches.latch(${JSON.stringify(hatch)}${deg === undefined ? '' : `, ${deg}`})`);
  const squeeze = (device, value) => iwsdk(['xr', 'set-gamepad-state'], { device, buttons: [{ index: SQUEEZE, value }] });
  const handTo = (device, p, duration = 0.4) => iwsdk(['xr', 'animate-to'], { device, position: toOrigin(p), duration });
  const deg = (r) => (r * 180) / Math.PI;
  /** Take `hatch`'s latch with `device`'s hand and move it to `toDeg`; let go once its hatch is as wanted. */
  const work = async (device, hatch, toDeg, open) => {
    const side = device === 'controller-left' ? 'left' : 'right';
    const grip = () =>
      evalInApp(
        `(() => { const s = window.__debug.world.player.gripSpaces.${side}; s.updateWorldMatrix(true, false); return s.getWorldPosition(s.position.clone()).toArray(); })()`,
      );
    // Squeeze only once the hand has stopped on the handle: taken on the way there, the latch keeps the hand's angle
    // off it (the kit never makes a lever jump to the hand). The grip pose ends a few cm off the point it is sent to.
    let sent = latch(hatch);
    handTo(device, sent);
    let last = null;
    await waitFor(
      `the ${side} hand still at the ${hatch}'s hatch latch`,
      () => {
        const g = grip();
        const still = last !== null && Math.hypot(g[0] - last[0], g[1] - last[1], g[2] - last[2]) < 0.001;
        last = g;
        return still && Math.hypot(g[0] - sent[0], g[1] - sent[1], g[2] - sent[2]) < 0.08;
      },
      10000,
      1000,
    ).catch(() => {});
    squeeze(device, 1);
    await waitFor(`the hand on the ${hatch}'s hatch latch`, () => hatches().held[hatch], 3000, 100).catch(() => {});
    const held = hatches().held[hatch];
    // Along its arc a step at a time, the hand moved as far as the handle has to go from where the lever is now (so any
    // angle the hand took hold at doesn't matter), each step waited for (the emulator's clock is slow on a slow page).
    const trace = [];
    for (let step = 0; step < 4; step++) {
      const now = deg(hatches().latches[hatch]);
      if (Math.abs(now - toDeg) < 2 || !hatches().held[hatch]) break;
      const next = Math.abs(toDeg - now) > 30 ? (now + toDeg) / 2 : toDeg;
      const a = latch(hatch, now);
      const b = latch(hatch, next);
      sent = [sent[0] + b[0] - a[0], sent[1] + b[1] - a[1], sent[2] + b[2] - a[2]];
      handTo(device, sent, 0.3);
      trace.push(`${now.toFixed(0)}→${next.toFixed(0)}`);
      await waitFor(
        `the ${hatch}'s hatch latch on to ${next.toFixed(0)}°`,
        () => Math.abs(deg(hatches().latches[hatch]) - next) < 4,
        5000,
        200,
      ).catch(() => {});
    }
    const moved = await waitFor(
      `the ${hatch}'s hatch ${open ? 'open' : 'shut'}`,
      () => {
        const h = hatches();
        return h.wanted[hatch] === open && h;
      },
      5000,
    ).catch(() => hatches());
    squeeze(device, 0);
    iwsdk(['xr', 'set-device-state'], {});
    const swung = await waitFor(
      `the ${hatch}'s lid ${open ? 'open' : 'shut'} and its latch in its notch`,
      () => {
        const h = hatches();
        const l = lids();
        return (
          h.lids[hatch] === (open ? 1 : 0) &&
          l.lids[hatch] === open &&
          !h.held[hatch] &&
          Math.abs(h.latches[hatch] - ((open ? 90 : 0) * Math.PI) / 180) < 0.01 && { h, l }
        );
      },
      5000,
    ).catch(() => ({ h: hatches(), l: lids() }));
    return { held, moved, swung, trace: trace.join(' ') };
  };

  iwsdk(['xr', 'set-device-state'], {});
  await sleep(300);
  const start = hatches();
  const shut = await work('controller-left', 'driver', 3, false);
  check(
    "Turning the driver's hatch latch back along the rim shuts their hatch: the lid swings shut, the daylight goes, the latch left in its notch",
    start.wanted.driver &&
      shut.held &&
      !shut.moved.wanted.driver &&
      !shut.swung.l.lids.driver &&
      !shut.swung.l.look.driverHatch &&
      Math.abs(shut.swung.h.drawn.driver - shut.swung.h.latches.driver) < 0.01 &&
      shut.swung.h.choice !== 'both',
    `held ${shut.held}, wanted ${shut.moved.wanted.driver}, lid ${shut.swung.h.lids.driver}, latch ${deg(shut.swung.h.latches.driver).toFixed(1)}° (drawn ${deg(shut.swung.h.drawn.driver).toFixed(1)}°), menu shows ${shut.swung.h.choice}; steps ${shut.trace}`,
  );
  iwsdk(['xr', 'look-at'], { device: 'headset', target: toOrigin(latch('driver')) });
  await sleep(300);
  iwsdk(['browser', 'screenshot', '--output-file', 'artifacts/xr-hatch-driver.png'], {});
  const opened = await work('controller-left', 'driver', 87, true);
  check(
    'Turning it out from the hatch opens it again: the lid swings aside and the daylight comes in',
    opened.held &&
      opened.moved.wanted.driver &&
      opened.swung.l.lids.driver &&
      opened.swung.l.look.driverHatch &&
      opened.swung.h.lids.driver === 1,
    `held ${opened.held}, wanted ${opened.moved.wanted.driver}, lid ${opened.swung.h.lids.driver}, latch ${deg(opened.swung.h.latches.driver).toFixed(1)}°; steps ${opened.trace}`,
  );

  // Head out, the hatch can't be shut under the driver's head.
  evalInApp('(window.__convoy.headOut(true), true)');
  await waitFor('the seat raised', () => evalInApp('window.__convoy.state().shown') && seated().fade === 0, 10000).catch(() => {});
  const refused = evalInApp("window.__hatches.set('driver', false)");
  await sleep(500);
  const stillOpen = hatches();
  check(
    "With the seat raised, the driver's hatch won't shut",
    refused === false && stillOpen.open.driver && stillOpen.lids.driver === 1,
    `set gave ${refused}, open ${stillOpen.open.driver}, lid ${stillOpen.lids.driver}`,
  );
  evalInApp('(window.__convoy.headOut(false), true)');
  await waitFor('the seat lowered', () => !evalInApp('window.__convoy.state().shown') && seated().fade === 0, 10000).catch(() => {});

  // The gunner's latch, from the gunner's seat: open, then shut.
  evalInApp("(window.__seats.ask('gunner'), true)");
  await waitFor("the gunner's seat", () => seated().mine === 'gunner' && seated().fade === 0, 8000).catch(() => {});
  await sleep(300);
  const gunnerOpen = await work('controller-left', 'gunner', 87, true);
  iwsdk(['xr', 'look-at'], { device: 'headset', target: toOrigin(latch('gunner')) });
  await sleep(300);
  iwsdk(['browser', 'screenshot', '--output-file', 'artifacts/xr-hatch-gunner.png'], {});
  const gunnerShut = await work('controller-left', 'gunner', 3, false);
  check(
    "In the gunner's seat, their hatch latch turned out opens their hatch and turned back shuts it",
    gunnerOpen.held &&
      gunnerOpen.swung.l.lids.gunner &&
      gunnerOpen.swung.l.look.gunnerHatch &&
      gunnerShut.held &&
      !gunnerShut.swung.l.lids.gunner &&
      !gunnerShut.swung.l.look.gunnerHatch,
    `opened: held ${gunnerOpen.held}, lid ${gunnerOpen.swung.h.lids.gunner}; shut: held ${gunnerShut.held}, lid ${gunnerShut.swung.h.lids.gunner}; steps ${gunnerOpen.trace} / ${gunnerShut.trace}`,
  );
  // Leave both hatches shut, as the game starts, and the driver's seat.
  evalInApp("(window.__hatches.set('driver', false), window.__seats.ask('driver'), true)");
  await waitFor("the driver's seat again", () => seated().mine === 'driver' && seated().fade === 0, 8000).catch(() => {});
  iwsdk(['xr', 'set-device-state'], {});
}

/** Part 3: driving the tank, the driver's station and controls, and the convoy seat. */
async function partThree() {
  // 6d. The tank drive (F1.4).
  await drivingTheTank();

  // 6e. The driver's station (F1.5).
  await driverStation();
  // 6e'. John's headset notes on the driver's controls (31 October 2026).
  await driverFeedback();
  // 6e-clutch. Clutch down, any forward gear goes in; too low a gear crunches as the clutch comes out (15 December 2026).
  await theClutchDownshift();
  // 6e''. The driver's convoy position: head out of the hatch (docs/convoy-seat.md).
  await theConvoySeat();
  // 6e‴. The hatch latches (docs/hatches.md).
  await theHatchLatches();

  // The driving steps' sounds (the rest are checked in part 5 with the
  // tank's sounds).
  const heard = evalInApp('window.__audio.state().heard');
  check(
    'The drive was heard: gears going in, the engine catching and stalling',
    heard.clunk >= 1 && heard.catch >= 1 && heard.stall >= 1,
    Object.entries(heard)
      .map(([id, n]) => `${id} ${n}`)
      .join(', '),
  );

  // 6zh. The map-reading course (F2.12).
  await theMapCourse();

  // 6zj. Mission report points: the approach march (F2.12b).
  await theApproachMarch();
}

/**
 * Part 4: the turret, the periscopes, the biathlon's driving challenge, the map case, the marks on it and Two Farms.
 */
async function partFour() {
  // 6f. The turret (F1.8).
  await layingTheGun();

  // 6l. The periscopes for both crew (F1.6, F1.19).
  await thePeriscopes();

  // 6x. The biathlon's driving challenge (F5.3d).
  await toMap('biathlon');
  await theDrivingChallenge();
  await toMap('training');
  // 6x'. Plain hedges a tank pushes through (docs/hedge-gaps.md).
  await thePlainHedges();

  // 6zf. The map case (F2.10).
  await theMapCase();

  // 6zg. Enemies seen, pencilled on the map (F2.11).
  await theMapMarks();

  // 6zl. Two Farms, the capture the flag map (F5.21).
  await theTwoFarms();
  // 6zm. Tank AI: Battle → Skirmish on Two Farms (F5.20).
  await theSkirmish();
  // 6zn. Capture the flag: Missions → Flag practice → At their flag (F5.22).
  await theCaptureTheFlag();
  await toMap('training');
}

/**
 * 6zn. Capture the flag (F5.22, docs/ctf.md): Missions → Team size → 3 a
 *      side lights its button; Flag practice → At their flag starts a match
 *      on Two Farms with the tank parked by their flag, both masts and their
 *      flag drawn, our two guns dug in and theirs left out; placed in the
 *      ring and halted, the board counts the take down as the flag comes
 *      down its mast and the ring fills (docs/ctf-zone.md), the flag comes aboard in 3 s, leaves its mast and the board
 *      says so, and the commander calls the brief and the flag; the carrier's
 *      smoke mortar lays two clouds by the tank, drawn on the page; the
 *      Missions page still fits the menu with its Wrecks row, Leave remains
 *      lit; knocked out, the crew's tank comes back after 15 s and leaves
 *      smaller remains where it was, drawn instead of a whole wreck
 *      (docs/ctf.md, "Wrecks"); an enemy wreck 60 m ahead, hit by the
 *      gunner's AP, burns out to its remains; Stop ends the match and every AI tank and
 *      gun goes. A full match at 5 a side starts each team 3, 1 and 1 at
 *      its spawns, the crew at the rear of the back spawn's column
 *      (docs/ctf-spawns.md).
 */
async function theCaptureTheFlag() {
  const ctf = () => evalInApp('window.__ctf.state()');
  iwsdk(['xr', 'set-device-state'], {});
  evalInApp('(window.__damage.repair(), true)');
  await menuButtonPress();
  await menuClick('menu-ctf-size-3');
  // Base guns are off by default since 2026-12-12 (docs/ctf.md, "Breaking a defence"): on for this practice's check.
  await menuClick('menu-ctf-guns-on');
  const sized = await waitFor(
    '3 a side, guns on',
    () => ctf().settings.size === 3 && ctf().settings.guns === true && evalInApp('window.__gameMenu.selected("menu-ctf-size-3")'),
    5000,
  ).catch(() => false);
  await menuClick('menu-ctf-practice-their-flag');
  const on = await waitFor(
    'the match on, by their flag',
    () => {
      const s = ctf();
      const m = evalInApp('window.__map.state()');
      return m.drawn === 'two-farms' && s.phase === 'on' && s.size === 3 && s;
    },
    60000,
    500,
  ).catch(() => ctf());
  const tank = evalInApp('window.__drive.state()');
  const theirs = on.flags?.[1] ?? { x: 0, z: 0 };
  const near = Math.hypot(tank.x - theirs.x, tank.z - theirs.z);
  const guns = (on.drawn?.guns ?? []).map((g) => `${g.team}${g.alive ? '+' : '-'}`).join(',');
  check(
    'Missions → Team size 3 → Flag practice → At their flag: the tank parked by their flag on Two Farms, both masts flying, our guns in, theirs out',
    sized !== false &&
      on.phase === 'on' &&
      near < 30 &&
      on.flags[1].at === 'home' &&
      on.drawn.mastFlag.every(Boolean) &&
      guns === '0+,0+,1-,1-',
    `phase ${on.phase}, ${near.toFixed(1)} m from their flag, masts ${on.drawn?.mastFlag}, guns ${guns}, "${on.line}"`,
  );

  // Into the ring (here placed, 6 m short of the mast), halted: the flag comes aboard after 3 s.
  evalInApp(`(window.__drive.place(${theirs.x}, ${theirs.z + 6}, ${tank.heading}), true)`);
  // On the way, the zone and the countdown (docs/ctf-zone.md): the board counts the take down, the flag comes down its mast and the ring fills.
  const taking = await waitFor(
    'the take counted down',
    () => {
      const s = ctf();
      const first = evalInApp('window.__crewBoard.text().tasks[0]?.text ?? ""');
      return s.flags[1].by === 0 &&
        s.drawn.flagDown[1] > 0.2 &&
        s.drawn.ringFill[1] > 0 &&
        /^Taking their flag: [1-5] s, stay halted$/.test(first)
        ? { s, first }
        : null;
    },
    15000,
    100,
  ).catch(() => ({ s: ctf(), first: evalInApp('window.__crewBoard.text().tasks[0]?.text ?? ""') }));
  check(
    'Halted in their ring, the board counts the take down, the flag comes down its mast and the ring fills with our colour',
    taking.s.flags[1].by === 0 &&
      taking.s.drawn.flagDown[1] > 0.2 &&
      taking.s.drawn.ringFill[1] > 0 &&
      /^Taking their flag/.test(taking.first),
    `by ${taking.s.flags[1].by}, progress ${taking.s.flags[1].progress.toFixed(2)}, flag down ${taking.s.drawn.flagDown[1].toFixed(2)} m, fill ${taking.s.drawn.ringFill[1]}, board "${taking.first}"`,
  );
  const aboard = await waitFor(
    'their flag aboard',
    () => {
      const s = ctf();
      return s.flags[1].at === 'carried' && s.flags[1].carrier === 0 && s;
    },
    20000,
    250,
  ).catch(() => ctf());
  // The board's log is capped, so the newest few calls, not a slice from an old length.
  const said = evalInApp('window.__crewBoard.calls().slice(-6).map((c) => c.text)');
  check(
    'Halted in the ring, their flag comes aboard in 3 s: off its mast, on the board',
    aboard.flags[1].at === 'carried' && aboard.drawn.mastFlag[1] === false && said.includes('Flag aboard! Drive it home'),
    `flag ${aboard.flags[1].at} by ${aboard.flags[1].carrier}, mast flags ${aboard.drawn.mastFlag}, board "${said.join(' | ')}"`,
  );
  // The commander's calls for them (asked for whether or not this page's audio runs): the brief as it began, then the flag.
  const asked = await waitFor(
    'the commander asked to call the flag',
    () => {
      const keys = evalInApp('window.__commander.askedKeys()');
      return keys.includes('ctf-brief') && keys.includes('ctf-flag-aboard') ? keys : null;
    },
    5000,
  ).catch(() => evalInApp('window.__commander.askedKeys()'));
  check(
    'The commander calls the brief as the match begins and "Flag\'s aboard!" as it comes aboard',
    asked.indexOf('ctf-brief') >= 0 && asked.lastIndexOf('ctf-flag-aboard') > asked.lastIndexOf('ctf-brief'),
    `asked [${asked.join(', ')}]`,
  );
  // The carrier's smoke mortar (docs/ctf.md, "Getting away"): two clouds laid by the tank as the flag came aboard, drawn on this page.
  const smoked = await waitFor(
    "the carrier's smoke drawn",
    () => {
      const t = evalInApp('window.__drive.state()');
      const near = evalInApp('window.__smoke.clouds()').filter((c) => Math.hypot(c.laidX - t.x, c.laidZ - t.z) < 45);
      return ctf().smoke.length >= 6 && near.length >= 2 ? near : null;
    },
    5000,
  ).catch(() => null);
  check(
    "Taking the flag fires the carrier's smoke mortar: two clouds laid by the tank, drawn on the page",
    smoked !== null,
    smoked ? '' : `match smoke [${ctf().smoke.join(', ')}], clouds ${JSON.stringify(evalInApp('window.__smoke.clouds()'))}`,
  );

  // Wrecks (docs/ctf.md): the row on the Missions page, and the crew's replaced tank leaving smaller remains.
  await menuButtonPress();
  evalInApp("window.__gameMenu.showTab('missions')");
  await sleep(Math.max(600, 3 * slowestFrameMs()));
  const missions = evalInApp("window.__debug.world.getSceneObject('menu-panel').getElementById('page-missions').size.value[1]");
  const lit =
    evalInApp('window.__gameMenu.selected("menu-ctf-remains-on")') && !evalInApp('window.__gameMenu.selected("menu-ctf-remains-off")');
  check(
    `The Missions page, with its Wrecks row, fits the menu's ${PAGES_HEIGHT} px page height; Leave remains lit`,
    missions <= PAGES_HEIGHT + 0.5 && lit && ctf().settings.remains === true,
    `${Math.round(missions)} px, lit ${lit}`,
  );
  await menuButtonPress();
  const knocked = evalInApp('window.__drive.state()');
  // What the crew is told from here (docs/ctf.md, "What the crew is told"): the calls asked and the board's notes after these.
  const askedBefore = evalInApp('window.__commander.asked()');
  const boardBefore = evalInApp('Math.max(0, ...window.__crewBoard.calls().map((c) => c.id))');
  // Disabled (docs/ctf.md, "Disabled"): a track broken, the tank fights on and its 30 s clock runs; knocked out meanwhile, the clock runs on from the disablement.
  evalInApp("(window.__damage.test('track'), true)");
  const disabled = await waitFor(
    "the crew's tank disabled",
    () => {
      const s = ctf();
      return s.crewDown > 2 && s;
    },
    8000,
    200,
  ).catch(() => ctf());
  const asked2 = evalInApp('window.__commander.askedKeys()');
  check(
    "A broken track disables the crew's tank: still fighting, its 30 s to a new tank running, on the board and called",
    disabled.crewDown > 2 &&
      disabled.crewOut === false &&
      evalInApp('window.__damage.state().out') === false &&
      asked2.includes('ctf-disabled'),
    `crew down ${disabled.crewDown}, out ${disabled.crewOut}, asked [${asked2.join(', ')}]`,
  );
  const disabledAt = disabled.time - disabled.crewDown;
  for (let k = 0; k < 4 && !evalInApp('window.__damage.state().out'); k++) evalInApp("(window.__damage.test('engine'), true)");
  const out = await waitFor(
    "the crew's tank knocked out",
    () => {
      const s = ctf();
      return s.crewOut && s;
    },
    5000,
    100,
  ).catch(() => ctf());
  // The crew's remains among them all: ours, within 5 m of where it was hit (AI wrecks burn out to remains too, after 30 s).
  const crewRemains = (w) => {
    for (let k = 0; k + 3 < w.length; k += 4) if (w[k + 3] === 0 && Math.hypot(w[k] - knocked.x, w[k + 1] - knocked.z) < 5) return k;
    return -1;
  };
  const back = await waitFor(
    "the crew's replacement tank",
    () => {
      const s = ctf();
      return crewRemains(s.wrecks) >= 0 && s.crewDown < 0 && s;
    },
    60000,
    500,
  ).catch(() => ctf());
  check(
    'Knocked out after the disablement, the new tank still comes 30 s from the disablement',
    out.crewOut === true && out.crewDown > disabled.crewDown && back.crewDown < 0 && back.time - disabledAt < 33,
    `knocked out ${out.crewOut} at ${out.crewDown?.toFixed(1)} s down, back ${(back.time - disabledAt).toFixed(1)} s after the disablement`,
  );
  // Nothing of stalling or restarting with the engine or tank knocked out, and the knock-out and new tank said by capture the flag alone.
  const asksSince = () =>
    evalInApp('window.__commander.askedKeys()').slice(-Math.max(1, evalInApp('window.__commander.asked()') - askedBefore));
  const keysSince = await waitFor(
    'the new tank called',
    () => {
      const k = asksSince();
      return k.includes('ctf-back-in') && k;
    },
    3000,
    100,
  ).catch(() => asksSince());
  const notesSince = evalInApp(`window.__crewBoard.calls().filter((c) => c.id > ${boardBefore}).map((c) => c.text)`);
  const noisy = notesSince.filter((t) => /Engine stalled|Engine knocked out|It won't fire|Repaired:|Repair to fight on/.test(t));
  check(
    'Knocked out in capture the flag, nothing is said of stalling or restarting, and only capture the flag says the knock-out and the new tank',
    noisy.length === 0 &&
      !keysSince.some((k) => k === 'stalled' || k === 'lost' || k === 'repaired') &&
      keysSince.includes('ctf-knocked-out') &&
      keysSince.includes('ctf-back-in'),
    `asked [${keysSince.join(', ')}], noisy notes [${noisy.join(' | ')}]`,
  );
  const remainsDrawn = await waitFor(
    'the remains drawn',
    () => evalInApp("window.__debug.world.scene.getObjectByName('Ally Tank Remains')?.count") >= 1,
    5000,
  ).catch(() => false);
  const wrecksDrawn = evalInApp("window.__debug.world.scene.getObjectByName('Ally Tank Wrecks')?.count ?? -1");
  const at = crewRemains(back.wrecks);
  const where = at >= 0 ? Math.hypot(back.wrecks[at] - knocked.x, back.wrecks[at + 1] - knocked.z) : 1e3;
  // (Whole wrecks are only the AI tanks still down, so their count is logged, not checked.)
  check(
    "Knocked out, the crew's tank comes back and leaves smaller remains where it was",
    at >= 0 && where < 5 && remainsDrawn === true,
    `remains [${back.wrecks.join(', ')}] ${where.toFixed(1)} m from where it was hit, crew down ${back.crewDown}, drawn remains ${remainsDrawn}, whole wrecks ${wrecksDrawn}`,
  );

  // A wreck shot again burns out (docs/ctf.md, "Wrecks"): an enemy tank knocked out 60 m ahead, then the gunner's AP into its wreck.
  const enemyId = evalInApp('window.__units.skirmish().tanks.find((u) => u.ai && u.team === 1 && u.id < 10)?.id ?? 5');
  const now = evalInApp('window.__drive.state()');
  const wx = now.x - Math.sin(now.heading) * 60;
  const wz = now.z - Math.cos(now.heading) * 60;
  evalInApp(`(window.__units.fightPlace(${enemyId}, ${wx}, ${wz}, ${now.heading}, true), true)`);
  const face = await waitFor(
    'the wreck to shoot',
    () => {
      const w = evalInApp(`window.__units.wreckTarget(${enemyId})`);
      return !w.off && w;
    },
    10000,
    100,
  ).catch(() => evalInApp(`window.__units.wreckTarget(${enemyId})`));
  const wreckRecords = evalInApp('window.__firing.records().length');
  evalInApp(`(window.__loading.loadNow('ap'), window.__firing.aimAt(${face.target}, 'ap'), true)`);
  await sleep(300);
  evalInApp("(window.__firing.fire('ap'), true)");
  const burnt = await waitFor(
    'the wreck burnt out',
    () => {
      const s = ctf();
      for (let k = 0; k + 3 < s.wrecks.length; k += 4)
        if (s.wrecks[k + 3] === 1 && Math.hypot(s.wrecks[k] - wx, s.wrecks[k + 1] - wz) < 1) return s;
      return null;
    },
    10000,
    100,
  ).catch(() => null);
  const wreckShot = evalInApp('window.__firing.records()')[wreckRecords];
  const roster = evalInApp('window.__units.skirmish().fight.ids');
  check(
    "The gunner's AP into an enemy wreck burns it out to its remains, gone from the roster",
    !face.off && burnt !== null && wreckShot?.counted === face.target && !roster.includes(enemyId),
    `face ${face.target} off ${face.off}, shot ${wreckShot ? `"${wreckShot.line}" counted ${wreckShot.counted}` : 'none'}, remains ${burnt ? 'left' : 'none'}, roster [${roster.join(', ')}]`,
  );

  await menuButtonPress();
  await menuClick('menu-ctf-stop');
  const gone = await waitFor(
    'the match stopped',
    () => {
      const s = ctf();
      return s.phase === 'off' && s;
    },
    8000,
  ).catch(() => ctf());
  const hulls = evalInApp("window.__debug.world.scene.getObjectByName('Enemy AI Tank Hulls')?.count ?? -1");
  check(
    'Stop ends the match: every AI tank and gun goes, their flag back on its mast',
    gone.phase === 'off' && hulls === 0 && gone.drawn.guns.every((g) => !g.alive) && gone.drawn.mastFlag.every(Boolean),
    `phase ${gone.phase}, enemy hulls ${hulls}, guns ${gone.drawn.guns.map((g) => g.alive)}, masts ${gone.drawn.mastFlag}`,
  );

  // The spawns (docs/ctf-spawns.md): a full match at 5 a side starts one tank at each side spawn and three at the back, the crew's at the rear of that column.
  await menuClick('menu-ctf-size-5');
  await menuClick('menu-ctf-start');
  const started = await waitFor(
    'a 5-a-side match on',
    () => {
      const s = ctf();
      // Fight ids 0 to 9 are the tanks (10 to 13 the base guns); read as soon as they're placed, before they drive far.
      const tanks = evalInApp('window.__units.skirmish().tanks').filter((u) => u.id < 10);
      return s.phase === 'on' && s.size === 5 && tanks.length === 10 && tanks;
    },
    20000,
    100,
  ).catch(() => evalInApp('window.__units.skirmish().tanks').filter((u) => u.id < 10));
  const crewTank = evalInApp('window.__drive.state()');
  // Tanks are solid (docs/tank-collisions.md): the crew's drive meets the nine AI tanks and any base guns.
  const solids = evalInApp('window.__drive.solids()');
  const others = evalInApp('window.__units.skirmish().tanks').filter((u) => u.ai || u.id >= 10).length;
  check(
    'The crew tank meets the 9 AI tanks (and the base guns) as solid',
    solids === others && others >= 9,
    `${solids} solids, ${others} AI tanks and guns`,
  );
  const spawnsOf = (team) => {
    const s = team === 0 ? 1 : -1;
    const spots = [
      [0, 730],
      [-330, 660],
      [330, 660],
    ].map(([x, z]) => [s * x, s * z]);
    return spots.map(([x, z]) => started.filter((u) => u.team === team && Math.hypot(u.x - x, u.z - z) < 70).length).join('/');
  };
  check(
    'Start at 5 a side: each team 3 at the back spawn, 1 at each side spawn, the crew at the rear of the back column',
    spawnsOf(0) === '3/1/1' && spawnsOf(1) === '3/1/1' && Math.hypot(crewTank.x, crewTank.z - 730) < 2,
    `south ${spawnsOf(0)}, north ${spawnsOf(1)}, crew at (${crewTank.x.toFixed(1)}, ${crewTank.z.toFixed(1)})`,
  );
  // Start closed the menu.
  await menuButtonPress();
  await menuClick('menu-ctf-stop');
  await waitFor('the match stopped again', () => ctf().phase === 'off', 8000).catch(() => false);
  await menuButtonPress();
  evalInApp('(window.__damage.repair(), true)');
}

/**
 * 6zm. Tank AI (F5.20, docs/tank-ai.md): Battle → Skirmish size → 2 a side
 *      lights its button; Contact (on Two Farms) puts Baker on the crew's
 *      side and Tank A and Tank B against it, all three drawn (the enemies in
 *      their own instanced meshes) and the enemies' faces among the
 *      gunsight's targets; Baker, seeing Tank A, fires until a hit knocks it
 *      out, drawn a wreck and counted in the menu's line; every AI tank has
 *      a nerve and a tactic, and Baker's smoke bomb (docs/tank-tactics.md)
 *      grows a cloud on the page; Stop takes every AI tank away.
 */
async function theSkirmish() {
  const sk = () => evalInApp('window.__units.skirmish()');
  iwsdk(['xr', 'set-device-state'], {});
  evalInApp('(window.__damage.repair(), true)');
  await menuButtonPress();
  await menuClick('menu-skirmish-size-2');
  const sized = await waitFor(
    '2 a side',
    () => sk().size === 2 && evalInApp('window.__gameMenu.selected("menu-skirmish-size-2")'),
    5000,
  ).catch(() => false);
  await menuClick('menu-skirmish-contact');
  const on = await waitFor(
    'the skirmish on',
    () => {
      const s = sk();
      const m = evalInApp('window.__map.state()');
      return m.drawn === 'two-farms' && m.phase === 'shown' && (s.phase === 'hold' || s.phase === 'meet') && s.drawn.length === 3 && s;
    },
    60000,
    500,
  ).catch(() => sk());
  const hulls = evalInApp("window.__debug.world.scene.getObjectByName('Enemy AI Tank Hulls')?.count ?? -1");
  const allyHulls = evalInApp("window.__debug.world.scene.getObjectByName('Ally Tank Hulls')?.count ?? -1");
  const names = (on.drawn ?? []).map((d) => d.name).join(',');
  check(
    'Battle → Skirmish → 2 a side → Contact: Baker on our side, Tank A and B against us, drawn (the enemies instanced), their faces targets',
    sized !== false &&
      names === 'Baker,Tank A,Tank B' &&
      on.drawn.filter((d) => d.enemy).length === 2 &&
      hulls === 2 &&
      allyHulls === 1 &&
      on.faces.filter((f) => !f.off).length === 2,
    `size ${on.size}, phase ${on.phase}, drawn ${names}, enemy hulls ${hulls}, ally hulls ${allyHulls}, faces on ${on.faces?.filter((f) => !f.off).length}`,
  );

  // Baker (id 1) sees Tank A (id 5) and fires until a hit knocks it out (each shot a die roll).
  const baker = 1;
  const tankA = 5;
  const aliveA = () => {
    const f = sk().fight;
    return f.alive[f.ids.indexOf(tankA)];
  };
  evalInApp(`(window.__units.fightSpot(${baker}, ${tankA}), true)`);
  for (let n = 0; n < 60 && aliveA(); n++) {
    evalInApp(`(window.__units.fightFire(${baker}, ${tankA}), true)`);
    await sleep(100);
  }
  const out = await waitFor(
    'Tank A knocked out',
    () => {
      const s = sk();
      const shot = evalInApp('window.__units.fightShots()')
        .filter((x) => x.by === baker && x.at === tankA)
        .pop();
      return !aliveA() && s.drawn.find((d) => d.id === tankA)?.alive === false && shot && { s, shot };
    },
    10000,
  ).catch(() => null);
  // Contact closed the menu: open it again to read the line (it is written while the menu is open).
  await menuButtonPress();
  const line = await waitFor(
    "the menu's line counting it",
    () => {
      const t = evalInApp("window.__gameMenu.text('menu-skirmish-status')");
      return /them 1\b.*allies 1 knocked out/.test(t) && t;
    },
    5000,
  ).catch(() => evalInApp("window.__gameMenu.text('menu-skirmish-status')"));
  check(
    "Baker fires on Tank A until a hit knocks it out, drawn a wreck; the menu's line counts it",
    out !== null &&
      evalInApp("window.__debug.world.scene.getObjectByName('Enemy AI Tank Wrecks')?.count") === 1 &&
      /them 1\b.*allies 1 knocked out/.test(line),
    out ? `${out.shot.result} from ${Math.round(out.shot.range)} m; "${line}"` : `not out; "${line}"`,
  );

  // Tactics (docs/tank-tactics.md): every tank has a nerve and a tactic in the hook; Baker's smoke bomb lands
  // towards Tank B and its cloud grows on the page.
  const tanks = sk().tanks ?? [];
  const smokesBefore = evalInApp('window.__smoke.clouds().length');
  const fired = evalInApp('window.__units.fightSmoke(1, 6)');
  const smoked = await waitFor(
    "Baker's smoke cloud",
    () => {
      const shot = evalInApp('window.__units.fightShots()').find((x) => x.by === baker && x.result === 'smoke');
      const clouds = evalInApp('window.__smoke.clouds()');
      const cloud = shot && clouds.find((c) => Math.hypot(c.laidX - shot.to[0], c.laidZ - shot.to[2]) < 1 && c.radius > 0);
      return cloud && { shot, cloud, clouds: clouds.length };
    },
    30000,
  ).catch(() => null);
  check(
    "Every tank has a nerve and a tactic; Baker's smoke bomb lands and its cloud grows on the page",
    // Able (the crew's tank), Baker, Tank A and Tank B.
    tanks.length === 4 &&
      tanks.every((t) => typeof t.nerve === 'number' && t.nerve >= 0 && t.nerve <= 1 && typeof t.tactic === 'string') &&
      fired === true &&
      smoked !== null &&
      smoked.clouds > smokesBefore,
    smoked
      ? `nerves ${tanks.map((t) => `${t.name} ${t.nerve.toFixed(2)} ${t.tactic}`).join(', ')}; cloud ${smoked.cloud.radius.toFixed(1)} m ${Math.round(smoked.shot.range)} m out`
      : `fired ${fired}, nerves ${tanks.map((t) => t.nerve).join(',')}`,
  );

  await menuClick('menu-skirmish-stop');
  const gone = await waitFor(
    'the skirmish stopped',
    () => {
      const s = sk();
      return s.phase === 'off' && s.drawn.length === 0 && s;
    },
    8000,
  ).catch(() => sk());
  check(
    'Stop takes every AI tank away',
    gone.phase === 'off' &&
      evalInApp("window.__debug.world.scene.getObjectByName('Enemy AI Tank Hulls')?.count") === 0 &&
      evalInApp("window.__debug.world.scene.getObjectByName('Ally Tank Hulls')?.count") === 0,
    `phase ${gone.phase}, drawn ${gone.drawn?.length}`,
  );
  await menuButtonPress();
  evalInApp('(window.__damage.repair(), true)');
}

/**
 * 6zl. Two Farms (F5.21, docs/two-farms-map.md): Practice → Map → Farms
 *      builds the capture the flag map, the tank on the south team's start
 *      line in the wood behind its farm, facing north; parked in the east
 *      ford, its tracks are in the water. It has its own scenery and sky
 *      (F6.6, docs/scenery.md): hedges, orchards and oaks, and its summer
 *      haze, not the training area's.
 */
async function theTwoFarms() {
  const map = () => evalInApp('window.__map.state()');
  const before = map();
  await menuButtonPress();
  await menuClick('row-map-5');
  await menuButtonPress();
  const there = await waitFor(
    'the Two Farms map drawn',
    () => {
      const s = map();
      return s.drawn === 'two-farms' && s.phase === 'shown' && s;
    },
    240000,
    500,
  ).catch(() => map());
  const tank = evalInApp('window.__drive.state()');
  check(
    'Practice → Map → Farms builds Two Farms, the tank on the south start line behind its farm, facing north',
    there.id === 'two-farms' &&
      !there.repeats &&
      there.size === 1920 &&
      there.gen === before.gen + 1 &&
      Math.hypot(tank.x, tank.z - 730) < 1 &&
      Math.abs(tank.heading) < 0.01,
    `${there.id} (${there.size} m), ${Math.round(there.triangles)} triangles, switch ${there.gen}; tank at (${tank.x.toFixed(0)}, ${tank.z.toFixed(0)}) heading ${tank.heading.toFixed(2)}`,
  );
  check(
    "Two Farms has its own scenery and sky (F6.6): hedges, trees, and its fog colour not the training area's",
    there.scenery.hedges > 0 && there.scenery.trees > 0 && there.fog !== before.fog,
    `${there.scenery.hedges} hedge runs, ${there.scenery.trees} trees, ${there.scenery.buildings} buildings; fog #${there.fog.toString(16)} (was #${before.fog.toString(16)})`,
  );
  await sleep(600);
  iwsdk(['browser', 'screenshot', '--output-file', 'artifacts/xr-map-two-farms.png'], {});
  // The east ford: the river's middle at x 440 is about 67 m south of the map's middle.
  evalInApp('(window.__drive.place(440, 67, 0), true)');
  const wading = await waitFor(
    'the tracks in the ford',
    () => {
      const t = evalInApp('window.__drive.state()');
      return t.water > 0.5 && t;
    },
    20000,
    300,
  ).catch(() => evalInApp('window.__drive.state()'));
  check(
    'Parked in the east ford, the tank stands in its water',
    wading.water > 0.5 && Math.hypot(wading.x - 440, wading.z - 67) < 1,
    `tracks ${(wading.water * 100).toFixed(0)}% in water at (${wading.x.toFixed(0)}, ${wading.z.toFixed(0)})`,
  );
  evalInApp('(window.__drive.reset(), true)');
}

/**
 * 6zb. The hull direction mark in the gunner's sights (F2.4): Sights → Hull
 *      outline → Turret to 3 puts the player at the gunsight and the
 *      turret turns itself to 3 o'clock, the mark's hull turning the other
 *      way; there, it shows the hull's nose at 9 o'clock (screenshot through
 *      the sight); the Hull in sights setting hides it and shows it again;
 *      the gunner's periscope turned 90° left of the gun with the turret at
 *      3 o'clock looks straight up the hull: nose at 12, gun to the right
 *      (screenshot); Forward brings the turret back and the nose to 12.
 */
async function theHullDirection() {
  const marks = () => evalInApp('window.__hullDirection.state()');
  iwsdk(['xr', 'set-device-state'], {});
  evalInApp('(window.__turret.set(null), window.__turret.forward(), window.__periscope.gunner.turn(0), true)');
  await sleep(300);
  const ahead = marks();
  check(
    "With the turret forward both gunner's lenses show the hull nose up",
    ahead.shown &&
      ahead.lenses.sight?.noseHour === 12 &&
      ahead.lenses.periscope?.noseHour === 12 &&
      Math.abs(ahead.lenses.sight.hullDeg) < 0.5,
    JSON.stringify(ahead.lenses),
  );
  await menuButtonPress();
  await menuClick('menu-hull-3');
  const turning = await waitFor(
    'the turret turning by itself',
    () => {
      const s = marks();
      return s.traversing && s.turretDeg < -5 && s;
    },
    8000,
  ).catch(() => marks());
  const sign = evalInApp('window.__turret.sign');
  check(
    "Sights → Hull outline → Turret to 3 turns the turret by itself, the mark's hull turning the other way with it",
    turning.traversing && Math.abs(turning.lenses.sight.hullDeg + turning.turretDeg) < 1 && sign.startsWith('Turret to 3'),
    `turret ${turning.turretDeg.toFixed(1)}°, hull on the mark ${turning.lenses.sight.hullDeg.toFixed(1)}°, sign "${sign}"`,
  );
  const there = await waitFor(
    "the turret at 3 o'clock",
    () => {
      const s = marks();
      return !s.traversing && Math.abs(s.turretDeg + 90) < 0.1 && s;
    },
    20000,
  ).catch(() => marks());
  const seat = evalInApp('window.__seats.mine');
  check(
    "At 3 o'clock the gunsight's mark shows the hull's nose at 9 o'clock, the gun up",
    seat === 'gunner' &&
      there.lenses.sight.noseHour === 9 &&
      Math.abs(there.lenses.sight.hullDeg - 90) < 0.5 &&
      Math.abs(there.lenses.sight.gunDeg) < 0.01,
    `seat ${seat}, turret ${there.turretDeg.toFixed(2)}°, ${JSON.stringify(there.lenses.sight)}`,
  );

  // Lean in to the sight and look through it.
  const lens = evalInApp('window.__sight.lens()');
  const along = (d) => lens.at.map((v, i) => v + lens.facing[i] * d);
  iwsdk(['xr', 'set-transform'], { device: 'headset', position: toRig(along(0.06)) });
  iwsdk(['xr', 'look-at'], { device: 'headset', target: toRig(along(-20)) });
  const open = await waitFor(
    'the sight open',
    () => {
      const s = marks();
      return s.lenses.sight.open && s;
    },
    10000,
  ).catch(() => marks());
  await sleep(500);
  iwsdk(['browser', 'screenshot', '--output-file', 'artifacts/xr-hull-direction-sight.png'], {});
  check(
    'Leaning in to the gunsight opens it with the mark shown',
    open.lenses.sight.open && open.lenses.sight.shown,
    JSON.stringify(open.lenses.sight),
  );

  // The setting hides it in both lenses, and shows it again. Back from the
  // eyepiece first: an open sight draws twice and loses menu clicks on a slow runner.
  const leaveTheLenses = async () => {
    iwsdk(['xr', 'set-device-state'], {});
    evalInApp('(window.__seats.reseat(), true)');
    await waitFor(
      'the lenses shut',
      () => {
        const s = marks();
        return !s.lenses.sight.open && !s.lenses.periscope.open;
      },
      6000,
    ).catch(() => null);
    await sleep(300);
  };
  await leaveTheLenses();
  await menuButtonPress();
  await menuClick('row-hullmark-1');
  const hidden = await waitFor(
    'the mark hidden',
    () => {
      const s = marks();
      return !s.shown && !s.lenses.sight.shown && !s.lenses.periscope.shown && s;
    },
    4000,
  ).catch(() => marks());
  await menuClick('row-hullmark-0');
  const shownAgain = await waitFor(
    'the mark shown',
    () => {
      const s = marks();
      return s.shown && s.lenses.sight.shown && s.lenses.periscope.shown && s;
    },
    4000,
  ).catch(() => marks());
  await menuButtonPress();
  check(
    'Sights → Hull in sights → Off hides the mark in both lenses, On shows it again',
    !hidden.shown &&
      !hidden.lenses.sight.shown &&
      !hidden.lenses.periscope.shown &&
      shownAgain.lenses.sight.shown &&
      shownAgain.lenses.periscope.shown,
    `off: ${hidden.lenses.sight.shown}/${hidden.lenses.periscope.shown}, on: ${shownAgain.lenses.sight.shown}/${shownAgain.lenses.periscope.shown}`,
  );

  // The gunner's periscope turned 90° left of the gun, which points to 3 o'clock: it looks straight up the hull.
  evalInApp('(window.__periscope.gunner.turn(90), true)');
  const scoped = await waitFor(
    "the gunner's periscope turned",
    () => {
      const s = marks();
      return Math.abs(s.lenses.periscope.gunDeg + 90) < 0.5 && s;
    },
    4000,
  ).catch(() => marks());
  check(
    "The gunner's periscope turned 90° left of the gun at 3 o'clock shows the nose at 12 and the gun to the right",
    scoped.lenses.periscope.noseHour === 12 &&
      Math.abs(scoped.lenses.periscope.hullDeg) < 0.5 &&
      Math.abs(scoped.lenses.periscope.gunDeg + 90) < 0.5,
    JSON.stringify(scoped.lenses.periscope),
  );
  const pane = evalInApp('window.__periscope.gunner.lens()');
  iwsdk(['xr', 'set-transform'], { device: 'headset', position: toRig(pane.at.map((v, i) => v + pane.facing[i] * 0.06)) });
  iwsdk(['xr', 'look-at'], { device: 'headset', target: toRig(pane.at.map((v, i) => v - pane.facing[i] * 20)) });
  const periscopeOpen = await waitFor("the gunner's periscope open", () => marks().lenses.periscope.open, 10000).catch(() => false);
  await sleep(500);
  if (periscopeOpen) iwsdk(['browser', 'screenshot', '--output-file', 'artifacts/xr-hull-direction-periscope.png'], {});

  await leaveTheLenses();
  await menuButtonPress();
  await menuClick('menu-hull-forward');
  await menuButtonPress();
  const home = await waitFor(
    'the turret forward',
    () => {
      const s = marks();
      return Math.abs(s.turretDeg) < 0.1 && s;
    },
    8000,
  ).catch(() => marks());
  check(
    "Sights → Hull outline → Forward brings the turret back and the gunsight's mark to nose up",
    home.lenses.sight.noseHour === 12 && Math.abs(home.lenses.sight.hullDeg) < 0.5,
    `turret ${home.turretDeg.toFixed(2)}°, ${JSON.stringify(home.lenses.sight)}`,
  );
  evalInApp("(window.__periscope.gunner.turn(0), window.__seats.ask('driver'), true)");
  await waitFor("the driver's seat", () => evalInApp('window.__seats.mine') === 'driver', 5000).catch(() => null);
  await sleep(300);
}

/**
 * 6z. The crew board (F6.5): a board in each seat faces it; a hit on the
 *     tank goes on the board (the engine hatched, the call newest) and its
 *     sign stays out of the player's view; Sound and view → Pop-ups → On
 *     floats the sign again, and Off puts it back on the board only.
 */
async function theCrewBoard() {
  iwsdk(['xr', 'set-device-state'], {});
  evalInApp("(window.__damage.repair(), window.__seats.ask('driver'), true)");
  await waitFor("the driver's seat", () => evalInApp('window.__seats.mine') === 'driver', 5000).catch(() => null);
  const faces = evalInApp(`(() => {
    const b = window.__crewBoard;
    return { driver: b.face('driver'), gunner: b.face('gunner'), driverEye: window.__seats.eye('driver'), gunnerEye: window.__seats.eye('gunner'), draws: b.draws };
  })()`);
  const towards = (face, eye) => {
    const d = face.at.map((v, i) => eye[i] - v);
    const length = Math.hypot(...d);
    return { length, cos: d.reduce((sum, v, i) => sum + v * face.normal[i], 0) / length };
  };
  const driverSees = towards(faces.driver, faces.driverEye);
  const gunnerSees = towards(faces.gunner, faces.gunnerEye);
  check(
    'A crew board hangs in each seat, facing it from within reading distance',
    driverSees.length > 0.45 &&
      driverSees.length < 1 &&
      driverSees.cos > 0.7 &&
      gunnerSees.length > 0.45 &&
      gunnerSees.length < 1 &&
      gunnerSees.cos > 0.7 &&
      faces.draws > 0,
    `driver's ${driverSees.length.toFixed(2)} m away (cos ${driverSees.cos.toFixed(2)}), gunner's ${gunnerSees.length.toFixed(2)} m (cos ${gunnerSees.cos.toFixed(2)}), drawn ${faces.draws} times`,
  );

  // The hit's call is posted on the frame its sign goes up, after the zone is already hatched; wait for a call newer
  // than any before the hit, or an earlier step's last call (a scenario's debrief) passes for it on a slow frame.
  const callBefore = evalInApp('(() => { const c = window.__crewBoard.calls(); return c.length ? c[c.length - 1].id : 0; })()');
  evalInApp('(window.__damage.test("engine"), true)');
  const hit = await waitFor(
    'the hit on the board',
    () => {
      const t = evalInApp('window.__crewBoard.text()');
      const newest = evalInApp('(() => { const c = window.__crewBoard.calls(); return c.length ? c[c.length - 1].id : 0; })()');
      return t.zones.engine && newest > callBefore && t.calls.length > 0 && evalInApp('window.__crewBoard.key()').includes(t.calls[0].text)
        ? t
        : null;
    },
    8000,
  ).catch(() => null);
  const sign = () =>
    evalInApp(
      "(() => { const s = window.__debug.world.scene.getObjectByName('Damage Sign'); return { text: window.__damage.sign, drawn: s ? s.visible : null }; })()",
    );
  const quiet = sign();
  check(
    "A hit goes on the crew board, its engine hatched and the call newest, and its sign doesn't float in view",
    hit !== null && quiet.text !== '' && quiet.drawn === false,
    hit
      ? `call "${hit.calls[0].text}", damage ${hit.damage.map((l) => l.text).join('; ')}; sign "${quiet.text}" drawn ${quiet.drawn}`
      : `board ${JSON.stringify(evalInApp('window.__crewBoard.text()')).slice(0, 300)}`,
  );
  iwsdk(['xr', 'look-at'], { device: 'headset', target: toOrigin(faces.driver.at) });
  await sleep(800);
  iwsdk(['browser', 'screenshot', '--output-file', 'artifacts/xr-crew-board.png'], {});

  iwsdk(['xr', 'set-device-state'], {});
  await menuButtonPress();
  await menuClick('row-popups-1');
  evalInApp('(window.__damage.test("track"), true)');
  const floats = await waitFor('the sign to float', () => sign().drawn === true, 6000).catch(() => false);
  await menuClick('row-popups-0');
  const back = await waitFor('the sign to leave', () => sign().drawn === false, 6000).catch(() => false);
  check(
    'Sound and view → Pop-ups → On floats the sign again, Off puts it back on the board only',
    floats === true && back === true && evalInApp('window.__settings.popups') === false,
    `floated ${floats === true}, back on the board only ${back === true}`,
  );
  if (evalInApp('window.__gameMenu.open')) await menuButtonPress();
  evalInApp('(window.__damage.repair(), true)');
}

/**
 * 6za. The commander's voice (docs/commander-voice.md): every line's clip
 *      loads; a hit on the tank has him call it over the intercom while the
 *      tank's sounds duck under him; a fire order's four parts go out as one
 *      call; Sound and view → Commander → Off keeps him quiet (the board
 *      still logs the note), On again.
 */
async function theCommander() {
  const c = () =>
    evalInApp(
      '({ said: window.__commander.said(), asked: window.__commander.asked(), speaking: window.__commander.speaking(), loaded: window.__commander.loaded(), context: window.__commander.context() })',
    );
  const loaded = await waitFor(
    "the commander's lines to load",
    () => {
      const l = c().loaded;
      return l[0] === l[1] ? l : null;
    },
    20000,
  ).catch(() => c().loaded);
  // The page keeps only the last 20 calls said, and a part that fought before this step has filled them:
  // what is new is what follows the old list's end, not what lies past its old length.
  const saidSince = (prev, now) => {
    const key = (l) => l.join(' ');
    for (let n = 0; n <= prev.length; n++) {
      const kept = prev.length - n;
      if (now.length >= kept && prev.slice(n).every((l, i) => key(l) === key(now[i]))) return now.slice(kept).map(key);
    }
    return now.map(key);
  };
  evalInApp('(window.__damage.repair(), window.__commander.reset(), true)');
  await sleep(500);
  const before = c().said;
  // While he speaks: the tank ducked, and his voice coming out (watched in the page: a call lasts a second or two).
  // Read the level once first: the page makes its meter at the first read, which comes back silent, and on a slow
  // runner a call may get only one look (2026-11-21, a frame every 630 ms: 1 look, RMS 0).
  evalInApp('(window.__commander.outputLevel(), true)');
  evalInApp(`(() => {
    const p = (window.__commanderProbe = { duck: 0, level: 0, frames: 0 });
    const id = setInterval(() => {
      if (!window.__commander.speaking()) return;
      p.frames++;
      p.duck = Math.min(p.duck, window.__audio.state().duckDb);
      p.level = Math.max(p.level, window.__commander.outputLevel());
    }, 40);
    setTimeout(() => clearInterval(id), 10000);
    return true;
  })()`);
  evalInApp('(window.__damage.test("engine"), true)');
  await waitFor('the commander to call the hit', () => saidSince(before, c().said).length > 0, 8000).catch(() => null);
  await waitFor('him to finish', () => !c().speaking, 10000).catch(() => null);
  const probe = evalInApp('window.__commanderProbe');
  const heard = probe.frames > 0 && probe.duck < -3 && probe.level > 0.005 ? probe : null;
  const said = saidSince(before, c().said);
  check(
    'A hit on the tank: the commander calls it over the intercom and the tank ducks under him',
    loaded[0] === loaded[1] && said.includes('hit-engine') && heard !== null,
    `lines ${loaded.join(' of ')}, context ${c().context}, said [${said.join(', ')}], while speaking (${probe.frames} looks) the tank ducked ${probe.duck.toFixed(1)} dB, voice RMS up to ${probe.level.toFixed(3)}`,
  );

  const order = ['traverse-left', 'anti-tank-gun', 'clock-10', 'range-300'];
  const start = Date.now();
  evalInApp(`window.__commander.say(${JSON.stringify(order)})`);
  await waitFor('the fire order to start', () => c().speaking, 5000).catch(() => null);
  await waitFor('the fire order to finish', () => !c().speaking, 15000).catch(() => null);
  const last = c().said.at(-1) ?? [];
  const seconds = (Date.now() - start) / 1000;
  check(
    "A fire order's four parts go out as one call",
    last.join(' ') === order.join(' ') && seconds > 2 && seconds < 12,
    `said "${last.join(' ')}" in about ${seconds.toFixed(1)} s`,
  );

  iwsdk(['xr', 'set-device-state'], {});
  await menuButtonPress();
  await menuTouch('vol-commander-track', 0.01);
  evalInApp('(window.__damage.repair(), window.__commander.reset(), true)');
  await sleep(500);
  const off = c();
  evalInApp('(window.__damage.test("track"), true)');
  await waitFor('the hit on the board', () => c().asked > off.asked, 6000).catch(() => null);
  await sleep(1500);
  const quiet = c();
  await menuTouch('vol-commander-track', 0.99);
  check(
    "Sound and view → Commander's slider at its left end keeps him quiet, the note still asked for; at its right end, full again",
    quiet.asked > off.asked &&
      saidSince(off.said, quiet.said).length === 0 &&
      quiet.speaking === false &&
      evalInApp('window.__settings.commander') === 1,
    `asked ${off.asked} → ${quiet.asked}, said since [${saidSince(off.said, quiet.said).join(', ')}]`,
  );
  if (evalInApp('window.__gameMenu.open')) await menuButtonPress();
  evalInApp('(window.__damage.repair(), true)');
}

/**
 * 6y. The combat scenario and the fight's tuning (F3.10): Battle →
 *     Advance to contact → Start puts the tank back at the start, mended,
 *     with the guns in (not yet the tanks) and the briefing on the sign;
 *     Battle → Enemy accuracy → Low reaches the enemy's battery and lights
 *     its button, and Recommended puts it back; halted behind the first
 *     wall, gun A sees only the turret; past halfway the tanks come up;
 *     at the 500 m board the scenario is won, the debrief on the sign, and
 *     the enemy holds its fire; Stop takes the enemy away.
 */
async function theCombatScenario() {
  const combat = () => evalInApp('window.__combat.state()');
  const enemy = () => evalInApp('window.__enemy.state()');
  iwsdk(['xr', 'set-device-state'], {});
  evalInApp('(window.__damage.repair(), true)');
  await menuButtonPress();
  await menuClick('menu-battle-start');
  const started = await waitFor(
    'the scenario on, the guns in',
    () => {
      const c = combat();
      const e = enemy();
      const t = evalInApp('window.__drive.state()');
      return c.phase === 'on' && e.present.slice(0, 3).every(Boolean) && !e.present[3] && !e.present[4] && Math.hypot(t.x, t.z) < 1 && c;
    },
    10000,
  ).catch(() => combat());
  const briefing = await waitFor(
    'the briefing on the sign',
    () => /^Advance to contact/.test(evalInApp('window.__combat.sign')) && evalInApp('window.__combat.sign'),
    5000,
  ).catch(() => evalInApp('window.__combat.sign'));
  check(
    'Battle → Advance to contact → Start: the tank at the start with the guns in (the tanks not yet), and the briefing on the sign',
    started.phase === 'on' && !started.tanksIn && /^Advance to contact: reach the 500 m board/.test(briefing),
    `phase ${started.phase}, present ${enemy().present.join('/')}, sign "${briefing}"`,
  );

  await menuButtonPress();
  // The menu lays out its page on the next frames, which can be slow with it open.
  await sleep(600);
  await menuClick('menu-tune-aim-0');
  const low = await waitFor(
    'the enemy aiming worse',
    () => evalInApp('window.__enemy.tuning().aim') === 1.4 && combat().tune.aim === 1.4,
    5000,
  ).catch(() => false);
  const lit = evalInApp('window.__gameMenu.selected("menu-tune-aim-0")') && !evalInApp('window.__gameMenu.selected("menu-tune-aim-1")');
  const line = evalInApp("window.__gameMenu.text('menu-tune-status')");
  await menuClick('menu-tune-reset');
  const back = await waitFor(
    'the recommended tuning',
    () => evalInApp('window.__enemy.tuning().aim') === 1 && combat().tune.aim === 1,
    5000,
  ).catch(() => false);
  check(
    'Battle → Enemy accuracy → Low reaches the enemy and lights its button; Recommended puts it back',
    low !== false && lit && /enemy accuracy low/.test(line) && back !== false,
    `"${line}", lit ${lit}, back ${back !== false}`,
  );
  await menuButtonPress();

  // Halted behind the first wall by the lane (LANE_WALLS in src/sim/terrain.ts, at z -135), gun A sees only the turret.
  evalInApp('(window.__drive.place(0, -135, 0), true)');
  const hullDown = await waitFor(
    'gun A to see only the turret',
    () => {
      const g = enemy().guns[0];
      return g.view === 'turret' && g;
    },
    5000,
  ).catch(() => enemy().guns[0]);
  check(
    'Behind the wall by the lane, gun A sees only the turret (hull down)',
    hullDown.view === 'turret',
    `view ${hullDown.view}, spot ${hullDown.spot.toFixed(2)}`,
  );

  // Past halfway, the tanks come up.
  evalInApp('(window.__drive.place(0, -262, 0), true)');
  const tanks = await waitFor(
    'the tanks to come up',
    () => {
      const c = combat();
      const e = enemy();
      return c.tanksIn && e.present[3] && e.present[4] && c;
    },
    8000,
  ).catch(() => combat());
  check(
    'Past halfway up the lane the enemy tanks come up',
    tanks.tanksIn && enemy().present[3],
    `tanks in ${tanks.tanksIn}, present ${enemy().present.join('/')}`,
  );

  // At the 500 m board: won, the debrief, and the enemy holds its fire.
  evalInApp('(window.__drive.place(0, -486, 0), true)');
  const won = await waitFor(
    'the scenario won',
    () => {
      const c = combat();
      return c.phase === 'won' && c;
    },
    8000,
  ).catch(() => combat());
  const debrief = await waitFor(
    'the debrief on the sign',
    () => /^Objective reached/.test(evalInApp('window.__combat.sign')) && evalInApp('window.__combat.sign'),
    5000,
  ).catch(() => evalInApp('window.__combat.sign'));
  const shots = enemy().shots;
  await sleep(4000);
  check(
    'At the 500 m board the scenario is won, the debrief is on the sign and the enemy holds its fire',
    won.phase === 'won' && won.reached && /^Objective reached in \d+:\d\d\. \d of 5 enemies out/.test(debrief) && enemy().shots === shots,
    `phase ${won.phase}, sign "${debrief}", shots ${shots} → ${enemy().shots}, "${evalInApp("window.__gameMenu.text('menu-battle-status')")}"`,
  );

  await menuButtonPress();
  await menuClick('menu-battle-stop');
  const stopped = await waitFor(
    'the enemy gone',
    () => {
      const e = enemy();
      const c = combat();
      return !e.on && c.phase === 'off' && e;
    },
    5000,
  ).catch(() => enemy());
  check('Battle → Stop takes the enemy away', !stopped.on && combat().phase === 'off', `on ${stopped.on}, phase ${combat().phase}`);
  await menuButtonPress();
  evalInApp('(window.__damage.repair(), window.__drive.place(0, 0, 0), true)');
}

/**
 * 6x'. Plain hedges (docs/hedge-gaps.md): Practice → Tank → Push a hedge
 *      parks the tank short of a plain hedge on the training area, square
 *      to it, the engine running. Driven at it flat out with the automatic
 *      box, it goes in at walking pace in a low gear and through, and the
 *      piece its middle went through breaks: gone from the obstacles and
 *      drawn flattened (screenshot from the driver's seat backing away).
 *      Mended, it stands again.
 */
async function thePlainHedges() {
  const hedges = () => evalInApp('window.__hedges.state()');
  const tank = () => evalInApp('window.__drive.state()');
  const before = hedges();
  const spot = evalInApp('window.__hedges.spot()');
  check(
    'The training area has plain hedges, none broken, and a Practice spot short of one',
    before.plain && before.pieces > 10 && before.gaps.length === 0 && spot != null,
    `${before.pieces} pieces, gaps ${JSON.stringify(before.gaps)}, spot ${JSON.stringify(spot)}`,
  );
  await menuButtonPress();
  await menuClick('menu-hedge');
  const parked = await waitFor(
    'the tank parked short of a plain hedge',
    () => {
      const t = tank();
      return Math.hypot(t.x - spot.x, t.z - spot.z) < 0.5 && t.running && t;
    },
    20000,
    300,
  ).catch(() => tank());
  check(
    'Practice → Push a hedge parks the tank short of a plain hedge, square to it, the engine running',
    Math.hypot(parked.x - spot.x, parked.z - spot.z) < 0.5 && Math.abs(parked.heading - spot.heading) < 0.01 && parked.running,
    `tank at (${parked.x.toFixed(1)}, ${parked.z.toFixed(1)}) heading ${parked.heading.toFixed(2)}, engine ${parked.running ? 'running' : 'off'}`,
  );
  evalInApp('(window.__drive.set({ left: 1, right: 1 }), true)');
  let fastestIn = 0;
  let topGearIn = 0;
  // Whether the piece was seen going over before it broke (John's "Can it fall down in front of us?", 2026-12-22).
  let fallingFirst = null;
  const gap = await waitFor(
    'a gap pushed through the hedge',
    () => {
      const t = tank();
      if (t.hedge > 0) {
        fastestIn = Math.max(fastestIn, Math.abs(t.speed));
        topGearIn = Math.max(topGearIn, t.gear === 6 ? 0 : t.gear);
      }
      const h = hedges();
      // Kept up to date until it is seen drawn over: a slow page's poll can land between the fall starting and the
      // frame that draws it (fall 0.06, flattened 0, 2026-12-28), and the piece breaks a few frames later.
      if ((fallingFirst == null || fallingFirst.flattened === 0) && !h.gaps.includes(spot.piece)) {
        const fall = evalInApp('window.__hedges.falls()').find(([piece]) => piece === spot.piece);
        if (fall && fall[1] > 0) fallingFirst = { fall: fall[1], hedge: t.hedge, flattened: h.flattened };
      }
      return h.gaps.includes(spot.piece) && h.flattened > 0 && h;
    },
    60000,
    200,
  ).catch(() => hedges());
  check(
    'As the nose meets the hedge, the piece starts falling over in front of the tank before the hull breaks it',
    fallingFirst != null && fallingFirst.flattened > 0,
    JSON.stringify(fallingFirst),
  );
  check(
    'Driven at it flat out, the tank pushes in at walking pace and the piece its middle goes through breaks: out of the obstacles, drawn flattened',
    gap.gaps.includes(spot.piece) &&
      gap.obstacles === before.obstacles - gap.gaps.length &&
      gap.flattened >= gap.gaps.length &&
      fastestIn * 3.6 < 11,
    `gaps ${JSON.stringify(gap.gaps)}, obstacles ${before.obstacles} → ${gap.obstacles}, ${gap.flattened} flattened; fastest in the hedge ${(fastestIn * 3.6).toFixed(1)} km/h, top gear ${topGearIn}`,
  );
  // Back out through the gap and look at it: until the tank is back within 8 m of the spot (14 m short of the hedge),
  // its nose well clear of the piece. A fixed 4 s wasn't enough on a runner drawing a frame every 1.5 s (the game's
  // clock only moves 0.25 s a frame there): the nose was still at the hedge, so the mended piece fell over again.
  evalInApp('(window.__drive.set({ left: -1, right: -1 }), true)');
  await waitFor(
    'the tank backed out of the gap',
    () => {
      const t = tank();
      return Math.hypot(t.x - spot.x, t.z - spot.z) < 8 && t;
    },
    30000,
    200,
  ).catch(() => tank());
  evalInApp('(window.__drive.set({ left: 0, right: 0 }), true)');
  await sleep(600);
  iwsdk(['browser', 'screenshot', '--output-file', 'artifacts/xr-hedge-gap.png'], {});
  evalInApp('(window.__drive.set(null), window.__hedges.mend(), true)');
  const mended = await waitFor(
    'the hedge mended',
    () => {
      const h = hedges();
      return h.gaps.length === 0 && h.flattened === 0 && h;
    },
    5000,
    200,
  ).catch(() => hedges());
  check(
    'Mended, the piece stands again: back in the obstacles and drawn as it was',
    mended.gaps.length === 0 && mended.flattened === 0 && mended.obstacles === before.obstacles,
    `gaps ${JSON.stringify(mended.gaps)}, ${mended.flattened} flattened, obstacles ${mended.obstacles}`,
  );
  evalInApp('(window.__drive.place(0, 0, 0), true)');
}

/**
 * 6x. The biathlon's driving challenge (F5.3d, docs/biathlon-driving.md):
 *     Practice → Obstacles → Ford seats a solo player as driver short of
 *     the ford with the engine running; both tillers full forward take the
 *     tank in too fast and the water drowns the engine, the sign saying so.
 *     Obstacles → Bridge parks the tank short of the treadway bridge
 *     (screenshot from the driver's eyes); set down off line over the ditch
 *     it falls: the view fades to black and back, the tank comes back to
 *     the bridge's start with its engine off ('fall'), and the course's
 *     sign gives the +30 s penalty. Obstacles → Slalom, then the tank moved straight down the
 *     middle line knocks a post down: drawn lying, a fault on the sign
 *     (screenshot). A track thrown puts up a sign and holds the tank.
 */
async function theDrivingChallenge() {
  const tank = () => evalInApp('window.__drive.state()');
  const course = () => evalInApp('window.__course.state()');
  iwsdk(['xr', 'set-device-state'], {});
  const layout = evalInApp('window.__course.layout()');
  check(
    'The course has a slalom of 8 posts, a bridge and a Practice spot for each of its 5 obstacles',
    layout.posts.length === 8 && layout.bridge.length > 30 && Object.keys(layout.obstacles).length === 5,
    `${layout.posts.length} posts, bridge ${layout.bridge.length} m, obstacles ${Object.keys(layout.obstacles).join(', ')}`,
  );

  // The ford: in too fast.
  await menuButtonPress();
  await menuClick('menu-obstacle-ford');
  const ford = layout.obstacles.ford;
  const parked = await waitFor(
    'the tank parked short of the ford',
    () => {
      const t = tank();
      return (
        Math.abs(t.x - ford.x) < 0.5 && Math.abs(t.z - ford.z) < 0.5 && t.running && evalInApp('window.__seats.mine') === 'driver' && t
      );
    },
    8000,
  ).catch(() => tank());
  check(
    'Practice → Obstacles → Ford seats a solo player as driver short of the ford, the engine running',
    Math.abs(parked.x - ford.x) < 0.5 &&
      Math.abs(parked.z - ford.z) < 0.5 &&
      parked.running &&
      evalInApp('window.__seats.mine') === 'driver',
    `tank at ${parked.x.toFixed(1)}, ${parked.z.toFixed(1)}, engine ${parked.running ? 'running' : 'off'}, seat ${evalInApp('window.__seats.mine')}`,
  );
  evalInApp('(window.__drive.set({ left: 1, right: 1 }), true)');
  const drowned = await waitFor(
    'the engine to drown in the ford',
    () => {
      const t = tank();
      return !t.running && t;
    },
    40000,
  ).catch(() => tank());
  const drownSign = evalInApp('window.__drive.sign');
  evalInApp('(window.__drive.set(null), true)');
  check(
    'Full ahead into the ford drowns the engine, and the sign says to ford slower',
    !drowned.running && drowned.stallCause === 'water' && /Drowned in the ford/.test(drownSign),
    `engine ${drowned.running ? 'running' : 'off'} (${drowned.stallCause}) at x ${drowned.x.toFixed(1)}, sign "${drownSign}"`,
  );

  // The bridge: off line, it falls back to its start.
  await menuButtonPress();
  await menuClick('menu-obstacle-bridge');
  const start = layout.obstacles.bridge;
  await waitFor(
    'the tank parked short of the bridge',
    () => {
      const t = tank();
      return Math.abs(t.z - start.z) < 0.5 && t.running;
    },
    8000,
  ).catch(() => null);
  await sleep(500);
  iwsdk(['browser', 'screenshot', '--output-file', 'artifacts/xr-bridge.png'], {});
  const falls = tank().falls;
  // The fade changes faster than evals come back: watched inside the page, with whether the tank had gone back while it was still clearing.
  evalInApp(`(() => {
    const w = { darkest: 0, backAt: -1, clearedAt: -1, darkAtBack: -1 };
    const falls = window.__drive.state().falls;
    w.timer = setInterval(() => {
      const fade = window.__seats.fade;
      const t = window.__drive.state();
      w.darkest = Math.max(w.darkest, fade);
      if (w.backAt < 0 && t.falls > falls) { w.backAt = performance.now(); w.darkAtBack = fade; }
      if (w.backAt >= 0 && w.clearedAt < 0 && t.fall === 0 && fade === 0) { w.clearedAt = performance.now(); clearInterval(w.timer); }
    }, 10);
    window.__fallWatch = w;
    return true;
  })()`);
  evalInApp(`(window.__drive.place(${layout.bridge.x + 0.9}, ${layout.bridge.z - 10}, ${start.heading}), true)`);
  const fell = await waitFor(
    'the tank to fall and come back',
    () => {
      const t = tank();
      return t.falls === falls + 1 && t.fall === 0 && Math.abs(t.z - start.z) < 0.5 && Math.abs(t.x - start.x) < 0.5 && t;
    },
    10000,
  ).catch(() => tank());
  const fallNote = await waitFor(
    "the course's sign",
    () => /bridge/.test(evalInApp('window.__course.sign')) && evalInApp('window.__course.sign'),
    4000,
  ).catch(() => evalInApp('window.__course.sign'));
  const fallSign = evalInApp('window.__drive.sign');
  const watch = evalInApp('(clearInterval(window.__fallWatch.timer), window.__fallWatch)');
  check(
    "Off line over the ditch the tank falls off the bridge and comes back to its start, the course's sign giving the penalty",
    fell.falls === falls + 1 && Math.abs(fell.z - start.z) < 0.5 && /Fell off the bridge: \+30 s/.test(fallNote) && course().falls >= 1,
    `falls ${fell.falls - falls}, tank at ${fell.x.toFixed(1)}, ${fell.z.toFixed(1)}; sign "${fallNote}"`,
  );
  check(
    'The fall fades the view to black, the tank goes back while it is black, and the view clears again',
    watch.darkest >= 0.99 && watch.darkAtBack >= 0.99 && watch.clearedAt > watch.backAt && evalInApp('window.__seats.fade') === 0,
    `darkest ${watch.darkest.toFixed(2)}, dark ${watch.darkAtBack.toFixed(2)} as it went back, cleared ${watch.clearedAt > 0 ? ((watch.clearedAt - watch.backAt) / 1000).toFixed(2) + ' s later' : 'never'}`,
  );
  check(
    "After the fall the engine is off and must be started again, the driver's sign saying so",
    !fell.running && fell.stallCause === 'fall' && /Off the bridge/.test(fallSign),
    `engine ${fell.running ? 'running' : 'off'} (${fell.stallCause}), sign "${fallSign}"`,
  );

  // The slalom: straight down the middle line knocks a post.
  await menuButtonPress();
  await menuClick('menu-obstacle-slalom');
  const slalom = layout.obstacles.slalom;
  await waitFor(
    'the tank parked short of the slalom',
    () => {
      const t = tank();
      return Math.abs(t.x - slalom.x) < 0.5;
    },
    8000,
  ).catch(() => null);
  const standing = evalInApp('window.__course.posts()');
  // The first fault's sign, caught as it goes up (it stays 3 s, less than the hops take). The bridge's sign from the
  // step before can still be up on the first hops of a slow runner, so wait for the slalom's own.
  let slalomSign = '';
  for (let x = slalom.x - 2; x >= layout.posts[0][0] - 12; x -= 2) {
    const frames = evalInApp('window.__course.frames');
    evalInApp(`(window.__drive.place(${x}, ${slalom.z}, ${slalom.heading}), true)`);
    await waitFor('a frame after the move', () => evalInApp('window.__course.frames') >= frames + 2, 10000).catch(() => null);
    if (!/^Slalom: /.test(slalomSign)) slalomSign = evalInApp('window.__course.sign');
  }
  const knocked = course();
  const posts = evalInApp('window.__course.posts()');
  await sleep(300);
  iwsdk(['browser', 'screenshot', '--output-file', 'artifacts/xr-slalom.png'], {});
  check(
    "Driven straight down the slalom's middle line the tank knocks a post down: drawn lying, a fault counted and on the sign",
    standing.every((p) => !p.down) &&
      knocked.faults >= 1 &&
      knocked.knocked !== 0 &&
      posts.some((p) => p.down) &&
      /^Slalom: /.test(slalomSign),
    `faults ${knocked.faults}, posts down ${posts.filter((p) => p.down).length}, sign "${slalomSign}"`,
  );

  // A thrown track: a sign for the crew, the tank held for the refit.
  evalInApp('(window.__drive.going({ thrown: 2, refit: 40 }), window.__drive.set({ left: 1, right: 1 }), true)');
  const held = await waitFor(
    'the sign for the thrown track',
    () => /Right track thrown/.test(evalInApp('window.__drive.sign')) && tank(),
    5000,
  ).catch(() => tank());
  await sleep(1500);
  const after = tank();
  evalInApp('(window.__drive.set(null), window.__drive.going({ thrown: 0, refit: 0 }), true)');
  check(
    'A thrown track puts up a sign and holds the tank while the crew refit it',
    held.thrown === 2 && Math.abs(after.speed) < 0.3 && Math.hypot(after.x - held.x, after.z - held.z) < 0.5,
    `thrown ${held.thrown}, speed ${after.speed.toFixed(2)} m/s, moved ${Math.hypot(after.x - held.x, after.z - held.z).toFixed(2)} m`,
  );
  evalInApp("(window.__drive.reset(), window.__seats.ask('driver'), true)");
  iwsdk(['xr', 'set-device-state'], {});
}

/**
 * 6o. The callout card (F2.6): a card hangs on the hull's left wall beside
 *     the driver and on the turret's front wall in front of the gunner,
 *     each facing its seat, with the Calls' words on it; the game menu's
 *     Sound and view → Callout card → Off hides both and On brings them back.
 */
async function theCalloutCard() {
  iwsdk(['xr', 'set-device-state'], {});
  evalInApp("(window.__seats.ask('driver'), true)");
  await waitFor("the driver's seat", () => evalInApp('window.__seats.mine') === 'driver', 5000).catch(() => null);
  const cards = evalInApp(`(() => {
    const c = window.__calloutCard;
    return { shown: c.shown(), driver: c.face('driver'), gunner: c.face('gunner'), say: c.text('driver').say, hear: c.text('driver').hear,
      driverEye: window.__seats.eye('driver'), gunnerEye: window.__seats.eye('gunner') };
  })()`);
  const towards = (face, eye) => {
    const d = face.at.map((v, i) => eye[i] - v);
    const length = Math.hypot(...d);
    return { length, cos: d.reduce((sum, v, i) => sum + v * face.normal[i], 0) / length };
  };
  const driverSees = towards(cards.driver, cards.driverEye);
  const gunnerSees = towards(cards.gunner, cards.gunnerEye);
  check(
    "A callout card hangs in each seat facing it: the driver's on the left wall, the gunner's on the turret's front wall",
    cards.shown &&
      cards.driver.normal[0] > 0.99 &&
      cards.driver.at[0] < -1.05 &&
      driverSees.length > 0.5 &&
      driverSees.length < 0.7 &&
      driverSees.cos > 0.6 &&
      gunnerSees.length > 1 &&
      gunnerSees.length < 1.35 &&
      gunnerSees.cos > 0.6 &&
      cards.hear.includes('Driver, halt') &&
      cards.say.includes('Gunner, hold fire'),
    `driver's ${driverSees.length.toFixed(2)} m away at ${fmt(cards.driver.at)}, facing ${fmt(cards.driver.normal)}; gunner's ${gunnerSees.length.toFixed(2)} m away; says ${cards.say.length}, hears ${cards.hear.length}`,
  );
  iwsdk(['xr', 'look-at'], { device: 'headset', target: toOrigin(cards.driver.at) });
  await sleep(800);
  iwsdk(['browser', 'screenshot', '--output-file', 'artifacts/xr-callout-card.png'], {});

  iwsdk(['xr', 'set-device-state'], {});
  await menuButtonPress();
  await menuClick('row-card-1');
  const hidden = await waitFor('the cards to hide', () => evalInApp('window.__calloutCard.shown()') === false, 5000).catch(() => false);
  const offLit = evalInApp('window.__gameMenu.selected("row-card-1")');
  await menuClick('row-card-0');
  const back = await waitFor('the cards to show', () => evalInApp('window.__calloutCard.shown()'), 5000).catch(() => false);
  check(
    'Sound and view → Callout card → Off hides both cards, On shows them again',
    hidden !== false && offLit && back === true && evalInApp('window.__settings.card') === true,
    `hidden ${hidden !== false} (Off lit ${offLit}), back ${back === true}`,
  );
  if (evalInApp('window.__gameMenu.open')) await menuButtonPress();
}

/**
 * Part 5: loading and firing, the test range, the gunsight, the tank's
 * sounds, the range run, and comfort and stats.
 */
async function partFive() {
  // 6g. Loading and firing (F1.10).
  await loadingAndFiring();

  // 6h. The test range (F1.7).
  await theTestRange();

  // 6zf. Switching maps (F5.13).
  await switchingMaps();

  // 6i. The gunsight (F1.9).
  await layingWithTheSight();

  // 6j. The tank's sounds (F1.12).
  await tankSounds();
  // 6k. The range run (F1.11).
  await theRangeRun();

  // 6m. Comfort and stats (F1.14).
  await comfortAndStats();
}

/**
 * Part 6: the driver's turret dial, the callout card, the firing lamp, the
 * compasses, the biathlon course and the missions.
 */
async function partSix() {
  // 6n. The driver's turret position dial (F2.3).
  await theTurretDial();

  // 6o. The callout card (F2.6).
  await theCalloutCard();

  // 6p. The firing lamp (F2.5).
  await theFiringLamp();

  // 6ze. The compasses (F2.9).
  await theCompasses();

  // 6zk. Allied tanks: Advance with a troop (F5.19).
  await theTroop();

  // 6q. The biathlon course (F5.3a).
  await toMap('biathlon');
  await theBiathlonCourse();
  // 6q'. The biathlon replay of the sample race (docs/biathlon-replay.md).
  await theSampleReplay();
  await toMap('training');

  // 6zb. Escort a convoy (F5.8) on its own map, the convoy road (F5.16).
  await toMap('escort');
  await theConvoyEscort();
  await toMap('training');

  // 6zc. The mission: ambush a column (F5.10).
  await theMissions();

  // 6zd. Hold the hill (F5.9).
  await holdTheHill();
}

/**
 * 6zk. Allied tanks (F5.19, docs/allied-tanks.md): Battle → Advance with a
 *      troop → Contact starts the scenario with Baker and Charlie drawn in
 *      their wedge behind the tank where gun A first sees the lane; within
 *      half a minute an ally lays on gun A and fires; a hit knocks gun A
 *      out, the sign crediting the ally; gun B's hit through an ally's
 *      armour leaves it a wreck, the menu's line saying so; Battle →
 *      Allies' skill → Veteran lights its button; Stop takes the troop away.
 */
async function theTroop() {
  const units = () => evalInApp('window.__units.state()');
  const combat = () => evalInApp('window.__combat.state()');
  iwsdk(['xr', 'set-device-state'], {});
  evalInApp('(window.__damage.repair(), true)');
  await menuButtonPress();
  await menuClick('menu-troop-contact');
  const out = await waitFor(
    'the troop out at contact',
    () => {
      const u = units();
      const c = combat();
      return u.on && u.drawn.length === 2 && c.phase === 'on' && c.troop === 2 && u;
    },
    10000,
  ).catch(() => units());
  const tank = evalInApp('window.__drive.state()');
  const drawnHulls = evalInApp("window.__debug.world.scene.getObjectByName('Ally Tank Hulls')?.count ?? -1");
  check(
    'Battle → Advance with a troop → Contact: the scenario on, Baker and Charlie drawn behind the tank, left and right, where gun A sees the lane',
    out.on &&
      out.names.join(',') === 'Baker,Charlie' &&
      drawnHulls === 2 &&
      Math.abs(tank.z + 80) < 2 &&
      out.drawn[0].x < tank.x - 20 &&
      out.drawn[1].x > tank.x + 20 &&
      out.drawn.every((d) => d.z > tank.z + 15),
    `names ${out.names?.join(',')}, hulls ${drawnHulls}, tank z ${tank.z.toFixed(1)}, drawn ${JSON.stringify(out.drawn?.map((d) => [Math.round(d.x), Math.round(d.z)]))}`,
  );

  const fired = await waitFor(
    'an ally to fire on gun A',
    () => evalInApp('window.__units.shots()').find((s) => s.side === 'ally' && s.at === 0),
    45000,
  ).catch(() => null);
  check(
    'An ally lays on gun A and fires within half a minute (or so, on a slow runner)',
    fired !== null,
    fired ? `${fired.by === 0 ? 'Baker' : 'Charlie'} from ${Math.round(fired.range)} m: ${fired.result}` : JSON.stringify(units().fight),
  );

  // Baker's shots until one knocks gun A out (each a die roll).
  for (let n = 0; n < 40 && !evalInApp("window.__units.shots().some((s) => s.side === 'ally' && s.at === 0 && s.result === 'out')"); n++) {
    evalInApp('(window.__units.fire(0, 0), true)');
  }
  const credited = await waitFor(
    'gun A knocked out, credited',
    () => {
      const sign = evalInApp('window.__enemy.sign');
      return !evalInApp('window.__enemy.state()').alive[0] && /^Gun A knocked out by (Baker|Charlie)/.test(sign) && sign;
    },
    8000,
  ).catch(() => evalInApp('window.__enemy.sign'));
  check(
    "An ally's hit knocks gun A out, the sign crediting it",
    /^Gun A knocked out by (Baker|Charlie)/.test(credited),
    `sign "${credited}"`,
  );

  // Gun B fires on Baker until a hit goes through.
  for (let n = 0; n < 60 && units().alive[0]; n++) {
    evalInApp('(window.__units.foeFire(1, 0), true)');
    await sleep(100);
  }
  const wreck = await waitFor(
    'Baker a wreck',
    () => {
      const u = units();
      return !u.alive[0] && !u.drawn[0].alive && u;
    },
    8000,
  ).catch(() => units());
  const line = evalInApp("window.__gameMenu.text('menu-troop-status')");
  check(
    "Gun B's hit through Baker's armour leaves it a wreck, the menu's line saying so",
    !wreck.alive[0] &&
      wreck.drawn[0] &&
      !wreck.drawn[0].alive &&
      evalInApp("window.__debug.world.scene.getObjectByName('Ally Tank Wrecks')?.count") === 1,
    `alive ${wreck.alive?.join('/')}, "${line}"`,
  );

  await menuButtonPress();
  await menuClick('menu-skill-veteran');
  const veteran = await waitFor(
    'veteran crews',
    () => units().skill === 'veteran' && evalInApp('window.__gameMenu.selected("menu-skill-veteran")'),
    5000,
  ).catch(() => false);
  await menuClick('menu-skill-regular');
  await menuClick('menu-troop-stop');
  const gone = await waitFor(
    'the troop gone',
    () => {
      const u = units();
      return !u.on && u.drawn.length === 0 && combat().phase === 'off' && u;
    },
    8000,
  ).catch(() => units());
  check(
    "Battle → Allies' skill → Veteran reaches the troop and lights its button; Stop takes the troop away",
    veteran !== false && !gone.on && evalInApp("window.__debug.world.scene.getObjectByName('Ally Tank Hulls')?.count") === 0,
    `veteran ${veteran !== false}, on ${gone.on}, drawn ${gone.drawn?.length}`,
  );
  await menuButtonPress();
  evalInApp('(window.__damage.repair(), window.__drive.place(0, 0, 0), true)');
}

/**
 * Go to map `id` (F5.13) as the Practice tab's Maps row does, and wait for
 * its ground to be drawn and the view clear again. The biathlon's steps go
 * to its map first and back to the training area after, so the steps
 * round them play where they always did.
 */
async function toMap(id) {
  evalInApp(`(window.__map.go('${id}'), true)`);
  const state = await waitFor(
    `the ${id} map`,
    () => {
      const s = evalInApp('window.__map.state()');
      return s.id === id && s.drawn === id && s.phase === 'shown' && s;
    },
    240000,
    500,
  );
  return state;
}

/**
 * 6zf. Switching maps (F5.13, docs/map-switching.md): Practice → Map →
 *      Biathlon ground fades the view to black round the tank (the cabin
 *      still drawn), says it is loading the map, builds the biathlon
 *      ground's own finite square (no range, no enemies, the course's
 *      boards), puts the tank at its start and fades back; the tank stops
 *      against the edge of its woods; a range run started there goes back
 *      to the training area first and starts once it is built.
 */
async function switchingMaps() {
  const map = () => evalInApp('window.__map.state()');
  iwsdk(['xr', 'set-device-state'], {});
  evalInApp("(window.__seats.ask('driver'), true)");
  const before = map();
  await menuButtonPress();
  await menuClick('row-map-1');
  await menuButtonPress();
  const black = await waitFor(
    'the view black, loading the map',
    () => {
      const s = { ...map(), view: evalInApp('window.__seats.fade') };
      return (s.phase === 'build' || s.phase === 'wait' || s.drawn === 'biathlon') && s;
    },
    30000,
    100,
  ).catch(() => map());
  if (black.phase === 'build') iwsdk(['browser', 'screenshot', '--output-file', 'artifacts/xr-map-loading.png'], {});
  const there = await waitFor(
    'the biathlon ground drawn',
    () => {
      const s = map();
      return s.drawn === 'biathlon' && s.phase === 'shown' && s;
    },
    240000,
    500,
  ).catch(() => map());
  const tank = evalInApp('window.__drive.state()');
  const enemies = evalInApp('window.__enemy.state().guns.length');
  check(
    'Practice → Map → Biathlon ground fades the whole view to black, says it is loading in the black, and builds the biathlon ground in place of the training area',
    before.id === 'training' &&
      (black.phase === 'build' || black.phase === 'wait'
        ? black.fade === 1 && black.view > 0.9 && /Loading the biathlon ground/.test(black.sign) && black.signOnBlack
        : true) &&
      there.id === 'biathlon' &&
      !there.repeats &&
      there.size === 1600 &&
      there.fixtures.join() === 'course' &&
      there.meshes > 0 &&
      there.gen === before.gen + 1,
    `${before.id} → ${there.id} (${there.size} m, ${there.repeats ? 'repeating' : 'finite'}, ${there.fixtures.join()}), ${there.meshes} meshes, ` +
      `${Math.round(there.triangles)} triangles; ${black.phase === 'build' || black.phase === 'wait' ? `seen black at fade ${black.fade} (whole view ${black.view?.toFixed?.(2)}) with "${black.sign}"${black.signOnBlack ? ' on the black' : ' on a board'}` : 'over between two looks'}; switch ${there.gen}`,
  );
  check(
    "The switch puts the tank at the biathlon ground's start with no enemies, in about as long as it should take",
    Math.hypot(tank.x - 37, tank.z) < 1 && tank.speed === 0 && enemies === 0 && there.took > 0.5 && there.took < 240,
    `tank at (${tank.x.toFixed(0)}, ${tank.z.toFixed(0)}), ${enemies} enemies; ${there.took.toFixed(1)} s from black to clear, longest build frame ${there.longestStep.toFixed(0)} ms over ${there.steps} steps`,
  );
  await sleep(600);
  const clear = evalInApp('({ view: window.__seats.fade, sign: window.__map.state().sign })');
  check(
    'The view comes back clear once the biathlon ground is built, the loading words gone',
    clear.view === 0 && clear.sign === '',
    `whole view ${clear.view}, words "${clear.sign}"`,
  );
  iwsdk(['browser', 'screenshot', '--output-file', 'artifacts/xr-map-biathlon.png'], {});

  // The finite map's edge: driven at the woods to the north, the tank stops short of the trees.
  const line = there.size / 2 - 72;
  evalInApp(`(window.__drive.place(0, ${-(line - 25)}, 0), window.__drive.engine('start'), true)`);
  await sleep(300);
  evalInApp('(window.__drive.set({ left: 1, right: 1 }), true)');
  const stopped = await waitFor(
    'the tank against the edge',
    () => {
      const t = evalInApp('window.__drive.state()');
      return t.z < -(line - 12) && Math.abs(t.speed) < 0.3 && t;
    },
    60000,
    300,
  ).catch(() => evalInApp('window.__drive.state()'));
  evalInApp('(window.__drive.set(null), true)');
  check(
    "The tank can't drive out of the biathlon ground: it stops against the edge's woods",
    stopped.z > -line && stopped.z < -(line - 12) && Math.abs(stopped.speed) < 0.3,
    `stopped at z ${stopped.z.toFixed(1)}, the edge's line at ${(-line).toFixed(0)}, ${stopped.speed.toFixed(2)} m/s`,
  );

  // The mode picks its map: a range run started on the biathlon ground goes back to the training area, then starts.
  evalInApp('(window.__drive.reset(), true)');
  await menuButtonPress();
  await menuClick('menu-run-start');
  const home = await waitFor(
    'the training area drawn again',
    () => {
      const s = map();
      return s.drawn === 'training' && s.phase === 'shown' && s;
    },
    240000,
    500,
  ).catch(() => map());
  const run = await waitFor(
    'the range run counting down',
    () => {
      const r = evalInApp('window.__rangeRun.state()');
      return r.phase === 'running' && r;
    },
    30000,
    300,
  ).catch(() => evalInApp('window.__rangeRun.state()'));
  const atStart = evalInApp('window.__drive.state()');
  check(
    "Practice → Range run → Start on the biathlon ground goes back to the training area first, then the run starts at the range's start",
    home.id === 'training' && home.repeats && home.gen === there.gen + 1 && run.phase === 'running' && Math.hypot(atStart.x, atStart.z) < 1,
    `${home.id}, switch ${home.gen}; run ${run.phase}; tank at (${atStart.x.toFixed(1)}, ${atStart.z.toFixed(1)})`,
  );
  evalInApp('(window.__rangeRun.stop(), window.__drive.reset(), true)');
}

/**
 * 6zb. Escort a convoy (F5.8, docs/escort.md) on the convoy road (F5.16,
 *      docs/escort-map.md): Missions → Escort a convoy → Start puts the
 *      tank at the road's start in Long Wood with the guns in, four trucks
 *      waiting on the road behind it and the briefing on the sign; driven
 *      up the road, the trucks follow; Ambush puts the tank just out of the
 *      wood where gun A sees the convoy closed up behind it, and a truck
 *      gun A hits is knocked out (drawn as a wreck on the verge, the sign
 *      naming it and the gun) while the tank takes no hit; with the tank at
 *      the farm the trucks drive in and the convoy is through, the debrief
 *      on the sign and the enemy holding its fire; Stop takes it all away.
 */
async function theConvoyEscort() {
  const escort = () => evalInApp('window.__escort.state()');
  const enemy = () => evalInApp('window.__enemy.state()');
  const road = (d) => evalInApp(`window.__escort.road(${d})`);
  const start = road(0);
  const { ambushD, end } = start;
  // How far the tank is from the road `d` m along.
  const fromRoad = (t, d) => {
    const p = road(d);
    return Math.hypot(t.x - p.x, t.z - p.z);
  };
  iwsdk(['xr', 'set-device-state'], {});
  evalInApp("(window.__damage.repair(), window.__seats.ask('driver'), true)");
  await menuButtonPress();
  await menuClick('menu-escort-start');
  // On a slow runner the Missions page may not have laid out for the first click: click again.
  if ((await waitFor('the convoy on', () => escort().phase === 'on', 3000).catch(() => false)) === false) {
    console.log('      (Start not taken at the first click: clicking again)');
    if (!evalInApp('window.__gameMenu.open')) await menuButtonPress();
    await menuClick('menu-escort-start');
  }
  const started = await waitFor(
    'the convoy on, the guns in',
    () => {
      const s = escort();
      const e = enemy();
      const t = evalInApp('window.__drive.state()');
      const drawn = evalInApp('window.__escort.drawn()');
      return (
        s.phase === 'on' &&
        e.present.slice(0, 3).every(Boolean) &&
        fromRoad(t, 0) < 1 &&
        drawn.every((d) => d.visible && !d.wreck && d.z > start.z + 40) &&
        s
      );
    },
    10000,
  ).catch(() => escort());
  const briefing = await waitFor(
    'the briefing on the sign',
    () => /^Escort a convoy/.test(evalInApp('window.__escort.sign')) && evalInApp('window.__escort.sign'),
    5000,
  ).catch(() => evalInApp('window.__escort.sign'));
  check(
    'Missions → Escort a convoy → Start: the tank at the start with the guns in, four trucks waiting behind it, and the briefing on the sign',
    started.phase === 'on' && started.alive.every(Boolean) && /^Escort a convoy: four trucks to the farm/.test(briefing),
    `phase ${started.phase}, trucks ${started.d.map((d) => d.toFixed(0)).join('/')}, sign "${briefing}"`,
  );

  // Up the road, the trucks follow.
  const up = road(150);
  evalInApp(`(window.__drive.place(${up.x}, ${up.z}, ${up.heading}), true)`);
  const following = await waitFor(
    'the trucks to follow',
    () => {
      const s = escort();
      return s.d[0] > -30 && s.speed[0] > 0.5 && s;
    },
    12000,
  ).catch(() => escort());
  check(
    'With the tank up the road, the trucks follow it',
    following.d[0] > -30 && following.speed[0] > 0.5,
    `lead at ${following.d[0].toFixed(1)} m, ${following.speed[0].toFixed(1)} m/s`,
  );

  // The ambush: gun A on the trucks.
  await menuButtonPress();
  await menuClick('menu-escort-ambush');
  const ambush = await waitFor(
    `the convoy closed up behind the tank ${ambushD} m up the road`,
    () => {
      const s = escort();
      const t = evalInApp('window.__drive.state()');
      return s.phase === 'on' && fromRoad(t, ambushD) < 1 && Math.abs(s.d[0] - (ambushD - 50)) < 3 && enemy().guns[0].convoySpot >= 1 && s;
    },
    10000,
  ).catch(() => escort());
  check(
    `Missions → Escort a convoy → Ambush: the tank ${ambushD} m up the road, out of Long Wood, the convoy closed up behind it, gun A laid on it`,
    ambush.phase === 'on' && Math.abs(ambush.d[0] - (ambushD - 50)) < 3 && enemy().guns[0].convoySpot >= 1,
    `trucks ${ambush.d.map((d) => d.toFixed(0)).join('/')}, gun A ${JSON.stringify(enemy().guns[0])}`,
  );
  // Gun A fires on the trucks until one is hit (each shot its layer corrects).
  let lost = null;
  for (let shot = 0; shot < 12 && !lost; shot++) {
    evalInApp('(window.__escort.fireAt(0, 1), true)');
    lost = await waitFor(
      'a truck knocked out',
      () => {
        const s = escort();
        return s.alive.some((a) => !a) && s;
      },
      1500,
    ).catch(() => null);
  }
  const k = lost ? lost.alive.indexOf(false) : -1;
  const sign = await waitFor(
    'the truck lost on the sign',
    () => /knocked out by Gun A/.test(evalInApp('window.__escort.sign')) && evalInApp('window.__escort.sign'),
    4000,
  ).catch(() => evalInApp('window.__escort.sign'));
  const drawn = evalInApp('window.__escort.drawn()');
  check(
    'A truck gun A hits is knocked out: drawn as a wreck on the verge, the sign naming it and the gun, and no hit on the tank',
    k >= 0 &&
      drawn[k].wreck &&
      fromRoad(drawn[k], lost.d[k]) > 4 &&
      /^Truck \d knocked out by Gun A/.test(sign) &&
      evalInApp('window.__damage.state().hits') === 0 &&
      enemy().shots >= 0,
    `lost ${k}, drawn ${JSON.stringify(drawn[k] ?? null)}, sign "${sign}", tank hits ${evalInApp('window.__damage.state().hits')}`,
  );

  // At the farm: the trucks drive in, and the convoy is through.
  const farm = road(end + 100);
  evalInApp(`(window.__drive.place(${farm.x}, ${farm.z}, ${farm.heading}), window.__escort.closeUp(${end + 100}), true)`);
  const won = await waitFor(
    'the convoy through',
    () => {
      const s = escort();
      return s.phase === 'won' && s;
    },
    40000,
  ).catch(() => escort());
  const debrief = await waitFor(
    'the debrief on the sign',
    () => /^Convoy through/.test(evalInApp('window.__escort.sign')) && evalInApp('window.__escort.sign'),
    5000,
  ).catch(() => evalInApp('window.__escort.sign'));
  const shots = enemy().shots;
  await sleep(3000);
  check(
    'At the farm the trucks drive in: the convoy is through, the debrief on the sign, and the enemy holds its fire',
    won.phase === 'won' &&
      won.released &&
      /^Convoy through in \d+:\d\d: [234] of 4 trucks\. \d of \d enemies out/.test(debrief) &&
      enemy().shots === shots,
    `phase ${won.phase}, trucks ${won.d.map((d) => d.toFixed(0)).join('/')}, sign "${debrief}", "${evalInApp("window.__gameMenu.text('menu-escort-status')")}"`,
  );

  // The trucks through, seen from the road behind them (screenshot: the convoy in the farmyard).
  const behind = road(end - 140);
  evalInApp(`(window.__drive.place(${behind.x}, ${behind.z}, ${behind.heading}), true)`);
  await sleep(1500);
  iwsdk(['browser', 'screenshot', '--output-file', 'artifacts/xr-escort-through.png'], {});

  await menuButtonPress();
  await menuClick('menu-escort-stop');
  const stopped = await waitFor(
    'the convoy and the enemy gone',
    () => {
      const e = enemy();
      const s = escort();
      return !e.on && s.phase === 'off' && evalInApp('window.__escort.drawn()').every((d) => !d.visible) && s;
    },
    5000,
  ).catch(() => escort());
  check(
    'Missions → Escort a convoy → Stop takes the convoy and the enemy away',
    stopped.phase === 'off' && !enemy().on,
    `phase ${stopped.phase}, enemy on ${enemy().on}`,
  );
  await menuButtonPress();
}

/**
 * 6zd. Hold the hill (F5.9, docs/hold-the-hill.md): Missions → Hold the
 *      hill → Start goes to the hill ridge (its own map since F5.14,
 *      docs/hill-map.md) and puts the tank well back behind the ridge, mended,
 *      with nothing in yet and the briefing on the sign; Hull down parks it
 *      behind the crest, and halted there the commander's call says only
 *      the turret shows (screenshot from the gunner's sight line over the
 *      crest); the first wave comes (two tanks, seeing only the turret);
 *      knocking them out brings the second at once, and knocking those out
 *      wins, the debrief on the sign. Restarted, an attacker at the end of
 *      its route takes the hill. Stop takes the enemy away, and the step
 *      goes back to the training area.
 */
async function holdTheHill() {
  const hill = () => evalInApp('window.__hill.state()');
  const enemy = () => evalInApp('window.__enemy.state()');
  const attackers = () =>
    enemy()
      .guns.map((g, i) => ({ ...g, i }))
      .filter((g) => g.group === 'hill');
  // The step before may leave the menu open or closed: open it only if it is shut.
  const openMenu = async () => {
    if (!evalInApp('window.__gameMenu.open')) await menuButtonPress();
  };
  iwsdk(['xr', 'set-device-state'], {});
  evalInApp("(window.__damage.repair(), window.__seats.ask('gunner'), true)");
  await openMenu();
  await menuClick('menu-hill-start');
  // Hold the hill is on its own map (F5.14, docs/hill-map.md): Start goes there first, and starts once it is built.
  const onHill = await waitFor(
    'the hill ridge built',
    () => {
      const m = evalInApp('window.__map.state()');
      return m.id === 'hill' && m.drawn === 'hill' && m.phase === 'shown' && m;
    },
    240000,
    500,
  ).catch(() => evalInApp('window.__map.state()'));
  const started = await waitFor(
    'the hill on, nothing in yet',
    () => {
      const h = hill();
      const t = evalInApp('window.__drive.state()');
      return h.phase === 'on' && h.wave === 0 && attackers().every((g) => !g.present) && Math.abs(t.x) < 1 && Math.abs(t.z - 460) < 1 && h;
    },
    10000,
  ).catch(() => hill());
  check(
    'Missions → Hold the hill → Start goes to the hill ridge first: its four attackers and nothing else',
    onHill.id === 'hill' && onHill.phase === 'shown' && attackers().length === 4 && enemy().guns.length === 4,
    `map ${JSON.stringify(onHill)}, enemies ${enemy().guns.length}`,
  );
  const briefing = await waitFor(
    'the briefing on the sign',
    () => /^Hold the hill/.test(evalInApp('window.__hill.sign')) && evalInApp('window.__hill.sign'),
    5000,
  ).catch(() => evalInApp('window.__hill.sign'));
  check(
    'Missions → Hold the hill → Start: the tank well back behind the ridge with nothing in yet, and the briefing on the sign',
    started.phase === 'on' && started.wave === 0 && /^Hold the hill: take up a hull-down position/.test(briefing),
    `phase ${started.phase}, wave ${started.wave}, tank ${JSON.stringify(evalInApp('window.__drive.state()')).slice(0, 60)}, sign "${briefing}"`,
  );

  await openMenu();
  await menuClick('menu-hill-hulldown');
  const placed = await waitFor(
    'the tank hull down',
    () => {
      const h = hill();
      return h.view === 'hull-down' && h;
    },
    10000,
  ).catch(() => hill());
  check(
    'Missions → Hull down: halted behind the crest, the commander says only the turret shows',
    placed.view === 'hull-down' && evalInApp('window.__hill.view()') === 'hull-down',
    `view ${placed.view}, now ${evalInApp('window.__hill.view()')}`,
  );
  iwsdk(['browser', 'screenshot', '--output-file', 'artifacts/xr-hold-the-hill-hull-down.png'], {});

  // The first wave may have come already while the slow page took its screenshot.
  evalInApp('(window.__hill.state().wave === 0 && window.__hill.nextWave(), true)');
  // They come in behind the far ridge, out of sight: put each where it sees the crest (tank C over the fold, tank D down the open side).
  const entered = await waitFor(
    'the first wave entered',
    () => {
      const a = attackers();
      return a[0].present && a[1].present && a;
    },
    10000,
  ).catch(() => attackers());
  evalInApp(`(window.__enemy.place(${entered[0].i}, 720), window.__enemy.place(${entered[1].i}, 480), true)`);
  const first = await waitFor(
    'the first wave in',
    () => {
      const a = attackers();
      return a[0].present && a[1].present && !a[2].present && a.slice(0, 2).every((g) => g.view === 'turret') && a;
    },
    10000,
  ).catch(() => attackers());
  check(
    'The first wave comes: two tanks, each seeing only the turret over the crest',
    first[0].present &&
      first[1].present &&
      !first[2].present &&
      first[0].view === 'turret' &&
      first[1].view === 'turret' &&
      hill().wave === 1,
    first.map((g) => `${g.name} ${g.present ? g.view : 'out'}`).join(', '),
  );

  for (const g of first.slice(0, 2)) evalInApp(`(window.__enemy.kill(${g.i}), true)`);
  const second = await waitFor(
    'the second wave in',
    () => {
      const h = hill();
      const a = attackers();
      return h.wave === 2 && a[2].present && a[3].present && h;
    },
    8000,
  ).catch(() => hill());
  check(
    'Knocking the first wave out brings the second at once',
    second.wave === 2 && second.killed === 2,
    `wave ${second.wave}, killed ${second.killed}`,
  );
  for (const g of attackers().slice(2)) evalInApp(`(window.__enemy.kill(${g.i}), true)`);
  const won = await waitFor(
    'the hill held',
    () => {
      const h = hill();
      return h.phase === 'won' && h;
    },
    8000,
  ).catch(() => hill());
  const debrief = await waitFor(
    'the debrief on the sign',
    () => /^Hill held/.test(evalInApp('window.__hill.sign')) && evalInApp('window.__hill.sign'),
    5000,
  ).catch(() => evalInApp('window.__hill.sign'));
  check(
    'All four knocked out: the hill is held, the debrief on the sign',
    won.phase === 'won' && /^Hill held: all 4 tanks knocked out in \d+:\d\d\. 4 of 4 tanks out/.test(debrief),
    `phase ${won.phase}, sign "${debrief}"`,
  );

  // Again, and an attacker gets to the foot of the hill.
  evalInApp('(window.__hill.start(), true)');
  await waitFor('restarted', () => hill().phase === 'on', 8000).catch(() => null);
  evalInApp('(window.__hill.nextWave(), true)');
  const c = await waitFor(
    'the first wave in again',
    () => {
      const a = attackers();
      return a[0].present && a[0].alive && a[0];
    },
    8000,
  ).catch(() => attackers()[0]);
  evalInApp(`(window.__enemy.place(${c.i}, 10000), true)`);
  const lost = await waitFor(
    'the hill taken',
    () => {
      const h = hill();
      return h.phase === 'lost' && h;
    },
    8000,
  ).catch(() => hill());
  check(
    'An attacker at the foot of the hill takes it',
    lost.phase === 'lost' && lost.loss === 'overrun' && /^The enemy took the hill/.test(evalInApp('window.__hill.sign')),
    `phase ${lost.phase}, loss ${lost.loss}, sign "${evalInApp('window.__hill.sign')}"`,
  );

  await openMenu();
  await sleep(600);
  const line = await waitFor(
    "the menu's line",
    () => /^The enemy took the hill/.test(evalInApp("window.__gameMenu.text('menu-hill-status')")),
    5000,
  ).catch(() => false);
  check("The Missions tab's line gives the debrief", line !== false, `"${evalInApp("window.__gameMenu.text('menu-hill-status')")}"`);
  await menuClick('menu-hill-stop');
  const stopped = await waitFor(
    'the enemy gone',
    () => {
      const e = enemy();
      return !e.on && hill().phase === 'off' && e;
    },
    5000,
  ).catch(() => enemy());
  check(
    'Missions → Hold the hill → Stop takes the enemy away',
    !stopped.on && hill().phase === 'off',
    `on ${stopped.on}, phase ${hill().phase}`,
  );
  if (evalInApp('window.__gameMenu.open')) await menuButtonPress();
  // Back to the training area for the steps after.
  await toMap('training');
  evalInApp('(window.__damage.repair(), window.__drive.place(0, 0, 0), true)');
}

/**
 * 6zc. The mission (F5.10, docs/ambush.md). Missions → Ambush a column
 *      → Start on the training area goes to the ambush ground first
 *      (F5.15, docs/ambush-map.md: the column the only enemy there, its
 *      own road drawn) and puts the tank behind
 *      the ambush wall with the column in and the briefing; the column
 *      moved up the road is drawn there, the lead seeing only the turret
 *      over the wall (screenshot from the gunner's sight line); three
 *      knocked out and the last got away wins, the debrief on the sign.
 *      Stop takes the column away.
 */
/** Open the game menu in front of the player now: closed first if an earlier step left it open somewhere else. */
async function menuFreshOpen() {
  if (evalInApp('window.__gameMenu.open')) await menuButtonPress();
  await menuButtonPress();
}

async function theMissions() {
  const ambush = () => evalInApp('window.__ambush.state()');
  const enemy = () => evalInApp('window.__enemy.state()');
  const tank = () => evalInApp('window.__drive.state()');
  iwsdk(['xr', 'set-device-state'], {});
  evalInApp('(window.__damage.repair(), true)');

  await menuFreshOpen();
  const spot = evalInApp('window.__ambush.spot');
  const t0 = Date.now();
  await menuClick('menu-ambush-start');
  // The ambush ground (F5.15): its only enemies are the column's four, from index 0.
  const waiting = await waitFor(
    'the ambush ground built, the ambush on, the column in, the tank behind the wall',
    () => {
      const a = ambush();
      const e = enemy();
      const t = tank();
      const m = evalInApp('window.__map.state()');
      return (
        m.id === 'ambush' &&
        m.drawn === 'ambush' &&
        a.phase === 'on' &&
        e.present.length === 4 &&
        e.present.every(Boolean) &&
        Math.hypot(t.x - spot.x, t.z - spot.z) < 1 &&
        a
      );
    },
    240000,
    500,
  ).catch(() => ambush());
  const ground = evalInApp('window.__map.state()');
  console.log(`  (the ambush ground's switch took ${((Date.now() - t0) / 1000).toFixed(1)} s)`);
  check(
    'Missions → Ambush a column → Start goes to the ambush ground first, with its own road and the column its only enemy',
    ground.id === 'ambush' && !ground.repeats && waiting.phase === 'on' && evalInApp('window.__enemy.state()').present.length === 4,
    `map ${JSON.stringify(ground)}, phase ${waiting.phase}`,
  );
  const brief = await waitFor(
    'the ambush briefing',
    () => /^Ambush: a column/.test(evalInApp('window.__ambush.sign')) && evalInApp('window.__ambush.sign'),
    5000,
  ).catch(() => evalInApp('window.__ambush.sign'));
  check(
    'Missions → Ambush a column → Start: the tank behind the ambush wall, the column in, and the briefing on the sign',
    waiting.phase === 'on' && /^Ambush: a column is coming/.test(brief),
    `phase ${waiting.phase}, tank ${JSON.stringify([tank().x, tank().z])}, sign "${brief}"`,
  );

  // The column up the road, the lead 340 m along (north-east of the tank, about 300 m off): drawn there, seeing only the turret.
  evalInApp('(window.__enemy.placeColumn(340), window.__turret.aim(-13, 0), true)');
  const inView = await waitFor(
    'the column drawn on the road, the lead seeing the turret',
    () => {
      const e = enemy();
      const lead = e.guns[0];
      return lead.drawn && e.guns[1].drawn && lead.view === 'turret' && e;
    },
    10000,
  ).catch(() => enemy());
  await sleep(1500);
  iwsdk(['browser', 'screenshot', '--output-file', 'artifacts/xr-ambush-column.png'], {});
  check(
    'The column drawn on the road ahead, the lead tank seeing only the turret over the wall (hull down)',
    inView.guns[0].drawn && inView.guns[1].drawn && inView.guns[0].view === 'turret',
    `drawn ${inView.guns.map((g) => g.drawn).join('/')}, lead view ${inView.guns[0].view}, along ${inView.guns[0].along}`,
  );

  // Three knocked out, the last away off the road's end: won.
  evalInApp('(window.__enemy.kill(0), window.__enemy.kill(1), window.__enemy.kill(2), true)');
  await sleep(1000);
  evalInApp('(window.__enemy.placeColumn(1200), true)');
  const won = await waitFor(
    'the ambush won',
    () => {
      const a = ambush();
      return a.phase === 'won' && a;
    },
    10000,
  ).catch(() => ambush());
  const end = await waitFor(
    'the ambush debrief',
    () => /^Ambush won/.test(evalInApp('window.__ambush.sign')) && evalInApp('window.__ambush.sign'),
    5000,
  ).catch(() => evalInApp('window.__ambush.sign'));
  check(
    'Three of the column knocked out and the last got away: the ambush is won, the debrief on the sign',
    won.phase === 'won' && /^Ambush won: 3 of 4 knocked out\. 1 tank and 2 lorries out, 1 got away/.test(end),
    `phase ${won.phase}, sign "${end}", "${evalInApp("window.__gameMenu.text('menu-ambush-status')")}"`,
  );

  await menuFreshOpen();
  await menuClick('menu-ambush-stop');
  const stopped = await waitFor(
    'the column gone',
    () => {
      const e = enemy();
      return !e.on && ambush().phase === 'off' && e;
    },
    5000,
  ).catch(() => enemy());
  check(
    'Missions → Ambush a column → Stop takes the column away',
    !stopped.on && ambush().phase === 'off',
    `on ${stopped.on}, phase ${ambush().phase}`,
  );
  if (evalInApp('window.__gameMenu.open')) await menuButtonPress();
  // Back to the training area for the steps after.
  await toMap('training');
  evalInApp('(window.__damage.repair(), window.__turret.aim(0, 0), window.__drive.place(0, 0, 0), true)');
}

/**
 * 6q'. The biathlon replay (docs/biathlon-replay.md): Practice → Replay →
 *      Sample race makes the crewmate's race and opens its replay: a
 *      screen over a panel of each lap's obstacles, the mistakes made on
 *      purpose marked (box 1 on lap 1, the slalom on lap 2). Mistake >
 *      skips to the miss in box 1, where the crew's eye looks through the
 *      gunsight; a ray press on lap 2's Slalom skips there; each view films
 *      from its own place (screenshots of the screen); Y shuts it.
 */
async function theSampleReplay() {
  const state = () => evalInApp('window.__replay.state()');
  iwsdk(['xr', 'set-device-state'], {});
  const eye = evalInApp('window.__seats.eye(window.__seats.mine)');
  iwsdk(['xr', 'set-transform'], { device: 'headset', position: toOrigin(eye) });
  // The step before can leave the menu open: a press would shut it.
  if (!evalInApp('window.__gameMenu.open')) await menuButtonPress();
  await menuClick('menu-replay-sample');
  const opened = await waitFor(
    'the sample race made and its replay open',
    () => {
      const r = state();
      return r.open && r.screen && r.panel && r.sampleSamples > 0 && r.frames > 2 && r;
    },
    180000,
  ).catch(() => state());
  const laps = [1, 2, 3].map((lap) =>
    (opened.chapters ?? [])
      .filter((c) => c.lap === lap)
      .map((c) => c.label)
      .join(' '),
  );
  check(
    "Practice → Replay → Sample race opens the crewmate's race on a screen over a panel of each lap's obstacles, its mistakes marked",
    opened.open &&
      opened.screen &&
      laps[0] === 'Start Hill Woods Slalom Ford Bridge Mud Box 1 ! Loop' &&
      laps[1] === 'Hill Woods Slalom !2 Ford Bridge Mud Box 2' &&
      laps[2] === 'Hill Woods Slalom Ford Bridge Mud Finish',
    laps.join(' | '),
  );
  evalInApp("(window.__replay.press('replay-mistake'), window.__replay.view('crew'), true)");
  const box = await waitFor(
    'box 1, through the gunsight',
    () => {
      const r = state();
      const c = r.chapters[r.chapter];
      return c?.kind === 'box1' && r.sighting && r;
    },
    15000,
  ).catch(() => state());
  // Through the gunsight once the tank stands in the box.
  if (!box.sighting) evalInApp(`window.__replay.seek(${(box.chapters.find((c) => c.kind === 'box1')?.enter ?? 0) + 8})`);
  await sleep(Math.max(1500, 4 * slowestFrameMs()));
  iwsdk(['browser', 'screenshot', '--output-file', 'artifacts/xr-replay-gunsight.png'], {});
  const slalom = box.chapters.findIndex((c) => c.kind === 'slalom' && c.lap === 2);
  const button = box.chapters.filter((c) => c.lap === 2).findIndex((c) => c.kind === 'slalom');
  await rayClick(elementPosition('replay-panel', `replay-chap-1-${button}`), panelYaw('replay-panel'));
  const there = await waitFor(
    "lap 2's slalom",
    () => {
      const r = state();
      return r.chapter === slalom && r;
    },
    10000,
  ).catch(() => state());
  check(
    "Mistake > skips to the miss in box 1, where the crew's eye looks through the gunsight; a ray press on lap 2's Slalom skips there",
    box.chapters[box.chapter]?.kind === 'box1' && box.sighting && there.chapter === slalom && /^Lap 2 - Slalom - /.test(there.clock),
    `${box.chapters[box.chapter]?.label} (sight ${box.sighting}), then "${there.clock}"`,
  );
  const cameras = {};
  for (const view of ['chase', 'overhead', 'trackside', 'crew']) {
    evalInApp(`(window.__replay.view('${view}'), true)`);
    const frames = state().frames;
    await waitFor(`the ${view} view filmed`, () => state().frames > frames + 2, 15000).catch(() => null);
    cameras[view] = evalInApp('window.__replay.camera()');
    iwsdk(['browser', 'screenshot', '--output-file', `artifacts/xr-replay-${view}.png`], {});
  }
  // Each view's camera from the tank (the shot's place against where it looks), m.
  const above = (c) => c[4] - c[7];
  const away = (c) => Math.hypot(c[3] - c[6], c[5] - c[8]);
  check(
    'Each replay view films from its own place: chase behind and above, overhead straight down, trackside beside the track, the crew’s eye from the tank',
    above(cameras.chase) > 2 &&
      away(cameras.chase) > 10 &&
      above(cameras.overhead) > 40 &&
      away(cameras.overhead) < 0.01 &&
      away(cameras.trackside) > 5,
    Object.entries(cameras)
      .map(([v, c]) => `${v} ${above(c).toFixed(1)} up ${away(c).toFixed(1)} out`)
      .join(', '),
  );
  evalInApp('(window.__startScreen.y(), true)');
  const shut = await waitFor(
    'the replay shut',
    () => {
      const r = state();
      return !r.open && !r.panel && !r.screen && r;
    },
    8000,
  ).catch(() => state());
  check(
    'Y shuts the replay',
    !shut.open && !shut.panel && !shut.screen,
    JSON.stringify({ open: shut.open, panel: shut.panel, screen: shut.screen }),
  );
  evalInApp("(window.__replay.view('chase'), true)");
}

/**
 * 6q. The biathlon course (F5.3a): Practice → Biathlon → Course puts a
 *     solo player in the driver's seat parked short of the start line
 *     (screenshot from the driver's eyes); moving the tank up the course a
 *     few metres a frame crosses the start line (Lap 1: go! on the sign)
 *     and the first two gates, which the menu's line counts; Line 1 puts
 *     the player in the gunner's seat halted in firing box 1 with the
 *     engine running, and a shell laid on a line 1 board hits it.
 */
async function theBiathlonCourse() {
  const course = () => evalInApp('window.__course.state()');
  const tank = () => evalInApp('window.__drive.state()');
  iwsdk(['xr', 'set-device-state'], {});
  const layout = evalInApp('window.__course.layout()');
  check(
    'The course is one country loop of about 1.2 km with 10 gates, 2 firing boxes, 6 boards and a penalty loop of about 150 m',
    layout.length > 1150 &&
      layout.length < 1300 &&
      layout.gates.length === 10 &&
      layout.boxes.length === 2 &&
      layout.boards.length === 6 &&
      layout.penalty > 140 &&
      layout.penalty < 170,
    `${Math.round(layout.length)} m, ${layout.gates.length} gates, ${layout.boxes.length} boxes, ${layout.boards.length} boards, penalty loop ${Math.round(layout.penalty)} m`,
  );

  await menuButtonPress();
  await menuClick('menu-course-go');
  const parked = await waitFor(
    'the tank parked on the course',
    () => {
      const t = tank();
      return Math.abs(t.x - 37) < 0.5 && Math.abs(t.z) < 0.5 && evalInApp('window.__seats.mine') === 'driver' && t;
    },
    8000,
  ).catch(() => tank());
  await sleep(500);
  const before = course();
  iwsdk(['browser', 'screenshot', '--output-file', 'artifacts/xr-course.png'], {});
  check(
    'Practice → Biathlon → Course seats a solo player as driver, parked on the course short of the start line, no lap started',
    Math.abs(parked.x - 37) < 0.5 &&
      Math.abs(parked.z) < 0.5 &&
      Math.abs(parked.heading + Math.PI / 2) < 0.01 &&
      !before.started &&
      before.laps === 0 &&
      evalInApp('window.__seats.mine') === 'driver' &&
      /^Cross the start line/.test(before.line),
    `tank at ${parked.x.toFixed(1)}, ${parked.z.toFixed(1)}, seat ${evalInApp('window.__seats.mine')}, "${before.line}"`,
  );

  // Up the course a few metres a frame (each move short of a jump), across the start line and past gates 1 and 2.
  const hop = async (s) => {
    const p = evalInApp(`window.__course.pointAt(${s})`);
    const frames = evalInApp('window.__course.frames');
    evalInApp(`(window.__drive.place(${p.x}, ${p.z}, ${p.heading}), true)`);
    await waitFor('a frame after the move', () => evalInApp('window.__course.frames') >= frames + 2, 10000).catch(() => null);
  };
  await hop(-3);
  await hop(5);
  const started = course();
  const sign = evalInApp('window.__course.sign');
  check(
    'Crossing the start line starts lap 1, with a sign saying so',
    started.started && started.laps === 0 && started.note === 'Lap 1: go!' && sign === 'Lap 1: go!',
    `started ${started.started}, note "${started.note}", sign "${sign}"`,
  );
  // Gate 2 is on Long Hill's crest, about 200 m round (F5.18).
  for (let s = 15; s <= 220; s += 10) await hop(s);
  await menuButtonPress();
  const line = await waitFor(
    "the menu's course line",
    () => {
      const text = evalInApp("window.__gameMenu.text('menu-course-status')");
      return /gates 2 of 9/.test(text) && text;
    },
    5000,
  ).catch(() => evalInApp("window.__gameMenu.text('menu-course-status')"));
  check(
    "Driving on past gates 1 and 2 counts them, and the menu's Biathlon line says so",
    /^Lap 1 \d+:\d\d\.\d: gates 2 of 9/.test(line),
    `"${line}"`,
  );

  // Line 1: the gunner's seat, halted in box 1, the engine running for the power traverse.
  await menuClick('menu-course-line-0');
  const inBox = await waitFor(
    'halted in firing box 1',
    () => {
      const c = course();
      return c.box === 0 && c.halted && evalInApp('window.__seats.mine') === 'gunner' && c;
    },
    8000,
  ).catch(() => course());
  const engine = tank();
  check(
    'Practice → Biathlon → Line 1 seats a solo player as gunner, halted in firing box 1 with the engine running; the progress starts again',
    inBox.box === 0 && inBox.halted && !inBox.started && engine.running && evalInApp('window.__seats.mine') === 'gunner',
    `box ${inBox.box + 1}, halted ${inBox.halted}, started ${inBox.started}, engine ${engine.running ? 'running' : 'off'}, seat ${evalInApp('window.__seats.mine')}`,
  );
  // Line practice (docs/biathlon-signs.md): with no race on, the line's board flags show as in one.
  const practiceBefore = evalInApp('window.__rangeRun.boardFlags()');
  // The line 1 left board: the first of the biathlon ground's targets, which has no range targets (F5.13).
  const board = evalInApp('window.__firing.boardFirst');
  evalInApp(`(window.__firing.aimAt(${board}), true)`);
  const predicted = await waitFor(
    'the gun laid on the line 1 left board',
    () => {
      const p = evalInApp('window.__firing.predict()');
      return p.target === board && p;
    },
    8000,
  ).catch(() => evalInApp('window.__firing.predict()'));
  await sleep(400);
  iwsdk(['browser', 'screenshot', '--output-file', 'artifacts/xr-course-line.png'], {});
  const shots = evalInApp('window.__firing.records().length');
  evalInApp('(window.__firing.fire(), true)');
  const shot = await waitFor(
    'the shot at the board to land',
    () => {
      const r = evalInApp('window.__firing.records()');
      return r.length === shots + 1 && evalInApp('window.__firing.flying()') === 0 && r.at(-1);
    },
    5000,
  ).catch(() => evalInApp('window.__firing.records()').at(-1));
  check(
    "A shell laid on a line 1 board from firing box 1 (its lane at 3 o'clock) hits it, the course's boards being among the gun's targets",
    predicted.target === board &&
      shot?.kind === 'target' &&
      shot.target === board &&
      shot.line === 'Hit: the line 1 left board' &&
      evalInApp('window.__firing.hits()')[board] >= 1,
    `would: ${predicted.line}; shot: ${shot?.line}`,
  );
  const practiceAfter = await waitFor(
    'the line 1 practice flags to move on',
    () => {
      const f = evalInApp('window.__rangeRun.boardFlags()');
      return f[0] === 'hit' && f[1] === 'aim' && f;
    },
    5000,
  ).catch(() => evalInApp('window.__rangeRun.boardFlags()'));
  check(
    'Line 1 practice flags the left board yellow before the shot, then green with the middle one yellow',
    practiceBefore.join() === 'aim,none,none,none,none,none' &&
      practiceAfter.join() === 'hit,aim,none,none,none,none' &&
      evalInApp('window.__rangeRun.state().mode') === 'line',
    `before ${practiceBefore.join()}; after ${practiceAfter.join()}; "${evalInApp('window.__rangeRun.state().line')}"`,
  );
  // Only the black disc counts: laid on the white at the corner of the old square hit box, a miss.
  const fireOnce = async (what) => {
    const n = evalInApp('window.__firing.records().length');
    evalInApp('(window.__firing.fire(), true)');
    return waitFor(
      what,
      () => {
        const r = evalInApp('window.__firing.records()');
        return r.length === n + 1 && evalInApp('window.__firing.flying()') === 0 && r.at(-1);
      },
      5000,
    ).catch(() => evalInApp('window.__firing.records()').at(-1));
  };
  evalInApp(`(window.__firing.aimAt(${board}, 'ap', 0.55, 0.55), true)`);
  await sleep(300);
  const white = await fireOnce('the shot at the white to land');
  // Called where it passed the board, in words (docs/biathlon-race.md, "Calling a miss"): not "150 m over", where it landed far behind.
  check(
    "A shell through the board's white, outside its black disc, misses it, called where it passed the board with no numbers",
    white?.kind !== 'target' && white?.line === 'Miss the line 1 left board: just high, just right',
    `shot: ${white?.line}`,
  );
  check(
    'The commander calls the miss as it lands: "Missed! Just high!", "Just right!"',
    evalInApp('window.__firing.missCall()') === 'missed-just-high just-right',
    `call: ${evalInApp('window.__firing.missCall()')}`,
  );
  // The gun's scatter (on for this check): two rounds on one lay land apart, both close to it.
  evalInApp(`(window.__firing.scatter(true), window.__firing.aimAt(${board}), true)`);
  await sleep(300);
  const first = await fireOnce('the first scattered shot');
  const second = await fireOnce('the second scattered shot');
  evalInApp('(window.__firing.scatter(false), true)');
  const apart =
    first && second
      ? Math.hypot(first.point[0] - second.point[0], first.point[1] - second.point[1], first.point[2] - second.point[2])
      : NaN;
  check(
    "With the gun's scatter on, two rounds laid alike on a board 400 m off land apart, within a metre or so of each other",
    apart > 0.002 && apart < 1.5,
    `${apart.toFixed(3)} m apart: ${first?.line}; ${second?.line}`,
  );
  await menuButtonPress();
  evalInApp("(window.__drive.reset(), window.__turret.forward(), window.__seats.ask('driver'), true)");
  iwsdk(['xr', 'set-device-state'], {});
}

/**
 * 6n. The driver's turret position dial (F2.3): Practice → Lay the gun →
 *     To 3 o'clock puts the player in the driver's seat and the turret
 *     turns itself there, the dial's pointer turning with it; it stops at
 *     3 o'clock and the dial reads 3 (screenshot from the driver's eyes);
 *     Forward brings both back to 12.
 */
async function theTurretDial() {
  const dial = () => evalInApp('window.__turretDial.state()');
  iwsdk(['xr', 'set-device-state'], {});
  evalInApp('(window.__turret.set(null), window.__turret.forward(), true)');
  await sleep(300);
  await menuButtonPress();
  await practice('turretToThree');
  const turning = await waitFor(
    'the turret turning by itself',
    () => {
      const s = dial();
      return s.traversing && s.turretDeg < -5 && s;
    },
    8000,
  ).catch(() => dial());
  const seated = evalInApp('({ seat: window.__seats.mine, sign: window.__turret.sign })');
  check(
    "Practice → Lay the gun → To 3 o'clock puts the player in the driver's seat, and the turret turns by itself with the dial's pointer on it",
    seated.seat === 'driver' &&
      turning.traversing &&
      turning.turretDeg < -5 &&
      Math.abs(turning.pointerDeg - turning.turretDeg) < 1 &&
      seated.sign.startsWith('Turret to 3'),
    `seat ${seated.seat}, turret ${turning.turretDeg.toFixed(1)}°, pointer ${turning.pointerDeg.toFixed(1)}°, sign "${seated.sign}"`,
  );
  const there = await waitFor(
    "the turret at 3 o'clock",
    () => {
      const s = dial();
      return !s.traversing && s.hour === 3 && s;
    },
    20000,
  ).catch(() => dial());
  check(
    "The turret stops at 3 o'clock and the driver's dial reads 3, its pointer to the right",
    !there.traversing && there.hour === 3 && Math.abs(there.turretDeg + 90) < 0.1 && Math.abs(there.pointerDeg + 90) < 0.1,
    `turret ${there.turretDeg.toFixed(2)}°, pointer ${there.pointerDeg.toFixed(2)}°, reads ${there.hour} o'clock`,
  );
  const eye = evalInApp('window.__seats.eye("driver")');
  const at = evalInApp('window.__turretDial.at');
  iwsdk(['xr', 'set-transform'], { device: 'headset', position: toOrigin(eye) });
  iwsdk(['xr', 'look-at'], { device: 'headset', target: toOrigin([(eye[0] + at[0]) / 2, at[1], at[2]]) });
  await sleep(300);
  iwsdk(['browser', 'screenshot', '--output-file', 'artifacts/xr-turret-dial.png'], {});
  iwsdk(['xr', 'set-device-state'], {});
  await menuButtonPress();
  await practice('turretForward');
  await menuButtonPress();
  const home = await waitFor(
    'the turret forward',
    () => {
      const s = dial();
      return s.hour === 12 && Math.abs(s.pointerDeg) < 0.1 && s;
    },
    8000,
  ).catch(() => dial());
  check(
    'Practice → Lay the gun → Forward brings the turret back and the dial reads 12',
    home.hour === 12 && Math.abs(home.pointerDeg) < 0.1,
    `turret ${home.turretDeg.toFixed(2)}°, pointer ${home.pointerDeg.toFixed(2)}°`,
  );
}

/**
 * 6p. The firing lamp (F2.5): Practice → Ready to fire → Driver's lamp puts
 *     the player in the driver's seat with the gun laid and loaded, and the
 *     lamp on the slit's frame lights at once (screenshot from the driver's
 *     eyes); the pretend gunner fires about 3 s later, the lamp flashes and
 *     goes dark with the breech open. Then, as gunner, the repeater right of
 *     the gunsight (screenshot), and a hand on the power grip seen as the
 *     gunner's hand on a trigger, which with the breech open leaves it dark.
 */
async function theFiringLamp() {
  const lamp = () => evalInApp('window.__firingLamp.state()');
  iwsdk(['xr', 'set-device-state'], {});
  evalInApp('(window.__turret.set(null), window.__turret.forward(), true)');
  await sleep(300);
  await menuButtonPress();
  await practice('driversLamp');
  const lit = await waitFor(
    'the firing lamp lit',
    () => {
      const s = lamp();
      return s.look === 'lit' && s;
    },
    15000,
  ).catch(() => lamp());
  const litAt = Date.now();
  const seated = evalInApp('({ seat: window.__seats.mine, sign: window.__turret.sign })');
  check(
    "Practice → Ready to fire → Driver's lamp seats the player as driver with the gun loaded, and the firing lamp lights at once",
    seated.seat === 'driver' && lit.look === 'lit' && lit.loaded && lit.practice && lit.practiceFire && seated.sign.startsWith('Gun ready'),
    `seat ${seated.seat}, lamp ${JSON.stringify(lit)}, sign "${seated.sign}"`,
  );
  const eye = evalInApp('window.__seats.eye("driver")');
  const at = evalInApp('window.__firingLamp.at()');
  iwsdk(['xr', 'set-transform'], { device: 'headset', position: toOrigin(eye) });
  iwsdk(['xr', 'look-at'], { device: 'headset', target: toOrigin([at.driver[0], (eye[1] + at.driver[1]) / 2, at.driver[2]]) });
  await sleep(300);
  if (lamp().look === 'lit') iwsdk(['browser', 'screenshot', '--output-file', 'artifacts/xr-firing-lamp.png'], {});
  const fired = await waitFor(
    'the pretend gunner to fire and the lamp to flash',
    () => {
      const s = lamp();
      return s.flashes > lit.flashes && s;
    },
    15000,
  ).catch(() => null);
  const firedAfter = (Date.now() - litAt) / 1000;
  // Past the whole flash sequence, not in the dark gap between two flashes (each lasts several frames on a slow runner).
  const dark = await waitFor(
    'the lamp dark after its flashes',
    () => {
      const s = lamp();
      return !s.flashing && s.look === 'dark' && !s.loaded && s;
    },
    8000,
  ).catch(() => lamp());
  check(
    'Alone, the pretend gunner fires: the lamp flashes at the shot, then goes dark with the breech open',
    fired !== null && firedAfter > 2 && !dark.practiceFire && !dark.flashing && dark.look === 'dark' && !dark.loaded && !dark.practice,
    `${fired ? `fired ${firedAfter.toFixed(1)} s after the lamp lit` : 'never fired'}, then ${JSON.stringify(dark)}`,
  );

  evalInApp("(window.__seats.ask('gunner'), window.__firingLamp.holdGrip(true), true)");
  const gripped = await waitFor(
    "the gunner's hand on the power grip",
    () => {
      const s = lamp();
      return s.handOnTrigger && s;
    },
    10000,
  ).catch(() => lamp());
  const gunnerEye = evalInApp('window.__seats.eye("gunner")');
  const repeater = evalInApp('window.__firingLamp.at().gunner');
  iwsdk(['xr', 'set-transform'], { device: 'headset', position: toOrigin(gunnerEye) });
  iwsdk(['xr', 'look-at'], { device: 'headset', target: toOrigin(repeater) });
  await sleep(300);
  iwsdk(['browser', 'screenshot', '--output-file', 'artifacts/xr-firing-lamp-repeater.png'], {});
  evalInApp('(window.__firingLamp.holdGrip(false), true)');
  const letGo = await waitFor(
    'the hand off the grip',
    () => {
      const s = lamp();
      return !s.handOnTrigger && s;
    },
    10000,
  ).catch(() => lamp());
  check(
    "A gunner's hand on the power grip counts as a hand on the trigger, but with the breech open the lamp stays dark",
    gripped.handOnTrigger && gripped.look === 'dark' && !gripped.ready && !letGo.handOnTrigger,
    `holding ${JSON.stringify(gripped)}, let go ${JSON.stringify(letGo)}`,
  );
  iwsdk(['xr', 'set-device-state'], {});
}

/**
 * 6ze. The compasses (F2.9, docs/compass.md): both read 000 with the tank
 *      facing north; turned east, the driver's gyro card shows 090 on its
 *      lubber line; the turret at 9 o'clock brings the gunner's (turning
 *      with the turret) back to 000. Practice → Drive the tank → Steer a
 *      course seats the player as driver with an order on the board and a
 *      sign; the right hand turns the course crank a quarter clockwise and
 *      the course card goes round 22.5° (screenshot from the driver's
 *      eyes); driving on the ordered course for 3 s finishes the drill. A
 *      screenshot of the gunner's from the gunner's eyes.
 */
async function theCompasses() {
  const state = () => evalInApp('window.__compass.state()');
  const squeeze = (value) => iwsdk(['xr', 'set-gamepad-state'], { device: 'controller-right', buttons: [{ index: SQUEEZE, value }] });
  iwsdk(['xr', 'set-device-state'], {});
  evalInApp('(window.__turret.set(null), window.__turret.forward(), window.__drive.set(null), window.__drive.place(0, 0, 0), true)');
  const north = await waitFor(
    'both compasses on 000',
    () => {
      const s = state();
      return s.driver.reads === '000' && s.gunner.reads === '000' && s;
    },
    8000,
  ).catch(() => state());
  evalInApp('(window.__drive.place(0, 0, -Math.PI / 2), true)');
  // Wait for the card too: the bearing is read from the tank at once, the card only moves on the next frame.
  const east = await waitFor(
    "the driver's compass on 090",
    () => {
      const s = state();
      return s.driver.reads === '090' && Math.abs(s.driver.gyroDeg - 90) < 0.5 && s;
    },
    8000,
  ).catch(() => state());
  check(
    "Both compasses read 000 facing north, and turned east the driver's gyro card slides round to show 090 on its lubber line",
    north.driver.reads === '000' && north.gunner.reads === '000' && east.driver.reads === '090' && Math.abs(east.driver.gyroDeg - 90) < 0.5,
    `north: driver ${north.driver.reads}, gunner ${north.gunner.reads}; east: driver ${east.driver.reads}, gyro card at ${east.driver.gyroDeg.toFixed(1)}°`,
  );
  evalInApp('(window.__turretDial.toHour(9), true)');
  const left = await waitFor(
    "the gun at 9 o'clock",
    () => {
      const s = state();
      return s.gunner.reads === '000' && Math.abs(((s.gunner.gyroDeg + 180) % 360) - 180) < 0.5 && s;
    },
    20000,
  ).catch(() => state());
  const gyroOff = Math.abs(((left.gunner.gyroDeg + 180) % 360) - 180);
  check(
    "With the hull east and the turret at 9 o'clock the gunner's compass, turning with the turret, reads the gun's 000",
    left.gunner.reads === '000' && Math.round(left.gunner.hull) === 90 && gyroOff < 0.5,
    `gunner ${left.gunner.reads}, gyro card at ${left.gunner.gyroDeg.toFixed(1)}°, hull ${left.gunner.hull}`,
  );
  const gunnerEye = evalInApp('window.__seats.eye("gunner")');
  const gunnerAt = evalInApp('window.__compass.at().gunner');
  evalInApp("(window.__seats.ask('gunner'), true)");
  await sleep(500);
  iwsdk(['xr', 'set-transform'], { device: 'headset', position: toOrigin(gunnerEye) });
  iwsdk(['xr', 'look-at'], { device: 'headset', target: toOrigin(gunnerAt) });
  await sleep(300);
  iwsdk(['browser', 'screenshot', '--output-file', 'artifacts/xr-compass-gunner.png'], {});
  iwsdk(['xr', 'set-device-state'], {});
  evalInApp('(window.__turret.forward(), window.__compass.setCourse(0), true)');

  // The drill: an order on the board and a sign, in the driver's seat.
  await menuButtonPress();
  await practice('steerACourse');
  const ordered = await waitFor(
    'the course order',
    () => {
      const s = state();
      return s.drill && s.lastSign && s;
    },
    8000,
  ).catch(() => state());
  const seat = evalInApp('window.__seats.mine');
  const board = JSON.stringify(evalInApp('window.__crewBoard.text().calls'));
  check(
    'Practice → Drive the tank → Steer a course seats the player as driver, with the order on the board and a sign',
    seat === 'driver' &&
      ordered.drill !== null &&
      board.includes(`steer ${String(ordered.drill?.course ?? -1).padStart(3, '0')}`) &&
      ordered.lastSign.startsWith('Steer'),
    `seat ${seat}, drill ${JSON.stringify(ordered.drill)}, sign "${ordered.sign}"`,
  );

  // The course crank: the right hand on its knob, a quarter turn clockwise.
  let fistOffset = [0, 0, 0];
  const near = evalInApp('window.__compass.knob(0)').map((v, i) => v + (i === 2 ? 0.1 : 0));
  iwsdk(['xr', 'set-transform'], { device: 'controller-right', position: toOrigin(near) });
  await sleep(400);
  const fist = evalInApp(`(() => {
    const w = window.__debug.world;
    const space = w.player.gripSpaces.right;
    space.updateWorldMatrix(true, false);
    const q = space.getWorldQuaternion(w.player.quaternion.clone());
    return w.player.position.clone().set(0.016, -0.019, 0.011).applyQuaternion(q)
      .add(space.getWorldPosition(w.player.position.clone())).toArray();
  })()`);
  fistOffset = fist.map((v, i) => v - near[i]);
  const handTo = (p, duration = 0.4) =>
    iwsdk(['xr', 'animate-to'], {
      device: 'controller-right',
      position: toOrigin([p[0] - fistOffset[0], p[1] - fistOffset[1], p[2] - fistOffset[2]]),
      duration,
    });
  const start = state().crankDeg;
  const knob = (deg) => evalInApp(`window.__compass.knob(${deg})`);
  handTo(knob(start));
  await sleep(600);
  squeeze(1);
  const held = await waitFor(
    'a hand on the course crank',
    () => {
      const s = state();
      return s.held && s;
    },
    3000,
    100,
  ).catch(() => state());
  check('Squeezing at the course crank beside the compass takes hold of it', held.held === true, `held ${held.held}`);
  for (let deg = -15; deg >= -90; deg -= 15) {
    handTo(knob(start + deg), 0.25);
    await sleep(450);
  }
  const set = await waitFor(
    'the course card at 022',
    () => {
      const s = state();
      return Math.abs(s.driver.course - 22.5) < 3 && s;
    },
    6000,
  ).catch(() => state());
  squeeze(0);
  const eye = evalInApp('window.__seats.eye("driver")');
  const at = evalInApp('window.__compass.at().driver');
  iwsdk(['xr', 'set-transform'], { device: 'headset', position: toOrigin(eye) });
  iwsdk(['xr', 'look-at'], { device: 'headset', target: toOrigin(at) });
  await sleep(300);
  iwsdk(['browser', 'screenshot', '--output-file', 'artifacts/xr-compass-driver.png'], {});
  check(
    'A quarter turn of the crank clockwise slides the course card round 22.5°, the gyro card staying put',
    Math.abs(set.driver.course - 22.5) < 3 &&
      Math.abs(set.driver.courseDeg - set.driver.course) < 0.5 &&
      Math.abs(set.driver.gyroDeg - set.driver.bearing) < 0.5,
    `course ${set.driver.course.toFixed(1)}°, crank ${(set.crankDeg - start).toFixed(0)}°, course card at ${set.driver.courseDeg.toFixed(1)}°, gyro card at ${set.driver.gyroDeg.toFixed(1)}° (reads ${set.driver.reads})`,
  );
  iwsdk(['xr', 'set-device-state'], {});

  // On course for 3 s, moving: the drill is done.
  const course = ordered.drill?.course ?? 90;
  evalInApp(
    `(window.__drive.place(0, 0, ${-course} * Math.PI / 180), window.__drive.engine('start'), window.__drive.set({ left: 0.6, right: 0.6 }), true)`,
  );
  const done = await waitFor(
    'the drill done',
    () => {
      const s = state();
      return s.drill?.done && s;
    },
    30000,
  ).catch(() => state());
  const boardAfter = JSON.stringify(evalInApp('window.__crewBoard.text().calls'));
  check(
    `Driving on ${String(course).padStart(3, '0')} for 3 s finishes the drill, "On course" on the board`,
    done.drill?.done === true && boardAfter.includes('On course'),
    `drill ${JSON.stringify(done.drill)}, reads ${done.driver.reads}`,
  );
  evalInApp(
    '(window.__drive.set(null), window.__drive.place(0, 0, 0), window.__drive.engine("stop"), window.__compass.setCourse(0), true)',
  );
}

/**
 * 6zf. The map case (F2.10, docs/map-case.md): Practice → Commander → Read
 *      the map seats the player as gunner with a sign; the case hangs on its
 *      clips on the turret's right wall (screenshot from the gunner's eyes);
 *      the right hand squeezes at it and takes it; brought up in front of
 *      the eyes as a relaxed hand holds it, it faces them (screenshot); a
 *      twist of the wrist turns it with the hand; let go, it springs back to
 *      its clips.
 */
async function theMapCase() {
  const state = () => evalInApp('window.__mapCase.state()');
  const squeeze = (value) => iwsdk(['xr', 'set-gamepad-state'], { device: 'controller-right', buttons: [{ index: SQUEEZE, value }] });
  iwsdk(['xr', 'set-device-state'], {});
  evalInApp('(window.__turret.set(null), window.__turret.forward(), window.__drive.set(null), window.__drive.place(0, 0, 0), true)');
  await menuButtonPress();
  await menuClick('menu-map');
  const told = await waitFor(
    'the map sign',
    () => {
      const s = state();
      return s.lastSign.startsWith('Read the map') && s;
    },
    8000,
  ).catch(() => state());
  const seat = evalInApp('window.__seats.mine');
  check(
    'Practice → Commander → Read the map seats the player as gunner, the case on its clips and a sign saying where it hangs',
    seat === 'gunner' && told.clipped && told.holder === null && told.lastSign.includes('to your right, over the shells'),
    `seat ${seat}, ${JSON.stringify(told)}`,
  );
  const eye = evalInApp('window.__seats.eye("gunner")');
  iwsdk(['xr', 'set-transform'], { device: 'headset', position: toOrigin(eye) });
  iwsdk(['xr', 'look-at'], { device: 'headset', target: toOrigin(evalInApp('window.__mapCase.at()')) });
  await sleep(300);
  iwsdk(['browser', 'screenshot', '--output-file', 'artifacts/xr-map-case-wall.png'], {});

  // The right hand to 3 cm in front of its face, then a squeeze.
  const near = evalInApp('window.__mapCase.at(0.03)');
  iwsdk(['xr', 'set-transform'], { device: 'controller-right', position: toOrigin(near) });
  await sleep(400);
  const fist = evalInApp(`(() => {
    const w = window.__debug.world;
    const space = w.player.gripSpaces.right;
    space.updateWorldMatrix(true, false);
    const q = space.getWorldQuaternion(w.player.quaternion.clone());
    return w.player.position.clone().set(0.016, -0.019, 0.011).applyQuaternion(q)
      .add(space.getWorldPosition(w.player.position.clone())).toArray();
  })()`);
  const fistOffset = fist.map((v, i) => v - near[i]);
  const handTo = (p, duration = 0.4) =>
    iwsdk(['xr', 'animate-to'], {
      device: 'controller-right',
      position: toOrigin([p[0] - fistOffset[0], p[1] - fistOffset[1], p[2] - fistOffset[2]]),
      duration,
    });
  handTo(near);
  await sleep(600);
  squeeze(1);
  const taken = await waitFor(
    'the case in the right hand',
    () => {
      const s = state();
      return s.holder === 'right' && s;
    },
    3000,
    100,
  ).catch(() => state());
  check('Squeezing at the map case takes it into the right hand', taken.holder === 'right', JSON.stringify(taken));

  // Up in front of the eyes as a relaxed hand holds it (John, 2026-12-04: the map keeps its angle to the hand).
  // relaxedGrip() gives the grip space's pose; the emulated controller's grip space sits at a fixed offset from the
  // device's own pose, so measure that offset with the device unturned, then set the device so its grip lands there.
  const relaxed = evalInApp(`window.__mapCase.relaxedGrip(${JSON.stringify(eye)})`);
  const probe = toOrigin(relaxed.position);
  iwsdk(['xr', 'set-transform'], { device: 'controller-right', position: probe, orientation: { x: 0, y: 0, z: 0, w: 1 } });
  await sleep(500);
  const devicePoses = evalInApp(`(() => {
    const rig = window.__debug.world.player;
    const g = rig.gripSpaces.right;
    rig.updateMatrixWorld();
    g.updateWorldMatrix(true, false);
    const Q = rig.quaternion.constructor;
    const V = rig.position.constructor;
    const rigQ = rig.getWorldQuaternion(new Q());
    const toRig = rigQ.clone().invert();
    // The grip's turn and offset from the device, with the device unturned at the probe.
    const tq = toRig.clone().multiply(g.getWorldQuaternion(new Q()));
    const tp = rig.worldToLocal(g.getWorldPosition(new V())).sub(new V(${probe.x}, ${probe.y}, ${probe.z}));
    const r = ${JSON.stringify(relaxed)};
    const G = toRig.clone().multiply(new Q(r.quaternion.x, r.quaternion.y, r.quaternion.z, r.quaternion.w));
    const Gp = rig.worldToLocal(new V(...r.position));
    const pose = (grip) => {
      const d = grip.clone().multiply(tq.clone().invert());
      const p = Gp.clone().sub(tp.clone().applyQuaternion(d));
      return { position: { x: p.x, y: p.y, z: p.z }, orientation: { x: d.x, y: d.y, z: d.z, w: d.w } };
    };
    // Twisted: the grip turned 60° about the line of sight (the rig's Z), its origin where it was.
    const twist = new Q().setFromAxisAngle(new V(0, 0, 1), Math.PI / 3).multiply(G);
    return { relaxed: pose(G), twisted: pose(twist) };
  })()`);
  iwsdk(['xr', 'animate-to'], { device: 'controller-right', ...devicePoses.relaxed, duration: 0.4 });
  await sleep(1000);
  const reading = await waitFor(
    'the case face to the eyes',
    () => {
      const s = state();
      return s.holder === 'right' && s.facesEyes > 0.97 && s;
    },
    4000,
    100,
  ).catch(() => state());
  check(
    'Held as a relaxed hand holds it, the case faces the eyes',
    reading.holder === 'right' && reading.facesEyes > 0.97,
    `holder ${reading.holder}, face to the eyes ${reading.facesEyes.toFixed(3)}`,
  );
  iwsdk(['xr', 'look-at'], { device: 'headset', target: toOrigin([eye[0], eye[1] - 0.3, eye[2] - 0.4]) });
  await sleep(300);
  iwsdk(['browser', 'screenshot', '--output-file', 'artifacts/xr-map-case-held.png'], {});
  // A twist of the wrist turns the map with the hand: its turn relative to the grip stays the same, and it turns 60°.
  const caseTurn = () =>
    evalInApp(
      `(() => { const g = window.__debug.world.scene.getObjectByName('Map Case Mount'); g.updateWorldMatrix(true, false); return g.getWorldQuaternion(g.quaternion.clone()).toArray(); })()`,
    );
  const inHand = evalInApp('window.__mapCase.inHand()');
  const before = caseTurn();
  iwsdk(['xr', 'animate-to'], { device: 'controller-right', ...devicePoses.twisted, duration: 0.4 });
  await sleep(900);
  const twistedState = await waitFor(
    'the case turned with the hand',
    () => {
      const now = evalInApp('window.__mapCase.inHand()');
      if (!now || !inHand || state().holder !== 'right') return false;
      const kept = Math.abs(now[0] * inHand[0] + now[1] * inHand[1] + now[2] * inHand[2] + now[3] * inHand[3]);
      const after = caseTurn();
      const turned =
        2 *
        Math.acos(Math.min(1, Math.abs(after[0] * before[0] + after[1] * before[1] + after[2] * before[2] + after[3] * before[3]))) *
        (180 / Math.PI);
      return kept > 0.999 && Math.abs(turned - 60) < 3 && { kept, turned };
    },
    3000,
    100,
  ).catch(() => null);
  check(
    'Twisting the wrist 60° turns the held map 60° with the hand, keeping its angle to the hand',
    twistedState !== null,
    JSON.stringify(twistedState),
  );

  squeeze(0);
  const back = await waitFor(
    'the case back on its clips',
    () => {
      const s = state();
      return s.clipped && s;
    },
    4000,
    100,
  ).catch(() => state());
  check('Let go, the map case springs back to its clips', back.clipped && back.holder === null, JSON.stringify(back));
  iwsdk(['xr', 'set-device-state'], {});
}

/**
 * 6zg. Enemies seen, pencilled on the map (F2.11, docs/map-marks.md):
 *      Practice → Commander → Spot on the map seats the player as gunner
 *      with the guns out and a sign; with the gun laid on gun A and the
 *      sight open (Draw: always), gun A goes on the map as mark 1; knocked out, it
 *      is crossed through; the guns stopped, the map is clean again.
 */
async function theMapMarks() {
  const state = () => evalInApp('window.__mapMarks.state()');
  iwsdk(['xr', 'set-device-state'], {});
  await menuButtonPress();
  await menuClick('menu-map-spot');
  const told = await waitFor(
    'the spotting sign',
    () => {
      const s = state();
      return s.lastSign.startsWith('Spot on the map') && s;
    },
    8000,
  ).catch(() => state());
  const seat = evalInApp('window.__seats.mine');
  const gunsOut = evalInApp('window.__enemy.state().present.slice(0, 3)');
  check(
    'Practice → Commander → Spot on the map seats the player as gunner, the guns out and a sign',
    seat === 'gunner' && gunsOut.every(Boolean) && told.marks.length === 0,
    `seat ${seat}, guns ${JSON.stringify(gunsOut)}, ${JSON.stringify(told)}`,
  );
  // The sight drawn as if an eye were at it (Sights → Draw: always), and the gun laid on gun A.
  evalInApp("(window.__mapMarks.layOn(0), window.__sight.setMode('always'), true)");
  const marked = await waitFor(
    'gun A on the map',
    () => {
      const s = state();
      return s.marks.some((m) => m.enemy === 0) && s;
    },
    20000,
    200,
  ).catch(() => state());
  const a = marked.marks.find((m) => m.enemy === 0);
  const where = evalInApp('window.__mapMarks.where(0)');
  evalInApp("(window.__sight.setMode('auto'), true)");
  check(
    'With the sight open and the gun on gun A, gun A is pencilled on the map as mark 1, a gun, where it stands',
    marked.looking >= 1 &&
      a?.n === 1 &&
      a.kind === 'gun' &&
      a.how === 'seen' &&
      Math.abs(a.x - where[0]) <= 10 &&
      Math.abs(a.z - where[1]) <= 10,
    `looking through ${marked.looking}, ${JSON.stringify(marked.marks)}, gun A at ${where.map((v) => v.toFixed(0)).join(', ')}`,
  );
  evalInApp('(window.__enemy.kill(0), true)');
  const crossed = await waitFor(
    'gun A crossed out',
    () => {
      const s = state();
      return s.marks.find((m) => m.enemy === 0)?.out && s;
    },
    8000,
    200,
  ).catch(() => state());
  check(
    "Knocked out, gun A's mark is crossed through",
    crossed.marks.find((m) => m.enemy === 0)?.out === true,
    JSON.stringify(crossed.marks),
  );
  evalInApp('(window.__enemy.stop(), true)');
  const clean = await waitFor(
    'the map clean',
    () => {
      const s = state();
      return s.marks.length === 0 && s;
    },
    8000,
    200,
  ).catch(() => state());
  check('The guns stopped, their marks are rubbed out', clean.marks.length === 0, JSON.stringify(clean.marks));
  iwsdk(['xr', 'set-device-state'], {});
}

/**
 * 6zh. The map-reading course (F2.12): Practice → Map course → Start seats a
 * lone player as driver at SP with a sign, five checkpoints on the board and
 * the map; the tank at CP1 reaches it (the board moves on, the map ticks it);
 * Stop clears both.
 */
async function theMapCourse() {
  const state = () => evalInApp('window.__nav.state()');
  const board = () => evalInApp('window.__crewBoard.text()');
  iwsdk(['xr', 'set-device-state'], {});
  await menuButtonPress();
  await menuClick('menu-nav-start');
  const started = await waitFor(
    'the course started',
    () => {
      const s = state();
      return s.on && s.lastSign.startsWith('Map reading') && s;
    },
    8000,
  ).catch(() => state());
  const seat = evalInApp('window.__seats.mine');
  const at = evalInApp('(() => { const t = window.__drive.state(); return [t.x, t.z]; })()');
  check(
    'Practice → Map course → Start seats the player as driver at SP with a sign, and five checkpoints',
    seat === 'driver' && started.on && started.cps.length === 5 && started.next === 0 && Math.hypot(at[0], at[1]) < 5,
    `seat ${seat}, tank at ${at.map((v) => v.toFixed(0)).join(', ')}, ${JSON.stringify(started)}`,
  );
  const first = await waitFor(
    'the board showing CP1',
    () => {
      const b = board();
      return b.objective === 'Map reading' && b.tasks[0]?.text === `Next: CP1 at ${started.refs[0]}` && b;
    },
    8000,
    250,
  ).catch(() => board());
  check(
    'The board gives CP1 and CP2 by their six-figure references',
    first.objective === 'Map reading' &&
      first.tasks[0]?.text === `Next: CP1 at ${started.refs[0]}` &&
      first.tasks[1]?.text === `Then: CP2 at ${started.refs[1]}`,
    JSON.stringify(first.tasks),
  );
  const painted = () => evalInApp('window.__mapCase.state().checkpoints');
  const ringed = await waitFor(
    'five checkpoints on the map',
    () => {
      const c = painted();
      return c.length === 5 && c;
    },
    8000,
    200,
  ).catch(() => painted());
  check(
    'The map rings the five checkpoints, none ticked',
    ringed.length === 5 && ringed.every((c, k) => c.n === k + 1 && !c.done),
    JSON.stringify(ringed),
  );
  // Park on CP1.
  evalInApp('(() => { const [x, z] = window.__nav.at(0); window.__drive.place(x, z, 0); return true; })()');
  const reached = await waitFor(
    'CP1 reached',
    () => {
      const s = state();
      return s.next === 1 && s;
    },
    8000,
    200,
  ).catch(() => state());
  const moved = await waitFor(
    'the board moving on to CP2',
    () => {
      const b = board();
      return b.tasks[0]?.text === `Next: CP2 at ${started.refs[1]}` && b;
    },
    8000,
    250,
  ).catch(() => board());
  const ticked = await waitFor(
    'CP1 ticked on the map',
    () => {
      const c = painted();
      return c[0]?.done && c;
    },
    8000,
    200,
  ).catch(() => painted());
  check(
    'At CP1 the run reaches it: its time taken, the board on to CP2, the call logged, the map ticked',
    reached.next === 1 &&
      reached.splits.length === 1 &&
      moved.tasks[0]?.text === `Next: CP2 at ${started.refs[1]}` &&
      moved.calls.some((c) => c.text.startsWith('CP1 reached')) &&
      ticked[0]?.done === true &&
      ticked[1]?.done === false,
    `${JSON.stringify(reached)}, board ${JSON.stringify(moved.tasks)}, map ${JSON.stringify(ticked)}`,
  );
  await menuButtonPress();
  await menuClick('menu-nav-stop');
  const stopped = await waitFor(
    'the course stopped',
    () => {
      const s = state();
      return s.cps.length === 0 && s;
    },
    8000,
    200,
  ).catch(() => state());
  const rubbed = await waitFor('the map rubbed clean', () => painted().length === 0, 8000, 200).catch(() => false);
  const cleared = await waitFor(
    'the board cleared',
    () => {
      const b = board();
      return b.objective !== 'Map reading' && b;
    },
    8000,
    250,
  ).catch(() => board());
  check(
    'Stop clears the course off the board and the map',
    stopped.cps.length === 0 && !stopped.on && cleared.objective !== 'Map reading' && rubbed,
    `${JSON.stringify(stopped)}, board ${cleared.objective}, map clean ${rubbed}`,
  );
  evalInApp('(window.__drive.place(0, 0, 0), true)');
  iwsdk(['xr', 'set-device-state'], {});
}

/**
 * 6zj. Mission report points (F2.12b, docs/report-points.md): Missions →
 * Hold the hill → March goes to the hill ridge (F5.14) and puts the tank at SP with the briefing, the route
 * in blue on the map and the board's next reports; the start line counts
 * crossed going north, each RP in turn as the tank gets there, and the
 * last, the position, begins the hill. Stop rubs the route off the map.
 */
async function theApproachMarch() {
  const state = () => evalInApp('window.__report.state()');
  const board = () => evalInApp('window.__crewBoard.text()');
  const route = () => evalInApp('window.__mapCase.state().route');
  const place = (x, z) => evalInApp(`(window.__drive.place(${x}, ${z}, 0), true)`);
  iwsdk(['xr', 'set-device-state'], {});
  await menuButtonPress();
  await menuClick('menu-hill-march');
  // The march is on the hill ridge (F5.14): March goes there first, SP its start.
  const onHill = await waitFor(
    'the hill ridge built',
    () => {
      const m = evalInApp('window.__map.state()');
      return m.id === 'hill' && m.phase === 'shown' && m;
    },
    240000,
    500,
  ).catch(() => evalInApp('window.__map.state()'));
  const started = await waitFor(
    'the march begun',
    () => {
      const s = state();
      return s.mission === 'hill' && s.march && s.lastSign.startsWith('Approach march') && s;
    },
    8000,
  ).catch(() => state());
  const at = evalInApp('(() => { const t = window.__drive.state(); return [t.x, t.z - 560]; })()');
  const first = await waitFor(
    'the board on the march',
    () => {
      const b = board();
      return b.objective === 'Approach march: Hold the hill' && b;
    },
    8000,
    250,
  ).catch(() => board());
  const drawn = await waitFor(
    'the route on the map',
    () => {
      const r = route();
      return r && r.points.length === 3 && r;
    },
    8000,
    200,
  ).catch(() => route());
  check(
    "Missions → Hold the hill → March: on the hill ridge, the tank at SP, the briefing, the board's next reports, the SL and three RPs on the map",
    onHill.id === 'hill' &&
      started.march &&
      Math.hypot(at[0], at[1]) < 5 &&
      evalInApp('window.__hill.state().phase') === 'off' &&
      first.tasks[0]?.text === 'Next: cross the SL' &&
      /^Then: RP1 at \d{6}$/.test(first.tasks[1]?.text ?? '') &&
      drawn?.sl.crossed === false &&
      drawn.points.every((p, k) => p.label === `RP${k + 1}` && !p.done),
    `tank ${at.map((v) => v.toFixed(0)).join(', ')}, ${JSON.stringify(started)}, board ${JSON.stringify(first.tasks)}, map ${JSON.stringify(drawn)}`,
  );
  // Over the start line, north: the tank just short of it, then just past.
  const [, slZ] = evalInApp('window.__report.sl()');
  place(0, slZ + 8);
  await sleep(Math.max(400, 2 * slowestFrameMs()));
  place(0, slZ - 8);
  const crossed = await waitFor(
    'the SL crossed',
    () => {
      const s = state();
      return s.slAt >= 0 && s;
    },
    8000,
    200,
  ).catch(() => state());
  // RP2 before RP1 doesn't count; then RP1 and RP2 in turn.
  const rp = (k) => evalInApp(`window.__report.at(${k})`);
  place(...rp(1));
  await sleep(Math.max(400, 2 * slowestFrameMs()));
  const skipped = state().next;
  for (const k of [0, 1]) {
    place(...rp(k));
    await waitFor(`RP${k + 1} passed`, () => state().next === k + 1, 8000, 200).catch(() => null);
  }
  const passed = state();
  const calls = await waitFor(
    'the reports on the board',
    () => {
      const b = board();
      return b.calls.some((c) => c.text.startsWith('Passing RP2')) && b;
    },
    8000,
    250,
  ).catch(() => board());
  const ticked = await waitFor(
    'RP1 and RP2 ticked',
    () => {
      const r = route();
      return r?.sl.crossed && r.points[1].done && r;
    },
    8000,
    200,
  ).catch(() => route());
  check(
    'The SL crossed going north and the RPs passed in order: called on the board, ticked on the map',
    crossed.slAt >= 0 &&
      skipped === 0 &&
      passed.next === 2 &&
      passed.march &&
      calls.calls.some((c) => c.text.startsWith('Crossed the start line')) &&
      calls.calls.some((c) => c.text.startsWith('Passing RP1')) &&
      /^Next: RP3 \(position\) at \d{6}$/.test(calls.tasks[0]?.text ?? '') &&
      ticked?.points[0].done &&
      !ticked.points[2].done,
    `slAt ${crossed.slAt}, skipped ${skipped}, ${JSON.stringify(passed)}, board ${JSON.stringify(calls.tasks)}, map ${JSON.stringify(ticked)}`,
  );
  place(...rp(2));
  const inPlace = await waitFor(
    'the hill begun in position',
    () => evalInApp('window.__hill.state().phase') === 'on' && state(),
    8000,
    200,
  ).catch(() => state());
  const tank = evalInApp('(() => { const t = window.__drive.state(); return [t.x, t.z]; })()');
  const pos = rp(2);
  check(
    'RP3, the position: the march over, the hill begun where the tank stands, the call on the board',
    inPlace.next === 3 &&
      !inPlace.march &&
      Math.hypot(tank[0] - pos[0], tank[1] - pos[1]) < 5 &&
      board().calls.some((c) => c.text.startsWith('RP3: in position')),
    `${JSON.stringify(inPlace)}, tank ${tank.map((v) => v.toFixed(0)).join(', ')}, hill ${evalInApp('window.__hill.state().phase')}`,
  );
  await menuButtonPress();
  await menuClick('menu-hill-stop');
  const rubbed = await waitFor('the route rubbed off', () => route() === null && state().mission === '', 8000, 200).catch(() => false);
  check(
    'Missions → Hold the hill → Stop ends the hill and rubs the route off the map',
    rubbed && evalInApp('window.__hill.state().phase') === 'off',
    `route ${JSON.stringify(route())}, ${JSON.stringify(state())}`,
  );
  if (evalInApp('window.__gameMenu.open')) await menuButtonPress();
  await toMap('training');
  evalInApp('(window.__damage.repair(), window.__drive.place(0, 0, 0), true)');
  iwsdk(['xr', 'set-device-state'], {});
}

/**
 * 6zi. Touching the map (F2.13): holding the map case in the right hand,
 * the left controller's ray on the map shows the pencil point, and its
 * trigger touches the map there: alone, the order shows on a sign ("No
 * driver aboard"), goes on the board and the spot is pencilled on the map.
 * Then Realistic map orders: a fix, then the goal, ordered as the leg
 * between them, and the trip counter zeroed.
 */
async function touchingTheMap() {
  const nav = () => evalInApp('window.__navigator.state()');
  iwsdk(['xr', 'set-device-state'], {});
  evalInApp('(window.__turret.set(null), window.__turret.forward(), window.__drive.set(null), window.__drive.place(0, 0, 0), true)');
  await menuButtonPress();
  await menuClick('menu-map');
  await waitFor("the gunner's seat", () => evalInApp('window.__seats.mine') === 'gunner', 8000).catch(() => null);
  const eye = evalInApp('window.__seats.eye("gunner")');
  iwsdk(['xr', 'set-transform'], { device: 'headset', position: toOrigin(eye) });
  // The right hand holds it up in front of the eyes (as 6zf takes it; here the hook's hold).
  iwsdk(['xr', 'set-transform'], { device: 'controller-right', position: toOrigin([eye[0] + 0.15, eye[1] - 0.2, eye[2] - 0.35]) });
  evalInApp("(window.__mapCase.holdFor('right'), true)");
  const held = await waitFor(
    'the case in the right hand',
    () => {
      const s = evalInApp('window.__mapCase.state()');
      return s.holder === 'right' && s;
    },
    4000,
    100,
  ).catch(() => null);
  await sleep(Math.max(800, 3 * slowestFrameMs()));
  // The left controller 25 cm in front of the map's face, a little left of its middle, its ray on the map's middle.
  const face = evalInApp('window.__mapCase.face()');
  const aimAt = face.centre;
  const from = aimAt.map((v, i) => v + face.facing[i] * 0.25);
  const ray = aimAt.map((v, i) => v - from[i]);
  const expected = evalInApp(`window.__mapCase.rayAt(${JSON.stringify(from)}, ${JSON.stringify(ray)})`);
  iwsdk(['xr', 'set-transform'], { device: 'controller-left', position: toOrigin(from) });
  iwsdk(['xr', 'look-at'], { device: 'controller-left', target: toOrigin(aimAt) });
  const pencil = await waitFor(
    'the pencil point on the map',
    () => evalInApp("window.__debug.world.scene.getObjectByName('Map Pencil Point')?.visible === true"),
    4000,
    100,
  ).catch(() => false);
  check(
    "Holding the map case, the other hand's ray on the map shows the pencil point",
    held !== null && expected !== null && pencil,
    `held ${held?.holder}, ray at ${JSON.stringify(expected)}, pencil ${pencil}`,
  );
  const before = nav().lastSign;
  const pull = (value) => iwsdk(['xr', 'set-gamepad-state'], { device: 'controller-left', buttons: [{ index: 0, value }] });
  pull(1);
  const ordered = await waitFor(
    'the order',
    () => {
      const s = nav();
      return s.goal && s.lastSign !== before && s;
    },
    Math.max(4000, 6 * slowestFrameMs()),
    100,
  ).catch(() => nav());
  pull(0);
  const board = await waitFor(
    'the order on the board',
    () => {
      const b = evalInApp('window.__crewBoard.text()');
      return b.calls.some((c) => c.text.startsWith('You: Driver, go to')) && b;
    },
    8000,
    250,
  ).catch(() => evalInApp('window.__crewBoard.text()'));
  const goal = ordered.goal ?? [NaN, NaN];
  check(
    'Its trigger touches the map there: alone, the order on a sign and the board, the spot pencilled on the map',
    expected !== null &&
      Math.hypot(goal[0] - expected[0], goal[1] - expected[1]) < 60 &&
      ordered.lastSign.startsWith('No driver aboard: Driver, go to') &&
      board.calls.some((c) => c.text.startsWith('You: Driver, go to')),
    `goal ${JSON.stringify(ordered.goal)}, expected ${JSON.stringify(expected)}, "${ordered.lastSign}"`,
  );
  // Map orders → Realistic (1 December 2026): the first touch is the fix, the second the goal, the order the leg between them; the trip counter zeroed.
  evalInApp("(window.__gameMenu.click('row-mapnav-1'), true)");
  const realOn = await waitFor('Realistic map orders', () => nav().mode === 'real', 4000, 100).catch(() => false);
  evalInApp('(window.__mapCase.touch(0, -100), true)');
  const fixed = await waitFor(
    'the fix',
    () => {
      const s = nav();
      return s.fix && s.lastSign.startsWith('Fix pencilled') && s;
    },
    4000,
    100,
  ).catch(() => nav());
  evalInApp('(window.__mapCase.touch(0, -400), true)');
  const leg = await waitFor(
    'the leg ordered',
    () => {
      const s = nav();
      return s.from && s.goal?.[1] === -400 && s;
    },
    4000,
    100,
  ).catch(() => nav());
  const trip = await waitFor(
    'the trip counter zeroed',
    () => evalInApp('window.__driverStation.state().trip') === '0000' || null,
    4000,
    100,
  ).catch(() => evalInApp('window.__driverStation.state().trip'));
  check(
    'Map orders → Realistic: the first touch pencils a fix, the second orders the leg between them (bearing and distance, no turn) and zeroes the trip counter',
    realOn &&
      fixed.fix?.[1] === -100 &&
      leg.from?.[1] === -100 &&
      /: steer 000°, 300 m$/.test(leg.lastSign) &&
      leg.fix === null &&
      trip === true,
    `fix ${JSON.stringify(fixed.fix)}, from ${JSON.stringify(leg.from)}, "${leg.lastSign}", trip ${trip}`,
  );
  evalInApp("(window.__gameMenu.click('row-mapnav-0'), true)");
  evalInApp('(window.__mapCase.holdFor(null), true)');
  iwsdk(['xr', 'set-device-state'], {});
}

/** Every part ends with these: the perf log, PC VR without the frame-rate API, and the console. */
/**
 * 7. The perf log records; 8. a runtime without the frame-rate API (desktop
 * browsers over Link may lack it): leaving VR stops budgeting frames at the
 * headset's rate, the game skips the rate request and measures the rate
 * instead.
 */
async function frameRateChecks() {
  // 7. Perf log.
  const rows = evalInApp('window.__perf.recorder.rows.length');
  check('Perf CSV is recording', rows > 2, `${rows - 1} rows`);

  // 7b. The benchmark (docs/perf-tools.md): a short run of the scene as it is,
  //     its result naming the busiest systems, and the HUD's systems line.
  check('Benchmark starts here', evalInApp("window.__perf.bench('here', 0.5, 3)") === true);
  await waitFor('the benchmark to finish', () => evalInApp('window.__perf.benchState().phase') === 'done', 60000);
  const benchRun = evalInApp('window.__perf.benchState()');
  const benchResult = benchRun.result ?? {};
  check(
    'The benchmark measures frames and names the busiest systems',
    benchResult.frames > 0 && benchResult.top?.length > 0 && benchResult.systemsMs > 0 && benchRun.history.length > 0,
    benchRun.status,
  );
  const timed = evalInApp('window.__perf.systems()');
  check(
    'Every system is timed for the HUD',
    timed.count > 50 && timed.top.length > 0,
    `${timed.count} systems; ${timed.top.map((c) => c.name).join(', ')}`,
  );

  // 8. A runtime without the frame-rate API (desktop browsers over Link may
  //    lack it): the game skips the request and measures the rate instead.
  iwsdk(['xr', 'exit'], {});
  await waitFor('XR session to end', () => !iwsdk(['xr', 'status'], {}).result.sessionActive, 10000);
  await sleep(2500);
  const flatHz = evalInApp("window.__perf.recorder.rows.at(-1).split(',')[1]");
  check('Leaving VR stops budgeting frames at the headset rate', flatHz === '60', `latest perf row at ${flatHz} Hz`);
  evalInApp(`(() => {
    const proto = Object.getPrototypeOf(window.__debug.world.session ?? {}) ?? {};
    const target = window.XRSession?.prototype ?? proto;
    Object.defineProperty(target, 'frameRate', { configurable: true, get: () => undefined });
    Object.defineProperty(target, 'supportedFrameRates', { configurable: true, get: () => undefined });
    Object.defineProperty(target, 'updateTargetFrameRate', { configurable: true, value: undefined });
  })()`);
  const pcStart = Date.now();
  await waitFor('XR offer', () => iwsdk(['xr', 'status'], {}).result.sessionOffered, 10000);
  iwsdk(['xr', 'enter'], {});
  const pcRateLog = await waitFor(
    'frame-rate log',
    () => iwsdk(['browser', 'logs'], { count: 200, since: pcStart }).result.find((e) => e.message.includes('[FrameRate] supported')),
    15000,
  ).catch(() => null);
  check('No rate request without the frame-rate API', pcRateLog?.message.includes('requesting=none') === true, pcRateLog?.message);
  // The rate is the median of 30 frame intervals (src/perf/refresh-rate.ts): on a runner drawing a frame a second
  // that takes over 30 s, so wait for 40 of the slowest frames, and never less than 12 s.
  const pcPlatform = await waitFor(
    'measured platform report',
    () => evalInApp("window.__platform.mine && window.__platform.mine.hzSource === 'measured' ? window.__platform.mine : null"),
    Math.max(12000, 40 * slowestFrameMs()),
  ).catch(() => null);
  check(
    'Refresh rate is measured instead',
    pcPlatform !== null && pcPlatform.hz > 0 && !pcPlatform.canSetRate,
    pcPlatform ? `~${pcPlatform.hz} Hz` : `report ${JSON.stringify(evalInApp('window.__platform.mine'))}`,
  );
  // Hold the left wrist up to see the HUD's platform lines.
  const wrist = evalInApp("window.__seats.eye('driver')").map((v, i) => v + [0.07, -0.07, -0.3][i]);
  iwsdk(['xr', 'animate-to'], { device: 'controller-left', position: toOrigin(wrist), duration: 0.3 });
  iwsdk(['xr', 'look-at'], { device: 'headset', target: toOrigin(wrist) });
  await sleep(800);
  iwsdk(['browser', 'screenshot', '--output-file', 'artifacts/xr-pcvr-hud.png'], {});
}

async function lastChecks() {
  // 7-8. The perf log and the frame rate: the same code whichever steps ran
  // before, so once, in part 1 (and in a whole run).
  if (inPart(1)) await frameRateChecks();

  // The game draws its own gloves; IWSDK's controller and hand models (from
  // a CDN, which CI's runners can reach) must not load behind them.
  const inputModels = evalInApp('window.__ownHands.inputModels()');
  check("IWSDK's controller and hand models stay unloaded", inputModels.length === 0, `loaded: ${inputModels.join(', ') || 'none'}`);

  // Console.
  const { result: logs } = iwsdk(['browser', 'logs'], { level: 'error', count: 20, since: startedAt });
  // Controller models come from a CDN the cloud test runner can't reach; a
  // headset can. Ignore only those fetch failures.
  const errors = logs
    .map((entry) => entry.message)
    .filter((m) => !(m.includes('ERR_TUNNEL_CONNECTION_FAILED') || m.includes('webxr-input-profiles')))
    // Module requests cancelled by the page reload at the start of the test.
    .filter((m) => !m.includes('net::ERR_ABORTED'));
  check('No console errors', errors.length === 0, errors.slice(0, 3).join(' | '));

  const failed = results.filter((r) => !r.pass).length;
  console.log(`\n${results.length - failed}/${results.length} checks passed`);
  process.exitCode = failed === 0 ? 0 : 1;
}

main().catch((error) => {
  console.error(`ERROR  ${error.message}`);
  // Stopped by the browser, not by a failed check: CI may run it again.
  const retry = error.stalled === true && results.every((r) => r.pass);
  if (retry) console.error(`The emulated browser stopped answering after ${results.length} passed checks (exit ${STALLED}).`);
  if (process.env.GITHUB_ACTIONS) {
    const title = retry ? 'XR test stopped: the emulated browser stopped answering' : 'XR test aborted';
    console.log(`::${retry ? 'warning' : 'error'} title=${title}::${error.message}`.replace(/\r?\n/g, ' '));
  }
  process.exitCode = retry ? STALLED : 1;
});
