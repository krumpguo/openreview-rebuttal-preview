export const LEGACY_DRAFT_KEY = 'rebuttal-studio:draft:v1'
export const WORKSPACE_KEY = 'rebuttal-studio:workspace:v1'
export const UNTITLED = '未命名文档'

export type Draft = { id: string; title: string; source: string }
export type Workspace = { documents: Draft[]; activeId: string | null }
type StorageReader = Pick<Storage, 'getItem'>

function isDraft(value: unknown): value is Draft {
  if (!value || typeof value !== 'object') return false
  const draft = value as Partial<Draft>
  return typeof draft.id === 'string' && !!draft.id && typeof draft.title === 'string' && typeof draft.source === 'string'
}

export function readWorkspace(storage: StorageReader, sample: string): Workspace {
  try {
    const saved = storage.getItem(WORKSPACE_KEY)
    if (saved) {
      const parsed = JSON.parse(saved) as Partial<Workspace> | null
      if (Array.isArray(parsed?.documents) && parsed.documents.every(isDraft)
        && new Set(parsed.documents.map((draft) => draft.id)).size === parsed.documents.length) {
        const { documents, activeId } = parsed
        return { documents, activeId: documents.some((draft) => draft.id === activeId) ? activeId! : documents[0]?.id ?? null }
      }
    }
  } catch {
    // A malformed workspace must not prevent recovery of the earlier draft.
  }
  let legacy: string | null = null
  try { legacy = storage.getItem(LEGACY_DRAFT_KEY) } catch { /* Storage is unavailable. */ }
  return legacy === null
    ? addDocument({ documents: [], activeId: null }, { id: 'example', title: 'Rebuttal 示例', source: sample })
    : addDocument({ documents: [], activeId: null }, { id: 'legacy', title: '原有草稿', source: legacy })
}

export function addDocument(workspace: Workspace, draft: Draft): Workspace {
  return { documents: [draft, ...workspace.documents], activeId: draft.id }
}

export function updateDocument(workspace: Workspace, id: string, change: Partial<Pick<Draft, 'title' | 'source'>>): Workspace {
  const current = workspace.documents.find((doc) => doc.id === id)
  if (!current) return workspace
  const updated = { ...current, ...change }
  if (updated.title === current.title && updated.source === current.source) return workspace
  return { ...workspace, documents: workspace.documents.map((doc) => doc.id === id ? updated : doc) }
}

export function removeDocument(workspace: Workspace, id: string): Workspace {
  const index = workspace.documents.findIndex((doc) => doc.id === id)
  if (index < 0) return workspace
  const documents = workspace.documents.filter((doc) => doc.id !== id)
  const activeId = workspace.activeId === id ? (documents[index] ?? documents[index - 1])?.id ?? null : workspace.activeId
  return { documents, activeId }
}
