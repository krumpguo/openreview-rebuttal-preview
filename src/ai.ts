export const AI_STORAGE_KEY = 'rebuttal-studio:ai:v1'
export const DEEPSEEK_ENDPOINT = 'https://api.deepseek.com/chat/completions'

export const MODEL_OPTIONS = [
  { id: 'deepseek-flash', label: 'DeepSeek Flash · 快速' },
  { id: 'deepseek-v4-pro', label: 'DeepSeek V4 Pro · 更强推理' },
]

export type AiMessage = {
  id: string
  role: 'user' | 'assistant'
  content: string
  display: string
  model?: string
  advice?: string
  rebuttal?: string
}

export type AiSettings = { apiKey: string; model: string }
export type AiSession = {
  paper: string
  reviews: string
  messages: AiMessage[]
  draftInstruction: string
}
export type AiConfig = { settings: AiSettings; legacy: AiSession | null }

export const FIRST_INSTRUCTION = '请阅读上述论文和审稿意见，逐条给出修改建议，并写出可直接使用的 Rebuttal 草稿。需要补充实验的地方，请按系统要求用表格列出实验方案，结果留占位符，结论留空。严格返回 JSON。'

const SYSTEM_PROMPT = `你是资深的机器学习会议作者，正在 OpenReview 上撰写 rebuttal。请只依据用户提供的论文和审稿意见，不编造已有结果、文献、实验数据或引用。

必须只输出一个 JSON 对象（不要 Markdown 代码围栏），恰好包含两个字符串字段：
{"advice": "...", "rebuttal": "..."}

- advice：用中文写给作者的修改建议。按审稿意见逐条列出回复策略、可引用的论文证据、信息缺口、需要作者确认的地方。若需要补充实验，说明实验目的、对比基线、变量、指标和需要报告的结果；不要把 advice 写进 rebuttal。
- rebuttal：用英文写可直接粘贴到 OpenReview 的 Markdown 草稿。按审稿人或问题组织，语气专业、具体、克制。可以使用标题、加粗、列表和 Markdown 表格。
- 不编造实验结果或结论。如果某条意见必须补充实验才能回复：在 rebuttal 的对应位置插入一个 Markdown 表格，列出建议的对比/消融实验行；结果列使用 \`[待填：实验结果]\`，结论列保持为空单元格（不要填“待填”之外的任何假设）。例如：
| Method | Dataset | Metric | Result | Conclusion |
| --- | --- | --- | --- | --- |
| [待填：对比方法] | [待填：数据集] | [待填：指标] | [待填：实验结果] |  |
- 其余不依赖新实验的具体回复直接写完整，不要留多余的占位符。
- 如果论文材料缺少回答某个问题所需的信息，在 advice 中请作者确认，rebuttal 中只写可以诚实表述的内容。
`

function readRecord(key: string): Partial<AiSettings & AiSession> {
  try {
    return JSON.parse(localStorage.getItem(key) || 'null') ?? {}
  } catch {
    return {}
  }
}

function parseSession(saved: Partial<AiSession>): AiSession {
  return {
    paper: typeof saved.paper === 'string' ? saved.paper : '',
    reviews: typeof saved.reviews === 'string' ? saved.reviews : '',
    draftInstruction: typeof saved.draftInstruction === 'string' ? saved.draftInstruction : '',
    messages: Array.isArray(saved.messages) ? saved.messages.filter((m): m is AiMessage =>
      !!m && typeof m.id === 'string' && (m.role === 'user' || m.role === 'assistant')
      && typeof m.content === 'string' && typeof m.display === 'string'
      && [m.model, m.advice, m.rebuttal].every((s) => s === undefined || typeof s === 'string')) : [],
  }
}

export function hasAiContext(session: AiSession) {
  return !!(session.paper || session.reviews || session.draftInstruction || session.messages.length)
}

export function readAiConfig(): AiConfig {
  const saved = readRecord(AI_STORAGE_KEY)
  const legacy = parseSession(saved)
  return {
    settings: {
      apiKey: typeof saved.apiKey === 'string' ? saved.apiKey : '',
      model: (MODEL_OPTIONS.find((m) => m.id === saved.model) ?? MODEL_OPTIONS[0]).id,
    },
    legacy: hasAiContext(legacy) ? legacy : null,
  }
}

export function saveAiConfig({ settings, legacy }: AiConfig) {
  localStorage.setItem(AI_STORAGE_KEY, JSON.stringify({ ...settings, ...legacy }))
}

const sessionKey = (documentId: string) => `rebuttal-studio:ai:document:v1:${documentId}`

export function readAiSession(documentId: string): AiSession {
  return parseSession(readRecord(sessionKey(documentId)))
}

export function saveAiSession(documentId: string, session: AiSession) {
  if (hasAiContext(session)) localStorage.setItem(sessionKey(documentId), JSON.stringify(session))
  else removeAiSession(documentId)
}

export function removeAiSession(documentId: string) {
  localStorage.removeItem(sessionKey(documentId))
}

function splitTableCells(line: string): string[] {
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

export function blankExperimentConclusions(markdown: string): string {
  const lines = markdown.split('\n')
  for (let i = 0; i + 1 < lines.length; i++) {
    if (!lines[i].includes('|')) continue
    const delimiter = lines[i + 1]
    const delimiterCells = splitTableCells(delimiter).filter((cell) => cell.trim() !== '')
    if (!delimiterCells.length || !delimiterCells.every((cell) => /^:?-+:?$/.test(cell.trim()))) continue
    const header = splitTableCells(lines[i])
    const conclusionIndex = header.findIndex((cell) => /^(conclusion|结论)$/i.test(cell.trim()))
    if (conclusionIndex < 0) continue
    let row = i + 2
    while (row < lines.length && lines[row].trim() !== '' && lines[row].includes('|')) {
      const cells = splitTableCells(lines[row])
      if (cells.length > conclusionIndex) {
        cells[conclusionIndex] = ' '
        lines[row] = cells.join('|')
      }
      row++
    }
    i = row - 1
  }
  return lines.join('\n')
}

export function parseAssistantContent(content: string): { advice: string; rebuttal: string } {
  const cleaned = content.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '')
  try {
    const parsed = JSON.parse(cleaned) as { advice?: unknown; rebuttal?: unknown }
    if (typeof parsed.advice === 'string' && typeof parsed.rebuttal === 'string') {
      return { advice: parsed.advice, rebuttal: blankExperimentConclusions(parsed.rebuttal) }
    }
  } catch {
    // Fall through to a readable fallback rather than losing the model's answer.
  }
  return {
    advice: '模型没有按约定的 JSON 格式返回，完整内容放在下方，请检查后再使用。',
    rebuttal: content.trim(),
  }
}

function apiErrorMessage(status: number, detail?: string): string {
  if (status === 401) return 'API Key 无效或已失效，请在 DeepSeek 开放平台检查密钥。'
  if (status === 402) return 'DeepSeek 账户余额不足，请到开放平台充值后再试。'
  if (status === 429) return '请求太频繁，请稍后再试。'
  if (detail) return `DeepSeek API 错误：${detail}`
  return `DeepSeek 请求失败（HTTP ${status}）。`
}

export async function requestRebuttal(input: {
  apiKey: string
  model: string
  paper: string
  reviews: string
  history: AiMessage[]
  instruction: string
  signal?: AbortSignal
}): Promise<string> {
  const materials = [
    input.paper.trim() ? `【论文材料】\n${input.paper.trim()}` : '【论文材料】\n（用户未提供论文正文）',
    input.reviews.trim() ? `【审稿意见】\n${input.reviews.trim()}` : '【审稿意见】\n（用户未提供审稿意见）',
  ].join('\n\n')

  const response = await fetch(DEEPSEEK_ENDPOINT, {
    method: 'POST',
    signal: input.signal,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${input.apiKey}`,
    },
    body: JSON.stringify({
      model: input.model,
      messages: [
        { role: 'system', content: SYSTEM_PROMPT },
        { role: 'user', content: materials },
        ...input.history.map((message) => ({ role: message.role, content: message.content })),
        { role: 'user', content: input.instruction },
      ],
      response_format: { type: 'json_object' },
      stream: false,
    }),
  })

  const body = await response.json().catch(() => null) as {
    choices?: Array<{ message?: { content?: unknown } }>
    error?: { message?: string }
  } | null

  if (!response.ok) {
    throw new Error(apiErrorMessage(response.status, body?.error?.message))
  }
  const content = body?.choices?.[0]?.message?.content
  if (typeof content !== 'string' || !content.trim()) {
    throw new Error('DeepSeek 返回了空响应，请重试。')
  }
  return content
}
