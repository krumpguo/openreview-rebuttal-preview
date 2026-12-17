import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  cycleHeading,
  insertCode,
  insertComment,
  insertHorizontalRule,
  insertImage,
  insertLink,
  insertTable,
  toggleBlock,
  toggleInline,
} from '../src/editorFormat.ts'

test('toggles inline bold, italic, strikethrough and code around selections', () => {
  const bold = toggleInline('hello world', 6, 11, 'bold')
  assert.equal(bold.text, 'hello **world**')
  assert.equal(bold.text.slice(bold.start, bold.end), 'world')
  assert.equal(toggleInline(bold.text, bold.start, bold.end, 'bold').text, 'hello world')

  const italic = toggleInline('world', 0, 5, 'italic')
  assert.equal(italic.text, '*world*')
  assert.equal(toggleInline('***world***', 3, 8, 'italic').text, '**world**')
  assert.equal(toggleInline('**world**', 2, 7, 'italic').text, '***world***')

  assert.equal(toggleInline('~~old~~', 0, 7, 'strike').text, 'old')
  assert.equal(toggleInline('code', 0, 4, 'code').text, '`code`')
  assert.equal(toggleInline('`code`', 1, 5, 'code').text, 'code')
})

test('inserts inline placeholders when there is no selection', () => {
  const bold = toggleInline('ab', 1, 1, 'bold')
  assert.equal(bold.text, 'a**加粗文字**b')
  assert.equal(bold.text.slice(bold.start, bold.end), '加粗文字')
  assert.equal(toggleInline('', 0, 0, 'italic').text, '*斜体文字*')
  assert.equal(toggleInline('', 0, 0, 'strike').text, '~~删除线文字~~')
  assert.equal(toggleInline('', 0, 0, 'code').text, '`行内代码`')
})

test('toggles block quotes and list types across multiple lines', () => {
  assert.equal(toggleBlock('one\ntwo', 0, 7, 'bullet').text, '- one\n- two')
  assert.equal(toggleBlock('- one\n- two', 0, 11, 'bullet').text, 'one\ntwo')
  assert.equal(toggleBlock('* a\n* b', 0, 8, 'ordered').text, '1. a\n2. b')
  assert.equal(toggleBlock('1. a\n2. b', 0, 11, 'task').text, '- [ ] a\n- [ ] b')
  assert.equal(toggleBlock('- [ ] a\n- [ ] b', 0, 17, 'task').text, 'a\nb')
  assert.equal(toggleBlock('a\n\nb', 0, 4, 'bullet').text, '- a\n\n- b')

  assert.equal(toggleBlock('> a\nb', 0, 5, 'quote').text, '> a\n> b')
  assert.equal(toggleBlock('> a\n> b', 0, 7, 'quote').text, 'a\nb')
})

test('keeps the cursor after an inserted block prefix', () => {
  const bullet = toggleBlock('hello', 0, 5, 'bullet')
  assert.equal(bullet.text, '- hello')
  assert.equal(bullet.start, 2)

  const quoted = toggleBlock('hello', 2, 2, 'quote')
  assert.equal(quoted.text, '> hello')
  assert.equal(quoted.start, 4)
})

test('cycles heading levels and removes H6 back to plain text', () => {
  assert.equal(cycleHeading('hello', 0, 5).text, '# hello')
  assert.equal(cycleHeading('# hello', 0, 7).text, '## hello')
  assert.equal(cycleHeading('###### hello', 0, 12).text, 'hello')
  assert.equal(cycleHeading('', 0, 0).text, '# ')
  assert.equal(cycleHeading('a\n\nb', 0, 4).text, '# a\n\n# b')
})

test('inserts links and images with the useful part selected', () => {
  const selectedLink = insertLink('see paper', 4, 9)
  assert.equal(selectedLink.text, 'see [paper](https://example.com)')
  assert.equal(selectedLink.text.slice(selectedLink.start, selectedLink.end), 'https://example.com')

  const emptyLink = insertLink('', 0, 0)
  assert.equal(emptyLink.text, '[链接文字](https://example.com)')
  assert.equal(emptyLink.text.slice(emptyLink.start, emptyLink.end), '链接文字')

  const selectedImage = insertImage('fig', 0, 3)
  assert.equal(selectedImage.text, '![fig](https://example.com/image.png)')
  assert.equal(selectedImage.text.slice(selectedImage.start, selectedImage.end), 'https://example.com/image.png')

  const emptyImage = insertImage('', 0, 0)
  assert.equal(emptyImage.text.slice(emptyImage.start, emptyImage.end), '图片描述')
})

test('inserts inline code, fenced code blocks, tables, rules and comments', () => {
  const inline = insertCode('foo', 0, 3)
  assert.equal(inline.text, '`foo`')
  assert.equal(toggleInline(inline.text, inline.start, inline.end, 'code').text, 'foo')

  const multiline = insertCode('a\nb', 0, 3)
  assert.equal(multiline.text, '```\na\nb\n```')
  assert.equal(multiline.text.slice(multiline.start, multiline.end), 'a\nb')

  const block = insertCode('abc', 3, 3)
  assert.equal(block.text, 'abc\n\n```\n代码\n```')
  assert.equal(block.text.slice(block.start, block.end), '代码')

  const table = insertTable('', 0, 0)
  assert.match(table.text, /^\| 列 1 \| 列 2 \| 列 3 \|\n\| --- \| --- \| --- \|/)
  assert.equal(table.text.slice(table.start, table.end), '列 1')

  const rule = insertHorizontalRule('para', 4, 4)
  assert.equal(rule.text, 'para\n\n---')
  assert.equal(rule.start, rule.text.length)

  const comment = insertComment('', 0, 0)
  assert.equal(comment.text, '[//]: # (注释)')
  assert.equal(comment.text.slice(comment.start, comment.end), '注释')
})
