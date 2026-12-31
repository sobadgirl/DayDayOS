/* `.dbase` 的入口：解析配置、持有数据和写操作，把会话交给工具栏与视图。结构见 README.md。 */
import { LoaderCircle, X } from 'lucide-react'
import { memo, useCallback, useContext, useEffect, useMemo, useRef, useState, type ComponentType, type KeyboardEvent } from 'react'
import { parseBase, runQuery, stringifyBase, type Base, type QueryResult } from '@type32/obsidian-bases-parser'
import {
  copyDocToDbTemplate,
  deleteDbTemplate,
  docChildren,
  ensureDbConfig,
  ensureSubfolder,
  listDbTemplates,
  makeDocLink,
  migrateDbTemplates,
  readDbTemplate,
  readViewOrder,
  renameDbTemplate,
  saveDbTemplate,
  saveViewOrder,
  unbindSubfolder,
  updateDbTemplateSchedule,
  type DocTarget,
  type OrderGroup,
} from '../doc-store/service'
import { useTabRetention } from '../file-tabs/tab-retention'
import { RecordPanel } from './components/RecordPanel'
import { TemplateEditor } from './components/TemplateEditor'
import { BaseScope } from './context'
import { duplicateNote, ensureProjectFolders, readNote, renameNote, trashNote, updateProperties, uploadAttachment, createNote, type Changes } from './data/notes'
import { evalFormulaColumn, useDbaseQuery } from './data/query'
import { databaseParent, databasePathInVault } from './data/paths'
import { useVault } from './data/useVault'
import { addVisibleField, ensureViewIds, layoutOf, orderedViews, sortOf, type Change } from './model/config'
import { isInternalFrontmatterKey } from '../doc-properties/split-body'
import { isComputed, readMeta, readSchema, removeField, renameFieldKey as renameSchemaFieldKey, updateOption, writeMeta, writeSources, type DataSources } from './model/schema'
import { reverseChanges, systemValues } from './model/computed'
import { automationChanges } from './model/automations'
import { buildBackendOverlay, derive, expandFilters, queryBase, type FormulaColumnPatch } from './model/derive'
import { collectReferencedDbases, defaultFolderForDb, matchSourcePaths, resolveDbaseRef, resolveSources, type SourceWarning } from './model/sources'
import { newHistory, record as remember, type Step } from './model/history'
import { applyFolderOrder, applyOrder, movedPaths, recordId } from './model/manualOrder'
import { formatRef, parseRef, refName } from './model/refs'
import { linkedRecords } from './model/relations'
import { recordDefaults } from './model/create'
import {
  dueTemplateEntries,
  parseTemplateMarkdown,
  readLegacyTemplates,
  stripLegacyTemplates,
  todayKey,
  type Repeat,
  type TemplateEntry,
} from './model/templates'
import { buildCatalog, labelOf } from './model/properties'
import { SessionContext, type BaseSession } from './session'
import { DatabaseHeader } from './toolbar/DatabaseHeader'
import { FilterChips } from './toolbar/FilterChips'
import { Toolbar } from './toolbar/Toolbar'
import { ViewTabs } from './toolbar/ViewTabs'
import { useBaseWrite } from './useBaseWrite'
import { groupName } from './views/groups'
import { viewComponent } from './views/registry'
import './styles/base.css'
import './styles/notion.css'

type Props = {
  /** 数据库文件的内容和绝对路径。 */
  text: string
  path: string
  onOpenLink?: (path: string, options?: { newTab?: boolean }) => void
  /** 记录弹窗里“打开完整页面”用的整页打开；没给就用 `onOpenLink`。 */
  onExpandLink?: (path: string, options?: { newTab?: boolean }) => void
  /** 保存改过的数据库文件；提供时数据库可编辑（沉浸工作区），否则只读。 */
  onChange?: (text: string) => void
  /** 嵌入时指定打开的视图。 */
  initialView?: string
  /** 当前数据库标签是否处于可见激活态；后台常驻标签传 false 以暂停副作用请求。 */
  active?: boolean
}

const messageOf = (cause: unknown) => cause instanceof Error ? cause.message : String(cause)
const noteTitle = (file: string) => file.split('/').at(-1)!.replace(/\.md$/i, '')
const MANUAL_LAYOUTS = ['table', 'kanban', 'cards', 'list']

const BaseMainView = memo(function BaseMainView({ View, viewKey }: { View: ComponentType; viewKey: string }) {
  return <View key={viewKey} />
})

const BaseChrome = memo(function BaseChrome({
  base,
  view,
  editable,
  locked,
  configure,
  onSelectView,
  search,
  onSearch,
  loading,
  onRefresh,
}: {
  base: Base
  view: NonNullable<Base['views']>[number]
  editable: boolean
  locked: boolean
  configure: (change: Change) => void
  onSelectView: (name: string) => void
  search: string
  onSearch: (value: string) => void
  loading: boolean
  onRefresh: () => void
}) {
  return <>
    <DatabaseHeader />
    <Toolbar search={search} onSearch={onSearch} loading={loading} onRefresh={onRefresh}
      tabs={<ViewTabs base={base} view={view} editable={editable && !locked} locked={editable && locked} configure={configure} onSelect={onSelectView} />} />
    <FilterChips />
  </>
})

export default function BaseView({ text, path, onOpenLink, onExpandLink = onOpenLink, onChange, initialView, active = true }: Props) {
  const scope = useContext(BaseScope)
  const parsed = useMemo(() => parseBase(text), [text])
  const { vault, error, loading, refresh: refreshVault, patch, syncFile, getWriteVersion, syncSeq } = useVault(scope, path, active)
  const [dbRevision, setDbRevision] = useState(0)
  const [dbCache, setDbCache] = useState<{ root: string; rev: number; map: Map<string, { base?: Base; error?: string }> }>(() => ({ root: '', rev: -1, map: new Map() }))
  const [viewName, setViewName] = useState(initialView ?? '')
  const [search, setSearch] = useState('')
  const [record, setRecord] = useState<string>()
  const [notice, setNotice] = useState('')
  const [created, setCreated] = useState<string>()
  const [templates, setTemplates] = useState<TemplateEntry[]>([])
  const [editingTemplate, setEditingTemplate] = useState<string>()
  const docTarget = useMemo(
    () => scope?.projectId ? { projectId: scope.projectId, owner: scope.owner } : null,
    [scope?.projectId, scope?.owner],
  )
  const templatesSupported = Boolean(docTarget)
  const ensuredConfigRel = useRef<string | undefined>(undefined)
  // 只读时对视图的改动（排序等）只留在内存里。
  const [temporary, setTemporary] = useState<{ source: Base; base: Base }>()
  const base = parsed.base && (temporary?.source === parsed.base ? temporary.base : parsed.base)
  const views = base ? orderedViews(base) : []
  const view = views.find(item => item.name === viewName) ?? views[0]
  const editable = Boolean(onChange)
  // 记录和模板有独立的正文、属性与评论草稿，不能只看 .dbase 文件本身是否改动。
  useTabRetention(editable && Boolean((record && vault?.file(record)) || editingTemplate))
  const withWrite = useBaseWrite()
  const useBackendQuery = Boolean(scope?.projectId && base)
  // 公式字段的增/删/改走单列 `/dbase/formula/eval-column`，不写入 queryVersion，避免全量刷新整表或竞态读到旧盘。
  const nonFormulaSchemaSig = useMemo(() => {
    const schema = base ? readSchema(base) ?? [] : []
    return JSON.stringify(schema.filter(item => item.type !== 'formula').map(item => [item.name, item.type, item.options.map(opt => opt.name), item.database ?? '', item.view ?? '']))
  }, [base])
  const writeVersion = getWriteVersion()
  const baseDataVersion = `${dbRevision}:${writeVersion}:${syncSeq}`
  const queryVersion = `${baseDataVersion}:${nonFormulaSchemaSig}`
  const backendQuery = useDbaseQuery(scope, path, active && useBackendQuery, queryVersion, dbRevision > 0 || writeVersion > 0 || syncSeq > 0)
  const refetchBackend = backendQuery.refetch
  const [formulaPatches, setFormulaPatches] = useState<{ version: string; map: Map<string, FormulaColumnPatch> }>(() => ({ version: '', map: new Map() }))
  const formulaInFlightRef = useRef(new Set<string>())
  const baseDataVersionRef = useRef(baseDataVersion)
  baseDataVersionRef.current = baseDataVersion
  const refresh = useCallback(() => {
    setDbRevision(value => value + 1)
    setFormulaPatches({ version: '', map: new Map() })
    formulaInFlightRef.current.clear()
    refreshVault()
    if (scope?.projectId) refetchBackend(true)
  }, [refreshVault, scope?.projectId, refetchBackend])

  const schemaFormulasSig = useMemo(() => {
    const schema = base ? readSchema(base) ?? [] : []
    return JSON.stringify(schema.filter(item => item.type === 'formula').map(item => [item.name, item.formula ?? '']))
  }, [base])

  const currentPatches = formulaPatches.version === baseDataVersion ? formulaPatches.map : undefined
  const backendOverlay = useMemo(
    () => backendQuery.data ? buildBackendOverlay(backendQuery.data, currentPatches) : undefined,
    [backendQuery.data, currentPatches],
  )

  // 检测内存中新增或修改的公式列，仅向后端请求计算该单列，直接增量合入覆盖层。
  useEffect(() => {
    if (!active || !scope?.projectId || !backendQuery.data || !base) return
    const data = backendQuery.data
    const diskExprs = data.formulaExprs ?? {}
    const schemaFormulas = (readSchema(base) ?? []).filter(item => item.type === 'formula')
    const activePatches = formulaPatches.version === baseDataVersion ? formulaPatches.map : new Map<string, FormulaColumnPatch>()
    const pending = schemaFormulas.filter(item => {
      const expr = (item.formula ?? '').trim()
      if (!expr) return false
      const diskExpr = Object.prototype.hasOwnProperty.call(diskExprs, item.name) ? (diskExprs[item.name] ?? '').trim() : undefined
      if (diskExpr !== undefined && diskExpr === expr) return false
      const patched = activePatches.get(item.name)
      if (patched && patched.formula === expr) return false
      const inflightKey = `${baseDataVersion}\n${item.name}\n${expr}`
      return !formulaInFlightRef.current.has(inflightKey)
    })
    if (!pending.length) return
    const rowPaths = data.rows.map(row => row.path)
    const extraComputed: Record<string, Record<string, unknown>> = {}
    if (backendOverlay) {
      for (const [rPath, comp] of backendOverlay.computedByPath) extraComputed[rPath] = comp
    }
    const projectId = scope.projectId
    const owner = scope.owner
    const reqVersion = baseDataVersion
    for (const item of pending) {
      const expr = (item.formula ?? '').trim()
      const inflightKey = `${reqVersion}\n${item.name}\n${expr}`
      formulaInFlightRef.current.add(inflightKey)
      void evalFormulaColumn(projectId, owner, path, {
        field: item.name,
        formula: expr,
        paths: rowPaths,
        extraComputed,
      }).then(res => {
        formulaInFlightRef.current.delete(inflightKey)
        if (baseDataVersionRef.current !== reqVersion) return
        if (res.syntaxError) {
          const errs: Record<string, string> = {}
          for (const rp of rowPaths) errs[rp] = res.syntaxError
          setFormulaPatches(prev => {
            const next = prev.version === reqVersion ? new Map(prev.map) : new Map<string, FormulaColumnPatch>()
            next.set(item.name, { formula: expr, values: {}, errors: errs })
            return { version: reqVersion, map: next }
          })
          return
        }
        setFormulaPatches(prev => {
          const next = prev.version === reqVersion ? new Map(prev.map) : new Map<string, FormulaColumnPatch>()
          next.set(item.name, { formula: expr, values: res.values ?? {}, errors: res.errors ?? {} })
          return { version: reqVersion, map: next }
        })
      }).catch(cause => {
        formulaInFlightRef.current.delete(inflightKey)
        if (baseDataVersionRef.current !== reqVersion) return
        setNotice(messageOf(cause))
      })
    }
  }, [active, scope?.projectId, scope?.owner, path, base, schemaFormulasSig, backendQuery.data, baseDataVersion, formulaPatches, backendOverlay])
  const dataWarnings = useMemo(() => {
    if (!backendOverlay || !base) return []
    const formulaNames = new Set((readSchema(base) ?? []).filter(item => item.type === 'formula').map(item => item.name))
    return backendOverlay.fieldErrors.filter(item => item.field !== '__schema__' && !formulaNames.has(item.field))
  }, [backendOverlay, base])
  const blockedByBackend = useBackendQuery && !backendOverlay
  const thisPath = vault ? databasePathInVault(vault, path) : ''
  const defaultSourceFolder = thisPath ? defaultFolderForDb(thisPath) : ''
  const currentDbMap = vault && dbCache.root === vault.root ? dbCache.map : new Map<string, { base?: Base; error?: string }>()
  const referencedDbPaths = useMemo(
    () => {
      if (!base || !vault) return []
      const lookup = (rel: string) => rel === thisPath ? { base } : currentDbMap.get(rel)
      const paths = new Set(collectReferencedDbases(base, thisPath, vault, lookup))
      for (const field of readSchema(base) ?? []) {
        if (field.type !== 'relation' || !field.database) continue
        const target = resolveDbaseRef(field.database, thisPath, vault)
        if (!target || target === thisPath) continue
        paths.add(target)
        const loaded = currentDbMap.get(target)
        if (loaded?.base) {
          for (const sub of collectReferencedDbases(loaded.base, target, vault, lookup)) {
            if (sub !== thisPath) paths.add(sub)
          }
        }
      }
      return [...paths].sort((a, b) => a.localeCompare(b))
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [base, thisPath, vault, dbCache],
  )
  const referencedKey = referencedDbPaths.join('\n')
  useEffect(() => {
    if (!active || !vault || !scope?.owner || !referencedKey) return
    const targets = referencedKey.split('\n').filter(Boolean)
    const stale = dbCache.root !== vault.root || dbCache.rev !== dbRevision
    const toFetch = stale ? targets : targets.filter(rel => !dbCache.map.has(rel))
    if (!toFetch.length) return
    let canceled = false
    void Promise.all(toFetch.map(async rel => {
      try {
        const text = await readNote(scope.owner, `${vault.root}/${rel}`)
        if (text === null) return [rel, { error: '文件不存在' }] as const
        const sub = parseBase(text)
        return [rel, sub.base ? { base: sub.base } : { error: sub.error ?? '解析失败' }] as const
      } catch (cause) {
        return [rel, { error: messageOf(cause) }] as const
      }
    })).then(entries => {
      if (canceled) return
      setDbCache(prev => {
        const map = prev.root === vault.root && prev.rev === dbRevision ? new Map(prev.map) : new Map<string, { base?: Base; error?: string }>()
        for (const [rel, value] of entries) map.set(rel, value)
        return { root: vault.root, rev: dbRevision, map }
      })
    })
    return () => { canceled = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, vault?.root, scope?.owner, referencedKey, dbRevision])

  const derived = useMemo(
    () => base && vault && !blockedByBackend ? derive(base, vault, view, new Date(), backendOverlay) : undefined,
    [base, view, vault, blockedByBackend, backendOverlay],
  )
  const resolvedSources = useMemo(
    () => base && vault ? resolveSources(base, thisPath, vault, rel => dbCache.root === vault.root ? dbCache.map.get(rel) : undefined) : undefined,
    [base, thisPath, vault, dbCache],
  )
  const sourceMatched = useMemo(
    () => resolvedSources?.configured && derived ? matchSourcePaths(resolvedSources, derived.vault, new Date(), thisPath, expandFilters) : undefined,
    [resolvedSources, derived, thisPath],
  )
  const sourceFolders = useMemo(
    () => resolvedSources?.configured ? resolvedSources.folders : (defaultSourceFolder ? [defaultSourceFolder] : []),
    [resolvedSources, defaultSourceFolder],
  )
  const sourceWarnings = useMemo<SourceWarning[]>(
    () => [...resolvedSources?.warnings ?? [], ...sourceMatched?.warnings ?? []],
    [resolvedSources, sourceMatched],
  )
  const catalog = useMemo(() => base && derived ? buildCatalog(base, derived.vault, scope?.people) : undefined, [base, derived, scope?.people])

  const queried = useMemo((): { result?: QueryResult; error: string } => {
    if (!base || !view || !derived) return { error: '' }
    if (!thisPath) return { error: '找不到这个数据库所在的文件夹，请从文件列表重新打开。' }
    try {
      const queryPaths = sourceMatched ? sourceMatched.paths : derived.vault.paths
      return { result: runQuery(queryBase(base, view.name, new Date(), Boolean(sourceMatched)), view.name, { host: derived.vault.host, paths: queryPaths, now: Date.now(), thisPath, search }), error: '' }
    } catch (cause) {
      return { error: messageOf(cause) }
    }
  }, [base, view, derived, sourceMatched, thisPath, search])

  // 手动排序：没有按属性排序的表格、看板、画廊、列表。
  const manualKey = scope?.projectId && view && typeof view.id === 'string' && !sortOf(view).length && MANUAL_LAYOUTS.includes(layoutOf(view)) ? view.id : undefined
  const [order, setOrderState] = useState<{ view?: string; groups: OrderGroup[] }>({ groups: [] })
  useEffect(() => {
    if (!active || !manualKey || !scope?.projectId) return
    const controller = new AbortController()
    void readViewOrder({ projectId: scope.projectId, owner: scope.owner }, path, manualKey, [], controller.signal)
      .then(reply => setOrderState({ view: manualKey, groups: reply.groups }))
      .catch(cause => { if (!controller.signal.aborted) setNotice(messageOf(cause)) })
    return () => controller.abort()
  }, [active, manualKey, scope?.projectId, scope?.owner, path])

  const groupLabel = base && view?.groupBy ? labelOf(base, view.groupBy.property) : ''
  // 视图没设排序、也没手动排过时，按数据库所在文件夹保存的顺序。
  const [folderOrder, setFolderOrder] = useState<string[]>([])
  const followFolder = Boolean(scope?.projectId && view && !sortOf(view).length && MANUAL_LAYOUTS.includes(layoutOf(view)))
  useEffect(() => {
    if (!active || !followFolder || !scope?.projectId) return
    const controller = new AbortController()
    void docChildren({ projectId: scope.projectId, owner: scope.owner }, databaseParent(path), controller.signal)
      .then(reply => setFolderOrder(reply.order ?? []), () => setFolderOrder([]))
    return () => controller.abort()
  }, [active, followFolder, scope?.projectId, scope?.owner, path])
  const result = useMemo(() => {
    if (!queried.result || !derived || !followFolder) return queried.result
    const saved = manualKey && order.view === manualKey ? order.groups : []
    return saved.length
      ? applyOrder(queried.result, saved, derived.vault, group => view?.groupBy ? groupName(group.key, groupLabel) : '')
      : applyFolderOrder(queried.result, folderOrder, derived.vault)
  }, [queried.result, derived, followFolder, manualKey, order, folderOrder, view, groupLabel])
  const meta = base ? readMeta(base) : {}
  const locked = Boolean(meta.locked)

  const latest = useRef(base)
  latest.current = base
  const apply = useCallback((change: Change, force = false) => {
    if (!latest.current || !parsed.base) return
    if (!force && readMeta(latest.current).locked && onChange) { setNotice('数据库已锁定。要改字段或视图，先在“设置”里解锁。'); return }
    try {
      const updated = ensureViewIds(change(latest.current))
      const raw = updated as Base & { config?: string }
      const next = ensuredConfigRel.current && !raw.config ? { ...updated, config: ensuredConfigRel.current } as Base : updated
      latest.current = next
      if (onChange) onChange(stringifyBase(next))
      else setTemporary({ source: parsed.base, base: next })
    } catch (cause) {
      setNotice(messageOf(cause))
    }
  }, [parsed.base, onChange])
  const configure = useCallback((change: Change) => apply(change), [apply])

  const reloadTemplates = useCallback(async (signal?: AbortSignal) => {
    if (!docTarget) { setTemplates([]); return [] as TemplateEntry[] }
    const reply = await listDbTemplates(docTarget, path, signal)
    if (!signal?.aborted) setTemplates(reply.templates)
    return reply.templates
  }, [docTarget, path])

  // 打开项目内 `.dbase` 时：只校验当前数据库旁 `.<stem>_dbase_config/`（O(1)），不随父组件重渲染或 onChange 引用变化重复触发。
  const ensuredKeys = useRef(new Set<string>())
  const templatesLoadedKeys = useRef(new Set<string>())
  const prevConfigKey = useRef<string | undefined>(undefined)
  const migratedLegacy = useRef(new Set<string>())
  const applyRef = useRef(apply)
  applyRef.current = apply
  const reloadTemplatesRef = useRef(reloadTemplates)
  reloadTemplatesRef.current = reloadTemplates
  const projectId = docTarget?.projectId
  const owner = docTarget?.owner
  useEffect(() => {
    if (!projectId || !owner) {
      ensuredConfigRel.current = undefined
      prevConfigKey.current = undefined
      setTemplates([])
      return
    }
    const key = `${projectId}:${owner}:${path}`
    if (prevConfigKey.current !== key) {
      prevConfigKey.current = key
      ensuredConfigRel.current = undefined
    }
    if (!active) return
    const target: DocTarget = { projectId, owner }
    const controller = new AbortController()
    const run = async () => {
      try {
        if (editable && !ensuredKeys.current.has(key)) {
          const ensured = await ensureDbConfig(target, path, controller.signal)
          if (controller.signal.aborted) return
          ensuredKeys.current.add(key)
          ensuredConfigRel.current = ensured.configRel
          if (ensured.warning) setNotice(ensured.warning)
        }
        if (editable && latest.current && !migratedLegacy.current.has(key)) {
          const legacy = readLegacyTemplates(latest.current)
          if (legacy.length) {
            migratedLegacy.current.add(key)
            await withWrite(() => migrateDbTemplates(target, path, legacy))
            if (!controller.signal.aborted) applyRef.current(stripLegacyTemplates, true)
          }
        }
        if (!controller.signal.aborted && !templatesLoadedKeys.current.has(key)) {
          await reloadTemplatesRef.current(controller.signal)
          if (!controller.signal.aborted) templatesLoadedKeys.current.add(key)
        }
      } catch (cause) {
        if (!controller.signal.aborted && editable) setNotice(messageOf(cause))
      }
    }
    void run()
    return () => controller.abort()
  }, [active, projectId, owner, path, editable, withWrite])

  // 手写或旧的 `.dbase` 视图缺编号时补上，手动排序要用。
  const unnumbered = Boolean(onChange) && Boolean(base?.views?.some(item => typeof item.id !== 'string'))
  useEffect(() => { if (active && unnumbered) apply(value => value, true) }, [active, unnumbered, apply])

  // 新建的记录不满足筛选时说明一下，否则看起来像没建成。
  useEffect(() => {
    if (!created || !result || !vault?.file(created)) return
    if (!result.rows.some(row => row.path === created)) setNotice(`已创建“${noteTitle(created)}”，但它不符合当前视图的筛选条件。`)
    setCreated(undefined)
  }, [created, result, vault])

  const history = useRef(newHistory())
  /** 这次打开期间刚补上、清单里还没读到的编号。 */
  const ids = useRef(new Map<string, string>())
  const [steps, setSteps] = useState(0)

  const session = useMemo((): BaseSession | null => {
    if (!base || !view || !vault || !derived || !catalog || !result || !scope) return null
    const absolute = (relative: string) => `${vault.root}/${relative}`
    const run = async (task: () => Promise<void>) => {
      setNotice('')
      try { await withWrite(task) } catch (cause) { setNotice(messageOf(cause)); refresh() }
    }
    const recordPaths = () => runQuery(
      queryBase({ ...base, views: [{ type: 'table', name: 'all' }] }, 'all', new Date(), Boolean(sourceMatched)),
      'all',
      { host: derived.vault.host, paths: sourceMatched ? sourceMatched.paths : vault.paths, now: Date.now(), thisPath },
    ).rows.map(row => row.path).filter(file => file.toLowerCase().endsWith('.md'))
    // `.dbase` 的关联写成 `[显示内容](路径 "id:编号")`；目标还没有编号时请插件补上。
    const idOf = async (target: string) => {
      const known = vault.file(target)?.values._id ?? ids.current.get(target)
      if (typeof known === 'string' && known) return known
      if (!scope.projectId) return undefined
      const id = parseRef(await makeDocLink({ projectId: scope.projectId, owner: scope.owner }, path, absolute(target)))?.id
      if (id) ids.current.set(target, id)
      return id
    }
    /** `from` 这篇笔记的 `key` 属性要写成什么；`current` 是它现在的值，指向没变的原写法照留。 */
    const relationValue = async (from: string, key: string, value: unknown, current?: unknown) => {
      if (value === undefined || catalog.kind(key) !== 'relation') return value
      const olds: unknown[] = [current].flat()
      const one = async (item: unknown) => {
        const target = vault.resolveRef(item, from)
        if (!target) return item
        const old = olds.find(other => vault.resolveRef(other, from) === target)
        const before = parseRef(old)
        if (old !== undefined && before?.id && formatRef(target, from, before.id, before.label ?? '') === old) return old
        const written = before?.kind === 'markdown' ? before : parseRef(item)
        const label = written?.kind === 'markdown' ? refName(written, target) : noteTitle(target)
        return formatRef(target, from, await idOf(target), label)
      }
      if (!Array.isArray(value)) return one(value)
      // 一个一个来：补编号会改目标文件，不并发。
      const items: unknown[] = []
      for (const item of value) items.push(await one(item))
      return items
    }
    const relationValues = async (from: string, changes: Changes, current: Changes = {}) => {
      const out: Changes = {}
      for (const [key, value] of Object.entries(changes)) out[key] = await relationValue(from, key, value, current[key])
      return out
    }
    // 同一轮里连续写同一篇笔记时，撤销要拿到写之前的值。
    const written = new Map<string, Changes>()
    const writeOne = async (file: string, requested: Changes, log: Step[]) => {
      const values = written.get(file) ?? vault.file(file)?.values ?? {}
      const changes = await relationValues(file, requested, values)
      const before = Object.fromEntries(Object.keys(changes).map(key => [key, values[key]]))
      const frontmatter = await updateProperties(scope.owner, absolute(file), changes)
      written.set(file, { ...values, ...changes })
      log.push({ path: file, before, after: changes })
      patch(files => files.map(item => item.path === file ? { ...item, frontmatter, mtime: Date.now() } : item))
    }
    // 双向关联：写完自己再同步对方的反向字段。
    const writeSynced = async (file: string, changes: Changes, log: Step[]) => {
      const synced = Object.entries(changes).flatMap(([key, value]) => {
        const field = catalog.field(key)
        if (field?.type !== 'relation' || !field.reverse) return []
        const before = linkedRecords(vault, file, key)
        const after = (Array.isArray(value) ? value : value ? [value] : []).flatMap(link => vault.resolveRef(link, file) ?? [])
        return reverseChanges(vault, file, field, before, after)
      })
      await writeOne(file, changes, log)
      for (const other of synced) await writeOne(other.path, other.changes, log)
    }
    // 用户的一次修改：连同它触发的自动化，算作可撤销的一步。
    const writeProperties = async (file: string, requested: Changes) => {
      // 算出来的属性（公式、创建时间等）永远不写进笔记。
      const changes = Object.fromEntries(Object.entries(requested).filter(([key]) => key !== '_id' && !isComputed(catalog.kind(key)))) as Changes
      if (!Object.keys(changes).length) return
      const log: Step[] = []
      try {
        await writeSynced(file, changes, log)
        const automatic = automationChanges(base, { on: 'change', changes }, catalog.field)
        if (automatic) await writeSynced(file, automatic, log)
      } finally {
        remember(history.current, log)
        setSteps(value => value + 1)
      }
    }
    const replay = async (from: 'undo' | 'redo') => {
      const entry = history.current[from].pop()
      if (!entry) return
      const ordered = from === 'undo' ? [...entry].reverse() : entry
      for (const step of ordered) {
        const frontmatter = await updateProperties(scope.owner, absolute(step.path), from === 'undo' ? step.before : step.after)
        patch(files => files.map(item => item.path === step.path ? { ...item, frontmatter, mtime: Date.now() } : item))
      }
      history.current[from === 'undo' ? 'redo' : 'undo'].push(entry)
      setSteps(value => value + 1)
    }
    const createRecord = async (changes: Changes | undefined, template: Parameters<BaseSession['create']>[1], title: string | undefined, body?: string, chosenFolder?: string) => {
      const configured = Boolean(resolvedSources?.configured)
      const defaultFolder = configured ? (resolvedSources?.folders[0] ?? defaultSourceFolder) : defaultSourceFolder
      const defaults = recordDefaults(base, view, catalog, defaultFolder)
      const targetFolder = chosenFolder !== undefined
        ? chosenFolder.trim().replace(/^\/+|\/+$/g, '')
        : configured ? defaultFolder : defaults.folder
      const system = systemValues(readSchema(base) ?? [], vault, recordPaths())
      const merged = { ...template?.properties, ...defaults.changes, ...automationChanges(base, { on: 'create' }, catalog.field), ...changes, ...system }
      for (const key of Object.keys(merged)) if (key === '_id' || isComputed(catalog.kind(key))) delete merged[key]
      const defaultName = title || '未命名'
      // 相对路径按新记录的位置写；占位名不会和已有文件夹重合。
      const home = [targetFolder, '~新记录~'].filter(Boolean).join('/')
      const properties = await relationValues(`${home}.md`, merged)
      if (scope.projectId && targetFolder) {
        if (!configured && targetFolder === defaultSourceFolder) {
          try {
            await ensureSubfolder({ projectId: scope.projectId, owner: scope.owner }, path)
          } catch (cause) {
            // 同名文件夹已属于其他文档时不再强行绑定，但仍确保目录存在。
            if (!(cause instanceof Error) || !cause.message.includes('属于另一篇文档')) throw cause
          }
        } else {
          await ensureProjectFolders(scope.projectId, scope.owner, vault.root, targetFolder)
        }
      }
      const note = await createNote(scope.owner, targetFolder ? absolute(targetFolder) : vault.root, defaultName, properties, body ?? template?.body)
      const relative = note.path.slice(vault.root.length + 1)
      const now = Date.now()
      patch(files => [...files, { path: relative, size: 0, ctime: now, mtime: now, frontmatter: note.frontmatter }])
      return relative
    }
    const reorder = async (moved: string, before: string | null, group: string) => {
      if (!manualKey || !scope.projectId) return
      const target = { projectId: scope.projectId, owner: scope.owner }
      const groups = result.groups.map(item => ({ name: view.groupBy ? groupName(item.key, labelOf(base, view.groupBy.property)) : '', paths: item.rows.map(row => row.path) }))
      if (!groups.some(item => item.name === group)) groups.push({ name: group, paths: [] })
      for (const item of groups) item.paths = item.name === group ? movedPaths(item.paths, moved, before) : item.paths.filter(file => file !== moved)
      // 还没有编号的记录先让插件补上。
      const missing = groups.flatMap(item => item.paths).filter(file => !recordId(derived.vault, file))
      const ids = missing.length ? (await readViewOrder(target, path, manualKey, missing.map(absolute))).ids : {}
      const next = groups.map(item => ({ 组: item.name, 顺序: item.paths.flatMap(file => recordId(derived.vault, file) ?? ids[absolute(file)] ?? []) }))
      setOrderState({ view: manualKey, groups: next })
      await saveViewOrder(target, path, manualKey, next)
      if (missing.length) refresh()
    }
    return {
      base, dbPath: thisPath, view, vault: derived.vault, catalog, errors: derived.errors, owner: scope.owner, editable, movable: editable && Boolean(scope.projectId), configure, recordPaths,
      result,
      locked,
      setMeta: change => apply(writeMeta(change), true),
      defaultSourceFolder,
      sourceFolders,
      sourceWarnings,
      sourceOf: file => sourceMatched?.byPath.get(file),
      setSources: editable ? (next: DataSources | undefined) => withWrite(async () => {
        apply(writeSources(next))
        if (next?.length && scope.projectId) await unbindSubfolder({ projectId: scope.projectId, owner: scope.owner }, path).catch(() => undefined)
      }) : undefined,
      getCachedDb: rel => rel === thisPath ? { base } : (dbCache.root === vault.root ? dbCache.map.get(rel) : undefined),
      reorder: manualKey && editable ? (moved, before, group) => run(() => reorder(moved, before, group)) : undefined,
      canUndo: history.current.undo.length > 0,
      canRedo: history.current.redo.length > 0,
      undo: () => run(() => replay('undo')),
      redo: () => run(() => replay('redo')),
      importRecords: async rows => {
        let done = 0
        await run(async () => {
          for (const row of rows) {
            await createRecord(row.changes, undefined, row.title, row.body)
            done++
          }
        })
        if (done < rows.length) setNotice(current => `导入了 ${done} / ${rows.length} 条后停止。${current}`)
        return done
      },
      addField: (name, type, insertAt) => configure(addVisibleField(view.name, name, type, catalog.defined ? [] : catalog.keys.map(key => ({ name: key, type: catalog.kind(key) })), insertAt)),
      renameOption: (field, from, to) => run(async () => {
        if (locked) { configure(value => value); return }
        const affected = recordPaths().flatMap(file => {
          const value = vault.file(file)?.values[field]
          if (value === from) return [{ file, value: to as unknown }]
          return Array.isArray(value) && value.includes(from) ? [{ file, value: value.map(item => item === from ? to : item) as unknown }] : []
        })
        configure(updateOption(field, from, { name: to }))
        let failed = 0
        for (const item of affected) await writeSynced(item.file, { [field]: item.value }, []).catch(() => failed++)
        if (failed) setNotice(`选项已改名，但有 ${failed} 条记录没有更新。`)
      }),
      renameFieldKey: (from, to) => withWrite(async () => {
        if (locked || !editable) return { updated: 0, skipped: 0, failed: 0 }
        const cleanFrom = from.trim()
        const cleanTo = to.trim()
        if (!cleanFrom || !cleanTo || cleanFrom === cleanTo) return { updated: 0, skipped: 0, failed: 0 }
        const filtered = result.rows.map(row => row.path).filter(file => file.toLowerCase().endsWith('.md'))
        let updated = 0
        let skipped = 0
        let failed = 0
        const patches = new Map<string, string | null>()
        for (const file of filtered) {
          const values = vault.file(file)?.values ?? {}
          if (!Object.hasOwn(values, cleanFrom) || Object.hasOwn(values, cleanTo)) {
            skipped++
            continue
          }
          try {
            const frontmatter = await updateProperties(scope.owner, absolute(file), { [cleanFrom]: undefined, [cleanTo]: values[cleanFrom] })
            patches.set(file, frontmatter)
            updated++
          } catch {
            failed++
          }
        }
        if (patches.size) {
          const now = Date.now()
          patch(files => files.map(item => patches.has(item.path) ? { ...item, frontmatter: patches.get(item.path)!, mtime: now } : item))
        }
        configure(renameSchemaFieldKey(cleanFrom, cleanTo))
        setNotice(`已批量改名「${cleanFrom} → ${cleanTo}」：更新 ${updated} 篇，跳过 ${skipped} 篇${failed ? `，失败 ${failed} 篇` : ''}（仅作用于当前筛选记录与当前数据库）。`)
        return { updated, skipped, failed }
      }),
      deleteField: (name, removeFromDocs) => withWrite(async () => {
        if (locked || !editable) return { removed: 0, skipped: 0, failed: 0 }
        if (!removeFromDocs || isComputed(catalog.kind(name)) || isInternalFrontmatterKey(name)) {
          configure(removeField(name))
          return { removed: 0, skipped: 0, failed: 0 }
        }
        const docs = recordPaths()
        let removed = 0
        let skipped = 0
        let failed = 0
        const patches = new Map<string, string | null>()
        for (const file of docs) {
          const values = vault.file(file)?.values ?? {}
          if (!Object.hasOwn(values, name)) {
            skipped++
            continue
          }
          try {
            const frontmatter = await updateProperties(scope.owner, absolute(file), { [name]: undefined })
            patches.set(file, frontmatter)
            removed++
          } catch {
            failed++
          }
        }
        if (patches.size) {
          const now = Date.now()
          patch(files => files.map(item => patches.has(item.path) ? { ...item, frontmatter: patches.get(item.path)!, mtime: now } : item))
        }
        configure(removeField(name))
        setNotice(`已删除字段「${name}」：同步移除 ${removed} 篇文档中的属性，跳过 ${skipped} 篇${failed ? `，失败 ${failed} 篇` : ''}（仅作用于本数据库记录）。`)
        return { removed, skipped, failed }
      }),
      update: (file, changes: Changes) => run(() => writeProperties(file, changes)),
      syncFrontmatter: syncFile,
      getWriteVersion,
      create: (changes, template, title, targetFolder) => run(async () => {
        const relative = await createRecord(changes, template, title, undefined, targetFolder)
        setCreated(relative)
        if (!title) setRecord(relative)
      }),
      templates,
      templatesSupported,
      createFromTemplate: name => run(async () => {
        if (!docTarget) throw new Error('非项目目录暂不支持模板。')
        const detail = await readDbTemplate(docTarget, path, name)
        const parsedTemplate = parseTemplateMarkdown(detail.content)
        const relative = await createRecord(undefined, { name, ...parsedTemplate }, undefined)
        setCreated(relative)
        setRecord(relative)
      }),
      createTemplate: name => withWrite(async () => {
        if (!docTarget) throw new Error('非项目目录暂不支持模板。')
        const saved = await saveDbTemplate(docTarget, path, name, '', true)
        await reloadTemplates()
        setEditingTemplate(saved.name)
      }),
      openTemplateEditor: name => { setEditingTemplate(name) },
      saveRecordAsTemplate: (recordPath, name) => withWrite(async () => {
        if (!docTarget) throw new Error('非项目目录暂不支持模板。')
        await copyDocToDbTemplate(docTarget, path, absolute(recordPath), name, true)
        await reloadTemplates()
      }),
      renameTemplate: (name, newName) => withWrite(async () => {
        if (!docTarget) throw new Error('非项目目录暂不支持模板。')
        await renameDbTemplate(docTarget, path, name, newName)
        await reloadTemplates()
      }),
      setTemplateRepeat: (name, repeat) => withWrite(async () => {
        if (!docTarget) throw new Error('非项目目录暂不支持模板。')
        try {
          await updateDbTemplateSchedule(docTarget, path, name, repeat ? { repeat } : { clearRepeat: true })
          await reloadTemplates()
        } catch (cause) {
          setNotice(messageOf(cause))
        }
      }),
      removeTemplate: name => withWrite(async () => {
        if (!docTarget) throw new Error('非项目目录暂不支持模板。')
        try {
          await deleteDbTemplate(docTarget, path, name)
          setEditingTemplate(current => current === name ? undefined : current)
          await reloadTemplates()
        } catch (cause) {
          setNotice(messageOf(cause))
        }
      }),
      moveToSource: (file, targetFolder) => run(async () => {
        if (!scope.projectId) throw new Error('非项目目录里暂不支持切换数据源。')
        const cleanTarget = targetFolder.trim().replace(/^\/+|\/+$/g, '')
        const fileName = file.slice(file.lastIndexOf('/') + 1)
        const target = cleanTarget ? `${cleanTarget}/${fileName}` : fileName
        if (target === file) return
        if (cleanTarget) await ensureProjectFolders(scope.projectId, scope.owner, vault.root, cleanTarget)
        const warning = await renameNote({ projectId: scope.projectId, owner: scope.owner }, absolute(file), absolute(target))
        const oldBundle = file.replace(/\.md$/i, '')
        const newBundle = target.replace(/\.md$/i, '')
        patch(files => files.map(item => {
          if (item.path === file) return { ...item, path: target }
          if (item.path.startsWith(`${oldBundle}/`)) return { ...item, path: `${newBundle}${item.path.slice(oldBundle.length)}` }
          return item
        }))
        setRecord(current => current === file ? target : current)
        history.current = newHistory()
        setNotice(warning)
      }),
      rename: (file, name) => run(async () => {
        if (!scope.projectId) throw new Error('非项目目录里暂不支持改名。')
        const target = `${file.slice(0, file.lastIndexOf('/') + 1)}${name}.md`
        const warning = await renameNote({ projectId: scope.projectId, owner: scope.owner }, absolute(file), absolute(target))
        patch(files => files.map(item => item.path === file ? { ...item, path: target } : item))
        setRecord(current => current === file ? target : current)
        history.current = newHistory()
        setNotice(warning)
      }),
      upload: (_recordPath, file) => withWrite(async () => {
        const target = await uploadAttachment(`${vault.root}/附件`, file)
        const relative = target.slice(vault.root.length + 1)
        const now = Date.now()
        patch(files => [...files, { path: relative, size: file.size, ctime: now, mtime: now }])
        return `[[${relative}|${relative.split('/').at(-1)}]]`
      }),
      duplicate: file => run(async () => {
        const note = await duplicateNote(scope.owner, absolute(file))
        const relative = note.path.slice(vault.root.length + 1)
        const now = Date.now()
        patch(files => [...files, { ...vault.file(file)!, path: relative, ctime: now, mtime: now, frontmatter: note.frontmatter }])
        setRecord(relative)
      }),
      trash: file => run(async () => {
        if (!scope.projectId) throw new Error('非项目目录里暂不支持删除。')
        history.current = newHistory()
        await trashNote({ projectId: scope.projectId, owner: scope.owner }, absolute(file))
        patch(files => files.filter(item => item.path !== file))
        setRecord(current => current === file ? undefined : current)
      }),
      openRecord: setRecord,
      openFile: (relative, options) => { if (options?.newTab) { setRecord(undefined); onOpenLink?.(absolute(relative), options) } else onOpenLink?.(absolute(relative)) },
      recordName: noteTitle,
    }
    // `steps` 变化时刷新撤销、重做按钮的可用状态。
  }, [base, view, vault, derived, dbCache, resolvedSources, sourceMatched, sourceFolders, sourceWarnings, defaultSourceFolder, catalog, result, scope, docTarget, templates, templatesSupported, editable, locked, manualKey, order, apply, configure, patch, syncFile, getWriteVersion, refresh, reloadTemplates, path, thisPath, onOpenLink, steps, withWrite])

  // 重复模板：可编辑地打开数据库时检查 `templates.json`，生成到期的那一条。没有后台定时器。
  const repeated = useRef(new Set<string>())
  useEffect(() => {
    if (!active || !session?.editable || !docTarget || !templates.length) return
    const now = new Date()
    const today = todayKey(now)
    for (const entry of dueTemplateEntries(templates, now)) {
      if (repeated.current.has(entry.name)) continue
      repeated.current.add(entry.name)
      void withWrite(async () => {
        try {
          await updateDbTemplateSchedule(docTarget, path, entry.name, { last: today })
          const detail = await readDbTemplate(docTarget, path, entry.name)
          const parsedTemplate = parseTemplateMarkdown(detail.content)
          await reloadTemplates()
          await session.create(undefined, { name: entry.name, ...parsedTemplate }, `${entry.name} ${today}`)
        } catch (cause) {
          setNotice(messageOf(cause))
        }
      })
    }
  }, [active, session, docTarget, templates, path, reloadTemplates, withWrite])

  const closeRecord = useCallback(() => setRecord(undefined), [])
  const expandRecord = useCallback((options?: { newTab?: boolean }) => {
    if (!record || !session) return
    const target = `${session.vault.root}/${record}`
    if (options?.newTab) onExpandLink?.(target, options); else onExpandLink?.(target)
  }, [record, session, onExpandLink])

  if (!scope?.projectId && !scope?.root) return <p className="base-empty">这里读不到所在目录，可以切到“源码”查看内容。</p>
  if (!base) return <p className="base-empty" role="alert">无法解析这个数据库文件：{parsed.error}</p>
  const View = view && viewComponent(view)
  const shortcut = (event: KeyboardEvent) => {
    if (!(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== 'z' || !session?.editable) return
    if ((event.target as HTMLElement).closest('input, textarea, select, [contenteditable="true"], .cm-editor')) return
    event.preventDefault()
    void (event.shiftKey ? session.redo() : session.undo())
  }
  return <div className="base-view" onKeyDown={shortcut}>
    {error && <div className="hl-chat-error" role="alert"><span>{error}</span><button type="button" onClick={refresh}>重试</button></div>}
    {useBackendQuery && backendQuery.error && <div className="hl-chat-error" role="alert"><span>{backendQuery.error}</span><button type="button" onClick={refresh}>重试</button></div>}
    {queried.error && <p className="base-note" role="alert">查询出错：{queried.error}</p>}
    {notice && <div className="base-notice" role="alert"><span>{notice}</span><button type="button" className="base-icon-button" aria-label="关闭提示" onClick={() => setNotice('')}><X size={13} /></button></div>}
    {vault?.truncated && <p className="base-note">项目文件太多，只查询了其中 {vault.paths.length} 个（本文件夹和笔记优先）。</p>}
    {!scope.projectId && <p className="base-note">非项目目录：逐个读取笔记（最多 500 篇），没有文件时间，不能改名和删除记录。</p>}
    {Boolean(vault?.unread) && <p className="base-note">{vault!.unread} 篇笔记太大或不是 UTF-8，属性和标签没有读取。</p>}
    {Boolean(vault?.invalid.length) && <p className="base-note" title={vault!.invalid.join('\n')}>{vault!.invalid.length} 篇笔记的属性格式有误，已忽略。</p>}
    {Boolean(dataWarnings.length) && <p className="base-note" title={dataWarnings.map(item => `${item.path} · ${item.field}: ${item.reason} (原始值: ${JSON.stringify(item.raw)})`).join('\n')}>{dataWarnings.length} 项数据校验警告（原始文件未改动，悬停查看详情）。</p>}
    {Boolean(sourceWarnings.length) && sourceWarnings.map((item, index) => <p key={`${item.reason}-${item.entry}-${index}`} className="base-note" role="alert">{item.message}</p>)}
    {Boolean(result?.errors.length) && <p className="base-note">{result!.errors.length} 个文件因筛选出错未显示：{result!.errors[0].message}</p>}
    {!session && !error && !(useBackendQuery && backendQuery.error) && !queried.error && <div className="hl-chat-loading" role="status"><LoaderCircle size={16} />正在读取笔记…</div>}
    {session && View && <SessionContext.Provider value={session}>
      <BaseChrome base={session.base} view={session.view} editable={editable} locked={locked} configure={configure} onSelectView={setViewName}
        search={search} onSearch={setSearch} loading={loading || backendQuery.loading} onRefresh={refresh} />
      <div className="base-body">
        <div className="base-main" tabIndex={-1} data-hidden={record && session.view.openIn === 'full' || undefined}><BaseMainView View={View} viewKey={session.view.name} /></div>
        {record && <RecordPanel key={record} path={record} active={active} onClose={closeRecord} onExpand={expandRecord} />}
        {editingTemplate && docTarget && (
          <TemplateEditor
            key={editingTemplate}
            name={editingTemplate}
            active={active}
            target={docTarget}
            dbPath={path}
            onClose={() => setEditingTemplate(undefined)}
            onRenamed={setEditingTemplate}
          />
        )}
      </div>
    </SessionContext.Provider>}
  </div>
}
