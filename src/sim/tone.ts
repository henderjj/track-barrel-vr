/**
 * Tone mapping (F6.2, docs/effects.md#tone-mapping): how the renderer turns
 * the scene's light into the headset's colours. Engine-free: the choices and
 * their exposure, and the Khronos PBR Neutral curve itself so the tests can
 * check what it does to the cabin's dark colours and the sunlit faces.
 *
 * Until F6.2 the game drew with none: a colour past full white was cut off
 * flat, so a sunlit pale face, a flash or a fire lost its shape. A tone
 * mapper rolls those highlights off smoothly instead. Inside the cabin
 * nothing changes: its own light was tuned by eye without one. The choice
 * is in the Dev menu's Sound and view tab (`?tone=`), to compare in the
 * headset.
 */

/** The tone mappers to choose from: none (as before F6.2), Khronos PBR Neutral, ACES filmic, AgX. */
export const TONES = ['off', 'neutral', 'filmic', 'agx'] as const;
export type Tone = (typeof TONES)[number];

/** What the game draws with unless the player picks another. */
export const DEFAULT_TONE: Tone = 'filmic';

/** `raw` as a tone mapper, or `fallback` if it names none. */
export function parseTone(raw: string | null | undefined, fallback: Tone): Tone {
  return (TONES as readonly string[]).includes(raw ?? '') ? (raw as Tone) : fallback;
}

/**
 * Each tone mapper's exposure: the light is multiplied by it before the
 * curve. Chosen so the grass, the roads and the tanks outside read about as
 * bright as with none (the renders in docs/effects.md); Three's ACES
 * already brightens by 1/0.6 inside its curve. The cabin is drawn without
 * tone mapping whichever is chosen (src/scene-assets/cabin-light.ts).
 */
export const TONE_EXPOSURE: Readonly<Record<Tone, number>> = {
  off: 1,
  neutral: 1.1,
  filmic: 0.9,
  agx: 1,
};

/** Khronos PBR Neutral's start of compression and its desaturation (Three's NeutralToneMapping). */
const START = 0.8 - 0.04;
const DESATURATION = 0.15;

/**
 * Khronos PBR Neutral, as Three's shader does it (exposure already applied):
 * colours below about 0.76 keep their hue and nearly their value (a small
 * toe takes up to 0.04 off the darkest), brighter ones roll off smoothly
 * towards white instead of being cut off. Linear RGB in and out.
 */
export function neutralTone(rgb: readonly [number, number, number]): [number, number, number] {
  let [r, g, b] = rgb;
  const x = Math.min(r, g, b);
  const offset = x < 0.08 ? x - 6.25 * x * x : 0.04;
  r -= offset;
  g -= offset;
  b -= offset;
  const peak = Math.max(r, g, b);
  if (peak < START) return [r, g, b];
  const d = 1 - START;
  const newPeak = 1 - (d * d) / (peak + d - START);
  const k = newPeak / peak;
  r *= k;
  g *= k;
  b *= k;
  const mix = 1 - 1 / (DESATURATION * (peak - newPeak) + 1);
  return [r + (newPeak - r) * mix, g + (newPeak - g) * mix, b + (newPeak - b) * mix];
}
