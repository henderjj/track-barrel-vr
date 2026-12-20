import { describe, expect, it } from 'vitest';
import { rigOffset, targetEyeHeight } from '../src/sim/body-height.js';
import { EYE_CLEARANCE, frontAt, HULL, SEATS, VISION_SLIT } from '../src/sim/cabin.js';
import {
  DIALS,
  dialCentre,
  dialValue,
  DRIVER_CONTROL_IDS,
  DRIVER_CONTROLS,
  DRIVER_TILLER,
  GEAR_ANGLES,
  GEAR_LEVER,
  GEARBOX,
  gearOfLever,
  HAND_THROTTLE,
  needleAngle,
  PANEL,
  panelToHull,
  SLIT_FRAME,
  throttleAngle,
  TRIP_COUNTER,
  tripFigures,
  tripMetres,
  throttleOf,
  tillerAngle,
  TILLER_PEDESTAL,
  GEAR_PLATE,
  CHOKE_KNOB,
  CHOKE_PLATE,
  ENGINE_CONTROL_IDS,
  ENGINE_CONTROLS,
  KNOB_PROUD,
  PANEL_HOUSING,
  SWITCH_PANEL,
  LOW_FUEL,
  OVERHEAT_COOLANT,
  VOLT_DIAL,
  zoneOf,
} from '../src/sim/driver-station.js';
import { BATTERY_VOLTS, CHOKE_COOLANT, CRANK_VOLTS, RUNNING_VOLTS, volts, WARM_COOLANT } from '../src/sim/engine.js';
import { DOWN_RPM, UP_RPM } from '../src/sim/gearbox.js';
import { type HandInput, Lever, type Vec3 } from '../src/sim/mechanism.js';
import {
  COOLANT_FULL,
  COOLANT_IDLE,
  COOLANT_START,
  createControls,
  createTankDrive,
  FUEL_RESERVE,
  IDLE_RPM,
  MAX_RPM,
  NEUTRAL,
  REVERSE,
  TOP_GEAR,
  oilPressure,
  stepDrive,
  stepEngineGauges,
} from '../src/sim/tank-drive.js';

const DEG = Math.PI / 180;
const DT = 1 / 90;
const EYE = SEATS.driver.eye;

/** A controller hand at lever angle `deg`, `r` from the pivot, in lever space. */
function leverHand(deg: number, r: number): HandInput {
  return { fist: [0, r * Math.cos(deg * DEG), -r * Math.sin(deg * DEG)], across: [1, 0, 0], tip: null, trigger: 0, tracked: false };
}

/** A control's handle middle in hull space with the lever at `angle`. */
function handleAt(id: (typeof DRIVER_CONTROL_IDS)[number], angle: number): Vec3 {
  const { spec, pivot } = DRIVER_CONTROLS[id];
  const lever = new Lever(spec);
  lever.angle = angle;
  const p = lever.handle(1, [0, 0, 0]);
  return [pivot[0] + p[0], pivot[1] + p[1], pivot[2] + p[2]];
}

describe("the driver's controls (F1.5)", () => {
  it('puts every handle in reach from a chair, between knee and chest height, at either end of its travel', () => {
    // As test/body-height.test.ts: a seated player's hands reach from about
    // 0.45 m to 1.4 m above their real floor, which the seat system puts on the hull floor.
    const raised = rigOffset(targetEyeHeight({ raise: 0, seated: true }), 1.2);
    for (const id of DRIVER_CONTROL_IDS) {
      const { spec } = DRIVER_CONTROLS[id];
      for (const angle of [spec.min, spec.rest, spec.max]) {
        const [x, y, z] = handleAt(id, angle);
        const label = `${id} at ${(angle / DEG).toFixed(0)}°`;
        expect(y - raised, label).toBeGreaterThan(0.45);
        expect(y - raised, label).toBeLessThan(1.4);
        // Ahead of the chest (the gear lever and throttle are beside the knees) and within an arm's length of
        // the nearer shoulder (20 cm under the eyes, 18 cm to the side): spike S3's tillers at their front stop are 73 cm.
        expect(EYE[2] - z, label).toBeGreaterThan(0.18);
        expect(EYE[2] - z, label).toBeLessThan(0.65);
        const shoulder = EYE[0] + (x < EYE[0] ? -0.18 : 0.18);
        expect(Math.hypot(x - shoulder, y - (EYE[1] - 0.2), z - EYE[2]), label).toBeLessThan(0.75);
        // Inside the hull, clear of its walls.
        expect(Math.abs(x), label).toBeLessThan(HULL.halfWidth - 0.05);
      }
    }
  });

  it('keeps each handle further from the others than a hand reaches, so a squeeze takes the one meant', () => {
    for (let i = 0; i < DRIVER_CONTROL_IDS.length; i++) {
      for (let j = i + 1; j < DRIVER_CONTROL_IDS.length; j++) {
        const a = DRIVER_CONTROL_IDS[i];
        const b = DRIVER_CONTROL_IDS[j];
        for (const ta of [DRIVER_CONTROLS[a].spec.min, 0, DRIVER_CONTROLS[a].spec.max]) {
          for (const tb of [DRIVER_CONTROLS[b].spec.min, 0, DRIVER_CONTROLS[b].spec.max]) {
            const p = handleAt(a, ta);
            const q = handleAt(b, tb);
            expect(Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]), `${a} to ${b}`).toBeGreaterThan(0.15);
          }
        }
      }
    }
  });

  it("stands the tillers outside the driver's knees, and the gear lever on the gearbox's hump", () => {
    // The crewman's drawn shins, anklets and boots, by the pedestals, reach 15.5 cm either side of the seat's middle
    // (KNEE_SPLAY in src/scene-assets/crewman.ts, measured from the posed model, F6.3c).
    const legOuter = 0.16;
    for (const id of ['tillerLeft', 'tillerRight'] as const) {
      const x = DRIVER_CONTROLS[id].pivot[0];
      expect(Math.abs(x - SEATS.driver.cushion[0]) - TILLER_PEDESTAL.halfWidth).toBeGreaterThan(legOuter);
    }
    const right = DRIVER_CONTROLS.tillerRight.pivot[0] + TILLER_PEDESTAL.halfWidth;
    expect(right).toBeLessThan(GEARBOX.x0);
    const [gx, gy, gz] = DRIVER_CONTROLS.gear.pivot;
    expect(gx).toBeGreaterThan(GEARBOX.x0);
    expect(gy).toBe(GEARBOX.top);
    expect(gz).toBeGreaterThan(GEARBOX.z0);
    expect(gz).toBeLessThan(GEARBOX.z1);
  });

  it("reads the tillers as the drive's demand and draws a demand back on them", () => {
    const lever = new Lever(DRIVER_TILLER);
    for (const demand of [-1, -0.5, -0.1, 0, 0.3, 1]) {
      lever.angle = tillerAngle(demand);
      expect(lever.demand()).toBeCloseTo(demand, 6);
    }
    expect(tillerAngle(1)).toBeCloseTo(DRIVER_TILLER.max, 6);
    expect(tillerAngle(-1)).toBeCloseTo(DRIVER_TILLER.min, 6);
    expect(tillerAngle(5)).toBeCloseTo(DRIVER_TILLER.max, 6);
  });

  it("puts the gear lever in a gear only near that gear's notch (F1.16): reverse furthest back, neutral, then 1st to 5th forwards", () => {
    const order = [REVERSE, NEUTRAL, 1, 2, 3, 4, 5] as const;
    for (let i = 0; i < order.length; i++) {
      expect(gearOfLever(GEAR_ANGLES[order[i]])).toBe(order[i]);
      expect(GEAR_LEVER.notches).toContain(GEAR_ANGLES[order[i]]);
      if (i > 0) expect(GEAR_ANGLES[order[i]]).toBeGreaterThan(GEAR_ANGLES[order[i - 1]]);
    }
    // Between notches it is out of gear.
    expect(gearOfLever((GEAR_ANGLES[2] + GEAR_ANGLES[3]) / 2)).toBe(NEUTRAL);
    expect(gearOfLever(GEAR_LEVER.max)).toBe(TOP_GEAR);
    expect(gearOfLever(GEAR_LEVER.min)).toBe(REVERSE);
  });

  it('shifts up through the gears by hand, and drops into the notch it is let go near', () => {
    const lever = new Lever(GEAR_LEVER);
    lever.angle = GEAR_ANGLES[NEUTRAL];
    const r = GEAR_LEVER.length - GEAR_LEVER.gripLength / 2;
    const from = GEAR_ANGLES[NEUTRAL] / DEG;
    expect(lever.grab(1, leverHand(from, r))).toBe(true);
    const seen: number[] = [];
    for (let deg = from; deg <= GEAR_ANGLES[4] / DEG + 2; deg += 0.25) {
      lever.update(DT, [null, leverHand(deg, r)]);
      const gear = gearOfLever(lever.angle);
      if (gear !== NEUTRAL && seen[seen.length - 1] !== gear) seen.push(gear);
    }
    expect(seen).toEqual([1, 2, 3, 4]);
    lever.release(1);
    for (let i = 0; i < 90; i++) lever.update(DT, [null, null]);
    expect(lever.angle).toBeCloseTo(GEAR_ANGLES[4], 3);
    expect(gearOfLever(lever.angle)).toBe(4);
  });

  it('keeps the hand throttle where it is left, idle upright and full forwards', () => {
    const lever = new Lever(HAND_THROTTLE);
    expect(throttleOf(lever.angle)).toBe(0);
    lever.angle = 30 * DEG;
    for (let i = 0; i < 90; i++) lever.update(DT, [null, null]);
    expect(lever.angle).toBeCloseTo(30 * DEG, 6);
    expect(throttleOf(lever.angle)).toBeCloseTo(0.75, 6);
    expect(throttleOf(HAND_THROTTLE.max)).toBe(1);
    expect(throttleAngle(0.75)).toBeCloseTo(30 * DEG, 6);
    expect(throttleAngle(2)).toBe(HAND_THROTTLE.max);
  });

  it('raises the idle with the hand throttle', () => {
    const idle = createTankDrive();
    const raised = createTankDrive();
    const c = createControls();
    const t = { ...createControls(), throttle: 1 };
    for (let i = 0; i < 360; i++) {
      stepDrive(idle, c, DT);
      stepDrive(raised, t, DT);
    }
    expect(idle.rpm).toBeCloseTo(IDLE_RPM, 0);
    expect(raised.rpm).toBeGreaterThan(1500);
    expect(raised.speed).toBe(0);
  });
});

describe("the driver's gauges (F1.5)", () => {
  it('sweeps each needle from the bottom left to the bottom right, pinned at its ends', () => {
    for (const dial of DIALS) {
      expect(needleAngle(dial, dial.min)).toBeCloseTo(-135 * DEG, 6);
      expect(needleAngle(dial, dial.max)).toBeCloseTo(135 * DEG, 6);
      expect(needleAngle(dial, (dial.min + dial.max) / 2)).toBeCloseTo(0, 6);
      expect(needleAngle(dial, dial.max * 10)).toBeCloseTo(135 * DEG, 6);
      const mid = dial.min + 0.3 * (dial.max - dial.min);
      expect(dialValue(dial, needleAngle(dial, mid))).toBeCloseTo(mid, 6);
    }
  });

  it('covers what the tank can show on each dial', () => {
    const range = (id: string) => DIALS.find((d) => d.id === id)!;
    expect(range('speed').max).toBeGreaterThanOrEqual(35);
    expect(range('rpm').max).toBeGreaterThanOrEqual(MAX_RPM);
    expect(range('coolant').min).toBeLessThanOrEqual(COOLANT_START);
    expect(range('coolant').max).toBeGreaterThan(COOLANT_FULL);
    expect(range('oil').max).toBeGreaterThanOrEqual(oilPressure(MAX_RPM, COOLANT_START));
  });

  it('puts the instrument box in front of the driver, on the glacis between the tillers, clear of the hands', () => {
    const corners: Vec3[] = [];
    for (const sx of [-1, 1]) {
      for (const sy of [-1, 1]) {
        corners.push(panelToHull([(sx * (PANEL.width + 0.03)) / 2, (sy * (PANEL.height + 0.03)) / 2, 0], [0, 0, 0]));
      }
    }
    for (const c of corners) {
      // Its face in front of the glacis (its box's back may sink into it), under the slit.
      expect(c[2]).toBeGreaterThan(frontAt(c[1]) + 0.005);
      expect(c[1]).toBeLessThan(VISION_SLIT.y - VISION_SLIT.height / 2 - 0.1);
      // Between the tillers' handles with a fist's room (5 cm) either side, wherever they stand.
      for (const id of ['tillerLeft', 'tillerRight'] as const) {
        const { spec } = DRIVER_CONTROLS[id];
        for (const angle of [spec.min, 0, spec.max]) {
          expect(Math.abs(handleAt(id, angle)[0] - c[0]), `${id} at ${(angle / DEG).toFixed(0)}°`).toBeGreaterThan(0.05);
        }
      }
    }
    // In front: its middle within 15° of straight ahead, a glance down of 25° to 45°, half a metre or so away.
    const middle = panelToHull([0, 0, 0], [0, 0, 0]);
    expect(Math.abs(Math.atan2(middle[0] - EYE[0], EYE[2] - middle[2])) / DEG).toBeLessThan(15);
    const down = Math.atan2(EYE[1] - middle[1], EYE[2] - middle[2]) / DEG;
    expect(down).toBeGreaterThan(25);
    expect(down).toBeLessThan(45);
    const away = Math.hypot(middle[0] - EYE[0], middle[1] - EYE[1], middle[2] - EYE[2]);
    expect(away).toBeGreaterThan(0.45);
    expect(away).toBeLessThan(0.7);
    // Its face turned towards the eyes: the eyes are in front of it.
    const out = panelToHull([0, 0, 1], [0, 0, 0]);
    const normal = [out[0] - middle[0], out[1] - middle[1], out[2] - middle[2]];
    const toEye = [EYE[0] - middle[0], EYE[1] - middle[1], EYE[2] - middle[2]];
    const len = Math.hypot(...toEye);
    expect((normal[0] * toEye[0] + normal[1] * toEye[1] + normal[2] * toEye[2]) / len).toBeGreaterThan(0.9);
    const at: [number, number] = [0, 0];
    // Each dial, and the gear plate in the bottom row's third place, on the face and apart.
    const places: [number, number][] = [];
    for (let i = 0; i < DIALS.length + 1; i++) {
      dialCentre(i === DIALS.length ? GEAR_PLATE : i, at);
      expect(Math.abs(at[0]) + PANEL.dialRadius).toBeLessThan(PANEL.width / 2);
      expect(Math.abs(at[1]) + PANEL.dialRadius).toBeLessThan(PANEL.height / 2);
      for (const p of places) expect(Math.hypot(at[0] - p[0], at[1] - p[1])).toBeGreaterThan(2 * PANEL.dialRadius + 0.005);
      places.push([at[0], at[1]]);
    }
  });

  it("hangs the choke's T-handle on a plate of its own under the strip, clear of the switches and the hands on the levers (1 November 2026)", () => {
    const plate = CHOKE_PLATE;
    const choke = ENGINE_CONTROLS.choke;
    expect(choke.kind).toBe('pull');
    const bar = CHOKE_KNOB.bar!;
    // On its plate, under the housing, inside its width.
    expect(SWITCH_PANEL.y + plate.y + plate.height / 2).toBeLessThanOrEqual(PANEL_HOUSING.bottom + 1e-9);
    expect(Math.abs(plate.x) + plate.width / 2).toBeLessThanOrEqual(PANEL_HOUSING.width / 2);
    expect(Math.abs(choke.x - plate.x) + bar / 2).toBeLessThan(plate.width / 2);
    expect(choke.y! - CHOKE_KNOB.radius).toBeGreaterThan(plate.y - plate.height / 2);
    expect(plate.labelY).toBeLessThan(choke.y! - CHOKE_KNOB.radius);
    // 4 cm or more from every switch and button on the strip: a fist on it doesn't touch them.
    for (const id of ENGINE_CONTROL_IDS) {
      const c = ENGINE_CONTROLS[id];
      if (id === 'choke') continue;
      const dx = Math.max(0, Math.abs(c.x - choke.x) - bar / 2);
      expect(Math.hypot(dx, SWITCH_PANEL.capY - choke.y!), id).toBeGreaterThan(0.04);
    }
    // The plate's corners in front of the glacis.
    for (const sx of [-1, 1]) {
      for (const sy of [-1, 1]) {
        const c = panelToHull([plate.x + (sx * plate.width) / 2, SWITCH_PANEL.y + plate.y + (sy * plate.height) / 2, -0.056], [0, 0, 0]);
        expect(c[2]).toBeGreaterThan(frontAt(c[1]) + 0.005);
      }
    }
    // The bar's ends, in or out, a fist's room (6 cm) from the tillers' handles wherever they stand.
    for (const out of [0, CHOKE_KNOB.travel]) {
      for (const end of [-1, 1]) {
        const p = panelToHull([choke.x + (end * bar) / 2, SWITCH_PANEL.y + choke.y!, KNOB_PROUD + out + CHOKE_KNOB.depth / 2], [0, 0, 0]);
        for (const id of ['tillerLeft', 'tillerRight'] as const) {
          const { spec } = DRIVER_CONTROLS[id];
          for (const angle of [spec.min, 0, spec.max]) {
            const h = handleAt(id, angle);
            expect(Math.hypot(h[0] - p[0], h[1] - p[1], h[2] - p[2]), `${id} at ${(angle / DEG).toFixed(0)}°`).toBeGreaterThan(0.06);
          }
        }
      }
    }
  });

  it("draws the tillers with a Sherman's controls only braking: never forwards of upright (1 November 2026)", () => {
    expect(tillerAngle(1)).toBeCloseTo(DRIVER_TILLER.max);
    expect(tillerAngle(1, true)).toBe(DRIVER_TILLER.rest);
    expect(tillerAngle(-1, true)).toBeCloseTo(DRIVER_TILLER.min);
    expect(tillerAngle(-0.5, true)).toBeCloseTo(tillerAngle(-0.5));
  });

  it('can be read past the tillers and the gear lever from the seat', () => {
    // The sight line from the eye point to the bottom of each dial passes over every handle's top.
    const at: [number, number] = [0, 0];
    for (let i = 0; i < DIALS.length; i++) {
      dialCentre(i, at);
      const dial = panelToHull([at[0], at[1] - PANEL.dialRadius, 0], [0, 0, 0]);
      for (const id of DRIVER_CONTROL_IDS) {
        const { spec, pivot } = DRIVER_CONTROLS[id];
        for (const angle of [spec.min, 0, spec.max]) {
          const topZ = pivot[2] - spec.length * Math.sin(angle);
          const topY = pivot[1] + spec.length * Math.cos(angle);
          const t = (topZ - EYE[2]) / (dial[2] - EYE[2]);
          if (t <= 0 || t >= 1) continue;
          expect(EYE[1] + t * (dial[1] - EYE[1]), `${id} under dial ${i}`).toBeGreaterThan(topY + 0.03);
        }
      }
    }
  });

  it('warms the coolant from the air with the revs (F1.17), cools it stopped, and burns fuel, never running dry', () => {
    const s = createTankDrive();
    expect(s.coolant).toBe(COOLANT_START);
    expect(s.fuel).toBe(1);
    stepEngineGauges(s, 1);
    expect(s.coolant).toBeGreaterThan(COOLANT_START);
    expect(s.coolant).toBeLessThan(COOLANT_START + 2);
    // A couple of minutes at the warm-up's 1300 rpm takes it past warm (71 °C).
    s.rpm = 1300;
    for (let i = 0; i < 150; i++) stepEngineGauges(s, 1);
    expect(s.coolant).toBeGreaterThan(71);
    s.rpm = IDLE_RPM;
    for (let i = 0; i < 3600; i++) stepEngineGauges(s, 1);
    expect(s.coolant).toBeCloseTo(COOLANT_IDLE, 0);
    s.rpm = MAX_RPM;
    const before = s.fuel;
    for (let i = 0; i < 3600; i++) stepEngineGauges(s, 1);
    expect(s.coolant).toBeCloseTo(COOLANT_FULL, 0);
    expect(before - s.fuel).toBeCloseTo(0.5, 1);
    for (let i = 0; i < 36000; i++) stepEngineGauges(s, 1);
    expect(s.fuel).toBe(FUEL_RESERVE);
    // Stopped, it cools slowly towards the air and burns nothing.
    s.running = false;
    const hot = s.coolant;
    stepEngineGauges(s, 60);
    expect(s.coolant).toBeLessThan(hot);
    expect(s.coolant).toBeGreaterThan(hot - 10);
    expect(s.fuel).toBe(FUEL_RESERVE);
  });

  it('gives an oil pressure that rises with the revs', () => {
    expect(oilPressure(IDLE_RPM, COOLANT_IDLE)).toBeCloseTo(1.5, 6);
    expect(oilPressure(MAX_RPM, COOLANT_IDLE)).toBeCloseTo(5, 6);
    expect(oilPressure(MAX_RPM, COOLANT_FULL)).toBeLessThan(5);
  });
});

describe('the trip counter (docs/navigator.md)', () => {
  it('counts whole metres since it was zeroed, four figures, rolling over past 9999', () => {
    expect(tripFigures(tripMetres(1520.7, 1200))).toBe('0320');
    expect(tripFigures(tripMetres(100, 200))).toBe('0000');
    expect(tripMetres(12345.5, 0)).toBe(2345);
  });

  it('sits inside the speedometer, below its middle, where the needle never sweeps', () => {
    const speed = DIALS.find((d) => d.id === 'speed')!;
    const r = PANEL.dialRadius;
    const top = TRIP_COUNTER.y + TRIP_COUNTER.height / 2;
    const bottom = TRIP_COUNTER.y - TRIP_COUNTER.height / 2;
    const half = TRIP_COUNTER.width / 2;
    // Every corner inside the dial's rim.
    for (const [x, y] of [
      [-half, top],
      [half, top],
      [-half, bottom],
      [half, bottom],
    ])
      expect(Math.hypot(x, y)).toBeLessThan(r * 0.9);
    // The needle (4 mm wide, from its hub to past the marks) at every reading misses the window by a margin.
    const needleHalf = 0.002;
    for (let v = speed.min; v <= speed.max; v += 0.5) {
      const a = needleAngle(speed, v);
      const dx = Math.sin(a);
      const dy = Math.cos(a);
      for (let d = 0; d <= r; d += 0.0005) {
        const x = dx * d;
        const y = dy * d;
        const inside = x > -half - needleHalf && x < half + needleHalf && y > bottom - needleHalf && y < top + needleHalf;
        expect(inside, `needle at ${v} km/h, ${(d * 1000).toFixed(1)} mm out`).toBe(false);
      }
    }
  });
});

describe("the gauges' coloured bands (docs/gauge-zones.md)", () => {
  const dial = (id: string) => [...DIALS, VOLT_DIAL].find((d) => d.id === id)!;

  it('keeps every band inside its dial, lowest first and apart', () => {
    for (const d of [...DIALS, VOLT_DIAL]) {
      let last = d.min;
      for (const z of d.zones) {
        expect(z.from, `${d.id} ${z.kind}`).toBeGreaterThanOrEqual(last);
        expect(z.to, `${d.id} ${z.kind}`).toBeGreaterThan(z.from);
        expect(z.to, `${d.id} ${z.kind}`).toBeLessThanOrEqual(d.max);
        last = z.to;
      }
    }
    expect(dial('speed').zones).toHaveLength(0);
  });

  it('marks the revs: green where the automatic box keeps them, amber where it changes up, red from the governed top', () => {
    const rpm = dial('rpm');
    expect(zoneOf(rpm, IDLE_RPM)).toBeNull();
    expect(zoneOf(rpm, DOWN_RPM)).toBe('normal');
    expect(zoneOf(rpm, (DOWN_RPM + UP_RPM) / 2)).toBe('normal');
    expect(zoneOf(rpm, UP_RPM + 100)).toBe('caution');
    // The needle stops at the governor's top: on the red line.
    expect(zoneOf(rpm, MAX_RPM)).toBe('danger');
    expect(zoneOf(rpm, MAX_RPM - 1)).toBe('caution');
  });

  it("marks the coolant from the engine's own numbers: blue needs the choke, red only labouring in a low gear, nothing between (F3.7; John, 12 November 2026)", () => {
    const coolant = dial('coolant');
    expect(coolant.zones.map((z) => z.kind)).toEqual(['cold', 'danger']);
    expect(zoneOf(coolant, COOLANT_START)).toBe('cold');
    expect(zoneOf(coolant, CHOKE_COOLANT - 0.1)).toBe('cold');
    expect(zoneOf(coolant, CHOKE_COOLANT + 0.1)).toBeNull();
    expect(zoneOf(coolant, WARM_COOLANT)).toBeNull();
    expect(zoneOf(coolant, COOLANT_IDLE)).toBeNull();
    expect(zoneOf(coolant, COOLANT_FULL)).toBeNull();
    expect(zoneOf(coolant, OVERHEAT_COOLANT + 1)).toBe('danger');
    // Warmed from cold at a fast idle, then run flat out in neutral for hours: out of the blue, never into the red.
    const s = createTankDrive();
    const seen: (string | null)[] = [];
    s.rpm = 1300;
    for (let i = 0; i < 300; i++) {
      stepEngineGauges(s, 1);
      const z = zoneOf(coolant, s.coolant);
      if (seen.length === 0 || seen[seen.length - 1] !== z) seen.push(z);
    }
    expect(seen).toEqual(['cold', null]);
    s.rpm = MAX_RPM;
    for (let i = 0; i < 4 * 3600; i++) stepEngineGauges(s, 1);
    expect(s.coolant).toBeLessThan(OVERHEAT_COOLANT);
    expect(zoneOf(coolant, s.coolant)).toBeNull();
  });

  it("keeps a running engine's oil pressure in the green and puts a stopped one's in the red", () => {
    const oil = dial('oil');
    for (let rpm = IDLE_RPM; rpm <= MAX_RPM; rpm += 100) {
      for (const coolant of [COOLANT_START, COOLANT_IDLE, COOLANT_FULL]) {
        expect(zoneOf(oil, oilPressure(rpm, coolant)), `${rpm} rpm at ${coolant} °C`).toBe('normal');
      }
    }
    expect(zoneOf(oil, oilPressure(0, COOLANT_IDLE))).toBe('danger');
    expect(zoneOf(oil, oilPressure(IDLE_RPM * 0.3, COOLANT_FULL))).toBe('danger');
  });

  it('marks low fuel, which the reserve sits in', () => {
    const fuel = dial('fuel');
    expect(zoneOf(fuel, 1)).toBeNull();
    expect(zoneOf(fuel, 0.5)).toBeNull();
    expect(zoneOf(fuel, FUEL_RESERVE)).toBe('danger');
    expect(LOW_FUEL).toBeGreaterThan(FUEL_RESERVE);
  });

  it('shows the voltmeter amber on the battery, under it while cranking, green with the generator charging', () => {
    expect(zoneOf(VOLT_DIAL, volts({ power: true, running: false, cranking: false }))).toBe('caution');
    expect(BATTERY_VOLTS).toBeGreaterThan(VOLT_DIAL.zones[0].from);
    expect(zoneOf(VOLT_DIAL, volts({ power: true, running: false, cranking: true }))).toBeNull();
    expect(CRANK_VOLTS).toBeLessThan(VOLT_DIAL.zones[0].from);
    expect(zoneOf(VOLT_DIAL, volts({ power: true, running: true, cranking: false }))).toBe('normal');
    expect(zoneOf(VOLT_DIAL, RUNNING_VOLTS)).toBe('normal');
    expect(zoneOf(VOLT_DIAL, volts({ power: false, running: false, cranking: false }))).toBeNull();
  });
});

describe('the vision slit (F1.5)', () => {
  it("keeps its frame off the opening and its brow pad just out of the eyes' reach", () => {
    const f = SLIT_FRAME;
    expect(f.inset).toBeGreaterThan(0.008);
    // The furthest forwards the eyes go before the view fades (the head box): EYE_CLEARANCE from the pad's bottom edge.
    const eyes = EYE[2] - SEATS.driver.headBox[2];
    const padFace = VISION_SLIT.z + f.padDepth;
    const padBottom = VISION_SLIT.y + VISION_SLIT.height / 2 + f.padAbove;
    expect(Math.hypot(eyes - padFace, padBottom - EYE[1])).toBeGreaterThan(EYE_CLEARANCE);
    expect(eyes).toBeGreaterThan(padFace);
    // In the hood, 30 cm ahead (docs/interior.md): about 60° across from the seat, so the driver sees out
    // with their hands on the tillers, and 80° leant in.
    const across = (z: number) => (2 * Math.atan(VISION_SLIT.width / 2 / (z - VISION_SLIT.z))) / DEG;
    expect(EYE[2] - VISION_SLIT.z).toBeLessThan(0.32);
    expect(across(EYE[2])).toBeGreaterThan(55);
    expect(across(eyes)).toBeGreaterThan(75);
    // The pad's underside at the brow, above the eyes.
    expect(padBottom - EYE[1]).toBeGreaterThan(0.04);
    expect(padBottom - EYE[1]).toBeLessThan(0.12);
  });
});
