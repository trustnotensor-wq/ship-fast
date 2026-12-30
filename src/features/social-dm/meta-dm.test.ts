import { createHmac } from 'node:crypto'
import { beforeEach, describe, expect, test } from 'bun:test'

import { processMetaPayload, resetDmState } from './meta-dm-handler'
import { resolveVerifyChallenge, verifyMetaSignature } from './meta-signature'

const env = {
  IG_USER_ID: 'ig-me',
  IG_ACCESS_TOKEN: 'igt',
  FB_PAGE_ID: 'fb-me',
  FB_PAGE_TOKEN: 'fbt',
}

type Call = { url: string; method: string; body: any }
const mockFetch = (followers = true, failTemplate = false) => {
  const calls: Call[] = []
  const fn = (async (url: string, init?: RequestInit) => {
    const body = init?.body ? JSON.parse(String(init.body)) : undefined
    calls.push({ url, method: init?.method ?? 'GET', body })
    if (url.includes('is_user_follow_business')) {
      return Response.json({ is_user_follow_business: followers })
    }
    if (failTemplate && body?.message?.attachment) {
      return new Response('nope', { status: 400 })
    }
    return Response.json({ ok: true })
  }) as unknown as typeof fetch
  return { calls, fn }
}

const igComment = (id: string, text: string, fromId = 'u1') => ({
  object: 'instagram',
  entry: [
    {
      changes: [
        { field: 'comments', value: { id, text, from: { id: fromId } } },
      ],
    },
  ],
})
const igMsg = (mid: string, text: string, sender = 'u1') => ({
  object: 'instagram',
  entry: [{ messaging: [{ sender: { id: sender }, message: { mid, text } }] }],
})
const fbComment = (id: string, message: string, fromId = 'u2') => ({
  object: 'page',
  entry: [
    {
      changes: [
        {
          field: 'feed',
          value: {
            item: 'comment',
            verb: 'add',
            comment_id: id,
            message,
            from: { id: fromId },
          },
        },
      ],
    },
  ],
})

beforeEach(resetDmState)

describe('verify', () => {
  test('GET challenge ok / 403 paths', () => {
    const p = (q: string) => new URLSearchParams(q)
    expect(
      resolveVerifyChallenge(
        p('hub.mode=subscribe&hub.verify_token=t&hub.challenge=42'),
        't',
      ),
    ).toBe('42')
    expect(
      resolveVerifyChallenge(
        p('hub.mode=subscribe&hub.verify_token=x&hub.challenge=42'),
        't',
      ),
    ).toBeNull()
    expect(
      resolveVerifyChallenge(
        p('hub.mode=subscribe&hub.verify_token=t&hub.challenge=42'),
        undefined,
      ),
    ).toBeNull()
    expect(
      resolveVerifyChallenge(p('hub.mode=other&hub.verify_token=t'), 't'),
    ).toBeNull()
  })
  test('signature good / bad / missing', () => {
    const raw = '{"a":1}'
    const sig = `sha256=${createHmac('sha256', 's').update(raw).digest('hex')}`
    expect(verifyMetaSignature(raw, sig, 's')).toBe(true)
    expect(verifyMetaSignature(raw, 'sha256=00', 's')).toBe(false)
    expect(verifyMetaSignature(raw + ' ', sig, 's')).toBe(false)
    expect(verifyMetaSignature(raw, null, 's')).toBe(false)
    expect(verifyMetaSignature(raw, sig, undefined)).toBe(false)
    expect(verifyMetaSignature(raw, sig, ['other', 's'])).toBe(true)
    expect(verifyMetaSignature(raw, sig, [undefined, 'other'])).toBe(false)
  })
})

describe('instagram', () => {
  test('comment -> public + private reply', async () => {
    const { calls, fn } = mockFetch()
    await processMetaPayload(igComment('c1', 'send me the SITE pls'), {
      env,
      fetch: fn,
    })
    expect(calls.map((c) => c.url)).toEqual([
      'https://graph.instagram.com/v21.0/c1/replies',
      'https://graph.instagram.com/v21.0/ig-me/messages',
    ])
    expect(calls[0]!.body).toEqual({ message: 'Check your DMs 📩' })
    expect(calls[1]!.body.recipient).toEqual({ comment_id: 'c1' })
    expect(calls[1]!.body.message.text).toContain('Reply LINK')
  })
  test('with DM_KEYWORD set, other comments are ignored; own account always ignored', async () => {
    const { calls, fn } = mockFetch()
    await processMetaPayload(igComment('c2', 'website'), {
      env: { ...env, DM_KEYWORD: 'SITE' },
      fetch: fn,
    })
    await processMetaPayload(igComment('c3', 'SITE', 'ig-me'), {
      env,
      fetch: fn,
    })
    expect(calls).toHaveLength(0)
  })
  test('default: any comment triggers', async () => {
    const { calls, fn } = mockFetch()
    await processMetaPayload(igComment('c9', 'love this 🔥'), {
      env,
      fetch: fn,
    })
    expect(calls).toHaveLength(2)
  })
  test('one DM per person per week, across comments', async () => {
    const { calls, fn } = mockFetch()
    await processMetaPayload(igComment('c10', 'nice', 'u7'), { env, fetch: fn })
    await processMetaPayload(igComment('c11', 'again', 'u7'), {
      env,
      fetch: fn,
    })
    await processMetaPayload(igComment('c12', 'hi', 'u8'), { env, fetch: fn })
    expect(calls).toHaveLength(4)
  })
  test('dedupe by comment id', async () => {
    const { calls, fn } = mockFetch()
    await processMetaPayload(igComment('c4', 'site'), { env, fetch: fn })
    await processMetaPayload(igComment('c4', 'site'), { env, fetch: fn })
    expect(calls).toHaveLength(2)
  })
  test('message, follower -> template button', async () => {
    const { calls, fn } = mockFetch(true)
    await processMetaPayload(igMsg('m1', 'LINK'), { env, fetch: fn })
    expect(calls[0]!.url).toBe(
      'https://graph.instagram.com/v21.0/u1?fields=is_user_follow_business',
    )
    const b = calls[1]!.body
    expect(b.recipient).toEqual({ id: 'u1' })
    expect(b.message.attachment.payload.template_type).toBe('generic')
    expect(b.message.attachment.payload.elements[0].buttons[0]).toEqual({
      type: 'web_url',
      url: 'https://ship-fast.ai/go/ig?via=dm',
      title: 'Get my link',
    })
  })
  test('template failure -> text fallback with url', async () => {
    const { calls, fn } = mockFetch(true, true)
    await processMetaPayload(igMsg('m2', 'link'), { env, fetch: fn })
    expect(calls).toHaveLength(3)
    expect(calls[2]!.body.message.text).toContain(
      'https://ship-fast.ai/go/ig?via=dm',
    )
  })
  test('message, non-follower -> follow text', async () => {
    const { calls, fn } = mockFetch(false)
    await processMetaPayload(igMsg('m3', 'site'), { env, fetch: fn })
    expect(calls).toHaveLength(2)
    expect(calls[1]!.body.message.text).toContain('Follow us first')
  })
  test('own message ignored', async () => {
    const { calls, fn } = mockFetch()
    await processMetaPayload(igMsg('m4', 'link', 'ig-me'), { env, fetch: fn })
    expect(calls).toHaveLength(0)
  })
})

describe('facebook', () => {
  test('comment -> public + button private reply', async () => {
    const { calls, fn } = mockFetch()
    await processMetaPayload(fbComment('f1', 'Site!'), { env, fetch: fn })
    expect(calls.map((c) => c.url)).toEqual([
      'https://graph.facebook.com/v21.0/f1/comments',
      'https://graph.facebook.com/v21.0/fb-me/messages',
    ])
    expect(calls[0]!.body).toEqual({ message: 'Check your inbox 📩' })
    expect(calls[1]!.body.recipient).toEqual({ comment_id: 'f1' })
    const p = calls[1]!.body.message.attachment.payload
    expect(p.template_type).toBe('button')
    expect(p.buttons[0].url).toBe('https://ship-fast.ai/go/fb?via=dm')
  })
  test('own page ignored', async () => {
    const { calls, fn } = mockFetch()
    await processMetaPayload(fbComment('f2', 'site', 'fb-me'), {
      env,
      fetch: fn,
    })
    expect(calls).toHaveLength(0)
  })
})

test('missing env -> no calls', async () => {
  const { calls, fn } = mockFetch()
  await processMetaPayload(igComment('x1', 'site'), { env: {}, fetch: fn })
  await processMetaPayload(fbComment('x2', 'site'), { env: {}, fetch: fn })
  expect(calls).toHaveLength(0)
})
