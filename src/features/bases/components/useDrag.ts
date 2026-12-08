/*
 * 看板卡片和日历条目的拖动。用指针事件而不是 HTML5 拖放：鼠标、触控、手写笔行为一致，
 * 放置目标靠 `data-drop` 属性识别。移动不足阈值按点击处理。
 */
import { useEffect, useRef, useState, type PointerEvent } from 'react'

const THRESHOLD = 5

export type DragState<T> = { item: T; over?: string; x: number; y: number; label: string }

export function useDrag<T>(onDrop: (item: T, target: string) => void) {
  const [drag, setDrag] = useState<DragState<T>>()
  const stop = useRef<() => void>(() => {})
  const dropped = useRef(false)
  const handler = useRef(onDrop)
  handler.current = onDrop
  useEffect(() => () => stop.current(), [])

  const start = (item: T, label: string) => (down: PointerEvent<HTMLElement>) => {
    dropped.current = false
    // 单元格编辑器、复选框等自己处理点击。
    if (down.button !== 0 || (down.target as HTMLElement).closest('input, select, textarea, a, .base-editable')) return
    const origin = { x: down.clientX, y: down.clientY }
    let moving = false, over: string | undefined
    const targetAt = (x: number, y: number) => document.elementsFromPoint?.(x, y)
      .map(node => node.closest<HTMLElement>('[data-drop]')?.dataset.drop).find(value => value !== undefined)
    const move = (event: globalThis.PointerEvent) => {
      if (!moving && Math.hypot(event.clientX - origin.x, event.clientY - origin.y) < THRESHOLD) return
      moving = true
      event.preventDefault()
      over = targetAt(event.clientX, event.clientY)
      setDrag({ item, over, x: event.clientX, y: event.clientY, label })
    }
    const finish = (event: globalThis.PointerEvent | KeyboardEvent) => {
      if (event instanceof KeyboardEvent && event.key !== 'Escape') return
      stop.current()
      setDrag(undefined)
      if (!moving) return
      dropped.current = true
      if (event.type === 'pointerup' && over !== undefined) handler.current(item, over)
    }
    stop.current()
    stop.current = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', finish)
      window.removeEventListener('pointercancel', finish)
      window.removeEventListener('keydown', finish)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', finish)
    window.addEventListener('pointercancel', finish)
    window.addEventListener('keydown', finish)
  }
  /** 放在可拖元素的父级捕获阶段：刚拖完的那次点击不打开记录。 */
  const swallowClick = (event: { stopPropagation: () => void; preventDefault: () => void }) => {
    if (!dropped.current) return
    dropped.current = false
    event.stopPropagation()
    event.preventDefault()
  }
  return { drag, start, swallowClick }
}
