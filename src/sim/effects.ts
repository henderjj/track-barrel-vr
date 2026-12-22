/**
 * Battle effects (F6.2, docs/effects.md): the dust the tracks throw up, the
 * smoke and dust a gun's blast makes, and what a shell does where it lands:
 * dirt and clods from the ground, sparks and smoke off armour, fire and
 * black smoke from HE, spray from water. Engine-free: the numbers and the
 * puffs' own motion, which EffectsSystem draws as one instanced mesh of
 * low-poly balls (one draw call).
 *
 * A puff is a ball that grows, drifts, slows and thins away. It is never a
 * camera-facing sprite (the house rule): a real ball, faded at its rim and
 * thinned as it ages by the headset's own anti-aliasing samples
 * (alpha-to-coverage), like the smoke screen's puffs (src/scene-assets/smoke.scene-asset.ts).
 *
 * Nothing here goes over the network: both pages see the same shots, the
 * same landings and the same tanks, and each lays its own puffs for them.
 * They are only looks: nothing hides behind them (the smoke screen does
 * that, src/sim/ammo.ts).
 */

import type { Surface } from './ground-surface.js';

/** What kind of puff: each its own colour, life, growth and motion (PUFFS). */
export type PuffKind = 'muzzle' | 'blast' | 'dust' | 'dirt' | 'clod' | 'spark' | 'fire' | 'smoke' | 'black' | 'spray';

/** How a kind of puff looks and moves. */
export interface PuffSpec {
  /** How long it lasts, s. */
  life: number;
  /** Its radius as it starts and as it ends, m. */
  size: readonly [number, number];
  /** How fast it loses its speed, per s (its speed falls by e each 1/drag s). */
  drag: number;
  /** Pulled down, m/s² (clods and spray fall; smoke doesn't). */
  gravity: number;
  /** Drifts up, m/s (hot smoke rises; dust hangs). */
  rise: number;
  /** How much of the wind it drifts with, 0 to 1. */
  wind: number;
  /** How solid it is at its thickest, 0 to 1. */
  density: number;
  /** How much it glows by its own light (fire and sparks), 0 to a few. */
  glow: number;
  /** Its colour, 0xrrggbb (sRGB). */
  color: number;
  /** Its height over its width: dust lies low, smoke is round. */
  squash: number;
}

/** Each kind's look and motion. */
export const PUFFS: Readonly<Record<PuffKind, PuffSpec>> = {
  // A gun's smoke: pale grey, shot out along the bore, slowing fast, drifting off on the wind.
  muzzle: { life: 2.4, size: [0.35, 1.9], drag: 3.2, gravity: 0, rise: 0.35, wind: 1, density: 0.8, glow: 0, color: 0xcfccc4, squash: 1 },
  // The dust the blast raises off dry ground under the muzzle, rolling out low.
  blast: { life: 2.6, size: [0.45, 1.9], drag: 2.4, gravity: 0, rise: 0.25, wind: 1, density: 0.6, glow: 0, color: 0xa89474, squash: 0.7 },
  // A track's dust: thrown up behind it, hanging and drifting downwind.
  dust: { life: 3.4, size: [0.55, 2.5], drag: 1.6, gravity: 0, rise: 0.22, wind: 1, density: 0.6, glow: 0, color: 0xa89474, squash: 0.75 },
  // Earth a shell throws up: a fountain of brown puffs, the fast ones highest, spreading as they hang.
  dirt: { life: 2.8, size: [0.35, 1.7], drag: 1.6, gravity: 4, rise: 0.3, wind: 0.8, density: 0.85, glow: 0, color: 0x6e5c44, squash: 1 },
  // Clods of earth: small, dark, thrown high and falling back.
  clod: { life: 1.3, size: [0.16, 0.12], drag: 0.4, gravity: 9.8, rise: 0, wind: 0, density: 1, glow: 0, color: 0x3e3224, squash: 1 },
  // Sparks off armour: tiny, bright, gone in a blink.
  spark: { life: 0.22, size: [0.09, 0.04], drag: 2, gravity: 4, rise: 0, wind: 0, density: 1, glow: 4, color: 0xffd27a, squash: 1 },
  // A fireball: HE's burst and a gun's flash.
  fire: { life: 0.32, size: [0.5, 1.5], drag: 4, gravity: 0, rise: 1, wind: 0, density: 1, glow: 2.5, color: 0xff9a3a, squash: 1 },
  // Grey smoke off a strike on armour.
  smoke: { life: 3.2, size: [0.4, 2.0], drag: 1.8, gravity: 0, rise: 0.8, wind: 1, density: 0.8, glow: 0, color: 0x6f6c68, squash: 1 },
  // HE's black smoke: big, rising, slow to go.
  black: { life: 6, size: [0.6, 2.8], drag: 1.4, gravity: 0, rise: 1.3, wind: 1, density: 0.9, glow: 0, color: 0x2c2a28, squash: 1 },
  // Water a shell throws up: white, thrown high and falling back.
  spray: { life: 1.5, size: [0.3, 1.1], drag: 0.8, gravity: 9.8, rise: 0, wind: 0.3, density: 0.85, glow: 0, color: 0xe6ecee, squash: 1.2 },
};

/** The puffs at once: the oldest gives way to a new one. 256 balls of 80 triangles each at most, one draw call. */
export const PUFF_MAX = 256;

/** The breeze the puffs drift on, m/s, world x and z: the smoke screen's (src/sim/ammo.ts, SMOKE). */
export const EFFECTS_WIND: readonly [number, number] = [0.8, 0.2];

/** How much dust each surface gives, 0 to 1: dry earth most, grass some, none off mud, water or steel. */
export const DUST_OF: Readonly<Record<Surface, number>> = {
  dirt: 1,
  gravel: 0.75,
  grass: 0.45,
  mud: 0,
  water: 0,
  steel: 0,
};

/** Each surface's dust colour, 0xrrggbb (sRGB). */
export const DUST_COLOR: Readonly<Record<Surface, number>> = {
  dirt: 0x9c8a6c,
  gravel: 0xa69f90,
  grass: 0x847b60,
  mud: 0x5a4a36,
  water: 0xe6ecee,
  steel: 0x8a8a86,
};

/** A track's dust: how many puffs a second at `full` m/s on dirt, from `min` m/s, and the most a second. */
export const TRACK_DUST = { perMetre: 0.55, min: 0.6, most: 4.5 } as const;

/** sRGB 0..1 to linear: the colour the renderer works in. */
export function srgbToLinear(c: number): number {
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

/**
 * The puffs: a ring of PUFF_MAX slots, each a puff's place, speed, age and
 * look, in plain typed arrays (no garbage as they move). A new puff takes
 * the slot after the last one's, so the oldest gives way first.
 */
export class Puffs {
  readonly x = new Float32Array(PUFF_MAX);
  readonly y = new Float32Array(PUFF_MAX);
  readonly z = new Float32Array(PUFF_MAX);
  readonly vx = new Float32Array(PUFF_MAX);
  readonly vy = new Float32Array(PUFF_MAX);
  readonly vz = new Float32Array(PUFF_MAX);
  readonly age = new Float32Array(PUFF_MAX);
  /** Its life, s; 0 for an empty slot. */
  readonly life = new Float32Array(PUFF_MAX);
  /** Its radius as it starts and ends, m. */
  readonly r0 = new Float32Array(PUFF_MAX);
  readonly r1 = new Float32Array(PUFF_MAX);
  readonly density = new Float32Array(PUFF_MAX);
  readonly glow = new Float32Array(PUFF_MAX);
  readonly drag = new Float32Array(PUFF_MAX);
  readonly gravity = new Float32Array(PUFF_MAX);
  readonly rise = new Float32Array(PUFF_MAX);
  readonly wind = new Float32Array(PUFF_MAX);
  readonly squash = new Float32Array(PUFF_MAX);
  /** Its colour, linear RGB. */
  readonly red = new Float32Array(PUFF_MAX);
  readonly green = new Float32Array(PUFF_MAX);
  readonly blue = new Float32Array(PUFF_MAX);
  /** Its own turn and grain, 0 to 1: no two puffs look alike. */
  readonly seed = new Float32Array(PUFF_MAX);
  /** Its kind, as PUFF_KINDS' index. */
  readonly kind = new Uint8Array(PUFF_MAX);
  /** The slot the next puff takes. */
  private next = 0;
  private state: number;
  /** Puffs laid since the start, by kind: for the tests. */
  readonly laid: Record<PuffKind, number> = {
    muzzle: 0,
    blast: 0,
    dust: 0,
    dirt: 0,
    clod: 0,
    spark: 0,
    fire: 0,
    smoke: 0,
    black: 0,
    spray: 0,
  };

  constructor(seed = 0x2f6e2b1) {
    this.state = seed >>> 0 || 1;
  }

  /** A number from 0 to 1 (xorshift: the same each run from the same seed). */
  random(): number {
    let s = this.state;
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    this.state = s >>> 0;
    return this.state / 4294967296;
  }

  /** A number from `a` to `b`. */
  between(a: number, b: number): number {
    return a + (b - a) * this.random();
  }

  /**
   * A new puff of `kind` at world (x, y, z) moving at (vx, vy, vz) m/s,
   * `scale` times its kind's size, in `color` (0xrrggbb sRGB) if given and
   * `density` times its kind's. Returns its slot.
   */
  lay(kind: PuffKind, x: number, y: number, z: number, vx: number, vy: number, vz: number, scale = 1, color = -1, density = 1): number {
    const spec = PUFFS[kind];
    const i = this.next;
    this.next = (i + 1) % PUFF_MAX;
    this.x[i] = x;
    this.y[i] = y;
    this.z[i] = z;
    this.vx[i] = vx;
    this.vy[i] = vy;
    this.vz[i] = vz;
    this.age[i] = 0;
    // A little longer or shorter each, so a cloud doesn't vanish all at once.
    this.life[i] = spec.life * this.between(0.8, 1.2);
    this.r0[i] = spec.size[0] * scale;
    this.r1[i] = spec.size[1] * scale * this.between(0.85, 1.15);
    this.density[i] = Math.min(1, spec.density * density);
    this.glow[i] = spec.glow;
    this.drag[i] = spec.drag;
    this.gravity[i] = spec.gravity;
    this.rise[i] = spec.rise;
    this.wind[i] = spec.wind;
    this.squash[i] = spec.squash;
    const hex = color >= 0 ? color : spec.color;
    // Each a shade lighter or darker.
    const shade = this.between(0.9, 1.08);
    this.red[i] = srgbToLinear(((hex >> 16) & 255) / 255) * shade;
    this.green[i] = srgbToLinear(((hex >> 8) & 255) / 255) * shade;
    this.blue[i] = srgbToLinear((hex & 255) / 255) * shade;
    this.seed[i] = this.random();
    this.kind[i] = PUFF_KINDS.indexOf(kind);
    this.laid[kind]++;
    return i;
  }

  /** Move every puff on `dt` s: slowed by its drag, pulled by gravity, lifted, carried by the wind; a puff past its life empties its slot. */
  step(dt: number): void {
    if (dt <= 0) return;
    const windX = EFFECTS_WIND[0];
    const windZ = EFFECTS_WIND[1];
    for (let i = 0; i < PUFF_MAX; i++) {
      const life = this.life[i];
      if (life <= 0) continue;
      const age = this.age[i] + dt;
      if (age >= life) {
        this.life[i] = 0;
        continue;
      }
      this.age[i] = age;
      const keep = Math.exp(-this.drag[i] * dt);
      this.vx[i] *= keep;
      this.vy[i] = this.vy[i] * keep - this.gravity[i] * dt;
      this.vz[i] *= keep;
      const w = this.wind[i];
      this.x[i] += (this.vx[i] + windX * w) * dt;
      this.y[i] += (this.vy[i] + this.rise[i]) * dt;
      this.z[i] += (this.vz[i] + windZ * w) * dt;
    }
  }

  /** Whether slot `i` holds a puff. */
  alive(i: number): boolean {
    return this.life[i] > 0;
  }

  /** How many puffs there are now. */
  count(): number {
    let n = 0;
    for (let i = 0; i < PUFF_MAX; i++) if (this.life[i] > 0) n++;
    return n;
  }

  /** Puff `i`'s radius now, m: quick to grow at first, slower later. */
  radius(i: number): number {
    const f = this.life[i] > 0 ? this.age[i] / this.life[i] : 1;
    const g = 1 - (1 - f) * (1 - f);
    return this.r0[i] + (this.r1[i] - this.r0[i]) * g;
  }

  /** How solid puff `i` is now, 0 to 1: up at once, holding, then thinning away over its last two thirds. */
  fade(i: number): number {
    if (this.life[i] <= 0) return 0;
    const f = this.age[i] / this.life[i];
    const up = Math.min(1, f / 0.06);
    const thin = f < 0.35 ? 1 : 1 - smooth((f - 0.35) / 0.65);
    return this.density[i] * up * thin;
  }

  /** Every puff gone (a new map). */
  clear(): void {
    this.life.fill(0);
  }
}

/** The kinds in a fixed order, for Puffs.kind. */
export const PUFF_KINDS: readonly PuffKind[] = ['muzzle', 'blast', 'dust', 'dirt', 'clod', 'spark', 'fire', 'smoke', 'black', 'spray'];

function smooth(t: number): number {
  const c = Math.min(1, Math.max(0, t));
  return c * c * (3 - 2 * c);
}

/** Which gun fired: the crew's 75 mm, an AI Sherman's or panzer's, or an anti-tank gun (low on its trails). */
export type GunSize = 'tank' | 'gun';

/**
 * A gun fired from world point `from` along unit `dir`: its smoke shot out
 * in a cone round the bore (the bore itself left clear a few metres, so the
 * gunner still sees the shell's fall), a fireball at the muzzle if
 * `flash`, and the dust its blast raises off the ground under the muzzle
 * if the ground is dry and near (`groundY`, `surface`).
 */
export function gunBlast(
  p: Puffs,
  from: Readonly<[number, number, number]>,
  dir: Readonly<[number, number, number]>,
  groundY: number,
  surface: Surface,
  size: GunSize = 'tank',
  flash = false,
): void {
  const big = size === 'tank' ? 1 : 0.8;
  // Two ways across the bore.
  let ax = -dir[2];
  let az = dir[0];
  const across = Math.hypot(ax, az);
  if (across < 1e-6) {
    ax = 1;
    az = 0;
  } else {
    ax /= across;
    az /= across;
  }
  const bx = dir[1] * az;
  const by = dir[2] * ax - dir[0] * az;
  const bz = -dir[1] * ax;
  if (flash)
    p.lay('fire', from[0] + dir[0] * 0.4, from[1] + dir[1] * 0.4, from[2] + dir[2] * 0.4, dir[0] * 6, dir[1] * 6, dir[2] * 6, 0.7 * big);
  const n = 7;
  for (let k = 0; k < n; k++) {
    const turn = ((k + p.random() * 0.6) / n) * Math.PI * 2;
    const c = Math.cos(turn);
    const s = Math.sin(turn);
    const ox = ax * c + bx * s;
    const oy = by * s;
    const oz = az * c + bz * s;
    const ahead = p.between(0.2, 1.2);
    const out = p.between(0.25, 0.55);
    const speed = p.between(7, 13) * big;
    const spread = p.between(1.5, 3.5);
    p.lay(
      'muzzle',
      from[0] + dir[0] * ahead + ox * out,
      from[1] + dir[1] * ahead + oy * out,
      from[2] + dir[2] * ahead + oz * out,
      dir[0] * speed + ox * spread,
      dir[1] * speed + oy * spread,
      dir[2] * speed + oz * spread,
      big,
    );
  }
  const dust = DUST_OF[surface];
  const height = from[1] - groundY;
  if (dust <= 0 || height > 3.5) return;
  // The blast's dust under the muzzle, thrown out low along and across the bore.
  const fx = dir[0];
  const fz = dir[2];
  const flat = Math.hypot(fx, fz) || 1;
  for (let k = 0; k < 5; k++) {
    const turn = p.between(-1.2, 1.2);
    const c = Math.cos(turn);
    const s = Math.sin(turn);
    const wx = (fx * c - fz * s) / flat;
    const wz = (fz * c + fx * s) / flat;
    const speed = p.between(3, 7) * big;
    const at = p.between(0.3, 1.8);
    p.lay(
      'blast',
      from[0] + wx * at,
      groundY + 0.3,
      from[2] + wz * at,
      wx * speed,
      p.between(0.4, 1.2),
      wz * speed,
      big,
      DUST_COLOR[surface],
      dust + (1 - dust) * 0.4,
    );
  }
}

/** What a shell struck: the ground (or what stands on it), armour, or it was HE that burst. A smoke round's own screen is SmokeSystem's. */
export type StrikeKind = 'ground' | 'armour' | 'he' | 'smoke';

/** A shell landed at world point `at` on `surface`: dirt and clods, or spray off water; sparks and smoke off armour; HE's fire and black smoke besides. */
export function shellStrike(p: Puffs, at: Readonly<[number, number, number]>, kind: StrikeKind, surface: Surface): void {
  const [x, y, z] = at;
  const water = surface === 'water' && kind !== 'armour';
  if (kind === 'armour') {
    for (let k = 0; k < 7; k++) {
      const a = p.random() * Math.PI * 2;
      const up = p.between(-0.3, 1);
      const speed = p.between(5, 11);
      const flat = Math.sqrt(1 - Math.min(1, up * up));
      p.lay('spark', x, y, z, Math.cos(a) * flat * speed, up * speed, Math.sin(a) * flat * speed);
    }
    for (let k = 0; k < 4; k++) {
      p.lay(
        'smoke',
        x + p.between(-0.4, 0.4),
        y + p.between(0, 0.5),
        z + p.between(-0.4, 0.4),
        p.between(-0.8, 0.8),
        p.between(0.5, 2.5),
        p.between(-0.8, 0.8),
      );
    }
    return;
  }
  if (kind === 'he') {
    for (let k = 0; k < 3; k++) {
      p.lay(
        'fire',
        x + p.between(-0.4, 0.4),
        y + p.between(0.2, 0.8),
        z + p.between(-0.4, 0.4),
        p.between(-2, 2),
        p.between(1, 4),
        p.between(-2, 2),
      );
    }
    // A column of black smoke: puffs thrown up at different speeds, so they hang at different heights.
    for (let k = 0; k < 7; k++) {
      p.lay(
        'black',
        x + p.between(-1, 1),
        y + p.between(0.3, 1.2),
        z + p.between(-1, 1),
        p.between(-1.5, 1.5),
        p.between(1, 7),
        p.between(-1.5, 1.5),
      );
    }
  }
  const scale = kind === 'he' ? 1.3 : kind === 'smoke' ? 0.6 : 1;
  if (water) {
    for (let k = 0; k < 7; k++) {
      p.lay(
        'spray',
        x + p.between(-0.4, 0.4),
        y,
        z + p.between(-0.4, 0.4),
        p.between(-1.5, 1.5),
        p.between(5, 11) * scale,
        p.between(-1.5, 1.5),
        scale,
      );
    }
    return;
  }
  const dirtColor = surface === 'gravel' ? 0x7c7468 : -1;
  // A fountain of earth: each puff thrown up at its own speed, so they stand in a column that slumps and spreads.
  const dirt = kind === 'smoke' ? 3 : 8;
  for (let k = 0; k < dirt; k++) {
    p.lay(
      'dirt',
      x + p.between(-0.4, 0.4),
      y + p.between(0, 0.4),
      z + p.between(-0.4, 0.4),
      p.between(-1.2, 1.2),
      p.between(2, 11) * scale,
      p.between(-1.2, 1.2),
      scale * p.between(0.7, 1.2),
      dirtColor,
    );
  }
  const clods = kind === 'smoke' ? 2 : 7;
  for (let k = 0; k < clods; k++) {
    const a = p.random() * Math.PI * 2;
    const out = p.between(1, 3.5) * scale;
    p.lay('clod', x, y + 0.2, z, Math.cos(a) * out, p.between(4, 9) * scale, Math.sin(a) * out, p.between(0.7, 1.4));
  }
}

/** A tank's footprint for its dust: its tracks' middles either side (m), and how far behind and ahead of its middle its track ends are (m). */
export interface TrackFootprint {
  gauge: number;
  rear: number;
  front: number;
}

/** A tank's dust so far: what's owed to each track (puffs), and the surface under each (looked up now and then). */
export interface DustTrail {
  owed: [number, number];
  surface: [Surface, Surface];
}

export function createDustTrail(): DustTrail {
  return { owed: [0, 0], surface: ['grass', 'grass'] };
}

/** How many puffs a second a track moving at `speed` m/s throws up off `surface`. */
export function dustRate(speed: number, surface: Surface): number {
  const over = Math.abs(speed) - TRACK_DUST.min;
  if (over <= 0) return 0;
  return Math.min(TRACK_DUST.most, over * TRACK_DUST.perMetre * 2) * DUST_OF[surface];
}

/**
 * A tank at world (x, z), its tracks on the ground at `groundY`, facing
 * `heading` (forward is −z turned by it), moving at `speed` m/s and turning
 * at `yawRate` rad/s (positive left), for `dt` s: each track throws up dust
 * behind it by its own speed (so a tank turning on the spot raises dust
 * too) and the surface under it (`trail.surface`, the caller's to keep).
 */
export function trackDust(
  p: Puffs,
  trail: DustTrail,
  foot: TrackFootprint,
  x: number,
  groundY: number,
  z: number,
  heading: number,
  speed: number,
  yawRate: number,
  dt: number,
): void {
  if (dt <= 0) return;
  const fx = -Math.sin(heading);
  const fz = -Math.cos(heading);
  // Right is forward turned a quarter clockwise seen from above.
  const rx = -fz;
  const rz = fx;
  for (let side = 0; side < 2; side++) {
    const s = side === 0 ? -1 : 1;
    // Turning left (yawRate > 0), the right track runs faster.
    const v = speed + s * yawRate * foot.gauge;
    const rate = dustRate(v, trail.surface[side]);
    if (rate <= 0) {
      trail.owed[side] = 0;
      continue;
    }
    trail.owed[side] += rate * dt;
    const end = v >= 0 ? -foot.rear : foot.front;
    const back = v >= 0 ? -1 : 1;
    const fast = Math.min(Math.abs(v), 6);
    while (trail.owed[side] >= 1) {
      trail.owed[side] -= 1;
      const along = end + back * p.between(0, 0.6);
      const px = x + fx * along + rx * s * foot.gauge + rx * p.between(-0.25, 0.25);
      const pz = z + fz * along + rz * s * foot.gauge + rz * p.between(-0.25, 0.25);
      const out = fast * p.between(0.15, 0.35);
      p.lay(
        'dust',
        px,
        groundY + p.between(0.2, 0.45),
        pz,
        fx * back * out + p.between(-0.4, 0.4),
        p.between(0.3, 0.9),
        fz * back * out + p.between(-0.4, 0.4),
        0.8 + fast * 0.06,
        DUST_COLOR[trail.surface[side]],
      );
    }
  }
}
