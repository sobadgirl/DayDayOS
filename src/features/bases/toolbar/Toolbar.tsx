import { ArrowUpDown, ChevronDown, Columns3, Folder, ListFilter, LoaderCircle, Plus, Redo2, RotateCw, Search, Settings2, Undo2 } from 'lucide-react'
import type { ReactNode } from 'react'
import { Popover } from '../components/Popover'
import { FieldsMenu } from '../fields/FieldsMenu'
import { sortOf, viewOrderKey } from '../model/config'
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
  const { view, result, editable, locked, create, sourceFolders, canUndo, canRedo, undo, redo } = useBase()
  const viewKey = viewOrderKey(view)
  return <div className="base-toolbar">
    {tabs}
    <div className="base-actions">
      {editable && (canUndo || canRedo) && <>
        <button type="button" className="base-icon-button" aria-label="撤销" title="撤销（⌘/Ctrl+Z）" disabled={!canUndo} onClick={() => void undo()}><Undo2 size={15} /></button>
        <button type="button" className="base-icon-button" aria-label="重做" title="重做（⇧⌘/Ctrl+Z）" disabled={!canRedo} onClick={() => void redo()}><Redo2 size={15} /></button>
      </>}
      {editable && !locked && <MenuButton label="字段" icon={<Columns3 size={15} />}><FieldsMenu /></MenuButton>}
      <MenuButton key={`filter:${viewKey}`} label="筛选" icon={<ListFilter size={15} />} active={Boolean(view.filters)}><FilterMenu /></MenuButton>
      <MenuButton key={`sort:${viewKey}`} label="排序" icon={<ArrowUpDown size={15} />} active={sortOf(view).length > 0}><SortMenu /></MenuButton>
      <label className="base-search"><Search size={14} aria-hidden="true" /><input value={search} placeholder="搜索" aria-label="搜索当前视图" onChange={event => onSearch(event.target.value)} /></label>
      <MenuButton key={`settings:${viewKey}`} label="设置" icon={<Settings2 size={15} />}><SettingsMenu /></MenuButton>
      <button type="button" className="base-icon-button" aria-label="重新读取" title="重新读取" disabled={loading} onClick={onRefresh}>{loading ? <LoaderCircle size={15} className="hl-chat-spinner" /> : <RotateCw size={15} />}</button>
      <small className="base-count">{result.total > result.rows.length ? `${result.rows.length} / ${result.total}` : result.rows.length} 条</small>
      {editable && <span className="base-new-group">
        <button type="button" className="base-new" onClick={() => void create()}><Plus size={14} aria-hidden="true" />新建</button>
        {sourceFolders.length > 1 && (
          <Popover label="选择数据源新建" align="end" trigger={<button type="button" className="base-icon-button" aria-label="选择数据源新建" title="选择数据源新建"><ChevronDown size={13} /></button>}>
            {close => <div className="base-menu">
              <p className="base-menu-note">新建到指定数据源</p>
              {sourceFolders.map((folder, index) => (
                <button key={folder || '/'} type="button" className="base-quiet" onClick={() => { close(); void create(undefined, undefined, undefined, folder) }}>
                  <Folder size={14} aria-hidden="true" />{folder || '/（项目根目录）'}{index === 0 ? '（默认）' : ''}
                </button>
              ))}
            </div>}
          </Popover>
        )}
        <TemplateMenu />
      </span>}
    </div>
  </div>
}
