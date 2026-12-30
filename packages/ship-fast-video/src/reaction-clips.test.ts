import { describe, it, expect } from 'vite-plus/test'
import manifest from '../public/reactions/manifest.json'
import { pickReactionClip, reactionPrefixFrames } from './reaction-clips'

const CLIPS = {
  clips: [
    { src: 'reactions/a.mp4' },
    { src: 'reactions/b.mp4', durationSeconds: 3 },
    { src: 'reactions/c.mp4', durationSeconds: 0.4 },
  ],
}

describe('reaction clips', () => {
  it('shipped manifest is empty → feature off', () => {
    expect(pickReactionClip(manifest, 'any-seed')).toBeUndefined()
    expect(reactionPrefixFrames(30, undefined)).toBe(0)
  })

  it('picks deterministically from the seed', () => {
    const seed = '2026-10-19T09:00:00.000Z|s1'
    expect(pickReactionClip(CLIPS, seed)).toEqual(pickReactionClip(CLIPS, seed))
    const picks = new Set(
      Array.from(
        { length: 30 },
        (_, i) => pickReactionClip(CLIPS, `w${i}`)?.src,
      ),
    )
    expect(picks.size).toBeGreaterThan(1)
  })

  it('clamps the prefix to 1.0–1.5s', () => {
    expect(reactionPrefixFrames(30, 'reactions/a.mp4')).toBe(36)
    expect(reactionPrefixFrames(30, 'reactions/b.mp4', 3)).toBe(45)
    expect(reactionPrefixFrames(30, 'reactions/c.mp4', 0.4)).toBe(30)
  })
})
