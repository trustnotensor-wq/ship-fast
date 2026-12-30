import { parseHTML } from 'linkedom'

/** A raw JSX map wrapper split around actual HTML elements, not a textual code example. */
export const hasJsxMapSiblingLeak = (html: string): boolean => {
  const { document } = parseHTML(html)
  document
    .querySelectorAll('script,style,pre,code,template')
    .forEach((element) => element.remove())
  for (const parent of document.querySelectorAll('*')) {
    let opened = false,
      markup = false
    const groups: Array<string | Element> = []
    for (const child of parent.childNodes) {
      if (child.nodeType === 1) groups.push(child as Element)
      else if (child.nodeType === 3) {
        const last = groups.at(-1)
        if (typeof last === 'string')
          groups[groups.length - 1] = last + (child.textContent ?? '')
        else groups.push(child.textContent ?? '')
      }
    }
    for (const child of groups) {
      if (typeof child !== 'string') {
        if (opened) markup = true
        continue
      }
      const text = child.trim()
      if (!text) continue
      if (opened && markup && /^\)\s*\)\s*\}/.test(text)) return true
      opened =
        text.startsWith('{') &&
        !text.startsWith('{{') &&
        /\.map\(\s*\(\s*[$\w]+\s*(?:,\s*[$\w]+\s*)*\)\s*=>\s*\(\s*$/.test(text)
      markup = false
    }
  }
  return false
}
