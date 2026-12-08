/* `.base` 的入口：解析配置、持有数据和写操作，把会话交给工具栏与视图。结构见 README.md。 */
import { LoaderCircle, X } from 'lucide-react'
import { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { parseBase, runQuery, stringifyBase, type Base, type QueryResult } from '@type32/obsidian-bases-parser'
import { RecordPanel } from './components/RecordPanel'
import { noteName } from './components/ValueView'
import { BaseScope } from './context'
import { createNote, duplicateNote, renameNote, trashNote, updateProperties, uploadAttachment, type Changes } from './data/notes'
import { useVault } from './data/useVault'
import { addVisibleField, type Change } from './model/config'
import { readSchema, updateOption } from './model/schema'
import { reverseChanges, systemValues } from './model/computed'
import { linkedRecords } from './model/relations'
import { recordDefaults } from './model/create'
import { dueTemplates, markCreated } from './model/templates'
import { buildCatalog } from './model/properties'
import { SessionContext, type BaseSession } from './session'
import { Toolbar } from './toolbar/Toolbar'
import { ViewTabs } from './toolbar/ViewTabs'
import { viewComponent } from './views/registry'
import './styles/base.css'

type Props = {
  /** `.base` 文件的内容和绝对路径。 */
  text: string
  path: string
  onOpenLink?: (path: string) => void
  /** 保存改过的 `.base`；提供时数据库可编辑（沉浸工作区），否则只读。 */
  onChange?: (text: string) => void
  /** 嵌入时指定打开的视图。 */
  initialView?: string
}

const messageOf = (cause: unknown) => cause instanceof Error ? cause.message : String(cause)

export default function BaseView({ text, path, onOpenLink, onChange, initialView }: Props) {
  const scope = useContext(BaseScope)
  const parsed = useMemo(() => parseBase(text), [text])
  const { vault, error, loading, refresh, patch } = useVault(scope, path)
  const [viewName, setViewName] = useState(initialView ?? '')
  const [search, setSearch] = useState('')
  const [record, setRecord] = useState<string>()
  const [notice, setNotice] = useState('')
  const [created, setCreated] = useState<string>()
  // 只读时对视图的改动（排序等）只留在内存里。
  const [temporary, setTemporary] = useState<{ source: Base; base: Base }>()
  const base = parsed.base && (temporary?.source === parsed.base ? temporary.base : parsed.base)
  const views = base?.views ?? []
  const view = views.find(item => item.name === viewName) ?? views[0]
  const editable = Boolean(onChange)

  const query = useMemo((): { result?: QueryResult; error: string } => {
    if (!base || !view || !vault) return { error: '' }
    const thisPath = path.startsWith(`${vault.root}/`) ? path.slice(vault.root.length + 1) : path.split('/').at(-1)!
    try {
      return { result: runQuery(base, view.name, { host: vault.host, paths: vault.paths, now: Date.now(), thisPath, search }), error: '' }
    } catch (cause) {
      return { error: messageOf(cause) }
    }
  }, [base, view, vault, path, search])
  const catalog = useMemo(() => base && vault ? buildCatalog(base, vault, scope?.people) : undefined, [base, vault, scope?.people])

  const latest = useRef(base)
  latest.current = base
  const configure = useCallback((change: Change) => {
    if (!latest.current || !parsed.base) return
    try {
      const next = change(latest.current)
      latest.current = next
      if (onChange) onChange(stringifyBase(next))
      else setTemporary({ source: parsed.base, base: next })
    } catch (cause) {
      setNotice(messageOf(cause))
    }
  }, [parsed.base, onChange])

  // 新建的记录不满足筛选时说明一下，否则看起来像没建成。
  useEffect(() => {
    if (!created || !query.result || !vault?.file(created)) return
    if (!query.result.rows.some(row => row.path === created)) setNotice(`已创建“${noteName(created)}”，但它不符合当前视图的筛选条件。`)
    setCreated(undefined)
  }, [created, query.result, vault])

  const session = useMemo((): BaseSession | null => {
    if (!base || !view || !vault || !catalog || !query.result || !scope) return null
    const absolute = (relative: string) => `${vault.root}/${relative}`
    const run = async (task: () => Promise<void>) => {
      setNotice('')
      try { await task() } catch (cause) { setNotice(messageOf(cause)); refresh() }
    }
    const recordPaths = () => runQuery({ ...base, views: [{ type: 'table', name: 'all' }] }, 'all', { host: vault.host, paths: vault.paths, now: Date.now(), thisPath: path.slice(vault.root.length + 1) })
      .rows.map(row => row.path).filter(file => file.toLowerCase().endsWith('.md'))
    const writeOne = async (file: string, changes: Changes) => {
      const frontmatter = await updateProperties(scope.owner, absolute(file), changes)
      patch(files => files.map(item => item.path === file ? { ...item, frontmatter, mtime: Date.now() } : item))
    }
    // 双向关联：写完自己再同步对方的反向字段。
    const writeProperties = async (file: string, changes: Changes) => {
      const synced = Object.entries(changes).flatMap(([key, value]) => {
        const field = catalog.field(key)
        if (field?.type !== 'relation' || !field.reverse) return []
        const before = linkedRecords(vault, file, key)
        const after = (Array.isArray(value) ? value : value ? [value] : []).flatMap(link => {
          const match = /^\[\[([^\]|#]+)/.exec(String(link))
          const target = match && vault.host.resolve(match[1], file)
          return target ? [target] : []
        })
        return reverseChanges(vault, file, field, before, after)
      })
      await writeOne(file, changes)
      for (const other of synced) await writeOne(other.path, other.changes)
    }
    return {
      base, view, vault, catalog, result: query.result, owner: scope.owner, editable, movable: editable && Boolean(scope.projectId), configure, recordPaths,
      addField: (name, type) => configure(addVisibleField(view.name, name, type, catalog.defined ? [] : catalog.keys.map(key => ({ name: key, type: catalog.kind(key) })))),
      renameOption: (field, from, to) => run(async () => {
        const affected = recordPaths().flatMap(file => {
          const value = vault.file(file)?.values[field]
          if (value === from) return [{ file, value: to as unknown }]
          return Array.isArray(value) && value.includes(from) ? [{ file, value: value.map(item => item === from ? to : item) as unknown }] : []
        })
        configure(updateOption(field, from, { name: to }))
        let failed = 0
        for (const item of affected) await writeProperties(item.file, { [field]: item.value }).catch(() => failed++)
        if (failed) setNotice(`选项已改名，但有 ${failed} 条记录没有更新。`)
      }),
      update: (file, changes: Changes) => run(() => writeProperties(file, changes)),
      create: (changes, template, title) => run(async () => {
        const baseFolder = path.slice(0, path.lastIndexOf('/')).slice(vault.root.length + 1)
        const defaults = recordDefaults(base, view, catalog, baseFolder)
        const folder = defaults.folder ? absolute(defaults.folder) : vault.root
        const system = systemValues(readSchema(base) ?? [], vault, recordPaths())
        const note = await createNote(scope.owner, folder, title || '未命名', { ...template?.properties, ...defaults.changes, ...changes, ...system }, template?.body)
        const relative = note.path.slice(vault.root.length + 1)
        const now = Date.now()
        patch(files => [...files, { path: relative, size: 0, ctime: now, mtime: now, frontmatter: note.frontmatter }])
        setCreated(relative)
        if (!title) setRecord(relative)
      }),
      rename: (file, name) => run(async () => {
        const target = `${file.slice(0, file.lastIndexOf('/') + 1)}${name}.md`
        if (!scope.projectId) throw new Error('非项目目录里暂不支持改名。')
        const warning = await renameNote({ projectId: scope.projectId, owner: scope.owner }, absolute(file), absolute(target))
        patch(files => files.map(item => item.path === file ? { ...item, path: target } : item))
        setRecord(current => current === file ? target : current)
        setNotice(warning)
      }),
      upload: async (_record, file) => {
        const target = await uploadAttachment(`${vault.root}/附件`, file)
        const relative = target.slice(vault.root.length + 1)
        const now = Date.now()
        patch(files => [...files, { path: relative, size: file.size, ctime: now, mtime: now }])
        return `[[${relative}|${relative.split('/').at(-1)}]]`
      },
      duplicate: file => run(async () => {
        const note = await duplicateNote(scope.owner, absolute(file))
        const relative = note.path.slice(vault.root.length + 1)
        const now = Date.now()
        patch(files => [...files, { ...vault.file(file)!, path: relative, ctime: now, mtime: now, frontmatter: note.frontmatter }])
        setRecord(relative)
      }),
      trash: file => run(async () => {
        if (!scope.projectId) throw new Error('非项目目录里暂不支持删除。')
        await trashNote({ projectId: scope.projectId, owner: scope.owner }, absolute(file))
        patch(files => files.filter(item => item.path !== file))
        setRecord(current => current === file ? undefined : current)
      }),
      openRecord: setRecord,
      openFile: relative => onOpenLink?.(absolute(relative)),
    }
  }, [base, view, vault, catalog, query.result, scope, editable, configure, patch, refresh, path, onOpenLink])

  // 重复模板：可编辑地打开数据库时生成到期的那一条。没有后台定时器。
  const repeated = useRef(new Set<string>())
  useEffect(() => {
    if (!session?.editable) return
    for (const template of dueTemplates(session.base, new Date())) {
      if (repeated.current.has(template.name)) continue
      repeated.current.add(template.name)
      session.configure(markCreated(template.name, new Date()))
      void session.create(undefined, template, `${template.name} ${new Date().toLocaleDateString('sv-SE')}`)
    }
  }, [session])

  if (!scope?.projectId && !scope?.root) return <p className="base-empty">这里读不到所在目录，可以切到“源码”查看内容。</p>
  if (!base) return <p className="base-empty" role="alert">无法解析这个 .base 文件：{parsed.error}</p>
  const View = view && viewComponent(view)
  return <div className="base-view">
    {error && <div className="hl-chat-error" role="alert"><span>{error}</span><button type="button" onClick={refresh}>重试</button></div>}
    {query.error && <p className="base-note" role="alert">查询出错：{query.error}</p>}
    {notice && <div className="base-notice" role="alert"><span>{notice}</span><button type="button" className="base-icon-button" aria-label="关闭提示" onClick={() => setNotice('')}><X size={13} /></button></div>}
    {vault?.truncated && <p className="base-note">文件太多，只查询了前 {vault.paths.length} 个。</p>}
    {!scope.projectId && <p className="base-note">非项目目录：逐个读取笔记（最多 500 篇），没有文件时间，不能改名和删除记录。</p>}
    {Boolean(vault?.unread) && <p className="base-note">{vault!.unread} 篇笔记太大或不是 UTF-8，属性和标签没有读取。</p>}
    {Boolean(vault?.invalid.length) && <p className="base-note" title={vault!.invalid.join('\n')}>{vault!.invalid.length} 篇笔记的属性格式有误，已忽略。</p>}
    {Boolean(query.result?.errors.length) && <p className="base-note">{query.result!.errors.length} 个文件因筛选出错未显示：{query.result!.errors[0].message}</p>}
    {!session && !error && !query.error && <div className="hl-chat-loading" role="status"><LoaderCircle size={16} />正在读取笔记…</div>}
    {session && View && <SessionContext.Provider value={session}>
      <Toolbar search={search} onSearch={setSearch} loading={loading} onRefresh={refresh}
        tabs={<ViewTabs base={session.base} view={session.view} editable={editable} configure={configure} onSelect={setViewName} />} />
      <div className="base-body">
        <div className="base-main" data-hidden={record && session.view.openIn === 'full' || undefined}><View key={session.view.name} /></div>
        {record && session.view.openIn === 'center' && <div className="base-modal-scrim" onClick={() => setRecord(undefined)} />}
        {record && <RecordPanel key={record} path={record} onClose={() => setRecord(undefined)} />}
      </div>
    </SessionContext.Provider>}
  </div>
}
