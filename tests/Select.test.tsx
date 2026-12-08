// @vitest-environment jsdom
import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { Select, type SelectOption } from '../src/components/ui/Select'

afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals() })
const options: SelectOption[] = [{ value: '', label: '全部 BOT' }, { value: 'disabled', label: '暂停的 BOT', disabled: true }, { value: 'design', label: '设计师', description: '产品视觉与交互设计' }, { value: 'dev', label: '开发工程师' }]
function Example({ rows = options, searchable = false }: { rows?: SelectOption[]; searchable?: boolean }) {
  const [value, setValue] = useState('')
  return <Select aria-label="筛选 BOT" value={value} onChange={setValue} options={rows} searchable={searchable} />
}

describe('shared Select', () => {
  it('portals outside clipping containers, marks the current value, and commits without submitting its form', () => {
    const onChange = vi.fn(), submit = vi.fn(event => event.preventDefault())
    const { container } = render(<form onSubmit={submit} style={{ overflow: 'hidden' }}><Select aria-label="成员" value="" onChange={onChange} options={options} /></form>)
    const button = screen.getByRole('combobox', { name: '成员' })
    fireEvent.click(button)
    expect(container.contains(screen.getByRole('listbox'))).toBe(false)
    expect(screen.getByRole('option', { name: '全部 BOT' }).getAttribute('aria-selected')).toBe('true')
    expect(onChange).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('option', { name: '开发工程师' }))
    expect(onChange).toHaveBeenCalledExactlyOnceWith('dev')
    expect(submit).not.toHaveBeenCalled()
    expect(screen.queryByRole('listbox')).toBeNull()
    expect(document.activeElement).toBe(button)
  })

  it('navigates enabled options, selects with Enter, and cancels with Escape without committing', () => {
    render(<Example />)
    const button = screen.getByRole('combobox')
    fireEvent.keyDown(button, { key: 'ArrowDown' })
    const list = screen.getByRole('listbox')
    expect(document.activeElement).toBe(list)
    fireEvent.keyDown(list, { key: 'ArrowDown' })
    expect(document.getElementById(list.getAttribute('aria-activedescendant')!)?.textContent).toContain('设计师')
    fireEvent.keyDown(list, { key: 'Enter' })
    expect(button.textContent).toContain('设计师')
    fireEvent.click(button)
    fireEvent.keyDown(screen.getByRole('listbox'), { key: 'End' })
    fireEvent.keyDown(screen.getByRole('listbox'), { key: 'Escape' })
    expect(button.textContent).toContain('设计师')
    expect(document.activeElement).toBe(button)
  })

  it('automatically searches long lists by label or description and preserves IME input', () => {
    const onChange = vi.fn()
    render(<Select aria-label="项目" value="" onChange={onChange} options={[...options, ...Array.from({ length: 6 }, (_, i) => ({ value: `extra-${i}`, label: `项目 ${i}` }))]} />)
    fireEvent.click(screen.getByRole('combobox'))
    const input = screen.getByRole('searchbox', { name: '搜索项目' })
    expect(document.activeElement).toBe(input)
    fireEvent.change(input, { target: { value: '视觉' } })
    expect(screen.getAllByRole('option')).toHaveLength(1)
    fireEvent.compositionStart(input)
    fireEvent.keyDown(input, { key: 'Enter', isComposing: true })
    expect(onChange).not.toHaveBeenCalled()
    fireEvent.compositionEnd(input)
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(onChange).toHaveBeenCalledExactlyOnceWith('design')
  })

  it('shows an empty search state and cannot submit a stale highlighted result', () => {
    const onChange = vi.fn()
    render(<Select aria-label="项目" value="design" onChange={onChange} options={options} searchable />)
    fireEvent.click(screen.getByRole('combobox'))
    const search = screen.getByRole('searchbox')
    fireEvent.change(search, { target: { value: 'not found' } })
    expect(screen.getByRole('status').textContent).toContain('没有匹配')
    fireEvent.keyDown(search, { key: 'ArrowDown' })
    fireEvent.keyDown(search, { key: 'Enter' })
    expect(onChange).not.toHaveBeenCalled()
    expect(screen.getByRole('listbox')).toBeTruthy()
  })

  it('dismisses on outside pointer/focus without stealing focus, while Tab restores the local tab sequence', () => {
    render(<><Example /><button>下一项</button></>)
    const button = screen.getByRole('combobox'), next = screen.getByRole('button', { name: '下一项' })
    fireEvent.click(button)
    fireEvent.pointerDown(next)
    act(() => next.focus())
    expect(screen.queryByRole('listbox')).toBeNull()
    expect(document.activeElement).toBe(next)
    fireEvent.click(button)
    fireEvent.keyDown(screen.getByRole('listbox'), { key: 'Tab' })
    expect(screen.queryByRole('listbox')).toBeNull()
    expect(document.activeElement).toBe(button)
    fireEvent.click(button)
    act(() => next.focus())
    expect(screen.queryByRole('listbox')).toBeNull()
  })

  it('does not open a disabled control or select a disabled row and closes if disabled while open', () => {
    const onChange = vi.fn()
    const { rerender } = render(<Select aria-label="项目" value="" onChange={onChange} options={options} disabled />)
    fireEvent.click(screen.getByRole('combobox'))
    expect(screen.queryByRole('listbox')).toBeNull()
    rerender(<Select aria-label="项目" value="" onChange={onChange} options={options} />)
    fireEvent.click(screen.getByRole('combobox'))
    fireEvent.click(screen.getByRole('option', { name: '暂停的 BOT' }))
    expect(onChange).not.toHaveBeenCalled()
    rerender(<Select aria-label="项目" value="" onChange={onChange} options={options} disabled />)
    expect(screen.queryByRole('listbox')).toBeNull()
  })

  it('discards removed options before keyboard selection and reflects controlled changes', () => {
    const onChange = vi.fn()
    const { rerender } = render(<Select aria-label="项目" value="design" onChange={onChange} options={options} />)
    fireEvent.click(screen.getByRole('combobox'))
    rerender(<Select aria-label="项目" value="dev" onChange={onChange} options={[options[3]]} />)
    expect(screen.getByRole('combobox').textContent).toContain('开发工程师')
    fireEvent.keyDown(screen.getByRole('listbox'), { key: 'Enter' })
    expect(onChange).not.toHaveBeenCalled()
    expect(screen.queryByRole('listbox')).toBeNull()
  })

  it('positions above a low trigger and clamps long content within a narrow viewport', () => {
    vi.stubGlobal('innerWidth', 320); vi.stubGlobal('innerHeight', 600)
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ left: 270, right: 490, top: 540, bottom: 580, width: 220, height: 40, x: 270, y: 540, toJSON() {} })
    render(<Select aria-label="目录" value="long" onChange={vi.fn()} options={[{ value: 'long', label: '/很长的工作目录/'.repeat(15) }]} />)
    const button = screen.getByRole('combobox')
    expect(button.getAttribute('title')).toContain('/很长的工作目录/')
    fireEvent.click(button)
    const panel = screen.getByRole('listbox').parentElement!
    expect(parseFloat(panel.style.left) + parseFloat(panel.style.width)).toBeLessThanOrEqual(312)
    expect(parseFloat(panel.style.left)).toBeGreaterThanOrEqual(8)
    expect(parseFloat(panel.style.bottom)).toBe(66)
    expect(panel.style.height).toBe('')
    expect(parseFloat(panel.style.maxHeight)).toBeLessThanOrEqual(360)
  })

  it('scrolls keyboard-highlighted entries into view and supports typeahead without committing', () => {
    const scroll = vi.fn()
    Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', { value: scroll, configurable: true })
    const onChange = vi.fn()
    render(<Select aria-label="项目" value="a" onChange={onChange} options={[{ value: 'a', label: 'Alpha' }, { value: 'b', label: 'Beta' }]} />)
    fireEvent.click(screen.getByRole('combobox'))
    fireEvent.keyDown(screen.getByRole('listbox'), { key: 'b' })
    expect(document.getElementById(screen.getByRole('listbox').getAttribute('aria-activedescendant')!)?.textContent).toBe('Beta')
    expect(scroll).toHaveBeenCalledWith({ block: 'nearest' })
    expect(onChange).not.toHaveBeenCalled()
    delete (HTMLElement.prototype as { scrollIntoView?: unknown }).scrollIntoView
  })
})
