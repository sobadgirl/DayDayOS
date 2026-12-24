/* 分词和语法分析：Pratt 解析器，只生成语法树，不做任何求值。 */
import { FormulaError } from './types'

export type BinaryOp = 'or' | 'and' | '==' | '!=' | '<' | '<=' | '>' | '>=' | '+' | '-' | '*' | '/' | '%' | '^'
export type Node =
  | { type: 'literal'; value: number | string | boolean; pos: number }
  | { type: 'list'; items: Node[]; pos: number }
  | { type: 'name'; name: string; pos: number }
  | { type: 'unary'; op: '-' | '+' | 'not'; operand: Node; pos: number }
  | { type: 'binary'; op: BinaryOp; left: Node; right: Node; pos: number }
  | { type: 'ternary'; test: Node; then: Node; other: Node; pos: number }
  /** `x.fn(a)` 和 `fn(x, a)` 生成同样的节点。 */
  | { type: 'call'; name: string; args: Node[]; pos: number }

type Token = { type: 'number' | 'string' | 'name' | 'punct' | 'end'; value: string; pos: number }

/* 依次是：空白和注释、数字、名称（含中文）、字符串、符号。 */
const PATTERN = /(\s+|\/\*[\s\S]*?\*\/)|((?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?)|([\p{ID_Start}_$][\p{ID_Continue}$]*)|("(?:\\[\s\S]|[^"\\])*"|'(?:\\[\s\S]|[^'\\])*')|(==|!=|>=|<=|&&|\|\||[()[\]{},.?:+\-*/%^<>!])/uy

function tokenize(source: string): Token[] {
  const tokens: Token[] = []
  let pos = 0
  while (pos < source.length) {
    PATTERN.lastIndex = pos
    const match = PATTERN.exec(source)
    if (!match) throw new FormulaError(badCharacter(source[pos]), pos)
    const [text, blank, number, name, string] = match
    if (!blank) tokens.push({ type: number ? 'number' : name ? 'name' : string ? 'string' : 'punct', value: text, pos })
    pos += text.length
  }
  tokens.push({ type: 'end', value: '', pos })
  return tokens
}

function badCharacter(char: string) {
  if (char === '"' || char === "'") return '文本缺少结束引号'
  if (char === '=') return '比较是否相等请用“==”'
  if ('（）【】［］，。：？！＋－＊／％＝＜＞“”‘’、；'.includes(char)) return `请把“${char}”换成英文半角符号`
  return `无法识别的字符“${char}”`
}

const ESCAPES = new Map([['n', '\n'], ['t', '\t'], ['r', '\r'], ['\\', '\\'], ['"', '"'], ["'", "'"], ['/', '/']])

/** 不认识的转义保留反斜杠，这样正则里的 `"\d"` 可以直接写。 */
const unquote = (text: string) => text.slice(1, -1).replace(/\\(u[0-9a-fA-F]{4}|[\s\S])/g,
  (all, code: string) => code.length > 1 ? String.fromCharCode(parseInt(code.slice(1), 16)) : ESCAPES.get(code) ?? all)

/* 优先级从低到高；三元为 1，单目为 8。 */
const OPERATORS = new Map<string, [BinaryOp, number]>([
  ['or', ['or', 2]], ['||', ['or', 2]], ['and', ['and', 3]], ['&&', ['and', 3]],
  ['==', ['==', 4]], ['!=', ['!=', 4]],
  ['<', ['<', 5]], ['<=', ['<=', 5]], ['>', ['>', 5]], ['>=', ['>=', 5]],
  ['+', ['+', 6]], ['-', ['-', 6]], ['*', ['*', 7]], ['/', ['/', 7]], ['%', ['%', 7]],
  ['^', ['^', 9]],
])
const UNARY = 8
const MAX_DEPTH = 200

export function parse(source: string): Node {
  const tokens = tokenize(source)
  let index = 0
  let depth = 0
  const peek = () => tokens[index]
  const next = () => tokens[index < tokens.length - 1 ? index++ : index]
  const fail = (message: string, token = peek()): never => { throw new FormulaError(message, token.pos) }
  const eat = (value: string) => {
    if (peek().type !== 'punct' || peek().value !== value) return false
    index++
    return true
  }
  const expect = (value: string) => { if (!eat(value)) fail(`缺少“${value}”`) }
  const items = (close: string) => {
    const list: Node[] = []
    if (eat(close)) return list
    do list.push(expression(0))
    while (eat(','))
    expect(close)
    return list
  }

  function expression(min: number): Node {
    if (++depth > MAX_DEPTH) fail('公式嵌套太深')
    let left = postfix()
    for (;;) {
      const token = peek()
      if (token.type === 'punct' && token.value === '?' && min <= 1) {
        next()
        const then = expression(1)
        expect(':')
        left = { type: 'ternary', test: left, then, other: expression(1), pos: token.pos }
        continue
      }
      const operator = token.type === 'punct' || token.type === 'name' ? OPERATORS.get(token.value) : undefined
      if (!operator || operator[1] < min) break
      next()
      const [op, level] = operator
      // `^` 右结合，其余左结合。
      left = { type: 'binary', op, left, right: expression(op === '^' ? level : level + 1), pos: token.pos }
    }
    depth--
    return left
  }

  function postfix(): Node {
    let node = primary()
    while (eat('.')) {
      const name = next()
      if (name.type !== 'name') fail('“.”后面应该是函数名', name)
      if (!eat('(')) fail(`调用 ${name.value} 需要括号，例如 .${name.value}()`, name)
      node = { type: 'call', name: name.value, args: [node, ...items(')')], pos: name.pos }
    }
    return node
  }

  function primary(): Node {
    const token = next()
    const { type, value, pos } = token
    if (type === 'number') return { type: 'literal', value: Number(value), pos }
    if (type === 'string') return { type: 'literal', value: unquote(value), pos }
    if (type === 'name') {
      if (value === 'true' || value === 'false') return { type: 'literal', value: value === 'true', pos }
      if (value === 'not') return { type: 'unary', op: 'not', operand: expression(UNARY), pos }
      if (value === 'and' || value === 'or') fail(`“${value}”前面缺少内容`, token)
      return eat('(') ? { type: 'call', name: value, args: items(')'), pos } : { type: 'name', name: value, pos }
    }
    if (value === '-' || value === '+') return { type: 'unary', op: value, operand: expression(UNARY), pos }
    if (value === '!') return { type: 'unary', op: 'not', operand: expression(UNARY), pos }
    if (value === '(') {
      const inner = expression(0)
      expect(')')
      return inner
    }
    if (value === '[') return { type: 'list', items: items(']'), pos }
    return fail(type === 'end' ? '公式不完整' : `这里不应该出现“${value}”`, token)
  }

  if (peek().type === 'end') fail('公式是空的')
  const tree = expression(0)
  if (peek().type !== 'end') fail(`多余的内容“${peek().value}”`)
  return tree
}
