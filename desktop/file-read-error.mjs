// Desktop 和 Web 共用文案。服务端响应可能包含本机路径或连接信息，仅展示状态码。
export function fileReadMessage(status, operation = '读取文件') {
  let message
  switch (status) {
    case 400: message = '文件请求无效，请刷新目录后重试。'; break
    case 401: message = '身份验证失败，请重新连接 Hermes 后再试。'; break
    case 403: message = 'Hermes 拒绝读取，请确认当前账号可以访问该位置。'; break
    case 404: message = 'Hermes 找不到文件或目录，请刷新目录并确认位置。'; break
    case 408:
    case 504: message = `${operation}超时，请检查 Hermes 连接后重试。`; break
    case 409: message = '文件状态发生冲突，请刷新目录后重试。'; break
    case 422: message = 'Hermes 无法处理文件请求，请刷新目录后重试。'; break
    case 429: message = '请求过于频繁，请稍后重试。'; break
    case 502:
    case 503: message = `Hermes 文件服务暂时不可用，请稍后重试。`; break
    default: message = `Hermes ${operation}失败，请稍后重试。`
  }
  return `${message}（HTTP ${status}）`
}
