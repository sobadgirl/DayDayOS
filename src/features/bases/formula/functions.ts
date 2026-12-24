/* 内置函数表。用 Map 存放，`constructor`、`toString` 之类的原型名不会被当成函数。 */
import { addToDate, diffDates, formatTokens, isoWeek, parseIso, rangeHasTime, startOfDay, toUnit, validDate, weekday } from './dates'
import type { Node } from './parse'
import { FormulaError, type DateValue, type FormulaContext, type FormulaValue } from './types'
import { equals, formatFormulaValue, isEmpty, isPage, isValue, sortCompare, truthy, typeName } from './values'

export type Vars = ReadonlyMap<string, FormulaValue>
export type Env = { context: FormulaContext; vars: Vars; run: (node: Node, vars?: Vars) => FormulaValue }
export type Builtin = {
  signature: string
  summary: string
  min: number
  max: number
  /** 第二个参数对列表里的每一项求值，其中可用 current 和 index。 */
  binds?: boolean
  call: (args: Node[], env: Env) => FormulaValue
}

export const BUILTINS = new Map<string, Builtin>()

/** 长度可能失控的文本函数的上限。 */
const MAX_TEXT = 1_000_000

/** 按需求值的函数，自己决定算哪些参数。 */
function special(name: string, params: string, summary: string, min: number, max: number, call: Builtin['call'], binds?: boolean) {
  BUILTINS.set(name, { signature: `${name}(${params})`, summary, min, max, call, binds })
}

/** 普通函数：参数先全部求值。 */
function fn(name: string, params: string, summary: string, min: number, max: number, apply: (values: FormulaValue[], env: Env) => FormulaValue) {
  special(name, params, summary, min, max, (args, env) => apply(args.map(arg => env.run(arg)), env))
}

/* ---------- 参数类型 ---------- */

const text = (value: FormulaValue, env: Env) => formatFormulaValue(value, env.context.title)

function num(value: FormulaValue | undefined, name: string): number | null {
  if (value === undefined || value === null) return null
  if (typeof value === 'number') return value
  throw new FormulaError(`${name}() 需要数字，这里是${typeName(value)}`)
}

function list(value: FormulaValue, name: string): FormulaValue[] {
  if (value === null) return []
  if (Array.isArray(value)) return value
  throw new FormulaError(`${name}() 需要列表，这里是${typeName(value)}`)
}

/** 日期范围传给日期函数时取开始时间。 */
function date(value: FormulaValue, name: string): DateValue | null {
  if (value === null) return null
  if (typeof value === 'object' && !Array.isArray(value)) {
    if (value.kind === 'date') return value
    if (value.kind === 'range') return { kind: 'date', at: value.start, hasTime: rangeHasTime(value) }
  }
  throw new FormulaError(`${name}() 需要日期，这里是${typeName(value)}（文本可以先用 parseDate() 转换）`)
}

const flatten = (items: FormulaValue[]): FormulaValue[] => items.flatMap(item => Array.isArray(item) ? flatten(item) : [item])

/* ---------- 逻辑、变量、属性 ---------- */

special('if', '条件, 成立时, 否则', '按条件返回两个值中的一个', 2, 3, ([test, then, other], env) =>
  truthy(env.run(test)) ? env.run(then) : other ? env.run(other) : null)
special('ifs', '条件1, 值1, 条件2, 值2, …, 默认值', '返回第一个成立条件对应的值', 2, Infinity, (args, env) => {
  for (let i = 0; i + 1 < args.length; i += 2) if (truthy(env.run(args[i]))) return env.run(args[i + 1])
  return args.length % 2 ? env.run(args[args.length - 1]) : null
})
fn('empty', '值', '是否为空（空、""、0、false、空列表）', 1, 1, ([value]) => isEmpty(value))

const bindVariables: Builtin['call'] = (args, env) => {
  const vars = new Map(env.vars)
  for (let i = 0; i + 1 < args.length; i += 2) vars.set((args[i] as Node & { type: 'name' }).name, env.run(args[i + 1], vars))
  return env.run(args[args.length - 1], vars)
}
special('let', '变量名, 值, 表达式', '定义一个变量并在表达式里使用', 3, 3, bindVariables)
special('lets', '变量1, 值1, 变量2, 值2, …, 表达式', '依次定义多个变量', 3, Infinity, bindVariables)

fn('prop', '"属性名"', '读取当前页面的属性；页面.prop("属性名") 读取关联页面的属性', 1, 2, (values, env) => {
  const name = values[values.length - 1]
  const page = values.length === 2 ? values[0] : env.context.self
  if (page === null) return null
  if (!isPage(page)) {
    throw new FormulaError(Array.isArray(page) ? 'prop() 不能直接用在列表上，请先用 first()、at() 或 map()' : `prop() 只能用在页面上，这里是${typeName(page)}`)
  }
  if (typeof name !== 'string') throw new FormulaError('prop() 需要属性名文本')
  const value = env.context.prop(page, name)
  if (value === undefined) throw new FormulaError(`找不到属性“${name}”`)
  if (!isValue(value)) throw new FormulaError(`属性“${name}”的值不能在公式里使用`)
  return value
})
fn('id', '页面?', '页面的标识（文件路径），不填为当前页面', 0, 1, (values, env) => {
  const page = values.length ? values[0] : env.context.self
  if (page === null) return null
  if (isPage(page)) return page.path
  throw new FormulaError(`id() 需要页面，这里是${typeName(page)}`)
})

/* ---------- 文本 ---------- */

fn('length', '文本或列表', '字符数或列表项数', 1, 1, ([value]) => {
  if (value === null) return 0
  if (typeof value === 'string' || Array.isArray(value)) return value.length
  throw new FormulaError(`length() 需要文本或列表，这里是${typeName(value)}`)
})
fn('format', '值', '转换成文本', 1, 1, ([value], env) => text(value, env))
fn('toNumber', '值', '转换成数字，转不了为空', 1, 1, ([value]) => {
  if (value === null || typeof value === 'number') return value
  if (typeof value === 'boolean') return Number(value)
  if (typeof value === 'string') {
    const number = Number(value.trim() || NaN)
    return Number.isNaN(number) ? null : number
  }
  if (Array.isArray(value) || isPage(value)) throw new FormulaError(`toNumber() 不能转换${typeName(value)}`)
  return date(value, 'toNumber')!.at.getTime()
})

const contains = ([source, search]: FormulaValue[], env: Env) =>
  Array.isArray(source) ? source.some(item => equals(item, search)) : source !== null && text(source, env).includes(text(search, env))
fn('contains', '文本, 查找内容', '文本是否包含查找内容', 2, 2, contains)

function regex(pattern: FormulaValue, env: Env, flags = '') {
  try {
    return new RegExp(text(pattern, env), flags)
  } catch {
    throw new FormulaError(`正则表达式写法有误：${text(pattern, env)}`)
  }
}
fn('test', '文本, 正则', '文本是否匹配正则表达式', 2, 2, ([source, pattern], env) => regex(pattern, env).test(text(source, env)))
fn('match', '文本, 正则', '所有匹配到的片段', 2, 2, ([source, pattern], env) =>
  Array.from(text(source, env).matchAll(regex(pattern, env, 'g')), match => match[0]))
fn('replace', '文本, 正则, 替换为', '替换第一处匹配', 3, 3, ([source, pattern, next], env) =>
  text(source, env).replace(regex(pattern, env), text(next, env)))
fn('replaceAll', '文本, 正则, 替换为', '替换所有匹配', 3, 3, ([source, pattern, next], env) =>
  text(source, env).replace(regex(pattern, env, 'g'), text(next, env)))
fn('lower', '文本', '转成小写', 1, 1, ([value], env) => text(value, env).toLowerCase())
fn('upper', '文本', '转成大写', 1, 1, ([value], env) => text(value, env).toUpperCase())
fn('trim', '文本', '去掉首尾空白', 1, 1, ([value], env) => text(value, env).trim())
fn('substring', '文本, 开始, 结束?', '截取一段文本（从 0 开始，不含结束位置）', 2, 3, ([value, start, end], env) =>
  text(value, env).substring(num(start, 'substring') ?? 0, num(end, 'substring') ?? undefined))
fn('repeat', '文本, 次数', '把文本重复若干次', 2, 2, ([value, times], env) => {
  const source = text(value, env)
  const count = num(times, 'repeat') ?? 0
  if (count < 0) throw new FormulaError('repeat() 的次数不能是负数')
  if (source.length * count > MAX_TEXT) throw new FormulaError('repeat() 的结果太长')
  return source.repeat(count)
})
for (const [name, summary] of [['padStart', '在开头补字符到指定长度'], ['padEnd', '在末尾补字符到指定长度']] as const) {
  fn(name, '文本, 长度, 填充字符', summary, 2, 3, ([value, length, fill], env) => {
    const target = num(length, name) ?? 0
    if (target > MAX_TEXT) throw new FormulaError(`${name}() 的结果太长`)
    return text(value, env)[name](target, fill === undefined ? ' ' : text(fill, env))
  })
}
fn('split', '文本, 分隔符', '按分隔符切成列表', 2, 2, ([value, separator], env) => {
  const source = text(value, env)
  return source ? source.split(text(separator, env)) : []
})
fn('style', '文本, 样式, …', '样式不生效，返回原文本', 1, Infinity, ([value], env) => text(value, env))
fn('unstyle', '文本, 样式, …', '返回不带样式的文本', 1, Infinity, ([value], env) => text(value, env))
fn('link', '显示文字, 网址', '返回显示文字（不生成链接）', 2, 2, ([label], env) => text(label, env))

/* ---------- 列表 ---------- */

fn('join', '列表, 分隔符', '把列表拼成文本', 2, 2, ([items, separator], env) =>
  list(items, 'join').map(item => text(item, env)).join(text(separator, env)))
fn('concat', '列表1, 列表2, …', '连接多个列表', 1, Infinity, values => values.flatMap(value => list(value, 'concat')))
fn('reverse', '列表', '倒序', 1, 1, ([items]) => [...list(items, 'reverse')].reverse())

const itemVars = (env: Env, item: FormulaValue, index: number) => new Map(env.vars).set('current', item).set('index', index)

special('sort', '列表, 排序依据?', '从小到大排序，可用 current 指定依据', 1, 2, ([source, key], env) => {
  const items = list(env.run(source), 'sort')
  const keys = key ? items.map((item, i) => env.run(key, itemVars(env, item, i))) : items
  return items.map((_, i) => i).sort((a, b) => sortCompare(keys[a], keys[b], env.context.title)).map(i => items[i])
}, true)

/** 逐项求值的函数。 */
function each(name: string, summary: string, apply: (items: FormulaValue[], run: (item: FormulaValue, index: number) => FormulaValue) => FormulaValue) {
  special(name, '列表, 表达式', summary, 2, 2, ([source, body], env) =>
    apply(list(env.run(source), name), (item, i) => env.run(body, itemVars(env, item, i))), true)
}
each('map', '把每一项换成表达式的结果', (items, run) => items.map(run))
each('filter', '保留满足条件的项', (items, run) => items.filter((item, i) => truthy(run(item, i))))
each('find', '第一个满足条件的项', (items, run) => items.find((item, i) => truthy(run(item, i))) ?? null)
each('findIndex', '第一个满足条件的项的序号，没有为 -1', (items, run) => items.findIndex((item, i) => truthy(run(item, i))))
each('some', '是否有任一项满足条件', (items, run) => items.some((item, i) => truthy(run(item, i))))
each('every', '是否每一项都满足条件', (items, run) => items.every((item, i) => truthy(run(item, i))))

fn('at', '列表, 序号', '取第几项（从 0 开始），越界为空', 2, 2, ([items, index]) => {
  const i = num(index, 'at')
  return i === null ? null : list(items, 'at')[Math.trunc(i)] ?? null
})
fn('first', '列表', '第一项', 1, 1, ([items]) => list(items, 'first')[0] ?? null)
fn('last', '列表', '最后一项', 1, 1, ([items]) => list(items, 'last').at(-1) ?? null)
fn('slice', '列表, 开始, 结束?', '截取一段列表（不含结束位置）', 2, 3, ([items, start, end]) =>
  list(items, 'slice').slice(num(start, 'slice') ?? 0, num(end, 'slice') ?? undefined))
fn('unique', '列表', '去掉重复项', 1, 1, ([value]) => {
  const items = list(value, 'unique')
  return items.filter((item, i) => items.findIndex(other => equals(item, other)) === i)
})
fn('includes', '列表, 值', '列表是否包含该值', 2, 2, contains)
fn('flat', '列表', '把嵌套列表摊平', 1, 1, ([items]) => flatten(list(items, 'flat')))

/* ---------- 数学 ---------- */

/** 算不出结果（NaN）按空值处理。 */
export const finite = (value: number) => Number.isNaN(value) ? null : value

function aggregate(name: string, summary: string, apply: (numbers: number[]) => number | null) {
  fn(name, '数字或列表, …', summary, 1, Infinity, values => {
    const result = apply(flatten(values).flatMap(value => num(value, name) ?? []))
    return result === null ? null : finite(result)
  })
}
const sum = (numbers: number[]) => numbers.reduce((total, value) => total + value, 0)
aggregate('sum', '求和', sum)
aggregate('mean', '平均值', numbers => numbers.length ? sum(numbers) / numbers.length : null)
aggregate('median', '中位数', numbers => {
  if (!numbers.length) return null
  const sorted = [...numbers].sort((a, b) => a - b)
  const middle = sorted.length >> 1
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2
})
aggregate('min', '最小值', numbers => numbers.length ? numbers.reduce((a, b) => Math.min(a, b)) : null)
aggregate('max', '最大值', numbers => numbers.length ? numbers.reduce((a, b) => Math.max(a, b)) : null)

function math(name: string, summary: string, apply: (value: number) => number) {
  fn(name, '数字', summary, 1, 1, ([value]) => {
    const number = num(value, name)
    return number === null ? null : finite(apply(number))
  })
}
math('abs', '绝对值', Math.abs)
math('ceil', '向上取整', Math.ceil)
math('floor', '向下取整', Math.floor)
math('sqrt', '平方根', Math.sqrt)
math('cbrt', '立方根', Math.cbrt)
math('exp', 'e 的若干次方', Math.exp)
math('ln', '自然对数', Math.log)
math('log10', '以 10 为底的对数', Math.log10)
math('log2', '以 2 为底的对数', Math.log2)
math('sign', '正数为 1，负数为 -1，零为 0', Math.sign)

/** 用指数记法移动小数点，避免 1.005 × 100 = 100.4999…。 */
function shiftDecimal(value: number, places: number) {
  const [mantissa, exponent = '0'] = String(value).split('e')
  return Number(`${mantissa}e${Number(exponent) + places}`)
}
fn('round', '数字, 小数位?', '四舍五入', 1, 2, ([value, digits]) => {
  const number = num(value, 'round')
  if (number === null || !Number.isFinite(number)) return number
  const places = Math.max(-308, Math.min(308, Math.trunc(num(digits, 'round') ?? 0)))
  const result = shiftDecimal(Math.round(shiftDecimal(number, places)), -places)
  return Number.isFinite(result) ? result : number
})
fn('pi', '', '圆周率', 0, 0, () => Math.PI)
fn('e', '', '自然常数', 0, 0, () => Math.E)

/* ---------- 日期 ---------- */

const day = (at: Date, hasTime: boolean): DateValue => ({ kind: 'date', at, hasTime })

fn('now', '', '现在的日期和时间', 0, 0, (_, env) => day(new Date(env.context.now), true))
fn('today', '', '今天（不含时间）', 0, 0, (_, env) => day(startOfDay(env.context.now), false))

function part(name: string, summary: string, get: (at: Date) => number) {
  fn(name, '日期', summary, 1, 1, ([value]) => {
    const source = date(value, name)
    return source && get(source.at)
  })
}
part('minute', '分钟', at => at.getMinutes())
part('hour', '小时（0–23）', at => at.getHours())
part('day', '星期几（周一为 1，周日为 7）', weekday)
part('date', '几号', at => at.getDate())
part('week', '一年中的第几周（ISO）', isoWeek)
part('month', '月份（1–12）', at => at.getMonth() + 1)
part('year', '年份', at => at.getFullYear())
part('timestamp', '毫秒时间戳', at => at.getTime())

for (const [name, sign, summary] of [['dateAdd', 1, '日期往后推'], ['dateSubtract', -1, '日期往前推']] as const) {
  fn(name, '日期, 数量, "单位"', summary, 3, 3, ([value, amount, unitName]) => {
    const unit = toUnit(unitName)
    const count = num(amount, name)
    const source = date(value, name)
    if (!source || count === null) return null
    const move = (at: Date) => addToDate(at, sign * count, unit)
    if (typeof value === 'object' && value && 'start' in value) return { kind: 'range', start: move(value.start), end: move(value.end) }
    return day(move(source.at), source.hasTime || unit === 'hours' || unit === 'minutes')
  })
}
fn('dateBetween', '日期1, 日期2, "单位"', '两个日期相差多少（日期1 减 日期2）', 3, 3, ([a, b, unitName]) => {
  const unit = toUnit(unitName)
  const to = date(a, 'dateBetween')
  const from = date(b, 'dateBetween')
  return to && from ? diffDates(to.at, from.at, unit) : null
})
fn('fromTimestamp', '毫秒时间戳', '由时间戳得到日期', 1, 1, ([value]) => {
  const stamp = num(value, 'fromTimestamp')
  return stamp === null ? null : day(validDate(new Date(stamp)), true)
})
fn('formatDate', '日期, "格式"', '按格式显示日期，例如 "YYYY-MM-DD HH:mm"', 2, 2, ([value, pattern], env) => {
  const format = text(pattern, env)
  if (typeof value === 'object' && value && 'start' in value) return `${formatTokens(value.start, format)} → ${formatTokens(value.end, format)}`
  const source = date(value, 'formatDate')
  return source ? formatTokens(source.at, format) : ''
})
fn('parseDate', '"ISO 日期文本"', '把 2026-01-31 这样的文本变成日期', 1, 1, ([value]) => {
  if (value === null || value === '') return null
  if (typeof value !== 'string') throw new FormulaError(`parseDate() 需要文本，这里是${typeName(value)}`)
  return parseIso(value)
})
fn('dateRange', '开始日期, 结束日期', '组成日期范围', 2, 2, ([a, b]) => {
  const start = date(a, 'dateRange')
  const end = date(b, 'dateRange')
  return start && end ? { kind: 'range', start: start.at, end: end.at } : null
})
fn('dateStart', '日期范围', '范围的开始日期', 1, 1, ([value]) => date(value, 'dateStart'))
fn('dateEnd', '日期范围', '范围的结束日期', 1, 1, ([value]) => {
  if (typeof value === 'object' && value && 'end' in value) return day(value.end, rangeHasTime(value))
  return date(value, 'dateEnd')
})
