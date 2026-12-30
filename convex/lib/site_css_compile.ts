'use node'

/**
 * Compiles a generated page's Tailwind CSS the way the Tailwind Play CDN
 * (v3.4.17, the only Tailwind the pipeline serves) builds it in the browser:
 * the page's own `tailwind.config`, its `<style type="text/tailwindcss">`
 * blocks, Tailwind over the page markup, then Autoprefixer (the CDN runs it
 * too). Stored in `compiledSiteCss` and served inside the page's document so
 * it paints styled the moment its HTML arrives.
 *
 * Runs ONLY in the Convex Node runtime (`siteCssCompiler.compile`, scheduled
 * by the mutations that write page sources). Never import it from the app
 * server: a compile costs 50–250 ms CPU and Tailwind v3 holds tens of MB.
 * PostCSS and Autoprefixer are Convex `node.externalPackages`; Tailwind v3
 * (the `tailwindcss-v3` npm alias, which Convex cannot install by that name)
 * is bundled into the action. All load on first use.
 *
 * The only page code ever executed is the `tailwind.config = {...}` inline
 * script, in an empty `vm` context with a short timeout; the resulting config
 * is copied out as plain data inside that context. Anything that cannot be
 * reproduced exactly (config scripts that throw or carry functions, CDN
 * plugins, no Play CDN at all) is reported unsupported and the page keeps
 * the browser-compiled path.
 */

import type { AcceptedPlugin } from 'postcss'

import { TAILWIND_PLAY_CDN_SCRIPT } from './site_css'
import {
  TAILWIND_V3_PREFLIGHT_CSS,
  TAILWIND_V3_VERSION,
} from './tailwind_v3_preflight'

export type SiteCssCompileResult =
  | { ok: true; css: string; ms: number }
  | { ok: false; reason: string }

const INLINE_SCRIPT = /<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi
const SRC_ATTRIBUTE = /\ssrc\s*=/i
/**
 * Scripts that write the config: `tailwind.config = {...}`, a property of it
 * (`tailwind.config.blocklist = [...]`, appended by the pipeline), or
 * `Object.assign(tailwind.config, ...)`. Scripts that only read it (the
 * pipeline's runtime repairs) are not run.
 */
const TAILWIND_CONFIG_WRITE =
  /\btailwind\.config(?:\s*\.\s*[\w$]+|\s*\[[^\]]*\])*\s*(?:=(?!=)|[-+]=)|Object\.assign\(\s*(?:window\.)?tailwind\.config\b/
const OTHER_TAILWIND_GLOBAL = /\btailwind\.(?!config\b)[A-Za-z_$]/
const TAILWIND_STYLE =
  /<style\b[^>]*\btype\s*=\s*["']text\/tailwindcss["'][^>]*>([\s\S]*?)<\/style\s*>/gi

/** Longest a config script may run (generated configs take < 1 ms). */
const CONFIG_EVAL_TIMEOUT_MS = 50

/**
 * Runs inside the sandbox after the config script: copies `tailwind.config`
 * out as JSON, refusing functions (they would run later, outside the
 * timeout) and keeping RegExps (safelist patterns) as tagged data.
 */
const EXPORT_CONFIG = `(function () {
  function copy(value, depth) {
    if (depth > 32 || typeof value === 'function') throw new Error('unsupported');
    if (value instanceof RegExp) return { __sfRegExp: [value.source, value.flags] };
    if (Array.isArray(value)) return value.map(function (item) { return copy(item, depth + 1) });
    if (value && typeof value === 'object') {
      var out = {};
      var keys = Object.keys(value);
      for (var i = 0; i < keys.length; i++) out[keys[i]] = copy(value[keys[i]], depth + 1);
      return out;
    }
    return value;
  }
  var config = tailwind.config;
  return JSON.stringify(config && typeof config === 'object' ? copy(config, 0) : {});
})()`

const reviveConfig = (_key: string, value: unknown): unknown => {
  if (value && typeof value === 'object' && '__sfRegExp' in value) {
    const parts = value.__sfRegExp
    if (
      Array.isArray(parts) &&
      typeof parts[0] === 'string' &&
      typeof parts[1] === 'string'
    ) {
      return new RegExp(parts[0], parts[1])
    }
  }
  return value
}

type TailwindConfig = Record<string, unknown>

const isConfigObject = (value: unknown): value is TailwindConfig =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/**
 * The page's `corePlugins` with Tailwind's own preflight switched off, and
 * whether the page wanted preflight (default: yes). `null`: a `corePlugins`
 * shape Tailwind would not accept either.
 */
const withoutCorePreflight = (
  corePlugins: unknown,
): { corePlugins: unknown; preflight: boolean } | null => {
  if (corePlugins === undefined) {
    return { corePlugins: { preflight: false }, preflight: true }
  }
  if (Array.isArray(corePlugins)) {
    return {
      corePlugins: corePlugins.filter((name) => name !== 'preflight'),
      preflight: corePlugins.includes('preflight'),
    }
  }
  if (isConfigObject(corePlugins)) {
    return {
      corePlugins: { ...corePlugins, preflight: false },
      preflight: corePlugins.preflight !== false,
    }
  }
  return null
}

const readTailwindConfig = async (
  source: string,
): Promise<TailwindConfig | null> => {
  const vm = await import('node:vm')
  // The Play CDN's global, as config scripts see it in the served document
  // before the async CDN loads (see `injectPrecompiledTailwind`).
  const sandbox: Record<string, unknown> = { tailwind: { config: {} } }
  sandbox.window = sandbox
  const context = vm.createContext(sandbox, {
    codeGeneration: { strings: false, wasm: false },
  })
  let found = false
  for (const [, attributes = '', body = ''] of source.matchAll(INLINE_SCRIPT)) {
    if (SRC_ATTRIBUTE.test(attributes)) continue
    if (!TAILWIND_CONFIG_WRITE.test(body)) continue
    // `tailwind.defaultTheme`, `tailwind.plugin`, … only exist once the CDN
    // ran, which the served document no longer waits for.
    if (OTHER_TAILWIND_GLOBAL.test(body)) return null
    found = true
    try {
      vm.runInContext(body, context, { timeout: CONFIG_EVAL_TIMEOUT_MS })
    } catch {
      return null
    }
  }
  if (!found) return {}
  try {
    const json: unknown = vm.runInContext(EXPORT_CONFIG, context, {
      timeout: CONFIG_EVAL_TIMEOUT_MS,
    })
    if (typeof json !== 'string') return null
    const config: unknown = JSON.parse(json, reviveConfig)
    return isConfigObject(config) ? config : null
  } catch {
    return null
  }
}

/** Compile the Tailwind CSS of one stored generated page source. */
export const compileSiteCss = async (
  source: string,
): Promise<SiteCssCompileResult> => {
  const cdn = TAILWIND_PLAY_CDN_SCRIPT.exec(source)
  if (!cdn) return { ok: false, reason: 'no-play-cdn' }
  // `?plugins=forms,typography` loads plugins this compiler does not carry.
  if (cdn[2]) return { ok: false, reason: 'cdn-plugins' }

  const startedAt = performance.now()
  const config = await readTailwindConfig(source)
  if (config === null) return { ok: false, reason: 'config' }
  if (Array.isArray(config.plugins) && config.plugins.length > 0) {
    return { ok: false, reason: 'config-plugins' }
  }

  const extraCss = [...source.matchAll(TAILWIND_STYLE)]
    .map((match) => match[1] ?? '')
    .join('\n')
  const core = withoutCorePreflight(config.corePlugins)
  if (core === null) return { ok: false, reason: 'config-core-plugins' }

  const [postcss, tailwind, autoprefixer, sharedState] = await Promise.all([
    import('postcss'),
    import('tailwindcss-v3'),
    import('autoprefixer'),
    import('tailwindcss-v3/lib/lib/sharedState.js'),
  ])
  // Tailwind's preflight plugin reads its CSS from disk next to its module,
  // which is not there once Convex bundles Tailwind. The same rules and
  // license comment, added as the only user plugin: preflight is the only
  // core plugin that adds base rules, so they land in the same place.
  // (Tailwind's core plugin passes PostCSS nodes to `addBase` too.)
  const preflight = ({ addBase }: { addBase: (rules: unknown[]) => void }) => {
    addBase([
      postcss.default.comment({
        text: `! tailwindcss v${TAILWIND_V3_VERSION} | MIT License | https://tailwindcss.com`,
      }),
      ...postcss.default.parse(TAILWIND_V3_PREFLIGHT_CSS).nodes,
    ])
  }
  const pageConfig: TailwindConfig = {
    ...config,
    corePlugins: core.corePlugins,
    plugins: core.preflight ? [preflight] : [],
  }
  // Each typed on its own: comparing the plugins' union types inline
  // exceeds the type checker's depth.
  const tailwindPlugin: AcceptedPlugin = tailwind.default({
    ...pageConfig,
    // The page markup and its inline scripts: classes templated by the
    // page's JavaScript are found too.
    content: [{ raw: source, extension: 'html' }],
  })
  const prefixPlugin: AcceptedPlugin = autoprefixer.default({ remove: false })
  try {
    const result = await postcss
      .default([tailwindPlugin, prefixPlugin])
      .process(
        `@tailwind base;@tailwind components;@tailwind utilities;${extraCss}`,
        { from: undefined },
      )
    return {
      ok: true,
      css: result.css,
      ms: Math.round(performance.now() - startedAt),
    }
  } catch {
    return { ok: false, reason: 'compile' }
  } finally {
    // Tailwind keeps a context per distinct config for incremental rebuilds;
    // every page has its own config and is compiled once, so a warm Node
    // instance would otherwise grow with every page it compiled.
    // Named exports when Node loads the package; only `default` (the CJS
    // `exports`) once Convex bundles it into a split chunk.
    const caches =
      sharedState.contextMap === undefined ? sharedState.default : sharedState
    caches.contextMap?.clear()
    caches.configContextMap?.clear()
    caches.contextSourcesMap?.clear()
    caches.sourceHashMap?.clear()
  }
}
