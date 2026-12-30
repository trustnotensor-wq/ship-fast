import { describe, expect, test } from 'bun:test'

import { missingProjectCopy } from '@/features/dashboard/lib/missing-project-copy'

describe('missingProjectCopy', () => {
  test('never blames a gallery reset (the session may be intact and private)', () => {
    for (const isSignedIn of [true, false]) {
      for (const canSignIn of [true, false]) {
        const copy = missingProjectCopy({ isSignedIn, canSignIn })
        const text = `${copy.eyebrow} ${copy.title} ${copy.body}`
        expect(text).not.toMatch(/gallery/i)
        expect(text).toMatch(/private/i)
      }
    }
  })

  test('signed-out viewer is offered sign-in when Clerk is configured', () => {
    expect(
      missingProjectCopy({ isSignedIn: false, canSignIn: true }).offerSignIn,
    ).toBe(true)
  })

  test('no sign-in offer when already signed in or Clerk is absent', () => {
    expect(
      missingProjectCopy({ isSignedIn: true, canSignIn: true }).offerSignIn,
    ).toBe(false)
    expect(
      missingProjectCopy({ isSignedIn: false, canSignIn: false }).offerSignIn,
    ).toBe(false)
  })
})
