/**
 * Fingerprints for the map tests (test/map-hash.test.ts,
 * test/biathlon-map.test.ts): a value as text, numbers to the micrometre,
 * and a 53-bit hash of it, so a test can say a part of a map is exactly
 * what it was.
 */

/** cyrb53: a 53-bit string hash, as hex. */
export function hash(text: string): string {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 2654435761);
    h2 = Math.imul(h2 ^ c, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16);
}

/** A value as text, numbers to the micrometre (so -0 and 0 agree), object keys sorted, functions left out. */
export function text(v: unknown): string {
  if (typeof v === 'number') return Number.isFinite(v) ? String(Math.round(v * 1e6)) : String(v);
  if (typeof v === 'string') return JSON.stringify(v);
  if (typeof v === 'boolean' || v === null || v === undefined) return String(v);
  if (typeof v === 'function') return 'fn';
  if (Array.isArray(v) || ArrayBuffer.isView(v)) return `[${Array.from(v as ArrayLike<unknown>, text).join(',')}]`;
  if (typeof v === 'object') {
    // Plain data only: class instances (a Path) are hashed by their own fields.
    const o = v as Record<string, unknown>;
    return `{${Object.keys(o)
      .sort()
      .map((k) => `${k}:${text(o[k])}`)
      .join(',')}}`;
  }
  return String(v);
}

/** The hash of a value's text. */
export const of = (v: unknown): string => hash(text(v));
