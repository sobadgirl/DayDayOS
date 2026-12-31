/* 记录页：默认居中弹窗（对应 Notion 的 center peek），视图也可以改成侧栏或整页。 */
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Copy,
  Fingerprint,
  List,
  Maximize2,
  Plus,
  Trash2,
  X,
} from 'lucide-react'
import { useEffect, useMemo, useRef, useState, useCallback, useContext } from 'react'
import { modifiedClick, PopupLayer } from '../../peek/popup-layer'
import { relativeToVault } from '../data/paths'
import { RowScope } from '@type32/obsidian-bases-parser'
import { ProjectFileEditorState } from '../../../components/file-editor-state'
import { createStatusChannel, PanelStatus } from '../../../components/EmbeddedStatus'
import { LiveFileSession } from '../../../components/LiveFileSession'
import { resolvePropertyRefPath } from '../../../components/markdown-link-target'
import { MarkdownPropertiesPanel } from '../../../components/MarkdownPropertiesPanel'
import { useLinkRepair } from '../../file-links/BrokenLink'
import { isInternalFrontmatterKey } from '../../doc-properties/split-body'
import { httpStatusOf } from '../../live-file/sync-engine'
import { PeekModal } from '../../peek/PeekModal'
import { PeekPathLabel } from '../../peek/PeekPathLabel'
import { bodyChannel } from '../data/notes'
import { isEmptyValue, labelOf } from '../model/properties'
import { BASE_RESERVED_KEYS, inferFieldType } from '../model/schema'
import { NewField } from '../fields/NewField'
import { useBase } from '../session'
import { useBaseWrite } from '../useBaseWrite'
import { Popover } from './Popover'
import { propertyIcon } from './fieldIcons'
import { Comments } from './Comments'
import { RecordCover, RecordLookActions } from './RecordLook'
import { PropertyCell, RecordTitle } from './PropertyCell'
import { linkedRecords } from '../model/relations'
import { SaveAsTemplate } from './SaveAsTemplate'
import { arrangeGroups, namedGroups } from '../views/groups'

/** 视图设置了“子项字段”时，列出并新建这条记录的子项。 */
function SubItems({ path }: { path: string }) {
  const { view, vault, editable, create, recordName } = useBase()
  const field = typeof view.parent === 'string' ? view.parent.replace(/^note\./, '') : undefined
  if (!field) return null
  const children = vault.paths.filter(item => item.endsWith('.md') && linkedRecords(vault, item, field).includes(path))
  return <section className="base-subitems" aria-label="子项">
    <p className="base-menu-note">子项（{children.length}）</p>
    {children.map(item => <RecordTitle key={item} path={item} />)}
    {editable && <button type="button" className="base-quiet" onClick={() => void create({ [field]: [`[[${path.replace(/\.md$/i, '')}|${recordName(path)}]]`] })}><Plus size={14} aria-hidden="true" />新建子项</button>}
  </section>
}

/** 按字段类型返回属性列左侧的轻量图标，与表格表头和字段菜单保持一致。 */
function propertyIconFor(property: string, kind: string) {
  return propertyIcon(property, kind)
}

export function RecordPanel({ path, active, onClose, onExpand }: { path: string; active: boolean; onClose: () => void; onExpand: (options?: { newTab?: boolean }) => void }) {
  const closeOuter = useContext(PopupLayer)
  const closeAll = useCallback(() => { onClose(); closeOuter?.() }, [onClose, closeOuter])
  const { base, view, result, catalog, vault, editable, locked, movable, sourceFolders, sourceOf, moveToSource, addField, update, syncFrontmatter, getWriteVersion, rename, trash, duplicate, openRecord, openFile, owner, recordName } = useBase()
  const [showHidden, setShowHidden] = useState(false)
  const [propsCollapsed, setPropsCollapsed] = useState(false)
  const record = vault.file(path)
  const displayName = recordName(path)
  const [title, setTitle] = useState(displayName)
  const [confirming, setConfirming] = useState(false)
  useEffect(() => { setTitle(displayName); setConfirming(false) }, [displayName, path])
  const fullPath = `${vault.root}/${path}`
  const syncRef = useRef({ syncFrontmatter, getWriteVersion, path })
  syncRef.current = { syncFrontmatter, getWriteVersion, path }
  const bodyIo = useMemo(() => bodyChannel(owner, fullPath, {
    getVersion: () => syncRef.current.getWriteVersion?.() ?? 0,
    onFrontmatter: (frontmatter, startedAt) => syncRef.current.syncFrontmatter?.(syncRef.current.path, frontmatter, startedAt),
  }), [owner, fullPath])
  const withWrite = useBaseWrite()
  // 关闭记录也可能触发最后一次写入；切到后台只暂停轮询，保持同一个读写通道。
  const io = useMemo(() => ({ ...bodyIo, write: (body: string) => withWrite(() => bodyIo.write(body)) }), [bodyIo, withWrite])
  const bodySource = useMemo(() => ({ io, active }), [io, active])
  const openAbsolute = (target: string, options?: { newTab?: boolean }) => {
    const relative = relativeToVault(vault.root, target)
    if (relative) openFile(relative, options)
  }
  const extraRelink = useRef(null)
  const extraLinks = useLinkRepair(fullPath, openAbsolute, extraRelink)
  const [bodyState, setBodyState] = useState<{ path: string; text?: string; error?: string }>()
  const statusChannel = useMemo(() => createStatusChannel(), [])
  useEffect(() => {
    let canceled = false
    if (!path.toLowerCase().endsWith('.md')) return
    setBodyState(undefined)
    void bodyIo.read().then(
      result => { if (!canceled) setBodyState({ path: fullPath, text: result?.text ?? '' }) },
      cause => {
        if (!canceled) setBodyState({ path: fullPath, error: httpStatusOf(cause) === 404 ? '原位置找不到这篇笔记，请刷新目录后重试。' : cause instanceof Error ? cause.message : '无法读取正文。' })
      },
    )
    return () => { canceled = true }
  }, [bodyIo, fullPath, path])
  if (!record) return null

  const row = new RowScope({ host: vault.host, now: Date.now(), thisPath: path, formulas: {} }, path)
  const note = path.toLowerCase().endsWith('.md')
  const commitTitle = () => {
    const next = title.trim()
    if (!next || next === displayName) { setTitle(displayName); return }
    if (/[/\\]/.test(next) || next === '.' || next === '..') { setTitle(displayName); return }
    void rename(path, next)
  }

  // 按字段设置收起的属性。
  const concealed = catalog.keys.filter(property => {
    const hidden = catalog.field(property)?.hidden
    return hidden === 'always' || hidden === 'empty' && isEmptyValue(row.property(property))
  })
  const properties = showHidden ? catalog.keys : catalog.keys.filter(property => !concealed.includes(property))

  const orderedPaths = useMemo(() => {
    const raw = view.groupBy && result.groups.length > 0
      ? (() => {
          const property = view.groupBy.property.replace(/^note\./, '')
          const field = catalog.field(property)
          const label = labelOf(base, property)
          const optionNames = field?.options.map(option => option.name) ?? []
          return arrangeGroups(view, namedGroups(result.groups, label), optionNames).flatMap(group => group.rows.map(row => row.path))
        })()
      : result.rows.map(row => row.path)
    return raw.filter((item, index) => raw.indexOf(item) === index)
  }, [base, catalog, result.groups, result.rows, view])
  const currentIndex = orderedPaths.indexOf(path)
  const prevPath = currentIndex > 0 ? orderedPaths[currentIndex - 1] : undefined
  const nextPath = currentIndex >= 0 && currentIndex < orderedPaths.length - 1 ? orderedPaths[currentIndex + 1] : undefined

  const mode = view.openIn ?? 'center'
  const popup = mode === 'center'
  const icon = typeof record.values.icon === 'string' ? record.values.icon : ''
  const docId = typeof record.values._id === 'string' && record.values._id.trim() ? record.values._id.trim() : undefined
  const currentFolder = path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : ''
  const matchedSource = sourceOf(path)
  const sourceOptions = [...new Set([currentFolder, ...sourceFolders])]
  const totalVisibleProps = (docId ? 1 : 0) + (note && sourceFolders.length > 1 ? 1 : 0) + properties.length
  const schemaKeySet = new Set(catalog.keys)
  // 额外属性 = 文档 frontmatter 中存在、但不属于当前 `.dbase` schema、系统内部键或专属 UI 键的属性。
  const extraEntries = Object.entries(record.values).filter(([key]) =>
    !schemaKeySet.has(key) && !isInternalFrontmatterKey(key) && !BASE_RESERVED_KEYS.has(key),
  )
  const reservedKeys = new Set([...catalog.keys, '_id', ...BASE_RESERVED_KEYS])

  const panel = <aside className="base-panel" data-mode={mode} aria-label={`记录 ${displayName}`} onKeyDown={popup ? undefined : event => { if (event.key === 'Escape' && !event.defaultPrevented && !(event.target as HTMLElement).closest('.cm-editor')) onClose() }}>
    <div className="base-panel-bar">
      <PeekPathLabel fullPath={fullPath} relativePath={path} />
      <div className="base-panel-bar-actions">
        <button
          type="button"
          className="base-icon-button"
          aria-label="上一条"
          title={prevPath ? `上一条：${recordName(prevPath)}` : '已经是第一条'}
          disabled={!prevPath}
          onClick={() => { if (prevPath) openRecord(prevPath) }}
        >
          <ChevronLeft size={15} aria-hidden="true" />
        </button>
        <button
          type="button"
          className="base-icon-button"
          aria-label="下一条"
          title={nextPath ? `下一条：${recordName(nextPath)}` : '已经是最后一条'}
          disabled={!nextPath}
          onClick={() => { if (nextPath) openRecord(nextPath) }}
        >
          <ChevronRight size={15} aria-hidden="true" />
        </button>
        <span className="base-panel-bar-divider" aria-hidden="true" />
        <button type="button" className="base-icon-button" aria-label="打开正文" title={closeOuter ? '在新标签打开完整页面' : '打开完整页面（按住 Shift、⌘ 或 Alt 在新标签打开）'} onClick={event => {
          // 二级弹窗里放大一律开新标签；连外层弹窗一起关掉，免得盖住新标签。
          if (closeOuter || modifiedClick(event)) { closeAll(); onExpand({ newTab: true }) }
          else { onClose(); onExpand() }
        }}><Maximize2 size={15} /></button>
        <button type="button" className="base-icon-button" aria-label="关闭" onClick={onClose}><X size={15} /></button>
      </div>
    </div>
    <RecordCover path={path} />
    <div className="base-panel-head">
      {popup && icon && <span className="base-panel-icon" aria-hidden="true">{icon}</span>}
      {editable && note && <RecordLookActions path={path} />}
      {movable && note
        ? <input className="base-panel-title" aria-label="标题" value={title} onChange={event => setTitle(event.target.value)} onBlur={commitTitle}
          onKeyDown={event => { if (event.key === 'Enter' && !event.nativeEvent.isComposing) event.currentTarget.blur() }} />
        : <h3 className="base-panel-title">{displayName}</h3>}
      {note && <div className="base-panel-meta"><PanelStatus channel={statusChannel} /></div>}
    </div>
    <section className="base-props" aria-label="属性">
      {!propsCollapsed && <dl className="base-props-list">
        {docId && (
          <div className="base-prop-row is-readonly" data-prop-key="_id">
            <dt title="文档 ID"><Fingerprint size={14} className="base-prop-icon" aria-hidden="true" /><span>文档 ID</span></dt>
            <dd><span className="base-prop-id">{docId}</span></dd>
          </div>
        )}
        {note && sourceFolders.length > 1 && (
          <div className="base-prop-row" data-prop-key="source">
            <dt title={matchedSource?.origins.join('、') || currentFolder || '/'}><List size={14} className="base-prop-icon" aria-hidden="true" /><span>数据源</span></dt>
            <dd>
              {movable
                ? <select aria-label="数据源" value={currentFolder} onChange={event => void moveToSource(path, event.target.value)}>
                  {sourceOptions.map(folder => <option key={folder || '/'} value={folder}>{folder || '/（项目根目录）'}{folder === sourceFolders[0] ? '（默认）' : ''}</option>)}
                </select>
                : <span>{currentFolder || '/（项目根目录）'}</span>}
            </dd>
          </div>
        )}
        {properties.map(property => {
          const Icon = propertyIconFor(property, catalog.kind(property))
          return (
            <div key={property} className="base-prop-row">
              <dt title={property}><Icon size={14} className="base-prop-icon" aria-hidden="true" /><span>{labelOf(base, property)}</span></dt>
              <dd><PropertyCell row={row} property={property} placeholder="空" /></dd>
            </div>
          )
        })}
      </dl>}
      {(totalVisibleProps > 0 || concealed.length > 0 || (editable && !locked)) && (
        <div className="base-props-actions">
          {totalVisibleProps > 0 && (
            <button type="button" className="base-quiet" aria-expanded={!propsCollapsed} onClick={() => setPropsCollapsed(current => !current)}>
              {propsCollapsed ? <ChevronDown size={13} aria-hidden="true" /> : <ChevronUp size={13} aria-hidden="true" />}
              {propsCollapsed ? `展开 ${totalVisibleProps} 个属性` : `隐藏 ${totalVisibleProps} 个属性`}
            </button>
          )}
          {!propsCollapsed && concealed.length > 0 && (
            <button type="button" className="base-quiet" aria-expanded={showHidden} onClick={() => setShowHidden(current => !current)}>
              {showHidden ? <ChevronUp size={13} aria-hidden="true" /> : <ChevronDown size={13} aria-hidden="true" />}
              {showHidden ? '收起隐藏的属性' : `显示 ${concealed.length} 个隐藏的属性`}
            </button>
          )}
          {editable && !locked && <Popover label="新建字段" trigger={<button type="button" className="base-quiet" onClick={() => setPropsCollapsed(false)}><Plus size={13} aria-hidden="true" />新建字段</button>}>
            {close => <NewField close={close} />}
          </Popover>}
        </div>
      )}
      {extraLinks.panel}
      {note && (extraEntries.length > 0 || editable) && (
        <MarkdownPropertiesPanel
          heading="额外属性"
          hideDocId
          borderBottom={false}
          allEntries={extraEntries}
          reservedKeys={reservedKeys}
          editable={editable}
          filePath={fullPath}
          root={vault.root}
          profile={owner}
          onOpenLink={(target, _id, options) => openAbsolute(target, options)}
          onSet={(key, value) => { void update(path, { [key]: value }) }}
          onRename={(oldKey, newKey, value) => { void update(path, { [oldKey]: undefined, [newKey]: value }) }}
          onOpenRef={(ref, raw) => {
            const resolved = vault.resolveRef(raw, path)
            if (resolved) { openFile(resolved); return }
            const targetPath = resolvePropertyRefPath(ref, fullPath, vault.root)
            if (targetPath) void extraLinks.open?.(targetPath, ref.id)
          }}
          onPromote={editable && !locked ? (key, value) => addField(key, inferFieldType(value)) : undefined}
        />
      )}
    </section>
    {note && (
      <div className="base-panel-body">
        {bodyState?.path !== fullPath
          ? <p className="base-menu-note">正在读取正文…</p>
          : bodyState.error
            ? <p className="base-editor-error" role="alert">{bodyState.error}</p>
            : (editable || bodyState.text?.trim()) && (
              <ProjectFileEditorState.Provider value={null}>
                <LiveFileSession
                  key={`${fullPath}:${editable}`}
                  embedded
                  active={active}
                  onStatusChange={statusChannel.publish}
                  file={{ path: fullPath, text: bodyState.text ?? '', binary: false, truncated: false }}
                  source={editable ? bodySource : undefined}
                  defaultView={editable ? 'live' : 'reading'}
                  onOpenLink={openAbsolute}
                  profile={owner}
                />
              </ProjectFileEditorState.Provider>
            )}
      </div>
    )}
    <SubItems path={path} />
    {note && <Comments path={path} />}
    <footer className="base-panel-footer">
      <p className="base-panel-path" title={path}>{path}</p>
      {editable && note && (
        <div className="base-panel-footer-actions">
          <button type="button" className="base-quiet" onClick={() => void duplicate(path)}><Copy size={13} aria-hidden="true" />复制记录</button>
          <SaveAsTemplate path={path} />
          {movable && (confirming
            ? <div className="base-panel-confirm" role="alert">
              <span>移到回收站？</span>
              <button type="button" className="is-danger" onClick={() => { void trash(path); onClose() }}>确认</button>
              <button type="button" onClick={() => setConfirming(false)}>取消</button>
            </div>
            : <button type="button" className="base-quiet is-danger-hover" onClick={() => setConfirming(true)}><Trash2 size={13} aria-hidden="true" />删除</button>)}
        </div>
      )}
    </footer>
  </aside>
  const sideNav = popup ? (
    <>
      <button
        type="button"
        className="peek-side-nav is-prev"
        aria-label="上一条记录"
        title={prevPath ? `上一条：${recordName(prevPath)}` : '已经是第一条'}
        disabled={!prevPath}
        onClick={() => { if (prevPath) openRecord(prevPath) }}
      >
        <ChevronLeft size={20} aria-hidden="true" />
      </button>
      <button
        type="button"
        className="peek-side-nav is-next"
        aria-label="下一条记录"
        title={nextPath ? `下一条：${recordName(nextPath)}` : '已经是最后一条'}
        disabled={!nextPath}
        onClick={() => { if (nextPath) openRecord(nextPath) }}
      >
        <ChevronRight size={20} aria-hidden="true" />
      </button>
    </>
  ) : undefined
  // 弹窗挂在 body 上，补上数据库样式依赖的两层容器。
  return popup
    ? <PeekModal label={`记录 ${displayName}`} onClose={onClose} sideActions={sideNav}><div className="file-editor-panel base-peek"><div className="base-view"><PopupLayer.Provider value={closeAll}>{panel}</PopupLayer.Provider></div></div></PeekModal>
    : panel
}
