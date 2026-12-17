import { Fragment } from 'react'
import type { RefObject } from 'react'
import type { EditorView } from '@codemirror/view'
import { runEditorCommand } from './editorCommands'
import type { EditorCommand } from './editorCommands'

interface Tool {
  command: EditorCommand
  label: string
  title: string
}

const toolGroups: Tool[][] = [
  [
    { command: 'undo', label: '撤销', title: '撤销 (⌘Z)' },
    { command: 'redo', label: '重做', title: '重做 (⌘⇧Z)' },
  ],
  [
    { command: 'bold', label: '加粗', title: '加粗 (⌘B)' },
    { command: 'italic', label: '斜体', title: '斜体 (⌘I)' },
    { command: 'strike', label: '删除线', title: '删除线 (⌘⇧X)' },
    { command: 'heading', label: '标题', title: '标题（重复点击切换 H1–H6）' },
  ],
  [
    { command: 'code', label: '代码', title: '代码（选中单行时为行内代码，否则插入代码块）' },
    { command: 'quote', label: '引用', title: '引用' },
  ],
  [
    { command: 'bullet', label: '无序列表', title: '无序列表' },
    { command: 'ordered', label: '有序列表', title: '有序列表' },
    { command: 'task', label: '任务列表', title: '任务列表' },
  ],
  [
    { command: 'link', label: '链接', title: '插入链接 (⌘K)' },
    { command: 'image', label: '图片', title: '插入图片' },
    { command: 'table', label: '表格', title: '插入表格' },
    { command: 'hr', label: '分隔线', title: '插入分隔线' },
    { command: 'comment', label: '注释', title: '插入注释（预览中隐藏）' },
  ],
]

function ToolbarIcon({ name }: { name: EditorCommand }) {
  const common = {
    width: 17,
    height: 17,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.7,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    'aria-hidden': true,
  }
  switch (name) {
    case 'undo':
      return <svg {...common}><path d="M9 7 5 11l4 4" /><path d="M5 11h8a5 5 0 0 1 0 10h-2" /></svg>
    case 'redo':
      return <svg {...common}><path d="m15 7 4 4-4 4" /><path d="M19 11h-8a5 5 0 0 0 0 10h2" /></svg>
    case 'bold':
      return <svg {...common}><text x="12" y="17" textAnchor="middle" fontSize="16" fontWeight="700" fill="currentColor" stroke="none" fontFamily="ui-serif, Georgia, serif">B</text></svg>
    case 'italic':
      return <svg {...common}><text x="12" y="17" textAnchor="middle" fontSize="16" fontWeight="600" fontStyle="italic" fill="currentColor" stroke="none" fontFamily="ui-serif, Georgia, serif">I</text></svg>
    case 'strike':
      return <svg {...common}><text x="12" y="17" textAnchor="middle" fontSize="15" fontWeight="600" fill="currentColor" stroke="none" fontFamily="ui-serif, Georgia, serif">S</text><path d="M5 12h14" /></svg>
    case 'heading':
      return <svg {...common}><path d="M6 5v14M18 5v14M6 12h12" /></svg>
    case 'code':
      return <svg {...common}><path d="m8 7-4 5 4 5m8-10 4 5-4 5M14 4l-4 16" /></svg>
    case 'quote':
      return <svg {...common}><path d="M9 8H5.5A1.5 1.5 0 0 0 4 9.5v2A1.5 1.5 0 0 0 5.5 13H8c0 2-1 3-2 4" /><path d="M19 8h-3.5A1.5 1.5 0 0 0 14 9.5v2a1.5 1.5 0 0 0 1.5 1.5H18c0 2-1 3-2 4" /></svg>
    case 'bullet':
      return <svg {...common}><path d="M5 7h.01M5 12h.01M5 17h.01" strokeWidth="2.6" /><path d="M9 7h10M9 12h10M9 17h10" /></svg>
    case 'ordered':
      return <svg {...common}><path d="M4 6h1.5v4M3.5 14h2l-2 3h2.5" /><path d="M10 7h9M10 12h9M10 17h9" /></svg>
    case 'task':
      return <svg {...common}><rect x="4" y="4" width="16" height="16" rx="2" /><path d="m8 12 2.5 2.5L16 9" /></svg>
    case 'link':
      return <svg {...common}><path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1.5 1.5" /><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1.5-1.5" /></svg>
    case 'image':
      return <svg {...common}><rect x="3" y="5" width="18" height="14" rx="2" /><circle cx="8.5" cy="10" r="1.5" /><path d="m21 16-5-5-9 8" /></svg>
    case 'table':
      return <svg {...common}><rect x="3" y="5" width="18" height="14" rx="2" /><path d="M3 10h18M9 5v14M15 5v14" /></svg>
    case 'hr':
      return <svg {...common}><path d="M5 12h14" /></svg>
    case 'comment':
      return <svg {...common}><path d="M20 15a2 2 0 0 1-2 2H8l-4 3V6a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2z" /></svg>
  }
}

export function EditorToolbar({ view }: { view: RefObject<EditorView | null> }) {
  function run(command: EditorCommand) {
    if (view.current) runEditorCommand(view.current, command)
  }

  return (
    <div className="editor-toolbar" role="toolbar" aria-label="Markdown 编辑工具">
      {toolGroups.map((group, index) => (
        <Fragment key={group[0].command}>
          {index > 0 && <span className="toolbar-divider" aria-hidden="true" />}
          {group.map((tool) => (
            <button
              key={tool.command}
              type="button"
              className="toolbar-button"
              aria-label={tool.label}
              title={tool.title}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => run(tool.command)}
            >
              <ToolbarIcon name={tool.command} />
            </button>
          ))}
        </Fragment>
      ))}
    </div>
  )
}
