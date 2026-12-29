import { createRoot } from 'react-dom/client'
import { useCallback, useEffect, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight, Minus, PanelLeft, Pencil, Play, Plus, Projector, Save } from 'lucide-react'
import { PowerPointViewer, PptxI18nProvider, type PowerPointViewerHandle, type PowerPointViewerProps } from 'pptx-react-viewer/no-i18next'
import { translationsZhCN } from 'pptx-react-viewer/i18n/zh-CN'
import viewerStyle from 'pptx-react-viewer/styles.css?inline'
import style from './ppt-frame.css?inline'
import { PPT_MAX_BYTES } from './ppt-download'

const translate = (key: string) => translationsZhCN[key]
const hiddenActions: PowerPointViewerProps['hiddenActions'] = ['file', 'share', 'broadcast', 'export', 'record', 'help']
const customization: PowerPointViewerProps['customization'] = {
  disabledFeatures: ['collaboration', 'ai', 'copyBetweenWindows', 'recordNarration'],
  activeContent: { fileOrigin: 'internet', linkedMacros: false, activeX: 'off' },
  hiddenPanels: ['titleBar', 'quickAccessToolbar', 'statusBar'],
  hiddenDialogs: ['share', 'broadcast', 'options', 'print', 'export'],
  capabilities: { share: false, print: false, export: false },
  coach: { enabled: false }, captions: { enabled: false },
}

function Deck({ content, name, port, editable, local, initialNotice }: {
  content: Uint8Array; name: string; port: MessagePort; editable: boolean; local: boolean; initialNotice?: string
}) {
  // 本机大型媒体不受输入上限影响。仅给解压后的额外数据留出余量，保留引擎的 ZIP 条目保护。
  const [limits] = useState(() => local
    ? { maxUncompressedBytes: Math.max(PPT_MAX_BYTES, content.byteLength + 128 * 1024 ** 2) }
    : { maxInputBytes: PPT_MAX_BYTES, maxUncompressedBytes: PPT_MAX_BYTES })
  const player = useRef<PowerPointViewerHandle>(null)
  const [editing, setEditing] = useState(false)
  const [dirty, setDirty] = useState(false)
  const [presenting, setPresenting] = useState(false)
  const [thumbnails, setThumbnails] = useState(true)
  const [index, setIndex] = useState(0)
  const [count, setCount] = useState(0)
  const [zoom, setZoom] = useState(1)
  const [notice, setNotice] = useState(initialNotice ?? '')
  const [saving, setSaving] = useState(false)
  const saveRevision = useRef<number | null>(null)

  const save = useCallback(async () => {
    const api = player.current
    if (!editable || !api || saveRevision.current !== null) return
    saveRevision.current = -1
    setSaving(true)
    setNotice('')
    try {
      // 快捷键可能在文本框尚未提交时触发，先让组件处理失焦并刷新状态。
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
      await new Promise<void>(resolve => requestAnimationFrame(() => resolve()))
      if (!player.current?.isDirty()) {
        setNotice('没有需要保存的修改。')
        saveRevision.current = null
        setSaving(false)
        return
      }
      const snapshot = await player.current.getSaveSnapshot()
      if (snapshot.keepOriginal) {
        setNotice('保存会丢失原稿中的部分内容，已停止写入。')
        saveRevision.current = null
        setSaving(false)
        return
      }
      saveRevision.current = snapshot.revision
      const bytes = snapshot.content.slice().buffer
      port.postMessage({ type: 'save', bytes }, [bytes])
    } catch {
      saveRevision.current = null
      setSaving(false)
      setNotice('保存失败，修改仍保留在此页。')
    }
  }, [editable, port])

  useEffect(() => {
    port.onmessage = ({ data }) => {
      if (data?.type !== 'saved' || saveRevision.current === null) return
      const revision = saveRevision.current
      saveRevision.current = null
      setSaving(false)
      if (data.ok) {
        const unchanged = player.current?.getSaveRevision() === revision
        player.current?.acknowledgeSave(revision)
        setNotice(unchanged ? '已保存到原文件。' : '已保存，后续修改仍需保存。')
      } else setNotice(data.error || '保存失败，修改仍保留在此页。')
    }
    const keys = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !presenting && !e.defaultPrevented && !document.querySelector('[role="dialog"],[role="menu"]')) {
        port.postMessage({ type: 'escape' })
      }
    }
    const saveShortcut = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
        e.preventDefault()
        e.stopImmediatePropagation()
        if (editable && !presenting && (editing || dirty)) void save()
      }
    }
    window.addEventListener('keydown', keys)
    window.addEventListener('keydown', saveShortcut, true)
    return () => {
      window.removeEventListener('keydown', keys)
      window.removeEventListener('keydown', saveShortcut, true)
    }
  }, [port, presenting, editing, editable, dirty, save])

  const play = (start: boolean) => {
    if (start) player.current?.goTo(0)
    player.current?.setMode('present')
    // 嵌入环境可能禁止原生全屏，仍可在 DayDayOS 内铺满放映。
    void document.documentElement.requestFullscreen?.().catch(() => {})
  }
  const onPresent = useCallback((value: boolean) => {
    setPresenting(value)
    port.postMessage({ type: 'presenting', value })
    if (!value && document.fullscreenElement) void document.exitFullscreen().catch(() => {})
  }, [port])
  const onDirty = useCallback((value: boolean) => {
    setDirty(value)
    if (value) setNotice('')
    port.postMessage({ type: 'dirty', value })
  }, [port])
  useEffect(() => {
    const onFullscreenChange = () => {
      if (!document.fullscreenElement && player.current?.getMode() === 'present') player.current.setMode('edit')
    }
    document.addEventListener('fullscreenchange', onFullscreenChange)
    return () => document.removeEventListener('fullscreenchange', onFullscreenChange)
  }, [])

  return <PptxI18nProvider locale="zh-CN" translate={translate}>
    {!presenting && <div className="deck-controls" role="toolbar" aria-label="演示文稿">
      <button className="deck-thumbs" aria-label="缩略图" title="缩略图" aria-pressed={thumbnails} onClick={() => setThumbnails(!thumbnails)}><PanelLeft /></button>
      <button aria-label="上一页" title="上一页" disabled={index === 0} onClick={() => player.current?.goPrev()}><ChevronLeft /></button>
      <span>{count ? `${index + 1} / ${count}` : '…'}</span>
      <button aria-label="下一页" title="下一页" disabled={index + 1 >= count} onClick={() => player.current?.goNext()}><ChevronRight /></button>
      <div className="deck-zoom">
        <button aria-label="缩小" title="缩小" onClick={() => player.current?.zoomOut()}><Minus /></button>
        <button aria-label="重置缩放" title="重置缩放" onClick={() => player.current?.zoomReset()}>{Math.round(zoom * 100)}%</button>
        <button aria-label="放大" title="放大" onClick={() => player.current?.zoomIn()}><Plus /></button>
      </div>
      <div className="deck-actions">
        {editable && (editing || dirty) && <button disabled={saving} aria-label="保存" title="保存到原文件（⌘S / Ctrl+S）" onClick={save}>
          <Save /><span>{saving ? '正在保存' : '保存'}</span>
        </button>}
        {editable && <button aria-pressed={editing} title={editing ? '返回预览' : '编辑'} onClick={() => setEditing(!editing)}>
          <Pencil />{editing ? '预览' : '编辑'}{dirty && <i aria-label="有未保存的修改" />}
        </button>}
        <button aria-label="从头放映" title="从头放映" onClick={() => play(true)}><Projector /></button>
        <button className="deck-play" title="从当前页放映" onClick={() => play(false)}><Play />放映</button>
      </div>
    </div>}
    {notice && !presenting && <div className="deck-notice" role="status">{notice}<button aria-label="关闭提示" onClick={() => setNotice('')}>×</button></div>}
    <main>
      <PowerPointViewer ref={player} fileName={name} content={content}
        canEdit={editable && editing} readOnly={!editable || !editing} showToolbar={editable && editing} showThumbnails={thumbnails}
        inspectorInitiallyOpen={false} hiddenActions={hiddenActions} customization={customization}
        googleFonts={false} allowExternalContent={false} autosave={false} limits={limits}
        onHyperlinkClick={link => link.targetSlideIndex !== undefined && !link.url}
        onOpenFile={() => setNotice('请从 DayDayOS 文件列表打开其他文稿。')}
        onNewFile={() => setNotice('请从文件列表打开已有文稿。')}
        onLoad={({ slideCount }) => {
          setCount(slideCount)
          port.postMessage({ type: slideCount ? 'loaded' : 'error' })
        }}
        onError={() => port.postMessage({ type: 'error' })}
        onPresentationChange={onPresent} onDirtyChange={editable ? onDirty : undefined} onSlideCountChange={setCount}
        onActiveSlideChange={setIndex} onZoomChange={setZoom}
      />
    </main>
  </PptxI18nProvider>
}

function open(event: MessageEvent) {
  const { data, ports, source } = event
  if (source !== parent || data?.type !== 'open' || !ports[0] || !(data.bytes instanceof ArrayBuffer)) return
  window.removeEventListener('message', open)
  const port = ports[0]
  const styles = document.createElement('style')
  styles.textContent = viewerStyle + '\n' + style
  document.head.append(styles)
  createRoot(document.getElementById('root')!, { onUncaughtError: () => port.postMessage({ type: 'error' }) })
    .render(<Deck name={data.name} editable={data.editable === true} content={new Uint8Array(data.bytes)} port={port}
      local={data.local === true} initialNotice={typeof data.notice === 'string' ? data.notice : undefined} />)
}
window.addEventListener('message', open)
