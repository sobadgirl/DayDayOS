/* 嵌入式编辑器的轻量状态通道：只重渲染标题下的文档信息行，不触发宿主面板与属性区重渲染。 */
import { useSyncExternalStore } from 'react'
import { formatDocumentMeta } from './MarkdownInlineTitle'

export type EmbeddedStatus = { status: string; text: string; docText?: string; savedAt?: number }

export type StatusChannel = {
  publish: (next: EmbeddedStatus) => void
  subscribe: (listener: () => void) => () => void
  getSnapshot: () => EmbeddedStatus | undefined
}

export function createStatusChannel(): StatusChannel {
  let current: EmbeddedStatus | undefined
  const listeners = new Set<() => void>()
  return {
    publish: next => {
      if (
        current?.status === next.status
        && current?.text === next.text
        && current?.docText === next.docText
        && current?.savedAt === next.savedAt
      ) return
      current = next
      for (const listener of listeners) listener()
    },
    subscribe: listener => {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
    getSnapshot: () => current,
  }
}

export function PanelStatus({ channel }: { channel: StatusChannel }) {
  const value = useSyncExternalStore(channel.subscribe, channel.getSnapshot)
  if (!value) return <span className="base-panel-status is-empty" aria-hidden="true">{'\u00a0'}</span>
  const active = value.status !== 'saved' && value.status !== 'locked' && value.status !== 'starting'
  const line = value.docText !== undefined
    ? formatDocumentMeta(value.docText, value.savedAt, active ? value.text : undefined)
    : value.text
  return <small role="status" aria-label="文档信息" className={`base-panel-status live-file-status is-${value.status}`}>{line}</small>
}
