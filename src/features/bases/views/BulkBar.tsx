/* 表格选中多行后的批量操作：改一个字段的值，或移到回收站。 */
import { Trash2 } from 'lucide-react'
import { useState } from 'react'
import { Popover } from '../components/Popover'
import { PropertyEditor } from '../components/PropertyEditor'
import { labelOf } from '../model/properties'
import { addOption, isComputed } from '../model/schema'
import { useBase } from '../session'

export function BulkBar({ paths, onDone }: { paths: string[]; onDone: () => void }) {
  const { base, catalog, update, trash, configure, movable } = useBase()
  const [confirming, setConfirming] = useState(false)
  // 逐条写，避免同时发出大量请求。
  const forEach = async (task: (path: string) => Promise<void>) => { for (const path of paths) await task(path) }
  return <div className="base-bulk" role="toolbar" aria-label="批量操作">
    <span>已选 {paths.length} 条</span>
    {catalog.keys.filter(key => !isComputed(catalog.kind(key)) && !['relation', 'files', 'id', 'button'].includes(catalog.kind(key))).map(key => {
      const field = catalog.field(key)
      const kind = catalog.kind(key)
      return <Popover key={key} label={`批量设置${labelOf(base, key)}`} trigger={<button type="button" className="base-quiet">{labelOf(base, key)}</button>}>
        {close => kind === 'checkbox'
          ? <div className="base-menu-list">{[true, false].map(value => <button type="button" key={String(value)} onClick={() => { close(); void forEach(path => update(path, { [key]: value })) }}>{value ? '勾选' : '取消勾选'}</button>)}</div>
          : <PropertyEditor label={labelOf(base, key)} kind={kind} value={undefined} options={catalog.options(key)} close={close}
            onCommit={value => { close(); void forEach(path => update(path, { [key]: value })) }}
            onAddOption={field ? option => configure(addOption(field.name, option)) : undefined} />}
      </Popover>
    })}
    {!movable ? null : confirming
      ? <><span>移到 .trash？</span>
        <button type="button" className="base-quiet" onClick={() => { onDone(); void forEach(trash) }}>确认删除</button>
        <button type="button" className="base-quiet" onClick={() => setConfirming(false)}>取消</button></>
      : <button type="button" className="base-quiet" onClick={() => setConfirming(true)}><Trash2 size={14} aria-hidden="true" />删除</button>}
    <button type="button" className="base-quiet" onClick={onDone}>取消选择</button>
  </div>
}
