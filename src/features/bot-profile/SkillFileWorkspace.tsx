import { useCallback, useMemo, useRef, useState } from 'react'
import { FileEditor } from '../../components/FileEditor'
import { FileWorkspacePanel } from '../../components/FileWorkspacePanel'
import { binaryVisualKind } from '../viewers/kinds'
import type { FileContent, FileItem } from '../../domain/types'
import type { BotDocument, BotProfileManagementApi, BotSkill } from './types'
import { messageOf, useResource } from './useResource'

type Preview = { key: string; file: FileContent | null; loading: boolean; error: string }
type SkillTab = 'overview' | 'skill' | 'files'

function normalized(path: string) {
  const value = path.replace(/\\/g, '/').replace(/\/+/g, '/')
  return value.length > 1 ? value.replace(/\/$/, '') : value
}

export function skillRootPath(skillDocumentPath: string) {
  const path = normalized(skillDocumentPath)
  const separator = path.lastIndexOf('/')
  return separator > 0 ? path.slice(0, separator) : path
}

export function isWithinSkillRoot(root: string, path?: string) {
  if (!path) return false
  const base = normalized(root)
  const target = normalized(path)
  return target === base || target.startsWith(`${base}/`)
}

function mainSkillFile(canonicalPath: string): FileItem {
  return { name: 'SKILL.md', path: canonicalPath, kind: 'file', meta: '技能定义', color: 'var(--ink-2)' }
}

function isReadme(file: FileItem) {
  return file.kind === 'file' && file.name.toLocaleLowerCase() === 'readme.md'
}

export function SkillFileWorkspace({
  api, profile, skill, document, initialFile, canDiscard, onDirtyChange,
}: {
  api: BotProfileManagementApi
  profile: string
  skill: BotSkill
  document: BotDocument
  initialFile: FileContent
  canDiscard: () => boolean
  onDirtyChange: (dirty: boolean) => void
}) {
  // The skills content route can report the lookup path while filesystem reads
  // canonicalize links. Anchor both the tree and containment checks to the
  // resolved SKILL.md parent so a linked skill is not rejected as out of root.
  const root = useMemo(() => skillRootPath(initialFile.path), [initialFile.path])
  const initial = useMemo(() => mainSkillFile(initialFile.path), [initialFile.path])
  const [chosenTab, setChosenTab] = useState<SkillTab>('overview')
  const [selected, setSelected] = useState<FileItem | null>(null)
  const [preview, setPreview] = useState<Preview>({ key: '', file: null, loading: false, error: '' })
  const dirty = useRef(false)
  /** 本次在这里改过 SKILL.md 后，“Skill”页签显示新内容。 */
  const [skillText, setSkillText] = useState<string>()
  const readSequence = useRef(0)
  const listRoot = useCallback(() => api.listFiles(profile, root), [api, profile, root])
  const directory = useResource(`${profile}:${skill.name}:${root}`, listRoot)
  const rootFiles = directory.value ?? []
  const files = rootFiles.some(file => file.path === initialFile.path) ? rootFiles : [initial, ...rootFiles]
  const readmeFile = files.find(isReadme)
  const activeTab: SkillTab = chosenTab === 'overview' && !readmeFile ? 'skill' : chosenTab
  const readmeLoad = useCallback(
    () => readmeFile?.path ? api.readFileContent(readmeFile.path, profile) : Promise.resolve(null),
    [api, profile, readmeFile?.path]
  )
  const readme = useResource(`${profile}:${skill.name}:readme:${readmeFile?.path ?? ''}`, readmeLoad)

  const reportDirty = useCallback((value: boolean) => {
    dirty.current = value
    onDirtyChange(value)
  }, [onDirtyChange])

  const readFile = useCallback(async (file: FileItem) => {
    const path = file.path
    if (!path) return
    const sequence = ++readSequence.current
    setPreview({ key: path, file: null, loading: true, error: '' })
    try {
      const content = binaryVisualKind(path) ? { path, text: '', binary: true, truncated: false }
        : path === initialFile.path ? await api.readDocument(profile, document) : await api.readFileContent(path, profile)
      if (readSequence.current !== sequence) return
      if (!isWithinSkillRoot(root, content.path)) throw new Error('Hermes 返回的文件不在当前技能目录中，已停止读取。')
      setPreview({ key: path, file: content, loading: false, error: '' })
    } catch (cause) {
      if (readSequence.current === sequence) setPreview({ key: path, file: null, loading: false, error: messageOf(cause) })
    }
  }, [api, profile, root, document, initialFile.path])

  const loadFolder = useCallback(async (path: string) => {
    if (!isWithinSkillRoot(root, path)) throw new Error('不能浏览当前技能目录之外的文件。')
    const entries = await api.listFiles(profile, path)
    return entries.filter(file => isWithinSkillRoot(root, file.path))
  }, [api, profile, root])

  const openFile = (file: FileItem) => {
    if (!isWithinSkillRoot(root, file.path)) return false
    if (selected?.path === file.path && !preview.error) return true
    if (!canDiscard()) return false
    dirty.current = false
    setSelected(file)
    void readFile(file)
    return true
  }

  const closeFile = () => {
    if (!canDiscard()) return false
    dirty.current = false
    onDirtyChange(false)
    readSequence.current++
    setSelected(null)
    setPreview({ key: '', file: null, loading: false, error: '' })
    return true
  }

  const chooseTab = (tab: SkillTab) => {
    if (tab === activeTab) return
    if (selected && !canDiscard()) return
    if (selected) {
      dirty.current = false
      onDirtyChange(false)
      readSequence.current++
      setSelected(null)
      setPreview({ key: '', file: null, loading: false, error: '' })
    }
    setChosenTab(tab)
  }

  // SKILL.md 走原生技能接口，其他文件通过 Hermes 的文本接口保存；两种读写都确认仍在技能目录内。
  const live = useMemo(() => {
    const path = selected?.path
    if (!path || !isWithinSkillRoot(root, path)) return undefined
    const main = path === initialFile.path
    const read = async () => {
      const content = main ? await api.readDocument(profile, document) : await api.readFileContent(path, profile)
      if (!isWithinSkillRoot(root, content.path)) throw Object.assign(new Error('文件链接到了技能目录之外，未保存。'), { status: 403 })
      return content
    }
    return { io: {
      read,
      write: async (text: string) => {
        const latest = await read()
        if (latest.truncated || latest.binary) throw Object.assign(new Error('文件状态已改变，请重新打开。'), { status: 409 })
        if (main) { await api.saveDocument(profile, document, text, latest); setSkillText(text) }
        else await api.writeFile(path, text, profile)
        setPreview(current => current.key === path && current.file ? { ...current, file: { ...current.file, text } } : current)
      },
    } }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api, profile, root, selected?.path, initialFile.path, document.id])

  return <section className="hl-skill-workspace" aria-label="技能详情">
    <div className="hl-skill-workspace-bar">
      <nav className="hl-skill-doc-tabs" aria-label="技能内容" role="tablist">
        {readmeFile && <button id="hl-skill-overview-tab" type="button" role="tab" aria-selected={activeTab === 'overview'} aria-controls="hl-skill-overview-panel" onClick={() => chooseTab('overview')}>概述</button>}
        <button id="hl-skill-document-tab" type="button" role="tab" aria-selected={activeTab === 'skill'} aria-controls="hl-skill-document-panel" onClick={() => chooseTab('skill')}>Skill</button>
        <button id="hl-skill-files-tab" type="button" role="tab" aria-label="查看技能文件" aria-selected={activeTab === 'files'} aria-controls="hl-skill-files-panel" onClick={() => chooseTab('files')}>文件 <span>{files.length}</span></button>
      </nav>
    </div>
    {activeTab === 'files'
      ? <div id="hl-skill-files-panel" className="hl-skill-files-panel" role="tabpanel" aria-labelledby="hl-skill-files-tab">
          <FileWorkspacePanel
            contextKey={JSON.stringify([profile, skill.name, root])}
            files={files}
            path={root}
            roots={[{ path: root, label: skill.name }]}
            selectedFilePath={selected?.path}
            fileContent={preview.file}
            previewProfile={profile}
            loadFolder={loadFolder}
            onOpenFile={openFile}
            live={live}
            onDirtyChange={reportDirty}
            onCloseFile={closeFile}
            loading={directory.loading}
            error={directory.error}
            onRetry={directory.retry}
            fileLoading={preview.loading}
            fileError={preview.error}
            onRetryFile={() => { if (selected) void readFile(selected) }}
            treeLabel="技能文件目录"
            editorLabel="技能文件"
            searchable={false}
            emptyMessage="这个技能没有可浏览的文件。"
            className="hl-shared-file-workspace hl-skill-file-workspace"
          />
        </div>
      : <div
          id={activeTab === 'overview' ? 'hl-skill-overview-panel' : 'hl-skill-document-panel'}
          className="hl-skill-document"
          role="tabpanel"
          aria-labelledby={activeTab === 'overview' ? 'hl-skill-overview-tab' : 'hl-skill-document-tab'}
        >
          {activeTab === 'overview'
            ? <FileEditor key="overview" file={readme.value ?? null} loading={readme.loading} error={readme.error} onRetry={readme.retry} />
            : <FileEditor key="skill" file={skillText === undefined ? initialFile : { ...initialFile, text: skillText }} />}
        </div>}
  </section>
}
