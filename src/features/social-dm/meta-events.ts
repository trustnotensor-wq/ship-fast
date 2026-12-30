export type DmEnv = {
  DM_KEYWORD?: string
  IG_USER_ID?: string
  IG_ACCESS_TOKEN?: string
  FB_PAGE_ID?: string
  FB_PAGE_TOKEN?: string
}

export type MetaEvent =
  | { kind: 'ig-comment'; id: string; fromId: string; text: string }
  | { kind: 'ig-message'; id: string; fromId: string; text: string }
  | { kind: 'fb-comment'; id: string; fromId: string; text: string }

type Json = Record<string, any> | undefined

const str = (v: unknown): string => (typeof v === 'string' ? v : '')

const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/**
 * Which comments trigger the bot. DM_KEYWORD unset or `*` = every comment
 * (founder 2026-10-20: "send for all"); any other value = that whole word,
 * case-insensitive.
 */
export const matchesKeyword = (text: string, keyword?: string): boolean => {
  const k = keyword?.trim() || '*'
  return k === '*' || new RegExp(`\\b${escapeRegex(k)}\\b`, 'i').test(text)
}

export const matchesLinkReply = (text: string): boolean =>
  /\b(link|site)\b/i.test(text)

/** Flatten a Meta webhook payload into the events this bot cares about. */
export const parseMetaEvents = (payload: unknown, env: DmEnv): MetaEvent[] => {
  const body = payload as Json
  const out: MetaEvent[] = []
  for (const entry of (body?.entry as Json[] | undefined) ?? []) {
    if (body?.object === 'instagram') {
      for (const ch of (entry?.changes as Json[] | undefined) ?? []) {
        const v = ch?.value as Json
        if (ch?.field !== 'comments' || !v) continue
        const id = str(v.id)
        const fromId = str(v.from?.id)
        const text = str(v.text)
        if (!id || !matchesKeyword(text, env.DM_KEYWORD)) continue
        if (fromId && fromId === env.IG_USER_ID) continue
        out.push({ kind: 'ig-comment', id, fromId, text })
      }
      for (const m of (entry?.messaging as Json[] | undefined) ?? []) {
        const msg = m?.message as Json
        const id = str(msg?.mid)
        const fromId = str(m?.sender?.id)
        const text = str(msg?.text)
        if (!id || !fromId || msg?.is_echo) continue
        if (fromId === env.IG_USER_ID || !matchesLinkReply(text)) continue
        out.push({ kind: 'ig-message', id, fromId, text })
      }
    } else if (body?.object === 'page') {
      for (const ch of (entry?.changes as Json[] | undefined) ?? []) {
        const v = ch?.value as Json
        if (
          ch?.field !== 'feed' ||
          v?.item !== 'comment' ||
          v?.verb !== 'add'
        ) {
          continue
        }
        const id = str(v.comment_id)
        const fromId = str(v.from?.id)
        const text = str(v.message)
        if (!id || !matchesKeyword(text, env.DM_KEYWORD)) continue
        if (fromId && fromId === env.FB_PAGE_ID) continue
        out.push({ kind: 'fb-comment', id, fromId, text })
      }
    }
  }
  return out
}
