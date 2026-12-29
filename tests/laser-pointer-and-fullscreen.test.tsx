// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { FileEditor } from '../src/components/FileEditor'
import { ImmersiveWorkspaceView, type ImmersiveWorkspaceViewProps } from '../src/components/ImmersiveWorkspaceView'
import type { FileContent } from '../src/domain/types'
import { ImmersiveLaserProvider } from '../src/features/laser-pointer/LaserPointerContext'
import { LASER_LONG_PRESS_MS, LASER_POINTER_SHORTCUT } from '../src/features/laser-pointer/shortcut'
import type { LiveFileSource } from '../src/features/live-file/useLiveFile'

// Minimal browser mocks for jsdom.
Range.prototype.getClientRects ??= function () {
  return { length: 0, item: () => null, [Symbol.iterator]: function* () {} } as unknown as DOMRectList
}
Element.prototype.scrollTo = vi.fn()
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as never

// Stub heavy third-party visualizers so tests run fast and deterministically.
vi.mock('../src/features/viewers/ExcalidrawView', () => ({
  default: ({ text, readOnly }: { text: string; readOnly: boolean }) => (
    <div data-testid="mock-excalidraw" data-readonly={String(readOnly)}>
      excalidraw:{text.length}
      <button type="button" data-testid="mock-excalidraw-link">打开引用</button>
    </div>
  ),
}))
vi.mock('../src/features/viewers/CanvasView', () => ({
  default: ({ text, readOnly }: { text: string; readOnly: boolean }) => (
    <div data-testid="mock-canvas" data-readonly={String(readOnly)}>
      canvas:{text.length}
    </div>
  ),
}))
vi.mock('../src/features/viewers/MermaidView', () => ({
  default: ({ text }: { text: string }) => <div data-testid="mock-mermaid">mermaid:{text}</div>,
}))
vi.mock('../src/features/viewers/CsvTable', () => ({
  default: ({ text, readOnly }: { text: string; readOnly: boolean }) => (
    <div data-testid="mock-csv" data-readonly={String(readOnly)}>csv:{text}</div>
  ),
}))
vi.mock('../src/features/viewers/BinaryViewers', () => ({
  default: ({ path, kind }: { path: string; kind: string }) => <div data-testid={`mock-binary-${kind}`}>{path}</div>,
}))

const liveSource = (text: string): LiveFileSource => ({
  io: {
    read: vi.fn(async () => ({ text })),
    write: vi.fn(async () => {}),
  },
})

function mockDesktopMatchMedia() {
  vi.stubGlobal('matchMedia', vi.fn(() => ({
    matches: false,
    addEventListener: () => {},
    removeEventListener: () => {},
  })))
}

beforeEach(() => {
  mockDesktopMatchMedia()
})

afterEach(() => {
  cleanup()
  document.body.style.overflow = ''
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('laser pointer (immersive reading mode only)', () => {
  it('does not show laser pointer outside immersive mode', async () => {
    const file: FileContent = { path: '/work/board.excalidraw', text: '{"elements":[]}', binary: false, truncated: false }
    render(<FileEditor file={file} live={liveSource(file.text)} defaultView="reading" />)
    await screen.findByTestId('mock-excalidraw')
    expect(screen.queryByRole('button', { name: /激光笔/ })).toBeNull()
    expect(document.querySelector('.laser-pointer-overlay')).toBeNull()
  })

  it('toggles with Space only when pointer hovers the file viewer, ignores AI chat and inputs, and resets on edit/source/unmount', async () => {
    const file: FileContent = { path: '/work/board.excalidraw', text: '{"elements":[]}', binary: false, truncated: false }
    const props: ImmersiveWorkspaceViewProps = {
      title: '演示项目',
      files: [{ name: 'board.excalidraw', path: file.path, kind: 'file', meta: '', color: '' }],
      fileContent: file,
      selectedFilePath: file.path,
      liveFile: liveSource(file.text).io,
      messages: [],
      isStreaming: false,
      sessions: [],
      onOpenFile: vi.fn(),
      onOpenFolder: vi.fn(),
      onSend: vi.fn(),
      onStop: vi.fn(),
      onSessionChange: vi.fn(),
      onNewSession: vi.fn(),
      onExit: vi.fn(),
    }
    const { unmount } = render(<ImmersiveWorkspaceView {...props} />)
    await screen.findByTestId('mock-excalidraw')

    const laserBtn = screen.getByRole('button', { name: '开启激光笔' })
    expect(laserBtn.getAttribute('aria-keyshortcuts')).toBe(LASER_POINTER_SHORTCUT.ariaKeyShortcuts)
    expect(laserBtn.closest('.viewer-toolbar-center')).toBeTruthy()
    const viewerPanel = document.querySelector('.file-editor-panel') as HTMLElement
    const chatPane = document.querySelector('.wl-chat') as HTMLElement

    // Pointer outside / in chat pane -> Space must NOT toggle laser.
    fireEvent.pointerMove(chatPane)
    fireEvent.keyDown(chatPane, { code: 'Space', key: ' ' })
    fireEvent.keyUp(chatPane, { code: 'Space', key: ' ' })
    expect(laserBtn.getAttribute('aria-pressed')).toBe('false')
    expect(document.querySelector('.laser-pointer-overlay')).toBeNull()

    // Pointer inside middle file viewer -> short tap Space turns laser ON (single full-screen overlay).
    fireEvent.pointerEnter(viewerPanel)
    fireEvent.pointerMove(viewerPanel)
    fireEvent.keyDown(viewerPanel, { code: 'Space', key: ' ' })
    fireEvent.keyUp(viewerPanel, { code: 'Space', key: ' ' })
    expect(screen.getByRole('button', { name: '关闭激光笔' }).getAttribute('aria-pressed')).toBe('true')
    const overlays = document.querySelectorAll('.laser-pointer-overlay')
    expect(overlays).toHaveLength(1)
    expect(overlays[0].classList.contains('is-screen-overlay')).toBe(true)

    // Focus inside an input while laser is ON -> Space must NOT turn laser off.
    const input = document.createElement('input')
    viewerPanel.appendChild(input)
    input.focus()
    fireEvent.pointerEnter(viewerPanel)
    fireEvent.keyDown(input, { code: 'Space', key: ' ' })
    fireEvent.keyUp(input, { code: 'Space', key: ' ' })
    expect(document.querySelector('.laser-pointer-overlay')).toBeTruthy()
    input.remove()

    // While laser covers the whole immersive screen, short tap Space from chat pane turns it OFF.
    fireEvent.pointerLeave(viewerPanel)
    fireEvent.pointerMove(chatPane)
    fireEvent.keyDown(chatPane, { code: 'Space', key: ' ' })
    fireEvent.keyUp(chatPane, { code: 'Space', key: ' ' })
    expect(document.querySelector('.laser-pointer-overlay')).toBeNull()

    // Now that laser is OFF, Space from chat pane must NOT turn it ON.
    fireEvent.keyDown(chatPane, { code: 'Space', key: ' ' })
    fireEvent.keyUp(chatPane, { code: 'Space', key: ' ' })
    expect(document.querySelector('.laser-pointer-overlay')).toBeNull()

    // Turn ON via button, then single-click the laser button underneath the overlay -> turns OFF.
    const toggleOnBtn = screen.getByRole('button', { name: '开启激光笔' })
    fireEvent.click(toggleOnBtn)
    const activeOverlay = document.querySelector('.laser-pointer-overlay') as HTMLElement
    expect(activeOverlay).toBeTruthy()
    const origElementFromPoint = document.elementFromPoint
    document.elementFromPoint = vi.fn(() => toggleOnBtn)
    try {
      fireEvent.pointerDown(activeOverlay, { button: 0, pointerId: 9, clientX: 200, clientY: 50 })
    } finally {
      document.elementFromPoint = origElementFromPoint
    }
    expect(document.querySelector('.laser-pointer-overlay')).toBeNull()

    // Turn ON via button, then switch to edit mode -> laser exits automatically.
    fireEvent.click(screen.getByRole('button', { name: '开启激光笔' }))
    expect(document.querySelector('.laser-pointer-overlay')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '编辑', exact: true }))
    await waitFor(() => {
      expect(document.querySelector('.laser-pointer-overlay')).toBeNull()
      expect(screen.queryByRole('button', { name: /激光笔/ })).toBeNull()
    })

    // Return to reading, turn ON, unmount immersive workspace -> cleanly unmounted.
    fireEvent.click(screen.getByRole('button', { name: '阅读', exact: true }))
    fireEvent.click(await screen.findByRole('button', { name: '开启激光笔' }))
    expect(document.querySelector('.laser-pointer-overlay')).toBeTruthy()
    unmount()
    expect(document.querySelector('.laser-pointer-overlay')).toBeNull()
  })

  it('switches immediately on Space keydown, keeps on short tap, and reverts on long press or blur', async () => {
    const file: FileContent = { path: '/work/board.excalidraw', text: '{"elements":[]}', binary: false, truncated: false }
    const props: ImmersiveWorkspaceViewProps = {
      title: '演示项目',
      files: [{ name: 'board.excalidraw', path: file.path, kind: 'file', meta: '', color: '' }],
      fileContent: file,
      selectedFilePath: file.path,
      liveFile: liveSource(file.text).io,
      messages: [],
      isStreaming: false,
      sessions: [],
      onOpenFile: vi.fn(),
      onOpenFolder: vi.fn(),
      onSend: vi.fn(),
      onStop: vi.fn(),
      onSessionChange: vi.fn(),
      onNewSession: vi.fn(),
      onExit: vi.fn(),
    }
    render(<ImmersiveWorkspaceView {...props} />)
    await screen.findByTestId('mock-excalidraw')
    const viewerPanel = document.querySelector('.file-editor-panel') as HTMLElement
    const chatPane = document.querySelector('.wl-chat') as HTMLElement

    let now = 1000
    vi.spyOn(performance, 'now').mockImplementation(() => now)

    // Case 1: Start OFF -> keydown switches ON immediately -> hold >= threshold -> keyup reverts OFF.
    fireEvent.pointerEnter(viewerPanel)
    fireEvent.pointerMove(viewerPanel)
    fireEvent.keyDown(viewerPanel, { code: 'Space', key: ' ' })
    expect(document.querySelector('.laser-pointer-overlay')).toBeTruthy()
    now += LASER_LONG_PRESS_MS
    fireEvent.keyUp(viewerPanel, { code: 'Space', key: ' ' })
    expect(document.querySelector('.laser-pointer-overlay')).toBeNull()

    // Case 2: Short tap -> switches ON immediately -> release < threshold -> stays ON.
    fireEvent.keyDown(viewerPanel, { code: 'Space', key: ' ' })
    expect(document.querySelector('.laser-pointer-overlay')).toBeTruthy()
    now += 80
    fireEvent.keyUp(viewerPanel, { code: 'Space', key: ' ' })
    expect(document.querySelector('.laser-pointer-overlay')).toBeTruthy()

    // Case 3: Start ON -> keydown from chat switches OFF immediately -> hold >= threshold -> keyup reverts ON.
    fireEvent.pointerLeave(viewerPanel)
    fireEvent.pointerMove(chatPane)
    fireEvent.keyDown(chatPane, { code: 'Space', key: ' ' })
    expect(document.querySelector('.laser-pointer-overlay')).toBeNull()
    now += LASER_LONG_PRESS_MS + 50
    fireEvent.keyUp(chatPane, { code: 'Space', key: ' ' })
    expect(document.querySelector('.laser-pointer-overlay')).toBeTruthy()

    // Case 4: Blur during hold cleanly restores original mode.
    fireEvent.keyDown(chatPane, { code: 'Space', key: ' ' })
    expect(document.querySelector('.laser-pointer-overlay')).toBeNull()
    fireEvent.blur(window)
    expect(document.querySelector('.laser-pointer-overlay')).toBeTruthy()
  })

  it('forwards double-click as a single click to the underlying DOM element and draws on drag', async () => {
    const file: FileContent = { path: '/work/board.excalidraw', text: '{"elements":[]}', binary: false, truncated: false }
    render(
      <ImmersiveLaserProvider>
        <FileEditor file={file} live={liveSource(file.text)} defaultView="reading" />
      </ImmersiveLaserProvider>,
    )
    const linkBtn = await screen.findByTestId('mock-excalidraw-link')
    const onClick = vi.fn()
    linkBtn.addEventListener('click', onClick)

    fireEvent.click(screen.getByRole('button', { name: '开启激光笔' }))
    const overlay = document.querySelector('.laser-pointer-overlay') as HTMLElement
    expect(overlay).toBeTruthy()

    const origElementFromPoint = document.elementFromPoint
    document.elementFromPoint = vi.fn(() => linkBtn)
    try {
      // Single tap should NOT click underneath.
      fireEvent.pointerDown(overlay, { button: 0, pointerId: 1, clientX: 40, clientY: 40 })
      fireEvent.pointerUp(overlay, { button: 0, pointerId: 1, clientX: 40, clientY: 40 })
      expect(onClick).toHaveBeenCalledTimes(0)

      // Second tap quickly at same spot -> forwards single click.
      fireEvent.pointerDown(overlay, { button: 0, pointerId: 2, clientX: 41, clientY: 40 })
      fireEvent.pointerUp(overlay, { button: 0, pointerId: 2, clientX: 41, clientY: 40 })
      expect(onClick).toHaveBeenCalledTimes(1)

      // Drag beyond threshold should NOT forward click and schedules fading SVG trail.
      const rafCallbacks: FrameRequestCallback[] = []
      const origRaf = globalThis.requestAnimationFrame
      globalThis.requestAnimationFrame = vi.fn(cb => { rafCallbacks.push(cb); return rafCallbacks.length })
      try {
        fireEvent.pointerDown(overlay, { button: 0, pointerId: 3, clientX: 10, clientY: 10 })
        fireEvent.pointerMove(overlay, { button: 0, pointerId: 3, clientX: 80, clientY: 50 })
        fireEvent.pointerUp(overlay, { button: 0, pointerId: 3, clientX: 80, clientY: 50 })
        expect(onClick).toHaveBeenCalledTimes(1)
        expect(rafCallbacks.length).toBeGreaterThan(0)
        act(() => { rafCallbacks.shift()!(performance.now()) })
        expect(overlay.querySelector('.laser-pointer-core')?.getAttribute('d')).toMatch(/^M-?\d/)
        expect(overlay.querySelector('.laser-pointer-core')?.getAttribute('d')).toContain('Q')
      } finally {
        globalThis.requestAnimationFrame = origRaf
      }
    } finally {
      document.elementFromPoint = origElementFromPoint
    }
  })

  it('closes laser pointer first on Escape before exiting fullscreen', async () => {
    const file: FileContent = { path: '/work/board.excalidraw', text: '{"elements":[]}', binary: false, truncated: false }
    render(
      <ImmersiveLaserProvider>
        <FileEditor file={file} live={liveSource(file.text)} defaultView="reading" />
      </ImmersiveLaserProvider>,
    )
    await screen.findByTestId('mock-excalidraw')

    fireEvent.click(screen.getByRole('button', { name: '全屏查看' }))
    const dialog = screen.getByRole('dialog', { name: 'board.excalidraw 全屏视图' })
    expect(dialog.classList.contains('is-viewer-fullscreen')).toBe(true)

    const dialogLaserBtn = within(dialog).getByRole('button', { name: '开启激光笔' })
    expect(dialogLaserBtn.closest('.html-preview-fullscreen-center')).toBeTruthy()
    fireEvent.click(dialogLaserBtn)
    expect(within(dialog).getByRole('button', { name: '关闭激光笔' })).toBeTruthy()

    // First Escape turns laser off, fullscreen stays open.
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(screen.getByRole('dialog', { name: 'board.excalidraw 全屏视图' })).toBeTruthy()
    expect(within(dialog).getByRole('button', { name: '开启激光笔' })).toBeTruthy()

    // Second Escape exits fullscreen.
    fireEvent.keyDown(window, { key: 'Escape' })
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'board.excalidraw 全屏视图' })).toBeNull()
    })
  })
})

describe('unified fullscreen support across reading viewers', () => {
  it.each(['汇报.pptx', '旧稿.PPT'])('keeps %s mounted across URL fullscreen changes and dismisses the laser first', async name => {
    const file: FileContent = { path: `/work/${name}`, text: '', binary: true, truncated: false }
    const change = vi.fn()
    const editor = (fullscreen: boolean) => (
      <ImmersiveLaserProvider>
        <FileEditor file={file} previewProfile="designer" previewFullscreen={fullscreen} onPreviewFullscreenChange={change} />
      </ImmersiveLaserProvider>
    )
    const { rerender } = render(editor(false))
    const preview = await screen.findByTestId('mock-binary-pptx')
    fireEvent.click(screen.getByRole('button', { name: '全屏查看' }))
    expect(change).toHaveBeenCalledExactlyOnceWith(true)
    rerender(editor(true))
    const dialog = screen.getByRole('dialog', { name: `${name} 全屏视图` })
    expect(within(dialog).getByTestId('mock-binary-pptx')).toBe(preview)
    fireEvent.click(within(dialog).getByRole('button', { name: '开启激光笔' }))
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(change).toHaveBeenCalledTimes(1)
    expect(within(dialog).getByRole('button', { name: '开启激光笔' })).toBeTruthy()
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(change).toHaveBeenLastCalledWith(false)
    rerender(editor(false))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(screen.getByTestId('mock-binary-pptx')).toBe(preview)
  })

  it.each([
    { path: '/work/10-画板.excalidraw', text: '{"elements":[]}', badge: '画板全屏', testId: 'mock-excalidraw' },
    { path: '/work/09-画布.canvas', text: '{"nodes":[],"edges":[]}', badge: '画布全屏', testId: 'mock-canvas' },
    { path: '/work/08-流程.mmd', text: 'graph TD; A-->B', badge: 'Mermaid 全屏', testId: 'mock-mermaid' },
    { path: '/work/07-表格.csv', text: 'a,b\n1,2', badge: '表格全屏', testId: 'mock-csv' },
  ])('opens and closes fullscreen without remounting for $path', async ({ path, text, badge, testId }) => {
    const file: FileContent = { path, text, binary: false, truncated: false }
    render(<FileEditor file={file} live={liveSource(text)} defaultView="reading" />)
    const before = await screen.findByTestId(testId)

    fireEvent.click(screen.getByRole('button', { name: '全屏查看' }))
    const name = path.split('/').at(-1)!
    const dialog = screen.getByRole('dialog', { name: `${name} 全屏视图` })
    expect(within(dialog).getByText(badge)).toBeTruthy()
    expect(screen.getByTestId(testId)).toBe(before)

    fireEvent.click(within(dialog).getByRole('button', { name: '退出全屏' }))
    expect(screen.queryByRole('dialog', { name: `${name} 全屏视图` })).toBeNull()
    expect(screen.getByTestId(testId)).toBe(before)
  })

  it('supports fullscreen for svg and pdf binary preview', async () => {
    const svgFile: FileContent = { path: '/work/diagram.svg', text: '<svg xmlns="http://www.w3.org/2000/svg"></svg>', binary: false, truncated: false }
    const { unmount } = render(<FileEditor file={svgFile} live={liveSource(svgFile.text)} defaultView="reading" />)
    fireEvent.click(screen.getByRole('button', { name: '全屏查看' }))
    const svgDialog = screen.getByRole('dialog', { name: 'diagram.svg 全屏视图' })
    expect(within(svgDialog).getByText('SVG 全屏')).toBeTruthy()
    fireEvent.click(within(svgDialog).getByRole('button', { name: '退出全屏' }))
    unmount()

    const pdfFile: FileContent = { path: '/work/report.pdf', text: '', binary: true, truncated: false }
    render(
      <ImmersiveLaserProvider>
        <FileEditor file={pdfFile} previewProfile="default" />
      </ImmersiveLaserProvider>,
    )
    await screen.findByTestId('mock-binary-pdf')
    expect(screen.getByRole('button', { name: '开启激光笔' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '全屏查看' }))
    const pdfDialog = screen.getByRole('dialog', { name: 'report.pdf 全屏视图' })
    expect(within(pdfDialog).getByText('PDF 全屏')).toBeTruthy()
    expect(within(pdfDialog).getByRole('button', { name: '开启激光笔' })).toBeTruthy()
    act(() => { fireEvent.click(within(pdfDialog).getByRole('button', { name: '退出全屏' })) })
    expect(screen.queryByRole('dialog', { name: 'report.pdf 全屏视图' })).toBeNull()
  })
})
