/* 导出当前视图为 CSV，或从 CSV 逐行新建记录。 */
import { Download, Upload } from 'lucide-react'
import { useRef, useState } from 'react'
import { cellValue, parseCsv, safeTitle, TITLE_HEADERS, toCsv } from '../model/csv'
import { labelOf } from '../model/properties'
import { addFields, addOption, hasOptions, newField } from '../model/schema'
import { useBase } from '../session'

const MAX_ROWS = 1000

export function CsvTools() {
  const { base, view, result, vault, catalog, editable, locked, configure, importRecords, recordName } = useBase()
  const input = useRef<HTMLInputElement>(null)
  const [pending, setPending] = useState<{ header: string[]; rows: string[][] }>()
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)

  const download = () => {
    const keys = catalog.keys.filter(key => catalog.kind(key) !== 'button')
    const rows = result.rows.map(row => [recordName(row.path), ...keys.map(key => vault.file(row.path)?.values[key])])
    const url = URL.createObjectURL(new Blob([toCsv(['名称', ...keys.map(key => labelOf(base, key))], rows)], { type: 'text/csv;charset=utf-8' }))
    const link = document.createElement('a')
    link.href = url
    link.download = `${view.name}.csv`
    link.click()
    URL.revokeObjectURL(url)
  }

  const read = async (file: File) => {
    setMessage('')
    const [header, ...rows] = parseCsv(await file.text())
    if (!header || !rows.length) { setMessage('这个文件里没有可导入的数据行。'); return }
    if (rows.length > MAX_ROWS) { setMessage(`一次最多导入 ${MAX_ROWS} 行，这个文件有 ${rows.length} 行。`); return }
    setPending({ header: header.map(item => item.trim()), rows })
  }

  // 表头按属性名或显示名对应；“名称”列作为记录名；对不上的列按文本属性新增。
  const matchOf = (header: string) => catalog.keys.find(key => key === header || labelOf(base, key) === header)
  const titleColumn = pending?.header.findIndex(item => TITLE_HEADERS.includes(item.toLowerCase())) ?? -1
  const added = pending ? pending.header.filter((item, index) => item && index !== titleColumn && !matchOf(item)) : []

  const run = async () => {
    if (!pending) return
    setBusy(true)
    const mapping = pending.header.map((header, index) => index === titleColumn ? undefined : matchOf(header) ?? (added.includes(header) ? header : undefined))
    const records = pending.rows.map(row => ({
      title: safeTitle(row[titleColumn < 0 ? 0 : titleColumn] ?? '') || undefined,
      changes: Object.fromEntries(mapping.flatMap((key, index) => {
        const value = key ? cellValue(catalog.kind(key), row[index] ?? '') : undefined
        return value === undefined ? [] : [[key!, value]]
      })),
    }))
    if (!locked && catalog.defined) {
      if (added.length) configure(addFields(added.map(name => newField(name, 'text'))))
      // 单选、多选里出现的新值补进选项，颜色才对得上。
      for (const key of new Set(mapping)) if (key && catalog.field(key) && hasOptions(catalog.kind(key)) && catalog.kind(key) !== 'person') {
        for (const value of new Set(records.flatMap(record => [record.changes[key] ?? []].flat().map(String)))) configure(addOption(key, value))
      }
    }
    const done = await importRecords(records)
    setMessage(`已导入 ${done} 条记录。`)
    setPending(undefined)
    setBusy(false)
  }

  return <div className="base-csv">
    <div className="base-editor-actions">
      <button type="button" onClick={download}><Download size={13} aria-hidden="true" />导出 CSV</button>
      {editable && <button type="button" disabled={busy} onClick={() => input.current?.click()}><Upload size={13} aria-hidden="true" />导入 CSV…</button>}
    </div>
    <input ref={input} type="file" accept=".csv,text/csv" hidden aria-label="选择 CSV 文件" onChange={event => {
      const file = event.target.files?.[0]
      event.target.value = ''
      if (file) void read(file).catch(() => setMessage('读不了这个文件。'))
    }} />
    {pending && <div className="base-panel-confirm" role="alert">
      <span>将新建 {pending.rows.length} 条记录{added.length ? `，并新增属性：${added.join('、')}` : ''}。</span>
      <button type="button" disabled={busy} onClick={() => void run()}>{busy ? '正在导入…' : '导入'}</button>
      <button type="button" disabled={busy} onClick={() => setPending(undefined)}>取消</button>
    </div>}
    {message && <p className="base-menu-note" role="status">{message}</p>}
  </div>
}
