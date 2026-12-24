// @vitest-environment jsdom
import { fireEvent, screen, waitFor } from '@testing-library/dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { openImageLightbox } from '../src/components/markdown-lightbox'

const images = ['甲', '乙', '丙'].map(alt => ({ alt, load: vi.fn(async () => `data:image/png;base64,${alt}`) }))
const shown = () => document.querySelector<HTMLImageElement>('.md-lightbox img')!
// 按键监听挂在 document 上，每个用例都要正常关掉。
afterEach(() => { document.querySelector<HTMLButtonElement>('.md-lightbox-close')?.click(); document.body.innerHTML = '' })

describe('图片大图', () => {
  it('显示张数，按钮和方向键切换，两端置灰', async () => {
    openImageLightbox(images, 0)
    await waitFor(() => expect(shown().alt).toBe('甲'))
    expect(screen.getByText('第 1 张 / 共 3 张')).toBeTruthy()
    const previous = screen.getByRole('button', { name: '上一张' }) as HTMLButtonElement
    const next = screen.getByRole('button', { name: '下一张' }) as HTMLButtonElement
    expect(previous.disabled).toBe(true)
    fireEvent.click(next)
    fireEvent.keyDown(document.body, { key: 'ArrowRight' })
    expect(screen.getByText('第 3 张 / 共 3 张')).toBeTruthy()
    expect(next.disabled).toBe(true)
    fireEvent.keyDown(document.body, { key: 'ArrowLeft' })
    await waitFor(() => expect(shown().getAttribute('src')).toBe('data:image/png;base64,乙'))
  })

  it('Esc 只关大图，不传给下面的弹窗', () => {
    const below = vi.fn()
    document.addEventListener('keydown', below)
    openImageLightbox(images, 1)
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' })
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(below).not.toHaveBeenCalled()
    document.removeEventListener('keydown', below)
  })

  it('滚轮缩放、菜单选比例，切换后回到适应窗口', async () => {
    openImageLightbox(images, 0)
    const stage = document.querySelector('.md-lightbox-stage')!
    Object.defineProperties(stage, { clientWidth: { value: 500 }, clientHeight: { value: 500 } })
    const load = async (alt: string) => {
      await waitFor(() => expect(shown().alt).toBe(alt))
      Object.defineProperties(shown(), { naturalWidth: { value: 1000, configurable: true }, naturalHeight: { value: 800, configurable: true } })
      fireEvent.load(shown())
    }
    const zoom = screen.getByRole('button', { name: '缩放比例' })
    await load('甲')
    expect(zoom.textContent).toBe('50%')
    fireEvent.wheel(shown(), { deltaY: -200 })
    expect(zoom.textContent).toBe('67%')
    fireEvent.click(zoom)
    fireEvent.click(screen.getByRole('menuitem', { name: '200%' }))
    expect(shown().style.width).toBe('2000px')
    fireEvent.keyDown(document.body, { key: 'ArrowRight' })
    await load('乙')
    expect(zoom.textContent).toBe('50%')
  })
})
