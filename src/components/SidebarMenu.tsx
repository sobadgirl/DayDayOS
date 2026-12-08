import { ContextMenu, DropdownMenu } from 'radix-ui'
import { MoreVertical, type LucideIcon } from 'lucide-react'
import { Fragment, useRef, type ReactElement } from 'react'

/** One action list drives both the kebab and the right-click menu, as in Desktop's actions-menu. */
export type MenuAction = {
  label: string
  icon: LucideIcon
  onSelect: () => void
  danger?: boolean
  disabled?: boolean
  /** The action opens a dialog, so closing the menu must not pull focus back to the row. */
  opensDialog?: boolean
}

function useMenu(groups: MenuAction[][]) {
  const keepFocus = useRef(false)
  const items = (Item: typeof DropdownMenu.Item | typeof ContextMenu.Item, Separator: typeof DropdownMenu.Separator | typeof ContextMenu.Separator) =>
    groups.filter(group => group.length).map((group, index) => <Fragment key={group[0].label}>
      {index > 0 && <Separator className="ps-menu-separator" />}
      {group.map(({ label, icon: Icon, onSelect, danger, disabled, opensDialog }) =>
        <Item key={label} className={'ps-menu-item' + (danger ? ' is-danger' : '')} disabled={disabled}
          onSelect={() => { keepFocus.current = Boolean(opensDialog); onSelect() }}><Icon aria-hidden="true" /><span>{label}</span></Item>)}
    </Fragment>)
  const onCloseAutoFocus = (event: Event) => {
    if (keepFocus.current) event.preventDefault()
    keepFocus.current = false
  }
  return { items, onCloseAutoFocus }
}

/** `label` stays generic, as in Desktop, so a row's title names only the row itself. */
export function RowMenu({ label, title, groups, icon: Icon = MoreVertical, className = 'ps-row-action' }: { label: string; title: string; groups: MenuAction[][]; icon?: LucideIcon; className?: string }) {
  const menu = useMenu(groups)
  return <DropdownMenu.Root>
    <DropdownMenu.Trigger asChild><button type="button" className={className} aria-label={label} title={title}><Icon aria-hidden="true" /></button></DropdownMenu.Trigger>
    <DropdownMenu.Portal>
      <DropdownMenu.Content className="ps-menu" align="start" sideOffset={4} collisionPadding={8} onCloseAutoFocus={menu.onCloseAutoFocus}>
        {menu.items(DropdownMenu.Item, DropdownMenu.Separator)}
      </DropdownMenu.Content>
    </DropdownMenu.Portal>
  </DropdownMenu.Root>
}

export function RowContextMenu({ groups, children }: { groups: MenuAction[][]; children: ReactElement }) {
  const menu = useMenu(groups)
  return <ContextMenu.Root>
    <ContextMenu.Trigger asChild>{children}</ContextMenu.Trigger>
    <ContextMenu.Portal>
      <ContextMenu.Content className="ps-menu" collisionPadding={8} onCloseAutoFocus={menu.onCloseAutoFocus}>
        {menu.items(ContextMenu.Item, ContextMenu.Separator)}
      </ContextMenu.Content>
    </ContextMenu.Portal>
  </ContextMenu.Root>
}
