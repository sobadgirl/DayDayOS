// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { PaneResizer, usePaneWidth } from '../src/components/PaneResizer'

afterEach(() => { cleanup(); localStorage.clear() })

function Columns({ side }: { side: 'before' | 'after' }) {
  const [width, setWidth] = usePaneWidth('test')
  const rect = (value: number) => (node: HTMLElement | null) => { if (node) node.getBoundingClientRect = () => ({ width: value }) as DOMRect }
  const pane = <div ref={rect(300)}>栏</div>
  return <>
    <div ref={rect(1000)}>{side === 'before' && pane}<PaneResizer label="调宽" side={side} min={160} reserve={320} onResize={setWidth} />{side === 'after' && pane}</div>
    <output>{width ?? '默认'}</output>
  </>
}
const value = () => screen.getByRole('status').textContent
const drag = (to: number) => {
  const handle = screen.getByRole('separator')
  fireEvent(handle, Object.assign(new MouseEvent('pointerdown', { bubbles: true, button: 0, clientX: 500 }), { pointerId: 1 }))
  fireEvent(handle, new MouseEvent('pointermove', { bubbles: true, clientX: to }))
  fireEvent(handle, new MouseEvent('pointerup', { bubbles: true }))
}

describe('栏宽拖动', () => {
  it('左侧栏向右拖变宽，并限制最小和最大值', () => {
    render(<Columns side="before" />)
    drag(560)
    expect(value()).toBe('360')
    drag(0)
    expect(value()).toBe('160')
    drag(5000)
    expect(value()).toBe('680')
  })

  it('右侧栏向左拖变宽，方向键可调，双击恢复默认', () => {
    render(<Columns side="after" />)
    drag(440)
    expect(value()).toBe('360')
    fireEvent.keyDown(screen.getByRole('separator'), { key: 'ArrowLeft' })
    expect(value()).toBe('316')
    fireEvent.doubleClick(screen.getByRole('separator'))
    expect(value()).toBe('默认')
  })

  it('记住上次的宽度，松开后不再跟随', () => {
    render(<Columns side="before" />)
    drag(560)
    fireEvent(screen.getByRole('separator'), new MouseEvent('pointermove', { bubbles: true, clientX: 900 }))
    expect(value()).toBe('360')
    cleanup()
    render(<Columns side="before" />)
    expect(value()).toBe('360')
  })
})
