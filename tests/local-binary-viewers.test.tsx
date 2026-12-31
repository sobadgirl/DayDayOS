// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { strToU8, zipSync } from 'fflate'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { BinaryFilePreview } from '../src/components/FileVisualPreview'
import BinaryViewer from '../src/features/viewers/BinaryViewers'

const renderWord = vi.hoisted(() => vi.fn())
vi.mock('docx-preview', () => ({ renderAsync: renderWord }))
vi.mock('../src/features/viewers/PdfViewer', () => ({
  default: ({ bytes, downloadUrl }: { bytes: ArrayBuffer; downloadUrl: string }) =>
    <a href={downloadUrl}>{new Uint8Array(bytes).join(',')}</a>,
}))

const profile = '研发'
const MiB = 1024 ** 2
const fetched = vi.fn()
const createObjectURL = vi.fn()
const revokeObjectURL = vi.fn()
function local(bytes: Uint8Array) {
  const readLocalFile = vi.fn(async () => ({ native: true, ok: true, bytes }))
  vi.stubGlobal('hermesLiteDesktop', { readLocalFile })
  return readLocalFile
}
function oversized(size: number) {
  const bytes = new Uint8Array([80, 75, 3, 4])
  Object.defineProperty(bytes, 'byteLength', { value: size })
  Object.defineProperty(bytes.buffer, 'byteLength', { value: size })
  return bytes
}

beforeEach(() => {
  vi.stubGlobal('fetch', fetched)
  createObjectURL.mockReturnValue('blob:local')
  vi.stubGlobal('URL', class extends URL {
    static createObjectURL = createObjectURL
    static revokeObjectURL = revokeObjectURL
  })
})
afterEach(() => {
  cleanup()
  vi.resetAllMocks()
  vi.unstubAllGlobals()
})

describe('本机二进制预览', () => {
  it('大图片由 Blob 显示，同一文件换 profile 后销毁旧链接，读取被拒绝不走网络', async () => {
    const read = local(oversized(16 * MiB + 1))
    const path = '/project/图.png'
    const { rerender } = render(<BinaryFilePreview path={path} profile={profile} kind="image" />)
    const image = await screen.findByRole('img')
    expect(image.getAttribute('src')).toBe('blob:local')
    expect(read).toHaveBeenCalledExactlyOnceWith({ path, profile, binary: true })
    read.mockResolvedValueOnce({ native: true, ok: false, status: 403 })
    rerender(<BinaryFilePreview path={path} profile="访客" kind="image" />)
    expect(image.isConnected).toBe(false)
    expect(revokeObjectURL).toHaveBeenCalledExactlyOnceWith('blob:local')
    expect((await screen.findByRole('alert')).textContent).toContain('HTTP 403')
    expect(fetched).not.toHaveBeenCalled()
  })

  it('超过 100 MiB 的 PDF 交给查看器，下载链接来自相同原件，关闭释放链接', async () => {
    local(oversized(100 * MiB + 1))
    const { unmount } = render(<BinaryViewer path="/大文件.pdf" profile={profile} kind="pdf" />)
    const link = await screen.findByRole('link', { name: '80,75,3,4' })
    expect(link.getAttribute('href')).toBe('blob:local')
    expect(createObjectURL.mock.calls[0][0].type).toBe('application/pdf')
    unmount()
    expect(revokeObjectURL).toHaveBeenCalledExactlyOnceWith('blob:local')
    expect(fetched).not.toHaveBeenCalled()
  })

  it('超过 30 MiB 的 Word 文件直接交给原有沙箱渲染器', async () => {
    local(oversized(30 * MiB + 1))
    render(<BinaryViewer path="/报告.docx" profile={profile} kind="docx" />)
    const frame = await screen.findByTitle('Word 预览')
    expect(frame.getAttribute('sandbox')).not.toContain('allow-scripts')
    fireEvent.load(frame)
    await waitFor(() => expect(renderWord).toHaveBeenCalledOnce())
    expect(new Uint8Array(renderWord.mock.calls[0][0])).toEqual(new Uint8Array([80, 75, 3, 4]))
    expect(fetched).not.toHaveBeenCalled()
  })

  it('本机 Excel、ZIP 使用真实解析器和精确的字节区间', async () => {
    const book = zipSync({
      'xl/workbook.xml': strToU8('<workbook xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheet name="收入" r:id="s1"/></workbook>'),
      'xl/_rels/workbook.xml.rels': strToU8('<Relationships><Relationship Id="s1" Target="sheet.xml"/></Relationships>'),
      'xl/sheet.xml': strToU8('<worksheet><row><c r="A1" t="inlineStr"><is><t>本地表格</t></is></c></row></worksheet>'),
    })
    const padded = new Uint8Array(book.length + 16)
    padded.set(book, 8)
    const read = local(padded.subarray(8, 8 + book.length))
    const { rerender } = render(<BinaryViewer path="/表.xlsx" profile={profile} kind="xlsx" />)
    await screen.findByText('本地表格')
    read.mockResolvedValueOnce({ native: true, ok: true, bytes: zipSync({ '测试.txt': strToU8('正文不展示') }) })
    rerender(<BinaryViewer path="/附件.zip" profile={profile} kind="zip" />)
    await screen.findByText('测试.txt')
    expect(screen.queryByText('正文不展示')).toBeNull()
    expect(fetched).not.toHaveBeenCalled()
  })

  it('切换 profile 后忽略同路径的迟到响应，不下载也不创建额外链接', async () => {
    let finish!: () => void
    const read = local(new Uint8Array([0, 1, 2, 3]).subarray(1, 3))
    read.mockImplementationOnce(() => new Promise(resolve => {
      finish = () => resolve({ native: true, ok: true, bytes: new Uint8Array([9]) })
    }))
    const { rerender } = render(<BinaryViewer path="/同名.pdf" profile="旧账号" kind="pdf" />)
    rerender(<BinaryViewer path="/同名.pdf" profile="新账号" kind="pdf" />)
    await screen.findByRole('link', { name: '1,2' })
    await act(async () => finish())
    expect(screen.getByRole('link').textContent).toBe('1,2')
    expect(createObjectURL).toHaveBeenCalledOnce()
    expect(fetched).not.toHaveBeenCalled()
  })
})

describe('Web 和远程二进制预览', () => {
  it('远程图片沿用带 profile 的数据 URL 请求', async () => {
    vi.stubGlobal('hermesLiteDesktop', { readLocalFile: async () => ({ native: false }) })
    fetched.mockResolvedValueOnce(Response.json({ dataUrl: 'data:image/png;base64,AA==' }))
    render(<BinaryFilePreview path="/cover.png" profile="owner" kind="image" />)
    expect((await screen.findByRole('img')).getAttribute('src')).toBe('data:image/png;base64,AA==')
    expect(fetched).toHaveBeenCalledExactlyOnceWith('/api/fs/read-data-url?path=%2Fcover.png&profile=owner', expect.objectContaining({ credentials: 'include' }))
    expect(createObjectURL).not.toHaveBeenCalled()
  })

  it.each([
    ['image', 16, 413], ['pdf', 100, 413], ['docx', 30, 413],
    ['pdf', 100, 200], ['xlsx', 30, 200], ['zip', 30, 200],
  ] as const)('%s 超出 %i MiB（HTTP %i）说明限制和打开方式', async (kind, limit, status) => {
    const response = new Response(null, { status, headers: status === 413 ? {} : { 'Content-Length': String(limit * MiB + 1) } })
    const consume = vi.spyOn(response, 'arrayBuffer')
    fetched.mockResolvedValueOnce(response)
    render(<BinaryFilePreview path={'/sample.' + kind} profile={profile} kind={kind} />)
    expect((await screen.findByRole('alert')).textContent).toContain(limit + ' MiB。文件过大，无法预览，请在文件所在电脑上打开。')
    expect(consume).not.toHaveBeenCalled()
    expect(fetched).toHaveBeenCalledOnce()
  })
})
