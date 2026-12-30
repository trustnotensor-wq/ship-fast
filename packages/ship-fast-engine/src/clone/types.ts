// Core types for the site cloning (live scraping) system.
// Generated-Lang conversion types have been removed; only scraping types remain.

export interface PageGraphNode {
  url: string
  normalizedUrl: string
  outgoing: string[] // links to other pages
  incoming: string[] // links from other pages
}

export interface PageGraph {
  nodes: Map<string, PageGraphNode>
  edges: Array<{ from: string; to: string }>
}

export interface CapturedPage {
  url: string
  normalizedUrl: string
  html: string
  computedStyles: Map<string, Record<string, string>>
  bboxes: Map<string, { x: number; y: number; width: number; height: number }>
  screenshot?: Buffer
  assetUrls: string[]
}

export interface CloneProgressEvent {
  type:
    | 'crawl_progress'
    | 'page_complete'
    | 'page_converting'
    | 'section_complete'
    | 'error'
    | 'done'
  crawled?: number
  total?: number
  pageUrl?: string
  pageIndex?: number
  sectionIndex?: number
  error?: string
}

export interface CloneOptions {
  workspace?: string
  maxDepth?: number
  maxPages?: number
  concurrency?: number
  onEvent?: (event: CloneProgressEvent) => void
  signal?: AbortSignal
}
