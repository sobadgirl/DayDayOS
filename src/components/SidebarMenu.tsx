import { ContextMenu, DropdownMenu } from 'radix-ui'
import { Check, ChevronRight, MoreVertical, type LucideIcon } from 'lucide-react'
import { Fragment, useRef, useState, type ReactElement, type ReactNode } from 'react'

/** One action list drives both the kebab and the right-click menu, as in Desktop's actions-menu. */
export type MenuAction = {
  label: string
  icon: LucideIcon
  onSelect?: () => void
  danger?: boolean
  disabled?: boolean
  /** Tooltip text, e.g. explaining why an item is disabled. */
  title?: string
  /** The action opens a dialog, so closing the menu must not pull focus back to the row. */
  opensDialog?: boolean
  /** Show a checkmark indicator (for toggle/radio options). */
  checked?: boolean
  /** Render as an explicit on/off toggle switch with enabled/disabled state. */
  toggle?: boolean
  /** Nested submenu groups (rendered with Radix SubTrigger/SubContent). */
  children?: MenuAction[][]
}

type MenuPrimitives = {
  Item: typeof DropdownMenu.Item | typeof ContextMenu.Item
  Separator: typeof DropdownMenu.Separator | typeof ContextMenu.Separator
  Sub: typeof DropdownMenu.Sub | typeof ContextMenu.Sub
  SubTrigger: typeof DropdownMenu.SubTrigger | typeof ContextMenu.SubTrigger
  SubContent: typeof DropdownMenu.SubContent | typeof ContextMenu.SubContent
  Portal: typeof DropdownMenu.Portal | typeof ContextMenu.Portal
}

function useMenu(groups: MenuAction[][] | (() => MenuAction[][])) {
  const keepFocus = useRef(false)
  const renderGroups = (list: MenuAction[][], p: MenuPrimitives): ReactElement[] =>
    list.filter(group => group.length).map((group, index) => <Fragment key={group[0].label}>
      {index > 0 && <p.Separator className="ps-menu-separator" />}
      {group.map(({ label, icon: Icon, onSelect, danger, disabled, title, opensDialog, checked, toggle, children }) => {
        if (children?.length) {
          return <p.Sub key={label}>
            <p.SubTrigger className="ps-menu-item ps-menu-subtrigger" disabled={disabled}>
              <Icon aria-hidden="true" />
              <span>{label}</span>
              <ChevronRight className="ps-menu-chevron" aria-hidden="true" />
            </p.SubTrigger>
            <p.Portal>
              <p.SubContent className="ps-menu" sideOffset={4} collisionPadding={8}>
                {renderGroups(children, p)}
              </p.SubContent>
            </p.Portal>
          </p.Sub>
        }
        const stateClass = toggle ? (checked ? ' is-toggle is-on' : ' is-toggle is-off') : ''
        return <p.Item key={label} className={'ps-menu-item' + (danger ? ' is-danger' : '') + (checked ? ' is-checked' : '') + stateClass}
          {...(checked !== undefined ? { role: 'menuitemcheckbox', 'aria-checked': checked } : {})}
          disabled={disabled}
          title={title}
          onSelect={() => { keepFocus.current = Boolean(opensDialog); onSelect?.() }}>
          <Icon className="ps-menu-icon" aria-hidden="true" />
          <span className="ps-menu-label">{label}</span>
          {toggle ? (
            <span className={'ps-menu-toggle' + (checked ? ' is-on' : '')} aria-hidden="true">
              <span className="ps-menu-toggle-text">{checked ? '已启用' : '未启用'}</span>
              <span className="ps-menu-switch"><span className="ps-menu-switch-thumb" /></span>
            </span>
          ) : checked !== undefined && (
            checked ? <Check className="ps-menu-check" aria-hidden="true" /> : <span className="ps-menu-check-slot" aria-hidden="true" />
          )}
        </p.Item>
      })}
    </Fragment>)
  const onCloseAutoFocus = (event: Event) => {
    if (keepFocus.current) event.preventDefault()
    keepFocus.current = false
  }
  return {
    items: (p: MenuPrimitives) => renderGroups(typeof groups === 'function' ? groups() : groups, p),
    onCloseAutoFocus,
  }
}

const dropdownPrimitives: MenuPrimitives = {
  Item: DropdownMenu.Item,
  Separator: DropdownMenu.Separator,
  Sub: DropdownMenu.Sub,
  SubTrigger: DropdownMenu.SubTrigger,
  SubContent: DropdownMenu.SubContent,
  Portal: DropdownMenu.Portal,
}
const contextPrimitives: MenuPrimitives = {
  Item: ContextMenu.Item,
  Separator: ContextMenu.Separator,
  Sub: ContextMenu.Sub,
  SubTrigger: ContextMenu.SubTrigger,
  SubContent: ContextMenu.SubContent,
  Portal: ContextMenu.Portal,
}

/** `label` stays generic, as in Desktop, so a row's title names only the row itself. */
export function RowMenu({ label, title, groups, icon: Icon = MoreVertical, className = 'ps-row-action', align = 'start', disabled = false, triggerContent }: { label: string; title: string; groups: MenuAction[][] | (() => MenuAction[][]); icon?: LucideIcon; className?: string; align?: 'start' | 'end'; disabled?: boolean; triggerContent?: ReactNode }) {
  const [open, setOpen] = useState(false)
  const menu = useMenu(groups)
  return <DropdownMenu.Root open={open} onOpenChange={setOpen}>
    <DropdownMenu.Trigger asChild><button type="button" className={className} aria-label={label} title={title} disabled={disabled}>{triggerContent ?? <Icon aria-hidden="true" />}</button></DropdownMenu.Trigger>
    <DropdownMenu.Portal>
      <DropdownMenu.Content className="ps-menu" align={align} sideOffset={4} collisionPadding={8} onCloseAutoFocus={menu.onCloseAutoFocus}>
        {open && menu.items(dropdownPrimitives)}
      </DropdownMenu.Content>
    </DropdownMenu.Portal>
  </DropdownMenu.Root>
}

export function RowContextMenu({ groups, children }: { groups: MenuAction[][] | (() => MenuAction[][]); children: ReactElement }) {
  const [open, setOpen] = useState(false)
  const menu = useMenu(groups)
  return <ContextMenu.Root onOpenChange={setOpen}>
    <ContextMenu.Trigger asChild>{children}</ContextMenu.Trigger>
    <ContextMenu.Portal>
      <ContextMenu.Content className="ps-menu" collisionPadding={8} onCloseAutoFocus={menu.onCloseAutoFocus}>
        {open && menu.items(contextPrimitives)}
      </ContextMenu.Content>
    </ContextMenu.Portal>
  </ContextMenu.Root>
}
