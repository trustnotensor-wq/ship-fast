import {
  buildLocalDraftPageRequest,
  parseLocalDraftPageResponse,
  type LocalDraftPageRequestInput,
  type LocalDraftHost,
} from '@/features/generation/server/local-draft-page-contract'
import {
  localDraftSourceMessages,
  parseLocalDraftMessages,
  type LocalDraftMessages,
  parseLocalDraftPlan,
} from '@/features/generation/server/local-draft-artifact'
const fail = (message: string): never => {
  throw Error('Local draft localization: ' + message)
}
const requestedLanguage = (value: string | undefined): string =>
  value?.trim() || 'en'
const usesHostEnglish = (value: string | undefined): boolean => {
  const locale = requestedLanguage(value).toLowerCase()
  return locale === 'en' || locale === 'english' || locale.startsWith('en-')
}
const sourceMessages = (host: LocalDraftHost): LocalDraftMessages =>
  localDraftSourceMessages(
    parseLocalDraftPlan(
      JSON.stringify({
        ...host,
        fields: [
          {
            id: 'validation',
            label: 'Validation',
            type: 'text',
            required: false,
          },
        ],
      }),
    ),
  )
/** One existing page response also carries translated data; never another translation/model call. */
export const buildLocalizedLocalDraftPageRequest = (
  input: LocalDraftPageRequestInput & { preferredLanguage?: string },
) => {
  const base = buildLocalDraftPageRequest(input)
  if (!base) return undefined
  const english = usesHostEnglish(input.preferredLanguage),
    sources = sourceMessages(input.host),
    keys = Object.keys(sources)
  const messagesSchema = english
    ? { type: 'null' }
    : {
        type: 'object',
        properties: Object.fromEntries(
          keys.map((key) => [
            key,
            {
              type: 'string',
              minLength: 1,
              maxLength:
                key === 'heading' ? 160 : key === 'submitLabel' ? 80 : 1200,
            },
          ]),
        ),
        required: keys,
        additionalProperties: false,
      }
  const schema = base.responseFormat.json_schema.schema
  return {
    ...base,
    system:
      base.system +
      `\nLOCALIZATION: preferredLanguage is an explicit host preference, not a language inferred from the brief. Write page content and field labels/options in that language and set html lang appropriately. The response adds messages. ${english ? 'Return messages:null. The host supplies its English constants; do not rewrite them.' : 'Translate every runtimeMessageSources value into preferredLanguage, retaining exactly its meaning and its key. Preserve each literal {label} placeholder once. These messages include host heading/description/submitLabel and all local-only, validation, unsaved, saved, storage-failure, clear and restore states. Never change unsent into sent or failure into success. Return only bounded plain-text translations, not HTML, expressions or executable code.'} Host code owns which message is displayed and all behavior.`,
    user: JSON.stringify({
      ...JSON.parse(base.user),
      preferredLanguage: requestedLanguage(input.preferredLanguage),
      ...(english ? {} : { runtimeMessageSources: sources }),
    }),
    responseFormat: {
      ...base.responseFormat,
      json_schema: {
        ...base.responseFormat.json_schema,
        schema: {
          ...schema,
          properties: { ...schema.properties, messages: messagesSchema },
          required: [...schema.required, 'messages'],
        },
      },
    },
  }
}
export const parseLocalizedLocalDraftPageResponse = (
  source: string,
  host: LocalDraftHost,
  preferredLanguage?: string,
) => {
  if (typeof source !== 'string' || source.length > 330000)
    fail('response must be bounded JSON')
  let value: unknown
  try {
    value = JSON.parse(source)
  } catch {
    return fail('invalid JSON')
  }
  if (!value || typeof value !== 'object' || Array.isArray(value))
    return fail('expected object')
  const root = value as Record<string, unknown>
  if (
    Object.keys(root).some(
      (key) => !['document', 'draft', 'messages'].includes(key),
    ) ||
    !['document', 'draft', 'messages'].every((key) => Object.hasOwn(root, key))
  )
    fail('expected exactly document, draft, messages')
  const parsed = parseLocalDraftPageResponse(
    JSON.stringify({ document: root.document, draft: root.draft }),
    host,
  )
  if (usesHostEnglish(preferredLanguage) && root.messages !== null)
    fail('English messages must be null; host owns defaults')
  const messages = usesHostEnglish(preferredLanguage)
    ? localDraftSourceMessages(parsed.plan)
    : parseLocalDraftMessages(root.messages)
  return { ...parsed, messages }
}
