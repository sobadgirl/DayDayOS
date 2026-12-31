// @vitest-environment node
import { access, cp, mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createLocalSetup, downloadInstaller } from '../desktop/hermes.mjs'

const folders: string[] = []
afterEach(async () => {
  for (const dir of folders.splice(0)) await rm(dir, { recursive: true, force: true })
})

const tag = 'd8778557d325ba4ad5c7da02ec9717c7e7b72e66'
const marker = 'private-output-do-not-report'
const origin = 'http://127.0.0.1:9120'
const json = (value: unknown) => ({ code: 0, stdout: JSON.stringify(value), stderr: marker })
const neverSet = (key: string) => ({ code: 1, stdout: '', stderr: `Config key not set: ${key}\n` })

async function fixture(platform = 'darwin') {
  const dir = await mkdtemp(join(tmpdir(), 'daydayos setup-'))
  folders.push(dir)
  const home = join(dir, 'home')
  const root = join(home, 'hermes-agent')
  const plugins = join(home, 'plugins')
  const target = join(plugins, 'daydayos')
  const source = join(dir, 'bundle')
  await mkdir(join(source, 'dashboard/app'), { recursive: true })
  for (const file of ['__init__.py', 'dashboard/manifest.json', 'dashboard/plugin_api.py', 'dashboard/app/index.html']) {
    await writeFile(join(source, file), file)
  }
  await writeFile(join(source, 'plugin.yaml'), 'name: daydayos\nversion: 0.4.0\n')
  await mkdir(home)
  const state = {
    command: join(home, 'bin', 'hermes'), running: false, owner: 'absent', active: false, disabled: false,
    seeded: false, pluginStatus: 401, corrupt: false, fail: '', foreign: false, appear: false, staleGateway: false,
    web: { enabled: false, port: 9120 as number | string, host: '127.0.0.1', public_url: '', isolate_listener: false },
  }
  const find = vi.fn(async () => state.command || null)
  const download = vi.fn(async () => Buffer.from('fake installer'))
  const request = vi.fn(async (url: string, options: RequestInit) => {
    expect(options).toMatchObject({ credentials: 'omit', redirect: 'error', cache: 'no-store' })
    if (url.endsWith('/api/plugins/daydayos/health')) {
      return Response.json({ ok: true, plugin: 'daydayos' }, { status: state.pluginStatus })
    }
    if (state.foreign) return new Response('busy', { status: 503 })
    if (state.running && state.web.enabled && !state.staleGateway) return Response.json({ ok: true })
    throw new TypeError('fetch failed', { cause: { code: 'ECONNREFUSED' } })
  })
  const changes: string[] = []
  const scripts: string[][] = []
  const execute = vi.fn(async (command: string, args: string[]) => {
    if (command.endsWith('\\System32\\WindowsPowerShell\\v1.0\\powershell.exe') || command === '/bin/bash') {
      const index = args.indexOf(platform === 'win32' ? '-Stage' : '--stage')
      const stage = args[index + 1]
      scripts.push(args)
      if (stage === state.fail) return { code: 1, stdout: marker, stderr: marker }
      if (stage === 'repository' || (stage === 'prerequisites' && state.appear)) {
        await mkdir(root)
        await writeFile(join(root, 'keep'), 'unchanged')
      }
      if (stage === 'complete') state.command = join(home, 'bin', 'hermes')
      return { ...json({}), stdout: `${marker}\n${JSON.stringify({ stage, ok: true, skipped: false })}\n${marker}\n` }
    }
    if (command !== state.command || args.slice(0, 2).join(' ') !== '-p default') throw new Error(marker)
    const action = args.slice(2).join(' ')
    if (action === state.fail) return { code: 1, stdout: marker, stderr: marker }
    switch (action) {
      case 'config get webapp --json': return json(state.web)
      case 'config get plugins.enabled --json':
        if (state.corrupt) return json('invalid')
        return state.active ? json(['mine', 'daydayos']) : neverSet('plugins.enabled')
      case 'config get plugins.disabled --json':
        return state.disabled ? json(['daydayos']) : neverSet('plugins.disabled')
      case 'config get plugins.entries.daydayos.settings.seeded --json':
        return state.seeded ? json(true) : neverSet('plugins.entries.daydayos.settings.seeded')
      case 'webapp --status':
        if (!state.web.enabled) return {
          code: state.running ? 0 : 1,
          stdout: `The Webapp is off. Set webapp.enabled: true in ${home}/config.yaml, then run hermes ${state.running ? 'gateway restart' : 'webapp'}.\n`,
        }
        if (state.staleGateway) return { code: 0, stdout: 'The gateway started before the Webapp was turned on. Restart it to serve the Webapp: hermes gateway restart\n' }
        return state.running ? { code: 0, stdout: `Serving at http://127.0.0.1:${Number(state.web.port)}\n` }
          : { code: 1, stdout: 'The gateway is not running. Run hermes webapp to start it.\n' }
      case 'gateway tickets --serve --json': return { ...json({ error: { code: state.owner } }), code: 5 }
      case 'plugins enable daydayos':
        await access(join(target, 'plugin.yaml'))
        changes.push(action)
        state.active = true
        return json({})
      case 'config set webapp.enabled true':
        changes.push(action)
        state.web.enabled = true
        return json({})
      default: throw new Error(marker)
    }
  })
  const report = vi.fn()
  const deps = { home, platform, source: () => source, find, execute, request, canInstall: async () => true, download }
  const setup = createLocalSetup(deps)
  return { ...setup, state, scripts, changes, find, execute, request, download, report, deps, source, home, root, target, plugins }
}

describe('本机新安装只交给核实过的官方安装流程', () => {
  it.each(['darwin', 'win32'])('%s 安装脚本校验失败时不执行，重定向、凭据和日志不进入安装流程', async platform => {
    const f = await fixture(platform)
    f.state.command = ''
    const installerRequest = vi.fn(async () => new Response(marker))
    const setup = createLocalSetup({ ...f.deps, download: (win: boolean) => downloadInstaller(win, installerRequest) })
    expect(await setup.inspect()).toMatchObject({ state: 'missing' })
    const result = await setup.prepare(f.report)
    expect(result.state).toBe('blocked')
    expect(installerRequest).toHaveBeenLastCalledWith(
      `https://raw.githubusercontent.com/NousResearch/hermes-agent/${tag}/scripts/install.${platform === 'win32' ? 'ps1' : 'sh'}`,
      expect.objectContaining({ credentials: 'omit', redirect: 'error' }),
    )
    expect(f.execute).not.toHaveBeenCalled()
    expect(JSON.stringify([result, f.report.mock.calls])).not.toContain(marker)
  })

  it.each(['darwin', 'win32'])('%s 全新电脑先只读，再经用户确认，固定版本和安装步骤，保留已安装源码', async platform => {
    const f = await fixture(platform)
    f.state.command = ''
    expect(await f.prepare(f.report)).toMatchObject({ state: 'blocked' })
    expect(await f.inspect()).toEqual({ state: 'missing', origin })
    expect(await readdir(f.home)).toEqual([])
    expect(f.execute).not.toHaveBeenCalled()
    expect(f.download).not.toHaveBeenCalled()
    const results = await Promise.all([f.prepare(f.report), f.prepare(f.report)])
    expect(results).toEqual([{ state: 'stopped', origin }, { state: 'stopped', origin }])
    const win = platform === 'win32'
    expect(f.download).toHaveBeenCalledTimes(1)
    expect(f.download).toHaveBeenCalledWith(win, undefined, undefined)
    expect(f.scripts.map(args => args[args.indexOf(win ? '-Stage' : '--stage') + 1]))
      .toEqual(['prerequisites', 'repository', 'venv', 'python-deps', 'config', 'products', 'complete'])
    for (const args of f.scripts) {
      expect(args).toEqual(expect.arrayContaining([tag, f.root, f.home, win ? '-NonInteractive' : '--non-interactive']))
      expect(args.join(' ')).not.toMatch(/install-gateway-service|IncludeDesktop|--include-desktop|Bypass/i)
    }
    expect(f.changes).toEqual(['plugins enable daydayos', 'config set webapp.enabled true'])
    expect(await readFile(join(f.root, 'keep'), 'utf8')).toBe('unchanged')
    expect(await readFile(join(f.target, 'dashboard/app/index.html'), 'utf8')).toBe('dashboard/app/index.html')
    const events = f.report.mock.calls.map(([event]) => event)
    expect(events.filter(e => e.type === 'stage').map(e => [e.id, e.status])).toEqual([
      ['inspect', 'done'], ['runtime', 'running'], ['runtime', 'done'], ['plugin', 'running'], ['plugin', 'done'], ['connect', 'running'],
    ])
    expect(JSON.stringify(events)).not.toContain(marker)
    expect(JSON.stringify(events)).not.toContain(f.home)
    await expect(access(f.scripts[0][win ? f.scripts[0].indexOf('-File') + 1 : 0])).rejects.toThrow()
  })

  it.each(['existing', 'foreign', 'unsafe', 'broken-link'])('没有可用命令，%s 仍不能假定是干净新机', async reason => {
    const f = await fixture()
    f.state.command = ''
    if (reason === 'existing') await mkdir(f.root)
    if (reason === 'foreign') f.state.foreign = true
    if (reason === 'broken-link') await symlink(join(f.home, 'absent'), f.root, 'junction')
    const setup = reason === 'unsafe' ? createLocalSetup({ ...f.deps, canInstall: async () => false }) : f
    expect(await setup.inspect()).toMatchObject({ state: 'blocked' })
    expect(await setup.prepare(f.report)).toMatchObject({ state: 'blocked' })
    expect(f.download).not.toHaveBeenCalled()
    expect(f.execute).not.toHaveBeenCalled()
  })

  it.each(['before', 'after', 'partial'])('发现已有目录或安装中断时，不替换、清空或再次调用源码安装阶段 (%s)', async when => {
    const f = await fixture()
    f.state.command = ''
    expect(await f.inspect()).toMatchObject({ state: 'missing' })
    if (when === 'before') {
      await mkdir(f.root)
      await writeFile(join(f.root, 'keep'), 'unchanged')
    } else if (when === 'after') f.state.appear = true
    else f.state.fail = 'python-deps'
    const result = await f.prepare(f.report)
    expect(result).toMatchObject({ state: 'blocked' })
    expect(JSON.stringify([result, f.report.mock.calls])).not.toContain(marker)
    expect(await f.inspect()).toMatchObject({ state: 'blocked' })
    expect(await readFile(join(f.root, 'keep'), 'utf8')).toBe('unchanged')
    expect(f.scripts.filter(args => args.includes('repository'))).toHaveLength(when === 'partial' ? 1 : 0)
  })
})

describe('已有 Hermes 的本机准备', () => {
  it.each([false, true])('沿用已有端口和启用的插件，没有任何写入或重启，running=%s', async running => {
    const f = await fixture()
    await cp(f.source, f.target, { recursive: true })
    f.state.active = f.state.web.enabled = true
    f.state.web.port = '19233'
    f.state.web.host = 'localhost'
    f.state.running = running
    expect(await f.inspect()).toEqual({ state: running ? 'running' : 'stopped', origin: 'http://127.0.0.1:19233' })
    expect(f.changes).toEqual([])
    expect(await f.prepare(f.report)).toMatchObject({ state: 'blocked' })
    expect(f.download).not.toHaveBeenCalled()
  })

  it('只安装默认环境的组件并启用本机连接，保留其他 profile 和已有配置', async () => {
    const f = await fixture()
    const sibling = join(f.home, 'profiles', 'other')
    await mkdir(sibling, { recursive: true })
    f.state.web.port = 23450
    expect(await f.inspect()).toEqual({ state: 'needsSetup', origin: 'http://127.0.0.1:23450' })
    expect(f.changes).toEqual([])
    expect(await readdir(f.home)).toEqual(['profiles'])
    expect(await f.prepare(f.report)).toEqual({ state: 'stopped', origin: 'http://127.0.0.1:23450' })
    expect(await readdir(sibling)).toEqual([])
    expect(f.changes).toEqual(['plugins enable daydayos', 'config set webapp.enabled true'])
    expect(f.execute.mock.calls.every(([,args]) => args.slice(0, 2).join(' ') === '-p default')).toBe(true)
    expect(f.scripts).toEqual([])
  })

  it('旧服务尚未加载本机连接时明确提示保存工作，重新检查既不重启也不重复写入', async () => {
    const f = await fixture()
    f.state.running = f.state.staleGateway = true
    expect(await f.inspect()).toMatchObject({ state: 'needsSetup' })
    const result = await f.prepare(f.report)
    expect(result).toMatchObject({ state: 'blocked', error: expect.stringContaining('保存工作') })
    expect(await f.inspect()).toEqual(result)
    expect(f.changes).toEqual(['plugins enable daydayos', 'config set webapp.enabled true'])
    f.state.staleGateway = false
    expect(await f.inspect()).toEqual({ state: 'running', origin })
    expect(f.execute.mock.calls.some(([, args]) => /restart|ensure|--no-open/.test(args.join(' ')))).toBe(false)
  })

  it('遇到不可信安装包中的链接时不发布残缺组件', async () => {
    const f = await fixture()
    await symlink(f.home, join(f.source, 'other'), 'junction')
    expect(await f.inspect()).toMatchObject({ state: 'needsSetup' })
    expect(await f.prepare(f.report)).toMatchObject({ state: 'blocked' })
    expect(await readdir(f.plugins)).toEqual([])
    expect(f.changes).toEqual([])
  })

  it.each(['public', 'isolation', 'occupied', 'invalid-port', 'nonloopback', 'owner', 'broken-config', 'disabled', 'removed', 'bad-read'])
  ('%s 无法确认可安全准备时拒绝写入', async mode => {
    const f = await fixture()
    if (mode === 'public') f.state.web.public_url = 'https://example.invalid'
    if (mode === 'isolation') f.state.web.isolate_listener = true
    if (mode === 'occupied') f.state.foreign = true
    if (mode === 'invalid-port') f.state.web.port = '65536'
    if (mode === 'nonloopback') f.state.web.host = '0.0.0.0'
    if (mode === 'owner') f.state.owner = 'unreachable'
    if (mode === 'broken-config') f.state.corrupt = true
    if (mode === 'disabled') f.state.disabled = true
    if (mode === 'removed') f.state.seeded = true
    if (mode === 'bad-read') f.state.fail = 'config get plugins.enabled --json'
    expect(await f.inspect()).toMatchObject({ state: 'blocked' })
    expect(await f.prepare(f.report)).toMatchObject({ state: 'blocked' })
    expect(await readdir(f.home)).toEqual([])
    expect(f.changes).toEqual([])
  })

  it.each(['removed-cli', 'port', 'plugin'])('用户确认前本机状态变化时取消准备 (%s)', async key => {
    const f = await fixture()
    expect(await f.inspect()).toMatchObject({ state: 'needsSetup' })
    if (key === 'removed-cli') f.state.command = ''
    if (key === 'port') f.state.web.port = 8123
    if (key === 'plugin') await cp(f.source, f.target, { recursive: true })
    expect(await f.prepare(f.report)).toMatchObject({ state: 'blocked' })
    expect(f.download).not.toHaveBeenCalled()
    expect(f.changes).toEqual([])
  })

  it.each(['link', 'unfamiliar', 'incomplete'])('保留冲突目录且不激活陌生插件 (%s)', async mode => {
    const f = await fixture()
    await mkdir(f.plugins)
    if (mode === 'link') await symlink(f.source, f.target, 'junction')
    if (mode === 'unfamiliar') {
      await cp(f.source, f.target, { recursive: true })
      await writeFile(join(f.target, '__init__.py'), 'custom')
    }
    if (mode === 'incomplete') await mkdir(f.target)
    expect(await f.inspect()).toMatchObject({ state: 'blocked' })
    expect(await f.prepare(f.report)).toMatchObject({ state: 'blocked' })
    await access(f.target)
    if (mode === 'unfamiliar') expect(await readFile(join(f.target, '__init__.py'), 'utf8')).toBe('custom')
    expect(f.changes).toEqual([])
  })

  it.each([200, 401, 403, 404, 503])('运行中的服务不重启，按热加载结果决定后续，HTTP %d', async status => {
    const f = await fixture()
    f.state.web.enabled = f.state.running = true
    f.state.pluginStatus = status
    expect(await f.inspect()).toMatchObject({ state: 'needsSetup' })
    const result = await f.prepare(f.report)
    expect(result.state).toBe([200, 401, 403].includes(status) ? 'running' : 'blocked')
    if (status === 404) expect(result.error).toContain('保存工作')
    expect(f.changes).toEqual(['plugins enable daydayos'])
    expect(f.execute.mock.calls.some(([,args]) => /restart|ensure|--no-open/.test(args.join(' ')))).toBe(false)
  })

  it('启用依赖超时后停止组件进程树，重新检查复用已复制的组件，不把超时误报为已完成', async () => {
    const f = await fixture()
    const execute = vi.fn(async (command, args, options) => {
      if (args.slice(2).join(' ') !== 'plugins enable daydayos') return f.execute(command, args)
      return { code: 1, timedOut: true, stdout: marker, stderr: marker }
    })
    const setup = createLocalSetup({ ...f.deps, execute })
    await setup.inspect()
    const result = await setup.prepare(f.report)
    const options = execute.mock.calls.find(([, args]) => args.includes('enable'))?.[2]
    expect(options?.timeout).toBeGreaterThan(0)
    expect(options?.killOnlyCaller).not.toBe(true)
    expect(result.state).toBe('blocked')
    expect(result.error).toContain('超时')
    expect(JSON.stringify([result, f.report.mock.calls])).not.toContain(marker)
    expect(f.state.web.enabled).toBe(false)
    expect(await setup.inspect()).toMatchObject({ state: 'needsSetup' })
  })

  it('启用失败时保留已复制的组件，重新检查可继续，进度和结果中不含命令输出', async () => {
    const f = await fixture()
    f.state.fail = 'plugins enable daydayos'
    await f.inspect()
    const result = await f.prepare(f.report)
    expect(result.state).toBe('blocked')
    expect(JSON.stringify([result, f.report.mock.calls])).not.toContain(marker)
    await access(join(f.target, 'plugin.yaml'))
    f.state.fail = ''
    expect(await f.inspect()).toMatchObject({ state: 'needsSetup' })
    expect(await f.prepare(f.report)).toEqual({ state: 'stopped', origin })
    expect(f.changes).toEqual(['plugins enable daydayos', 'config set webapp.enabled true'])
  })
})
