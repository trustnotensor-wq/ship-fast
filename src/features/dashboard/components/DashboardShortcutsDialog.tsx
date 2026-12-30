import { Command, CornerDownLeft, Keyboard, PanelRight } from 'lucide-react'

import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog'

const shortcuts = [
  { icon: PanelRight, keys: ['⌘', 'B'], label: 'Open or close site tools' },
  { icon: Command, keys: ['⌘', 'K'], label: 'Open the AI editor' },
  { icon: CornerDownLeft, keys: ['Esc'], label: 'Hide the AI editor' },
] as const

export const DashboardShortcutsDialog = () => (
  <Dialog>
    <DialogTrigger asChild>
      <button
        type="button"
        className="grid size-8 place-items-center rounded-lg text-white/50 transition-colors hover:bg-white/[0.08] hover:text-white"
        aria-label="Show keyboard shortcuts"
      >
        <Keyboard className="size-4" strokeWidth={1.8} />
      </button>
    </DialogTrigger>
    <DialogContent className="border-white/10 bg-[#0c1018]/96 p-5 text-white shadow-[0_24px_80px_rgba(0,0,0,0.5)] backdrop-blur-xl sm:max-w-sm">
      <DialogHeader>
        <DialogTitle className="flex items-center gap-2 text-sm font-semibold uppercase tracking-[0.1em] text-white">
          <Keyboard className="size-4 text-cyan-200" />
          Keyboard shortcuts
        </DialogTitle>
      </DialogHeader>
      <div className="grid gap-2 pt-2">
        {shortcuts.map(({ icon: Icon, keys, label }) => (
          <div
            key={label}
            className="flex items-center gap-3 rounded-xl border border-white/8 bg-white/[0.04] px-3 py-2.5"
          >
            <Icon className="size-4 shrink-0 text-cyan-200" strokeWidth={1.8} />
            <span className="min-w-0 flex-1 text-sm text-white/72">
              {label}
            </span>
            <span className="flex shrink-0 items-center gap-1">
              {keys.map((key) => (
                <kbd
                  key={key}
                  className="rounded-md border border-white/12 bg-black/25 px-1.5 py-1 font-mono text-[10px] text-white/72"
                >
                  {key}
                </kbd>
              ))}
            </span>
          </div>
        ))}
      </div>
      <p className="mt-1 text-xs text-white/42">
        Use Ctrl instead of ⌘ on Windows and Linux.
      </p>
    </DialogContent>
  </Dialog>
)
