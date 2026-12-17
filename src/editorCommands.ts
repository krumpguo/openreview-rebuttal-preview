import { redo, undo } from '@codemirror/commands'
import { keymap } from '@codemirror/view'
import type { EditorView } from '@codemirror/view'
import { cycleHeading, insertCode, insertComment, insertHorizontalRule, insertImage, insertLink, insertTable, toggleBlock, toggleInline } from './editorFormat'

export type EditorCommand =
  | 'undo' | 'redo'
  | 'bold' | 'italic' | 'strike' | 'heading' | 'code' | 'quote'
  | 'bullet' | 'ordered' | 'task'
  | 'link' | 'image' | 'table' | 'hr' | 'comment'

export function runEditorCommand(view: EditorView, command: EditorCommand): boolean {
  if (command === 'undo') {
    const applied = undo(view)
    view.focus()
    return applied
  }
  if (command === 'redo') {
    const applied = redo(view)
    view.focus()
    return applied
  }

  const { from, to } = view.state.selection.main
  const doc = view.state.doc.toString()
  let result
  switch (command) {
    case 'bold': result = toggleInline(doc, from, to, 'bold'); break
    case 'italic': result = toggleInline(doc, from, to, 'italic'); break
    case 'strike': result = toggleInline(doc, from, to, 'strike'); break
    case 'heading': result = cycleHeading(doc, from, to); break
    case 'code': result = insertCode(doc, from, to); break
    case 'quote': result = toggleBlock(doc, from, to, 'quote'); break
    case 'bullet': result = toggleBlock(doc, from, to, 'bullet'); break
    case 'ordered': result = toggleBlock(doc, from, to, 'ordered'); break
    case 'task': result = toggleBlock(doc, from, to, 'task'); break
    case 'link': result = insertLink(doc, from, to); break
    case 'image': result = insertImage(doc, from, to); break
    case 'table': result = insertTable(doc, from, to); break
    case 'hr': result = insertHorizontalRule(doc, from, to); break
    case 'comment': result = insertComment(doc, from, to); break
  }

  view.dispatch({
    changes: { from: 0, to: doc.length, insert: result.text },
    selection: { anchor: result.start, head: result.end },
    scrollIntoView: true,
  })
  view.focus()
  return true
}

export const markdownKeymap = keymap.of([
  { key: 'Mod-b', preventDefault: true, run: (view) => runEditorCommand(view, 'bold') },
  { key: 'Mod-i', preventDefault: true, run: (view) => runEditorCommand(view, 'italic') },
  { key: 'Mod-k', preventDefault: true, run: (view) => runEditorCommand(view, 'link') },
  { key: 'Mod-Shift-x', preventDefault: true, run: (view) => runEditorCommand(view, 'strike') },
])
