import { describe, expect, it } from 'vitest'
import { folderChoices, takesFolder } from '../src/features/bases/model/folders'

describe('筛选的文件夹选项', () => {
  it('从文件路径推出全部上级文件夹，不含项目根', () => {
    expect(folderChoices(['a.md', '任务/买域名.md', '任务/本周/写周报.md', '资料/x.png'])).toEqual(['任务', '任务/本周', '资料'])
  })
  it('只有文件夹类条件才给选择器', () => {
    expect(takesFolder('file', 'inFolder')).toBe(true)
    expect(takesFolder('file', 'hasTag')).toBe(false)
    expect(takesFolder('file.folder', 'equals')).toBe(true)
    expect(takesFolder('状态', 'equals')).toBe(false)
  })
})
