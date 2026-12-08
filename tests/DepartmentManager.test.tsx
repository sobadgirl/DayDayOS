// @vitest-environment jsdom
import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { BotsView } from '../src/components/BotsView'
import { profile, groupRoster } from './group-roster-fixture'

afterEach(() => { cleanup(); vi.restoreAllMocks() })

type Roster = ReturnType<typeof groupRoster>
function Directory({ roster, identityKey, onChanged }: { roster: Roster; identityKey?: number; onChanged?: () => void }) {
  const [bots, setBots] = useState(roster.bots)
  return <BotsView bots={bots} selectedBot={null} request={roster.request} onOpenBot={vi.fn()} identityKey={identityKey}
    onGroupsChanged={() => { onChanged?.(); setBots(roster.bots()) }} />
}

const button = (name: string | RegExp) => screen.getByRole('button', { name, exact: true })
const card = (name: string) => button('查看 ' + name + ' 的资料').closest('article')!
const section = (name: string) => card(name).closest('section')!
const groupTitle = (member: string) => within(section(member)).getByRole('heading', { level: 2 }).textContent
const click = (name: string) => fireEvent.click(button(name))
async function editGroup(name: string) {
  click('更改 ' + name + ' 的分组')
  return screen.findByRole('combobox', { name: '目标分组' })
}

function nameGroup(name: string) {
  fireEvent.change(screen.getByRole('textbox', { name: '分组名称' }), { target: { value: name } })
}

function deferred() {
  let resolve!: () => void
  const promise = new Promise<void>(done => { resolve = done })
  return { promise, resolve }
}

// 2026-11-27 起 BOT 页改用标签，不再提供原生分组的新建、改名、解散与移动入口（见 docs/ARCHITECTURE.md
// “BOT 标签”）。分组代码保留未接线；重新接回入口时去掉 skip。
describe.skip('editing groups directly in the BOT directory', () => {
  it('creates a group with visible BOT cards, renames it at its heading, then dissolves it without deleting a BOT', async () => {
    const roster = groupRoster([profile('one', '小一'), profile('two', '小二'), profile('other', '小三', 'old', '保留组')])
    render(<Directory roster={roster} />)
    click('新建分组')
    nameGroup('配合写稿')
    expect(screen.queryByRole('dialog')).toBeNull()
    for (const name of ['小一', '小二']) {
      const selectionCard = button('切换选择 ' + name).closest('article')!
      fireEvent.click(within(selectionCard).getByRole('checkbox', { name: '选择 ' + name }))
    }
    expect(roster.writes()).toHaveLength(0)
    click('创建分组')
    await waitFor(() => expect(groupTitle('小一')).toContain('配合写稿'))
    expect(section('小一')).toBe(section('小二'))
    expect(roster.writes()).toHaveLength(2)
    const id = roster.bots()[0].sectionId
    expect(id).toBeTruthy()
    expect(roster.bots()[1].sectionId).toBe(id)

    const groupSection = section('小二')
    fireEvent.click(within(groupSection).getByRole('button', { name: '重命名 配合写稿' }))
    expect(within(groupSection).queryByRole('button', { name: '重命名 配合写稿' })).toBeNull()
    expect(within(groupSection).getByRole('textbox', { name: '分组名称' })).toBe(document.activeElement)
    nameGroup('编辑台')
    click('保存名称')
    await waitFor(() => expect(groupTitle('小二')).toContain('编辑台'))
    expect(roster.bots().filter(bot => bot.sectionId === id).map(bot => bot.sectionName)).toEqual(['编辑台', '编辑台'])
    click('解散 编辑台')
    click('取消')
    expect(roster.writes()).toHaveLength(4)
    click('解散 编辑台')
    click('确认解散')
    await waitFor(() => expect(groupTitle('小一')).toContain('未分组'))
    expect(section('小一')).toBe(section('小二'))
    expect(groupTitle('小三')).toContain('保留组')
    expect(roster.rows).toHaveLength(3)
    expect(roster.writes()).toHaveLength(6)
  })

  it('distinguishes equally named destinations by members, moves the chosen BOT only after confirm, and can move it back to ungrouped', async () => {
    const roster = groupRoster([profile('editor', '主笔'), profile('a', '平面设计', 'left', '设计'), profile('b', '交互设计', 'right', '设计')])
    const view = render(<Directory roster={roster} />)
    const picker = await editGroup('主笔')
    fireEvent.keyDown(picker, { key: 'ArrowDown' })
    const list = screen.getByRole('listbox')
    fireEvent.keyDown(list, { key: 'Escape' })
    expect(document.activeElement).toBe(picker)
    expect(within(card('主笔')).getByRole('combobox', { name: '目标分组' })).toBe(picker)
    fireEvent.click(picker)
    expect(screen.getByRole('option', { name: /设计.*平面设计/ })).toBeTruthy()
    fireEvent.click(screen.getByRole('option', { name: /设计.*交互设计/ }))
    expect(roster.writes()).toHaveLength(0)
    click('确认移动')
    await waitFor(() => expect(section('主笔')).toBe(section('交互设计')))
    expect(section('主笔')).not.toBe(section('平面设计'))
    expect(roster.writes().map(([, params]) => params.profile)).toEqual(['editor'])

    view.unmount()
    render(<Directory roster={roster} />)
    expect(section('主笔')).toBe(section('交互设计'))
    fireEvent.click(await editGroup('主笔'))
    fireEvent.click(screen.getByRole('option', { name: /未分组/ }))
    click('取消')
    expect(roster.writes()).toHaveLength(1)
    fireEvent.click(await editGroup('主笔'))
    fireEvent.click(screen.getByRole('option', { name: /未分组/ }))
    click('确认移动')
    await waitFor(() => expect(groupTitle('主笔')).toContain('未分组'))
    expect(roster.writes().map(([, params]) => params.profile)).toEqual(['editor', 'editor'])
  })

  it.each(['Motion', null])('repairs inconsistent native names (%s) at the displayed heading under a filtered view', async otherName => {
    const roster = groupRoster([profile('one', '插画', 'shared', 'Art'), profile('two', '动效', 'shared', otherName)])
    render(<Directory roster={roster} />)
    fireEvent.change(screen.getByRole('textbox', { name: '搜索 BOT' }), { target: { value: '插画' } })
    expect(within(section('插画')).getByText(/名称不一致/)).toBeTruthy()
    expect(screen.queryByRole('button', { name: '查看 动效 的资料' })).toBeNull()
    click('重命名 Art')
    expect((screen.getByRole('textbox', { name: '分组名称' }) as HTMLInputElement).value).toBe('Art')
    click('保存名称')
    await waitFor(() => expect(screen.queryByText(/名称不一致/)).toBeNull())
    expect(roster.bots().map(bot => bot.sectionName)).toEqual(['Art', 'Art'])
    expect(roster.writes().map(([, params]) => params.profile)).toEqual(['two'])
    fireEvent.change(screen.getByRole('textbox', { name: '搜索 BOT' }), { target: { value: '' } })
    expect(section('插画')).toBe(section('动效'))
  })

  it('starts the first group on its BOT card and keeps the card in place on cancel', async () => {
    const roster = groupRoster([profile('writer', '写手')])
    render(<Directory roster={roster} />)
    click('更改 写手 的分组')
    expect(screen.queryByRole('combobox', { name: '目标分组' })).toBeNull()
    const field = within(card('写手')).getByRole('textbox', { name: '分组名称' })
    fireEvent.change(field, { target: { value: '故事' } })
    click('取消')
    expect(roster.writes()).toHaveLength(0)
    expect(groupTitle('写手')).toContain('未分组')

    click('更改 写手 的分组')
    nameGroup('故事')
    click('创建分组')
    await waitFor(() => expect(groupTitle('写手')).toContain('故事'))
    expect(roster.writes()).toHaveLength(1)
  })

  it('can create another group directly under a grouped BOT without selecting its card twice', async () => {
    const roster = groupRoster([profile('one', '撰稿', 'text', '文字'), profile('two', '剪辑', 'film', '影像')])
    render(<Directory roster={roster} />)
    await editGroup('撰稿')
    fireEvent.click(within(card('撰稿')).getByRole('button', { name: '新建分组并加入' }))
    nameGroup('专栏')
    fireEvent.click(within(card('撰稿')).getByRole('button', { name: '创建分组' }))
    await waitFor(() => expect(groupTitle('撰稿')).toContain('专栏'))
    expect(groupTitle('剪辑')).toContain('影像')
    expect(roster.writes().map(([, params]) => params.profile)).toEqual(['one'])
  })

  it('re-reads a destination removed by another client before confirm and keeps the BOT in its original group', async () => {
    const roster = groupRoster([profile('writer', '写手', 'story', '故事'), profile('other', '审校', 'review', '校对')])
    render(<Directory roster={roster} />)
    fireEvent.click(await editGroup('写手'))
    fireEvent.click(screen.getByRole('option', { name: '校对' }))
    Object.assign(roster.rows[1].ui_meta['hermes-bots'], { sectionId: null, sectionName: null })
    roster.rows[1].ui_meta_revisions['hermes-bots'] += 1
    click('确认移动')
    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toMatch(/分组.*(更改|移除|不存在)/)
    expect(roster.writes()).toHaveLength(0)
    expect(groupTitle('写手')).toContain('故事')
    expect(groupTitle('审校')).toContain('未分组')
    fireEvent.click(await editGroup('写手'))
    expect(screen.queryByRole('option', { name: '校对' })).toBeNull()
  })

  it('preserves a member’s external move after its card was selected for a new group', async () => {
    const roster = groupRoster([profile('one', '作者', 'story', '写作'), profile('two', '校对', 'review', '审读')])
    render(<Directory roster={roster} />)
    click('新建分组')
    nameGroup('选题')
    fireEvent.click(screen.getByRole('checkbox', { name: '选择 作者' }))
    Object.assign(roster.rows[0].ui_meta['hermes-bots'], { sectionId: 'review', sectionName: '审读' })
    roster.rows[0].ui_meta_revisions['hermes-bots'] += 1
    click('创建分组')
    expect((await screen.findByRole('alert')).textContent).toMatch(/变|改|刷新/)
    expect(roster.writes()).toHaveLength(0)
    expect(roster.bots()[0].sectionId).toBe('review')
  })

  it('keeps an unsaved group rename cancellable when a route query changes the visible directory', () => {
    const roster = groupRoster([profile('writer', '编剧', 'scripts', '剧本'), profile('editor', '剪辑', 'video', '成片')])
    const props = { bots: roster.bots(), request: roster.request, selectedBot: null, onOpenBot: vi.fn(), onDirtyChange: vi.fn() }
    const view = render(<BotsView {...props} query="" />)
    click('重命名 剧本')
    nameGroup('分镜')
    view.rerender(<BotsView {...props} query="剪辑" />)
    expect(button('查看 剪辑 的资料')).toBeTruthy()
    // A router update (Back/Forward) can change a controlled query even with the search input disabled.
    const field = screen.queryByRole('textbox', { name: '分组名称' }) as HTMLInputElement | null
    if (field) expect(field.value).toBe('分镜')
    else expect(screen.getByRole('alert').textContent).toMatch(/清单|分组|编辑/)
    click('取消')
    expect(button('新建分组').hasAttribute('disabled')).toBe(false)
    expect(props.onDirtyChange).toHaveBeenLastCalledWith(false)
    expect(roster.writes()).toHaveLength(0)
    click('重命名 成片')
    expect((screen.getByRole('textbox', { name: '分组名称' }) as HTMLInputElement).value).toBe('成片')
  })

  it('can edit another BOT after an external directory reload removes the card with the open draft', async () => {
    const roster = groupRoster([profile('writer', '编剧', 'scripts', '剧本'), profile('editor', '剪辑', 'video', '成片')])
    const props = { request: roster.request, selectedBot: null, onOpenBot: vi.fn(), onDirtyChange: vi.fn() }
    const view = render(<BotsView {...props} bots={roster.bots()} />)
    fireEvent.click(await editGroup('编剧'))
    fireEvent.click(screen.getByRole('option', { name: '成片' }))
    expect(props.onDirtyChange).toHaveBeenLastCalledWith(true)
    view.rerender(<BotsView {...props} bots={roster.bots().filter(bot => bot.id !== 'writer')} />)
    expect(screen.queryByRole('button', { name: '查看 编剧 的资料' })).toBeNull()
    expect((await screen.findByRole('alert')).textContent).toMatch(/清单|分组|编辑|移除|目录/)
    const cancel = screen.queryByRole('button', { name: '取消' })
    if (cancel) fireEvent.click(cancel)
    expect(props.onDirtyChange).toHaveBeenLastCalledWith(false)
    expect(roster.writes()).toHaveLength(0)
    click('更改 剪辑 的分组')
    expect(within(card('剪辑')).getByRole('combobox', { name: '目标分组' })).toBeTruthy()
  })

  it('retains an unsaved group name and selected cards when the initial roster read fails, and can retry explicitly', async () => {
    const roster = groupRoster([profile('one', '制片')])
    const native = roster.transport.getMockImplementation()!
    roster.transport.mockImplementationOnce(async () => { throw new Error('Read unavailable') })
    render(<Directory roster={roster} />)
    click('新建分组')
    nameGroup('拍摄')
    expect(button('创建分组').hasAttribute('disabled')).toBe(true)
    fireEvent.click(screen.getByRole('checkbox', { name: '选择 制片' }))
    click('创建分组')
    expect((await screen.findByRole('alert')).textContent).toContain('读取')
    expect((screen.getByRole('textbox', { name: '分组名称' }) as HTMLInputElement).value).toBe('拍摄')
    expect((screen.getByRole('checkbox', { name: '选择 制片' }) as HTMLInputElement).checked).toBe(true)
    expect(roster.writes()).toHaveLength(0)
    roster.transport.mockImplementation(native)
    click('创建分组')
    await waitFor(() => expect(groupTitle('制片')).toContain('拍摄'))
    expect(roster.writes()).toHaveLength(1)
  })

  it('disables repeat submission during a write and ignores the old result after an identity change', async () => {
    const roster = groupRoster([profile('one', '作者')])
    const gate = deferred()
    const native = roster.transport.getMockImplementation()!
    roster.transport.mockImplementation(async (method, params) => {
      if (method === 'profiles.configure') await gate.promise
      return native(method, params)
    })
    const onChanged = vi.fn()
    const view = render(<Directory roster={roster} identityKey={1} onChanged={onChanged} />)
    click('新建分组')
    nameGroup('采访')
    fireEvent.click(screen.getByRole('checkbox', { name: '选择 作者' }))
    const save = button('创建分组')
    fireEvent.click(save)
    await waitFor(() => expect(roster.writes()).toHaveLength(1))
    expect(save.hasAttribute('disabled')).toBe(true)
    fireEvent.click(save)
    view.rerender(<Directory roster={roster} identityKey={2} onChanged={onChanged} />)
    onChanged.mockClear()
    await act(async () => { gate.resolve() })
    expect(onChanged).not.toHaveBeenCalled()
    expect(roster.writes()).toHaveLength(1)
    expect(screen.queryByRole('textbox', { name: '分组名称' })).toBeNull()
    expect(groupTitle('作者')).toContain('未分组')
  })

  it('reports a partial rename with an unknown receipt and only re-reads after an explicit refresh', async () => {
    const roster = groupRoster([profile('one', '文案', 'stories', '编辑'), profile('two', '插画', 'stories', '编辑')])
    const native = roster.transport.getMockImplementation()!
    roster.transport.mockImplementation(async (method, params) => {
      if (method === 'profiles.configure' && params.profile === 'two') throw new Error('Lost receipt')
      return native(method, params)
    })
    render(<Directory roster={roster} />)
    click('重命名 编辑')
    nameGroup('创意')
    click('保存名称')
    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toContain('插画')
    expect(alert.textContent).toMatch(/回执|核对/)
    expect(roster.writes()).toHaveLength(2)
    expect(button('新建分组').hasAttribute('disabled')).toBe(true)
    click('刷新分组')
    await waitFor(() => expect(button('新建分组').hasAttribute('disabled')).toBe(false))
    expect(roster.writes()).toHaveLength(2)
    expect(roster.bots().map(bot => bot.sectionName)).toEqual(['创意', '编辑'])
  })

  it('keeps the displayed group if a confirmed write cannot be read back and rechecks without repeating writes', async () => {
    const roster = groupRoster([profile('one', '剪辑', 'film', '影像')])
    const native = roster.transport.getMockImplementation()!
    let offline = false
    roster.transport.mockImplementation(async (method, params) => {
      if (method === 'profiles.list' && offline) throw new Error('Disconnected')
      const result = await native(method, params)
      if (method === 'profiles.configure') offline = true
      return result
    })
    render(<Directory roster={roster} onChanged={() => { if (offline) throw new Error('Directory refresh unavailable') }} />)
    click('解散 影像')
    click('确认解散')
    expect((await screen.findByRole('alert')).textContent).toMatch(/刷新|核对/)
    expect(groupTitle('剪辑')).toContain('影像')
    expect(roster.writes()).toHaveLength(1)
    expect(button('新建分组').hasAttribute('disabled')).toBe(true)
    offline = false
    click('刷新分组')
    await waitFor(() => expect(groupTitle('剪辑')).toContain('未分组'))
    expect(roster.writes()).toHaveLength(1)
  })
})
