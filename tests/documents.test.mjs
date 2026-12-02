import assert from 'node:assert/strict'
import { test } from 'node:test'
import { LEGACY_DRAFT_KEY, WORKSPACE_KEY, addDocument, readWorkspace, removeDocument, updateDocument } from '../src/documents.ts'

const makeStorage = (entries) => ({ getItem: (key) => entries[key] ?? null })
const sample = '# Example'

test('migrates legacy Markdown verbatim, including empty drafts', () => {
  const markdown = String.raw`$\\frac{a}{b}$` + '  \n\n'
  for (const source of [markdown, '']) {
    const result = readWorkspace(makeStorage({ [LEGACY_DRAFT_KEY]: source }), sample)
    assert.deepEqual(result, { documents: [{ id: 'legacy', title: '原有草稿', source }], activeId: 'legacy' })
  }
})

test('preserves document selection on reload and does not resurrect a removed legacy draft', () => {
  const first = readWorkspace(makeStorage({}), sample)
  const second = addDocument(first, { id: 'second', title: 'R2', source: '' })
  const selected = { ...second, activeId: 'example' }
  assert.deepEqual(readWorkspace(makeStorage({ [WORKSPACE_KEY]: JSON.stringify(selected) }), sample), selected)
  const empty = removeDocument(removeDocument(second, 'example'), 'second')
  assert.deepEqual(readWorkspace(makeStorage({ [WORKSPACE_KEY]: JSON.stringify(empty), [LEGACY_DRAFT_KEY]: 'old' }), sample), { documents: [], activeId: null })
})

test('changes only the selected draft and picks a neighbor when it is removed', () => {
  const first = readWorkspace(makeStorage({}), sample)
  const second = addDocument(first, { id: 'second', title: 'R2', source: '' })
  const updated = updateDocument(second, 'second', { title: 'Revision', source: 'new' })
  assert.equal(updated.documents[0].source, 'new')
  assert.equal(updated.documents[0].title, 'Revision')
  assert.equal(updated.documents[1], first.documents[0])
  assert.deepEqual(removeDocument(updated, 'second'), first)
  assert.equal(removeDocument(updated, 'example').activeId, 'second')
})

test('recovers the old draft when workspace JSON is malformed', () => {
  const result = readWorkspace(makeStorage({ [WORKSPACE_KEY]: '{broken', [LEGACY_DRAFT_KEY]: 'private draft' }), sample)
  assert.equal(result.documents[0].source, 'private draft')
})
