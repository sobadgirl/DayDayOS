import { Popover as Radix } from 'radix-ui'
import { useState, type ReactNode } from 'react'

type Props = {
  trigger: ReactNode
  label: string
  align?: 'start' | 'center' | 'end'
  /** 参数用于在选择后关闭。 */
  children: (close: () => void) => ReactNode
}

/** 菜单和单元格编辑共用的浮层；`trigger` 必须是能接收 ref 的元素。 */
export function Popover({ trigger, label, align = 'start', children }: Props) {
  const [open, setOpen] = useState(false)
  return <Radix.Root open={open} onOpenChange={setOpen}>
    <Radix.Trigger asChild>{trigger}</Radix.Trigger>
    <Radix.Portal>
      <Radix.Content className="base-popover" aria-label={label} align={align} sideOffset={4} collisionPadding={8}
        // 浮层虽在 body 里，React 事件仍会冒泡到卡片和侧栏。
        onClick={event => event.stopPropagation()} onKeyDown={event => event.stopPropagation()} onDragStart={event => event.stopPropagation()}>
        {open && children(() => setOpen(false))}
      </Radix.Content>
    </Radix.Portal>
  </Radix.Root>
}
