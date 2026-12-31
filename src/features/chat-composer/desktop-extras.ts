import { desktopBridge } from '../../services/desktop'
import { gatewayConfigFromEnv } from '../../services/gateway/client'
import type { CommandOutcome, ComposerContext, ComposerRequest } from './types'

const output = (text: string): CommandOutcome => ({ kind: 'output', text })
type Owner = { profile: string; session_id: string }

export function isDesktopExtra(name: string, arg: string): boolean {
  return ['/browser', '/memory', '/handoff', '/yolo'].includes(name) || (name === '/wake' && arg.trim().toLowerCase() === 'status')
}

function confirmChange(message: string) {
  if (!globalThis.confirm?.(message)) throw new Error('已取消，输入已保留。')
}

function sameBackend() {
  const { wsUrl, ticketPath } = gatewayConfigFromEnv()
  return !wsUrl && !ticketPath
}

async function browser(request: ComposerRequest, owner: Owner, arg: string): Promise<CommandOutcome> {
  const [verb, endpoint, ...extra] = arg ? arg.split(/\s+/) : ['status']
  const action = verb.toLowerCase()
  let url = endpoint || 'http://127.0.0.1:9222'
  if (!['status', 'connect', 'disconnect'].includes(action) || extra.length || (action !== 'connect' && endpoint)) {
    throw new Error('用法：/browser status、/browser connect [地址] 或 /browser disconnect。')
  }
  if (action !== 'status') {
    if (!sameBackend() || await desktopBridge()?.localConnection?.() !== 'running') {
      throw new Error('连接和断开浏览器需要在本机桌面版连接本机 Hermes。可用 /browser status 查看状态。')
    }
    if (action === 'connect') {
      let target: URL
      try { target = new URL(url.includes('://') ? url : 'http://' + url) }
      catch { throw new Error('请填写有效的本机浏览器调试地址。') }
      if (!['http:', 'https:', 'ws:', 'wss:'].includes(target.protocol) ||
        !['localhost', '127.0.0.1', '[::1]'].includes(target.hostname) || target.username || target.password || target.search || target.hash) {
        throw new Error('请选择本机回环地址，且地址中不要带密码、查询参数或片段。')
      }
      url = target.href
      confirmChange(`让 ${owner.profile} 使用 ${target.origin} 上的浏览器吗？同一 BOT 的浏览器工具将能操作其中已登录的页面。`)
    } else {
      confirmChange(`断开 ${owner.profile} 的浏览器连接？该 BOT 其它会话中的浏览器任务也会受影响。`)
    }
  }
  const result = await request<{ connected?: boolean }>('browser.manage', {
    ...owner, action, ...(action === 'connect' && { url })
  })
  if (typeof result?.connected !== 'boolean' || (action === 'connect' && !result.connected) || (action === 'disconnect' && result.connected)) {
    throw new Error('浏览器未达到预期状态，请用 /browser status 核对连接并检查浏览器调试端口。')
  }
  // CDP URLs and gateway progress lines can contain access tokens.
  return output(result.connected ? '浏览器已连接。' : '浏览器当前未连接。')
}

async function pendingMemory(profile: string): Promise<CommandOutcome> {
  if (!sameBackend()) throw new Error('请使用当前 Hermes 的同源工作台查看待审批记忆。')
  const response = await fetch(`/api/memory/pending?${new URLSearchParams({ profile })}`, {
    credentials: 'include', cache: 'no-store', redirect: 'error'
  })
  if (!response.ok) throw new Error(`暂时无法读取待审批记忆（HTTP ${response.status}）。`)
  const result = await response.json() as {
    write_approval: boolean
    items: Array<{ id: string; target: string; action: string; stale?: boolean; summary?: string }>
  }
  if (typeof result?.write_approval !== 'boolean' || !Array.isArray(result.items)) throw new Error('记忆审批列表格式无效。')
  const lines = [`记忆写入审批${result.write_approval ? '已开启' : '已关闭'}，待处理 ${result.items.length} 项。`]
  for (const item of result.items) {
    if (!item || !item.id || !item.target || !item.action) throw new Error('记忆审批条目不完整，请重新读取。')
    lines.push(`${item.id} · ${item.target} · ${item.action}${item.stale ? ' · 目标已变化' : ''}${item.summary ? ' · ' + item.summary : ''}`)
  }
  if (result.items.length) lines.push('逐条处理：/memory approve <编号> 或 /memory reject <编号>。')
  return output(lines.join('\n'))
}

async function memory(request: ComposerRequest, owner: Owner, arg: string): Promise<CommandOutcome> {
  if (!arg || arg.toLowerCase() === 'pending') return pendingMemory(owner.profile)
  if (!/^(?:(?:approve|reject)\s+(?:[a-f0-9]{8}|all)|approval(?:\s+(?:on|off))?)$/i.test(arg)) {
    throw new Error('用法：/memory pending、/memory approve|reject <编号或 all>、/memory approval [on|off]。')
  }
  if (/\s/.test(arg)) {
    confirmChange(`在 ${owner.profile} 执行 /memory ${arg}？批准会写入长期记忆，拒绝会丢弃待审批内容，修改审批设置会影响整个 BOT。`)
  }
  // Desktop delegates every non-dialog memory action to the owner's slash worker.
  const result = await request<{ output?: string }>('slash.exec', { ...owner, command: `memory ${arg}` })
  if (!result?.output?.trim()) throw new Error('未收到处理结果，请先用 /memory pending 核对。')
  return output(result.output)
}

async function handoff(request: ComposerRequest, owner: Owner, arg: string, isCurrent?: () => boolean): Promise<CommandOutcome> {
  const platform = arg.toLowerCase()
  if (!platform) return output('使用 /handoff <平台> 将当前会话交给该平台配置的主频道。')
  if (!/^[a-z][a-z0-9_-]{0,63}$/.test(platform)) throw new Error('请从 /handoff 的候选中选择一个平台。')
  confirmChange(`将 ${owner.profile} 的当前会话移交到 ${platform} 的主频道？频道成员可能读到会话内容，后续回复也会在那里继续。`)
  const receipt = await request<{ queued: boolean; platform: string }>('handoff.request', { ...owner, platform })
  if (receipt?.queued !== true || receipt.platform !== platform) throw new Error('移交回执尚未确认，请检查目标频道后再操作。')
  // Only the gateway watcher performs the transfer. A lost poll never justifies another request.
  const deadline = Date.now() + 60_000
  while (Date.now() < deadline) {
    await new Promise(resolve => setTimeout(resolve, 800))
    if (isCurrent?.() === false) break
    const row = await request<{ state: string; platform: string }>('handoff.state', owner).catch(() => undefined)
    if (!row) continue
    if (row.platform && row.platform !== platform) break
    if (row.state === 'completed' && row.platform === platform) return output(`会话已移交到 ${platform} 的主频道。`)
    if (row.state === 'failed' && row.platform === platform) return output(`移交到 ${platform} 失败，请检查消息网关及目标平台的主频道。\n`)
  }
  return output(`移交请求已提交，尚未确认 ${platform} 接收。请在目标频道核对后再决定是否重试。`)
}

async function yolo(request: ComposerRequest, owner: Owner, arg: string): Promise<CommandOutcome> {
  const action = arg.toLowerCase()
  if (action && !['status', 'on', 'off'].includes(action)) throw new Error('用法：/yolo [status|on|off]，仅适用于当前会话。')
  const read = async () => {
    const result = await request<{ session_id: string; info?: { yolo?: boolean } }>('session.activate', {
      ...owner, omit_messages: true
    })
    if (result?.session_id !== owner.session_id || typeof result.info?.yolo !== 'boolean') throw new Error('暂时无法确认当前会话的审批状态。')
    return result.info.yolo
  }
  const active = await read()
  if (action === 'status') return output(active ? '当前会话已启用自动审批。' : '当前会话未启用自动审批。')
  const enable = action ? action === 'on' : !active
  if (enable) confirmChange(`为 ${owner.profile} 的当前会话开启 YOLO？包括危险命令在内的操作可能自动执行，当前会话的设置还会保留到下次打开。`)
  const answer = await request<{ key: string; value: string; scope?: string }>('config.set', {
    ...owner, scope: 'session', key: 'yolo', value: enable ? '1' : '0'
  })
  if (answer?.key !== 'yolo' || answer.scope !== 'session' || answer.value !== (enable ? '1' : '0')) {
    throw new Error('审批变更回执不明确，请用 /yolo status 检查当前状态。')
  }
  if (enable) return output('已为当前会话开启 YOLO。使用 /yolo off 关闭。')
  return output(await read() ? '已关闭本会话的 YOLO 开关。全局或进程设置仍在自动审批。' : '当前会话已关闭 YOLO。')
}

export async function runDesktopExtra(request: ComposerRequest, context: ComposerContext, name: string, arg: string): Promise<CommandOutcome> {
  if (!context.profile.trim() || !context.sessionId?.trim()) throw new Error('请打开已经建立的会话再执行命令。')
  const owner = { profile: context.profile, session_id: context.sessionId }
  const input = arg.trim()
  if (/[\r\n]/.test(input)) throw new Error('请逐行执行命令。')
  switch (name) {
    case '/browser': return browser(request, owner, input)
    case '/memory': return memory(request, owner, input)
    case '/handoff': return handoff(request, owner, input, context.isCurrent)
    case '/yolo': return yolo(request, owner, input)
    case '/wake': {
      if (input.toLowerCase() !== 'status') throw new Error('语音唤醒需要 Desktop 监听器。可以用 /wake status 查询状态。')
      const status = await request<{ listening?: boolean; enabled?: boolean }>('wake.status', { profile: owner.profile, surface: 'gui', client_capture: true })
      if (typeof status?.listening !== 'boolean') throw new Error('无法读取语音唤醒状态。')
      return output(`语音唤醒：${status.listening ? '正在监听' : status.enabled ? '已启用，当前未监听' : '未监听'}。`)
    }
    default: throw new Error('当前命令未接入。')
  }
}
