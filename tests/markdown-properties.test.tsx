// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { LiveFileSession } from '../src/components/LiveFileSession'
import { MarkdownPropertiesPanel } from '../src/components/MarkdownPropertiesPanel'
import { parseMarkdownImage, parseMarkdownImageList } from '../src/components/markdown-image-syntax'
import { renderCellContent } from '../src/components/markdown-live-table-cell'
import { SessionContext } from '../src/features/bases/session'
import { ValueView } from '../src/features/bases/components/ValueView'
import { EditorAssetContext } from '../src/features/editor-assets/service'
import { WikiScope } from '../src/features/wiki-links/wiki-links'
import {
  createSplitBodyEngine,
  joinHeadAndBody,
  splitMarkdownFrontmatter,
} from '../src/features/doc-properties/split-body'
import { LiveFileSync } from '../src/features/live-file/sync-engine'

beforeEach(() => {
  if (typeof globalThis.ResizeObserver === 'undefined') {
    vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} })
  }
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('frontmatter 与正文统一分离层', () => {
  it('只拆开合法 YAML 对象，并保证 rawHead + body 与原文逐字节一致', () => {
    const raw = '---\n_id: 01ABC\n状态: 进行中\n标签:\n  - 方案\n---\n\n# 正文\n你好\n'
    const split = splitMarkdownFrontmatter(raw)
    expect(split.hasFrontmatter).toBe(true)
    expect(split.rawHead + split.body).toBe(raw)
    expect(split.body).toBe('\n# 正文\n你好\n')
    expect(split.entries.map(([k]) => k)).toEqual(['_id', '状态', '标签'])

    const fakeHr = '---\n\n---\n\n正文'
    expect(splitMarkdownFrontmatter(fakeHr).hasFrontmatter).toBe(false)
    expect(splitMarkdownFrontmatter(fakeHr).body).toBe(fakeHr)

    const brokenYaml = '---\n: [oops\n---\n正文'
    expect(splitMarkdownFrontmatter(brokenYaml).hasFrontmatter).toBe(false)
    expect(splitMarkdownFrontmatter(brokenYaml).body).toBe(brokenYaml)

    expect(joinHeadAndBody('---\na: 1\n---', '')).toBe('---\na: 1\n---')
    expect(joinHeadAndBody('---\na: 1\n---', '正文')).toBe('---\na: 1\n---\n正文')
  })

  it('createSplitBodyEngine 改正文保留属性，改属性不触发正文远程刷新', () => {
    const initial = '---\n_id: 01ABC\n状态: 草稿\n---\n\n第一行'
    const sync = new LiveFileSync(initial, { read: async () => ({ text: initial }), write: async () => undefined })
    const body = createSplitBodyEngine(sync)
    const remote = vi.fn()
    body.onRemote(remote)

    expect(body.getState().text).toBe('\n第一行')
    body.edit('\n第二行')
    expect(sync.getState().text).toBe('---\n_id: 01ABC\n状态: 草稿\n---\n\n第二行')

    // 只改头部属性，正文没变，不应触发正文编辑器远程替换。
    sync.replace('---\n_id: 01ABC\n状态: 完成\n---\n\n第二行')
    expect(remote).not.toHaveBeenCalled()

    // 外部改了正文，应触发正文远程替换。
    sync.replace('---\n_id: 01ABC\n状态: 完成\n---\n\n外部正文')
    expect(remote).toHaveBeenCalledWith('\n外部正文')
    void sync.dispose()
  })
})

describe('MarkdownPropertiesPanel', () => {
  it('普通文本属性与 .dbase 共用同一套多行 Markdown 渲染，保留换行与列表', async () => {
    const onSet = vi.fn()
    render(
      <MarkdownPropertiesPanel
        allEntries={[
          ['内容策划', '1. 目的：专业类\n2. 支撑：\n  - 论据一\n  - 论据二'],
        ]}
        editable
        onSet={onSet}
        onRename={vi.fn()}
      />,
    )

    const row = document.querySelector('[data-prop-key="内容策划"]') as HTMLElement
    const items = [...row.querySelectorAll<HTMLElement>('.cm-md-cell-li')]
    expect(items).toHaveLength(4)
    expect(items.map(item => item.querySelector('.cm-md-cell-marker')?.textContent)).toEqual(['1.', '2.', '◦', '◦'])
    // 双击打开多行 CodeMirror 编辑器，不会把多行压成单行
    fireEvent.doubleClick(within(row).getByRole('button', { name: '编辑属性 内容策划' }))
    const editor = await waitFor(() => {
      const el = document.querySelector('.base-inline-editor .cm-content[aria-label="属性 内容策划"]')
      expect(el).not.toBeNull()
      return el!
    })
    expect(editor.querySelectorAll('.cm-line')).toHaveLength(4)
  })

  it('MarkdownPropertiesPanel 正常渲染文档 ID 和创建时间且不可编辑/删除，普通属性可增删改，其他下划线键隐藏', async () => {
    const onSet = vi.fn()
    const onRename = vi.fn()
    render(
      <MarkdownPropertiesPanel
        allEntries={[
          ['_id', '01ABCDEF1234'],
          ['_secret', 'hidden'],
          ['创建时间', '2026-12-20 08:00'],
          ['状态', '进行中'],
          ['完成', false],
          ['标签', ['一', '二']],
        ]}
        editable
        onSet={onSet}
        onRename={onRename}
      />,
    )

    expect(screen.getByText('文档 ID')).toBeTruthy()
    expect(screen.getByText('01ABCDEF1234')).toBeTruthy()
    expect(screen.getByText('创建时间')).toBeTruthy()
    expect(screen.getByText('2026-12-20 08:00')).toBeTruthy()
    expect(screen.queryByText('_secret')).toBeNull()
    expect(screen.queryByRole('button', { name: '删除属性 文档 ID' })).toBeNull()
    expect(screen.queryByRole('button', { name: '删除属性 创建时间' })).toBeNull()
    expect(screen.queryByRole('textbox', { name: '属性 文档 ID' })).toBeNull()
    expect(screen.queryByRole('textbox', { name: '属性 创建时间' })).toBeNull()

    const statusTrigger = screen.getByRole('button', { name: '编辑属性 状态' })
    expect(statusTrigger.textContent).toBe('进行中')
    fireEvent.doubleClick(statusTrigger)
    const statusEditor = await waitFor(() => {
      const el = document.querySelector('.base-inline-editor .cm-content[aria-label="属性 状态"]')
      expect(el).not.toBeNull()
      return el!
    })
    expect(statusEditor.textContent).toBe('进行中')
    // 取消编辑（Escape）不触发写入
    fireEvent.keyDown(statusEditor, { key: 'Escape' })
    await waitFor(() => expect(document.querySelector('.base-inline-editor')).toBeNull())
    expect(onSet).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('checkbox', { name: '属性 完成' }))
    expect(onSet).toHaveBeenCalledWith('完成', true)

    fireEvent.click(screen.getByRole('button', { name: '删除属性 状态' }))
    expect(onSet).toHaveBeenCalledWith('状态', undefined)

    fireEvent.click(screen.getByRole('button', { name: '添加属性' }))
    fireEvent.change(screen.getByRole('textbox', { name: '新属性名' }), { target: { value: '_bad' } })
    fireEvent.click(screen.getByRole('button', { name: '添加' }))
    expect(screen.getByRole('alert').textContent).toContain('下划线')

    fireEvent.change(screen.getByRole('textbox', { name: '新属性名' }), { target: { value: '优先级' } })
    fireEvent.change(screen.getByRole('textbox', { name: '新属性值' }), { target: { value: '高' } })
    fireEvent.click(screen.getByRole('button', { name: '添加' }))
    expect(onSet).toHaveBeenCalledWith('优先级', '高')
  })

  it('关联属性只显示名称、点击打开，移除或追加混合文字项时保留其余关联原样不破坏编号', () => {
    const refA = '[第二期 初一秋季语文古诗词班](<../05 班级管理/第二期 初一秋季语文古诗词班.md> "id:01MAEY8785JG84KJ")'
    const refB = '[初一数学提高班](<../05 班级管理/初一数学提高班.md> "id:01MATH9999999999")'
    const onSet = vi.fn()
    const onOpenRef = vi.fn()

    render(
      <MarkdownPropertiesPanel
        allEntries={[
          ['主班', refA],
          ['在上的班', [refA, '插班生', refB]],
          ['普通标签', ['语文', '重点']],
        ]}
        editable
        onSet={onSet}
        onRename={vi.fn()}
        onOpenRef={onOpenRef}
      />,
    )

    // 不暴露原始 Markdown 链接代码和 id 串。
    expect(document.body.textContent).not.toContain('01MAEY8785JG84KJ')
    expect(document.body.textContent).not.toContain('../05 班级管理')

    // 点击名字触发 onOpenRef。
    const classButtons = screen.getAllByRole('button', { name: '第二期 初一秋季语文古诗词班' })
    expect(classButtons).toHaveLength(2)
    fireEvent.click(classButtons[0])
    expect(onOpenRef).toHaveBeenCalledWith(
      {
        kind: 'markdown',
        path: '../05 班级管理/第二期 初一秋季语文古诗词班.md',
        label: '第二期 初一秋季语文古诗词班',
        id: '01MAEY8785JG84KJ',
      },
      refA,
    )

    // 移除混合数组里的一个关联项，其余普通文字和另一个关联项（含编号）原样写回。
    const removeMathBtn = screen.getByRole('button', { name: '移除 初一数学提高班' })
    fireEvent.click(removeMathBtn)
    expect(onSet).toHaveBeenCalledWith('在上的班', [refA, '插班生'])

    // 在混合数组里追加普通文字项，不改动已有带编号的关联项。
    fireEvent.click(screen.getByRole('button', { name: '添加 在上的班' }))
    const addInput = screen.getByRole('textbox', { name: '添加 在上的班' })
    fireEvent.change(addInput, { target: { value: '走读' } })
    fireEvent.blur(addInput)
    expect(onSet).toHaveBeenCalledWith('在上的班', [refA, '插班生', refB, '走读'])

    // 单个关联项可单独移除清空。
    const singleRow = document.querySelector('[data-prop-key="主班"]') as HTMLElement
    fireEvent.click(within(singleRow).getByRole('button', { name: '移除 第二期 初一秋季语文古诗词班' }))
    expect(onSet).toHaveBeenCalledWith('主班', '')

    // 普通标签数组保持原有逗号编辑行为。
    fireEvent.click(screen.getByRole('button', { name: '属性 普通标签' }))
    const tagInput = screen.getByRole('textbox', { name: '属性 普通标签' }) as HTMLInputElement
    expect(tagInput.value).toBe('语文, 重点')
  })
})

describe('LiveFileSession 关联属性跳转与编号找回', () => {
  it('直接打开笔记时点击关联属性打开目标；路径失效但有 id 时按编号找回并给出失效提示', async () => {
    const refA = '[第二期 初一秋季语文古诗词班](<../05 班级管理/第二期 初一秋季语文古诗词班.md> "id:01MAEY8785JG84KJ")'
    const initial = `---\n_id: 01STU\n在上的班:\n  - '${refA}'\n---\n\n正文`
    const onOpenLink = vi.fn()
    let missing = false
    const fetched = vi.fn(async (input: string, init?: RequestInit) => {
      if (input.startsWith('/api/fs/download?') && init?.method === 'HEAD') {
        return new Response(null, { status: missing ? 404 : 200 })
      }
      if (input.endsWith('/docs/find')) {
        return Response.json({
          documents: [{ path: '/proj/05 班级管理/已改名古诗词班.md', id: '01MAEY8785JG84KJ' }],
        })
      }
      if (input.startsWith('/api/fs/read-text?')) {
        return Response.json({ text: '# 目标班级' })
      }
      return Response.json({})
    })
    vi.stubGlobal('fetch', fetched)

    render(
      <WikiScope.Provider value={{ profile: 'writer', root: '/proj', search: vi.fn(async () => []) }}>
        <EditorAssetContext.Provider value={{ projectId: 'p1', owner: 'writer' }}>
          <LiveFileSession
            file={{ path: '/proj/06 学生管理/初一 余承泽.md', text: initial, binary: false, truncated: false }}
            source={{ io: { read: async () => ({ text: initial }), write: async () => undefined } }}
            defaultView="live"
            onOpenLink={onOpenLink}
          />
        </EditorAssetContext.Provider>
      </WikiScope.Provider>,
    )

    // 目标存在时，点击名字解析相对路径并打开目标。
    const refBtn = screen.getByRole('button', { name: '第二期 初一秋季语文古诗词班' })
    fireEvent.click(refBtn)
    await waitFor(() => expect(fetched).toHaveBeenCalledWith(
      expect.stringContaining(encodeURIComponent('/proj/05 班级管理/第二期 初一秋季语文古诗词班.md')),
      expect.objectContaining({ method: 'HEAD' }),
    ))

    // 路径失效但带 id 时，通过 docs/find 按编号找回并显示现有风格提示条。
    missing = true
    fireEvent.click(refBtn)
    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toContain('按链接里的编号找到了这篇文档')
    expect(alert.textContent).toContain('已改名古诗词班.md')
  })
})

describe('LiveFileSession 统一分离与嵌入模式', () => {
  it('普通 .md 编辑态上方显示可编辑属性，源码态保留完整 YAML 原文', async () => {
    const initial = '---\n_id: 01XYZ\n状态: 进行中\n---\n\n# 标题\n正文内容'
    render(
      <LiveFileSession
        file={{ path: '/p/笔记.md', text: initial, binary: false, truncated: false }}
        source={{ io: { read: async () => ({ text: initial }), write: async () => undefined } }}
        defaultView="live"
      />,
    )

    expect(screen.getByRole('region', { name: '文档属性' })).toBeTruthy()
    expect(screen.getByText('文档 ID')).toBeTruthy()
    expect(screen.getByText('01XYZ')).toBeTruthy()

    const editor = await waitFor(() => {
      const el = document.querySelector('.cm-content')
      expect(el).not.toBeNull()
      return el!
    })
    // 编辑态编辑器里只有正文，不含 frontmatter。
    expect(editor.textContent).not.toContain('01XYZ')
    expect(editor.textContent).toContain('正文内容')

    // 切到源码态恢复完整原文。
    fireEvent.click(screen.getByRole('button', { name: '源码' }))
    await waitFor(() => {
      const el = document.querySelector('.cm-content')
      expect(el?.textContent).toContain('_id: 01XYZ')
    })
  })

  it('嵌入模式（.dbase 记录弹窗）不显示切换按钮、标题和重复属性区，只读态保持只读', async () => {
    const { container } = render(
      <LiveFileSession
        embedded
        file={{ path: '/p/记录.md', text: '正文内容', binary: false, truncated: false }}
        defaultView="reading"
      />,
    )

    expect(screen.queryByRole('group', { name: '文件显示方式' })).toBeNull()
    expect(screen.queryByRole('region', { name: '文档属性' })).toBeNull()
    expect(within(container).queryByRole('button', { name: '源码' })).toBeNull()
    await waitFor(() => expect(container.querySelector('.live-code-editor[data-readonly="true"]')).not.toBeNull())
    expect(container.querySelector('.cm-content')?.textContent).toContain('正文内容')
  })
})

describe('属性区标准 Markdown 图片语法解析与缩略图渲染', () => {
  it('只解析标准 Markdown 图片语法，拒绝 Obsidian 双链、无地址、普通链接与 .dbase 嵌入', () => {
    expect(parseMarkdownImage('![封面](附件/a.png)')).toEqual({
      alt: '封面',
      src: '附件/a.png',
      title: undefined,
      raw: '![封面](附件/a.png)',
    })
    expect(parseMarkdownImage('![](<../图片/带 空格.png> "标题")')).toEqual({
      alt: '',
      src: '../图片/带 空格.png',
      title: '标题',
      raw: '![](<../图片/带 空格.png> "标题")',
    })
    expect(parseMarkdownImage('![a\\[1\\]](a(1).png)')).toEqual({
      alt: 'a[1]',
      src: 'a(1).png',
      title: undefined,
      raw: '![a\\[1\\]](a(1).png)',
    })
    expect(parseMarkdownImageList('![一](1.png) ![二](2.png)')).toHaveLength(2)

    expect(parseMarkdownImage('![[a.png]]')).toBeNull()
    expect(parseMarkdownImage('![[a.png|300]]')).toBeNull()
    expect(parseMarkdownImage('![只有文字]')).toBeNull()
    expect(parseMarkdownImage('[普通链接](a.png)')).toBeNull()
    expect(parseMarkdownImage('![]()')).toBeNull()
    expect(parseMarkdownImage('![数据库](数据/任务.dbase#看板)')).toBeNull()
    expect(parseMarkdownImageList('![一](1.png) 备注')).toBeNull()
    expect(parseMarkdownImageList('![一](1.png) ![[2.png]]')).toBeNull()
  })

  it('MarkdownPropertiesPanel 渲染本地/data 图片缩略图、拦截网络和越界图片，非标准写法保持原样，点击看大图与单独移除生效', async () => {
    const dataUrl = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='
    const fetched = vi.fn(async (input: string) => {
      if (input.startsWith('/api/fs/read-data-url?')) return Response.json({ dataUrl })
      return Response.json({})
    })
    vi.stubGlobal('fetch', fetched)
    const onSet = vi.fn()
    const refA = '[关联笔记](note.md "id:01ABC123")'

    render(
      <MarkdownPropertiesPanel
        allEntries={[
          ['图片', ['![一](附件/一.png)', `![二](${dataUrl})`, '![远端](https://example.com/x.png)', '![越界](../../outside.png)']],
          ['混合', ['![图](附件/图.png)', refA, '普通文字']],
          ['双链', '![[wiki.png|200]]'],
          ['多图串', '![a](附件/a.png) ![b](附件/b.png)'],
        ]}
        filePath="/proj/笔记/当前.md"
        root="/proj"
        profile="writer"
        editable
        onSet={onSet}
        onRename={vi.fn()}
      />,
    )

    // 本地图片走 read-data-url；远端与越界图片不发请求，显示占位。
    await waitFor(() => expect(screen.getByRole('button', { name: '查看图片 一' })).toBeTruthy())
    expect(fetched).toHaveBeenCalledWith(
      expect.stringContaining(encodeURIComponent('/proj/笔记/附件/一.png')),
      expect.anything(),
    )
    expect(fetched.mock.calls.some(([url]) => String(url).includes('example.com'))).toBe(false)
    expect(fetched.mock.calls.some(([url]) => String(url).includes('outside.png'))).toBe(false)
    expect(screen.getByTitle('https://example.com/x.png（网络图片不自动加载）')).toBeTruthy()
    expect(screen.getByTitle('../../outside.png（目录外图片）')).toBeTruthy()

    // 非标准 Obsidian 双链保持原样文本，不渲染为图片。
    const wikiRow = document.querySelector('[data-prop-key="双链"]') as HTMLElement
    expect(wikiRow.querySelector('img')).toBeNull()
    expect(wikiRow.textContent).toContain('![[wiki.png|200]]')

    // 点击缩略图打开大图预览（共 4 张）。
    fireEvent.click(screen.getByRole('button', { name: '查看图片 一' }))
    const dialog = await screen.findByRole('dialog', { name: '查看图片' })
    expect(dialog.textContent).toContain('第 1 张 / 共 4 张')
    fireEvent.click(within(dialog).getByRole('button', { name: '关闭' }))

    // 移除混合数组中的图片项时保留关联（含 id）和普通文字原样。
    const mixedRow = document.querySelector('[data-prop-key="混合"]') as HTMLElement
    fireEvent.click(within(mixedRow).getByRole('button', { name: '移除 图' }))
    expect(onSet).toHaveBeenCalledWith('混合', [refA, '普通文字'])

    // 多图字符串移除其中一张后保留另一张原始语法。
    const multiRow = document.querySelector('[data-prop-key="多图串"]') as HTMLElement
    fireEvent.click(within(multiRow).getByRole('button', { name: '移除 a' }))
    expect(onSet).toHaveBeenCalledWith('多图串', '![b](附件/b.png)')
  })

  it('ValueView 与 renderCellContent 按相对路径渲染标准 Markdown 图片，非标准双链与 .dbase 保持原样', async () => {
    const dataUrl = 'data:image/png;base64,AA=='
    const fetched = vi.fn(async () => Response.json({ dataUrl }))
    vi.stubGlobal('fetch', fetched)

    const ctxValue = {
      vault: { root: '/proj', host: { resolve: () => null } },
      owner: 'writer',
    } as unknown as Parameters<typeof SessionContext.Provider>[0]['value']

    render(
      <SessionContext.Provider value={ctxValue}>
        <ValueView
          from="记录/a.md"
          value={{
            type: 'List',
            items: [
              { type: 'String', value: '![本地](附件/one.png)' },
              { type: 'String', value: '![[wiki.png]]' },
            ],
          } as unknown as Parameters<typeof ValueView>[0]['value']}
        />
      </SessionContext.Provider>,
    )

    await waitFor(() => expect(screen.getByRole('button', { name: '查看图片 本地' })).toBeTruthy())
    expect(screen.getByText('![[wiki.png]]')).toBeTruthy()
    expect(fetched).toHaveBeenCalledWith(
      expect.stringContaining(encodeURIComponent('/proj/记录/附件/one.png')),
      expect.anything(),
    )

    const host = document.createElement('div')
    document.body.append(host)
    try {
      const resolveImage = vi.fn(async () => dataUrl)
      renderCellContent(host, '![图](附件/local.png) ![数据库](任务.dbase)', {
        readOnly: true,
        resolveImage,
      })
      await waitFor(() => expect(host.querySelector('img.cm-md-cell-image')?.getAttribute('src')).toBe(dataUrl))
      expect(resolveImage).toHaveBeenCalledTimes(1)
      expect(resolveImage).toHaveBeenCalledWith('附件/local.png', undefined)
      expect(host.querySelector('.cm-md-cell-wiki')?.textContent).toBe('数据库')
    } finally {
      host.remove()
    }
  })
})
