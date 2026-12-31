import { ContextMenu, Popover as Radix } from 'radix-ui'
import { useState, type ReactNode } from 'react'
import { useTabRetention } from '../../file-tabs/tab-retention'

type Props = {
  trigger: ReactNode
  label: string
  align?: 'start' | 'center' | 'end'
  defaultOpen?: boolean
  onOpenChange?: (open: boolean) => void
  /** 参数用于在选择后关闭。 */
  children: (close: () => void) => ReactNode
}

/** 菜单和单元格编辑共用的浮层；`trigger` 必须是能接收 ref 的元素。 */
export function Popover({ trigger, label, align = 'start', defaultOpen = false, onOpenChange, children }: Props) {
  const [open, setOpen] = useState(defaultOpen)
  // 单元格、字段和配置表单共用此浮层，部分输入在失焦或卸载时才提交。
  useTabRetention(open)
  const update = (next: boolean) => { setOpen(next); onOpenChange?.(next) }
  return <Radix.Root open={open} onOpenChange={update}>
    <Radix.Trigger asChild>{trigger}</Radix.Trigger>
    <Radix.Portal>
      <Radix.Content className="base-popover" aria-label={label} align={align} sideOffset={4} collisionPadding={8}
        // 浮层虽在 body 里，React 事件仍会冒泡到卡片和侧栏。
        onClick={event => event.stopPropagation()} onKeyDown={event => event.stopPropagation()} onDragStart={event => event.stopPropagation()}>
        {open && children(() => update(false))}
      </Radix.Content>
    </Radix.Portal>
  </Radix.Root>
}

/** 右键弹出的菜单浮层，外观与 Popover 一致；Escape 仍交给 Radix 关闭菜单。 */
export function ContextPopover({ trigger, label, onOpenChange, children }: Omit<Props, 'align' | 'defaultOpen'>) {
  const [open, setOpen] = useState(false)
  useTabRetention(open)
  const update = (next: boolean) => { setOpen(next); onOpenChange?.(next) }
  return <ContextMenu.Root open={open} onOpenChange={update}>
    <ContextMenu.Trigger asChild>{trigger}</ContextMenu.Trigger>
    <ContextMenu.Portal>
      <ContextMenu.Content className="base-popover" aria-label={label} collisionPadding={8}
        onClick={event => event.stopPropagation()}
        onKeyDown={event => { if (event.key !== 'Escape') event.stopPropagation() }}
        onDragStart={event => event.stopPropagation()}>
        {open && children(() => update(false))}
      </ContextMenu.Content>
    </ContextMenu.Portal>
  </ContextMenu.Root>
}
