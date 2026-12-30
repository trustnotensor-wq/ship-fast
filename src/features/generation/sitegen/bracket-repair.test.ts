import { describe, expect, test } from 'bun:test'

import { bracketRepairCandidates } from './bracket-repair'

const parses = (source: string) => {
  try {
    new Function(source)
    return true
  } catch {
    return false
  }
}
const repair = (source: string) =>
  bracketRepairCandidates(source, source.length).find(parses)

describe('bracketRepairCandidates', () => {
  test('one-line bodies left open close before the next top-level declaration', () => {
    const fixed = repair(
      'const f = () => { g(1);\nconst g = (v) => { h(v);\nconst init = () => { f(); };\ninit();',
    )
    expect(fixed).toBe(
      'const f = () => { g(1);}\nconst g = (v) => { h(v);}\nconst init = () => { f(); };\ninit();',
    )
  })

  test('an unindented multi-line body keeps its declarations', () => {
    const fixed = repair('const init=()=>{\nconst a=1;\nconst b=2;\nrun(a,b);')
    expect(fixed).toContain('const init=()=>{\nconst a=1;\nconst b=2;')
  })
})
