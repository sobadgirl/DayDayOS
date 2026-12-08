import { useEffect, useRef, useState } from 'react'
import { FileText, ImageIcon, Plus, X } from 'lucide-react'
import { sizeLabel, type DraftAttachment } from './attachments'
import { exactUrl, PROMPT_SNIPPETS } from './input-text'

/** Desktop's "+" menu, limited to what a browser can really pick. */
export function AddMenu({ disabled, canAttach, onFiles, onInsert, onUrl, onError }: {
  disabled: boolean; canAttach: boolean; onFiles: (files: File[]) => void; onInsert: (text: string) => void; onUrl: (url: string) => void; onError: (message: string) => void
}) {
  const [view, setView] = useState<'closed' | 'menu' | 'url' | 'snippets'>('closed')
  const [url, setUrl] = useState('')
  const root = useRef<HTMLDivElement>(null), trigger = useRef<HTMLButtonElement>(null)
  const files = useRef<HTMLInputElement>(null), images = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (view === 'closed') return
    const outside = (event: Event) => { if (!root.current?.contains(event.target as Node)) setView('closed') }
    document.addEventListener('mousedown', outside)
    return () => document.removeEventListener('mousedown', outside)
  }, [view])
  const picked = (input: HTMLInputElement) => { if (input.files?.length) onFiles([...input.files]); input.value = ''; setView('closed') }
  const pasteImage = async () => {
    setView('closed')
    try {
      const found: File[] = []
      for (const item of await navigator.clipboard.read()) {
        const type = item.types.find(value => value.startsWith('image/'))
        if (type) found.push(new File([await item.getType(type)], `clipboard.${type.slice(6)}`, { type }))
      }
      if (found.length) onFiles(found)
      else onError('剪贴板里没有图片。')
    } catch { onError('无法读取剪贴板。请直接在输入框中粘贴图片。') }
  }
  return <div className="composer-popover composer-add" ref={root} onKeyDown={event => {
    if (view !== 'closed' && event.key === 'Escape' && !event.nativeEvent.isComposing) { event.preventDefault(); event.stopPropagation(); setView('closed'); trigger.current?.focus() }
  }}>
    <button ref={trigger} type="button" disabled={disabled} title="添加" aria-haspopup="dialog" aria-expanded={view !== 'closed'} onClick={() => setView(view === 'closed' ? 'menu' : 'closed')}><Plus size={14} /><span className="tool-label">添加</span></button>
    <input ref={files} type="file" multiple hidden aria-label="选择要添加的文件" onChange={event => picked(event.currentTarget)} />
    <input ref={images} type="file" multiple hidden accept="image/*" aria-label="选择要添加的图片" onChange={event => picked(event.currentTarget)} />
    {view !== 'closed' && <div className="composer-panel composer-panel-add" role="dialog" aria-label={view === 'url' ? '添加链接' : view === 'snippets' ? '常用提示' : '添加内容'}>
      {view === 'menu' && <>
        {canAttach && <>
          <button type="button" className="composer-panel-row" onClick={() => files.current?.click()}><span><FileText size={14} /> 文件</span></button>
          <button type="button" className="composer-panel-row" onClick={() => images.current?.click()}><span><ImageIcon size={14} /> 图片</span></button>
          <button type="button" className="composer-panel-row" disabled={!navigator.clipboard?.read} onClick={() => void pasteImage()}><span>粘贴剪贴板图片</span></button>
        </>}
        <button type="button" className="composer-panel-row" onClick={() => { setUrl(''); setView('url') }}><span>链接…</span></button>
        <button type="button" className="composer-panel-row" onClick={() => setView('snippets')}><span>常用提示…</span></button>
        <p className="composer-panel-note">输入 @ 可引用工作目录中的文件和文件夹{canAttach ? '；也可以把文件拖进输入框' : ''}。</p>
      </>}
      {view === 'url' && <div className="composer-panel-confirm">
        <p>Hermes 将抓取该页面并作为本次对话的上下文。</p>
        <input autoFocus aria-label="链接地址" type="url" placeholder="https://example.com/post" value={url} onChange={event => setUrl(event.target.value)} onKeyDown={event => {
          if (event.key !== 'Enter' || event.nativeEvent.isComposing) return
          event.preventDefault()
          const valid = exactUrl(url)
          if (valid) { onUrl(valid); setView('closed') }
        }} />
        <button type="button" disabled={!exactUrl(url)} onClick={() => { onUrl(exactUrl(url)!); setView('closed') }}>添加</button>
        <button type="button" onClick={() => setView('menu')}>返回</button>
      </div>}
      {view === 'snippets' && PROMPT_SNIPPETS.map(snippet => <button type="button" key={snippet.label} className="composer-panel-row" onClick={() => { onInsert(snippet.text); setView('closed') }}><span>{snippet.label}<small>{snippet.description}</small></span></button>)}
    </div>}
  </div>
}

export function AttachmentTray({ items, disabled, onRemove }: { items: DraftAttachment[]; disabled: boolean; onRemove: (id: string) => void }) {
  if (!items.length) return null
  return <ul className="composer-attachments" aria-label="待发送的附件">{items.map(item => <li key={item.id}>
    {item.kind === 'image' ? <ImageIcon size={14} aria-hidden="true" /> : <FileText size={14} aria-hidden="true" />}
    <span title={item.name}>{item.name}</span><small>{sizeLabel(item.size)}</small>
    <button type="button" aria-label={`移除附件 ${item.name}`} disabled={disabled} onClick={() => onRemove(item.id)}><X size={13} /></button>
  </li>)}</ul>
}

/** Desktop's `?` quick help, listing only keys and commands this page really handles. */
export function ComposerHelp({ running }: { running: boolean }) {
  const rows: [string, string][] = [
    ['/', '命令与技能'], ['@', '引用工作目录中的文件、文件夹或 git 改动'], ['Enter', '发送'], ['Shift + Enter', '换行'],
    ['↑ / ↓', '空输入框时翻阅已发送的内容'], ['Esc', running ? '停止当前回复' : '关闭菜单；回复中停止回复'], ['⌘/Ctrl + Enter', '回复中排队下一条'],
    ['/new', '开始新会话'], ['/help', '查看全部已接入命令']
  ]
  return <div className="composer-help" role="note" aria-label="输入框帮助"><dl>{rows.map(([key, text]) => <div key={key}><dt>{key}</dt><dd>{text}</dd></div>)}</dl><p>删除 ? 关闭。</p></div>
}
