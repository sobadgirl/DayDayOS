import { Maximize2, Minimize2, Monitor, RotateCw, Smartphone } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { createPortal } from 'react-dom'
import { previewDocument } from '../chat-messages/DeliveryBlocks'
import { LaserPointerButton } from '../laser-pointer/LaserPointerButton'
import { useLaserPointer } from '../laser-pointer/LaserPointerContext'
import { LASER_POINTER_SHORTCUT, usePointerScopedShortcut } from '../laser-pointer/shortcut'
import './html-preview.css'

export type HtmlPreviewDevice = 'pc' | 'mobile'

export const PC_VIEWPORT_WIDTH = 1280
export const MOBILE_VIEWPORT_WIDTH = 390
export const MOBILE_VIEWPORT_HEIGHT = 844

const STAGE_PAD_X = 24
const STAGE_PAD_Y = 24
const FRAME_BORDER = 2
const PHONE_BEZEL_X = 16
const PHONE_BEZEL_Y = 56
const MIN_PHONE_HEIGHT = 420

type Size = { width: number; height: number }

function useElementSize(ref: React.RefObject<HTMLElement | null>, active: boolean): Size {
  const [size, setSize] = useState<Size>({ width: 0, height: 0 })
  useEffect(() => {
    const node = ref.current
    if (!active || !node) return
    const measure = () => {
      const rect = node.getBoundingClientRect()
      const nextWidth = Math.floor(rect.width > 0 ? rect.width : node.clientWidth)
      const nextHeight = Math.floor(rect.height > 0 ? rect.height : node.clientHeight)
      setSize(prev => {
        if (prev.width === nextWidth && prev.height === nextHeight) return prev
        if (prev.width > 0 && prev.height > 0 && Math.abs(prev.width - nextWidth) <= 1 && Math.abs(prev.height - nextHeight) <= 1) {
          return prev
        }
        return { width: nextWidth, height: nextHeight }
      })
    }
    measure()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(measure)
    observer.observe(node)
    return () => observer.disconnect()
  }, [ref, active])
  return size
}

export type HtmlPreviewControlsProps = {
  device: HtmlPreviewDevice
  onDeviceChange: (device: HtmlPreviewDevice) => void
  onReload: () => void
  onEnterFullscreen: () => void
}

/** HTML 预览工具栏控件：PC 端全屏查看（移动端禁用）、PC 端 / 移动端切换与刷新预览。 */
export function HtmlPreviewControls({ device, onDeviceChange, onReload, onEnterFullscreen }: HtmlPreviewControlsProps) {
  return (
    <div className="html-preview-toolbar-controls">
      <button
        type="button"
        className="html-preview-toolbar-btn is-fullscreen"
        disabled={device !== 'pc'}
        aria-label="全屏查看"
        title={device === 'pc' ? '全屏查看 PC 端预览' : '移动端暂不支持全屏查看'}
        onClick={onEnterFullscreen}
      >
        <Maximize2 size={14} aria-hidden="true" />
        <span>全屏查看</span>
      </button>
      <div className="html-preview-device-toggle" role="group" aria-label="预览设备">
        <button
          type="button"
          aria-pressed={device === 'pc'}
          onClick={() => onDeviceChange('pc')}
          title="PC 桌面视口预览（1280px）"
        >
          <Monitor size={14} aria-hidden="true" />
          <span>PC 端</span>
        </button>
        <button
          type="button"
          aria-pressed={device === 'mobile'}
          onClick={() => onDeviceChange('mobile')}
          title="移动端手机视口预览（390px）"
        >
          <Smartphone size={14} aria-hidden="true" />
          <span>移动端</span>
        </button>
      </div>
      <button
        type="button"
        className="html-preview-toolbar-btn"
        aria-label="刷新预览"
        title="重新运行页面预览"
        onClick={onReload}
      >
        <RotateCw size={14} aria-hidden="true" />
      </button>
    </div>
  )
}

export type HtmlFilePreviewProps = {
  text: string
  title: string
  /** 完整文件路径，仅用于全屏顶栏悬停提示。 */
  path?: string
  device?: HtmlPreviewDevice
  fullscreen?: boolean
  reloadKey?: number
  onFullscreenChange?: (fullscreen: boolean) => void
  onReload?: () => void
  /** 由外部提供切换入口时传 true；独立挂载时自动显示内置顶栏。 */
  hideControls?: boolean
}

/**
 * 隔离沙箱 HTML 渲染预览：
 * - 始终保持 sandbox="allow-scripts"（严禁 allow-same-origin），沿用 DeliveryBlocks 安全策略；
 * - PC 端在窄栏内按 1280px 桌面视口等比缩放（宽栏 1:1 自适应），移动端以 390px 手机框居中展示；
 * - PC 端支持全屏门户查看，支持顶栏按钮与 Esc（含 iframe 内按键转发）退出全屏。
 */
export function HtmlFilePreview({
  text,
  title,
  path,
  device: controlledDevice,
  fullscreen: controlledFullscreen,
  reloadKey: controlledReloadKey,
  onFullscreenChange,
  onReload,
  hideControls = false,
}: HtmlFilePreviewProps) {
  const [innerDevice, setInnerDevice] = useState<HtmlPreviewDevice>('pc')
  const [innerFullscreen, setInnerFullscreen] = useState(false)
  const [innerReloadKey, setInnerReloadKey] = useState(0)

  const device = controlledDevice ?? innerDevice
  const fullscreen = device === 'pc' && (controlledFullscreen ?? innerFullscreen)
  const reloadKey = controlledReloadKey ?? innerReloadKey

  const setFullscreen = useCallback((next: boolean) => {
    if (controlledFullscreen === undefined) setInnerFullscreen(next)
    onFullscreenChange?.(next)
  }, [controlledFullscreen, onFullscreenChange])

  const triggerReload = useCallback(() => {
    if (controlledReloadKey === undefined) setInnerReloadKey(value => value + 1)
    onReload?.()
  }, [controlledReloadKey, onReload])

  const stageRef = useRef<HTMLDivElement>(null)
  const fullscreenRootRef = useRef<HTMLDivElement>(null)
  const fullscreenBodyRef = useRef<HTMLDivElement>(null)
  const fullscreenFrameRef = useRef<HTMLIFrameElement>(null)
  const exitBtnRef = useRef<HTMLButtonElement>(null)
  const lastFocusedRef = useRef<HTMLElement | null>(null)
  const wasFullscreenRef = useRef(false)
  const laser = useLaserPointer()
  const laserActiveRef = useRef(laser.active)
  laserActiveRef.current = laser.active

  usePointerScopedShortcut({
    enabled: fullscreen && laser.available,
    shortcut: LASER_POINTER_SHORTCUT,
    scopeRef: fullscreenRootRef,
    onTrigger: laser.startSpacePress,
  })

  const stageSize = useElementSize(stageRef, !fullscreen)
  const fullscreenSize = useElementSize(fullscreenBodyRef, fullscreen)

  const [token] = useState(() => Math.random().toString(36).slice(2))
  const srcDoc = useMemo(() => previewDocument(text, token, { forwardEscape: true }), [text, token])

  const openFullscreen = useCallback(() => {
    if (device !== 'pc') return
    if (document.activeElement instanceof HTMLElement) lastFocusedRef.current = document.activeElement
    setFullscreen(true)
  }, [device, setFullscreen])

  const closeFullscreen = useCallback(() => {
    setFullscreen(false)
  }, [setFullscreen])

  useEffect(() => {
    if (wasFullscreenRef.current && !fullscreen) {
      const target = lastFocusedRef.current
      lastFocusedRef.current = null
      if (target && target.isConnected) target.focus()
    }
    wasFullscreenRef.current = fullscreen
  }, [fullscreen])

  useEffect(() => {
    if (!fullscreen) return
    if (!lastFocusedRef.current && document.activeElement instanceof HTMLElement) {
      lastFocusedRef.current = document.activeElement
    }
    const prevOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    exitBtnRef.current?.focus()
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented || laserActiveRef.current) return
      event.preventDefault()
      event.stopPropagation()
      closeFullscreen()
    }
    const onMessage = (event: MessageEvent) => {
      if (event.source !== fullscreenFrameRef.current?.contentWindow) return
      if (event.data?.token !== token || event.data?.type !== 'escape') return
      if (laserActiveRef.current) {
        laser.setActive(false)
        return
      }
      closeFullscreen()
    }
    document.addEventListener('keydown', onKeyDown, true)
    window.addEventListener('message', onMessage)
    return () => {
      document.body.style.overflow = prevOverflow
      document.removeEventListener('keydown', onKeyDown, true)
      window.removeEventListener('message', onMessage)
    }
  }, [fullscreen, token, closeFullscreen])

  const isPcScaled = device === 'pc' && stageSize.width > 0 && stageSize.width < PC_VIEWPORT_WIDTH
  let pcScale = 1
  let frameSlotStyle: CSSProperties | undefined
  let iframeStyle: CSSProperties | undefined
  let mobileScreenHeight = MOBILE_VIEWPORT_HEIGHT

  if (device === 'pc' && isPcScaled) {
    const availW = Math.max(240, stageSize.width - STAGE_PAD_X - FRAME_BORDER)
    const availH = Math.max(200, stageSize.height > 0 ? stageSize.height - STAGE_PAD_Y - FRAME_BORDER : 560)
    pcScale = Math.min(1, availW / PC_VIEWPORT_WIDTH)
    const displayW = Math.floor(PC_VIEWPORT_WIDTH * pcScale)
    const displayH = Math.floor(availH)
    const iframeH = Math.ceil(availH / pcScale)
    frameSlotStyle = { width: `${displayW}px`, height: `${displayH}px` }
    iframeStyle = {
      width: `${PC_VIEWPORT_WIDTH}px`,
      height: `${iframeH}px`,
      transform: `scale(${pcScale})`,
      transformOrigin: 'top left',
    }
  } else if (device === 'mobile') {
    const availW = stageSize.width > 0 ? Math.max(200, stageSize.width - STAGE_PAD_X - FRAME_BORDER) : MOBILE_VIEWPORT_WIDTH + PHONE_BEZEL_X
    const availH = stageSize.height > 0 ? Math.max(360, stageSize.height - STAGE_PAD_Y - FRAME_BORDER) : MOBILE_VIEWPORT_HEIGHT + PHONE_BEZEL_Y
    const mobileScale = Math.min(1, availW / (MOBILE_VIEWPORT_WIDTH + PHONE_BEZEL_X))
    mobileScreenHeight = Math.min(MOBILE_VIEWPORT_HEIGHT, Math.max(MIN_PHONE_HEIGHT, Math.floor((availH - PHONE_BEZEL_Y) / mobileScale)))
    frameSlotStyle = {
      width: `${Math.floor(MOBILE_VIEWPORT_WIDTH * mobileScale)}px`,
      height: `${Math.floor(mobileScreenHeight * mobileScale)}px`,
    }
    iframeStyle = mobileScale < 1
      ? {
          width: `${MOBILE_VIEWPORT_WIDTH}px`,
          height: `${mobileScreenHeight}px`,
          transform: `scale(${mobileScale})`,
          transformOrigin: 'top left',
        }
      : { width: `${MOBILE_VIEWPORT_WIDTH}px`, height: `${mobileScreenHeight}px` }
  }

  return (
    <div className="html-preview-root">
      {!hideControls && (
        <div className="html-preview-inline-bar">
          <HtmlPreviewControls
            device={device}
            onDeviceChange={next => {
              setInnerDevice(next)
              if (next !== 'pc' && fullscreen) setFullscreen(false)
            }}
            onReload={triggerReload}
            onEnterFullscreen={openFullscreen}
          />
        </div>
      )}
      {fullscreen ? (
        <div className="html-preview-fullscreen-placeholder" role="status">
          <Monitor size={20} aria-hidden="true" />
          <p>正在全屏查看 PC 端预览</p>
          <button type="button" className="ghost-action" onClick={closeFullscreen}>
            <Minimize2 size={14} aria-hidden="true" />
            <span>退出全屏</span>
          </button>
        </div>
      ) : (
        <div
          ref={stageRef}
          className={`html-preview-stage is-${device}${isPcScaled ? ' is-scaled' : ''}`}
          data-device={device}
          data-scaled={isPcScaled || undefined}
        >
          <div className={`html-preview-viewport is-${device}${isPcScaled ? ' is-scaled' : ''}`}>
            {device === 'mobile' ? (
              <div key="top" className="html-preview-phone-top" aria-hidden="true">
                <span className="html-preview-phone-notch" />
              </div>
            ) : (
              <div key="top" hidden />
            )}
            <div key="frame-slot" className="html-preview-frame-slot" style={frameSlotStyle}>
              {/* Never add allow-same-origin: HTML files must run in an opaque-origin sandbox. */}
              <iframe
                key={reloadKey}
                className="html-preview-frame"
                sandbox="allow-scripts"
                srcDoc={srcDoc}
                title={`预览 ${title}`}
                style={iframeStyle}
              />
            </div>
            {device === 'mobile' ? (
              <div key="bottom" className="html-preview-phone-bottom" aria-hidden="true">
                <span className="html-preview-phone-meta">{MOBILE_VIEWPORT_WIDTH} × {mobileScreenHeight}</span>
                <span className="html-preview-phone-home" />
              </div>
            ) : (
              <div key="bottom" hidden />
            )}
          </div>
        </div>
      )}
      {fullscreen && createPortal(
        <div
          ref={fullscreenRootRef}
          className="html-preview-fullscreen"
          role="dialog"
          aria-modal="true"
          aria-label={`${title} PC 端全屏预览`}
        >
          <header className={`html-preview-fullscreen-bar${laser.available ? ' has-center-action' : ''}`}>
            <div className="html-preview-fullscreen-info">
              <strong title={path ?? title}>{title}</strong>
              <span className="html-preview-fullscreen-badge">PC 端全屏</span>
              {fullscreenSize.width > 0 && fullscreenSize.height > 0 && (
                <span className="html-preview-fullscreen-size">
                  {Math.round(fullscreenSize.width)} × {Math.round(fullscreenSize.height)}
                </span>
              )}
            </div>
            {laser.available && (
              <div className="html-preview-fullscreen-center">
                <LaserPointerButton active={laser.active} onToggle={laser.toggle} />
              </div>
            )}
            <div className="html-preview-fullscreen-actions">
              <button
                type="button"
                className="html-preview-toolbar-btn"
                aria-label="刷新全屏预览"
                title="重新运行页面预览"
                onClick={triggerReload}
              >
                <RotateCw size={14} aria-hidden="true" />
                <span>刷新</span>
              </button>
              <button
                ref={exitBtnRef}
                type="button"
                className="html-preview-toolbar-btn is-exit"
                aria-label="退出全屏"
                title="退出全屏预览（Esc）"
                onClick={closeFullscreen}
              >
                <Minimize2 size={14} aria-hidden="true" />
                <span>退出全屏</span>
              </button>
            </div>
          </header>
          <div ref={fullscreenBodyRef} className="html-preview-fullscreen-body">
            {/* Never add allow-same-origin: HTML files must run in an opaque-origin sandbox. */}
            <iframe
              key={reloadKey}
              ref={fullscreenFrameRef}
              className="html-preview-frame is-fullscreen"
              sandbox="allow-scripts"
              srcDoc={srcDoc}
              title={`全屏预览 ${title}`}
            />
          </div>
        </div>,
        document.body,
      )}
    </div>
  )
}
