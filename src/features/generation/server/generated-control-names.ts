import { parseHTML } from 'linkedom'

export type ControlNameFinding = {
  tag: string
  id?: string
  status: 'named' | 'missing'
}

/** Static markup evidence for ranking, not a browser accessibility certification. */
export type ControlNameAudit = {
  findings: ControlNameFinding[]
  missing: number
  inspected: number
}

const normalize = (value: string | null | undefined): string =>
  value?.replace(/\s+/g, ' ').trim() ?? ''

// Only explicit markup/inline hiding is observable here; stylesheet cascade and
// script-created controls remain outside this ranking signal.
const isHidden = (element: Element): boolean => {
  let visibilityResolved = false
  for (let node: Element | null = element; node; node = node.parentElement) {
    const style = (node as HTMLElement).style
    const display = style
      ?.getPropertyValue('display')
      .replace(/\s*!important\s*$/i, '')
      .trim()
      .toLowerCase()
    const visibility = style
      ?.getPropertyValue('visibility')
      .replace(/\s*!important\s*$/i, '')
      .trim()
      .toLowerCase()
    if (
      node.hasAttribute('hidden') ||
      node.getAttribute('aria-hidden') === 'true' ||
      display === 'none'
    )
      return true
    if (!visibilityResolved && ['hidden', 'collapse'].includes(visibility))
      return true
    if (['visible', 'initial'].includes(visibility)) visibilityResolved = true
  }
  return false
}

const isLabelable = (element: Element): boolean =>
  ['BUTTON', 'SELECT', 'TEXTAREA', 'METER', 'OUTPUT', 'PROGRESS'].includes(
    element.tagName,
  ) ||
  (element.tagName === 'INPUT' &&
    element.getAttribute('type')?.toLowerCase() !== 'hidden')

// A hidden reference root permits hidden text within that traversal. A visible
// reference root does not expose its independently hidden descendants.
const textAlternative = (element: Element, allowHidden = false): string => {
  if (['SCRIPT', 'STYLE', 'TEMPLATE'].includes(element.tagName)) return ''
  if (!allowHidden && isHidden(element)) return ''
  const explicit = normalize(element.getAttribute('aria-label'))
  if (explicit) return explicit
  if (element.tagName === 'IMG') return normalize(element.getAttribute('alt'))
  if (element.tagName.toLowerCase() === 'svg')
    return normalize(element.querySelector('title')?.textContent)
  return normalize(
    [...element.childNodes]
      .map((node) =>
        node.nodeType === 3
          ? node.textContent
          : node.nodeType === 1
            ? textAlternative(node as Element, allowHidden)
            : '',
      )
      .join(' '),
  )
}

export const auditGeneratedControlNames = (html: string): ControlNameAudit => {
  const { document } = parseHTML(html)
  const labels = [...document.querySelectorAll('label')]
  const controls = [
    ...document.querySelectorAll(
      'button,input,select,textarea,a[href],[role="button"],[role="link"],[role="checkbox"],[role="switch"],[role="combobox"]',
    ),
  ].filter(
    (control) =>
      !control.closest('template,script,style,[inert],[aria-hidden="true"]') &&
      !(
        control.tagName === 'INPUT' &&
        control.getAttribute('type')?.toLowerCase() === 'hidden'
      ),
  )
  const findings: ControlNameFinding[] = controls.map((control) => {
    const labelledBy = normalize(control.getAttribute('aria-labelledby'))
      .split(' ')
      .filter(Boolean)
      .map((id) => document.getElementById(id))
      .filter((label): label is HTMLElement => label !== null)
      .map((label) => textAlternative(label, isHidden(label)))
      .join(' ')
      .trim()
    const explicit = normalize(control.getAttribute('aria-label'))
    const id = control.getAttribute('id') ?? undefined
    const associated = isLabelable(control)
      ? labels
          .filter((label) =>
            label.hasAttribute('for')
              ? Boolean(
                  id &&
                  label.getAttribute('for') === id &&
                  document.getElementById(id) === control,
                )
              : [
                  ...label.querySelectorAll(
                    'button,input,select,textarea,meter,output,progress',
                  ),
                ].find(isLabelable) === control,
          )
          .map((label) => textAlternative(label, isHidden(label)))
          .join(' ')
          .trim()
      : ''
    const tag = control.tagName.toLowerCase()
    const type = control.getAttribute('type')?.toLowerCase() ?? ''
    const content =
      ['button', 'a'].includes(tag) ||
      ['button', 'link', 'checkbox', 'switch'].includes(
        control.getAttribute('role') ?? '',
      )
        ? textAlternative(control)
        : ''
    const inputName =
      tag === 'input'
        ? type === 'image'
          ? normalize(control.getAttribute('alt'))
          : ['submit', 'reset'].includes(type)
            ? normalize(control.getAttribute('value')) || type
            : type === 'button'
              ? normalize(control.getAttribute('value'))
              : ''
        : ''
    const name =
      labelledBy ||
      explicit ||
      associated ||
      content ||
      inputName ||
      normalize(control.getAttribute('title'))
    return { tag, ...(id ? { id } : {}), status: name ? 'named' : 'missing' }
  })
  return {
    findings,
    missing: findings.filter((finding) => finding.status === 'missing').length,
    inspected: findings.length,
  }
}
