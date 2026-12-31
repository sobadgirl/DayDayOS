import { textExceedsWriteLimit, textWriteTooLarge } from '../domain/file-limits'

// Hermes 的 detail 可能带本机路径或配置内容。只翻译已知原因，不直接展示正文。
async function writeMessage(response: Response): Promise<string> {
  switch (response.status) {
    case 400: {
      const data = await response.json().catch(() => null)
      if (data?.detail === 'Parent directory does not exist') return '保存目录不存在。请刷新文件列表，确认保存位置。'
      if (data?.detail === 'Path points to a directory') return '保存位置指向了文件夹。请指定文件名。'
      return '保存请求无效。请检查文件名和保存位置。'
    }
    case 401: return '保存时未通过身份验证。请重新连接 Hermes 后再保存。'
    case 403: return '写入请求被拒绝。请检查当前 BOT 对文件和所在目录的写入权限。'
    case 404: return '找不到保存目标。请刷新文件列表，确认保存位置和当前 BOT。'
    case 409: return '保存时发生冲突。请先核对文件的最新内容。'
    case 413: return textWriteTooLarge
    case 423: return '文件已锁定。请解除锁定后再保存。'
    case 429: return '保存请求过于频繁。请稍后再试。'
    default: return '无法确认是否已保存。请先核对文件内容，再决定是否重试。'
  }
}

export class FileWriteError extends Error {
  constructor(message: string, readonly status: number) {
    super(`${message}（HTTP ${status}）`)
  }
}

export async function writeTextError(response: Response) {
  const message = await writeMessage(response)
  return new FileWriteError(message, response.status)
}

/*
 * 保存文本文件。走 daydayos 插件，保留文件的创建时间和 Finder 标签；
 * 插件没装、版本旧或这版 Hermes 不支持时，退回 Hermes 原生接口（创建时间会被重置）。
 * 插件接口的归属 BOT 放在请求体里，不能用 `?profile=`（见 plugin_api.py）。
 */
export async function postWriteText(path: string, content: string, profile?: string, sessionId?: string): Promise<Response> {
  if (textExceedsWriteLimit({ text: content })) {
    throw Object.assign(new Error(textWriteTooLarge), { status: 413 })
  }
  const session = sessionId ? { session_id: sessionId } : {}
  const post = (url: string, body: object) =>
    fetch(url, { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  const response = await post('/api/plugins/daydayos/files/write-text', { path, content, ...(profile ? { owner: profile } : {}), ...session })
  // 这几种状态说明插件接口没有写盘，可以放心改走原生接口。
  if (![404, 405, 501].includes(response.status)) return response
  const query = profile ? `?profile=${encodeURIComponent(profile)}` : ''
  return post(`/api/fs/write-text${query}`, { path, content, ...session })
}
