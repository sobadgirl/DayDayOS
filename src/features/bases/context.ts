import { createContext } from 'react'

export type BaseScopeValue = {
  /** 项目文件区才有：扫描、改名、删除走 daydayos 插件，按原生项目记录限定范围。 */
  projectId?: string
  owner: string
  /** 非项目目录：没有插件扫描，从这个目录逐个读取。 */
  root?: string
  /** 人员字段的候选（BOT 名称）。 */
  people?: string[]
}

export const BaseScope = createContext<BaseScopeValue | undefined>(undefined)
