import { ArrowLeftToLine, ArrowRightToLine, ChevronLeft, ChevronRight, FilePlus, Layers, MessageSquare, Pin, PinOff, Plus, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { getActiveFileTab, type CloseFileTabsMode, type FileTabsState } from '../features/file-tabs/file-tabs'
import { fileIconFor } from './file-icon'
import { RowContextMenu, type MenuAction } from './SidebarMenu'
import './file-tab-bar.css'

const fileLabel = (path: string) => path.split(/[\\/]/).filter(Boolean).at(-1) ?? path
const TAB_DRAG = 'application/x-daydayos-file-tab'

export type FileTabBarProps = {
  state: FileTabsState
  notice?: string
  onSelect: (id: string) => void
  onClose: (id: string) => void
  onCloseTabs?: (id: string, mode: CloseFileTabsMode) => void
  onTogglePin?: (id: string) => void
  onReorder?: (dragId: string, targetId: string, place: 'before' | 'after') => void
  onNewTab: () => void
  onBack: () => void
  onForward: () => void
  onDismissNotice?: () => void
}

export function FileTabBar({ state, notice, onSelect, onClose, onCloseTabs, onTogglePin, onReorder, onNewTab, onBack, onForward, onDismissNotice }: FileTabBarProps) {
  const activeTab = getActiveFileTab(state)
  const activeRef = useRef<HTMLDivElement | null>(null)
  const dragIdRef = useRef<string | null>(null)
  const [draggingId, setDraggingId] = useState<string | null>(null)
  const [dropTarget, setDropTarget] = useState<{ id: string; side: 'before' | 'after' } | null>(null)
  const backTarget = activeTab && activeTab.historyIndex > 0 ? activeTab.history[activeTab.historyIndex - 1] : undefined
  const forwardTarget = activeTab && activeTab.historyIndex >= 0 && activeTab.historyIndex < activeTab.history.length - 1
    ? activeTab.history[activeTab.historyIndex + 1]
    : undefined

  useEffect(() => {
    activeRef.current?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' })
  }, [state.activeId, state.tabs.length])

  const clearDrag = () => {
    dragIdRef.current = null
    setDraggingId(null)
    setDropTarget(null)
  }
  const canDragTab = Boolean(onReorder && state.tabs.length > 1)
  const isTabDrag = (types: readonly string[]) => Boolean(dragIdRef.current) || types.includes(TAB_DRAG)

  return (
    <div className="ftb-wrap">
      <div className="ftb-bar" aria-label="文件标签栏">
        <div className="ftb-nav">
          <button
            type="button"
            className="ftb-icon-btn"
            aria-label="标签内后退"
            title={backTarget ? `后退到 ${fileLabel(backTarget.path)}` : '没有可后退的文件'}
            disabled={!backTarget}
            onClick={onBack}
          >
            <ChevronLeft size={15} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="ftb-icon-btn"
            aria-label="标签内前进"
            title={forwardTarget ? `前进到 ${fileLabel(forwardTarget.path)}` : '没有可前进的文件'}
            disabled={!forwardTarget}
            onClick={onForward}
          >
            <ChevronRight size={15} aria-hidden="true" />
          </button>
        </div>
        <div
          className="ftb-strip"
          role="tablist"
          aria-label="已打开的文件标签"
          onDragOver={canDragTab ? event => {
            if (!isTabDrag(event.dataTransfer.types)) return
            event.preventDefault()
            event.dataTransfer.dropEffect = 'move'
          } : undefined}
          onDrop={canDragTab ? event => {
            if (event.target !== event.currentTarget) return
            const moved = event.dataTransfer.getData(TAB_DRAG) || dragIdRef.current
            const last = state.tabs[state.tabs.length - 1]
            clearDrag()
            if (moved && last && moved !== last.id) {
              event.preventDefault()
              onReorder?.(moved, last.id, 'after')
            }
          } : undefined}
        >
          {state.tabs.map((tab, index) => {
            const active = tab.id === state.activeId
            const isEmpty = tab.path === null
            const isPinned = Boolean(tab.pinned)
            const hasClosableOthers = state.tabs.some(item => item.id !== tab.id && !item.pinned)
            const hasClosableLeft = state.tabs.slice(0, index).some(item => !item.pinned)
            const hasClosableRight = state.tabs.slice(index + 1).some(item => !item.pinned)
            const label = isEmpty ? '新标签页' : fileLabel(tab.path!)
            const icon = isEmpty ? null : fileIconFor(label)
            const sourceLabel = tab.source === 'chat' ? 'AI 对话' : tab.source === 'tree' ? '目录树' : ''
            const tooltip = isEmpty
              ? `${isPinned ? '已固定 · ' : ''}空白标签页：从左侧目录或 AI 对话选择文件`
              : `${isPinned ? '已固定 · ' : ''}${tab.path}\n来源：${sourceLabel}\n按住 Alt/Option 点击文件可强制新开标签`
            const menuGroups: MenuAction[][] = [
              [
                ...(onTogglePin ? [{ label: isPinned ? '取消固定' : '固定标签页', icon: isPinned ? PinOff : Pin, onSelect: () => onTogglePin(tab.id) }] : []),
                { label: '关闭标签页', icon: X, disabled: isPinned, onSelect: () => onClose(tab.id) },
              ],
              onCloseTabs ? [
                { label: '关闭其他标签页', icon: Layers, disabled: !hasClosableOthers, onSelect: () => onCloseTabs(tab.id, 'others') },
                { label: '关闭左侧标签页', icon: ArrowLeftToLine, disabled: !hasClosableLeft, onSelect: () => onCloseTabs(tab.id, 'left') },
                { label: '关闭右侧标签页', icon: ArrowRightToLine, disabled: !hasClosableRight, onSelect: () => onCloseTabs(tab.id, 'right') },
              ] : [],
            ]
            const tabNode = (
              <div
                key={tab.id}
                ref={active ? activeRef : undefined}
                className="ftb-tab"
                data-active={active || undefined}
                data-pinned={isPinned || undefined}
                data-source={tab.source ?? 'empty'}
                data-dragging={draggingId === tab.id || undefined}
                data-drop-side={dropTarget?.id === tab.id ? dropTarget.side : undefined}
                draggable={canDragTab}
                onDragStart={canDragTab ? event => {
                  dragIdRef.current = tab.id
                  setDraggingId(tab.id)
                  event.dataTransfer.effectAllowed = 'move'
                  event.dataTransfer.setData(TAB_DRAG, tab.id)
                } : undefined}
                onDragOver={canDragTab ? event => {
                  if (!isTabDrag(event.dataTransfer.types)) return
                  event.preventDefault()
                  event.dataTransfer.dropEffect = 'move'
                  if (dragIdRef.current === tab.id) {
                    if (dropTarget) setDropTarget(null)
                    return
                  }
                  const rect = event.currentTarget.getBoundingClientRect()
                  const side: 'before' | 'after' = event.clientX >= rect.left + rect.width / 2 ? 'after' : 'before'
                  if (dropTarget?.id !== tab.id || dropTarget.side !== side) setDropTarget({ id: tab.id, side })
                } : undefined}
                onDragLeave={canDragTab ? event => {
                  if (event.currentTarget.contains(event.relatedTarget as Node | null)) return
                  if (dropTarget?.id === tab.id) setDropTarget(null)
                } : undefined}
                onDrop={canDragTab ? event => {
                  const moved = event.dataTransfer.getData(TAB_DRAG) || dragIdRef.current
                  const rect = event.currentTarget.getBoundingClientRect()
                  const fallbackSide: 'before' | 'after' = event.clientX >= rect.left + rect.width / 2 ? 'after' : 'before'
                  const side = dropTarget?.id === tab.id ? dropTarget.side : fallbackSide
                  clearDrag()
                  if (!moved || moved === tab.id) return
                  event.preventDefault()
                  event.stopPropagation()
                  onReorder?.(moved, tab.id, side)
                } : undefined}
                onDragEnd={canDragTab ? clearDrag : undefined}
                onMouseDown={event => {
                  if (event.button === 1) event.preventDefault()
                }}
                onAuxClick={event => {
                  if (event.button === 1 && !isPinned) {
                    event.preventDefault()
                    onClose(tab.id)
                  }
                }}
              >
                <button
                  type="button"
                  role="tab"
                  className="ftb-tab-main"
                  aria-selected={active}
                  title={tooltip}
                  onClick={() => onSelect(tab.id)}
                >
                  <span className="ftb-tab-icon" style={icon ? { color: icon.tone } : undefined} aria-hidden="true">
                    {icon ? <icon.icon size={13} /> : <FilePlus size={13} />}
                  </span>
                  {tab.source === 'chat' && (
                    <span className="ftb-source-badge" aria-label="来自 AI 对话">
                      <MessageSquare size={10} aria-hidden="true" />
                    </span>
                  )}
                  <span className="ftb-tab-label">{label}</span>
                </button>
                {isPinned ? (
                  <span className="ftb-pin" aria-label="已固定" title="已固定（右键可取消固定）">
                    <Pin size={11} aria-hidden="true" />
                  </span>
                ) : (
                  <button
                    type="button"
                    className="ftb-close"
                    draggable={false}
                    aria-label={`关闭 ${label}`}
                    title={`关闭 ${label}`}
                    onClick={event => {
                      event.stopPropagation()
                      onClose(tab.id)
                    }}
                  >
                    <X size={12} aria-hidden="true" />
                  </button>
                )}
              </div>
            )
            return <RowContextMenu key={tab.id} groups={menuGroups}>{tabNode}</RowContextMenu>
          })}
        </div>
        <button
          type="button"
          className="ftb-icon-btn ftb-add"
          aria-label="新建空白标签"
          title="新建空白标签（也可按住 Alt/Option 点击文件新开标签）"
          onClick={onNewTab}
        >
          <Plus size={15} aria-hidden="true" />
        </button>
      </div>
      {notice && (
        <div className="ftb-notice" role="status">
          <span>{notice}</span>
          {onDismissNotice && (
            <button type="button" className="ftb-notice-close" aria-label="知道了" onClick={onDismissNotice}>
              <X size={12} aria-hidden="true" />
            </button>
          )}
        </div>
      )}
    </div>
  )
}
