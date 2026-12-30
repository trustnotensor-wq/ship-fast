import type { Id } from '../../../../../convex/_generated/dataModel'

export type BrandLogoSelection = {
  name: string
  domain: string | null
  brandId: string | null
  icon: string | null
  logo: string | null
}

export type DashboardGenerationView = {
  events: Array<{
    _id?: string
    eventType?: string
    message?: string
    previewVersion?: number
    createdAt?: number
    elapsedMs?: number
    cost?: number
    provider?: string
    error?: string
    quotaHit?: boolean
    cacheHit?: boolean
  }>
  homeModule?: {
    moduleKey?: string
    source: string
    status?: string
    updatedAt?: number
  } | null
  latestPreview?: {
    html?: string
    generatedSource?: string
    compositionSpecJson?: string
    siteSpecJson?: string
    version?: number
  } | null
  session: {
    sessionId: Id<'sessions'>
    status?: string
    previewVersion?: number
    updatedAt?: number
    prompt: string
    preferredLanguage?: string
    preferredExportTarget?: string
    elapsed?: number | null
    isPrivate?: boolean
    engineVersion?: string
    cloneUrl?: string
    themeOverride?: string | null
    themeMode?: 'light' | 'dark' | null
    selectedBrandLogo?: BrandLogoSelection | null
    designReferenceUrls?: string[]
    designReferenceNotes?: string
    errorCode?: string
    errorMessage?: string
    introImageUrls?: string[]
  }
  siteSpec?: {
    specJson?: string
    updatedAt?: number
  } | null
  tasks: Array<{
    _id?: string
    taskKey?: string
    title: string
    status: string
    order?: number
    updatedAt?: number
  }>
}

export type PendingTextEdit = {
  commit: () => void
  cancel: () => void
}

export type PendingTextEditResolution = keyof PendingTextEdit

export type PendingTextChange = {
  signature: string
  promise: Promise<void>
}

export type ImageChange = {
  oldSrc: string
  newSrc: string
  element: HTMLImageElement
  alt: string
}

export type LinkEditPayload = {
  oldHref: string
  newHref: string
  oldText: string
  newText: string
  target: string | null
  rel: string
  occurrenceIndex: number
}

export type StyleApplyPayload = {
  sourceAnchor: string
  style: string
  occurrenceIndex: number
}
