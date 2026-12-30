/** FNV-1a 32-bit — stable across runtimes (Convex, Node, bun). */
export const hashString = (s: string): number => {
  let h = 0x811c9dc5
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return h >>> 0
}

/** mulberry32 PRNG seeded from a string — deterministic 0..1 stream. */
export const seededRandom = (seed: string): (() => number) => {
  let a = hashString(seed)
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/**
 * FNV-1a followed by murmur3's fmix32 avalanche. Plain FNV-1a's low bit is
 * just the parity of the input's low bits, so `% 2` / `% 4` of two related
 * strings (`id`, `id|suffix`) are correlated; use this for modulo buckets.
 */
export const mixedHash = (s: string): number => {
  let h = hashString(s)
  h ^= h >>> 16
  h = Math.imul(h, 0x85ebca6b)
  h ^= h >>> 13
  h = Math.imul(h, 0xc2b2ae35)
  h ^= h >>> 16
  return h >>> 0
}
