import { useState, useMemo } from 'react'
import {
  Plus,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  ArrowDown,
  Search,
  ImageIcon,
  Type,
  MousePointerClick,
  LayoutPanelTop,
  Minus,
  Link2,
} from 'lucide-react'
import { cn } from '#/lib/utils'
import { Button } from '#/components/ui/button'
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '#/components/ui/popover'
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '#/components/ui/tooltip'
import {
  INSERTABLE_COMPONENTS,
  INSERTABLE_CATEGORIES,
  type InsertDirection,
  type InsertableComponent,
  type InsertableComponentCategory,
} from '../lib/inline-edit-component-registry'

export interface InsertElementPanelProps {
  onInsert: (input: {
    componentKey: string
    direction: InsertDirection
    componentProps: Record<string, string | number | boolean>
  }) => void
  isApplying?: boolean
}

const DIRECTION_OPTIONS: {
  key: InsertDirection
  label: string
  icon: typeof ArrowLeft
}[] = [
  { key: 'left', label: 'Left', icon: ArrowLeft },
  { key: 'right', label: 'Right', icon: ArrowRight },
  { key: 'above', label: 'Above', icon: ArrowUp },
  { key: 'below', label: 'Below', icon: ArrowDown },
]

// Map component keys to icons
const COMPONENT_ICONS: Record<string, typeof ImageIcon> = {
  image: ImageIcon,
  logo: ImageIcon,
  heading: Type,
  paragraph: Type,
  'cta-button': MousePointerClick,
  badge: Type,
  divider: Minus,
  spacer: LayoutPanelTop,
  'icon-link': Link2,
}

export function InsertElementPanel({
  onInsert,
  isApplying,
}: InsertElementPanelProps) {
  const [open, setOpen] = useState(false)
  const [direction, setDirection] = useState<InsertDirection>('right')
  const [selectedComponent, setSelectedComponent] =
    useState<InsertableComponent | null>(null)
  const [search, setSearch] = useState('')
  const [activeCategory, setActiveCategory] = useState<
    InsertableComponentCategory | 'all'
  >('all')
  const [propValues, setPropValues] = useState<Record<string, string>>({})

  const filteredComponents = useMemo(() => {
    let list = INSERTABLE_COMPONENTS
    if (activeCategory !== 'all') {
      list = list.filter((c) => c.category === activeCategory)
    }
    if (search.trim()) {
      const q = search.toLowerCase()
      list = list.filter(
        (c) =>
          c.label.toLowerCase().includes(q) ||
          c.description.toLowerCase().includes(q) ||
          c.key.toLowerCase().includes(q),
      )
    }
    return list
  }, [search, activeCategory])

  const handleSelectComponent = (comp: InsertableComponent) => {
    setSelectedComponent(comp)
    const defaults: Record<string, string> = {}
    for (const prop of comp.props) {
      if (prop.default !== undefined) defaults[prop.name] = String(prop.default)
    }
    setPropValues(defaults)
  }

  const handleConfirm = () => {
    if (!selectedComponent) return
    const props: Record<string, string | number | boolean> = {}
    for (const prop of selectedComponent.props) {
      const val = propValues[prop.name]
      if (val === undefined || val === '') continue
      if (prop.type === 'number') {
        props[prop.name] = Number(val)
      } else if (prop.type === 'boolean') {
        props[prop.name] = val === 'true'
      } else {
        props[prop.name] = val
      }
    }
    onInsert({
      componentKey: selectedComponent.key,
      direction,
      componentProps: props,
    })
    // Reset to palette view but keep popover open
    setSelectedComponent(null)
    setSearch('')
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <TooltipProvider>
        <Tooltip>
          <TooltipTrigger asChild>
            <PopoverTrigger asChild>
              <button
                type="button"
                disabled={isApplying}
                className={cn(
                  'grid size-7 place-items-center rounded transition-colors',
                  open
                    ? 'bg-cyan-300/15 text-cyan-200'
                    : 'text-white/60 hover:bg-white/5 hover:text-white',
                  'disabled:opacity-50 disabled:cursor-not-allowed',
                )}
                aria-label="Insert element"
                aria-expanded={open}
              >
                <Plus className="size-3.5" />
              </button>
            </PopoverTrigger>
          </TooltipTrigger>
          <TooltipContent>Insert element</TooltipContent>
        </Tooltip>
      </TooltipProvider>
      <PopoverContent
        align="end"
        sideOffset={8}
        className="w-80 p-0"
        // Prevent clicks inside from closing the popover
        onInteractOutside={(e) => e.preventDefault()}
        onPointerDownOutside={(e) => e.preventDefault()}
      >
        <div className="flex flex-col gap-3 p-3">
          {/* Direction selector — always visible */}
          <div>
            <label className="mb-1.5 block text-xs font-semibold text-foreground">
              Insert direction
            </label>
            <div className="grid grid-cols-4 gap-1">
              {DIRECTION_OPTIONS.map(({ key, label, icon: Icon }) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setDirection(key)}
                  className={cn(
                    'flex flex-col items-center gap-1 rounded border px-2 py-1.5 text-xs transition-colors',
                    direction === key
                      ? 'border-primary bg-primary/10 text-primary'
                      : 'border-border text-muted-foreground hover:bg-muted',
                  )}
                >
                  <Icon className="size-3.5" />
                  {label}
                </button>
              ))}
            </div>
          </div>

          {!selectedComponent ? (
            <>
              {/* Search */}
              <div className="relative">
                <Search className="absolute left-2 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search components..."
                  className="w-full rounded border border-border bg-background py-1.5 pl-7 pr-2 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-ring"
                />
              </div>

              {/* Category filter */}
              <div className="flex flex-wrap gap-1">
                <button
                  type="button"
                  onClick={() => setActiveCategory('all')}
                  className={cn(
                    'rounded px-2 py-0.5 text-xs transition-colors',
                    activeCategory === 'all'
                      ? 'bg-primary text-primary-foreground'
                      : 'bg-muted text-muted-foreground hover:bg-muted/80',
                  )}
                >
                  All
                </button>
                {INSERTABLE_CATEGORIES.map((cat) => (
                  <button
                    key={cat.key}
                    type="button"
                    onClick={() => setActiveCategory(cat.key)}
                    className={cn(
                      'rounded px-2 py-0.5 text-xs transition-colors',
                      activeCategory === cat.key
                        ? 'bg-primary text-primary-foreground'
                        : 'bg-muted text-muted-foreground hover:bg-muted/80',
                    )}
                  >
                    {cat.label}
                  </button>
                ))}
              </div>

              {/* Component grid — cards with tooltip descriptions */}
              <div className="grid max-h-52 grid-cols-3 gap-1.5 overflow-y-auto">
                <TooltipProvider>
                  {filteredComponents.map((comp) => {
                    const Icon = COMPONENT_ICONS[comp.key] ?? ImageIcon
                    return (
                      <Tooltip key={comp.key}>
                        <TooltipTrigger asChild>
                          <button
                            type="button"
                            onClick={() => handleSelectComponent(comp)}
                            className="flex flex-col items-center gap-1.5 rounded-lg border border-border p-2.5 text-center transition-colors hover:border-primary hover:bg-primary/5"
                          >
                            <Icon className="size-5 text-muted-foreground" />
                            <span className="text-xs font-medium text-foreground">
                              {comp.label}
                            </span>
                          </button>
                        </TooltipTrigger>
                        <TooltipContent side="top" className="max-w-48 text-xs">
                          {comp.description}
                        </TooltipContent>
                      </Tooltip>
                    )
                  })}
                </TooltipProvider>
              </div>
              {filteredComponents.length === 0 && (
                <p className="py-4 text-center text-xs text-muted-foreground">
                  No components found
                </p>
              )}
            </>
          ) : (
            <>
              {/* Config form for selected component */}
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-foreground">
                  {selectedComponent.label}
                </span>
                <button
                  type="button"
                  onClick={() => setSelectedComponent(null)}
                  className="text-xs text-muted-foreground hover:text-foreground"
                >
                  ← Back
                </button>
              </div>
              <div className="flex flex-col gap-2">
                {selectedComponent.props.map((prop) => (
                  <div key={prop.name}>
                    <label className="mb-1 block text-xs text-muted-foreground">
                      {prop.label}
                      {prop.required && (
                        <span className="text-red-500"> *</span>
                      )}
                    </label>
                    {prop.type === 'select' && prop.options ? (
                      <select
                        value={propValues[prop.name] ?? ''}
                        onChange={(e) =>
                          setPropValues((v) => ({
                            ...v,
                            [prop.name]: e.target.value,
                          }))
                        }
                        className="w-full rounded border border-border bg-background px-2 py-1 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-ring"
                      >
                        {prop.options.map((opt) => (
                          <option key={opt} value={opt}>
                            {opt}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <input
                        type={prop.type === 'number' ? 'number' : 'text'}
                        value={propValues[prop.name] ?? ''}
                        onChange={(e) =>
                          setPropValues((v) => ({
                            ...v,
                            [prop.name]: e.target.value,
                          }))
                        }
                        placeholder={prop.placeholder}
                        className="w-full rounded border border-border bg-background px-2 py-1 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-ring"
                      />
                    )}
                  </div>
                ))}
                {selectedComponent.props.length === 0 && (
                  <p className="text-xs text-muted-foreground">
                    No configuration needed.
                  </p>
                )}
              </div>
              <Button
                type="button"
                onClick={handleConfirm}
                disabled={isApplying}
                className="mt-1 flex items-center gap-1.5 self-start"
                size="sm"
              >
                <Plus className="size-3.5" />
                Insert {direction}
              </Button>
            </>
          )}
        </div>
      </PopoverContent>
    </Popover>
  )
}
