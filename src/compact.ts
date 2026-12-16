export type CompactResult = { text: string; saved: number }

const FENCE = /^ {0,3}(`{3,}|~{3,})/
const INDENTED = /^(?: {4}|\t)/
const MATH_DELIMITER = /^\s*\$\$\s*$/
const TABLE_CELL_DELIMITER = /^:?-+:?$/

function splitCells(line: string): string[] {
  const cells: string[] = []
  let cell = ''
  for (let i = 0; i < line.length; i++) {
    if (line[i] === '\\' && i + 1 < line.length) {
      cell += line[i] + line[i + 1]
      i++
    } else if (line[i] === '|') {
      cells.push(cell)
      cell = ''
    } else {
      cell += line[i]
    }
  }
  cells.push(cell)
  return cells
}

function compactDelimiterCell(cell: string): string {
  const trimmed = cell.trim()
  if (!TABLE_CELL_DELIMITER.test(trimmed)) return compactInline(trimmed)
  const left = trimmed.startsWith(':')
  const right = trimmed.endsWith(':')
  return `${left ? ':' : ''}-${right ? ':' : ''}`
}

function compactInline(text: string): string {
  let result = ''
  let i = 0
  while (i < text.length) {
    const char = text[i]
    if (char === '\\' && i + 1 < text.length) {
      const next = text[i + 1]
      if (next === '(' || next === '[') {
        const close = next === '(' ? '\\)' : '\\]'
        const end = text.indexOf(close, i + 2)
        if (end >= 0) {
          result += text.slice(i, end + 2)
          i = end + 2
          continue
        }
      }
      result += char + next
      i += 2
      continue
    }
    if (char === '`') {
      let length = 1
      while (text[i + length] === '`') length++
      let j = i + length
      let end = -1
      while (j < text.length) {
        if (text[j] === '`') {
          let run = 1
          while (text[j + run] === '`') run++
          if (run === length) { end = j; break }
          j += run
        } else {
          j++
        }
      }
      if (end > i) {
        result += text.slice(i, end + length)
        i = end + length
      } else {
        result += text.slice(i, i + length)
        i += length
      }
      continue
    }
    if (char === '$') {
      const marker = text[i + 1] === '$' ? '$$' : '$'
      let j = i + marker.length
      let end = -1
      while (j < text.length) {
        if (text[j] === '\\') { j += 2; continue }
        if (text.startsWith(marker, j)) { end = j; break }
        j++
      }
      if (end >= 0) {
        result += text.slice(i, end + marker.length)
        i = end + marker.length
      } else {
        result += marker
        i += marker.length
      }
      continue
    }
    if (char === ' ') {
      while (text[i] === ' ') i++
      result += ' '
      continue
    }
    result += char
    i++
  }
  return result
}

function compactTableRow(line: string, delimiter = false): string {
  return splitCells(line)
    .map((cell) => delimiter ? compactDelimiterCell(cell) : compactInline(cell.trim()))
    .join('|')
}

function isTableDelimiter(line: string): boolean {
  if (!line.includes('|')) return false
  const cells = splitCells(line)
  const meaningful = cells.filter((cell, index) => !(cell.trim() === '' && (index === 0 || index === cells.length - 1)))
  return meaningful.length > 0 && meaningful.every((cell) => TABLE_CELL_DELIMITER.test(cell.trim()))
}

function hasPipe(line: string): boolean {
  for (let i = 0; i < line.length; i++) {
    if (line[i] === '\\') i++
    else if (line[i] === '|') return true
  }
  return false
}

function compactLine(line: string, atEnd = false): string {
  const indent = line.match(/^[ \t]*/)![0]
  let rest = line.slice(indent.length)
  if (!rest) return ''

  const trailing = rest.match(/ +$/)
  let suffix = ''
  if (trailing && !rest.slice(0, -trailing[0].length).endsWith('\\')) {
    rest = rest.slice(0, -trailing[0].length)
    if (!atEnd && trailing[0].length >= 2) suffix = '  '
  }
  if (!rest) return ''
  return indent + compactInline(rest) + suffix
}

export function compactMarkdown(source: string): CompactResult {
  const lines = source.replace(/\r\n?/g, '\n').split('\n')
  let lastNonBlank = lines.length - 1
  while (lastNonBlank >= 0 && lines[lastNonBlank].trim() === '') lastNonBlank--
  const out: string[] = []
  let i = 0

  while (i < lines.length) {
    const line = lines[i]

    const fence = line.match(FENCE)
    if (fence) {
      const marker = fence[1][0]
      const length = fence[1].length
      out.push(line)
      i++
      while (i < lines.length) {
        out.push(lines[i])
        const close = lines[i].match(/^ {0,3}(`{3,}|~{3,})[ \t]*$/)
        i++
        if (close && close[1][0] === marker && close[1].length >= length) break
      }
      continue
    }

    if (INDENTED.test(line) && (out.length === 0 || out[out.length - 1] === '')) {
      out.push(line)
      i++
      while (i < lines.length) {
        if (INDENTED.test(lines[i])) {
          out.push(lines[i])
          i++
          continue
        }
        if (lines[i].trim() === '') {
          let j = i
          while (j < lines.length && lines[j].trim() === '') j++
          if (j < lines.length && INDENTED.test(lines[j])) {
            while (i < j) out.push(lines[i++])
            continue
          }
        }
        break
      }
      continue
    }

    if (MATH_DELIMITER.test(line)) {
      let j = i + 1
      while (j < lines.length && !MATH_DELIMITER.test(lines[j])) j++
      if (j < lines.length) {
        const body = lines.slice(i + 1, j).map((entry) => entry.trim()).filter(Boolean).join(' ')
        out.push(`$$${body}$$`)
        i = j + 1
        continue
      }
    }

    if (line.trim() === '') {
      if (out.length > 0 && out[out.length - 1] !== '') out.push('')
      i++
      continue
    }

    if (hasPipe(line) && i + 1 < lines.length && isTableDelimiter(lines[i + 1])) {
      out.push(compactTableRow(line))
      out.push(compactTableRow(lines[i + 1], true))
      i += 2
      while (i < lines.length && lines[i].trim() !== '' && hasPipe(lines[i]) && !FENCE.test(lines[i])) {
        out.push(compactTableRow(lines[i]))
        i++
      }
      continue
    }

    out.push(compactLine(line, i === lastNonBlank))
    i++
  }

  while (out.length > 0 && out[out.length - 1] === '') out.pop()
  const text = out.join('\n')
  return { text, saved: source.length - text.length }
}
