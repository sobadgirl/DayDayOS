import { describe, expect, it } from 'vitest'
import { extractMarkdownOutline } from '../src/components/markdown-outline'

describe('extractMarkdownOutline', () => {
  it('提取 ATX 标题并跳过 front matter 与围栏代码块', () => {
    const md = [
      '---',
      'title: 测试',
      '# 注释不算标题',
      '---',
      '',
      '# 一级 **加粗**',
      '',
      '```md',
      '# 代码块里的标题不算',
      '```',
      '',
      '## 二级 [[双链|别名]] 与 `代码`',
      '### 三级 [链接](https://example.com) ###',
    ].join('\n')

    const items = extractMarkdownOutline(md)
    expect(items.map(({ level, text, line }) => ({ level, text, line }))).toEqual([
      { level: 1, text: '一级 加粗', line: 6 },
      { level: 2, text: '二级 [[双链|别名]] 与 代码', line: 12 },
      { level: 3, text: '三级 链接', line: 13 },
    ])
    expect(items[0].from).toBe(md.indexOf('# 一级'))
  })

  it('文首只是普通分隔线时不跳过后续标题', () => {
    const md = '---\n\n# 标题一\n\n---\n\n## 标题二'
    const items = extractMarkdownOutline(md)
    expect(items.map(item => item.text)).toEqual(['标题一', '标题二'])
  })
})
