/* 视图页签：切换、拖动排序（写入 views_order）、新建、右键菜单（改名、换布局、复制、设为默认、删除）。 */
import { Copy, Plus, Star, Trash2 } from 'lucide-react'
import { useRef, useState } from 'react'
import { addView, uniqueViewName, viewNameError, type Base, type BaseView } from '@type32/obsidian-bases-parser'
import { ContextPopover, Popover } from '../components/Popover'
import {
  appendViewToOrder,
  deleteViewOrdered,
  duplicateViewOrdered,
  ensureViewIds,
  layoutOf,
  LAYOUT_LABELS,
  LAYOUTS,
  orderedViews,
  renameViewOrdered,
  reorderViews,
  setDefaultViewOrdered,
  updateView,
  viewOrderKey,
  type Change,
  type Layout,
} from '../model/config'
import { useBase } from '../session'
import { LAYOUT_ICONS } from './icons'

const VIEW_TAB_DRAG = 'application/x-hermes-base-view'

type Props = { base: Base; view: BaseView; editable: boolean; locked?: boolean; configure: (change: Change) => void; onSelect: (name: string) => void }

function ViewMenu({ base, view, isActive, configure, onSelect, close }: Omit<Props, 'editable' | 'locked'> & { isActive: boolean; close: () => void }) {
  const [name, setName] = useState(view.name)
  const error = name.trim() === view.name ? null : viewNameError(base, name.trim(), view.name)
  const rename = () => {
    const next = name.trim()
    if (!next || next === view.name || error) return
    configure(value => renameViewOrdered(value, view.name, next))
    if (isActive) onSelect(next)
    close()
  }
  const views = orderedViews(base)
  return <div className="base-menu-list">
    <form onSubmit={event => { event.preventDefault(); rename() }}><input aria-label="视图名称" title="回车确认" value={name} onChange={event => setName(event.target.value)} onBlur={rename} /></form>
    {error && <p className="base-editor-error">{error}</p>}
    <label className="base-field">布局<select value={layoutOf(view)} onChange={event => configure(updateView(view.name, current => ({ ...current, type: event.target.value })))}>
      {LAYOUTS.map(layout => <option key={layout} value={layout}>{LAYOUT_LABELS[layout]}</option>)}
    </select></label>
    <hr />
    <button type="button" onClick={() => { configure(value => duplicateViewOrdered(value, view.name)); close() }}><Copy size={14} />复制视图</button>
    <button type="button" disabled={views[0]?.name === view.name} onClick={() => { configure(value => setDefaultViewOrdered(value, view.name)); close() }}><Star size={14} />设为默认</button>
    <button type="button" className="is-danger" disabled={views.length <= 1} onClick={() => { configure(value => deleteViewOrdered(value, view.name)); if (isActive) onSelect(''); close() }}><Trash2 size={14} />删除视图</button>
  </div>
}

function ViewTabItem({
  base,
  item,
  isActive,
  editable,
  draggable,
  dragging,
  dropSide,
  configure,
  onSelect,
  onDragStart,
  onDragOver,
  onDragLeave,
  onDrop,
  onDragEnd,
}: {
  base: Base
  item: BaseView
  isActive: boolean
  editable: boolean
  draggable: boolean
  dragging: boolean
  dropSide?: 'before' | 'after'
  configure: (change: Change) => void
  onSelect: (name: string) => void
  onDragStart?: (event: React.DragEvent<HTMLButtonElement>) => void
  onDragOver?: (event: React.DragEvent<HTMLButtonElement>) => void
  onDragLeave?: (event: React.DragEvent<HTMLButtonElement>) => void
  onDrop?: (event: React.DragEvent<HTMLButtonElement>) => void
  onDragEnd?: () => void
}) {
  const [menuOpen, setMenuOpen] = useState(false)
  const Icon = LAYOUT_ICONS[layoutOf(item)]
  const tab = (
    <button
      type="button"
      role="tab"
      aria-selected={isActive}
      data-dragging={dragging || undefined}
      data-drop-side={dropSide}
      data-context-open={menuOpen || undefined}
      draggable={draggable}
      onClick={() => onSelect(item.name)}
      onDragStart={onDragStart}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
      onDragEnd={onDragEnd}
    >
      <Icon size={15} aria-hidden="true" />
      {item.name}
    </button>
  )
  if (!editable) return tab
  return <ContextPopover label="视图操作" onOpenChange={setMenuOpen} trigger={tab}>
    {close => <ViewMenu base={base} view={item} isActive={isActive} configure={configure} onSelect={onSelect} close={close} />}
  </ContextPopover>
}

export function ViewTabs({ base, view, editable, locked, configure, onSelect }: Props) {
  const { catalog } = useBase()
  const dragNameRef = useRef<string | null>(null)
  const [draggingName, setDraggingName] = useState<string | null>(null)
  const [dropTarget, setDropTarget] = useState<{ name: string; side: 'before' | 'after' } | null>(null)
  const views = orderedViews(base)
  const canDrag = editable && views.length > 1
  // 看板默认按“状态”类的文本属性分组。
  const defaultGroup = catalog.keys.find(key => catalog.kind(key) === 'select') ?? catalog.keys.find(key => catalog.kind(key) === 'text')
  const add = (layout: Layout) => {
    const withIds = ensureViewIds(base)
    const next = addView(withIds, layout)
    const created = next.views!.find(item => !(withIds.views ?? []).some(old => old.name === item.name))!
    const name = uniqueViewName(withIds, LAYOUT_LABELS[layout])
    const updated = ensureViewIds(updateView(created.name, item => ({
      ...item, name, order: view.order ?? ['file.name'], ...view.filters ? { filters: view.filters } : {},
      ...layout === 'kanban' && defaultGroup ? { groupBy: { property: defaultGroup, direction: 'ASC' as const } } : {},
    }))(next))
    configure(() => appendViewToOrder(updated, name))
    onSelect(name)
  }
  const clearDrag = () => {
    dragNameRef.current = null
    setDraggingName(null)
    setDropTarget(null)
  }
  const isViewDrag = (types: readonly string[]) => Boolean(dragNameRef.current) || types.includes(VIEW_TAB_DRAG)
  // 页签可横向滚动；“新建视图”固定在页签右侧，不会被挤出去。
  return <div className="base-views">
    <div
      className="base-tabs"
      role="tablist"
      aria-label="数据库视图"
      onDragOver={canDrag ? event => {
        if (!isViewDrag(event.dataTransfer.types)) return
        event.preventDefault()
        event.dataTransfer.dropEffect = 'move'
      } : undefined}
      onDrop={canDrag ? event => {
        if (event.target !== event.currentTarget) return
        const moved = event.dataTransfer.getData(VIEW_TAB_DRAG) || dragNameRef.current
        const last = views[views.length - 1]
        clearDrag()
        if (moved && last && moved !== last.name) {
          event.preventDefault()
          configure(value => reorderViews(value, moved, last.name, 'after'))
        }
      } : undefined}
    >
      {views.map(item => (
        <ViewTabItem
          key={viewOrderKey(item)}
          base={base}
          item={item}
          isActive={item.name === view.name}
          editable={editable}
          draggable={canDrag}
          dragging={draggingName === item.name}
          dropSide={dropTarget?.name === item.name ? dropTarget.side : undefined}
          configure={configure}
          onSelect={onSelect}
          onDragStart={canDrag ? event => {
            dragNameRef.current = item.name
            setDraggingName(item.name)
            event.dataTransfer.effectAllowed = 'move'
            event.dataTransfer.setData(VIEW_TAB_DRAG, item.name)
          } : undefined}
          onDragOver={canDrag ? event => {
            if (!isViewDrag(event.dataTransfer.types)) return
            event.preventDefault()
            event.dataTransfer.dropEffect = 'move'
            if (dragNameRef.current === item.name) {
              if (dropTarget) setDropTarget(null)
              return
            }
            const rect = event.currentTarget.getBoundingClientRect()
            const side: 'before' | 'after' = event.clientX >= rect.left + rect.width / 2 ? 'after' : 'before'
            if (dropTarget?.name !== item.name || dropTarget.side !== side) setDropTarget({ name: item.name, side })
          } : undefined}
          onDragLeave={canDrag ? () => {
            if (dropTarget?.name === item.name) setDropTarget(null)
          } : undefined}
          onDrop={canDrag ? event => {
            const moved = event.dataTransfer.getData(VIEW_TAB_DRAG) || dragNameRef.current
            const rect = event.currentTarget.getBoundingClientRect()
            const fallbackSide: 'before' | 'after' = event.clientX >= rect.left + rect.width / 2 ? 'after' : 'before'
            const side = dropTarget?.name === item.name ? dropTarget.side : fallbackSide
            clearDrag()
            if (!moved || moved === item.name) return
            event.preventDefault()
            event.stopPropagation()
            configure(value => reorderViews(value, moved, item.name, side))
          } : undefined}
          onDragEnd={canDrag ? clearDrag : undefined}
        />
      ))}
    </div>
    <Popover label="新建视图" trigger={<button type="button" className="base-quiet base-add-view"><Plus size={14} aria-hidden="true" />新建视图</button>}>
      {close => editable
        ? <div className="base-menu-list">{LAYOUTS.map(layout => {
          const Icon = LAYOUT_ICONS[layout]
          return <button type="button" key={layout} onClick={() => { add(layout); close() }}><Icon size={14} />{LAYOUT_LABELS[layout]}</button>
        })}</div>
        : <p className="base-menu-note">{locked ? '数据库已锁定。要新建视图，先在“设置”里解锁。' : '当前是只读预览。进入“沉浸工作”后可以新建和修改视图。'}</p>}
    </Popover>
  </div>
}
