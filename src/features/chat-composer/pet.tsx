import { useEffect, useMemo, useRef, useState } from 'react'
import { X } from 'lucide-react'
import type { ComposerRequest } from './types'
import './pet.css'

type PetProps = {
  profile: string
  sessionId?: string
  request?: ComposerRequest
  argument?: string
  onClose: () => void
}
type Entry = { slug: string; displayName: string; installed: boolean }
type Sprite = {
  enabled: boolean; slug: string; displayName: string; mime: string; spritesheetBase64: string
  scale: number; frameW: number; frameH: number; loopMs: number; framesPerState: number
  framesByState?: Record<string, number>; framesByRow?: Record<string, number>; stateRows: string[]
}

function PetAnimation({ pet, scale }: { pet: Sprite; scale: number }) {
  const [frame, setFrame] = useState(0)
  const [failed, setFailed] = useState(false)
  const row = Math.max(0, pet.stateRows?.indexOf('idle') ?? 0)
  const count = pet.framesByRow?.idle || pet.framesByState?.idle || pet.framesPerState
  const valid = useMemo(() => ['image/png', 'image/webp'].includes(pet.mime) && typeof pet.spritesheetBase64 === 'string'
    && /^[a-z0-9+/]+=*$/i.test(pet.spritesheetBase64)
    && [count, pet.frameW, pet.frameH, pet.loopMs].every(n => Number.isSafeInteger(n) && n > 0), [pet, count])
  useEffect(() => {
    if (!valid || failed || count < 2 || matchMediaSafe()) return
    const timer = setInterval(() => setFrame(value => (value + 1) % count), Math.max(32, pet.loopMs / count))
    return () => clearInterval(timer)
  }, [count, pet.loopMs, valid, failed])
  if (!valid || failed) return <small>当前宠物的图像无法显示。</small>
  return <div className="pet-viewport">
    <div style={{ width: pet.frameW * scale, height: pet.frameH * scale }}>
      <img alt={pet.displayName || pet.slug} draggable={false} onError={() => setFailed(true)}
        style={{ transform: 'translate(' + (-frame * pet.frameW * scale) + 'px,' + (-row * pet.frameH * scale) + 'px) scale(' + scale + ')' }}
        src={'data:' + pet.mime + ';base64,' + pet.spritesheetBase64} />
    </div>
  </div>
}

function matchMediaSafe() {
  return window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches
}

function PetDialog({ profile, request, argument = '', onClose }: PetProps) {
  const dialog = useRef<HTMLDialogElement>(null)
  const mounted = useRef(false)
  const [pet, setPet] = useState<Sprite>()
  const [items, setItems] = useState<Entry[]>()
  const [scale, setScale] = useState(.33)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [verb = '', value, ...rest] = argument.trim().toLowerCase().split(/\s+/)
  const unsupported = !['', 'list', 'gallery', 'browse', 'all', 'status', 'off', 'scale', 'on'].includes(verb)
    || (verb === 'scale' ? !value || !Number.isFinite(Number(value)) || rest.length > 0 : Boolean(value))

  async function load(preview = false) {
    if (!request || !profile.trim() || profile.trim().toLowerCase() === 'current') return
    const result = await request<Sprite>('pet.info', { profile })
    if (!mounted.current) return
    if (typeof result?.enabled !== 'boolean') throw new Error('当前宠物状态无效。')
    setPet(result)
    const factor = preview && verb === 'scale' ? Number(value) : result.scale ?? .33
    setScale(Math.max(.1, Math.min(3, factor)))
  }
  useEffect(() => {
    mounted.current = true
    const element = dialog.current!
    if (element.showModal) element.showModal()
    else element.open = true
    if (unsupported) setError(verb === 'hatch' ? '孵化需要官方 Desktop 的宠物生成器。' : '用法：/pet list、/pet status、/pet off、/pet scale <倍数>。')
    else if (!request || !profile.trim() || profile.trim().toLowerCase() === 'current') setError('需要连接当前 BOT 的原生 Hermes 网关。')
    else void load(true).catch(() => { if (mounted.current) setError('读取失败，请检查当前 BOT 的连接后重试。') })
    return () => { mounted.current = false; element.close?.() }
  }, [])

  async function run(action: 'list' | 'select' | 'disable' | 'scale', item?: Entry) {
    if (busy || !request || !profile.trim() || profile.trim().toLowerCase() === 'current') return
    setBusy(true)
    setError('')
    setNotice('')
    try {
      if (action === 'list') {
        const result = await request<{ pets: Entry[] }>('pet.gallery', { profile, localOnly: true })
        if (!Array.isArray(result?.pets)) throw new Error()
        if (!mounted.current) return
        setItems(result.pets.filter(row => row?.installed === true && typeof row.slug === 'string' && row.slug.trim()))
        return
      }
      const params = action === 'select' ? { slug: item?.slug } : action === 'scale' ? { scale } : {}
      const result = await request<{ ok: boolean; scale?: number; slug?: string }>('pet.' + action, { profile, ...params })
      if (!mounted.current) return
      if (result?.ok !== true) throw new Error()
      if (action === 'scale') {
        if (typeof result.scale !== 'number' || !Number.isFinite(result.scale)) throw new Error()
        setScale(result.scale)
        setNotice('已保存缩放比例 ' + result.scale + '×。')
      } else {
        if (action === 'select' && result.slug !== item?.slug) throw new Error()
        await load()
      }
    } catch {
      if (mounted.current) setError(action === 'list' ? '读取本机宠物失败。' : '操作结果尚未确认。请重新打开 /pet 核对后再操作。')
    } finally { if (mounted.current) setBusy(false) }
  }

  return <dialog ref={dialog} className="composer-pet" aria-label="BOT 宠物" onCancel={onClose}>
    <header><strong>BOT 宠物 · {profile}</strong>
      <button type="button" aria-label="关闭宠物面板" onClick={onClose}><X size={16} /></button>
    </header>
    {error && <p role="alert">{error}</p>}
    {notice && <p role="status">{notice}</p>}
    {!pet && !error && <p role="status">正在读取宠物…</p>}
    {pet && <fieldset disabled={busy}>
      {pet.enabled ? <>
        <PetAnimation key={pet.slug} pet={pet} scale={scale} />
        <div className="pet-current"><strong>{pet.displayName || pet.slug}</strong>
          <button type="button" onClick={() => void run('disable')}>停用</button>
        </div>
      </> : <p>当前 BOT 未启用可展示的宠物。</p>}
      <label>缩放 · {scale}×<input type="range" aria-label="宠物缩放" min=".1" max="3" step=".01" value={scale}
        onChange={event => setScale(Number(event.target.value))} /></label>
      <button type="button" className="primary-action" onClick={() => void run('scale')}>保存缩放</button>
      <p>打开列表时，Hermes 可能联网更新目录索引。这里只列出本机已安装的宠物。</p>
      <button type="button" onClick={() => void run('list')}>{items ? '刷新本机列表' : '查看本机宠物'}</button>
      {items && !items.length && <p role="status">Hermes 没有返回本机已安装的宠物。</p>}
      {items?.map(item => <button type="button" className="pet-row" key={item.slug}
        disabled={pet.enabled && pet.slug === item.slug} onClick={() => {
          if (globalThis.confirm?.('切换到「' + item.displayName + '」？如果本机文件已被移除，Hermes 可能重新下载安装。')) void run('select', item)
        }}>{item.displayName || item.slug}<small>{pet.enabled && pet.slug === item.slug ? '当前宠物' : '切换'}</small></button>)}
    </fieldset>}
  </dialog>
}

export function Pet(props: PetProps) {
  return <PetDialog key={JSON.stringify([props.profile, props.sessionId, props.argument])} {...props} />
}
