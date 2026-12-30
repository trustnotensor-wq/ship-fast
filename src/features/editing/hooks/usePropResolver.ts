import { useCallback } from 'react'

/**
 * Stub — module prop resolution is not available without the Generated
 */

export type PropContext = {
  moduleName: string
  statementId: string
  propName: string
  lakebedKey?: string
  propKey?: string
}

export type TextChange = {
  oldText: string
  newText: string
  element: HTMLElement
  occurrenceIndex: number
  moduleProp?: PropContext
}

export function buildPropPatch(
  _context: PropContext,
  _newValue: string,
  _data?: Record<string, unknown>,
): Record<string, unknown> {
  return {}
}

export const usePropResolver = () => {
  const setActiveElement = useCallback((_element: HTMLElement | null) => {
    // no-op
  }, [])

  const resolveProp = useCallback(
    (_element: HTMLElement | null): PropContext | null => null,
    [],
  )

  const getPatch = useCallback(
    (_context: PropContext, _newValue: string): Record<string, unknown> => ({}),
    [],
  )

  return {
    setActiveElement,
    resolveProp,
    getPatch,
    moduleData: null,
    moduleKey: null,
  }
}
