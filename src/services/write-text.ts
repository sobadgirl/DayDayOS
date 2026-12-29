import { textExceedsWriteLimit, textWriteTooLarge } from '../domain/file-limits'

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
