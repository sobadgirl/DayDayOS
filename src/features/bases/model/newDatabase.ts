/* 新建 `.dbase` 的内容：带文档编号和视图编号，避免后台补号与界面写入互相覆盖。 */
import { parseBase, stringifyBase, type Base } from '@type32/obsidian-bases-parser'
import { ensureViewIds } from './config'
import { DATABASE_TEMPLATE, DBASE_FOLDER_FILTER } from './schema'

const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'

/** 与插件 `doc_store/ids.py` 同一种编号：10 位毫秒时间 + 6 位随机。 */
export function newDocumentId(now = Date.now()) {
  let head = '', stamp = now
  for (let index = 0; index < 10; index++) { head = ALPHABET[stamp % 32] + head; stamp = Math.floor(stamp / 32) }
  return head + [...crypto.getRandomValues(new Uint8Array(6))].map(byte => ALPHABET[byte & 31]).join('')
}

/** 把数据库配置写成 `.dbase` 文本；已有编号的保留。 */
export function toDatabaseText(base: Base, configRel?: string) {
  const { _id, config, ...rest } = base as Base & { _id?: string; config?: string }
  const nextConfig = configRel ?? config
  return stringifyBase(ensureViewIds({
    _id: _id ?? newDocumentId(),
    ...nextConfig ? { config: nextConfig } : {},
    ...rest,
  } as Base))
}

export function newDatabaseText(stem?: string) {
  const parsed = parseBase(DATABASE_TEMPLATE.replace('file.folder == this.file.folder', DBASE_FOLDER_FILTER))
  if (!parsed.base) throw new Error(parsed.error ?? '数据库模板无法解析。')
  return toDatabaseText(parsed.base, stem ? `.${stem}_dbase_config` : undefined)
}
