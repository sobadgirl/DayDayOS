import {
  AlignLeft,
  ArrowUpRight,
  Braces,
  Calendar,
  ChevronDown,
  ChevronUp,
  Clock,
  Fingerprint,
  Hash,
  Image as ImageIcon,
  Link2,
  List,
  Plus,
  ToggleLeft,
  X,
} from 'lucide-react'
import { useContext, useEffect, useState, type KeyboardEvent } from 'react'
import { useTabRetention } from '../features/file-tabs/tab-retention'
import { parseRef, refName, type Ref } from '../features/bases/model/refs'
import { WikiScope } from '../features/wiki-links/wiki-links'
import {
  frontmatterKeyLabel,
  isInternalFrontmatterKey,
  isReadOnlyFrontmatterKey,
  type FrontmatterProperty,
} from '../features/doc-properties/split-body'
import {
  parseMarkdownImage,
  parseMarkdownImageList,
  type MarkdownImageRef,
} from './markdown-image-syntax'
import {
  buildLightboxImages,
  PropertyImageList,
  PropertyImageThumb,
} from './PropertyImages'
import { MarkdownTextField, MarkdownTextView, type MarkdownTextLinkHandler } from './MarkdownTextProperty'
import './markdown-properties.css'

type Props = {
  /** 全部顶层 frontmatter 键值对（含 `_` 前缀内部键，用于重名校验）。 */
  allEntries: FrontmatterProperty[]
  editable: boolean
  onSet: (key: string, value: unknown) => void
  onRename: (oldKey: string, newKey: string, value: unknown) => void
  /** 点击关联链接属性时由宿主打开目标文件（含按编号找回与失效提示）。 */
  onOpenRef?: (ref: Ref, raw: string) => void
  /** 点击文本属性里的 Markdown 文档链接时由宿主打开目标文件。 */
  onOpenLink?: MarkdownTextLinkHandler
  /** 当前文档绝对路径（用于解析标准 Markdown 相对图片路径）。 */
  filePath?: string
  /** 工作目录根路径（越界图片拒绝读取）；缺省时回退到 WikiScope。 */
  root?: string
  /** 读取本地图片所使用的 profile；缺省时回退到 WikiScope。 */
  profile?: string
  /** 分区标题（如 `.dbase` 里的“额外属性”）；为空时不显示标题。 */
  heading?: string
  /** 是否隐藏 `_id`（如 `.dbase` 记录弹窗已在标准属性区渲染了文档 ID）。 */
  hideDocId?: boolean
  /** 额外禁止重名冲突的键（例如当前 `.dbase` 已有字段）。 */
  reservedKeys?: Iterable<string>
  /** 一键把当前属性提升为 `.dbase` 标准字段。 */
  onPromote?: (key: string, value: unknown) => void
  /** 是否在底部画分割线（普通 `.md` 默认开启，嵌入 `.dbase` 时关闭）。 */
  borderBottom?: boolean
}

const formatDate = (value: Date) => Number.isNaN(value.getTime()) ? String(value) : value.toISOString().slice(0, 10)
const formatScalar = (value: unknown): string => {
  if (value === null || value === undefined) return ''
  if (value instanceof Date) return formatDate(value)
  if (typeof value === 'object') return JSON.stringify(value)
  return String(value)
}

function parseInputValue(raw: string, previous: unknown): unknown {
  if (typeof previous === 'number') {
    const trimmed = raw.trim()
    if (trimmed && /^-?\d+(?:\.\d+)?$/.test(trimmed) && Number.isFinite(Number(trimmed))) return Number(trimmed)
    return raw
  }
  return raw
}

function parseTags(raw: string): string[] {
  return raw.split(/[,，]/).map(item => item.trim()).filter(Boolean)
}

function iconFor(key: string, value: unknown) {
  if (key === '_id') return Fingerprint
  if (isReadOnlyFrontmatterKey(key)) return Clock
  if (typeof value === 'boolean') return ToggleLeft
  if (typeof value === 'number') return Hash
  if (typeof value === 'string' && parseRef(value)) return Link2
  if (typeof value === 'string' && parseMarkdownImageList(value)) return ImageIcon
  if (Array.isArray(value)) {
    if (value.length > 0 && value.every(item => parseRef(item) !== null)) return Link2
    if (value.length > 0 && value.every(item => parseMarkdownImage(item) !== null)) return ImageIcon
    return List
  }
  if (value instanceof Date) return Calendar
  if (value && typeof value === 'object') return Braces
  return AlignLeft
}

function PropertyKeyInput({
  name,
  displayName,
  existingKeys,
  editable,
  onRename,
  onError,
}: {
  name: string
  displayName: string
  existingKeys: Set<string>
  editable: boolean
  onRename: (next: string) => void
  onError: (message: string) => void
}) {
  const [draft, setDraft] = useState(name)
  useTabRetention(draft !== name)
  useEffect(() => { setDraft(name) }, [name])

  if (!editable) return <span className="md-prop-key-text" title={displayName}>{displayName}</span>

  const commit = () => {
    const next = draft.trim()
    if (!next || next === name) { setDraft(name); onError(''); return }
    if (isInternalFrontmatterKey(next)) { setDraft(name); onError('以下划线开头的属性由系统维护。'); return }
    if (/[:\r\n]/.test(next)) { setDraft(name); onError('属性名不能包含冒号或换行。'); return }
    if (existingKeys.has(next)) { setDraft(name); onError(`属性“${next}”已存在。`); return }
    onError('')
    onRename(next)
  }

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter' && !event.nativeEvent.isComposing) { event.preventDefault(); event.currentTarget.blur() }
    if (event.key === 'Escape') { setDraft(name); onError(''); event.currentTarget.blur() }
  }

  return (
    <input
      type="text"
      className="md-prop-key-input"
      value={draft}
      aria-label={`属性名 ${name}`}
      title={name}
      onChange={event => setDraft(event.target.value)}
      onBlur={commit}
      onKeyDown={onKeyDown}
    />
  )
}

function RefChip({
  refItem,
  raw,
  editable,
  onOpenRef,
  onRemove,
}: {
  refItem: Ref
  raw: string
  editable: boolean
  onOpenRef?: (ref: Ref, raw: string) => void
  onRemove?: () => void
}) {
  const displayName = refName(refItem, null)
  return (
    <span className="md-prop-tag md-prop-ref-chip">
      {onOpenRef ? (
        <button
          type="button"
          className="md-prop-ref-link"
          title={displayName}
          onClick={() => onOpenRef(refItem, raw)}
        >
          {displayName}
        </button>
      ) : (
        <span className="md-prop-ref-label" title={displayName}>{displayName}</span>
      )}
      {editable && onRemove && (
        <button
          type="button"
          className="md-prop-chip-remove"
          aria-label={`移除 ${displayName}`}
          title={`移除 ${displayName}`}
          onClick={onRemove}
        >
          <X size={12} aria-hidden="true" />
        </button>
      )}
    </span>
  )
}

function PropertyValueInput({
  name,
  value,
  editable,
  onChange,
  onOpenRef,
  onOpenLink,
  filePath,
  root,
  profile,
}: {
  name: string
  value: unknown
  editable: boolean
  onChange: (next: unknown) => void
  onOpenRef?: (ref: Ref, raw: string) => void
  onOpenLink?: MarkdownTextLinkHandler
  filePath?: string
  root?: string
  profile?: string
}) {
  const isNestedObject = Boolean(value && typeof value === 'object' && !Array.isArray(value) && !(value instanceof Date))
  const singleRef = typeof value === 'string' ? parseRef(value) : null
  const singleImages = typeof value === 'string' ? parseMarkdownImageList(value) : null
  const arrayHasRef = Array.isArray(value) && value.some(item => parseRef(item) !== null)
  const arrayHasImage = Array.isArray(value) && value.some(item => parseMarkdownImage(item) !== null)
  const textValue = Array.isArray(value) ? value.map(formatScalar).join(', ') : formatScalar(value)
  const [draft, setDraft] = useState(textValue)
  const [editingTags, setEditingTags] = useState(false)
  const [addingPlainTag, setAddingPlainTag] = useState(false)
  const [plainTagDraft, setPlainTagDraft] = useState('')
  useTabRetention(draft !== textValue || (addingPlainTag && plainTagDraft.length > 0))

  useEffect(() => { setDraft(textValue) }, [textValue])

  if (typeof value === 'boolean') {
    return (
      <label className="md-prop-bool">
        <input
          type="checkbox"
          checked={value}
          disabled={!editable}
          aria-label={`属性 ${name}`}
          onChange={event => onChange(event.target.checked)}
        />
        <span>{value ? '是' : '否'}</span>
      </label>
    )
  }

  if (isNestedObject) {
    return <span className="md-prop-readonly" title="嵌套对象请在源码视图编辑">{JSON.stringify(value)}</span>
  }

  if (singleRef && typeof value === 'string') {
    return (
      <div className="md-prop-refs" role="group" aria-label={`属性 ${name}`}>
        <RefChip
          refItem={singleRef}
          raw={value}
          editable={editable}
          onOpenRef={onOpenRef}
          onRemove={() => onChange('')}
        />
      </div>
    )
  }

  if (singleImages && typeof value === 'string') {
    return (
      <PropertyImageList
        images={singleImages}
        filePath={filePath}
        root={root}
        profile={profile}
        editable={editable}
        onRemoveAt={index => {
          const rest = singleImages.filter((_, i) => i !== index).map(item => item.raw)
          onChange(rest.join(' '))
        }}
      />
    )
  }

  if (Array.isArray(value) && (arrayHasRef || arrayHasImage)) {
    const commitAddPlain = () => {
      const added = parseTags(plainTagDraft)
      setPlainTagDraft('')
      setAddingPlainTag(false)
      if (added.length > 0) onChange([...value, ...added])
    }
    const imageItems: MarkdownImageRef[] = []
    const imageIndexByPos = new Map<number, number>()
    value.forEach((item, index) => {
      const parsed = parseMarkdownImage(item)
      if (parsed) {
        imageIndexByPos.set(index, imageItems.length)
        imageItems.push(parsed)
      }
    })
    const lightboxImages = imageItems.length > 0
      ? buildLightboxImages(imageItems, filePath, root, profile)
      : undefined
    return (
      <div className="md-prop-refs" role="group" aria-label={`属性 ${name}`}>
        {value.map((item, index) => {
          const imageIndex = imageIndexByPos.get(index)
          if (imageIndex !== undefined) {
            return (
              <PropertyImageThumb
                key={`${index}:${String(item)}`}
                image={imageItems[imageIndex]}
                filePath={filePath}
                root={root}
                profile={profile}
                lightboxImages={lightboxImages}
                lightboxIndex={imageIndex}
                editable={editable}
                onRemove={() => onChange(value.filter((_, i) => i !== index))}
              />
            )
          }
          const refItem = parseRef(item)
          if (refItem && typeof item === 'string') {
            return (
              <RefChip
                key={`${index}:${item}`}
                refItem={refItem}
                raw={item}
                editable={editable}
                onOpenRef={onOpenRef}
                onRemove={() => onChange(value.filter((_, i) => i !== index))}
              />
            )
          }
          const text = formatScalar(item)
          return (
            <span key={`${index}:${text}`} className="md-prop-tag">
              <span>{text}</span>
              {editable && (
                <button
                  type="button"
                  className="md-prop-chip-remove"
                  aria-label={`移除 ${text}`}
                  title={`移除 ${text}`}
                  onClick={() => onChange(value.filter((_, i) => i !== index))}
                >
                  <X size={12} aria-hidden="true" />
                </button>
              )}
            </span>
          )
        })}
        {editable && (addingPlainTag ? (
          <input
            type="text"
            className="md-prop-tag-add-input"
            autoFocus
            value={plainTagDraft}
            placeholder="添加文字项"
            aria-label={`添加 ${name}`}
            onChange={event => setPlainTagDraft(event.target.value)}
            onBlur={commitAddPlain}
            onKeyDown={event => {
              if (event.key === 'Enter' && !event.nativeEvent.isComposing) { event.preventDefault(); event.currentTarget.blur() }
              if (event.key === 'Escape') { setPlainTagDraft(''); setAddingPlainTag(false) }
            }}
          />
        ) : (
          <button
            type="button"
            className="md-prop-tag-add"
            aria-label={`添加 ${name}`}
            title="添加文字项"
            onClick={() => setAddingPlainTag(true)}
          >
            <Plus size={12} aria-hidden="true" />
          </button>
        ))}
      </div>
    )
  }

  if (Array.isArray(value)) {
    if (!editable || !editingTags) {
      return (
        <button
          type="button"
          className="md-prop-tags-btn"
          disabled={!editable}
          aria-label={`属性 ${name}`}
          onClick={() => editable && setEditingTags(true)}
        >
          {value.length > 0
            ? value.map((item, index) => <span key={`${index}:${String(item)}`} className="md-prop-tag">{formatScalar(item)}</span>)
            : <span className="md-prop-empty">空</span>}
        </button>
      )
    }
    const commitTags = () => {
      setEditingTags(false)
      const next = parseTags(draft)
      if (JSON.stringify(next) !== JSON.stringify(value.map(formatScalar))) onChange(next)
    }
    return (
      <input
        type="text"
        className="md-prop-value-input"
        autoFocus
        value={draft}
        placeholder="用逗号分隔多个标签"
        aria-label={`属性 ${name}`}
        onChange={event => setDraft(event.target.value)}
        onBlur={commitTags}
        onKeyDown={event => {
          if (event.key === 'Enter' && !event.nativeEvent.isComposing) { event.preventDefault(); event.currentTarget.blur() }
          if (event.key === 'Escape') { setDraft(textValue); setEditingTags(false) }
        }}
      />
    )
  }

  if (!editable) {
    if (!textValue) return <span className="md-prop-empty">空</span>
    if (typeof value === 'string') {
      return (
        <MarkdownTextView
          text={textValue}
          filePath={filePath}
          root={root}
          profile={profile}
          readOnly
          onOpenLink={onOpenLink}
        />
      )
    }
    return <span className="md-prop-value-text">{textValue}</span>
  }

  if (typeof value === 'number') {
    const commit = () => {
      if (draft === textValue) return
      onChange(parseInputValue(draft, value))
    }
    return (
      <input
        type="text"
        className="md-prop-value-input"
        value={draft}
        placeholder="空"
        aria-label={`属性 ${name}`}
        onChange={event => setDraft(event.target.value)}
        onBlur={commit}
        onKeyDown={event => {
          if (event.key === 'Enter' && !event.nativeEvent.isComposing) { event.preventDefault(); event.currentTarget.blur() }
          if (event.key === 'Escape') { setDraft(textValue); event.currentTarget.blur() }
        }}
      />
    )
  }

  const openFileFromLink = onOpenLink
    ? (target: string, options?: { newTab?: boolean }) => onOpenLink(target, undefined, options)
    : undefined

  return (
    <MarkdownTextField
      label={`属性 ${name}`}
      value={value}
      filePath={filePath}
      root={root}
      profile={profile}
      placeholder="空"
      onOpenLink={onOpenLink}
      onOpenFile={openFileFromLink}
      onCommit={raw => {
        if (raw === textValue) return
        onChange(parseInputValue(raw, value))
      }}
    />
  )
}

/** Notion 风格的无边框双栏文档属性区，置于大标题下方、正文编辑器上方（也可复用于 `.dbase` 额外属性分区）。 */
export function MarkdownPropertiesPanel({
  allEntries,
  editable,
  onSet,
  onRename,
  onOpenRef,
  onOpenLink,
  filePath,
  root,
  profile,
  heading,
  hideDocId = false,
  reservedKeys,
  onPromote,
  borderBottom = true,
}: Props) {
  const wikiScope = useContext(WikiScope)
  const resolvedRoot = root ?? wikiScope?.root
  const resolvedProfile = profile ?? wikiScope?.profile
  // 展示普通属性与 `_id`（显示为“文档 ID”，只读）；其他 `_` 前缀内部键仍隐藏。
  const entries = allEntries.filter(([key]) => (hideDocId ? !isInternalFrontmatterKey(key) : key === '_id' || !isInternalFrontmatterKey(key)))
  const existingKeys = new Set(allEntries.map(([key]) => key))
  if (reservedKeys) for (const key of reservedKeys) existingKeys.add(key)
  const [collapsed, setCollapsed] = useState(false)
  const [adding, setAdding] = useState(false)
  const [newKey, setNewKey] = useState('')
  const [newValue, setNewValue] = useState('')
  useTabRetention(adding && Boolean(newKey || newValue))
  const [error, setError] = useState('')

  if (!entries.length && !editable) return null

  const safeRun = (action: () => void) => {
    try {
      setError('')
      action()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '无法修改属性，请检查源码格式。')
    }
  }

  const submitAdd = () => {
    const key = newKey.trim()
    if (!key) { setError('请输入属性名。'); return }
    if (isInternalFrontmatterKey(key)) { setError('以下划线开头的属性由系统维护。'); return }
    if (/[:\r\n]/.test(key)) { setError('属性名不能包含冒号或换行。'); return }
    if (existingKeys.has(key)) { setError(`属性“${key}”已存在。`); return }
    safeRun(() => {
      onSet(key, newValue)
      setNewKey('')
      setNewValue('')
      setAdding(false)
      setCollapsed(false)
    })
  }

  return (
    <section className={'md-props' + (borderBottom ? '' : ' is-borderless') + (heading ? ' is-section' : '')} aria-label={heading ?? '文档属性'}>
      {heading && (
        <div className="md-props-heading">
          <span>{heading}</span>
          {entries.length > 0 && <small>{entries.length}</small>}
        </div>
      )}
      {!collapsed && entries.length > 0 && (
        <div className="md-props-list">
          {entries.map(([key, value]) => {
            const readOnlyKey = isReadOnlyFrontmatterKey(key)
            const rowEditable = editable && !readOnlyKey
            const label = frontmatterKeyLabel(key)
            const Icon = iconFor(key, value)
            const showPromote = Boolean(onPromote && editable && !readOnlyKey)
            return (
              <div key={key} data-prop-key={key} className={'md-prop-row' + (readOnlyKey ? ' is-readonly' : '') + (showPromote ? ' has-promote' : '')}>
                <div className="md-prop-key">
                  <Icon size={14} className="md-prop-icon" aria-hidden="true" />
                  <PropertyKeyInput
                    name={key}
                    displayName={label}
                    existingKeys={existingKeys}
                    editable={rowEditable}
                    onRename={next => safeRun(() => onRename(key, next, value))}
                    onError={setError}
                  />
                </div>
                <div className="md-prop-value">
                  <PropertyValueInput
                    name={label}
                    value={value}
                    editable={rowEditable}
                    onChange={next => safeRun(() => onSet(key, next))}
                    onOpenRef={onOpenRef}
                    onOpenLink={onOpenLink}
                    filePath={filePath}
                    root={resolvedRoot}
                    profile={resolvedProfile}
                  />
                </div>
                <div className="md-prop-row-actions">
                  {showPromote && (
                    <button
                      type="button"
                      className="md-prop-promote"
                      aria-label={`将 ${label} 加入标准属性`}
                      title="加入标准属性"
                      onClick={() => safeRun(() => onPromote!(key, value))}
                    >
                      <ArrowUpRight size={13} aria-hidden="true" />
                    </button>
                  )}
                  {rowEditable && (
                    <button
                      type="button"
                      className="md-prop-delete"
                      aria-label={`删除属性 ${label}`}
                      title="删除属性"
                      onClick={() => safeRun(() => onSet(key, undefined))}
                    >
                      <X size={13} aria-hidden="true" />
                    </button>
                  )}
                </div>
              </div>
            )
          })}
        </div>
      )}

      {editable && adding && (
        <div className="md-prop-add-row">
          <input
            type="text"
            className="md-prop-add-key"
            placeholder="属性名"
            aria-label="新属性名"
            autoFocus
            value={newKey}
            onChange={event => setNewKey(event.target.value)}
            onKeyDown={event => {
              if (event.key === 'Enter' && !event.nativeEvent.isComposing) { event.preventDefault(); submitAdd() }
              if (event.key === 'Escape') { setAdding(false); setNewKey(''); setNewValue(''); setError('') }
            }}
          />
          <input
            type="text"
            className="md-prop-add-val"
            placeholder="属性值（可留空）"
            aria-label="新属性值"
            value={newValue}
            onChange={event => setNewValue(event.target.value)}
            onKeyDown={event => {
              if (event.key === 'Enter' && !event.nativeEvent.isComposing) { event.preventDefault(); submitAdd() }
              if (event.key === 'Escape') { setAdding(false); setNewKey(''); setNewValue(''); setError('') }
            }}
          />
          <button type="button" className="md-prop-add-confirm" onClick={submitAdd}>添加</button>
          <button type="button" className="md-prop-add-cancel" onClick={() => { setAdding(false); setNewKey(''); setNewValue(''); setError('') }}>取消</button>
        </div>
      )}

      {error && <p className="md-prop-error" role="alert">{error}</p>}

      {(entries.length > 0 || (editable && !adding)) && (
        <div className="md-props-actions">
          {entries.length > 0 && (
            <button type="button" className="md-props-action" aria-expanded={!collapsed} onClick={() => setCollapsed(current => !current)}>
              {collapsed ? <ChevronDown size={13} aria-hidden="true" /> : <ChevronUp size={13} aria-hidden="true" />}
              <span>{collapsed ? `展开 ${entries.length} 个属性` : `隐藏 ${entries.length} 个属性`}</span>
            </button>
          )}
          {editable && !adding && (
            <button type="button" className="md-props-action" onClick={() => { setCollapsed(false); setAdding(true); setError('') }}>
              <Plus size={13} aria-hidden="true" />
              <span>添加属性</span>
            </button>
          )}
        </div>
      )}
    </section>
  )
}
