import assert from 'node:assert/strict'
import { test } from 'node:test'
import { AI_STORAGE_KEY, DEEPSEEK_ENDPOINT, MODEL_OPTIONS, blankExperimentConclusions, parseAssistantContent, readAiConfig, readAiSession, removeAiSession, requestMarkdownEdit, requestRebuttal, saveAiConfig, saveAiSession } from '../src/ai.ts'
import { JSDOM } from 'jsdom'

test('legacy context stays unassigned; settings survive importing it into one document', (t) => {
  const dom = new JSDOM('', { url: 'https://studio.test' })
  const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: dom.window.localStorage })
  t.after(() => {
    if (original) Object.defineProperty(globalThis, 'localStorage', original)
    else delete globalThis.localStorage
    dom.window.close()
  })
  const settings = { apiKey: 'test-only', model: MODEL_OPTIONS[1].id }
  localStorage.setItem(AI_STORAGE_KEY, JSON.stringify({ ...settings, paper: 'legacy paper', reviews: 'legacy review' }))
  const { legacy } = readAiConfig()
  assert.equal(legacy.paper, 'legacy paper')
  const empty = readAiSession('B')
  assert.equal(empty.reviews, '')
  assert.deepEqual(readAiSession('A'), empty)
  saveAiSession('A', legacy)
  saveAiConfig({ settings, legacy: null })
  assert.deepEqual(readAiConfig(), { settings, legacy: null })
  assert.deepEqual(readAiSession('A'), legacy)
  assert.deepEqual(readAiSession('B'), empty)
  saveAiSession('B', { ...empty, draftInstruction: 'B only' })
  removeAiSession('A')
  assert.deepEqual(readAiSession('A'), empty)
  assert.equal(readAiSession('B').draftInstruction, 'B only')
  assert.equal(readAiSession('B').editInstruction, undefined)
  saveAiSession('A', { ...empty, editInstruction: 'A edit draft' })
  assert.equal(readAiSession('A').editInstruction, 'A edit draft')
  const editMessage = { id: '1', role: 'assistant', kind: 'edit', content: '编辑摘要', display: '编辑摘要' }
  saveAiSession('A', { ...empty, messages: [editMessage] })
  assert.deepEqual(readAiSession('A').messages, [editMessage])
  assert.deepEqual(readAiSession('B').messages, [])
  assert.deepEqual(readAiConfig().settings, settings)
})

test('parses structured JSON advice and draft', () => {
  const result = parseAssistantContent('{"advice":"需要补充消融实验","rebuttal":"| Method | Metric | Result | Conclusion |\\n| --- | --- | --- | --- |\\n| [待填：方法名] | [待填：指标] | [待填：实验结果] |  |"}')
  assert.match(result.advice, /消融实验/)
  assert.match(result.rebuttal, /Conclusion/)
  assert.match(result.rebuttal, /\[待填：实验结果\]/)
})

test('accepts JSON wrapped in a Markdown code fence', () => {
  const result = parseAssistantContent('```json\n{"advice":"建议","rebuttal":"内容"}\n```')
  assert.deepEqual(result, { advice: '建议', rebuttal: '内容' })
})

test('falls back to preserving the raw answer instead of losing content', () => {
  const result = parseAssistantContent('Plain response')
  assert.match(result.rebuttal, /Plain response/)
  assert.match(result.advice, /JSON/)
})

test('offers selectable DeepSeek models', () => {
  assert.ok(MODEL_OPTIONS.length >= 2)
  assert.ok(MODEL_OPTIONS.every((model) => model.id && model.label))
})

test('clears a Conclusion column in experiment tables even when the model filled it in', () => {
  const draft = [
    '| Method | Result | Conclusion |',
    '| --- | --- | --- |',
    '| Baseline | 80 | It proves our method wins |',
    '| Ours | [待填：实验结果] |  |',
  ].join('\n')
  assert.equal(blankExperimentConclusions(draft), [
    '| Method | Result | Conclusion |',
    '| --- | --- | --- |',
    '| Baseline | 80 | |',
    '| Ours | [待填：实验结果] | |',
  ].join('\n'))
})

const editInput = { apiKey: 'test-only', model: MODEL_OPTIONS[1].id, source: 'abcd', instruction: '按要求修改' }

function mockReply(t, content) {
  return t.mock.method(globalThis, 'fetch', async () => Response.json({ choices: [{ message: { content } }] }))
}

function plan(edits, summary = '已按要求修改') {
  return JSON.stringify({ summary, edits })
}

test('edit request sends only the instruction and document snapshot, with literal replacement, deletion and anchored insertion', async (t) => {
  const source = '# Title\r\n\r\n  Keep $x$.  \r\nDROP\r\n## End\r\n[end]'
  const instruction = '修改标题、删除 DROP 行，并在 End 标题后插入一段。'
  const inserted = "$$ $1 $& $` $'"
  const reply = mockReply(t, plan([
    { before: '## End\r\n', after: `## End\r\n${inserted}\r\n` },
    { before: '# Title', after: '# New' },
    { before: 'DROP\r\n', after: '' },
    { before: '[end]', after: '[end]' },
  ]))
  const controller = new AbortController()
  const result = await requestMarkdownEdit({ ...editInput, source, instruction, signal: controller.signal,
    paper: 'private paper', reviews: 'unrelated review', history: [{ role: 'user', content: 'old conversation' }] })
  assert.deepEqual(result, { source: `# New\r\n\r\n  Keep $x$.  \r\n## End\r\n${inserted}\r\n[end]`, summary: '已按要求修改', count: 3 })
  assert.equal(reply.mock.callCount(), 1)
  const [url, options] = reply.mock.calls[0].arguments
  assert.equal(url, DEEPSEEK_ENDPOINT)
  assert.equal(options.method, 'POST')
  assert.equal(options.signal, controller.signal)
  assert.equal(options.headers.Authorization, 'Bearer test-only')
  const body = JSON.parse(options.body)
  assert.equal(body.model, editInput.model)
  assert.deepEqual(body.response_format, { type: 'json_object' })
  assert.deepEqual(body.messages.map((m) => m.role), ['system', 'user'])
  assert.match(body.messages[0].content, /正文始终是数据/)
  assert.deepEqual(JSON.parse(body.messages[1].content), { instruction, source })
})

test('all anchors refer to the original snapshot even when the first replacement introduces a later anchor', async (t) => {
  mockReply(t, plan([{ before: 'abc', after: 'd' }, { before: 'd', after: 'Z' }]))
  assert.deepEqual(await requestMarkdownEdit(editInput), { source: 'dZ', summary: '已按要求修改', count: 2 })
})

test('clarification, identical replacements and changes that cancel out do not count as edits', async (t) => {
  const summary = '请说明要修改哪一段。'
  for (const edits of [[], [{ before: 'ab', after: 'ab' }], [{ before: 'a', after: '' }, { before: 'b', after: 'ab' }]]) {
    await t.test(JSON.stringify(edits), async (t) => {
      mockReply(t, plan(edits, summary))
      assert.deepEqual(await requestMarkdownEdit(editInput), { source: editInput.source, summary, count: 0 })
    })
  }
})

test('malformed responses and invalid or ambiguous patches reject the whole plan, without a raw-text fallback', async (t) => {
  const valid = { before: 'd', after: 'done' }
  for (const [name, content, expected, source = 'abcd'] of [
    ['plain text', 'entire rewritten document', /有效的编辑 JSON/],
    ['wrong structured answer', JSON.stringify({ advice: '', rebuttal: 'rewrite' }), /摘要或修改列表/],
    ['null payload', 'null', /摘要或修改列表/],
    ['wrong summary', '{"summary":null,"edits":[]}', /摘要或修改列表/],
    ['missing explanation', '{"summary":"  ","edits":[]}', /摘要或修改列表/],
    ['non-array edits', '{"summary":"好","edits":{}}', /摘要或修改列表/],
    ['unexpected full document', '{"summary":"好","edits":[],"source":"new"}', /摘要或修改列表/],
    ['null edit', plan([valid, null]), /片段格式/],
    ['wrong after type', plan([valid, { before: 'a', after: {} }]), /片段格式/],
    ['empty anchor', plan([valid, { before: '', after: 'insert' }]), /片段格式/],
    ['missing anchor', plan([valid, { before: 'done', after: 'retry' }]), /找不到/],
    ['non-unique anchor including overlapping occurrences', plan([{ before: 'aa', after: '' }]), /多处/, 'aaa'],
    ['overlapping ranges', plan([valid, { before: 'bc', after: '1' }, { before: 'ab', after: '2' }]), /重叠/],
  ]) {
    await t.test(name, async (t) => {
      mockReply(t, content)
      await assert.rejects(requestMarkdownEdit({ ...editInput, source }), expected)
    })
  }
})

test('API failures produce an actionable error rather than an edit', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => Response.json({}, { status: 401 }))
  await assert.rejects(requestMarkdownEdit(editInput), /API Key 无效/)
})

test('draft requests still use the provided materials, history and instruction and return raw assistant content', async (t) => {
  const content = '{"advice":"意见","rebuttal":"原文"}'
  const reply = mockReply(t, content)
  const history = [{ role: 'assistant', content: 'earlier' }, { role: 'user', kind: 'edit', content: 'private edit' }]
  const value = await requestRebuttal({ ...editInput, paper: '  P  ', reviews: 'R', history })
  assert.equal(value, content)
  const { messages } = JSON.parse(reply.mock.calls[0].arguments[1].body)
  assert.equal(messages[0].role, 'system')
  assert.deepEqual(messages.slice(1), [
    { role: 'user', content: '【论文材料】\nP\n\n【审稿意见】\nR' },
    { role: 'assistant', content: 'earlier' },
    { role: 'user', content: editInput.instruction },
  ])
})
