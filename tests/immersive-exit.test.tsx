// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { ImmersiveWorkspaceView, type ImmersiveWorkspaceViewProps } from '../src/components/ImmersiveWorkspaceView'

function mockCompactWidth(initial: boolean) {
  let matches = initial
  const listeners = new Set<() => void>()
  vi.stubGlobal('matchMedia', vi.fn(() => ({
    get matches() { return matches },
    addEventListener: (_: string, listener: () => void) => listeners.add(listener),
    removeEventListener: (_: string, listener: () => void) => listeners.delete(listener),
  })))
  return (next: boolean) => {
    matches = next
    act(() => { for (const listener of listeners) listener() })
  }
}

const baseProps = (): ImmersiveWorkspaceViewProps => ({
  title: '测试项目',
  files: [],
  fileContent: null,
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
})

beforeEach(() => { Element.prototype.scrollTo = vi.fn() })
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

describe('immersive workspace exit control', () => {
  it('renders "退出沉浸式工作模式" in the top-left header on wide screens and triggers onExit', () => {
    mockCompactWidth(false)
    const props = baseProps()
    render(<ImmersiveWorkspaceView {...props} />)
    const exitButton = screen.getByRole('button', { name: '退出沉浸式工作模式' })
    expect(exitButton.textContent).toContain('退出沉浸式工作模式')
    fireEvent.click(exitButton)
    expect(props.onExit).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('button', { name: '收起文件目录', exact: true })).toBeTruthy()
  })

  it('renders "退出沉浸式工作模式" in the compact toolbar on narrow screens and triggers onExit', () => {
    mockCompactWidth(true)
    const props = baseProps()
    render(<ImmersiveWorkspaceView {...props} />)
    const exitButton = screen.getByRole('button', { name: '退出沉浸式工作模式' })
    expect(exitButton.textContent).toContain('退出沉浸式工作模式')
    fireEvent.click(exitButton)
    expect(props.onExit).toHaveBeenCalledTimes(1)
  })
})
