'use client'

import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { CSSProperties } from 'react'

import { cn } from '@/lib/utils'
import { ChevronDownIcon } from './HomeIcons'

export interface PromptLanguageDropdownProps {
  /** Currently selected BCP-47 code (controlled). */
  value: string
  /** Available `[code, label]` options shown when the search box is empty. */
  options: ReadonlyArray<readonly [string, string]>
  /**
   * Full catalog searched once the user types a query. Defaults to `options`
   * when omitted, so a caller passing only the short list still gets a
   * working (if narrower) search.
   */
  searchOptions?: ReadonlyArray<readonly [string, string]>
  /** Called with the chosen code when the user picks an option. */
  onSelect: (code: string) => void
  /** Form field name — a hidden input carries the value into FormData. */
  name: string
  /** Accessible label for the trigger button. */
  ariaLabel?: string
  className?: string
  /** No verdict yet and the script doesn't settle it: show "Detecting…". */
  detecting?: boolean
}

const MENU_GAP_PX = 6
const MENU_MAX_HEIGHT_PX = 280
const MENU_MIN_WIDTH_PX = 220
const MENU_MAX_WIDTH_PX = 320

/**
 * Custom language dropdown that replaces the native `<select>`.
 *
 * The native control on the homepage proved unreliable: on macOS the OS-drawn
 * popup could not be reliably interacted with (and is impossible to drive in
 * automated tests). This is a plain button + listbox rendered in the DOM, so
 * selection works consistently across browsers and is fully testable. A hidden
 * input preserves the existing `FormData.get('prompt-language')` contract.
 *
 * The menu is portaled to `document.body` and positioned with `fixed`
 * coordinates from the trigger's bounding rect: the homepage collapses the
 * dropdown's grid slot with `overflow: hidden`, which would clip any
 * absolutely-positioned child. It opens toward whichever side of the trigger
 * has more room and re-anchors on scroll/resize.
 */
export const PromptLanguageDropdown = ({
  value,
  options = [],
  searchOptions,
  onSelect,
  name,
  ariaLabel = 'Preferred generation language',
  className,
  detecting = false,
}: PromptLanguageDropdownProps) => {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [menuStyle, setMenuStyle] = useState<CSSProperties>({})
  const rootRef = useRef<HTMLDivElement | null>(null)
  const buttonRef = useRef<HTMLButtonElement | null>(null)
  const menuRef = useRef<HTMLDivElement | null>(null)
  const listboxId = useId()

  useEffect(() => {
    if (!open) return

    const position = () => {
      const rect = buttonRef.current?.getBoundingClientRect()
      if (!rect) return
      const spaceAbove = rect.top - MENU_GAP_PX
      const spaceBelow = window.innerHeight - rect.bottom - MENU_GAP_PX
      const openUp = spaceAbove >= spaceBelow
      const maxHeight = Math.min(
        MENU_MAX_HEIGHT_PX,
        Math.max(0, openUp ? spaceAbove : spaceBelow),
      )
      const width = Math.min(
        MENU_MAX_WIDTH_PX,
        Math.max(MENU_MIN_WIDTH_PX, rect.width),
      )
      const left = Math.max(
        8,
        Math.min(rect.right - width, window.innerWidth - width - 8),
      )
      setMenuStyle(
        openUp
          ? {
              bottom: `${window.innerHeight - rect.top + MENU_GAP_PX}px`,
              left: `${left}px`,
              maxHeight: `${maxHeight}px`,
              width: `${width}px`,
            }
          : {
              left: `${left}px`,
              maxHeight: `${maxHeight}px`,
              top: `${rect.bottom + MENU_GAP_PX}px`,
              width: `${width}px`,
            },
      )
    }
    position()

    const onPointerDown = (event: MouseEvent) => {
      const target = event.target
      if (!(target instanceof Node)) return
      if (
        !rootRef.current?.contains(target) &&
        !menuRef.current?.contains(target)
      ) {
        setOpen(false)
      }
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false)
    }
    document.addEventListener('mousedown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    window.addEventListener('resize', position)
    window.addEventListener('scroll', position, true)
    return () => {
      document.removeEventListener('mousedown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('resize', position)
      window.removeEventListener('scroll', position, true)
    }
  }, [open])

  const filteredOptions = useMemo(() => {
    const needle = query.trim().toLowerCase()
    if (!needle) return options
    // A query searches the full catalog, not just the short default list —
    // the list shown with no query is threshold-filtered for relevance, but
    // typing is an explicit request that must still reach any language.
    return (searchOptions ?? options).filter(
      ([code, label]) =>
        code.toLowerCase().includes(needle) ||
        label.toLowerCase().includes(needle),
    )
  }, [options, searchOptions, query])

  const selectedLabel = detecting
    ? 'Detecting…'
    : (options.find(([code]) => code === value)?.[1] ?? value)
  const hasChoices = options.length > 1

  const close = () => {
    setOpen(false)
    setQuery('')
  }

  return (
    <div className="prompt-language-dropdown" ref={rootRef}>
      <input type="hidden" id="prompt-language" name={name} value={value} />
      <button
        type="button"
        ref={buttonRef}
        className={cn('prompt-language-select', className)}
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listboxId : undefined}
        data-language-code={value}
        onClick={() => {
          if (hasChoices) setOpen((current) => !current)
        }}
      >
        <span className="prompt-language-select-label">{selectedLabel}</span>
        <ChevronDownIcon
          className={cn(
            'prompt-language-chevron transition-transform duration-300',
            open && 'rotate-180',
          )}
        />
      </button>
      {open && hasChoices
        ? createPortal(
            <div
              className="prompt-language-menu"
              ref={menuRef}
              style={menuStyle}
            >
              <input
                type="text"
                className="prompt-language-search"
                placeholder="Search languages…"
                value={query}
                autoFocus
                onChange={(event) => setQuery(event.target.value)}
              />
              <ul
                className="prompt-language-menu-list"
                id={listboxId}
                role="listbox"
                aria-label={ariaLabel}
              >
                {filteredOptions.length === 0 ? (
                  <li className="prompt-language-empty">No language found.</li>
                ) : (
                  filteredOptions.map(([code, label]) => (
                    <li key={code} role="option" aria-selected={code === value}>
                      <button
                        type="button"
                        className={cn(
                          'prompt-language-option',
                          code === value && 'is-selected',
                        )}
                        data-language-code={code}
                        onClick={() => {
                          onSelect(code)
                          close()
                        }}
                      >
                        {label}
                      </button>
                    </li>
                  ))
                )}
              </ul>
            </div>,
            document.body,
          )
        : null}
    </div>
  )
}
