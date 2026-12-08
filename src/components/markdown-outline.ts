export type OutlineHeading = {
  level: number
  text: string
  line: number
  from: number
}

/** 剥离标题里的常见 Markdown 行内格式，让大纲目录可读。 */
function cleanHeadingText(raw: string): string {
  return raw
    .replace(/[ \t]+#+[ \t]*$/, '')
    .replace(/!\[\[([^|\]]+)(?:\|[^\]]*)?\]\]/g, '$1')
    .replace(/\[\[([^|\]]+)\|([^\]]+)\]\]/g, '$2')
    .replace(/\[\[([^\]]+)\]\]/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/(\*\*|__|~~)(.*?)\1/g, '$2')
    .replace(/(\*|_)(.*?)\1/g, '$2')
    .trim()
}

function frontMatterLineCount(lines: string[]): number {
  if (!lines[0]?.startsWith('---')) return 0
  for (let i = 1; i < lines.length && i < 400; i++) {
    if (/^(?:---|\.\.\.)[ \t]*$/.test(lines[i])) {
      const body = lines.slice(1, i).join('\n')
      return /^[ \t]*[^\s#][^:\n]*:/m.test(body) ? i + 1 : 0
    }
  }
  return 0
}

/** 提取 Markdown 文档里的 ATX 标题（跳过 front matter 与围栏代码块）。 */
export function extractMarkdownOutline(markdown: string): OutlineHeading[] {
  const lines = markdown.split(/\r?\n/)
  const skip = frontMatterLineCount(lines)
  const headings: OutlineHeading[] = []
  let offset = 0
  let fence: { char: string; len: number } | null = null

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    const lineFrom = offset
    offset += line.length + 1

    if (i < skip) continue

    const fenceMatch = /^[ \t]{0,3}(`{3,}|~{3,})/.exec(line)
    if (fenceMatch) {
      const char = fenceMatch[1][0]
      const len = fenceMatch[1].length
      if (!fence) fence = { char, len }
      else if (fence.char === char && len >= fence.len && /^[ \t]*$/.test(line.slice(fenceMatch[0].length))) fence = null
      continue
    }
    if (fence) continue

    const headingMatch = /^(#{1,6})[ \t]+(.+)$/.exec(line)
    if (!headingMatch) continue
    const text = cleanHeadingText(headingMatch[2])
    if (!text) continue
    headings.push({
      level: headingMatch[1].length,
      text,
      line: i + 1,
      from: lineFrom,
    })
  }

  return headings
}
