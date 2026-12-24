/* 数据库顶部：图标、名称、说明和锁定标记。没有设置任何一项时不占位置。 */
import { Lock } from 'lucide-react'
import { useBase } from '../session'
import { readMeta } from '../model/schema'

export function DatabaseHeader() {
  const { base, locked, setMeta, editable } = useBase()
  const meta = readMeta(base)
  if (!meta.icon && !meta.description && !locked) return null
  return <header className="base-header">
    {meta.icon && <span className="base-header-icon" aria-hidden="true">{meta.icon}</span>}
    {meta.description && <p>{meta.description}</p>}
    {locked && (editable
      ? <button type="button" className="base-quiet" title="点击解锁" onClick={() => setMeta({ locked: false })}><Lock size={13} aria-hidden="true" />已锁定</button>
      : <span className="base-menu-note"><Lock size={13} aria-hidden="true" />已锁定</span>)}
  </header>
}
