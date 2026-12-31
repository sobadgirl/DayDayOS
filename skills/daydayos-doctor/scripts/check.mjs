// Standalone read-only inventory. No command execution, credentials, logs or network discovery.
import { accessSync, constants, lstatSync, readFileSync, readdirSync, realpathSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { delimiter, isAbsolute, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const usage = 'node check.mjs [--source DIR] [--client-only | --local] 或 node check.mjs --origin URL'
const missing = error => error?.code === 'ENOENT'

function kind(file) {
  try {
    const item = lstatSync(file)
    if (item.isSymbolicLink()) return 'link'
    return item.isDirectory() ? 'directory' : item.isFile() ? 'file' : 'other'
  } catch (error) {
    return missing(error) ? 'absent' : 'unknown'
  }
}

function children(dir) {
  try {
    return readdirSync(dir, { withFileTypes: true })
      .filter(entry => entry.isDirectory()).map(entry => entry.name)
  } catch (error) {
    return missing(error) ? [] : null
  }
}

function onPath(command) {
  const suffixes = process.platform === 'win32' ? ['.exe', '.cmd', '.bat', '.com'] : ['']
  return (process.env.PATH || '').split(delimiter).filter(isAbsolute).some(dir =>
    suffixes.some(suffix => {
      const file = join(dir, command + suffix)
      try {
        accessSync(file, constants.X_OK)
        return statSync(file).isFile()
      } catch { return false }
    }))
}

export function nodeSupported(version) {
  const [major, minor] = version.split('.').map(Number)
  return major > 22 || (major === 22 && minor >= 12)
}

export function desktopEntry(platform, arch) {
  const suffix = arch === 'arm64' ? '-arm64' : ''
  if (platform === 'darwin') return join('mac' + suffix, 'DayDayOS.app', 'Contents', 'MacOS', 'DayDayOS')
  if (platform === 'win32') return join('win' + suffix + '-unpacked', 'DayDayOS.exe')
  if (platform === 'linux') return join('linux' + suffix + '-unpacked', 'daydayos')
  return null
}

function built(dir) {
  const entry = desktopEntry(process.platform, process.arch)
  return entry ? kind(join(dir, 'desktop', 'release', entry)) : 'unsupported'
}

function sourceInfo(dir) {
  const file = join(dir, 'package.json')
  try {
    if (kind(file) !== 'file' || statSync(file).size > 262144) return { state: 'unrecognized' }
    const pkg = JSON.parse(readFileSync(file, 'utf8'))
    if (pkg.name !== 'daydayos') return { state: 'unrecognized' }
    // A matching layout is not a guarantee of trust or of successful compilation.
    const missingFiles = ['package-lock.json', 'desktop/package.json', 'desktop/package-lock.json',
      'scripts/desktop.mjs', 'scripts/plugin.mjs', 'plugin/plugin.yaml', 'plugin/__init__.py',
      'vendor/hermes-shared/package.json'].filter(name => kind(join(dir, name)) !== 'file')
    const commands = ['plugin', 'desktop'].every(key => pkg.scripts?.[key] === 'node scripts/' + key + '.mjs')
    return {
      state: !commands || missingFiles.length ? 'review' : 'recognized',
      commands, missingFiles, desktopExecutable: built(dir),
      connectionPage: kind(join(dir, 'desktop', 'connect.html')),
    }
  } catch { return { state: 'unreadable' } }
}

// Count installation targets without exposing profile names or directory paths.
function impact(home, root, source) {
  const profiles = join(root, 'profiles')
  const dirs = children(profiles)
  const skills = source ? children(join(source, 'plugin', 'skills')) : null
  // This doctor can also be pointed at a previous release. Do not report
  // non-destructive updates for an older installer just because it has the same name.
  let preserves = false
  if (source && kind(join(source, 'desktop', 'plugin-install.mjs')) === 'file') {
    try {
      const script = readFileSync(join(source, 'scripts', 'plugin.mjs'), 'utf8')
      preserves = script.includes('await installMainPlugin(') && !script.includes('rmSync(profileTarget')
    } catch { /* Retain the conservative impact estimate for unknown sources. */ }
  }
  const counts = items => {
    if (items === null) return null
    const result = { replace: 0, skipLinks: 0, unknown: 0, ...(preserves && { preserve: 0 }) }
    for (const target of items) {
      const type = kind(target)
      if (type === 'link') result.skipLinks++
      else if (type === 'unknown') result.unknown++
      else if (type !== 'absent') result[preserves ? 'preserve' : 'replace']++
    }
    return result
  }
  return {
    // Earlier releases also initialized other profiles on gateway startup.
    profileDirectories: dirs?.length ?? null,
    defaultPlugin: kind(join(root, 'plugins', 'daydayos')),
    profilePlugins: counts(dirs?.map(name => join(profiles, name, 'plugins', 'daydayos')) ?? null),
    agentSkills: counts(skills?.length ? skills.map(name => join(home, '.agents', 'skills', name)) : null),
    verifyParents: [root, join(root, 'plugins'), profiles, join(home, '.agents'), join(home, '.agents', 'skills'),
      ...(dirs ?? []).map(name => join(profiles, name, 'plugins'))]
      .some(dir => !['directory', 'absent'].includes(kind(dir))),
  }
}

export function inventory({ source, local = false } = {}) {
  const report = {
    platform: process.platform, arch: process.arch, node: process.versions.node,
    nodeSupported: nodeSupported(process.versions.node),
    onPath: { npm: onPath('npm'), git: onPath('git') },
    source: source ? sourceInfo(source) : { state: 'not_checked' },
  }
  if (process.platform === 'darwin') report.onPath.codesign = onPath('codesign')
  if (!local) return report
  report.onPath.hermes = onPath('hermes')
  const home = homedir()
  const configured = process.env.HERMES_HOME
  const windows = process.platform === 'win32'
  const root = configured || (windows
    ? join(process.env.LOCALAPPDATA || join(home, 'AppData', 'Local'), 'hermes')
    : join(home, '.hermes'))
  if (!isAbsolute(root)) return { ...report, local: { home: 'verify_relative_path' } }
  const plugin = join(root, 'plugins', 'daydayos')
  report.local = {
    home: configured ? 'environment' : windows ? 'windows_default' : 'default',
    verifyInstallerHome: windows && !configured,
    pluginManifest: kind(join(plugin, 'plugin.yaml')),
    pluginPage: kind(join(plugin, 'dashboard', 'app', 'index.html')),
    cachedDesktopExecutable: built(join(root, 'cache', 'daydayos')),
    installImpact: impact(home, root, report.source.state === 'recognized' ? source : null),
  }
  return report
}

// Only a single, explicit service origin. No discovery, query, userinfo, redirect or cookies.
export function parseOrigin(raw) {
  if (!/^https?:\/\/[^/?#@\\\s]+\/?$/i.test(raw)) throw Error()
  const url = new URL(raw)
  if (url.username || url.password || url.port === '0') throw Error()
  if (url.protocol === 'http:' && !['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)) throw Error()
  return url.origin
}

async function health(origin, plugin, request) {
  const path = plugin ? '/api/plugins/daydayos/health' : '/api/health'
  let response
  try {
    response = await request(origin + path, {
      credentials: 'omit', redirect: 'manual', signal: AbortSignal.timeout(4000),
      headers: { accept: 'application/json' },
    })
    const http = response.status
    if ([401, 403].includes(http)) return { state: 'auth_or_access', http }
    if ([502, 503, 504].includes(http)) return { state: 'transient', http }
    if (http >= 300 && http < 400) return { state: 'redirect', http }
    if ([404, 405].includes(http)) return { state: 'route_unavailable', http }
    if (!response.ok) return { state: 'http_error', http }
    if (!response.body) return { state: 'unexpected', http }
    let text = ''
    let size = 0
    const decoder = new TextDecoder()
    for await (const chunk of response.body) {
      size += chunk.byteLength
      if (size > 65536) return { state: 'unexpected', http }
      text += decoder.decode(chunk, { stream: true })
    }
    let body
    try { body = JSON.parse(text + decoder.decode()) } catch { return { state: 'unexpected', http } }
    if (body?.ok !== true || (plugin && body.plugin !== 'daydayos')) return { state: 'unexpected', http }
    const result = { state: 'ok', http }
    if (!plugin && typeof body.auth_required === 'boolean') result.authRequired = body.auth_required
    if (typeof body.version === 'string' && /^v?\d{1,4}\.\d{1,4}\.\d{1,4}$/.test(body.version)) result.version = body.version
    return result
  } catch (error) {
    return { state: error?.name === 'TimeoutError' ? 'timeout' : 'unreachable' }
  } finally {
    if (response?.body && !response.bodyUsed) await response.body.cancel().catch(() => {})
  }
}

export async function probe(raw, request = globalThis.fetch) {
  const origin = parseOrigin(raw)
  if (typeof request !== 'function') return { state: 'requires_fetch' }
  const backend = await health(origin, false, request)
  const plugin = ['ok', 'route_unavailable'].includes(backend.state)
    ? await health(origin, true, request) : { state: 'not_checked' }
  return { backend, plugin }
}

export async function check(args, request = globalThis.fetch) {
  args = [...args]
  const options = {}
  while (args.length) {
    const key = args.shift()
    if (key === '--client-only' && !options.clientOnly) options.clientOnly = true
    else if (key === '--local' && !options.local) options.local = true
    else if (['--origin', '--source'].includes(key) && !options[key.slice(2)] && args[0] && !args[0].startsWith('--')) {
      options[key.slice(2)] = args.shift()
    } else throw Error()
  }
  if (options.local && options.clientOnly) throw Error()
  // Service diagnostics must never enumerate profiles, home directories or local tools.
  // Older clients may also pass --client-only with --origin.
  if (options.origin) {
    if (options.source || options.local) throw Error()
    return { health: await probe(options.origin, request) }
  }
  if (options.source) options.source = resolve(options.source)
  return inventory(options)
}

function isMain() {
  try {
    return Boolean(process.argv[1]) && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))
  } catch { return false }
}

if (isMain()) {
  try {
    const report = await check(process.argv.slice(2))
    console.log(JSON.stringify(report, null, 2))
  } catch {
    console.error('无法完成检查，请核对参数、目录权限和地址。' + usage)
    process.exitCode = 2
  }
}
