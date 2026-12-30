/**
 * Inline edit component registry — catalog of insertable components.
 *
 * Each entry describes a component the user or AI can insert at
 * left/right/top/bottom of a selected element during inline edits.
 *
 * The registry is consumed by:
 * - The Insert menu UI in InlineEditToolbar (user-facing palette)
 * - The elementInsert AI tool (for @tanstack/ai tool calls)
 */

export type InsertDirection = 'left' | 'right' | 'above' | 'below'

export type InsertableComponentCategory =
  | 'image'
  | 'text'
  | 'button'
  | 'layout'
  | 'media'
  | 'section-kit'

export interface InsertableComponentProp {
  name: string
  label: string
  type: 'string' | 'url' | 'number' | 'boolean' | 'select'
  required?: boolean
  default?: string | number | boolean
  options?: string[]
  placeholder?: string
}

export interface InsertableComponent {
  /** Unique key, e.g. "image", "heading", "cta-button" */
  key: string
  /** Display name */
  label: string
  category: InsertableComponentCategory
  /** Short description for the palette / AI */
  description: string
  /** Configurable props */
  props: InsertableComponentProp[]
  /**
   * Generate HTML for this component given resolved props + direction.
   * The wrapper div controls positioning relative to the selected element.
   */
  render: (
    props: Record<string, string | number | boolean>,
    direction: InsertDirection,
  ) => string
}

const escapeHtml = (s: string): string =>
  s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')

const wrapperClass = (direction: InsertDirection): string => {
  switch (direction) {
    case 'left':
      return 'inline-flex items-center gap-2'
    case 'right':
      return 'inline-flex items-center gap-2'
    case 'above':
      return 'flex flex-col gap-2'
    case 'below':
      return 'flex flex-col gap-2'
  }
}

const wrap = (inner: string, direction: InsertDirection): string =>
  `<div data-inline-insert="${direction}" class="${wrapperClass(direction)}">${inner}</div>`

export const INSERTABLE_COMPONENTS: InsertableComponent[] = [
  {
    key: 'image',
    label: 'Image',
    category: 'image',
    description:
      'An image element with configurable src, alt, width, and height.',
    props: [
      {
        name: 'src',
        label: 'Image URL',
        type: 'url',
        required: true,
        placeholder: 'https://...',
      },
      {
        name: 'alt',
        label: 'Alt text',
        type: 'string',
        placeholder: 'Description...',
      },
      { name: 'width', label: 'Width (px)', type: 'number', default: 48 },
      { name: 'height', label: 'Height (px)', type: 'number', default: 48 },
    ],
    render: (p) => {
      const src = String(p.src ?? '')
      const alt = escapeHtml(String(p.alt ?? ''))
      const w = Number(p.width ?? 48)
      const h = Number(p.height ?? 48)
      return wrap(
        `<img src="${escapeHtml(src)}" alt="${alt}" width="${w}" height="${h}" style="object-fit:contain" />`,
        (p.__direction as InsertDirection) ?? 'right',
      )
    },
  },
  {
    key: 'logo',
    label: 'Logo / Emblem',
    category: 'image',
    description:
      'A logo or emblem image with transparent background, typically small (32-64px).',
    props: [
      {
        name: 'src',
        label: 'Logo URL',
        type: 'url',
        required: true,
        placeholder: 'https://...',
      },
      {
        name: 'alt',
        label: 'Alt text',
        type: 'string',
        placeholder: 'Government of India',
      },
      { name: 'size', label: 'Size (px)', type: 'number', default: 32 },
    ],
    render: (p) => {
      const src = String(p.src ?? '')
      const alt = escapeHtml(String(p.alt ?? ''))
      const size = Number(p.size ?? 32)
      return wrap(
        `<img src="${escapeHtml(src)}" alt="${alt}" width="${size}" height="${size}" style="object-fit:contain;background:transparent" />`,
        (p.__direction as InsertDirection) ?? 'right',
      )
    },
  },
  {
    key: 'heading',
    label: 'Heading',
    category: 'text',
    description: 'A heading element (h1-h6) with configurable text and level.',
    props: [
      {
        name: 'text',
        label: 'Text',
        type: 'string',
        required: true,
        placeholder: 'Heading text',
      },
      {
        name: 'level',
        label: 'Level',
        type: 'select',
        default: 'h3',
        options: ['h1', 'h2', 'h3', 'h4', 'h5', 'h6'],
      },
    ],
    render: (p) => {
      const text = escapeHtml(String(p.text ?? ''))
      const level = String(p.level ?? 'h3')
      return wrap(
        `<${level}>${text}</${level}>`,
        (p.__direction as InsertDirection) ?? 'right',
      )
    },
  },
  {
    key: 'paragraph',
    label: 'Paragraph',
    category: 'text',
    description: 'A paragraph of text.',
    props: [
      {
        name: 'text',
        label: 'Text',
        type: 'string',
        required: true,
        placeholder: 'Lorem ipsum...',
      },
    ],
    render: (p) =>
      wrap(
        `<p>${escapeHtml(String(p.text ?? ''))}</p>`,
        (p.__direction as InsertDirection) ?? 'right',
      ),
  },
  {
    key: 'cta-button',
    label: 'CTA Button',
    category: 'button',
    description: 'A call-to-action button with label and link.',
    props: [
      {
        name: 'label',
        label: 'Button text',
        type: 'string',
        required: true,
        default: 'Click me',
      },
      {
        name: 'href',
        label: 'Link URL',
        type: 'url',
        placeholder: 'https://...',
      },
    ],
    render: (p) => {
      const label = escapeHtml(String(p.label ?? 'Click me'))
      const href = String(p.href ?? '#')
      return wrap(
        `<a href="${escapeHtml(href)}" style="display:inline-flex;align-items:center;gap:0.5rem;padding:0.5rem 1rem;border-radius:0.5rem;background:#4f46e5;color:#fff;font-weight:600;text-decoration:none">${label}</a>`,
        (p.__direction as InsertDirection) ?? 'right',
      )
    },
  },
  {
    key: 'badge',
    label: 'Badge',
    category: 'text',
    description: 'A small badge / pill label.',
    props: [
      {
        name: 'text',
        label: 'Badge text',
        type: 'string',
        required: true,
        default: 'New',
      },
    ],
    render: (p) =>
      wrap(
        `<span style="display:inline-flex;align-items:center;padding:0.125rem 0.625rem;border-radius:9999px;background:#e0e7ff;color:#4338ca;font-size:0.75rem;font-weight:600">${escapeHtml(String(p.text ?? 'New'))}</span>`,
        (p.__direction as InsertDirection) ?? 'right',
      ),
  },
  {
    key: 'divider',
    label: 'Divider',
    category: 'layout',
    description: 'A horizontal or vertical divider line.',
    props: [],
    render: (_p) =>
      wrap(
        '<hr style="border:none;border-top:1px solid #e5e7eb;margin:0.5rem 0" />',
        (_p.__direction as InsertDirection) ?? 'right',
      ),
  },
  {
    key: 'spacer',
    label: 'Spacer',
    category: 'layout',
    description: 'An empty spacer element with configurable size.',
    props: [{ name: 'size', label: 'Size (px)', type: 'number', default: 16 }],
    render: (p) => {
      const size = Number(p.size ?? 16)
      return wrap(
        `<div style="width:${size}px;height:${size}px" />`,
        (p.__direction as InsertDirection) ?? 'right',
      )
    },
  },
  {
    key: 'icon-link',
    label: 'Icon Link',
    category: 'button',
    description:
      'An icon with a link, useful for social media or external links.',
    props: [
      {
        name: 'label',
        label: 'Label',
        type: 'string',
        required: true,
        placeholder: 'Twitter',
      },
      {
        name: 'href',
        label: 'Link URL',
        type: 'url',
        required: true,
        placeholder: 'https://...',
      },
      {
        name: 'icon',
        label: 'Icon (emoji or SVG)',
        type: 'string',
        default: '🔗',
      },
    ],
    render: (p) => {
      const label = escapeHtml(String(p.label ?? ''))
      const href = String(p.href ?? '#')
      const icon = String(p.icon ?? '🔗')
      return wrap(
        `<a href="${escapeHtml(href)}" style="display:inline-flex;align-items:center;gap:0.375rem;color:#6b7280;text-decoration:none;font-size:0.875rem">${icon} ${label}</a>`,
        (p.__direction as InsertDirection) ?? 'right',
      )
    },
  },
]

/** Get a component by key */
export function getInsertableComponent(
  key: string,
): InsertableComponent | undefined {
  return INSERTABLE_COMPONENTS.find((c) => c.key === key)
}

/** List all insertable components, optionally filtered by category */
export function listInsertableComponents(
  category?: InsertableComponentCategory,
): InsertableComponent[] {
  return category
    ? INSERTABLE_COMPONENTS.filter((c) => c.category === category)
    : INSERTABLE_COMPONENTS
}

/** Generate HTML for an insert operation */
export function renderInsertedComponent(
  componentKey: string,
  props: Record<string, string | number | boolean>,
  direction: InsertDirection,
): string | null {
  const comp = getInsertableComponent(componentKey)
  if (!comp) return null
  return comp.render({ ...props, __direction: direction }, direction)
}

/** Categories for palette display */
export const INSERTABLE_CATEGORIES: {
  key: InsertableComponentCategory
  label: string
}[] = [
  { key: 'image', label: 'Images' },
  { key: 'text', label: 'Text' },
  { key: 'button', label: 'Buttons' },
  { key: 'layout', label: 'Layout' },
  { key: 'media', label: 'Media' },
  { key: 'section-kit', label: 'Section Kit' },
]
