import { useEffect } from 'react'
import { useQuery } from '@tanstack/react-query'
import axios from 'axios'

import { useOptionalAuth } from '@/shared/auth/use-optional-auth'

export type PromptVersion = {
  sha: string
  date: string
  subject: string
  content: string
}
export type PromptStatus = 'live' | 'sometimes' | 'unused'
export type PromptSource = {
  id: string
  label: string
  status: PromptStatus
  usage: string
  path: string
  versions: PromptVersion[]
}
export type PromptHistory = { sources: PromptSource[] }

export const versionLabel = (version: PromptVersion): string =>
  `${version.date.slice(0, 10)} · ${version.sha.slice(0, 7)} · ${version.subject}`

const SCROLLING_MS = 1000

// scrollbars stay invisible until the element actually scrolls
const useScrollingClass = () => {
  useEffect(() => {
    const timers = new WeakMap<Element, number>()
    const onScroll = (event: Event) => {
      if (!(event.target instanceof Element)) return
      const element = event.target
      element.classList.add('scrolling')
      window.clearTimeout(timers.get(element))
      timers.set(
        element,
        window.setTimeout(
          () => element.classList.remove('scrolling'),
          SCROLLING_MS,
        ),
      )
    }
    document.addEventListener('scroll', onScroll, true)
    return () => document.removeEventListener('scroll', onScroll, true)
  }, [])
}

export const usePromptHistoryPage = () => {
  useScrollingClass()
  const { getToken } = useOptionalAuth()
  const {
    data: history,
    error: historyError,
    isPending: isLoadingHistory,
  } = useQuery({
    queryKey: ['admin', 'prompt-history'],
    staleTime: Number.POSITIVE_INFINITY,
    queryFn: async () => {
      const token = await getToken({ template: 'convex' })
      const { data } = await axios.get<PromptHistory>(
        '/api/admin/prompt-history',
        { headers: { Authorization: `Bearer ${token}` } },
      )
      return data
    },
  })
  return { history, historyError, isLoadingHistory }
}
