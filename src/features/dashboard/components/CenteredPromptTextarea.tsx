'use client'

import { CornerDownLeft } from 'lucide-react'
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type FocusEvent,
  type FormEvent,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react'
import { PromptCharCounter } from '@/components/PromptCharCounter'
import { MAX_PROMPT_LENGTH } from '@/lib/home/constants'
import { cn } from '@/lib/utils'

export type CenteredPromptTextareaProps = {
  /** Called when the user submits (Enter without Shift, when not disabled). */
  onSubmit: (text: string) => void
  /** Whether submission is currently disabled. */
  disabled?: boolean
  /** Placeholder text shown when empty. */
  placeholder?: string
  /** Whether the prompt box is disabled. */
  isProcessing?: boolean
  /** Called when the textarea gains focus. */
  onPromptFocus?: () => void
  /** Called when the textarea loses focus. */
  onPromptBlur?: (event: FocusEvent<HTMLDivElement>) => void
  /** Label for the floating submit button. Defaults to "Apply change". */
  submitLabel?: string
  /** Called whenever the text changes (for language detection, etc.). */
  onTextChange?: (text: string) => void
  /** Text injected by a parent action, such as a development random prompt. */
  value?: string
  /** Maximum character count. Defaults to MAX_PROMPT_LENGTH. */
  maxLength?: number
  /** Normal document-like entry or the legacy vertically-centered empty state. */
  verticalAlignment?: 'center' | 'top'
  /** Focus the editable field as soon as it mounts. */
  autoFocus?: boolean
  className?: string
}

/**
 * Full-height, vertically-centered prompt input built on a contenteditable div
 * (a native <textarea> cannot vertically center its text while filling height).
 *
 * - Always fills its parent's height.
 * - Text + placeholder are centered both axes via flexbox.
 * - Enter submits; Shift+Enter inserts a newline.
 * - IME composition is respected (Enter during composition is passed through).
 * - Scrolls internally when content overflows.
 */
export function CenteredPromptTextarea({
  onSubmit,
  disabled = false,
  placeholder = 'Describe a change to your site...',
  isProcessing = false,
  onPromptFocus,
  onPromptBlur,
  submitLabel = 'Apply change',
  onTextChange,
  value,
  maxLength = MAX_PROMPT_LENGTH,
  verticalAlignment = 'center',
  autoFocus = false,
  className,
}: CenteredPromptTextareaProps) {
  const editableRef = useRef<HTMLDivElement | null>(null)
  const [isComposing, setIsComposing] = useState(false)
  const [isEmpty, setIsEmpty] = useState(true)
  const [charCount, setCharCount] = useState(0)
  const submitDisabled = disabled || isProcessing
  const isTopAligned = verticalAlignment === 'top'

  // Zero-width space gives the caret a text node to live in when the editable
  // is "empty", so the caret sits inside the centered flex item instead of
  // jumping to the top-left corner.
  const ZWSP = '\u200B'

  const getRawText = useCallback(() => editableRef.current?.innerText ?? '', [])

  const getCleanText = useCallback(() => {
    const raw = getRawText()
    return raw.replaceAll(ZWSP, '').trim()
  }, [getRawText])

  // Reset to a single ZWSP text node (the "empty" state with a caret anchor).
  const resetToEmpty = useCallback(() => {
    if (editableRef.current) {
      editableRef.current.textContent = ZWSP
    }
    setIsEmpty(true)
  }, [ZWSP])

  // Place the caret at the start of the ZWSP node so typing replaces it.
  const placeCaretAtStart = useCallback(() => {
    const el = editableRef.current
    if (!el) return
    const sel = window.getSelection()
    if (!sel) return
    const range = document.createRange()
    range.selectNodeContents(el)
    range.collapse(true) // caret at start
    sel.removeAllRanges()
    sel.addRange(range)
  }, [])

  // Focus the editable when clicked anywhere in the wrapper.
  const focusEditable = useCallback(() => {
    editableRef.current?.focus()
    // If empty, ensure the ZWSP anchor exists and caret is in it.
    if (getCleanText() === '') {
      if (editableRef.current && editableRef.current.textContent !== ZWSP) {
        editableRef.current.textContent = ZWSP
      }
      placeCaretAtStart()
    }
  }, [getCleanText, placeCaretAtStart, ZWSP])

  const handleBlur = useCallback(
    (event: FocusEvent<HTMLDivElement>) => {
      onPromptBlur?.(event)
    },
    [onPromptBlur],
  )

  useEffect(() => {
    if (autoFocus) focusEditable()
  }, [autoFocus, focusEditable])

  const handleSubmit = useCallback(
    (event?: FormEvent) => {
      event?.preventDefault()
      if (submitDisabled) return
      const text = getCleanText()
      if (!text) return
      onSubmit(text)
      resetToEmpty()
    },
    [onSubmit, submitDisabled, getCleanText, resetToEmpty],
  )

  const handleKeyDown = useCallback(
    (e: ReactKeyboardEvent<HTMLDivElement>) => {
      if (e.key === 'Enter') {
        // Pass through during IME composition.
        if (isComposing || e.nativeEvent.isComposing) return
        if (e.shiftKey) return // newline
        e.preventDefault()
        handleSubmit()
      }
    },
    [handleSubmit, isComposing],
  )

  // Prevent rich-text paste; insert as plain text only. If the editable only
  // contains the ZWSP anchor, replace it so pasted text doesn't sit after it.
  const handlePaste = useCallback(
    (e: React.ClipboardEvent<HTMLDivElement>) => {
      e.preventDefault()
      const text = e.clipboardData?.getData('text/plain') ?? ''
      const selection = window.getSelection()
      if (!selection || selection.rangeCount === 0) return
      // Enforce maxLength: trim pasted text to remaining capacity.
      const current = getCleanText()
      const remaining = maxLength - current.length
      if (remaining <= 0) return
      const trimmed = text.slice(0, remaining)
      const range = selection.getRangeAt(0)
      // If the only content is the ZWSP anchor, clear it before inserting.
      const el = editableRef.current
      if (el && el.textContent === ZWSP) {
        el.textContent = ''
        const freshRange = document.createRange()
        freshRange.selectNodeContents(el)
        freshRange.collapse(true)
        selection.removeAllRanges()
        selection.addRange(freshRange)
      } else {
        range.deleteContents()
      }
      const activeRange = window.getSelection()?.getRangeAt(0)
      if (activeRange) {
        activeRange.insertNode(document.createTextNode(trimmed))
        activeRange.collapse(false)
        selection.removeAllRanges()
        selection.addRange(activeRange)
      }
      setIsEmpty(getCleanText() === '')
    },
    [ZWSP, getCleanText, maxLength],
  )

  const handleInput = useCallback(() => {
    const clean = getCleanText()
    setIsEmpty(clean === '')
    setCharCount(clean.length)
    onTextChange?.(clean)
  }, [getCleanText, onTextChange])

  // Seed the editable with a ZWSP anchor on mount so the caret can be centered.
  useEffect(() => {
    if (editableRef.current && editableRef.current.textContent !== ZWSP) {
      editableRef.current.textContent = ZWSP
    }
  }, [ZWSP])

  // This must be synchronous with React's commit. A random prompt is shown and
  // can immediately be edited; a passive effect may otherwise run after the
  // first `input` event, restoring the injected prompt and losing that key.
  useLayoutEffect(() => {
    if (value === undefined || !editableRef.current) return
    editableRef.current.textContent = value || ZWSP
    setIsEmpty(value.length === 0)
    setCharCount(value.length)
  }, [value, ZWSP])

  return (
    <form
      onSubmit={handleSubmit}
      className={cn('relative flex h-full w-full flex-col', className)}
    >
      <div
        ref={editableRef}
        role="textbox"
        aria-label="Prompt"
        aria-multiline="true"
        aria-placeholder={placeholder}
        contentEditable={!disabled}
        suppressContentEditableWarning
        spellCheck
        onCompositionStart={() => setIsComposing(true)}
        onCompositionEnd={() => setIsComposing(false)}
        onKeyDown={handleKeyDown}
        onPaste={handlePaste}
        onInput={handleInput}
        onFocus={() => {
          focusEditable()
          onPromptFocus?.()
        }}
        onBlur={handleBlur}
        onClick={focusEditable}
        data-empty={isEmpty ? 'true' : 'false'}
        className={cn(
          'flex w-full min-h-0 flex-1 cursor-text flex-col overflow-y-auto',
          isTopAligned
            ? 'justify-start whitespace-pre-wrap break-words px-3 pb-8 pt-3 text-left text-base leading-relaxed text-white/90'
            : 'justify-center items-center whitespace-pre-wrap break-words px-2 pb-6 text-center text-2xl text-white/90',
          'outline-none',
        )}
        data-placeholder={placeholder}
      />
      {/* Placeholder overlay — shown only when empty, sized to the editable area */}
      {isEmpty && (
        <div
          aria-hidden="true"
          className={cn(
            'pointer-events-none w-full flex text-white/30',
            isTopAligned
              ? 'justify-start items-start px-3 pb-8 pt-3 text-left text-base leading-relaxed'
              : 'justify-center items-center px-2 pb-6 text-center text-2xl',
          )}
        >
          {placeholder}
        </div>
      )}
      {/* Footer row: hint below textarea; counter + submit button aligned right */}
      <div className="mt-1.5 shrink-0 flex items-center justify-between">
        <span className="pointer-events-none text-[10px] text-white/34">
          Enter to apply
        </span>
        <div className="flex items-center gap-2">
          <PromptCharCounter count={charCount} />
          <button
            type="submit"
            disabled={submitDisabled}
            aria-label={submitLabel}
            className={cn(
              'inline-flex h-7 shrink-0 items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.06] px-2.5 text-[11px] font-medium text-white/70 backdrop-blur-sm transition-all',
              'hover:border-white/20 hover:bg-white/[0.1] hover:text-white disabled:opacity-30 disabled:hover:scale-100',
            )}
          >
            {submitLabel}
            <CornerDownLeft className="size-3" strokeWidth={2} />
          </button>
        </div>
      </div>
    </form>
  )
}
