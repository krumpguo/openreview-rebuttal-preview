import { useEffect, useRef, useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import CodeMirror from '@uiw/react-codemirror'
import { markdown } from '@codemirror/lang-markdown'
import { EditorView } from '@codemirror/view'
import { addDocument, readWorkspace, removeDocument, updateDocument, UNTITLED, WORKSPACE_KEY } from './documents'
import { compactMarkdown } from './compact'
import { AiPanel, type DraftWriteMode } from './AiPanel'
import { readAiConfig, removeAiSession, saveAiConfig, saveAiSession } from './ai'
import type { AiSettings } from './ai'
import { EditorToolbar } from './EditorToolbar'
import { markdownKeymap } from './editorCommands'
import type { Draft } from './documents'
import { enqueueTypeset, loadMathJax } from './mathjax'
import { createOpenReviewRenderer, OPENREVIEW_REVISION } from './openreview-renderer'
import { SAMPLE } from './sample'

const REPOSITORY = 'https://github.com/krumpguo/openreview-rebuttal-preview'
const REFERENCE = `https://github.com/openreview/openreview-web/tree/${OPENREVIEW_REVISION}`
const renderMarkdown = createOpenReviewRenderer(window)
const editorExtensions = [markdown(), EditorView.lineWrapping, EditorView.contentAttributes.of({ 'aria-label': 'Markdown 源码', spellcheck: 'false' }), markdownKeymap]
const editorSetup = { foldGutter: false, highlightActiveLineGutter: false, autocompletion: false }

const icons: Record<string, ReactNode> = {
  file: <path d="M5 3h9l5 5v13H5zM14 3v6h5M9 13h6m-6 4h4" />,
  github: <path d="M9 19c-4 1.2-4-2-6-2.5m12 4v-3.2c0-.9-.3-1.5-.8-1.8 2.6-.3 5.3-1.3 5.3-5.8 0-1.3-.5-2.4-1.3-3.3.2-.3.6-1.5-.1-3.2 0 0-1-.3-3.3 1.2a11.5 11.5 0 0 0-5.7 0C6.8 2.9 5.8 3.2 5.8 3.2c-.7 1.7-.3 2.9-.1 3.2a4.8 4.8 0 0 0-1.3 3.3c0 4.5 2.7 5.5 5.3 5.8-.5.4-.8 1-.8 1.8v3.2" />,
  code: <path d="m8 6-6 6 6 6m8-12 6 6-6 6m-2-15-4 18" />,
  eye: <><path d="M2 12S5.6 6 12 6s10 6 10 6-3.6 6-10 6S2 12 2 12Z"/><circle cx="12" cy="12" r="2.5"/></>,
  copy: <><rect x="7" y="7" width="13" height="13" rx="2"/><path d="M16 7V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h1"/></>,
  plus: <path d="M12 5v14M5 12h14" />,
  compact: <path d="M8 4v4H4m12-4v4h4M4 16h4v4m12-4h-4v4" />,
  ai: <path d="m12 3 2.4 6.6L21 12l-6.6 2.4L12 21l-2.4-6.6L3 12l6.6-2.4zM19 3v4m-2-2h4" />,
  check: <path d="m5 12 4 4L19 6"/>,
  link: <path d="M7 17 17 7M7 7h10v10" />,
  edit: <path d="m14 6 4 4M4 20l5-1L20 8a2.8 2.8 0 0 0-4-4L5 15z" />,
  trash: <path d="M4 7h16M9 7V4h6v3m3 0-1 13H7L6 7m4 4v5m4-5v5" />,
  layout: <><rect x="3" y="5" width="18" height="14" rx="2" /><path d="M12 5v14" /></>,
  expand: <path d="M9 4H4v5m11-5h5v5M4 15v5h5m11-5v5h-5" />,
  chevron: <path d="m9 6 6 6-6 6" />,
}

function Icon({ name }: { name: string }) {
  return <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round">{icons[name]}</svg>
}

type DocumentAction = { kind: 'rename' | 'delete'; draft: Draft }
type View = 'split' | 'write' | 'preview'

function DocumentDialog({ action, onCancel, onConfirm }: { action: DocumentAction; onCancel: () => void; onConfirm: (title: string) => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const nameInput = useRef<HTMLInputElement>(null)
  const [title, setTitle] = useState(action.draft.title)
  const isRename = action.kind === 'rename'
  useEffect(() => {
    dialog.current?.showModal()
    nameInput.current?.select()
  }, [])

  function submit(event: FormEvent) {
    event.preventDefault()
    if (!isRename || title.trim()) onConfirm(title.trim())
  }

  return (
    <dialog className="document-dialog" ref={dialog} aria-labelledby="dialog-heading" aria-describedby={isRename ? undefined : 'dialog-description'} onCancel={(event) => { event.preventDefault(); onCancel() }}>
      <form onSubmit={submit}>
        <h2 id="dialog-heading">{isRename ? '重命名文档' : '删除文档？'}</h2>
        {isRename
          ? <label className="field">文档名称<input ref={nameInput} value={title} onChange={(event) => setTitle(event.target.value)} maxLength={100} required autoFocus /></label>
          : <p id="dialog-description">「{action.draft.title}」及其 AI 助手材料和对话将从这个浏览器中移除，且无法撤销。</p>}
        <div className="dialog-actions">
          <button type="button" className="button secondary" onClick={onCancel} autoFocus={!isRename}>取消</button>
          <button className={`button ${isRename ? 'primary' : 'danger'}`} disabled={isRename && !title.trim()}>{isRename ? '保存名称' : '确认删除'}</button>
        </div>
      </form>
    </dialog>
  )
}

export function App() {
  const [workspace, renderWorkspace] = useState(() => readWorkspace({ getItem: (key) => localStorage.getItem(key) }, SAMPLE))
  const latestWorkspace = useRef(workspace)
  function setWorkspace(update: (current: typeof workspace) => typeof workspace) {
    const next = update(latestWorkspace.current)
    latestWorkspace.current = next
    renderWorkspace(next)
  }
  const [saveStatus, setSaveStatus] = useState(true)
  const [view, setView] = useState<View>('split')
  const [showDocuments, setShowDocuments] = useState(false)
  const [documentAction, setDocumentAction] = useState<DocumentAction | null>(null)
  const [aiOpen, setAiOpen] = useState(false)
  const [aiConfig, setAiConfig] = useState(readAiConfig)
  const [copyStatus, setCopyStatus] = useState<'idle' | 'done' | 'failed'>('idle')
  const [compaction, setCompaction] = useState<{ docId: string; saved: number; before: number; previousSource: string | null } | null>(null)
  const [mathError, setMathError] = useState(false)
  const [mathIssues, setMathIssues] = useState(0)
  const preview = useRef<HTMLDivElement>(null)
  const editorView = useRef<EditorView | null>(null)
  const copyTimer = useRef<number | undefined>(undefined)
  const copyRequest = useRef(0)
  const newButton = useRef<HTMLButtonElement>(null)
  const renameButton = useRef<HTMLButtonElement>(null)
  const deleteButton = useRef<HTMLButtonElement>(null)
  const active = workspace.documents.find((doc) => doc.id === workspace.activeId)
  const activeId = active?.id
  const source = active?.source ?? ''

  useEffect(() => {
    try {
      localStorage.setItem(WORKSPACE_KEY, JSON.stringify(workspace))
      setSaveStatus(true)
    } catch {
      setSaveStatus(false)
    }
  }, [workspace])

  useEffect(() => { void loadMathJax().catch(() => setMathError(true)) }, [])

  useEffect(() => {
    let current = true
    setMathIssues(0)
    const timer = window.setTimeout(() => {
      const element = preview.current
      if (!element) return
      const html = source.trim() ? renderMarkdown(source) : '<em class="empty-preview">写下 Markdown 后，预览会显示在这里。</em>'
      enqueueTypeset(element, html, () => current, () => setMathError(true), () => {
        if (current) setMathIssues(element.querySelectorAll('mjx-merror, [data-mml-node="merror"]').length)
      })
    }, 100)
    return () => { current = false; window.clearTimeout(timer) }
  }, [source, activeId, view])

  useEffect(() => {
    setCopyStatus('idle')
    setCompaction(null)
    return () => { copyRequest.current++; window.clearTimeout(copyTimer.current) }
  }, [activeId])

  function changeAiSettings(settings: AiSettings) {
    const next = { ...aiConfig, settings }
    setAiConfig(next)
    saveAiConfig(next)
  }

  function importLegacyAi(documentId: string) {
    const legacy = aiConfig.legacy
    if (!legacy) return null
    saveAiSession(documentId, legacy)
    const next = { ...aiConfig, legacy: null }
    saveAiConfig(next)
    setAiConfig(next)
    return legacy
  }

  async function copySource() {
    const request = ++copyRequest.current
    window.clearTimeout(copyTimer.current)
    let result: 'done' | 'failed'
    try {
      await navigator.clipboard.writeText(source)
      result = 'done'
    } catch {
      result = 'failed'
    }
    if (request === copyRequest.current) {
      setCopyStatus(result)
      copyTimer.current = window.setTimeout(() => setCopyStatus('idle'), 2200)
    }
  }

  function compactCurrentDocument() {
    if (!active) return
    const result = compactMarkdown(source)
    if (result.saved <= 0) {
      setCompaction({ docId: active.id, saved: 0, before: source.length, previousSource: null })
      return
    }
    setCompaction({ docId: active.id, saved: result.saved, before: source.length, previousSource: source })
    setWorkspace((current) => updateDocument(current, active.id, { source: result.text }))
    setCopyStatus('idle')
  }

  function undoCompaction() {
    if (!active || !compaction?.previousSource) return
    const previous = compaction.previousSource
    setWorkspace((current) => updateDocument(current, active.id, { source: previous }))
    setCompaction(null)
  }

  function replaceAiSource(documentId: string, expected: string, replacement: string) {
    const current = latestWorkspace.current
    if (current.activeId !== documentId || current.documents.find((doc) => doc.id === documentId)?.source !== expected) return false
    setWorkspace((state) => updateDocument(state, documentId, { source: replacement }))
    setCompaction(null)
    setCopyStatus('idle')
    return true
  }

  function writeAiDraft(markdown: string, mode: DraftWriteMode, model?: string) {
    if (!markdown.trim()) return
    if (mode === 'new' || !active) {
      const draft = { id: crypto.randomUUID(), title: `AI Rebuttal${model ? ` · ${model}` : ''}`, source: markdown.trim() }
      setWorkspace((current) => addDocument(current, draft))
      setShowDocuments(false)
    } else {
      setWorkspace((current) => {
        const target = current.documents.find((doc) => doc.id === active.id)
        if (!target) return current
        const existing = target.source.trimEnd()
        const separator = mode === 'append-separated' ? '\n\n---\n\n' : '\n\n'
        return updateDocument(current, target.id, { source: existing ? existing + separator + markdown.trim() : markdown.trim() })
      })
    }
    setView('split')
    setCompaction(null)
  }

  function createDocument(example = false) {
    const draft = { id: crypto.randomUUID(), title: example ? 'Rebuttal 示例' : UNTITLED, source: example ? SAMPLE : '' }
    setWorkspace((current) => addDocument(current, draft))
    setView('split')
    setShowDocuments(false)
  }

  function selectDocument(id: string) {
    setWorkspace((current) => current.activeId === id ? current : { ...current, activeId: id })
    setShowDocuments(false)
  }

  function closeAction(confirmed: boolean, title = '') {
    const action = documentAction
    if (!action) return
    if (confirmed && action.kind === 'rename') setWorkspace((current) => updateDocument(current, action.draft.id, { title }))
    if (confirmed && action.kind === 'delete') {
      try { removeAiSession(action.draft.id) } catch {
        window.alert('无法移除本地助手记录，文档尚未删除。请检查浏览器是否允许本地存储。')
        return
      }
      setWorkspace((current) => removeDocument(current, action.draft.id))
    }
    setDocumentAction(null)
    window.requestAnimationFrame(() => {
      const button = action.kind === 'rename' ? renameButton.current : confirmed ? newButton.current : deleteButton.current
      if (button?.getClientRects().length) button.focus()
      else document.getElementById('documents-toggle')?.focus()
    })
  }

  return (
    <div className="studio">
      <aside className="sidebar" aria-label="文档工作区">
        <div className="sidebar-top">
          <div className="brand"><div className="brand-icon"><Icon name="file" /></div><div><strong>Rebuttal Studio</strong><small>本地写作工作区</small></div></div>
          <button id="documents-toggle" className="mobile-documents" aria-expanded={showDocuments} aria-controls="document-library" onClick={() => setShowDocuments(!showDocuments)}>文档 <Icon name="chevron" /></button>
        </div>
        <div id="document-library" className={`library${showDocuments ? ' is-open' : ''}`}>
          <button ref={newButton} className="button new-document" onClick={() => createDocument()}><Icon name="plus" />新建文档</button>
          <nav className="document-nav" aria-labelledby="documents-heading">
            <h2 id="documents-heading">我的文档 <span>{workspace.documents.length}</span></h2>
            {workspace.documents.length ? <ul>{workspace.documents.map((doc) => (
              <li key={doc.id}><button className="document-link" aria-current={doc.id === activeId ? 'page' : undefined} title={doc.title} onClick={() => selectDocument(doc.id)}><Icon name="file" /><span>{doc.title}</span></button></li>
            ))}</ul> : <p>还没有文档</p>}
          </nav>
          <div className="sidebar-bottom">
            <div className="sidebar-stats" role="status" aria-live="polite">当前文档 <strong>{source.length.toLocaleString()}</strong> 字符</div>
            <button className="sidebar-link" onClick={() => createDocument(true)}><Icon name="file" />新建示例文档</button>
            <a className="sidebar-link" href={REPOSITORY} target="_blank" rel="noreferrer"><Icon name="github" />GitHub <Icon name="link" /></a>
          </div>
        </div>
      </aside>

      <main className="workspace">
        {active ? <>
          <header className="document-header">
            <div className="document-identity">
              <p className="eyebrow">工作区 <Icon name="chevron" /> 我的文档</p>
              <div className="title-row">
                <h1>{active.title}</h1>
                <button ref={renameButton} className="icon-button" aria-label="重命名文档" title="重命名文档" onClick={() => setDocumentAction({ kind: 'rename', draft: active })}><Icon name="edit" /></button>
                <button ref={deleteButton} className="icon-button delete-button" aria-label="删除文档" title="删除文档" onClick={() => setDocumentAction({ kind: 'delete', draft: active })}><Icon name="trash" /></button>
              </div>
              <p className={`save-info${saveStatus ? '' : ' warning'}`} role="status"><span />{saveStatus ? '已保存到当前浏览器' : '本地保存失败，请及时复制草稿'}</p>
            </div>
            <div className="actions">
              <div className="view-picker" role="group" aria-label="显示模式">
                <button aria-pressed={view === 'write'} onClick={() => setView('write')} title="仅编辑"><Icon name="code" />编辑</button>
                <button aria-pressed={view === 'split'} onClick={() => setView('split')} title="分栏显示"><Icon name="layout" />分栏</button>
                <button aria-pressed={view === 'preview'} onClick={() => setView('preview')} title="展开预览"><Icon name="expand" />预览</button>
              </div>
              <button className="button secondary ai-open-button" onClick={() => setAiOpen(true)} title="使用 DeepSeek 生成 rebuttal 草稿或按指令编辑当前文档"><Icon name="ai" />AI 助手</button>
              <button className="button secondary" onClick={compactCurrentDocument} disabled={!source} title="清除多余空格、空行并合并独立公式的换行"><Icon name="compact" />清理空白</button>
              <button className="button primary" onClick={copySource} disabled={!source} aria-label="复制 Markdown" title="复制原始 Markdown"><Icon name={copyStatus === 'done' ? 'check' : 'copy'} />{copyStatus === 'done' ? '已复制' : '复制 Markdown'}</button>
            </div>
          </header>
          {compaction && <div className={`compact-notice${compaction.saved ? '' : ' neutral'}`} role="status">
            <span>{compaction.saved ? `已清理多余空白，减少 ${compaction.saved} 个字符（${compaction.before} → ${compaction.before - compaction.saved} 字符）` : 'Markdown 已经很紧凑，没有可清理的空白。'}</span>
            {compaction.previousSource !== null && <button className="notice-undo" onClick={undoCompaction}>撤销</button>}
          </div>}
          <div className={`workbench view-${view}`}>
            <section className="pane editor-pane" aria-labelledby="editor-heading" hidden={view === 'preview'}>
              <div className="pane-header"><h2 id="editor-heading"><Icon name="code" />Markdown 源码</h2><span className="tag">MARKDOWN</span></div>
              <EditorToolbar view={editorView} />
              <div className="editor-frame">
                <CodeMirror key={active.id} value={source} onChange={(value) => { setCompaction(null); setWorkspace((current) => updateDocument(current, active.id, { source: value })) }} extensions={editorExtensions} basicSetup={editorSetup} height="100%" placeholder="在这里写下你的 rebuttal…" onCreateEditor={(view) => { editorView.current = view }} />
              </div>
              <div className="pane-footer"><span>{source.length.toLocaleString()} 字符</span><span>{source ? source.split('\n').length : 0} 行</span></div>
            </section>
            <section className="pane preview-pane" aria-labelledby="preview-heading" hidden={view === 'write'}>
              <div className="pane-header"><h2 id="preview-heading"><Icon name="eye" />OpenReview 预览</h2><span className="tag live"><span />实时</span></div>
              <div className="preview-frame"><div className="openreview-preview" ref={preview} /></div>
              <div className="pane-footer preview-footer" role="status">
                {mathError ? <span className="warning">公式渲染不可用；Markdown 预览仍可用。</span>
                  : mathIssues ? <span className="warning">发现 {mathIssues} 处公式渲染错误</span>
                    : <span>Marked → DOMPurify → MathJax</span>}
                <a href="https://docs.openreview.net/reference/openreview-tex/openreview-tex-support" target="_blank" rel="noreferrer">公式写法 <Icon name="link" /></a>
              </div>
            </section>
          </div>
        </> : <div className="empty-workspace">
          <div className="empty-icon"><Icon name="file" /></div>
          <h1>开始写你的 rebuttal</h1>
          <p>新建一份文档，边写 Markdown，边检查它在 OpenReview 中的排版。</p>
          <button className="button primary" onClick={() => createDocument()}><Icon name="plus" />新建文档</button>
        </div>}
        <p className="sr-only" role="status">{copyStatus === 'done' ? '已复制 Markdown 源码' : ''}</p>
        {copyStatus === 'failed' && <p className="copy-error" role="alert">复制失败，请在编辑区手动选中并复制 Markdown。</p>}
        <footer className="workspace-footer"><span>草稿仅在当前浏览器保存，不同步或提交到 OpenReview。</span><a href={REFERENCE} target="_blank" rel="noreferrer">渲染参考 <code>{OPENREVIEW_REVISION.slice(0, 7)}</code> <Icon name="link" /></a></footer>
      </main>
      {documentAction && <DocumentDialog action={documentAction} onCancel={() => closeAction(false)} onConfirm={(title) => closeAction(true, title)} />}
      {workspace.documents.map((doc) => <AiPanel key={doc.id} documentId={doc.id} title={doc.title} source={doc.source} onReplaceSource={replaceAiSource}
        open={aiOpen && doc.id === activeId} config={aiConfig} onSettings={changeAiSettings}
        onImportLegacy={importLegacyAi} onClose={() => setAiOpen(false)} onWrite={writeAiDraft} />)}
    </div>
  )
}
