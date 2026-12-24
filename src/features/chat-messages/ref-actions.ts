import { createContext } from 'react'
import { parseSessionRefValue } from '../../vendor/hermes-desktop/lib/session-refs'
import { routeHref } from '../../app/routing/routes'
import { resolveDeliveryPath } from './deliveries'
import type { ChatFileAccess, FileOpenOptions } from './DeliveryBlocks'

export const RefAccess = createContext<ChatFileAccess | undefined>(undefined)

/** What activating a reference does; a kind with nothing to open stays plain text. */
export function refAction(type: string, id: string, access?: ChatFileAccess): { href: string; external?: boolean } | { open: (options?: FileOpenOptions) => void } | undefined {
  if (type === 'url') return /^https?:/i.test(id) ? { href: id, external: true } : undefined
  if (type === 'session') {
    const { profile = access?.profile, sessionId } = parseSessionRefValue(id)
    return profile && sessionId ? { href: routeHref({ view: 'sessions', profile, sessionId }) } : undefined
  }
  // A `:12-20` line range is not part of the path.
  const full = () => resolveDeliveryPath(id.replace(/:\d+(-\d+)?$/, ''), access?.cwd)
  if (type === 'file' && access?.onOpen) return { open: options => options?.newTab ? access.onOpen!(full(), options) : access.onOpen!(full()) }
  if (type === 'folder' && access?.onOpenFolder) return { open: () => access.onOpenFolder!(full()) }
  return undefined
}
