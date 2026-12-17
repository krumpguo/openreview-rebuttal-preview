export type InlineKind = 'bold' | 'italic' | 'strike' | 'code'
export type BlockKind = 'quote' | 'bullet' | 'ordered' | 'task'

export interface FormatResult {
  text: string
  start: number
  end: number
}

const INLINE: Record<InlineKind, { marker: string; placeholder: string; char: string; count: number }> = {
  bold: { marker: '**', placeholder: '加粗文字', char: '*', count: 2 },
  italic: { marker: '*', placeholder: '斜体文字', char: '*', count: 1 },
  strike: { marker: '~~', placeholder: '删除线文字', char: '~', count: 2 },
  code: { marker: '`', placeholder: '行内代码', char: '`', count: 1 },
}

function countRunLeft(text: string, position: number, char: string) {
  let count = 0
  while (position - count - 1 >= 0 && text[position - count - 1] === char) count++
  return count
}

function countRunRight(text: string, position: number, char: string) {
  let count = 0
  while (position + count < text.length && text[position + count] === char) count++
  return count
}

export function toggleInline(doc: string, from: number, to: number, kind: InlineKind): FormatResult {
  const { marker, placeholder, char, count } = INLINE[kind]
  const before = doc.slice(0, from)
  const after = doc.slice(to)
  if (from === to) {
    return {
      text: `${before}${marker}${placeholder}${marker}${after}`,
      start: from + marker.length,
      end: from + marker.length + placeholder.length,
    }
  }

  const selected = doc.slice(from, to)
  const leadRun = countRunRight(selected, 0, char)
  const trailRun = countRunLeft(selected, selected.length, char)
  const selectedWrapped = kind === 'italic'
    ? leadRun % 2 === 1 && trailRun % 2 === 1 && selected.length >= 2
    : kind === 'code'
      ? leadRun === 1 && trailRun === 1 && selected.length >= 2
      : selected.startsWith(marker) && selected.endsWith(marker)
        && leadRun >= count && trailRun >= count && selected.length >= count * 2
  if (selectedWrapped) {
    const inner = selected.slice(marker.length, selected.length - marker.length)
    return { text: `${before}${inner}${after}`, start: from, end: from + inner.length }
  }

  const leftRun = countRunLeft(doc, from, char)
  const rightRun = countRunRight(doc, to, char)
  const surrounded = kind === 'italic'
    ? leftRun % 2 === 1 && rightRun % 2 === 1
    : kind === 'code'
      ? leftRun === 1 && rightRun === 1
      : leftRun >= count && rightRun >= count
  if (surrounded) {
    return {
      text: `${before.slice(0, from - marker.length)}${selected}${after.slice(marker.length)}`,
      start: from - marker.length,
      end: to - marker.length,
    }
  }

  return {
    text: `${before}${marker}${selected}${marker}${after}`,
    start: from + marker.length,
    end: to + marker.length,
  }
}

interface LineRange {
  start: number
  end: number
}

function lineRange(doc: string, from: number, to: number): LineRange {
  const start = doc.lastIndexOf('\n', from - 1) + 1
  let reference = to
  if (to > from && doc[to - 1] === '\n') reference = to - 1
  let end = doc.indexOf('\n', reference)
  if (end === -1) end = doc.length
  return { start, end }
}

function prefixChange(oldLine: string, newLine: string) {
  let suffix = 0
  const limit = Math.min(oldLine.length, newLine.length)
  while (suffix < limit && oldLine[oldLine.length - 1 - suffix] === newLine[newLine.length - 1 - suffix]) suffix++
  return { oldPrefix: oldLine.length - suffix, newPrefix: newLine.length - suffix }
}

function mapBlockPoint(oldLines: string[], newLines: string[], blockStart: number, position: number, newBlockEnd: number) {
  let oldOffset = 0
  let newOffset = 0
  for (let index = 0; index < oldLines.length; index++) {
    const oldLine = oldLines[index]
    const newLine = newLines[index]
    const oldLineStart = blockStart + oldOffset
    const newLineStart = blockStart + newOffset
    const oldLineEnd = oldLineStart + oldLine.length
    if (position <= oldLineEnd) {
      const local = position - oldLineStart
      const { oldPrefix, newPrefix } = prefixChange(oldLine, newLine)
      const mapped = local <= oldPrefix ? newPrefix : newPrefix + (local - oldPrefix)
      return newLineStart + Math.min(mapped, newLine.length)
    }
    oldOffset += oldLine.length + 1
    newOffset += newLine.length + 1
  }
  return newBlockEnd
}

function transformLines(doc: string, from: number, to: number, transform: (lines: string[]) => string[]): FormatResult {
  const range = lineRange(doc, from, to)
  const oldLines = doc.slice(range.start, range.end).split('\n')
  const newLines = transform(oldLines)
  if (oldLines.length === newLines.length && oldLines.every((line, index) => line === newLines[index])) {
    return { text: doc, start: from, end: to }
  }
  const newBlock = newLines.join('\n')
  const newEnd = range.start + newBlock.length
  const mappedFrom = mapBlockPoint(oldLines, newLines, range.start, Math.min(from, range.end), newEnd)
  const mappedTo = mapBlockPoint(oldLines, newLines, range.start, Math.min(to, range.end), newEnd)
  return {
    text: `${doc.slice(0, range.start)}${newBlock}${doc.slice(range.end)}`,
    start: Math.min(mappedFrom, mappedTo),
    end: Math.max(mappedFrom, mappedTo),
  }
}

function activeIndexes(lines: string[]) {
  if (lines.length === 1) return [0]
  const indexes = lines.map((line, index) => (line.trim() ? index : -1)).filter((index) => index >= 0)
  return indexes.length ? indexes : []
}

function isQuoted(line: string) {
  return /^\s*>\s?/.test(line)
}

function stripList(line: string) {
  return line.replace(/^(\s*)(?:[-*+]\s+\[[ xX]\]\s+|[-*+]\s+|\d+[.)]\s+)/, '$1')
}

function isBullet(line: string) {
  return /^\s*[-*+]\s+(?!\[[ xX]\])/.test(line)
}

function isOrdered(line: string) {
  return /^\s*\d+[.)]\s+/.test(line)
}

function isTask(line: string) {
  return /^\s*[-*+]\s+\[[ xX]\]\s+/.test(line)
}

export function toggleBlock(doc: string, from: number, to: number, kind: BlockKind): FormatResult {
  return transformLines(doc, from, to, (lines) => {
    const indexes = activeIndexes(lines)
    if (!indexes.length) return lines
    const next = [...lines]

    if (kind === 'quote') {
      const allQuoted = indexes.every((index) => isQuoted(lines[index]))
      for (const index of indexes) {
        if (allQuoted) next[index] = lines[index].replace(/^(\s*)>\s?/, '$1')
        else if (!isQuoted(lines[index])) next[index] = lines[index].replace(/^(\s*)/, '$1> ')
      }
      return next
    }

    const matches = kind === 'bullet' ? isBullet : kind === 'ordered' ? isOrdered : isTask
    const allTarget = indexes.every((index) => matches(lines[index]))
    if (allTarget) {
      for (const index of indexes) next[index] = stripList(lines[index])
      return next
    }

    let order = 0
    for (const index of indexes) {
      const stripped = stripList(lines[index])
      const match = stripped.match(/^(\s*)(.*)$/)
      const indent = match?.[1] ?? ''
      const content = match?.[2] ?? stripped
      if (kind === 'bullet') next[index] = `${indent}- ${content}`
      else if (kind === 'task') next[index] = `${indent}- [ ] ${content}`
      else {
        order++
        next[index] = `${indent}${order}. ${content}`
      }
    }
    return next
  })
}

export function cycleHeading(doc: string, from: number, to: number): FormatResult {
  return transformLines(doc, from, to, (lines) => {
    const indexes = activeIndexes(lines)
    if (!indexes.length) return lines
    const next = [...lines]
    for (const index of indexes) {
      const line = lines[index]
      const heading = line.match(/^(\s*)(#{1,6})\s+(.*)$/)
      if (heading) {
        const level = heading[2].length
        next[index] = level >= 6 ? `${heading[1]}${heading[3]}` : `${heading[1]}${'#'.repeat(level + 1)} ${heading[3]}`
      } else if (!line.trim()) {
        next[index] = `${line}# `
      } else {
        const indent = line.match(/^\s*/)?.[0] ?? ''
        next[index] = `${indent}# ${line.slice(indent.length)}`
      }
    }
    return next
  })
}

function insertStandalone(doc: string, from: number, to: number, block: string, relativeStart: number, relativeEnd: number): FormatResult {
  const before = doc.slice(0, from)
  const after = doc.slice(to)
  let prefix = ''
  if (before.length) {
    if (!before.endsWith('\n')) prefix = '\n\n'
    else if (!before.endsWith('\n\n')) prefix = '\n'
  }
  const suffix = after.length && !after.startsWith('\n') ? '\n\n' : ''
  return {
    text: `${before}${prefix}${block}${suffix}${after}`,
    start: from + prefix.length + relativeStart,
    end: from + prefix.length + relativeEnd,
  }
}

export function insertLink(doc: string, from: number, to: number): FormatResult {
  const selected = doc.slice(from, to)
  const label = selected || '链接文字'
  const url = 'https://example.com'
  const insert = `[${label}](${url})`
  if (!selected) {
    return {
      text: `${doc.slice(0, from)}${insert}${doc.slice(to)}`,
      start: from + 1,
      end: from + 1 + label.length,
    }
  }
  const urlStart = from + 1 + label.length + 2
  return {
    text: `${doc.slice(0, from)}${insert}${doc.slice(to)}`,
    start: urlStart,
    end: urlStart + url.length,
  }
}

export function insertImage(doc: string, from: number, to: number): FormatResult {
  const selected = doc.slice(from, to)
  const label = selected || '图片描述'
  const url = 'https://example.com/image.png'
  const insert = `![${label}](${url})`
  if (!selected) {
    return {
      text: `${doc.slice(0, from)}${insert}${doc.slice(to)}`,
      start: from + 2,
      end: from + 2 + label.length,
    }
  }
  const urlStart = from + 2 + label.length + 2
  return {
    text: `${doc.slice(0, from)}${insert}${doc.slice(to)}`,
    start: urlStart,
    end: urlStart + url.length,
  }
}

export function insertTable(doc: string, from: number, to: number): FormatResult {
  const block = [
    '| 列 1 | 列 2 | 列 3 |',
    '| --- | --- | --- |',
    '|  |  |  |',
    '|  |  |  |',
  ].join('\n')
  const cellStart = block.indexOf('列 1')
  return insertStandalone(doc, from, to, block, cellStart, cellStart + '列 1'.length)
}

export function insertHorizontalRule(doc: string, from: number, to: number): FormatResult {
  const block = '---'
  return insertStandalone(doc, from, to, block, block.length, block.length)
}

export function insertComment(doc: string, from: number, to: number): FormatResult {
  const selected = doc.slice(from, to).trim()
  const comment = (selected || '注释').replace(/\s+/g, ' ').replace(/[)]/g, '）')
  const block = `[//]: # (${comment})`
  const start = block.indexOf(comment)
  return insertStandalone(doc, from, to, block, start, start + comment.length)
}

export function insertCode(doc: string, from: number, to: number): FormatResult {
  const selected = doc.slice(from, to)
  if (selected && !selected.includes('\n')) return toggleInline(doc, from, to, 'code')

  if (selected) {
    const before = doc.slice(0, from)
    const after = doc.slice(to)
    const prefix = before && !before.endsWith('\n') ? '\n' : ''
    const suffix = after && !after.startsWith('\n') ? '\n' : ''
    const block = `\`\`\`\n${selected}\n\`\`\``
    const contentStart = from + prefix.length + 4
    return {
      text: `${before}${prefix}${block}${suffix}${after}`,
      start: contentStart,
      end: contentStart + selected.length,
    }
  }

  const block = '```\n代码\n```'
  const contentStart = block.indexOf('代码')
  return insertStandalone(doc, from, to, block, contentStart, contentStart + '代码'.length)
}
