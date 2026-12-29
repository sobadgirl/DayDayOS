// @vitest-environment jsdom
import type { ReactNode } from 'react'
import type { Root } from 'react-dom/client'
import type { PowerPointViewerProps } from 'pptx-react-viewer/no-i18next'
import { act, fireEvent, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'

const viewer = vi.hoisted(() => vi.fn((_props: PowerPointViewerProps) => null))
vi.mock('pptx-react-viewer/no-i18next', () => ({
  PowerPointViewer: viewer,
  PptxI18nProvider: ({ children }: { children: ReactNode }) => children,
}))
// 缩小远程下载阈值，避免为测试分配几百 MiB 的文稿。
vi.mock('../src/features/viewers/ppt-download', () => ({ PPT_MAX_BYTES: 500 }))
let root: Root | undefined
vi.mock('react-dom/client', async importOriginal => {
  const client = await importOriginal<typeof import('react-dom/client')>()
  return { ...client, createRoot: (...args: Parameters<typeof client.createRoot>) => (root = client.createRoot(...args)) }
})

afterEach(() => {
  act(() => root?.unmount())
  root = undefined
  viewer.mockClear()
  vi.resetModules()
})

it.each([true, false])('放映组件保留解压保护并显示宿主传来的只读原因（本机 %s）', async local => {
  document.body.innerHTML = '<div id="root"></div>'
  await import('../src/features/viewers/ppt-frame')
  const channel = new MessageChannel()
  const notice = local ? '超过写入上限，只能预览和放映。' : undefined
  const bytes = new ArrayBuffer(local ? 501 : 500)
  try {
    await act(async () => {
      window.dispatchEvent(new MessageEvent('message', {
        source: window, ports: [channel.port2],
        data: { type: 'open', name: '测试.pptx', bytes, editable: false, local, notice },
      }))
    })
    const [props] = viewer.mock.calls.at(-1)!
    expect(props).toMatchObject({ readOnly: true, canEdit: false, allowExternalContent: false })
    expect(screen.queryByRole('button', { name: '编辑' })).toBeNull()
    expect(screen.getByRole('button', { name: '放映' })).toBeTruthy()
    if (local) {
      expect(props.limits?.maxInputBytes).toBeUndefined()
      expect(props.limits?.maxUncompressedBytes).toBe(bytes.byteLength + 128 * 1024 ** 2)
      expect(screen.getByRole('status').textContent).toContain(notice)
      fireEvent.click(screen.getByRole('button', { name: '关闭提示' }))
      expect(screen.queryByRole('status')).toBeNull()
    } else {
      expect(props.limits).toMatchObject({ maxInputBytes: 500, maxUncompressedBytes: 500 })
      expect(screen.queryByRole('status')).toBeNull()
    }
  } finally {
    channel.port1.close()
    channel.port2.close()
  }
})
