import { ChevronDown, FileText, Pencil, Plus, X } from 'lucide-react'
import { useState } from 'react'
import { useTabRetention } from '../../file-tabs/tab-retention'
import { Popover } from '../components/Popover'
import { REPEATS, type Repeat } from '../model/templates'
import { useBase } from '../session'

/** “新建”旁的模板列表。模板存放在 `.<stem>_dbase_config/templates/<名称>.md`，重复计划存放在 `templates.json`。 */
export function TemplateMenu() {
  const { templates, templatesSupported, createFromTemplate, createTemplate, openTemplateEditor, setTemplateRepeat, removeTemplate } = useBase()
  const [creating, setCreating] = useState(false)
  const [draft, setDraft] = useState('')
  // 点击浮层外部只收起菜单，再次打开仍可继续填写名称。
  useTabRetention(Boolean(draft))
  const [error, setError] = useState('')

  const submitNew = async (close: () => void) => {
    const clean = draft.trim()
    if (!clean) return
    try {
      setError('')
      await createTemplate(clean)
      setDraft('')
      setCreating(false)
      close()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '无法新建模板。')
    }
  }

  return <Popover label="记录模板" align="end" trigger={<button type="button" className="base-icon-button" aria-label="记录模板" title="记录模板"><ChevronDown size={14} /></button>}>
    {close => <div className="base-menu-list">
      {!templatesSupported ? (
        <p className="base-menu-note">非项目目录暂不支持伴生配置目录模板。</p>
      ) : (
        <>
          {templates.map(template => <div className="base-template-row" key={template.name}>
            <button type="button" className="base-quiet" onClick={() => { close(); void createFromTemplate(template.name) }}>
              <FileText size={14} aria-hidden="true" />{template.name}
            </button>
            <button type="button" className="base-icon-button" aria-label={`编辑模板 ${template.name}`} title={`编辑模板 ${template.name}`} onClick={() => { close(); openTemplateEditor(template.name) }}>
              <Pencil size={13} />
            </button>
            <select aria-label={`${template.name} 的重复周期`} value={template.repeat ?? ''} onChange={event => { void setTemplateRepeat(template.name, (event.target.value || undefined) as Repeat | undefined) }}>
              <option value="">不重复</option>
              {Object.entries(REPEATS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
            <button type="button" className="base-icon-button" aria-label={`删除模板 ${template.name}`} onClick={() => { void removeTemplate(template.name) }}>
              <X size={13} />
            </button>
          </div>)}
          {!templates.length && !creating && <p className="base-menu-note">还没有模板。点击下方“新建模板”，或打开记录点“存为模板”。</p>}
          {creating ? (
            <form className="base-editor base-template-create" onSubmit={event => { event.preventDefault(); void submitNew(close) }}>
              <input autoFocus aria-label="新模板名称" placeholder="输入模板名称" value={draft} onChange={event => { setDraft(event.target.value); setError('') }} />
              <div className="base-editor-actions">
                <button type="submit" disabled={!draft.trim()}>创建并编辑</button>
                <button type="button" onClick={() => { setCreating(false); setDraft(''); setError('') }}>取消</button>
              </div>
              {error && <p role="alert" className="base-editor-error">{error}</p>}
            </form>
          ) : (
            <button type="button" className="base-quiet base-template-add" onClick={() => setCreating(true)}>
              <Plus size={14} aria-hidden="true" />新建模板
            </button>
          )}
          {templates.some(template => template.repeat) && <p className="base-menu-note">重复模板在打开数据库时检查并生成。</p>}
        </>
      )}
    </div>}
  </Popover>
}
