/* 模板编辑器：用与记录页一致的居中弹窗编辑 `.<stem>_dbase_config/templates/<名称>.md`，重复周期单独存在 `templates.json`。 */
import {
  FilePlus2,
  Trash2,
  X,
} from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ProjectFileEditorState } from '../../../components/file-editor-state'
import { createStatusChannel, PanelStatus } from '../../../components/EmbeddedStatus'
import { LiveFileSession } from '../../../components/LiveFileSession'
import { MarkdownPropertiesPanel } from '../../../components/MarkdownPropertiesPanel'
import { isInternalFrontmatterKey } from '../../doc-properties/split-body'
import { isWindowsAbsolutePath } from '../../../vendor/hermes-desktop/lib/path-compare'
import { PeekModal } from '../../peek/PeekModal'
import { readDbTemplate, saveDbTemplate, type DocTarget } from '../../doc-store/service'
import { labelOf } from '../model/properties'
import { BASE_RESERVED_KEYS, addOption, hasOptions, isComputed, type FieldType, type Option } from '../model/schema'
import {
  REPEATS,
  applyTemplateProperties,
  parseTemplateMarkdown,
  replaceTemplateBody,
  type Repeat,
} from '../model/templates'
import { useBase } from '../session'
import { useBaseWrite } from '../useBaseWrite'
import { fieldIcon } from './fieldIcons'
import { Popover } from './Popover'
import { PropertyEditor } from './PropertyEditor'
import { OptionChip } from './ValueView'

function iconFor(kind: FieldType) {
  return fieldIcon(kind)
}

function renderValue(value: unknown, kind: FieldType, options: Option[]) {
  if (value === undefined || value === null || value === '' || (Array.isArray(value) && !value.length)) {
    return <span className="base-placeholder">空</span>
  }
  if (hasOptions(kind)) {
    const items = (Array.isArray(value) ? value : [value]).map(String)
    return <span className="base-list-value">{items.map(item => <OptionChip key={item} text={item} color={options.find(option => option.name === item)?.color} />)}</span>
  }
  if (Array.isArray(value)) return <span>{value.map(String).join('、')}</span>
  return <span>{String(value)}</span>
}

export function TemplateEditor({
  name,
  active,
  target,
  dbPath,
  onClose,
  onRenamed,
}: {
  name: string
  active: boolean
  target: DocTarget
  dbPath: string
  onClose: () => void
  onRenamed: (nextName: string) => void
}) {
  const { base, catalog, locked, vault, owner, templates, createFromTemplate, renameTemplate, removeTemplate, setTemplateRepeat, configure } = useBase()
  const [draftName, setDraftName] = useState(name)
  const [content, setContent] = useState<string>()
  const [loadError, setLoadError] = useState('')
  const [actionError, setActionError] = useState('')
  const [confirming, setConfirming] = useState(false)
  const withWrite = useBaseWrite()
  const statusChannel = useMemo(() => createStatusChannel(), [])
  const latest = useRef('')
  const currentEntry = templates.find(item => item.name === name)
  const templatePath = currentEntry?.path ?? `templates/${name}.md`

  useEffect(() => {
    setDraftName(name)
    setConfirming(false)
    setActionError('')
  }, [name])

  useEffect(() => {
    const controller = new AbortController()
    setContent(undefined)
    setLoadError('')
    void readDbTemplate(target, dbPath, name, controller.signal).then(
      reply => {
        if (controller.signal.aborted) return
        latest.current = reply.content
        setContent(reply.content)
      },
      cause => {
        if (controller.signal.aborted) return
        setLoadError(cause instanceof Error ? cause.message : '无法读取模板。')
      },
    )
    return () => controller.abort()
  }, [target, dbPath, name])

  const parsed = useMemo(() => content === undefined ? { properties: {}, body: '' } : parseTemplateMarkdown(content), [content])

  const updateProps = useCallback(async (changes: Record<string, unknown>) => {
    setActionError('')
    const next = applyTemplateProperties(latest.current, changes)
    latest.current = next
    setContent(next)
    try {
      const saved = await withWrite(() => saveDbTemplate(target, dbPath, name, next))
      latest.current = saved.content
      setContent(saved.content)
    } catch (cause) {
      setActionError(cause instanceof Error ? cause.message : '无法保存模板属性。')
    }
  }, [target, dbPath, name, withWrite])

  const bodyIo = useMemo(() => ({
    read: async () => {
      const reply = await readDbTemplate(target, dbPath, name)
      latest.current = reply.content
      setContent(reply.content)
      return { text: parseTemplateMarkdown(reply.content).body }
    },
    write: async (body: string) => {
      const next = replaceTemplateBody(latest.current, body)
      latest.current = next
      const saved = await withWrite(() => saveDbTemplate(target, dbPath, name, next))
      latest.current = saved.content
    },
  }), [target, dbPath, name, withWrite])
  const bodySource = useMemo(() => ({ io: bodyIo, active }), [bodyIo, active])

  const commitName = async () => {
    const next = draftName.trim()
    if (!next || next === name) { setDraftName(name); return }
    if (/[/\\:\0]/.test(next) || next.startsWith('.') || next === '.' || next === '..') {
      setActionError('模板名称不能包含路径分隔符、冒号或以点开头。')
      setDraftName(name)
      return
    }
    try {
      setActionError('')
      await renameTemplate(name, next)
      onRenamed(next)
    } catch (cause) {
      setActionError(cause instanceof Error ? cause.message : '无法重命名模板。')
      setDraftName(name)
    }
  }

  const editableKeys = catalog.keys.filter(key => {
    const kind = catalog.kind(key)
    return !isComputed(kind) && kind !== 'button' && kind !== 'id'
  })
  const schemaKeySet = new Set(catalog.keys)
  const extraEntries = Object.entries(parsed.properties).filter(([key]) =>
    !schemaKeySet.has(key) && !isInternalFrontmatterKey(key) && !BASE_RESERVED_KEYS.has(key),
  )
  const reservedKeys = new Set([...catalog.keys, '_id', ...BASE_RESERVED_KEYS])

  return (
    <PeekModal label={`编辑模板 ${name}`} onClose={onClose}>
      <div className="file-editor-panel base-peek">
        <div className="base-view">
          <aside className="base-panel" data-mode="center" aria-label={`编辑模板 ${name}`}>
            <div className="base-panel-bar">
              <span className="base-template-badge">正在编辑模板</span>
              <button type="button" className="base-icon-button" aria-label="关闭模板编辑" onClick={onClose}><X size={15} /></button>
            </div>
            <div className="base-panel-head">
              <input
                className="base-panel-title"
                aria-label="模板名称"
                value={draftName}
                onChange={event => setDraftName(event.target.value)}
                onBlur={() => { void commitName() }}
                onKeyDown={event => { if (event.key === 'Enter' && !event.nativeEvent.isComposing) event.currentTarget.blur() }}
              />
              <div className="base-panel-meta"><PanelStatus channel={statusChannel} /></div>
            </div>
            {actionError && <p role="alert" className="base-editor-error">{actionError}</p>}
            {loadError ? (
              <p role="alert" className="base-editor-error">{loadError}</p>
            ) : content === undefined ? (
              <p className="base-menu-note">正在读取模板…</p>
            ) : (
              <>
                <section className="base-props" aria-label="模板属性">
                  <dl className="base-props-list">
                    <div className="base-prop-row" data-prop-key="__repeat">
                      <dt><span>重复周期</span></dt>
                      <dd>
                        <select
                          aria-label={`${name} 的重复周期`}
                          value={currentEntry?.repeat ?? ''}
                          onChange={event => { void setTemplateRepeat(name, (event.target.value || undefined) as Repeat | undefined) }}
                        >
                          <option value="">不重复</option>
                          {Object.entries(REPEATS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                        </select>
                      </dd>
                    </div>
                    {editableKeys.map(property => {
                      const kind = catalog.kind(property)
                      const Icon = iconFor(kind)
                      const value = parsed.properties[property]
                      const options = catalog.options(property)
                      const canAdd = Boolean(catalog.field(property)) && hasOptions(kind) && !locked && kind !== 'person'
                      return (
                        <div key={property} className="base-prop-row">
                          <dt title={property}><Icon size={14} className="base-prop-icon" aria-hidden="true" /><span>{labelOf(base, property)}</span></dt>
                          <dd>
                            {kind === 'checkbox' ? (
                              <input
                                type="checkbox"
                                aria-label={labelOf(base, property)}
                                checked={value === true}
                                onChange={event => { void updateProps({ [property]: event.target.checked }) }}
                              />
                            ) : (
                              <Popover
                                label={`编辑模板属性 ${labelOf(base, property)}`}
                                trigger={
                                  <button type="button" className="base-editable base-quiet">
                                    {renderValue(value, kind, options)}
                                  </button>
                                }
                              >
                                {close => (
                                  <PropertyEditor
                                    label={labelOf(base, property)}
                                    kind={kind}
                                    value={value}
                                    options={options}
                                    onCommit={next => { void updateProps({ [property]: next }) }}
                                    onAddOption={canAdd ? option => configure(addOption(property, option)) : undefined}
                                    close={close}
                                  />
                                )}
                              </Popover>
                            )}
                          </dd>
                        </div>
                      )
                    })}
                  </dl>
                  <MarkdownPropertiesPanel
                    heading="额外属性"
                    hideDocId
                    borderBottom={false}
                    allEntries={extraEntries}
                    reservedKeys={reservedKeys}
                    editable
                    filePath={templatePath.startsWith('/') || isWindowsAbsolutePath(templatePath) ? templatePath : `${vault.root}/${templatePath}`}
                    root={vault.root}
                    profile={owner}
                    onSet={(key, value) => { void updateProps({ [key]: value }) }}
                    onRename={(oldKey, newKey, value) => { void updateProps({ [oldKey]: undefined, [newKey]: value }) }}
                  />
                </section>
                <div className="base-panel-body">
                  <ProjectFileEditorState.Provider value={null}>
                    <LiveFileSession
                      key={`template:${dbPath}:${name}`}
                      embedded
                      active={active}
                      onStatusChange={statusChannel.publish}
                      file={{ path: templatePath, text: parsed.body, binary: false, truncated: false }}
                      source={bodySource}
                      defaultView="live"
                    />
                  </ProjectFileEditorState.Provider>
                </div>
                <footer className="base-panel-footer">
                  <p className="base-panel-path" title={templatePath}>{templatePath}</p>
                  <div className="base-panel-footer-actions">
                    <button type="button" className="base-quiet" onClick={() => { onClose(); void createFromTemplate(name) }}>
                      <FilePlus2 size={13} aria-hidden="true" />用此模板新建
                    </button>
                    {confirming ? (
                      <div className="base-panel-confirm" role="alert">
                        <span>删除模板？</span>
                        <button type="button" className="is-danger" onClick={() => { void removeTemplate(name).then(onClose) }}>确认</button>
                        <button type="button" onClick={() => setConfirming(false)}>取消</button>
                      </div>
                    ) : (
                      <button type="button" className="base-quiet is-danger-hover" onClick={() => setConfirming(true)}>
                        <Trash2 size={13} aria-hidden="true" />删除模板
                      </button>
                    )}
                  </div>
                </footer>
              </>
            )}
          </aside>
        </div>
      </div>
    </PeekModal>
  )
}
