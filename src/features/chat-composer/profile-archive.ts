import { currentHermesUser, isLoopbackOrigin } from '../../services/auth'
import { desktopBridge } from '../../services/desktop'
import { gatewayConfigFromEnv } from '../../services/gateway/client'
import type { CommandOutcome, ComposerContext } from './types'

const profileId = /^[a-z0-9][a-z0-9_-]{0,63}$/
const cancelled = '已取消 BOT 档案操作。'
const localOnly = '请在桌面版连接已登录的本机 Hermes，再执行 BOT 档案操作。'
const usage = '用法：/backup export [BOT 编号] 或 /backup import [新 BOT 编号]。'
const requestOptions: RequestInit = { credentials: 'include', mode: 'same-origin', cache: 'no-store', redirect: 'error' }

// The native import endpoint consumes an absolute path on the Hermes host.
// Recheck both the signed-in user and the Electron proxy target after any user interaction.
async function checkLocal(context: ComposerContext, expected?: string) {
  const bridge = desktopBridge()
  const { wsUrl, ticketPath } = gatewayConfigFromEnv()
  if (wsUrl || ticketPath || !bridge?.getApiOrigin || await bridge.localConnection?.() !== 'running') throw new Error(localOnly)
  const origin = await bridge.getApiOrigin()
  if (!isLoopbackOrigin(origin)) throw new Error(localOnly)
  let identity = ''
  await currentHermesUser({ onIdentity: user => { identity = JSON.stringify([origin, user.provider, user.userId]) } })
  if (!identity || (expected && expected !== identity) || await bridge.getApiOrigin() !== origin || context.isCurrent?.() === false) {
    throw new Error('连接、账号或会话已切换，请重新选择档案。')
  }
  return identity
}

async function archivePost(path: string, body: object) {
  const response = await fetch(path, {
    ...requestOptions, method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
  }).catch(() => { throw new Error('档案操作回执丢失，请先核对本机 BOT 列表或下载记录。') })
  if (!response.ok) throw new Error('档案操作失败（HTTP ' + response.status + '），请核对权限、档案内容和 BOT 名称是否冲突。')
  return response
}

async function download(context: ComposerContext, identity: string, profile: string): Promise<CommandOutcome> {
  if (!globalThis.confirm?.('导出本机 BOT「' + profile + '」？档案可能包含密钥、会话和私人记忆，请妥善保存。')) throw new Error(cancelled)
  await checkLocal(context, identity)
  const response = await archivePost('/api/profiles/' + encodeURIComponent(profile) + '/export/download', {})
  if (response.headers.get('content-type')?.split(';')[0] !== 'application/gzip') throw new Error('Hermes 返回的档案格式无效。')
  const archive = await response.blob()
  if (!archive.size) throw new Error('Hermes 返回的档案为空。')
  await checkLocal(context, identity)
  const link = document.createElement('a')
  link.href = URL.createObjectURL(archive)
  link.download = profile + '.tar.gz'
  try { link.click() }
  finally { setTimeout(() => URL.revokeObjectURL(link.href), 60_000) }
  return { kind: 'output', text: '已发起 ' + profile + ' 的档案下载，请在下载列表核对结果。' }
}

function selectArchive(names: string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    const dialog = document.createElement('dialog')
    dialog.className = 'sm-dialog sm-native'
    dialog.setAttribute('aria-label', '选择 BOT 档案')
    const title = document.createElement('h2')
    title.textContent = '选择要导入的 BOT 档案'
    const list = document.createElement('select')
    list.className = 'hl-select-trigger'
    list.setAttribute('aria-label', 'BOT 档案')
    list.add(new Option('选择要导入的档案', ''))
    for (const name of names) list.add(new Option(name, name))
    const cancel = document.createElement('button')
    cancel.className = 'ghost-action'
    cancel.textContent = '取消'
    const choose = document.createElement('button')
    choose.className = 'primary-action'
    choose.textContent = '下一步'
    choose.disabled = true
    list.onchange = () => { choose.disabled = !names.includes(list.value) }
    cancel.onclick = () => dialog.close()
    choose.onclick = () => dialog.close(list.value)
    dialog.onclose = () => {
      dialog.remove()
      if (names.includes(dialog.returnValue)) resolve(dialog.returnValue)
      else reject(new Error(cancelled))
    }
    const field = document.createElement('label')
    field.className = 'sm-title-field'
    field.append(list)
    const footer = document.createElement('footer')
    footer.append(cancel, choose)
    dialog.append(title, field, footer)
    document.body.append(dialog)
    try { dialog.showModal() }
    catch { dialog.remove(); reject(new Error('当前窗口无法选择档案。')) }
  })
}

async function restore(context: ComposerContext, identity: string, name: string): Promise<CommandOutcome> {
  // /api/fs/list follows a profile's SSH workspace, while /api/profiles/import always reads the host.
  const query = new URLSearchParams({ profile: context.profile })
  const config = await fetch('/api/config?' + query, requestOptions)
  if (!config.ok || (await config.json())?.terminal?.backend !== 'local') throw new Error('请切换到终端设置为本机的 BOT 再选择档案。')
  const folder = await desktopBridge()?.pickFolder()
  if (!folder?.native || !folder.path) throw new Error(cancelled)
  await checkLocal(context, identity)
  query.set('path', folder.path)
  const listing = await fetch('/api/fs/list?' + query, requestOptions)
  if (!listing.ok) throw new Error('读取目录失败，请检查所选目录的访问权限。')
  const data = await listing.json() as { entries: { name: string; isDirectory: boolean }[]; error?: string }
  if (data?.error || !Array.isArray(data?.entries)) throw new Error('无法读取所选的本机目录。')
  const names = data.entries.filter(entry => entry?.isDirectory === false && typeof entry.name === 'string'
    && /^[^/\\\x00-\x1f]+(?:\.tar\.gz|\.tgz)$/i.test(entry.name)).map(entry => entry.name)
  if (!names.length) throw new Error('所选目录没有可选的 .tar.gz 或 .tgz 档案。')
  await checkLocal(context, identity)
  const file = await selectArchive(names)
  const separator = folder.path.includes('\\') ? '\\' : '/'
  const archive = folder.path.replace(/[/\\]+$/, '') + separator + file
  const target = name ? '新 BOT「' + name + '」' : '以档案中的名称创建新 BOT'
  if (!globalThis.confirm?.('从本机档案「' + archive + '」导入并' + (name ? '创建' : '') + target + '？档案可包含脚本、密钥和会话，请只导入可信来源。')) throw new Error(cancelled)
  await checkLocal(context, identity)
  const response = await archivePost('/api/profiles/import', { archive, name: name || null })
  const result = await response.json().catch(() => null)
  if (result?.ok !== true || typeof result.name !== 'string' || !profileId.test(result.name) || (name && result.name !== name)) {
    throw new Error('导入结果不明确，请先刷新 BOT 列表核对。')
  }
  return { kind: 'output', text: '已导入 BOT「' + result.name + '」。请刷新 BOT 列表查看。' }
}

export async function runProfileArchive(context: ComposerContext, arg: string): Promise<CommandOutcome> {
  const [action, name = '', ...extra] = arg.trim().toLowerCase().split(/\s+/)
  if (!['export', 'import'].includes(action) || extra.length || (name && !profileId.test(name)) || !profileId.test(context.profile)) throw new Error(usage)
  if (action === 'import' && name === 'default') throw new Error('导入需要使用新的 BOT 编号，请填写 /backup import <新编号>。')
  const identity = await checkLocal(context)
  return action === 'export' ? download(context, identity, name || context.profile) : restore(context, identity, name)
}
