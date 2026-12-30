import { mkdir, rename } from 'node:fs/promises'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { parseHTML } from 'linkedom'

// One bounded, resumable batch per invocation. No total page/document/text cap.
// --refresh-core: queue the 39 seeds once. --pages / --documents: resume.
// --retry-missing: explicitly retry failures. --inventory: no remote requests.
const baseUrl = 'https://tvnl.in'
const contentRoot = path.resolve('docs/clients/tvnl/content')
const manifestPath = path.join(contentRoot, 'manifest.json')
const corePaths = [
  'index',
  'abt_us',
  'bod',
  'c_msgs',
  'm_msgs',
  'sc',
  'bs',
  'pg',
  'aachi',
  'oppl',
  'icap',
  'prh',
  'CSR',
  'evt',
  'evp',
  'Safety',
  'tndr_noti',
  'extnoti',
  'news',
  'tndr_corri',
  'tndr_canc',
  'cir_off_ord',
  'latest_updates',
  'p_notice',
  'empNoti',
  'nwsevnt',
  'pgallry',
  'vdo',
  'mcv',
  'grdr',
  'ash',
  'career',
  'dfrm',
  'doc_rep',
  'implinks',
  'esec',
  'hq',
  'Plant',
  'dir',
].map((name) => `/${name}.php`)
const hash = (value) => createHash('sha256').update(value).digest('hex')
const documentPattern = /\.(pdf|docx?|xlsx?|pptx?|csv|zip|rtf|txt)(?:$|\?)/i
const mediaPattern = /\.(png|jpe?g|gif|webp|svg|mp4|webm)(?:$|\?)/i
const isDocument = (value) => documentPattern.test(value)
const isPortal = (value) =>
  !isDocument(value) &&
  /(?:master_login|webdispatcher|tvnlmtbs|login|logout|signin|dashboard|\/srm|\/irj)(?:[/.?_-]|$)/i.test(
    value,
  )
const sourcePathFor = (href, sourcePath) => {
  if (!href || /^(?:#|javascript:|mailto:|tel:|data:)/i.test(href.trim()))
    return null
  try {
    const url = new URL(href, `${baseUrl}${sourcePath}`)
    if (
      !['https:', 'http:'].includes(url.protocol) ||
      !['tvnl.in', 'www.tvnl.in'].includes(url.hostname) ||
      (url.port && url.port !== '443' && url.port !== '80')
    )
      return null
    return `${url.pathname === '/' ? '/index.php' : url.pathname}${url.search}`
  } catch {
    return null
  }
}
const textOf = (node) => {
  if (node.nodeType === 3) return node.textContent
  if (![1, 9, 11].includes(node.nodeType)) return ''
  const tag = node.localName
  if (['script', 'style', 'noscript', 'template'].includes(tag)) return ''
  const body = Array.from(node.childNodes || [])
    .map(textOf)
    .join('')
  if (tag === 'br') return '\n'
  if (tag === 'td' || tag === 'th') return `${body.trim()}\t`
  return [
    'p',
    'div',
    'section',
    'article',
    'h1',
    'h2',
    'h3',
    'h4',
    'h5',
    'h6',
    'li',
    'tr',
    'table',
    'ul',
    'ol',
  ].includes(tag)
    ? `\n${body}\n`
    : body
}
const cleanText = (node) =>
  textOf(node)
    .replace(/\r/g, '')
    .replace(/\u00a0/g, ' ')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n[ \t]+/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/ {2,}/g, ' ')
    .trim()
const linksOf = (root, sourcePath) =>
  Array.from(
    root.querySelectorAll('a[href],iframe[src],object[data],embed[src]'),
  )
    .map((node) => ({
      path: sourcePathFor(
        node.getAttribute('href') ||
          node.getAttribute('src') ||
          node.getAttribute('data'),
        sourcePath,
      ),
      label: cleanText(node) || node.getAttribute('title') || '',
    }))
    .filter((item) => item.path)
    .filter(
      (item, index, all) =>
        all.findIndex((other) => other.path === item.path) === index,
    )
const extractPage = (html, sourcePath) => {
  // DOM traversal excludes comments, including their links and hidden old text.
  const { document } = parseHTML(html)
  const discoveredLinks = linksOf(document, sourcePath)
  const heading = document.querySelector('.my-breadcrumb h1')
  const title = heading
    ? cleanText(heading)
    : document.title.trim() || sourcePath
  const content =
    document.querySelector('main, [role="main"]') ||
    document.querySelector('.blog-posts .col-md-8') ||
    document.querySelector('.single-listing-page-desc') ||
    document.body
  const extraction =
    content === document.body
      ? 'body-without-shared-chrome'
      : content.className || content.localName
  content
    .querySelectorAll(
      'script,style,noscript,template,nav,header,footer,aside,.header-top,.header-top-white,.footer-bottom,.my-breadcrumb,.scrollup1',
    )
    .forEach((node) => node.remove())
  const tables = Array.from(content.querySelectorAll('table')).map((table) => ({
    caption: table.querySelector('caption')
      ? cleanText(table.querySelector('caption'))
      : '',
    rows: Array.from(table.querySelectorAll('tr')).map((row) =>
      Array.from(row.children)
        .filter((cell) => ['td', 'th'].includes(cell.localName))
        .map((cell) => ({
          text: cleanText(cell),
          header: cell.localName === 'th',
          colspan: cell.getAttribute('colspan') || '1',
          rowspan: cell.getAttribute('rowspan') || '1',
        })),
    ),
  }))
  const media = Array.from(
    content.querySelectorAll('img[src],video[src],source[src]'),
  )
    .map((node) => ({
      path: sourcePathFor(node.getAttribute('src'), sourcePath),
      alt: node.getAttribute('alt') || '',
      caption: node.getAttribute('title') || '',
    }))
    .filter((item) => item.path)
  const text = cleanText(content)
  return {
    sourcePath,
    id: `page-${hash(sourcePath).slice(0, 16)}`,
    title,
    text,
    tables,
    media,
    sourceContentStatus:
      !text && media.some((item) => /coming_soon/i.test(item.path))
        ? 'source-coming-soon-image'
        : 'content',
    links: linksOf(content, sourcePath),
    discoveredLinks,
    extraction,
    capturedAt: new Date().toISOString(),
    contentHash: hash(html),
  }
}
const fetchRemote = async (sourcePath) => {
  // System certificate trust. No -k, cookies, credentials, or automatic redirects.
  const proc = Bun.spawn(
    [
      'rtk',
      'proxy',
      'curl',
      '--silent',
      '--show-error',
      '--max-time',
      '2.7',
      '--connect-timeout',
      '1.5',
      '--proto',
      '=https',
      '--user-agent',
      'TVNL-public-content-mirror/2.0',
      '--write-out',
      '\nTVNL_META:%{http_code}:%{content_type}',
      `${baseUrl}${sourcePath}`,
    ],
    { stdout: 'pipe', stderr: 'pipe' },
  )
  const [buffer, error, exit] = await Promise.all([
    new Response(proc.stdout).arrayBuffer(),
    new Response(proc.stderr).text(),
    proc.exited,
  ])
  const bytes = Buffer.from(buffer)
  const marker = bytes.lastIndexOf('\nTVNL_META:')
  const meta =
    marker >= 0
      ? bytes
          .subarray(marker + 11)
          .toString()
          .split(':')
      : []
  const status = Number(meta[0]) || 0
  return {
    body: marker >= 0 ? bytes.subarray(0, marker) : bytes,
    status,
    contentType: meta.slice(1).join(':'),
    error: exit
      ? error.trim() || `curl exit ${exit}`
      : status !== 200
        ? `HTTP ${status}; redirects are not followed`
        : '',
  }
}
await mkdir(path.join(contentRoot, 'documents'), { recursive: true })
const manifest = await Bun.file(manifestPath)
  .json()
  .catch(() => ({ pages: [], documents: [], assets: [] }))
manifest.inventory ||= []
const inventory = new Map(
  (process.argv.includes('--reset-discovery') ? [] : manifest.inventory).map(
    (item) => [item.sourcePath, item],
  ),
)
const enqueue = (
  sourcePath,
  label = '',
  discoveredFrom = 'core-navigation',
) => {
  if (!inventory.has(sourcePath)) {
    const kind = isDocument(sourcePath)
      ? 'document'
      : mediaPattern.test(sourcePath)
        ? 'media'
        : /\.(?:php|html?)(?:$|\?)/i.test(sourcePath) ||
            !path.extname(sourcePath.split('?')[0])
          ? 'page'
          : 'unsupported'
    inventory.set(sourcePath, {
      sourcePath,
      kind,
      label,
      discoveredFrom,
      status: isPortal(sourcePath)
        ? 'excluded-authenticated'
        : kind === 'unsupported'
          ? 'excluded-unsupported'
          : 'pending',
      attempts: 0,
    })
  }
}
corePaths.forEach((sourcePath) => enqueue(sourcePath))
// Legacy truncated snapshots remain retained but are never counted as refreshed.
for (const page of manifest.pages) {
  enqueue(page.sourcePath)
  if (page.capturedAt)
    (page.discoveredLinks || page.links || []).forEach((link) =>
      enqueue(link.path, link.label, page.sourcePath),
    )
}
if (process.argv.includes('--refresh-core'))
  corePaths.forEach((sourcePath) => {
    inventory.get(sourcePath).status = 'pending'
  })
if (process.argv.includes('--retry-missing'))
  for (const item of inventory.values())
    if (item.status === 'missing') item.status = 'pending'
const mode = process.argv.includes('--documents')
  ? 'document'
  : process.argv.includes('--media')
    ? 'media'
    : 'page'
const sizeArg = process.argv.find((arg) => arg.startsWith('--size='))
const batchSize = sizeArg
  ? Number(sizeArg.split('=')[1])
  : mode === 'page'
    ? 8
    : 4
if (!Number.isInteger(batchSize) || batchSize < 1 || batchSize > 32)
  throw new Error(
    '--size must be 1–32 concurrent requests (batch size, not total crawl cap)',
  )
const priorityDocuments = new Set(
  manifest.pages
    .filter(
      (page) =>
        page.capturedAt &&
        corePaths.includes(page.sourcePath) &&
        !/\/(?:index|tndr_|extnoti|news)/.test(page.sourcePath),
    )
    .flatMap((page) => page.links.map((link) => link.path)),
)
const selected = process.argv.includes('--inventory')
  ? []
  : [...inventory.values()]
      .filter((item) => item.kind === mode && item.status === 'pending')
      .sort((a, b) =>
        mode === 'page'
          ? Number(corePaths.includes(b.sourcePath)) -
            Number(corePaths.includes(a.sourcePath))
          : Number(priorityDocuments.has(b.sourcePath)) -
            Number(priorityDocuments.has(a.sourcePath)),
      )
      .slice(0, batchSize)
await Promise.all(
  selected.map(async (item) => {
    item.attempts++
    item.lastAttemptAt = new Date().toISOString()
    try {
      const result = await fetchRemote(item.sourcePath)
      item.httpStatus = result.status
      item.contentType = result.contentType
      if (result.error || !result.body.length)
        throw new Error(result.error || 'Empty response')
      if (item.kind === 'page') {
        if (!/html/i.test(result.contentType))
          throw new Error(`Expected HTML; received ${result.contentType}`)
        const html = result.body.toString('utf8')
        if (
          /<input\b[^>]*type\s*=\s*["']?password/i.test(
            html.replace(/<!--[\s\S]*?-->/g, ''),
          )
        ) {
          item.status = 'excluded-authenticated'
          return
        }
        const page = extractPage(html, item.sourcePath)
        if (!page.text && !page.links.length && !page.media.length)
          throw new Error('No main content extracted')
        const index = manifest.pages.findIndex(
          (old) => old.sourcePath === item.sourcePath,
        )
        if (index < 0) manifest.pages.push(page)
        else manifest.pages[index] = page
        page.discoveredLinks.forEach((link) =>
          enqueue(link.path, link.label, item.sourcePath),
        )
        page.media.forEach((media) =>
          enqueue(media.path, media.alt, item.sourcePath),
        )
        item.textLength = page.text.length
        item.tableCount = page.tables.length
      } else {
        if (
          /html/i.test(result.contentType) ||
          /^\s*<(?:!doctype|html)/i.test(
            result.body.subarray(0, 200).toString(),
          )
        )
          throw new Error('Document URL returned HTML')
        const extension =
          (item.sourcePath.match(documentPattern) ||
            item.sourcePath.match(mediaPattern))?.[1].toLowerCase() || 'bin'
        if (
          extension === 'pdf' &&
          !result.body.subarray(0, 1024).includes(Buffer.from('%PDF-'))
        )
          throw new Error('Invalid PDF signature')
        const filename = `${hash(item.sourcePath).slice(0, 24)}.${extension}`
        const localPath = `content/documents/${filename}`
        await Bun.write(
          path.join(contentRoot, 'documents', filename),
          result.body,
        )
        const record = {
          sourcePath: item.sourcePath,
          localPath,
          label: item.label || item.sourcePath.split('/').pop(),
          bytes: result.body.length,
          sha256: hash(result.body),
          capturedAt: new Date().toISOString(),
        }
        const index = manifest.documents.findIndex(
          (old) => old.sourcePath === item.sourcePath,
        )
        if (index < 0) manifest.documents.push(record)
        else manifest.documents[index] = record
        item.localPath = localPath
      }
      item.status = 'captured'
      item.bytes = result.body.length
      delete item.error
    } catch (error) {
      item.status = 'missing'
      item.error = error.message
    }
  }),
)
manifest.schemaVersion = 2
manifest.generatedBy = 'scripts/scrape-tvnl-demo.mjs'
manifest.updatedAt = new Date().toISOString()
manifest.inventory = [...inventory.values()]
const count = (kind) =>
  Object.fromEntries(
    [
      'captured',
      'pending',
      'missing',
      'excluded-authenticated',
      'excluded-unsupported',
    ].map((status) => [
      status,
      manifest.inventory.filter(
        (item) => item.kind === kind && item.status === status,
      ).length,
    ]),
  )
manifest.summary = {
  coreCaptured: corePaths.filter(
    (sourcePath) => inventory.get(sourcePath).status === 'captured',
  ).length,
  coreTotal: corePaths.length,
  pages: count('page'),
  documents: count('document'),
  media: count('media'),
  excluded: manifest.inventory.filter((item) =>
    item.status.startsWith('excluded'),
  ).length,
}
const pages = manifest.pages.filter(
  (page) =>
    page.capturedAt && inventory.get(page.sourcePath)?.status === 'captured',
)
const documents = manifest.documents.filter(
  (doc) => doc.sha256 && inventory.get(doc.sourcePath)?.status === 'captured',
)
const atomicWrite = async (filename, text) => {
  await Bun.write(`${filename}.tmp`, text)
  await rename(`${filename}.tmp`, filename)
}
await atomicWrite(manifestPath, JSON.stringify(manifest, null, 2))
await atomicWrite(
  path.join(contentRoot, 'tvnl-scraped.js'),
  `/* Generated local content. See manifest.json for coverage and missing records. */\nwindow.TVNL_SCRAPED_PAGES = ${JSON.stringify(pages)};\nwindow.TVNL_SCRAPED_DOCUMENTS = ${JSON.stringify(documents)};\nwindow.TVNL_SCRAPED_ASSETS = ${JSON.stringify((manifest.assets || []).map(({ localPath, status }) => ({ localPath, status })))};\n`,
)
console.log(
  JSON.stringify({
    batch: selected.length,
    ...manifest.summary,
    failures: selected
      .filter((item) => item.status === 'missing')
      .map(({ sourcePath, error }) => ({ sourcePath, error })),
  }),
)
