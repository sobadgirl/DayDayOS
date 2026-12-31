// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { AddMenu } from '../src/features/chat-composer/ComposerExtras'
import { PROMPT_SNIPPETS } from '../src/features/chat-composer/input-text'

afterEach(() => { cleanup(); vi.unstubAllGlobals() })

function setup() {
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} })
  const onInsert = vi.fn()
  const browseDirectory = vi.fn(async (_profile: string, path = '/work') => ({
    path, folders: path === '/work' ? [{ name: '设计 文档', path: '/work/设计 文档' }] : []
  }))
  const menu = <AddMenu disabled={false} canAttach context={{ profile: 'designer', cwd: '/work' }}
    browseDirectory={browseDirectory} onInsert={onInsert} onFiles={vi.fn()} onUrl={vi.fn()} onError={vi.fn()} />
  const view = render(<div className="native-composer-tools">{menu}</div>)
  fireEvent.click(screen.getByRole('button', { name: '添加' }))
  return { onInsert, browseDirectory, ...view }
}

it('opens snippets outside the fixed-height toolbar and inserts only the chosen text', () => {
  const { onInsert, container } = setup()
  fireEvent.click(screen.getByRole('button', { name: '常用提示…' }))
  const dialog = screen.getByRole('dialog', { name: '常用提示' })
  expect(container.contains(dialog)).toBe(false)
  for (const snippet of PROMPT_SNIPPETS) expect(screen.getByText(snippet.description)).toBeTruthy()
  fireEvent.click(screen.getByText(PROMPT_SNIPPETS[1].label))
  expect(onInsert).toHaveBeenCalledExactlyOnceWith(PROMPT_SNIPPETS[1].text)
  expect(screen.queryByRole('dialog')).toBeNull()
})

it('browses the active BOT working directory and inserts a quoted folder reference after confirmation', async () => {
  const { onInsert, browseDirectory } = setup()
  fireEvent.click(screen.getByRole('button', { name: '文件夹…' }))
  fireEvent.click(await screen.findByRole('button', { name: '设计 文档' }))
  await screen.findByText('这个文件夹里没有子文件夹。')
  expect(browseDirectory).toHaveBeenCalledWith('designer', '/work')
  expect(browseDirectory).toHaveBeenCalledWith('designer', '/work/设计 文档')
  expect(onInsert).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: '选择当前文件夹' }))
  expect(onInsert).toHaveBeenCalledExactlyOnceWith('@folder:`设计 文档` ')
})

it('keeps the draft intact on native cancellation and discards late picks after switching chats', async () => {
  const pickFolder = vi.fn().mockResolvedValueOnce({ native: true })
  vi.stubGlobal('hermesLiteDesktop', { pickFolder })
  const { onInsert, browseDirectory, unmount } = setup()
  fireEvent.click(screen.getByRole('button', { name: '文件夹…' }))
  await waitFor(() => expect(screen.getByRole('button', { name: '添加' }).hasAttribute('disabled')).toBe(false))
  expect(pickFolder).toHaveBeenCalledWith('/work')
  let resolve!: (value: { native: boolean; path: string }) => void
  const pending = new Promise<{ native: boolean; path: string }>(done => { resolve = done })
  pickFolder.mockReturnValueOnce(pending)
  fireEvent.click(screen.getByRole('button', { name: '添加' }))
  fireEvent.click(screen.getByRole('button', { name: '文件夹…' }))
  expect(pickFolder).toHaveBeenCalledTimes(2)
  unmount()
  resolve({ native: true, path: '/work/private' })
  await pending
  expect(browseDirectory).not.toHaveBeenCalled()
  expect(onInsert).not.toHaveBeenCalled()
})
