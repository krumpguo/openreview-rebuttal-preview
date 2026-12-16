import assert from 'node:assert/strict'
import { test } from 'node:test'
import { JSDOM } from 'jsdom'
import { compactMarkdown } from '../src/compact.ts'
import { createOpenReviewRenderer } from '../src/openreview-renderer.ts'
import { SAMPLE } from '../src/sample.ts'

const dom = new JSDOM()
const render = createOpenReviewRenderer(dom.window)
const compact = (source) => compactMarkdown(source).text
const html = (source) => {
  const template = dom.window.document.createElement('template')
  template.innerHTML = render(source)
  return template.content
}

test('compacts tables and joins isolated display-math lines without changing rendered structure', () => {
  const source = `### Response to Reviewer 1

| Variant | Accuracy ↑ | Runs |
| :--- | ---: | ---: |
| Baseline | 81.2% | 3 |

$$
L = \\\\frac{1}{n} \\\\sum_{i=1}^n \\\\ell(x_i).
$$

$$
x_i = y_i
$$
`
  const result = compactMarkdown(source)
  assert.equal(result.text, `### Response to Reviewer 1

|Variant|Accuracy ↑|Runs|
|:-|-:|-:|
|Baseline|81.2%|3|

$$L = \\\\frac{1}{n} \\\\sum_{i=1}^n \\\\ell(x_i).$$

$$x_i = y_i$$`)
  assert.ok(result.saved > 0)

  const before = html(source)
  const after = html(result.text)
  assert.deepEqual([...before.querySelectorAll('th, td')].map((cell) => [cell.textContent, cell.getAttribute('align')]),
    [...after.querySelectorAll('th, td')].map((cell) => [cell.textContent, cell.getAttribute('align')]))
  assert.equal(after.querySelectorAll('p').length, before.querySelectorAll('p').length)
  assert.equal(after.querySelectorAll('p')[1].textContent.replace(/\s+/g, ''), before.querySelectorAll('p')[1].textContent.replace(/\s+/g, ''))
})

test('collapses repeated spaces and blank lines outside code, inline code, inline math and TeX commands', () => {
  const source = 'a    b  c\n\n\n\n- one   two\n>  quote\n\n`a   b` $x   + y$ \\(p  + q\\)'
  const result = compact(source)
  assert.equal(result, 'a b c\n\n- one two\n> quote\n\n`a   b` $x   + y$ \\(p  + q\\)')
})

test('preserves fenced and indented code blocks exactly, including blank lines and trailing spaces', () => {
  const fence = '```text\nline    spaces\n\n\n  indented  \n```'
  const indented = '    alpha    beta\n\n\n    gamma  '
  assert.equal(compact(`${fence}\n\n\n\n${indented}\n`), `${fence}\n\n${indented}`)
})

test('preserves two-space Markdown hard breaks and removes only unnecessary trailing spaces', () => {
  const result = compact('first line   \ncontinues   \nlast  ')
  assert.equal(result, 'first line  \ncontinues  \nlast')
  assert.equal(html(result).querySelectorAll('br').length, 2)
})

test('leaves escaped table pipes, nested list indentation, and code span pipes intact', () => {
  const result = compact('|Col|Note|\n|---|---|\n|a \\| b|c  |\n\n- outer\n    - inner')
  assert.equal(result, '|Col|Note|\n|-|-|\n|a \\| b|c|\n\n- outer\n    - inner')
})

test('is idempotent and reports no extra savings when already compact', () => {
  const once = compact(SAMPLE)
  const twice = compact(once)
  assert.equal(twice, once)
  assert.deepEqual(compactMarkdown(once), { text: once, saved: 0 })
})

test('preserves math line-break commands while joining lines bounded by $$ delimiters', () => {
  const result = compact('$$\na = b \\\\\\\\\nc = d\n$$')
  assert.equal(result, '$$a = b \\\\\\\\ c = d$$')
})

test('leaves inline math in paragraphs alone and does not compress whitespace in TeX text content', () => {
  const result = compact('We use $x_i$ here, and $$\\text{keep  spaces}$$.')
  assert.equal(result, 'We use $x_i$ here, and $$\\text{keep  spaces}$$.')
})
