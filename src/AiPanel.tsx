import { useEffect, useRef, useState } from 'react'
import type { KeyboardEvent as ReactKeyboardEvent } from 'react'
import {
  FIRST_INSTRUCTION,
  MODEL_OPTIONS,
  parseAssistantContent,
  hasAiContext,
  readAiSession,
  requestRebuttal,
  saveAiSession,
} from './ai'
import type { AiConfig, AiMessage, AiSession, AiSettings } from './ai'

export type DraftWriteMode = 'new' | 'append' | 'append-separated'

type Props = {
  documentId: string
  title: string
  hasDocumentContent: boolean
  config: AiConfig
  onSettings: (settings: AiSettings) => void
  onImportLegacy: (documentId: string) => AiSession | null
  open: boolean
  onClose: () => void
  onWrite: (markdown: string, mode: DraftWriteMode, model?: string) => void
}

const CloseIcon = () => <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round"><path d="m6 6 12 12M18 6 6 18" /></svg>

export function AiPanel(props: Props) {
  const [visited, setVisited] = useState(false)
  useEffect(() => { if (props.open) setVisited(true) }, [props.open])
  return props.open || visited ? <DocumentAssistant {...props} /> : null
}

function DraftActions({ hasContent, disabled, onWrite }: { hasContent: boolean; disabled: boolean; onWrite: (mode: DraftWriteMode) => void }) {
  const [withDivider, setWithDivider] = useState(false)
  return <>
    <button type="button" className="button primary" onClick={() => onWrite('new')} disabled={disabled}>写入新文档</button>
    <button type="button" className="button secondary" onClick={() => onWrite(hasContent && withDivider ? 'append-separated' : 'append')} disabled={disabled}>追加到当前文档</button>
    {hasContent && <label className="ai-append-option" title="在已有内容和本条草稿之间插入 Markdown 水平分隔线">
      <input type="checkbox" checked={withDivider} onChange={(event) => setWithDivider(event.target.checked)} disabled={disabled} />追加时插入分隔线
    </label>}
  </>
}

function DocumentAssistant({ documentId, title, hasDocumentContent, config, onSettings, onImportLegacy, open, onClose, onWrite }: Props) {
  const [ai, setAi] = useState(() => readAiSession(documentId))
  const { apiKey, model } = config.settings
  const { draftInstruction } = ai
  const [saveFailed, setSaveFailed] = useState(false)
  const pendingRequest = useRef<AbortController | null>(null)
  const [materialsOpen, setMaterialsOpen] = useState(() => !ai.paper && !ai.reviews)
  const [extracting, setExtracting] = useState<'paper' | 'reviews' | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [written, setWritten] = useState<{ id: string; mode: DraftWriteMode } | null>(null)
  const scrollArea = useRef<HTMLDivElement>(null)

  useEffect(() => {
    try {
      saveAiSession(documentId, ai)
      setSaveFailed(false)
    } catch {
      setSaveFailed(true)
    }
  }, [documentId, ai])

  useEffect(() => () => pendingRequest.current?.abort(), [])

  useEffect(() => {
    if (!open) return
    const onKeyDown = (event: GlobalEventHandlersEventMap['keydown']) => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [open, onClose])

  useEffect(() => {
    if (!open || !scrollArea.current) return
    scrollArea.current.scrollTop = scrollArea.current.scrollHeight
  }, [open, ai.messages, loading])

  if (!open) return null

  const update = (patch: Partial<AiSession>) => setAi((current) => ({ ...current, ...patch }))
  const setDraftInstruction = (value: string) => update({ draftInstruction: value })

  function changeSettings(patch: Partial<AiSettings>) {
    try { onSettings({ ...config.settings, ...patch }) }
    catch { setError('设置未能保存到浏览器，刷新后需要重新填写。') }
  }

  function importLegacy() {
    if (hasAiContext(ai) || loading || extracting) return
    try {
      const session = onImportLegacy(documentId)
      if (session) setAi(session)
    } catch { setError('未能完成导入，请检查浏览器存储空间。旧版记录仍保留。') }
  }

  async function handleFile(kind: 'paper' | 'reviews', file: File | undefined) {
    if (!file) return
    setExtracting(kind)
    setError('')
    try {
      const { extractFileText } = await import('./pdf')
      const text = await extractFileText(file)
      if (!text) throw new Error('文件里没有可读取的文字。')
      setAi((current) => ({ ...current, [kind]: text }))
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '读取文件失败，请换一个文件或直接粘贴文字。')
    } finally {
      setExtracting(null)
    }
  }

  async function send() {
    if (pendingRequest.current || extracting) return
    const custom = draftInstruction.trim()
    if (!apiKey.trim()) {
      setError('请先填写 DeepSeek API Key。可到 platform.deepseek.com 的 API Keys 页面创建。')
      return
    }
    if (!ai.paper.trim() && !ai.reviews.trim()) {
      setError('请先上传或粘贴论文和审稿意见。')
      return
    }
    const isFirst = ai.messages.length === 0
    const instruction = isFirst
      ? (custom ? `${FIRST_INSTRUCTION}\n\n用户补充要求：${custom}` : FIRST_INSTRUCTION)
      : custom
    if (!instruction) {
      setError('请输入要继续对 AI 说的话。')
      return
    }
    const display = isFirst
      ? (custom ? `分析论文与审稿意见，生成 Rebuttal 建议和草稿。补充要求：${custom}` : '分析论文与审稿意见，生成 Rebuttal 建议和草稿')
      : custom
    const userMessage: AiMessage = { id: crypto.randomUUID(), role: 'user', content: instruction, display }
    setAi((current) => ({ ...current, messages: [...current.messages, userMessage] }))
    setDraftInstruction('')
    setError('')
    setWritten(null)
    setLoading(true)
    const controller = new AbortController()
    pendingRequest.current = controller
    try {
      const content = await requestRebuttal({
        apiKey: apiKey.trim(), model, paper: ai.paper, reviews: ai.reviews,
        history: ai.messages, instruction, signal: controller.signal,
      })
      if (controller.signal.aborted) return
      const parsed = parseAssistantContent(content)
      const assistant: AiMessage = {
        id: crypto.randomUUID(),
        role: 'assistant',
        content,
        display: '',
        model,
        advice: parsed.advice,
        rebuttal: parsed.rebuttal,
      }
      setAi((current) => ({ ...current, messages: [...current.messages, assistant] }))
      if (isFirst) setMaterialsOpen(false)
    } catch (cause) {
      if (controller.signal.aborted) return
      setAi((current) => ({ ...current, messages: current.messages.filter((message) => message.id !== userMessage.id) }))
      setDraftInstruction(custom)
      setError(cause instanceof Error ? cause.message : '请求失败，请稍后重试。')
    } finally {
      pendingRequest.current = null
      setLoading(false)
    }
  }

  function write(message: AiMessage, mode: DraftWriteMode) {
    if (!message.rebuttal?.trim()) return
    onWrite(message.rebuttal, mode, message.model || model)
    setWritten({ id: message.id, mode })
  }

  function clearMessages() {
    if (ai.messages.length && !window.confirm('清空当前文档的 AI 对话吗？论文材料、已写入的草稿和其他文档的对话不会被删除。')) return
    update({ messages: [] })
    setWritten(null)
  }

  function handleInstructionKeyDown(event: ReactKeyboardEvent<HTMLTextAreaElement>) {
    if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
      event.preventDefault()
      void send()
    }
  }

  return (
    <aside className="ai-panel" role="dialog" aria-label="AI Rebuttal 助手">
      <header className="ai-header">
        <div>
          <span className="ai-kicker">DEEPSEEK</span>
          <h2>AI Rebuttal 助手</h2>
          <p className="ai-hint ai-document-title" title={title}>当前文档：{title}</p>
        </div>
        <button className="icon-button" onClick={onClose} aria-label="关闭 AI 助手" title="关闭"><CloseIcon /></button>
      </header>

      <div className="ai-scroll" ref={scrollArea}>
        {saveFailed && <p className="ai-error" role="alert">当前文档的助手记录未能保存，请在关闭页面前复制重要内容。</p>}
        {config.legacy && !hasAiContext(ai) && <section className="ai-materials">
          <p className="ai-hint">检测到旧版共用的材料和对话。只将它们导入一份文档；不导入即可从空白开始。</p>
          <button type="button" className="ai-link-button" disabled={loading || !!extracting} onClick={importLegacy}>导入旧版记录到当前文档</button>
        </section>}
        <section className="ai-settings" aria-label="API 设置">
          <div className="ai-field">
            <label htmlFor="ai-api-key">DeepSeek API Key</label>
            <div className="ai-key-row">
              <input id="ai-api-key" type="password" value={apiKey} onChange={(event) => changeSettings({ apiKey: event.target.value })} placeholder="sk-..." autoComplete="off" spellCheck={false} disabled={loading} />
              <button type="button" className="ai-link-button" onClick={() => changeSettings({ apiKey: '' })} disabled={!apiKey || loading}>清除</button>
            </div>
          </div>
          <label className="ai-field">模型版本
            <select value={model} onChange={(event) => changeSettings({ model: event.target.value })} disabled={loading}>
              {MODEL_OPTIONS.map((option) => <option key={option.id} value={option.id}>{option.label}</option>)}
            </select>
          </label>
          <p className="ai-hint">所有文档共用密钥和模型；材料与对话按文档单独保存在此浏览器。发送时仅将本助手的材料和对话发给 DeepSeek，请确认目标会议允许。 <a href="https://platform.deepseek.com/api_keys" target="_blank" rel="noreferrer">获取 API Key</a></p>
        </section>

        <section className="ai-materials" aria-labelledby="ai-materials-heading">
          <div className="ai-section-head">
            <h3 id="ai-materials-heading">论文与审稿意见</h3>
            <button type="button" className="ai-link-button" onClick={() => setMaterialsOpen(!materialsOpen)}>{materialsOpen ? '收起' : '展开'}</button>
          </div>
          {materialsOpen && <>
            <div className="ai-material">
              <div className="ai-material-head">
                <label htmlFor="ai-paper">论文材料</label>
                <span>{ai.paper.length.toLocaleString()} 字符</span>
              </div>
              <div className="ai-upload-row">
                <input id="ai-paper-file" className="sr-only" type="file" accept=".pdf,.tex,.md,.txt,application/pdf,text/plain,text/markdown" onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ''; void handleFile('paper', file) }} disabled={loading || !!extracting} />
                <label htmlFor="ai-paper-file" className="ai-file-button">{extracting === 'paper' ? '正在读取…' : '上传论文 PDF / TeX / TXT'}</label>
              </div>
              <textarea id="ai-paper" rows={4} value={ai.paper} onChange={(event) => update({ paper: event.target.value })} placeholder="上传论文文件，或直接粘贴摘要、正文、关键实验表格。" spellCheck={false} disabled={loading} />
            </div>
            <div className="ai-material">
              <div className="ai-material-head">
                <label htmlFor="ai-reviews">审稿意见</label>
                <span>{ai.reviews.length.toLocaleString()} 字符</span>
              </div>
              <div className="ai-upload-row">
                <input id="ai-reviews-file" className="sr-only" type="file" accept=".pdf,.tex,.md,.txt,application/pdf,text/plain,text/markdown" onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ''; void handleFile('reviews', file) }} disabled={loading || !!extracting} />
                <label htmlFor="ai-reviews-file" className="ai-file-button">{extracting === 'reviews' ? '正在读取…' : '上传审稿意见文件'}</label>
              </div>
              <textarea id="ai-reviews" rows={4} value={ai.reviews} onChange={(event) => update({ reviews: event.target.value })} placeholder="上传或粘贴每位审稿人的意见，建议保留 Reviewer 编号和分数。" spellCheck={false} disabled={loading} />
            </div>
          </>}
        </section>

        <section className="ai-conversation" aria-labelledby="ai-chat-heading">
          <div className="ai-section-head">
            <h3 id="ai-chat-heading">对话</h3>
            {ai.messages.length > 0 && <button type="button" className="ai-link-button" onClick={clearMessages} disabled={loading}>清空对话</button>}
          </div>
          {ai.messages.length === 0 && !loading && <div className="ai-empty">
            <strong>准备一份有依据的回复</strong>
            <ol>
              <li>填写 API Key 并选择模型</li>
              <li>上传论文和审稿意见</li>
              <li>生成建议后，把草稿写入左侧编辑器</li>
            </ol>
            <p>需要补实验时，草稿会用表格列出实验方案，结论留空，由作者填写。</p>
          </div>}
          {ai.messages.map((message) => message.role === 'user'
            ? <div className="ai-message user" key={message.id}><span className="ai-message-role">你</span><p>{message.display}</p></div>
            : <div className="ai-message assistant" key={message.id}>
              <div className="ai-message-meta"><span>DeepSeek</span><span>{message.model}</span></div>
              <div className="ai-advice-block">
                <h4>修改建议 <small>仅保留在对话中</small></h4>
                <div className="ai-plain-text">{message.advice}</div>
              </div>
              <div className="ai-draft-block">
                <h4>Rebuttal 草稿</h4>
                <pre className="ai-draft-text">{message.rebuttal}</pre>
              </div>
              <div className="ai-draft-actions">
                <DraftActions hasContent={hasDocumentContent} disabled={!message.rebuttal?.trim()} onWrite={(mode) => write(message, mode)} />
                {written?.id === message.id && <span className="ai-write-note" role="status">{written.mode === 'new' ? '已写入新文档' : '已追加到当前文档'}</span>}
              </div>
            </div>)}
          {loading && <div className="ai-message assistant ai-loading" role="status"><span className="ai-spinner" aria-hidden="true" />正在阅读材料并生成建议…</div>}
        </section>
      </div>

      <footer className="ai-composer">
        {error && <p className="ai-error" role="alert">{error}</p>}
        <label className="sr-only" htmlFor="ai-instruction">给 AI 的补充要求</label>
        <textarea id="ai-instruction" rows={2} value={draftInstruction} onChange={(event) => setDraftInstruction(event.target.value)} onKeyDown={handleInstructionKeyDown} placeholder={ai.messages.length ? '继续追问或让 AI 修改，例如：更简洁，先回应 Reviewer 2…' : '可选补充要求，例如语气简洁、重点回应某位审稿人…'} disabled={loading} />
        <div className="ai-composer-row">
          <span className="ai-shortcut">⌘/Ctrl + Enter 发送</span>
          <button type="button" className="button primary" onClick={() => void send()} disabled={loading || !!extracting}>{loading ? '正在生成…' : ai.messages.length ? '继续对话' : '生成 Rebuttal'}</button>
        </div>
      </footer>
    </aside>
  )
}
