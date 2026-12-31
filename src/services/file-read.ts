import { fileReadMessage } from '../../desktop/file-read-error.mjs'

export class FileReadError extends Error {
  constructor(message: string, readonly status?: number) {
    super(message)
  }
}

/** 只处理读取请求。写入中断需要先核对回执。 */
export async function fetchFile(url: string, signal?: AbortSignal, method: 'GET' | 'HEAD' = 'GET') {
  try {
    return await fetch(url, { credentials: 'include', ...(signal ? { signal } : {}), ...(method === 'HEAD' ? { method } : {}) })
  } catch {
    signal?.throwIfAborted()
    throw new FileReadError('未能连接到 Hermes 文件服务，请检查连接后重试。')
  }
}

export function readFailure(status: number, operation?: string) {
  return new FileReadError(fileReadMessage(status, operation), status)
}
