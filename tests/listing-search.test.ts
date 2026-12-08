import { describe, expect, it, vi } from 'vitest'
import { listingSearch } from '../src/features/file-links/listing-search'
import type { FileItem } from '../src/domain/types'

const tree: Record<string, [string, boolean][]> = {
  '/w': [['docs', true], ['node_modules', true], ['.git', true], ['README.md', false], ['.env', false]],
  '/w/docs': [['归档', true], ['plan.md', false]],
  '/w/docs/归档': [['会议纪要.md', false]],
}
const list = vi.fn(async (path: string) => {
  if (!tree[path]) throw new Error('无法读取文件列表')
  return tree[path].map(([name, folder]) => ({ name, path: `${path}/${name}`, kind: folder ? 'folder' : 'file' }) as FileItem)
})
const texts = async (word: string) => (await listingSearch('/w/', list)(word)).map(item => item.text)

describe('按目录接口搜索文件', () => {
  it('空查询和带斜杠的查询只看那一层，隐藏项和依赖目录不列', async () => {
    expect(await texts('@file:')).toEqual(['@file:README.md'])
    expect(await texts('@folder:')).toEqual(['@folder:docs/'])
    expect(await texts('@file:docs/')).toEqual(['@file:docs/plan.md'])
    expect(await texts('@file:../')).toEqual([])
  })

  it('一个字起就跨子目录按名称查找', async () => {
    expect(await texts('@file:会')).toEqual(['@file:docs/归档/会议纪要.md'])
    expect(await texts('@file:PLAN')).toEqual(['@file:docs/plan.md'])
    expect(list.mock.calls.map(call => call[0])).not.toContain('/w/node_modules')
  })

  it('同一实例短时间内复用目录结果，根目录读不到时报错', async () => {
    list.mockClear()
    const search = listingSearch('/w', list)
    await search('@file:plan')
    const calls = list.mock.calls.length
    await search('@file:read')
    expect(list.mock.calls.length).toBe(calls)
    await expect(listingSearch('/missing', list)('@file:a')).rejects.toThrow()
  })
})
