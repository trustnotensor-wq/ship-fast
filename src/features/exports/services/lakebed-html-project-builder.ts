/**
 * Lakebed HTML Project Builder (html-as-universal-IR, E2-2)
 *
 * Builds a Lakebed capsule whose client surface renders the stored
 *
 * The stored blob is the single source of truth: theme vars, locale/dir,
 * translations, edits, and logo are all baked into the document at
 * generation time. This builder renders it verbatim.
 *
 * Module layout:
 *   server/index.ts    — Lakebed module (schema/queries/mutations from the
 *                        site spec's lakebed block; bare capsule otherwise)
 *   client/index.tsx   — preact runtime shell that swaps the deployed shell
 *                        document for the stored self-contained document
 *   client/document.ts — every stored page document, keyed by route
 *   index.html         — stored home HTML verbatim (dev server surface)
 *
 * Multi-page sites: the shell renders the page whose route matches
 * `location.pathname` (trailing slash stripped; unknown routes render home).
 * In-site links stay native navigations — the Lakebed runtime answers every
 * HTML GET outside its reserved paths with the client shell (see
 * `isClientShellRequest` in lakebed's dev server), so `/about` loads the shell
 * and the shell writes the `/about` document into a fresh window. Re-writing
 * a second document into the SAME window instead would re-run its classic
 * scripts against the previous page's globals: generator output declares
 * top-level `const`s (e.g. `const products = [...]`), which throw
 * "already declared" on the second visit and leave the page dead.
 *   README.md          — module readme
 *
 * Runs as pure string manipulation so it is safe inside Convex actions
 * (no DOM emulation, no happy-dom).
 */

import {
  applyLakebedAuthGating,
  applyLakebedBindings,
  bindLakebedMutationTrigger,
  createLakebedRowElement,
  renderLakebedQueryIntoTargets,
  resolveLakebedBindingScope,
  resolveLakebedMutationFallbackTriggers,
  resolveLakebedQueryTargets,
} from './lakebed-html-binding-runtime'
import { artifactSitePages } from './site-pages'
import type { StableSitePage } from './stable-artifact-contract'
import type {
  LakebedBindingManifest,
  LakebedDataBinding,
} from './lakebed-html-binding-runtime'

interface LakebedTableField {
  type: 'string' | 'boolean' | 'number'
  default?: unknown
}

interface LakebedTable {
  name: string
  fields: Record<string, LakebedTableField>
}

interface LakebedQuery {
  name: string
  table: string
}

interface LakebedMutation {
  name: string
  table: string
}

interface LakebedSpec {
  tables?: LakebedTable[]
  queries?: LakebedQuery[]
  mutations?: LakebedMutation[]
}

interface SiteSpecLakebed {
  lakebed?: LakebedSpec
  dataBindings?: Record<string, LakebedDataBinding>
  projectName?: string
  brand?: string
}

export type LakebedHtmlProjectArtifact = {
  /**
   * Stored self-contained rendered HTML document (the IR blob). Theme,
   * locale/translations, edits, and logo are already baked in at generation
   * time and are rendered verbatim — never rebaked here.
   */
  html: string
  /**
   * Every non-home page (route + complete HTML document), prepared exactly
   * like `html`. Absent or empty for a single-page site.
   */
  pages?: StableSitePage[]
  /** Session id, used only to derive a fallback project name. */
  sessionId?: string
  /** Site specification JSON string (project name + lakebed data spec). */
  siteSpecJson?: string
}

/** Cheap size valve so a pathological blob fails fast instead of blowing the action time limit during bundling. */
const MAX_STORED_HTML_CHARS = 10_000_000

export async function buildLakebedProjectFilesFromHtml(
  artifact: LakebedHtmlProjectArtifact,
): Promise<{ files: Record<string, string> }> {
  const html = artifact.html ?? ''
  if (!html.trim()) {
    throw new Error(
      'Lakebed HTML export requires a stored rendered HTML document in the artifact.',
    )
  }
  const pages = artifactSitePages({ html, pages: artifact.pages })
  const storedChars = pages.reduce((sum, page) => sum + page.html.length, 0)
  if (storedChars > MAX_STORED_HTML_CHARS) {
    throw new Error(
      `Stored rendered HTML is too large to deploy (${storedChars} chars, limit ${MAX_STORED_HTML_CHARS}).`,
    )
  }
  const emptyPage = pages.find((page) => !page.html.trim())
  if (emptyPage !== undefined) {
    throw new Error(
      `Lakebed HTML export page ${emptyPage.route} has no rendered HTML document.`,
    )
  }

  const siteSpec = parseSiteSpec(artifact.siteSpecJson)
  const projectName =
    siteSpec.projectName?.trim() ||
    siteSpec.brand?.trim() ||
    (artifact.sessionId
      ? `Ship Fast App (${artifact.sessionId.slice(0, 8)})`
      : 'Ship Fast App')

  // E2-3: derive DOM-anchored data bindings from siteSpec.dataBindings.
  // With no explicit bindings, fall back to a synthetic doc-wide binding over
  const manifest = collectBindingManifest(siteSpec)
  const hasBindings = manifest.bindings.length > 0

  const files: Record<string, string> = {}
  files['server/index.ts'] = buildServerIndex(
    projectName,
    siteSpec.lakebed ?? {},
  )
  files['client/document.ts'] = serializeStoredDocuments(pages)
  if (hasBindings) {
    files['client/bindings.ts'] = buildBindingsModule(manifest)
    files['client/binding-runtime.ts'] = buildBindingRuntimeModule()
  }
  files['client/index.tsx'] = buildClientShell({
    bridge: hasBindings,
    queryNames: manifestQueryNames(manifest),
    mutationNames: manifestMutationNames(manifest),
  })
  // Dev server surface: the stored document verbatim. Deployed sites get
  // Lakebed cloud's own shell HTML plus our client bundle (client/index.tsx),
  // which renders this same document.
  files['index.html'] = html
  files['README.md'] = buildReadme(projectName)

  return { files }
}

// ── Site spec parsing ───────────────────────────────────────────────────────

function parseSiteSpec(json: string | undefined): SiteSpecLakebed {
  if (!json || !json.trim()) return {}
  try {
    const parsed: unknown = JSON.parse(json)
    if (parsed !== null && typeof parsed === 'object') {
      return parsed as SiteSpecLakebed
    }
  } catch {
    // non-fatal — fall back to an empty spec
  }
  return {}
}

// ── Document serialization ──────────────────────────────────────────────────

const serializeJsString = (value: string): string =>
  JSON.stringify(value)
    .replaceAll('<', '\\u003c')
    .replaceAll('\u2028', '\\u2028')
    .replaceAll('\u2029', '\\u2029')

function serializeStoredDocuments(pages: StableSitePage[]): string {
  const entries = pages
    .map(
      (page) =>
        `  ${serializeJsString(page.route)}: ${serializeJsString(page.html)},`,
    )
    .join('\n')
  return (
    '// @ts-nocheck -- generated self-contained browser runtime\n' +
    '/** Every page of the site, keyed by canonical route ("/" is home). */\n' +
    `export const STORED_PAGES = {\n${entries}\n};\n\n` +
    '/** The stored document for a pathname; unknown routes render home. */\n' +
    'export function storedDocumentFor(pathname) {\n' +
    '  const route = String(pathname || "/").replace(/\\/+$/, "") || "/";\n' +
    '  return Object.prototype.hasOwnProperty.call(STORED_PAGES, route)\n' +
    '    ? STORED_PAGES[route]\n' +
    '    : STORED_PAGES["/"];\n' +
    '}\n'
  )
}

// ── Client shell ────────────────────────────────────────────────────────────

interface BridgeShellOptions {
  bridge: boolean
  /** Unique lakebed query names wired into the bridge shell. */
  queryNames?: string[]
  /** Unique lakebed mutation names wired into the bridge shell. */
  mutationNames?: string[]
}

const sanitizeBindingIdentifier = (name: string): string =>
  name.replaceAll(/[^A-Za-z0-9_$]/g, '_')

function buildClientShell(options: BridgeShellOptions): string {
  const queryNames = options.queryNames ?? []
  const mutationNames = options.mutationNames ?? []
  const queryHookLines = queryNames
    .map(
      (n) =>
        `    const q_${sanitizeBindingIdentifier(n)} = useQuery(${JSON.stringify(n)});`,
    )
    .join('\n')
  const mutationHookLines = mutationNames
    .map(
      (n) =>
        `    const m_${sanitizeBindingIdentifier(n)} = useMutation(${JSON.stringify(n)});`,
    )
    .join('\n')
  const queryKeys = queryNames
    .map((n) => `${JSON.stringify(n)}: q_${sanitizeBindingIdentifier(n)}`)
    .join(', ')
  const mutationKeys = mutationNames
    .map((n) => `${JSON.stringify(n)}: m_${sanitizeBindingIdentifier(n)}`)
    .join(', ')

  if (!options.bridge) {
    return `import { useEffect } from "preact/hooks";
import { storedDocumentFor } from "./document";

/**
 * Runtime shell: replaces the deployed shell document with the stored
 * self-contained HTML document for the current route, verbatim. The stored doc carries theme vars,
 * locale/direction, translations, edits, and logo — baked in at generation
 * time. document.write executes the document's inline scripts, preserving
 * the behavior the user previewed.
 */
export function App() {
  useEffect(() => {
    try {
      document.open();
      document.write(storedDocumentFor(window.location.pathname));
      document.close();
    } catch (error) {
      console.error("lakebed-html-shell: document swap failed", error);
    }
  }, []);
  return null;
}
`
  }

  // Bridge shell (E2-3): after the one-shot document swap (which destroys
  // the preact tree), remount a hidden bridge host INTO THE NEW DOCUMENT.
  // The Bridge component owns all lakebed hooks itself, so when query data
  // or auth state resolves or changes, preact re-renders it and its
  // deps-free effect re-applies bindings with FRESH hook values across the
  // full lifecycle: undefined -> loaded, loading -> authenticated,
  // authenticated -> guest. The visible page stays the stored document.
  return `import { useEffect } from "preact/hooks";
import { createElement, render } from "preact";
import { storedDocumentFor } from "./document";
import { LAKEBED_BINDING_MANIFEST } from "./bindings";
import { applyLakebedBindings } from "./binding-runtime";
import { useAuth, useMutation, useQuery } from "lakebed/client";

export function App() {
  useEffect(() => {
    try {
      document.open();
      document.write(storedDocumentFor(window.location.pathname));
      document.close();
    } catch (error) {
      console.error("lakebed-html-shell: document swap failed", error);
    }
    try {
      const host = document.createElement("div");
      host.setAttribute("data-ship-fast-binding-host", "");
      host.style.cssText = "display:none";
      document.body.appendChild(host);
      render(createElement(Bridge), host);
    } catch (error) {
      console.error("lakebed-html-shell: binding bridge failed to mount", error);
    }
  }, []);

  return null;
}

function Bridge() {
  const auth = useAuth();
${queryHookLines}
${mutationHookLines}

  const queries = { ${queryKeys} };
  const mutations = { ${mutationKeys} };

  // No deps array: disposes and re-applies after EVERY render of this
  // component, i.e. on every query/auth hook value transition.
  useEffect(() => {
    return applyLakebedBindings(document, LAKEBED_BINDING_MANIFEST, {
      queries,
      mutations,
      auth,
    });
  });

  return null;
}
`
}

// ── Binding manifest collection ─────────────────────────────────────────────

/** Collect DOM-anchored bindings from siteSpec.dataBindings. */
function collectBindingManifest(
  siteSpec: SiteSpecLakebed,
): LakebedBindingManifest {
  const entries = Object.entries(siteSpec.dataBindings ?? {})
  const bindings: LakebedDataBinding[] = []
  for (const [key, binding] of entries) {
    const hasWiring =
      Object.keys(binding.queries ?? {}).length > 0 ||
      Object.keys(binding.mutations ?? {}).length > 0
    if (!hasWiring && !binding.anchor) continue
    bindings.push({
      ...binding,
      componentId: binding.componentId ?? key,
    })
  }

  // Parity fallback (legacy builder): with no explicit bindings but a
  // generated document can target them via data-lakebed-query/action markers.
  if (bindings.length === 0) {
    const queries = Object.fromEntries(
      (siteSpec.lakebed?.queries ?? []).map((q) => [q.name, q.name]),
    )
    const mutations = Object.fromEntries(
      (siteSpec.lakebed?.mutations ?? []).map((m) => [m.name, m.name]),
    )
    if (Object.keys(queries).length > 0 || Object.keys(mutations).length > 0) {
      bindings.push({ componentId: 'lakebed-data', queries, mutations })
    }
  }

  return { bindings }
}

/** Unique lakebed query names across the manifest (shell hook order). */
function manifestQueryNames(manifest: LakebedBindingManifest): string[] {
  return [
    ...new Set(
      manifest.bindings.flatMap((b) => Object.values(b.queries ?? {})),
    ),
  ]
}

/** Unique lakebed mutation names across the manifest (shell hook order). */
function manifestMutationNames(manifest: LakebedBindingManifest): string[] {
  return [
    ...new Set(
      manifest.bindings.flatMap((b) => Object.values(b.mutations ?? {})),
    ),
  ]
}

/** client/bindings.ts — serialized manifest consumed by the bridge shell. */
function buildBindingsModule(manifest: LakebedBindingManifest): string {
  return (
    '// @ts-nocheck -- generated binding manifest\n' +
    'import type { LakebedBindingManifest } from "./binding-runtime";\n\n' +
    'export const LAKEBED_BINDING_MANIFEST = JSON.parse(\n' +
    `  ${serializeJsString(JSON.stringify(manifest))},\n` +
    ') as LakebedBindingManifest;\n'
  )
}

/** client/binding-runtime.ts — runtime functions embedded verbatim. */
function buildBindingRuntimeModule(): string {
  // Keep all functions in one generated file so cross-function references
  // resolve after embedding (same pattern as the localization runtime).
  const sources = [
    resolveLakebedBindingScope.toString(),
    renderLakebedQueryIntoTargets.toString(),
    createLakebedRowElement.toString(),
    bindLakebedMutationTrigger.toString(),
    applyLakebedAuthGating.toString(),
    resolveLakebedQueryTargets.toString(),
    resolveLakebedMutationFallbackTriggers.toString(),
    applyLakebedBindings.toString(),
  ]
  const types = `type LakebedBindingAnchor = { editId?: string; selector?: string };
type LakebedDataBinding = {
  componentId?: string;
  component?: string;
  profiles?: string[];
  queries?: Record<string, string>;
  mutations?: Record<string, string>;
  seedTable?: string;
  seedPath?: string;
  anchor?: LakebedBindingAnchor;
};
type LakebedBindingManifest = { bindings: LakebedDataBinding[] };
type LakebedBridgeRuntimeValue = {
  queries?: Record<string, unknown>;
  mutations?: Record<string, (args: Record<string, unknown>) => unknown>;
  auth?: unknown;
};
`
  return (
    '// @ts-nocheck -- generated browser runtime (embedded function sources)\n' +
    types +
    '\n' +
    sources.join('\n\n') +
    '\n\nexport {\n' +
    '  resolveLakebedBindingScope,\n' +
    '  renderLakebedQueryIntoTargets,\n' +
    '  createLakebedRowElement,\n' +
    '  bindLakebedMutationTrigger,\n' +
    '  applyLakebedAuthGating,\n' +
    '  resolveLakebedQueryTargets,\n' +
    '  resolveLakebedMutationFallbackTriggers,\n' +
    '  applyLakebedBindings,\n' +
    '};\n'
  )
}

// ── Server module generation ───────────────────────────────────────────────

function buildServerIndex(projectName: string, spec: LakebedSpec): string {
  const tables = spec.tables ?? []
  const queries = spec.queries ?? []
  const mutations = spec.mutations ?? []

  const schemaEntries = tables.map((table) => {
    const fields = Object.entries(table.fields)
      .map(([name, field]) => {
        // Anonymous deploys support string() and boolean() only.
        const fieldType = field.type === 'boolean' ? 'boolean()' : 'string()'
        const defaultPart =
          field.default !== undefined
            ? `.default(${JSON.stringify(field.default)})`
            : ''
        return `    ${name}: ${fieldType}${defaultPart}`
      })
      .join(',\n')
    return `  ${table.name}: table({\n${fields}\n  })`
  })

  const queryEntries = queries.map((q) => {
    return `  ${q.name}: query((ctx) =>
    ctx.db.${q.table}.orderBy("createdAt", "desc").all()
  )`
  })

  const mutationEntries = mutations.map((m) => {
    if (/^update|edit|set/i.test(m.name)) {
      return `  ${m.name}: mutation((ctx, id, patch) =>
    ctx.db.${m.table}.update(id, patch)
  )`
    }
    if (/^remove|delete|clear/i.test(m.name)) {
      return `  ${m.name}: mutation((ctx, id) =>
    ctx.db.${m.table}.delete(id)
  )`
    }
    return `  ${m.name}: mutation((ctx, data) =>
    ctx.db.${m.table}.insert(data)
  )`
  })

  const schemaStr =
    schemaEntries.length > 0
      ? `,\n  schema: {\n${schemaEntries.join(',\n')}\n  }`
      : ''
  const queriesStr =
    queryEntries.length > 0
      ? `,\n  queries: {\n${queryEntries.join(',\n')}\n  }`
      : ''
  const mutationsStr =
    mutationEntries.length > 0
      ? `,\n  mutations: {\n${mutationEntries.join(',\n')}\n  }`
      : ''

  // Inline lakebed/server stubs so Lakebed cloud doesn't need to resolve the
  return `// lakebed/server inlined — avoids npm package resolution at deploy time
function capsule(definition) { return definition; }
function query(handler) { return handler; }
function mutation(handler) { return handler; }
function table(fields) { return { kind: "table", fields }; }
function field(kind) { return { kind, defaultValue: undefined, default(value) { return { ...this, defaultValue: value }; } }; }
function string() { return field("string"); }
function boolean() { return field("boolean"); }

export default capsule({
  name: ${JSON.stringify(projectName)}${schemaStr}${queriesStr}${mutationsStr}
});
`
}

// ── README ──────────────────────────────────────────────────────────────────

function buildReadme(projectName: string): string {
  return `# ${projectName}

A Lakebed module whose UI is a self-contained HTML document generated by
Ship Fast (html-as-universal-IR). The document is rendered verbatim by the
client runtime shell.

## Development

\`\`\`bash
bunx lakebed dev
\`\`\`

## Deploy

\`\`\`bash
bunx lakebed deploy
\`\`\`

## Structure

- \`server/index.ts\` — Lakebed module (schema, queries, mutations)
- \`client/index.tsx\` — Preact runtime shell that renders the stored document
- \`client/document.ts\` — every stored self-contained page document, keyed by route
- \`index.html\` — the home document (dev server surface)
`
}
