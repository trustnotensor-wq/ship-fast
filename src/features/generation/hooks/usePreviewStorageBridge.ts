import { useEffect, useMemo, type RefObject } from 'react'

type Store = Pick<Storage, 'getItem' | 'setItem'>
type StorageKind = 'local' | 'session'
type StorageEntries = [string, string][]
const MAX_ENTRIES = 256
const MAX_BYTES = 262_144

const readEntries = (value: unknown): StorageEntries | undefined => {
  if (!Array.isArray(value) || value.length > MAX_ENTRIES) return undefined
  const entries: StorageEntries = []
  let size = 0
  for (const pair of value) {
    if (
      !Array.isArray(pair) ||
      pair.length !== 2 ||
      typeof pair[0] !== 'string' ||
      typeof pair[1] !== 'string'
    )
      return undefined
    size += pair[0].length + pair[1].length
    if (size > MAX_BYTES) return undefined
    entries.push([pair[0], pair[1]])
  }
  return entries
}

/** A generated frame can persist only its own bounded, session-scoped state. */
export const createPreviewStorageBridge = (
  scope: string,
  bridgeId: string,
  stores: { local?: Store; session?: Store },
  target: () => unknown,
) => {
  const key = (kind: StorageKind) =>
    `shipfast:preview-state:${encodeURIComponent(scope)}:${kind}`
  const restore = (kind: StorageKind): Record<string, string> => {
    try {
      const stored = stores[kind]?.getItem(key(kind))
      if (!stored || stored.length > MAX_BYTES * 6) return {}
      return Object.fromEntries(readEntries(JSON.parse(stored)) ?? [])
    } catch {
      return {}
    }
  }
  return {
    initial: {
      bridgeId,
      localStorage: restore('local'),
      sessionStorage: restore('session'),
    },
    receive: (
      event: Pick<MessageEvent<unknown>, 'source' | 'data'>,
    ): boolean => {
      const expected = target()
      if (
        !expected ||
        event.source !== expected ||
        !event.data ||
        typeof event.data !== 'object'
      )
        return false
      const data = event.data as Record<string, unknown>
      if (
        data.type !== 'ship-fast-storage-change' ||
        data.bridgeId !== bridgeId ||
        (data.kind !== 'local' && data.kind !== 'session')
      )
        return false
      const entries = readEntries(data.entries)
      if (!entries) return false
      try {
        stores[data.kind]?.setItem(key(data.kind), JSON.stringify(entries))
      } catch {
        return false
      }
      return Boolean(stores[data.kind])
    },
  }
}

const browserStores = (): { local?: Store; session?: Store } => {
  const result: { local?: Store; session?: Store } = {}
  if (typeof window === 'undefined') return result
  try {
    result.local = window.localStorage
  } catch {
    /* Storage can be disabled. */
  }
  try {
    result.session = window.sessionStorage
  } catch {
    /* Keep the preview usable. */
  }
  return result
}

export const usePreviewStorageBridge = (
  iframe: RefObject<HTMLIFrameElement | null>,
  sessionId: string | undefined,
  bridgeId: string,
  source: string,
) => {
  // A model-source change remounts the document; restore its latest saved state.
  // Ordinary parent renders keep this seed stable and cannot reload the iframe.
  const bridge = useMemo(
    () =>
      createPreviewStorageBridge(
        sessionId ?? bridgeId,
        bridgeId,
        browserStores(),
        () => iframe.current?.contentWindow,
      ),
    [sessionId, bridgeId, source, iframe],
  )
  useEffect(() => {
    const receive = (event: MessageEvent<unknown>) => {
      bridge.receive(event)
    }
    window.addEventListener('message', receive)
    return () => window.removeEventListener('message', receive)
  }, [bridge])
  return bridge.initial
}
