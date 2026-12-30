#!/usr/bin/env node
/**
 * Keep source maps — and every reference to them — out of what we serve.
 *
 * `vite build` runs with `sourcemap: 'hidden'`: it emits `.map` files
 * (sourcesContent included) into `.output/public` but writes no
 * `//# sourceMappingURL=…` comment into the chunks, so nothing served points
 * at a map (no DevTools 404s, no advertised paths) and the served files are
 * exactly what Nitro's asset manifest and precompressed `.br`/`.gz` describe.
 *
 * After the build this script moves every `.map` to `.output/sourcemaps` and
 * writes, next to it, a private copy of its chunk ending in the
 * `sourceMappingURL` comment. LogRocket pairs a minified chunk with its map
 * through that comment; CI uploads this private copy — chunks and maps
 * together (scripts/upload-sourcemaps.mjs) — so LogRocket never needs to
 * fetch anything public.
 *
 * The nitro asset manifest still lists the `.map` paths; its node reader
 * treats a missing file as a 404, so a guessed `.map` URL never leaks source.
 */
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  writeFileSync,
} from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const MAP_RE = /\.map(\.(gz|br|zst))?$/

/** Move every `.map*` file under `from` to the same relative path under `to`. */
export function moveSourcemaps(from, to) {
  if (!existsSync(from)) return 0
  let moved = 0
  for (const name of readdirSync(from, { recursive: true })) {
    if (!MAP_RE.test(String(name))) continue
    const dest = join(to, String(name))
    mkdirSync(dirname(dest), { recursive: true })
    renameSync(join(from, String(name)), dest)
    moved++
  }
  return moved
}

/**
 * For every `<chunk>.js.map` under `from`, write `<chunk>.js` plus its
 * `sourceMappingURL` comment to the same relative path under `to`. The served
 * chunk is left untouched.
 */
export function writePrivateMappedChunks(from, to) {
  if (!existsSync(from)) return 0
  let written = 0
  for (const name of readdirSync(from, { recursive: true })) {
    if (!String(name).endsWith('.js.map')) continue
    const chunk = String(name).slice(0, -'.map'.length)
    const chunkPath = join(from, chunk)
    if (!existsSync(chunkPath)) continue
    const source = readFileSync(chunkPath, 'utf8')
    const privateCopy = join(to, chunk)
    mkdirSync(dirname(privateCopy), { recursive: true })
    writeFileSync(
      privateCopy,
      `${source.replace(/\n?$/, '\n')}//# sourceMappingURL=${basename(String(name))}\n`,
    )
    written++
  }
  return written
}

export const PUBLIC_DIR = join(process.cwd(), '.output/public')
export const STASH_DIR = join(process.cwd(), '.output/sourcemaps')

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const chunks = writePrivateMappedChunks(PUBLIC_DIR, STASH_DIR)
  const moved = moveSourcemaps(PUBLIC_DIR, STASH_DIR)
  console.log(
    `[sourcemap-stash] moved ${moved} map(s) out of .output/public; kept ${chunks} private chunk copies for the LogRocket upload`,
  )
}
