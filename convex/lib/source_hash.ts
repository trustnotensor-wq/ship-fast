/**
 * Deterministic, synchronous content hash (cyrb53) for optimistic conflict
 * checks: an editor records the hash of the page source it read, and the
 * mutation refuses to write when the stored source no longer hashes the same.
 * Not a security primitive. Shared by the API server and Convex so both sides
 * compute the identical value.
 */
export const hashSource = (source: string): string => {
  let h1 = 0xdeadbeef
  let h2 = 0x41c6ce57
  for (let index = 0; index < source.length; index += 1) {
    const code = source.charCodeAt(index)
    h1 = Math.imul(h1 ^ code, 2654435761)
    h2 = Math.imul(h2 ^ code, 1597334677)
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507)
  h1 ^= Math.imul(h2 ^ (h2 >>> 13), 3266489909)
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507)
  h2 ^= Math.imul(h1 ^ (h1 >>> 13), 3266489909)
  const value = 4294967296 * (2097151 & h2) + (h1 >>> 0)
  return `${value.toString(36)}:${source.length.toString(36)}`
}
