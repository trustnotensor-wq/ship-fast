import { parseHTML } from 'linkedom'

import { stripControlAndSpace } from '@/shared/control-chars'

import {
  buildLocalDraftArtifact,
  type LocalDraftPlan,
  type LocalDraftMessages,
} from '@/features/generation/server/local-draft-artifact'
export const LOCAL_DRAFT_SLOT = '<!--SITE_LOCAL_DRAFT-->'
/** Designer owns visuals only; this page's form and executable behavior have one owner. */
export const assembleOwnedDraftDocument = (
  source: string,
  plan: LocalDraftPlan,
  messages?: LocalDraftMessages,
): string => {
  if (typeof source !== 'string' || !source.trim())
    throw Error('Draft page requires an HTML document')
  const { document } = parseHTML(source)
  if (
    document.documentElement.tagName !== 'HTML' ||
    document.querySelectorAll('head').length !== 1 ||
    document.querySelectorAll('body').length !== 1 ||
    document.querySelectorAll('main').length !== 1
  )
    throw Error(
      'Draft page requires a standalone HTML document with one head, body and main',
    )
  const main = document.querySelector('main')
  const walker = document.createTreeWalker(document, 128)
  const slots: Node[] = []
  let node: Node | null
  while ((node = walker.nextNode()))
    if (node.textContent?.trim() === 'SITE_LOCAL_DRAFT') slots.push(node)
  if (slots.length !== 1)
    throw Error('Draft page needs exactly one real owned slot comment')
  const slot = slots[0]!
  if (!main?.contains(slot)) throw Error('Draft slot must be inside main')
  const placement = slot.parentElement
  if (
    !placement ||
    !['DIV', 'SECTION', 'ARTICLE', 'ASIDE'].includes(placement.tagName)
  )
    throw Error('Draft slot requires a dedicated placement wrapper')
  if (
    Array.from(placement.childNodes).some(
      (child) =>
        child !== slot &&
        (child.nodeType !== 3 || Boolean(child.textContent?.trim())),
    )
  )
    throw Error(
      'Draft placement wrapper must contain only whitespace and its slot; keep editorial copy outside',
    )
  for (const anchor of document.querySelectorAll('a[href]')) {
    const href = anchor.getAttribute('href')!.trim()
    if (!href.startsWith('#') || href === '#') continue
    let target: string
    try {
      target = decodeURIComponent(href.slice(1))
    } catch {
      throw Error('Draft page contains a malformed fragment: ' + href)
    }
    if (
      !document.getElementById(target) &&
      !Array.from(document.querySelectorAll('a[name]')).some(
        (item) => item.getAttribute('name') === target,
      )
    )
      throw Error('Draft page fragment has no authored target: ' + href)
  }
  for (const link of document.querySelectorAll('link[rel][href]')) {
    if (
      !link
        .getAttribute('rel')!
        .toLowerCase()
        .split(/\s+/)
        .includes('stylesheet')
    )
      continue
    if (!/^https:\/\//i.test(link.getAttribute('href')!.trim()))
      throw Error(
        'Draft page stylesheet must use an absolute HTTPS URL; author local CSS inline',
      )
  }

  for (
    let parent: HTMLElement | null = slot.parentElement;
    parent && parent !== main;
    parent = parent.parentElement
  ) {
    if (!['DIV', 'SECTION', 'ARTICLE', 'ASIDE'].includes(parent.tagName))
      throw Error('Draft slot requires an ordinary block context')
  }
  if (
    document.querySelector(
      'script,form,input,select,textarea,button,dialog,iframe,object,embed,template,svg,math',
    )
  )
    throw Error(
      'Designer must not duplicate owned controls or scripts or executable surfaces',
    )
  for (const element of document.querySelectorAll('*'))
    for (const attribute of element.attributes) {
      if (
        /^on/i.test(attribute.name) ||
        attribute.name === 'srcdoc' ||
        (['href', 'src', 'action', 'formaction', 'xlink:href'].includes(
          attribute.name,
        ) &&
          /^(?:javascript|vbscript|data):/i.test(
            stripControlAndSpace(attribute.value),
          ))
      )
        throw Error('Designer must not author executable attributes')
    }
  const artifact = buildLocalDraftArtifact(plan, messages)
  if (
    [...document.querySelectorAll('[id]')].some(
      (element) =>
        element.id === artifact.rootId ||
        element.id.startsWith(artifact.rootId + '-'),
    )
  )
    throw Error('Designer used reserved draft identifiers')
  const fragment = parseHTML(`<html><body>${artifact.markup}</body></html>`)
    .document.body
  const parent = slot.parentNode
  if (!parent) throw new Error('Draft slot must have a parent')
  for (const child of Array.from(fragment.childNodes))
    parent.insertBefore(child, slot)
  parent.removeChild(slot)
  const style = document.createElement('style')
  style.textContent = artifact.css
  document.head.appendChild(style)
  const script = document.createElement('script')
  script.textContent = artifact.script
  document.body.appendChild(script)
  return document.toString()
}
