import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { JSDOM } from 'jsdom'
import { act, createElement } from 'react'
import { createServer } from 'vite'

let dom, vite, App, createRoot

before(async () => {
  dom = new JSDOM('<div id="root"></div>', { url: 'https://studio.test/', pretendToBeVisual: true })
  Object.assign(globalThis, { window: dom.window, document: dom.window.document, IS_REACT_ACT_ENVIRONMENT: true })
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: window.localStorage })
  window.HTMLDialogElement.prototype.showModal ??= function () { this.open = true }
  ;({ createRoot } = await import('react-dom/client'))
  // Keep App's controlled value/onChange path, without CodeMirror's layout-dependent view.
  vite = await createServer({
    configFile: false, esbuild: { jsx: 'automatic' },
    server: { middlewareMode: true, watch: null, hmr: false, ws: false },
    optimizeDeps: { noDiscovery: true }, ssr: { noExternal: ['@uiw/react-codemirror'] },
    plugins: [{
      name: 'test-markdown-editor', enforce: 'pre',
      resolveId: (id) => id === '@uiw/react-codemirror' ? '\0editor-stub' : null,
      load: (id) => id === '\0editor-stub' ? `
        import { createElement } from 'react'
        export default ({ value, onChange }) => createElement('textarea', {
          'aria-label': 'Markdown 源码', value, onChange: (event) => onChange(event.target.value),
        })
      ` : null,
    }],
  })
  ;({ App } = await vite.ssrLoadModule('/src/App.tsx'))
})

after(async () => { await vite?.close(); dom?.window.close() })

const buttons = () => [...document.querySelectorAll('button')]
async function click(name) {
  const button = buttons().find((b) => (b.getAttribute('aria-label') || b.textContent.trim()) === name)
  assert.ok(button, `Missing button: ${name}`)
  assert.equal(button.disabled, false, `Disabled button: ${name}`)
  await act(() => button.click())
}

function field(label) {
  const input = [...document.querySelectorAll('label')].find((l) => l.textContent.trim() === label)?.control
    ?? document.querySelector(`textarea[aria-label="${label}"]`)
  assert.ok(input, `Missing field: ${label}`)
  return input
}

async function fill(label, value) {
  const input = field(label)
  assert.equal(input.disabled, false, `Disabled field: ${label}`)
  await act(() => {
    // Dispatch a browser edit, bypassing React's own value tracker on the element.
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), 'value').set.call(input, value)
    input.dispatchEvent(new window.Event('input', { bubbles: true }))
  })
}

const savedWorkspace = () => JSON.parse(localStorage.getItem('rebuttal-studio:workspace:v1'))
const instruction = '给 AI 的补充要求'
async function expectFields(paper, reviews, draft) {
  if (buttons().some((b) => b.textContent.trim() === '展开')) await click('展开')
  assert.deepEqual(['论文材料', '审稿意见', instruction].map((name) => field(name).value), [paper, reviews, draft])
}
const conversation = () => document.querySelector('.ai-conversation').textContent

async function workspace(t, initialSource) {
  localStorage.clear()
  if (initialSource !== undefined) localStorage.setItem('rebuttal-studio:draft:v1', initialSource)
  const requests = []
  t.mock.method(globalThis, 'fetch', (_url, options) => new Promise((resolve) => {
    const respond = (content) => resolve(Response.json({ choices: [{ message: { content } }] }))
    requests.push({
      body: options.body, signal: options.signal, respond,
      reply: (text) => respond(JSON.stringify({ advice: 'Advice', rebuttal: text })),
    })
  }))
  let root
  async function mount() {
    if (root) await act(() => root.unmount())
    root = createRoot(document.getElementById('root'))
    await act(() => root.render(createElement(App)))
    await click('AI 助手')
  }
  t.after(async () => { if (root) await act(() => root.unmount()) })
  await mount()
  await fill('DeepSeek API Key', 'test-only-not-a-key')
  return { requests, mount }
}

for (const [name, initial, choice, action, expected] of [
  ['plain append is the default', 'Review.', false, '追加到当前文档', 'Review.\n\nReply.'],
  ['selected divider separates review and reply', 'Review.\n', true, '追加到当前文档', 'Review.\n\n---\n\nReply.'],
  ['blank document starts directly with the reply', ' \n\t', false, '追加到当前文档', 'Reply.'],
  ['new document ignores the append option', 'Review.', true, '写入新文档', 'Reply.'],
]) {
  test(name, async (t) => {
    const { requests } = await workspace(t, initial)
    await fill('审稿意见', 'Review input')
    await click('生成 Rebuttal')
    assert.equal(requests.length, 1, document.querySelector('[role="alert"]')?.textContent)
    await act(() => requests[0].reply('Reply.'))
    const option = document.querySelector('.ai-draft-actions input[type="checkbox"]')
    assert.equal(!!option, !!initial.trim())
    if (option) assert.equal(option.checked, false)
    if (choice) await act(() => option.click())
    await click(action)
    const saved = savedWorkspace()
    const source = saved.documents.find((doc) => doc.id === saved.activeId).source
    assert.equal(source, expected)
    if (action === '写入新文档') assert.equal(saved.documents.find((doc) => doc.id === 'legacy').source, initial)
    const { createOpenReviewRenderer } = await vite.ssrLoadModule('/src/openreview-renderer.ts')
    assert.equal(JSDOM.fragment(createOpenReviewRenderer(window)(source)).querySelectorAll('hr').length, choice && action === '追加到当前文档' ? 1 : 0)
  })
}

test('a background reply stays with its document, and both assistants restore their own context after reload', async (t) => {
  const { requests, mount } = await workspace(t)
  await fill('论文材料', 'Paper-A')
  await fill('审稿意见', 'Review-A')
  await fill(instruction, 'Question-A')
  await click('生成 Rebuttal')
  assert.equal(requests.length, 1)
  assert.equal(field(instruction).disabled, true)

  await click('新建文档')
  await expectFields('', '', '')
  assert.equal(document.querySelector('.ai-message'), null)
  await fill('论文材料', 'Paper-B')
  await fill('审稿意见', 'Review-B')
  await fill(instruction, 'Unsent-B')
  await act(() => requests[0].reply('Answer-A'))
  assert.equal(document.querySelector('.ai-message'), null)
  await expectFields('Paper-B', 'Review-B', 'Unsent-B')

  await click('Rebuttal 示例')
  assert.match(conversation(), /Question-A/)
  assert.match(conversation(), /Answer-A/)
  await expectFields('Paper-A', 'Review-A', '')
  await fill(instruction, 'Unsent-A')
  await click('未命名文档')
  await mount()
  await expectFields('Paper-B', 'Review-B', 'Unsent-B')
  assert.equal(document.querySelector('.ai-message'), null)
  await click('Rebuttal 示例')
  await expectFields('Paper-A', 'Review-A', 'Unsent-A')
  assert.match(conversation(), /Question-A/)
  assert.match(conversation(), /Answer-A/)

  await click('未命名文档')
  await click('生成 Rebuttal')
  assert.equal(requests.length, 2)
  for (const value of ['Paper-B', 'Review-B', 'Unsent-B']) assert.ok(requests[1].body.includes(value))
  assert.doesNotMatch(requests[1].body, /Paper-A|Review-A|Question-A|Answer-A|Unsent-A/)
  await act(() => requests[1].reply('Answer-B'))
})

test('deleting a document during a request cannot resurrect its assistant or change its neighbor', async (t) => {
  const { requests, mount } = await workspace(t)
  await fill(instruction, 'Keep this draft')
  await click('新建文档')
  await fill('论文材料', 'Deleted-paper')
  await click('生成 Rebuttal')
  assert.equal(requests.length, 1)
  await click('删除文档')
  await click('确认删除')
  assert.equal(requests[0].signal?.aborted, true)
  // Simulate a transport that still delivers a response after cancellation.
  await act(() => requests[0].reply('Deleted-answer'))
  assert.doesNotMatch(Object.values(localStorage).join('\n'), /Deleted-paper|Deleted-answer/)
  await mount()
  await expectFields('', '', 'Keep this draft')
  assert.equal(document.querySelector('.ai-message'), null)
  assert.ok(!buttons().some((b) => b.textContent.trim() === '未命名文档'))
})

const markdownField = 'Markdown 源码'
const sourceField = '源码编辑指令'
function expectSource(expected) {
  const { documents, activeId } = savedWorkspace()
  assert.equal(documents.find((doc) => doc.id === activeId).source, expected)
  assert.equal(field(markdownField).value, expected)
}

async function startEdit(requests, command) {
  const count = requests.length
  await click('编辑当前文档')
  await fill(sourceField, command)
  await click('执行修改')
  assert.equal(requests.length, count + 1, document.querySelector('[role="alert"]')?.textContent)
  return requests[count]
}
const patch = (summary, edits) => JSON.stringify({ summary, edits })

test('a source edit deletes and replaces only the requested text in place; undo restores the exact Markdown', async (t) => {
  const source = '# Response\n\nRemove this line.\nKeep $x^2$.  \nOld wording.\n'
  const command = '删除多余的一行，并把最后一句改得更直接。'
  const { requests } = await workspace(t, source)
  await expectFields('', '', '') // Draft mode is still the default.
  const edit = await startEdit(requests, command) // No paper, reviews or drafting history.
  await act(() => edit.respond(patch('已删除冗余文字并改写末句。', [
    { before: 'Remove this line.\n', after: '' }, { before: 'Old wording.', after: 'New wording.' },
  ])))
  expectSource('# Response\n\nKeep $x^2$.  \nNew wording.\n')
  assert.equal(savedWorkspace().documents.length, 1)
  await click('撤销本次修改')
  expectSource(source)
})

test('source editing shares only the current Markdown and edit instruction, not drafting materials, chat or other documents', async (t) => {
  const source = 'Current-markdown-marker.'
  const command = 'Edit-instruction-marker.'
  const { requests } = await workspace(t, source)
  await click('新建文档')
  await fill(markdownField, 'Neighbor-markdown-marker.')
  await click('原有草稿')
  await fill('论文材料', 'Private-paper-marker')
  await fill('审稿意见', 'Private-review-marker')
  await fill(instruction, 'Draft-question-marker')
  await click('生成 Rebuttal')
  await act(() => requests[0].reply('Draft-answer-marker'))
  const edit = await startEdit(requests, command)
  const { messages } = JSON.parse(edit.body)
  assert.deepEqual(messages.map((message) => message.role), ['system', 'user'])
  assert.deepEqual(JSON.parse(messages[1].content), { source, instruction: command })
  assert.doesNotMatch(edit.body, /Private-paper-marker|Private-review-marker|Draft-question-marker|Draft-answer-marker|Neighbor-markdown-marker/)
  await act(() => edit.respond(patch('请明确要改写哪一句。', [])))
  expectSource(source)
  assert.ok(document.querySelector('.ai-panel').textContent.includes('请明确要改写哪一句。'))
})

for (const returnToOriginal of [false, true]) {
  test(`switching documents discards a pending edit, even if it arrives ${returnToOriginal ? 'after switching back' : 'in the other document'}`, async (t) => {
    const { requests } = await workspace(t, 'Document A: shared text.')
    await click('新建文档')
    await fill(markdownField, 'Document B: shared text.')
    await click('原有草稿')
    const edit = await startEdit(requests, '改写 shared text。')
    await click('未命名文档')
    if (returnToOriginal) await click('原有草稿')
    const beforeResponse = savedWorkspace()
    await act(() => edit.respond(patch('已改写', [{ before: 'shared text', after: 'changed text' }])))
    assert.deepEqual(savedWorkspace(), beforeResponse)
    expectSource(returnToOriginal ? 'Document A: shared text.' : 'Document B: shared text.')
  })
}

test('a late edit cannot overwrite a manual change, even when its target still matches', async (t) => {
  const { requests } = await workspace(t, 'Unchanged target.')
  const edit = await startEdit(requests, '改写 target。')
  const manual = 'Manual introduction.\n\nUnchanged target.'
  await fill(markdownField, manual)
  await act(() => edit.respond(patch('已改写', [{ before: 'target', after: 'replacement' }])))
  expectSource(manual)
})

test('undoing an AI edit cannot discard a subsequent manual change', async (t) => {
  const { requests } = await workspace(t, 'Original sentence.')
  const edit = await startEdit(requests, '润色首句。')
  await act(() => edit.respond(patch('已润色', [{ before: 'Original', after: 'Edited' }])))
  expectSource('Edited sentence.')
  const manual = 'Edited sentence.\nAuthor note.'
  await fill(markdownField, manual)
  const undo = buttons().find((button) => button.textContent.trim() === '撤销本次修改')
  if (undo && !undo.disabled) await click('撤销本次修改')
  expectSource(manual)
})

for (const [name, response] of [
  ['an empty model response', ''],
  ['malformed JSON', '{"edits":['],
  ['an ambiguous target after a valid edit', patch('已改写', [
    { before: 'Intro', after: 'Replacement' }, { before: 'repeated', after: 'unique' },
  ])],
]) {
  test(`${name} does not change any Markdown`, async (t) => {
    const source = 'Intro: repeated, repeated.'
    const { requests } = await workspace(t, source)
    const edit = await startEdit(requests, '改写段落。')
    await act(() => edit.respond(response))
    expectSource(source)
    assert.ok(document.querySelector('.ai-panel [role="alert"]')?.textContent.trim())
  })
}
