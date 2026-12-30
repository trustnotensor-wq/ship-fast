import { describe, it, expect } from 'vite-plus/test'
import { interleaveHookTemplates, pickHookText } from './hook-rotation'

const HOOKS = [
  { templates: ['Q1', 'Q2', 'Q3'] },
  { templates: ['S1', 'S2'] },
  { templates: ['L1'] },
]

describe('interleaveHookTemplates', () => {
  it('alternates archetypes before reusing one', () => {
    expect(interleaveHookTemplates(HOOKS)).toEqual([
      'Q1',
      'S1',
      'L1',
      'Q2',
      'S2',
      'Q3',
    ])
  })

  it('dedupes identical templates across archetypes', () => {
    expect(
      interleaveHookTemplates([
        { templates: ['A', 'B'] },
        { templates: ['A'] },
      ]),
    ).toEqual(['A', 'B'])
  })
})

describe('pickHookText', () => {
  it('returns undefined when the brief has no hooks', () => {
    expect(pickHookText([], [])).toBeUndefined()
    expect(pickHookText([{ templates: [] }], [])).toBeUndefined()
  })

  it('starts with the best-ranked template', () => {
    expect(pickHookText(HOOKS, [])).toBe('Q1')
  })

  it('skips recently used hooks (newest-first history)', () => {
    expect(pickHookText(HOOKS, ['Q1'])).toBe('S1')
    expect(pickHookText(HOOKS, ['S1', 'Q1'])).toBe('L1')
  })

  it('never repeats a hook on consecutive posts over a long run', () => {
    const history: string[] = []
    for (let post = 0; post < 20; post++) {
      const hook = pickHookText(HOOKS, history.slice(0, 5))
      expect(hook).toBeDefined()
      expect(hook).not.toBe(history[0])
      if (hook) history.unshift(hook)
    }
    // First six posts walk every template once.
    expect(new Set(history.slice(-6)).size).toBe(6)
  })

  it('falls back to the least recently used hook when all were used', () => {
    const recent = ['S2', 'Q2', 'L1', 'S1', 'Q1', 'Q3']
    expect(pickHookText(HOOKS, recent)).toBe('Q3')
  })
})
