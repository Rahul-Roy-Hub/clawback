// Small, portable, deterministic hashes (no node:crypto, so the engine also runs in a browser).

/** cyrb53: a fast 53-bit string hash. */
export function hash53(input: string, seed = 0): number {
  let h1 = 0xdeadbeef ^ seed;
  let h2 = 0x41c6ce57 ^ seed;
  for (let i = 0; i < input.length; i++) {
    const ch = input.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return 4294967296 * (2097151 & h2) + (h1 >>> 0);
}

export function hashId(input: string, length = 12, seed = 0): string {
  return hash53(input, seed).toString(36).padStart(length, "0").slice(-length);
}

/** A 5-character id starting with a letter, unique among `taken`. */
export function shortId(input: string, taken: Set<string>): string {
  for (let seed = 0; seed < 1000; seed++) {
    const raw = hash53(input, seed).toString(36).padStart(6, "0");
    const id = (String.fromCharCode(97 + (hash53(raw, 7) % 26)) + raw.slice(-4)).toLowerCase();
    if (!taken.has(id)) return id;
  }
  throw new Error("could not allocate a short id");
}
