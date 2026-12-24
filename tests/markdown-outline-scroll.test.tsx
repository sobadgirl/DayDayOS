// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { useRef } from 'react'
import { MarkdownOutline } from '../src/components/MarkdownOutline'
import { readProjectLastFile, writeProjectLastFile } from '../src/features/project-last-file'

afterEach(() => {
  cleanup()
  window.localStorage?.clear()
  vi.restoreAllMocks()
})

describe('MarkdownOutline scroll indicator and anchor persistence', () => {
  it('updates active heading via posTopRef on scroll and notifies onActiveChange', () => {
    const md = '# 第一节\n\n内容\n\n## 第二节\n\n内容\n\n### 第三节'
    const tops = [40, 200, 420]
    const onSelect = vi.fn()
    const onActiveChange = vi.fn()

    function Harness({ editorReady }: { editorReady: number }) {
      const containerRef = useRef<HTMLDivElement | null>(null)
      const posTopRef = useRef<((pos: number) => number | null) | null>(pos => {
        if (pos === 0) return tops[0]
        if (pos === md.indexOf('## 第二节')) return tops[1]
        return tops[2]
      })
      return (
        <div ref={containerRef} data-testid="scroll-box">
          <MarkdownOutline
            text={md}
            scrollContainerRef={containerRef}
            posTopRef={posTopRef}
            editorReady={editorReady}
            onSelect={onSelect}
            onActiveChange={onActiveChange}
          />
        </div>
      )
    }

    vi.spyOn(window, 'requestAnimationFrame').mockImplementation(cb => {
      cb(0)
      return 1
    })

    const view = render(<Harness editorReady={1} />)
    expect(screen.getByRole('button', { name: '第一节' }).getAttribute('aria-current')).toBe('location')

    // Simulate scrolling down so "第二节" passes the threshold (88px)
    tops[0] = -160
    tops[1] = 50
    tops[2] = 270
    act(() => {
      fireEvent.scroll(screen.getByTestId('scroll-box'))
    })
    expect(screen.getByRole('button', { name: '第二节' }).getAttribute('aria-current')).toBe('location')
    expect(onActiveChange).toHaveBeenCalledWith(md.indexOf('## 第二节'))

    // Simulate scrolling further so "第三节" becomes active
    tops[0] = -380
    tops[1] = -170
    tops[2] = 50
    act(() => {
      fireEvent.scroll(document)
    })
    expect(screen.getByRole('button', { name: '第三节' }).getAttribute('aria-current')).toBe('location')
    expect(onActiveChange).toHaveBeenLastCalledWith(md.indexOf('### 第三节'))

    view.rerender(<Harness editorReady={2} />)
    expect(screen.getByRole('button', { name: '第三节' }).getAttribute('aria-current')).toBe('location')
  })

  it('persists and restores project file anchor in localStorage', () => {
    writeProjectLastFile('default:p1', { file: '/work/doc.md', path: '/work', anchor: 256 })
    expect(readProjectLastFile('default:p1')).toEqual({ file: '/work/doc.md', path: '/work', anchor: 256 })
    writeProjectLastFile('default:p1', undefined)
    expect(readProjectLastFile('default:p1')).toBeUndefined()
  })
})
