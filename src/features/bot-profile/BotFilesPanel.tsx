import { useCallback, useMemo, useState } from 'react'
import { FileText, RefreshCw } from 'lucide-react'
import { FileWorkspacePanel } from '../../components/FileWorkspacePanel'
import type { FileItem } from '../../domain/types'
import { httpStatusOf } from '../live-file/sync-engine'
import type { BotDocument, BotDocumentSection, BotProfileManagementApi } from './types'
import { useResource } from './useResource'

function documentFile(document: BotDocument): FileItem {
  const meta = document.kind === 'soul' ? '人格'
    : document.kind === 'memory' ? '记忆'
      : document.kind === 'journal' ? '日记'
        : 'Markdown'
  return {
    name: document.label,
    path: document.path,
    kind: 'file',
    meta,
    color: document.kind === 'soul' ? 'var(--ink-2)' : document.kind === 'journal' ? 'var(--ok)' : 'var(--mute)',
  }
}

type DocumentBrowser = {
  files: FileItem[]
  loadFolder: (path: string) => Promise<FileItem[]>
}

function documentBrowser(documents: BotDocument[]): DocumentBrowser {
  const root = new Map<string, FileItem>()
  const folders = new Map<string, FileItem>()
  const children = new Map<string, Map<string, FileItem>>()
  const folderPath = (segments: string[]) => segments.join('/')
  const add = (parent: string, item: FileItem) => {
    const target = parent ? children.get(parent) ?? new Map<string, FileItem>() : root
    target.set(item.path ?? item.name, item)
    if (parent) children.set(parent, target as Map<string, FileItem>)
  }

  for (const document of documents) {
    const segments = document.label.replace(/\\/g, '/').split('/').filter(Boolean)
    if (!segments.length) continue
    let parent = ''
    for (let index = 0; index < segments.length - 1; index++) {
      const path = folderPath(segments.slice(0, index + 1))
      if (!folders.has(path)) {
        const folder: FileItem = { name: segments[index], path, kind: 'folder', meta: '文件夹', color: 'var(--accent)' }
        folders.set(path, folder)
        add(parent, folder)
      }
      parent = path
    }
    add(parent, documentFile({ ...document, label: segments.at(-1) ?? document.label }))
  }

  const order = (items: Iterable<FileItem>) => [...items].sort((left, right) =>
    (left.kind === right.kind ? 0 : left.kind === 'folder' ? -1 : 1)
    || left.name.localeCompare(right.name, 'zh-CN', { numeric: true })
  )
  return {
    files: order(root.values()),
    loadFolder: async path => order((children.get(path) ?? new Map<string, FileItem>()).values()),
  }
}

function BotDocumentWorkspace({ api, profile, document, documents, canDiscard, onSelect, onDirtyChange }: {
  api: BotProfileManagementApi
  profile: string
  document: BotDocument
  documents: BotDocument[]
  canDiscard: () => boolean
  onSelect: (id: string) => void
  onDirtyChange: (dirty: boolean) => void
}) {
  const load = useCallback(() => api.readDocument(profile, document), [api, profile, document])
  const resource = useResource(`${profile}:${document.id}`, load)
  const browser = useMemo(
    () => documentBrowser(documents),
    [documents]
  )
  // 读写通道绑定打开时的文档：切换文件后未写完的内容仍写回原文件。
  const live = useMemo(() => ({
    io: {
      read: async () => {
        try { return await api.readDocument(profile, document) }
        catch (cause) { if (httpStatusOf(cause) === 404) return null; throw cause }
      },
      write: async (text: string) => { await api.saveDocument(profile, document, text, await api.readDocument(profile, document)) },
      close: resource.retry,
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [api, profile, document.id, document.path])
  const treeLabel = document.kind === 'memory' ? '记忆文件' : document.kind === 'journal' ? '日记文件' : '其他文件'
  return <FileWorkspacePanel
    contextKey={`${profile}:bot-profile:${document.kind}:${documents.map(item => item.path).join('|')}`}
    files={browser.files}
    loadFolder={browser.loadFolder}
    selectedFilePath={document.path}
    fileContent={resource.value ?? null}
    onOpenFile={file => {
      const next = documents.find(item => item.path === file.path)
      if (!next) return false
      if (next.id === document.id) return true
      if (!canDiscard()) return false
      onSelect(next.id)
      return true
    }}
    live={live}
    onDirtyChange={onDirtyChange}
    fileLoading={resource.loading}
    fileError={resource.error}
    onRetryFile={resource.retry}
    treeLabel={treeLabel}
    searchPlaceholder={`搜索${treeLabel}`}
    treeExtras={<p className="wl-file-owner" title="只显示当前栏目允许编辑的 Markdown；完整路径用于区分同名文件">当前栏目允许编辑的 Markdown</p>}
    treeVisible={document.kind !== 'soul'}
    searchable={document.kind !== 'soul'}
    className="hl-shared-file-workspace hl-bot-document-workspace"
  />
}

const sectionCopy: Record<BotDocumentSection, { title: string; description: string; empty: string }> = {
  soul: { title: 'SOUL', description: '这是 BOT 的身份、原则与行为方式。编辑会通过 Hermes 原生接口写入 SOUL.md。', empty: '这个 BOT 的 SOUL.md 暂时不可用。' },
  memories: { title: '记忆', description: 'MEMORY.md 与 USER.md 是 Hermes 核心记忆；其它 Markdown 是当前 profile 的本地组织。', empty: '这个 BOT 还没有可编辑的记忆文件。' },
  journal: { title: '日记', description: '读取当前 profile 的 journal/YYYY-MM-DD.md，按日期从新到旧排列。', empty: '这个 BOT 还没有日期日记。' },
  files: { title: '其他文件', description: '查看和编辑 BOT 配置根目录中开放的 Markdown 文件。', empty: '这个 BOT 根目录中没有其他可编辑文件。' },
}

export function BotFilesPanel({ api, profile, section, canDiscard, onDirtyChange }: {
  api: BotProfileManagementApi; profile: string; section: BotDocumentSection; canDiscard: () => boolean; onDirtyChange: (dirty: boolean) => void
}) {
  const load = useCallback(() => api.listDocuments(profile, section), [api, profile, section])
  const resource = useResource(`${profile}:${section}`, load)
  const [selectedId, select] = useState<string>()
  const selected = resource.value?.find(document => document.id === selectedId) ?? resource.value?.[0]
  const copy = sectionCopy[section]
  return <section className="hl-bot-management" aria-label={`BOT ${copy.title}`}>
    <div className="hl-bot-panel-heading"><div><h2>{copy.title}</h2><p>{copy.description}</p></div><button type="button" className="ghost-action" disabled={resource.loading} onClick={() => { if (canDiscard()) resource.retry() }}><RefreshCw size={14} />刷新</button></div>
    {resource.error && <div role="alert" className="hl-chat-error"><span>{resource.error}</span><button type="button" onClick={resource.retry}>重试</button></div>}
    {resource.loading && !resource.value ? <p role="status">正在读取 {copy.title}…</p>
      : resource.value?.length && selected
        ? <BotDocumentWorkspace key={`${profile}:${section}`} api={api} profile={profile} document={selected} documents={resource.value} canDiscard={canDiscard} onSelect={select} onDirtyChange={onDirtyChange} />
        : <div className="hl-profile-empty"><FileText size={17} /><span>{copy.empty}</span></div>}
  </section>
}
