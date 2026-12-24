// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { renderCellContent } from '../src/components/markdown-live-table-cell'

describe('文本属性只读渲染', () => {
  it('保留列表缩进层级，嵌套无序列表按层换标记', () => {
    const host = document.createElement('div')
    renderCellContent(host, '1. 目的<br>4. 支撑：<br>  - 论据一<br>    - 更深<br>  - 论据二<br>5. 结构', { readOnly: true })
    const rows = Array.from(host.querySelectorAll<HTMLElement>('.cm-md-cell-li'))
    expect(rows.map(row => row.style.getPropertyValue('--cell-depth'))).toEqual(['0', '0', '1', '2', '1', '0'])
    expect(rows.map(row => row.querySelector('.cm-md-cell-marker')!.textContent)).toEqual(['1.', '4.', '◦', '▪', '◦', '5.'])
  })
})
