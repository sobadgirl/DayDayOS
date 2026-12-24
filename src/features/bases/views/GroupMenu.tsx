/* 分组（表格分组头、看板列头）的菜单：调整顺序、隐藏。隐藏的分组在“设置”里恢复。 */
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, EyeOff, MoreHorizontal } from 'lucide-react'
import { Popover } from '../components/Popover'
import { setOptions } from '../model/config'
import { useBase } from '../session'
import { hiddenGroupsOf } from './groups'

export function GroupMenu({ names, name, sideways = false }: { names: string[]; name: string; sideways?: boolean }) {
  const { view, configure, editable, locked } = useBase()
  if (!editable || locked) return null
  const index = names.indexOf(name)
  const move = (offset: number, close: () => void) => {
    const next = [...names]
    next.splice(index + offset, 0, ...next.splice(index, 1))
    configure(setOptions(view.name, { groupSort: next }))
    close()
  }
  const [Before, After] = sideways ? [ArrowLeft, ArrowRight] : [ArrowUp, ArrowDown]
  return <Popover label={`分组“${name}”的操作`} trigger={<button type="button" className="base-icon-button" aria-label={`分组“${name}”的操作`}><MoreHorizontal size={14} /></button>}>
    {close => <div className="base-menu-list">
      <button type="button" disabled={index <= 0} onClick={() => move(-1, close)}><Before size={14} />{sideways ? '左移' : '上移'}</button>
      <button type="button" disabled={index < 0 || index >= names.length - 1} onClick={() => move(1, close)}><After size={14} />{sideways ? '右移' : '下移'}</button>
      <button type="button" onClick={() => { configure(setOptions(view.name, { hiddenGroups: [...hiddenGroupsOf(view), name] })); close() }}><EyeOff size={14} />隐藏分组</button>
    </div>}
  </Popover>
}
