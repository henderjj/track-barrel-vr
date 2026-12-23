import { createSystem, VisibilityState } from '@iwsdk/core';
import { crewLog } from '../sim/crew-board.js';
import { FIELD_MAP, gridRef } from '../sim/field-map.js';
import { NAV_PLACES, navDone } from '../sim/nav-course.js';
import { onMap } from '../sim/map-marks.js';
import { planPath } from '../sim/nav-path.js';
import { activeMap } from '../sim/maps/active-map.js';
import type { MapRoadGraph } from '../sim/maps/map-def.js';
import { createTrip, RoadPlanner } from '../sim/road-graph.js';
import { allyBlocked, squeezeBlocked } from '../sim/units.js';
import { tripLegs } from '../sim/ai-driver-jobs.js';
import { GOTO_KMH } from '../sim/crew-bot.js';
import {
  goOrder,
  type GotoEvent,
  HEADING_EVERY,
  headingOrder,
  legBetween,
  legEnd,
  legLabel,
  legOrder,
  navTouch,
  type NavTouches,
  parseGoto,
  rubsOutGoal,
  type SpotFrom,
  spotFrom,
} from '../sim/navigator.js';
import { settings } from '../settings.js';
import { onSettingChange } from '../live-settings.js';
import { botCancel, botCommanding, botDriving, botGoTo } from './crew-bot-system.js';
import { tankState } from './drive-system.js';
import { drawSignBackground, FloatingSign } from './floating-sign.js';
import { onMapTouch, onOrderTab, orderTabs, setOrderTabs, showMapFix, showMapGoal } from './map-case-system.js';
import { ORDER_LABELS, needsSpot, type OrderWhat } from '../sim/troop-orders.js';
import { fightName } from '../sim/tank-ai.js';
import { sendTroopOrder } from './units-system.js';
import { zeroTripCounter } from './driver-station-system.js';
import { shownNav } from './nav-course-system.js';
import { netLink } from './net-system.js';
import { seating } from './seating.js';
import { frameDelta } from '../sim/frame-clock.js';

const SIGN_SECONDS = 6;

/**
 * This page's touches and orders, for the training path (F4.5c): how many
 * touches on the map and where the last was; how many orders given, the
 * last one's goal and whether it was the leg from a fix; and a fix waiting
 * for its goal.
 */
export const navTouchesNow = { touches: 0, touchX: 0, touchZ: 0, orders: 0, orderX: 0, orderZ: 0, fromFix: false, fix: false };

interface NavigatorDebug {
  /** The goal as this page has it, the last order given or heard, the headings the crewmate gave, and the sign. */
  state(): {
    goal: number[] | null;
    from: number[] | null;
    fix: number[] | null;
    mode: string;
    lastOrder: string;
    headings: number;
    lastHeading: string;
    sign: string;
    lastSign: string;
  };
}

/**
 * The commander navigating (F2.13, docs/navigator.md). A touch on the map
 * (MapCaseSystem) is an order to the driver: this page pencils the spot in
 * blue, logs "Driver, go to 046036: 045°, 320 m, right 30°" and sends
 * `nav-goto`; the other page pencils it too and shows the order on a sign
 * and the board, and the practice crewmate, driving, plans a way round
 * houses, walls, the ditch, the stream and the mud (src/sim/nav-path.ts)
 * and drives there. The practice crewmate as gunner is the commander on
 * the map course: it gives the driver the next checkpoint's bearing,
 * distance and turn (`nav-heading`) at the start, at each checkpoint and
 * every HEADING_EVERY s.
 *
 * With map orders set to Realistic (`mapnav=real`), the commander's first
 * touch is the fix, where they reckon the tank is, and the second the
 * goal: the order is the leg between the two marks ("steer 045°, 320 m"),
 * pencilled as a line on both maps, and the crewmate driving steers that
 * leg from where the tank really is. Each order zeroes the driver's trip
 * counter, so the driver can count off the distance.
 */
export class NavigatorSystem extends createSystem({}) {
  private goal: { x: number; z: number } | null = null;
  private from: { x: number; z: number } | null = null;
  private touches: NavTouches = { fix: null };
  private legAt: [number, number] = [0, 0];
  private lastOrder = '';
  private headings = 0;
  private lastHeading = '';
  private sinceHeading = 0;
  private headedFor = -1;
  private headedRun = -1;
  private spot: SpotFrom = { bearing: 0, distance: 0, turn: 0 };
  /** The tank on the map's copy of the ground. */
  private onMapAt: [number, number] = [0, 0];
  /** The road graph's planner for map orders on a map that has one, made for its graph. */
  private planner: RoadPlanner | null = null;
  private plannerFor: MapRoadGraph | null = null;
  private readonly trip = createTrip();
  private readonly graphPath: [number, number][] = [];
  private readonly graphKmh: number[] = [];
  private sign!: FloatingSign;
  private signText = '';
  private signUntil = 0;
  private time = 0;

  init(): void {
    this.sign = new FloatingSign('Navigator Sign', 0.85, [720, 160], 1.1, 0.3);
    this.world.createTransformEntity(this.sign.mesh);
    onMapTouch((x, z) => this.touched(x, z));
    // The order strip's tabs that give their order at once (F5.23): As you were to the driver, or an order with no spot to the allies.
    onOrderTab((what) => {
      if (orderTabs.who !== 'driver') this.toAllies(what, 0, 0);
      else if (what === 'free') this.cancel();
    });
    netLink.events.set('nav-cancel', () => this.heardCancel());
    netLink.events.set('nav-goto', (e) => {
      const at = parseGoto(e, FIELD_MAP);
      if (at) this.heard(at.x, at.z, at.from);
    });
    netLink.events.set('nav-heading', (e) => {
      const text = typeof e.text === 'string' ? e.text.slice(0, 80) : '';
      if (!text) return;
      this.lastHeading = text;
      this.headings++;
      crewLog.post(`Commander: ${text}`);
      this.say('Commander', text);
    });
    this.cleanupFuncs.push(
      // A fix waiting for its goal goes when the way of ordering changes.
      onSettingChange((key) => {
        if (key !== 'mapnav' || !this.touches.fix) return;
        this.touches.fix = null;
        navTouchesNow.fix = false;
        showMapFix(null);
      }),
      () => onMapTouch(null),
      () => onOrderTab(null),
      () => netLink.events.delete('nav-cancel'),
      () => netLink.events.delete('nav-goto'),
      () => netLink.events.delete('nav-heading'),
    );
    const self = this;
    (window as unknown as { __navigator: NavigatorDebug }).__navigator = {
      state: () => ({
        goal: self.goal ? [self.goal.x, self.goal.z] : null,
        from: self.from ? [self.from.x, self.from.z] : null,
        fix: self.touches.fix ? [self.touches.fix.x, self.touches.fix.z] : null,
        mode: settings.mapnav,
        lastOrder: self.lastOrder,
        headings: self.headings,
        lastHeading: self.lastHeading,
        sign: self.sign.visible ? self.signText : '',
        lastSign: self.signText,
      }),
    };
  }

  /**
   * This player touched the map: in Easy, or Realistic's second touch, the
   * order to the driver, here and on the crewmate's page; Realistic's first
   * touch, the fix; a touch on the goal again, the order lifted (F5.23); and
   * with an ally's tab picked on the order strip, that order to the allies.
   */
  private touched(x: number, z: number): void {
    navTouchesNow.touches++;
    navTouchesNow.touchX = x;
    navTouchesNow.touchZ = z;
    if (orderTabs.who !== 'driver') {
      this.toAllies(orderTabs.what, x, z);
      return;
    }
    if (rubsOutGoal(this.touches, this.goal, x, z)) {
      this.cancel();
      return;
    }
    const touch = navTouch(settings.mapnav, this.touches, x, z);
    navTouchesNow.fix = this.touches.fix !== null;
    if (touch.kind === 'fix') {
      showMapFix({ x, z });
      crewLog.post(`You: fix at ${gridRef(x, z, 6)}`);
      this.say('Fix pencilled', `At ${gridRef(x, z, 6)}: now touch where to go (touch the fix again to rub it out)`);
      console.info(`[Navigator] fix at ${gridRef(x, z, 6)}`);
      return;
    }
    showMapFix(null);
    if (touch.kind === 'unfix') {
      this.say('Fix rubbed out', 'Touch where the tank is to start again');
      console.info('[Navigator] fix rubbed out');
      return;
    }
    this.order(x, z, touch.from);
  }

  /** The order to the driver: measured from the true tank, or from the fix (Realistic). */
  private order(x: number, z: number, from: { x: number; z: number } | null): void {
    const words = this.words(x, z, from);
    this.setGoal(x, z, from, words);
    navTouchesNow.orders++;
    navTouchesNow.orderX = x;
    navTouchesNow.orderZ = z;
    navTouchesNow.fromFix = from !== null;
    crewLog.post(`You: ${words}`);
    if (netLink.connected) {
      const event: GotoEvent = from ? { t: 'nav-goto', x, z, fx: from.x, fz: from.z } : { t: 'nav-goto', x, z };
      netLink.sendEvent(event);
      this.say('To the driver', words);
    } else if (seating.ai && seating.crew === 'driver') {
      // The AI crewmate drives (docs/ai-crewmate.md): it hears the order here.
      this.say('To the driver', words);
      this.driveThere(x, z, from);
    } else this.say('No driver aboard', words);
    console.info(`[Navigator] order: ${words}`);
  }

  /** "Driver, as you were" (F5.23): the goal rubbed out here and on the crewmate's page, and the driver halts, or in an AI fight goes back to the team's jobs. */
  private cancel(): void {
    this.clearGoal();
    const words = 'Driver, as you were';
    this.lastOrder = words;
    crewLog.post(`You: ${words}`);
    if (netLink.connected) {
      const event = { t: 'nav-cancel' };
      netLink.sendEvent(event);
      this.say('To the driver', words);
    } else if (seating.ai && seating.crew === 'driver') {
      this.say('To the driver', words);
      botCancel();
    } else this.say('No driver aboard', words);
    console.info('[Navigator] goal rubbed out: as you were');
  }

  private heardCancel(): void {
    this.clearGoal();
    const words = 'Driver, as you were';
    this.lastOrder = words;
    crewLog.post(`Commander: ${words}`);
    this.say('Commander', words);
    botCancel();
  }

  private clearGoal(): void {
    this.goal = null;
    this.from = null;
    showMapGoal(null);
  }

  /** An order to the allies from the order strip (F5.23, docs/troop-orders.md): to the host, and the tabs back to the driver. */
  private toAllies(what: OrderWhat, x: number, z: number): void {
    const who = orderTabs.who;
    if (who === 'driver') return;
    const name = who === 'all' ? 'All' : fightName(who);
    const words = `${name}, ${ORDER_LABELS[what].toLowerCase()}${needsSpot(what) ? ` at ${gridRef(x, z, 6)}` : ''}`;
    setOrderTabs('driver', 'go');
    this.lastOrder = words;
    if (!sendTroopOrder({ who: who === 'all' ? -1 : who, what, x, z })) {
      this.say('No troop to order', words);
      return;
    }
    crewLog.post(`You: ${words}`);
    this.say('To the troop', words);
    console.info(`[Navigator] troop order: ${words}`);
  }

  /** The commander's order heard: the spot on this map, the order on the sign and the board, and the practice crewmate driving there. */
  private heard(x: number, z: number, from: { x: number; z: number } | null): void {
    const words = this.words(x, z, from);
    this.setGoal(x, z, from, words);
    crewLog.post(`Commander: ${words}`);
    this.say('Commander', words);
    this.driveThere(x, z, from);
  }

  /** The practice crewmate (or the AI crewmate) in the driver's seat drives to the spot ordered. */
  private driveThere(x: number, z: number, from: { x: number; z: number } | null): void {
    if (!botDriving()) return;
    const t = tankState();
    const [mx, mz] = onMap(t.x, t.z, this.onMapAt);
    // Realistic: the leg steered from where the tank really is, which is the goal only if the fix was right.
    const [ex, ez] = from ? legEnd(mx, mz, from.x, from.z, x, z, FIELD_MAP, this.legAt) : [x, z];
    // A map with a road graph (Two Farms, docs/ai-driver-jobs.md): by its roads, bridges, fords and farm gateways as an AI
    // tank goes, each leg at its own speed; elsewhere the grid's way round houses, walls, the ditch, the stream and the mud.
    const graph = activeMap().roadGraph;
    let kmh: number[] | null = null;
    let path: [number, number][];
    if (graph) {
      if (this.plannerFor !== graph) {
        this.planner = new RoadPlanner(graph, allyBlocked);
        // Off the road where the spot is beside it, rather than on past it and back (docs/ai-driver-jobs.md).
        this.planner.leaveEarly = true;
        // Round walls onto the roads from a pocket by a village, and off them to a spot behind a wall (docs/ai-driver-jobs.md).
        this.planner.squeeze = squeezeBlocked;
        this.plannerFor = graph;
      }
      (this.planner as RoadPlanner).plan(mx, mz, ex, ez, this.trip);
      tripLegs(this.trip, ex, ez, GOTO_KMH, this.graphPath, this.graphKmh);
      path = this.graphPath;
      kmh = this.graphKmh;
    } else path = planPath(mx, mz, ex, ez);
    // The spot as the map shows it, from where the map has the tank, back on the tank's own copy of the ground.
    for (const p of path) {
      p[0] += t.x - mx;
      p[1] += t.z - mz;
    }
    if (botGoTo(path, gridRef(x, z, 6), kmh)) console.info(`[Navigator] driving there by ${path.length} legs`);
  }

  /** The order's words: Easy's from the tank as it really is, Realistic's from the fix. */
  private words(x: number, z: number, from: { x: number; z: number } | null): string {
    if (from) return legOrder(legBetween(from.x, from.z, x, z, this.spot), x, z);
    const t = tankState();
    const [mx, mz] = onMap(t.x, t.z, this.onMapAt);
    return goOrder(spotFrom(mx, mz, t.heading, x, z, this.spot), x, z);
  }

  private setGoal(x: number, z: number, from: { x: number; z: number } | null, words: string): void {
    this.goal = { x, z };
    this.from = from;
    this.lastOrder = words;
    showMapGoal({ x, z, from, label: from ? legLabel(this.spot) : '' });
    zeroTripCounter();
  }

  update(iwsdkDelta: number, time: number): void {
    const delta = frameDelta(iwsdkDelta, time);
    this.time += delta;
    this.commandCourse(delta);
    if (this.sign.visible) {
      if (this.time > this.signUntil) this.sign.setVisible(false);
      else this.sign.follow(this.world.visibilityState.peek() !== VisibilityState.NonImmersive ? this.player.head : this.camera, delta);
    }
  }

  /** The practice crewmate as commander on the map course: the next checkpoint's heading, at the start, at each checkpoint and every HEADING_EVERY s. */
  private commandCourse(delta: number): void {
    const run = shownNav();
    if (!botCommanding() || !run.on || navDone(run)) {
      this.headedFor = -1;
      return;
    }
    this.sinceHeading += delta;
    const fresh = run.next !== this.headedFor || run.seed !== this.headedRun;
    if (!fresh && this.sinceHeading < HEADING_EVERY) return;
    this.headedFor = run.next;
    this.headedRun = run.seed;
    this.sinceHeading = 0;
    const t = tankState();
    const p = NAV_PLACES[run.cps[run.next]];
    const text = headingOrder(run.next + 1, spotFrom(t.x, t.z, t.heading, p.x, p.z, this.spot));
    this.lastHeading = text;
    this.headings++;
    const event = { t: 'nav-heading', text };
    if (netLink.connected) {
      netLink.sendEvent(event);
      crewLog.post(`You: ${text}`);
    } else {
      // The AI crewmate commands (docs/ai-crewmate.md): this player, the driver, hears it here.
      netLink.events.get('nav-heading')?.(event);
    }
    console.info(`[Navigator] heading: ${text}`);
  }

  private say(title: string, line: string): void {
    const { ctx, width, height } = this.sign;
    drawSignBackground(ctx, width, height);
    ctx.fillStyle = '#f4ead8';
    ctx.textAlign = 'center';
    ctx.font = 'bold 40px sans-serif';
    ctx.fillText(title, width / 2, 58);
    ctx.font = '28px sans-serif';
    ctx.fillText(line, width / 2, 112, width - 30);
    this.sign.refresh();
    this.sign.setVisible(true, 'game');
    this.signText = `${title}: ${line}`;
    this.signUntil = this.time + SIGN_SECONDS;
    console.info(`[Navigator] sign: ${this.signText}`);
  }
}
