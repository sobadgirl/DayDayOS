import { ChevronDown, FileText, X } from 'lucide-react'
import { Popover } from '../components/Popover'
import { readTemplates, removeTemplate, REPEATS, setRepeat, type Repeat } from '../model/templates'
import { useBase } from '../session'

/** “新建”旁的模板列表。模板在记录侧栏里用“存为模板”生成。 */
export function TemplateMenu() {
  const { base, create, configure } = useBase()
  const templates = readTemplates(base)
  return <Popover label="记录模板" align="end" trigger={<button type="button" className="base-icon-button" aria-label="记录模板" title="记录模板"><ChevronDown size={14} /></button>}>
    {close => <div className="base-menu-list">
      {templates.map(template => <div className="base-template-row" key={template.name}>
        <button type="button" className="base-quiet" onClick={() => { close(); void create(undefined, template) }}><FileText size={14} aria-hidden="true" />{template.name}</button>
        <select aria-label={`${template.name} 的重复周期`} value={template.repeat ?? ''} onChange={event => configure(setRepeat(template.name, (event.target.value || undefined) as Repeat | undefined))}>
          <option value="">不重复</option>
          {Object.entries(REPEATS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
        <button type="button" className="base-icon-button" aria-label={`删除模板 ${template.name}`} onClick={() => configure(removeTemplate(template.name))}><X size={13} /></button>
      </div>)}
      {!templates.length && <p className="base-menu-note">还没有模板。打开一条记录，点“存为模板”。</p>}
      {templates.some(template => template.repeat) && <p className="base-menu-note">重复模板在打开数据库时检查并生成。</p>}
    </div>}
  </Popover>
}
