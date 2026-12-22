import { DEFAULT_SETTINGS, SAVED_SETTINGS_KEY, type Settings, settings } from './settings.js';

/**
 * One choice in the in-game Settings menu (src/systems/game-menu-system.ts):
 * a setting that takes effect straight away, without reloading the page.
 * `key` is the setting's name in the URL and in the saved settings, which for
 * these is also its name in `Settings`.
 */
export interface LiveItem {
  key: Extract<keyof Settings, string>;
  label: string;
  options: readonly (readonly [value: string, label: string])[];
  /** The value in effect, as the URL would spell it. */
  current: (s: Settings) => string;
}

const onOff = (s: boolean) => (s ? '1' : '0');

/**
 * The in-game menu's settings, in the order shown, each a row of buttons
 * with one per choice. Each is applied by the system that owns it, listening
 * with `onSettingChange`. Adding one here needs a row for it in
 * public/ui/menu.uikitml (`row-<key>`, with up to four choices).
 */
export const LIVE_ITEMS: readonly LiveItem[] = [
  // Comfort (F1.14): shown in the menu's Comfort and stats section.
  {
    key: 'vignette',
    label: 'Vignette',
    options: [
      ['0', 'Off'],
      ['0.3', 'Light'],
      ['0.5', 'Normal'],
      ['0.8', 'Strong'],
    ],
    current: (s) => String(s.vignette),
  },
  {
    key: 'bumps',
    label: 'Bumps',
    options: [
      ['full', 'Full'],
      ['reduced', 'Reduced'],
    ],
    current: (s) => s.bumps,
  },
  // The AI crewmate in the other seat when playing alone (docs/ai-crewmate.md): in the You tab, under Seat.
  {
    key: 'aicrew',
    label: 'AI crewmate',
    options: [
      ['1', 'On'],
      ['0', 'Off'],
    ],
    current: (s) => onOff(s.aicrew),
  },
  // The drive (F1.16, F1.17): shown in the menu's Driving section.
  {
    key: 'gearbox',
    label: 'Gearbox',
    options: [
      ['auto', 'Automatic'],
      ['stick', 'Stick shift'],
      ['clutch', 'Clutch'],
    ],
    current: (s) => s.gearbox,
  },
  {
    key: 'engine',
    label: 'Engine start',
    options: [
      ['running', 'Running'],
      ['starter', 'Starter'],
      ['full', 'Full procedure'],
    ],
    current: (s) => s.engine,
  },
  {
    key: 'hud',
    label: 'Perf HUD (X)',
    options: [
      ['1', 'On'],
      ['0', 'Off'],
    ],
    current: (s) => onOff(s.hud),
  },
  {
    key: 'hz',
    label: 'Frame rate (Hz)',
    options: [
      ['72', '72'],
      ['80', '80'],
      ['90', '90'],
      ['120', '120'],
    ],
    current: (s) => String(s.hz),
  },
  // The cabin's look (src/sim/interior.ts): shown in the menu's Sound and view tab.
  {
    key: 'hatches',
    label: 'Open hatches',
    options: [
      ['both', 'Both'],
      ['driver', "Driver's"],
      ['gunner', "Gunner's"],
      ['none', 'None'],
    ],
    current: (s) => s.hatches,
  },
  {
    key: 'cabin',
    label: 'Cabin light',
    options: [
      ['0.25', 'Darker'],
      ['0.5', 'Normal'],
      ['1', 'Lighter'],
      ['2', 'Bright'],
    ],
    current: (s) => String(s.cabin),
  },
  {
    key: 'lamps',
    label: 'Dome lamps',
    options: [
      ['0', 'Off'],
      ['0.5', 'Dim'],
      ['1', 'Normal'],
      ['2', 'Bright'],
    ],
    current: (s) => String(s.lamps),
  },
  // The cabin's baked shading (docs/cabin-bake.md), on or off to compare.
  {
    key: 'bake',
    label: 'Baked shading',
    options: [
      ['1', 'On'],
      ['0', 'Off'],
    ],
    current: (s) => onOff(s.bake),
  },
  // The callout card in each seat (F2.6): also in the Sound and view tab.
  {
    key: 'card',
    label: 'Callout card',
    options: [
      ['1', 'On'],
      ['0', 'Off'],
    ],
    current: (s) => onOff(s.card),
  },
  // The sun and the blob shadows (docs/sun.md): in the Sound and view tab.
  {
    key: 'sun',
    label: 'Sun',
    options: [
      ['1', 'On'],
      ['0', 'Off'],
    ],
    current: (s) => onOff(s.sun),
  },
  {
    key: 'blobs',
    label: 'Ground shadows',
    options: [
      ['1', 'On'],
      ['0', 'Off'],
    ],
    current: (s) => onOff(s.blobs),
  },
  // The tone mapper and the battle effects (F6.2, docs/effects.md): in the Sound and view tab.
  {
    key: 'tone',
    label: 'Tone mapping',
    options: [
      ['off', 'Off'],
      ['neutral', 'Neutral'],
      ['filmic', 'Filmic'],
      ['agx', 'AgX'],
    ],
    current: (s) => s.tone,
  },
  {
    key: 'effects',
    label: 'Dust and smoke',
    options: [
      ['1', 'On'],
      ['0', 'Off'],
    ],
    current: (s) => onOff(s.effects),
  },
  // The hull direction mark in the gunner's sights (F2.4): in the Sights tab.
  {
    key: 'hullmark',
    label: 'Hull in sights',
    options: [
      ['1', 'On'],
      ['0', 'Off'],
    ],
    current: (s) => onOff(s.hullmark),
  },
  // How the commander's map orders are measured (docs/navigator.md): in the Tank tab's Commander section.
  {
    key: 'mapnav',
    label: 'Map orders',
    options: [
      ['easy', 'Easy: 1 touch'],
      ['real', 'Realistic: 2 touches'],
    ],
    current: (s) => s.mapnav,
  },
  // The crew board (F6.5): news floats in front of the player too, as before the board.
  {
    key: 'popups',
    label: 'Pop-ups',
    options: [
      ['0', 'Off'],
      ['1', 'On'],
    ],
    current: (s) => onOff(s.popups),
  },
  {
    key: 'fog',
    label: 'Range fog',
    options: [
      ['1', 'On'],
      ['0', 'Off'],
    ],
    current: (s) => onOff(s.fog),
  },
  // What Y opens in the tank (docs/game-menu.md): in the Dev menu's Test rigs tab.
  {
    key: 'devmenu',
    label: 'Y opens',
    options: [
      ['0', 'Field menu'],
      ['1', 'Dev menu'],
    ],
    current: (s) => onOff(s.devmenu),
  },
  {
    key: 'foveation',
    label: 'Foveation',
    options: [
      ['0', 'Off'],
      ['0.5', 'Half'],
      ['1', 'Full'],
    ],
    current: (s) => String(s.foveation),
  },
];

/**
 * The volume sliders (src/sim/volume.ts, docs/volume.md), in the order the
 * Sound and view tab shows them: each a row in public/ui/menu.uikitml with
 * a track to touch or drag (`vol-<key>-track`, its fill `vol-<key>-fill`),
 * − and + buttons (`vol-<key>-down`, `-up`) and the level (`vol-<key>-value`).
 * Changed with `changeSetting` like the others; `options` is empty.
 */
export const VOLUME_ITEMS: readonly LiveItem[] = [
  { key: 'sound', label: 'Master', options: [], current: (s) => String(s.sound) },
  { key: 'enginevol', label: 'Engine', options: [], current: (s) => String(s.enginevol) },
  { key: 'effectsvol', label: 'Effects', options: [], current: (s) => String(s.effectsvol) },
  { key: 'commander', label: 'Commander', options: [], current: (s) => String(s.commander) },
];

/** Most choices a setting may offer: the buttons in a menu row. */
export const MAX_OPTIONS = 4;

/**
 * The saved settings query string with `key` set to `value`, or dropped when
 * `value` is the default, so a later change of default still reaches players
 * who never picked that setting.
 */
export function withSetting(saved: string, key: string, value: string, defaultValue: string): string {
  const params = new URLSearchParams(saved);
  if (value === defaultValue) {
    params.delete(key);
  } else {
    params.set(key, value);
  }
  return params.toString();
}

/** Turn `value`, as the URL spells it, into `key`'s type in `Settings`. */
function typed(key: keyof Settings, value: string): Settings[keyof Settings] {
  const d = DEFAULT_SETTINGS[key];
  if (typeof d === 'boolean') {
    return value === '1' || value === 'true' || value === 'on';
  }
  if (typeof d === 'number') {
    const n = Number(value);
    return Number.isFinite(n) ? n : d;
  }
  return value;
}

type Listener = (key: keyof Settings) => void;
const listeners = new Set<Listener>();

/** Call `listener` with the key whenever an in-game setting changes; returns the unsubscribe. */
export function onSettingChange(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/**
 * Change `item`'s setting to `value` (as the URL spells it) while playing:
 * update the settings everyone reads, keep the choice in this browser for
 * next time, and tell the systems that apply it.
 */
export function changeSetting(item: LiveItem, value: string): void {
  (settings as unknown as Record<string, unknown>)[item.key] = typed(item.key, value);
  try {
    const saved = localStorage.getItem(SAVED_SETTINGS_KEY) ?? '';
    const next = withSetting(saved, item.key, value, item.current(DEFAULT_SETTINGS));
    if (next) {
      localStorage.setItem(SAVED_SETTINGS_KEY, next);
    } else {
      localStorage.removeItem(SAVED_SETTINGS_KEY);
    }
  } catch {
    // Private browsing: the choice lasts for this visit only.
  }
  console.info(`[Settings] ${item.key} = ${value}`);
  for (const listener of listeners) {
    listener(item.key);
  }
}

/**
 * Tell the systems and the menu that `key`'s setting changed while playing
 * without the player choosing it in the menu (the hatches, moved by their
 * levers or by the crewmate): the settings everyone reads already hold the
 * new value, and it isn't kept for next time.
 */
export function announceSetting(key: keyof Settings): void {
  for (const listener of listeners) {
    listener(key);
  }
}
