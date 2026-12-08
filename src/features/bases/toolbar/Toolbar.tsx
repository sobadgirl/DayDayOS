import { ArrowUpDown, Columns3, ListFilter, LoaderCircle, Plus, RotateCw, Search, Settings2 } from 'lucide-react'
import type { ReactNode } from 'react'
import { Popover } from '../components/Popover'
import { FieldsMenu } from '../fields/FieldsMenu'
import { sortOf } from '../model/config'
import { useBase } from '../session'
import { FilterMenu } from './FilterMenu'
import { SettingsMenu } from './SettingsMenu'
import { SortMenu } from './SortMenu'
import { TemplateMenu } from './TemplateMenu'

type Props = { tabs: ReactNode; search: string; onSearch: (value: string) => void; loading: boolean; onRefresh: () => void }

function MenuButton({ label, icon, active, children }: { label: string; icon: ReactNode; active?: boolean; children: ReactNode }) {
  return <Popover label={label} align="end" trigger={<button type="button" className="base-icon-button" aria-label={label} title={label} data-active={active || undefined}>{icon}</button>}>
    {() => children}
  </Popover>
}

export function Toolbar({ tabs, search, onSearch, loading, onRefresh }: Props) {
  const { view, result, editable, create } = useBase()
  return <div className="base-toolbar">
    {tabs}
    <div className="base-actions">
      {editable && <MenuButton label="字段" icon={<Columns3 size={15} />}><FieldsMenu /></MenuButton>}
      <MenuButton label="筛选" icon={<ListFilter size={15} />} active={Boolean(view.filters)}><FilterMenu /></MenuButton>
      <MenuButton label="排序" icon={<ArrowUpDown size={15} />} active={sortOf(view).length > 0}><SortMenu /></MenuButton>
      <label className="base-search"><Search size={14} aria-hidden="true" /><input value={search} placeholder="搜索" aria-label="搜索当前视图" onChange={event => onSearch(event.target.value)} /></label>
      <MenuButton label="设置" icon={<Settings2 size={15} />}><SettingsMenu /></MenuButton>
      <button type="button" className="base-icon-button" aria-label="重新读取" title="重新读取" disabled={loading} onClick={onRefresh}>{loading ? <LoaderCircle size={15} className="hl-chat-spinner" /> : <RotateCw size={15} />}</button>
      <small className="base-count">{result.total > result.rows.length ? `${result.rows.length} / ${result.total}` : result.rows.length} 条</small>
      {editable && <span className="base-new-group">
        <button type="button" className="base-new" onClick={() => void create()}><Plus size={14} aria-hidden="true" />新建</button>
        <TemplateMenu />
      </span>}
    </div>
  </div>
}
