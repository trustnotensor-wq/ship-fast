import { createHash } from 'node:crypto'
import { format } from 'vite-plus/fmt'

/**
 * Format options shared across all Ship Fast export artifacts.
 * Matches the repo's oxfmt (vp fmt) settings so exported code matches the
 * formatting users see in the source repository.
 */
export const EXPORT_FORMAT_OPTIONS = {
  printWidth: 90,
  semi: false,
  singleQuote: true,
  trailingComma: 'all' as const,
}

const FORMAT_OPTIONS_HASH_SALT = `oxfmt:${JSON.stringify(EXPORT_FORMAT_OPTIONS)}`

/**
 * Pluggable content-addressed cache for formatted file output. Formatting a
 * given (parser, options, raw content) tuple is a pure function, so callers
 * can persist hits across builds/sessions — an option or formatter change
 * alters every hash and naturally busts stale entries, no manual invalidation.
 */
export type FormatFileCache = {
  get: (hashes: string[]) => Promise<Record<string, string>>
  set: (entries: Array<{ hash: string; content: string }>) => Promise<void>
}

function formattable(path: string): boolean {
  // Vendored third-party dependency bundles (npm packages copied verbatim into the
  // export, e.g. client/vendor/tailwind-merge/dist/bundle-mjs.mjs) are not
  // human-edited source — they arrive already built/minified. Formatting one is
  // pointless (it's not meant to read nicely) and unsafe: a large pre-minified
  // bundle can stall the parser, and with dozens of vendored files queued behind
  // it that one file's stall serializes the entire export build and can blow
  // past the platform's action time limit. Exclude the whole vendor tree.
  if (path.includes('/vendor/')) return false
  if (path === 'client/lib/compiled-tailwind.ts') return false
  return /\.(ts|tsx|mts|cts|mjs|js|jsx|cjs|json|css|md|mdx|html)$/.test(path)
}

function formatCacheHash(ext: string, content: string): string {
  return createHash('sha256')
    .update(ext)
    .update(' ')
    .update(FORMAT_OPTIONS_HASH_SALT)
    .update(' ')
    .update(content)
    .digest('hex')
}

/**
 * Format every formattable file in an export bundle with the shared Ship Fast
 * oxfmt config. Files the formatter cannot parse (or any per-file failure)
 * fall back to their original content so a single bad file never breaks an export.
 *
 * When `cache` is supplied, each file's formatted output is looked up by a
 * hash of its raw content before running the formatter, and newly formatted output
 * is written back — so a rebuild where most files are byte-identical to the
 * last build (e.g. only the theme or logo changed) reformats only the files
 * that actually changed.
 */
export async function formatExportFiles(
  files: Record<string, string>,
  cache?: FormatFileCache,
): Promise<Record<string, string>> {
  const entries = Object.entries(files)
  const formattables = entries.map(([path]) => formattable(path))
  const hashes = entries.map(([path, content], index) =>
    formattables[index]
      ? formatCacheHash(path.slice(path.lastIndexOf('.')), content)
      : null,
  )

  const lookupHashes = cache
    ? hashes.filter((hash): hash is string => hash !== null)
    : []
  const cacheHits =
    lookupHashes.length > 0 && cache ? await cache.get(lookupHashes) : {}

  const newCacheEntries: Array<{ hash: string; content: string }> = []

  const formatted = await Promise.all(
    entries.map(async ([path, content], index) => {
      if (!formattables[index]) return [path, content] as const

      const hash = hashes[index]
      if (hash !== null && cacheHits[hash] !== undefined) {
        return [path, cacheHits[hash]] as const
      }

      try {
        const result = await format(path, content, EXPORT_FORMAT_OPTIONS)
        if (result.errors.length > 0) return [path, content] as const
        if (hash !== null) newCacheEntries.push({ hash, content: result.code })
        return [path, result.code] as const
      } catch {
        return [path, content] as const
      }
    }),
  )

  if (cache && newCacheEntries.length > 0) {
    await cache.set(newCacheEntries)
  }

  return Object.fromEntries(formatted)
}
