/**
 * Regression: an owner opening their own PRIVATE site saw the terminal
 * "Project missing — deleted while resetting the public gallery" screen.
 *
 * LogRocket staging session 6-01a1c411-e7bc-7f29-96f0-ba9f9e70590b, session
 * kh76esp4btdqwsj0xx2pryd3rx8hz2yt (isPrivate, preview_ready, never deleted):
 * the page loaded 06:07:49.976Z, clerk-js first requested a token at
 * 06:07:52.550Z, and "Project missing" painted at 06:07:52.911Z. The
 * generation view had answered `null` to the not-yet-authenticated Convex
 * client, and `useGenerationView` passed that `null` through as "missing".
 *
 * These tests drive the real `useGenerationView` through that sequence with a
 * real `ConvexProviderWithAuth` (scripted auth provider + inert client), a
 * seeded TanStack cache (exactly what the SSR loader / live socket feed it),
 * and the clerk-js global toggled between not-loaded and loaded.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { JSDOM } from 'jsdom'
import { act, renderHook } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { ConvexProviderWithAuth, type ConvexReactClient } from 'convex/react'
import type { ReactNode } from 'react'

import {
  ConvexAuthStateBridge,
  isIdentityPending,
  settleIdentityGatedResult,
} from '@/shared/auth/convex-auth-state'
import {
  generationViewQueries,
  useGenerationView,
} from '@/features/session/hooks/useGenerationView'

const dom = new JSDOM('<!doctype html><html><body></body></html>', {
  url: 'http://localhost/',
  pretendToBeVisual: true,
})
const g = globalThis as Record<string, unknown>
const saved: Record<string, unknown> = {}

beforeAll(() => {
  for (const key of ['window', 'document', 'navigator']) saved[key] = g[key]
  g.window = dom.window
  g.document = dom.window.document
  g.navigator = dom.window.navigator
  g.IS_REACT_ACT_ENVIRONMENT = true
})

afterAll(() => {
  for (const key of Object.keys(saved)) g[key] = saved[key]
})

describe('isIdentityPending', () => {
  const base = {
    clerkLoaded: true,
    clerkSignedIn: false,
    convexLoading: false,
    convexAuthenticated: false,
  }
  test('clerk-js not loaded yet → pending, even if SSR state said signed out', () => {
    expect(isIdentityPending({ ...base, clerkLoaded: false })).toBe(true)
  })
  test('signed-in Clerk user not yet confirmed by Convex → pending', () => {
    expect(isIdentityPending({ ...base, clerkSignedIn: true })).toBe(true)
  })
  test('Convex still loading → pending', () => {
    expect(isIdentityPending({ ...base, convexLoading: true })).toBe(true)
  })
  test('signed-in and Convex-confirmed → settled', () => {
    expect(
      isIdentityPending({
        ...base,
        clerkSignedIn: true,
        convexAuthenticated: true,
      }),
    ).toBe(false)
  })
  test('clerk-js loaded and signed out → settled anonymous', () => {
    expect(isIdentityPending(base)).toBe(false)
  })
})

describe('settleIdentityGatedResult', () => {
  const pending = { isLoading: true, isAuthenticated: false }
  const settled = { isLoading: false, isAuthenticated: false }
  test('null while pending is still loading', () => {
    expect(settleIdentityGatedResult(null, pending)).toBeUndefined()
  })
  test('null once settled is conclusive', () => {
    expect(settleIdentityGatedResult(null, settled)).toBeNull()
  })
  test('data passes through regardless of auth', () => {
    expect(settleIdentityGatedResult({ a: 1 }, pending)).toEqual({ a: 1 })
  })
})

// ── Real hook through the incident sequence ──

const LOOKUP = 'kh76esp4btdqwsj0xx2pryd3rx8hz2yt'
const [progressQuery, artifactsQuery] = generationViewQueries({
  lookup: LOOKUP,
})

type ScriptedAuth = { isLoading: boolean; isAuthenticated: boolean }
let scriptedAuth: ScriptedAuth = { isLoading: false, isAuthenticated: false }
const fetchAccessToken = async () => 'token'
const useScriptedAuth = () => ({ ...scriptedAuth, fetchAccessToken })

/** Records the Convex backend's verdict callback so tests can deliver it. */
let confirmBackendAuth: ((ok: boolean) => void) | null = null
const inertConvexClient = {
  setAuth: (_fetch: unknown, onChange: (ok: boolean) => void) => {
    confirmBackendAuth = onChange
  },
  clearAuth: () => {},
} as unknown as ConvexReactClient

const setClerkGlobal = (state: { loaded: boolean; signedIn: boolean }) => {
  ;(dom.window as unknown as { Clerk?: unknown }).Clerk = {
    loaded: state.loaded,
    user: state.signedIn ? { id: 'user_owner' } : null,
    session: state.signedIn ? { getToken: async () => 'token' } : null,
  }
}

/** Live data only ever arrives by seeding; the default fetcher never settles. */
const newQueryClient = () =>
  new QueryClient({
    defaultOptions: { queries: { queryFn: () => new Promise(() => {}) } },
  })

const renderView = (queryClient: QueryClient) => {
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>
      <ConvexProviderWithAuth
        client={inertConvexClient}
        useAuth={useScriptedAuth}
      >
        <ConvexAuthStateBridge>{children}</ConvexAuthStateBridge>
      </ConvexProviderWithAuth>
    </QueryClientProvider>
  )
  return renderHook(() => useGenerationView({ lookup: LOOKUP }), { wrapper })
}

const seed = (
  queryClient: QueryClient,
  progress: unknown,
  artifacts: unknown,
) => {
  queryClient.setQueryData(progressQuery.queryKey, progress)
  queryClient.setQueryData(artifactsQuery.queryKey, artifacts)
}

const waitForClerkWatcher = () =>
  act(() => new Promise((resolve) => setTimeout(resolve, 250)))

describe('useGenerationView on a private session (owner)', () => {
  test('anonymous null before clerk-js loads is loading, then the owner gets the site — never "missing"', async () => {
    const queryClient = newQueryClient()
    // SSR said signed out (cookie dropped): Clerk useAuth reports settled
    // anonymous, but clerk-js itself has not loaded.
    scriptedAuth = { isLoading: false, isAuthenticated: false }
    setClerkGlobal({ loaded: false, signedIn: false })
    // The not-yet-authenticated Convex client got null for the private session.
    seed(queryClient, null, null)

    const { result, rerender } = renderView(queryClient)
    // Before the fix this was `null` → Dashboard rendered MissingProjectState.
    expect(result.current).toBeUndefined()

    // clerk-js loads and finds the owner's session; Convex not confirmed yet.
    setClerkGlobal({ loaded: true, signedIn: true })
    scriptedAuth = { isLoading: false, isAuthenticated: true }
    await waitForClerkWatcher()
    rerender()
    expect(result.current).toBeUndefined()

    // Convex confirms the token and the authenticated re-run returns the site.
    await act(async () => {
      confirmBackendAuth?.(true)
      seed(
        queryClient,
        { session: { sessionId: LOOKUP, status: 'preview_ready' } },
        { homeModule: null, latestPreview: null },
      )
    })
    rerender()
    expect(result.current?.session.sessionId).toBe(LOOKUP)
  })

  test('a genuinely missing/foreign session still resolves to null once auth settles', async () => {
    const queryClient = newQueryClient()
    scriptedAuth = { isLoading: false, isAuthenticated: false }
    setClerkGlobal({ loaded: true, signedIn: false })
    seed(queryClient, null, null)

    const { result, rerender } = renderView(queryClient)
    await waitForClerkWatcher()
    rerender()
    expect(result.current).toBeNull()
  })
})
