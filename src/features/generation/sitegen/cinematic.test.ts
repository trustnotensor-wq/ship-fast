import { describe, expect, test } from 'bun:test'

import { CINEMATIC_CRAFT } from './cinematic-craft.ts'
import { CINEMATIC_SURFACES, cinematicSystemPrompt } from './cinematic.ts'
import * as C from './contracts.ts'
import type { Decision } from './decide.ts'
import { MOTION_CINEMATIC, MOTION_STANDARD, SCROLLY } from './rubric.ts'
import { documentOnly } from './index.ts'
import { assemble, RUNTIME } from './runtime.ts'

const decision = (meta: Decision['meta'], prompt: string[] = []): Decision => ({
  prompt,
  sensors: [],
  meta,
})

describe('cinematic surfaces', () => {
  test('brand categories are cinematic, tools are not', () => {
    for (const cat of ['landing', 'content', 'commerce', 'other'])
      expect(CINEMATIC_SURFACES.has(cat)).toBe(true)
    for (const cat of ['app', 'social', 'form', 'game', 'media', 'viz3d'])
      expect(CINEMATIC_SURFACES.has(cat)).toBe(false)
  })
})

describe('cinematicSystemPrompt', () => {
  const prompt = cinematicSystemPrompt(
    'commerce',
    decision({ motion: 'restrained' }, [
      C.LOGO_CONTRACT,
      SCROLLY,
      MOTION_STANDARD,
    ]),
  )

  test('carries the craft', () => {
    expect(prompt).toContain(CINEMATIC_CRAFT)
  })

  test('adds the domain contract, never a motion clamp', () => {
    expect(prompt).toContain('A WORKING cart')
    expect(prompt).not.toContain('MOTION INTENSITY')
  })

  test('keeps capability contracts, drops runtime-owned motion tokens', () => {
    expect(prompt).toContain(C.LOGO_CONTRACT)
    expect(prompt).not.toContain(SCROLLY)
    expect(prompt).not.toContain(MOTION_STANDARD)
    expect(prompt).not.toContain(MOTION_CINEMATIC)
  })
})

describe('runtime skill mode', () => {
  test('the runtime script parses, engine included', () => {
    const js = RUNTIME.replace(/^<script>/, '').replace(/<\/script>$/, '')
    expect(() => new Function(js)).not.toThrow()
    expect(js).toContain('const cine=()=>')
    expect(js).toContain('t.split(/(\\s+)/)')
  })

  const page = '<!doctype html><html><head></head><body><p>x</p></body></html>'
  const out = assemble(page, 'skill')

  test('stamps the skill budget on <html>', () => {
    expect(out).toContain('data-sg-motion="skill"')
  })

  test('reveal hiding is scoped away from skill pages', () => {
    expect(out).toContain(
      'html:not([data-sg-motion=skill]) [data-reveal]{opacity:0;',
    )
    expect(out).not.toMatch(/[\n}]\[data-reveal\]\{opacity:0;/)
  })

  test('runtime boot stops after smooth scroll in skill mode', () => {
    expect(out).toContain(
      "const SKILL=document.documentElement.dataset.sgMotion==='skill'",
    )
    expect(out).toContain('if(SKILL){try{cine()}')
    expect(out).toContain(
      'if(!SKILL)document.documentElement.insertAdjacentHTML',
    )
  })
})

describe('documentOnly', () => {
  test('drops a fence and design notes after </html>', () => {
    expect(
      documentOnly('<html><body>x</body></html>\n```\n### Design notes\nblah'),
    ).toBe('<html><body>x</body></html>')
  })
  test('truncated output keeps its body, loses only a trailing fence', () => {
    expect(documentOnly('<html><body>x\n```')).toBe('<html><body>x')
  })
  test('a page written again after prose keeps only the revision', () => {
    expect(
      documentOnly(
        '<!DOCTYPE html><html><body>a</body></html>\n```\nWait, alert() breaks a rule. Let me fix that.\n<!DOCTYPE html>\n<html lang="en"><body>b</body></html>\n```',
      ),
    ).toBe('<!DOCTYPE html>\n<html lang="en"><body>b</body></html>')
  })
  test('a revision cut off before </html> leaves the first page', () => {
    expect(
      documentOnly(
        '<html><body>a</body></html>\nLet me rewrite it.\n<html><body>b',
      ),
    ).toBe('<html><body>a</body></html>')
  })
})
