#!/usr/bin/env node
/**
 * Two-player network test (spike S4). Builds nothing itself: run `npm run
 * build` first. Starts the local lobby and `vite preview` (which proxies
 * /parties to the lobby), opens the game in two separate browser profiles,
 * joins both to one crew, and checks:
 *
 * - both reach "connected" over a direct WebRTC data channel;
 * - a third player is turned away (two-player crews);
 * - a pose sent by one arrives intact at the other, fingers too;
 * - the crewmate moves smoothly while the sender walks in a circle;
 * - the same at about 150 ms RTT with jitter and 1% loss (simulated);
 * - when the host leaves, the other player becomes host and can be rejoined;
 * - voice (spike S5): Chromium's fake microphone (a periodic beep) reaches the
 *   crewmate, muting silences it, and the loopback route starts;
 * - seats (F1.1): the host sits in the driver's seat and the guest in the
 *   gunner's; asking for the other seat asks the crewmate, and both swap
 *   once they agree (F1.2), decided by the host, and each draws the crewmate's legs in the crewmate's seat, on
 *   a clean link and at 150 ms RTT;
 * - the tank drive (F1.4): a guest driver drives the host's tank, both see
 *   it move and stop the same, and the host driving shows on the guest, on
 *   a clean link and at 150 ms RTT;
 * - the turret (F1.8): the gunner's page traverses and elevates at once and
 *   the driver's page draws it close behind, smoothly, on a clean link and
 *   at 150 ms RTT; the gunsight's Practice lay (F1.9) from the driver's
 *   page lays the gunner's gun on a target;
 * - loading and firing (F1.10): a guest gunner's loading reaches the host,
 *   and its shot is seen on both pages and decided by the host, on a clean
 *   link and at 150 ms RTT;
 * - the range run (F1.11): a guest's Start runs the host's run on both
 *   pages' clocks, the host driver's Ready to fire lays and loads the guest
 *   gunner's gun, and the guest's hit counts on both, on a clean link and
 *   at 150 ms RTT;
 * - the tank's sounds (F1.12): the intercom plays plain, the tank's sounds
 *   duck while someone speaks, and both pages hear the loading and the shot;
 * - the crew lifecycle (spike S10): stepping away, going quiet and a broken
 *   connection;
 * - the practice crewmate sits in the seat the player leaves free; as
 *   gunner it loads, lays and hits the nearest target, and as driver it
 *   follows the player's calls through the tillers (F1.13).
 *
 * Add a check for each feature that two players share (see the building
 * skill in .claude/skills/): what the guest does reaches the host, and both
 * see the host's result, on a clean link and at 150 ms RTT.
 *
 * Writes measured RTT, packet rate and route to artifacts/net-report.json.
 *
 * CI runs it in four parts at once, on four runners, each opening its own
 * pages: NET_PART=1 the clean link's crew game (HQ, poses, voice, seats,
 * drive, turret, loading and firing, the enemy, the map and the march),
 * NET_PART=2 the clean link's fights, missions and runs and then the host
 * leaving and rejoining and the crew lifecycle, NET_PART=3 a page on its own
 * (the microphone, Enter VR, the keypad, the start-up settings) and then a
 * third player refused, coat colours and the link's measurements, NET_PART=4
 * the 150 ms RTT pair and the practice and AI crewmates. With no NET_PART
 * all four run, on one pair for the first three. Per pull request the 150 ms pair checks the
 * seats, the drive and the turret; TEST_EXTRAS=1 (the nightly run) adds the
 * rest of its sections and judges the smoothness measurements ("Crewmate
 * moves smoothly"), which a runner drawing two or three frames a second
 * can't judge reliably.
 */
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { chromium } from 'playwright';

const PREVIEW_PORT = 4173;
// The IWSDK Vite plugin serves HTTPS with a local development certificate.
const BASE = `https://localhost:${PREVIEW_PORT}/`;
// No perf HUD, and no ground: software rendering of the drive's ground
// halves the frame rate the motion checks sample (docs/testing.md).
// Random parts off (the gun's scatter, the biathlon's ranges picked each race, where a fight puts the enemy, F5.7b): their own checks turn them on.
// brake=0: the game starts with the parking brake on (F1.18); the tests drive at once, and set it on where they test it.
const QUIET = 'hud=0&ground=0&scatter=0&boardranges=0&brake=0&random=0';
const NET_PART = Number(process.env.NET_PART ?? 0);
if (![0, 1, 2, 3, 4].includes(NET_PART)) throw new Error(`NET_PART is 1 to 4, not ${process.env.NET_PART}`);
const EXTRAS = Boolean(process.env.TEST_EXTRAS);

const results = [];
function check(name, pass, detail) {
  results.push({ name, pass, detail });
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
  if (!pass && process.env.GITHUB_ACTIONS) {
    console.log(`::error title=Net check failed::${name}${detail ? ` (${detail})` : ''}`.replace(/\r?\n/g, ' '));
  }
}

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

/** The game pages open now, for waitFor to time their frames. */
const openPages = new Set();

/** The slowest frame time of the open pages, in ms, from a few frames of each (0 if none answers). */
async function slowestPageFrameMs() {
  const times = await Promise.all(
    [...openPages].map((page) =>
      Promise.race([
        page.evaluate(
          () =>
            new Promise((resolve) => {
              const at = [];
              const frame = (t) => {
                at.push(t);
                if (at.length > 3) resolve((at[3] - at[0]) / 3);
                else requestAnimationFrame(frame);
              };
              requestAnimationFrame(frame);
            }),
        ),
        new Promise((resolve) => setTimeout(() => resolve(0), 8000)),
      ]).catch(() => 0),
    ),
  );
  return Math.max(0, ...times);
}

/**
 * Waits until `fn` gives something. A wait is set for pages drawing a few frames a second (about 250 ms a frame on
 * a good runner); when it runs out, the pages' frames are timed, and on slower ones (a runner's 1 to 1.6 s, Dec 2026)
 * it goes on for that many times longer, up to four times and 40 s in all. A game clock moves on by at most a frame's
 * capped step at a time, so a short wait on such pages is a few frames: an 8 s one failed the CTF team size reaching
 * the host on 2026-12-28. Only a wait that would otherwise fail pays for the timing.
 */
async function waitFor(label, fn, timeoutMs = 20000) {
  const start = Date.now();
  let deadline = start + timeoutMs;
  let stretched = false;
  let last;
  for (;;) {
    last = await fn();
    if (last) {
      return last;
    }
    if (Date.now() >= deadline) {
      if (stretched) break;
      stretched = true;
      const factor = Math.min(4, (await slowestPageFrameMs()) / 250);
      deadline = start + Math.max(timeoutMs, Math.min(40000, timeoutMs * factor));
      continue;
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`Timed out waiting for ${label} (last: ${JSON.stringify(last)})`);
}

const state = (page) => page.evaluate(() => window.__net?.session.state ?? 'loading');

async function openPlayer(browser, query, initScript) {
  // A small window keeps software rendering of four pages fast enough for the
  // frame-by-frame motion checks.
  const context = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 320, height: 200 } });
  const page = await context.newPage();
  openPages.add(page);
  page.on('close', () => openPages.delete(page));
  if (initScript) {
    await page.addInitScript(initScript);
  }
  if (process.env.THROTTLE) {
    // Slow the page's CPU, to see how the timing checks fare on a slow CI runner.
    const cdp = await context.newCDPSession(page);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: Number(process.env.THROTTLE) });
  }
  const errors = [];
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
    if (/^\[(Net|Seat|Bot|Drive)\]/.test(m.text())) console.log(`    ${m.text()}`);
  });
  page.on('pageerror', (e) => errors.push(e.message));
  // The engine already running (F1.17's Running setting) unless a check asks for another: these checks are about the crew.
  await page.goto(`${BASE}?${QUIET}&${query}${query.includes('engine=') ? '' : '&engine=running'}`);
  // 120 s: a third page loading beside two running games on a slow runner has taken 60 to 70 s (2026-12-21).
  await waitFor('the game to load', async () => (await state(page)) !== 'loading', 120000);
  return { context, page, errors };
}

/** The most the pose buffer holds the crewmate back by, past the packets' transit (bufferDelayMs's cap). */
const BUFFER_HOLDS_MS = 200;

/**
 * Sender walks its head around a 0.5 m circle at 1 rad/s; the receiver
 * records what it draws each frame. A visible backward step reads as judder.
 */
async function measureMotion(sender, receiver, seconds) {
  await sender.page.evaluate(() => {
    const pose = {
      head: { px: 0, py: 1.6, pz: 0, qx: 0, qy: 0, qz: 0, qw: 1 },
      left: { px: -0.2, py: 1.1, pz: -0.3, qx: 0, qy: 0, qz: 0, qw: 1 },
      right: { px: 0.2, py: 1.1, pz: -0.3, qx: 0, qy: 0, qz: 0, qw: 1 },
      flags: 3,
    };
    const t0 = performance.now();
    window.__testT0 = t0;
    // When each packet went out, by the sender's clock (the last few hundred).
    const sends = (window.__testSends = []);
    // Evaluated at send time, so each packet's timestamp matches its pose.
    window.__net.setTestPose((now) => {
      sends.push(now);
      if (sends.length > 400) sends.shift();
      const t = (now - t0) / 1000;
      pose.head.px = 0.5 * Math.cos(t);
      pose.head.pz = 0.5 * Math.sin(t);
      return pose;
    });
  });
  await new Promise((r) => setTimeout(r, 600)); // fill the jitter buffer
  // Until then the receiver can still be drawing its way from the last pose
  // onto the circle: on a slow runner with 150 ms RTT, 600 ms isn't always
  // enough. Start once three frames in a row are on the circle (or after 15 s: at 1.6 s frames 3 s was two frames,
  // and the first step judged was still the walk onto the circle, 1.97 rad backwards, 2026-12-23).
  await receiver.page.evaluate(
    () =>
      new Promise((resolve) => {
        let onCircle = 0;
        const end = performance.now() + 15000;
        const frame = () => {
          const p = window.__net.remotePose();
          onCircle = p && Math.abs(Math.hypot(p.head.px, p.head.pz) - 0.5) < 0.01 ? onCircle + 1 : 0;
          if (onCircle >= 3 || performance.now() > end) resolve();
          else requestAnimationFrame(frame);
        };
        frame();
      }),
  );
  const before = await netStats(receiver.page);
  const sentFrom = await sender.page.evaluate(() => performance.now());
  // At least `seconds`, and on a slow runner (from six frames a second down to two) on until there are enough
  // frames to judge, up to ten times as long: the checks need 20 of them.
  const samples = await receiver.page.evaluate(
    (ms) =>
      new Promise((resolve) => {
        const out = [];
        const start = performance.now();
        const frame = () => {
          const p = window.__net.remotePose();
          if (p) out.push([p.head.px, p.head.pz, performance.now(), window.__net.remoteAtMs, window.__net.lateFrames]);
          const took = performance.now() - start;
          if (took < ms || (out.length < 25 && took < ms * 10)) requestAnimationFrame(frame);
          else resolve(out);
        };
        frame();
      }),
    seconds * 1000,
  );
  // Angle along the circle for each drawn frame; it should only ever advance,
  // at an even speed (1 rad/s) against the time the drawn pose describes.
  // That time, not when this callback ran: the test's frame callback can run
  // before or after the game's in a frame, and on a slow page frames take
  // 100 ms or more, so callback times would make even motion look jerky.
  const angles = samples.map(([x, z]) => Math.atan2(z, x));
  // When the sender sent each pose drawn, by its clock: the circle is its time (1 rad/s from t0), unwrapped from a
  // first guess good to well within a turn (the sampling began about a render delay after sentFrom).
  const [t0, sends, delay] = await Promise.all([
    sender.page.evaluate(() => window.__testT0),
    sender.page.evaluate(() => window.__testSends.slice()),
    receiver.page.evaluate(() => window.__net.renderDelayMs),
  ]);
  const sentAt = [];
  {
    const guess = (sentFrom - delay - t0) / 1000;
    let turn = angles[0] + 2 * Math.PI * Math.round((guess - angles[0]) / (2 * Math.PI));
    for (let i = 0; i < angles.length; i++) {
      if (i > 0) {
        let d = angles[i] - angles[i - 1];
        if (d > Math.PI) d -= 2 * Math.PI;
        if (d < -Math.PI) d += 2 * Math.PI;
        turn += d;
      }
      sentAt.push(t0 + turn * 1000);
    }
  }
  // A sender stall: a gap between its packets over a second and twice its usual gap.
  const gapList = [];
  for (let i = 1; i < sends.length; i++) gapList.push(sends[i] - sends[i - 1]);
  gapList.sort((a, b) => a - b);
  const stallMs = Math.max(1000, 2 * (gapList[Math.floor(gapList.length / 2)] ?? 0));
  const acrossStall = (fromMs, toMs) => {
    for (let j = 0; j + 1 < sends.length; j++) {
      if (sends[j + 1] - sends[j] > stallMs && sends[j] < toMs && sends[j + 1] > fromMs) return true;
    }
    return false;
  };
  let backwards = 0;
  const backSteps = [];
  let maxRate = 0;
  let maxGapMs = 0;
  const rates = [];
  let last = 0;
  let lastFrom = 0;
  let starved = 0;
  for (let i = 1; i < angles.length; i++) {
    let d = angles[i] - angles[last];
    if (d > Math.PI) d -= 2 * Math.PI;
    if (d < -Math.PI) d += 2 * Math.PI;
    // Ignore backward steps under 15 mm: a sender frame hitch or a lost packet
    // can make the brief extrapolation overshoot by about a centimetre.
    if (d < -0.03) {
      backwards++;
      backSteps.push(`${i}:${d.toFixed(4)}`);
    }
    const dt = samples[i][3] - samples[last][3];
    maxGapMs = Math.max(maxGapMs, samples[i][2] - samples[i - 1][2]);
    if (dt < 8) continue; // the same game frame read twice; measure over the next
    // A frame drawn with no packet to draw towards (late: the pose buffer ran dry and held the last pose) and
    // the catch-up once one comes judge the sender's stall, not the drawing: on slow runners the sender's page has
    // stopped for one to three seconds (packets 3.6 s apart under the simulated lag), longer than any buffer can
    // hide, and the next frame jumps to where it should be (fastest 4 to 12 rad/s, nine nightly failures from
    // 2026-11-24 to 12-13). Speed is judged over the frames the buffer could draw smoothly; backward steps and the
    // circle over every frame.
    // The buffer doesn't always say so: across a 2 s stall under the simulated lag a step drew 7.5 rad/s with no
    // late frame counted (2026-12-28), so a step that draws across a stall of the sender's is left out too.
    if (samples[i][4] > samples[lastFrom][4] || acrossStall(sentAt[last], sentAt[i])) {
      starved++;
    } else {
      rates.push((d * 1000) / dt);
      maxRate = Math.max(maxRate, (d * 1000) / dt);
    }
    lastFrom = last;
    last = i;
  }
  const radiusError = Math.max(...samples.map(([x, z]) => Math.abs(Math.hypot(x, z) - 0.5)));
  rates.sort((a, b) => a - b);
  const median = rates[Math.floor(rates.length / 2)] ?? 0;
  // How far off the circle a drawn pose may be. The receiver draws straight lines between the poses it was sent,
  // and a straight line between two points of a circle cuts inside it: by 0.03 mm for packets 22 ms apart (45 Hz,
  // a headset), by 9 mm for packets 375 ms apart (a page sends one with each frame, and a slow runner draws a
  // frame that seldom), by 35 mm when one of those is lost. That much is geometry, not judder, so the 20 mm
  // allowance grows with the widest gap between the packets the receiver had to draw from: the sender's own
  // record of when it sent them, a lost packet joining the gaps on either side of it.
  const after = await netStats(receiver.page);
  const lost = Math.max(0, after.lost - before.lost);
  // The receiver draws the past, so the first frames were drawn from packets sent before the sampling began.
  const from = sentFrom - Math.max(before.renderDelayMs, after.renderDelayMs) - 100;
  let first = sends.findIndex((t) => t > from);
  first = Math.max(0, (first < 0 ? sends.length : first) - 1);
  let packetGapMs = 0;
  for (let i = first; i + 1 + lost < sends.length; i++) {
    packetGapMs = Math.max(packetGapMs, sends[i + 1 + lost] - sends[i]);
  }
  const chord = 0.5 * (1 - Math.cos(packetGapMs / 2000)); // 0.5 m circle at 1 rad/s
  const radiusAllowed = Math.max(0.02, chord + 0.01);
  // The share of the time the buffer had to run dry because the sender's packets were further apart than it holds
  // back (bufferDelayMs in src/systems/net-system.ts: at most 200 ms, and on any runner slower than 130 ms a frame
  // exactly that). A frame drawn more than 200 ms after the newest packet was sent has nothing newer to draw towards,
  // whatever the code does: at 1 s frames that is four frames in five, and the check's "no more than half" failed
  // every nightly from 2026-12-16 with 21 to 24 of 25 (the sender's frames 0.9 to 1.6 s apart).
  let gapsMs = 0;
  let dryMs = 0;
  for (let i = first; i + 1 < sends.length; i++) {
    const gap = sends[i + 1] - sends[i];
    gapsMs += gap;
    dryMs += Math.max(0, gap - BUFFER_HOLDS_MS);
  }
  const dryShare = gapsMs > 0 ? dryMs / gapsMs : 0;
  // A step is left out when either of the two frames before it ran dry, so the share of steps left out is about
  // 1 - (1 - dryShare)^2: 70% dry left 24 of 25 out (2026-12-28). Half the frames as before, or that share and a
  // little more (lost packets, the frames' own unevenness).
  const starvedAllowed = Math.max(0.5, 1 - (1 - dryShare) ** 2 + 0.15) * samples.length;
  return {
    frames: samples.length,
    backwards,
    backSteps,
    maxRate,
    median,
    maxGapMs,
    radiusError,
    radiusAllowed,
    packetGapMs,
    lost,
    starved,
    dryShare,
    starvedAllowed,
  };
}

/** What a motion check found, for its line in the log. */
function motionDetail(m) {
  return (
    `${m.frames} frames, ${m.backwards} backward steps ${m.backSteps.join(' ')}, fastest ${m.maxRate.toFixed(2)} rad/s vs median ${m.median.toFixed(2)} ` +
    `(${m.starved} steps after a dry buffer not judged, ${Math.floor(m.starvedAllowed)} allowed: ` +
    `the sender's packets left the buffer nothing new ${(m.dryShare * 100).toFixed(0)}% of the time), ` +
    `longest frame ${m.maxGapMs.toFixed(0)} ms, off circle by ${(m.radiusError * 1000).toFixed(1)} mm ` +
    `(${(m.radiusAllowed * 1000).toFixed(0)} mm allowed: packets up to ${m.packetGapMs.toFixed(0)} ms apart, ${m.lost} lost)`
  );
}

/** Loudest level of the crewmate's voice over `ms`. */
function peakVoiceLevel(page, ms) {
  return page.evaluate(
    (duration) =>
      new Promise((resolve) => {
        let peak = 0;
        const end = performance.now() + duration;
        const tick = () => {
          peak = Math.max(peak, window.__net.voice.remoteLevel());
          if (performance.now() < end) setTimeout(tick, 10);
          else resolve(peak);
        };
        tick();
      }),
    ms,
  );
}

/**
 * What the tank sounds put out (the audio graph's own output, after the duck)
 * with nobody speaking and then with someone speaking: the page's voice
 * levels are held at silence, then at a speaking level, and the output
 * measured once the duck has settled each way.
 */
function measureDuckedOutput(page) {
  return page.evaluate(async () => {
    const voice = window.__net.voice;
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const settle = async (ok) => {
      const end = performance.now() + 20000;
      while (!ok(window.__audio.state().duckGain) && performance.now() < end) await sleep(50);
      await sleep(300);
    };
    // How many readings each level took is in the check's detail: a miss on CI (-9.9 dB, PR #249) had no cause found.
    const average = async (ms) => {
      let sum = 0;
      let n = 0;
      const end = performance.now() + ms;
      while (performance.now() < end) {
        sum += window.__audio.outputLevel();
        n++;
        await sleep(25);
      }
      readings.push(n);
      return sum / n;
    };
    const readings = [];
    try {
      voice.micLevel = () => 0;
      voice.remoteLevel = () => 0;
      await settle((g) => g > 0.99);
      const quiet = await average(2000);
      voice.micLevel = () => 0.05;
      await settle((g) => g < 0.255);
      const ducked = await average(2000);
      return { quiet, ducked, db: 20 * Math.log10(ducked / quiet), engineHz: window.__audio.state().engineHz, readings };
    } finally {
      delete voice.micLevel;
      delete voice.remoteLevel;
    }
  });
}

/**
 * The furthest the tank's sounds duck for the intercom over `ms`, dB (F1.12),
 * as the audio graph's own gain has it: what the player hears, not just
 * what the duck worked out. Done early once it reaches `enough` dB.
 */
function deepestDuck(page, ms, enough = -Infinity) {
  return page.evaluate(
    ([duration, enough]) =>
      new Promise((resolve) => {
        // The graph's gain as sampled between frames, and the deepest the page handed the graph in between (a duck
        // that lasts one slow frame is over before a sample can run: window.__audio.deepestDuck).
        const audio = window.__audio;
        audio.deepestDuck();
        let deepest = 0;
        const end = performance.now() + duration;
        const tick = () => {
          const now = 20 * Math.log10(Math.max(1e-6, audio.state().duckGain));
          deepest = Math.min(deepest, now, audio.deepestDuck());
          if (performance.now() < end && deepest > enough) setTimeout(tick, 20);
          else resolve(deepest);
        };
        tick();
      }),
    [ms, enough],
  );
}

/**
 * Wait until pose packets flow both ways. A freshly loaded page connects
 * before its first frames, so on a slow runner it can be seconds before it
 * sends poses or picks anything up.
 */
/**
 * A crew shares HQ (docs/game-menu.md): the field menu's Leave to HQ takes
 * both players to HQ's front page, the guest's press opens Missions on
 * both, the host's opens Capture the flag's briefing on both, and Free drive
 * → MOUNT UP from the guest closes HQ on both.
 */
async function sharedHq(a, b) {
  const [host, guest] = (await a.page.evaluate(() => window.__net.session.isHost)) ? [a, b] : [b, a];
  const hq = () =>
    Promise.all(
      [host, guest].map((p) =>
        p.page.evaluate(() => ({ page: window.__startScreen.page, shared: window.__startScreen.shared, game: window.__startScreen.game })),
      ),
    );
  const both = (label, test) =>
    waitFor(
      label,
      async () => {
        const s = await hq();
        return test(s) ? s : null;
      },
      10000,
    ).catch(() => null);
  // A game played a little first (docs/tank-park.md): the engine running, the tank moved, a gear in, the brake
  // the other way and the turret turned, on whichever page owns each.
  const pages = [host, guest];
  const seatsOf = await Promise.all(pages.map((p) => p.page.evaluate(() => window.__seats.mine)));
  const driverPage = pages[seatsOf.indexOf('driver')] ?? host;
  const gunnerPage = pages[seatsOf.indexOf('gunner')] ?? guest;
  const before = await host.page.evaluate(() => {
    const s = window.__drive.state();
    return { x: s.x, z: s.z, parks: window.__startScreen.parks };
  });
  const guestParks = await guest.page.evaluate(() => window.__startScreen.parks);
  const brakeAtStart = await driverPage.page.evaluate(() => window.__drive.controls().parkingBrake);
  await host.page.evaluate(
    ([x, z]) => {
      window.__drive.engine('start');
      window.__drive.place(x + 25, z + 15, 1);
    },
    [before.x, before.z],
  );
  await driverPage.page.evaluate((brake) => {
    window.__drive.set({ gear: 2 });
    window.__drive.set(null);
    window.__drive.parkingBrake(brake);
  }, !brakeAtStart);
  await gunnerPage.page.evaluate(() => window.__turret.aim(40, 5));
  const played = await waitFor(
    'the turret turned on both and the engine running',
    async () => {
      const yaws = await Promise.all(pages.map((p) => p.page.evaluate(() => window.__turret.state().yawDeg)));
      const s = await host.page.evaluate(() => window.__drive.state());
      return yaws.every((y) => Math.abs(y - 40) < 1) && s.running ? { yaws, running: s.running } : null;
    },
    10000,
  ).catch(() => null);
  await host.page.evaluate(() => window.__startScreen.click('field-hq'));
  const home = await both('both at HQ', (s) => s.every((x) => x.page === 'home'));
  // Leaving the game parks the tank for both (the host decides, the guest does its share on `tank-park`).
  const parkedNow = async () => {
    const s = await host.page.evaluate(() => {
      const d = window.__drive.state();
      return { x: d.x, z: d.z, speed: d.speed, running: d.running, gear: d.gear, coolant: d.coolant, damage: d.damage };
    });
    const yaws = await Promise.all(pages.map((p) => p.page.evaluate(() => Math.round(window.__turret.state().yawDeg * 10) / 10)));
    const controls = await driverPage.page.evaluate(() => {
      const c = window.__drive.controls();
      return { gear: c.gear, brake: c.parkingBrake, battery: c.battery, ignition: c.ignition, throttle: c.throttle };
    });
    const parks = await Promise.all(pages.map((p) => p.page.evaluate(() => window.__startScreen.parks)));
    return { s, yaws, controls, parks };
  };
  const parked = await waitFor(
    'the tank parked on both',
    async () => {
      const p = await parkedNow();
      const ok =
        !p.s.running &&
        p.s.gear === 0 &&
        Math.hypot(p.s.x - before.x, p.s.z - before.z) < 0.5 &&
        Math.abs(p.s.speed) < 0.05 &&
        p.yaws.every((y) => Math.abs(y) < 0.5) &&
        p.controls.gear === 0 &&
        p.controls.brake === brakeAtStart &&
        !p.controls.ignition &&
        p.parks[0] > before.parks &&
        p.parks[1] > guestParks;
      return ok ? p : null;
    },
    10000,
  ).catch(() => null);
  check(
    'Leaving a game for HQ parks the tank on both pages: at the start, engine off, neutral, brake as at the start, turret forward',
    played !== null && parked !== null,
    JSON.stringify({ played, parked: parked ?? (await parkedNow()), brakeAtStart }),
  );
  await guest.page.evaluate(() => window.__startScreen.click('hq-missions'));
  const list = await both('Missions on both', (s) => s.every((x) => x.page === 'list'));
  await host.page.evaluate(() => window.__startScreen.click('hq-item-0'));
  const brief = await both('the briefing on both', (s) => s.every((x) => x.page === 'brief' && x.game === 'ctf'));
  // The guest's Difficulty → Hard (docs/ctf.md, "Difficulty") goes through the host and shows on both, its help line under it.
  const difficultyOf = (p) =>
    p.page.evaluate(() => ({
      difficulty: window.__ctf.state().settings.difficulty,
      lit: window.__startScreen.selected('hq-row-0-2'),
      help: window.__startScreen.text('hq-row-0-help'),
    }));
  await guest.page.evaluate(() => window.__startScreen.click('hq-row-0-2'));
  const hard = await waitFor(
    'Hard on both pages',
    async () => {
      const d = await Promise.all([host, guest].map(difficultyOf));
      return d.every((x) => x.difficulty === 'hard' && x.lit && x.help.startsWith('Veteran enemy crews')) ? d : null;
    },
    8000,
  ).catch(() => null);
  check(
    "The guest's Difficulty → Hard on Capture the flag's briefing reaches the host and shows on both, its help line under it",
    hard !== null,
    JSON.stringify(hard ?? (await Promise.all([host, guest].map(difficultyOf)))),
  );
  // Back to Normal, so the capture the flag checks later play the match they always have.
  await host.page.evaluate(() => window.__startScreen.click('hq-row-0-1'));
  await waitFor(
    'Normal on both pages',
    async () => (await Promise.all([host, guest].map(difficultyOf))).every((x) => x.difficulty === 'normal'),
    8000,
  ).catch(() => null);
  // The Weather row (docs/weather.md), last on every briefing: the guest's Night goes through the host and lights on both.
  const weatherOf = (p, row) =>
    p.page.evaluate(
      (r) => ({
        ...window.__weather.state(),
        night: window.__startScreen.selected(`hq-row-${r}-5`),
        help: window.__startScreen.text(`hq-row-${r}-help`),
      }),
      row,
    );
  await guest.page.evaluate(() => window.__startScreen.click('hq-row-4-5'));
  const nightPick = await waitFor(
    'Night picked on both pages',
    async () => {
      const w = await Promise.all([host, guest].map((p) => weatherOf(p, 4)));
      return w.every((x) => x.pick === 'night' && x.night && x.help.startsWith('Moonlight only') && x.now === 'clear') ? w : null;
    },
    8000,
  ).catch(() => null);
  check(
    "The guest's Weather → Night on a briefing reaches the host and shows on both, the weather itself left till the game starts",
    nightPick !== null,
    JSON.stringify(nightPick ?? (await Promise.all([host, guest].map((p) => weatherOf(p, 4))))),
  );
  await host.page.evaluate(() => {
    window.__startScreen.click('hq-back');
    window.__startScreen.click('hq-back');
  });
  await both('home again', (s) => s.every((x) => x.page === 'home'));
  await guest.page.evaluate(() => window.__startScreen.click('hq-free'));
  await both("free drive's briefing", (s) => s.every((x) => x.page === 'brief' && x.game === 'free'));
  // Free drive in fog: the guest picks it (row 1, under the map) and mounts up; the host draws it and both are in it.
  await guest.page.evaluate(() => window.__startScreen.click('hq-row-1-3'));
  await waitFor('Fog picked on the host', () => host.page.evaluate(() => window.__weather.state().pick === 'fog'), 8000).catch(() => null);
  await guest.page.evaluate(() => window.__startScreen.click('hq-go'));
  const gone = await both('HQ shut on both', (s) => s.every((x) => x.page === null && x.shared === null));
  const inFog = await waitFor(
    'both pages in fog',
    async () => {
      const w = await Promise.all([host, guest].map((p) => p.page.evaluate(() => window.__weather.state())));
      return w.every((x) => x.now === 'fog' && x.fog.far === w[0].fog.far && x.sightLimit < 200) ? w : null;
    },
    8000,
  ).catch(() => null);
  check(
    'MOUNT UP puts the picked weather on for both: the host decides, the guest is told, and the fog closes in on both pages',
    inFog !== null,
    JSON.stringify(inFog ?? (await Promise.all([host, guest].map((p) => p.page.evaluate(() => window.__weather.state()))))),
  );
  // Back to a clear day for the checks after.
  await host.page.evaluate(() => {
    window.__weather.pick('clear');
    window.__weather.set('clear');
  });
  await waitFor(
    'clear again on both',
    async () =>
      (await Promise.all([host, guest].map((p) => p.page.evaluate(() => window.__weather.state().now)))).every((w) => w === 'clear'),
    8000,
  ).catch(() => null);
  // These pages' Engine start is Running (`engine=running`): MOUNT UP finds the engine running again.
  const runningAgain = await waitFor(
    'the engine running after MOUNT UP',
    () => host.page.evaluate(() => window.__drive.state().running),
    5000,
  ).catch(() => false);
  check(
    'MOUNT UP after HQ: a driver whose Engine start is Running finds the engine running',
    runningAgain === true,
    JSON.stringify(
      await host.page.evaluate(() => {
        const s = window.__drive.state();
        return { running: s.running, gear: s.gear };
      }),
    ),
  );
  check(
    "A crew shares HQ: Leave to HQ takes both there, either player's press shows on both, and MOUNT UP shuts it on both",
    home !== null && list !== null && brief !== null && gone !== null,
    JSON.stringify({ home, list, brief, gone: gone ?? (await hq()) }),
  );
}

async function waitForPoses(pages, count = 30) {
  const received = () => Promise.all(pages.map((p) => p.page.evaluate(() => window.__net.received)));
  const start = await received();
  // A pair opened first on a cold runner (NET_PART=4 opens its lagged pair straight away) loads its pages and
  // compiles their shaders before it sends much: 20 s wasn't always enough there. A longer limit costs nothing when quick.
  await waitFor('pose packets both ways', async () => (await received()).every((n, i) => n - start[i] >= count), 60000);
}

/**
 * Where each seat's crewmate's hips are drawn, hull space: the seat's
 * cushion plus hipPoint's offset (src/sim/cabin.ts), the gunner's turned
 * with the turret (facing forward until F1.8) about its ring at z = 0.2.
 */
// The gunner's 4 cm higher since its seat sits up over the eye point (GUNNER_SIT_UP, 2026-11-28).
const HIPS = { driver: [-0.5, 0.56, -1.41], gunner: [0.4, 1.31, 0.16] };

/**
 * Seats (F1.1): the host decides. The host keeps the seat they had
 * (`hostSeat`: the driver's for a new crew) and the guest gets the other;
 * the guest asks for the host's seat from the game menu, the host agrees
 * and both swap (F1.2); each draws the crewmate's legs at the crewmate's
 * seat. Then the host asks to swap back and the guest agrees.
 */
async function seatChecks(host, guest, label, hostSeat = 'driver') {
  const other = { driver: 'gunner', gunner: 'driver' };
  const seats = () =>
    Promise.all(
      [host, guest].map((p) =>
        p.page.evaluate(() => ({
          mine: window.__seats.mine,
          crew: window.__seats.crew,
          legs: window.__debug.world.scene.getObjectByName('Crew 2 Body')?.position.toArray(),
        })),
      ),
    );
  const legsAt = (s, seat) => s.legs !== undefined && Math.hypot(...s.legs.map((v, i) => v - HIPS[seat][i])) < 0.01;
  const seated = (hostSeat, guestSeat) =>
    waitFor(
      `the host in the ${hostSeat}'s seat and the guest in the ${guestSeat}'s`,
      async () => {
        const [h, g] = await seats();
        return h.mine === hostSeat &&
          h.crew === guestSeat &&
          g.mine === guestSeat &&
          g.crew === hostSeat &&
          legsAt(h, guestSeat) &&
          legsAt(g, hostSeat)
          ? [h, g]
          : null;
      },
      8000,
    ).catch(() => null);
  const start = await seated(hostSeat, other[hostSeat]);
  check(
    `The host sits in the ${hostSeat}'s seat and the guest in the other, each sees the other's legs in their seat (${label})`,
    start !== null,
    JSON.stringify(start ?? (await seats())),
  );
  // A swap needs both players (F1.2): the guest asks, the host's page says so, and nothing moves until the host agrees.
  const swaps = () =>
    Promise.all(
      [host, guest].map((p) =>
        p.page.evaluate(() => ({
          swap: window.__seats.swap,
          sign: window.__seats.swapSign,
          button: window.__gameMenu.text('menu-swap'),
          mine: window.__seats.mine,
        })),
      ),
    );
  await guest.page.evaluate((seat) => window.__practice.sitIn(seat), hostSeat);
  const offered = await waitFor(
    "the host to hear the guest's ask",
    async () => {
      const [h, g] = await swaps();
      // The menu redraws on its next frame.
      return h.swap === 'offered' && g.swap === 'asked' && h.button === 'Agree to swap' ? [h, g] : null;
    },
    8000,
  ).catch(() => null);
  const unmoved = offered && offered[0].mine === hostSeat && offered[1].mine === other[hostSeat];
  check(
    `The guest asking for the host's seat asks the host, who is told how to agree, and nobody moves yet (${label})`,
    offered !== null &&
      unmoved &&
      offered[0].button === 'Agree to swap' &&
      offered[0].sign.startsWith('Your crewmate asks to swap seats') &&
      offered[1].button === 'Asked...',
    JSON.stringify(offered ?? (await swaps())),
  );
  await host.page.evaluate(() => window.__gameMenu.click('menu-swap'));
  const swapped = await seated(other[hostSeat], hostSeat);
  const cleared = (await swaps()).every((s) => s.swap === 'none');
  check(`When the host agrees, both players swap (${label})`, swapped !== null && cleared, JSON.stringify(swapped ?? (await seats())));
  // And the other way round: the host asks, the guest agrees from the menu's Swap seats.
  // The host now sits in the guest's old seat: they ask for their own back.
  await host.page.evaluate((seat) => window.__practice.sitIn(seat), hostSeat);
  const asked = await waitFor(
    "the guest to hear the host's ask",
    async () => {
      const [h, g] = await swaps();
      return h.swap === 'asked' && g.swap === 'offered' ? [h, g] : null;
    },
    8000,
  ).catch(() => null);
  await guest.page.evaluate(() => window.__gameMenu.click('menu-swap'));
  const back = await seated(hostSeat, other[hostSeat]);
  check(
    `The host asking to swap back waits for the guest, who agrees, and both swap back (${label})`,
    asked !== null && back !== null,
    JSON.stringify(back ?? asked ?? (await seats())),
  );

  // The driver's convoy position (docs/convoy-seat.md): the driver raises their seat and the gunner's page draws them
  // raised, their hatch's lid open; lowered, back as before.
  const [driver, gunner] = hostSeat === 'driver' ? [host, guest] : [guest, host];
  const raisedOnGunner = () =>
    gunner.page.evaluate(() => ({
      crew: window.__convoy.state().crew,
      lid: window.__interior.state().lids.driver,
      legs: window.__debug.world.scene.getObjectByName('Crew 2 Body')?.position.toArray(),
    }));
  for (const up of [true, false]) {
    await driver.page.evaluate((u) => window.__convoy.headOut(u), up);
    const seen = await waitFor(
      `the gunner's page to draw the driver's seat ${up ? 'raised' : 'lowered'}`,
      async () => {
        const g = await raisedOnGunner();
        const lift = g.legs ? g.legs[1] - HIPS.driver[1] : NaN;
        return g.crew === up && (up ? lift > 0.25 && g.lid : Math.abs(lift) < 0.01) ? g : null;
      },
      8000,
    ).catch(() => null);
    check(
      `The driver ${up ? 'raising' : 'lowering'} their seat to ${up ? 'drive head out' : 'drive closed down'}: the gunner's page draws them ${up ? 'raised, their lid open' : 'back in the seat'} (${label})`,
      seen !== null,
      JSON.stringify(seen ?? (await raisedOnGunner())),
    );
    if (up) {
      // No gun stop for now (John, 2026-11-08): the gunner's turret turns past the head-out driver's hatch, on both pages.
      await gunner.page.evaluate(() => {
        window.__turret.forward();
        window.__turret.crank(10);
      });
      const turrets = () =>
        Promise.all(
          [gunner, driver].map((p) =>
            p.page.evaluate(() => ({ yaw: window.__turret.state().yawDeg, stops: window.__turret.headOutStops })),
          ),
        );
      const turned = await waitFor(
        'the turret turned 20° left on both pages',
        async () => {
          const [g, d] = await turrets();
          return g.stops === 0 && g.yaw > 19 && Math.abs(d.yaw - g.yaw) < 0.5 ? [g, d] : null;
        },
        8000,
      ).catch(() => null);
      check(
        `With the driver's head out, the gunner's crank still turns the turret 20° left past their hatch, on both pages (${label})`,
        turned !== null,
        JSON.stringify(turned ?? (await turrets())),
      );
      await gunner.page.evaluate(() => window.__turret.forward());
    }
  }

  // The hatches (docs/hatches.md): the host decides. Raising the seat opened the driver's hatch, and it stays open on
  // both pages; each player's latch (here its hook, as the latch calls it) opens and shuts their own hatch on both
  // pages; the guest's menu opens both and shuts both.
  const hatchesOn = () =>
    Promise.all(
      [host, guest].map((p) =>
        p.page.evaluate(() => {
          const h = window.__hatches.state();
          return { wanted: h.wanted, lids: h.lids, lit: window.__interior.state().look };
        }),
      ),
    );
  const bothShow = (label2, driverOpen, gunnerOpen) =>
    waitFor(
      label2,
      async () => {
        const all = await hatchesOn();
        return all.every(
          (h) =>
            h.wanted.driver === driverOpen &&
            h.wanted.gunner === gunnerOpen &&
            h.lids.driver === (driverOpen ? 1 : 0) &&
            h.lids.gunner === (gunnerOpen ? 1 : 0) &&
            h.lit.driverHatch === driverOpen &&
            h.lit.gunnerHatch === gunnerOpen,
        )
          ? all
          : null;
      },
      8000,
    ).catch(() => null);
  const leftOpen = await bothShow("the driver's hatch open on both pages", true, false);
  check(
    `Raising the seat opened the driver's hatch, and it stays open on both pages once the seat is down (${label})`,
    leftOpen !== null,
    JSON.stringify(leftOpen ?? (await hatchesOn())),
  );
  await driver.page.evaluate(() => window.__hatches.set('driver', false));
  await gunner.page.evaluate(() => window.__hatches.set('gunner', true));
  const levers = await bothShow("the driver's hatch shut and the gunner's open on both pages", false, true);
  check(
    `The driver's latch shuts their hatch and the gunner's opens theirs, the lids and daylight the same on both pages (${label})`,
    levers !== null,
    JSON.stringify(levers ?? (await hatchesOn())),
  );
  await guest.page.evaluate(() => window.__gameMenu.click('row-hatches-0'));
  const allOpen = await bothShow('both hatches open on both pages', true, true);
  await guest.page.evaluate(() => window.__gameMenu.click('row-hatches-3'));
  const allShut = await bothShow('both hatches shut on both pages', false, false);
  check(
    `The guest's menu opens both hatches and shuts both, on both pages (${label})`,
    allOpen !== null && allShut !== null,
    JSON.stringify(allShut ?? allOpen ?? (await hatchesOn())),
  );
}

/**
 * Plain hedges (docs/hedge-gaps.md): the host decides the gaps. A piece the host breaks (as its tank pushing through
 * one does) is a gap on the guest's page too, gone from its obstacles so it stops and hides nothing there either; the
 * guest can't break one itself; mended, every piece stands on both pages again.
 */
async function hedgeChecks(host, guest, label) {
  const state = (p) => p.page.evaluate(() => window.__hedges.state());
  const [h0, g0] = await Promise.all([state(host), state(guest)]);
  const piece = await host.page.evaluate(() => window.__hedges.spot()?.piece ?? -1);
  const guestTried = await guest.page.evaluate((k) => window.__hedges.open(k), piece);
  const opened = await host.page.evaluate((k) => window.__hedges.open(k), piece);
  const seen = await waitFor(
    "the gap on the guest's page",
    async () => {
      // Drawn flattened as on the host's page too (none drawn on a page without its ground).
      const [h, g] = await Promise.all([state(host), state(guest)]);
      return g.gaps.includes(piece) && g.obstacles === g0.obstacles - 1 && g.flattened === h.flattened ? g : null;
    },
    10000,
  ).catch(() => null);
  check(
    `A plain hedge piece the host breaks is a gap on the guest's page too, gone from its obstacles; the guest can't break one (${label})`,
    h0.plain && g0.plain && h0.obstacles === g0.obstacles && piece >= 0 && !guestTried && opened && seen !== null,
    `piece ${piece}, host ${JSON.stringify(await state(host))}, guest ${JSON.stringify(seen ?? (await state(guest)))}, guest tried ${guestTried}`,
  );
  await host.page.evaluate(() => window.__hedges.mend());
  const mended = await waitFor(
    'every hedge standing on both pages',
    async () => {
      const all = await Promise.all([state(host), state(guest)]);
      return all.every((s, i) => s.gaps.length === 0 && s.flattened === 0 && s.obstacles === [h0, g0][i].obstacles) ? all : null;
    },
    10000,
  ).catch(() => null);
  check(
    `Mended, every plain hedge piece stands on both pages again (${label})`,
    mended !== null,
    JSON.stringify(mended ?? (await state(guest))),
  );
  // The host's tank noses into a piece: it goes over on both pages, worked out from the tank each draws, and stands again once it backs off.
  const was = await host.page.evaluate(() => window.__drive.state());
  const pressed = await host.page.evaluate(() => window.__hedges.press());
  const fall = (p) => p.page.evaluate((k) => window.__hedges.falls().find(([piece]) => piece === k)?.[1] ?? 0, pressed);
  const down = await waitFor(
    'the pressed piece down on both pages',
    async () => {
      const [h, g] = await Promise.all([fall(host), fall(guest)]);
      return h === 1 && g === 1 ? { h, g } : null;
    },
    // A piece goes over in 0.45 s and stands in 1.2 s of game time, which moves on by at most 0.1 s a frame: at a
    // runner's 1 s frames standing again takes 12 frames or more, past the 10 s this waited (up null, 2026-12-23 to -27).
    40000,
  ).catch(() => null);
  const unbroken = (await Promise.all([state(host), state(guest)])).every((s) => s.gaps.length === 0);
  const still = Math.abs((await host.page.evaluate(() => window.__drive.state())).speed);
  await host.page.evaluate(([x, z, h]) => window.__drive.place(x, z, h), [was.x, was.z, was.heading]);
  const up = await waitFor(
    'the piece standing again on both pages',
    async () => ((await fall(host)) === 0 && (await fall(guest)) === 0 ? true : null),
    40000,
  ).catch(() => null);
  check(
    `A piece the host's tank noses into falls over on the guest's page too, unbroken, and stands again once the tank backs off (${label})`,
    pressed >= 0 && down !== null && unbroken && up !== null,
    `piece ${pressed}, down ${JSON.stringify(down ?? [await fall(host), await fall(guest)])}, unbroken ${unbroken} (speed ${still.toFixed(2)} m/s), up ${up}`,
  );
  await host.page.evaluate(() => window.__hedges.mend());
}

/**
 * The tank drive (F1.4): the host runs the tank whichever seat it sits in.
 * The guest takes the driver's seat (the host agreeing to the swap) and drives with both tillers forwards;
 * the host's tank pulls away and the guest draws it moving smoothly close
 * behind; let go, both see it stop at the same spot; the guest's Back to
 * start parks it. Then the host drives and the guest sees it move. Seats
 * go back as they were. `host` drives first from the driver's seat.
 */
async function driveChecks(host, guest, label) {
  const tank = (p) => p.page.evaluate(() => window.__drive.state());
  // The host's word on the seats first (a fresh crew): the host drives, the guest gunner.
  await waitFor(
    "the host in the driver's seat",
    async () =>
      (await host.page.evaluate(() => window.__drive.driver())) === 'me' &&
      (await guest.page.evaluate(() => window.__drive.driver())) === 'crew',
    8000,
  );
  // A swap needs both (F1.2): the guest asks, the host agrees.
  await guest.page.evaluate(() => window.__practice.sitIn('driver'));
  await waitFor('the host to hear the ask', async () => (await host.page.evaluate(() => window.__seats.swap)) === 'offered', 8000);
  await host.page.evaluate(() => window.__gameMenu.click('menu-swap'));
  await waitFor(
    "the guest in the driver's seat",
    async () =>
      (await guest.page.evaluate(() => window.__drive.driver())) === 'me' &&
      (await host.page.evaluate(() => window.__drive.driver())) === 'crew',
    8000,
  );
  await host.page.evaluate(() => window.__drive.reset());
  // F1.17: with the engine stopped, the guest driver holds the starter; the host's engine cranks and catches, and both see it run.
  await host.page.evaluate(() => window.__drive.engine('stop'));
  await waitFor('both to see the engine stopped', async () => !(await tank(host)).running && !(await tank(guest)).running, 8000).catch(
    () => null,
  );
  await guest.page.evaluate(() => window.__drive.set({ starter: true }));
  let cranked = false;
  const started = await waitFor(
    "the guest's starter to start the host's engine",
    async () => {
      const [h, g] = await Promise.all([tank(host), tank(guest)]);
      cranked ||= h.cranking || g.cranking;
      return h.running && g.running ? { h, g } : null;
    },
    10000,
  ).catch(() => null);
  await guest.page.evaluate(() => window.__drive.set(null));
  check(
    `The guest driver's starter cranks the host's engine and it catches, both seeing it run (${label})`,
    started !== null && cranked,
    started
      ? `${started.h.rpm.toFixed(0)} rpm on the host, ${started.g.rpm.toFixed(0)} drawn by the guest`
      : JSON.stringify(await tank(host)),
  );
  // F1.18: the guest driver's parking brake reaches the host: the tank stays put and the host's lamp lights.
  await guest.page.evaluate(() => window.__drive.set({ left: 1, right: 1, parkingBrake: true }));
  // Wait for the lamp, not a time: at 150 ms and 400 ms frames the guest's packet can take more than 1.5 s to light it.
  await waitFor(
    "the host's parking brake lamp",
    async () => (await host.page.evaluate(() => window.__driverStation.engine().lamps.brake)) || null,
    8000,
  ).catch(() => null);
  await new Promise((r) => setTimeout(r, 1500));
  const held = { t: await tank(host), lamp: await host.page.evaluate(() => window.__driverStation.engine().lamps.brake) };
  check(
    `The guest driver's parking brake holds the host's tank against the tillers, the host's lamp lit (${label})`,
    Math.abs(held.t.speed) < 0.01 && held.lamp,
    `${held.t.speed.toFixed(2)} m/s, lamp ${held.lamp}`,
  );
  await guest.page.evaluate(() => window.__drive.set({ left: 1, right: 1 }));
  const going = await waitFor(
    "the host's tank to pull away",
    async () => {
      const [h, g] = await Promise.all([tank(host), tank(guest)]);
      return h.speed > 2 && g.speed > 1.5 ? { h, g } : null;
    },
    15000,
  ).catch(() => null);
  const ahead = going ? Math.abs(going.h.z - going.g.z) : NaN;
  check(
    `The guest driver's tillers drive the host's tank, and the guest sees it move close behind (${label})`,
    going !== null && going.h.z < -1 && ahead < going.h.speed * 0.6 + 0.3,
    going
      ? `host at ${going.h.speed.toFixed(1)} m/s, z ${going.h.z.toFixed(2)}; guest draws ${going.g.speed.toFixed(1)} m/s, z ${going.g.z.toFixed(2)}`
      : JSON.stringify(await Promise.all([tank(host), tank(guest)])),
  );
  // The driver's station (F1.5): the host's page draws the guest's tillers forwards.
  const hostSees = await waitFor(
    "the host to draw the guest's tillers",
    async () => {
      const st = await host.page.evaluate(() => window.__driverStation.state());
      return st.angles.tillerLeft > 15 && st.angles.tillerRight > 15 ? st : null;
    },
    5000,
  ).catch(() => null);
  check(
    `The host's page draws the guest driver's tillers where the guest pushed them (${label})`,
    hostSees !== null,
    hostSees
      ? `${hostSees.angles.tillerLeft.toFixed(1)}° and ${hostSees.angles.tillerRight.toFixed(1)}°`
      : JSON.stringify(await host.page.evaluate(() => window.__driverStation.state().angles)),
  );
  // The periscopes (F1.6, F1.19): each seat's page owns its own. The guest driver's is drawn turned on the host's page and
  // the host gunner's on the guest's; the host's Ahead turns its own and asks the guest's page to turn the driver's.
  const periscope = (p, id) => p.page.evaluate((which) => window.__periscope[which].state(), id);
  await guest.page.evaluate(() => window.__periscope.driver.turn(60));
  await host.page.evaluate(() => window.__periscope.gunner.turn(-40));
  const scoped = await waitFor(
    "each page to draw the other's periscope turned",
    async () => {
      const [hd, gd, hg, gg] = await Promise.all([
        periscope(host, 'driver'),
        periscope(guest, 'driver'),
        periscope(host, 'gunner'),
        periscope(guest, 'gunner'),
      ]);
      return gd.owner &&
        !hd.owner &&
        hg.owner &&
        !gg.owner &&
        Math.abs(hd.angleDeg - 60) < 0.5 &&
        Math.abs(gd.angleDeg - 60) < 0.01 &&
        Math.abs(gg.angleDeg + 40) < 0.5 &&
        Math.abs(hg.angleDeg + 40) < 0.01
        ? { hd, gd, hg, gg }
        : null;
    },
    // The follower eases at most 0.1 s a frame: at CI's 1-2 s software frames 5 s was two or three frames, short of
    // the 0.5° (it failed that way on several PRs on 2026-12-21, stopped at 58.9° and 59.85° of 60°).
    20000,
  ).catch(() => null);
  check(
    `Each page draws the other seat's periscope turned where its owner turned it (${label})`,
    scoped !== null,
    scoped
      ? `the host draws the driver's at ${scoped.hd.angleDeg.toFixed(2)}° for ${scoped.gd.angleDeg.toFixed(2)}° (${scoped.hd.received} packets), the guest the gunner's at ${scoped.gg.angleDeg.toFixed(2)}° for ${scoped.hg.angleDeg.toFixed(2)}° (${scoped.gg.received} packets)`
      : JSON.stringify(
          await Promise.all([periscope(host, 'driver'), periscope(guest, 'driver'), periscope(host, 'gunner'), periscope(guest, 'gunner')]),
        ),
  );
  await host.page.evaluate(() => window.__gameMenu.click('menu-periscope-ahead'));
  const scopeAhead = await waitFor(
    'both periscopes ahead',
    async () => {
      const [hd, gd, hg, gg] = await Promise.all([
        periscope(host, 'driver'),
        periscope(guest, 'driver'),
        periscope(host, 'gunner'),
        periscope(guest, 'gunner'),
      ]);
      return Math.abs(gd.angleDeg) < 0.01 && Math.abs(hd.angleDeg) < 0.5 && Math.abs(hg.angleDeg) < 0.01 && Math.abs(gg.angleDeg) < 0.5
        ? hd
        : null;
    },
    5000,
  ).catch(() => null);
  check(
    `The gunner's Sights → Periscopes → Ahead turns both periscopes ahead on both pages (${label})`,
    scopeAhead !== null,
    scopeAhead
      ? ''
      : JSON.stringify(
          await Promise.all([periscope(host, 'driver'), periscope(guest, 'driver'), periscope(host, 'gunner'), periscope(guest, 'gunner')]),
        ),
  );
  // How smoothly the guest draws it: the distance driven, frame by frame, never goes back or jumps.
  const steps = await guest.page.evaluate(
    () =>
      new Promise((resolve) => {
        const out = [];
        const start = performance.now();
        const frame = () => {
          out.push(window.__drive.state().odometer);
          // 2 s, and on a slow runner on until there are enough frames to judge, up to ten times that (6 s gave 10 frames at 600 ms a frame, PR #136).
          const took = performance.now() - start;
          if (took < 2000 || (out.length < 16 && took < 20000)) requestAnimationFrame(frame);
          else resolve(out);
        };
        requestAnimationFrame(frame);
      }),
  );
  const deltas = steps.slice(1).map((v, i) => v - steps[i]);
  const sorted = [...deltas].sort((a, b) => a - b);
  const median = sorted[Math.floor(sorted.length / 2)] ?? 0;
  const backwards = deltas.filter((d) => d < -1e-4).length;
  const biggest = sorted.at(-1) ?? 0;
  check(
    `The guest draws the moving tank smoothly (${label})`,
    deltas.length >= 10 && backwards === 0 && biggest < Math.max(0.05, median * 5),
    `${deltas.length} frames, ${backwards} backward steps, median ${(median * 100).toFixed(1)} cm, largest ${(biggest * 100).toFixed(1)} cm a frame`,
  );
  await guest.page.evaluate(() => window.__drive.set(null));
  const stopped = await waitFor(
    'both to see the tank stop',
    async () => {
      const [h, g] = await Promise.all([tank(host), tank(guest)]);
      return h.speed === 0 && Math.abs(g.speed) < 0.01 && Math.hypot(h.x - g.x, h.z - g.z) < 0.02 ? { h, g } : null;
      // The tank's clock moves on at most 0.25 s a frame: at a frame a second it takes 16 s to run down from 4 m/s.
    },
    40000,
  ).catch(() => null);
  // On a miss, say whether the guest's packets stopped coming or its page stopped drawing (seen once on a slow runner, PR #136).
  const stopMiss = async () => {
    const link = (p) =>
      p.page.evaluate(
        () =>
          new Promise((resolve) => {
            const d = window.__drive;
            const at = { sent: d.sent, received: d.received, late: d.lateFrames };
            let frames = 0;
            const start = performance.now();
            const frame = () => {
              frames++;
              if (performance.now() - start < 1000) requestAnimationFrame(frame);
            };
            requestAnimationFrame(frame);
            setTimeout(() => resolve({ ...at, receivedAfter1s: d.received, framesIn1s: frames }), 1000);
          }),
      );
    const [h, g, hl, gl] = await Promise.all([tank(host), tank(guest), link(host), link(guest)]);
    const brief = (t) => ({ z: t.z, speed: t.speed, accel: t.accel, rpm: t.rpm, gear: t.gear });
    return JSON.stringify({ host: brief(h), guest: brief(g), hostLink: hl, guestLink: gl });
  };
  check(
    `Let go, both see the tank stop at the same spot (${label})`,
    stopped !== null,
    stopped ? `at z ${stopped.h.z.toFixed(2)}` : await stopMiss(),
  );
  await guest.page.evaluate(() => window.__gameMenu.click('menu-drive-reset'));
  const home = await waitFor(
    'the tank back at its start',
    async () => {
      const [h, g] = await Promise.all([tank(host), tank(guest)]);
      return Math.hypot(h.x, h.z) < 0.01 && Math.hypot(g.x, g.z) < 0.01 ? h : null;
    },
    8000,
  ).catch(() => null);
  check(`The guest's Back to start parks the host's tank (${label})`, home !== null);

  // Back as they were: the host drives, and the guest sees it.
  await guest.page.evaluate(() => window.__practice.sitIn('gunner'));
  await waitFor('the host to hear the ask', async () => (await host.page.evaluate(() => window.__seats.swap)) === 'offered', 8000);
  await host.page.evaluate(() => window.__gameMenu.click('menu-swap'));
  await waitFor("the host in the driver's seat", async () => (await host.page.evaluate(() => window.__drive.driver())) === 'me', 8000);
  await host.page.evaluate(() => window.__drive.set({ left: 1, right: 1, throttle: 1 }));
  const hostDrives = await waitFor(
    'the guest to see the host drive',
    async () => {
      const g = await tank(guest);
      return g.speed > 1 ? g : null;
    },
    15000,
  ).catch(() => null);
  // The guest gunner's page draws the host driver's levers and reads the host's tank on its gauges.
  const guestSees = await waitFor(
    "the guest to draw the host's levers",
    async () => {
      const [st, gauges, h] = await Promise.all([
        guest.page.evaluate(() => window.__driverStation.state()),
        guest.page.evaluate(() => window.__driverStation.gauges()),
        tank(host),
      ]);
      return st.angles.tillerLeft > 15 && st.angles.throttle > 35 && Math.abs(gauges.rpm - h.rpm) < 200 ? { st, gauges, h } : null;
    },
    8000,
  ).catch(() => null);
  check(
    `The guest's page draws the host driver's tillers and throttle, and its gauges read the host's tank (${label})`,
    guestSees !== null,
    guestSees
      ? `tillers ${guestSees.st.angles.tillerLeft.toFixed(1)}°, throttle ${guestSees.st.angles.throttle.toFixed(1)}°, ${guestSees.gauges.rpm.toFixed(0)} rpm for the host's ${guestSees.h.rpm.toFixed(0)}`
      : JSON.stringify(await guest.page.evaluate(() => ({ ...window.__driverStation.state(), gauges: window.__driverStation.gauges() }))),
  );
  await host.page.evaluate(() => window.__drive.set(null));
  check(
    `The host drives from the driver's seat and the guest sees it (${label})`,
    hostDrives !== null,
    hostDrives ? `${hostDrives.speed.toFixed(1)} m/s` : JSON.stringify(await tank(guest)),
  );
  await waitFor('the tank to stop', async () => (await tank(host)).speed === 0, 15000).catch(() => null);
  await host.page.evaluate(() => window.__drive.reset());
}

/**
 * The turret (F1.8): the gunner's page owns it. With the host driving and
 * the guest in the gunner's seat (a fresh crew), the guest's power traverse
 * turns its own turret at once and the host sees it turn close behind,
 * smoothly; the guest's elevation reaches the host; the host's Forward (it
 * isn't the gunner) asks the guest's page, and both see the turret back
 * straight ahead. The driver's Practice lay on the 250 m target (F1.9) asks
 * the gunner's page too, and both see the gun on the target's mark.
 */
async function turretChecks(host, guest, label) {
  const turret = (p) => p.page.evaluate(() => window.__turret.state());
  await waitFor(
    "the guest in the gunner's seat",
    async () => (await guest.page.evaluate(() => window.__turret.owner())) && !(await host.page.evaluate(() => window.__turret.owner())),
    8000,
  );
  await guest.page.evaluate(() => window.__turret.forward());
  await waitFor(
    'the turret forward on both',
    async () => {
      const [h, g] = await Promise.all([turret(host), turret(guest)]);
      return Math.abs(h.yaw) < 1e-3 && Math.abs(g.yaw) < 1e-3;
    },
    8000,
  ).catch(() => null);
  // When the gunner's page last began a frame, to know how old a reading of its turret is.
  await guest.page.evaluate(() => {
    if (window.__frameAt !== undefined) return;
    const tick = () => {
      window.__frameAt = performance.now();
      requestAnimationFrame(tick);
    };
    tick();
  });
  await guest.page.evaluate(() => window.__turret.set({ traverse: 1 }));
  const turning = await waitFor(
    'the host to see the turret turn',
    async () => {
      const [h, g] = await Promise.all([
        turret(host),
        guest.page.evaluate(() => ({ ...window.__turret.state(), frameAgeMs: performance.now() - window.__frameAt })),
      ]);
      return h.yawDeg > 3 ? { h, g } : null;
    },
    15000,
  ).catch(() => null);
  // The two pages are read at nearly the same moment, not the same one: on a clean link the host can be a few
  // milliseconds further on (3.57° to the gunner's 3.52° at 6°/s), so it may lead by up to 0.1 s of turning.
  // That is against where the gunner's turret is now, and its page only knows where it was at its last frame: the
  // host carries the turret on at its rate between the gunner's packets. On a slow runner the gunner's frames are
  // 400 ms apart, so the host may also lead by the turning since the frame the gunner's reading comes from.
  const lead = turning ? turning.h.yawDeg - turning.g.yawDeg : 0;
  check(
    `The gunner's power traverse turns the turret on the gunner's page at once, and the host sees it close behind (${label})`,
    turning !== null && lead <= turning.g.rateDeg * (0.1 + turning.g.frameAgeMs / 1000) && -lead < turning.g.rateDeg * 0.6 + 0.5,
    turning
      ? `gunner ${turning.g.yawDeg.toFixed(2)}° at ${turning.g.rateDeg.toFixed(1)}°/s, its frame ${turning.g.frameAgeMs.toFixed(0)} ms old; host draws ${turning.h.yawDeg.toFixed(2)}°`
      : JSON.stringify(await Promise.all([turret(host), turret(guest)])),
  );
  // How smoothly the host draws it: frame by frame it never goes back or jumps.
  const steps = await host.page.evaluate(
    () =>
      new Promise((resolve) => {
        const out = [];
        const start = performance.now();
        const frame = () => {
          out.push(window.__turret.state().yaw);
          // 2 s, and on a slow runner on until there are enough frames to judge, up to ten times that (6 s gave 10 frames at 600 ms a frame, PR #136).
          const took = performance.now() - start;
          if (took < 2000 || (out.length < 16 && took < 20000)) requestAnimationFrame(frame);
          else resolve(out);
        };
        requestAnimationFrame(frame);
      }),
  );
  const deltas = steps.slice(1).map((v, i) => Math.atan2(Math.sin(v - steps[i]), Math.cos(v - steps[i])));
  const sorted = [...deltas].sort((a, b) => a - b);
  const median = sorted[Math.floor(sorted.length / 2)] ?? 0;
  const backwards = deltas.filter((d) => d < -1e-5).length;
  const biggest = sorted.at(-1) ?? 0;
  check(
    `The host draws the traversing turret smoothly (${label})`,
    deltas.length >= 10 && backwards === 0 && biggest < Math.max(0.01, median * 5),
    `${deltas.length} frames, ${backwards} backward steps, median ${((median * 180) / Math.PI).toFixed(2)}°, largest ${((biggest * 180) / Math.PI).toFixed(2)}° a frame`,
  );
  await guest.page.evaluate(() => window.__turret.set({ traverse: 0, elevation: 5 }));
  const laid = await waitFor(
    'both to see the turret stop and the gun at +5°',
    async () => {
      const [h, g] = await Promise.all([turret(host), turret(guest)]);
      const same = Math.abs(Math.atan2(Math.sin(h.yaw - g.yaw), Math.cos(h.yaw - g.yaw))) < 2e-3;
      return h.rate === 0 && g.rate === 0 && same && Math.abs(h.elevationDeg - 5) < 0.05 ? { h, g } : null;
    },
    15000,
  ).catch(() => null);
  check(
    `Stopped and elevated, both see the turret and gun laid the same (${label})`,
    laid !== null,
    laid
      ? `turret ${laid.h.yawDeg.toFixed(2)}°, gun ${laid.h.elevationDeg.toFixed(2)}°`
      : JSON.stringify(await Promise.all([turret(host), turret(guest)])),
  );
  await guest.page.evaluate(() => window.__turret.set(null));
  await host.page.evaluate(() => window.__practice.turretForward());
  const home = await waitFor(
    'the turret forward',
    async () => {
      const [h, g] = await Promise.all([turret(host), turret(guest)]);
      return Math.abs(h.yaw) < 1e-3 && Math.abs(g.yaw) < 1e-3 && Math.abs(h.elevation) < 1e-3 && g.elevation === 0 ? h : null;
    },
    8000,
  ).catch(() => null);
  check(
    `The driver's Forward puts the gunner's turret straight ahead (${label})`,
    home !== null,
    home ? '' : JSON.stringify(await Promise.all([turret(host), turret(guest)])),
  );

  // The driver's turret dial (F2.3): the driver's Practice To 3 o'clock asks the gunner's page, which turns the
  // turret there by itself; both dials read 3, the driver's following the gunner's turret.
  const dial = (p) => p.page.evaluate(() => window.__turretDial.state());
  await host.page.evaluate(() => window.__practice.turretToThree());
  const atThree = await waitFor(
    "both dials at 3 o'clock",
    async () => {
      const [h, g] = await Promise.all([dial(host), dial(guest)]);
      return h.hour === 3 &&
        g.hour === 3 &&
        !g.traversing &&
        Math.abs(g.turretDeg + 90) < 0.1 &&
        Math.abs(h.pointerDeg - h.turretDeg) < 0.01 &&
        Math.abs(h.turretDeg + 90) < 0.5
        ? { h, g }
        : null;
    },
    20000,
  ).catch(() => null);
  check(
    `The driver's To 3 o'clock turns the gunner's turret there, and the driver's dial reads 3 o'clock (${label})`,
    atThree !== null,
    atThree
      ? `gunner ${atThree.g.turretDeg.toFixed(2)}°, driver's pointer ${atThree.h.pointerDeg.toFixed(2)}°`
      : JSON.stringify(await Promise.all([dial(host), dial(guest)])),
  );
  await host.page.evaluate(() => window.__practice.turretForward());
  await waitFor(
    'the turret forward again',
    async () => {
      const [h, g] = await Promise.all([turret(host), turret(guest)]);
      return Math.abs(h.yaw) < 1e-3 && Math.abs(g.yaw) < 1e-3;
    },
    8000,
  ).catch(() => null);

  // The gunsight (F1.9): the driver's Practice lay asks the gunner's page, which lays the gun on the 250 m target; both see it on its mark.
  const onMark = (p) => p.page.evaluate(() => window.__sight.error(1));
  await host.page.evaluate(() => window.__gameMenu.click('menu-sight-lay-1'));
  const sighted = await waitFor(
    'the gun laid on the 250 m target on both pages',
    async () => {
      const [h, g] = await Promise.all([onMark(host), onMark(guest)]);
      const near = (e) => Math.abs(e.across) < 0.1 && Math.abs(e.up) < 0.1;
      return near(h) && near(g) ? { h, g } : null;
    },
    8000,
  ).catch(() => null);
  check(
    `The driver's Practice lay asks the gunner's page, which lays the gun on the 250 m target's mark, and the driver sees it laid (${label})`,
    sighted !== null && Math.abs(sighted.g.range - 250) < 3,
    sighted
      ? `gunner ${sighted.g.across.toFixed(3)}/${sighted.g.up.toFixed(3)} mil, driver ${sighted.h.across.toFixed(3)}/${sighted.h.up.toFixed(3)} mil at ${Math.round(sighted.g.range)} m`
      : JSON.stringify(await Promise.all([onMark(host), onMark(guest), turret(guest)])),
  );
  await host.page.evaluate(() => window.__gameMenu.click('menu-sight-lay-ahead'));
  await waitFor('the turret forward again', async () => Math.abs((await turret(guest)).yaw) < 1e-3, 8000).catch(() => null);
}

/**
 * Loading and firing (F1.10): the gunner's page owns the loading and fires.
 * With the host driving and the guest in the gunner's seat (as after
 * turretChecks), a scripted right hand on the guest's page loads a shell and
 * the host sees the breech loaded; the guest lays the gun on the 100 m target
 * and pulls the trigger, both pages see the shot, the host decides the hit
 * and the guest takes its word.
 */
async function firingChecks(host, guest, label) {
  const drill = (p) => p.page.evaluate(() => window.__loading.state());
  await host.page.evaluate(() => window.__drive.reset());
  await guest.page.evaluate(() => window.__loading.reset());
  const heard0 = await Promise.all([host, guest].map((p) => p.page.evaluate(() => window.__audio.state().heard)));
  await waitFor(
    'the guest to own the loading with every shell in the rack',
    async () => {
      const g = await drill(guest);
      return g.owner && !(await drill(host)).owner && g.shells.every((s) => s.place === 'rack') && g.lever === 0;
    },
    8000,
  );
  // The right hand's path, hull space: take shell 0 near its base, put its nose
  // to the breech mouth, ram it, then pull the lever back a quarter turn.
  // The nose waits a second at the mouth: the breech takes the shell only while
  // its nose is within a few centimetres of the mouth, and a runner's slow frame
  // (300 ms and more) could pass that by on the way in ("Fumbles 1").
  // The hand closes on the lever and holds still for half a second before pulling, pulls a little past
  // closed and keeps hold a second: a slow frame as the hand closed took hold part-way along the pull,
  // so the lever stopped short by the angle missed (1.46 and 1.48 rad on PR #81's runs).
  // The keys are in the loading's own time (`now`), which moves on by at most 0.1 s a frame: on a page drawing a
  // frame every 0.4 s the script plays four times slower rather than skipping its keys. Before that, a slow frame
  // could pass the grab by, and the lever closed an empty breech ("Breech closed: open it", Loads 0: 2026-12-12, -16).
  await guest.page.evaluate(() => {
    const L = window.__loading.layout();
    const shell = window.__loading.state().shells[0];
    const grip = [shell.centre[0], shell.centre[1], shell.centre[2] + 0.2];
    const toNose = shell.nose.map((n, k) => grip[k] - n);
    const noseAt = (x, y, z) => [L.mouth[0] + x + toNose[0], L.mouth[1] + y + toNose[1], L.mouth[2] + z + toNose[2]];
    const handleAt = (a) => [L.pivot[0] + L.handleX, L.pivot[1] + L.leverLength * Math.cos(a), L.pivot[2] + L.leverLength * Math.sin(a)];
    const rest = [L.eye[0] + 0.15, L.eye[1] - 0.45, L.eye[2] - 0.15];
    const keys = [
      [0, grip, false],
      [0.5, grip, true],
      [1, grip, true],
      [2, noseAt(0.25, 0.05, 0.05), true],
      [2.8, noseAt(0, 0, 0.03), true],
      [3.8, noseAt(0, 0, 0.03), true],
      [5, noseAt(0, 0, -0.63), true],
      [5.5, noseAt(0, 0, -0.63), false],
      [6.2, handleAt(0), false],
      [6.7, handleAt(0), true],
      [7.2, handleAt(0), true],
      [8.7, handleAt(2), true],
      [9.7, handleAt(2), true],
      [10.2, handleAt(2), false],
      [10.9, rest, false],
    ];
    let start = -1;
    window.__loading.setTestHand('right', (now) => {
      if (start < 0) start = now;
      const t = (now - start) / 1000;
      let i = 0;
      while (i < keys.length - 2 && keys[i + 1][0] <= t) i++;
      const [t0, p0, s0] = keys[i];
      const [t1, p1] = keys[i + 1];
      const f = Math.min(1, Math.max(0, (t - t0) / (t1 - t0)));
      return { x: p0[0] + (p1[0] - p0[0]) * f, y: p0[1] + (p1[1] - p0[1]) * f, z: p0[2] + (p1[2] - p0[2]) * f, squeeze: s0 };
    });
  });
  const loaded = await waitFor(
    'the host to see the breech loaded',
    async () => {
      const [h, g] = await Promise.all([drill(host), drill(guest)]);
      return g.loaded && h.loaded && h.breechShell === 0 && Math.abs(h.lever - Math.PI / 2) < 0.01 ? { h, g } : null;
      // 11 s of the loading's time: about 12 s at full speed, 45 s at a frame every 0.4 s.
    },
    90000,
  ).catch(() => null);
  await guest.page.evaluate(() => window.__loading.setTestHand('right', null));
  const now = loaded ?? { h: await drill(host), g: await drill(guest) };
  check(
    `The gunner loads a shell and the driver sees the breech loaded and closed (${label})`,
    loaded !== null,
    `gunner: loaded ${now.g.loaded}, lever ${now.g.lever.toFixed(2)}, board "${now.g.board.join(' | ')}"; driver draws loaded ${now.h.loaded}, breech shell ${now.h.breechShell}, lever ${now.h.lever.toFixed(2)}, ${now.h.received} loading packets`,
  );

  // Lay the gun on the 100 m target and fire.
  const before = await Promise.all(
    [host, guest].map((p) =>
      p.page.evaluate(() => ({
        shots: window.__firing.records().length,
        hits: window.__firing.hits()[0],
        casings: window.__loading.state().casings,
      })),
    ),
  );
  await guest.page.evaluate(() => window.__firing.aimAt(0));
  await waitFor(
    'the host to draw the gun laid',
    async () => {
      const [h, g] = await Promise.all([host, guest].map((p) => p.page.evaluate(() => window.__turret.state())));
      return Math.abs(h.yaw - g.yaw) < 1e-4 && Math.abs(h.elevation - g.elevation) < 1e-4;
    },
    8000,
  ).catch(() => null);
  await guest.page.evaluate(() => window.__turret.pullTrigger());
  const shot = await waitFor(
    'both pages to see the shot decided',
    async () => {
      const [h, g] = await Promise.all(
        [host, guest].map((p) =>
          p.page.evaluate(() => ({
            records: window.__firing.records(),
            hits: window.__firing.hits()[0],
            casings: window.__loading.state().casings,
            loaded: window.__loading.state().loaded,
          })),
        ),
      );
      const hr = h.records[before[0].shots];
      const gr = g.records[before[1].shots];
      return hr && gr && gr.line.startsWith('Hit') && h.casings > before[0].casings ? { h, g, hr, gr } : null;
    },
    15000,
  ).catch(() => null);
  check(
    `The gunner fires, both see the shot and the casing, the host decides the hit and the gunner takes its word (${label})`,
    shot !== null &&
      shot.hr.id === shot.gr.id &&
      shot.hr.kind === 'target' &&
      shot.hr.target === 0 &&
      shot.gr.kind === 'target' &&
      shot.h.hits === before[0].hits + 1 &&
      shot.g.hits === shot.h.hits &&
      !shot.g.loaded &&
      shot.g.casings > before[1].casings,
    shot
      ? `host "${shot.hr.line}", gunner "${shot.gr.line}", hits ${shot.h.hits}/${shot.g.hits}, casings ${shot.h.casings}/${shot.g.casings}`
      : JSON.stringify(await Promise.all([host, guest].map((p) => p.page.evaluate(() => window.__firing.records())))),
  );
  // F1.12: both pages hear the loading and the shot, each from the loading and the shot as it draws them.
  const heardBy = (h, h0) => ['ram', 'breech', 'shot', 'casing'].filter((id) => h[id] > h0[id]);
  const heard = await waitFor(
    'both pages to hear the loading and the shot',
    async () => {
      const h = await Promise.all([host, guest].map((p) => p.page.evaluate(() => window.__audio.state().heard)));
      return heardBy(h[0], heard0[0]).length === 4 && heardBy(h[1], heard0[1]).length === 4 ? h : null;
    },
    5000,
  ).catch(() => Promise.all([host, guest].map((p) => p.page.evaluate(() => window.__audio.state().heard))));
  check(
    `Both crew hear the shell rammed, the breech closing, the shot and the casing (${label})`,
    heardBy(heard[0], heard0[0]).length === 4 && heardBy(heard[1], heard0[1]).length === 4,
    `driver heard ${heardBy(heard[0], heard0[0]).join(', ') || 'nothing'}; gunner heard ${heardBy(heard[1], heard0[1]).join(', ') || 'nothing'}`,
  );
  await guest.page.evaluate(() => window.__turret.forward());
  await ammoChecks(host, guest, label);
}

/**
 * Ammunition types (F3.1), with the guest in the gunner's seat: the host
 * driver fills the rack with smoke and the gunner's page takes it; the
 * gunner fires a smoke round at the 250 m gun, which neither page counts
 * as a hit, and both lay its screen; then an HE round bursting beside the
 * gun, which the host counts by its blast and the gunner takes its word.
 */
async function ammoChecks(host, guest, label) {
  const drill = (p) => p.page.evaluate(() => window.__loading.state());
  const state = (p) =>
    p.page.evaluate(() => ({
      records: window.__firing.records(),
      hits: window.__firing.hits()[1],
      clouds: window.__smoke.clouds().length,
    }));
  await host.page.evaluate(() => window.__loading.setRack('smoke'));
  const racked = await waitFor(
    "the gunner's rack to fill with smoke",
    async () => {
      const [h, g] = await Promise.all([drill(host), drill(guest)]);
      return g.rack === 'smoke' && g.kinds.every((k) => k === 'smoke') && h.kinds.every((k) => k === 'smoke') ? { h, g } : null;
    },
    8000,
  ).catch(() => null);
  check(
    `The driver's Ammunition rack reaches the gunner's page, and both draw the rack's rounds (${label})`,
    racked !== null,
    racked
      ? ''
      : JSON.stringify(
          await Promise.all(
            [host, guest].map(async (p) => {
              const d = await drill(p);
              return { rack: d.rack, kinds: d.kinds };
            }),
          ),
        ),
  );

  const fireRound = async (ammo, right, above) => {
    const before = await Promise.all([host, guest].map(state));
    await guest.page.evaluate(
      ([k, r, a]) => {
        window.__loading.loadNow(k);
        window.__firing.aimAt(1, k, r, a);
      },
      [ammo, right, above],
    );
    await waitFor(
      'the host to draw the gun laid',
      async () => {
        const [h, g] = await Promise.all([host, guest].map((p) => p.page.evaluate(() => window.__turret.state())));
        return Math.abs(h.yaw - g.yaw) < 1e-4 && Math.abs(h.elevation - g.elevation) < 1e-4;
      },
      8000,
    ).catch(() => null);
    await guest.page.evaluate(() => window.__turret.pullTrigger());
    return waitFor(
      `both pages to see the ${ammo} round decided`,
      async () => {
        const [h, g] = await Promise.all([host, guest].map(state));
        const hr = h.records[before[0].records.length];
        const gr = g.records[before[1].records.length];
        return hr && gr && gr.line !== '' && (ammo !== 'smoke' || (h.clouds > before[0].clouds && g.clouds > before[1].clouds))
          ? { h, g, hr, gr, before }
          : null;
      },
      15000,
    ).catch(() => null);
  };

  const smoke = await fireRound('smoke', 0, 0);
  check(
    `A smoke round on the gun counts no hit, and both pages lay its screen (${label})`,
    smoke !== null &&
      smoke.hr.ammo === 'smoke' &&
      smoke.gr.ammo === 'smoke' &&
      smoke.hr.counted === -1 &&
      smoke.gr.counted === -1 &&
      smoke.h.hits === smoke.before[0].hits &&
      smoke.gr.line.startsWith('Smoke'),
    smoke
      ? `host "${smoke.hr.line}", gunner "${smoke.gr.line}", clouds ${smoke.h.clouds}/${smoke.g.clouds}`
      : JSON.stringify(await Promise.all([host, guest].map(state))),
  );

  await host.page.evaluate(() => window.__loading.setRack('mixed'));
  await waitFor("the gunner's rack mixed again", async () => (await drill(guest)).rack === 'mixed', 8000).catch(() => null);
  const he = await fireRound('he', 3, -1.15);
  check(
    `An HE round bursting beside the gun: the host counts it by its blast and the gunner takes its word (${label})`,
    he !== null &&
      he.hr.ammo === 'he' &&
      he.hr.kind === 'ground' &&
      he.hr.counted === 1 &&
      he.gr.counted === 1 &&
      he.h.hits === he.before[0].hits + 1 &&
      he.g.hits === he.h.hits &&
      /^HE burst \d m from the 250 m gun: hit$/.test(he.gr.line),
    he
      ? `host "${he.hr.line}", gunner "${he.gr.line}", hits ${he.h.hits}/${he.g.hits}`
      : JSON.stringify(await Promise.all([host, guest].map(state))),
  );
  await guest.page.evaluate(() => window.__turret.forward());
  await enemyChecks(host, guest, label);
  await mapMarksChecks(host, guest, label);
  await navChecks(host, guest, label);
  await reportChecks(host, guest, label);
  await enemyTankChecks(host, guest, label);
  await damageChecks(host, guest, label);
}

/**
 * The fights and missions a crew shares, each from the Battle or Missions
 * menu with the host driving and the guest gunning (a new crew's seats):
 * the scenario, the troop, the skirmish, capture the flag, the convoy, the
 * ambush and the hill. Each starts and stops its own, so they need nothing
 * of the checks before them (NET_PART=2 opens its own pair for them).
 */
async function missionSetChecks(host, guest, label) {
  await combatChecks(host, guest, label);
  await troopChecks(host, guest, label);
  await skirmishChecks(host, guest, label);
  await ctfChecks(host, guest, label);
  await escortChecks(host, guest, label);
  await missionChecks(host, guest, label);
  await hillChecks(host, guest, label);
}

/**
 * Escort a convoy (F5.8): the guest's Start asks the host, and both pages
 * run it with the guns in and the four trucks drawn; with the tank up the
 * road both pages' trucks follow it within a few metres of each other; a
 * truck the host's gun A knocks out is a wreck on the guest's page too, its
 * sign naming it; the guest's Stop ends it on both and takes the enemy and
 * the trucks away.
 */
async function escortChecks(host, guest, label) {
  const escort = (p) => p.page.evaluate(() => window.__escort.state());
  // The escort plays on its own map, the convoy road (F5.16): both pages there first, so the waits below are for the convoy only.
  await bothOn(host, guest, 'escort').catch(() => null);
  await guest.page.evaluate(() => window.__escort.start());
  const on = await waitFor(
    'the convoy on both pages',
    async () => {
      const [h, g] = await Promise.all([escort(host), escort(guest)]);
      const e = await guest.page.evaluate(() => window.__enemy.state());
      const drawn = await guest.page.evaluate(() => window.__escort.drawn());
      return h.phase === 'on' && g.phase === 'on' && e.present.slice(0, 3).every(Boolean) && drawn.every((d) => d.visible)
        ? { h, g }
        : null;
    },
    // The guns come in a few frames after the phase turns on: at a second a frame on a slow runner that is more than 8 s.
    40000,
  ).catch(() => null);
  check(
    `The guest's Missions → Escort a convoy → Start runs the convoy on the host, both pages drawing its trucks with the guns in (${label})`,
    on !== null,
    on ? '' : JSON.stringify(await Promise.all([host, guest].map(escort))),
  );

  await host.page.evaluate(() => {
    const p = window.__escort.road(150);
    window.__drive.place(p.x, p.z, p.heading);
  });
  // The convoy's clock moves on at most a frame's worth (0.25 s) a frame: at 400 ms a frame the lead truck needs
  // more than 15 s to close up, and on CI's slowest runners (2026-12-22: 7 s of convoy in 40 s, and 4.8 s in 40 s on
  // PR #255) more than 40, so the wait allows 90.
  const together = await waitFor(
    'the trucks following on both pages',
    async () => {
      const [h, g] = await Promise.all([escort(host), escort(guest)]);
      const apart = Math.max(...h.d.map((d, k) => Math.abs(d - g.d[k])));
      return h.d[0] > -20 && g.d[0] > -20 && apart < 4 ? { h, g, apart } : null;
    },
    90000,
  ).catch(() => null);
  check(
    `The trucks follow the tank up the road on both pages, within a few metres of each other (${label})`,
    together !== null,
    together
      ? `lead ${together.h.d[0].toFixed(1)}/${together.g.d[0].toFixed(1)} m, apart ${together.apart.toFixed(2)} m`
      : JSON.stringify(await Promise.all([host, guest].map(escort))),
  );

  await host.page.evaluate(() => window.__escort.ambush());
  const { ambushD } = await host.page.evaluate(() => window.__escort.road(0));
  await waitFor('the ambush', async () => (await escort(host)).d[0] > ambushD - 60, 8000).catch(() => null);
  let lost = null;
  for (let shot = 0; shot < 12 && !lost; shot++) {
    await host.page.evaluate(() => window.__escort.fireAt(0, 1));
    lost = await waitFor(
      'a truck knocked out',
      async () => {
        const g = await escort(guest);
        return g.alive.some((a) => !a) ? g : null;
      },
      3000,
    ).catch(() => null);
  }
  const k = lost ? lost.alive.indexOf(false) : -1;
  // The wreck is drawn on the guest's next frame after the event, so wait for it with the sign.
  const seen =
    k >= 0
      ? await waitFor(
          "the truck lost on the guest's sign and drawn as a wreck",
          async () => {
            const [text, drawn] = await guest.page.evaluate(() => [window.__escort.sign, window.__escort.drawn()]);
            return /knocked out by Gun A/.test(text) && drawn[k].wreck && drawn[k].visible ? { text, wreck: drawn[k] } : null;
          },
          5000,
        ).catch(async () => {
          const [text, drawn] = await guest.page.evaluate(() => [window.__escort.sign, window.__escort.drawn()]);
          return { text, wreck: drawn[k], late: true };
        })
      : null;
  const sign = seen?.text ?? '';
  check(
    `A truck the host's gun A knocks out is a wreck on the guest's page, its sign naming the truck and the gun (${label})`,
    k >= 0 && !seen.late && /^Truck \d knocked out by Gun A/.test(sign),
    `truck ${k}, sign "${sign}", drawn ${JSON.stringify(seen?.wreck ?? null)}`,
  );

  await guest.page.evaluate(() => window.__escort.stop());
  const off = await waitFor(
    'the convoy off on both pages',
    async () => {
      const [h, g] = await Promise.all([escort(host), escort(guest)]);
      const e = await guest.page.evaluate(() => window.__enemy.state());
      const drawn = await guest.page.evaluate(() => window.__escort.drawn());
      return h.phase === 'off' && g.phase === 'off' && !e.on && drawn.every((d) => !d.visible) ? g : null;
    },
    8000,
  ).catch(() => null);
  check(`The guest's Stop ends the convoy on both pages and takes the enemy and the trucks away (${label})`, off !== null);
  await bothOn(host, guest, 'training').catch(() => null);
}

/**
 * The mission (F5.10): the guest's Ambush a column → Start takes both
 * pages to the ambush ground (F5.15) and puts the host's column on both
 * pages (the column's four the only enemies there, from index 0); the host's column moved up the road is drawn within a few metres
 * of it on the guest's page; a lorry the host knocks out shows as out in
 * both pages' ambush; the guest's Stop ends it and takes the column away.
 */
async function missionChecks(host, guest, label) {
  const ambush = (p) => p.page.evaluate(() => window.__ambush.state());
  const enemy = (p) => p.page.evaluate(() => window.__enemy.state());
  await guest.page.evaluate(() => window.__ambush.start());
  const on = await waitFor(
    'the ambush on both pages',
    async () => {
      const [h, g] = await Promise.all([ambush(host), ambush(guest)]);
      const e = await enemy(guest);
      const [mh, mg] = await Promise.all([host, guest].map((p) => p.page.evaluate(() => window.__map.state())));
      return mh.id === 'ambush' &&
        mg.id === 'ambush' &&
        h.phase === 'on' &&
        g.phase === 'on' &&
        e.present.length === 4 &&
        e.present.every(Boolean)
        ? g
        : null;
    },
    60000,
  ).catch(() => null);
  check(
    `The guest's Ambush a column → Start takes both pages to the ambush ground and runs it on the host, the column in on both pages (${label})`,
    on !== null,
    on ? '' : JSON.stringify(await Promise.all([host, guest].map(ambush))),
  );

  await host.page.evaluate(() => window.__enemy.placeColumn(340));
  const near = await waitFor(
    'the column drawn where the host has it',
    async () => {
      const [h, g] = await Promise.all([enemy(host), enemy(guest)]);
      const apart = Math.hypot(h.guns[0].x - g.guns[0].x, h.guns[0].z - g.guns[0].z);
      return g.guns[0].drawn && apart < 6 ? { apart, h: h.guns[0], g: g.guns[0] } : null;
    },
    8000,
  ).catch(() => null);
  check(
    `The host's column up the road is drawn within a few metres of it on the guest's page (${label})`,
    near !== null,
    near ? `${near.apart.toFixed(1)} m apart` : JSON.stringify((await Promise.all([host, guest].map(enemy))).map((e) => e.guns[0])),
  );

  await host.page.evaluate(() => window.__enemy.kill(1));
  const out = await waitFor(
    'the lorry out on both pages',
    async () => {
      const [h, g] = await Promise.all([ambush(host), ambush(guest)]);
      return h.out[1] && g.out[1] ? g : null;
    },
    8000,
  ).catch(() => null);
  check(`A lorry knocked out shows in both pages' ambush (${label})`, out !== null);

  await guest.page.evaluate(() => window.__ambush.stop());
  const off = await waitFor(
    'the ambush off on both pages',
    async () => {
      const [h, g] = await Promise.all([ambush(host), ambush(guest)]);
      return h.phase === 'off' && g.phase === 'off' && !(await enemy(guest)).on ? g : null;
    },
    8000,
  ).catch(() => null);
  check(`The guest's Stop ends the ambush on both pages and takes the column away (${label})`, off !== null);
  // Back to the training area for the checks after.
  await bothOn(host, guest, 'training').catch(() => null);
}

/**
 * Hold the hill (F5.9, on its own map since F5.14): the guest's Start asks the host, and both pages
 * show it running with the tank on the hill; the host's first wave reaches
 * the guest's page, drawn there; the attackers knocked out bring the
 * second wave and then the win on both pages; the guest's Stop ends it on
 * both and takes the enemy away.
 */
async function hillChecks(host, guest, label) {
  const hill = (p) => p.page.evaluate(() => window.__hill.state());
  const attackers = (p) =>
    p.page.evaluate(() =>
      window.__enemy
        .state()
        .guns.map((g, i) => ({ ...g, i }))
        .filter((g) => g.group === 'hill'),
    );
  // Hold the hill is on its own map (F5.14): the guest's Start asks the host to switch, both build the hill ridge, then it starts.
  await guest.page.evaluate(() => window.__hill.start());
  const on = await waitFor(
    'the hill on both pages',
    async () => {
      const [h, g] = await Promise.all([hill(host), hill(guest)]);
      const [hm, gm] = await Promise.all([host, guest].map((p) => p.page.evaluate(() => window.__map.state())));
      const t = await guest.page.evaluate(() => window.__drive.state());
      return hm.id === 'hill' && gm.id === 'hill' && h.phase === 'on' && g.phase === 'on' && Math.abs(t.x) < 2 && Math.abs(t.z - 460) < 2
        ? { h, g }
        : null;
    },
    30000,
  ).catch(() => null);
  check(
    `The guest's Missions → Hold the hill → Start takes both pages to the hill ridge and runs it on the host, both showing it with the tank on the ridge (${label})`,
    on !== null,
    on ? '' : JSON.stringify(await Promise.all([host, guest].map(hill))),
  );

  await host.page.evaluate(() => window.__hill.state().wave === 0 && window.__hill.nextWave());
  const first = await waitFor(
    'the first wave on the guest',
    async () => {
      const [g, a] = await Promise.all([hill(guest), attackers(guest)]);
      return g.wave === 1 && a[0].present && a[1].present && a[0].drawn && a[1].drawn ? a : null;
    },
    // The wave's tanks come in on the host's frames, then reach the guest's: on CI's slowest runners (PR #253, a frame
    // a second or less) that is more than 8 s.
    40000,
  ).catch(() => null);
  check(
    `The host's first wave reaches the guest's page, both tanks drawn there (${label})`,
    first !== null,
    first ? '' : JSON.stringify(await Promise.all([hill(host), hill(guest), attackers(host), attackers(guest)])),
  );

  // A slow runner's page can draw no frame for seconds (PR #249, #251 CI), and a wave's tanks come on the host's frames
  // after its count goes up (PR #251: wave 2 with two of its four tanks not there yet when they were shot at). So each
  // wait runs up to LONG, knocking out every hill tank there and in action until the host counts them all, and is done
  // as soon as it holds on a quick page.
  const LONG = 40000;
  const knockOut = (killed) =>
    waitFor(
      `${killed} hill tanks knocked out`,
      async () => {
        for (const g of await attackers(host)) if (g.present && g.alive) await host.page.evaluate((i) => window.__enemy.kill(i), g.i);
        return (await hill(host)).killed >= killed;
      },
      LONG,
    ).catch(() => null);
  await knockOut(2);
  await waitFor('the second wave', async () => (await hill(host)).wave === 2, LONG).catch(() => null);
  await knockOut(4);
  const won = await waitFor(
    'the hill held on both pages',
    async () => {
      const [h, g] = await Promise.all([hill(host), hill(guest)]);
      return h.phase === 'won' && g.phase === 'won' && g.killed === 4 ? g : null;
    },
    LONG,
  ).catch(() => null);
  check(
    `Knocking all four out holds the hill on both pages (${label})`,
    won !== null,
    won ? '' : JSON.stringify(await Promise.all([host, guest].map(hill))),
  );

  await guest.page.evaluate(() => window.__hill.stop());
  const off = await waitFor(
    'the hill off on both pages',
    async () => {
      const [h, g] = await Promise.all([hill(host), hill(guest)]);
      const e = await guest.page.evaluate(() => window.__enemy.state());
      return h.phase === 'off' && g.phase === 'off' && !e.on ? g : null;
    },
    8000,
  ).catch(() => null);
  check(`The guest's Stop ends the hill on both pages and takes the enemy away (${label})`, off !== null);
  await bothOn(host, guest, 'training').catch(() => null);
  await host.page.evaluate(() => {
    window.__damage.repair();
    window.__drive.place(0, 0, 0);
  });
}

/**
 * The combat scenario and the fight's tuning (F3.10): the guest's Start
 * asks the host, and both pages show it running with the guns in; the
 * guest's Enemy accuracy → Low reaches the host's battery and comes back
 * to the guest's menu; the guest's Stop ends it on both and takes the
 * enemy away.
 */
async function combatChecks(host, guest, label) {
  const combat = (p) => p.page.evaluate(() => window.__combat.state());
  await guest.page.evaluate(() => window.__combat.start());
  const on = await waitFor(
    'the scenario on both pages',
    async () => {
      const [h, g] = await Promise.all([combat(host), combat(guest)]);
      const e = await guest.page.evaluate(() => window.__enemy.state());
      return h.phase === 'on' && g.phase === 'on' && e.present.slice(0, 3).every(Boolean) ? { h, g } : null;
    },
    8000,
  ).catch(() => null);
  check(
    `The guest's Battle → Start runs the scenario on the host, both pages showing it with the guns in (${label})`,
    on !== null,
    on ? '' : JSON.stringify(await Promise.all([host, guest].map(combat))),
  );

  await guest.page.evaluate(() => window.__combat.tune('aim', 1.4));
  const tuned = await waitFor(
    'the tuning on both pages',
    async () => {
      const [h, g] = await Promise.all([combat(host), combat(guest)]);
      const battery = await host.page.evaluate(() => window.__enemy.tuning());
      return battery.aim === 1.4 && h.tune.aim === 1.4 && g.tune.aim === 1.4 ? g : null;
    },
    8000,
  ).catch(() => null);
  check(`The guest's Enemy accuracy → Low tunes the host's enemy and shows on both pages (${label})`, tuned !== null);
  await guest.page.evaluate(() => window.__combat.resetTuning());
  await waitFor('the recommended tuning back', async () => (await combat(guest)).tune.aim === 1, 8000).catch(() => null);

  await guest.page.evaluate(() => window.__combat.stop());
  const off = await waitFor(
    'the scenario off on both pages',
    async () => {
      const [h, g] = await Promise.all([combat(host), combat(guest)]);
      const e = await guest.page.evaluate(() => window.__enemy.state());
      return h.phase === 'off' && g.phase === 'off' && !e.on ? g : null;
    },
    8000,
  ).catch(() => null);
  check(`The guest's Stop ends the scenario on both pages and takes the enemy away (${label})`, off !== null);
  await host.page.evaluate(() => {
    window.__damage.repair();
    window.__drive.place(0, 0, 0);
  });
}

/**
 * Allied tanks (F5.19): the guest's Advance with a troop → Contact asks the
 * host, and both pages draw Baker and Charlie within a metre or two of each
 * other (the units packet at 15 Hz); a shot the host's Baker fires reaches
 * the guest with the same outcome; the guest's Stop takes the troop away on
 * both pages.
 */
async function troopChecks(host, guest, label) {
  const units = (p) => p.page.evaluate(() => window.__units.state());
  await guest.page.evaluate(() => window.__combat.start(2, true));
  const both = await waitFor(
    'the troop drawn on both pages',
    async () => {
      const [h, g] = await Promise.all([units(host), units(guest)]);
      if (!h.on || !g.on || h.drawn.length !== 2 || g.drawn.length !== 2) return null;
      const apart = Math.max(...h.drawn.map((d, k) => Math.hypot(d.x - g.drawn[k].x, d.z - g.drawn[k].z)));
      return apart < 3 ? { h, g, apart } : null;
    },
    10000,
  ).catch(() => null);
  check(
    `The guest's Advance with a troop → Contact brings Baker and Charlie out, drawn alike on both pages (${label})`,
    both !== null,
    both
      ? `${both.g.names.join(', ')}, ${both.apart.toFixed(2)} m apart, ${both.g.packets} packets`
      : JSON.stringify(await Promise.all([host, guest].map(units))),
  );

  await host.page.evaluate(() => window.__units.fire(0, 0));
  const shot = await waitFor(
    "Baker's shot on the guest's page",
    async () => {
      const [h, g] = await Promise.all([host, guest].map((p) => p.page.evaluate(() => window.__units.shots())));
      const last = h[h.length - 1];
      return last &&
        g.some((s) => s.side === 'ally' && s.by === 0 && s.at === 0 && s.result === last.result && Math.abs(s.range - last.range) < 0.01)
        ? last
        : null;
    },
    8000,
  ).catch(() => null);
  check(
    `A shot the host's Baker fires reaches the guest with the same outcome (${label})`,
    shot !== null,
    shot ? `${shot.result} from ${Math.round(shot.range)} m` : '',
  );

  await guest.page.evaluate(() => window.__combat.stop());
  const off = await waitFor(
    'the troop gone on both pages',
    async () => {
      const [h, g] = await Promise.all([units(host), units(guest)]);
      return !h.on && !g.on && g.drawn.length === 0 ? g : null;
    },
    8000,
  ).catch(() => null);
  check(`The guest's Stop takes the troop away on both pages (${label})`, off !== null);
  await host.page.evaluate(() => {
    window.__damage.repair();
    window.__drive.place(0, 0, 0);
  });
}

/**
 * Tank AI (F5.20): on Two Farms, the guest's Battle → Skirmish → Contact
 * asks the host, and both pages draw Baker, Tank A and Tank B alike; a shot
 * the host's Baker fires at Tank A reaches the guest with the same outcome;
 * the guest's Stop takes them all away on both pages.
 */
async function skirmishChecks(host, guest, label) {
  const sk = (p) => p.page.evaluate(() => window.__units.skirmish());
  await bothOn(host, guest, 'two-farms').catch(() => null);
  await guest.page.evaluate(() => window.__units.startSkirmish(2, true));
  const both = await waitFor(
    'the skirmish drawn on both pages',
    async () => {
      const [h, g] = await Promise.all([sk(host), sk(guest)]);
      if (h.phase !== 'meet' || g.phase !== 'meet' || h.drawn.length !== 3 || g.drawn.length !== 3) return null;
      const apart = Math.max(...h.drawn.map((d, k) => Math.hypot(d.x - g.drawn[k].x, d.z - g.drawn[k].z)));
      return apart < 3 && g.drawn.map((d) => d.name).join(',') === 'Baker,Tank A,Tank B' ? { h, g, apart } : null;
    },
    15000,
  ).catch(() => null);
  check(
    `The guest's Skirmish → Contact on Two Farms brings out Baker against Tank A and B, drawn alike on both pages (${label})`,
    both !== null,
    both
      ? `${both.apart.toFixed(2)} m apart, enemies ${both.g.drawn.filter((d) => d.enemy).length}`
      : JSON.stringify((await Promise.all([host, guest].map(sk))).map((s) => [s.phase, s.drawn])),
  );

  await host.page.evaluate(() => {
    window.__units.fightSpot(1, 5);
    window.__units.fightFire(1, 5);
  });
  const shot = await waitFor(
    "Baker's shot at Tank A on the guest's page",
    async () => {
      const [h, g] = await Promise.all([host, guest].map((p) => p.page.evaluate(() => window.__units.fightShots())));
      const last = h.filter((s) => s.by === 1 && s.at === 5).pop();
      return last && g.some((s) => s.by === 1 && s.at === 5 && s.result === last.result && Math.abs(s.range - last.range) < 0.01)
        ? last
        : null;
    },
    8000,
  ).catch(() => null);
  check(
    `A shot the host's Baker fires at Tank A reaches the guest with the same outcome (${label})`,
    shot !== null,
    shot ? `${shot.result} from ${Math.round(shot.range)} m` : '',
  );

  // An AI tank's smoke bomb (docs/tank-tactics.md, "Smoke when hit"): the host's Baker fires one; its cloud grows on both pages.
  const smokeFired = await host.page.evaluate(() => window.__units.fightSmoke(1, 6));
  const smoke = await waitFor(
    "Baker's smoke cloud on both pages",
    async () => {
      const [h, g] = await Promise.all(
        [host, guest].map((p) => p.page.evaluate(() => [window.__units.fightShots(), window.__smoke.clouds()])),
      );
      const shot = h[0].find((s) => s.by === 1 && s.result === 'smoke');
      if (!shot) return null;
      const near = (clouds) => clouds.find((c) => Math.hypot(c.laidX - shot.to[0], c.laidZ - shot.to[2]) < 1 && c.radius > 0);
      return near(h[1]) && near(g[1]) ? { shot, h: near(h[1]), g: near(g[1]) } : null;
    },
    // The bomb flies 1.5 s of game time first, which on a slow runner's frames is several seconds.
    30000,
  ).catch(() => null);
  check(
    `An AI tank's smoke bomb grows its cloud on both pages (${label})`,
    smokeFired === true && smoke !== null,
    smoke
      ? `host ${smoke.h.radius.toFixed(1)} m, guest ${smoke.g.radius.toFixed(1)} m across`
      : `fired ${smokeFired}; ${JSON.stringify(
          await Promise.all(
            [host, guest].map((p) =>
              p.page.evaluate(() => ({
                shots: window.__units
                  .fightShots()
                  .filter((s) => s.result === 'smoke')
                  .map((s) => [s.by, Math.round(s.to[0]), Math.round(s.to[2])]),
                clouds: window.__smoke.clouds().map((c) => [Math.round(c.laidX), Math.round(c.laidZ), +c.age.toFixed(1)]),
                phase: window.__units.skirmish().phase,
              })),
            ),
          ),
        )}`,
  );

  await guest.page.evaluate(() => window.__units.stopSkirmish());
  const off = await waitFor(
    'the skirmish gone on both pages',
    async () => {
      const [h, g] = await Promise.all([sk(host), sk(guest)]);
      return h.phase === 'off' && g.phase === 'off' && g.drawn.length === 0 ? g : null;
    },
    8000,
  ).catch(() => null);
  check(`The guest's Stop takes every AI tank away on both pages (${label})`, off !== null);
  await bothOn(host, guest, 'training').catch(() => null);
  await host.page.evaluate(() => {
    window.__damage.repair();
    window.__drive.place(0, 0, 0);
  });
}

/**
 * Capture the flag (F5.22): the guest's Team size → 3 a side reaches the
 * host; the guest's Flag practice → At their flag starts the match on both
 * pages with the tank parked by their flag; halted in its ring, the host takes
 * the flag aboard and the guest's page shows it carried, with "Flag
 * aboard!" on its board; the guest's Stop ends it on both pages.
 */
async function ctfChecks(host, guest, label) {
  const ctf = (p) => p.page.evaluate(() => window.__ctf.state());
  await bothOn(host, guest, 'two-farms').catch(() => null);
  await guest.page.evaluate(() => window.__ctf.set({ size: 3 }));
  const sized = await waitFor(
    '3 a side on both pages',
    async () => {
      const [h, g] = await Promise.all([ctf(host), ctf(guest)]);
      return h.settings.size === 3 && g.settings.size === 3 ? g : null;
    },
    8000,
  ).catch(() => null);
  check(`The guest's Team size → 3 a side reaches the host (${label})`, sized !== null);

  await guest.page.evaluate(() => window.__ctf.start('their-flag'));
  const on = await waitFor(
    'the match on both pages',
    async () => {
      const [h, g] = await Promise.all([ctf(host), ctf(guest)]);
      return h.phase === 'on' && g.phase === 'on' && g.size === 3 && g.drawn.mastFlag.every(Boolean) ? { h, g } : null;
    },
    15000,
  ).catch(() => null);
  check(
    `The guest's Flag practice → At their flag starts the match on both pages, both flags on their masts (${label})`,
    on !== null,
    on ? `"${on.g.line}"` : JSON.stringify((await Promise.all([host, guest].map(ctf))).map((s) => [s.phase, s.flags])),
  );

  // The guest's board calls from here on, kept as each poll sees them: its log holds only the last 12, and the
  // AI tanks' calls can push "Flag aboard!" out of it between two polls on a slow page.
  const callMark = await guest.page.evaluate(() => window.__crewBoard.calls().at(-1)?.id ?? 0);
  const calledSince = new Set();
  const newCalls = async () => {
    for (const text of await guest.page.evaluate(
      (mark) =>
        window.__crewBoard
          .calls()
          .filter((c) => c.id > mark)
          .map((c) => c.text),
      callMark,
    ))
      calledSince.add(text);
    return calledSince;
  };
  // The host's tank into their ring, halted.
  await host.page.evaluate(
    ([x, z]) => {
      const t = window.__drive.state();
      window.__drive.place(x, z + 6, t.heading);
    },
    [on?.h.flags[1].x ?? 0, on?.h.flags[1].z ?? -552],
  );
  // The take's countdown on the guest's page too (docs/ctf-zone.md): the host's take run on there, its board counting, the flag coming down.
  const counting = await waitFor(
    "the take counted down on the guest's page",
    async () => {
      const g = await ctf(guest);
      const first = await guest.page.evaluate(() => window.__crewBoard.text().tasks[0]?.text ?? '');
      return g.flags[1].at === 'home' &&
        g.flags[1].by === 0 &&
        g.drawn.flagDown[1] > 0 &&
        /^Taking their flag: [1-5] s, stay halted$/.test(first)
        ? { g, first }
        : null;
    },
    10000,
  ).catch(() => null);
  check(
    `While the host's tank halts in their ring, the guest's board counts the take down and their flag comes down its mast (${label})`,
    counting !== null,
    counting ? `"${counting.first}"` : JSON.stringify((await ctf(guest)).flags[1]),
  );
  const aboard = await waitFor(
    "their flag aboard on the guest's page",
    async () => {
      const g = await ctf(guest);
      const said = await newCalls();
      return g.flags[1].at === 'carried' && g.flags[1].carrier === 0 && !g.drawn.mastFlag[1] && said.has('Flag aboard! Drive it home')
        ? g
        : null;
    },
    40000,
  ).catch(() => null);
  check(
    `Halted by their flag, the host takes it aboard and the guest's page shows it carried, "Flag aboard!" on its board (${label})`,
    aboard !== null,
    aboard
      ? ''
      : JSON.stringify({ flags: (await ctf(guest)).flags, mast: (await ctf(guest)).drawn.mastFlag, calls: [...(await newCalls())] }),
  );
  // The carrier's smoke mortar (docs/ctf.md, "Getting away"): the host's clouds laid on the guest's page too, where the host laid them.
  const smoked = await waitFor(
    "the carrier's smoke on the guest's page",
    async () => {
      const [h, g] = await Promise.all(
        [host, guest].map((p) => p.page.evaluate(() => ({ smoke: window.__ctf.state().smoke, clouds: window.__smoke.clouds() }))),
      );
      if (h.smoke.length < 6) return null;
      const laid = [0, 3].map((k) => [h.smoke[k], h.smoke[k + 1]]);
      return laid.every(([x, z]) => g.clouds.some((c) => Math.hypot(c.laidX - x, c.laidZ - z) < 0.5)) ? g : null;
    },
    10000,
  ).catch(() => null);
  check(
    `The host's smoke mortar, fired as the flag came aboard, lays the same clouds on the guest's page (${label})`,
    smoked !== null,
    smoked
      ? ''
      : JSON.stringify(
          await Promise.all(
            [host, guest].map((p) =>
              p.page.evaluate(() => ({
                smoke: window.__ctf.state().smoke,
                clouds: window.__smoke.clouds().map((c) => [c.laidX, c.laidZ]),
              })),
            ),
          ),
        ),
  );
  // The guest's own commander calls its board's notes: the brief as the match began there, then the flag.
  const asked = await guest.page.evaluate(() => window.__commander.askedKeys());
  check(
    `The guest's commander calls the brief and "Flag's aboard!" as its board posts them (${label})`,
    asked.includes('ctf-brief') && asked.lastIndexOf('ctf-flag-aboard') > asked.lastIndexOf('ctf-brief'),
    `asked [${asked.join(', ')}]`,
  );

  // Orders to the allies (docs/troop-orders.md): the guest, commanding, holds the map up, picks All and Defend on its
  // order strip; the host's allies take it, and the allies' report on the guest's map says so.
  await guest.page.evaluate(() => window.__mapCase.holdUp(true));
  await waitFor(
    "the order strip on the guest's map",
    async () => (await guest.page.evaluate(() => window.__mapCase.tabs())).shown || null,
    5000,
  ).catch(() => null);
  await guest.page.evaluate(() => (window.__mapCase.tap(0, 1), window.__mapCase.tap(1, 4)));
  const defending = await waitFor(
    "the guest's Defend order taken by the host's allies",
    async () => {
      const [h, g] = await Promise.all([host, guest].map((p) => p.page.evaluate(() => window.__mapCase.tabs())));
      const all = (r) => r.allies.length > 0 && r.allies.every((a) => a.what === 'defend');
      return all(h) && all(g) && g.who === 'driver' ? { h: h.allies, g: g.allies } : null;
    },
    10000,
  ).catch(() => null);
  check(
    `The guest's order to all allies from its map's tabs reaches the host's allies, and their report comes back to the guest's map (${label})`,
    defending !== null,
    JSON.stringify(defending ?? (await Promise.all([host, guest].map((p) => p.page.evaluate(() => window.__mapCase.tabs()))))),
  );
  await guest.page.evaluate(() => window.__mapCase.holdUp(false));

  await guest.page.evaluate(() => window.__ctf.stop());
  const off = await waitFor(
    'the match over on both pages',
    async () => {
      const [h, g] = await Promise.all([ctf(host), ctf(guest)]);
      return h.phase === 'off' && g.phase === 'off' && g.drawn.guns.every((x) => !x.alive) ? g : null;
    },
    8000,
  ).catch(() => null);
  check(`The guest's Stop ends the match on both pages, every AI tank and gun gone (${label})`, off !== null);
  await bothOn(host, guest, 'training').catch(() => null);
  await host.page.evaluate(() => {
    window.__damage.repair();
    window.__drive.place(0, 0, 0);
  });
}

/**
 * Enemy anti-tank guns (F3.2) with the guest in the gunner's seat: the host
 * starts the battery with the tank where gun A first sees it, and both
 * pages draw the guns; a shot the host's gun A fires reaches the guest's
 * page with the same outcome; the guest's AP on gun A's shield knocks it
 * out on both pages; Stop takes the guns away on both.
 */
async function enemyChecks(host, guest, label) {
  const enemy = (p) => p.page.evaluate(() => window.__enemy.state());
  const was = await host.page.evaluate(() => window.__drive.state());
  await host.page.evaluate(() => {
    window.__drive.place(0, -80, 0);
    window.__enemy.start(1);
  });
  const started = await waitFor(
    'both pages to draw the guns',
    async () => {
      const [h, g] = await Promise.all([enemy(host), enemy(guest)]);
      return h.on && g.on && g.guns.slice(0, 3).every((x) => x.drawn) && g.faceOff.slice(0, 3).every((off) => !off) ? { h, g } : null;
    },
    8000,
  ).catch(() => null);
  check(
    `The host's enemy guns appear on both pages, their shields there to hit (${label})`,
    started !== null,
    started ? '' : JSON.stringify(await Promise.all([host, guest].map(enemy))),
  );

  const shotsBefore = (await guest.page.evaluate(() => window.__enemy.shots())).length;
  await host.page.evaluate(() => window.__enemy.fireNow(0));
  const shot = await waitFor(
    "gun A's shot on both pages",
    async () => {
      const [h, g] = await Promise.all([host, guest].map((p) => p.page.evaluate(() => window.__enemy.shots())));
      return g.length > shotsBefore && h.length > 0 ? { h: h[h.length - 1], g: g[g.length - 1] } : null;
    },
    8000,
  ).catch(() => null);
  check(
    `A shot from the host's gun A reaches the guest with the same outcome (${label})`,
    shot !== null && shot.g.gun === 0 && shot.g.hit === shot.h.hit && Math.abs(shot.g.to[0] - shot.h.to[0]) < 1e-6,
    shot ? `${shot.h.hit ? 'hit' : 'miss'} from ${Math.round(shot.h.range)} m at ${shot.h.clock} o'clock` : 'no shot',
  );

  const records = (p) => p.page.evaluate(() => window.__firing.records());
  const before = (await records(host)).length;
  // The guest lays from where its page has the tank: wait for the place to reach it (at 150 ms RTT it can still be at the start).
  await waitFor(
    "the guest to have the tank parked at gun A's spot",
    async () => {
      const t = await guest.page.evaluate(() => window.__drive.state());
      return Math.hypot(t.x, t.z + 80) < 0.5 && Math.abs(t.speed) < 0.05;
    },
    8000,
  ).catch(() => null);
  const gunA = await guest.page.evaluate(() => window.__firing.enemyFirst);
  await guest.page.evaluate((t) => {
    window.__loading.loadNow('ap');
    window.__firing.aimAt(t, 'ap');
  }, gunA);
  await waitFor(
    'the host to draw the gun laid on gun A',
    async () => {
      const [h, g] = await Promise.all([host, guest].map((p) => p.page.evaluate(() => window.__turret.state())));
      return Math.abs(h.yaw - g.yaw) < 1e-4 && Math.abs(h.elevation - g.elevation) < 1e-4;
    },
    8000,
  ).catch(() => null);
  await guest.page.evaluate(() => window.__turret.pullTrigger());
  const out = await waitFor(
    'gun A knocked out on both pages',
    async () => {
      const [h, g] = await Promise.all([enemy(host), enemy(guest)]);
      return !h.alive[0] && !g.alive[0] && g.faceOff[0] ? { h, g } : null;
    },
    15000,
  ).catch(() => null);
  const record = (await records(host))[before];
  check(
    `The guest gunner's AP on gun A's shield knocks it out on both pages (${label})`,
    out !== null && record?.counted === gunA && out.g.alive[1] && out.g.alive[2],
    `${record ? `host "${record.line}"` : 'no shot'}, alive ${JSON.stringify(out?.g.alive ?? (await enemy(guest)).alive)}`,
  );

  // F5.7b: the guest asks for the guns elsewhere; the host digs them in there and both pages draw them there.
  await guest.page.evaluate(() => window.__enemy.placeGuns([1, 2, 2]));
  const placed = await waitFor(
    'the guns at their other places on both pages',
    async () => {
      const [h, g] = await Promise.all([enemy(host), enemy(guest)]);
      const c = g.guns[2];
      return h.places.join() === '1,2,2' && g.places.join() === '1,2,2' && c.drawn && Math.hypot(c.x + 240, c.z + 170) < 1
        ? { h, g }
        : null;
    },
    8000,
  ).catch(() => null);
  const placedNow = placed ?? { h: await enemy(host), g: await enemy(guest) };
  check(
    `A guest's Move digs the host's guns in at other places, drawn there on both pages (${label})`,
    placed !== null,
    `host ${placedNow.h.places.join('/')}, guest ${placedNow.g.places.join('/')}, guest's gun C at ${placedNow.g.guns[2].x.toFixed(0)}, ${placedNow.g.guns[2].z.toFixed(0)}`,
  );
  await host.page.evaluate(() => window.__enemy.placeGuns([0, 0, 0]));
  await waitFor(
    'the guns back at their first places on the guest',
    async () => (await enemy(guest)).places.every((k) => k === 0),
    8000,
  ).catch(() => null);

  await host.page.evaluate(() => window.__enemy.stop());
  const stopped = await waitFor(
    'the guns gone on both pages',
    async () => {
      const g = await enemy(guest);
      return !g.on && g.guns.every((x) => !x.drawn) && g.faceOff.every(Boolean) ? g : null;
    },
    8000,
  ).catch(() => null);
  check(`Stop takes the enemy guns away on both pages (${label})`, stopped !== null);
  await guest.page.evaluate(() => window.__turret.forward());
  await host.page.evaluate(([x, z, h]) => window.__drive.place(x, z, h), [was.x, was.z, was.heading]);
}

/**
 * Enemies seen on the map (F2.11): the guest gunner looks at gun A through
 * the sight (Draw: always, the gun laid on it); the guest's page sees it
 * and tells the host, which pencils it, and both maps show the same mark;
 * Stop rubs it out on both.
 */
async function mapMarksChecks(host, guest, label) {
  const marks = (p) => p.page.evaluate(() => window.__mapMarks.state());
  await host.page.evaluate(() => {
    window.__drive.place(0, -80, 0);
    window.__enemy.start(1);
  });
  await waitFor(
    "the guest to have the guns and the tank at gun A's spot",
    async () => {
      const [t, e] = await Promise.all([
        guest.page.evaluate(() => window.__drive.state()),
        guest.page.evaluate(() => window.__enemy.state()),
      ]);
      return e.on && Math.hypot(t.x, t.z + 80) < 0.5 && Math.abs(t.speed) < 0.05;
    },
    8000,
  ).catch(() => null);
  await guest.page.evaluate(() => {
    window.__sight.setMode('always');
    window.__mapMarks.layOn(0);
  });
  const both = await waitFor(
    'gun A on both maps',
    async () => {
      const [h, g] = await Promise.all([host, guest].map(marks));
      const a = h.marks.find((m) => m.enemy === 0);
      const b = g.marks.find((m) => m.enemy === 0);
      return a && b && a.x === b.x && a.z === b.z && a.n === b.n && a.kind === 'gun' ? { h, g } : null;
    },
    15000,
  ).catch(() => null);
  check(
    `The guest gunner sees gun A through the sight: the host pencils it and both maps show the same mark (${label})`,
    both !== null && both.h.looking === 0 && both.g.looking >= 1,
    JSON.stringify(both ?? (await Promise.all([host, guest].map(marks)))),
  );
  await guest.page.evaluate(() => {
    window.__sight.setMode('auto');
    window.__turret.forward();
  });
  await host.page.evaluate(() => window.__enemy.stop());
  const clean = await waitFor(
    'both maps clean',
    async () => {
      const [h, g] = await Promise.all([host, guest].map(marks));
      return h.marks.length === 0 && g.marks.length === 0 ? { h, g } : null;
    },
    8000,
  ).catch(() => null);
  check(`Stopping the guns rubs their marks out on both maps (${label})`, clean !== null);
}

/**
 * The map-reading course (F2.12): the guest's Start asks the host, which
 * picks the course; both pages show the same checkpoints on the board and
 * the map; the host's tank at CP1 reaches it on both; the guest's Stop
 * clears both.
 */
async function navChecks(host, guest, label) {
  const nav = (p) => p.page.evaluate(() => window.__nav.state());
  const board = (p) => p.page.evaluate(() => window.__crewBoard.text());
  await guest.page.evaluate(() => window.__nav.start(77));
  const started = await waitFor(
    'the course on both pages',
    async () => {
      const [h, g] = await Promise.all([host, guest].map(nav));
      return h.on && g.on && h.seed === 77 && g.refs.join() === h.refs.join() && g.v === h.v ? { h, g } : null;
    },
    8000,
  ).catch(() => null);
  const gb = await waitFor(
    "the guest's board on CP1",
    async () => {
      const b = await board(guest);
      return started && b.tasks[0]?.text === `Next: CP1 at ${started.h.refs[0]}` ? b : null;
    },
    8000,
  ).catch(() => null);
  check(
    `The guest's Start starts the host's course: both pages have the same five checkpoints, the guest's sign and board CP1 (${label})`,
    started !== null && started.h.cps.length === 5 && started.g.lastSign.startsWith('Map reading') && gb !== null,
    JSON.stringify(started ?? (await Promise.all([host, guest].map(nav)))),
  );
  await host.page.evaluate(() => {
    const [x, z] = window.__nav.at(0);
    window.__drive.place(x, z, 0);
  });
  const reached = await waitFor(
    'CP1 reached on both pages',
    async () => {
      const [h, g] = await Promise.all([host, guest].map(nav));
      const map = await guest.page.evaluate(() => window.__mapCase.state().checkpoints);
      return h.next === 1 && g.next === 1 && g.splits.length === 1 && map[0]?.done ? { h, g, map } : null;
    },
    10000,
  ).catch(() => null);
  check(
    `The host's tank at CP1 reaches it on both pages, and the guest's map ticks it (${label})`,
    reached !== null && reached.g.splits[0] === reached.h.splits[0],
    JSON.stringify(reached ?? (await Promise.all([host, guest].map(nav)))),
  );
  await guest.page.evaluate(() => window.__nav.stop());
  const stopped = await waitFor(
    'the course stopped on both',
    async () => {
      const [h, g] = await Promise.all([host, guest].map(nav));
      return h.cps.length === 0 && g.cps.length === 0 ? { h, g } : null;
    },
    8000,
  ).catch(() => null);
  check(`The guest's Stop clears the course on both pages (${label})`, stopped !== null);
  await host.page.evaluate(() => window.__drive.place(0, 0, 0));

  // F2.13 (and F2.10's deferred check): the map case in the guest's hand is drawn in its hand on the host's page;
  // the guest's touch on it goes to the host as an order, pencilled on both maps.
  await guest.page.evaluate(() => window.__mapCase.holdFor('right'));
  const inHand = await waitFor(
    "the case in the guest's hand on the host's page",
    async () => {
      const s = await host.page.evaluate(() => window.__mapCase.state());
      return s.holder === 'crew-right' ? s : null;
    },
    8000,
  ).catch(() => null);
  check(
    `The map case in the guest's hand is drawn in its hand on the host's page (${label})`,
    inHand !== null,
    JSON.stringify(await host.page.evaluate(() => window.__mapCase.state())),
  );
  await guest.page.evaluate(() => window.__mapCase.touch(100, -300));
  const ordered = await waitFor(
    'the order on both pages',
    async () => {
      const [h, g] = await Promise.all([host, guest].map((p) => p.page.evaluate(() => window.__navigator.state())));
      return h.goal?.[0] === 100 && h.goal?.[1] === -300 && g.goal?.[0] === 100 && h.lastSign.startsWith('Commander: Driver, go to')
        ? { h, g }
        : null;
    },
    8000,
  ).catch(() => null);
  check(
    `The guest's touch on the map is an order the host's page shows, the spot pencilled on both maps (${label})`,
    ordered !== null,
    JSON.stringify(ordered ?? (await Promise.all([host, guest].map((p) => p.page.evaluate(() => window.__navigator.state()))))),
  );
  // Realistic map orders (1 December 2026): the guest's fix and goal, the leg ordered on the host's page and pencilled on both from the fix.
  await guest.page.evaluate(() => window.__gameMenu.click('row-mapnav-1'));
  await guest.page.evaluate(() => (window.__mapCase.touch(0, -100), window.__mapCase.touch(0, -400)));
  const leg = await waitFor(
    'the leg on both pages',
    async () => {
      const [h, g] = await Promise.all([host, guest].map((p) => p.page.evaluate(() => window.__navigator.state())));
      return h.from?.[1] === -100 &&
        h.goal?.[1] === -400 &&
        g.from?.[1] === -100 &&
        /^Commander: Driver, go to \d{6}: steer 000°, 300 m$/.test(h.lastSign)
        ? { h, g }
        : null;
    },
    8000,
  ).catch(() => null);
  check(
    `Realistic map orders: the guest's fix and goal reach the host as the leg between them, pencilled on both maps (${label})`,
    leg !== null,
    JSON.stringify(leg ?? (await Promise.all([host, guest].map((p) => p.page.evaluate(() => window.__navigator.state()))))),
  );
  await guest.page.evaluate(() => window.__gameMenu.click('row-mapnav-0'));
  await guest.page.evaluate(() => window.__mapCase.holdFor(null));
  const putBack = await waitFor(
    "the case back on its clips on the host's page",
    async () => (await host.page.evaluate(() => window.__mapCase.state())).holder === null,
    8000,
  ).catch(() => false);
  check(`Let go on the guest's page, the case goes back to its clips on the host's (${label})`, putBack === true);
}

/**
 * Mission report points (F2.12b): the guest's March takes both pages to
 * the ambush ground (F5.15) and starts the host's
 * approach march to the ambush there; the host's tank over the SL and on each RP
 * reports them on both pages, the guest's map ticking them; the position
 * begins the ambush on both; the guest's Stop ends it and the route goes.
 */
async function reportChecks(host, guest, label) {
  const report = (p) => p.page.evaluate(() => window.__report.state());
  const place = (x, z) => host.page.evaluate(([x, z]) => window.__drive.place(x, z, 0), [x, z]);
  await guest.page.evaluate(() => window.__report.march('ambush'));
  const started = await waitFor(
    'the march on both pages',
    async () => {
      const [h, g] = await Promise.all([host, guest].map(report));
      const b = await guest.page.evaluate(() => window.__crewBoard.text());
      return h.mission === 'ambush' &&
        h.march &&
        g.mission === 'ambush' &&
        g.march &&
        g.lastSign.startsWith('Approach march') &&
        b.objective === 'Approach march: Ambush a column'
        ? { h, g }
        : null;
    },
    60000,
  ).catch(() => null);
  check(
    `The guest's March starts the host's approach march: the briefing and the board on the guest's page (${label})`,
    started !== null,
    JSON.stringify(started ?? (await Promise.all([host, guest].map(report)))),
  );
  // Each wait below runs until what it waits for or LONG: the route is judged frame by frame on the host's page, and
  // on a slow runner its page drew no frame for over 10 s after the tank was placed at RP3 (PR #249; locally, one in
  // 6 s, with no long task on the page: the two pages' software rendering shares one GPU process). Done early on a
  // quick page, as each returns as soon as it holds.
  const LONG = 40000;
  const [, slZ] = await host.page.evaluate(() => window.__report.sl());
  await place(0, slZ + 8);
  await waitFor('the tank short of the SL', async () => (await host.page.evaluate(() => window.__drive.state().z)) > slZ, LONG).catch(
    () => null,
  );
  await new Promise((r) => setTimeout(r, 500));
  await place(0, slZ - 8);
  await waitFor('the SL crossed', async () => (await report(host)).slAt >= 0, LONG).catch(() => null);
  for (const k of [0, 1]) {
    const [x, z] = await host.page.evaluate((k) => window.__report.at(k), k);
    await place(x, z);
    await waitFor(`RP${k + 1} passed`, async () => (await report(host)).next === k + 1, LONG).catch(() => null);
  }
  const passed = await waitFor(
    "RP2 passed on the guest's page",
    async () => {
      const g = await report(guest);
      const map = await guest.page.evaluate(() => window.__mapCase.state().route);
      const b = await guest.page.evaluate(() => window.__crewBoard.text());
      return g.next === 2 && g.slAt >= 0 && map?.sl.crossed && map.points[1].done && b.calls.some((c) => c.text.startsWith('Passing RP2'))
        ? g
        : null;
    },
    LONG,
  ).catch(() => null);
  check(
    `The host's tank over the SL and on RP1 and RP2 reports them on the guest's board and ticks its map (${label})`,
    passed !== null,
    JSON.stringify(await Promise.all([host, guest].map(report))),
  );
  const [px, pz] = await host.page.evaluate(() => window.__report.at(2));
  await place(px, pz);
  const inPlace = await waitFor(
    'the ambush begun on both pages',
    async () => {
      const [h, g] = await Promise.all([host, guest].map((p) => p.page.evaluate(() => window.__ambush.state().phase)));
      const r = await report(guest);
      return h === 'on' && g === 'on' && r.next === 3 && !r.march ? r : null;
    },
    LONG,
  ).catch(() => null);
  check(
    `In position at RP3 the ambush begins on both pages where the tank stands (${label})`,
    inPlace !== null,
    JSON.stringify(await Promise.all([host, guest].map(report))),
  );
  await guest.page.evaluate(() => window.__ambush.stop());
  const stopped = await waitFor(
    'the route gone on both',
    async () => {
      const [h, g] = await Promise.all([host, guest].map(report));
      return h.mission === '' && g.mission === '' ? { h, g } : null;
    },
    LONG,
  ).catch(() => null);
  check(`The guest's Stop ends the ambush and the route goes from both pages (${label})`, stopped !== null);
  // Back to the training area for the checks after.
  await bothOn(host, guest, 'training').catch(() => null);
  await host.page.evaluate(() => {
    window.__damage?.repair?.();
    window.__drive.place(0, 0, 0);
  });
}

/**
 * Enemy tanks (F3.3): the host's tanks drive on both pages, close
 * together; the guest's Meet B has the host place tank B and park the
 * tank; the guest gunner's AP knocks tank B out on both pages; Stop takes
 * them away on both.
 */
async function enemyTankChecks(host, guest, label) {
  const enemy = (p) => p.page.evaluate(() => window.__enemy.state());
  const A = 3;
  const B = 4;
  const was = await host.page.evaluate(() => window.__drive.state());
  await host.page.evaluate(() => {
    window.__drive.place(0, 0, 0);
    window.__enemy.start(2, 'tanks');
  });
  const started = await waitFor(
    'both pages to draw the tanks driving',
    async () => {
      const [h, g] = await Promise.all([enemy(host), enemy(guest)]);
      return g.present[A] && g.guns[A].drawn && g.guns[B].drawn && !g.faceOff[A] && g.guns[A].moving && h.guns[A].along > 2
        ? { h, g }
        : null;
    },
    // The tanks' clock moves on by a capped step a frame: at 1 to 1.5 s frames tank A was 1 to 2 m along after 10 s.
    40000,
  ).catch(() => null);
  const [h1, g1] = await Promise.all([enemy(host), enemy(guest)]);
  const apart = Math.hypot(h1.guns[A].x - g1.guns[A].x, h1.guns[A].z - g1.guns[A].z);
  check(
    `The host's enemy tanks drive on both pages, drawn within a few metres of each other (${label})`,
    started !== null && apart < 6,
    `tank A ${apart.toFixed(1)} m apart (host ${h1.guns[A].along.toFixed(1)} m along, guest ${g1.guns[A].along.toFixed(1)} m)`,
  );

  await guest.page.evaluate(() => window.__enemy.meetTank(1));
  const met = await waitFor(
    "the guest's Meet B on both pages",
    async () => {
      const [h, g] = await Promise.all([enemy(host), enemy(guest)]);
      const t = await guest.page.evaluate(() => window.__drive.state());
      return Math.abs(t.z + 300) < 1 && h.guns[B].sees && !g.guns[B].moving ? { h, g } : null;
    },
    15000,
  ).catch(() => null);
  check(
    `The guest's Meet B parks the tank where tank B sees it, and tank B halts on both pages (${label})`,
    met !== null,
    met ? '' : JSON.stringify((await enemy(guest)).guns[B]),
  );
  await host.page.evaluate((i) => window.__enemy.hold(i, true), B);

  const records = (p) => p.page.evaluate(() => window.__firing.records());
  const before = (await records(host)).length;
  await guest.page.evaluate(
    (t) => {
      window.__loading.loadNow('ap');
      window.__firing.aimAt(t, 'ap');
    },
    (await guest.page.evaluate(() => window.__firing.enemyFirst)) + B,
  );
  await waitFor(
    'the host to draw the gun laid on tank B',
    async () => {
      const [h, g] = await Promise.all([host, guest].map((p) => p.page.evaluate(() => window.__turret.state())));
      return Math.abs(h.yaw - g.yaw) < 1e-4 && Math.abs(h.elevation - g.elevation) < 1e-4;
    },
    8000,
  ).catch(() => null);
  await guest.page.evaluate(() => window.__turret.pullTrigger());
  const out = await waitFor(
    'tank B knocked out on both pages',
    async () => {
      const [h, g] = await Promise.all([enemy(host), enemy(guest)]);
      return !h.alive[B] && !g.alive[B] && g.faceOff[B] ? { h, g } : null;
    },
    15000,
  ).catch(() => null);
  const record = (await records(host))[before];
  check(
    `The guest gunner's AP on tank B knocks it out on both pages (${label})`,
    out !== null && record?.counted === (await guest.page.evaluate(() => window.__firing.enemyFirst)) + B && out.g.alive[A],
    `${record ? `host "${record.line}"` : 'no shot'}, alive ${JSON.stringify(out?.g.alive ?? (await enemy(guest)).alive)}`,
  );

  await host.page.evaluate(() => window.__enemy.stop('tanks'));
  const stopped = await waitFor(
    'the tanks gone on both pages',
    async () => {
      const g = await enemy(guest);
      return !g.present[A] && !g.present[B] && !g.guns[A].drawn && !g.guns[B].drawn && g.faceOff[B] ? g : null;
    },
    // A runner's page can draw no frame for 10 s and more (SwiftShader's shared GPU process): wait as the march does.
    30000,
  ).catch(() => null);
  const left = stopped ?? (await enemy(guest));
  check(
    `Stop takes the enemy tanks away on both pages (${label})`,
    stopped !== null,
    stopped
      ? ''
      : JSON.stringify({
          present: left.present,
          drawn: [left.guns[A]?.drawn, left.guns[B]?.drawn],
          faceOff: left.faceOff,
          host: (await enemy(host)).present,
        }),
  );
  await guest.page.evaluate(() => window.__turret.forward());
  await host.page.evaluate(([x, z, h]) => window.__drive.place(x, z, h), [was.x, was.z, was.heading]);
}

/**
 * The damage model (F3.4) with the guest as gunner: the host's turret hit
 * knocks out the guest's power traverse; the guest's practice hit on
 * their own crewman wounds the gunner on both pages, the red only on the
 * guest's; the host's engine hits stop the engine on both; the guest's
 * Repair mends it all on both.
 */
async function damageChecks(host, guest, label) {
  const damage = (p) => p.page.evaluate(() => window.__damage.state());
  await host.page.evaluate(() => window.__damage.test('turret'));
  await waitFor('the guest to hear the traverse is out', async () => (await damage(guest)).traverse, 8000).catch(() => null);
  const yaw0 = await guest.page.evaluate(() => window.__turret.state().yaw);
  await guest.page.evaluate(() => window.__turret.set({ traverse: 1 }));
  await new Promise((r) => setTimeout(r, 1500));
  const yaw1 = await guest.page.evaluate(() => window.__turret.state().yaw);
  await guest.page.evaluate(() => window.__turret.set(null));
  check(
    `The host's turret hit knocks out the guest gunner's power traverse (${label})`,
    (await damage(guest)).traverse && Math.abs(yaw1 - yaw0) < 1e-3,
    `turned ${(yaw1 - yaw0).toFixed(4)} rad`,
  );

  await guest.page.evaluate(() => window.__damage.test('crew'));
  const wound = await waitFor(
    'the gunner wounded on both pages',
    async () => {
      const [h, g] = await Promise.all([damage(host), damage(guest)]);
      return h.gunner === 1 && g.gunner === 1 && g.dark > 0 ? { h, g } : null;
    },
    8000,
  ).catch(() => null);
  check(
    `The guest's own practice hit wounds the gunner on both pages, the red over the guest's eyes only (${label})`,
    wound !== null && wound.h.dark === 0,
    wound ? `guest dark ${wound.g.dark.toFixed(2)}, host dark ${wound.h.dark}` : JSON.stringify(await damage(guest)),
  );

  await host.page.evaluate(() => {
    window.__damage.test('engine');
    window.__damage.test('engine');
  });
  const dead = await waitFor(
    'the engine stopped on both pages',
    async () => {
      const [h, g] = await Promise.all([host, guest].map((p) => p.page.evaluate(() => window.__drive.state())));
      return !h.running && !g.running && g.stallCause === 'hit' && (await damage(guest)).engine === 2 ? g : null;
    },
    8000,
  ).catch(() => null);
  check(`Two engine hits on the host stop the engine on both pages (${label})`, dead !== null);

  await guest.page.evaluate(() => window.__damage.repair());
  const mended = await waitFor(
    'repaired on both pages',
    async () => {
      const [h, g] = await Promise.all([damage(host), damage(guest)]);
      const t = await guest.page.evaluate(() => window.__drive.state());
      return h.hits === 0 && g.hits === 0 && !g.traverse && t.running ? g : null;
    },
    8000,
  ).catch(() => null);
  check(`The guest's Repair mends it all on both pages, the engine running again (${label})`, mended !== null);
}

/**
 * The range run (F1.11) with the guest in the gunner's seat: the guest's
 * Start asks the host, both pages run the same run on the shared clock;
 * the host driver's Ready to fire has the guest gunner's page lay the gun
 * and load it; the guest's hit counts on the host and comes back; Stop
 * from the host ends it on both.
 */
/**
 * F4.5d, docs/training.md "Sharing a drill": a crew drill is the host's.
 * The guest's Start asks the host, both pages show the same drill and
 * step (each its own seat's part), the host's Skip moves both on, and the
 * guest's Stop ends it on both and puts the range run away.
 */
async function drillChecks(host, guest, label) {
  const t = (p) => p.page.evaluate(() => window.__training.state());
  await guest.page.evaluate(() => window.__training.start('x1'));
  const on = await waitFor(
    'both pages on the same drill',
    async () => {
      const [h, g] = await Promise.all([t(host), t(guest)]);
      // Each board is built on its page's next frame after the step changes.
      const shown = h.board?.state === 'on' && g.board?.state === 'on';
      return h.lesson === 'x1' && g.lesson === 'x1' && h.phase === 'on' && g.phase === 'on' && h.step === g.step && shown ? { h, g } : null;
    },
    40000,
  ).catch(() => null);
  const [h0, g0] = on ? [on.h, on.g] : await Promise.all([t(host), t(guest)]);
  check(
    `The guest's Range run together starts the drill on the host, and the guest follows it (${label})`,
    on !== null && h0.sent > 0 && g0.followed > 0 && g0.board?.course === 'Crew drill' && h0.board?.course === 'Crew drill',
    `host ${h0.lesson}/${h0.phase}/${h0.step} sent ${h0.sent}, guest ${g0.lesson}/${g0.phase}/${g0.step} followed ${g0.followed}`,
  );
  check(
    `Each page shows its own seat's part of the step, and what the crewmate does (${label})`,
    on !== null && h0.board.now !== g0.board.now && h0.board.crew === `Your crewmate: ${g0.board.now}`,
    `host "${h0.board?.now}" / "${h0.board?.crew}", guest "${g0.board?.now}" / "${g0.board?.crew}"`,
  );
  await host.page.evaluate(() => window.__training.skip());
  const moved = await waitFor(
    'both on the second step',
    async () => {
      const [h, g] = await Promise.all([t(host), t(guest)]);
      return h.step === 1 && g.step === 1 && g.skipped === 1 ? g : null;
    },
    15000,
  ).catch(() => null);
  check(`The host's Skip moves both pages on (${label})`, moved !== null, JSON.stringify(moved ?? (await t(guest)).step));
  await guest.page.evaluate(() => window.__training.stop());
  const stopped = await waitFor(
    'the drill stopped on both',
    async () => {
      const [h, g] = await Promise.all([t(host), t(guest)]);
      const run = await host.page.evaluate(() => window.__rangeRun.state().phase);
      return h.phase === 'idle' && g.phase === 'idle' && run === 'idle' ? true : null;
    },
    15000,
  ).catch(() => false);
  const [hs, gs] = await Promise.all([t(host), t(guest)]);
  check(
    `The guest's Stop ends the drill on both and puts the range run away (${label})`,
    stopped === true,
    `host ${hs.phase} sent ${hs.sent}, guest ${gs.phase} followed ${gs.followed}, run ${await host.page.evaluate(() => window.__rangeRun.state().phase)}`,
  );
}

async function runChecks(host, guest, label) {
  const run = (p) => p.page.evaluate(() => window.__rangeRun.state());
  await guest.page.evaluate(() => window.__rangeRun.start());
  const started = await waitFor(
    'both pages to run the same run',
    async () => {
      const [h, g] = await Promise.all([run(host), run(guest)]);
      return h.phase === 'running' && g.phase === 'running' && h.id === g.id && h.id > 0 ? { h, g } : null;
    },
    // Both pages were running run 1 when the check printed them, just after 8 s ran out on 1.6 s frames (2026-12-23).
    40000,
  ).catch(() => null);
  const tank = await host.page.evaluate(() => window.__drive.state());
  check(
    `The guest's Start begins a run on the host, the tank back at the start (${label})`,
    started !== null && Math.hypot(tank.x, tank.z) < 0.5,
    started
      ? `run ${started.h.id}, clocks ${started.h.clock.toFixed(2)} / ${started.g.clock.toFixed(2)} s`
      : JSON.stringify(await Promise.all([run(host), run(guest)])),
  );
  // The clock counts in from about -3 s and a page moves it on by no more than a frame's worth at a time: at three
  // frames a second it takes 8 s to pass 0.5 s, so give it time. What is judged is that the two pages agree.
  await waitFor('the clock to run', async () => (await run(host)).clock > 0.5, 30000).catch(() => null);
  const [h1, g1] = await Promise.all([run(host), run(guest)]);
  check(
    `Both pages' run clocks agree (${label})`,
    h1.clock > 0 && Math.abs(h1.clock - g1.clock) < 0.4,
    `host ${h1.clock.toFixed(2)} s, guest ${g1.clock.toFixed(2)} s`,
  );

  // The host drives: its Ready to fire has the gunner's page lay and load.
  await host.page.evaluate(() => window.__rangeRun.ready(1));
  const ready = await waitFor(
    'the gunner laid and loaded',
    async () =>
      guest.page.evaluate(
        () => window.__rangeRun.pending === -1 && window.__loading.state().loaded && window.__firing.predict().target === 1,
      ),
    10000,
  ).catch(() => false);
  check(
    `The driver's Ready to fire has the gunner's page lay the gun on the 250 m target and load it (${label})`,
    ready,
    `gunner loaded ${await guest.page.evaluate(() => window.__loading.state().loaded)}, would: ${await guest.page.evaluate(() => window.__firing.predict().line)}`,
  );
  await waitFor(
    'the host to draw the gun laid',
    async () => {
      const [h, g] = await Promise.all([host, guest].map((p) => p.page.evaluate(() => window.__turret.state())));
      return Math.abs(h.yaw - g.yaw) < 1e-4 && Math.abs(h.elevation - g.elevation) < 1e-4;
    },
    8000,
  ).catch(() => null);
  await guest.page.evaluate(() => window.__turret.pullTrigger());
  const counted = await waitFor(
    'both pages to count the hit',
    async () => {
      const [h, g] = await Promise.all([run(host), run(guest)]);
      // The flags are drawn on the next frame after the run event lands: wait for that too.
      const up = await guest.page.evaluate(() => window.__rangeRun.flags()[1]);
      return h.targets === 1 && g.targets === 1 && g.hitAt[1] >= 0 && up ? { h, g } : null;
    },
    10000,
  ).catch(() => null);
  const flags = await guest.page.evaluate(() => window.__rangeRun.flags());
  check(
    `The gunner's hit counts on the host and comes back: one target, its flag up, the run assisted (${label})`,
    counted !== null &&
      counted.h.shots === 1 &&
      counted.g.shots === 1 &&
      counted.h.assisted &&
      counted.g.assisted &&
      flags.join() === 'false,true,false',
    counted
      ? `host ${counted.h.line}; guest ${counted.g.line}; flags ${flags.join(', ')}`
      : JSON.stringify(await Promise.all([run(host), run(guest)])),
  );

  await host.page.evaluate(() => window.__rangeRun.stop());
  const stopped = await waitFor('the guest to see the run stop', async () => (await run(guest)).phase === 'idle', 8000).catch(() => false);
  check(`Stop ends the run on both pages (${label})`, stopped, `guest ${(await run(guest)).line}`);
  await guest.page.evaluate(() => {
    window.__loading.reset();
    window.__turret.forward();
  });
}

/**
 * The biathlon course (F5.3a): the host keeps the crew's progress round the
 * course and sends it as a reliable `course` event. The host drives across
 * the start line and the guest hears Lap 1 start; the guest's Line 2
 * shortcut parks the tank in firing box 2 through the host, and both pages
 * show it halted there, with line practice's flags over line 2. The driving challenge's going (F5.3d): a thrown
 * track and the sink reach the guest in the tank's packet. A fall off the
 * bridge fades the guest's view out and in with the host's, and the guest
 * hears the +30 s penalty.
 */
/**
 * Both pages on map `id` (F5.13): `asker` chooses it (the host switches, a
 * guest asks the host with `map-ask`) unless they are there already, and it
 * waits for both pages to show it with the view clear, on the same switch,
 * the host having heard the guest's `map-ready`.
 */
async function bothOn(host, guest, id, asker = host) {
  const maps = () => Promise.all([host, guest].map((p) => p.page.evaluate(() => window.__map.state())));
  const [now] = await maps();
  if (now.id !== id || now.phase !== 'shown') await asker.page.evaluate((to) => window.__map.go(to), id);
  return waitFor(
    `both pages on the ${id} map`,
    async () => {
      const [h, g] = await maps();
      return h.id === id && g.id === id && h.phase === 'shown' && g.phase === 'shown' && h.gen === g.gen && h.guestReady >= h.gen
        ? { h, g }
        : null;
    },
    30000,
  );
}

/**
 * Switching maps (F5.13): the host's choice of the biathlon ground takes
 * the guest with it (the `map` event, the guest's `map-ready`), the tank at
 * the map's start on both pages; the guest's choice of the training area
 * asks the host (`map-ask`) and both go back.
 */
async function mapChecks(host, guest, label) {
  const before = await host.page.evaluate(() => window.__map.state());
  // The guest's whole view goes black with the loading words in it, no board (John 2026-12-12): sampled in its page,
  // since its build can be over between two of this script's looks.
  await guest.page.evaluate(() => {
    const w = (window.__mapWatch = { darkest: 0, words: '', board: false, timer: 0 });
    w.timer = setInterval(() => {
      const m = window.__map.state();
      w.darkest = Math.max(w.darkest, window.__seats.fade);
      if (m.sign && m.signOnBlack && window.__seats.fade > 0.5) w.words = m.sign;
      if (m.sign && !m.signOnBlack) w.board = true;
    }, 10);
  });
  const there = await bothOn(host, guest, 'biathlon').catch(() => null);
  // The map can say 'shown' a frame before the seat's fade (SeatSystem runs before MapSystem) has cleared: wait for it.
  await waitFor("the guest's view to clear", () => guest.page.evaluate(() => window.__seats.fade === 0), 3000).catch(() => null);
  const watched = await guest.page.evaluate(
    () => (clearInterval(window.__mapWatch.timer), { ...window.__mapWatch, fade: window.__seats.fade }),
  );
  check(
    `The guest's whole view fades to black with "Loading the biathlon ground" in it, no board, and clears again (${label})`,
    watched.darkest >= 0.5 && /^Loading the biathlon ground$/.test(watched.words) && !watched.board && watched.fade === 0,
    `guest: darkest ${watched.darkest.toFixed(2)}, words "${watched.words}", board ${watched.board}, now ${watched.fade.toFixed(2)}`,
  );
  const seen = await waitFor(
    "the guest to see the tank at the biathlon ground's start",
    async () => {
      const t = await guest.page.evaluate(() => window.__drive.state());
      return Math.hypot(t.x - 37, t.z) < 0.5 ? t : null;
    },
    8000,
  ).catch(() => null);
  check(
    `The host's switch to the biathlon ground takes the guest with it, the guest ready and the tank at its start on both pages (${label})`,
    there !== null &&
      seen !== null &&
      there.h.gen === before.gen + 1 &&
      there.g.fixtures.join() === 'course' &&
      there.g.version === there.h.version,
    there
      ? `switch ${there.h.gen}, guest on ${there.g.id} (ready ${there.h.guestReady}), guest sees the tank at ${seen ? `${seen.x.toFixed(1)}, ${seen.z.toFixed(1)}` : 'the old place'}`
      : JSON.stringify(await Promise.all([host, guest].map((p) => p.page.evaluate(() => window.__map.state())))),
  );
  const back = await bothOn(host, guest, 'training', guest).catch(() => null);
  check(
    `The guest's Maps choice asks the host, and both pages go back to the training area together (${label})`,
    back !== null && there !== null && back.h.gen === there.h.gen + 1 && back.g.repeats,
    back
      ? `switch ${back.h.gen}`
      : JSON.stringify(await Promise.all([host, guest].map((p) => p.page.evaluate(() => window.__map.state())))),
  );
}

async function courseChecks(host, guest, label) {
  // The course is on the biathlon ground (F5.13).
  await bothOn(host, guest, 'biathlon').catch(() => null);
  const course = (p) => p.page.evaluate(() => window.__course.state());
  const wasRunning = (await host.page.evaluate(() => window.__drive.state())).running;
  const heard = await guest.page.evaluate(() => window.__course.received);
  await host.page.evaluate(() => window.__course.go());
  // Up the course a few metres a hop (each short of a jump), across the start line.
  for (const s of [-3, 5]) {
    const frames = await host.page.evaluate(() => window.__course.frames);
    await host.page.evaluate((at) => {
      const p = window.__course.pointAt(at);
      window.__drive.place(p.x, p.z, p.heading);
    }, s);
    await waitFor(
      'a frame after the move',
      async () => (await host.page.evaluate(() => window.__course.frames)) >= frames + 2,
      10000,
    ).catch(() => null);
  }
  const started = await waitFor(
    'the guest to hear lap 1 start',
    async () => {
      const [h, g] = await Promise.all([course(host), course(guest)]);
      return h.started && g.started && g.note === 'Lap 1: go!' ? { h, g } : null;
    },
    8000,
  ).catch(() => null);
  const received = await guest.page.evaluate(() => window.__course.received);
  check(
    `The host's crossing of the start line starts lap 1 on both pages (${label})`,
    started !== null && received > heard && started.g.laps === 0,
    started
      ? `guest "${started.g.line}", ${received - heard} course events heard`
      : JSON.stringify(await Promise.all([course(host), course(guest)])),
  );

  // Practice → Biathlon → Line 2 from the guest: the tank parked through the host, and line practice there (its board flags).
  await guest.page.evaluate(() => window.__rangeRun.practise(1));
  const inBox = await waitFor(
    'both pages to show the tank halted in box 2',
    async () => {
      const [h, g] = await Promise.all([course(host), course(guest)]);
      return h.box === 1 && h.halted && g.box === 1 && g.halted ? { h, g } : null;
    },
    10000,
  ).catch(() => null);
  const tank = await host.page.evaluate(() => window.__drive.state());
  check(
    `The guest's Line 2 parks the tank in firing box 2 with the engine running, halted there on both pages (${label})`,
    inBox !== null && tank.running && !inBox.g.started,
    inBox
      ? `tank at ${tank.x.toFixed(1)}, ${tank.z.toFixed(1)}, engine ${tank.running ? 'running' : 'off'}; guest "${inBox.g.line}"`
      : JSON.stringify(await Promise.all([course(host), course(guest)])),
  );
  const practice = await waitFor(
    'both pages to show line 2 practice flags',
    async () => {
      const [h, g] = await Promise.all(
        [host, guest].map((p) => p.page.evaluate(() => ({ mode: window.__rangeRun.state().mode, flags: window.__rangeRun.boardFlags() }))),
      );
      return h.mode === 'line' && g.mode === 'line' && g.flags.join() === 'none,none,none,aim,none,none' ? { h, g } : null;
    },
    8000,
  ).catch(() => null);
  check(
    `The guest's Line 2 starts line practice on the host, and the guest sees line 2's left board flagged yellow (${label})`,
    practice !== null,
    practice
      ? `guest ${practice.g.flags.join()}`
      : JSON.stringify(await guest.page.evaluate(() => ({ mode: window.__rangeRun.state().mode, flags: window.__rangeRun.boardFlags() }))),
  );

  // The going (F5.3d): a thrown track reaches the guest in the tank's packet, with the crew's sign (out of the mud the sink goes at once).
  await host.page.evaluate(() => window.__drive.going({ thrown: 1, refit: 40 }));
  const going = await waitFor(
    'the guest to see the thrown track',
    async () => {
      const t = await guest.page.evaluate(() => ({ ...window.__drive.state(), sign: window.__drive.sign }));
      return t.thrown === 1 && t.refit > 30 && /Left track thrown/.test(t.sign) ? t : null;
    },
    // Up to 40 s, done as soon as it holds: on a slow runner the host's sign came 0.8 s after an 8 s wait ran out (PR #251 CI).
    40000,
  ).catch(() => null);
  check(
    `A track thrown on the host's tank reaches the guest with its refit, and the guest's sign says so (${label})`,
    going !== null,
    going
      ? `guest: thrown ${going.thrown}, refit ${going.refit} s, sign "${going.sign}"`
      : JSON.stringify(
          await guest.page.evaluate(() => {
            const t = window.__drive.state();
            return { thrown: t.thrown, refit: t.refit, sign: window.__drive.sign };
          }),
        ),
  );
  await host.page.evaluate(() => window.__drive.going({ thrown: 0, refit: 0 }));

  // A fall off the bridge: the guest's view goes dark and clears again with the host's, and the guest hears the penalty. A page
  // drawn in software may step past the 0.6 s of full black, so any deep fade passes here; the XR test checks the black.
  await guest.page.evaluate(() => {
    const w = { darkest: 0, timer: 0 };
    w.timer = setInterval(() => {
      w.darkest = Math.max(w.darkest, window.__seats.fade);
    }, 10);
    window.__fallWatch = w;
  });
  await host.page.evaluate(() => {
    const { bridge, obstacles } = window.__course.layout();
    window.__drive.place(bridge.x + 0.9, bridge.z - 10, obstacles.bridge.heading);
  });
  const fell = await waitFor(
    'the guest to see the fall and its view clear again',
    async () => {
      const g = await guest.page.evaluate(() => ({
        ...window.__course.state(),
        darkest: window.__fallWatch.darkest,
        fade: window.__seats.fade,
        fall: window.__drive.state().fall,
      }));
      return g.falls >= 1 && /\+30 s/.test(g.note) && g.darkest >= 0.5 && g.fade === 0 && g.fall === 0 ? g : null;
      // The fall's 2.3 s run on the game clock, which moves a frame's worth at most at a time: at 390 ms a frame it takes
      // the host and then the guest several seconds each (docs/testing.md, "A check must hold at any frame rate").
    },
    30000,
  ).catch(() => null);
  const guestFall = await guest.page.evaluate(
    () => (
      clearInterval(window.__fallWatch.timer),
      { ...window.__course.state(), darkest: window.__fallWatch.darkest, fade: window.__seats.fade }
    ),
  );
  check(
    `A fall off the bridge fades the guest's view to black and back with the host's, and the guest hears the +30 s (${label})`,
    fell !== null,
    `guest: darkest ${guestFall.darkest.toFixed(2)}, now ${guestFall.fade.toFixed(2)}, falls ${guestFall.falls}, note "${guestFall.note}"`,
  );

  // Back to the training area and the range start as the later checks expect, the ranges fixed again, the engine as it was (the fall stopped it).
  await host.page.evaluate(() => window.__rangeRun.pickRanges(false));
  await bothOn(host, guest, 'training').catch(() => null);
  await host.page.evaluate((running) => {
    window.__drive.engine(running ? 'start' : 'stop');
    window.__drive.reset();
  }, wasRunning);
  await waitFor(
    'the guest to see the tank back',
    async () => {
      const t = await guest.page.evaluate(() => window.__drive.state());
      return Math.hypot(t.x, t.z) < 0.5;
    },
    8000,
  ).catch(() => null);
}

/**
 * The biathlon race (F5.3b), with the host driving and the guest gunner:
 * the host's Start parks the tank at the course's start and both pages
 * show the race, the guest gunner's rack holding the line's three rounds
 * (the host draws the empty slot from the loading packet); after Go the
 * host's Ready line 1 has the guest's page lay and load in box 1, and the
 * guest's trigger brings the board down on both pages and spends a round
 * on both; the guest's Stop ends the race on both, the rack full again.
 */
/**
 * The biathlon replay (docs/biathlon-replay.md), from the race's score board
 * on both pages: the guest's Watch replay opens it on both, each page
 * playing its own recording of the same race; the guest's pause and the
 * host's seek hold on both; each player's view is their own; the host's
 * Close shuts it on both and gives both score boards back.
 */
async function replayChecks(host, guest, label) {
  const rp = (p) => p.page.evaluate(() => ({ ...window.__replay.state(), chapters: undefined, page: window.__startScreen.page }));
  await guest.page.evaluate(() => window.__startScreen.click('race-replay'));
  const opened = await waitFor(
    'the replay open on both pages, the same race',
    async () => {
      const [h, g] = await Promise.all([rp(host), rp(guest)]);
      return h.open && g.open && h.key === g.key && h.screen && g.screen && h.page === null && g.page === null && g.raceSamples > 0
        ? { h, g }
        : null;
    },
    10000,
  ).catch(() => null);
  check(
    `The guest's Watch replay on the score board opens the replay of the race on both pages, each from its own recording (${label})`,
    opened !== null,
    opened
      ? `race ${opened.h.key}: ${opened.h.raceSamples} samples on the host's page, ${opened.g.raceSamples} on the guest's`
      : JSON.stringify({ h: await rp(host), g: await rp(guest) }),
  );
  await guest.page.evaluate(() => window.__replay.press('replay-play'));
  const paused = await waitFor(
    'the replay paused on both pages',
    async () => {
      const [h, g] = await Promise.all([rp(host), rp(guest)]);
      return !h.playing && !g.playing && Math.abs(h.at - g.at) < 0.5 ? { h, g } : null;
    },
    8000,
  ).catch(() => null);
  const start = (await host.page.evaluate(() => window.__replay.state().chapters[0]?.from)) ?? 0;
  await host.page.evaluate((t) => window.__replay.seek(t), start + 1);
  const sought = await waitFor(
    "the host's seek on both pages",
    async () => {
      const [h, g] = await Promise.all([rp(host), rp(guest)]);
      return Math.abs(h.at - (start + 1)) < 0.15 && Math.abs(g.at - (start + 1)) < 0.15 ? { h, g } : null;
    },
    8000,
  ).catch(() => null);
  await guest.page.evaluate(() => window.__replay.view('overhead'));
  await new Promise((r) => setTimeout(r, 500));
  const views = await Promise.all([rp(host), rp(guest)]);
  check(
    `The replay's playhead is shared: the guest's pause and the host's seek hold on both pages, while each player picks their own view (${label})`,
    paused !== null && sought !== null && views[0].view === 'chase' && views[1].view === 'overhead',
    JSON.stringify({
      paused: paused && [paused.h.at, paused.g.at],
      sought: sought && [sought.h.at, sought.g.at],
      views: views.map((v) => v.view),
    }),
  );
  await host.page.evaluate(() => window.__replay.close());
  const closed = await waitFor(
    'the replay shut on both pages, the score boards back',
    async () => {
      const [h, g] = await Promise.all([rp(host), rp(guest)]);
      return !h.open && !g.open && !h.panel && !g.panel && h.page === 'race' && g.page === 'race' ? { h, g } : null;
    },
    8000,
  ).catch(() => null);
  check(
    `The host's Close shuts the replay on both pages and gives both their score boards back (${label})`,
    closed !== null,
    closed ? '' : JSON.stringify({ h: await rp(host), g: await rp(guest) }),
  );
  await guest.page.evaluate(() => window.__replay.view('chase'));
}

async function raceChecks(host, guest, label) {
  const run = (p) => p.page.evaluate(() => window.__rangeRun.state());
  const places = (p) => p.page.evaluate(() => window.__loading.state().shells.map((s) => s.place));
  // The race is on the biathlon ground (F5.13).
  await bothOn(host, guest, 'biathlon').catch(() => null);
  const wasRunning = (await host.page.evaluate(() => window.__drive.state())).running;
  // The host picks this race's ranges, as in play (the pages load with them fixed).
  await host.page.evaluate(() => window.__rangeRun.pickRanges(true));
  await host.page.evaluate(() => window.__rangeRun.race());
  const started = await waitFor(
    'both pages to show the race with three rounds in the rack',
    async () => {
      const [h, g, hp, gp, rounds] = await Promise.all([
        run(host),
        run(guest),
        places(host),
        places(guest),
        guest.page.evaluate(() => window.__rangeRun.rounds()),
      ]);
      const three = (p) => p.filter((x) => x === 'rack').length === 3 && p.filter((x) => x === 'spent').length === 1;
      return h.mode === 'biathlon' &&
        h.phase === 'running' &&
        g.mode === 'biathlon' &&
        g.phase === 'running' &&
        rounds === 3 &&
        three(gp) &&
        three(hp)
        ? { h, g }
        : null;
    },
    // Up to 40 s, done as soon as it holds: on a slow runner the host's rack hadn't spent its round at 10 s (PR #251 CI).
    40000,
  ).catch(() => null);
  const tank = await host.page.evaluate(() => window.__drive.state());
  check(
    `The host's Start begins a race at the course's start on both pages, the guest gunner's rack holding three rounds on both (${label})`,
    started !== null && Math.abs(tank.x - 37) < 0.5 && Math.abs(tank.z) < 0.5,
    started
      ? `guest "${started.g.line}", tank at ${tank.x.toFixed(1)}, ${tank.z.toFixed(1)}`
      : JSON.stringify({ h: await run(host), g: await run(guest), hp: await places(host), gp: await places(guest) }),
  );

  const placed = await waitFor(
    "the guest's boards at the host's ranges",
    async () => {
      const [h, g, hb, gb] = await Promise.all([
        host.page.evaluate(() => window.__rangeRun.ranges()),
        guest.page.evaluate(() => window.__rangeRun.ranges()),
        host.page.evaluate(() => window.__course.layout().boards),
        guest.page.evaluate(() => window.__course.layout().boards),
      ]);
      return JSON.stringify(h) === JSON.stringify(g) && hb.every((b, j) => Math.hypot(b.x - gb[j].x, b.z - gb[j].z) < 0.01)
        ? { h, g }
        : null;
    },
    10000,
  ).catch(() => null);
  check(
    `The host's race picks its lines' ranges (350–450 m, 450–550 m) and the guest's boards stand at them too (${label})`,
    placed !== null && placed.h[0] >= 350 && placed.h[0] <= 450 && placed.h[1] >= 450 && placed.h[1] <= 550,
    placed
      ? `${placed.h.join(' and ')} m`
      : JSON.stringify({
          h: await host.page.evaluate(() => window.__rangeRun.ranges()),
          g: await guest.page.evaluate(() => window.__rangeRun.ranges()),
        }),
  );

  await waitFor('Go', async () => (await run(host)).clock >= 0.2, 30000).catch(() => null);
  await host.page.evaluate(() => window.__rangeRun.readyLine(0));
  const laid = await waitFor(
    "the guest's page laid and loaded in box 1",
    async () => {
      const [loaded, line] = await Promise.all([
        guest.page.evaluate(() => window.__loading.state().loaded),
        guest.page.evaluate(() => window.__rangeRun.lineNow()),
      ]);
      return loaded && line === 0;
    },
    15000,
  ).catch(() => false);
  await guest.page.evaluate(() => window.__turret.pullTrigger());
  const down = await waitFor(
    'the board down on both pages, a round spent',
    async () => {
      const [h, g, gc, hp, gf] = await Promise.all([
        run(host),
        run(guest),
        guest.page.evaluate(() => window.__rangeRun.covers()),
        places(host),
        guest.page.evaluate(() => window.__rangeRun.boardFlags()),
      ]);
      // The guest's board flags (docs/biathlon-race.md): green over the board down, yellow moved on to the next.
      return h.boardAt[0] >= 0 &&
        g.boardAt[0] >= 0 &&
        gc[0] &&
        gf[0] === 'hit' &&
        gf[1] === 'aim' &&
        h.rounds === 2 &&
        g.rounds === 2 &&
        hp.filter((x) => x === 'spent').length === 2
        ? { h, g }
        : null;
    },
    10000,
  ).catch(() => null);
  check(
    `The host's Ready line 1 has the guest gunner lay and load; the guest's round brings the board down (its flag green, the next yellow) and spends a round on both pages (${label})`,
    laid && down !== null && down.h.shots === 1,
    down ? `host "${down.h.line}"` : `laid ${laid}; ${JSON.stringify({ h: await run(host), g: await run(guest), hp: await places(host) })}`,
  );

  // The race's finish and score board (docs/biathlon-results.md): the guest's Finish ends it on both pages; the host
  // stops and parks the tank, the guest gunner's share parked too; both pages open the score board; the host's Race again
  // starts a new race for both and shuts both boards.
  const parksBefore = await guest.page.evaluate(() => window.__startScreen.parks);
  await guest.page.evaluate(() => window.__rangeRun.finish());
  const board = (p) =>
    p.page.evaluate(() => ({
      page: window.__startScreen.page,
      time: window.__startScreen.text('race-time'),
      title: window.__startScreen.text('race-title'),
    }));
  const finished = await waitFor(
    'the race over, the tank parked and the score board up on both pages',
    async () => {
      const [h, g, t, parks, hb, gb] = await Promise.all([
        run(host),
        run(guest),
        host.page.evaluate(() => window.__drive.state()),
        guest.page.evaluate(() => window.__startScreen.parks),
        board(host),
        board(guest),
      ]);
      return h.phase === 'done' &&
        g.phase === 'done' &&
        !t.running &&
        Math.abs(t.speed) < 0.05 &&
        parks > parksBefore &&
        hb.page === 'race' &&
        gb.page === 'race'
        ? { h, g, hb, gb }
        : null;
    },
    25000,
  ).catch(() => null);
  check(
    `The guest's Finish ends the race on both pages: the host parks the tank (engine off) and the guest its share, and both open the score board with the same time (${label})`,
    finished !== null && finished.h.assisted && finished.hb.time === finished.gb.time && finished.gb.title === 'Finished (assisted)',
    finished
      ? `${finished.hb.time} on both, "${finished.gb.title}"`
      : JSON.stringify({
          h: await run(host),
          g: await run(guest),
          hb: await board(host),
          gb: await board(guest),
          parks: await guest.page.evaluate(() => window.__startScreen.parks),
        }),
  );
  await replayChecks(host, guest, label);
  const doneId = (await run(host)).id;
  await host.page.evaluate(() => window.__startScreen.click('race-again'));
  const again = await waitFor(
    'a new race on both pages, both boards shut',
    async () => {
      const [h, g, hb, gb] = await Promise.all([run(host), run(guest), board(host), board(guest)]);
      return h.id > doneId && h.phase === 'running' && g.id === h.id && g.phase === 'running' && hb.page === null && gb.page === null
        ? { h, g }
        : null;
    },
    15000,
  ).catch(() => null);
  check(
    `The host's Race again on the score board starts a new race on both pages and shuts both boards (${label})`,
    again !== null,
    again
      ? `race ${again.h.id}`
      : JSON.stringify({ h: await run(host), g: await run(guest), hb: await board(host), gb: await board(guest) }),
  );

  await guest.page.evaluate(() => window.__rangeRun.stop());
  const stopped = await waitFor(
    'the race over on both pages, the rack full',
    async () => {
      const [h, g, gp, rounds] = await Promise.all([
        run(host),
        run(guest),
        places(guest),
        guest.page.evaluate(() => window.__rangeRun.rounds()),
      ]);
      return h.phase === 'idle' && g.phase === 'idle' && rounds === null && gp.every((x) => x === 'rack') ? { h, g } : null;
    },
    10000,
  ).catch(() => null);
  check(
    `The guest's Stop ends the race on both pages, the rack full again (${label})`,
    stopped !== null,
    stopped ? '' : JSON.stringify({ h: await run(host), g: await run(guest), gp: await places(guest) }),
  );

  // Back to the training area and the range start as the later checks expect, the ranges fixed again.
  await host.page.evaluate(() => window.__rangeRun.pickRanges(false));
  await bothOn(host, guest, 'training').catch(() => null);
  await host.page.evaluate((running) => {
    if (!running) window.__drive.engine('stop');
    window.__drive.reset();
    window.__turret.forward();
  }, wasRunning);
  await waitFor(
    'the guest to see the tank back',
    async () => {
      const t = await guest.page.evaluate(() => window.__drive.state());
      return Math.hypot(t.x, t.z) < 0.5;
    },
    8000,
  ).catch(() => null);
}

/**
 * Comfort and stats (F1.14), after runChecks' run: each page wrote the
 * stopped run's row and got the crewmate's seat times for it (the
 * `run-stats` event), and the guest's Bumps → Reduced makes the host's
 * tank ride on reduced bumps (the `comfort` event).
 */
async function statsChecks(host, guest, label) {
  const lastRun = (p) =>
    p.page.evaluate(
      () =>
        window.__stats
          .rows()
          .filter((r) => r.kind === 'run')
          .at(-1) ?? null,
    );
  const rows = await waitFor(
    "both pages' rows with the crewmate's numbers",
    async () => {
      const [h, g] = await Promise.all([lastRun(host), lastRun(guest)]);
      return h && g && h.run === g.run && h.crew && g.crew ? { h, g } : null;
    },
    8000,
  ).catch(() => null);
  const both = rows ?? { h: await lastRun(host), g: await lastRun(guest) };
  const say = (r) =>
    r
      ? `run ${r.run} ${r.result}, ${r.shots} shots, driver ${r.driver.toFixed(1)} s, gunner ${r.gunner.toFixed(1)} s, crewmate ${r.crewmate}` +
        (r.crew ? ` (driver ${r.crew.driver.toFixed(1)} s, gunner ${r.crew.gunner.toFixed(1)} s)` : ' (no crew numbers)')
      : 'no row';
  check(
    `Each page writes the stopped run's row with its own and the crewmate's seat times (${label})`,
    rows !== null &&
      rows.h.result === 'stopped' &&
      rows.g.result === 'stopped' &&
      rows.h.shots === 1 &&
      rows.g.shots === 1 &&
      rows.h.crewmate === 'player' &&
      rows.g.crewmate === 'player' &&
      rows.h.driver > 0.5 &&
      rows.g.gunner > 0.5 &&
      rows.h.crew.gunner > 0.5 &&
      rows.g.crew.driver > 0.5,
    `host ${say(both.h)}; guest ${say(both.g)}`,
  );

  const bumps = (p) => p.page.evaluate(() => ({ bumps: window.__drive.bumps, crew: window.__drive.crewBumps }));
  await guest.page.evaluate(() => window.__gameMenu.click('row-bumps-1'));
  const reduced = await waitFor(
    'the host to ride on reduced bumps',
    async () => {
      const [h, g] = await Promise.all([bumps(host), bumps(guest)]);
      return h.bumps === 'reduced' && h.crew === 'reduced' && g.bumps === 'reduced' ? { h, g } : null;
    },
    5000,
  ).catch(() => null);
  await guest.page.evaluate(() => window.__gameMenu.click('row-bumps-0'));
  const full = await waitFor('the host back on full bumps', async () => (await bumps(host)).bumps === 'full', 5000).catch(() => false);
  check(
    `The guest's Bumps → Reduced makes the host's tank ride on reduced bumps, and Full puts it back (${label})`,
    reduced !== null && full,
    `host ${JSON.stringify(reduced?.h ?? (await bumps(host)))}, then ${full ? 'full' : 'still reduced'}`,
  );
}

async function coatChecks(host, guest) {
  // Coat colours: each player's pick, told on connecting and on changing (and the crew's name, told with them).
  const colors = async () =>
    Promise.all([host, guest].map((p) => p.page.evaluate(() => ({ mine: window.__net.color, theirs: window.__net.remoteColor }))));
  const [h0, g0] = await colors();
  // The game menu's coat swatches pick a colour.
  const pick = (g0.mine + 1) % 8;
  await guest.page.evaluate((i) => window.__gameMenu.click(`coat-${i}`), pick);
  const recolored = await waitFor(
    'the host to see the new coat',
    async () => {
      const [h] = await colors();
      return h.theirs === pick ? h : null;
    },
    3000,
  ).catch(() => null);
  check(
    'Each player sees the coat colour the other picked',
    h0.theirs === g0.mine && g0.theirs === h0.mine && recolored !== null,
    `host sees ${h0.theirs} (guest wears ${g0.mine}), guest sees ${g0.theirs} (host wears ${h0.mine}), then ${recolored ? `host sees ${recolored.theirs}` : 'no change seen'}`,
  );
  // The crew's name (docs/crew-names.md): each page told the other its id with its coat, and both make the same crew of the two.
  const crews = await waitFor(
    'both pages to name the same crew',
    async () => {
      const [h, g] = await Promise.all([host, guest].map((p) => p.page.evaluate(() => window.__net.crew())));
      return h.peer === g.me && g.peer === h.me && h.key === g.key ? { h, g } : null;
    },
    5000,
  ).catch(async () => {
    const [h, g] = await Promise.all([host, guest].map((p) => p.page.evaluate(() => window.__net.crew())));
    return { h, g, failed: true };
  });
  const { h, g } = crews;
  const strip = await host.page.evaluate(() => window.__startScreen.text('hq-crew-name'));
  check(
    'Both players get the same crew name, made from both their ids',
    !crews.failed &&
      h.name === g.name &&
      /^[A-Z][a-z]+ [A-Z][a-z]+$/.test(h.name) &&
      h.key.includes(h.me) &&
      h.key.includes(g.me) &&
      h.me !== g.me,
    `host ${h.me} calls the crew ${h.name} (${h.key}), guest ${g.me} calls it ${g.name} (${g.key}); host's HQ strip says ${strip}`,
  );
}

/**
 * One page on its own, no crew yet: the microphone asked for up front, the
 * Enter VR button, joining a crew from the keypad, the game menu's frame
 * rate and eye height, and the start-up settings' reload. Returns the
 * page's console errors.
 */
async function soloPageChecks(browser) {
  // Microphone up front, on a page that hasn't joined a crew. This page also
  // pretends to have a VR headset, for the Enter VR button.
  const solo = await openPlayer(browser, 'name=Di', () => {
    const xr = navigator.xr ?? {};
    window.__vrRequests = 0;
    xr.isSessionSupported = async (mode) => mode === 'immersive-vr';
    xr.requestSession = async (mode, options) => {
      window.__vrRequests++;
      window.__vrOptions = options;
      throw new DOMException('No headset in this test', 'NotSupportedError');
    };
    if (!navigator.xr) {
      Object.defineProperty(navigator, 'xr', { value: Object.assign(xr, { addEventListener() {}, removeEventListener() {} }) });
    }
  });
  const mic = (page) =>
    page.evaluate(() => ({
      text: document.getElementById('crew-mic').textContent,
      button: getComputedStyle(document.getElementById('crew-allow-mic')).display !== 'none',
      open: window.__net.voice.micTrack !== null,
    }));
  const before = await mic(solo.page);
  if (before.button) {
    await solo.page.evaluate(() => document.getElementById('crew-allow-mic').click());
  }
  const after = await waitFor(
    'the microphone to be allowed',
    async () => {
      const m = await mic(solo.page);
      return m.text.startsWith('Microphone allowed') ? m : null;
    },
    5000,
  ).catch(() => null);
  check(
    'A page asks for the microphone up front without keeping it open',
    after !== null && !after.button && !after.open,
    `before: "${before.text}"${before.button ? ' with the Allow button' : ''}; after: ${after ? `"${after.text}", mic ${after.open ? 'open' : 'closed'}` : 'never allowed'}`,
  );

  // The page's own Enter VR button stays once a crew is joined (the browser's
  // offer can be withdrawn then), and asks for a VR session.
  const enterVr = () =>
    solo.page.evaluate(() => {
      const b = document.getElementById('crew-enter-vr');
      return b !== null && getComputedStyle(b).display !== 'none';
    });
  const shownSolo = await waitFor('the Enter VR button', enterVr, 5000).catch(() => false);
  // Di joins a crew of her own by typing its code on the start screen's keypad.
  await solo.page.evaluate(() => {
    const s = window.__startScreen;
    s.click('start-join');
    for (const key of ['S', 'V', 'del', 'W', 'R', 'T']) {
      s.click(`key-${key}`);
    }
    s.click('start-join-go');
  });
  const typed = await waitFor(
    'Di waiting in the lobby',
    async () =>
      (await state(solo.page)) === 'waiting'
        ? solo.page.evaluate(() => ({
            page: window.__startScreen.page,
            status: window.__startScreen.text('start-crew-status'),
            title: window.__startScreen.text('start-crew-title'),
            url: location.search,
          }))
        : null,
    10000,
  ).catch(() => null);
  check(
    'The start screen joins a crew typed on its keypad',
    typed !== null &&
      typed.page === 'crew' &&
      typed.title === 'Crew SWRT' &&
      typed.status === 'Waiting for your crewmate.' &&
      typed.url.includes('room=SWRT'),
    JSON.stringify(typed),
  );
  const shownInCrew = await enterVr();
  await solo.page.evaluate(() => document.getElementById('crew-enter-vr').click());
  const requests = await waitFor('a VR session request', () => solo.page.evaluate(() => window.__vrRequests), 3000).catch(() => 0);
  check(
    'The page has its own Enter VR button, kept after joining a crew',
    shownSolo && shownInCrew && requests > 0,
    `shown ${shownSolo ? 'solo' : 'not solo'}, ${shownInCrew ? 'and' : 'but not'} in a crew; ${requests} session request(s) on click`,
  );
  // A PC browser (this one) isn't asked for WebXR Layers (sessionInitFor in src/vr-messages.ts).
  const vrOptions = await solo.page.evaluate(() => window.__vrOptions ?? null);
  check(
    'A PC VR request leaves out WebXR Layers and keeps the floor',
    vrOptions !== null && !vrOptions.optionalFeatures.includes('layers') && vrOptions.optionalFeatures.includes('local-floor'),
    JSON.stringify(vrOptions),
  );
  // A refused request says why under the button, and the button can be pressed again.
  const vrNote = await waitFor(
    "the reason VR didn't start",
    () =>
      solo.page.evaluate(() => {
        const note = document.getElementById('crew-vr-status');
        const b = document.getElementById('crew-enter-vr');
        return note && getComputedStyle(note).display !== 'none' && note.textContent.startsWith("VR didn't start")
          ? { text: note.textContent, disabled: b.disabled }
          : null;
      }),
    3000,
  ).catch(() => null);
  check(
    'A refused VR request says why on the crew panel',
    vrNote !== null && vrNote.text.includes('No headset in this test') && !vrNote.disabled,
    vrNote ? `"${vrNote.text}", button ${vrNote.disabled ? 'disabled' : 'ready'}` : 'no reason shown',
  );

  // The game menu changes the frame rate straight away, and keeps the choice.
  const hz = await solo.page.evaluate(() => {
    const m = window.__gameMenu;
    m.toggle(true);
    const before = m.selected('row-hz-2');
    m.click('row-hz-0');
    return {
      label: m.text('row-hz-label'),
      lit90Before: before,
      lit72: m.selected('row-hz-0'),
      hz: window.__settings.hz,
      stored: localStorage.getItem('track-barrel.settings'),
    };
  });
  check(
    'The game menu changes the frame rate straight away',
    hz.label === 'Frame rate (Hz)' && hz.lit90Before && hz.lit72 && hz.hz === 72 && hz.stored === 'hz=72',
    JSON.stringify(hz),
  );
  const height = await solo.page.evaluate(() => {
    const m = window.__gameMenu;
    // Down a step, back up, then up twice: the second stops at +5 cm, all a Sherman's roof leaves room for.
    m.click('height-down');
    m.click('height-up');
    m.click('height-up');
    m.click('height-up');
    const result = {
      shown: m.text('height-value'),
      raise: window.__body.state.choice.raise,
      pointLit: m.selected('height-own'),
      stored: localStorage.getItem('track-barrel.settings'),
    };
    m.click('height-own');
    result.backToPoint = window.__body.state.choice.raise === 0 && m.selected('height-own');
    m.toggle(false);
    return result;
  });
  check(
    "The game menu steps the eye height 5 cm at a time, keeps it, and goes back to the seat's eye point",
    height.shown === '+5 cm' && height.raise === 0.05 && !height.pointLit && height.stored === 'hz=72&raise=0.05' && height.backToPoint,
    JSON.stringify(height),
  );

  // The start-up settings on the page's panel: turning shadows on saves the
  // choice in the browser and reloads the page with it.
  await solo.page.evaluate(() => {
    document.getElementById('settings-menu').open = true;
    document.getElementById('setting-shadows').value = '1';
  });
  await Promise.all([
    solo.page.waitForNavigation({ waitUntil: 'load' }),
    solo.page.evaluate(() => document.getElementById('settings-save').click()),
  ]);
  await waitFor('the game to reload', async () => (await state(solo.page).catch(() => 'loading')) !== 'loading', 60000);
  const saved = await solo.page.evaluate(() => ({
    shadows: window.__settings.shadows,
    hz: window.__settings.hz,
    url: location.search,
    stored: localStorage.getItem('track-barrel.settings'),
    shown: document.getElementById('setting-shadows').value,
  }));
  check(
    "The start-up settings save a choice and reload the game with it, keeping the game menu's",
    saved.shadows === true && saved.shown === '1' && saved.hz === 72 && !saved.url.includes('shadows') && saved.url.includes('name=Di'),
    `shadows ${saved.shadows ? 'on' : 'off'} (menu shows ${saved.shown}), ${saved.hz} Hz, URL ${saved.url}, saved ${saved.stored}`,
  );
  await solo.context.close();
  // The refusal the fake headset above gives is logged as an error by design.
  return solo.errors.filter((m) => !m.includes('No headset in this test'));
}

/** Spike S10: what one player sees of the crewmate. */
const crew = (page) =>
  page.evaluate(() => ({
    status: window.__crew.status,
    paused: window.__crew.paused,
    signVisible: window.__crew.signVisible,
    message: window.__crew.message,
  }));

/** Make `page` look hidden (headset off or tab switched), or visible again, through the real visibilitychange path. */
function setPageHidden(page, hidden) {
  return page.evaluate((h) => {
    Object.defineProperty(document, 'visibilityState', { value: h ? 'hidden' : 'visible', configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
  }, hidden);
}

/** Wait for `page`'s crew status to become `status`; returns what it saw then. */
function waitForCrew(page, status, timeoutMs = 10000) {
  return waitFor(
    `crew status ${status}`,
    async () => {
      const c = await crew(page);
      return c.status === status ? c : null;
    },
    timeoutMs,
  ).catch(() => null);
}

/**
 * Spike S10: the game pauses when the crewmate can't play and carries on
 * when they're back. `host` and `guest` are connected players.
 */
async function lifecycleChecks(host, guest) {
  // The guest takes off the headset: the host's game waits.
  await setPageHidden(guest.page, true);
  const away = await waitForCrew(host.page, 'away');
  if (process.env.SHOT_DIR) {
    await host.page.setViewportSize({ width: 960, height: 600 });
    await host.page.evaluate(() =>
      document.querySelectorAll('body > div:not(#scene-container)').forEach((e) => {
        e.style.display = 'none';
      }),
    );
    await host.page.waitForTimeout(500);
    await host.page.screenshot({ path: `${process.env.SHOT_DIR}/crew-away.png` });
  }
  check(
    'A crewmate who steps away pauses the game, with a sign saying so',
    away !== null && away.paused && away.signVisible,
    away ? `"${away.message}"` : 'host never saw the crewmate away',
  );
  await setPageHidden(guest.page, false);
  const back = await waitForCrew(host.page, 'together');
  check(
    'The game carries on when the crewmate is back',
    back !== null && !back.paused && !back.signVisible,
    back ? `status ${back.status}` : 'never back',
  );

  // Nothing arrives from the guest for 3 s (a frozen page or a dying network).
  await host.page.evaluate(() => window.__net.session.blackout(3000));
  const silent = await waitForCrew(host.page, 'silent', 5000);
  const recovered = await waitForCrew(host.page, 'together', 8000);
  check(
    'A crewmate who goes quiet pauses the game until packets flow again',
    silent !== null && silent.paused && recovered !== null,
    silent ? `"${silent.message}"` : 'never reported silent',
  );

  // The guest's connection fails: both get back into the room on their own.
  // Reconnecting can take under a second (under a frame, on a slow runner), so look at each side's status
  // history, which presence keeps at every change of the session's state, seen by a frame or not.
  // It keeps only the last 16, so count from the total ever seen, not its length.
  const started = Date.now();
  const mark = (page) => page.evaluate(() => window.__crew.changes);
  const [hostMark, guestMark] = [await mark(host.page), await mark(guest.page)];
  const since = (page, from) =>
    page.evaluate((n) => {
      const { history, changes } = window.__crew;
      return history.slice(Math.max(0, history.length - (changes - n)));
    }, from);
  await guest.page.evaluate(() => window.__net.session.breakConnection());
  let reconnected = true;
  await waitFor(
    'both reconnected',
    async () => (await state(host.page)) === 'connected' && (await state(guest.page)) === 'connected',
    30000,
  ).catch(() => {
    reconnected = false;
  });
  const seconds = (Date.now() - started) / 1000;
  const rejoins = await guest.page.evaluate(() => window.__net.session.rejoins);
  const after = reconnected ? await waitForCrew(host.page, 'together') : null;
  await waitForCrew(guest.page, 'together');
  const hostSaw = await since(host.page, hostMark);
  const guestSaw = await since(guest.page, guestMark);
  const pausedOn = (seen) => seen.some((st) => st === 'reconnecting' || st === 'waiting');
  check(
    'A failed connection reconnects by itself and the game carries on',
    reconnected && rejoins >= 1 && pausedOn(hostSaw) && pausedOn(guestSaw) && after !== null,
    `guest saw ${guestSaw.join(' > ')}, host saw ${hostSaw.join(' > ')}, back in ${seconds.toFixed(1)} s after ${rejoins} rejoin(s)`,
  );
}

/**
 * The practice crewmate: one player (the host) and a page set to play as
 * the bot. The bot takes the seat the player leaves free, and moves over
 * when the player changes seats. Add a check here for each two-player job
 * the bot learns.
 */
async function botChecks(browser) {
  const me = await openPlayer(browser, 'room=BOTS&name=Fay');
  await waitFor('Fay waiting in the lobby', async () => (await state(me.page)) === 'waiting');
  // The bot starts the engine the long way (F1.17): battery, ignition, choke, hand throttle, starter.
  const bot = await openPlayer(browser, 'room=BOTS&bot=1&engine=full');
  await waitFor('the bot to join', async () => (await state(me.page)) === 'connected' && (await state(bot.page)) === 'connected');

  // The bot's head is at its seat's eye point, as drawn on the player's page, and its legs in that seat.
  const near = (a, b, within) => a && Math.hypot(...a.map((v, i) => v - b[i])) < within;
  const botSeat = async () => {
    const onBot = await bot.page.evaluate(() => ({ seat: window.__bot.seat, head: window.__bot.head }));
    const onMine = await me.page.evaluate(() => ({
      mine: window.__seats.mine,
      eye: window.__seats.eye(window.__seats.crew),
      head: window.__debug.world.scene.getObjectByName('Crew 2 Head')?.position.toArray(),
      legs: window.__debug.world.scene.getObjectByName('Crew 2 Body')?.position.toArray(),
    }));
    return { ...onBot, ...onMine };
  };
  const sat = (playerSeat, seat) =>
    waitFor(
      `the bot in the ${seat}'s seat`,
      async () => {
        const b = await botSeat();
        // The bot looks about on its neck and, as gunner, leans in to the sight while it lays (F1.1b), so its
        // head is within a lean of the eye point.
        return b.mine === playerSeat && b.seat === seat && near(b.head, b.eye, 0.25) && near(b.legs, HIPS[seat], 0.01) ? b : null;
        // Its head slides over from the other seat at 1.5 m/s of the bot's time, which moves on by at most 0.1 s a frame:
        // at a frame every 0.44 s that is 1.7 m in 5 s, drawn on this page a buffer later. The four failures of 10 s
        // (2026-12-01 to 12-15) all had the legs seated and the head on the line between the two seats' eyes.
      },
      30000,
    ).catch(() => null);
  const gunning = await sat('driver', 'gunner');
  check(
    "Practice crewmate: sits in the gunner's seat while the player drives",
    gunning !== null,
    JSON.stringify(gunning ?? (await botSeat())),
  );

  // F5.13: the bot is a page like any other: it follows the player's switch to the biathlon ground, says it is ready, and comes back.
  const botMaps = await bothOn(me, bot, 'biathlon').catch(() => null);
  const botBack = botMaps ? await bothOn(me, bot, 'training').catch(() => null) : null;
  check(
    'Practice crewmate: follows a switch of map, says it has built it, and comes back with the player',
    botMaps !== null && botBack !== null,
    botMaps ? `switches ${botMaps.h.gen} and ${botBack?.h.gen}` : JSON.stringify(await bot.page.evaluate(() => window.__map.state())),
  );
  await sat('driver', 'gunner');

  // F1.13: as gunner the bot loads, lays on the nearest target (the 100 m tank, from the start) and fires
  // from the halt; the player sees its hands on the shell, the breech lever, the power grip and the
  // elevation wheel (their HoldKinds in its pose packets), the shot decided by the player's page (the
  // host), and its calls on the sign.
  const holdsSeen = new Set();
  const crewHolds = async () => {
    const holds = await me.page.evaluate(() => window.__net.remotePose()?.holds ?? 0);
    holdsSeen.add(holds & 15);
    holdsSeen.add(holds >> 4);
  };
  // F2.5: the player's (the driver's) firing lamp, from the bot's loading and its hands' hold kinds.
  const lampSeen = { litByHand: false, flashes: (await me.page.evaluate(() => window.__firingLamp.state())).flashes };
  // F1.1b: while it lays the gun the bot leans in to the sight; the player sees its body bend on its hips.
  const lean = { seen: false, last: null };
  const crewLean = async () => {
    if ((await bot.page.evaluate(() => window.__bot.gunning.phase)) !== 'lay') return;
    const b = await me.page.evaluate(() => ({
      eye: window.__seats.eye(window.__seats.crew),
      head: window.__debug.world.scene.getObjectByName('Crew 2 Head')?.position.toArray(),
      ...window.__net.crewBody(),
    }));
    lean.last = b;
    const forward = b.head ? Math.hypot(b.head[0] - b.eye[0], b.head[2] - b.eye[2]) : 0;
    if (forward > 0.08 && near(b.pivot, b.hip, 0.01) && b.stretch > 0.85 && b.stretch < 1.2 && b.neck < 0.27) lean.seen = true;
  };
  const fired = await waitFor(
    'the bot to hit a target',
    async () => {
      await crewHolds();
      await crewLean();
      const lamp = await me.page.evaluate(() => window.__firingLamp.state());
      if (lamp.look === 'lit' && lamp.loaded && lamp.handOnTrigger && !lamp.practice) lampSeen.litByHand = true;
      const records = await me.page.evaluate(() => window.__firing.records());
      return records.find((r) => r.id % 2 === 1 && r.kind === 'target') ?? null;
    },
    120000,
  ).catch(() => null);
  const bot1 = await bot.page.evaluate(() => ({ ...window.__bot.gunning, status: window.__bot.status, holding: window.__bot.holding() }));
  check(
    'Practice crewmate: as gunner it loads, lays on the nearest target and hits it, the host deciding',
    fired !== null && fired.target === 0 && bot1.loads >= 1,
    fired
      ? `"${fired.line}", bot ${JSON.stringify(bot1)}`
      : JSON.stringify({ bot: bot1, mine: await me.page.evaluate(() => window.__firing.records()) }),
  );
  const lampAfter = await waitFor(
    "the driver's lamp to flash at the bot's shot",
    async () => {
      const lamp = await me.page.evaluate(() => window.__firingLamp.state());
      return lamp.flashes > lampSeen.flashes ? lamp : null;
    },
    5000,
  ).catch(() => me.page.evaluate(() => window.__firingLamp.state()));
  check(
    "Firing lamp: the driver's lamp lights while the crewmate gunner's gun is loaded with its hand on a trigger, and flashes at its shot",
    lampSeen.litByHand && lampAfter.flashes > lampSeen.flashes,
    `lit by its hand ${lampSeen.litByHand}, ${JSON.stringify(lampAfter)}`,
  );
  check('Seated avatar: the crewmate gunner leans in to the sight, its body bending on its hips', lean.seen, JSON.stringify(lean.last));
  // HoldKinds: 7 elevation wheel, 9 shell, 10 breech lever, 12 power grip.
  const seenAll = [7, 9, 10, 12].every((k) => holdsSeen.has(k));
  check(
    'Practice crewmate: the player sees its hands on the elevation wheel, a shell, the breech lever and the power grip',
    seenAll,
    `hold kinds seen ${[...holdsSeen].sort((a, b) => a - b).join(', ')}`,
  );
  const heard = await waitFor(
    "the bot's call on the player's sign",
    async () => {
      const c = await me.page.evaluate(() => ({
        heard: window.__crewCalls.lastHeard,
        sign: window.__crewCalls.sign,
        crewmate: window.__crewCalls.crewmate,
      }));
      return (c.heard === 'on-the-way' || c.heard === 'target') && c.crewmate !== '' ? c : null;
    },
    8000,
  ).catch(() => null);
  check(
    'Practice crewmate: calls "On the way!" and "Target!", and tells the player\'s menu what it is doing',
    heard !== null,
    JSON.stringify(
      heard ?? (await me.page.evaluate(() => ({ heard: window.__crewCalls.lastHeard, crewmate: window.__crewCalls.crewmate }))),
    ),
  );

  await me.page.evaluate(() => window.__practice.sitIn('gunner'));
  const driving = await sat('gunner', 'driver');
  check(
    "Practice crewmate: moves to the driver's seat when the player takes the gunner's",
    driving !== null,
    JSON.stringify(driving ?? (await botSeat())),
  );

  // F1.13: as driver it works the tillers on the player's calls: Advance drives the player's (the
  // host's) tank, the player's page drawing the bot's hands on the tillers; Halt stops it; Left turns it 45°.
  const tank = () => me.page.evaluate(() => window.__drive.state());
  await me.page.evaluate(() => window.__drive.reset());
  await waitFor('the tank parked', async () => Math.hypot((await tank()).x, (await tank()).z) < 0.01, 8000).catch(() => null);
  // F1.17: the engine stopped and cold, the bot starts it in the Full procedure before it drives.
  // F1.18: and its parking brake on, which it lets off.
  await me.page.evaluate(() => {
    window.__drive.engine('stop');
    return true;
  });
  await bot.page.evaluate(() => {
    window.__drive.parkingBrake(true);
    return true;
  });
  const botStarted = await waitFor(
    'the bot to start the engine',
    async () => {
      const t = await tank();
      return t.running ? t : null;
    },
    40000,
  ).catch(() => null);
  const botBox = await bot.page.evaluate(() => ({ ...window.__driverStation.engine(), status: window.__bot.status }));
  check(
    'Practice crewmate: with the engine stopped, its hand works the instrument box (Full procedure) and starts it',
    botStarted !== null && botBox.presses.starter >= 1 && botBox.on.battery && botBox.on.ignition,
    `${botStarted ? `running at ${botStarted.rpm.toFixed(0)} rpm` : 'not started'}, box ${JSON.stringify(botBox)}`,
  );
  const brakeOff = await waitFor(
    'the bot to let off the parking brake',
    async () => {
      await crewHolds();
      const st = await bot.page.evaluate(() => window.__driverStation.state());
      return !st.parkingBrake && holdsSeen.has(13) ? st : null;
    },
    20000,
  ).catch(() => null);
  check(
    'Practice crewmate: lets off the parking brake by its lever (the player sees its hand on it)',
    brakeOff !== null,
    `hold kinds seen ${[...holdsSeen].sort((a, b) => a - b).join(', ')}, brake ${brakeOff ? 'off' : 'still on'}`,
  );
  await me.page.evaluate(() => window.__gameMenu.click('call-advance'));
  const advancing = await waitFor(
    'the bot to drive the tank forwards',
    async () => {
      await crewHolds();
      const [t, st] = await Promise.all([tank(), me.page.evaluate(() => window.__driverStation.state())]);
      // With the automatic box (F1.16) a tiller asks for a share of the top speed: 3 m/s is about a third of the way, 6°.
      return t.speed > 1.5 && t.z < -2 && st.angles.tillerLeft > 3 && st.angles.tillerRight > 3 ? { t, st } : null;
    },
    40000,
  ).catch(() => null);
  check(
    'Practice crewmate: "Driver, advance" — it takes both tillers and drives the tank forwards',
    advancing !== null && holdsSeen.has(2) && holdsSeen.has(3),
    advancing
      ? `${advancing.t.speed.toFixed(1)} m/s at z ${advancing.t.z.toFixed(1)}, tillers drawn at ${advancing.st.angles.tillerLeft.toFixed(0)}° and ${advancing.st.angles.tillerRight.toFixed(0)}°, holds ${[...holdsSeen].join(', ')}`
      : JSON.stringify({
          tank: await tank(),
          bot: await bot.page.evaluate(() => ({ ...window.__bot.driving, holding: window.__bot.holding() })),
        }),
  );
  await me.page.evaluate(() => window.__gameMenu.click('call-halt'));
  const halted = await waitFor('the bot to halt', async () => ((await tank()).speed === 0 ? tank() : null), 20000).catch(() => null);
  check(
    'Practice crewmate: "Driver, halt" — it centres the tillers and the tank stops',
    halted !== null,
    JSON.stringify(halted ?? (await tank())),
  );
  const heading = (await tank()).heading;
  await me.page.evaluate(() => window.__gameMenu.click('call-left'));
  const turned = await waitFor(
    'the bot to turn left',
    async () => {
      const t = await tank();
      return Math.abs(t.heading - heading - Math.PI / 4) < (3 * Math.PI) / 180 && t.yawRate === 0 ? t : null;
    },
    30000,
  ).catch(() => null);
  check(
    'Practice crewmate: "Driver, left" — at a halt it pivots 45° left',
    turned !== null,
    `heading ${((((turned ?? (await tank())).heading - heading) * 180) / Math.PI).toFixed(1)}° from ${((heading * 180) / Math.PI).toFixed(1)}°`,
  );

  // F2.5: the player (gunner) laid and loaded by Ready to fire, the bot advancing; the player's hand on the
  // power grip lights the firing lamp on the bot's page too, and it holds the tank steady until the hand lets go.
  await me.page.evaluate(() => window.__rangeRun.ready(0));
  await waitFor("the player's gun loaded", async () => (await me.page.evaluate(() => window.__firingLamp.state())).loaded, 15000).catch(
    () => null,
  );
  await me.page.evaluate(() => window.__gameMenu.click('call-advance'));
  await waitFor('the bot to drive off', async () => (await tank()).speed > 1, 30000).catch(() => null);
  await me.page.evaluate(() => window.__firingLamp.holdGrip(true));
  const steady = await waitFor(
    'the bot to hold the tank steady for the gun',
    async () => {
      const [t, lamp, botLamp, driving] = await Promise.all([
        tank(),
        me.page.evaluate(() => window.__firingLamp.state()),
        bot.page.evaluate(() => window.__firingLamp.state()),
        bot.page.evaluate(() => window.__bot.driving),
      ]);
      return t.speed === 0 && lamp.look === 'lit' && botLamp.look === 'lit' && driving.steady ? { lamp, botLamp, driving } : null;
    },
    // The bot was holding steady with the tank still slowing (0.1 to 1.3 m/s) when 20 s ran out on slow frames.
    40000,
  ).catch(() => null);
  check(
    "Firing lamp: with the gunner's hand on the grip of a loaded gun, the lamp lights on both pages and the crewmate driver halts and holds steady",
    steady !== null && !steady.lamp.practice && steady.botLamp.handOnTrigger,
    JSON.stringify(
      steady ??
        (await Promise.all([
          tank(),
          me.page.evaluate(() => window.__firingLamp.state()),
          bot.page.evaluate(() => ({ lamp: window.__firingLamp.state(), driving: window.__bot.driving })),
        ])),
    ),
  );
  await me.page.evaluate(() => window.__firingLamp.holdGrip(false));
  const movesOn = await waitFor(
    'the bot to drive on once the lamp goes out',
    async () => {
      const [t, driving] = await Promise.all([tank(), bot.page.evaluate(() => window.__bot.driving)]);
      return t.speed > 1 && !driving.steady ? { t, driving } : null;
    },
    20000,
  ).catch(() => null);
  check(
    'Firing lamp: the hand off the grip puts the lamp out and the crewmate drives on as it was told',
    movesOn !== null,
    JSON.stringify(
      movesOn ??
        (await Promise.all([tank(), bot.page.evaluate(() => ({ lamp: window.__firingLamp.state(), driving: window.__bot.driving }))])),
    ),
  );
  await me.page.evaluate(() => window.__gameMenu.click('call-halt'));
  await me.page.evaluate(() => window.__drive.reset());

  // F2.13: the player as commander touches a spot on the map 120 m up the road; the crewmate driver drives there and halts.
  await waitFor('the tank at a halt', async () => Math.abs((await tank()).speed) < 0.05, 10000).catch(() => null);
  const startAt = await tank();
  const goal = [startAt.x, startAt.z - 120];
  await me.page.evaluate(([x, z]) => window.__mapCase.touch(x, z), goal);
  // On a slow runner the simulation runs several times slower than the clock (a frame a second, a tenth of a second
  // simulated), so it waits as long as the tank keeps closing on the spot: 30 s without getting 2 m closer is a fail.
  let arrived = null;
  let closest = Infinity;
  let closedAt = Date.now();
  while (Date.now() - closedAt < 30000) {
    const [t, driving] = await Promise.all([tank(), bot.page.evaluate(() => window.__bot.driving)]);
    const d = Math.hypot(t.x - goal[0], t.z - goal[1]);
    if (driving.mode === 'goto' && driving.there && d < 6 && Math.abs(t.speed) < 0.3) {
      arrived = { t, driving };
      break;
    }
    if (d < closest - 2) {
      closest = d;
      closedAt = Date.now();
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  const heardOrder = await bot.page.evaluate(() => window.__navigator.state());
  check(
    "Navigator: a spot touched on the gunner's map sends the crewmate driver there, and it halts on it",
    arrived !== null && heardOrder.lastSign.startsWith('Commander: Driver, go to'),
    JSON.stringify(arrived ?? { tank: await tank(), driving: await bot.page.evaluate(() => window.__bot.driving), heard: heardOrder }),
  );

  // F2.13: with the player driving the map course, the crewmate commander gives the next checkpoint's heading.
  await me.page.evaluate(() => window.__practice.sitIn('driver'));
  await sat('driver', 'gunner');
  await me.page.evaluate(() => window.__nav.start(5));
  const headed = await waitFor(
    "the crewmate's heading for CP1",
    async () => {
      const n = await me.page.evaluate(() => window.__navigator.state());
      return n.headings >= 1 && n.lastHeading.startsWith('CP1: steer') ? n : null;
    },
    15000,
    500,
  ).catch(() => null);
  const cp1 = await me.page.evaluate(() => window.__nav.state().refs[0]);
  check(
    "Navigator: on the map course the crewmate commander gives the driver CP1's bearing, distance and turn, on the sign and the board",
    headed !== null &&
      headed.lastSign.startsWith('Commander: CP1: steer') &&
      (await me.page.evaluate(() => window.__crewBoard.text().calls.some((c) => c.text.startsWith('Commander: CP1: steer')))),
    JSON.stringify(headed ?? (await me.page.evaluate(() => window.__navigator.state()))) + ` (CP1 at ${cp1})`,
  );
  await me.page.evaluate(() => window.__nav.stop());

  const errors = [...me.errors, ...bot.errors].filter((m) => !m.includes('net::ERR_') && !m.includes('Failed to load resource'));
  await me.context.close();
  await bot.context.close();
  return errors;
}

/**
 * The AI crewmate (docs/ai-crewmate.md): one page alone with `aicrew=1`, the
 * crewmate in the other seat run on the same page. As gunner it loads, lays
 * and hits the 100 m target, its hands drawn on the controls and its calls on
 * the player's sign; as driver it starts the engine (Full procedure), lets
 * off the parking brake and drives on the player's calls; turned off in the
 * menu it leaves the seat empty.
 */
async function aiCrewChecks(browser) {
  const me = await openPlayer(browser, 'aicrew=1&engine=full&name=Ann');
  const near = (a, b, within) => a && Math.hypot(...a.map((v, i) => v - b[i])) < within;
  const aiSeat = async () =>
    me.page.evaluate(() => ({
      ai: window.__bot.ai,
      started: window.__bot.started,
      seat: window.__bot.seat,
      mine: window.__seats.mine,
      eye: window.__seats.eye(window.__seats.crew),
      head: window.__debug.world.scene.getObjectByName('Crew 2 Head')?.position.toArray(),
      shown: window.__debug.world.scene.getObjectByName('Crew 2 Head')?.visible ?? false,
      legs: window.__debug.world.scene.getObjectByName('Crew 2 Body')?.position.toArray(),
    }));
  const sat = (playerSeat, seat) =>
    waitFor(
      `the AI crewmate in the ${seat}'s seat`,
      async () => {
        const b = await aiSeat();
        return b.ai &&
          b.started &&
          b.shown &&
          b.mine === playerSeat &&
          b.seat === seat &&
          near(b.head, b.eye, 0.25) &&
          near(b.legs, HIPS[seat], 0.01)
          ? b
          : null;
      },
      15000,
    ).catch(() => null);
  // At HQ it keeps out of the tank (John heard it load and lay behind HQ's front page on the Quest): the seat waits
  // for MOUNT UP. Free drive's briefing is the quickest way in.
  await me.page.waitForTimeout(2000);
  const atHq = await me.page.evaluate(() => ({
    page: window.__startScreen.page,
    ai: window.__bot.ai,
    started: window.__bot.started,
    holding: window.__bot.holding(),
  }));
  check(
    'AI crewmate: at HQ it waits out of the tank (not loading or laying) until MOUNT UP',
    atHq.page === 'home' && !atHq.ai && !atHq.started,
    JSON.stringify(atHq),
  );
  await me.page.evaluate(() => {
    window.__startScreen.click('hq-free');
    window.__startScreen.click('hq-go');
    return true;
  });
  // Before it starts: the engine stopped and the parking brake on, for its turn as driver below.
  await me.page.evaluate(() => {
    window.__drive.engine('stop');
    window.__drive.parkingBrake(true);
    return true;
  });
  const gunning = await sat('driver', 'gunner');
  check(
    "AI crewmate: alone with it on, it sits in the gunner's seat while the player drives, drawn on this page",
    gunning !== null,
    JSON.stringify(gunning ?? (await aiSeat())),
  );

  // The hold kinds its hands are drawn with, from here (the loading comes first).
  const holdsSeen = new Set();
  const crewHolds = async () => {
    const holds = await me.page.evaluate(() => window.__net.remotePose()?.holds ?? 0);
    holdsSeen.add(holds & 15);
    holdsSeen.add(holds >> 4);
  };
  // With the engine off the power traverse has no speed: it loads and waits on the grip, the turret still and the game
  // running (a NaN twist here once froze the Quest).
  const loadedOff = await waitFor(
    'the AI crewmate to load with the engine off',
    async () => {
      await crewHolds();
      const g = await me.page.evaluate(() => ({ loads: window.__bot.gunning.loads, phase: window.__bot.gunning.phase }));
      return g.loads >= 1 ? g : null;
    },
    // Its first load (climbing in, the rack, the breech) takes 21-31 s on CI runners (December 2026 logs), so 30 s
    // failed about one run in three; the check is that it loads at all with the engine off, not how fast.
    60000,
  ).catch(() => null);
  await me.page.waitForTimeout(1000);
  const engineOff = await me.page.evaluate(
    () =>
      new Promise((done) => {
        const t = window.__turret.state();
        requestAnimationFrame(() =>
          requestAnimationFrame(() => done({ yaw: t.yaw, twist: t.twist, rate: t.rate, after: window.__turret.state().yaw })),
        );
      }),
  );
  check(
    'AI crewmate: with the engine off it loads and waits on the power grip, the turret still (no NaN, no freeze)',
    loadedOff !== null &&
      engineOff.yaw === 0 &&
      engineOff.after === 0 &&
      engineOff.twist === 0 &&
      engineOff.rate === 0 &&
      me.errors.length === 0,
    JSON.stringify({ loadedOff, engineOff, errors: me.errors.slice(0, 2) }),
  );

  // As gunner it loads, lays on the nearest target and fires; the player sees its hands on the shell, the breech lever,
  // the power grip and the elevation wheel, hears its calls, and the driver's firing lamp lights from them. The power
  // traverse needs the engine: the player starts it.
  await me.page.evaluate(() => {
    window.__drive.engine('start');
    return true;
  });
  const lampSeen = { litByHand: false };
  const fired = await waitFor(
    'the AI crewmate to hit a target',
    async () => {
      await crewHolds();
      const lamp = await me.page.evaluate(() => window.__firingLamp.state());
      if (lamp.look === 'lit' && lamp.loaded && lamp.handOnTrigger && !lamp.practice) lampSeen.litByHand = true;
      const records = await me.page.evaluate(() => window.__firing.records());
      return records.find((r) => r.kind === 'target') ?? null;
    },
    120000,
  ).catch(() => null);
  const gun = await me.page.evaluate(() => ({ ...window.__bot.gunning, status: window.__bot.status, holding: window.__bot.holding() }));
  check(
    'AI crewmate: as gunner it loads, lays on the nearest target and hits it',
    fired !== null && fired.target === 0 && gun.loads >= 1,
    fired
      ? `"${fired.line}", ${JSON.stringify(gun)}`
      : JSON.stringify({ gun, records: await me.page.evaluate(() => window.__firing.records()) }),
  );
  check(
    'AI crewmate: the player sees its hands on the elevation wheel, a shell, the breech lever and the power grip',
    [7, 9, 10, 12].every((k) => holdsSeen.has(k)),
    `hold kinds seen ${[...holdsSeen].sort((a, b) => a - b).join(', ')}`,
  );
  check(
    "Firing lamp: the driver's lamp lights while the AI gunner's gun is loaded with its hand on a trigger",
    lampSeen.litByHand,
    JSON.stringify(await me.page.evaluate(() => window.__firingLamp.state())),
  );
  const heard = await waitFor(
    "the AI crewmate's call on the sign",
    async () => {
      const c = await me.page.evaluate(() => ({ heard: window.__crewCalls.lastHeard, crewmate: window.__crewCalls.crewmate }));
      return (c.heard === 'on-the-way' || c.heard === 'target') && c.crewmate !== '' ? c : null;
    },
    8000,
  ).catch(() => null);
  check(
    'AI crewmate: calls "On the way!" and "Target!", and tells the menu what it is doing',
    heard !== null,
    JSON.stringify(
      heard ?? (await me.page.evaluate(() => ({ heard: window.__crewCalls.lastHeard, crewmate: window.__crewCalls.crewmate }))),
    ),
  );
  // The player's own hands are back for the loading once it leaves the gunner's seat (checked by its driving below not
  // carrying a shell): the swap.
  await me.page.evaluate(() => {
    window.__drive.engine('stop');
    window.__drive.parkingBrake(true);
    return true;
  });
  // The brake set by this player's hand reaches the controls the tank runs on a frame later: then the AI crewmate takes over.
  await waitFor('the parking brake on', async () => await me.page.evaluate(() => window.__drive.shownControls().parkingBrake), 10000).catch(
    () => null,
  );
  await me.page.evaluate(() => window.__practice.sitIn('gunner'));
  const driving = await sat('gunner', 'driver');
  check(
    "AI crewmate: moves to the driver's seat when the player takes the gunner's",
    driving !== null,
    JSON.stringify(driving ?? (await aiSeat())),
  );

  // As driver: the Full procedure, the parking brake, then the player's calls.
  const tank = () => me.page.evaluate(() => window.__drive.state());
  const started = await waitFor(
    'the AI crewmate to start the engine',
    async () => {
      await crewHolds();
      const t = await tank();
      return t.running ? t : null;
    },
    40000,
  ).catch(() => null);
  const box = await me.page.evaluate(() => ({ controls: window.__drive.controls?.() ?? null, status: window.__bot.status }));
  check(
    'AI crewmate: with the engine stopped, it works the instrument box (Full procedure) and starts it',
    started !== null,
    `${started ? `running at ${started.rpm.toFixed(0)} rpm` : 'not started'}, ${JSON.stringify(box)}`,
  );
  const brakeOff = await waitFor(
    'the AI crewmate to let off the parking brake',
    async () => {
      await crewHolds();
      const st = await me.page.evaluate(() => ({ ...window.__driverStation.state(), held: window.__bot.everHeld }));
      return !st.parkingBrake && st.held.includes('parking-brake') ? st : null;
    },
    20000,
  ).catch(() => null);
  check(
    'AI crewmate: lets off the parking brake by its lever',
    brakeOff !== null,
    `held ${JSON.stringify(await me.page.evaluate(() => window.__bot.everHeld))}, brake ${brakeOff ? 'off' : 'still on'}`,
  );
  holdsSeen.clear();
  await me.page.evaluate(() => window.__gameMenu.click('call-advance'));
  const advancing = await waitFor(
    'the AI crewmate to drive the tank forwards',
    async () => {
      await crewHolds();
      const [t, st] = await Promise.all([tank(), me.page.evaluate(() => window.__driverStation.state())]);
      return t.speed > 1.5 && t.z < -2 && st.angles.tillerLeft > 3 && st.angles.tillerRight > 3 ? { t, st } : null;
    },
    40000,
  ).catch(() => null);
  check(
    'AI crewmate: "Driver, advance" — it takes both tillers and drives the tank forwards',
    advancing !== null && holdsSeen.has(2) && holdsSeen.has(3),
    advancing
      ? `${advancing.t.speed.toFixed(1)} m/s at z ${advancing.t.z.toFixed(1)}, tillers drawn at ${advancing.st.angles.tillerLeft.toFixed(0)}° and ${advancing.st.angles.tillerRight.toFixed(0)}°, holds ${[...holdsSeen].join(', ')}`
      : JSON.stringify({
          tank: await tank(),
          driving: await me.page.evaluate(() => ({ ...window.__bot.driving, holding: window.__bot.holding() })),
        }),
  );
  await me.page.evaluate(() => window.__gameMenu.click('call-halt'));
  const halted = await waitFor('the AI crewmate to halt', async () => ((await tank()).speed === 0 ? tank() : null), 20000).catch(
    () => null,
  );
  check(
    'AI crewmate: "Driver, halt" — it centres the tillers and the tank stops',
    halted !== null,
    JSON.stringify(halted ?? (await tank())),
  );

  // F2.13 alone: a spot touched on the player's map is an order the AI driver hears on this page and drives to.
  const startAt = await tank();
  await me.page.evaluate(([x, z]) => window.__mapCase.touch(x, z), [startAt.x, startAt.z - 120]);
  const going = await waitFor(
    'the AI crewmate to drive to the spot on the map',
    async () => {
      const [t, driving, nav] = await Promise.all([
        tank(),
        me.page.evaluate(() => window.__bot.driving),
        me.page.evaluate(() => window.__navigator.state()),
      ]);
      return driving.mode === 'goto' && t.z < startAt.z - 5 && nav.lastSign.startsWith('To the driver')
        ? { driving, z: t.z, sign: nav.lastSign }
        : null;
    },
    40000,
  ).catch(() => null);
  check(
    "AI crewmate: a spot touched on the gunner's map sends the AI driver there",
    going !== null,
    JSON.stringify(
      going ?? {
        tank: await tank(),
        driving: await me.page.evaluate(() => window.__bot.driving),
        nav: await me.page.evaluate(() => window.__navigator.state()),
      },
    ),
  );
  await me.page.evaluate(() => window.__gameMenu.click('call-halt'));
  await waitFor('the AI crewmate to halt', async () => ((await tank()).speed === 0 ? true : null), 20000).catch(() => null);

  // F2.13 alone: the player driving the map course, the AI commander gives CP1's heading on the player's sign.
  await me.page.evaluate(() => window.__practice.sitIn('driver'));
  await sat('driver', 'gunner');
  await me.page.evaluate(() => window.__nav.start(5));
  const headed = await waitFor(
    "the AI crewmate's heading for CP1",
    async () => {
      const n = await me.page.evaluate(() => window.__navigator.state());
      return n.headings >= 1 && n.lastSign.startsWith('Commander: CP1: steer') ? n : null;
    },
    15000,
    500,
  ).catch(() => null);
  check(
    "AI crewmate: on the map course the AI commander gives the driver CP1's heading",
    headed !== null,
    JSON.stringify(headed ?? (await me.page.evaluate(() => window.__navigator.state()))),
  );
  await me.page.evaluate(() => window.__nav.stop());

  // In capture the flag the AI driver takes its team's jobs as an AI tank does (docs/ai-driver-jobs.md): off to their
  // flag (or wherever the brain sends it) by the road graph; a call is an order, and "As you were" puts it back on its jobs.
  await me.page.evaluate(() => window.__practice.sitIn('gunner'));
  await sat('gunner', 'driver');
  await me.page.evaluate(() => window.__ctf.start());
  const onJob = await waitFor(
    'the AI driver on a capture the flag job',
    async () => {
      const [t, d] = await Promise.all([tank(), me.page.evaluate(() => window.__bot.driving)]);
      return d.onJob && d.mode === 'goto' && d.job !== '' && t.speed > 1.5 ? { job: d.job, speed: t.speed } : null;
    },
    60000,
    500,
  ).catch(() => null);
  check(
    "AI crewmate: in capture the flag the AI driver takes its team's jobs and drives to them",
    onJob !== null,
    JSON.stringify(onJob ?? { tank: await tank(), driving: await me.page.evaluate(() => window.__bot.driving) }),
  );
  await me.page.evaluate(() => window.__gameMenu.click('call-halt'));
  const ordered = await waitFor(
    'the AI driver halted on the call',
    async () => {
      const [t, d] = await Promise.all([tank(), me.page.evaluate(() => window.__bot.driving)]);
      return d.ordered && !d.onJob && d.mode === 'calls' && t.speed === 0 ? d : null;
    },
    20000,
    500,
  ).catch(() => null);
  await me.page.evaluate(() => window.__gameMenu.click('call-as-you-were'));
  const again = await waitFor(
    'the AI driver back on its job',
    async () => {
      const d = await me.page.evaluate(() => window.__bot.driving);
      return !d.ordered && d.onJob && d.mode === 'goto' ? d : null;
    },
    20000,
    500,
  ).catch(() => null);
  check(
    'AI crewmate: "Driver, halt" is an order it keeps; "As you were" puts it back on its job',
    ordered !== null && again !== null,
    JSON.stringify({ ordered, again: again ?? (await me.page.evaluate(() => window.__bot.driving)) }),
  );
  // Cancelling a direction (docs/troop-orders.md): a spot touched on the map is an order; touching the spot again rubs
  // it out and the AI driver goes back to its job. Then orders to the allies from the order strip under the held map.
  await me.page.evaluate(() => window.__mapCase.holdUp(true));
  const strip = await waitFor(
    'the order strip under the held map',
    async () => (await me.page.evaluate(() => window.__mapCase.tabs())).shown || null,
    5000,
  ).catch(() => null);
  const spot = await me.page.evaluate(() => {
    const t = window.__drive.state();
    return [Math.round(t.x + 60), Math.round(t.z - 60)];
  });
  await me.page.evaluate(([x, z]) => window.__mapCase.touch(x, z), spot);
  const toSpot = await waitFor(
    'the AI driver ordered to the spot',
    async () => ((await me.page.evaluate(() => window.__bot.driving)).ordered ? true : null),
    10000,
    300,
  ).catch(() => null);
  await me.page.evaluate(([x, z]) => window.__mapCase.touch(x + 5, z + 5), spot);
  const rubbed = await waitFor(
    'the goal rubbed out and the AI driver back on its job',
    async () => {
      const [n, d] = await Promise.all([me.page.evaluate(() => window.__navigator.state()), me.page.evaluate(() => window.__bot.driving)]);
      return n.goal === null && n.lastOrder === 'Driver, as you were' && !d.ordered ? { n: n.lastSign, d } : null;
    },
    10000,
    300,
  ).catch(() => null);
  check(
    'AI crewmate: touching the goal again on the map rubs it out, and the AI driver goes back to its job',
    strip !== null && toSpot !== null && rubbed !== null,
    JSON.stringify({ strip, toSpot, rubbed: rubbed ?? (await me.page.evaluate(() => window.__navigator.state())) }),
  );
  // All, Go there, then the touch: the allies' report has them going; then All, As you were.
  await me.page.evaluate(() => (window.__mapCase.tap(0, 1), window.__mapCase.tap(1, 0)));
  await me.page.evaluate(([x, z]) => window.__mapCase.touch(x, z), spot);
  const goingThere = await waitFor(
    'the allies going to the spot',
    async () => {
      const r = await me.page.evaluate(() => window.__mapCase.tabs());
      return r.allies.length > 0 &&
        r.allies.every((a) => a.what === 'go' && Math.hypot(a.ox - spot[0], a.oz - spot[1]) < 20) &&
        r.who === 'driver'
        ? r
        : null;
    },
    10000,
    300,
  ).catch(() => null);
  const board = await me.page.evaluate(() => window.__crewBoard.text().calls.map((c) => c.text));
  await me.page.evaluate(() => (window.__mapCase.tap(0, 1), window.__mapCase.tap(1, 5)));
  const free = await waitFor(
    'the allies as they were',
    async () => {
      const r = await me.page.evaluate(() => window.__mapCase.tabs());
      return r.allies.length > 0 && r.allies.every((a) => a.what === '') ? r : null;
    },
    10000,
    300,
  ).catch(() => null);
  check(
    'AI crewmate: the order strip sends all allies to a spot touched on the map, they answer on the board, and As you were lifts it',
    goingThere !== null && free !== null && board.some((t) => /: wilco, moving to \d{6}$/.test(t)),
    JSON.stringify({ goingThere, free: free ?? (await me.page.evaluate(() => window.__mapCase.tabs())), board: board.slice(-6) }),
  );
  await me.page.evaluate(() => window.__mapCase.holdUp(false));
  await me.page.evaluate(() => window.__ctf.stop());

  // Off in the menu: the seat is empty again, nobody drives.
  await me.page.evaluate(() => window.__gameMenu.click('row-aicrew-1'));
  const gone = await waitFor(
    'the AI crewmate to leave',
    async () => {
      const b = await aiSeat();
      const status = await me.page.evaluate(() => window.__drive.status?.() ?? '');
      return !b.ai && !b.shown ? { ...b, status } : null;
    },
    10000,
  ).catch(() => null);
  check('AI crewmate: turned off in the menu, it leaves the other seat empty', gone !== null, JSON.stringify(gone ?? (await aiSeat())));

  const errors = me.errors.filter((m) => !m.includes('net::ERR_') && !m.includes('Failed to load resource'));
  await me.context.close();
  return errors;
}

async function netStats(page) {
  return page.evaluate(() => {
    const n = window.__net;
    return {
      srtt: n.session.clock.stats.srtt,
      jitter: n.session.clock.stats.jitter,
      received: n.received,
      sent: n.sent,
      lost: n.session.report.lost,
      route: n.session.report.candidates,
      connectMs: n.session.connectMs,
      renderDelayMs: n.renderDelayMs,
      packetIntervalMs: n.packetIntervalMs,
      arrivalJitterMs: n.arrivalJitterMs,
      lateFrames: n.lateFrames,
      host: n.session.isHost,
      audioJitterBufferMs: n.session.report.audioJitterBufferMs,
      audioLost: n.session.report.audioLost,
      audioConcealed: n.session.report.audioConcealed,
      audioBytesReceived: n.session.report.audioBytesReceived,
      audioContext: n.voice.audioState,
    };
  });
}

async function main() {
  console.log('Starting the local lobby and the preview server...');
  await start(process.execPath, ['--experimental-strip-types', '--no-warnings', 'lobby/dev-server.ts'], 'listening');
  await start('npx', ['vite', 'preview', '--port', String(PREVIEW_PORT), '--strictPort'], 'Local');

  const browser = await chromium.launch({
    args: [
      '--use-angle=swiftshader',
      '--enable-unsafe-swiftshader',
      '--ignore-gpu-blocklist',
      // A fake microphone that beeps, granted without a prompt, and audio without a click.
      '--use-fake-ui-for-media-stream',
      '--use-fake-device-for-media-stream',
      '--autoplay-policy=no-user-gesture-required',
    ],
  });
  const report = {};
  try {
    if (process.env.ONLY_AI) {
      // Quick loop for the AI crewmate on one page.
      const aiErrors = await aiCrewChecks(browser);
      check('No console errors', aiErrors.length === 0, aiErrors.slice(0, 3).join(' | '));
      return;
    }
    if (process.env.ONLY_BOT) {
      // Quick loop for the practice crewmate.
      const botErrors = await botChecks(browser);
      check('No console errors', botErrors.length === 0, botErrors.slice(0, 3).join(' | '));
      return;
    }
    const pages = [];
    const part = (...parts) => NET_PART === 0 || parts.includes(NET_PART);
    if (NET_PART !== 4) {
      const room = 'TEST';
      // Part 3's page of its own first, while nothing else is drawing: opened beside two running games, its load
      // and its reload took over three minutes of the clean link's sixteen on CI (2026-12-15).
      if (NET_PART === 3) pages.push({ errors: await soloPageChecks(browser) });
      // ONLY_SEATS=lag runs the quick seat checks at about 150 ms RTT.
      const quickLag =
        process.env.ONLY_SEATS === 'lag' ||
        process.env.ONLY_HEDGES === 'lag' ||
        process.env.ONLY_DRIVE === 'lag' ||
        process.env.ONLY_TURRET === 'lag' ||
        process.env.ONLY_FIRING === 'lag' ||
        process.env.ONLY_RUN === 'lag' ||
        process.env.ONLY_COURSE === 'lag' ||
        process.env.ONLY_RACE === 'lag' ||
        process.env.ONLY_REPORT === 'lag' ||
        process.env.ONLY_NAV === 'lag' ||
        process.env.ONLY_MISSION === 'lag' ||
        process.env.ONLY_TROOP === 'lag' ||
        process.env.ONLY_SKIRMISH === 'lag' ||
        process.env.ONLY_CTF === 'lag'
          ? '&netlag=60&netjitter=20&netloss=0.01'
          : '';
      const a = await openPlayer(browser, `room=${room}&name=Ann${quickLag}`);
      await waitFor('Ann waiting in the lobby', async () => (await state(a.page)) === 'waiting');
      const b = await openPlayer(browser, `room=${room}&name=Bo${quickLag}`);
      await waitFor('both connected', async () => (await state(a.page)) === 'connected' && (await state(b.page)) === 'connected');
      check('Two players connect over WebRTC', true);
      // Opened from a link with the crew code, each page's start screen shows
      // the crew and gets out of the way once the crewmate is aboard.
      const startScreens = () =>
        Promise.all(
          [a, b].map((p) =>
            p.page.evaluate(() => ({
              page: window.__startScreen.page,
              mode: window.__startScreen.mode,
              visible: window.__startScreen.visible,
            })),
          ),
        );
      const stepped = await waitFor(
        'the start screens to step aside',
        async () => {
          const s = await startScreens();
          return s.every((x) => x.page === null && !x.visible) ? s : null;
          // A cold CI runner can take over 5 s to load the panels on the first pages.
        },
        10000,
      ).catch(() => null);
      check(
        "A crew link's start screen steps aside once the crewmate is aboard",
        stepped !== null && stepped.every((x) => x.mode === 'link'),
        JSON.stringify(stepped ?? (await startScreens())),
      );
      if (part(1)) await sharedHq(a, b);
      if (process.env.ONLY_LIFECYCLE) {
        // Quick loop for spike S10: just pausing and reconnecting.
        await lifecycleChecks(a, b);
        return;
      }
      if (process.env.ONLY_CTF) {
        // Quick loop for F5.22: capture the flag shared (ONLY_CTF=lag at about 150 ms RTT).
        await ctfChecks(a, b, quickLag ? '150 ms RTT' : 'local network');
        return;
      }
      if (process.env.ONLY_SKIRMISH) {
        // Quick loop for F5.20: the skirmish shared (ONLY_SKIRMISH=lag at about 150 ms RTT).
        await skirmishChecks(a, b, quickLag ? '150 ms RTT' : 'local network');
        return;
      }
      if (process.env.ONLY_TROOP) {
        // Quick loop for F5.19: the troop of allied tanks shared (ONLY_TROOP=lag at about 150 ms RTT).
        await troopChecks(a, b, quickLag ? '150 ms RTT' : 'local network');
        return;
      }
      if (process.env.ONLY_SEATS) {
        // Quick loop for F1.1: just the seats.
        await seatChecks(a, b, quickLag ? '150 ms RTT' : 'local network');
        return;
      }
      if (process.env.ONLY_HEDGES) {
        // Quick loop for plain hedges' gaps (docs/hedge-gaps.md; ONLY_HEDGES=lag at about 150 ms RTT).
        await hedgeChecks(a, b, quickLag ? '150 ms RTT' : 'local network');
        return;
      }
      if (process.env.ONLY_DRIVE) {
        // Quick loop for F1.4: just the drive (ONLY_DRIVE=lag at about 150 ms RTT).
        await driveChecks(a, b, quickLag ? '150 ms RTT' : 'local network');
        return;
      }
      if (process.env.ONLY_TURRET) {
        // Quick loop for F1.8: just the turret (ONLY_TURRET=lag at about 150 ms RTT).
        await turretChecks(a, b, quickLag ? '150 ms RTT' : 'local network');
        return;
      }
      if (process.env.ONLY_FIRING) {
        // Quick loop for F1.10: the turret, then loading and firing (ONLY_FIRING=lag at about 150 ms RTT).
        await turretChecks(a, b, quickLag ? '150 ms RTT' : 'local network');
        await firingChecks(a, b, quickLag ? '150 ms RTT' : 'local network');
        return;
      }
      if (process.env.ONLY_NAV) {
        // Quick loop for F2.12/F2.13 and map orders: the map course, the case in the other's hand, Easy and Realistic orders shared.
        await navChecks(a, b, quickLag ? '150 ms RTT' : 'local network');
        return;
      }
      if (process.env.ONLY_REPORT) {
        // Quick loop for F2.12b: the approach march's report points shared (ONLY_REPORT=lag at about 150 ms RTT).
        await reportChecks(a, b, quickLag ? '150 ms RTT' : 'local network');
        return;
      }
      if (process.env.ONLY_MISSION) {
        // Quick loop for F5.10/F5.15: the ambush on its own map, shared (ONLY_MISSION=lag at about 150 ms RTT).
        await missionChecks(a, b, quickLag ? '150 ms RTT' : 'local network');
        await reportChecks(a, b, quickLag ? '150 ms RTT' : 'local network');
        return;
      }
      if (process.env.ONLY_COURSE) {
        // Quick loop for F5.3a: the biathlon course's progress shared (ONLY_COURSE=lag at about 150 ms RTT).
        await mapChecks(a, b, quickLag ? '150 ms RTT' : 'local network');
        await courseChecks(a, b, quickLag ? '150 ms RTT' : 'local network');
        return;
      }
      if (process.env.ONLY_RACE) {
        // Quick loop for F5.3b: the biathlon race with a guest gunner (ONLY_RACE=lag at about 150 ms RTT).
        await raceChecks(a, b, quickLag ? '150 ms RTT' : 'local network');
        return;
      }
      if (process.env.ONLY_DRILL) {
        // Quick loop for F4.5d: a crew drill shared, host-run, the guest asking.
        await drillChecks(a, b, 'local network');
        return;
      }
      if (process.env.ONLY_RUN) {
        // Quick loop for F1.11 and F1.14: the range run with a guest gunner, then its stats rows and bumps (ONLY_RUN=lag at about 150 ms RTT).
        await turretChecks(a, b, quickLag ? '150 ms RTT' : 'local network');
        await runChecks(a, b, quickLag ? '150 ms RTT' : 'local network');
        await statsChecks(a, b, quickLag ? '150 ms RTT' : 'local network');
        return;
      }

      if (part(3)) {
        const c = await openPlayer(browser, `room=${room}&name=Cy`);
        const cState = await waitFor('the third player to be refused', async () => {
          const s = await state(c.page);
          return s === 'full' ? s : null;
        });
        check('A third player is turned away', cState === 'full');
        await c.context.close();
      }

      if (part(1)) {
        // A still pose arrives intact.
        const sent = {
          head: { px: 0.3, py: 1.52, pz: -0.45, qx: 0, qy: Math.sin(Math.PI / 12), qz: 0, qw: Math.cos(Math.PI / 12) },
          left: { px: 0.05, py: 1.1, pz: -0.7, qx: 0.2, qy: 0, qz: 0, qw: Math.sqrt(0.96) },
          right: { px: 0.55, py: 1.05, pz: -0.7, qx: 0, qy: 0, qz: -0.3, qw: Math.sqrt(0.91) },
          flags: 3,
          // Posed hands: the left flat, the right pointing.
          leftFingers: { index: 0.12, grip: 0.1, thumb: 0 },
          rightFingers: { index: 0.12, grip: 1, thumb: 1 },
        };
        await a.page.evaluate((pose) => window.__net.setTestPose(pose), sent);
        // How far what Bo's page draws is from what Ann's sent.
        const poseError = (got) => {
          let posErr = Infinity;
          let rotDot = 0;
          if (got) {
            posErr = 0;
            rotDot = 1;
            for (const k of ['head', 'left', 'right']) {
              posErr = Math.max(posErr, Math.hypot(got[k].px - sent[k].px, got[k].py - sent[k].py, got[k].pz - sent[k].pz));
              const dot = Math.abs(got[k].qx * sent[k].qx + got[k].qy * sent[k].qy + got[k].qz * sent[k].qz + got[k].qw * sent[k].qw);
              rotDot = Math.min(rotDot, dot);
            }
          }
          return { posErr, rotDot, intact: posErr < 0.002 && rotDot > 0.9999 && got?.flags === 3 };
        };
        // Wait for it rather than a fixed time: Ann's page sends the pose with its next frame and Bo's draws it a
        // buffer's delay later, on a frame of its own. With a frame every 400 ms (a slow runner) that is over a
        // second, and Bo's page would be read while still drawing its way over from the last pose.
        const remotePose = () => b.page.evaluate(() => window.__net.remotePose());
        const got = await waitFor(
          'the still pose to be drawn',
          async () => {
            const pose = await remotePose();
            return poseError(pose).intact ? pose : null;
          },
          10000,
        ).catch(remotePose);
        const { posErr, rotDot, intact } = poseError(got);
        check(
          'Head and hand poses arrive intact',
          intact,
          `position error ${(posErr * 1000).toFixed(2)} mm, rotation error ${((Math.acos(Math.min(1, rotDot)) * 2 * 180) / Math.PI).toFixed(3)}°`,
        );
        const fingers = await b.page.evaluate(() => {
          const pose = window.__net.remotePose();
          const hand = window.__debug.world.scene.getObjectByName('Crew 2 Right Hand');
          // Bone 1 is the index finger's first bone; bone 4 the middle finger's.
          return {
            left: pose?.leftFingers,
            right: pose?.rightFingers,
            index: hand?.skeleton.bones[1].rotation.x,
            middle: hand?.skeleton.bones[4].rotation.x,
          };
        });
        const near = (a, b) => a !== undefined && Math.abs(a - b) < 0.01;
        check(
          "Finger poses arrive and pose the crewmate's hands",
          near(fingers.left?.index, 0.12) &&
            near(fingers.left?.thumb, 0) &&
            near(fingers.right?.grip, 1) &&
            near(fingers.right?.index, 0.12) &&
            fingers.index > -0.3 &&
            fingers.middle < -1.3,
          `left ${JSON.stringify(fingers.left)}, right ${JSON.stringify(fingers.right)}, drawn index bend ${fingers.index?.toFixed(2)}, middle ${fingers.middle?.toFixed(2)} rad`,
        );
        const visible = await b.page.evaluate(() =>
          ['Crew 2 Head', 'Crew 2 Body', 'Crew 2 Left Hand', 'Crew 2 Right Hand'].every(
            (name) => window.__debug.world.scene.getObjectByName(name)?.visible,
          ),
        );
        check('Crewmate avatar is drawn', visible);
        if (process.env.SHOT_DIR) {
          // A picture of the crewmate facing this player, for checking the avatar by eye.
          const facing = { qx: 0, qy: 1, qz: 0, qw: 0 };
          await a.page.evaluate((pose) => window.__net.setTestPose(pose), {
            head: { px: 0, py: 1.62, pz: -1.3, ...facing },
            left: { px: -0.22, py: 1.05, pz: -1.0, ...facing },
            right: { px: 0.22, py: 1.05, pz: -1.0, ...facing },
            flags: 3,
          });
          const size = b.page.viewportSize();
          await b.page.setViewportSize({ width: 960, height: 600 });
          await b.page.evaluate(() =>
            document.querySelectorAll('body > div:not(#scene-container)').forEach((e) => {
              e.style.display = 'none';
            }),
          );
          await b.page.waitForTimeout(1500);
          await b.page.screenshot({ path: `${process.env.SHOT_DIR}/crewmate.png` });
          // Back to the small page: software rendering at full size slows the timing checks that follow.
          await b.page.setViewportSize(size);
        }

        // Voice: the fake microphone beeps about once a second.
        const voicePeak = await peakVoiceLevel(b.page, 2500);
        check('Crewmate voice arrives', voicePeak > 0.01, `peak level ${voicePeak.toFixed(3)}`);
        // F1.12: the voice plays plain, like an intercom, and the real voice ducks the tank's sounds on both pages: Ann's
        // through her own microphone, Bo's through Ann's voice arriving. How deep the duck goes is the next check's (a
        // held level, measured at the output). Chromium's fake microphone beeps for about 20 ms twice a second and a
        // page reads the level once a frame, so at a frame every 0.4 s (a slow runner) most frames miss it, and the one
        // that catches it ducks part of the way before the next lets it go (-5.3 dB on 2026-12-05 and 2026-12-21, -12 and
        // -15). A sample of the graph's gain can only run between frames, after the next frame has begun letting go, so
        // deepestDuck also reads the deepest duck the page handed the graph. Wait for a beep a frame catches, for up to
        // 15 s, and count a duck of half the 12 dB as the voice having ducked it.
        const ducks = await Promise.all([a, b].map((p) => deepestDuck(p.page, 15000, -6)));
        const modes = await Promise.all([a, b].map((p) => p.page.evaluate(() => window.__net.voice.mode)));
        check(
          'The intercom plays plain by default, and the tank sounds duck while someone speaks',
          modes.every((m) => m === 'plain') && ducks.every((d) => d <= -6),
          `voice ${modes.join('/')}, deepest duck ${ducks.map((d) => `${d.toFixed(1)} dB`).join(' and ')}`,
        );
        // John's play test (2026-11-07): the menu said -6 dB but the engine sounded no quieter. Measure
        // what the tank sounds actually put out, nobody speaking and then someone speaking.
        const out = await measureDuckedOutput(a.page);
        check(
          'The tank sounds come out about 12 dB quieter while someone speaks',
          out.db < -11 && out.db > -13,
          `output RMS ${out.quiet.toFixed(4)} with nobody speaking, ${out.ducked.toFixed(4)} speaking: ${out.db.toFixed(1)} dB (engine ${out.engineHz.toFixed(0)} Hz; ${out.readings.join(' and ')} readings)`,
        );
        // The game menu's mute buttons: Ann mutes her microphone, then Bo turns Ann's voice off.
        await a.page.evaluate(() => window.__gameMenu.click('row-mic-1'));
        await new Promise((r) => setTimeout(r, 500));
        const mutedPeak = await peakVoiceLevel(b.page, 2500);
        const mutedLit = await a.page.evaluate(() => window.__gameMenu.selected('row-mic-1'));
        check(
          'Mute silences the microphone',
          mutedPeak < 0.002 && mutedLit,
          `peak level ${mutedPeak.toFixed(4)}, Muted ${mutedLit ? '' : 'not '}highlighted`,
        );
        await a.page.evaluate(() => window.__gameMenu.click('row-mic-0'));
        await b.page.evaluate(() => window.__gameMenu.click('row-crew-1'));
        await new Promise((r) => setTimeout(r, 500));
        const crewMutedPeak = await peakVoiceLevel(b.page, 2500);
        await b.page.evaluate(() => window.__gameMenu.click('row-crew-0'));
        await new Promise((r) => setTimeout(r, 500));
        const crewBackPeak = await peakVoiceLevel(b.page, 2500);
        check(
          'Muting the crewmate silences their voice, and unmuting brings it back',
          crewMutedPeak < 0.002 && crewBackPeak > 0.01,
          `peak level muted ${crewMutedPeak.toFixed(4)}, unmuted ${crewBackPeak.toFixed(3)}`,
        );

        // Spike S8: each player sees the other's platform report, with the microphone named.
        const crews = await waitFor(
          'platform reports',
          async () => {
            const r = await Promise.all([a, b].map((p) => p.page.evaluate(() => window.__platform?.crew)));
            return r.every((c) => c && c.mic !== 'not open') ? r : null;
          },
          10000,
        ).catch(() => null);
        check(
          'Players swap platform reports',
          crews !== null,
          crews ? `Ann sees "${crews[0].browser} on ${crews[0].os}, mic ${crews[0].mic}"` : '',
        );

        await seatChecks(a, b, 'local network');
        await driveChecks(a, b, 'local network');
        await hedgeChecks(a, b, 'local network');
        await turretChecks(a, b, 'local network');
        await firingChecks(a, b, 'local network');
      }

      if (part(2)) {
        await missionSetChecks(a, b, 'local network');
        await runChecks(a, b, 'local network');
        await statsChecks(a, b, 'local network');
        await drillChecks(a, b, 'local network');
        await mapChecks(a, b, 'local network');
        await courseChecks(a, b, 'local network');
        await raceChecks(a, b, 'local network');
      }

      if (part(3)) {
        await coatChecks(a, b);
        if (NET_PART === 0) pages.push({ errors: await soloPageChecks(browser) });

        // Measured every run (the report keeps it, and the link settles while it runs); judged nightly only.
        const motion = await measureMotion(a, b, 3);
        report.local = { ...(await netStats(b.page)), motion };
        if (EXTRAS) {
          check(
            'Crewmate moves smoothly (local network)',
            motion.frames >= 20 &&
              motion.starved <= motion.starvedAllowed &&
              motion.backwards === 0 &&
              motion.maxRate < Math.max(3, motion.median * 4) &&
              motion.radiusError < motion.radiusAllowed,
            motionDetail(motion),
          );
        }
        // The smoothed round trip of a clean local link, once it has settled: this part measures it a minute after
        // the pair connected, not a dozen, and a page loading beside them (the third player) holds their frames up,
        // which the clock's average remembers for a while (75 ms locally, 2026-12-16).
        const settled = await waitFor(
          'the round trip to settle',
          async () => {
            const n = await netStats(b.page);
            return n.srtt < 50 ? n : null;
          },
          30000,
        ).catch(() => null);
        const s = { ...report.local, ...(settled ?? (await netStats(b.page))) };
        check(
          'Round trip measured',
          Number.isFinite(s.srtt) && s.srtt < 50,
          `RTT ${s.srtt?.toFixed(1)} ms, route ${s.route}, connected in ${s.connectMs.toFixed(0)} ms`,
        );
        check(
          'Pose packets arrive at about 45 Hz with no loss',
          s.lost === 0 && s.received > 100,
          `${s.received} received, ${s.lost} lost`,
        );
      }

      pages.push(a, b);
      if (part(2)) {
        // Host leaves: Bo becomes host and Ann can come back.
        await a.context.close();
        await waitFor('Bo to be told the crewmate left', async () => (await state(b.page)) === 'waiting');
        const boHost = await b.page.evaluate(() => window.__net.session.isHost);
        check('The remaining player becomes host', boHost);
        const left = await waitForCrew(b.page, 'waiting');
        check('The game waits for a crewmate who left', left !== null && left.paused && left.signVisible, left ? `"${left.message}"` : '');
        const a2 = await openPlayer(browser, `room=${room}&name=Ann`);
        await waitFor('reconnected', async () => (await state(a2.page)) === 'connected' && (await state(b.page)) === 'connected');
        check('A player can rejoin', true);
        await waitForPoses([a2, b]);

        // Bo, the gunner, became host and keeps that seat; Ann comes back as the driver.
        await seatChecks(b, a2, 'after a rejoin', 'gunner');
        await lifecycleChecks(b, a2);
        await a2.context.close();
      } else {
        await a.context.close();
      }
      await b.context.close();
    }

    if (part(4)) {
      // The plan's worst playable case: about 150 ms RTT (60 ms each way plus
      // 0 to 20 ms jitter on each side, which also reorders packets) and 1% loss.
      // The loopback route only serves the spatial voice (plain is the default since F1.12).
      const lag = 'netlag=60&netjitter=20&netloss=0.01&voice=spatial&voiceloop=1';
      const d = await openPlayer(browser, `room=LAGS&name=Di&${lag}`);
      const e = await openPlayer(browser, `room=LAGS&name=Ed&${lag}`);
      await waitFor('lagged pair connected', async () => (await state(d.page)) === 'connected' && (await state(e.page)) === 'connected');
      await waitForPoses([d, e]);
      await new Promise((r) => setTimeout(r, 2500)); // let RTT and jitter settle
      // Measured every run (the RTT and voice checks below need the time it gives the link to settle); judged nightly only.
      const lagMotion = await measureMotion(d, e, 3);
      // 120 ms of simulated lag plus jitter, and no more than a frame of either page's main thread on top: a ping is
      // answered between frames, so a slow runner's 0.3 to 0.4 s frames add up to one (201 to 273 ms on CI, 2026-11).
      const lagFits = (n) => n.srtt > 115 && n.srtt < 200 + n.packetIntervalMs;
      // The smoothed RTT once it has settled: a cold pair's first seconds of slow frames hold the pings up, and the
      // clock's average remembers them (405 ms locally on 2026-12-16; four CI failures, 2026-11-21 to -29). A link
      // whose lag were missing would stay under 115 ms however long it waited.
      await waitFor(
        'the lagged round trip to settle',
        async () => {
          const n = await netStats(e.page);
          return lagFits(n);
        },
        30000,
      ).catch(() => null);
      report.lagged = { ...(await netStats(e.page)), motion: lagMotion };
      const l = report.lagged;
      check(
        'RTT reflects simulated lag',
        lagFits(l),
        `RTT ${l.srtt.toFixed(1)} ms, arrival jitter ${l.arrivalJitterMs.toFixed(1)} ms, packet interval ${l.packetIntervalMs.toFixed(1)} ms, render delay ${l.renderDelayMs.toFixed(0)} ms`,
      );
      if (EXTRAS) {
        check(
          'Crewmate moves smoothly (simulated lag and jitter)',
          lagMotion.frames >= 20 &&
            lagMotion.starved <= lagMotion.starvedAllowed &&
            lagMotion.backwards === 0 &&
            lagMotion.maxRate < Math.max(3, lagMotion.median * 4) &&
            lagMotion.radiusError < lagMotion.radiusAllowed,
          motionDetail(lagMotion),
        );
      }

      const loopVoice = await peakVoiceLevel(e.page, 2500);
      const loopActive = await e.page.evaluate(() => window.__net.voice.loopbackActive);
      check(
        'Voice through the loopback route',
        loopActive && loopVoice > 0.01,
        `loopback ${loopActive}, peak level ${loopVoice.toFixed(3)}`,
      );

      await seatChecks(d, e, '150 ms RTT');
      await driveChecks(d, e, '150 ms RTT');
      await hedgeChecks(d, e, '150 ms RTT');
      await turretChecks(d, e, '150 ms RTT');
      if (EXTRAS) {
        // The same code as on the clean link; at 150 ms nightly only.
        await firingChecks(d, e, '150 ms RTT');
        await missionSetChecks(d, e, '150 ms RTT');
        await runChecks(d, e, '150 ms RTT');
        await statsChecks(d, e, '150 ms RTT');
        await courseChecks(d, e, '150 ms RTT');
        await raceChecks(d, e, '150 ms RTT');
      }

      await d.context.close();
      await e.context.close();
      pages.push(d, e, { errors: await botChecks(browser) }, { errors: await aiCrewChecks(browser) });
    }

    const errors = pages.flatMap((p) => p.errors).filter((m) => !m.includes('net::ERR_') && !m.includes('Failed to load resource'));
    check('No console errors', errors.length === 0, errors.slice(0, 3).join(' | '));
  } finally {
    await browser.close();
    mkdirSync('artifacts', { recursive: true });
    writeFileSync('artifacts/net-report.json', JSON.stringify({ report, results }, null, 2));
  }
  const failed = results.filter((r) => !r.pass).length;
  console.log(`\n${results.length - failed}/${results.length} checks passed`);
  process.exitCode = failed === 0 ? 0 : 1;
}

main()
  .catch((error) => {
    console.error(`ERROR  ${error.message}`);
    if (process.env.GITHUB_ACTIONS) {
      console.log(`::error title=Net test aborted::${error.message}`.replace(/\r?\n/g, ' '));
    }
    process.exitCode = 1;
  })
  .finally(() => {
    // Each server runs in its own process group so npx's children stop too.
    for (const child of children) {
      try {
        process.kill(-child.pid);
      } catch {
        // already gone
      }
    }
  });
