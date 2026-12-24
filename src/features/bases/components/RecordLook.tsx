/* 记录页的图标和封面（对应 Notion 的页面图标与封面），写在记录的 `icon`、`cover` 属性里。 */
import { ImageIcon, Smile } from 'lucide-react'
import { useState } from 'react'
import { useBase } from '../session'
import { Popover } from './Popover'
import { noteName, VaultImage } from './ValueView'

const IMAGE = /\.(avif|bmp|gif|jpe?g|png|svg|webp)$/i
const ICONS = ['📄', '✅', '⭐', '🔥', '📌', '💡', '📅', '🎯', '🚀', '🐞', '📚', '💬', '🧩', '🛠️', '📈', '❤️']

export const coverSource = (value: unknown) => typeof value === 'string' ? value.replace(/^!?\[\[|(\|[^\]]*)?\]\]$/g, '') : ''

export function RecordCover({ path }: { path: string }) {
  const { vault } = useBase()
  const source = coverSource(vault.file(path)?.values.cover)
  if (!source) return null
  return /^#[0-9a-f]{3,8}$/i.test(source)
    ? <div className="base-panel-cover" style={{ background: source }} />
    : <VaultImage source={source} from={path} className="base-panel-cover" />
}

export function RecordLookActions({ path }: { path: string }) {
  const { vault, update, upload } = useBase()
  const values = vault.file(path)?.values ?? {}
  const [icon, setIcon] = useState('')
  const [error, setError] = useState('')
  const images = vault.paths.filter(item => IMAGE.test(item)).slice(0, 200)
  return <div className="base-panel-look">
    <Popover label="设置图标" trigger={<button type="button" className="base-quiet"><Smile size={14} aria-hidden="true" />{typeof values.icon === 'string' && values.icon ? `图标 ${values.icon}` : '添加图标'}</button>}>
      {close => <div className="base-editor">
        <div className="base-icon-grid">{ICONS.map(item => <button type="button" key={item} aria-label={`图标 ${item}`} onClick={() => { void update(path, { icon: item }); close() }}>{item}</button>)}</div>
        <form onSubmit={event => { event.preventDefault(); if (icon.trim()) { void update(path, { icon: icon.trim().slice(0, 8) }); close() } }}>
          <input aria-label="自定义图标" placeholder="输入一个表情后回车" value={icon} onChange={event => setIcon(event.target.value)} />
        </form>
        {Boolean(values.icon) && <button type="button" className="base-quiet" onClick={() => { void update(path, { icon: undefined }); close() }}>移除图标</button>}
      </div>}
    </Popover>
    <Popover label="设置封面" trigger={<button type="button" className="base-quiet"><ImageIcon size={14} aria-hidden="true" />{values.cover ? '更换封面' : '添加封面'}</button>}>
      {close => <div className="base-editor">
        <label className="base-upload">上传图片<input type="file" accept="image/*" onChange={event => {
          const file = event.target.files?.[0]
          if (file) void upload(path, file).then(link => update(path, { cover: link })).then(close, cause => setError(cause instanceof Error ? cause.message : '上传失败。'))
        }} /></label>
        <div className="base-menu-list">{images.map(item => <button type="button" key={item} title={item} onClick={() => { void update(path, { cover: `[[${item}|${noteName(item)}]]` }); close() }}>{noteName(item)}</button>)}</div>
        {Boolean(values.cover) && <button type="button" className="base-quiet" onClick={() => { void update(path, { cover: undefined }); close() }}>移除封面</button>}
        {error && <p role="alert" className="base-editor-error">{error}</p>}
      </div>}
    </Popover>
  </div>
}
