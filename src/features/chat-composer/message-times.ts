import { useSyncExternalStore } from 'react'

// Desktop's window override is transient and shared between its conversation panes.
let visible = false
const observers = new Set<() => void>()
function subscribe(listener: () => void) {
  observers.add(listener)
  return () => { observers.delete(listener) }
}
export function useMessageTimes() {
  return useSyncExternalStore(subscribe, () => visible)
}
export function setMessageTimes(arg: string) {
  const mode = arg.trim().toLowerCase()
  if (!['', 'on', 'off', 'toggle', 'status'].includes(mode)) throw new Error('用法：/timestamps [on|off|toggle|status]')
  const next = mode === 'status' ? visible : mode === 'on' || (mode !== 'off' && !visible)
  if (visible !== next) {
    visible = next
    observers.forEach(listener => listener())
  }
  return visible ? '已显示消息时间。' : '已隐藏消息时间。'
}
