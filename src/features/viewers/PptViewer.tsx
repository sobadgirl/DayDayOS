import { useEffect, useRef, useState } from 'react'
import playerUrl from 'virtual:ppt-frame-url'
import { downloadPpt, type PptNotice } from './ppt-download'
import { desktopBridge } from '../../services/desktop'
import { readDesktopBytes } from '../../services/local-file'
import { FileReadError } from '../../services/file-read'
import { assertPptx, PPTX_WRITE_LIMIT } from './ppt-save'
import './ppt-viewer.css'

type Callbacks = { onDirtyChange?: (dirty: boolean) => void; onEscape?: () => void }
type Props = Callbacks & { url: string; path: string; profile: string }
type Grant = { save: (bytes: ArrayBuffer) => Promise<{ ok: boolean; error?: string }>; close: () => void }
type Deck = { bytes: ArrayBuffer; grant?: Grant; local: boolean; notice?: string }
type Preview = PptNotice | { stage: 'check' | 'approved' | 'canceled' } | ({ stage: 'ready' } & Deck)

async function openForEditing(path: string, profile: string, bytes: ArrayBuffer, signal: AbortSignal): Promise<Grant | undefined> {
  const { openPpt, savePpt, closePpt } = desktopBridge() ?? {}
  if (!openPpt || !savePpt || !closePpt || !/\.pptx$/i.test(path)) return
  try {
    assertPptx(bytes)
    const hash = await crypto.subtle.digest('SHA-256', bytes)
    if (signal.aborted) return
    const sha256 = Array.from(new Uint8Array(hash), v => v.toString(16).padStart(2, '0')).join('')
    const { ok, token } = await openPpt({ path, profile, sha256 })
    if (!ok || !token) return
    return {
      save: data => {
        if (data.byteLength > PPTX_WRITE_LIMIT) return Promise.resolve({ ok: false, error: '编辑后超过 Hermes 的 100 MiB 写入上限，未保存。' })
        assertPptx(data)
        return savePpt(token, new Uint8Array(data))
      },
      close: () => { void closePpt(token).catch(() => {}) },
    }
  } catch { return undefined } // 无法核实本机原件时仍保留只读预览和放映。
}

function playerPage() {
  // 只有随应用发布的引擎脚本能运行。组件和文稿均无法访问宿主的登录态、网络与存储。
  const nonce = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(18))))
  const url = new URL(playerUrl, document.baseURI).href
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'nonce-${nonce}'; style-src 'unsafe-inline'; img-src data: blob:; font-src data: blob:; media-src data: blob:; connect-src data: blob:; base-uri 'none'; form-action 'none'">
    <meta name="referrer" content="no-referrer"></head>
    <body style="margin:0"><div id="root"></div><script nonce="${nonce}" src="${url}"></script></body></html>`
}

function Player({ bytes, name, grant, local, notice, onDirtyChange, onEscape }: Callbacks & Deck & { name: string }) {
  const [page] = useState(playerPage)
  const [error, setError] = useState('')
  const [presenting, setPresenting] = useState(false)
  const [loaded, setLoaded] = useState(false)
  const [dirty, setDirty] = useState(false)
  const port = useRef<MessagePort | null>(null)
  const callbacks = useRef({ onDirtyChange, onEscape })
  callbacks.current = { onDirtyChange, onEscape }

  useEffect(() => {
    if (!dirty) return
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = true }
    callbacks.current.onDirtyChange?.(true)
    window.addEventListener('beforeunload', warn)
    return () => {
      callbacks.current.onDirtyChange?.(false)
      window.removeEventListener('beforeunload', warn)
    }
  }, [dirty])

  useEffect(() => () => {
    port.current?.close()
    port.current = null
  }, [])

  const connect = (frame: HTMLIFrameElement) => {
    if (!frame.contentWindow || port.current || !bytes.byteLength) return
    // 每次打开独占一条通道，不在全局 window 监听文件消息。原始字节只转移一次。
    const { port1, port2 } = new MessageChannel()
    port.current = port1
    port1.onmessage = async ({ data }) => {
      if (port.current !== port1) return
      switch (data?.type) {
        case 'loaded': setLoaded(true); break
        case 'error': setError('文稿可能损坏、加密或超出解析限制，请用本机演示软件打开。'); break
        case 'dirty': if (grant) setDirty(data.value === true); break
        case 'presenting': setPresenting(data.value === true); break
        case 'escape': callbacks.current.onEscape?.(); break
        case 'save':
          if (!grant) return
          try {
            const { ok, error } = await grant.save(data.bytes)
            if (port.current === port1) port1.postMessage({ type: 'saved', ok, error })
          } catch {
            port1.postMessage({ type: 'saved', ok: false, error: '无法确认写入结果，请核对原文件。' })
          }
          break
      }
    }
    frame.contentWindow.postMessage({ type: 'open', name, bytes, editable: Boolean(grant), local, notice }, '*', [port2, bytes])
  }

  useEffect(() => {
    if (loaded || error) return
    const timer = setTimeout(() => setError('演示组件加载超时，请重新打开文件。'), 120_000)
    return () => clearTimeout(timer)
  }, [loaded, error])

  if (error) return <div className="file-editor-empty" role="alert">{error}</div>
  return <div className={presenting ? 'ppt-viewer is-presenting' : 'ppt-viewer'}>
    <iframe title="PowerPoint" sandbox="allow-scripts" allow="fullscreen *" srcDoc={page} onLoad={e => connect(e.currentTarget)} />
    {!loaded && <div className="file-editor-empty" role="status">正在加载幻灯片…</div>}
  </div>
}

export default function PptViewer({ url, path, profile, ...callbacks }: Props) {
  const [preview, setPreview] = useState<Preview>({ stage: 'check' })
  const { stage } = preview
  const grantRef = useRef<Grant | undefined>(undefined)
  useEffect(() => () => grantRef.current?.close(), [])
  useEffect(() => {
    if (stage !== 'check' && stage !== 'approved') return
    const abort = new AbortController()
    const { signal } = abort
    void (async () => {
      const local = await readDesktopBytes(path, profile, signal)
      if (signal.aborted) return
      const result = local ?? await downloadPpt(url, stage === 'approved', signal)
      if (signal.aborted) return
      if ('stage' in result) setPreview(result)
      else if (!result.byteLength) setPreview({ stage: 'error', message: '这个 PPT 文件为空。' })
      else {
        const tooLargeToSave = local && /\.pptx$/i.test(path) && local.byteLength > PPTX_WRITE_LIMIT
        const notice = tooLargeToSave ? '文件超过 Hermes 的 100 MiB 写入上限，只能预览和放映。' : undefined
        const grant = local && !tooLargeToSave ? await openForEditing(path, profile, local, signal) : undefined
        if (signal.aborted) { grant?.close(); return }
        grantRef.current = grant
        setPreview({ stage: 'ready', bytes: result, grant, local: Boolean(local), notice })
      }
    })().catch(cause => {
      if (!signal.aborted) setPreview({ stage: 'error', message: cause instanceof FileReadError ? cause.message : '演示文稿读取中断，请重新打开。' })
    })
    return () => abort.abort()
  }, [stage, url, path, profile])

  if (stage === 'confirm') return <div className="ppt-notice" role="group" aria-label="大文件预览">
    <strong>预览大文件？</strong>
    <p>文件{preview.size ? `约 ${Math.ceil(preview.size / 1024 ** 2)} MiB` : '超过 100 MiB'}，加载幻灯片和图片可能占用较多内存。</p>
    <div>
      <button type="button" onClick={() => setPreview({ stage: 'canceled' })}>取消</button>
      <button type="button" className="ppt-continue" onClick={() => setPreview({ stage: 'approved' })}>继续预览</button>
    </div>
  </div>
  if (stage === 'canceled') return <div className="ppt-notice">
    <p>已取消预览。</p>
    <button type="button" onClick={() => setPreview({ stage: 'check' })}>重新检查</button>
  </div>
  if (stage === 'error') return <div className="file-editor-empty" role="alert">{preview.message}</div>
  if (preview.stage !== 'ready') return <div className="file-editor-empty" role="status">正在打开幻灯片…</div>
  return <Player {...callbacks} {...preview} name={path.split(/[\\/]/).at(-1)!} />
}
