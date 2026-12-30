import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'

import {
  buildDiffRows,
  collapseUnchanged,
  countChanges,
  type DiffItem,
} from './prompt-diff'
import type { PromptHistory, PromptVersion } from './use-prompt-history-page'

const MAX_CARDS = 6
const MIN_CARD_PX = 420

const visibleCards = (width: number, count: number) =>
  Math.max(1, Math.min(MAX_CARDS, count, Math.floor(width / MIN_CARD_PX)))

export const usePromptCarousel = (history: PromptHistory) => {
  const scrollerRef = useRef<HTMLDivElement>(null)
  const activeIndexRef = useRef(0)
  const widthRef = useRef(0)
  const [sourceId, setSourceId] = useState(history.sources[0].id)
  const [baseSha, setBaseSha] = useState('')
  const [date, setDate] = useState('')
  const [showFullFile, setShowFullFile] = useState(false)
  const [activeIndex, setActiveIndex] = useState(0)
  const [width, setWidth] = useState(0)

  const source =
    history.sources.find((item) => item.id === sourceId) ?? history.sources[0]
  // oldest on the left, so sliding right moves forward in time
  const versions = useMemo(() => [...source.versions].reverse(), [source])
  const baseVersion = versions.find((version) => version.sha === baseSha)
  const cards = visibleCards(width, versions.length)

  const scrollToIndex = useCallback(
    (index: number, behavior: ScrollBehavior = 'smooth') => {
      const scroller = scrollerRef.current
      if (!scroller) return
      const shown = visibleCards(scroller.clientWidth, versions.length)
      scroller.scrollTo({
        left: (index * scroller.clientWidth) / shown,
        behavior,
      })
    },
    [versions.length],
  )

  const showIndex = (index: number) => {
    activeIndexRef.current = index
    setActiveIndex(index)
  }

  useLayoutEffect(() => {
    const scrollerWidth = scrollerRef.current?.clientWidth ?? 0
    const newest =
      versions.length - visibleCards(scrollerWidth, versions.length)
    showIndex(Math.max(0, newest))
    scrollToIndex(Math.max(0, newest), 'instant')
  }, [versions, scrollToIndex])

  useLayoutEffect(() => {
    const scroller = scrollerRef.current
    if (!scroller) return
    setWidth(scroller.clientWidth)
    const observer = new ResizeObserver(() => setWidth(scroller.clientWidth))
    observer.observe(scroller)
    return () => observer.disconnect()
  }, [])

  // scrollLeft is in pixels, so a new card width would land on the wrong version
  useLayoutEffect(() => {
    if (!width) return
    widthRef.current = width
    scrollToIndex(activeIndexRef.current, 'instant')
  }, [width, scrollToIndex])

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const direction =
        event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0
      if (!direction) return
      if (event.target instanceof HTMLInputElement) return
      if (event.target instanceof HTMLSelectElement) return
      event.preventDefault()
      const next = activeIndex + direction
      if (next >= 0 && next <= versions.length - cards) scrollToIndex(next)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [activeIndex, cards, versions.length, scrollToIndex])

  const onScroll = () => {
    const scroller = scrollerRef.current
    if (!scroller || scroller.clientWidth !== widthRef.current) return
    showIndex(Math.round((scroller.scrollLeft * cards) / scroller.clientWidth))
  }

  const selectSource = (id: string) => {
    setSourceId(id)
    setBaseSha('')
    setDate('')
  }

  const goToDate = (value: string) => {
    setDate(value)
    if (!value) return
    const onOrBefore = versions.filter((v) => v.date.slice(0, 10) <= value)
    scrollToIndex(Math.max(0, onOrBefore.length - 1))
  }

  const slides = versions.map((version, index) => ({
    version,
    base: baseVersion ?? versions[index - 1] ?? version,
    isNear: index >= activeIndex - 1 && index <= activeIndex + cards,
  }))

  return {
    scrollerRef,
    sources: history.sources,
    source,
    versions,
    slides,
    activeIndex,
    cards,
    baseSha,
    date,
    showFullFile,
    onScroll,
    selectSource,
    goToDate,
    setBaseSha,
    setShowFullFile,
  }
}

export const useSlideDiff = (
  base: PromptVersion,
  version: PromptVersion,
  isNear: boolean,
  showFullFile: boolean,
) =>
  useMemo(() => {
    if (!isNear)
      return { items: [] as DiffItem[], changes: { added: 0, removed: 0 } }
    const rows = buildDiffRows(base.content, version.content)
    return {
      // two identical versions have no changes to focus on: show the file
      items:
        showFullFile || base.sha === version.sha
          ? rows
          : collapseUnchanged(rows),
      changes: countChanges(rows),
    }
  }, [base, version, isNear, showFullFile])
