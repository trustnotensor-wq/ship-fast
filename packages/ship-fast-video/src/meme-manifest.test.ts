import { describe, it, expect } from 'vite-plus/test'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import {
  memeClipProblem,
  parseMemeManifest,
  pickMemeClip,
  type MemeClip,
} from './meme-manifest'

const good: MemeClip = {
  id: 'own-01',
  src: 'memes/own-01.mp4',
  durationSeconds: 8,
  license: {
    source: 'own recording (founders, 2026-10-20)',
    license: 'owned',
    proof: 'docs/licenses/memes/own-01.md',
  },
  labels: [
    { role: 'me', x: 0.3, y: 0.6 },
    { role: 'ai', x: 0.7, y: 0.4 },
  ],
}

describe('meme manifest', () => {
  it('ships empty, so the template is disabled', () => {
    const raw = JSON.parse(
      readFileSync(
        resolve(import.meta.dirname, '..', 'public', 'memes', 'manifest.json'),
        'utf-8',
      ),
    )
    expect(parseMemeManifest(raw).clips).toEqual([])
    expect(pickMemeClip(parseMemeManifest(raw), 'seed')).toBeUndefined()
  })

  it('accepts a clip with full license proof', () => {
    expect(memeClipProblem(good)).toBeNull()
    expect(parseMemeManifest({ clips: [good] }).clips).toHaveLength(1)
  })

  it('rejects clips without source / license / proof', () => {
    for (const key of ['source', 'license', 'proof'] as const) {
      const bad = { ...good, license: { ...good.license, [key]: ' ' } }
      expect(memeClipProblem(bad)).toMatch(/license/)
      expect(parseMemeManifest({ clips: [bad] }).clips).toEqual([])
    }
    expect(memeClipProblem({ ...good, license: undefined })).toMatch(/license/)
  })

  it('rejects remote / non-meme paths (no scraping, no hotlinks)', () => {
    expect(
      memeClipProblem({ ...good, src: 'https://youtube.com/x.mp4' }),
    ).not.toBeNull()
    expect(memeClipProblem({ ...good, src: 'reactions/x.mp4' })).not.toBeNull()
  })

  it('rejects bad labels and durations', () => {
    expect(
      memeClipProblem({ ...good, labels: [{ role: 'me', x: 2, y: 0 }] }),
    ).not.toBeNull()
    expect(memeClipProblem({ ...good, labels: [] })).not.toBeNull()
    expect(memeClipProblem({ ...good, durationSeconds: 60 })).not.toBeNull()
  })

  it('garbage manifest → empty', () => {
    expect(parseMemeManifest(null).clips).toEqual([])
    expect(parseMemeManifest({ clips: 'x' }).clips).toEqual([])
  })

  it('pick is deterministic by seed', () => {
    const m = parseMemeManifest({
      clips: [good, { ...good, id: 'own-02', src: 'memes/own-02.mp4' }],
    })
    expect(pickMemeClip(m, 'w1')).toBe(pickMemeClip(m, 'w1'))
  })
})
