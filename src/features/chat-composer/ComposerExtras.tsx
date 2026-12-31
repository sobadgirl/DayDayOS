import { useEffect, useRef, useState } from 'react'
import { Clipboard, FileText, FolderOpen, ImageIcon, Link, MessageSquareText, Plus, X } from 'lucide-react'
import { Popover } from 'radix-ui'
import { DirectoryPicker } from '../../components/DirectoryPicker'
import { desktopBridge } from '../../services/desktop'
import { formatRefValue } from '../../vendor/hermes-desktop/components/assistant-ui/directive-text'
import type { ComposerApi, ComposerContext } from './types'
import { sizeLabel, type DraftAttachment } from './attachments'
import { exactUrl, PROMPT_SNIPPETS } from './input-text'

/** Pick files to upload, or reference a folder on the machine running Hermes. */
export function AddMenu({ disabled, canAttach, context, browseDirectory, onFiles, onInsert, onUrl, onError }: {
  context: ComposerContext
  browseDirectory?: ComposerApi['browseDirectory']
  disabled: boolean; canAttach: boolean; onFiles: (files: File[]) => void; onInsert: (text: string) => void; onUrl: (url: string) => void; onError: (message: string) => void
}) {
  const [view, setView] = useState<'closed' | 'menu' | 'url' | 'snippets'>('closed')
  const [url, setUrl] = useState('')
  const trigger = useRef<HTMLButtonElement>(null)
  const [container, setContainer] = useState<HTMLElement | null>(null)
  const [pickingFolder, setPickingFolder] = useState(false)
  const [opening, setOpening] = useState(false)
  const mounted = useRef(true)
  const files = useRef<HTMLInputElement>(null)
  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false }
  }, [])
  const insertFolder = (path: string) => {
    const cwd = context.cwd
    const separator = cwd?.includes('\\') ? '\\' : '/'
    const prefix = cwd && (cwd.endsWith(separator) ? cwd : cwd + separator)
    const target = prefix && path.startsWith(prefix) && path.length > prefix.length ? path.slice(prefix.length) : path
    if (/[\r\n]/.test(target) || (target.includes('`') && target.includes('"') && target.includes("'"))) {
      onError('文件夹名称含换行或无法引用的引号，请选择其他文件夹。')
      return
    }
    onInsert(`@folder:${formatRefValue(target, 'folder')} `)
  }
  const pickFolder = async () => {
    setView('closed')
    const desktop = desktopBridge()
    if (desktop) {
      setOpening(true)
      try {
        const result = await desktop.pickFolder(context.cwd)
        if (!mounted.current) return
        if (result.native) {
          if (result.path) insertFolder(result.path)
          return
        }
      } catch {
        // The connected Hermes may still support browsing through its filesystem API.
      } finally {
        if (mounted.current) setOpening(false)
      }
    }
    if (!mounted.current) return
    if (browseDirectory) setPickingFolder(true)
    else onError('无法打开文件夹选择器，请在输入框中输入 @folder: 选择文件夹。')
  }
  const picked = (input: HTMLInputElement) => { if (input.files?.length) onFiles([...input.files]); input.value = ''; setView('closed') }
  const pasteImage = async () => {
    setView('closed')
    try {
      const found: File[] = []
      for (const item of await navigator.clipboard.read()) {
        const type = item.types.find(value => value.startsWith('image/'))
        if (type) found.push(new File([await item.getType(type)], `clipboard.${type.slice(6)}`, { type }))
      }
      if (!mounted.current) return
      if (found.length) onFiles(found)
      else onError('剪贴板里没有图片。')
    } catch { if (mounted.current) onError('无法读取剪贴板。请直接在输入框中粘贴图片。') }
  }
  return <div className="composer-popover composer-add">
    <Popover.Root open={view !== 'closed'} onOpenChange={open => {
      if (open) setContainer(trigger.current?.closest<HTMLElement>('.native-composer.is-expanded') ?? null)
      setView(open ? 'menu' : 'closed')
    }}>
      <Popover.Trigger ref={trigger} type="button" disabled={disabled || opening} title="添加" aria-label="添加"><Plus size={16} /><span className="tool-label">添加</span></Popover.Trigger>
      <input ref={files} type="file" multiple hidden aria-label="选择要添加的文件" onChange={event => picked(event.currentTarget)} />
      <Popover.Portal container={container}>
        <Popover.Content className="composer-panel composer-panel-add" side="top" align="start" sideOffset={6} collisionPadding={12}
          onEscapeKeyDown={event => { if (event.isComposing) event.preventDefault() }}
          aria-label={view === 'url' ? '添加链接' : view === 'snippets' ? '常用提示' : '添加内容'}>
          {view === 'menu' && <>
            <div className="composer-panel-label">添加</div>
            {canAttach && <button type="button" className="composer-panel-row" onClick={() => { setView('closed'); files.current?.click() }}><span><FileText size={15} /> 文件和照片</span></button>}
            <button type="button" className="composer-panel-row" onClick={() => { setUrl(''); setView('url') }}><span><Link size={15} /> 链接…</span></button>
            <button type="button" className="composer-panel-row" onClick={() => void pickFolder()}><span><FolderOpen size={15} /> 文件夹…</span></button>
            {canAttach && <button type="button" className="composer-panel-row" disabled={!navigator.clipboard?.read} onClick={() => void pasteImage()}><span><Clipboard size={15} /> 粘贴剪贴板图片</span></button>}
            <button type="button" className="composer-panel-row" onClick={() => setView('snippets')}><span><MessageSquareText size={15} /> 常用提示…</span></button>
            <p className="composer-panel-note composer-panel-footer">@ 提及 BOT 或引用文件，/ 选择命令</p>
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
          {view === 'snippets' && <>
            <div className="composer-panel-label">常用提示</div>
            {PROMPT_SNIPPETS.map((snippet, index) => <button type="button" autoFocus={index === 0} key={snippet.label} className="composer-panel-row" onClick={() => { onInsert(snippet.text); setView('closed') }}>
              <span className="composer-snippet">{snippet.label}<small>{snippet.description}</small></span>
            </button>)}
            <button type="button" className="composer-panel-row composer-panel-footer" onClick={() => setView('menu')}>返回</button>
          </>}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
    {pickingFolder && browseDirectory && <DirectoryPicker initial={context.cwd} browse={path => browseDirectory(context.profile, path)}
      note="把当前文件夹的路径添加到消息草稿。"
      onSelect={path => { setPickingFolder(false); insertFolder(path) }}
      onCancel={() => { setPickingFolder(false); trigger.current?.focus() }} />}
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
    ['/', '命令与技能'], ['@', '提及其他 BOT，引用文件、文件夹或 git 改动'], ['Enter', '发送'], ['Shift + Enter', '换行'],
    ['↑ / ↓', '空输入框时翻阅已发送的内容'], ['Esc', running ? '停止当前回复' : '关闭菜单；回复中停止回复'], ['⌘/Ctrl + Enter', '回复中排队下一条'],
    ['/new', '开始新会话'], ['/help', '查看全部已接入命令']
  ]
  return <div className="composer-help" role="note" aria-label="输入框帮助"><dl>{rows.map(([key, text]) => <div key={key}><dt>{key}</dt><dd>{text}</dd></div>)}</dl><p>删除 ? 关闭。</p></div>
}
