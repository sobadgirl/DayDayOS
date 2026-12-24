/* 筛选里“在文件夹”可选的路径：从库里全部文件的路径推出所有上级文件夹（相对项目根）。 */

/** 返回排序后的文件夹路径，不含项目根（空串）。 */
export function folderChoices(paths: readonly string[]): string[] {
  const folders = new Set<string>()
  for (const path of paths) {
    const parts = path.split('/').slice(0, -1)
    for (let index = 1; index <= parts.length; index++) folders.add(parts.slice(0, index).join('/'))
  }
  return [...folders].sort((a, b) => a.localeCompare(b, 'zh'))
}

/** 需要选文件夹的条件：`file` 的“在/不在文件夹”，或 `file.folder` 与具体值比较。 */
export const takesFolder = (property: string, operator: string) =>
  property === 'file' ? operator === 'inFolder' || operator === 'notInFolder'
    : property === 'file.folder' && (operator === 'equals' || operator === 'notEquals' || operator === 'contains' || operator === 'startsWith')
