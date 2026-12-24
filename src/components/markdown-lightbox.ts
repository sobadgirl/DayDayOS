/*
 * 双击图片看大图：左右按钮或方向键在本文的图片间切换；滚轮缩放，按住图片拖动平移。
 * 每张图默认缩放到固定的图片框内（左右按钮之间），下方显示张数和缩放比例。
 * 只读不写盘。层级高过文件弹窗和记录弹窗。
 */
import './markdown-lightbox.css'

export type LightboxImage = { alt: string; load: () => Promise<string> }

const MIN_SCALE = 0.05
const MAX_SCALE = 8
const PRESETS = [0.5, 1, 1.5, 2, 4]

const percent = (scale: number) => `${Math.round(scale * 100)}%`

export function openImageLightbox(images: LightboxImage[], start: number) {
  if (!images[start]) return
  const before = document.activeElement as HTMLElement | null
  const create = <K extends keyof HTMLElementTagNameMap>(tag: K, className: string) => Object.assign(document.createElement(tag), { className })
  const layer = create('div', 'md-lightbox')
  layer.tabIndex = -1
  layer.setAttribute('role', 'dialog')
  layer.setAttribute('aria-modal', 'true')
  layer.setAttribute('aria-label', '查看图片')

  const button = (className: string, label: string, text: string, run: () => void) => {
    const element = Object.assign(create('button', className), { type: 'button' as const, title: label, textContent: text })
    element.setAttribute('aria-label', label)
    element.addEventListener('click', run)
    return element
  }
  const stage = create('div', 'md-lightbox-stage')
  const picture = create('img', 'md-lightbox-image')
  picture.hidden = true
  picture.draggable = false
  const note = create('p', 'md-lightbox-note')
  const counter = create('span', 'md-lightbox-counter')
  counter.setAttribute('aria-live', 'polite')

  // scale 相对图片原始像素；fitted 表示还停在适应图片框的默认状态。
  let index = start, scale = 1, x = 0, y = 0, fitted = true
  const apply = () => {
    picture.style.width = picture.naturalWidth ? `${picture.naturalWidth * scale}px` : ''
    picture.style.transform = `translate(-50%, -50%) translate(${x}px, ${y}px)`
    zoom.textContent = picture.hidden || !picture.naturalWidth ? '—' : percent(scale)
  }
  const fit = () => {
    const { naturalWidth: width, naturalHeight: height } = picture
    scale = width && height && stage.clientWidth && stage.clientHeight ? Math.min(stage.clientWidth / width, stage.clientHeight / height) : 1
    x = 0
    y = 0
    fitted = true
    apply()
  }
  /** 缩放到指定比例；给了屏幕坐标时，那个点下面的图像保持不动。 */
  const zoomTo = (next: number, at?: { clientX: number; clientY: number }) => {
    if (picture.hidden) return
    const clamped = Math.min(MAX_SCALE, Math.max(MIN_SCALE, next))
    const box = stage.getBoundingClientRect()
    const cx = at ? at.clientX - box.left - box.width / 2 : 0
    const cy = at ? at.clientY - box.top - box.height / 2 : 0
    x = cx - (cx - x) * clamped / scale
    y = cy - (cy - y) * clamped / scale
    scale = clamped
    fitted = false
    apply()
  }

  const menu = create('div', 'md-lightbox-menu')
  menu.setAttribute('role', 'menu')
  menu.hidden = true
  const toggleMenu = (open = menu.hidden) => {
    menu.hidden = !open
    zoom.setAttribute('aria-expanded', String(open))
  }
  const zoom = button('md-lightbox-zoom', '缩放比例', '—', () => toggleMenu())
  zoom.setAttribute('aria-haspopup', 'menu')
  zoom.setAttribute('aria-expanded', 'false')
  const choose = (label: string, run: () => void) => {
    const item = button('', label, label, () => { run(); toggleMenu(false); zoom.focus() })
    item.setAttribute('role', 'menuitem')
    menu.append(item)
  }
  choose('适应窗口', fit)
  for (const value of PRESETS) choose(percent(value), () => { x = 0; y = 0; zoomTo(value) })

  const show = (next: number) => {
    if (next < 0 || next >= images.length) return
    index = next
    const item = images[index]
    note.hidden = !picture.hidden
    note.textContent = '图片加载中'
    counter.textContent = `第 ${index + 1} 张 / 共 ${images.length} 张`
    previous.disabled = index === 0
    following.disabled = index === images.length - 1
    toggleMenu(false)
    // 按钮置灰后焦点会丢到页面上，收回来好让方向键继续可用。
    if (!layer.contains(document.activeElement)) layer.focus()
    void item.load().then(url => {
      // 连续切换时只显示最后选中的那张。
      if (images[index] !== item) return
      // 两张图内容相同时地址不变、不会再触发 load，直接恢复适配。
      const same = picture.getAttribute('src') === url
      picture.src = url
      picture.alt = item.alt
      picture.hidden = false
      note.hidden = true
      if (same) fit()
    }).catch(() => {
      if (images[index] !== item) return
      picture.hidden = true
      note.hidden = false
      note.textContent = '图片读取失败'
      apply()
    })
  }
  const close = () => {
    document.removeEventListener('keydown', keys, true)
    window.removeEventListener('resize', resize)
    layer.remove()
    if (before?.isConnected) before.focus({ preventScroll: true })
  }
  const resize = () => { if (fitted) fit() }
  // 在捕获阶段拦下，下面的弹窗和编辑器收不到这些按键。
  const keys = (event: KeyboardEvent) => {
    if (event.key !== 'Escape' && event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
    event.preventDefault()
    event.stopImmediatePropagation()
    if (event.key !== 'Escape') show(index + (event.key === 'ArrowLeft' ? -1 : 1))
    else if (!menu.hidden) toggleMenu(false)
    else close()
  }

  picture.addEventListener('load', fit)
  picture.addEventListener('pointerdown', down => {
    if (down.button !== 0) return
    down.preventDefault()
    const originX = x - down.clientX, originY = y - down.clientY
    const move = (event: PointerEvent) => {
      x = originX + event.clientX
      y = originY + event.clientY
      fitted = false
      apply()
    }
    const up = () => {
      picture.classList.remove('is-panning')
      picture.removeEventListener('pointermove', move)
      picture.removeEventListener('pointerup', up)
      picture.removeEventListener('pointercancel', up)
    }
    // 拖出图片外松手也要收到事件。
    picture.setPointerCapture?.(down.pointerId)
    picture.classList.add('is-panning')
    picture.addEventListener('pointermove', move)
    picture.addEventListener('pointerup', up)
    picture.addEventListener('pointercancel', up)
  })
  layer.addEventListener('wheel', event => {
    event.preventDefault()
    // 触控板捏合带 ctrlKey，数值很小，单独放大灵敏度。
    zoomTo(scale * Math.exp(-event.deltaY * (event.ctrlKey ? 0.01 : 0.0015)), event)
  }, { passive: false })

  const previous = button('md-lightbox-nav is-prev', '上一张', '‹', () => show(index - 1))
  const following = button('md-lightbox-nav is-next', '下一张', '›', () => show(index + 1))
  const bar = create('div', 'md-lightbox-bar')
  bar.append(counter, zoom, menu)
  stage.append(picture, note)
  layer.append(stage, previous, following, button('md-lightbox-close', '关闭', '×', close), bar)
  layer.addEventListener('click', event => {
    const target = event.target as Node
    if (!menu.hidden && !menu.contains(target) && target !== zoom) toggleMenu(false)
    else if (target === layer || target === stage) close()
  })
  document.addEventListener('keydown', keys, true)
  window.addEventListener('resize', resize)
  document.body.append(layer)
  layer.focus()
  show(index)
}
