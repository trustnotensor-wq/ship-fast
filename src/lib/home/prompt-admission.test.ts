import { expect, test } from 'bun:test'

import { isSubmittablePrompt } from './prompt-admission'

test.each([
  // under the old 15-code-unit floor, all of these were blocked
  'पोखरामा बेकरी',
  'জয়পুরে মিষ্টি',
  'மல்லிகை கடை',
  'dental clinic',
  '咖啡店',
  'ร้านกาแฟ',
  // long briefs remain fine
  'chiya and momo shop in thamel kathmandu',
  'लखनऊ में चाय की टपरी, मेनू और व्हाट्सएप',
])('substantive brief is submittable: %s', (prompt) => {
  expect(isSubmittablePrompt(prompt)).toBe(true)
})

test.each([
  '',
  '   ',
  'website',
  'asdf jkl',
  'aaaaaaaaaaaaaaaaaaaa',
  'abababababababab',
  '!!!! ????',
  // a single fragment, regardless of script
  'bakery',
  'बेकरी',
  '店',
])('non-brief is not submittable: %j', (prompt) => {
  expect(isSubmittablePrompt(prompt)).toBe(false)
})
