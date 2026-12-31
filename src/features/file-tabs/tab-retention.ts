import { createContext, useContext, useLayoutEffect } from 'react'

/** 只阻止后台自动回收。用户主动关闭、切换身份仍由各自原有流程处理。 */
export type TabHold = () => () => void
export const TabHoldContext = createContext<TabHold>(() => () => {})

export function useTabHold(): TabHold {
  return useContext(TabHoldContext)
}

export function useTabRetention(hold: boolean) {
  const acquire = useTabHold()
  useLayoutEffect(() => {
    if (hold) return acquire()
  }, [hold, acquire])
}
