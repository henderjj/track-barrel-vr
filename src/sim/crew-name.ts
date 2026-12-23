/**
 * Crew names (docs/crew-names.md): the same two players always make the
 * same crew, and the crew gets a tank's name, painted-on style ("Cobra
 * King", "Lucky Lady"), whoever drives and whoever hosts.
 *
 * Each player has an id kept on their own device. A crew's key is the two
 * ids in sorted order, so it is the same on both pages; the name is picked
 * from the key by a hash. A player alone is a crew of one (their own name),
 * and the AI crewmate and the practice crewmate are partners of their own,
 * so "me with the AI" is a different crew from "me with a friend".
 *
 * Engine-free, and every word plain ASCII (HQ's fonts draw nothing else).
 *
 * NEVER reorder, remove or add words in FIRST_WORDS or SECOND_WORDS: a
 * crew's name is its key's hash taken modulo the lists' lengths, so any
 * change renames every crew. test/crew-name.test.ts pins some names.
 */

/** The AI crewmate in the headset page (F4.8), as a partner in a crew. */
export const AI_PARTNER = 'ai';
/** The practice crewmate's page on a PC (F1.13), as a partner in a crew. */
export const PRACTICE_PARTNER = 'practice';
/** How many hex digits a player's id has (48 bits). */
export const PLAYER_ID_DIGITS = 12;

/** A tank name's first word. Frozen: see the note at the top. */
export const FIRST_WORDS = [
  'Cobra',
  'Lucky',
  'Iron',
  'Thunder',
  'Desert',
  'Black',
  'Red',
  'Silver',
  'Steel',
  'Wild',
  'Mad',
  'Old',
  'Big',
  'Little',
  'Fighting',
  'Rolling',
  'Roaring',
  'Sweet',
  'Brave',
  'Bold',
  'Dusty',
  'Rusty',
  'Lone',
  'Ace',
  'Blue',
  'Crazy',
  'Flying',
  'Gallant',
  'Grim',
  'Happy',
  'Jolly',
  'Mighty',
  'Rebel',
  'Sandy',
  'Saucy',
  'Smoky',
  'Swift',
  'Ugly',
  'Hungry',
  'Lazy',
  'Merry',
  'Muddy',
  'Pistol',
  'Rough',
  'Salty',
  'Shady',
  'Tough',
  'Wicked',
] as const;

/** A tank name's second word. Frozen: see the note at the top. */
export const SECOND_WORDS = [
  'King',
  'Lady',
  'Belle',
  'Duke',
  'Queen',
  'Hammer',
  'Devil',
  'Eagle',
  'Wolf',
  'Bulldog',
  'Bess',
  'Kate',
  'Annie',
  'Joe',
  'Express',
  'Angel',
  'Baron',
  'Bandit',
  'Boots',
  'Brute',
  'Buster',
  'Charger',
  'Comet',
  'Cyclone',
  'Dragon',
  'Fox',
  'Ghost',
  'Giant',
  'Hornet',
  'Hound',
  'Jack',
  'Knight',
  'Lion',
  'Mary',
  'Maggie',
  'Molly',
  'Nell',
  'Outlaw',
  'Raider',
  'Rose',
  'Sally',
  'Spirit',
  'Stallion',
  'Terror',
  'Trooper',
  'Viper',
  'Warhorse',
  'Wildcat',
] as const;

/** Whether `id` is a player's id as newPlayerId() makes them. */
export function isPlayerId(id: unknown): id is string {
  return typeof id === 'string' && id.length === PLAYER_ID_DIGITS && /^[0-9a-f]+$/.test(id);
}

/** A new player id, from `random` (0 to 1, as Math.random). */
export function newPlayerId(random: () => number): string {
  let out = '';
  for (let i = 0; i < PLAYER_ID_DIGITS; i++) out += Math.min(15, Math.floor(random() * 16)).toString(16);
  return out;
}

/**
 * The crew of player `me` with `mate` (another player's id, AI_PARTNER,
 * PRACTICE_PARTNER, or '' alone): the same whichever of the two asks.
 */
export function crewKey(me: string, mate: string): string {
  if (mate === '' || mate === me) return me;
  return me < mate ? `${me}+${mate}` : `${mate}+${me}`;
}

/** 32-bit FNV-1a of `text` from `seed`, with a final mix so nearby keys land far apart. */
function hash(text: string, seed: number): number {
  let h = (0x811c9dc5 ^ seed) >>> 0;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b) >>> 0;
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35) >>> 0;
  h ^= h >>> 16;
  return h >>> 0;
}

/** The name of crew `key` (from crewKey), as "Cobra King". */
export function crewName(key: string): string {
  const first = FIRST_WORDS[hash(key, 0) % FIRST_WORDS.length];
  const second = SECOND_WORDS[hash(key, 0x9e3779b9) % SECOND_WORDS.length];
  return `${first} ${second}`;
}

/** Who a crew is, for the HQ strip and the field menu: "Cobra King (you alone)". */
export function crewWho(mate: string): string {
  if (mate === '') return 'you alone';
  if (mate === AI_PARTNER) return 'you and the AI crewmate';
  if (mate === PRACTICE_PARTNER) return 'you and the practice crewmate';
  return 'you and your crewmate';
}
