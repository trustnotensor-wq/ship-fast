import { afterAll, beforeAll, expect, mock, test } from 'bun:test'
import { StrictMode } from 'react'
import { JSDOM } from 'jsdom'
import { act, fireEvent, render } from '@testing-library/react'

// Render-purity regression tests:
// 1. HoverGenerateButton fires onTrigger once per countdown without the
//    "Cannot update a component while rendering a different component"
//    warning (onTrigger was previously called inside a setElapsed updater).
// 2. PromptSystemPanel hydrates without a mismatch even when localStorage
//    holds a persisted non-default prompt style (the useState initializer
//    previously read localStorage, diverging from the SSR pass).

const dom = new JSDOM('<!doctype html><html><body></body></html>', {
  url: 'http://localhost/',
})

beforeAll(() => {
  const g = globalThis as Record<string, unknown>
  g.window = dom.window
  g.document = dom.window.document
  g.navigator = dom.window.navigator
  g.HTMLElement = dom.window.HTMLElement
  g.HTMLButtonElement = dom.window.HTMLButtonElement
  g.MouseEvent = dom.window.MouseEvent
  g.FocusEvent = dom.window.FocusEvent
  g.localStorage = dom.window.localStorage
  g.IS_REACT_ACT_ENVIRONMENT = true
})

afterAll(() => {
  const g = globalThis as Record<string, unknown>
  delete g.window
  delete g.document
  delete g.navigator
  delete g.HTMLElement
  delete g.HTMLButtonElement
  delete g.MouseEvent
  delete g.FocusEvent
  delete g.localStorage
  delete g.IS_REACT_ACT_ENVIRONMENT
})

test('HoverGenerateButton: trigger fires once per countdown, no cross-component setState warning', async () => {
  const { HoverGenerateButton } = await import('./HoverGenerateButton')

  const errors: string[] = []
  const origError = console.error
  console.error = (...args: unknown[]) => {
    errors.push(args.map(String).join(' '))
  }

  const onTrigger = mock(() => {})
  const { getByRole, unmount } = render(
    <StrictMode>
      <HoverGenerateButton onTrigger={onTrigger} />
    </StrictMode>,
  )

  fireEvent.focus(getByRole('button'))
  // COUNTDOWN_MS is 1500 — wait real time for one full countdown.
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 1700))
  })
  unmount()
  console.error = origError

  expect(onTrigger.mock.calls.length).toBe(1)
  const crossComponentWarnings = errors.filter((line) =>
    line.includes('Cannot update a component'),
  )
  expect(crossComponentWarnings).toHaveLength(0)
})

test('PromptSystemPanel: hydrates cleanly with persisted art-director style', async () => {
  dom.window.localStorage.setItem(
    'ship-fast:playground:prompt-style',
    'art-director',
  )
  const { PromptSystemPanel } = await import('./PromptSystemPanel')
  const { renderToString } = await import('react-dom/server')
  const { hydrateRoot } = await import('react-dom/client')

  const errors: string[] = []
  const origError = console.error
  console.error = (...args: unknown[]) => {
    errors.push(args.map(String).join(' '))
  }

  // SSR must run without a `window` global — that's what makes the server
  // pass take the 'default' branch while the client reads localStorage.
  const g = globalThis as Record<string, unknown>
  const savedWindow = g.window
  delete g.window
  const ssrHtml = renderToString(
    <StrictMode>
      <PromptSystemPanel />
    </StrictMode>,
  )
  g.window = savedWindow

  const container = dom.window.document.createElement('div')
  container.innerHTML = ssrHtml
  dom.window.document.body.appendChild(container)

  await act(async () => {
    hydrateRoot(
      container,
      <StrictMode>
        <PromptSystemPanel />
      </StrictMode>,
    )
    await new Promise((resolve) => setTimeout(resolve, 50))
  })
  console.error = origError

  const hydrationErrors = errors.filter(
    (line) =>
      line.includes('Hydration failed') ||
      line.includes('hydration-mismatch') ||
      line.includes("didn't match"),
  )
  expect(hydrationErrors).toHaveLength(0)
})
