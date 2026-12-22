import { ACESFilmicToneMapping, AgXToneMapping, createSystem, NeutralToneMapping, NoToneMapping, type ToneMapping } from '@iwsdk/core';
import { settings } from '../settings.js';
import { type Tone, TONE_EXPOSURE } from '../sim/tone.js';

const MAPPERS: Readonly<Record<Tone, ToneMapping>> = {
  off: NoToneMapping,
  neutral: NeutralToneMapping,
  filmic: ACESFilmicToneMapping,
  agx: AgXToneMapping,
};

interface ToneDebug {
  state(): { tone: Tone; mapping: number; exposure: number };
}

/**
 * Tone mapping (F6.2, docs/effects.md#tone-mapping): sets the renderer's
 * tone mapper and exposure from the `tone` setting, and keeps them so (a
 * level loading puts back its own scene's, IWSDK's level environment).
 * Three applies it in every lit shader as it draws to the headset; the
 * sights' pictures are drawn without it and their lens applies it
 * (src/systems/scope-lens.ts), so they read the same as the eye's view.
 * The menus' panels and the boards' canvases aren't tone mapped
 * (`toneMapped: false`): their colours show as drawn.
 *
 * Changing the setting compiles every shader again (a short stutter): fine
 * for a comparison in the Dev menu, never done in play.
 */
export class ToneSystem extends createSystem({}) {
  init(): void {
    this.apply();
    (window as unknown as { __tone: ToneDebug }).__tone = {
      state: () => ({ tone: settings.tone, mapping: this.renderer.toneMapping, exposure: this.renderer.toneMappingExposure }),
    };
  }

  update(): void {
    this.apply();
  }

  private apply(): void {
    const mapping = MAPPERS[settings.tone];
    const exposure = TONE_EXPOSURE[settings.tone];
    if (this.renderer.toneMapping !== mapping) this.renderer.toneMapping = mapping;
    if (this.renderer.toneMappingExposure !== exposure) this.renderer.toneMappingExposure = exposure;
  }
}
