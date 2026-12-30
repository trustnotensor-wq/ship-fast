'use client'

import { type ReactNode, type ReactElement, useEffect, useState } from 'react'
import { Palette, Check, Sun, Moon } from 'lucide-react'

import {
  Popover,
  PopoverTrigger,
  PopoverContent,
} from '@/components/ui/popover'
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandItem,
  CommandList,
} from '@/components/ui/command'
import { ScrollArea } from '@/components/ui/scroll-area'
import { THEME_CATALOG } from '@ship-fast/engine/theme-apply.js'
import { defaultPresets } from '@ship-fast/engine/theme-presets.js'
import { cn } from '@/lib/utils'

export interface ThemePickerProps {
  value: string | null
  isDark: boolean
  onSelect: (name: string) => void
  onToggleMode: () => void
  open?: boolean
  onOpenChange?: (open: boolean) => void
  trigger?: ReactElement
  /**
   * Which side of the trigger the popover opens on. Defaults to "bottom"
   * (suitable for horizontal bars like TopBar). Pass "left" when the picker
   * lives in a vertical side rail so the panel opens toward the content area.
   */
  popoverSide?: 'top' | 'bottom' | 'left' | 'right'
  popoverAlign?: 'start' | 'center' | 'end'
  popoverSideOffset?: number
  popoverClassName?: string
}

function Swatch({ color }: { color: string }) {
  return (
    <div
      style={{ backgroundColor: color }}
      className="size-2.5 rounded-sm border border-border/60"
    />
  )
}

export interface ThemePickerContentProps {
  value: string | null
  isDark: boolean
  onSelect: (name: string) => void
  onToggleMode: () => void
  /** Optional header rendered inside the Command wrapper (e.g. search input). */
  header?: ReactNode
  /** Whether to show the mode toggle row at the top. Default true. */
  showModeToggle?: boolean
}

/**
 * Inline theme picker content — the mode toggle + searchable theme list.
 * Used directly inside panels/popovers without an extra popover wrapper.
 */
export function ThemePickerContent({
  value,
  isDark,
  onSelect,
  onToggleMode,
  header,
  showModeToggle = true,
}: ThemePickerContentProps) {
  const mode = isDark ? 'dark' : 'light'
  const [activeTheme, setActiveTheme] = useState(value ?? '')

  useEffect(() => {
    setActiveTheme(value ?? '')
  }, [value])

  return (
    <Command value={activeTheme} onValueChange={setActiveTheme}>
      {header}
      {showModeToggle && (
        <div className="border-b border-white/8 p-1">
          <button
            type="button"
            onClick={onToggleMode}
            className="flex w-full items-center gap-2 rounded-sm px-2 py-1.5 text-sm text-white/70 hover:bg-white/[0.06] hover:text-white"
          >
            {isDark ? <Sun className="size-4" /> : <Moon className="size-4" />}
            {isDark ? 'Light mode' : 'Dark mode'}
          </button>
        </div>
      )}
      <CommandList>
        <ScrollArea className="max-h-[360px]">
          <CommandEmpty>No theme found.</CommandEmpty>
          <CommandGroup>
            <CommandItem
              value="default"
              onSelect={() => onSelect('')}
              className="gap-2"
            >
              <div className="flex items-center gap-1">
                <Swatch color="var(--primary)" />
                <Swatch color="var(--foreground)" />
                <Swatch color="var(--background)" />
                <Swatch color="var(--border)" />
              </div>
              <span className="truncate">Default (AI-generated)</span>
              <Check
                className={cn(
                  'ml-auto size-4',
                  !value ? 'opacity-100' : 'opacity-0',
                )}
              />
            </CommandItem>
            {THEME_CATALOG.map((entry) => {
              const styles = defaultPresets[entry.name]?.styles[mode]
              return (
                <CommandItem
                  key={entry.name}
                  value={entry.name}
                  onSelect={() => onSelect(entry.name)}
                  className="gap-2"
                >
                  <div className="flex items-center gap-1">
                    <Swatch color={styles?.primary ?? '#888'} />
                    <Swatch color={styles?.secondary ?? '#888'} />
                    <Swatch color={styles?.accent ?? '#888'} />
                    <Swatch color={styles?.border ?? '#888'} />
                  </div>
                  <span className="truncate">{entry.label}</span>
                  <Check
                    className={cn(
                      'ml-auto size-4',
                      value === entry.name ? 'opacity-100' : 'opacity-0',
                    )}
                  />
                </CommandItem>
              )
            })}
          </CommandGroup>
        </ScrollArea>
      </CommandList>
    </Command>
  )
}

export default function ThemePicker({
  value,
  isDark,
  onSelect,
  onToggleMode,
  open,
  onOpenChange,
  trigger,
  popoverSide = 'bottom',
  popoverAlign = 'end',
  popoverSideOffset = 4,
  popoverClassName,
}: ThemePickerProps) {
  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <PopoverTrigger asChild>
        {trigger ? (
          trigger
        ) : (
          <button
            type="button"
            title="Theme"
            className="inline-flex size-7 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground"
          >
            <Palette className="size-4" />
          </button>
        )}
      </PopoverTrigger>
      <PopoverContent
        align={popoverAlign}
        side={popoverSide}
        sideOffset={popoverSideOffset}
        className={cn('w-72 p-0', popoverClassName)}
      >
        <ThemePickerContent
          value={value}
          isDark={isDark}
          onSelect={onSelect}
          onToggleMode={onToggleMode}
        />
      </PopoverContent>
    </Popover>
  )
}
