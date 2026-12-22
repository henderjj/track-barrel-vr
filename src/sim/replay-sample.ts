/**
 * The sample race (docs/biathlon-replay.md): the practice crewmate's race
 * driven in the simulation, quicker than real time, recorded as a replay,
 * so a headset check (Dev menu → Practice → Replay → Sample race) and the
 * tests have a whole race to watch without racing one. It makes a few
 * mistakes on purpose, so the replay has some to show: a board missed on
 * line 1 (a penalty loop), and a swerve into the slalom's posts on lap 2.
 *
 * Engine-free and deterministic; driven a slice at a time (`step`) so a
 * page can make it over a few frames rather than stall one. Needs the
 * biathlon ground to be the active map.
 */

import { boardsDown, lineClosed, lineFor, BOARD_FIRST, RACE } from './biathlon.js';
import { BotDriver, createDriveWish } from './crew-bot.js';
import { COURSE_START, CourseProgress } from './course.js';
import { RangeRun } from './range-run.js';
import { createReplayPose, createReplayWatchInput, ReplayTape, ReplayWatch, REPLAY_AFTER_FINISH, zoneAt } from './replay.js';
import { createControls, createTankDrive, stepDrive } from './tank-drive.js';
import { OBSTACLES } from './terrain.js';

/** The sample race's key: no run has it. */
export const SAMPLE_KEY = -1;
const DT = 1 / 60;
/** The pretend gunner fires a round this long after the tank stands in its box, and between rounds, s. */
const PER_ROUND = 6;
/** The boards it misses (0 to 5): one on line 1. */
const MISSED: readonly number[] = [1];
/** The words its misses are called with, in turn. */
const MISS_LINES: readonly string[] = ['missed just high'];
/** On this lap it swerves in the slalom for this long, this hard, s and tiller. */
const SWERVE = { lap: 2, seconds: 1.6, tiller: 0.55 } as const;
/** The longest it runs, s (the crewmate's race is about 18 minutes). */
const LONGEST = 40 * 60;

/** The crewmate's race, recorded a slice at a time. */
export class SampleRace {
  readonly tape = new ReplayTape();
  private readonly bot = new BotDriver();
  private readonly tank = createTankDrive(COURSE_START.x, COURSE_START.z, COURSE_START.heading);
  private readonly progress = new CourseProgress();
  private readonly run = new RangeRun();
  private readonly wish = createDriveWish();
  private readonly controls = createControls();
  private readonly watch = new ReplayWatch();
  private readonly input = createReplayWatchInput();
  private readonly pose = createReplayPose();
  private t = 0;
  private clock = 0;
  private waited = 0;
  private turret = 0;
  private swerved = 0;
  private after = 0;
  done = false;

  constructor(private readonly laps: number = RACE.laps) {
    this.tape.clear(SAMPLE_KEY);
    this.run.start('biathlon');
    this.bot.startRace();
  }

  /** How far through it is, 0 to 1 (by laps). */
  get progressShare(): number {
    return this.done ? 1 : Math.min(0.99, (this.run.s.laps + 0.5) / this.laps);
  }

  /** Drive it on by up to `seconds` of race time; true once done. */
  step(seconds: number): boolean {
    const steps = Math.ceil(seconds / DT);
    for (let i = 0; i < steps && !this.done; i++) this.frame();
    return this.done;
  }

  private frame(): void {
    const s = this.run.s;
    const o = this.bot.orders;
    o.on = true;
    o.go = s.clock >= 0;
    o.laps = s.laps;
    o.owed = s.owed;
    const line = lineFor(s.laps);
    o.hold = line >= 0 && !lineClosed(s, line);
    this.bot.update(DT, this.tank, this.wish);
    this.controls.left = this.wish.left;
    this.controls.right = this.wish.right;
    // The swerve: into the slalom's posts, once.
    if (s.laps + 1 === SWERVE.lap && zoneAt(this.tank.x, this.tank.z) === 'slalom' && this.swerved < SWERVE.seconds) {
      this.swerved += DT;
      this.controls.left = Math.min(1, this.controls.left + SWERVE.tiller);
      this.controls.right = Math.max(-1, this.controls.right - SWERVE.tiller);
    }
    stepDrive(this.tank, this.controls, DT, OBSTACLES);
    this.progress.step(DT, this.tank.x, this.tank.z, this.tank.speed, this.tank.heading, this.tank.falls);
    this.run.course(this.progress.s);
    this.run.step(DT);
    // The pretend gunner: the turret turned to the boards at 3 o'clock while halted in the line's box, a round every PER_ROUND s.
    const atLine = line >= 0 && this.progress.s.box === line && this.progress.s.halted && s.rounds > 0;
    this.turret += ((atLine || this.waited > 0 ? -Math.PI / 2 : 0) - this.turret) * Math.min(1, DT * 1.5);
    this.waited = atLine ? this.waited + DT : 0;
    let shotLine = '';
    if (atLine && this.waited >= PER_ROUND) {
      this.waited = 0;
      const j = line * 3 + (RACE.rounds - s.rounds);
      const miss = MISSED.includes(j);
      this.run.shot(miss ? -1 : BOARD_FIRST + j, 0.6);
      if (miss) shotLine = MISS_LINES[0];
    }
    this.t += DT;
    this.clock = s.phase === 'running' ? s.clock : this.clock + DT;
    const clock = this.clock;
    this.pose.x = this.tank.x;
    this.pose.y = this.tank.y;
    this.pose.z = this.tank.z;
    this.pose.heading = this.tank.heading;
    this.pose.pitch = this.tank.pitch;
    this.pose.roll = this.tank.roll;
    this.pose.turret = this.turret;
    this.pose.elevation = 0.004;
    this.pose.speed = this.tank.speed;
    this.tape.record(clock, this.pose);
    const w = this.input;
    w.laps = this.progress.s.laps;
    w.faults = this.progress.s.faults;
    w.falls = this.progress.s.falls;
    w.penalties = this.progress.s.penalties;
    w.courseNote = this.progress.s.note;
    w.boardsDown = boardsDown(s);
    w.misses = s.misses;
    if (shotLine !== '') w.shotLine = shotLine;
    w.thrown = this.tank.thrown;
    w.bogged = this.tank.sink >= 1;
    w.stalls = this.tank.stalls;
    this.watch.step(clock, w, this.tape);
    if (s.phase === 'done' || this.progress.s.laps >= this.laps) this.after += DT;
    if (this.after >= REPLAY_AFTER_FINISH || this.t >= LONGEST || this.tape.full) this.done = true;
  }
}
