import { EditorState } from '@codemirror/state'
import { describe, expect, it } from 'vitest'
import { mediaRow, moveImage, type MediaDrop } from '../src/components/markdown-media-row'
import { markdownSyntax } from '../src/components/markdown-syntax'

const create = (doc: string) => EditorState.create({ doc, extensions: markdownSyntax() })
const at = (doc: string, name: string) => doc.indexOf(`![${name}]`)
function move(doc: string, name: string, drop: MediaDrop) {
  const state = create(doc)
  const spec = moveImage(state, at(doc, name), drop)
  return spec && state.update(spec).state.doc.toString()
}
const beside = (doc: string, name: string, side: 'left' | 'right'): MediaDrop => ({ kind: 'beside', target: at(doc, name), side })

describe('图片分栏', () => {
  it('只把单独成行的图片当作可分栏', () => {
    const state = create('![a](1.png) ![b](<my 2.png>)\n\n看 ![c](3.png)\n\n- ![d](4.png)\n\n> ![e](5.png)\n\n```\n![f](6.png)\n```\n\n![g](x.dbase)')
    expect(mediaRow(state, 1)).toHaveLength(2)
    for (const line of [3, 5, 7, 10, 13]) expect(mediaRow(state, line)).toBeNull()
  })

  it('拖到另一张图旁边合并成一排，并清掉空出来的行', () => {
    const doc = '前文\n\n![a](1.png)\n\n![b](2.png)\n\n后文'
    expect(move(doc, 'b', beside(doc, 'a', 'right'))).toBe('前文\n\n![a](1.png) ![b](2.png)\n\n后文')
    expect(move(doc, 'b', beside(doc, 'a', 'left'))).toBe('前文\n\n![b](2.png) ![a](1.png)\n\n后文')
    expect(move(doc, 'a', beside(doc, 'b', 'right'))).toBe('前文\n\n![b](2.png) ![a](1.png)\n\n后文')
  })

  it('同一排内换序', () => {
    const doc = '![a](1.png) ![b](2.png) ![c](3.png)'
    expect(move(doc, 'c', beside(doc, 'a', 'left'))).toBe('![c](3.png) ![a](1.png) ![b](2.png)')
  })

  it('拖出来单独成行时前后留空行', () => {
    const doc = '![a](1.png) ![b](2.png)\n后文'
    expect(move(doc, 'b', { kind: 'row', line: 1, side: 'below' })).toBe('![a](1.png)\n\n![b](2.png)\n\n后文')
    expect(move(doc, 'a', { kind: 'row', line: 1, side: 'above' })).toBe('![a](1.png)\n\n![b](2.png)\n后文')
  })

  it('整行移动到文首和文末不多留空行', () => {
    const doc = '甲\n\n![a](1.png)\n\n乙'
    expect(move(doc, 'a', { kind: 'row', line: 1, side: 'above' })).toBe('![a](1.png)\n\n甲\n\n乙')
    expect(move(doc, 'a', { kind: 'row', line: 5, side: 'below' })).toBe('甲\n\n乙\n\n![a](1.png)')
  })

  it('没有实际变化时不改文件', () => {
    const doc = '![a](1.png)\n\n![b](2.png) ![c](3.png)'
    expect(move(doc, 'a', { kind: 'row', line: 1, side: 'below' })).toBeNull()
    expect(move(doc, 'b', beside(doc, 'c', 'left'))).toBeNull()
    expect(move(doc, 'a', beside(doc, 'a', 'right'))).toBeNull()
  })
})
