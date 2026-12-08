/*
 * 记录侧栏里的正文编辑：沿用沉浸工作区的实时编辑引擎和 CodeMirror 编辑器。
 * 读写通道只映射 frontmatter 之后的部分，所以改属性和改正文互不冲突。
 */
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react'
import type { Relink } from '../../file-links/BrokenLink'
import { httpStatusOf } from '../../live-file/sync-engine'
import { detectTextFormat } from '../../live-file/text-format'
import { useLiveFile } from '../../live-file/useLiveFile'
import { bodyChannel } from '../data/notes'

const LiveCodeEditor = lazy(() => import('../../../components/LiveCodeEditor'))

type Props = { owner: string; path: string; onOpenLink: (path: string) => void }

function Session({ initial, io, path, onOpenLink }: { initial: string; io: ReturnType<typeof bodyChannel>; path: string; onOpenLink: (path: string) => void }) {
  const source = useMemo(() => ({ io }), [io])
  const { engine, state } = useLiveFile(path, initial, source)
  const format = useMemo(() => detectTextFormat(initial), [initial])
  const relink = useRef<Relink | null>(null)
  const status = state?.status
  return <div className="base-body-editor">
    <small role="status">{status === 'saving' ? '正在保存…' : status === 'pending' ? '有修改，即将自动保存' : status === 'conflict' ? '与外部修改冲突，请逐处选择' : status === 'error' ? state?.error : status === 'missing' ? '这篇笔记已被移动或删除' : '正文自动保存'}</small>
    {engine && <Suspense fallback={<p className="base-menu-note">正在加载编辑器…</p>}>
      <LiveCodeEditor engine={engine} path={path} format={format} readOnly={status === 'readonly'} conflict={state?.conflict} label="记录正文" preview={status !== 'conflict'} onOpenLink={onOpenLink} relinkRef={relink} commentCards={false} />
    </Suspense>}
  </div>
}

export function BodyEditor({ owner, path, onOpenLink }: Props) {
  const io = useMemo(() => bodyChannel(owner, path), [owner, path])
  const [initial, setInitial] = useState<string>()
  const [error, setError] = useState('')
  useEffect(() => {
    let canceled = false
    setInitial(undefined); setError('')
    void io.read().then(result => { if (!canceled) setInitial(result?.text ?? '') }, cause => {
      if (!canceled) setError(httpStatusOf(cause) === 404 ? '这篇笔记已被移动或删除。' : cause instanceof Error ? cause.message : '无法读取正文。')
    })
    return () => { canceled = true }
  }, [io])
  if (error) return <p className="base-editor-error" role="alert">{error}</p>
  return initial === undefined ? <p className="base-menu-note">正在读取正文…</p> : <Session key={path} initial={initial} io={io} path={path} onOpenLink={onOpenLink} />
}
