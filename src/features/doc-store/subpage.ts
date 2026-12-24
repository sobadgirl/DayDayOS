import { newDatabaseText } from '../bases/model/newDatabase'
import { baseName, markdownFileLink } from '../file-links/file-links'
import { httpStatusOf } from '../live-file/sync-engine'
import { ensureDbConfig, ensureSubfolder, makeDocLink, type DocTarget } from './service'

export type SubPageIO = {
  readFileContent: (path: string, profile?: string) => Promise<unknown>
  writeFile: (path: string, content: string, profile?: string) => Promise<unknown>
}

/**
 * 在当前文档的同名子文档文件夹下创建子文档，并生成指向它的 Markdown 链接。
 * 写前先确认同名文件不存在；编号补不上时回退为相对路径链接。
 */
export async function createSubPage(
  target: DocTarget,
  parentPath: string,
  suggestedPath: string,
  content: string,
  io: SubPageIO,
): Promise<{ path: string; link: string }> {
  const folder = await ensureSubfolder(target, parentPath)
  const name = baseName(suggestedPath)
  const path = `${folder.replace(/\/+$/, '')}/${name}`
  const exists = await io.readFileContent(path, target.owner).then(() => true, cause => {
    if (httpStatusOf(cause) === 404) return false
    throw cause
  })
  if (exists) throw new Error('同名文件已经存在，请换一个名称。')
  const isDbase = /\.dbase$/i.test(name)
  const text = isDbase && !content ? newDatabaseText(name.replace(/\.dbase$/i, '')) : content
  await io.writeFile(path, text, target.owner).catch(cause => {
    if (httpStatusOf(cause)) throw cause
    throw new Error('没有收到创建结果。请先刷新目录核对，再决定是否重试。')
  })
  if (isDbase) await ensureDbConfig(target, path).catch(() => undefined)
  const label = name
  let link = markdownFileLink(parentPath, path)
  try {
    link = await makeDocLink(target, parentPath, path, label)
  } catch {
    // 编号补不上时仍返回相对路径链接，整理时可补。
  }
  return { path, link }
}
