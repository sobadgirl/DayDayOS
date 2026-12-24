export type TextOp =
  | { type: 'insert'; pos: number; text: string }
  | { type: 'delete'; pos: number; length: number }

const MAX_LCS_CELLS = 250_000

function splitKeepNewlines(text: string): string[] {
  return text.match(/[^\n]*\n|[^\n]+$/g) ?? []
}

/**
 * 计算把 `before` 变成 `after` 的最小顺序操作列表（可直接映射为 CodeMirror 事务或 Y.Text insert/delete）。
 * - 优先 O(n) 裁切公共前后缀。
 * - 中间段规模适中时按行做 LCS 细粒度切分；超大文本退化为单段 delete+insert，保证性能稳定。
 */
export function computeTextDiff(before: string, after: string): TextOp[] {
  if (before === after) return []

  let prefix = 0
  const maxPrefix = Math.min(before.length, after.length)
  while (prefix < maxPrefix && before.charCodeAt(prefix) === after.charCodeAt(prefix)) prefix++

  let suffix = 0
  const maxSuffix = Math.min(before.length - prefix, after.length - prefix)
  while (
    suffix < maxSuffix
    && before.charCodeAt(before.length - 1 - suffix) === after.charCodeAt(after.length - 1 - suffix)
  ) suffix++

  const midBefore = before.slice(prefix, before.length - suffix)
  const midAfter = after.slice(prefix, after.length - suffix)

  if (!midBefore && !midAfter) return []
  if (!midBefore) return [{ type: 'insert', pos: prefix, text: midAfter }]
  if (!midAfter) return [{ type: 'delete', pos: prefix, length: midBefore.length }]

  const linesA = splitKeepNewlines(midBefore)
  const linesB = splitKeepNewlines(midAfter)
  if (linesA.length <= 1 && linesB.length <= 1) {
    return [
      { type: 'delete', pos: prefix, length: midBefore.length },
      { type: 'insert', pos: prefix, text: midAfter },
    ]
  }
  if (linesA.length * linesB.length > MAX_LCS_CELLS) {
    return [
      { type: 'delete', pos: prefix, length: midBefore.length },
      { type: 'insert', pos: prefix, text: midAfter },
    ]
  }

  const m = linesA.length
  const n = linesB.length
  const dp = new Int32Array((m + 1) * (n + 1))
  const stride = n + 1
  for (let i = m - 1; i >= 0; i--) {
    for (let j = n - 1; j >= 0; j--) {
      if (linesA[i] === linesB[j]) dp[i * stride + j] = dp[(i + 1) * stride + (j + 1)] + 1
      else dp[i * stride + j] = Math.max(dp[(i + 1) * stride + j], dp[i * stride + (j + 1)])
    }
  }

  const ops: TextOp[] = []
  let i = 0
  let j = 0
  let cursor = prefix
  let pendingDelete = 0
  let pendingInsert = ''

  const flush = () => {
    if (pendingDelete > 0) {
      ops.push({ type: 'delete', pos: cursor, length: pendingDelete })
      pendingDelete = 0
    }
    if (pendingInsert) {
      ops.push({ type: 'insert', pos: cursor, text: pendingInsert })
      cursor += pendingInsert.length
      pendingInsert = ''
    }
  }

  while (i < m && j < n) {
    if (linesA[i] === linesB[j]) {
      flush()
      cursor += linesA[i].length
      i++
      j++
    } else if (dp[(i + 1) * stride + j] >= dp[i * stride + (j + 1)]) {
      pendingDelete += linesA[i].length
      i++
    } else {
      pendingInsert += linesB[j]
      j++
    }
  }
  while (i < m) { pendingDelete += linesA[i].length; i++ }
  while (j < n) { pendingInsert += linesB[j]; j++ }
  flush()
  return ops
}

/** 将顺序 TextOp 列表应用到字符串上。 */
export function applyTextOps(text: string, ops: TextOp[]): string {
  let result = text
  for (const op of ops) {
    if (op.type === 'delete') {
      result = result.slice(0, op.pos) + result.slice(op.pos + op.length)
    } else {
      result = result.slice(0, op.pos) + op.text + result.slice(op.pos)
    }
  }
  return result
}
