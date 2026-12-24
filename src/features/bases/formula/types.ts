/* 公式（Notion Formulas 2.0）的公开类型。 */
export type PageRef = { kind: 'page'; path: string }
export type DateRange = { kind: 'range'; start: Date; end: Date }
export type DateValue = { kind: 'date'; at: Date; hasTime: boolean }
export type FormulaValue = number | string | boolean | null | DateValue | DateRange | PageRef | FormulaValue[]

export type FormulaContext = {
  self: PageRef
  now: Date
  /** 页面某个属性的值：关联是 PageRef[]，多选是 string[]，日期是 DateValue；属性不存在返回 undefined，空值返回 null。 */
  prop: (page: PageRef, name: string) => FormulaValue | undefined
  /** 页面的显示标题。 */
  title: (page: PageRef) => string
}

export type Compiled = {
  evaluate: (context: FormulaContext) => FormulaValue
  /** 公式里用 prop("...") 写明的属性名（含 页面.prop("...")）。 */
  references: string[]
}

export class FormulaError extends Error {
  /** 出错处在公式原文里的字符下标（从 0 开始）。 */
  position?: number

  constructor(message: string, position?: number) {
    super(message)
    this.name = 'FormulaError'
    this.position = position
  }
}
