import { describe, expect, it } from 'vitest';
import {
  AI_PARTNER,
  crewKey,
  crewName,
  crewWho,
  FIRST_WORDS,
  isPlayerId,
  newPlayerId,
  PLAYER_ID_DIGITS,
  PRACTICE_PARTNER,
  SECOND_WORDS,
} from '../src/sim/crew-name.js';

const A = '0123456789ab';
const B = 'fedcba987654';

describe('crew names (docs/crew-names.md)', () => {
  it('makes player ids of 12 hex digits', () => {
    let x = 0;
    const id = newPlayerId(() => (x = (x + 0.37) % 1));
    expect(id).toHaveLength(PLAYER_ID_DIGITS);
    expect(isPlayerId(id)).toBe(true);
    expect(isPlayerId(newPlayerId(() => 0.999999))).toBe(true);
    expect(isPlayerId('XYZ')).toBe(false);
    expect(isPlayerId(42)).toBe(false);
    expect(isPlayerId('0123456789AB')).toBe(false);
  });

  it('gives the same crew whichever of the two asks', () => {
    expect(crewKey(A, B)).toBe(crewKey(B, A));
    expect(crewName(crewKey(A, B))).toBe(crewName(crewKey(B, A)));
    expect(crewKey(A, '')).toBe(A);
    expect(crewKey(A, A)).toBe(A);
  });

  it('makes alone, with the AI, with the practice crewmate and with a friend four crews', () => {
    const keys = [crewKey(A, ''), crewKey(A, AI_PARTNER), crewKey(A, PRACTICE_PARTNER), crewKey(A, B)];
    expect(new Set(keys).size).toBe(4);
    expect(crewWho('')).toBe('you alone');
    expect(crewWho(AI_PARTNER)).toBe('you and the AI crewmate');
    expect(crewWho(B)).toBe('you and your crewmate');
  });

  it('keeps every name it ever gave (the word lists are frozen)', () => {
    // A changed word list renames every crew on every headset: these must never change.
    expect(FIRST_WORDS.length).toBe(48);
    expect(SECOND_WORDS.length).toBe(48);
    expect(crewName(crewKey(A, B))).toBe('Merry Charger');
    expect(crewName(crewKey(A, ''))).toBe('Ugly Annie');
    expect(crewName(crewKey(A, AI_PARTNER))).toBe('Wild Rose');
    expect(crewName(crewKey(B, PRACTICE_PARTNER))).toBe('Fighting Express');
  });

  it('names crews in two plain ASCII words, spread over all the names', () => {
    const all = [...FIRST_WORDS, ...SECOND_WORDS];
    expect(new Set(all).size).toBe(all.length);
    for (const w of all) expect(w).toMatch(/^[A-Z][a-z]+$/);
    const seen = new Map<string, number>();
    const n = 20000;
    for (let i = 0; i < n; i++) {
      const name = crewName(crewKey(i.toString(16).padStart(12, '0'), (i * 7919).toString(16).padStart(12, '0')));
      expect(name).toMatch(/^[A-Za-z]+ [A-Za-z]+$/);
      seen.set(name, (seen.get(name) ?? 0) + 1);
    }
    const names = FIRST_WORDS.length * SECOND_WORDS.length;
    // Nearly every name used, and none far more than its share (n / names is about 9).
    expect(seen.size).toBeGreaterThan(names * 0.99);
    expect(Math.max(...seen.values())).toBeLessThan((4 * n) / names);
  });
});
