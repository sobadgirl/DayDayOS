// @vitest-environment jsdom
import { autocompletion } from '@codemirror/autocomplete'
import { ensureSyntaxTree } from '@codemirror/language'
import { EditorState } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { deleteBlock, duplicateBlock, moveBlock, resolveBlockAtLine } from '../src/components/markdown-blocks'
import { markdownLivePreview } from '../src/components/markdown-live-preview'
import { createSlashSource } from '../src/components/markdown-slash'
import { markdownSyntax } from '../src/components/markdown-syntax'

let view: EditorView | null = null
afterEach(() => {
  view?.destroy()
  view = null
  document.body.innerHTML = ''
})

function makeState(doc: string, readOnly = false) {
  const state = EditorState.create({
    doc,
    extensions: [markdownSyntax(), EditorState.readOnly.of(readOnly)],
  })
  ensureSyntaxTree(state, doc.length, 5000)
  return state
}

function openLive(doc: string, readOnly = false) {
  view = new EditorView({
    parent: document.body,
    state: EditorState.create({
      doc,
      extensions: [
        markdownSyntax(),
        autocompletion({ override: [createSlashSource()] }),
        EditorState.readOnly.of(readOnly),
        markdownLivePreview({ openLink: vi.fn(), wiki: { scope: () => undefined } }),
      ],
    }),
  })
  ensureSyntaxTree(view.state, doc.length, 5000)
  return view
}

describe('markdown-blocks 逻辑块识别', () => {
  it('跳过 YAML front matter，不把元数据当成可拖动块', () => {
    const state = makeState('---\ntitle: 测试\ntags: [a]\n---\n\n正文段落')
    expect(resolveBlockAtLine(state, 1)).toBeNull()
    expect(resolveBlockAtLine(state, 4)).toBeNull()
    expect(resolveBlockAtLine(state, 6)).toMatchObject({ firstLine: 6, lastLine: 6, kind: 'paragraph' })
  })

  it('列表父项包含其所有缩进子项，悬停子项只选中子项自身', () => {
    const doc = [
      '- 父项 A',
      '  - 子项 A1',
      '    - 孙项 A1a',
      '  - 子项 A2',
      '- 父项 B',
    ].join('\n')
    const state = makeState(doc)

    // 第 1 行：父项 A 覆盖 1..4 行
    expect(resolveBlockAtLine(state, 1)).toMatchObject({ firstLine: 1, lastLine: 4, kind: 'list', indent: 0 })
    // 第 2 行：子项 A1 覆盖 2..3 行（含孙项 A1a）
    expect(resolveBlockAtLine(state, 2)).toMatchObject({ firstLine: 2, lastLine: 3, kind: 'list', indent: 2 })
    // 第 4 行：子项 A2 只有第 4 行
    expect(resolveBlockAtLine(state, 4)).toMatchObject({ firstLine: 4, lastLine: 4, kind: 'list', indent: 2 })
    // 第 5 行：父项 B 只有第 5 行
    expect(resolveBlockAtLine(state, 5)).toMatchObject({ firstLine: 5, lastLine: 5, kind: 'list', indent: 0 })
  })

  it('代码块、表格、引用块识别为多行整体', () => {
    const doc = [
      '```ts',
      'const a = 1',
      '```',
      '',
      '| A | B |',
      '| --- | --- |',
      '| 1 | 2 |',
      '',
      '> 引用第一行',
      '> 引用第二行',
    ].join('\n')
    const state = makeState(doc)

    expect(resolveBlockAtLine(state, 2)).toMatchObject({ firstLine: 1, lastLine: 3, kind: 'code' })
    expect(resolveBlockAtLine(state, 6)).toMatchObject({ firstLine: 5, lastLine: 7, kind: 'table' })
    expect(resolveBlockAtLine(state, 10)).toMatchObject({ firstLine: 9, lastLine: 10, kind: 'quote' })
  })
})

describe('markdown-blocks 移动、复制与删除', () => {
  it('拖动列表父项时连同子项一起往下/往上移动', () => {
    const doc = [
      '- 第一项',
      '  - 子项 1',
      '  - 子项 2',
      '- 第二项',
      '普通段落',
    ].join('\n')
    let state = makeState(doc)
    const block = resolveBlockAtLine(state, 1)!
    const down = moveBlock(state, block, 5, 'after')
    expect(down).not.toBeNull()
    state = state.update(down!).state
    expect(state.doc.toString()).toBe([
      '- 第二项',
      '普通段落',
      '- 第一项',
      '  - 子项 1',
      '  - 子项 2',
    ].join('\n'))

    // 再把普通段落拖到最前面
    const para = resolveBlockAtLine(state, 2)!
    const up = moveBlock(state, para, 1, 'before')
    expect(up).not.toBeNull()
    state = state.update(up!).state
    expect(state.doc.toString()).toBe([
      '普通段落',
      '- 第二项',
      '- 第一项',
      '  - 子项 1',
      '  - 子项 2',
    ].join('\n'))
  })

  it('不允许拖到自身内部或 front matter 之前', () => {
    const state = makeState('---\ntitle: x\n---\n第一段\n第二段')
    const para = resolveBlockAtLine(state, 4)!
    expect(moveBlock(state, para, 4, 'before')).toBeNull()
    expect(moveBlock(state, para, 4, 'after')).toBeNull()
    // 尝试拖到第 1 行（front matter 前）会被钳制到 front matter 之后，等价于原位
    expect(moveBlock(state, para, 1, 'before')).toBeNull()
  })

  it('创建副本与删除块保持文档换行整洁', () => {
    let state = makeState('标题\n- 父\n  - 子\n结尾')
    const listBlock = resolveBlockAtLine(state, 2)!
    state = state.update(duplicateBlock(state, listBlock)).state
    expect(state.doc.toString()).toBe('标题\n- 父\n  - 子\n- 父\n  - 子\n结尾')

    const secondCopy = resolveBlockAtLine(state, 4)!
    state = state.update(deleteBlock(state, secondCopy)).state
    expect(state.doc.toString()).toBe('标题\n- 父\n  - 子\n结尾')
  })
})

describe('markdown-block-handle UI 交互', () => {
  it('在实时预览下挂载手柄，只读模式下不打开菜单', () => {
    const editor = openLive('# 标题\n\n第一段', false)
    const handle = editor.scrollDOM.querySelector('.md-block-handle') as HTMLDivElement | null
    expect(handle).not.toBeNull()
    expect(handle?.hidden).toBe(true)

    const roEditor = openLive('# 标题', true)
    const roHandle = roEditor.scrollDOM.querySelector('.md-block-handle') as HTMLDivElement | null
    expect(roHandle?.hidden).toBe(true)
  })
})
