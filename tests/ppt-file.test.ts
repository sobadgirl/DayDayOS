import { createHash } from 'node:crypto'
import { chmodSync, linkSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { strToU8, zipSync } from 'fflate'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { registerPptIpc } from '../desktop/ppt-ipc.mjs'
import { inspectPptFile, savePptFile } from '../desktop/ppt-file.mjs'

function deck(title: string, extra = {}) {
  return zipSync({
    '[Content_Types].xml': strToU8('<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/></Types>'),
    '_rels/.rels': strToU8('<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="ppt/presentation.xml" Id="rId1"/></Relationships>'),
    'ppt/presentation.xml': strToU8('<p:presentation xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"/>'),
    'ppt/slides/slide1.xml': strToU8(`<slide>${title}</slide>`),
    ...extra,
  })
}
const digest = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex')
const first = deck('第一稿'), second = deck('第二稿'), third = deck('第三稿')
let dir: string, path: string
function source(file = path) {
  const { size, mtimeMs } = statSync(file)
  return { path: realpathSync(file), size, mtimeMs: Math.floor(mtimeMs), stamp: `${mtimeMs}:${size}` }
}
function original() {
  return inspectPptFile(path, digest(first), source())
}
function checkDisk(bytes: Uint8Array) {
  expect(readdirSync(dir)).toEqual(['报告.PPTX'])
  expect(readFileSync(path).equals(bytes)).toBe(true)
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'daydayos-ppt-file-'))
  path = join(dir, '报告.PPTX')
  writeFileSync(path, first, { mode: 0o640 })
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

// 只有测试中的 Hermes 替身落盘。所有请求使用临时目录，正式模块没有写文件能力。
async function upload(form: FormData) {
  expect(form.get('path')).toBe(realpathSync(path))
  expect(form.get('overwrite')).toBe('true')
  const part = form.get('file') as File
  expect(part.type).toBe('application/vnd.openxmlformats-officedocument.presentationml.presentation')
  writeFileSync(path, new Uint8Array(await part.arrayBuffer()))
  return Response.json({ ok: true, path: realpathSync(path) })
}
const transport = (stillCurrent = () => true) => ({ stat: async () => source(), upload, stillCurrent })

describe('Desktop 由 Hermes 保存 PPTX 原件', () => {
  it('提交完整文件后复核，返回的版本可以继续保存，旧版本不能覆盖新内容', async () => {
    const rev1 = await original()
    expect(JSON.parse(JSON.stringify(rev1))).toEqual(rev1)
    const rev2 = await savePptFile(path, rev1, second, transport())
    expect(rev2.sha256).toBe(digest(second))
    checkDisk(second)
    await expect(savePptFile(path, rev1, third, transport())).rejects.toThrow('变化')
    const rev3 = await savePptFile(path, rev2, third, transport())
    expect(rev3).toEqual(await inspectPptFile(path, digest(third), source()))
    checkDisk(third)
  })

  it('允许目录别名与 Hermes 的规范路径指向同一文件', async () => {
    const alias = join(dir, '别名')
    symlinkSync(dir, alias, 'junction')
    const file = join(alias, '报告.PPTX')
    const rev = await inspectPptFile(file, digest(first), source())
    expect(rev.path).toBe(realpathSync(path))
    await savePptFile(file, rev, second, transport())
    expect(readFileSync(path).equals(second)).toBe(true)
  })

  it('拒绝无本机时间戳的 SSH 来源、路径不一致、错误的正文摘要和过期元数据', async () => {
    const stat = source()
    await expect(inspectPptFile(path, digest(first), { ...stat, mtimeMs: undefined })).rejects.toThrow('本机')
    await expect(inspectPptFile('报告.PPTX', digest(first), stat)).rejects.toThrow('本机')
    await expect(inspectPptFile(path, digest(third), stat)).rejects.toThrow('变化')
    await expect(inspectPptFile(path, digest(first), { ...stat, size: stat.size + 1 })).rejects.toThrow('变化')
    await expect(inspectPptFile(path, digest(first), { ...stat, mtimeMs: stat.mtimeMs - 2 })).rejects.toThrow('变化')
    const other = join(dir, '同内容.pptx')
    writeFileSync(other, first)
    await expect(inspectPptFile(path, digest(first), source(other))).rejects.toThrow('不一致')
    const legacy = join(dir, '报告.ppt')
    writeFileSync(legacy, first)
    await expect(inspectPptFile(legacy, digest(first), source(legacy))).rejects.toThrow('本机')
  })

  it.skipIf(process.platform === 'win32')('不跟随文件软链接，也不替换只读文件或多链接文件', async () => {
    const revision = await original()
    const alias = join(dir, '链接.pptx')
    symlinkSync(path, alias)
    await expect(inspectPptFile(alias, digest(first), source())).rejects.toThrow('链接')
    chmodSync(path, 0o444)
    await expect(savePptFile(path, revision, second, transport())).rejects.toThrow('只读')
    chmodSync(path, 0o640)
    linkSync(path, join(dir, '硬链接.pptx'))
    await expect(original()).rejects.toThrow('链接')
    expect(readFileSync(path).equals(first)).toBe(true)
  })

  it('拒绝伪装成 PPTX 的原件和不正确的导出，保存失败不改原件', async () => {
    const rev = await original()
    const badZip = zipSync({ 'word/document.xml': strToU8('不是演示文稿') })
    const macro = deck('宏', { 'ppt/vbaProject.bin': new Uint8Array([1]) })
    for (const bytes of [strToU8('不是 ZIP'), badZip, macro]) {
      await expect(savePptFile(path, rev, bytes, transport())).rejects.toThrow('PPTX')
      checkDisk(first)
    }
    writeFileSync(path, badZip)
    await expect(inspectPptFile(path, digest(badZip), source())).rejects.toThrow('PPTX')
  })

  it('不修改签名演示文稿，防止保存使签名失效', async () => {
    const signed = deck('签名', { '_xmlsignatures/sig1.xml': strToU8('<Signature/>') })
    writeFileSync(path, signed)
    await expect(inspectPptFile(path, digest(signed), source())).rejects.toThrow('签名')
    checkDisk(signed)
  })

  it('提交前授权失效，不改原件', async () => {
    const revoked = vi.fn(() => false)
    await expect(savePptFile(path, await original(), second, transport(revoked))).rejects.toThrow('授权已失效')
    expect(revoked).toHaveBeenCalledOnce()
    checkDisk(first)
  })

  it('保存期间其他程序改写原件，保留外部修改', async () => {
    const change = vi.fn(() => { writeFileSync(path, third); return true })
    await expect(savePptFile(path, await original(), second, transport(change))).rejects.toThrow('变化')
    expect(change).toHaveBeenCalledOnce()
    checkDisk(third)
  })

  it.each([[401, '权限'], [403, '权限'], [404, '不支持'], [413, '100 MiB']] as const)('Hermes 返回 %s 时不改写本地文件', async (status, hint) => {
    const post = vi.fn(async () => new Response(null, { status }))
    await expect(savePptFile(path, await original(), second, { ...transport(), upload: post })).rejects.toThrow(hint)
    expect(post).toHaveBeenCalledOnce()
    checkDisk(first)
  })

  it('导出超过 100 MiB 时不提交，不修改本机原件', async () => {
    const post = vi.fn(upload)
    await expect(savePptFile(path, await original(), new Uint8Array(100 * 1024 ** 2 + 1), { ...transport(), upload: post })).rejects.toThrow('100 MiB')
    expect(post).not.toHaveBeenCalled()
    checkDisk(first)
  })

  it('回执缺失先核对磁盘，不自动重试。假成功回执无法让未更改的原件变成已保存', async () => {
    const rev = await original()
    const post = vi.fn(async () => Response.json({ ok: true, path: realpathSync(path) }))
    await expect(savePptFile(path, rev, second, { ...transport(), upload: post })).rejects.toThrow('无法确认')
    checkDisk(first)
    const lost = vi.fn(async (form: FormData) => { await upload(form); throw new TypeError('network') })
    expect((await savePptFile(path, rev, second, { ...transport(), upload: lost })).sha256).toBe(digest(second))
    expect(lost).toHaveBeenCalledOnce()
    checkDisk(second)
  })

  it('同一原件同时提交两个版本，只允许一个进入替换流程', async () => {
    const rev = await original()
    const saving = savePptFile(path, rev, second, transport())
    await expect(savePptFile(path, rev, third, transport())).rejects.toThrow('正在保存')
    await saving
    checkDisk(second)
  })
})

describe('Desktop PPT 文件与连接授权', () => {
  function connect() {
    const frame = { isDestroyed: () => false }
    const fetch = vi.fn(async (url: string, init: RequestInit) => {
      if (init.method !== 'POST') return Response.json(source())
      expect(new URL(url).pathname).toBe('/api/files/upload-stream')
      expect(init.credentials).toBe('include')
      expect(init.redirect).toBe('error')
      expect(new Headers(init.headers).get('X-DayDayOS-Target')).toBe('http://127.0.0.1:9120')
      return upload(init.body as FormData)
    })
    const sender = { mainFrame: frame, session: { fetch } }
    const event = { senderFrame: frame, sender }
    const calls = new Map<string, (...args: unknown[]) => Promise<{ ok: boolean; token?: string }>>()
    const target = vi.fn(() => 'http://127.0.0.1:9120')
    const closeAll = registerPptIpc({
      ipcMain: { handle: (channel: string, handler: (...args: unknown[]) => Promise<{ ok: boolean; token?: string }>) => calls.set(channel, handler) },
      assertAppSender: vi.fn(), isLocalBackend: () => true, getTarget: target, origin: 'http://127.0.0.1:5181',
    })
    const open = () => calls.get('desktop:ppt-open')!(event, { path, profile: '设计', sha256: digest(first) })
    const save = (token: string, owner = frame) => calls.get('desktop:ppt-save')!({ ...event, senderFrame: owner }, token, second)
    return { open, save, target, fetch, closeAll }
  }
  it('向同一 profile 复核读权限，其他窗口和已失效连接不能使用保存凭据', async () => {
    const { open, save, fetch, closeAll } = connect()
    const { token } = await open()
    expect(token).toBeTruthy()
    const query = new URL(fetch.mock.calls[0][0])
    expect(query.pathname).toBe('/api/fs/stat')
    expect(Object.fromEntries(query.searchParams)).toEqual({ path, profile: '设计' })
    expect((await save(token!, { isDestroyed: () => false })).ok).toBe(false)
    fetch.mockResolvedValueOnce(new Response(null, { status: 403 }))
    expect((await save(token!)).ok).toBe(false)
    checkDisk(first)
    expect((await save(token!)).ok).toBe(true)
    checkDisk(second)
    closeAll()
    expect((await save(token!)).ok).toBe(false)
  })
  it('连接切换时丢弃在途授权，远程后端和缺少本地 mtimeMs 的 SSH 文件保持只读', async () => {
    const { open, closeAll, fetch, target } = connect()
    const late = open()
    closeAll()
    expect((await late).ok).toBe(false)
    fetch.mockResolvedValueOnce(Response.json({ path, size: first.length, stamp: 'ssh' }))
    expect((await open()).ok).toBe(false)
    target.mockReturnValue('https://hermes.example.invalid')
    expect((await open()).ok).toBe(false)
    expect(fetch).toHaveBeenCalledTimes(2)
    checkDisk(first)
  })
})
