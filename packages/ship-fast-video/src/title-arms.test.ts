import { describe, it, expect } from 'vite-plus/test'
import {
  SUBJECT_TITLE_FRAMES,
  buildSubjectTitle,
  chooseTitle,
  extractSubject,
  isValidSubjectTitle,
  promptQuote,
  titleArmFor,
} from './title-arms'

describe('extractSubject', () => {
  // Real staging prompts (2026-10-19 candidate list).
  it.each([
    ['website for my momo restaurant in Kathmandu', 'momo restaurant'],
    ['Design a website for my art studio', 'art studio'],
    [
      'generate a website for a vegetarian restaurant named Kaveri, which is in ranchi',
      'vegetarian restaurant',
    ],
    [
      'Build an e-commerce store for handmade jewelry with cart and checkout',
      'handmade jewelry',
    ],
    ['Make an Ui for a KSRTC based bus simulator game', 'bus simulator game'],
    ['cat blog', 'cat blog'],
    ['blog for dogs', 'dogs blog'],
    [
      'Create a modern fitness gym website.\n\nInclude:\n- High-impact hero',
      'fitness gym',
    ],
    [
      'Create a premium photography portfolio website.',
      'photography portfolio',
    ],
    [
      'Build a real estate listing site with search filters',
      'real estate listing',
    ],
  ])('%j → %j', (prompt, subject) => {
    expect(extractSubject(prompt)).toBe(subject)
  })

  it.each([
    'मो:मो रेस्टुरेन्ट चेनको लागि शाखा लोकेटर',
    "Je veux un site web qui propose une interface de chat avec l'IA",
    '# Project Report: Lidmi Social Event Platform',
    'Create a website to deploy various models of mechanical components',
    'can you replicate the ui design for https://www.igloo.inc/',
    'Create a modern static website using a subtle neumorphism design system.',
    'I want to createa a social media . \n- people have topics',
  ])('no subject for %j', (prompt) => {
    expect(extractSubject(prompt)).toBeUndefined()
  })
})

describe('promptQuote', () => {
  it('keeps a short first line verbatim', () => {
    expect(promptQuote('ecommerce for chocolates')).toBe(
      'ecommerce for chocolates',
    )
  })
  it('cuts long lines at a word boundary with an ellipsis', () => {
    const q = promptQuote('word '.repeat(30), 20)
    expect(q.endsWith('…')).toBe(true)
    expect([...q].length).toBeLessThanOrEqual(20)
    expect(q).not.toMatch(/\s…$/)
  })
})

describe('buildSubjectTitle', () => {
  const input = {
    subject: 'momo restaurant',
    prompt: 'website for my momo restaurant in Kathmandu',
  }

  it.each(SUBJECT_TITLE_FRAMES)('%s: valid or skipped, never invalid', (f) => {
    const t = buildSubjectTitle(f, input)
    if (t) expect(isValidSubjectTitle(t, input.subject)).toBe(true)
  })

  it('uses a Prompt: "…" quote only when the whole line fits', () => {
    expect(
      buildSubjectTitle('prompt-quote', {
        subject: 'chocolates',
        prompt: 'ecommerce for chocolates',
      }),
    ).toBe('Chocolates website — Prompt: "ecommerce for chocolates"')
    expect(buildSubjectTitle('prompt-quote', input)).toBeUndefined()
  })

  it('adds seconds only when measured', () => {
    expect(buildSubjectTitle('outcome', input)).toBe(
      'This momo restaurant website was built by AI',
    )
    expect(
      buildSubjectTitle('outcome', { ...input, buildSeconds: 11.24 }),
    ).toBe('This momo restaurant website was built by AI in 11.2s')
    expect(buildSubjectTitle('outcome', { ...input, buildSeconds: 0 })).toBe(
      'This momo restaurant website was built by AI',
    )
  })

  it('never claims "one sentence" or first-person typing', () => {
    for (const f of SUBJECT_TITLE_FRAMES) {
      const t = buildSubjectTitle(f, input) ?? ''
      expect(t).not.toMatch(/sentence|\bI typed\b/i)
    }
  })
})

describe('chooseTitle', () => {
  it('is deterministic per render id', () => {
    expect(chooseTitle('r1', 'cat blog')).toEqual(chooseTitle('r1', 'cat blog'))
  })

  it('splits arms roughly evenly and spreads arm B over frames', () => {
    const arms = { A: 0, B: 0 }
    const frames = new Set<string>()
    for (let i = 0; i < 400; i++) {
      const c = chooseTitle(
        `2026-10-19T12:00:00.000Z|kh7${i}`,
        'Design a website for my art studio',
      )
      arms[c.arm]++
      if (c.arm === 'B') frames.add(c.frame)
      expect(c.arm).toBe(titleArmFor(`2026-10-19T12:00:00.000Z|kh7${i}`))
    }
    expect(arms.A).toBeGreaterThan(160)
    expect(arms.B).toBeGreaterThan(160)
    expect(frames.size).toBeGreaterThanOrEqual(3)
  })
})
