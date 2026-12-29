// @vitest-environment node
import { chmodSync, closeSync, linkSync, mkdirSync, mkdtempSync, openSync, realpathSync, renameSync, rmSync,
  statSync, symlinkSync, writeFileSync, writeSync } from 'node:fs'
import { type FileHandle, open } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { openLocalMedia, readLocalBytes, readLocalFile } from '../desktop/local-file.mjs'

let dir: string, path: string
const original = '\uFEFF<!doctype html>\r\n<p>第一稿</p>\n'
const MiB = 1024 ** 2
function source(file = path) {
  const { size, mtimeMs } = statSync(file)
  return { path: realpathSync(file), size, mtimeMs: Math.floor(mtimeMs) }
}
function fixture(name: string, body: string | Uint8Array) {
  const file = join(dir, name)
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, body, { mode: 0o640 })
  return file
}
const read = (file = path) => readLocalFile(file, source(file))
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'daydayos-local-file-'))
  path = fixture('报告.HTML', original)
})
afterEach(() => {
  vi.restoreAllMocks()
  rmSync(dir, { recursive: true, force: true })
})

describe('Desktop 本机文本和二进制读取', () => {
  it('完整读取超过 8 MiB 的 HTML，保留 BOM、混合换行和跨分块 UTF-8 字符', async () => {
    const large = '\uFEFF' + 'x'.repeat(8 * MiB - 4) + '🚀\r\n<p>末尾</p>\n'
    writeFileSync(path, large)
    const opened = await read()
    expect(opened.text === large).toBe(true)
    expect(opened.byteSize).toBe(Buffer.byteLength(large))
    expect(opened.binary).toBe(false)
  })

  it.each(['文件.htm', '文章.md', '表.dbase', 'README', 'main.ts', '.config.yaml', '.hermes/profiles/设计/skills/工具/SKILL.md'])(
    '正确区分空文件和文本 %s', async name => {
      const file = fixture(name, '')
      expect(await read(file)).toEqual({ byteSize: 0, text: '', binary: false })
      expect(await readLocalBytes(file, source(file))).toHaveLength(0)
      writeFileSync(file, '中文\r\n')
      expect(await read(file)).toEqual({ byteSize: 8, text: '中文\r\n', binary: false })
    })

  it('非法 UTF-8、含 NUL 或二进制格式不返回文本前缀，原字节可无损读取', async () => {
    for (const [name, bytes] of [
      ['损坏.txt', Buffer.from([0x61, 0xc3])], ['包含空字节.md', Buffer.from('a\0b')],
      ['程序.EXE', Buffer.from('MZ')], ['没有后缀', Buffer.from('\x7fELF\x02')], ['示例.pdf', Buffer.from('%PDF-1.4')],
      ['分块.dat', Buffer.concat([Buffer.alloc(MiB, 65), Buffer.from([255, 2])])],
    ] as const) {
      const file = fixture(name, bytes)
      expect(await read(file)).toEqual({ binary: true, text: '', byteSize: bytes.length })
      const data = await readLocalBytes(file, source(file))
      expect(data).toBeInstanceOf(Uint8Array)
      expect(bytes.equals(data)).toBe(true)
    }
  })

  it('多块 PPTX 二进制读取保留每个分块的边界和尾部', async () => {
    const bytes = Buffer.alloc(9 * MiB + 17, 0x55)
    for (let at = 0; at < bytes.length; at += MiB) bytes.writeUInt32LE(at, at)
    bytes.set([0, 255, 42], bytes.length - 3)
    const file = fixture('演示.PPTX', bytes)
    expect(await read(file)).toEqual({ binary: true, text: '', byteSize: bytes.length })
    expect(bytes.equals(await readLocalBytes(file, source(file)))).toBe(true)
  })

  it('文件在读取期间被替换时丢弃内容并关闭已打开的句柄', async () => {
    const next = fixture('另一稿.html', original)
    const probe = await open(path, 'r')
    const proto = Object.getPrototypeOf(probe)
    await probe.close()
    const realRead = proto.read
    let handle: FileHandle | undefined
    vi.spyOn(proto, 'read').mockImplementationOnce(async function (this: FileHandle, ...args: unknown[]) {
      handle = this
      const result = await realRead.apply(this, args)
      renameSync(next, path)
      return result
    })
    await expect(read()).rejects.toMatchObject({ status: 409 })
    expect(handle?.fd).toBe(-1)
  })
})

describe('本机文件来源和权限', () => {
  it('拒绝相对路径、UNC、目录、错误来源和过时元数据，不回显本机路径', async () => {
    const stat = source()
    for (const file of ['报告.HTML', '//server/share/file.html', '\\\\server\\share\\file.html', path + '\0']) {
      await expect(readLocalFile(file, stat)).rejects.toMatchObject({ status: 400 })
    }
    await expect(readLocalFile(dir, source(dir))).rejects.toMatchObject({ status: 403 })
    const other = fixture('同样内容.htm', original)
    await expect(readLocalBytes(path, source(other))).rejects.toMatchObject({ status: 403 })
    await expect(readLocalFile(path, { ...stat, size: stat.size + 1 })).rejects.toMatchObject({ status: 409 })
    await expect(readLocalBytes(path, { ...stat, mtimeMs: stat.mtimeMs - 50 })).rejects.toMatchObject({ status: 409 })
    const missing = join(dir, '不应回显私密路径.md')
    const result = await readLocalFile(missing, { ...stat, path: missing }).catch(error => error)
    expect(result.status).toBe(404)
    expect(result.message).not.toContain(missing)
  })

  it('缺少本机 mtimeMs 时不打开本机文件，明确标记可通过后端读取', async () => {
    const file = fixture('媒体.mp3', '123')
    const ssh = { ...source(file), mtimeMs: undefined }
    for (const reader of [readLocalFile, readLocalBytes, openLocalMedia]) {
      await expect(reader(file, ssh)).rejects.toMatchObject({ status: 403, fallback: true })
    }
  })

  it('对原始路径和目录别名均拦截上游安装目录及敏感身份文件', async () => {
    for (const name of ['.hermes/hermes-agent/main.py', '.hermes/profiles/a/config.yaml', '.ssh/config', '.config/gh/hosts.yml',
      '.AWS/credentials', '项目/.env.local', '私钥.pem', 'auth.json', 'Library/Application Support/Google/Chrome/Default/History']) {
      const file = fixture(name, 'test')
      await expect(read(file)).rejects.toMatchObject({ status: 403 })
      await expect(readLocalBytes(file, source(file))).rejects.toMatchObject({ status: 403 })
    }
    const alias = join(dir, '别名')
    symlinkSync(join(dir, '.hermes/hermes-agent'), alias, 'junction')
    const file = join(alias, 'main.py')
    await expect(readLocalFile(file, { ...source(file), path: file })).rejects.toMatchObject({ status: 403 })
  })

  it('允许通过已核对的目录别名打开同一文件', async () => {
    const alias = join(dir, '别名')
    symlinkSync(dir, alias, 'junction')
    const file = join(alias, '报告.HTML')
    expect(await readLocalFile(file, source())).toEqual({ text: original, byteSize: Buffer.byteLength(original), binary: false })
  })

  it.skipIf(process.platform === 'win32')('只读文件可查看，不能读取无权限文件、软链接或硬链接', async () => {
    chmodSync(path, 0o444)
    expect(await read()).toMatchObject({ text: original, binary: false })
    chmodSync(path, 0o000)
    await expect(read()).rejects.toMatchObject({ status: 403 })
    await expect(readLocalBytes(path, source())).rejects.toMatchObject({ status: 403 })
    chmodSync(path, 0o640)
    const soft = join(dir, '软链接.html')
    symlinkSync(path, soft)
    await expect(read(soft)).rejects.toMatchObject({ status: 403 })
    await expect(readLocalFile(path, { ...source(), path: soft })).rejects.toMatchObject({ status: 403 })
    linkSync(path, join(dir, '硬链接.html'))
    await expect(read()).rejects.toMatchObject({ status: 403 })
    await expect(readLocalBytes(path, source())).rejects.toMatchObject({ status: 403 })
  })
})

describe('本机音视频 Range 句柄', () => {
  it.each(['片段.MP4', '音频.ogg'])('调用方可以从同一个已验证句柄按范围读取 %s', async name => {
    const media = fixture(name, '0123456789')
    const { file, size } = await openLocalMedia(media, source(media))
    try {
      expect(size).toBe(10)
      const chunks = []
      for await (const bytes of file.createReadStream({ start: 2, end: 5, autoClose: false })) chunks.push(bytes)
      expect(Buffer.concat(chunks).toString()).toBe('2345')
    } finally { await file.close() }
    expect(file.fd).toBe(-1)
  })

  it.skipIf(process.platform === 'win32')('超过 4 GiB 的稀疏媒体只读取指定尾部，不把整个文件装入内存', async () => {
    const media = fixture('长视频.mkv', '')
    const offset = 2 ** 32 + 123
    const fd = openSync(media, 'r+')
    try { writeSync(fd, Buffer.from('TAIL'), 0, 4, offset) } finally { closeSync(fd) }
    const { file, size } = await openLocalMedia(media, source(media))
    try {
      expect(size).toBe(offset + 4)
      const tail = Buffer.alloc(4)
      expect((await file.read(tail, 0, 4, offset)).bytesRead).toBe(4)
      expect(tail.toString()).toBe('TAIL')
    } finally { await file.close() }
  })

  it('拒绝非媒体、受保护路径以及过时的媒体来源', async () => {
    await expect(openLocalMedia(path, source())).rejects.toMatchObject({ status: 415 })
    const secret = fixture('.ssh/音频.wav', 'test')
    await expect(openLocalMedia(secret, source(secret))).rejects.toMatchObject({ status: 403 })
    const media = fixture('视频.mov', 'test')
    const before = source(media)
    writeFileSync(media, 'changed')
    await expect(openLocalMedia(media, before)).rejects.toMatchObject({ status: 409 })
    linkSync(media, join(dir, '硬链接.mov'))
    await expect(openLocalMedia(media, source(media))).rejects.toMatchObject({ status: 403 })
  })
})
