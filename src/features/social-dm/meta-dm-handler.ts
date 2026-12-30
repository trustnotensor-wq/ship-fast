import { parseMetaEvents, type DmEnv, type MetaEvent } from './meta-events'
import {
  FB_BASE,
  IG_BASE,
  fbPrivateReply,
  fbPublicReply,
  igFollowFirst,
  igLinkTemplate,
  igLinkText,
  igPrivateReply,
  igPublicReply,
  type GraphRequest,
} from './meta-requests'

export type DmDeps = { env: DmEnv; fetch?: typeof fetch }

const MAX_SEEN = 5000
const seen = new Set<string>()
const warned = new Set<string>()
// one bot DM per person per week: with every comment triggering, repeat
// commenters would otherwise get a DM each time — a spam signal to Meta
const COOLDOWN_MS = 7 * 24 * 60 * 60 * 1000
const lastDm = new Map<string, number>()

const coolingDown = (personKey: string, now = Date.now()): boolean => {
  const last = lastDm.get(personKey)
  if (last !== undefined && now - last < COOLDOWN_MS) return true
  lastDm.set(personKey, now)
  if (lastDm.size > MAX_SEEN)
    lastDm.delete(lastDm.keys().next().value as string)
  return false
}

/** Returns true the first time an id is seen; evicts oldest past the cap. */
const claim = (id: string): boolean => {
  if (seen.has(id)) return false
  seen.add(id)
  if (seen.size > MAX_SEEN) seen.delete(seen.values().next().value as string)
  return true
}

export const resetDmState = () => {
  seen.clear()
  warned.clear()
  lastDm.clear()
}

const warnOnce = (key: string, msg: string) => {
  if (warned.has(key)) return
  warned.add(key)
  console.warn(`[social-dm] ${msg}`)
}

type Api = { base: string; token: string; fetch: typeof fetch }

const call = async (
  api: Api,
  req: GraphRequest,
  label: string,
): Promise<boolean> => {
  try {
    const res = await api.fetch(`${api.base}${req.path}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${api.token}`,
      },
      body: JSON.stringify(req.body),
    })
    if (!res.ok) {
      console.error(
        `[social-dm] ${label} failed: ${res.status} ${(await res.text()).slice(0, 300)}`,
      )
      return false
    }
    return true
  } catch (error) {
    console.error(`[social-dm] ${label} threw`, error)
    return false
  }
}

const isFollower = async (api: Api, igsid: string): Promise<boolean> => {
  try {
    const res = await api.fetch(
      `${api.base}/${igsid}?fields=is_user_follow_business`,
      {
        headers: { Authorization: `Bearer ${api.token}` },
      },
    )
    if (!res.ok) {
      console.error(`[social-dm] follow check failed: ${res.status}`)
      return false
    }
    return (
      ((await res.json()) as { is_user_follow_business?: boolean })
        .is_user_follow_business === true
    )
  } catch (error) {
    console.error('[social-dm] follow check threw', error)
    return false
  }
}

const handleEvent = async (event: MetaEvent, env: DmEnv, f: typeof fetch) => {
  if (event.kind === 'fb-comment') {
    if (!env.FB_PAGE_ID || !env.FB_PAGE_TOKEN) {
      return warnOnce(
        'fb',
        'FB_PAGE_ID/FB_PAGE_TOKEN missing; Facebook actions skipped',
      )
    }
    const api = { base: FB_BASE, token: env.FB_PAGE_TOKEN, fetch: f }
    await call(api, fbPublicReply(event.id), 'fb public reply')
    await call(
      api,
      fbPrivateReply(env.FB_PAGE_ID, event.id),
      'fb private reply',
    )
    return
  }
  if (!env.IG_USER_ID || !env.IG_ACCESS_TOKEN) {
    return warnOnce(
      'ig',
      'IG_USER_ID/IG_ACCESS_TOKEN missing; Instagram actions skipped',
    )
  }
  const api = { base: IG_BASE, token: env.IG_ACCESS_TOKEN, fetch: f }
  if (event.kind === 'ig-comment') {
    await call(api, igPublicReply(event.id), 'ig public reply')
    await call(
      api,
      igPrivateReply(env.IG_USER_ID, event.id),
      'ig private reply',
    )
    return
  }
  if (await isFollower(api, event.fromId)) {
    const ok = await call(
      api,
      igLinkTemplate(env.IG_USER_ID, event.fromId),
      'ig link template',
    )
    if (!ok)
      await call(api, igLinkText(env.IG_USER_ID, event.fromId), 'ig link text')
  } else {
    await call(
      api,
      igFollowFirst(env.IG_USER_ID, event.fromId),
      'ig follow-first',
    )
  }
}

/** Process a verified webhook payload. Never throws. */
export const processMetaPayload = async (payload: unknown, deps: DmDeps) => {
  try {
    const f = deps.fetch ?? fetch
    for (const event of parseMetaEvents(payload, deps.env)) {
      if (!claim(`${event.kind}:${event.id}`)) continue
      if (
        event.kind !== 'ig-message' &&
        event.fromId &&
        coolingDown(`${event.kind}:${event.fromId}`)
      )
        continue
      await handleEvent(event, deps.env, f).catch((e) =>
        console.error('[social-dm] event failed', e),
      )
    }
  } catch (error) {
    console.error('[social-dm] payload failed', error)
  }
}
