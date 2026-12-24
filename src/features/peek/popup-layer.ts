import { createContext } from 'react'

/** 当前内容外面套着弹窗时给出“从里到外全部关掉”；不在弹窗里是 null。 */
export const PopupLayer = createContext<(() => void) | null>(null)

/** 放大弹窗时，按住任一修饰键表示在新标签打开。 */
export const modifiedClick = (event: { altKey: boolean; shiftKey: boolean; metaKey: boolean; ctrlKey: boolean }) =>
  event.altKey || event.shiftKey || event.metaKey || event.ctrlKey
