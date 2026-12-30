import { describe, it, expect, vi, beforeEach, afterEach } from 'vite-plus/test'
import * as fs from 'node:fs/promises'
import * as path from 'node:path'
import * as os from 'node:os'
import { postVideoToSlack, postRenderErrorToSlack } from './slack-video-sender'

const CONFIG = { botToken: 'xoxb-test', channel: 'C123' }

type FetchCall = { url: string; body?: unknown }

function jsonResponse(body: unknown, ok = true) {
  return {
    ok,
    status: ok ? 200 : 500,
    json: async () => body,
    text: async () => JSON.stringify(body),
  } as Response
}

function installFetchMock(calls: FetchCall[]) {
  return vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input)
    calls.push({ url, body: init?.body ? tryParse(init.body) : undefined })
    if (url.includes('files.getUploadURLExternal')) {
      return jsonResponse({
        ok: true,
        upload_url: 'https://uploads.example.com/abc',
        file_id: 'F123',
      })
    }
    if (url.startsWith('https://uploads.example.com/')) {
      return jsonResponse({}, true)
    }
    if (url.includes('files.completeUploadExternal')) {
      return jsonResponse({
        ok: true,
        files: [
          {
            url_private: 'https://files.example.com/v.mp4',
            permalink: 'https://slack.example.com/p1',
          },
        ],
      })
    }
    if (url.includes('chat.postMessage')) {
      return jsonResponse({ ok: true, ts: '111.222' })
    }
    throw new Error(`Unexpected fetch: ${url}`)
  })
}

function tryParse(body: BodyInit): unknown {
  if (typeof body === 'string') {
    try {
      return JSON.parse(body)
    } catch {
      return body
    }
  }
  return body
}

describe('postVideoToSlack', () => {
  let videoPath: string
  const calls: FetchCall[] = []

  beforeEach(async () => {
    calls.length = 0
    videoPath = path.join(
      await fs.mkdtemp(path.join(os.tmpdir(), 'slack-video-')),
      'showcase.mp4',
    )
    await fs.writeFile(videoPath, Buffer.from('fake-mp4-bytes'))
    vi.stubGlobal('fetch', installFetchMock(calls))
  })

  afterEach(async () => {
    vi.unstubAllGlobals()
    await fs.rm(path.dirname(videoPath), { recursive: true, force: true })
  })

  it('posts caption + video as ONE message via initial_comment (no separate chat.postMessage)', async () => {
    const result = await postVideoToSlack(
      CONFIG,
      videoPath,
      '🏆 Best of Window — AI-picked showcase',
      'Best of Window — Acme',
    )

    expect(result.ok).toBe(true)

    const complete = calls.find((c) =>
      c.url.includes('files.completeUploadExternal'),
    )
    expect(complete).toBeDefined()
    expect(complete?.body).toMatchObject({
      channel_id: 'C123',
      initial_comment: '🏆 Best of Window — AI-picked showcase',
      files: [{ id: 'F123', title: 'Best of Window — Acme' }],
    })

    expect(calls.some((c) => c.url.includes('chat.postMessage'))).toBe(false)
  })

  it('keeps caption + thread_ts on the same file-share message when threaded', async () => {
    await postVideoToSlack(
      CONFIG,
      videoPath,
      '🎬 Showcase video',
      'Title',
      '999.888',
    )

    const complete = calls.find((c) =>
      c.url.includes('files.completeUploadExternal'),
    )
    expect(complete?.body).toMatchObject({
      thread_ts: '999.888',
      initial_comment: '🎬 Showcase video',
    })
    expect(calls.some((c) => c.url.includes('chat.postMessage'))).toBe(false)
  })

  it('omits initial_comment when the caption is blank', async () => {
    await postVideoToSlack(CONFIG, videoPath, '   ')

    const complete = calls.find((c) =>
      c.url.includes('files.completeUploadExternal'),
    )
    expect(complete?.body).not.toHaveProperty('initial_comment')
  })
})

describe('postRenderErrorToSlack', () => {
  const calls: FetchCall[] = []

  function installErrorFetchMock(historyMessages: unknown[]) {
    return vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input)
      calls.push({ url, body: init?.body ? tryParse(init.body) : undefined })
      if (url.includes('conversations.history')) {
        return jsonResponse({ ok: true, messages: historyMessages })
      }
      if (url.includes('chat.postMessage')) {
        return jsonResponse({ ok: true, ts: '555.666' })
      }
      throw new Error(`Unexpected fetch: ${url}`)
    })
  }

  beforeEach(() => {
    calls.length = 0
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('posts top-level when no recent render failure exists', async () => {
    vi.stubGlobal('fetch', installErrorFetchMock([]))
    await postRenderErrorToSlack(CONFIG, 'sess1', 'Page crashed!')

    const post = calls.find((c) => c.url.includes('chat.postMessage'))
    expect(post?.body).toMatchObject({
      channel: 'C123',
      text: '❌ Video render failed: Page crashed! (session sess1)',
    })
    expect(post?.body).not.toHaveProperty('thread_ts')
  })

  it('threads under a recent render failure instead of a second top-level post', async () => {
    const recentTs = String(Date.now() / 1000 - 60)
    vi.stubGlobal(
      'fetch',
      installErrorFetchMock([
        { ts: recentTs, text: '❌ Video render failed: Page crashed!' },
      ]),
    )
    await postRenderErrorToSlack(
      CONFIG,
      'sess2',
      'browserContext.close: Target closed',
    )

    const post = calls.find((c) => c.url.includes('chat.postMessage'))
    expect(post?.body).toMatchObject({ thread_ts: recentTs })
  })

  it('ignores render failures older than the dedup window', async () => {
    const staleTs = String(Date.now() / 1000 - 60 * 60) // 1h old
    vi.stubGlobal(
      'fetch',
      installErrorFetchMock([
        { ts: staleTs, text: '❌ Video render failed: old failure' },
      ]),
    )
    await postRenderErrorToSlack(CONFIG, 'sess3', 'Page crashed!')

    const post = calls.find((c) => c.url.includes('chat.postMessage'))
    expect(post?.body).not.toHaveProperty('thread_ts')
  })

  it('posts into the provided thread without consulting history', async () => {
    vi.stubGlobal('fetch', installErrorFetchMock([]))
    await postRenderErrorToSlack(CONFIG, 'sess4', 'Page crashed!', '999.888')

    expect(calls.some((c) => c.url.includes('conversations.history'))).toBe(
      false,
    )
    const post = calls.find((c) => c.url.includes('chat.postMessage'))
    expect(post?.body).toMatchObject({ thread_ts: '999.888' })
  })
})
