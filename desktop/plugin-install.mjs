// Used by explicit plugin upgrades only. Never visit any other profile.
import { cp, lstat, mkdir, mkdtemp, readFile, readdir, rename, rm, rmdir } from 'node:fs/promises'
import { join } from 'node:path'

async function stat(path) {
  try { return await lstat(path) }
  catch (error) { if (error.code !== 'ENOENT') throw error }
}

export async function legacySkillSync(plugin) {
  const file = join(plugin, 'dashboard', 'plugin_api.py')
  if (!(await stat(file))?.isFile()) return false
  const code = await readFile(file, 'utf8')
  return /^(?:_initial_seed_thread\s*=\s*)?_start_initial_profile_seed\(\)\s*$/m.test(code)
}

export async function installMainPlugin(home, source, { signal, legacyOnly = false, canSwitch } = {}) {
  const plugins = join(home, 'plugins')
  const target = join(plugins, 'daydayos')
  const storage = join(home, 'backups')
  for (const folder of [home, plugins, storage]) {
    if (!await stat(folder)) await mkdir(folder, { mode: 0o700 })
    if (!(await lstat(folder)).isDirectory()) throw new Error('无法确认本机插件目录，原文件已保留。')
  }
  const existing = await stat(target)
  if (existing && (!existing.isDirectory() || !(await stat(join(target, 'plugin.yaml')))?.isFile() ||
      !/^name:[ \t]*daydayos[ \t]*\r?$/m.test(await readFile(join(target, 'plugin.yaml'), 'utf8')))) {
    throw new Error('无法确认已有插件，原文件已保留。')
  }
  if (legacyOnly && (!existing || !await legacySkillSync(target))) throw new Error('插件已更改，请重新检查。')
  const dir = await mkdtemp(join(storage, 'daydayos-plugin-'))
  const staged = join(dir, 'next')
  const backup = join(dir, 'original')
  const copy = { recursive: true, verbatimSymlinks: true, force: false, errorOnExist: true }
  try {
    const oldSkills = existing && await stat(join(target, 'skills'))
    await cp(source, staged, { ...copy, filter: file => {
      signal?.throwIfAborted()
      return !oldSkills || file !== join(source, 'skills')
    } })
    if (existing) {
      // Keep the user's skills (including local edits and removals), and any
      // extra top-level data. Never copy through a symlink into another profile.
      for (const name of await readdir(target)) {
        signal?.throwIfAborted()
        if (name === '__pycache__' || await stat(join(staged, name))) continue
        await cp(join(target, name), join(staged, name), copy)
      }
    }
    if (!(await stat(join(staged, 'dashboard', 'app', 'index.html')))?.isFile() ||
        !(await stat(join(staged, 'dashboard', 'plugin_api.py')))?.isFile() || await legacySkillSync(staged)) {
      throw new Error('插件安装文件不完整。')
    }
    if (canSwitch && !await canSwitch()) throw new Error('工作台正在使用中。')
    signal?.throwIfAborted()
    const latest = await stat(target)
    if (existing?.ino !== latest?.ino || existing?.dev !== latest?.dev ||
        existing?.mtimeMs !== latest?.mtimeMs) throw new Error('插件已更改，请重新检查。')
    if (existing) await rename(target, backup)
    try {
      if (await stat(target)) throw new Error('插件已更改，请重新检查。')
      await rename(staged, target)
    } catch (error) {
      if (existing && !await stat(target)) await rename(backup, target)
      throw error
    }
    return existing ? backup : undefined
  } finally {
    // Only the newly staged files are disposable. Never delete an original.
    await rm(staged, { recursive: true, force: true, maxRetries: 3 }).catch(() => {})
    if (!await stat(backup)) await rmdir(dir).catch(() => {})
  }
}
