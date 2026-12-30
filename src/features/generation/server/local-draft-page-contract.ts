import { parseHTML } from 'linkedom'
import {
  resolveScopedPageIntent,
  type ScopedPageIntent,
} from '@/features/generation/server/scoped-page-intent'
import {
  parseLocalDraftPlan,
  type LocalDraftPlan,
} from '@/features/generation/server/local-draft-artifact'
export type LocalDraftHost = Omit<LocalDraftPlan, 'fields'>
export type LocalDraftScopeInput = {
  path: string
  routes: readonly string[]
  brief: string
}
export type LocalDraftPageRequestInput = LocalDraftScopeInput & {
  homepageSource: string
  mediaBlock: string
  host: LocalDraftHost
}
const fail = (message: string): never => {
  throw Error('Local draft page: ' + message)
}
const record = (
  value: unknown,
  keys: readonly string[],
): Record<string, unknown> => {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    return fail('expected object')
  const result = value as Record<string, unknown>
  if (
    Object.keys(result).some((key) => !keys.includes(key)) ||
    keys.some((key) => !Object.hasOwn(result, key))
  )
    fail('expected exactly ' + keys.join(', '))
  return result
}
/** English opt-in within an already explicit owned clause; never searches sibling/global prose. */
export const resolveOwnedLocalDraftIntent = (
  input: LocalDraftScopeInput,
): ScopedPageIntent | undefined => {
  const scope = resolveScopedPageIntent(input)
  if (
    scope.scope !== 'explicit' ||
    scope.mode !== 'document' ||
    !scope.pageBrief
  )
    return undefined
  const clause = scope.pageBrief
  if (!/\blocal[ -]draft(?:s|\s+controls)?\b/i.test(clause)) return undefined
  if (
    /\b(?:no|not|never|without|avoid|omit|don't|do not)\b[^.!?;\n]{0,60}\blocal[ -]drafts?\b/i.test(
      clause,
    )
  )
    return undefined
  return scope
}
/** Field parser and all form rendering remain owned by the existing local-draft artifact. */
export const parseLocalDraftPageResponse = (
  source: string,
  host: LocalDraftHost,
): { document: string; plan: LocalDraftPlan } => {
  if (typeof source !== 'string' || source.length > 300000)
    fail('response must be bounded JSON')
  let value: unknown
  try {
    value = JSON.parse(source)
  } catch {
    return fail('invalid JSON')
  }
  const root = record(value, ['document', 'draft']),
    draft = record(root.draft, ['fields'])
  if (
    typeof root.document !== 'string' ||
    !/^\s*<!doctype\s+html\b/i.test(root.document)
  )
    return fail('document must be standalone HTML')
  const document = parseHTML(root.document).document
  if (document.querySelectorAll('main').length !== 1)
    fail('document requires one main')
  const walker = document.createTreeWalker(document, 128),
    slots: Node[] = []
  let node: Node | null
  while ((node = walker.nextNode()))
    if (node.textContent?.trim() === 'SITE_LOCAL_DRAFT') slots.push(node)
  if (
    slots.length !== 1 ||
    !document.querySelector('main')!.contains(slots[0]!)
  )
    fail('document requires one actual local draft slot inside main')
  const plan = parseLocalDraftPlan(
    JSON.stringify({ ...host, fields: draft.fields }),
  )
  return { document: root.document, plan }
}
const object = (properties: Record<string, unknown>) => ({
  type: 'object',
  properties,
  required: Object.keys(properties),
  additionalProperties: false,
})
const text = (maxLength: number) => ({
  type: 'string',
  minLength: 1,
  maxLength,
})
const common = {
  id: { ...text(64), pattern: '^[a-zA-Z][a-zA-Z0-9_-]{0,63}$' },
  label: text(120),
  required: { type: 'boolean' },
}
const field = {
  anyOf: [
    object({
      ...common,
      type: {
        type: 'string',
        enum: ['text', 'email', 'number', 'date', 'textarea'],
      },
    }),
    object({
      ...common,
      type: { type: 'string', enum: ['select'] },
      options: { type: 'array', minItems: 1, maxItems: 40, items: text(120) },
    }),
  ],
}
export const LOCAL_DRAFT_PAGE_RESPONSE_FORMAT = {
  type: 'json_schema' as const,
  json_schema: {
    name: 'owned_local_draft_document',
    strict: true,
    schema: object({
      document: { type: 'string', minLength: 1, maxLength: 260000 },
      draft: object({
        fields: { type: 'array', minItems: 1, maxItems: 24, items: field },
      }),
    }),
  },
}
export const buildLocalDraftPageRequest = (
  input: LocalDraftPageRequestInput,
) => {
  const scope = resolveOwnedLocalDraftIntent(input)
  if (!scope) return undefined
  // Validate host identity/copy through existing parser without inventing model fields.
  parseLocalDraftPlan(
    JSON.stringify({
      ...input.host,
      fields: [
        {
          id: 'validation',
          label: 'Validation',
          type: 'text',
          required: false,
        },
      ],
    }),
  )
  return {
    system: `Return only JSON matching the supplied schema: document and draft.fields. This is one page model call. Write a complete standalone HTML document with exactly one real <!--SITE_LOCAL_DRAFT--> comment inside main in an ordinary div/section/article/aside block. The immediate parent of the slot must be a dedicated div/section/article/aside containing only that real comment and whitespace. The host inserts the full heading, description, form fields, actions and status there; put separate editorial content outside this placement wrapper.
OWNERSHIP: draft.fields describes the requested fields with stable unique IDs, visible labels, supported type, required boolean, and select options only for selects. Preserve every explicitly requested field. Where unspecified, choose only the fields needed by this page. Do not return form IDs, storage keys, form heading, description, action labels or runtime. The host owns those values and every save, restore, validation, clear and status behavior. Do not duplicate field lists or form copy in document prose.
DOCUMENT: own the surrounding editorial content, responsive composition, styles and exact shared navigation. Include no scripts, inline event attributes, form/input/select/textarea/button/dialog elements, iframe/object/embed/template/SVG/MathML, executable URLs, or script CDN. Use native links/details for non-form navigation. Do not write reserved sf-draft IDs or hide/style the owned form internals; inherit fonts/colors from the surrounding page. CSS must be self-contained; never reference a local or relative stylesheet. Optional external font stylesheets require absolute HTTPS URLs. When the host supplies SELECTED SITE TYPOGRAPHY with local font stacks, use those stacks verbatim; do not manufacture font stylesheet URLs from their family names. Every nonempty same-document fragment link must resolve to an authored ID or named anchor; do not invent #top without its target. Keep the slot visible and central to the page task.
SCOPE: ownedPage describes this page only. fullSiteBrief retains shared design, media, language and accessibility requirements; sibling page clauses are context, not content to reproduce. Match the selected homepage identity and supplied route manifest. Use only supplied media URLs and exact credit metadata. Reader-facing prose must not claim delivery, appointments, business replies, transactions or facts not supplied. Saving is an unsent local browser draft only.`,
    user: JSON.stringify({
      ownedPage: scope,
      fullSiteBrief: input.brief,
      routes: input.routes,
      homepageSource: input.homepageSource,
      media: input.mediaBlock,
      hostCopy: {
        heading: input.host.heading,
        description: input.host.description,
        submitLabel: input.host.submitLabel,
      },
    }),
    responseFormat: LOCAL_DRAFT_PAGE_RESPONSE_FORMAT,
  }
}
