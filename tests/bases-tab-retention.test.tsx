// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import BaseView from '../src/features/bases/BaseView'
import { BaseScope } from '../src/features/bases/context'
import { resetDbaseQueryCache } from '../src/features/bases/data/query'
import { resetVaultCache } from '../src/features/bases/data/useVault'
import { TabHoldContext } from '../src/features/file-tabs/tab-retention'

const text = `schema:
  version: 1
  properties:
    - { name: 完成, type: checkbox }
    - { name: 价格, type: number }
    - { name: 状态, type: select, options: [{ name: 待办, color: blue }] }
views:
  - { type: table, name: 表格, id: table, order: [file.name, 完成, 价格] }
  - { type: kanban, name: 看板, id: board, groupBy: { property: 状态, direction: ASC } }
`

afterEach(() => {
  cleanup()
  resetVaultCache()
  resetDbaseQueryCache()
  vi.unstubAllGlobals()
})

function setup(editable = true) {
  const files = ['甲.md', '乙.md'].map(path => ({ path, size: 1, ctime: 1, mtime: 1, frontmatter: '完成: false\n价格: 1\n' }))
  const writes: ((status: number) => void)[] = []
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} })
  vi.stubGlobal('fetch', async (url: string) => {
    const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })
    if (url.endsWith('/scan')) return reply({ root: '/proj', files, truncated: false, unread: 0 })
    if (url.endsWith('/dbase/query')) return reply({ rows: files.map(({ path }) => ({ path, properties: { 完成: false, 价格: 1 }, computed: {} })) })
    if (url.endsWith('/docs/children')) return reply({ children: [], order: [] })
    if (url.endsWith('/docs/view-order')) return reply({ groups: [], ids: {} })
    if (url.endsWith('/docs/dbase/ensure')) return reply({ configRel: '.清单_dbase_config' })
    if (url.endsWith('/docs/dbase/templates')) return reply({ templates: [{ name: '例会', path: 'templates/例会.md' }] })
    if (url.endsWith('/docs/dbase/templates/read')) return reply({ name: '例会', content: '' })
    if (url.endsWith('/docs/dbase/templates/save')) return new Promise<Response>(resolve => writes.push(status => resolve(reply({ name: '例会', content: '---\n完成: true\n---\n' }, status))))
    if (url.includes('/api/fs/read-text')) return reply({ text: `---\n${files[0].frontmatter}---\n` })
    if (url.endsWith('/files/write-text')) return new Promise<Response>(resolve => writes.push(status => resolve(reply({}, status))))
    return reply({}, 404)
  })
  const holds = new Set<symbol>()
  const acquire = () => {
    const key = Symbol()
    holds.add(key)
    return () => { holds.delete(key) }
  }
  const onChange = editable ? vi.fn() : undefined
  const view = (active: boolean) => <TabHoldContext.Provider value={acquire}>
    <BaseScope.Provider value={{ projectId: 'p', owner: 'default' }}>
      <BaseView text={text} path="/proj/清单.dbase" onChange={onChange} active={active} />
    </BaseScope.Provider>
  </TabHoldContext.Provider>
  const { rerender } = render(view(true))
  return { held: () => holds.size > 0, writes, setActive: (active: boolean) => rerender(view(active)) }
}

it('只读数据库和预览记录允许回收', async () => {
  const { held } = setup(false)
  fireEvent.click(await screen.findByTitle('打开 甲.md'))
  expect(await screen.findByRole('dialog', { name: '记录 甲' })).toBeTruthy()
  expect(held()).toBe(false)
})

it('保留后台记录中的评论草稿，退出编辑后恢复回收', async () => {
  const { held, setActive } = setup()
  const open = await screen.findByTitle('打开 甲.md')
  expect(held()).toBe(false)
  fireEvent.click(open)
  fireEvent.change(await screen.findByLabelText('新评论'), { target: { value: '未提交' } })
  setActive(false)
  expect(held()).toBe(true)
  setActive(true)
  expect(screen.getByDisplayValue('未提交')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: '关闭' }))
  expect(held()).toBe(false)
})

it('两个独立记录正在写入，直到最后一个收到失败回执才解除保护', async () => {
  const { held, writes, setActive } = setup()
  fireEvent.click(await screen.findByLabelText('完成（甲）'))
  fireEvent.click(screen.getByLabelText('完成（乙）'))
  await waitFor(() => expect(writes).toHaveLength(2))
  setActive(false)
  expect(held()).toBe(true)
  await act(async () => { writes[0](200) })
  expect(held()).toBe(true)
  await act(async () => { writes[1](403) })
  expect(await screen.findByText(/写入请求被拒绝/)).toBeTruthy()
  expect(held()).toBe(false)
})

it('保留正在编辑的单元格和未提交的看板分组，取消或清空后解除保护', async () => {
  const { held, setActive } = setup()
  fireEvent.click(await screen.findByLabelText('编辑价格（甲）'))
  const price = await screen.findByLabelText('价格（甲）')
  fireEvent.change(price, { target: { value: '99' } })
  setActive(false)
  expect(held()).toBe(true)
  setActive(true)
  fireEvent.keyDown(price, { key: 'Escape' })
  await waitFor(() => expect(held()).toBe(false))
  fireEvent.click(screen.getByText('看板'))
  const group = await screen.findByLabelText('新增分组')
  fireEvent.change(group, { target: { value: '新分组' } })
  setActive(false)
  expect(held()).toBe(true)
  setActive(true)
  fireEvent.change(group, { target: { value: '' } })
  expect(held()).toBe(false)
})

it('新模板名称在菜单收起后仍保留，取消新建后解除保护', async () => {
  const { held } = setup()
  const menu = await screen.findByLabelText('记录模板')
  fireEvent.click(menu)
  fireEvent.click(await screen.findByText('新建模板'))
  const input = screen.getByLabelText('新模板名称')
  fireEvent.change(input, { target: { value: '周会' } })
  fireEvent.keyDown(input, { key: 'Escape' })
  await waitFor(() => expect(screen.queryByLabelText('新模板名称')).toBeNull())
  expect(held()).toBe(true)
  fireEvent.click(menu)
  expect(await screen.findByDisplayValue('周会')).toBeTruthy()
  fireEvent.click(screen.getByText('取消'))
  fireEvent.click(menu)
  await waitFor(() => expect(held()).toBe(false))
})

it('关闭模板编辑器后，继续保护尚未收到回执的模板属性写入', async () => {
  const { held, writes, setActive } = setup()
  fireEvent.click(await screen.findByLabelText('记录模板'))
  fireEvent.click(await screen.findByLabelText('编辑模板 例会'))
  const checkbox = await screen.findByRole('checkbox', { name: '完成' })
  expect(held()).toBe(true)
  fireEvent.click(checkbox)
  await waitFor(() => expect(writes).toHaveLength(1))
  fireEvent.click(screen.getByRole('button', { name: '关闭模板编辑' }))
  setActive(false)
  expect(held()).toBe(true)
  await act(async () => { writes[0](200) })
  expect(held()).toBe(false)
})
