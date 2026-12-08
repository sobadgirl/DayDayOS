import { noticeLabel } from '../chat-messages/system-notice'
/** Draft text rules copied in behaviour from Desktop's composer (url-refs, input history, snippets). */
const EXACT_URL = /^https?:\/\/[^\s<>[\]{}"'`]+$/i

export const exactUrl = (text: string): string | null => EXACT_URL.test(text.trim()) ? text.trim() : null

/** One pasted link: a labelled markdown link over a selection, otherwise an `@url:` reference. */
export function pasteLink(value: string, start: number, end: number, url: string): { value: string; caret: number } {
  const selected = value.slice(start, end)
  let insertion: string
  if (selected && !/[\n[\]]/.test(selected)) insertion = `[${selected}](${url})`
  else {
    const before = value.slice(0, start)
    // Pasting into an open `@url:` scope fills it instead of stacking a second prefix.
    const scoped = /@url:$/.test(before)
    insertion = `${scoped ? '' : '@url:'}${url} `
  }
  return { value: value.slice(0, start) + insertion + value.slice(end), caret: start + insertion.length }
}

export function appendText(value: string, addition: string): string {
  return value && !/\s$/.test(value) ? `${value}\n${addition}` : value + addition
}

export type HistoryCursor = { index: number; draft: string }

/** Up walks to older sent messages, Down returns to the saved draft. Null means "leave the key alone". */
export function browseHistory(history: readonly string[], cursor: HistoryCursor | null, direction: 'older' | 'newer', draft: string): { text: string; cursor: HistoryCursor | null } | null {
  if (direction === 'older') {
    if (!cursor && draft.trim()) return null
    const index = cursor ? cursor.index + 1 : 0
    if (index >= history.length) return null
    return { text: history[index], cursor: { index, draft: cursor?.draft ?? draft } }
  }
  if (!cursor) return null
  if (cursor.index > 0) return { text: history[cursor.index - 1], cursor: { ...cursor, index: cursor.index - 1 } }
  return { text: cursor.draft, cursor: null }
}

/** Newest first, consecutive repeats collapsed. */
export function userHistory(messages: readonly { role: string; text: string }[]): string[] {
  const out: string[] = []
  for (let index = messages.length - 1; index >= 0; index--) {
    const text = messages[index].role === 'user' && !noticeLabel(messages[index] as Parameters<typeof noticeLabel>[0]) ? messages[index].text.trim() : ''
    if (text && out.at(-1) !== text) out.push(text)
  }
  return out
}

export const PROMPT_SNIPPETS = [
  { label: '代码审查', description: '审查当前更改是否存在回归、遗漏的边界情况和缺失的测试。', text: '请审查这部分是否存在缺陷、回归和缺失的测试。' },
  { label: '实现计划', description: '在动代码之前先勾勒方案，让改动保持聚焦。', text: '请在修改代码前制定一个简洁的实现计划。' },
  { label: '解释这段', description: '讲解所选代码的工作方式，并指向关键文件。', text: '请解释这是如何工作的，并指给我关键文件。' }
]
