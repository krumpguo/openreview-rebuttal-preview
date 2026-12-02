// Rendering rules adapted from OpenReview, © 2019–2026 OpenReview (AGPL-3.0-or-later).
import createDOMPurify from 'dompurify'
import { Marked, Renderer } from 'marked'

export const OPENREVIEW_REVISION = '00a445a954e656b285e39b17755ac98b5f33ae38'

const allowedHtmlTags = [
  'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'p', 'div', 'span', 'blockquote', 'pre', 'hr',
  'section', 'article', 'header', 'footer', 'figure', 'figcaption', 'details', 'summary',
  'a', 'b', 'i', 'em', 'strong', 'u', 's', 'strike', 'del', 'ins', 'sub', 'sup', 'small',
  'mark', 'code', 'kbd', 'samp', 'var', 'abbr', 'cite', 'q', 'br', 'wbr',
  'ul', 'ol', 'li', 'dl', 'dt', 'dd', 'table', 'thead', 'tbody', 'tfoot', 'tr', 'th',
  'td', 'caption', 'colgroup', 'col', 'img',
]

export function createOpenReviewRenderer(dom: NonNullable<Parameters<typeof createDOMPurify>[0]>) {
  const parser = new Marked()
  const renderer = new Renderer()
  const escapeHtml = (text: string) => text.replace(/[&<>]/g, (char) => (
    char === '&' ? '&amp;' : char === '<' ? '&lt;' : '&gt;'
  ))
  const escapeAttribute = (text: string) => escapeHtml(text).replace(/"/g, '&quot;')

  renderer.image = ({ href, title, text }) => {
    if (!href.startsWith('/images/')) {
      return escapeHtml(`<img src="${href}" alt="${text}" title="${title}">`)
    }
    const imageUrl = `https://openreview.net${href}`
    const classAttr = href.endsWith('_icon.svg') ? ' class="icon"' : ''
    return `<img src="${escapeAttribute(imageUrl)}" alt="${escapeAttribute(text)}"${title ? ` title="${escapeAttribute(title)}"` : ''}${classAttr}/>`
  }
  renderer.checkbox = ({ checked }) => checked ? '[x]' : '[ ]'
  renderer.html = ({ text }) => escapeHtml(text)
  parser.setOptions({ gfm: true, breaks: false, renderer })

  const purifier = createDOMPurify(dom)
  purifier.setConfig({ ALLOWED_TAGS: allowedHtmlTags })
  purifier.addHook('afterSanitizeAttributes', (node) => {
    if (node.tagName === 'A') {
      node.setAttribute('target', '_blank')
      node.setAttribute('rel', 'noopener noreferrer')
    }
    node.removeAttribute?.('style')
    node.removeAttribute?.('action')
    node.removeAttribute?.('formaction')
  })

  return (markdown: string) => purifier.sanitize(parser.parse(markdown, { async: false }))
}
