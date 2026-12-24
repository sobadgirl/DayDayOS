const api = window.hermesConnection
const element = id => document.getElementById(id)
let local
let stages = []
let logLines = []
let elapsedTimer
let startedAt = 0

function formatElapsed(ms) {
  const sec = Math.max(0, Math.floor(ms / 1000))
  const m = String(Math.floor(sec / 60)).padStart(2, '0')
  const s = String(sec % 60).padStart(2, '0')
  return `${m}:${s}`
}

function startElapsed() {
  clearInterval(elapsedTimer)
  startedAt = Date.now()
  element('setup-elapsed').textContent = '00:00'
  elapsedTimer = setInterval(() => {
    element('setup-elapsed').textContent = formatElapsed(Date.now() - startedAt)
  }, 1000)
}

function stopElapsed() {
  clearInterval(elapsedTimer)
  elapsedTimer = undefined
}

function updateProgressBar() {
  const total = stages.length || 1
  const done = stages.filter(s => s.status === 'done').length
  const runningIndex = stages.findIndex(s => s.status === 'running')
  const pct = Math.min(100, Math.round(((done + (runningIndex >= 0 ? 0.35 : 0)) / total) * 100))
  const fill = element('setup-progress-fill')
  fill.style.width = `${pct}%`
  const current = runningIndex >= 0 ? stages[runningIndex] : null
  element('setup-progress-label').textContent = current
    ? `步骤 ${runningIndex + 1}/${total}：${current.title}（${pct}%）`
    : done === total && total > 0
      ? `已完成 ${total}/${total}（100%）`
      : `已完成 ${done}/${total}`
}

function busy(on) {
  element('local').disabled = on || !local || (!local.installed && !local.canInstall)
  element('remote').disabled = on
  element('url').disabled = on
}

function showPage(name) {
  element('connect-view').hidden = name !== 'connect'
  element('setup-view').hidden = name !== 'setup'
}

function renderStages() {
  const list = element('setup-steps')
  list.replaceChildren()
  stages.forEach((stage, index) => {
    const li = document.createElement('li')
    li.className = 'step'
    li.dataset.status = stage.status || 'pending'
    const dot = document.createElement('span')
    dot.className = 'step-dot'
    dot.textContent = stage.status === 'done' ? '✓' : stage.status === 'error' ? '✕' : String(index + 1)
    const title = document.createElement('span')
    title.className = 'step-title'
    title.textContent = stage.title
    li.append(dot, title)
    list.append(li)
  })
  updateProgressBar()
}

function appendLog(line) {
  logLines.push(line)
  if (logLines.length > 400) logLines = logLines.slice(-400)
  const box = element('setup-log')
  box.textContent = logLines.join('\n')
  box.scrollTop = box.scrollHeight
  element('setup-live-text').textContent = line
}

function friendlyError(text) {
  if (!text) return ''
  if (/Failed to connect to 127\.0\.0\.1|proxy|Empty reply from server|Could not resolve host|TLS|timed out/i.test(text)) {
    return `${text}\n\n提示：当前访问 GitHub 或本地代理失败，请确认本机代理软件已开启且网络畅通后，点击「重试安装」。`
  }
  return text
}

function setSetupState(mode, errorText = '') {
  const title = element('setup-title')
  const subtitle = element('setup-subtitle')
  const hint = element('setup-hint')
  const back = element('setup-back')
  const retry = element('setup-retry')
  const launch = element('setup-launch')
  const fill = element('setup-progress-fill')
  const dot = element('setup-live-dot')
  element('setup-error').textContent = friendlyError(errorText)
  fill.classList.remove('done', 'error')
  dot.classList.remove('idle', 'error')
  if (mode === 'running') {
    title.textContent = '正在安装 DayDayOS 环境'
    subtitle.textContent = `安装目录：${local?.home ?? ''}（首次下载可能需要几分钟，请勿关闭窗口）`
    hint.textContent = '安装进行中…'
    back.hidden = true
    retry.hidden = true
    launch.hidden = true
    startElapsed()
  } else if (mode === 'done') {
    stopElapsed()
    fill.classList.add('done')
    fill.style.width = '100%'
    dot.classList.add('idle')
    element('setup-live-text').textContent = '全部步骤已完成'
    title.textContent = '环境已就绪'
    subtitle.textContent = 'Hermes 与 DayDayOS 插件已安装并启用，现在可以启动进入工作台。'
    hint.textContent = '全部步骤已完成'
    back.hidden = false
    retry.hidden = true
    launch.hidden = false
  } else if (mode === 'error') {
    stopElapsed()
    fill.classList.add('error')
    dot.classList.add('error')
    title.textContent = '安装遇到问题'
    subtitle.textContent = '请查看右侧错误提示与安装日志，修复后可点击重试。'
    hint.textContent = '安装未完成'
    back.hidden = false
    retry.hidden = false
    launch.hidden = true
  }
}

async function runSetupInstall() {
  showPage('setup')
  stages = []
  logLines = []
  renderStages()
  element('setup-log').textContent = ''
  setSetupState('running')
  const result = await api.install()
  if (result?.error) {
    setSetupState('error', result.error)
    return
  }
  await refresh()
  setSetupState('done')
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
      ? `本机没有安装 Hermes。安装会下载官方安装脚本，装到 ${local.home}，并自动启用 DayDayOS 插件。`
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

api.onProgress(payload => {
  if (typeof payload === 'string') {
    if (element('setup-view').hidden) {
      element('progress').textContent = payload
    } else {
      appendLog(payload)
    }
    return
  }
  if (!payload || typeof payload !== 'object') return
  if (payload.type === 'stages' && Array.isArray(payload.stages)) {
    stages = payload.stages.map(s => ({ ...s }))
    renderStages()
  } else if (payload.type === 'stage') {
    const target = stages.find(s => s.id === payload.id)
    if (target) target.status = payload.status
    renderStages()
    if (payload.status === 'error' && payload.error) {
      appendLog(`✗ ${payload.error}`)
    }
  } else if (payload.type === 'log' && payload.line) {
    appendLog(payload.line)
  } else if (payload.type === 'live' && payload.line) {
    element('setup-live-text').textContent = payload.line
  }
})

element('local').addEventListener('click', () => {
  if (local.installed) {
    void attempt(() => api.local())
    return
  }
  void runSetupInstall()
})

element('setup-retry').addEventListener('click', () => { void runSetupInstall() })
element('setup-back').addEventListener('click', () => { showPage('connect'); void refresh() })
element('setup-launch').addEventListener('click', () => {
  element('setup-launch').disabled = true
  element('setup-hint').textContent = '正在启动 Hermes 并进入 DayDayOS…'
  void api.local().then(result => {
    if (result?.error) {
      element('setup-launch').disabled = false
      setSetupState('error', result.error)
    }
  })
})
element('setup-copy-log').addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(logLines.join('\n'))
    element('setup-copy-log').textContent = '已复制'
    setTimeout(() => { element('setup-copy-log').textContent = '复制日志' }, 1500)
  } catch { /* ignore clipboard failure */ }
})

element('remote').addEventListener('click', () => attempt(() => api.remote(element('url').value)))
element('url').addEventListener('keydown', event => { if (event.key === 'Enter') element('remote').click() })
refresh().catch(error => { element('error').textContent = String(error.message ?? error) })