/**
 * Lakebed HTML Binding Runtime (html-as-universal-IR, E2-3)
 *
 * Bridges Lakebed queries/mutations/auth onto DOM anchors inside the stored
 * self-contained HTML document. Bindings come from
 * `siteSpecJson.dataBindings`; targets are resolved against live DOM nodes
 * via `data-edit-id` (preferred) or structural selectors — never via
 *
 * IMPORTANT constraint: every exported function here is embedded VERBATIM
 * into the generated capsule (`client/binding-runtime.ts`) by the export
 * builder using `fn.toString()` (same pattern as the localization runtime).
 * Therefore:
 *   - no imports at module top level,
 *   - no references to module-scope constants inside function bodies
 *     (inline everything),
 *   - cross-function calls are fine because all functions land in one file.
 *
 * Anchor contract on the stored document (all optional, additive markers):
 *   data-lakebed-query="<queryName>"    node(s) that receive query results
 *   data-lakebed-field="<fieldName>"    text node filled from a row field
 *   data-lakebed-row                    bridge-rendered row marker (managed)
 *   data-lakebed-action="<mutation>"    form/button trigger for a mutation
 *   data-lakebed-arg-<name>="value"     static argument on a trigger
 *   data-auth-required                  visible only when authenticated
 *   data-auth-guest                     visible only when NOT authenticated
 */

export type LakebedBindingAnchor = {
  /** Preferred: exact match against the data-edit-id attribute. */
  editId?: string
  /** Fallback: structural CSS selector resolved against the document. */
  selector?: string
}

export type LakebedDataBinding = {
  /** Stable binding key from siteSpec.dataBindings (old componentId). */
  componentId?: string
  component?: string
  profiles?: string[]
  /** prop -> lakebed query name */
  queries?: Record<string, string>
  /** prop -> lakebed mutation name */
  mutations?: Record<string, string>
  seedTable?: string
  seedPath?: string
  anchor?: LakebedBindingAnchor
}

export type LakebedBindingManifest = {
  bindings: LakebedDataBinding[]
}

export type LakebedBridgeRuntimeValue = {
  /** query name -> current query result (null while loading) */
  queries?: Record<string, unknown>
  /** mutation name -> invoke(args) function */
  mutations?: Record<string, (args: Record<string, unknown>) => unknown>
  /** useAuth() value; shape-tolerant (isAuthenticated or user) */
  auth?: unknown
}

/** Resolve the anchored scope elements for one binding. */
export function resolveLakebedBindingScope(
  doc: Document,
  binding: LakebedDataBinding,
): Element[] {
  const anchor = binding.anchor ?? {}
  const escapeAttr = (value: string): string =>
    value.replaceAll('\\', '\\\\').replaceAll('"', '\\"')
  if (anchor.editId) {
    return Array.from(
      doc.querySelectorAll(`[data-edit-id="${escapeAttr(anchor.editId)}"]`),
    )
  }
  if (anchor.selector) {
    try {
      return Array.from(doc.querySelectorAll(anchor.selector))
    } catch {
      return []
    }
  }
  // Structural fallback: edit ids derived from generation carry stable
  // section-prefixed ids ("home_productgrid-1"); match the prefix.
  const componentId = binding.componentId ?? ''
  if (componentId) {
    return Array.from(
      doc.querySelectorAll(`[data-edit-id^="${escapeAttr(componentId)}"]`),
    )
  }
  return []
}

/**
 * Render one query result into target elements.
 * Arrays render as managed row elements; objects/scalars fill
 * [data-lakebed-field] nodes (fill mode) or fall back to textContent.
 */
export function renderLakebedQueryIntoTargets(
  targets: Element[],
  data: unknown,
): void {
  if (!data || targets.length === 0) return
  const rows: unknown[] = Array.isArray(data) ? data : [data]

  for (const target of targets) {
    // Drop rows rendered by a previous pass so re-apply never duplicates.
    for (const stale of Array.from(
      target.querySelectorAll('[data-lakebed-row]'),
    )) {
      stale.remove()
    }

    if (Array.isArray(data)) {
      const listTag =
        target.tagName === 'UL' || target.tagName === 'OL' ? 'li' : 'div'
      for (const row of rows) {
        const rowEl = createLakebedRowElement(target.ownerDocument, listTag)
        if (row !== null && typeof row === 'object') {
          for (const [field, value] of Object.entries(
            row as Record<string, unknown>,
          )) {
            if (typeof value === 'object' && value !== null) continue
            const fieldEl = target.ownerDocument.createElement('span')
            fieldEl.setAttribute('data-lakebed-field', field)
            fieldEl.textContent = String(value)
            rowEl.appendChild(fieldEl)
          }
        } else {
          rowEl.textContent = String(row)
        }
        target.appendChild(rowEl)
      }
      continue
    }

    // Non-array data: fill mode first, then scalar fallback.
    const record =
      typeof data === 'object'
        ? (data as Record<string, unknown>)
        : { value: data }
    const fieldNodes = target.querySelectorAll('[data-lakebed-field]')
    let filled = false
    for (const fieldNode of Array.from(fieldNodes)) {
      const fieldName = fieldNode.getAttribute('data-lakebed-field') ?? ''
      if (fieldName in record && record[fieldName] !== undefined) {
        fieldNode.textContent = String(record[fieldName])
        filled = true
      }
    }
    if (!filled) {
      target.textContent =
        typeof data === 'object' ? JSON.stringify(data) : String(data)
    }
  }
}

/** Create a managed row element owned by the bridge. */
export function createLakebedRowElement(
  ownerDoc: Document | null,
  tag: string,
): Element {
  const el = (ownerDoc ?? document).createElement(tag)
  el.setAttribute('data-lakebed-row', '')
  return el
}

/**
 * Attach submit/click triggers for one mutation name across the document.
 * Explicit [data-lakebed-action="<name>"] wins; forms get submit handlers,
 * everything else click handlers. Returns a dispose function.
 */
export function bindLakebedMutationTrigger(
  doc: Document,
  mutationName: string,
  invoke: (args: Record<string, unknown>) => unknown,
): () => void {
  const triggers = Array.from(
    doc.querySelectorAll(
      `[data-lakebed-action="${mutationName.replaceAll('"', '\\"')}"]`,
    ),
  )
  const cleanups: Array<() => void> = []

  for (const trigger of triggers) {
    const handler = (event: Event) => {
      if (event.type === 'submit') {
        event.preventDefault()
      }
      const args: Record<string, unknown> = {}
      for (const attr of Array.from(trigger.attributes)) {
        if (attr.name.startsWith('data-lakebed-arg-')) {
          args[attr.name.slice('data-lakebed-arg-'.length)] = attr.value
        }
      }
      if (trigger instanceof HTMLFormElement) {
        try {
          const formData = new FormData(trigger)
          formData.forEach((value, key) => {
            args[key] = value
          })
        } catch {
          // FormData unavailable — static args still apply.
        }
      }
      void Promise.resolve(invoke(args)).catch((error) => {
        console.error(
          `lakebed-binding: mutation "${mutationName}" failed`,
          error,
        )
      })
    }
    const eventType = trigger instanceof HTMLFormElement ? 'submit' : 'click'
    trigger.addEventListener(eventType, handler)
    cleanups.push(() => trigger.removeEventListener(eventType, handler))
  }

  return () => {
    for (const cleanup of cleanups) cleanup()
  }
}

/**
 * Toggle auth-gated visibility. Auth value is shape-tolerant:
 * isAuthenticated flag or a user object both count as signed in.
 */
export function applyLakebedAuthGating(
  doc: Document,
  authValue: unknown,
): void {
  const auth = authValue as
    | { isAuthenticated?: boolean; isLoading?: boolean; user?: unknown }
    | null
    | undefined
  if (auth === undefined || auth === null) return
  // Auth still resolving — leave gating untouched until it settles.
  if (auth.isLoading === true) return
  const authenticated = Boolean(auth.isAuthenticated ?? Boolean(auth.user))
  for (const el of Array.from(doc.querySelectorAll('[data-auth-required]'))) {
    ;(el as HTMLElement).hidden = !authenticated
  }
  for (const el of Array.from(doc.querySelectorAll('[data-auth-guest]'))) {
    ;(el as HTMLElement).hidden = authenticated
  }
}

/**
 * Orchestrator used by the generated capsule shell. Subscribes nothing
 * itself — the preact shell owns hooks and calls this on every change.
 * Returns a combined dispose for attached listeners.
 */
export function applyLakebedBindings(
  doc: Document,
  manifest: LakebedBindingManifest,
  runtime: LakebedBridgeRuntimeValue,
): () => void {
  const cleanups: Array<() => void> = []
  const bindings = manifest?.bindings ?? []

  for (const binding of bindings) {
    const scope = resolveLakebedBindingScope(doc, binding)
    for (const queryName of Object.values(binding.queries ?? {})) {
      const data = runtime?.queries?.[queryName]
      if (data === null || data === undefined) continue
      const targets = resolveLakebedQueryTargets(doc, scope, binding, queryName)
      renderLakebedQueryIntoTargets(targets, data)
    }
  }

  const seenMutations = new Set<string>()
  for (const binding of bindings) {
    for (const mutationName of Object.values(binding.mutations ?? {})) {
      if (seenMutations.has(mutationName)) continue
      seenMutations.add(mutationName)
      const invoke = runtime?.mutations?.[mutationName]
      if (typeof invoke !== 'function') continue
      const scope = resolveLakebedBindingScope(doc, binding)
      let triggers = Array.from(
        doc.querySelectorAll(
          `[data-lakebed-action="${mutationName.replaceAll('"', '\\"')}"]`,
        ),
      )
      if (triggers.length === 0) {
        triggers = resolveLakebedMutationFallbackTriggers(scope, binding)
      }
      for (const trigger of triggers) {
        trigger.setAttribute('data-lakebed-action', mutationName)
      }
      if (triggers.length > 0) {
        cleanups.push(bindLakebedMutationTrigger(doc, mutationName, invoke))
      }
    }
  }

  applyLakebedAuthGating(doc, runtime?.auth)

  return () => {
    for (const cleanup of cleanups) cleanup()
  }
}

/** Query target resolution: explicit markers first, then whole-scope fallback. */
export function resolveLakebedQueryTargets(
  doc: Document,
  scope: Element[],
  binding: LakebedDataBinding,
  queryName: string,
): Element[] {
  const marked: Element[] = []
  for (const el of Array.from(
    doc.querySelectorAll(
      `[data-lakebed-query="${queryName.replaceAll('"', '\\"')}"]`,
    ),
  )) {
    marked.push(el)
  }
  if (marked.length > 0) {
    // Prefer markers that sit inside this binding's scope when one exists.
    if (scope.length > 0) {
      const scoped = marked.filter((el) =>
        scope.some((s) => s === el || s.contains(el)),
      )
      if (scoped.length > 0) return scoped
    }
    return marked
  }
  if (Object.values(binding.queries ?? {}).length === 1 && scope.length > 0) {
    return [scope[0]]
  }
  return []
}

/** Deterministic fallback trigger search inside the binding scope. */
export function resolveLakebedMutationFallbackTriggers(
  scope: Element[],
  binding: LakebedDataBinding,
): Element[] {
  if (Object.values(binding.mutations ?? {}).length !== 1) return []
  for (const container of scope) {
    const form = container.querySelector('form')
    if (form) return [form]
    const button = container.querySelector('button')
    if (button) return [button]
  }
  return []
}
