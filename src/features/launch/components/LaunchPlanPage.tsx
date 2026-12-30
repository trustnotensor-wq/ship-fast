import { useCallback, useEffect, useRef } from 'react'

import { useMutation, useQuery } from 'convex/react'

import { api } from '../../../../convex/_generated/api'
import { useIsAdmin } from '@/shared/auth/use-optional-auth'
import { useLaunchPlan } from '@/features/launch/hooks/useLaunchPlan'

type ChecklistState = Record<
  string,
  { status: string; note?: string } | undefined
>

type StatusFilter = 'all' | 'todo' | 'ready' | 'done' | 'review'

const STATUS_LABELS: Record<string, string> = {
  todo: 'To do',
  ready: 'Ready',
  done: 'Done',
  review: 'Review',
}

const ALL_STATUSES = ['todo', 'ready', 'done', 'review'] as const

/**
 * Renders the internal launch-operation plan inside a full-viewport iframe.
 *
 * The document is fetched from /api/launch-plan (token-verified server-side)
 * so it never ships in the client bundle; it carries its own fonts and
 * light/dark styling, and srcDoc isolation keeps it out of the app's global
 * CSS cascade.
 *
 * Checklist interaction (4 states):
 *   click        — toggle between todo ↔ done
 *   shift+click  — toggle ready state (amber circle, "ready to be done")
 *   right-click  — toggle review state (purple, prompts for a note)
 *
 * State is persisted to the Convex launchChecklist table and pushed back
 * into the iframe as `data-status` attributes. Review notes are rendered
 * as `.review-note` badges inside the item.
 *
 * Admin management bar: when the current user is an admin, a filter/search
 * toolbar is injected directly into the iframe document (before the first
 * <details> section), styled with the page's own CSS variables. It blends
 * in completely — same fonts, same colors, same theme. Filter buttons show
 * live counts; the search box filters items by ID. No React overlay.
 */
export const LaunchPlanPage = ({ token }: { token?: string } = {}) => {
  const plan = useLaunchPlan(token)
  const checklistState = useQuery(api.launchChecklist.getChecklistState, {})
  const setItemStatus = useMutation(api.launchChecklist.setItemStatus)
  const setItemNote = useMutation(api.launchChecklist.setItemNote)
  const isAdmin = useIsAdmin()
  const iframeRef = useRef<HTMLIFrameElement>(null)
  const checklistStateRef = useRef<ChecklistState | undefined>(undefined)
  const filterRef = useRef<StatusFilter>('all')
  const searchRef = useRef('')

  useEffect(() => {
    checklistStateRef.current = checklistState as ChecklistState | undefined
  }, [checklistState])

  // ── Apply state to iframe elements ──────────────────────────────────
  const applyChecklistState = useCallback((state: ChecklistState) => {
    const doc = iframeRef.current?.contentDocument
    if (!doc) return

    const apply = (el: Element) => {
      const id = el.getAttribute('data-check-id')
      if (!id) return
      const entry = state[id]
      const status = entry?.status ?? 'todo'
      el.setAttribute('data-status', status)

      const existingNote = el.querySelector('.review-note')
      if (entry?.note) {
        if (existingNote) {
          existingNote.textContent = entry.note
        } else {
          const span = doc.createElement('span')
          span.className = 'review-note'
          span.textContent = entry.note
          el.appendChild(span)
        }
      } else if (existingNote) {
        existingNote.remove()
      }
    }

    doc.querySelectorAll('li[data-check-id]').forEach(apply)
    doc.querySelectorAll('tr[data-check-id]').forEach(apply)

    // Update admin bar counts if present
    updateAdminBarCounts(doc, state)
    applyAdminFilter(doc)
  }, [])

  useEffect(() => {
    if (plan.status !== 'ready' || !checklistState) return
    applyChecklistState(checklistState as ChecklistState)
  }, [plan.status, checklistState, applyChecklistState])

  // ── Admin bar: counts + filter logic ────────────────────────────────
  const updateAdminBarCounts = (doc: Document, state: ChecklistState) => {
    const counts: Record<string, number> = {
      all: 0,
      todo: 0,
      ready: 0,
      done: 0,
      review: 0,
    }
    for (const entry of Object.values(state)) {
      counts.all++
      const s = entry?.status ?? 'todo'
      if (s in counts) counts[s]++
    }
    for (const status of ['all', ...ALL_STATUSES]) {
      const el = doc.querySelector(`.ab-filter[data-filter="${status}"]`)
      if (el) {
        const countEl = el.querySelector('.ab-count')
        if (countEl) countEl.textContent = String(counts[status])
      }
    }
  }

  const applyAdminFilter = (doc: Document) => {
    const filter = filterRef.current
    const search = searchRef.current.toLowerCase()

    const matches = (el: Element): boolean => {
      const id = el.getAttribute('data-check-id') ?? ''
      const entry = checklistStateRef.current?.[id]
      const status = entry?.status ?? 'todo'
      if (filter !== 'all' && status !== filter) return false
      if (search && !id.toLowerCase().includes(search)) return false
      return true
    }

    // Toggle visibility on checklist items
    doc.querySelectorAll('li[data-check-id]').forEach((li) => {
      const parent = li.parentElement
      if (!parent) return
      // Show/hide the <li>
      ;(li as HTMLElement).style.display = matches(li) ? '' : 'none'
      // Hide <h3> headers if all following siblings are hidden
      // (handled by checking the parent <ul> visibility)
    })

    // Toggle visibility on table rows
    doc.querySelectorAll('tr[data-check-id]').forEach((tr) => {
      ;(tr as HTMLElement).style.display = matches(tr) ? '' : 'none'
    })

    // Hide section headers / tables that have no visible items
    doc.querySelectorAll('h3').forEach((h3) => {
      let next = h3.nextElementSibling as Element | null
      let hasVisible = false
      while (next && next.tagName !== 'H3' && next.tagName !== 'H2') {
        if (
          next.tagName === 'DIV' ||
          next.tagName === 'TABLE' ||
          next.tagName === 'UL'
        ) {
          const items = next.querySelectorAll('[data-check-id]')
          if (items.length > 0) {
            for (const item of items) {
              if ((item as HTMLElement).style.display !== 'none') {
                hasVisible = true
                break
              }
            }
          }
        }
        next = next.nextElementSibling as Element | null
      }
      ;(h3 as HTMLElement).style.display = hasVisible ? '' : 'none'
      // Also hide the tablewrap/table if empty
      let after = h3.nextElementSibling as Element | null
      while (after && after.tagName !== 'H3' && after.tagName !== 'H2') {
        if (after.tagName === 'DIV' || after.tagName === 'TABLE') {
          const items = after.querySelectorAll('[data-check-id]')
          if (items.length > 0) {
            const anyVisible = [...items].some(
              (i) => (i as HTMLElement).style.display !== 'none',
            )
            ;(after as HTMLElement).style.display = anyVisible ? '' : 'none'
          }
        }
        after = after.nextElementSibling as Element | null
      }
    })
  }

  // ── Inject admin bar into iframe ────────────────────────────────────
  const injectAdminBar = useCallback((doc: Document) => {
    if (doc.querySelector('.admin-bar')) return

    const bar = doc.createElement('div')
    bar.className = 'admin-bar'

    const label = doc.createElement('span')
    label.className = 'ab-label'
    label.textContent = 'Filter'
    bar.appendChild(label)

    for (const status of ['all', ...ALL_STATUSES]) {
      const btn = doc.createElement('button')
      btn.className = 'ab-filter'
      btn.setAttribute('data-filter', status)
      btn.textContent = status === 'all' ? 'All' : STATUS_LABELS[status]
      const count = doc.createElement('span')
      count.className = 'ab-count'
      count.textContent = '0'
      btn.appendChild(count)

      if (status === 'all') btn.classList.add('active')

      btn.addEventListener('click', (e) => {
        e.preventDefault()
        doc
          .querySelectorAll('.ab-filter')
          .forEach((b) => b.classList.remove('active'))
        btn.classList.add('active')
        filterRef.current = status as StatusFilter
        applyAdminFilter(doc)
      })
      bar.appendChild(btn)
    }

    const search = doc.createElement('input')
    search.className = 'ab-search'
    search.type = 'text'
    search.placeholder = 'Search item ID…'
    search.addEventListener('input', () => {
      searchRef.current = search.value
      applyAdminFilter(doc)
    })
    bar.appendChild(search)

    // Insert before the first <details> or first content element
    const firstDetails = doc.querySelector('details.section-toggle')
    if (firstDetails) {
      firstDetails.before(bar)
    } else {
      doc.body.prepend(bar)
    }
  }, [])

  // ── Attach click/contextmenu handlers to checkable elements ─────────
  const handleIframeLoad = useCallback(() => {
    const doc = iframeRef.current?.contentDocument
    if (!doc) return

    const state = checklistStateRef.current
    if (state) applyChecklistState(state)

    // Inject admin bar for admins
    if (isAdmin) {
      injectAdminBar(doc)
    }

    const attachHandlers = (el: Element) => {
      const id = el.getAttribute('data-check-id')
      if (!id) return

      // Left click: toggle todo ↔ done
      el.addEventListener('click', (e) => {
        if ((e as MouseEvent).shiftKey) {
          e.preventDefault()
          const current = el.getAttribute('data-status') ?? 'todo'
          const next = current === 'ready' ? 'todo' : 'ready'
          el.setAttribute('data-status', next)
          void setItemStatus({ itemId: id, status: next })
          return
        }
        e.preventDefault()
        const current = el.getAttribute('data-status') ?? 'todo'
        const next = current === 'done' ? 'todo' : 'done'
        el.setAttribute('data-status', next)
        void setItemStatus({ itemId: id, status: next })
      })

      // Right-click: toggle review + prompt for note
      el.addEventListener('contextmenu', (e) => {
        e.preventDefault()
        const current = el.getAttribute('data-status') ?? 'todo'

        if (current === 'review') {
          el.setAttribute('data-status', 'todo')
          void setItemStatus({ itemId: id, status: 'todo' })
          void setItemNote({ itemId: id, note: '' })
          const note = el.querySelector('.review-note')
          if (note) note.remove()
          return
        }

        const label = el.textContent?.replace(/\s+/g, ' ').trim().slice(0, 80)
        const note = prompt(
          `Review note for:\n${label}\n\nWhat needs to change?`,
        )
        if (note === null) return

        el.setAttribute('data-status', 'review')
        void setItemStatus({ itemId: id, status: 'review' })
        if (note.trim()) {
          void setItemNote({ itemId: id, note })
          const existing = el.querySelector('.review-note')
          if (existing) {
            existing.textContent = note
          } else {
            const span = doc.createElement('span')
            span.className = 'review-note'
            span.textContent = note
            el.appendChild(span)
          }
        }
      })
    }

    doc.querySelectorAll('li[data-check-id]').forEach(attachHandlers)
    doc.querySelectorAll('tr[data-check-id]').forEach(attachHandlers)
  }, [applyChecklistState, setItemStatus, setItemNote, isAdmin, injectAdminBar])

  if (plan.status !== 'ready') {
    const message =
      plan.status === 'loading'
        ? 'Loading…'
        : plan.status === 'error'
          ? 'Connection error — click to retry.'
          : 'Not permitted.'

    return (
      <button
        type="button"
        onClick={() => window.location.reload()}
        className="flex min-h-screen w-full items-center justify-center bg-[#070d1a] font-mono text-sm text-white/60"
      >
        {message}
      </button>
    )
  }

  return (
    <iframe
      ref={iframeRef}
      title="Ship Fast Launch Operation"
      srcDoc={plan.html}
      onLoad={handleIframeLoad}
      className="fixed inset-0 h-screen w-screen border-0 bg-[#070d1a]"
    />
  )
}
