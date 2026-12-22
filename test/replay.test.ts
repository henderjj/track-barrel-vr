import { describe, expect, it } from 'vitest';
import { BOX_X, BRIDGE, COURSE, COURSE_START, FINISH_X, PENALTY_PATH, SLALOM } from '../src/sim/course.js';
import { useMap } from '../src/sim/maps/active-map.js';
import { BIATHLON, HILL, STREAM, streamBend, WOODS_LANE } from '../src/sim/maps/biathlon.js';
import {
  chapterAt,
  chapterLabel,
  createReplayPlay,
  createReplayPose,
  createReplayShot,
  createReplayWatchInput,
  CREW,
  findChapters,
  missText,
  nextChapter,
  playhead,
  previousChapter,
  readReplayEvent,
  REPLAY_RATE,
  replayClock,
  replayEvent,
  replayShot,
  ReplayTape,
  ReplayWatch,
  seek,
  sightingAt,
  TRACKSIDE,
  zoneAt,
  ZONES,
} from '../src/sim/replay.js';
import { SAMPLE_KEY, SampleRace } from '../src/sim/replay-sample.js';

// The course is the biathlon ground's (F5.13).
useMap(BIATHLON);

/** A tape of the tank driving north from (x, z) at `speed` m/s for `seconds`, at the replay's rate. */
function straightTape(x: number, z: number, speed: number, seconds: number): ReplayTape {
  const tape = new ReplayTape();
  tape.clear(7);
  const p = createReplayPose();
  for (let t = 0; t <= seconds + 1e-6; t += 1 / REPLAY_RATE) {
    p.x = x;
    p.z = z - speed * t;
    p.speed = speed;
    tape.record(t, p);
  }
  return tape;
}

describe('the replay tape (docs/biathlon-replay.md)', () => {
  it('keeps a sample every tenth of a second however often it is fed, and plays back between them', () => {
    const tape = new ReplayTape();
    tape.clear(3);
    const p = createReplayPose();
    for (let i = 0; i <= 120; i++) {
      // 60 frames a second for two seconds, turning through the half turn.
      p.x = i;
      p.heading = Math.PI - 0.2 + (i / 120) * 0.4;
      p.turret = -0.5;
      tape.record(i / 60, p);
    }
    expect(tape.count).toBe(21);
    expect(tape.key).toBe(3);
    expect(tape.start).toBe(0);
    expect(tape.end).toBeCloseTo(2, 1);
    const out = tape.poseAt(1.05, createReplayPose());
    expect(out.x).toBeCloseTo(63, 0);
    // Across the half turn the heading goes the short way round.
    expect(Math.abs(Math.cos(out.heading) + 1)).toBeLessThan(0.01);
    expect(out.turret).toBeCloseTo(-0.5, 5);
    // Before the start and after the end it stays at the ends.
    expect(tape.poseAt(-5, out).x).toBe(0);
    expect(tape.poseAt(99, out).x).toBe(120);
  });

  it("doesn't glide across a jump (back to the bridge's start after a fall)", () => {
    const tape = new ReplayTape();
    tape.clear(1);
    const p = createReplayPose();
    p.z = -100;
    tape.record(0, p);
    p.z = -140;
    tape.record(0.1, p);
    expect(tape.poseAt(0.05, createReplayPose()).z).toBe(-100);
  });

  it('notes the race’s moments as their counts go up: faults, falls, misses, boards, loops, laps, thrown tracks, bogging, stalls', () => {
    const tape = new ReplayTape();
    tape.clear(1);
    const watch = new ReplayWatch();
    const w = createReplayWatchInput();
    // The first look only takes the counts: a race joined part way notes nothing old.
    w.faults = 2;
    watch.step(0, w, tape);
    expect(tape.events).toHaveLength(0);
    w.faults = 3;
    w.courseNote = 'Slalom: post knocked down, +10 s';
    w.misses = 1;
    w.shotLine = 'Line 1 left board: missed just high.';
    watch.step(1, w, tape);
    w.boardsDown = 1;
    w.penalties = 1;
    w.laps = 1;
    w.thrown = 2;
    w.bogged = true;
    w.stalls = 1;
    w.falls = 1;
    watch.step(2, w, tape);
    expect(tape.events.map((e) => [e.t, e.text, e.tone])).toEqual([
      [1, 'Post knocked down', 'bad'],
      [1, 'Missed just high', 'bad'],
      [2, 'Fell off the bridge', 'bad'],
      [2, 'Board down', 'good'],
      [2, 'Penalty loop 1', 'info'],
      [2, 'Lap 1 done', 'info'],
      [2, 'Track thrown', 'bad'],
      [2, 'Bogged in the mud', 'bad'],
      [2, 'Engine stalled', 'bad'],
    ]);
    expect(missText('')).toBe('Missed');
    expect(missText('Missed left.')).toBe('Missed left');
  });
});

describe("the replay's chapters", () => {
  it('knows each obstacle where the course crosses it, and nothing between', () => {
    expect(zoneAt(COURSE.east, HILL.crest)).toBe('hill');
    expect(zoneAt(WOODS_LANE.x, COURSE.north)).toBe('woods');
    expect(zoneAt(SLALOM.xs[1], COURSE.north)).toBe('slalom');
    expect(zoneAt(COURSE.west, STREAM.at + streamBend(COURSE.west))).toBe('ford');
    expect(zoneAt(BRIDGE.x, BRIDGE.z)).toBe('bridge');
    expect(zoneAt(-146, COURSE.south)).toBe('mud');
    expect(zoneAt(BOX_X[0], COURSE.south)).toBe('box1');
    expect(zoneAt(BOX_X[1], COURSE.south)).toBe('box2');
    expect(zoneAt(PENALTY_PATH.at(PENALTY_PATH.length / 2).x, PENALTY_PATH.at(PENALTY_PATH.length / 2).z)).toBe('loop');
    // The start, and the straights between the obstacles.
    expect(zoneAt(COURSE_START.x, COURSE_START.z)).toBe(null);
    expect(zoneAt(FINISH_X, COURSE.south)).toBe(null);
    expect(zoneAt(COURSE.east, -20)).toBe(null);
    // No two areas overlap.
    for (const a of ZONES) {
      for (const b of ZONES) {
        if (a === b) continue;
        const overlap = a.west < b.east && b.west < a.east && a.north < b.south && b.north < a.south;
        expect(overlap, `${a.kind} and ${b.kind}`).toBe(false);
      }
    }
  });

  it("doesn't count a box driven through, only a halt there", () => {
    const tape = straightTape(BOX_X[0], COURSE.south + 20, 8, 6);
    // Driven north through the box at 8 m/s: no chapter but the start.
    expect(findChapters(tape).map((c) => c.kind)).toEqual(['start']);
    const halted = straightTape(BOX_X[0], COURSE.south + 1, 0, 6);
    expect(findChapters(halted).map((c) => c.kind)).toEqual(['start', 'box1']);
  });

  it("cuts the crewmate's sample race into each lap's obstacles, halts and loops, marking the mistakes made on purpose", () => {
    const sample = new SampleRace();
    while (!sample.step(30));
    const tape = sample.tape;
    expect(tape.key).toBe(SAMPLE_KEY);
    // The crewmate's race is about 18 minutes, recorded to a few seconds past the finish.
    expect(tape.end).toBeGreaterThan(15 * 60);
    expect(tape.end).toBeLessThan(21 * 60);
    const chapters = findChapters(tape);
    const laps = [1, 2, 3].map((lap) =>
      chapters
        .filter((c) => c.lap === lap)
        .map(chapterLabel)
        .join(' '),
    );
    console.info(`[replay] the sample race: ${laps.join(' | ')}`);
    expect(laps[0]).toBe('Start Hill Woods Slalom Ford Bridge Mud Box 1 ! Loop');
    expect(laps[1]).toBe('Hill Woods Slalom !2 Ford Bridge Mud Box 2');
    expect(laps[2]).toBe('Hill Woods Slalom Ford Bridge Mud Finish');
    // In time order, each starting a little before the tank gets there.
    for (let k = 1; k < chapters.length; k++) {
      expect(chapters[k].enter).toBeGreaterThanOrEqual(chapters[k - 1].enter);
      expect(chapters[k].from).toBeLessThan(chapters[k].enter + 1e-6);
    }
    const box = chapters.find((c) => c.kind === 'box1')!;
    expect(box.events.map((e) => e.text)).toContain('Missed just high');
    // The next mistake from the start is the miss, then the slalom's posts on lap 2, then none.
    const first = nextChapter(chapters, tape.start, true);
    expect(chapters[first].kind).toBe('box1');
    const second = nextChapter(chapters, chapters[first].from, true);
    expect([chapters[second].kind, chapters[second].lap]).toEqual(['slalom', 2]);
    expect(nextChapter(chapters, chapters[second].from, true)).toBe(-1);
    // Back: to the chapter's own start once into it, to the one before at its start.
    expect(previousChapter(chapters, chapters[second].from + 10)).toBe(second);
    expect(previousChapter(chapters, chapters[second].from + 1)).toBe(second - 1);
    expect(chapterAt(chapters, chapters[second].from + 1)).toBe(second);
    // Halted in the box, the crew's eye is the gunsight's.
    expect(sightingAt(chapters, box.enter + 5)).toBe(true);
    expect(sightingAt(chapters, chapters[second].enter + 1)).toBe(false);
  }, 30_000);

  it('reads its times as m:ss', () => {
    expect(replayClock(0)).toBe('0:00');
    expect(replayClock(-2.5)).toBe('-0:02');
    expect(replayClock(17 * 60 + 9.9)).toBe('17:09');
  });
});

describe('playing the replay together', () => {
  it('runs the playhead on at its speed, stopping at the ends', () => {
    const p = createReplayPlay();
    p.open = true;
    p.playing = true;
    p.speed = 2;
    seek(p, 10, 1000);
    expect(playhead(p, 3000, 0, 100)).toBeCloseTo(14, 6);
    expect(playhead(p, 1e6, 0, 100)).toBe(100);
    p.playing = false;
    expect(playhead(p, 3000, 0, 100)).toBe(10);
  });

  it("sends the playhead as it stands, placed on the other page's clock, and refuses what doesn't read", () => {
    const p = createReplayPlay();
    p.open = true;
    p.playing = true;
    p.key = 4;
    seek(p, 30, 5000);
    const e = replayEvent(p, 6000, 0, 600);
    expect(e).toMatchObject({ t: 'replay', open: true, at: 31, playing: true, speed: 1, key: 4, sentAt: 6000 });
    const out = createReplayPlay();
    // The other page's clock runs 2 s behind.
    expect(readReplayEvent(e, (ms) => ms - 2000, out)).toBe(true);
    expect(out.stamp).toBe(4000);
    expect(playhead(out, 5000, 0, 600)).toBeCloseTo(32, 6);
    expect(readReplayEvent({ ...e, speed: 7 }, (ms) => ms, out)).toBe(true);
    expect(out.speed).toBe(1);
    expect(readReplayEvent({ ...e, at: 'x' }, (ms) => ms, out)).toBe(false);
    expect(readReplayEvent({ t: 'replay' }, (ms) => ms, out)).toBe(false);
  });
});

describe("the replay's cameras", () => {
  const tape = straightTape(0, 0, 5, 30);
  const p = createReplayPose();
  const shot = createReplayShot();
  const scratch = createReplayPose();

  it('chases from behind and above, looks straight down from overhead', () => {
    tape.poseAt(10, p);
    replayShot('chase', tape, 10, p, p.heading, false, shot, scratch);
    // Facing north (-z): the camera stands south of the tank, above it.
    expect(shot.z).toBeGreaterThan(p.z + 10);
    expect(shot.y).toBeGreaterThan(p.y + 4);
    replayShot('overhead', tape, 10, p, 0, false, shot, scratch);
    expect([shot.x, shot.z]).toEqual([p.x, p.z]);
    expect(shot.y - p.y).toBeGreaterThan(40);
  });

  it('films from beside the track, ahead of the tank, zoomed to keep it in frame', () => {
    tape.poseAt(1, p);
    replayShot('trackside', tape, 1, p, 0, false, shot, scratch);
    // Beside the track to the tank's left (west, driving north), where it will be later in the stretch.
    expect(shot.x).toBeCloseTo(-TRACKSIDE.side, 3);
    expect(shot.z).toBeCloseTo(-5 * TRACKSIDE.ahead, 3);
    expect(shot.fov).toBeGreaterThanOrEqual(TRACKSIDE.minFov);
    expect(shot.fov).toBeLessThanOrEqual(TRACKSIDE.maxFov);
    // The camera moves on with each stretch.
    replayShot('trackside', tape, 1 + TRACKSIDE.every, p, 0, false, shot, scratch);
    expect(shot.z).toBeCloseTo(-5 * (TRACKSIDE.every + TRACKSIDE.ahead), 3);
  });

  it("looks through the driver's hatch while driving and the gunsight, turned with the turret, in a box", () => {
    tape.poseAt(5, p);
    replayShot('crew', tape, 5, p, 0, false, shot, scratch);
    expect(shot.fov).toBe(CREW.driverFov);
    expect(shot.lookZ).toBeLessThan(shot.z - 40);
    p.turret = -Math.PI / 2;
    replayShot('crew', tape, 5, p, 0, true, shot, scratch);
    expect(shot.fov).toBe(CREW.sightFov);
    // The turret a quarter turn right: the sight looks east.
    expect(shot.lookX).toBeGreaterThan(shot.x + 40);
  });
});
