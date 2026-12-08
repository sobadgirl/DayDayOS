import { useMemo, useState } from 'react'
import { DataGrid, renderTextEditor, type Column } from 'react-data-grid'
import 'react-data-grid/lib/styles.css'
import { delimiterOf, parseCsv, serializeCsv, type Cell, type Sheet } from './csv'
import type { VisualProps } from './kinds'
import './viewers.css'

type Row = { index: number } & Record<string, string | number>
const blank = (): Cell => ({ value: '', quoted: false })

/** 第一行当表头。双击单元格编辑，双击表头改列名。 */
export default function CsvTable({ path, text, readOnly, onChange }: VisualProps) {
  const sheet = useMemo(() => parseCsv(text, delimiterOf(path, text)), [path, text])
  const [active, setActive] = useState<{ row?: number; column?: number }>({})
  const [renaming, setRenaming] = useState<number>()
  const width = sheet.rows.reduce((most, row) => Math.max(most, row.length), 0)
  const editable = !readOnly && Boolean(onChange)

  const commit = (rows: Cell[][]) => onChange?.(serializeCsv({ ...sheet, rows } satisfies Sheet))
  const setCell = (rowIndex: number, column: number, value: string) => {
    const rows = sheet.rows.map(row => row.slice())
    const row = rows[rowIndex]
    while (row.length <= column) row.push(blank())
    if (row[column].value === value) return
    row[column] = { ...row[column], value }
    commit(rows)
  }

  const columns: Column<Row>[] = [
    { key: 'index', name: '', width: 52, frozen: true, cellClass: 'csv-index' },
    ...Array.from({ length: width }, (_, column): Column<Row> => ({
      key: `c${column}`,
      name: sheet.rows[0]?.[column]?.value ?? '',
      resizable: true,
      minWidth: 80,
      editable,
      renderEditCell: editable ? renderTextEditor : undefined,
      renderHeaderCell: () => renaming === column
        ? <input autoFocus className="csv-header-input" defaultValue={sheet.rows[0]?.[column]?.value ?? ''}
            onBlur={event => { setRenaming(undefined); setCell(0, column, event.target.value) }}
            onKeyDown={event => {
              event.stopPropagation()
              if (event.nativeEvent.isComposing) return
              if (event.key === 'Enter') event.currentTarget.blur()
              if (event.key === 'Escape') setRenaming(undefined)
            }} />
        : <span className="csv-header" onDoubleClick={() => { if (editable) setRenaming(column) }}>{sheet.rows[0]?.[column]?.value ?? ''}</span>,
    })),
  ]
  const rows: Row[] = sheet.rows.slice(1).map((cells, position) => {
    const row: Row = { index: position + 1 }
    for (let column = 0; column < width; column++) row[`c${column}`] = cells[column]?.value ?? ''
    return row
  })

  const addRow = () => {
    const next = sheet.rows.slice()
    next.splice(active.row === undefined ? next.length : active.row + 1, 0, Array.from({ length: Math.max(width, 1) }, blank))
    commit(next)
  }
  const addColumn = () => commit(sheet.rows.length ? sheet.rows.map((row, index) => {
    const next = row.slice()
    while (next.length < width) next.push(blank())
    next.push(index === 0 ? { value: `列${width + 1}`, quoted: false } : blank())
    return next
  }) : [[{ value: '列1', quoted: false }]])
  const removeRow = () => { if (active.row) { commit(sheet.rows.filter((_, index) => index !== active.row)); setActive({}) } }
  const removeColumn = () => {
    if (active.column === undefined) return
    commit(sheet.rows.map(row => row.filter((_, index) => index !== active.column)))
    setActive({})
  }

  return <div className="viewer-surface csv-viewer">
    {editable && <div className="viewer-bar">
      <button type="button" onClick={addRow}>添加行</button>
      <button type="button" onClick={addColumn}>添加列</button>
      <button type="button" disabled={!active.row} onClick={removeRow}>删除所选行</button>
      <button type="button" disabled={active.column === undefined} onClick={removeColumn}>删除所选列</button>
    </div>}
    <DataGrid className="rdg-light viewer-grid" columns={columns} rows={rows} getRowKey={(row: Row) => row.index}
      onCellClick={({ row, column }) => setActive({ row: row.index, column: column.key === 'index' ? undefined : Number(column.key.slice(1)) })}
      onRowsChange={(next, { indexes, column }) => {
        const position = Number(column.key.slice(1))
        setCell(next[indexes[0]].index, position, String(next[indexes[0]][column.key] ?? ''))
      }} />
  </div>
}
