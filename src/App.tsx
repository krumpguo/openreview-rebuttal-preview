import { useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import CodeMirror from '@uiw/react-codemirror'
import { markdown } from '@codemirror/lang-markdown'
import { EditorView } from '@codemirror/view'
import { enqueueTypeset, loadMathJax } from './mathjax'
import { createOpenReviewRenderer, OPENREVIEW_REVISION } from './openreview-renderer'
import { SAMPLE } from './sample'

const STORAGE_KEY = 'rebuttal-studio:draft:v1'
const REPOSITORY = 'https://github.com/krumpguo/openreview-rebuttal-preview'
const REFERENCE = `https://github.com/openreview/openreview-web/tree/${OPENREVIEW_REVISION}`
const renderMarkdown = createOpenReviewRenderer(window)
const editorExtensions = [markdown(), EditorView.lineWrapping, EditorView.contentAttributes.of({ 'aria-label': 'Markdown 源码', spellcheck: 'false' })]
const editorSetup = { foldGutter: false, highlightActiveLineGutter: false, autocompletion: false }

const icons: Record<string, ReactNode> = {
  brand: <><path d="M5 4h10l4 4v12H5zM14 4v5h5M8 13h8M8 16h5" /></>,
  github: <><path d="M9 19c-4 1.2-4-2-6-2.5m12 4v-3.2c0-.9-.3-1.5-.8-1.8 2.6-.3 5.3-1.3 5.3-5.8 0-1.3-.5-2.4-1.3-3.3.2-.3.6-1.5-.1-3.2 0 0-1-.3-3.3 1.2a11.5 11.5 0 0 0-5.7 0C6.8 2.9 5.8 3.2 5.8 3.2c-.7 1.7-.3 2.9-.1 3.2a4.8 4.8 0 0 0-1.3 3.3c0 4.5 2.7 5.5 5.3 5.8-.5.4-.8 1-.8 1.8v3.2" /></>,
  code: <><path d="m8 6-6 6 6 6m8-12 6 6-6 6m-2-15-4 18" /></>,
  eye: <><path d="M2 12S5.6 6 12 6s10 6 10 6-3.6 6-10 6S2 12 2 12Z"/><circle cx="12" cy="12" r="2.5"/></>,
  copy: <><rect x="7" y="7" width="13" height="13" rx="2"/><path d="M16 7V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h1"/></>,
  example: <><path d="M7 4h7l4 4v12H7zM14 4v4h4M10 13h5m-2.5-2.5v5"/></>,
  check: <path d="m5 12 4 4L19 6"/>,
  lock: <><rect x="5" y="10" width="14" height="10" rx="2"/><path d="M8 10V7a4 4 0 1 1 8 0v3"/></>,
  link: <path d="M7 17 17 7M7 7h10v10"/>,
}

function Icon({ name }: { name: string }) {
  return <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round">{icons[name]}</svg>
}

function readDraft() {
  try {
    return localStorage.getItem(STORAGE_KEY) ?? SAMPLE
  } catch {
    return SAMPLE
  }
}

export function App() {
  const [source, setSource] = useState(readDraft)
  const [saveStatus, setSaveStatus] = useState(true)
  const [copyStatus, setCopyStatus] = useState<'idle' | 'done' | 'failed'>('idle')
  const [mathError, setMathError] = useState(false)
  const [mathIssues, setMathIssues] = useState(0)
  const preview = useRef<HTMLDivElement>(null)
  const copyTimer = useRef<number | undefined>(undefined)

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, source)
      setSaveStatus(true)
    } catch {
      setSaveStatus(false)
    }
  }, [source])

  useEffect(() => { void loadMathJax().catch(() => setMathError(true)) }, [])

  useEffect(() => {
    let current = true
    setMathIssues(0)
    const timer = window.setTimeout(() => {
      const element = preview.current
      if (!element) return
      const html = source.trim() ? renderMarkdown(source) : '<em class="empty-preview">在左侧写点什么，这里会显示预览。</em>'
      enqueueTypeset(element, html, () => current, () => setMathError(true), () => {
        if (current) setMathIssues(element.querySelectorAll('mjx-merror, [data-mml-node="merror"]').length)
      })
    }, 100)
    return () => { current = false; window.clearTimeout(timer) }
  }, [source])

  useEffect(() => () => window.clearTimeout(copyTimer.current), [])

  async function copySource() {
    window.clearTimeout(copyTimer.current)
    try {
      await navigator.clipboard.writeText(source)
      setCopyStatus('done')
    } catch {
      setCopyStatus('failed')
    }
    copyTimer.current = window.setTimeout(() => setCopyStatus('idle'), 2200)
  }

  function insertExample() {
    if (source === SAMPLE) return
    if (!source.trim() || window.confirm('要用示例替换当前草稿吗？')) setSource(SAMPLE)
  }

  return (
    <div className="shell">
      <header className="site-header">
        <div className="brand"><div className="brand-icon"><Icon name="brand" /></div><span>Rebuttal Studio</span></div>
        <a className="github-link" href={REPOSITORY} target="_blank" rel="noreferrer"><Icon name="github" /> GitHub <Icon name="link" /></a>
      </header>
      <main>
        <section className="intro" aria-labelledby="title">
          <div>
            <p className="eyebrow"><span /> OPENREVIEW MARKDOWN WORKSPACE</p>
            <h1 id="title">Rebuttal 写作台<span>.</span></h1>
            <p className="subtitle">写 Markdown，按 OpenReview 的规则检查排版；复制的始终是原始文本。</p>
          </div>
          <div className="actions">
            <button className="button secondary" onClick={insertExample}><Icon name="example" />载入示例</button>
            <button className="button primary" onClick={copySource} disabled={!source} aria-label="复制 Markdown" title="复制原始 Markdown">
              <Icon name={copyStatus === 'done' ? 'check' : 'copy'} />{copyStatus === 'done' ? '已复制' : '复制 Markdown'}
            </button>
          </div>
        </section>
        <div className="workbench">
          <section className="pane editor-pane" aria-labelledby="editor-heading">
            <div className="pane-header">
              <h2 id="editor-heading"><Icon name="code" />Markdown 源码</h2>
              <span className="tag">WRITE</span>
            </div>
            <div className="editor-frame">
              <CodeMirror value={source} onChange={setSource} extensions={editorExtensions} basicSetup={editorSetup} height="100%" />
            </div>
            <div className="pane-footer"><span>{source.length.toLocaleString()} 字符</span><span>{source ? source.split('\n').length : 0} 行</span></div>
          </section>
          <section className="pane preview-pane" aria-labelledby="preview-heading">
            <div className="pane-header">
              <h2 id="preview-heading"><Icon name="eye" />OpenReview 预览</h2>
              <span className="tag live"><span /> LIVE</span>
            </div>
            <div className="preview-frame"><div className="openreview-preview" ref={preview} /></div>
            <div className="pane-footer preview-footer" role="status">
              {mathError ? <span className="warning">公式渲染不可用；Markdown 预览仍可用。</span>
                : mathIssues ? <span className="warning">发现 {mathIssues} 处公式渲染错误</span>
                  : <span>Marked → DOMPurify → MathJax</span>}
              <a href="https://docs.openreview.net/reference/openreview-tex/openreview-tex-support" target="_blank" rel="noreferrer">公式写法 <Icon name="link" /></a>
            </div>
          </section>
        </div>
        <p className="sr-only" role="status">{copyStatus === 'done' ? '已复制 Markdown 源码' : copyStatus === 'failed' ? '复制失败，请手动选中 Markdown 复制。' : ''}</p>
        {copyStatus === 'failed' && <p className="copy-error">复制失败，请手动选中 Markdown 复制。</p>}
      </main>
      <footer className="site-footer"><span><Icon name="lock" />{saveStatus ? '草稿保存在当前浏览器' : '本地保存不可用，请及时复制草稿'} · 不提交到 OpenReview</span><a href={REFERENCE} target="_blank" rel="noreferrer">OpenReview 渲染参考 <code>{OPENREVIEW_REVISION.slice(0, 7)}</code> <Icon name="link" /></a></footer>
    </div>
  )
}
