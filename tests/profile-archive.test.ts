// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest'
import { runProfileArchive } from '../src/features/chat-composer/profile-archive'

const context = { profile: 'writer' }

function setup() {
  const bridge = {
    localConnection: vi.fn(async () => 'running'),
    getApiOrigin: vi.fn(async () => 'http://127.0.0.1:9120'),
    pickFolder: vi.fn(async () => ({ native: true, path: '/Users/Shared/Saved BOTs' }))
  }
  const confirm = vi.fn(() => true)
  const post = vi.fn()
  const getUser = vi.fn(() => ({ provider: 'loopback', user_id: 'local' }))
  const entries = [
    { name: '../outside.tar.gz', isDirectory: false }, { name: 'dir.tar.gz', isDirectory: true },
    { name: 'notes.txt', isDirectory: false }, { name: 'writer.tar.gz', path: '/ignored/writer.tar.gz', isDirectory: false }
  ]
  const get = vi.fn(async (path: string, options: RequestInit) => {
    if (options.method === 'POST') return post(path, options)
    if (path === '/api/auth/me') return { ok: true, json: async () => getUser() }
    if (path === '/api/config?profile=writer') return { ok: true, json: async () => ({ terminal: { backend: 'local' } }) }
    if (path === '/api/fs/list?profile=writer&path=%2FUsers%2FShared%2FSaved+BOTs') return { ok: true, json: async () => ({ entries }) }
    throw new Error('Unexpected request ' + path)
  })
  vi.stubGlobal('hermesLiteDesktop', bridge)
  vi.stubGlobal('confirm', confirm)
  vi.stubGlobal('fetch', get)
  Object.assign(HTMLDialogElement.prototype, {
    showModal() { this.open = true },
    close(value = '') { this.returnValue = value; this.dispatchEvent(new Event('close')) }
  })
  return { bridge, confirm, post, get, getUser }
}

afterEach(() => {
  document.body.replaceChildren()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

it('disallows arbitrary paths, missing native bridge, remote targets and stopped Hermes before any data access', async () => {
  const get = vi.fn()
  vi.stubGlobal('fetch', get)
  await expect(runProfileArchive(context, 'import /private/archive.tar.gz')).rejects.toThrow('用法')
  await expect(runProfileArchive(context, 'import default')).rejects.toThrow('新')
  await expect(runProfileArchive(context, 'export')).rejects.toThrow('本机')
  expect(get).not.toHaveBeenCalled()
  const env = setup()
  env.bridge.getApiOrigin.mockResolvedValueOnce('https://remote.example.test')
  await expect(runProfileArchive(context, 'import')).rejects.toThrow('本机')
  env.bridge.localConnection.mockResolvedValueOnce('stopped')
  await expect(runProfileArchive(context, 'export')).rejects.toThrow('本机')
  expect(env.get).not.toHaveBeenCalled()
  expect(env.bridge.pickFolder).not.toHaveBeenCalled()
})

it('downloads a selected profile only with consent and revokes the temporary URL', async () => {
  vi.useFakeTimers()
  const { post, confirm } = setup()
  confirm.mockReturnValueOnce(false)
  await expect(runProfileArchive(context, 'export')).rejects.toThrow('取消')
  expect(post).not.toHaveBeenCalled()
  const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
  const revokeObjectURL = vi.fn()
  Object.assign(URL, { createObjectURL: vi.fn(() => 'blob:writer'), revokeObjectURL })
  post.mockResolvedValueOnce({ ok: true, headers: new Headers({ 'content-type': 'application/gzip' }), blob: async () => new Blob(['fake']) })
  await expect(runProfileArchive(context, 'export editor')).resolves.toMatchObject({ text: expect.stringContaining('下载') })
  expect(post).toHaveBeenCalledExactlyOnceWith('/api/profiles/editor/export/download', expect.objectContaining({
    method: 'POST', body: '{}', redirect: 'error', credentials: 'include', cache: 'no-store'
  }))
  expect(click).toHaveBeenCalledTimes(1)
  expect(click.mock.instances[0]).toHaveProperty('download', 'editor.tar.gz')
  await vi.runAllTimersAsync()
  expect(revokeObjectURL).toHaveBeenCalledWith('blob:writer')
})

async function chooseArchive() {
  const list = await vi.waitFor(() => {
    const el = document.querySelector('dialog select')
    expect(el).toBeInstanceOf(HTMLSelectElement)
    return el as HTMLSelectElement
  })
  expect([...list.options].map(option => option.value)).toEqual(['', 'writer.tar.gz'])
  const button = document.querySelectorAll<HTMLButtonElement>('dialog button')[1]
  expect(button.disabled).toBe(true)
  list.value = 'writer.tar.gz'
  list.dispatchEvent(new Event('change'))
  button.click()
}

it('lists only archives inside the selected directory, confirms the chosen name, and uses the native import ack', async () => {
  const { post, confirm } = setup()
  post.mockResolvedValueOnce({ ok: true, json: async () => ({ ok: true, name: 'writer-new' }) })
  const task = runProfileArchive(context, 'import writer-new')
  await chooseArchive()
  await expect(task).resolves.toMatchObject({ text: expect.stringContaining('已导入') })
  expect(confirm).toHaveBeenCalledWith(expect.stringContaining('writer.tar.gz'))
  expect(post).toHaveBeenCalledExactlyOnceWith('/api/profiles/import', expect.objectContaining({
    body: JSON.stringify({ archive: '/Users/Shared/Saved BOTs/writer.tar.gz', name: 'writer-new' }),
    redirect: 'error', method: 'POST', mode: 'same-origin'
  }))
  expect(document.querySelector('dialog')).toBeNull()
})

it('prevents an import after cancellation, identity change or lost response without replaying an unknown write', async () => {
  const { post, confirm, getUser } = setup()
  confirm.mockReturnValueOnce(false)
  const cancelled = runProfileArchive(context, 'import')
  await chooseArchive()
  await expect(cancelled).rejects.toThrow('取消')
  const switched = runProfileArchive(context, 'import')
  await chooseArchive()
  getUser.mockReturnValueOnce({ provider: 'loopback', user_id: 'another-user' })
  await expect(switched).rejects.toThrow('切换')
  expect(post).not.toHaveBeenCalled()
  post.mockRejectedValueOnce(new Error('lost response'))
  const lost = runProfileArchive(context, 'import')
  await chooseArchive()
  await expect(lost).rejects.toThrow('回执')
  expect(post).toHaveBeenCalledTimes(1)
})

it('does not send a selected local folder to another proxy or an SSH workspace', async () => {
  const { get, bridge, post } = setup()
  get.mockResolvedValueOnce({ ok: true, json: async () => ({ provider: 'loopback', user_id: 'local' }) })
    .mockResolvedValueOnce({ ok: true, json: async () => ({ terminal: { backend: 'ssh' } }) })
  await expect(runProfileArchive(context, 'import')).rejects.toThrow('本机')
  expect(bridge.pickFolder).not.toHaveBeenCalled()
  bridge.pickFolder.mockImplementationOnce(async () => {
    bridge.getApiOrigin.mockResolvedValue('https://remote.example.test')
    return { native: true, path: '/private/selected' }
  })
  await expect(runProfileArchive(context, 'import')).rejects.toThrow('本机')
  expect(get.mock.calls.some(([url]) => url.includes('path='))).toBe(false)
  expect(post).not.toHaveBeenCalled()
})
