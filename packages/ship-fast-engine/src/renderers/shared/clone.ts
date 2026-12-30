export function renderCloneRuntimeModule(): string {
  return `function createManagedNode(tagName, attributes = {}, content = '') {
  const node = document.createElement(tagName)
  Object.entries(attributes || {}).forEach(([key, value]) => {
    if (value === false || value == null) return
    if (value === true) node.setAttribute(key, '')
    else node.setAttribute(key, String(value))
  })
  if (content) node.textContent = content
  node.dataset.sfCloneManaged = '1'
  return node
}

export function applyDocumentAttributes(node, nextAttributes = {}) {
  const previous = Array.from(node.attributes).reduce((acc, attr) => {
    acc[attr.name] = attr.value
    return acc
  }, {})

  Array.from(node.attributes).forEach((attr) => {
    if (!(attr.name in nextAttributes)) node.removeAttribute(attr.name)
  })

  Object.entries(nextAttributes).forEach(([key, value]) => {
    if (value === false || value == null) {
      node.removeAttribute(key)
      return
    }
    if (value === true) node.setAttribute(key, '')
    else node.setAttribute(key, String(value))
  })

  return () => {
    Array.from(node.attributes).forEach((attr) => node.removeAttribute(attr.name))
    Object.entries(previous).forEach(([key, value]) => node.setAttribute(key, value))
  }
}

function appendManagedNodes(nodes, target) {
  nodes.forEach((node) => target.appendChild(node))
  return () => {
    nodes.forEach((node) => node.remove())
  }
}

export function installBlueprintHead(blueprint) {
  const cleanupFns = []
  const previousTitle = document.title
  if (blueprint.title) document.title = blueprint.title
  cleanupFns.push(() => {
    document.title = previousTitle
  })

  const metaNodes = (blueprint.meta || []).map((attrs) => createManagedNode('meta', attrs))
  cleanupFns.push(appendManagedNodes(metaNodes, document.head))

  const linkNodes = (blueprint.links || []).map((attrs) => createManagedNode('link', attrs))
  cleanupFns.push(appendManagedNodes(linkNodes, document.head))

  const styleNodes = (blueprint.styles || []).map((css) => {
    const node = document.createElement('style')
    node.dataset.sfCloneManaged = '1'
    node.textContent = css
    return node
  })
  cleanupFns.push(appendManagedNodes(styleNodes, document.head))

  if (blueprint.headHtml) {
    const fragment = document.createRange().createContextualFragment(blueprint.headHtml)
    const nodes = Array.from(fragment.childNodes).map((node) => {
      if (node.nodeType === Node.ELEMENT_NODE) node.dataset.sfCloneManaged = '1'
      return node
    })
    cleanupFns.push(appendManagedNodes(nodes, document.head))
  }

  return () => {
    cleanupFns.reverse().forEach((fn) => fn())
  }
}

export function installBlueprintScripts(blueprint) {
  let disposed = false
  const appended = []

  const load = async () => {
    for (const script of blueprint.scripts || []) {
      if (disposed) break
      const node = document.createElement('script')
      node.dataset.sfCloneManaged = '1'

      Object.entries(script || {}).forEach(([key, value]) => {
        if (['content', 'location'].includes(key)) return
        if (value === false || value == null) return
        if (value === true) node.setAttribute(key, '')
        else node.setAttribute(key, String(value))
      })

      const target = script.location === 'head' ? document.head : document.body

      if (script.content) {
        node.textContent = script.content
        target.appendChild(node)
        appended.push(node)
        continue
      }

      await new Promise((resolve) => {
        node.onload = resolve
        node.onerror = resolve
        target.appendChild(node)
        appended.push(node)
      })
    }
  }

  load()

  return () => {
    disposed = true
    appended.forEach((node) => node.remove())
  }
}

export function installExactCloneBlueprint(blueprint) {
  const restoreHtml = applyDocumentAttributes(document.documentElement, blueprint.htmlAttributes || {})
  const restoreBody = applyDocumentAttributes(document.body, blueprint.bodyAttributes || {})
  const cleanupHead = installBlueprintHead(blueprint)
  const cleanupScripts = installBlueprintScripts(blueprint)

  return () => {
    cleanupScripts()
    cleanupHead()
    restoreBody()
    restoreHtml()
  }
}
`
}

export function renderNextExactClonePageComponent(): string {
  return `'use client'

import { useEffect, useRef } from 'react'
import { useRouter } from 'next/navigation'
import { installExactCloneBlueprint } from '../lib/clone-runtime'
import { sanitizeCloneHtml } from '../lib/sanitize-clone-html'

export default function ExactClonePage({ page }) {
  const rootRef = useRef(null)
  const router = useRouter()
  const blueprint = page?.renderBlueprint

  useEffect(() => {
    if (!blueprint) return undefined
    const cleanupClone = installExactCloneBlueprint(blueprint)
    const root = rootRef.current
    if (!root) {
      return () => {
        cleanupClone()
      }
    }

    const onClick = (event) => {
      const clickTarget = event.target instanceof Element ? event.target : event.target?.parentElement
      if (!clickTarget || !root.contains(clickTarget)) return
      const link = clickTarget?.closest('a[href]')
      if (!link) return
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
      if (link.target && link.target !== '_self') return

      const href = link.getAttribute('href')
      if (!href || href.startsWith('#') || href.startsWith('mailto:') || href.startsWith('tel:')) return

      const url = new URL(href, window.location.origin)
      if (url.origin !== window.location.origin) return

      event.preventDefault()
      router.push(url.pathname + url.search + url.hash)
    }

    root.addEventListener('click', onClick)

    return () => {
      root.removeEventListener('click', onClick)
      cleanupClone()
    }
  }, [blueprint, router])

  if (!blueprint?.bodyHtml) return null

  return (
    <div
      ref={rootRef}
      className="sf-exact-clone-root"
      suppressHydrationWarning
      dangerouslySetInnerHTML={{ __html: sanitizeCloneHtml(blueprint.bodyHtml) }}
    />
  )
}
`
}

export function renderExactClonePageComponent({
  mode,
}: {
  mode: 'react' | 'nextjs'
}): string {
  const routerImport =
    mode === 'react'
      ? `import { useNavigate } from 'react-router-dom'`
      : `import { useRouter } from 'next/navigation'`
  const routerHook =
    mode === 'react'
      ? 'const navigate = useNavigate()'
      : 'const router = useRouter()'
  const navigationCall =
    mode === 'react'
      ? `navigate(url.pathname + url.search + url.hash)`
      : `router.push(url.pathname + url.search + url.hash)`

  return `'use client'

import { useEffect, useRef } from 'react'
${routerImport}
import { installExactCloneBlueprint } from '../lib/clone-runtime'
import { sanitizeCloneHtml } from '../lib/sanitize-clone-html'

export default function ExactClonePage({ page }) {
  const anchorRef = useRef(null)
  ${routerHook}
  const blueprint = page?.renderBlueprint

  useEffect(() => {
    if (!blueprint) return undefined
    const cleanupClone = installExactCloneBlueprint(blueprint)
    const anchor = anchorRef.current
    if (!anchor) return cleanupClone

    const fragment = document.createRange().createContextualFragment(sanitizeCloneHtml(blueprint.bodyHtml || ''))
    const cloneNodes = Array.from(fragment.childNodes)
    const insertionAnchor = document.body.firstChild
    cloneNodes.forEach((node) => {
      if (node.nodeType === Node.ELEMENT_NODE) node.dataset.sfCloneMounted = '1'
      document.body.insertBefore(node, insertionAnchor)
    })
${
  mode === 'nextjs'
    ? `
    // Remove SSR fallback div now that client-side clone is mounted
    const ssrDiv = document.querySelector('[data-sf-clone-ssr]')
    if (ssrDiv) ssrDiv.remove()`
    : ''
}

    const isInsideClone = (target) =>
      cloneNodes.some(
        (node) => node === target || (node.nodeType === Node.ELEMENT_NODE && node.contains?.(target)),
      )

    const onClick = (event) => {
      const clickTarget = event.target instanceof Element ? event.target : event.target?.parentElement
      if (!clickTarget || !isInsideClone(clickTarget)) return
      const link = clickTarget?.closest('a[href]')
      if (!link) return
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
      if (link.target && link.target !== '_self') return

      const href = link.getAttribute('href')
      if (!href || href.startsWith('#') || href.startsWith('mailto:') || href.startsWith('tel:')) return

      const url = new URL(href, window.location.origin)
      if (url.origin !== window.location.origin) return

      event.preventDefault()
      ${navigationCall}
    }

    document.addEventListener('click', onClick)

    return () => {
      document.removeEventListener('click', onClick)
      cloneNodes.forEach((node) => node.remove())
      cleanupClone()
    }
  }, [blueprint, ${mode === 'react' ? 'navigate' : 'router'}])

  if (!blueprint?.bodyHtml) return null

  return (
    <>
      <span ref={anchorRef} hidden data-sf-clone-anchor="1" />${
        mode === 'nextjs'
          ? `
      <div
        data-sf-clone-ssr="1"
        suppressHydrationWarning
        dangerouslySetInnerHTML={{ __html: sanitizeCloneHtml(blueprint.bodyHtml) }}
      />`
          : ''
      }
    </>
  )
}
`
}
