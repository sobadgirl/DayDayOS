const api = window.hermesConnection
const element = id => document.getElementById(id)
let local

function busy(on) {
  element('local').disabled = on || !local || (!local.installed && !local.canInstall)
  element('remote').disabled = on
  element('url').disabled = on
}

async function attempt(action) {
  element('error').textContent = ''
  busy(true)
  try {
    const result = await action()
    if (result?.error) element('error').textContent = result.error
  } catch (error) { element('error').textContent = String(error.message ?? error) }
  element('progress').textContent = ''
  busy(false)
}

function describe() {
  const status = element('local-status'), button = element('local')
  if (!local.installed) {
    status.textContent = local.canInstall
      ? `本机没有安装 Hermes。安装会下载官方安装脚本，装到 ${local.home}，需要几分钟。`
      : '本机没有安装 Hermes。请按 Hermes 官方文档安装后重新打开应用。'
    button.textContent = '安装到本机'
  } else if (local.running) {
    status.textContent = `已安装，正在运行（${local.origin}）。`
    button.textContent = '连接本机'
  } else {
    status.textContent = '已安装，未启动。连接时在后台启动，退出本应用后继续运行。'
      + (local.webapp ? '' : ' 同时会开启 Hermes 的 Web 访问（config.yaml 中的 webapp.enabled）。')
    button.textContent = '启动并连接'
  }
}

async function refresh() {
  const state = await api.state()
  local = state.local
  describe()
  if (state.mode) element(`${state.mode}-card`).classList.add('last')
  if (state.remoteUrl && !element('url').value) element('url').value = state.remoteUrl
  busy(false)
}

api.onProgress(text => { element('progress').textContent = text })
element('local').addEventListener('click', () => attempt(async () => {
  if (local.installed) return api.local()
  const result = await api.install()
  if (!result?.error) await refresh()
  return result
}))
element('remote').addEventListener('click', () => attempt(() => api.remote(element('url').value)))
element('url').addEventListener('keydown', event => { if (event.key === 'Enter') element('remote').click() })
refresh().catch(error => { element('error').textContent = String(error.message ?? error) })
