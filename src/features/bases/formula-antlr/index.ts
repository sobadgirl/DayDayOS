/*
 * DayDayOS `.dbase` 公式 ANTLR4 前端校验器、字段引用提取器与函数目录。
 * 语法真源：`scripts/formula/DbaseFormula.g4`（统一 `[字段名]` 与 `[关联].[目标字段]`）。
 * 前端仅负责即时语法诊断、中文标点提示、引用提取与自动补全；权威求值由后端插件完成。
 */
import { CharStream, CommonTokenStream, type ErrorListener, type ParserRuleContext, type RecognitionException, type Recognizer, type Token } from 'antlr4'
import DbaseFormulaLexer from './gen/DbaseFormulaLexer'
import DbaseFormulaParser, { CallExprContext, FieldRefContext, VarExprContext } from './gen/DbaseFormulaParser'

export const MAX_FORMULA_CHARS = 2000
export const MAX_FORMULA_NODES = 250
export const MAX_RELATION_HOPS = 2

export type FormulaDiagnostic = {
  message: string
  line: number
  column: number
  hint?: string
}

export const FORMULA_CATEGORIES = ['逻辑条件', '数学统计', '文本集合', '日期时间'] as const
export type FormulaCategory = typeof FORMULA_CATEGORIES[number]

export type FormulaCatalogItem = {
  name: string
  category: FormulaCategory
  signature: string
  summary: string
  example: string
  insertText: string
}

const FULLWIDTH_MAP: Record<string, string> = {
  '，': ',',
  '（': '(',
  '）': ')',
  '“': '"',
  '”': '"',
  '‘': "'",
  '’': "'",
  '：': ':',
  '；': ';',
  '＝': '=',
  '！': '!',
  '＜': '<',
  '＞': '>',
  '＆': '&',
  '＋': '+',
  '－': '-',
  '＊': '*',
  '／': '/',
  '【': '[',
  '】': ']',
  '．': '.',
}

function unquoteString(raw: string): string {
  if (raw.length >= 2 && raw[0] === raw[raw.length - 1] && (raw[0] === '"' || raw[0] === "'")) {
    const inner = raw.slice(1, -1)
    const escapes: Record<string, string> = { n: '\n', r: '\r', t: '\t', '\\': '\\', '"': '"', "'": "'" }
    let out = ''
    for (let i = 0; i < inner.length; i++) {
      if (inner[i] === '\\' && i + 1 < inner.length) {
        const next = inner[i + 1]
        out += escapes[next] ?? next
        i++
      } else {
        out += inner[i]
      }
    }
    return out
  }
  return raw
}

function unbracketRef(raw: string): string {
  const inner = raw.length >= 2 && raw[0] === '[' && raw[raw.length - 1] === ']' ? raw.slice(1, -1) : raw
  let out = ''
  for (let i = 0; i < inner.length; i++) {
    if (inner[i] === '\\' && i + 1 < inner.length) {
      out += inner[i + 1]
      i++
    } else {
      out += inner[i]
    }
  }
  return out
}

function countParensOutsideLiterals(source: string): { open: number; close: number } {
  let open = 0
  let close = 0
  let quote: string | null = null
  let inBracket = false
  for (let i = 0; i < source.length; i++) {
    const ch = source[i]
    if (quote) {
      if (ch === '\\') { i++; continue }
      if (ch === quote) quote = null
      continue
    }
    if (inBracket) {
      if (ch === '\\') { i++; continue }
      if (ch === ']') inBracket = false
      continue
    }
    if (ch === '"' || ch === "'") quote = ch
    else if (ch === '[') inBracket = true
    else if (ch === '(') open++
    else if (ch === ')') close++
  }
  return { open, close }
}

function locPrefix(line: number, col1: number): string {
  return line > 1 ? `第 ${line} 行第 ${col1} 列` : `第 ${col1} 列`
}

class ChineseErrorListener implements ErrorListener<Token | number> {
  public readonly errors: FormulaDiagnostic[] = []
  private readonly lines: string[]

  constructor(private readonly source: string) {
    this.lines = source.split(/\r?\n/)
    if (!this.lines.length) this.lines = ['']
  }

  syntaxError(
    _recognizer: Recognizer<Token | number>,
    offendingSymbol: Token | number,
    line: number,
    column: number,
    msg: string,
    _e: RecognitionException | undefined,
  ): void {
    const lineNo = Number(line) || 1
    const col0 = Number(column) || 0
    const col1 = col0 + 1
    const loc = locPrefix(lineNo, col1)
    const lineText = this.lines[lineNo - 1] ?? ''
    const ch = col0 >= 0 && col0 < lineText.length ? lineText[col0] : ''
    const tokText = offendingSymbol && typeof offendingSymbol === 'object' && typeof offendingSymbol.text === 'string'
      ? offendingSymbol.text
      : ''

    if (ch && ch in FULLWIDTH_MAP) {
      const repl = FULLWIDTH_MAP[ch]
      this.errors.push({
        message: `${loc}疑似使用了中文标点「${ch}」，请改用英文「${repl}」`,
        line: lineNo,
        column: col1,
        hint: `将「${ch}」替换为「${repl}」`,
      })
      return
    }
    if (ch === '{' || ch === '}') {
      this.errors.push({
        message: `${loc}字段引用请统一使用方括号 [字段名]`,
        line: lineNo,
        column: col1,
        hint: '例如：[单价] * [数量]',
      })
      return
    }
    if (tokText === '*' && ((col0 > 0 && lineText.slice(col0 - 1, col0 + 1) === '**') || lineText[col0 + 1] === '*')) {
      this.errors.push({
        message: `${loc}不支持幂运算 **`,
        line: lineNo,
        column: col1,
        hint: '如需平方请写成 [字段] * [字段]',
      })
      return
    }
    if (ch === '[' && lineText.slice(col0, col0 + 2) === '[]') {
      this.errors.push({
        message: `${loc}字段引用不能为空`,
        line: lineNo,
        column: col1,
        hint: '请填写字段名，例如：[单价]',
      })
      return
    }
    if (ch === '[' && !lineText.slice(col0 + 1).includes(']')) {
      this.errors.push({
        message: `${loc}缺少右方括号 ]`,
        line: lineNo,
        column: col1,
        hint: '补全为 [字段名]',
      })
      return
    }
    if (ch === ']') {
      this.errors.push({
        message: `${loc}存在多余的右方括号 ]`,
        line: lineNo,
        column: col1,
        hint: '检查字段引用是否成对使用 [字段名]',
      })
      return
    }
    if (ch === '"' || ch === "'") {
      this.errors.push({
        message: `${loc}字符串引号未闭合`,
        line: lineNo,
        column: col1,
        hint: `请在文本末尾补上 ${ch}`,
      })
      return
    }
    if (ch === '.' || tokText === '.' || (tokText === '<EOF>' && lineText.slice(0, col0).trimEnd().endsWith('.'))) {
      this.errors.push({
        message: `${loc}跨表引用不完整，点号后请填写目标字段名 [字段]`,
        line: lineNo,
        column: col1,
        hint: '例如：[客户].[城市]',
      })
      return
    }
    if (tokText === '<EOF>' || msg.includes("missing ')'")) {
      const parens = countParensOutsideLiterals(this.source)
      if (parens.open > parens.close) {
        this.errors.push({
          message: `${loc}缺少右括号 )`,
          line: lineNo,
          column: col1,
          hint: '检查函数或分组括号是否成对',
        })
        return
      }
      this.errors.push({
        message: `${loc}公式不完整，可能缺少参数或值`,
        line: lineNo,
        column: col1,
      })
      return
    }
    if (tokText === ')') {
      const parens = countParensOutsideLiterals(this.source)
      if (parens.close > parens.open) {
        this.errors.push({
          message: `${loc}多余的右括号 )`,
          line: lineNo,
          column: col1,
          hint: '删除多余的 )',
        })
        return
      }
    }
    const shown = tokText || ch || '末尾'
    this.errors.push({
      message: `${loc}语法错误（附近：${shown}）`,
      line: lineNo,
      column: col1,
    })
  }
}

type ParseNode = {
  getChildCount?: () => number
  getChild?: (i: number) => unknown
}

function countTreeNodes(node: unknown): number {
  if (!node || typeof node !== 'object') return 0
  const item = node as ParseNode
  let count = 1
  const n = typeof item.getChildCount === 'function' ? item.getChildCount() : 0
  for (let i = 0; i < n; i++) {
    count += countTreeNodes(item.getChild?.(i))
  }
  return count
}

type RefVisit = {
  segments: string[]
  line: number
  column: number
}

function collectFieldRefs(node: unknown, out: RefVisit[]): void {
  if (!node || typeof node !== 'object') return
  if (node instanceof FieldRefContext) {
    const tokens = node.BRACKET_REF_list()
    const first = tokens[0]?.symbol
    out.push({
      segments: tokens.map(tok => unbracketRef(tok.getText())),
      line: first?.line ?? 1,
      column: (first?.column ?? 0) + 1,
    })
    return
  }
  if (node instanceof CallExprContext) {
    const call = node.funcCall()
    if (call && call.funcName().getText().toLowerCase() === 'prop' && call.argList()) {
      const args = call.argList().expr_list()
      if (args.length === 1) {
        const text = args[0].getText().trim()
        if (text.length >= 2 && text[0] === text[text.length - 1] && (text[0] === '"' || text[0] === "'")) {
          const start = args[0].start
          out.push({
            segments: [unquoteString(text)],
            line: start?.line ?? 1,
            column: (start?.column ?? 0) + 1,
          })
          return
        }
      }
    }
  }
  const item = node as ParseNode
  const n = typeof item.getChildCount === 'function' ? item.getChildCount() : 0
  for (let i = 0; i < n; i++) {
    collectFieldRefs(item.getChild?.(i), out)
  }
}

function unwrapVarNode(node: unknown): VarExprContext | null {
  let cur: unknown = node
  while (cur && typeof cur === 'object' && !(cur instanceof VarExprContext)) {
    const item = cur as ParseNode
    const n = typeof item.getChildCount === 'function' ? item.getChildCount() : 0
    if (n !== 1) return null
    cur = item.getChild?.(0)
  }
  return cur instanceof VarExprContext ? cur : null
}

function validateVarScopes(node: unknown, allowed: Set<string>, out: FormulaDiagnostic[]): void {
  if (!node || typeof node !== 'object') return
  if (node instanceof VarExprContext) {
    const start = node.start
    const raw = node.IDENT().getText()
    const low = raw.toLowerCase()
    if (allowed.has(low)) return
    const lineNo = start?.line ?? 1
    const col1 = (start?.column ?? 0) + 1
    const loc = locPrefix(lineNo, col1)
    if (low === 'current' || low === 'index') {
      out.push({
        message: `${loc}变量「${raw}」仅在 MAP / FILTER / REDUCE 的表达式参数内可用`,
        line: lineNo,
        column: col1,
        hint: '例如：MAP([价格列表], current * 1.1)',
      })
      return
    }
    if (low === 'acc') {
      out.push({
        message: `${loc}变量「${raw}」仅在 REDUCE 的表达式参数内可用`,
        line: lineNo,
        column: col1,
        hint: '例如：REDUCE([金额], 0, acc + current)',
      })
      return
    }
    out.push({
      message: `${loc}未知标识符「${raw}」；字段引用请使用方括号 [${raw}]`,
      line: lineNo,
      column: col1,
      hint: `将 ${raw} 改为 [${raw}]`,
    })
    return
  }
  if (node instanceof CallExprContext) {
    const call = node.funcCall()
    const name = call?.funcName().getText().toLowerCase() ?? ''
    const args = call?.argList() ? call.argList().expr_list() : []
    if (name === 'let') {
      if (args.length < 3 || args.length % 2 === 0) {
        const start = call?.funcName().start
        const lineNo = start?.line ?? 1
        const col1 = (start?.column ?? 0) + 1
        out.push({
          message: `${locPrefix(lineNo, col1)}LET() 参数须为奇数个（至少 3 个）：LET(变量名, 值, ..., 返回表达式)`,
          line: lineNo,
          column: col1,
          hint: '例如：LET(小计, [单价] * [数量], 小计 * 0.9)',
        })
        return
      }
      const inner = new Set(allowed)
      for (let i = 0; i < args.length - 1; i += 2) {
        const varNode = unwrapVarNode(args[i])
        if (!varNode) {
          const start = args[i].start
          const lineNo = start?.line ?? 1
          const col1 = (start?.column ?? 0) + 1
          out.push({
            message: `${locPrefix(lineNo, col1)}LET() 第 ${i + 1} 个参数必须是变量名（不能加方括号、引号或表达式）`,
            line: lineNo,
            column: col1,
            hint: '例如：LET(小计, [单价] * [数量], 小计 * 2)',
          })
          return
        }
        validateVarScopes(args[i + 1], inner, out)
        inner.add(varNode.IDENT().getText().toLowerCase())
      }
      validateVarScopes(args[args.length - 1], inner, out)
      return
    }
    if ((name === 'map' || name === 'filter') && args.length >= 2) {
      validateVarScopes(args[0], allowed, out)
      const inner = new Set(allowed)
      inner.add('current')
      inner.add('index')
      for (let i = 1; i < args.length; i++) validateVarScopes(args[i], inner, out)
      return
    }
    if (name === 'reduce' && args.length >= 3) {
      validateVarScopes(args[0], allowed, out)
      validateVarScopes(args[1], allowed, out)
      const inner = new Set(allowed)
      inner.add('acc')
      inner.add('current')
      inner.add('index')
      for (let i = 2; i < args.length; i++) validateVarScopes(args[i], inner, out)
      return
    }
  }
  const item = node as ParseNode
  const n = typeof item.getChildCount === 'function' ? item.getChildCount() : 0
  for (let i = 0; i < n; i++) {
    validateVarScopes(item.getChild?.(i), allowed, out)
  }
}

function parseInternal(source: string): { tree: ParserRuleContext | null; diagnostics: FormulaDiagnostic[]; refs: RefVisit[] } {
  if (!source.trim()) return { tree: null, diagnostics: [], refs: [] }
  if (source.length > MAX_FORMULA_CHARS) {
    return {
      tree: null,
      diagnostics: [{ message: `公式长度超过上限（${MAX_FORMULA_CHARS} 字符）`, line: 1, column: 1 }],
      refs: [],
    }
  }
  const listener = new ChineseErrorListener(source)
  const lexer = new DbaseFormulaLexer(new CharStream(source))
  lexer.removeErrorListeners()
  lexer.addErrorListener(listener as unknown as ErrorListener<number>)
  const tokens = new CommonTokenStream(lexer)
  const parser = new DbaseFormulaParser(tokens)
  parser.removeErrorListeners()
  parser.addErrorListener(listener as unknown as ErrorListener<Token>)
  const tree = parser.formula() as unknown as ParserRuleContext
  if (listener.errors.length) {
    return { tree, diagnostics: listener.errors, refs: [] }
  }
  if (countTreeNodes(tree) > MAX_FORMULA_NODES) {
    return {
      tree,
      diagnostics: [{ message: `公式过于复杂（超过 ${MAX_FORMULA_NODES} 个语法节点）`, line: 1, column: 1 }],
      refs: [],
    }
  }
  const refs: RefVisit[] = []
  collectFieldRefs(tree, refs)
  const semanticErrors: FormulaDiagnostic[] = []
  validateVarScopes(tree, new Set(), semanticErrors)
  for (const ref of refs) {
    if (ref.segments.some(seg => !seg.trim())) {
      semanticErrors.push({
        message: `${locPrefix(ref.line, ref.column)}字段引用不能为空`,
        line: ref.line,
        column: ref.column,
        hint: '请填写字段名，例如：[单价]',
      })
    } else if (ref.segments.length - 1 > MAX_RELATION_HOPS) {
      semanticErrors.push({
        message: `${locPrefix(ref.line, ref.column)}跨表引用最多支持 ${MAX_RELATION_HOPS} 跳（当前：${ref.segments.length - 1} 跳）`,
        line: ref.line,
        column: ref.column,
        hint: '例如：[客户].[城市] 或 [订单].[客户].[城市]',
      })
    }
  }
  return { tree, diagnostics: semanticErrors, refs }
}

/** 用 ANTLR4 校验公式语法，合法或为空时返回空数组。 */
export function validateFormula(source: string): FormulaDiagnostic[] {
  return parseInternal(source).diagnostics
}

/** 返回第一条中文语法错误信息（合法或为空时返回空字符串）。 */
export function firstFormulaError(source: string): string {
  const first = validateFormula(source)[0]
  return first ? first.message : ''
}

/** 提取公式中引用的字段路径，例如 `[单价]` 与 `[客户].[城市]` → `[["单价"], ["客户", "城市"]]`。 */
export function extractFieldRefs(source: string): string[][] {
  return parseInternal(source).refs.map(ref => ref.segments)
}

export const FORMULA_CATALOG: FormulaCatalogItem[] = [
  // 逻辑条件
  { name: 'IF', category: '逻辑条件', signature: 'IF(条件, 真值, 假值?)', summary: '根据条件返回不同结果', example: 'IF([金额] >= 1000, "重点", "普通")', insertText: 'IF(, , )' },
  { name: 'IFS', category: '逻辑条件', signature: 'IFS(条件1, 结果1, ...)', summary: '按顺序检查多组条件，返回首个命中的结果', example: 'IFS([分数] >= 90, "优", [分数] >= 60, "及格", true, "待提升")', insertText: 'IFS(, , , )' },
  { name: 'SWITCH', category: '逻辑条件', signature: 'SWITCH(表达式, 匹配1, 结果1, ..., 默认?)', summary: '按值分支匹配，最后可加默认值', example: 'SWITCH([状态], "已完成", 1, "进行中", 0.5, 0)', insertText: 'SWITCH(, , , )' },
  { name: 'COALESCE', category: '逻辑条件', signature: 'COALESCE(值1, 值2, ...)', summary: '返回第一个非空值', example: 'COALESCE([备注名], [客户].[简称], "未填写")', insertText: 'COALESCE(, )' },
  { name: 'IFBLANK', category: '逻辑条件', signature: 'IFBLANK(值, 默认值)', summary: '为空时返回默认值（同 COALESCE）', example: 'IFBLANK([折扣], 1)', insertText: 'IFBLANK(, )' },
  { name: 'IFNULL', category: '逻辑条件', signature: 'IFNULL(值, 默认值)', summary: '为空时返回默认值（同 COALESCE）', example: 'IFNULL([单价], 0)', insertText: 'IFNULL(, )' },
  { name: 'ISBLANK', category: '逻辑条件', signature: 'ISBLANK(值)', summary: '判断值是否为空（null、""、[]）', example: 'ISBLANK([负责人])', insertText: 'ISBLANK()' },
  { name: 'EMPTY', category: '逻辑条件', signature: 'EMPTY(值)', summary: '判断是否为空（ISBLANK 别名）', example: 'EMPTY([标签])', insertText: 'EMPTY()' },
  { name: 'ISNULL', category: '逻辑条件', signature: 'ISNULL(值)', summary: '判断是否为空（ISBLANK 别名）', example: 'ISNULL([截止日期])', insertText: 'ISNULL()' },
  { name: 'AND', category: '逻辑条件', signature: 'AND(条件1, 条件2, ...)', summary: '所有条件都为真时返回 true', example: 'AND([数量] > 0, [状态] = "已确认")', insertText: 'AND(, )' },
  { name: 'OR', category: '逻辑条件', signature: 'OR(条件1, 条件2, ...)', summary: '任一条件为真时返回 true', example: 'OR([等级] = "VIP", [金额] >= 5000)', insertText: 'OR(, )' },
  { name: 'NOT', category: '逻辑条件', signature: 'NOT(条件)', summary: '对布尔条件取反', example: 'NOT([已完成])', insertText: 'NOT()' },
  { name: 'BLANK', category: '逻辑条件', signature: 'BLANK()', summary: '返回空值', example: 'IF([隐藏], BLANK(), [金额])', insertText: 'BLANK()' },
  { name: 'LET', category: '逻辑条件', signature: 'LET(变量名, 值, ..., 结果)', summary: '定义局部中间变量（支持中英文名），避免重复写子表达式', example: 'LET(小计, [单价] * [数量], 折后, 小计 * [折扣], ROUND(折后, 2))', insertText: 'LET(x, , x)' },

  // 数学统计
  { name: 'ROUND', category: '数学统计', signature: 'ROUND(数字, 小数位?)', summary: '四舍五入到指定小数位', example: 'ROUND([单价] * [数量], 2)', insertText: 'ROUND(, 2)' },
  { name: 'ROUNDUP', category: '数学统计', signature: 'ROUNDUP(数字, 小数位?)', summary: '远离 0 向上舍入', example: 'ROUNDUP([金额], 1)', insertText: 'ROUNDUP(, 0)' },
  { name: 'ROUNDDOWN', category: '数学统计', signature: 'ROUNDDOWN(数字, 小数位?)', summary: '向 0 截断舍入', example: 'ROUNDDOWN([金额], 1)', insertText: 'ROUNDDOWN(, 0)' },
  { name: 'FLOOR', category: '数学统计', signature: 'FLOOR(数字)', summary: '向下取整', example: 'FLOOR([天数] / 7)', insertText: 'FLOOR()' },
  { name: 'CEIL', category: '数学统计', signature: 'CEIL(数字)', summary: '向上取整', example: 'CEIL([人数] / 10)', insertText: 'CEIL()' },
  { name: 'CEILING', category: '数学统计', signature: 'CEILING(数字)', summary: '向上取整（CEIL 别名）', example: 'CEILING([工时])', insertText: 'CEILING()' },
  { name: 'ABS', category: '数学统计', signature: 'ABS(数字)', summary: '返回绝对值', example: 'ABS([实际] - [预算])', insertText: 'ABS()' },
  { name: 'MIN', category: '数学统计', signature: 'MIN(值1, 值2, ...)', summary: '取最小值，忽略空值与非数字', example: 'MIN([报价1], [报价2])', insertText: 'MIN(, )' },
  { name: 'MAX', category: '数学统计', signature: 'MAX(值1, 值2, ...)', summary: '取最大值，忽略空值与非数字', example: 'MAX([订单明细].[金额])', insertText: 'MAX(, )' },
  { name: 'SUM', category: '数学统计', signature: 'SUM(值1, 值2, ...)', summary: '求和，自动展开跨表数组', example: 'SUM([订单明细].[小计])', insertText: 'SUM()' },
  { name: 'AVG', category: '数学统计', signature: 'AVG(值1, 值2, ...)', summary: '求平均值，忽略空值与非数字', example: 'AVG([评分].[分值])', insertText: 'AVG()' },
  { name: 'AVERAGE', category: '数学统计', signature: 'AVERAGE(值1, 值2, ...)', summary: '求平均值（AVG 别名）', example: 'AVERAGE([月度].[销售额])', insertText: 'AVERAGE()' },
  { name: 'COUNT', category: '数学统计', signature: 'COUNT(值1, 值2, ...)', summary: '统计数字值的个数', example: 'COUNT([报价].[单价])', insertText: 'COUNT()' },
  { name: 'COUNTA', category: '数学统计', signature: 'COUNTA(值1, 值2, ...)', summary: '统计非空值的个数', example: 'COUNTA([任务])', insertText: 'COUNTA()' },

  // 文本集合
  { name: 'CONCAT', category: '文本集合', signature: 'CONCAT(值1, 值2, ...)', summary: '拼接多个值（等价于 &）', example: 'CONCAT([客户].[名称], "-", [编号])', insertText: 'CONCAT(, )' },
  { name: 'CONCATENATE', category: '文本集合', signature: 'CONCATENATE(值1, 值2, ...)', summary: '拼接多个值（CONCAT 别名）', example: 'CONCATENATE("前缀-", [名称])', insertText: 'CONCATENATE(, )' },
  { name: 'JOIN', category: '文本集合', signature: 'JOIN(列表或值, 分隔符?)', summary: '跳过空值后按分隔符拼接跨表或列表值（默认逗号）', example: 'JOIN([学生].[学习状态], "、")', insertText: 'JOIN(, "、")' },
  { name: 'UNIQUE', category: '文本集合', signature: 'UNIQUE(列表或值, ...)', summary: '跳过空值并去重，保留首次出现顺序', example: 'JOIN(UNIQUE([学生].[城市]), "、")', insertText: 'UNIQUE()' },
  { name: 'COMPACT', category: '文本集合', signature: 'COMPACT(列表或值, ...)', summary: '剔除 null、空字符串及空白项，返回紧凑列表', example: 'LEN(COMPACT([学生].[备注]))', insertText: 'COMPACT()' },
  { name: 'MAP', category: '文本集合', signature: 'MAP(列表, 表达式)', summary: '逐项转换列表元素（内用 current 与 0 基 index）', example: 'MAP([单价列表], ROUND(current * 1.1, 2))', insertText: 'MAP(, current)' },
  { name: 'FILTER', category: '文本集合', signature: 'FILTER(列表, 条件)', summary: '保留满足条件的元素（内用 current 与 0 基 index）', example: 'FILTER([分数], current >= 60)', insertText: 'FILTER(, current > 0)' },
  { name: 'REDUCE', category: '文本集合', signature: 'REDUCE(列表, 初始值, 表达式)', summary: '从初始值累计归并（内用 acc、current、index）', example: 'REDUCE([金额], 0, acc + current)', insertText: 'REDUCE(, 0, acc + current)' },
  { name: 'UPPER', category: '文本集合', signature: 'UPPER(文本)', summary: '转为大写', example: 'UPPER([代码])', insertText: 'UPPER()' },
  { name: 'LOWER', category: '文本集合', signature: 'LOWER(文本)', summary: '转为小写', example: 'LOWER([邮箱])', insertText: 'LOWER()' },
  { name: 'TRIM', category: '文本集合', signature: 'TRIM(文本)', summary: '去掉首尾空白字符', example: 'TRIM([姓名])', insertText: 'TRIM()' },
  { name: 'LEN', category: '文本集合', signature: 'LEN(文本或列表)', summary: '返回字符数或列表元素数', example: 'LEN([标签])', insertText: 'LEN()' },
  { name: 'LENGTH', category: '文本集合', signature: 'LENGTH(文本或列表)', summary: '返回长度（LEN 别名）', example: 'LENGTH([标题])', insertText: 'LENGTH()' },
  { name: 'LEFT', category: '文本集合', signature: 'LEFT(文本, 长度?)', summary: '从左侧截取指定字符数', example: 'LEFT([编号], 4)', insertText: 'LEFT(, )' },
  { name: 'RIGHT', category: '文本集合', signature: 'RIGHT(文本, 长度?)', summary: '从右侧截取指定字符数', example: 'RIGHT([手机号], 4)', insertText: 'RIGHT(, )' },
  { name: 'MID', category: '文本集合', signature: 'MID(文本, 起始位置, 长度)', summary: '从 1 开始按位置截取文本', example: 'MID([编号], 2, 4)', insertText: 'MID(, 1, )' },
  { name: 'SUBSTITUTE', category: '文本集合', signature: 'SUBSTITUTE(文本, 旧文本, 新文本)', summary: '替换文本中的指定内容', example: 'SUBSTITUTE([标题], "草稿", "正式")', insertText: 'SUBSTITUTE(, "", "")' },
  { name: 'CONTAINS', category: '文本集合', signature: 'CONTAINS(目标, 关键词)', summary: '判断文本或列表是否包含关键词（忽略大小写）', example: 'CONTAINS([标签], "高优")', insertText: 'CONTAINS(, "")' },
  { name: 'STARTSWITH', category: '文本集合', signature: 'STARTSWITH(文本, 前缀)', summary: '判断是否以指定前缀开头', example: 'STARTSWITH([编号], "ORD-")', insertText: 'STARTSWITH(, "")' },
  { name: 'ENDSWITH', category: '文本集合', signature: 'ENDSWITH(文本, 后缀)', summary: '判断是否以指定后缀结尾', example: 'ENDSWITH([网址], ".cn")', insertText: 'ENDSWITH(, "")' },
  { name: 'FORMAT', category: '文本集合', signature: 'FORMAT(值)', summary: '将值转换为文本', example: 'FORMAT([金额]) & " 元"', insertText: 'FORMAT()' },
  { name: 'TEXT', category: '文本集合', signature: 'TEXT(值)', summary: '将值转换为文本（FORMAT 别名）', example: 'TEXT([日期])', insertText: 'TEXT()' },

  // 日期时间
  { name: 'TODAY', category: '日期时间', signature: 'TODAY()', summary: '返回今天日期（YYYY-MM-DD）', example: 'DATEDIFF([截止], TODAY(), "days")', insertText: 'TODAY()' },
  { name: 'NOW', category: '日期时间', signature: 'NOW()', summary: '返回当前日期时间（精确到分钟）', example: 'NOW()', insertText: 'NOW()' },
  { name: 'YEAR', category: '日期时间', signature: 'YEAR(日期)', summary: '提取年份', example: 'YEAR([签约日期])', insertText: 'YEAR()' },
  { name: 'MONTH', category: '日期时间', signature: 'MONTH(日期)', summary: '提取月份（1–12）', example: 'MONTH([签约日期])', insertText: 'MONTH()' },
  { name: 'DAY', category: '日期时间', signature: 'DAY(日期)', summary: '提取日期（1–31）', example: 'DAY([签约日期])', insertText: 'DAY()' },
  { name: 'DATEDIFF', category: '日期时间', signature: 'DATEDIFF(开始, 结束, 单位?)', summary: '计算时间差（days/hours/minutes/seconds）', example: 'DATEDIFF([开始日期], [结束日期], "days")', insertText: 'DATEDIFF(, , "days")' },
  { name: 'DATETIME_DIFF', category: '日期时间', signature: 'DATETIME_DIFF(开始, 结束, 单位?)', summary: '计算时间差（DATEDIFF 别名）', example: 'DATETIME_DIFF([开始], [结束], "hours")', insertText: 'DATETIME_DIFF(, , "days")' },
]
