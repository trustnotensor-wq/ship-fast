import { afterAll, beforeAll, expect, test } from 'bun:test'
import { JSDOM } from 'jsdom'
import { act, render } from '@testing-library/react'
import type { ComponentProps } from 'react'
import { CenteredPromptTextarea } from './CenteredPromptTextarea'

// ── JSDOM bootstrap (mirrors the repo's existing dashboard test pattern) ──

const dom = new JSDOM('<!doctype html><html><body></body></html>', {
  url: 'http://localhost/',
  pretendToBeVisual: true,
})
const g = globalThis as Record<string, unknown>
const saved: Record<string, unknown> = {}
const KEYS = [
  'window',
  'document',
  'navigator',
  'HTMLElement',
  'localStorage',
  'Node',
  'getComputedStyle',
]

beforeAll(() => {
  for (const key of KEYS) saved[key] = g[key]
  g.window = dom.window
  g.document = dom.window.document
  g.navigator = dom.window.navigator
  g.HTMLElement = dom.window.HTMLElement
  g.localStorage = dom.window.localStorage
  g.Node = dom.window.Node
  g.getComputedStyle = dom.window.getComputedStyle!.bind(dom.window)
  g.IS_REACT_ACT_ENVIRONMENT = true
})

afterAll(async () => {
  await new Promise((resolve) => setTimeout(resolve, 50))
  for (const key of KEYS) g[key] = saved[key]
})

// ── Helpers ──

const placeholderText = 'Try "make it more premium"'
const userText = 'decrease prices by 10%'

function mount(props?: Partial<ComponentProps<typeof CenteredPromptTextarea>>) {
  const callLog: Array<{ text: string }> = []
  const { container } = render(
    <CenteredPromptTextarea
      placeholder={placeholderText}
      onSubmit={(text) => {
        callLog.push({ text })
      }}
      {...props}
    />,
  )
  return { callLog, container }
}

function pressEnter(container: ReturnType<typeof mount>['container']) {
  const editable = container.querySelector(
    '[contenteditable]',
  ) as HTMLDivElement
  act(() => {
    editable.dispatchEvent(
      new dom.window.KeyboardEvent('keydown', {
        key: 'Enter',
        bubbles: true,
        cancelable: true,
      }),
    )
  })
}

// ── Tests ──

test('placeholder overlay is rendered when empty', () => {
  const { container } = mount()
  const overlay = container.querySelector('[aria-hidden="true"]')
  expect(overlay).not.toBeNull()
  expect(overlay?.textContent).toBe(placeholderText)
})

test('editable is present with correct attributes', () => {
  const { container } = mount()
  const editable = container.querySelector(
    '[contenteditable="true"]',
  ) as HTMLDivElement | null
  expect(editable).not.toBeNull()
  expect(editable?.getAttribute('role')).toBe('textbox')
  expect(editable?.getAttribute('aria-label')).toBe('Prompt')
})

test('Enter on empty box does not trigger submit', () => {
  const { callLog, container } = mount()
  pressEnter(container)
  expect(callLog).toHaveLength(0)
})

test('submit button is disabled while isProcessing', () => {
  const { container } = mount({ isProcessing: true })
  const button = container.querySelector('button[type="submit"]')
  expect(button?.hasAttribute('disabled')).toBe(true)
})

test('submit button is enabled when not processing', () => {
  const { container } = mount({ isProcessing: false })
  const button = container.querySelector('button[type="submit"]')
  expect(button?.hasAttribute('disabled')).toBe(false)
})

test('"Enter to apply" hint is present', () => {
  const { container } = mount()
  expect(container.textContent).toContain('Enter to apply')
})
