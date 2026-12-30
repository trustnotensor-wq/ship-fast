import { describe, expect, test } from 'bun:test'

import type { Doc } from '../_generated/dataModel'
import {
  isFlywheelCandidateSession,
  pickFlywheelWinnerSessionId,
  reelTemplateForWindow,
} from './flywheel_helpers'
import {
  isGalleryVisibleSession,
  isPublicShowcaseSession,
} from './gallery_helpers'
import { REALTIME_PROMPTS } from '../../packages/ship-fast-video/src/reel-templates'

/**
 * Regression coverage for the private-session video-render bug. The
 * flywheel candidate query never excluded `isPrivate` sessions, so a
 * private site could be crowned winner — the render worker then captured
 * the unauthenticated `/api/sessions/:id/preview-raw` 404 page
 * ("Preview not found or not public", 31 chars) and failed every window
 * with "Page has no visible content". Second hole: when the visual screen
 * gated out every shortlisted candidate, the winner pick fell back to
 * `shortlisted[0]` anyway and rendered exactly what the screen rejected.
 *
 * Session fixtures use the repo's `Row` shape (plain record + `_id`) and
 * are cast to `Doc<'sessions'>` at the call boundary — the generated Doc
 * type has dozens of required fields a test fixture cannot satisfy, and
 * the predicate only reads the visibility fields exercised here.
 */

type Row = Record<string, unknown> & { _id: string }

const asSession = (row: Row): Doc<'sessions'> =>
  row as unknown as Doc<'sessions'>

function baseSession(overrides: Partial<Row> & { _id: string }): Row {
  return {
    prompt: 'a saas dashboard for veterinarians',
    status: 'preview_ready',
    ready: true,
    isPrivate: false,
    createdAt: 1000,
    updatedAt: 1000,
    ...overrides,
  }
}

describe('isFlywheelCandidateSession', () => {
  const noWinners = new Set<string>()

  test('accepts a public gallery-visible session', () => {
    expect(
      isFlywheelCandidateSession(
        asSession(baseSession({ _id: 's1' })),
        noWinners,
      ),
    ).toBe(true)
  })

  test('rejects private sessions — unauthenticated preview-raw 404s for them', () => {
    expect(
      isFlywheelCandidateSession(
        asSession(baseSession({ _id: 's1', isPrivate: true })),
        noWinners,
      ),
    ).toBe(false)
  })

  test('rejects draft, deleted, failed, erroring, and no-prompt sessions', () => {
    for (const overrides of [
      { isDraft: true },
      { deletedAt: 1 },
      { status: 'failed' },
      { errorCode: 'GENERATION_FAILED' },
      { prompt: '' },
    ]) {
      expect(
        isFlywheelCandidateSession(
          asSession(baseSession({ _id: 's1', ...overrides })),
          noWinners,
        ),
      ).toBe(false)
    }
  })

  test('rejects sessions still generating with no ready signal', () => {
    expect(
      isFlywheelCandidateSession(
        asSession(
          baseSession({ _id: 's1', status: 'streaming', ready: undefined }),
        ),
        noWinners,
      ),
    ).toBe(false)
  })

  test('rejects sessions already posted as a winner', () => {
    expect(
      isFlywheelCandidateSession(
        asSession(baseSession({ _id: 's1' })),
        new Set(['s1']),
      ),
    ).toBe(false)
  })
})

describe('pickFlywheelWinnerSessionId', () => {
  test('picks the top-scored pass', () => {
    expect(pickFlywheelWinnerSessionId(['a', 'b'], true, ['c'])).toBe('a')
  })

  test('returns no winner when the screen ran and nobody passed', () => {
    expect(pickFlywheelWinnerSessionId([], true, ['c'])).toBeUndefined()
  })

  test('falls back to the top shortlisted candidate only when the screen was unreachable', () => {
    expect(pickFlywheelWinnerSessionId([], false, ['c', 'd'])).toBe('c')
    expect(pickFlywheelWinnerSessionId([], false, [])).toBeUndefined()
  })
})

describe('reelTemplateForWindow', () => {
  const seed = '2026-10-19T12:00:00.000Z|k57winner'

  test('no spec → showcase, no prompt', () => {
    expect(reelTemplateForWindow(undefined)).toEqual({
      reelTemplate: 'showcase',
    })
  })

  test('speed / builder hooks → real-time build with a curated prompt', () => {
    for (const hookArchetypeId of ['instant-result', 'builder-story']) {
      const out = reelTemplateForWindow({ seed, hookArchetypeId })
      expect(out.reelTemplate).toBe('realtime-build')
      expect(REALTIME_PROMPTS as readonly string[]).toContain(
        out.realtimePrompt!,
      )
    }
  })

  test('rate-this → tap-through, debate → meme-label, list → showcase', () => {
    expect(
      reelTemplateForWindow({ seed, hookArchetypeId: 'rate-this' }),
    ).toEqual({
      reelTemplate: 'site-tapthrough',
    })
    expect(
      reelTemplateForWindow({ seed, hookArchetypeId: 'question-debate' }),
    ).toEqual({ reelTemplate: 'meme-label' })
    expect(
      reelTemplateForWindow({ seed, hookArchetypeId: 'curated-list' }),
    ).toEqual({ reelTemplate: 'showcase' })
  })

  test('deterministic per window seed', () => {
    const a = reelTemplateForWindow({ seed, hookArchetypeId: 'builder-story' })
    const b = reelTemplateForWindow({ seed, hookArchetypeId: 'builder-story' })
    expect(a).toEqual(b)
  })
})

describe('reel-capture service account sessions (showcaseExcluded)', () => {
  test('never become flywheel candidates', () => {
    expect(
      isFlywheelCandidateSession(
        asSession(baseSession({ _id: 'rc1', showcaseExcluded: true })),
        new Set<string>(),
      ),
    ).toBe(false)
  })

  test('are out of the public gallery listing but still readable one-by-one (preview-raw)', () => {
    const excluded = asSession(
      baseSession({ _id: 'rc1', showcaseExcluded: true }),
    )
    expect(isPublicShowcaseSession(excluded)).toBe(false)
    // Single-session reads (preview-raw, which the real-time reel's
    // tap-through captures) keep working.
    expect(isGalleryVisibleSession(excluded)).toBe(true)
    expect(isPublicShowcaseSession(asSession(baseSession({ _id: 'u1' })))).toBe(
      true,
    )
  })
})
