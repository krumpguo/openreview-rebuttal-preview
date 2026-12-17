import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { KeyboardEvent as ReactKeyboardEvent } from 'react'
import {
  FIRST_INSTRUCTION,
  MODEL_OPTIONS,
  parseAssistantContent,
  hasAiContext,
  readAiSession,
  requestMarkdownEdit,
  requestRebuttal,
  saveAiSession,
} from './ai'
import type { AiConfig, AiMessage, AiSession, AiSettings } from './ai'

export type DraftWriteMode = 'new' | 'append' | 'append-separated'

type Props = {
  documentId: string
  title: string
  source: string
  onReplaceSource: (documentId: string, expected: string, replacement: string) => boolean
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

function DocumentAssistant({ documentId, title, source, onReplaceSource, config, onSettings, onImportLegacy, open, onClose, onWrite }: Props) {
  const [ai, setAi] = useState(() => readAiSession(documentId))
  const { apiKey, model } = config.settings
  const [editing, setEditing] = useState(false)
  const [undoEdit, setUndoEdit] = useState<{ before: string; after: string; id: string } | null>(null)
  const messages = ai.messages.filter((m) => (m.kind === 'edit') === editing)
  const draftInstruction = editing ? ai.editInstruction ?? '' : ai.draftInstruction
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
  useLayoutEffect(() => {
    if (!open || !editing) return
    return () => pendingRequest.current?.abort()
  }, [open, editing])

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
  const setDraftInstruction = (value: string) => update(editing ? { editInstruction: value } : { draftInstruction: value })

  function undoLastEdit() {
    if (!undoEdit) return
    if (!onReplaceSource(documentId, undoEdit.after, undoEdit.before)) {
      setError('正文已经变化，不能撤销，以免覆盖后续编辑。')
      return
    }
    setAi((current) => ({ ...current, messages: current.messages.map((m) => m.id === undoEdit.id ? { ...m, display: `已撤销。${m.display}` } : m) }))
    setUndoEdit(null)
    setError('')
  }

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
    if (editing) {
      if (!custom || !source.trim()) {
        setError(!custom ? '请输入具体修改指令。' : '当前文档为空，没有可修改的源码。')
        return
      }
      await editSource(custom)
      return
    }
    if (!ai.paper.trim() && !ai.reviews.trim()) {
      setError('请先上传或粘贴论文和审稿意见。')
      return
    }
    const isFirst = messages.length === 0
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
        history: messages, instruction, signal: controller.signal,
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

  async function editSource(instruction: string) {
    const controller = new AbortController()
    pendingRequest.current = controller
    setLoading(true)
    setError('')
    try {
      const result = await requestMarkdownEdit({ apiKey: apiKey.trim(), model, source, instruction, signal: controller.signal })
      if (controller.signal.aborted) return
      const id = crypto.randomUUID()
      if (result.count) {
        if (!onReplaceSource(documentId, source, result.source)) throw new Error('等待期间文档已变化，本次修改未应用。请检查最新源码后重试。')
        setUndoEdit({ id, before: source, after: result.source })
      }
      const display = `${result.count ? `已修改 ${result.count} 处` : '未修改正文'}：${result.summary}`
      setAi((current) => ({ ...current, editInstruction: result.count ? '' : instruction, messages: [...current.messages,
        { id: crypto.randomUUID(), kind: 'edit', role: 'user', content: instruction, display: instruction },
        { id, kind: 'edit', role: 'assistant', model, content: display, display },
      ] }))
    } catch (cause) {
      if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : '源码修改失败；文档未改动。')
    } finally {
      pendingRequest.current = null
      setLoading(false)
      if (controller.signal.aborted) setError('已取消修改，原文未改动。')
    }
  }

  function write(message: AiMessage, mode: DraftWriteMode) {
    if (!message.rebuttal?.trim()) return
    onWrite(message.rebuttal, mode, message.model || model)
    setWritten({ id: message.id, mode })
  }

  function clearMessages() {
    if (!window.confirm('清空当前模式的记录吗？文档正文和其他模式的记录不会被删除。')) return
    update({ messages: ai.messages.filter((m) => (m.kind === 'edit') !== editing) })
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

      <div className="ai-mode-switch view-picker" role="group" aria-label="AI 助手模式">
        <button type="button" aria-pressed={!editing} disabled={loading || !!extracting} onClick={() => { setEditing(false); setError('') }}>起草回复</button>
        <button type="button" aria-pressed={editing} disabled={loading || !!extracting} onClick={() => { setEditing(true); setError('') }}>编辑当前文档</button>
      </div>
      <div className="ai-scroll" ref={scrollArea}>
        {saveFailed && <p className="ai-error" role="alert">当前文档的助手记录未能保存，请在关闭页面前复制重要内容。</p>}
        {!editing && config.legacy && !hasAiContext(ai) && <section className="ai-materials">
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
          <p className="ai-hint">所有文档共用密钥和模型。{editing ? '执行修改时，仅将当前文档的 Markdown 源码和本次指令发送给 DeepSeek，不发送上传材料或对话记录。' : '起草时，仅将本文档的论文材料、审稿意见和起草对话发送给 DeepSeek。'}请确认目标会议允许。 <a href="https://platform.deepseek.com/api_keys" target="_blank" rel="noreferrer">获取 API Key</a></p>
        </section>

        {!editing && <section className="ai-materials" aria-labelledby="ai-materials-heading">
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
        </section>}

        <section className="ai-conversation" aria-labelledby="ai-chat-heading">
          <div className="ai-section-head">
            <h3 id="ai-chat-heading">{editing ? '修改记录' : '对话'}</h3>
            {messages.length > 0 && <button type="button" className="ai-link-button" onClick={clearMessages} disabled={loading}>{editing ? '清空修改记录' : '清空对话'}</button>}
          </div>
          {messages.length === 0 && !loading && <div className="ai-empty">
            {editing ? <>
              <strong>直接修改当前 Markdown</strong>
              <p>用段落开头或小标题指出要改的位置。点击「执行修改」会更新正文，不会另建草稿。</p>
            </> : <>
              <strong>准备一份有依据的回复</strong>
              <ol>
                <li>填写 API Key 并选择模型</li>
                <li>上传论文和审稿意见</li>
                <li>生成建议后，把草稿写入左侧编辑器</li>
              </ol>
              <p>需要补实验时，草稿会用表格列出实验方案，结论留空，由作者填写。</p>
            </>}
          </div>}
          {messages.map((message) => message.role === 'user'
            ? <div className="ai-message user" key={message.id}><span className="ai-message-role">你</span><p>{message.display}</p></div>
            : <div className="ai-message assistant" key={message.id}>
              <div className="ai-message-meta"><span>DeepSeek</span><span>{message.model}</span></div>
              {message.kind === 'edit' ? <>
                <div className="ai-plain-text" role="status">{message.display}</div>
                {undoEdit?.id === message.id && <button type="button" className="ai-link-button" onClick={undoLastEdit} disabled={loading}>撤销本次修改</button>}
              </> : <>
                <div className="ai-advice-block">
                  <h4>修改建议 <small>仅保留在对话中</small></h4>
                  <div className="ai-plain-text">{message.advice}</div>
                </div>
                <div className="ai-draft-block">
                  <h4>Rebuttal 草稿</h4>
                  <pre className="ai-draft-text">{message.rebuttal}</pre>
                </div>
                <div className="ai-draft-actions">
                  <DraftActions hasContent={!!source.trim()} disabled={!message.rebuttal?.trim()} onWrite={(mode) => write(message, mode)} />
                  {written?.id === message.id && <span className="ai-write-note" role="status">{written.mode === 'new' ? '已写入新文档' : '已追加到当前文档'}</span>}
                </div>
              </>}
            </div>)}
          {loading && <div className="ai-message assistant ai-loading" role="status"><span className="ai-spinner" aria-hidden="true" />{editing ? '正在定位并修改原文…' : '正在阅读材料并生成建议…'}</div>}
        </section>
      </div>

      <footer className="ai-composer">
        {error && <p className="ai-error" role="alert">{error}</p>}
        <label className={editing ? 'ai-field' : 'sr-only'} htmlFor="ai-instruction">{editing ? '源码编辑指令' : '给 AI 的补充要求'}</label>
        <textarea id="ai-instruction" rows={2} value={draftInstruction} onChange={(event) => setDraftInstruction(event.target.value)} onKeyDown={handleInstructionKeyDown} placeholder={editing ? '例如：删除以“We thank the reviewers”开头的段落，保留后面的表格。' : messages.length ? '继续追问或让 AI 修改，例如：更简洁，先回应 Reviewer 2…' : '可选补充要求，例如语气简洁、重点回应某位审稿人…'} disabled={loading} />
        <div className="ai-composer-row">
          <span className="ai-shortcut">⌘/Ctrl + Enter {editing ? '执行修改' : '发送'}</span>
          <button type="button" className="button primary" onClick={() => void send()} disabled={loading || !!extracting}>{editing ? (loading ? '正在修改…' : '执行修改') : loading ? '正在生成…' : messages.length ? '继续对话' : '生成 Rebuttal'}</button>
        </div>
      </footer>
    </aside>
  )
}
