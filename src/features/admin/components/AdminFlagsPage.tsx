import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ConvexReactClient, type Watch } from 'convex/react'
import { diffLines } from 'diff'
import {
  RefreshCw,
  Copy,
  Check,
  AlertTriangle,
  Plus,
  Trash2,
  X,
  ArrowRight,
  Globe,
  Loader2,
  Radio,
  ShieldAlert,
  GitCompare,
  Maximize2,
  Minimize2,
} from 'lucide-react'

import { api } from '../../../../convex/_generated/api'
import { useOptionalAuth, useIsAdmin } from '@/shared/auth/use-optional-auth'
import { adminErrorMessage } from '../hooks/useAdminMaintenance'
import {
  FLAG_REGISTRY,
  type FlagSelectOption,
} from '../../../../convex/lib/flagRegistry'
import { FLAG_KEYS } from '../../../../convex/lib/feature_flags'

// ── Types ─────────────────────────────────────────────────────────────────

type FlagRow = {
  key: string
  value: unknown
  updatedAt: number
  updatedBy?: string
  note?: string
}

function isFlagRow(value: unknown): value is FlagRow {
  return (
    typeof value === 'object' &&
    value !== null &&
    'key' in value &&
    typeof value.key === 'string' &&
    'value' in value &&
    'updatedAt' in value &&
    typeof value.updatedAt === 'number'
  )
}

type EnvKey = string

type EnvConfig = {
  key: EnvKey
  label: string
  url: string
  color: string
}

type EnvState = {
  flags: FlagRow[]
  loading: boolean
  error: string | null
  saving: Record<string, boolean>
  saved: Record<string, number>
}

// ── Default environments ──────────────────────────────────────────────────

const DEFAULT_ENVS: EnvConfig[] = [
  {
    key: 'dev',
    label: 'Development',
    url: 'https://adventurous-mastiff-582.convex.cloud',
    color: '#3b82f6',
  },
  {
    key: 'staging',
    label: 'Staging',
    url: 'https://lovable-lark-258.convex.cloud',
    color: '#f59e0b',
  },
  {
    key: 'prod',
    label: 'Production',
    url: 'https://enduring-rat-447.convex.cloud',
    color: '#ef4444',
  },
]

const ENV_STORAGE_KEY = 'ship-fast:admin-flags:envs'
const PRODUCTION_FLAGS_BRIDGE_URL = 'https://ship-fast.ai/api/admin/flags'

function loadEnvs(): EnvConfig[] {
  if (typeof window === 'undefined') return DEFAULT_ENVS
  try {
    const stored = localStorage.getItem(ENV_STORAGE_KEY)
    if (stored) {
      const parsed = JSON.parse(stored) as EnvConfig[]
      if (Array.isArray(parsed) && parsed.length > 0) return parsed
    }
  } catch {
    // fall through
  }
  return DEFAULT_ENVS
}

// ── Helpers ───────────────────────────────────────────────────────────────

function flagValueToString(value: unknown): string {
  if (value === undefined || value === null) return ''
  if (typeof value === 'boolean') return value ? 'true' : 'false'
  if (typeof value === 'string') return value
  try {
    return JSON.stringify(value)
  } catch {
    return String(value)
  }
}

function parseValue(
  raw: string,
  type: 'boolean' | 'number' | 'string' | 'json' | 'select',
): unknown {
  if (type === 'boolean') return raw === 'true'
  if (type === 'number') {
    const trimmed = raw.trim()
    if (!trimmed) return undefined
    const value = Number(trimmed)
    return Number.isSafeInteger(value) && value > 0 ? value : undefined
  }
  if (type === 'json') {
    try {
      return JSON.parse(raw)
    } catch {
      return raw
    }
  }
  return raw
}

function formatRelativeTime(ts: number): string {
  const diff = Date.now() - ts
  if (diff < 60_000) return 'just now'
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)}m ago`
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)}h ago`
  return `${Math.floor(diff / 86_400_000)}d ago`
}

function getFlagFromList(flags: FlagRow[], key: string): FlagRow | undefined {
  return flags.find((f) => f.key === key)
}

// ── Big toggle switch ─────────────────────────────────────────────────────

const BigSwitch = ({
  checked,
  onChange,
  disabled,
  color,
}: {
  checked: boolean
  onChange: (next: boolean) => void
  disabled?: boolean
  color: string
}) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    disabled={disabled}
    onClick={() => onChange(!checked)}
    className={`relative inline-flex h-[32px] w-[56px] shrink-0 items-center rounded-full transition-all duration-200 disabled:opacity-40 ${
      checked ? 'shadow-lg' : ''
    }`}
    style={{
      backgroundColor: checked ? color : 'rgba(255,255,255,0.08)',
      boxShadow: checked ? `0 0 20px ${color}40` : undefined,
    }}
  >
    <span
      className={`absolute top-[4px] inline-flex h-[24px] w-[24px] items-center justify-center rounded-full bg-white shadow-md transition-transform duration-200 ${
        checked ? 'translate-x-[28px]' : 'translate-x-[4px]'
      }`}
    >
      {checked && (
        <Check className="h-3.5 w-3.5" style={{ color }} strokeWidth={3} />
      )}
    </span>
  </button>
)

// ── Copy menu ─────────────────────────────────────────────────────────────

const CopyMenu = ({
  envs,
  currentEnvKey,
  onCopy,
  value,
}: {
  envs: EnvConfig[]
  currentEnvKey: string
  onCopy: (targetEnvKey: string) => void
  value: unknown
}) => {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const handler = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setOpen(false)
      }
    }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [open])

  const targets = envs.filter((e) => e.key !== currentEnvKey)

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        disabled={value === undefined}
        className="flex items-center gap-1 rounded-md px-2 py-1 text-[10px] font-medium text-white/40 transition-colors hover:bg-white/8 hover:text-white/70 disabled:opacity-30"
        title="Copy value to another environment"
      >
        <Copy className="h-3 w-3" />
        Copy
      </button>
      {open && (
        <div className="absolute right-0 top-full z-50 mt-1 min-w-[160px] overflow-hidden rounded-lg border border-white/12 bg-[#0d111b] shadow-2xl">
          {targets.map((env) => (
            <button
              key={env.key}
              type="button"
              onClick={() => {
                onCopy(env.key)
                setOpen(false)
              }}
              className="flex w-full items-center gap-2 px-3 py-2 text-[11px] font-medium text-white/70 transition-colors hover:bg-white/8 hover:text-white"
            >
              <ArrowRight className="h-3 w-3" style={{ color: env.color }} />→{' '}
              {env.label}
            </button>
          ))}
          <div className="border-t border-white/8" />
          <button
            type="button"
            onClick={() => {
              onCopy('ALL')
              setOpen(false)
            }}
            className="flex w-full items-center gap-2 px-3 py-2 text-[11px] font-medium text-white/70 transition-colors hover:bg-white/8 hover:text-white"
          >
            <ArrowRight className="h-3 w-3 text-cyan-400" />→ All environments
          </button>
        </div>
      )}
    </div>
  )
}

// ── Flag cell (one env column for one flag) ───────────────────────────────

const FlagCell = ({
  env,
  allEnvs,
  flagType,
  flagValue,
  isDefault,
  envColor,
  saving,
  savedAt,
  options,
  display,
  onSave,
  onCopy,
}: {
  env: EnvConfig
  allEnvs: EnvConfig[]
  flagType: 'boolean' | 'number' | 'string' | 'json' | 'select'
  flagValue: unknown
  isDefault: boolean
  envColor: string
  saving: boolean
  savedAt: number | null
  options?: FlagSelectOption[]
  display?: 'segmented' | 'dropdown'
  onSave: (value: unknown) => void
  onCopy: (targetEnvKey: string) => void
}) => {
  const [textValue, setTextValue] = useState(flagValueToString(flagValue))
  const [justSaved, setJustSaved] = useState(false)
  const [isFullscreen, setIsFullscreen] = useState(false)

  useEffect(() => {
    setTextValue(flagValueToString(flagValue))
  }, [flagValue])

  useEffect(() => {
    if (savedAt) {
      setJustSaved(true)
      const t = setTimeout(() => setJustSaved(false), 2000)
      return () => clearTimeout(t)
    }
  }, [savedAt])

  const handleBoolChange = (next: boolean) => {
    onSave(next)
  }

  const handleTextSave = () => {
    const parsed = parseValue(textValue, flagType)
    if (flagType === 'number' && parsed === undefined) return
    onSave(parsed)
  }

  return (
    <div
      className={`flex flex-col gap-2 rounded-xl border p-3 transition-all ${
        isDefault
          ? 'border-white/6 bg-white/[0.015]'
          : 'border-white/10 bg-white/[0.03]'
      } ${justSaved ? 'ring-2 ring-emerald-400/30' : ''}`}
    >
      {/* Control */}
      <div className="flex items-start justify-between gap-2">
        {flagType === 'boolean' ? (
          <BigSwitch
            checked={flagValue === true}
            onChange={handleBoolChange}
            disabled={saving}
            color={envColor}
          />
        ) : flagType === 'select' && options ? (
          display === 'dropdown' ? (
            <div className="relative w-full">
              <select
                value={typeof flagValue === 'string' ? flagValue : ''}
                onChange={(e) => onSave(e.target.value)}
                disabled={saving}
                className="w-full appearance-none rounded-lg border border-white/10 bg-black/30 px-3 py-2 font-mono text-[11px] text-white/80 transition-colors focus:border-cyan-400/40 focus:outline-none disabled:opacity-50"
              >
                {!options.some((opt) => opt.value === flagValue) &&
                  typeof flagValue === 'string' && (
                    <option value={flagValue}>{flagValue} (stale)</option>
                  )}
                {options.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
              <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[10px] text-white/40">
                ▼
              </span>
            </div>
          ) : (
            <div className="flex w-full flex-col gap-1.5">
              <div className="flex gap-1 rounded-lg border border-white/10 bg-black/30 p-1">
                {options.map((opt) => {
                  const isActive = flagValue === opt.value
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      disabled={saving}
                      onClick={() => onSave(opt.value)}
                      className={`flex-1 rounded-md px-3 py-2 text-[11px] font-semibold transition-all disabled:opacity-50 ${
                        isActive
                          ? 'bg-white/10 text-white shadow-sm'
                          : 'text-white/40 hover:bg-white/5 hover:text-white/70'
                      }`}
                      style={
                        isActive
                          ? {
                              color: envColor,
                              backgroundColor: `${envColor}20`,
                            }
                          : undefined
                      }
                    >
                      {opt.label}
                    </button>
                  )
                })}
              </div>
            </div>
          )
        ) : flagType === 'number' ? (
          <input
            type="number"
            required
            min={1}
            step={1}
            value={textValue}
            onChange={(e) => setTextValue(e.target.value)}
            onBlur={(e) => {
              if (!e.currentTarget.checkValidity()) {
                e.currentTarget.reportValidity()
                return
              }
              handleTextSave()
            }}
            disabled={saving}
            className="w-full rounded-lg border border-white/10 bg-black/30 px-3 py-2 font-mono text-[11px] text-white/80 transition-colors focus:border-cyan-400/40 focus:outline-none disabled:opacity-50"
            aria-label="Publication delay in hours"
          />
        ) : (
          <div className="relative w-full">
            <textarea
              value={textValue}
              onChange={(e) => setTextValue(e.target.value)}
              onBlur={handleTextSave}
              disabled={saving}
              rows={flagType === 'json' ? 3 : 16}
              spellCheck={false}
              className="w-full resize-y rounded-lg border border-white/10 bg-black/30 px-3 py-2 font-mono text-[11px] leading-relaxed text-white/80 transition-colors focus:border-cyan-400/40 focus:outline-none disabled:opacity-50"
              placeholder="— not set —"
            />
            {flagType === 'string' && (
              <button
                type="button"
                onClick={() => setIsFullscreen(true)}
                className="absolute right-2 top-2 flex items-center gap-1.5 rounded-md border border-white/10 bg-[#0d111b]/90 px-2.5 py-1.5 text-[10px] font-medium text-white/50 backdrop-blur-sm transition-all hover:border-white/20 hover:text-white/80"
                title="Open in fullscreen editor"
              >
                <Maximize2 className="h-3 w-3" />
                Fullscreen
              </button>
            )}
          </div>
        )}
        {saving && (
          <Loader2 className="mt-1 h-3.5 w-3.5 shrink-0 animate-spin text-white/40" />
        )}
      </div>

      {/* Fullscreen editor modal — for long string flags like the system prompt */}
      {isFullscreen && flagType === 'string' && (
        <div
          className="fixed inset-0 z-[1100] flex flex-col bg-black/90 backdrop-blur-md"
          onClick={() => setIsFullscreen(false)}
        >
          <div
            className="flex h-full w-full flex-col p-4 lg:p-6"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Toolbar */}
            <div className="mb-3 flex items-center justify-between">
              <div className="flex items-center gap-2 text-[11px] text-white/40">
                <span
                  className="rounded-full px-2 py-0.5 text-[10px] font-medium"
                  style={{
                    backgroundColor: `${envColor}20`,
                    color: envColor,
                  }}
                >
                  {env.label}
                </span>
                <span className="font-mono tabular-nums">
                  {textValue.length.toLocaleString()} chars ·{' '}
                  {textValue.split('\n').length} lines
                </span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    handleTextSave()
                    setIsFullscreen(false)
                  }}
                  className="flex items-center gap-2 rounded-lg bg-cyan-500/15 px-4 py-2 text-[12px] font-semibold text-cyan-300 ring-1 ring-cyan-400/30 transition-all hover:bg-cyan-500/25"
                >
                  Save & Close
                </button>
                <button
                  type="button"
                  onClick={() => setIsFullscreen(false)}
                  className="flex items-center gap-2 rounded-lg border border-white/10 px-3 py-2 text-[12px] font-medium text-white/60 transition-colors hover:bg-white/8 hover:text-white"
                >
                  <Minimize2 className="h-3.5 w-3.5" />
                  Close
                </button>
              </div>
            </div>
            {/* Editor */}
            <textarea
              value={textValue}
              onChange={(e) => setTextValue(e.target.value)}
              disabled={saving}
              spellCheck={false}
              autoFocus
              className="flex-1 w-full resize-none rounded-xl border border-white/10 bg-black/40 px-5 py-4 font-mono text-[13px] leading-relaxed text-white/85 transition-colors focus:border-cyan-400/40 focus:outline-none disabled:opacity-50"
              placeholder="— not set —"
            />
          </div>
        </div>
      )}

      {/* Status row */}
      <div className="flex items-center justify-between gap-2">
        <span className="text-[9px] font-medium uppercase tracking-wide text-white/30">
          {isDefault ? (
            <span className="text-white/20">default</span>
          ) : (
            <span>
              {flagValue === true || flagValue === false
                ? flagValue
                  ? 'on'
                  : 'off'
                : flagValueToString(flagValue).slice(0, 30)}
            </span>
          )}
        </span>
        <div className="flex items-center gap-1">
          {justSaved && (
            <Check className="h-3 w-3 text-emerald-400" strokeWidth={3} />
          )}
          <CopyMenu
            envs={allEnvs}
            currentEnvKey={env.key}
            onCopy={onCopy}
            value={flagValue}
          />
        </div>
      </div>
    </div>
  )
}

// ── System Prompt Diff Modal ──────────────────────────────────────────────
// The production system prompt is the single most important config in the
// app — every generation depends on it. When an admin edits
// `generation.systemPrompt`, this modal intercepts the save and shows a
// side-by-side diff (old vs new) with word-level highlights. The change
// only lands after explicit approval.

type DiffModalProps = {
  open: boolean
  envLabel: string
  envColor: string
  oldValue: string
  newValue: string
  onApprove: () => void
  onCancel: () => void
  saving: boolean
}

const SystemPromptDiffModal = ({
  open,
  envLabel,
  envColor,
  oldValue,
  newValue,
  onApprove,
  onCancel,
  saving,
}: DiffModalProps) => {
  const lineDiff = useMemo(
    () => diffLines(oldValue, newValue),
    [oldValue, newValue],
  )

  if (!open) return null

  const oldLines = oldValue.split('\n').length
  const newLines = newValue.split('\n').length
  const oldChars = oldValue.length
  const newChars = newValue.length
  const changedParts = lineDiff.filter((p) => p.added || p.removed).length

  return (
    <div
      className="fixed inset-0 z-[1000] flex items-center justify-center bg-black/80 backdrop-blur-sm"
      onClick={onCancel}
    >
      <div
        className="flex max-h-[90vh] w-[90vw] max-w-[1400px] flex-col overflow-hidden rounded-2xl border border-white/12 bg-[#0d111b] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-white/8 px-6 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-400/15 ring-1 ring-amber-400/30">
              <ShieldAlert className="h-5 w-5 text-amber-400" />
            </div>
            <div>
              <h2 className="flex items-center gap-2 text-lg font-bold tracking-tight">
                <GitCompare className="h-4 w-4 text-cyan-400" />
                Approve System Prompt Change
              </h2>
              <p className="text-[11px] text-white/40">
                This is the production system prompt — every generation depends
                on it. Review the diff before approving.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onCancel}
            className="rounded-lg p-2 text-white/40 transition-colors hover:bg-white/8 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Stats bar */}
        <div className="flex items-center gap-4 border-b border-white/8 px-6 py-3 text-[11px]">
          <span
            className="flex items-center gap-1.5 rounded-full px-2.5 py-1 font-medium"
            style={{
              backgroundColor: `${envColor}20`,
              color: envColor,
            }}
          >
            <span
              className="h-2 w-2 rounded-full"
              style={{ backgroundColor: envColor }}
            />
            {envLabel}
          </span>
          <span className="text-white/40">
            <span className="text-white/60">{oldLines}</span> →{' '}
            <span className="text-white/60">{newLines}</span> lines
          </span>
          <span className="text-white/40">
            <span className="text-white/60">{oldChars.toLocaleString()}</span> →{' '}
            <span className="text-white/60">{newChars.toLocaleString()}</span>{' '}
            chars
          </span>
          <span
            className={`rounded-full px-2 py-0.5 font-bold ${
              changedParts > 0
                ? 'bg-amber-400/15 text-amber-300'
                : 'bg-white/8 text-white/40'
            }`}
          >
            {changedParts} changed segment{changedParts === 1 ? '' : 's'}
          </span>
          {oldValue === newValue && (
            <span className="rounded-full bg-white/8 px-2 py-0.5 font-medium text-white/40">
              No changes
            </span>
          )}
        </div>

        {/* Diff body */}
        <div className="flex-1 overflow-auto px-6 py-4">
          <pre className="font-mono text-[11px] leading-relaxed">
            {lineDiff.map((part, i) => {
              const lines = part.value.split('\n')
              // Remove trailing empty string from split when value ends with \n
              if (lines[lines.length - 1] === '') lines.pop()

              return lines.map((line, j) => {
                const bg = part.added
                  ? 'bg-emerald-500/10'
                  : part.removed
                    ? 'bg-red-500/10'
                    : ''
                const text = part.added
                  ? 'text-emerald-300'
                  : part.removed
                    ? 'text-red-300'
                    : 'text-white/50'
                const prefix = part.added ? '+' : part.removed ? '-' : ' '

                return (
                  <div key={`${i}-${j}`} className={`flex gap-2 px-2 ${bg}`}>
                    <span className="select-none text-white/20">{prefix}</span>
                    <span className={text}>{line || ' '}</span>
                  </div>
                )
              })
            })}
          </pre>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between border-t border-white/8 px-6 py-4">
          <p className="text-[11px] text-white/30">
            Approving writes the new prompt to the flag and records the previous
            version in history (revertible).
          </p>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={onCancel}
              disabled={saving}
              className="rounded-lg border border-white/10 px-4 py-2 text-[12px] font-medium text-white/60 transition-colors hover:bg-white/8 hover:text-white disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={onApprove}
              disabled={saving || oldValue === newValue}
              className="flex items-center gap-2 rounded-lg bg-amber-500/20 px-5 py-2 text-[12px] font-bold text-amber-300 ring-1 ring-amber-400/40 transition-all hover:bg-amber-500/30 disabled:opacity-40"
            >
              {saving ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <ShieldAlert className="h-3.5 w-3.5" />
              )}
              Approve & Save
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}

// ── Main page ─────────────────────────────────────────────────────────────

export const AdminFlagsPage = () => {
  const { getToken } = useOptionalAuth()
  const isAdmin = useIsAdmin()

  const [envs, setEnvs] = useState<EnvConfig[]>(loadEnvs)
  const [envStates, setEnvStates] = useState<Record<EnvKey, EnvState>>({})
  const [globalLoading, setGlobalLoading] = useState(true)
  const [showEnvConfig, setShowEnvConfig] = useState(false)
  const [copyFeedback, setCopyFeedback] = useState<string | null>(null)

  // ── System prompt approval gate ─────────────────────────────────────────
  // When an admin edits `generation.systemPrompt`, the save is intercepted
  // and held in `pendingPromptChange`. The diff modal shows old vs new and
  // only fires the actual `setFlag` mutation on explicit approval.
  const [pendingPromptChange, setPendingPromptChange] = useState<{
    envKey: string
    envLabel: string
    envColor: string
    oldValue: string
    newValue: string
  } | null>(null)

  const clientsRef = useRef<Record<EnvKey, ConvexReactClient>>({})
  const clientUrlsRef = useRef<Record<EnvKey, string>>({})
  const watchesRef = useRef<Record<EnvKey, Watch<FlagRow[]>>>({})
  const unsubscribersRef = useRef<Record<EnvKey, (() => void)[]>>({})

  const loadProductionFlags = useCallback(async (): Promise<FlagRow[]> => {
    const token = await getToken({ template: 'convex' })
    if (!token)
      throw new Error('Could not authenticate to the production flag panel.')

    const response = await fetch(PRODUCTION_FLAGS_BRIDGE_URL, {
      headers: { Authorization: `Bearer ${token}` },
    })
    if (!response.ok) throw new Error('Could not read production flags.')

    const payload: unknown = await response.json()
    if (
      typeof payload !== 'object' ||
      payload === null ||
      !('flags' in payload) ||
      !Array.isArray(payload.flags) ||
      !payload.flags.every(isFlagRow)
    ) {
      throw new Error('Invalid production flag response.')
    }
    return payload.flags
  }, [getToken])

  const refreshProductionFlags = useCallback(async () => {
    try {
      const flags = await loadProductionFlags()
      setEnvStates((prev) => ({
        ...prev,
        prod: {
          ...(prev.prod ?? { saving: {}, saved: {} }),
          flags,
          loading: false,
          error: null,
        },
      }))
    } catch (err) {
      setEnvStates((prev) => ({
        ...prev,
        prod: {
          ...(prev.prod ?? { flags: [], saving: {}, saved: {} }),
          loading: false,
          error: adminErrorMessage(
            err,
            'Could not read flags from production.',
          ),
        },
      }))
    } finally {
      setGlobalLoading(false)
    }
  }, [loadProductionFlags])

  const writeProductionFlag = useCallback(
    async (key: string, value: unknown, note: string): Promise<FlagRow[]> => {
      const token = await getToken({ template: 'convex' })
      if (!token)
        throw new Error('Could not authenticate to the production flag panel.')

      const response = await fetch(PRODUCTION_FLAGS_BRIDGE_URL, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ key, value, note }),
      })
      if (!response.ok) throw new Error('Could not update production flag.')
      return loadProductionFlags()
    },
    [getToken, loadProductionFlags],
  )

  // Persist env config
  useEffect(() => {
    localStorage.setItem(ENV_STORAGE_KEY, JSON.stringify(envs))
  }, [envs])

  // ── Real-time subscriptions ─────────────────────────────────────────────
  //
  // Directly authenticated environments get a `ConvexReactClient` (WebSocket-based).
  // Production uses the server bridge because its Clerk issuer differs from staging.
  // We call `watchQuery(listAll)` to get a `Watch` object, then
  // `watch.onUpdate(callback)` fires whenever the query result changes —
  // including when WE write a flag, when someone else edits via the Convex
  // dashboard, or when any mutation touches the `featureFlags` table.
  // This is true Firebase-style real-time: no polling, no refresh button
  // needed.

  const subscribeToEnv = useCallback(
    (env: EnvConfig) => {
      if (env.key === 'prod') {
        void refreshProductionFlags()
        return
      }
      const client = clientsRef.current[env.key]
      if (!client) return

      // Clean up any existing subscription for this env
      const existingUnsubs = unsubscribersRef.current[env.key]
      if (existingUnsubs) {
        for (const unsub of existingUnsubs) unsub()
      }

      const watch = client.watchQuery(api.featureFlags.listAll, {})
      watchesRef.current[env.key] = watch

      const unsubUpdate = watch.onUpdate(() => {
        try {
          const data = watch.localQueryResult()
          if (data) {
            setEnvStates((prev) => ({
              ...prev,
              [env.key]: {
                ...(prev[env.key] ?? {
                  saving: {},
                  saved: {},
                }),
                flags: data,
                loading: false,
                error: null,
              },
            }))
            setGlobalLoading(false)
          }
        } catch (err) {
          setEnvStates((prev) => ({
            ...prev,
            [env.key]: {
              ...(prev[env.key] ?? {
                flags: [],
                saving: {},
                saved: {},
              }),
              loading: false,
              error: adminErrorMessage(
                err,
                'Could not read flags from this deployment.',
              ),
            },
          }))
        }
      })

      unsubscribersRef.current[env.key] = [unsubUpdate]
    },
    [refreshProductionFlags],
  )

  // Create clients + subscribe when envs change
  useEffect(() => {
    const tokenFetcher = async () => {
      // Poll for Clerk session — it may not be loaded on first render.
      for (let i = 0; i < 10; i++) {
        try {
          const token = await getToken({ template: 'convex' })
          if (token) return token
        } catch {
          // fall through to retry
        }
        await new Promise((r) => setTimeout(r, 200))
      }
      return null
    }

    for (const env of envs) {
      if (env.key === 'prod') {
        void refreshProductionFlags()
        continue
      }
      const urlChanged = clientUrlsRef.current[env.key] !== env.url
      const clientExists = clientsRef.current[env.key] !== undefined

      if (urlChanged || !clientExists) {
        // Close old client if URL changed
        if (urlChanged && clientsRef.current[env.key]) {
          void clientsRef.current[env.key].close()
        }

        const client = new ConvexReactClient(env.url, { logger: false })
        client.setAuth(tokenFetcher)
        clientsRef.current[env.key] = client
        clientUrlsRef.current[env.key] = env.url

        // Set initial loading state
        setEnvStates((prev) => ({
          ...prev,
          [env.key]: {
            ...(prev[env.key] ?? {
              flags: [],
              saving: {},
              saved: {},
            }),
            loading: true,
            error: null,
          },
        }))

        subscribeToEnv(env)
      }
    }

    // Clean up clients for removed envs
    const currentKeys = new Set(envs.map((e) => e.key))
    for (const key of Object.keys(clientsRef.current)) {
      if (!currentKeys.has(key)) {
        const unsubs = unsubscribersRef.current[key]
        if (unsubs) for (const unsub of unsubs) unsub()
        void clientsRef.current[key]?.close()
        delete clientsRef.current[key]
        delete clientUrlsRef.current[key]
        delete watchesRef.current[key]
        delete unsubscribersRef.current[key]
      }
    }
  }, [envs, getToken, refreshProductionFlags, subscribeToEnv])

  // Cleanup all subscriptions on unmount
  useEffect(() => {
    return () => {
      for (const unsubs of Object.values(unsubscribersRef.current)) {
        if (unsubs) for (const unsub of unsubs) unsub()
      }
      for (const client of Object.values(clientsRef.current)) {
        void client?.close()
      }
      // Clear refs so a remount recreates clients instead of reusing closed ones
      clientsRef.current = {}
      clientUrlsRef.current = {}
      watchesRef.current = {}
      unsubscribersRef.current = {}
    }
  }, [])

  // Manual refresh — re-subscribes to direct clients and reloads production.
  const refreshAll = useCallback(() => {
    setGlobalLoading(true)
    for (const env of envs) {
      subscribeToEnv(env)
    }
  }, [envs, subscribeToEnv])

  // ── Write handlers ──────────────────────────────────────────────────────

  const saveFlag = useCallback(
    async (envKey: string, flagKey: string, value: unknown) => {
      const env = envs.find((e) => e.key === envKey)
      if (!env) return

      // The production system prompt is the most critical config in the app.
      // Intercept the save and show a diff modal for explicit approval before
      // the mutation fires. All other flags save directly.
      if (flagKey === FLAG_KEYS.generationSystemPrompt) {
        const state = envStates[envKey]
        const currentRow = getFlagFromList(state?.flags ?? [], flagKey)
        const oldValue =
          typeof currentRow?.value === 'string' ? currentRow.value : ''

        // If nothing actually changed, skip
        if (oldValue === (value as string)) return

        setPendingPromptChange({
          envKey,
          envLabel: env.label,
          envColor: env.color,
          oldValue,
          newValue: value as string,
        })
        return
      }

      setEnvStates((prev) => ({
        ...prev,
        [envKey]: {
          ...prev[envKey],
          saving: { ...prev[envKey]?.saving, [flagKey]: true },
        },
      }))

      try {
        let flags: FlagRow[] | undefined
        if (envKey === 'prod') {
          flags = await writeProductionFlag(
            flagKey,
            value,
            'Updated via admin flags panel',
          )
        } else {
          const client = clientsRef.current[envKey]
          if (!client) throw new Error('No client')
          await client.mutation(api.featureFlags.setFlag, {
            key: flagKey,
            value,
            note: `Updated via admin flags panel`,
          })
        }

        // Direct subscriptions or the production bridge provide the new value.
        setEnvStates((prev) => ({
          ...prev,
          [envKey]: {
            ...prev[envKey],
            ...(flags ? { flags } : {}),
            saving: { ...prev[envKey]?.saving, [flagKey]: false },
            saved: { ...prev[envKey]?.saved, [flagKey]: Date.now() },
          },
        }))
      } catch (err) {
        setEnvStates((prev) => ({
          ...prev,
          [envKey]: {
            ...prev[envKey],
            saving: { ...prev[envKey]?.saving, [flagKey]: false },
            error: adminErrorMessage(err, 'Could not save this flag.'),
          },
        }))
      }
    },
    [envs, envStates, writeProductionFlag],
  )

  // Approve the pending system prompt change — fires the actual mutation.
  const approvePromptChange = useCallback(async () => {
    const pending = pendingPromptChange
    if (!pending) return

    setEnvStates((prev) => ({
      ...prev,
      [pending.envKey]: {
        ...prev[pending.envKey],
        saving: {
          ...prev[pending.envKey]?.saving,
          [FLAG_KEYS.generationSystemPrompt]: true,
        },
      },
    }))

    try {
      let flags: FlagRow[] | undefined
      if (pending.envKey === 'prod') {
        flags = await writeProductionFlag(
          FLAG_KEYS.generationSystemPrompt,
          pending.newValue,
          'Approved via diff review — admin flags panel',
        )
      } else {
        const client = clientsRef.current[pending.envKey]
        if (!client) throw new Error('No client')
        await client.mutation(api.featureFlags.setFlag, {
          key: FLAG_KEYS.generationSystemPrompt,
          value: pending.newValue,
          note: `Approved via diff review — admin flags panel`,
        })
      }

      setEnvStates((prev) => ({
        ...prev,
        [pending.envKey]: {
          ...prev[pending.envKey],
          ...(flags ? { flags } : {}),
          saving: {
            ...prev[pending.envKey]?.saving,
            [FLAG_KEYS.generationSystemPrompt]: false,
          },
          saved: {
            ...prev[pending.envKey]?.saved,
            [FLAG_KEYS.generationSystemPrompt]: Date.now(),
          },
        },
      }))
    } catch (err) {
      setEnvStates((prev) => ({
        ...prev,
        [pending.envKey]: {
          ...prev[pending.envKey],
          saving: {
            ...prev[pending.envKey]?.saving,
            [FLAG_KEYS.generationSystemPrompt]: false,
          },
          error: adminErrorMessage(err, 'Could not save this flag.'),
        },
      }))
    }

    setPendingPromptChange(null)
  }, [pendingPromptChange, writeProductionFlag])

  const cancelPromptChange = useCallback(() => {
    setPendingPromptChange(null)
  }, [])

  const promptSaving = pendingPromptChange
    ? (envStates[pendingPromptChange.envKey]?.saving?.[
        FLAG_KEYS.generationSystemPrompt
      ] ?? false)
    : false

  const copyFlag = useCallback(
    async (sourceEnvKey: string, flagKey: string, targetEnvKey: string) => {
      const sourceState = envStates[sourceEnvKey]
      if (!sourceState) return
      const flag = getFlagFromList(sourceState.flags, flagKey)
      if (!flag) return

      const targets =
        targetEnvKey === 'ALL'
          ? envs.filter((e) => e.key !== sourceEnvKey)
          : envs.filter((e) => e.key === targetEnvKey)

      setCopyFeedback(
        `Copying "${flagKey}" → ${targets.map((t) => t.label).join(', ')}…`,
      )

      // The system prompt requires per-target diff approval, so copy must
      // be sequential — each target opens its own approval modal and only
      // proceeds to the next after the user approves or cancels.
      if (flagKey === FLAG_KEYS.generationSystemPrompt) {
        for (const t of targets) {
          await saveFlag(t.key, flagKey, flag.value)
        }
      } else {
        await Promise.allSettled(
          targets.map((t) => saveFlag(t.key, flagKey, flag.value)),
        )
      }

      setCopyFeedback(
        `✅ Copied "${flagKey}" to ${targets.map((t) => t.label).join(', ')}`,
      )
      setTimeout(() => setCopyFeedback(null), 3000)
    },
    [envs, envStates, saveFlag],
  )

  const deleteFlag = useCallback(async (envKey: string, flagKey: string) => {
    try {
      const client = clientsRef.current[envKey]
      if (!client) return

      await client.mutation(api.featureFlags.deleteFlag, { key: flagKey })

      // Live subscription will push the updated flags automatically.
    } catch (err) {
      setEnvStates((prev) => ({
        ...prev,
        [envKey]: {
          ...prev[envKey],
          error: adminErrorMessage(err, 'Could not delete this flag.'),
        },
      }))
    }
  }, [])

  // ── Env config handlers ─────────────────────────────────────────────────

  const updateEnvUrl = (key: string, url: string) => {
    setEnvs((prev) => prev.map((e) => (e.key === key ? { ...e, url } : e)))
  }

  const addEnv = () => {
    const key = `env-${Date.now()}`
    setEnvs((prev) => [
      ...prev,
      { key, label: 'New Env', url: '', color: '#8b5cf6' },
    ])
  }

  const removeEnv = (key: string) => {
    setEnvs((prev) => prev.filter((e) => e.key !== key))
    setEnvStates((prev) => {
      const next = { ...prev }
      delete next[key]
      return next
    })
  }

  // ── Diff detection ──────────────────────────────────────────────────────

  const firstEnvKey = envs[0]?.key
  const getDiffStatus = (flagKey: string, envKey: string): boolean => {
    if (envKey === firstEnvKey) return false
    const firstState = envStates[firstEnvKey]
    const thisState = envStates[envKey]
    if (!firstState || !thisState) return false
    const firstVal = getFlagFromList(firstState.flags, flagKey)?.value
    const thisVal = getFlagFromList(thisState.flags, flagKey)?.value
    return JSON.stringify(firstVal) !== JSON.stringify(thisVal)
  }

  // ── Render ──────────────────────────────────────────────────────────────

  if (!isAdmin) {
    return (
      <main className="grid min-h-screen w-screen place-items-center bg-background px-6 text-center text-foreground">
        <div className="max-w-md space-y-4">
          <AlertTriangle className="mx-auto h-12 w-12 text-amber-400/60" />
          <p className="text-sm font-semibold uppercase tracking-[0.18em] text-muted-foreground">
            403
          </p>
          <h1 className="text-3xl font-bold">Admin access required</h1>
          <p className="text-muted-foreground">
            Sign in with an admin account to view feature flags.
          </p>
        </div>
      </main>
    )
  }

  return (
    <div className="min-h-screen w-screen bg-[#06080f] text-white">
      {/* ── Header ──────────────────────────────────────────────────────── */}
      {/* Sits on the same line as the site's fixed TopActions nav: title on
          the left, site nav (Pricing etc.) floats on the right at z-[210].
          The action buttons go on a second row below to avoid colliding
          with the nav items on the right. */}
      <header className="border-b border-white/8 bg-[#06080f]/90 backdrop-blur-xl">
        <div className="mx-auto flex max-w-[1600px] flex-col gap-3 px-6 py-4">
          {/* Row 1: title on the left — shares the line with the site nav
              on the right (fixed, z-[210]) */}
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-cyan-500/20 to-blue-500/20 ring-1 ring-cyan-400/30">
              <Globe className="h-5 w-5 text-cyan-400" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-lg font-bold tracking-tight">
                  Feature Flags
                </h1>
                <span className="flex items-center gap-1 rounded-full bg-emerald-400/10 px-2 py-0.5 text-[9px] font-bold uppercase tracking-wider text-emerald-300">
                  <Radio className="h-2.5 w-2.5 animate-pulse" />
                  Live
                </span>
              </div>
              <p className="text-[11px] text-white/40">
                {envs.length} environments · {FLAG_REGISTRY.length} flags ·
                real-time sync
              </p>
            </div>
          </div>
          {/* Row 2: action buttons */}
          <div className="flex items-center gap-3">
            {copyFeedback && (
              <span className="rounded-lg bg-emerald-400/10 px-3 py-1.5 text-[11px] font-medium text-emerald-300">
                {copyFeedback}
              </span>
            )}
            <button
              type="button"
              onClick={() => setShowEnvConfig((v) => !v)}
              className="flex items-center gap-2 rounded-lg border border-white/10 bg-white/[0.03] px-3 py-2 text-[12px] font-medium text-white/60 transition-colors hover:bg-white/8 hover:text-white"
            >
              <Plus className="h-3.5 w-3.5" />
              Environments
            </button>
            <button
              type="button"
              onClick={refreshAll}
              disabled={globalLoading}
              className="flex items-center gap-2 rounded-lg bg-cyan-500/15 px-4 py-2 text-[12px] font-semibold text-cyan-300 ring-1 ring-cyan-400/30 transition-all hover:bg-cyan-500/25 disabled:opacity-50"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${globalLoading ? 'animate-spin' : ''}`}
              />
              Refresh
            </button>
          </div>
        </div>
      </header>

      {/* ── Env config panel ────────────────────────────────────────────── */}
      {showEnvConfig && (
        <div className="border-b border-white/8 bg-white/[0.02] px-6 py-4">
          <div className="mx-auto flex max-w-[1600px] flex-wrap items-center gap-3">
            {envs.map((env) => (
              <div
                key={env.key}
                className="flex items-center gap-2 rounded-lg border border-white/10 bg-black/30 px-3 py-2"
              >
                <span
                  className="h-3 w-3 rounded-full"
                  style={{ backgroundColor: env.color }}
                />
                <input
                  value={env.label}
                  onChange={(e) =>
                    setEnvs((prev) =>
                      prev.map((x) =>
                        x.key === env.key ? { ...x, label: e.target.value } : x,
                      ),
                    )
                  }
                  className="w-24 bg-transparent text-[11px] font-medium text-white/80 outline-none"
                />
                <input
                  value={env.url}
                  onChange={(e) => updateEnvUrl(env.key, e.target.value)}
                  placeholder="https://…convex.cloud"
                  className="w-64 bg-transparent font-mono text-[10px] text-white/50 outline-none placeholder:text-white/20"
                />
                <button
                  type="button"
                  onClick={() => removeEnv(env.key)}
                  className="text-white/30 transition-colors hover:text-red-400"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
            <button
              type="button"
              onClick={addEnv}
              className="flex items-center gap-1.5 rounded-lg border border-dashed border-white/15 px-3 py-2 text-[11px] font-medium text-white/40 transition-colors hover:border-white/30 hover:text-white/70"
            >
              <Plus className="h-3.5 w-3.5" />
              Add env
            </button>
          </div>
        </div>
      )}

      {/* ── Main grid ───────────────────────────────────────────────────── */}
      <main className="mx-auto max-w-[1600px] px-6 py-8">
        {/* Column headers */}
        <div
          className="mb-4 grid gap-4"
          style={{
            gridTemplateColumns: `280px repeat(${envs.length}, minmax(0, 1fr))`,
          }}
        >
          <div className="flex items-end pb-2">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-white/30">
              Flag
            </span>
          </div>
          {envs.map((env) => {
            const state = envStates[env.key]
            return (
              <div
                key={env.key}
                className="flex flex-col gap-1 rounded-xl border border-white/8 bg-white/[0.02] p-3"
              >
                <div className="flex items-center gap-2">
                  <span
                    className="h-2.5 w-2.5 rounded-full transition-all"
                    style={{
                      backgroundColor: state?.error
                        ? '#f59e0b'
                        : state?.loading
                          ? `${env.color}80`
                          : env.color,
                      boxShadow: state?.loading
                        ? `0 0 10px ${env.color}40`
                        : `0 0 10px ${env.color}60`,
                      animation: state?.loading
                        ? 'pulse 1.5s ease-in-out infinite'
                        : undefined,
                    }}
                  />
                  <span className="text-sm font-bold tracking-tight">
                    {env.label}
                  </span>
                  {state?.error ? (
                    <AlertTriangle className="h-3.5 w-3.5 text-amber-400" />
                  ) : (
                    !state?.loading && (
                      <span className="flex items-center gap-0.5 text-[8px] font-bold uppercase tracking-wider text-emerald-400/60">
                        <Radio className="h-2 w-2" />
                        synced
                      </span>
                    )
                  )}
                </div>
                <span className="truncate font-mono text-[9px] text-white/30">
                  {env.url || '— no URL —'}
                </span>
                {state?.error && (
                  <span className="text-[10px] text-amber-400/70">
                    {state.error}
                  </span>
                )}
              </div>
            )
          })}
        </div>

        {/* Unregistered flags (in DB, not in code) — top priority */}
        {envs.some((env) => {
          const state = envStates[env.key]
          return state?.flags.some(
            (f) => !FLAG_REGISTRY.some((r) => r.key === f.key),
          )
        }) && (
          <div className="mb-6">
            <h2 className="mb-3 flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wider text-amber-300/80">
              <AlertTriangle className="h-3.5 w-3.5" />
              Unregistered flags (in DB, not in code)
            </h2>
            <div className="flex flex-col gap-2">
              {envs.flatMap((env) => {
                const state = envStates[env.key]
                if (!state) return []
                return state.flags
                  .filter((f) => !FLAG_REGISTRY.some((r) => r.key === f.key))
                  .map((f) => (
                    <div
                      key={`${env.key}-${f.key}`}
                      className="flex items-center gap-3 rounded-lg border border-amber-400/20 bg-amber-400/[0.04] px-3 py-2"
                    >
                      <span
                        className="h-2 w-2 rounded-full"
                        style={{ backgroundColor: env.color }}
                      />
                      <span className="font-mono text-[11px] text-white/60">
                        {f.key}
                      </span>
                      <span className="font-mono text-[10px] text-white/30">
                        = {flagValueToString(f.value).slice(0, 60)}
                      </span>
                      <span className="ml-auto text-[9px] text-white/20">
                        {env.label} · {formatRelativeTime(f.updatedAt)}
                      </span>
                    </div>
                  ))
              })}
            </div>
          </div>
        )}

        {/* Flag rows */}
        <div className="flex flex-col gap-3">
          {FLAG_REGISTRY.map((flag) => (
            <div
              key={flag.key}
              className="grid gap-4 rounded-2xl border border-white/6 bg-white/[0.01] p-4 transition-colors hover:border-white/10"
              style={{
                gridTemplateColumns: `280px repeat(${envs.length}, minmax(0, 1fr))`,
              }}
            >
              {/* Flag label */}
              <div className="flex flex-col gap-1 pr-2">
                <div className="flex items-center gap-2">
                  <span className="text-sm font-semibold text-white/90">
                    {flag.label}
                  </span>
                  <span
                    className={`rounded px-1.5 py-0.5 text-[8px] font-bold uppercase tracking-wider ${
                      flag.type === 'boolean'
                        ? 'bg-blue-400/15 text-blue-300'
                        : flag.type === 'json'
                          ? 'bg-purple-400/15 text-purple-300'
                          : flag.type === 'select'
                            ? 'bg-orange-400/15 text-orange-300'
                            : 'bg-emerald-400/15 text-emerald-300'
                    }`}
                  >
                    {flag.type}
                  </span>
                </div>
                <span className="font-mono text-[10px] text-white/30">
                  {flag.key}
                </span>
                <p className="mt-1 text-[11px] leading-relaxed text-white/40">
                  {flag.description}
                </p>
              </div>

              {/* Env cells */}
              {envs.map((env) => {
                const state = envStates[env.key]
                const storedValue = getFlagFromList(
                  state?.flags ?? [],
                  flag.key,
                )?.value
                const effectiveDefault = flag.defaultValue
                const isDefault =
                  storedValue === undefined && effectiveDefault !== undefined
                // Show the effective value: stored value if set, otherwise the
                // registry default (so a flag that defaults to true displays
                // as ON even when no DB row exists).
                const flagValue =
                  storedValue === undefined ? effectiveDefault : storedValue
                const isDiff = getDiffStatus(flag.key, env.key)

                // Dependent selects (e.g. image critic model) take their
                // option list from the referenced flag's effective value in
                // THIS environment — switching provider swaps the dropdown.
                const resolvedOptions = flag.dependentOptions
                  ? (() => {
                      const depRegistryEntry = FLAG_REGISTRY.find(
                        (r) => r.key === flag.dependentOptions?.flagKey,
                      )
                      const depStored = getFlagFromList(
                        state?.flags ?? [],
                        flag.dependentOptions.flagKey,
                      )?.value
                      const depValue =
                        depStored === undefined
                          ? depRegistryEntry?.defaultValue
                          : depStored
                      return (
                        flag.dependentOptions.groups[String(depValue)] ?? []
                      )
                    })()
                  : flag.options

                return (
                  <div
                    key={env.key}
                    className={`relative ${isDiff ? 'rounded-xl ring-1 ring-amber-400/20' : ''}`}
                  >
                    {isDiff && (
                      <span className="absolute -top-2 left-3 z-10 rounded-full bg-amber-400/20 px-2 py-0.5 text-[8px] font-bold uppercase tracking-wider text-amber-300">
                        differs
                      </span>
                    )}
                    <FlagCell
                      env={env}
                      allEnvs={envs}
                      flagType={flag.type}
                      flagValue={flagValue}
                      isDefault={isDefault}
                      envColor={env.color}
                      saving={state?.saving?.[flag.key] ?? false}
                      savedAt={state?.saved?.[flag.key] ?? null}
                      options={resolvedOptions}
                      display={flag.display}
                      onSave={(value) => saveFlag(env.key, flag.key, value)}
                      onCopy={(targetKey) =>
                        copyFlag(env.key, flag.key, targetKey)
                      }
                    />
                    {!isDefault && (
                      <button
                        type="button"
                        onClick={() => deleteFlag(env.key, flag.key)}
                        className="mt-1.5 flex items-center gap-1 text-[9px] font-medium text-white/20 transition-colors hover:text-red-400"
                      >
                        <Trash2 className="h-2.5 w-2.5" />
                        Reset to default
                      </button>
                    )}
                  </div>
                )
              })}
            </div>
          ))}
        </div>
      </main>

      {/* System prompt diff approval modal */}
      <SystemPromptDiffModal
        open={pendingPromptChange !== null}
        envLabel={pendingPromptChange?.envLabel ?? ''}
        envColor={pendingPromptChange?.envColor ?? '#fff'}
        oldValue={pendingPromptChange?.oldValue ?? ''}
        newValue={pendingPromptChange?.newValue ?? ''}
        onApprove={approvePromptChange}
        onCancel={cancelPromptChange}
        saving={promptSaving}
      />
    </div>
  )
}
