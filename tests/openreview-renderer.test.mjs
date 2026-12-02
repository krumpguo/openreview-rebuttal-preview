import { test } from 'node:test'
import assert from 'node:assert/strict'
import { JSDOM } from 'jsdom'
import { createOpenReviewRenderer } from '../src/openreview-renderer.ts'

const dom = new JSDOM()
const render = createOpenReviewRenderer(dom.window)

function html(markdown) {
  const template = dom.window.document.createElement('template')
  template.innerHTML = render(markdown)
  return template.content
}

test('uses GFM table alignment without converting soft breaks to hard breaks', () => {
  const tree = html('a\nb\n\n| A | B |\n| :- | -: |\n| 1 | 2 |\n\nline  \nbreak')
  assert.equal(tree.querySelector('p').textContent, 'a\nb')
  assert.equal(tree.querySelector('th:last-child').getAttribute('align'), 'right')
  assert.equal(tree.querySelectorAll('br').length, 1)
})

test('escapes literal HTML and external images, and renders task markers as text', () => {
  const tree = html('<b>literal</b>\n\n![external](https://example.com/x.png)\n\n- [x] done\n- [ ] todo')
  assert.equal(tree.querySelector('b, img, input'), null)
  assert.match(tree.textContent, /<b>literal<\/b>/)
  assert.match(tree.textContent, /<img src="https:\/\/example.com\/x.png"/)
  assert.match(tree.textContent, /\[x\] done\s+\[ \] todo/)
})

test('uses OpenReview links for its own image syntax, sanitizes images and applies link attributes', () => {
  const tree = html('![icon](/images/demo_icon.svg)\n\n[safe](https://example.com) [blocked](javascript:alert%281%29)')
  const image = tree.querySelector('img')
  const [safe, blocked] = tree.querySelectorAll('a')
  assert.equal(image.getAttribute('src'), 'https://openreview.net/images/demo_icon.svg')
  assert.equal(image.className, 'icon')
  assert.equal(safe.getAttribute('target'), '_blank')
  assert.equal(safe.getAttribute('rel'), 'noopener noreferrer')
  assert.equal(blocked.hasAttribute('href'), false)
  assert.equal(html('![x](/images/x.png "hello &quot; onerror=alert(1)")').querySelector('[onerror]'), null)
})

test('uses plain Marked for TeX input and does not pre-extract or repair it', () => {
  const p = html(String.raw`$x_i$ and $\\frac{a}{b}$ and $a_ b_c$`).querySelector('p')
  assert.match(p.textContent, /\$x_i\$/)
  assert.ok(p.textContent.includes(String.raw`$\frac{a}{b}$`))
  const matrix = html(String.raw`$$\begin{matrix}a & b \\\\ c & d\end{matrix}$$`)
  assert.ok(matrix.textContent.includes(String.raw`a & b \\ c & d`))
})

test('does not interpret Mermaid fences as diagrams', () => {
  const code = html('```mermaid\ngraph TD\n```').querySelector('pre > code')
  assert.equal(code.className, 'language-mermaid')
  assert.equal(code.textContent, 'graph TD\n')
})
