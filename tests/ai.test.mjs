import assert from 'node:assert/strict'
import { test } from 'node:test'
import { AI_STORAGE_KEY, MODEL_OPTIONS, blankExperimentConclusions, parseAssistantContent, readAiConfig, readAiSession, removeAiSession, saveAiConfig, saveAiSession } from '../src/ai.ts'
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
