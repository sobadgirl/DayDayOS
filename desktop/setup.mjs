// Only the local first-run window may request setup. Paths, commands, download
// URLs and the origin to connect to all come from the main process.
const version = 1
const blocked = { state: 'blocked', error: '暂时无法确认 Hermes 的安装状态，请重新检查。' }
const local = origin => /^http:\/\/127\.0\.0\.1:\d{1,5}$/.test(origin)

export function needsSetup(state, override) {
  return !override && !(Number.isInteger(state.onboardingCompletedVersion) && state.onboardingCompletedVersion >= version)
    && state.mode !== 'remote' && (!state.lastApi || local(state.lastApi))
}

export function registerSetup({ ipcMain, assertAppSender, saved, save, override, inspect, prepare, getTarget, selectTarget, cancelConnection }) {
  let pending, checked
  const active = () => needsSetup(saved(), override)
  const matches = (entry, event) => entry?.frame === event.senderFrame && entry?.target === getTarget()
  function run(event, install, approveUpgrade = false) {
    assertAppSender(event)
    if (!active()) return { state: 'skip' }
    if (pending) return matches(pending, event) && pending.install === install ? pending.task : blocked
    if (install && (!matches(checked, event) || !['missing', 'needsSetup'].includes(checked.state))) return blocked
    if (install && checked.upgrade && approveUpgrade !== true) return blocked
    checked = undefined
    const frame = event.senderFrame
    const controller = new AbortController()
    const entry = { frame, target: getTarget(), install, controller }
    const current = () => !controller.signal.aborted && !frame.isDestroyed() && event.sender.mainFrame === frame && active() && entry.target === getTarget()
    const report = update => {
      if (current()) event.sender.send('desktop:setup-progress', update)
    }
    pending = entry
    entry.task = Promise.resolve().then(async () => {
      if (!current()) return blocked
      const result = install ? await prepare(report, controller.signal) : await inspect(controller.signal)
      if (!current()) return blocked
      const { state, origin, error } = result
      if (state === 'blocked') return { state, step: result.step, error: error || blocked.error }
      // Older Desktop builds saved a local connection before the completion
      // marker existed. A matching port alone does not identify that data.
      if (state === 'missing' && (saved().lastApi || saved().mode === 'local' || saved().localRuntimeId)) {
        return { state: 'blocked', step: 'inspect', error: '没有找到上次使用的工作台。请先打开原来的工作台，再点「重新检查」。' }
      }
      if (!local(origin) || (saved().lastApi && origin !== saved().lastApi)) {
        return { state: 'blocked', step: 'inspect', error: '找到的 Hermes 地址与上次使用的地址不同。请确认上次使用的工作台已启动，再重新检查。' }
      }
      if (state === 'running' || state === 'stopped') selectTarget(origin)
      checked = { frame, target: getTarget(), state, upgrade: result.upgrade }
      return { state, origin, ...(result.upgrade ? { upgrade: true } : {}) }
    }).catch(() => blocked).finally(() => { pending = undefined })
    return entry.task
  }
  // Reading the launch marker does not inspect the machine, run a CLI or
  // select a target. The welcome screen owns the first local action.
  ipcMain.handle('desktop:setup-required', event => {
    assertAppSender(event)
    return active()
  })
  ipcMain.handle('desktop:setup-state', event => run(event, false))
  ipcMain.handle('desktop:setup-install', (event, approveUpgrade) => run(event, true, approveUpgrade))
  ipcMain.handle('desktop:setup-stop', async event => {
    assertAppSender(event)
    if (!active() || (pending && !matches(pending, event)) || (checked && !matches(checked, event))) return { ok: false }
    const entry = pending
    checked = undefined
    entry?.controller.abort()
    cancelConnection?.()
    if (entry) await entry.task
    return { ok: true }
  })
  ipcMain.handle('desktop:setup-complete', (event, origin) => {
    assertAppSender(event)
    if (!matches(checked, event) || !['running', 'stopped'].includes(checked.state) ||
        origin !== getTarget() || !local(origin) || pending || override) return { ok: false }
    // The renderer has verified the signed-in session, plugin, default BOT and
    // model. A lost acknowledgement may be retried without repeating setup.
    try {
      if (active()) save({ mode: 'local', lastApi: origin, onboardingCompletedVersion: version })
      const state = saved()
      return { ok: state.onboardingCompletedVersion === version && state.lastApi === origin }
    } catch { return { ok: false } }
  })
  return { active, busy: () => Boolean(pending), installing: () => Boolean(pending?.install) }
}
