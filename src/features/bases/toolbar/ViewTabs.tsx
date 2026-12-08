/* 视图页签：切换、新建、改名、换布局、复制、设为默认、删除。 */
import { Copy, Plus, Star, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { addView, uniqueViewName, deleteView, duplicateView, renameView, setDefaultView, viewNameError, type Base, type BaseView } from '@type32/obsidian-bases-parser'
import { Popover } from '../components/Popover'
import { layoutOf, LAYOUT_LABELS, LAYOUTS, updateView, type Change, type Layout } from '../model/config'
import { useBase } from '../session'
import { LAYOUT_ICONS } from './icons'

type Props = { base: Base; view: BaseView; editable: boolean; configure: (change: Change) => void; onSelect: (name: string) => void }

function ViewMenu({ base, view, configure, onSelect, close }: Omit<Props, 'editable'> & { close: () => void }) {
  const [name, setName] = useState(view.name)
  const error = name.trim() === view.name ? null : viewNameError(base, name.trim(), view.name)
  const rename = () => {
    const next = name.trim()
    if (!next || next === view.name || error) return
    configure(value => renameView(value, view.name, next))
    onSelect(next)
    close()
  }
  const views = base.views ?? []
  return <div className="base-menu-list">
    <form onSubmit={event => { event.preventDefault(); rename() }}><input aria-label="视图名称" title="回车确认" value={name} onChange={event => setName(event.target.value)} onBlur={rename} /></form>
    {error && <p className="base-editor-error">{error}</p>}
    <label className="base-field">布局<select value={layoutOf(view)} onChange={event => configure(updateView(view.name, current => ({ ...current, type: event.target.value })))}>
      {LAYOUTS.map(layout => <option key={layout} value={layout}>{LAYOUT_LABELS[layout]}</option>)}
    </select></label>
    <hr />
    <button type="button" onClick={() => { configure(value => duplicateView(value, view.name)); close() }}><Copy size={14} />复制视图</button>
    <button type="button" disabled={views[0]?.name === view.name} onClick={() => { configure(value => setDefaultView(value, view.name)); close() }}><Star size={14} />设为默认</button>
    <button type="button" className="is-danger" disabled={views.length <= 1} onClick={() => { configure(value => deleteView(value, view.name)); onSelect(''); close() }}><Trash2 size={14} />删除视图</button>
  </div>
}

export function ViewTabs({ base, view, editable, configure, onSelect }: Props) {
  const { catalog } = useBase()
  // 看板默认按“状态”类的文本属性分组。
  const defaultGroup = catalog.keys.find(key => catalog.kind(key) === 'select') ?? catalog.keys.find(key => catalog.kind(key) === 'text')
  const add = (layout: Layout) => {
    const next = addView(base, layout)
    const created = next.views!.find(item => !(base.views ?? []).some(old => old.name === item.name))!
    const name = uniqueViewName(base, LAYOUT_LABELS[layout])
    configure(() => updateView(created.name, item => ({
      ...item, name, order: view.order ?? ['file.name'], ...view.filters ? { filters: view.filters } : {},
      ...layout === 'kanban' && defaultGroup ? { groupBy: { property: defaultGroup, direction: 'ASC' as const } } : {},
    }))(next))
    onSelect(name)
  }
  // 页签可横向滚动；“新建视图”固定在页签右侧，不会被挤出去。
  return <div className="base-views">
    <div className="base-tabs" role="tablist" aria-label="数据库视图">
      {(base.views ?? []).map(item => {
        const Icon = LAYOUT_ICONS[layoutOf(item)]
        const tab = <button type="button" role="tab" key={item.name} aria-selected={item.name === view.name} onClick={item.name === view.name ? undefined : () => onSelect(item.name)}><Icon size={15} aria-hidden="true" />{item.name}</button>
        // 再点一次当前页签打开它的菜单。
        return item.name === view.name && editable
          ? <Popover key={item.name} label="视图操作" trigger={tab}>{close => <ViewMenu base={base} view={view} configure={configure} onSelect={onSelect} close={close} />}</Popover>
          : tab
      })}
    </div>
    <Popover label="新建视图" trigger={<button type="button" className="base-quiet base-add-view"><Plus size={14} aria-hidden="true" />新建视图</button>}>
      {close => editable
        ? <div className="base-menu-list">{LAYOUTS.map(layout => {
          const Icon = LAYOUT_ICONS[layout]
          return <button type="button" key={layout} onClick={() => { add(layout); close() }}><Icon size={14} />{LAYOUT_LABELS[layout]}</button>
        })}</div>
        : <p className="base-menu-note">当前是只读预览。进入“沉浸工作”后可以新建和修改视图。</p>}
    </Popover>
  </div>
}
