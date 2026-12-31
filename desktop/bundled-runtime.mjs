// Consume the native launchers produced by Hermes scripts/bundles/stage.py.
// No interpreter, source checkout or shell profile is needed on the user's PC.
import { createHash, randomUUID } from 'node:crypto'
import { accessSync, constants, lstatSync, readFileSync, realpathSync, statSync } from 'node:fs'
import { copyFile, cp, mkdir, mkdtemp, readdir, rename, rm, writeFile } from 'node:fs/promises'
import { delimiter, isAbsolute, join, relative, sep, win32 } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { Worker } from 'node:worker_threads'

const markerName = '.daydayos-managed.json'
const readJson = path => JSON.parse(readFileSync(path, 'utf8'))
const stat = path => lstatSync(path, { throwIfNoEntry: false })

export function readPayload(resources, lock, { platform = process.platform, arch = process.arch } = {}) {
  if (!isAbsolute(resources)) throw new Error('Missing desktop resources')
  const root = realpathSync(join(resources, 'agent-payload'))
  const stamp = readJson(join(resources, 'daydayos-runtime.json'))
  const manifestBytes = readFileSync(join(root, 'manifest.json'))
  const manifest = JSON.parse(manifestBytes.toString('utf8'))
  if (lock?.schema !== 1 || !/^[0-9a-f]{40}$/.test(lock.commit) || !lock.version ||
      stamp.schema !== 1 || stamp.commit !== lock.commit || stamp.version !== lock.version || stamp.platform !== platform ||
      stamp.arch !== arch || manifest.schema !== 1 || manifest.ref !== lock.commit || manifest.target !== `${platform}-${arch}` ||
      !/^[0-9a-f]{64}$/.test(stamp.treeSha256) ||
      stamp.manifestSha256 !== createHash('sha256').update(manifestBytes).digest('hex') ||
      !isDeepStrictEqual(stamp.runtime, manifest.runtime)) throw new Error('Incompatible desktop runtime')

  const entry = (name, directory = false) => {
    if (!name || isAbsolute(name) || name.split(/[\\/]/).includes('..')) throw new Error('Invalid runtime path')
    const path = join(root, name)
    const rel = relative(root, realpathSync(path))
    if (!rel || rel === '..' || rel.startsWith('..' + sep) || isAbsolute(rel) ||
        !(directory ? statSync(path).isDirectory() : statSync(path).isFile())) throw new Error('Invalid runtime entry')
    return path
  }
  const runtime = manifest.runtime
  const command = entry(runtime.commands.hermes)
  const python = entry(runtime.storePython)
  if (platform !== 'win32') {
    accessSync(command, constants.X_OK)
    accessSync(python, constants.X_OK)
  }
  entry(runtime.sitePackages, true)
  const tools = entry(runtime.toolsDir, true)
  const repo = entry(runtime.repoDir, true)
  const script = platform === 'win32' ? 'install.ps1' : 'install.sh'
  const installer = entry(script)
  if (createHash('sha256').update(readFileSync(installer)).digest('hex') !== lock.installers?.[script]) {
    throw new Error('Invalid Hermes configuration installer')
  }
  entry(join(runtime.repoDir, 'cli-config.yaml.example'))
  entry(join(runtime.repoDir, '.env.example'))
  const install = readJson(join(repo, 'install-stamp.json'))
  if (install.payload !== 'bundled' || install.distribution !== 'desktop-app' ||
      install.commit !== lock.commit || install.version !== lock.version ||
      !isDeepStrictEqual(install.runtime, runtime)) throw new Error('Unsealed desktop runtime')
  const webapp = join(repo, 'apps', 'desktop', 'dist-webapp')
  if (!statSync(join(webapp, 'index.html')).isFile() || stat(join(webapp, '.hermes-stale'))) {
    throw new Error('Incomplete Webapp')
  }
  return { command, tools, webapp, repo, stamp, manifest, installer }
}

function copiedFingerprint(root, signal) {
  signal?.throwIfAborted()
  const worker = new Worker(new URL('./bundled-fingerprint.mjs', import.meta.url), {
    execArgv: [],
    workerData: { type: 'daydayos-runtime-fingerprint', root },
  })
  return new Promise((resolve, reject) => {
    let digest, error
    const cancel = () => { void worker.terminate() }
    signal?.addEventListener('abort', cancel, { once: true })
    worker.once('message', value => { digest = value })
    worker.once('error', reason => { error = reason })
    worker.once('exit', code => {
      signal?.removeEventListener('abort', cancel)
      if (error || signal?.aborted || code || !digest) reject(error || new Error('Runtime verification stopped'))
      else resolve(digest)
    })
  })
}

// An AppImage's temporary mount disappears on quit. A detached gateway may
// outlive it, so publish a verified copy once per build, retaining older ones
// which may still be serving other windows or accounts.
async function stableAppImage(resources, cache, lock, stamp, signal) {
  const target = join(cache, stamp.treeSha256)
  const readCopy = () => {
    if (!stat(target)?.isDirectory()) throw new Error('Missing runtime copy')
    const copy = readPayload(target, lock)
    if (!isDeepStrictEqual(copy.stamp, stamp)) throw new Error('Mismatched runtime copy')
    return copy
  }
  if (stat(target)) return readCopy()
  await mkdir(cache, { recursive: true, mode: 0o700 })
  const temp = await mkdtemp(join(cache, '.staging-'))
  try {
    const tree = join(temp, 'agent-payload')
    await cp(join(resources, 'agent-payload'), tree, {
      recursive: true, verbatimSymlinks: true, errorOnExist: true, force: false,
      filter: () => { signal?.throwIfAborted(); return true },
    })
    if (await copiedFingerprint(tree, signal) !== stamp.treeSha256) throw new Error('Incomplete runtime copy')
    await copyFile(join(resources, 'daydayos-runtime.json'), join(temp, 'daydayos-runtime.json'))
    signal?.throwIfAborted()
    try { await rename(temp, target) }
    catch (error) {
      if (!['EEXIST', 'ENOTEMPTY'].includes(error.code)) throw error
    }
    return readCopy()
  } finally {
    await rm(temp, { recursive: true, force: true, maxRetries: 3 })
  }
}

export function createBundledRuntime(resources, home, lockFile, appImageCache) {
  // The welcome page and a remote workspace never have to inspect the local installation.
  let cached, copying
  const payload = () => cached ??= readPayload(resources, readJson(lockFile))
  async function ready(signal) {
    signal?.throwIfAborted()
    if (!appImageCache) return payload()
    const stamp = payload().stamp
    copying ??= stableAppImage(resources, appImageCache, readJson(lockFile), stamp, signal)
      .then(copy => { cached = copy; return copy })
      .catch(error => { copying = undefined; throw error })
    const copy = await copying
    signal?.throwIfAborted()
    return copy
  }
  const file = join(home, markerName)
  function owner() {
    const info = stat(file)
    if (!info) return
    if (!info.isFile() || info.size > 1024 || !stat(home)?.isDirectory()) throw new Error('Invalid local installation')
    const { schema, id, port } = readJson(file)
    if (schema !== 1 || !/^[0-9a-f-]{36}$/.test(id) || !Number.isInteger(port) || port < 1 || port > 65535) {
      throw new Error('Invalid local installation')
    }
    return { id, port }
  }

  // A marker can survive a restore, migration or accidental loss of config.yaml.
  // A partial official config stage may also leave empty folders and its
  // pristine .env example. Never let it run on actual user data.
  async function canResumeInitialization() {
    if (!owner()) return false
    const entries = await readdir(home, { withFileTypes: true })
    for (const entry of entries) {
      if (entry.name === markerName || (entry.isDirectory() && ['cache', 'logs'].includes(entry.name))) continue
      const path = join(home, entry.name)
      if (entry.isDirectory() && ['cron', 'sessions', 'pairing', 'hooks', 'image_cache', 'audio_cache', 'memories', 'skills'].includes(entry.name)
          && !(await readdir(path)).length) continue
      if (entry.name === '.env' && entry.isFile() && stat(path).size < 1024 * 1024 &&
          readFileSync(path).equals(readFileSync(join(payload().repo, '.env.example')))) continue
      return false
    }
    return true
  }

  async function initialize(port, previousId, execute, signal) {
    const { command, installer, repo } = await ready(signal)
    signal?.throwIfAborted()
    if (!previousId) {
      await mkdir(home, { mode: 0o700, recursive: true })
      if (!stat(home)?.isDirectory() || (await readdir(home)).length) throw new Error('Local folder changed')
      signal?.throwIfAborted()
      // Claim only an empty home, before even the first CLI invocation can create
      // caches. A stopped first run can then resume without treating those as a
      // foreign installation. This marker alone never completes onboarding.
      const record = { schema: 1, id: randomUUID(), port }
      await writeFile(file, JSON.stringify(record) + '\n', { mode: 0o600, flag: 'wx' })
      previousId = record.id
    }
    signal?.throwIfAborted()
    const record = owner()
    if (record?.id !== previousId || record.port !== port || !await canResumeInitialization() ||
        stat(join(home, 'config.yaml'))) {
      throw new Error('Local settings changed')
    }
    // Use the official installer ONLY for the fresh-home config stage. A
    // config-set-only first write lacks the upstream schema stamp on v1.1.2.
    const windows = process.platform === 'win32'
    const shell = windows ? win32.join(process.env.SystemRoot || 'C:\\Windows', 'System32/WindowsPowerShell/v1.0/powershell.exe') : '/bin/bash'
    const args = windows
      ? ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'RemoteSigned', '-File', installer,
        '-Stage', 'config', '-NonInteractive', '-Json', '-InstallDir', repo, '-HermesHome', home]
      : [installer, '--stage', 'config', '--non-interactive', '--json', '--dir', repo, '--hermes-home', home]
    const result = await execute(shell, args, { timeout: 60000, signal, configStage: true })
    const frame = result.code === 0 && JSON.parse(result.stdout.trim().split(/\r?\n/).at(-1))
    if (!frame?.ok || frame.stage !== 'config' || frame.skipped !== false ||
        !stat(join(home, 'config.yaml'))?.isFile() ||
        !readFileSync(join(home, 'config.yaml')).equals(readFileSync(join(repo, 'cli-config.yaml.example')))) {
      throw new Error('Hermes configuration initialization failed')
    }
    signal?.throwIfAborted()
    // Keep Web access disabled until the packaged plugin is in place.
    const configured = await execute(command, ['-p', 'default', 'config', 'set', 'webapp.port', String(port)],
      { timeout: 90000, signal })
    if (configured.code !== 0 || !stat(join(home, 'config.yaml'))?.isFile()) throw new Error('Local settings unavailable')
  }

  function environment() {
    const { tools, webapp } = payload()
    const env = { ...process.env }
    const inheritedPaths = new Set([
      'PYTHONPATH', 'PYTHONHOME', 'PYTHONPYCACHEPREFIX', 'VIRTUAL_ENV', 'BASH_ENV', 'ENV',
      'HERMES_PYTHON', 'HERMES_PYTHON_SRC_ROOT', 'HERMES_INSTALL_DIR', 'HERMES_INSTALL_STATE_DIR',
      'HERMES_DESKTOP_HERMES', 'HERMES_WEB_DIST', 'HERMES_WEBAPP_DIST', 'HERMES_RUNTIME_DIR',
      'HERMES_BUNDLED_PLUGINS', 'HERMES_BUNDLED_SKILLS', 'HERMES_BUNDLED_LOCALES', 'HERMES_TUI_DIR',
      'HERMES_GOOGLE_DESKTOP_CONFIG_URL',
    ])
    for (const key of Object.keys(env)) {
      if (inheritedPaths.has(key.toUpperCase())) delete env[key]
      if (/^GOOGLE_OAUTH_CLIENT_SECRET$/i.test(key) && !process.env.GOOGLE_OAUTH_CLIENT_ID?.trim()) delete env[key]
    }
    // The POSIX launcher uses /usr/bin/env bash. Resolve system tools before any
    // inherited shell PATH without sourcing the user's startup scripts.
    if (process.platform !== 'win32') {
      env.PATH = ['/usr/bin', '/bin', '/usr/sbin', '/sbin', env.PATH].filter(Boolean).join(delimiter)
      env.PYTHONPYCACHEPREFIX = join(home, 'cache', 'python')
    } else {
      // The Windows launcher reads the payload's precompiled bytecode in place.
      env.PYTHONDONTWRITEBYTECODE = '1'
    }
    return {
      ...env, HERMES_HOME: home, HERMES_RUNTIME_DIR: tools, HERMES_WEBAPP_DIST: webapp,
      HERMES_DISABLE_LAZY_INSTALLS: '1', PYTHONNOUSERSITE: '1', PYTHONUTF8: '1',
      // Disable the Google plugin's automatic Nous Desktop OAuth credentials.
      // A caller's own Google client pair and Gemini API keys remain available.
      HERMES_GOOGLE_DESKTOP_CONFIG_URL: 'off',
    }
  }

  return { home, owner, payload, ready, initialize, canResumeInitialization, environment, uses: command => cached?.command === command }
}
