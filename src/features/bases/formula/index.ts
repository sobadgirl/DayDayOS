/*
 * Notion 公式（Formulas 2.0）求值器：分词和解析（parse.ts）→ 静态检查 → 按语法树求值。
 * 不使用 eval / new Function；不依赖界面和数据层，由宿主通过 FormulaContext 提供属性和标题。
 */
import { BUILTINS, finite, type Vars } from './functions'
import { parse, type Node } from './parse'
import { FormulaError, type Compiled, type FormulaContext, type FormulaValue } from './types'
import { compare, equals, formatFormulaValue, truthy, typeName, type Title } from './values'

export { FormulaError, formatFormulaValue }
export type { Compiled, DateRange, DateValue, FormulaContext, FormulaValue, PageRef } from './types'

export const FORMULA_FUNCTIONS: { name: string; signature: string; summary: string }[] =
  Array.from(BUILTINS, ([name, { signature, summary }]) => ({ name, signature, summary }))

export function compileFormula(source: string): Compiled {
  return guard(() => {
    const tree = parse(source)
    const references = new Set<string>()
    check(tree, new Set(), references)
    return { references: [...references], evaluate: (context: FormulaContext) => guard(() => evaluate(tree, context)) }
  })
}

/** 递归过深（超长公式、公式互相引用）或结果过大时，给出能看懂的错误。 */
function guard<T>(work: () => T): T {
  try {
    return work()
  } catch (error) {
    if (error instanceof RangeError) throw new FormulaError('公式嵌套过深、结果过大或存在循环引用')
    throw error
  }
}

/** 编译期检查：函数是否存在、参数个数、变量是否定义；顺便收集引用的属性。 */
function check(node: Node, names: ReadonlySet<string>, references: Set<string>): void {
  const visit = (child: Node, scope = names) => check(child, scope, references)
  switch (node.type) {
    case 'literal': return
    case 'list': return node.items.forEach(item => visit(item))
    case 'unary': return visit(node.operand)
    case 'binary': visit(node.left); return visit(node.right)
    case 'ternary': visit(node.test); visit(node.then); return visit(node.other)
    case 'name':
      if (names.has(node.name)) return
      throw new FormulaError(BUILTINS.has(node.name)
        ? `“${node.name}”是函数，请写成 ${node.name}()`
        : `未知的名称“${node.name}”；引用属性请写 prop("${node.name}")`, node.pos)
    case 'call': break
  }

  const { name, args, pos } = node
  const builtin = BUILTINS.get(name)
  if (!builtin) throw new FormulaError(`没有名为“${name}”的函数`, pos)
  const { min, max } = builtin
  if (args.length < min || args.length > max) {
    const wanted = min === max ? `${min}` : max === Infinity ? `至少 ${min}` : `${min}–${max}`
    throw new FormulaError(`${name}() 需要 ${wanted} 个参数，这里有 ${args.length} 个（写成 a.${name}(…) 时 a 也算一个）`, pos)
  }

  if (name === 'let' || name === 'lets') {
    if (args.length % 2 === 0) throw new FormulaError(`${name}() 的写法是：变量名, 值, …, 表达式`, pos)
    let scope = names
    for (let i = 0; i + 1 < args.length; i += 2) {
      const variable = args[i]
      if (variable.type !== 'name') throw new FormulaError(`${name}() 的这个位置应该写变量名`, variable.pos)
      visit(args[i + 1], scope)
      scope = new Set(scope).add(variable.name)
    }
    return visit(args[args.length - 1], scope)
  }

  if (name === 'prop') {
    const property = args[args.length - 1]
    if (property.type === 'literal' && typeof property.value === 'string') references.add(property.value)
  }
  args.forEach((arg, i) => visit(arg, builtin.binds && i === 1 ? new Set(names).add('current').add('index') : names))
}

function evaluate(tree: Node, context: FormulaContext): FormulaValue {
  const run = (node: Node, vars: Vars): FormulaValue => {
    try {
      return step(node, vars)
    } catch (error) {
      // 标上最内层出错节点的位置。
      if (error instanceof FormulaError) error.position ??= node.pos
      throw error
    }
  }
  const step = (node: Node, vars: Vars): FormulaValue => {
    switch (node.type) {
      case 'literal': return node.value
      case 'list': return node.items.map(item => run(item, vars))
      case 'name': return vars.get(node.name) ?? null
      case 'ternary': return truthy(run(node.test, vars)) ? run(node.then, vars) : run(node.other, vars)
      case 'call': return BUILTINS.get(node.name)!.call(node.args, { context, vars, run: (child, scope = vars) => run(child, scope) })
      case 'unary': {
        const value = run(node.operand, vars)
        if (node.op === 'not') return !truthy(value)
        if (value === null) return null
        if (typeof value !== 'number') throw new FormulaError(`“${node.op}”只能用于数字，这里是${typeName(value)}`)
        return node.op === '-' ? -value : value
      }
      case 'binary': {
        const { op } = node
        const a = run(node.left, vars)
        if (op === 'and') return truthy(a) && truthy(run(node.right, vars))
        if (op === 'or') return truthy(a) || truthy(run(node.right, vars))
        const b = run(node.right, vars)
        if (op === '==') return equals(a, b)
        if (op === '!=') return !equals(a, b)
        if (op === '<' || op === '<=' || op === '>' || op === '>=') {
          const order = compare(a, b)
          if (order === null) return false
          return op === '<' ? order < 0 : op === '<=' ? order <= 0 : op === '>' ? order > 0 : order >= 0
        }
        return arithmetic(op, a, b, context.title)
      }
    }
  }
  return run(tree, new Map())
}

function arithmetic(op: '+' | '-' | '*' | '/' | '%' | '^', a: FormulaValue, b: FormulaValue, title: Title): FormulaValue {
  if (op === '+' && (typeof a === 'string' || typeof b === 'string')) return formatFormulaValue(a, title) + formatFormulaValue(b, title)
  for (const value of [a, b]) {
    if (value === null || typeof value === 'number') continue
    const isDate = typeof value === 'object' && 'kind' in value && value.kind !== 'page'
    throw new FormulaError(isDate
      ? `日期不能直接用“${op}”计算，请用 dateAdd()、dateSubtract() 或 dateBetween()`
      : `“${op}”只能用于数字，这里是${typeName(value)}`)
  }
  if (typeof a !== 'number' || typeof b !== 'number') return null
  return finite(op === '+' ? a + b : op === '-' ? a - b : op === '*' ? a * b : op === '/' ? a / b : op === '%' ? a % b : a ** b)
}
