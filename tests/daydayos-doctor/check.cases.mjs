// Run with node --test tests/daydayos-doctor/check.cases.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { check, desktopEntry, nodeSupported, parseOrigin, probe } from '../../skills/daydayos-doctor/scripts/check.mjs'

const script = fileURLToPath(new URL('../../skills/daydayos-doctor/scripts/check.mjs', import.meta.url))
const origin = 'https://example.invalid'
const marker = 'private-fixture-only'
const link = (target, path) => symlinkSync(target, path, process.platform === 'win32' ? 'junction' : 'dir')

function fixture(t) {
  const home = mkdtempSync(join(tmpdir(), 'doctor-'))
  t.after(() => rmSync(home, { recursive: true, force: true }))
  const root = join(home, 'custom root')
  const source = join(home, 'DayDayOS src')
  const put = (file, text = '') => {
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, text)
  }
  function run(args = [], entry = script, status = 0) {
    const child = spawnSync(process.execPath, [
      '--import', 'data:text/javascript,globalThis.fetch%3D()%3D%3Eprocess.exit(81)', entry, ...args,
    ], {
      cwd: home, encoding: 'utf8', timeout: 5000,
      env: { HOME: home, USERPROFILE: home, HERMES_HOME: root, PATH: join(home, 'bin') },
    })
    assert.equal(child.status, status, child.error?.message || child.stderr)
    assert.ok(!(child.stdout + child.stderr).includes(home))
    assert.ok(!(child.stdout + child.stderr).includes(marker))
    if (status === 0) return JSON.parse(child.stdout)
    assert.equal(child.stdout, '')
    assert.match(child.stderr, /check\.mjs/)
  }
  return { home, root, source, put, run }
}

test('offline inventory gives no service verdict, client-only skips local Hermes', t => {
  const { run } = fixture(t)
  const local = run(['--local'])
  assert.equal(local.health, undefined)
  assert.equal(local.onPath.hermes, false)
  assert.equal(local.local.pluginManifest, 'absent')
  assert.equal(local.local.installImpact.agentSkills, null)
  for (const args of [[], ['--client-only'], ['--source', '.']]) {
    const client = run(args)
    assert.equal(client.local, undefined)
    assert.equal(client.onPath.hermes, undefined)
    assert.equal(client.health, undefined)
  }
})

test('source layout, custom home, replacement counts and skipped links', t => {
  const { home, root, source, put, run } = fixture(t)
  const args = ['--local', '--source', source]
  assert.equal(run(args).source.state, 'unrecognized')
  put(join(source, 'package.json'), JSON.stringify({ name: 'daydayos',
    scripts: { desktop: 'node scripts/desktop.mjs', plugin: 'node scripts/plugin.mjs' } }))
  assert.equal(run(args).source.state, 'review')
  for (const file of ['package-lock.json', 'desktop/package.json', 'desktop/package-lock.json',
    'scripts/desktop.mjs', 'scripts/plugin.mjs', 'plugin/plugin.yaml', 'plugin/__init__.py',
    'vendor/hermes-shared/package.json', 'plugin/skills/daydayos/SKILL.md', 'plugin/skills/other/SKILL.md']) {
    put(join(source, file))
  }
  const plugin = join(root, 'plugins/daydayos')
  const skills = join(home, '.agents/skills')
  put(join(plugin, 'plugin.yaml'), marker)
  put(join(root, 'profiles', marker, 'plugins/daydayos/plugin.yaml'))
  mkdirSync(join(root, 'profiles', 'no-plugin'))
  mkdirSync(join(root, 'profiles', 'second', 'plugins'), { recursive: true })
  link(plugin, join(root, 'profiles/second/plugins/daydayos'))
  put(join(skills, 'daydayos/SKILL.md'), marker)
  link(plugin, join(skills, 'other'))
  const { source: src, local } = run(args)
  assert.equal(src.state, 'recognized')
  assert.equal(local.pluginManifest, 'file')
  assert.equal(local.pluginPage, 'absent')
  assert.equal(local.installImpact.defaultPlugin, 'directory')
  assert.equal(local.installImpact.profileDirectories, 3)
  for (const result of [local.installImpact.profilePlugins, local.installImpact.agentSkills]) {
    assert.deepEqual(result, { replace: 1, skipLinks: 1, unknown: 0 })
  }
})

test('CLI also runs through a linked skill directory', t => {
  const { home, run } = fixture(t)
  const alias = join(home, 'linked-scripts')
  link(dirname(script), alias)
  assert.equal(run([], join(alias, 'check.mjs')).platform, process.platform)
})

test('CLI rejects invalid options without printing the supplied value', t => {
  const { run } = fixture(t)
  for (const args of [['--source'], ['--origin', origin + '/?' + marker], ['--unknown', marker]]) {
    run(args, script, 2)
  }
})

test('build requirements and platform-specific executable locations', () => {
  assert.deepEqual(['20.19.0', '22.11.9', '22.12.0', '24.0.0'].map(nodeSupported), [false, false, true, true])
  assert.equal(desktopEntry('darwin', 'arm64'), join('mac-arm64', 'DayDayOS.app', 'Contents/MacOS/DayDayOS'))
  assert.equal(desktopEntry('win32', 'x64'), join('win-unpacked', 'DayDayOS.exe'))
  assert.equal(desktopEntry('linux', 'arm64'), join('linux-arm64-unpacked', 'daydayos'))
  assert.equal(desktopEntry('unsupported', 'x64'), null)
})

test('origin must be a plain HTTPS or local loopback HTTP origin', () => {
  for (const base of [origin, 'http://127.0.0.1:9120', 'http://[::1]:9120', 'http://localhost:8080']) {
    assert.equal(parseOrigin(base + '/'), base)
  }
  for (const raw of ['http://example.invalid', 'https://u@example.invalid', origin + '/path',
    origin + '?q=x', origin + '#section', 'file:///x', 'http://localhost:0']) {
    assert.throws(() => parseOrigin(raw))
  }
})

const ok = () => Response.json({ ok: true })
test('checking a service alone produces no machine inventory', async () => {
  for (const args of [['--origin', origin], ['--client-only', '--origin', origin]]) {
    const report = await check(args, async () => new Response(null, { status: 401 }))
    assert.deepEqual(Object.keys(report), ['health'])
    assert.equal(report.health.backend.state, 'auth_or_access')
  }
})

test('reject mixed scopes before any request', async () => {
  let calls = 0
  for (const args of [['--local', '--client-only'], ['--origin', origin, '--local'],
    ['--source', '.', '--origin', origin], ['--local', '--local']]) {
    await assert.rejects(check(args, async () => { calls++; return ok() }))
  }
  assert.equal(calls, 0)
})

test('health contacts only two routes, keeps restricted metadata and omits credentials', async () => {
  const calls = []
  const result = await probe(origin, async (url, options) => {
    calls.push({ url, options })
    return calls.length === 1
      ? Response.json({ ok: true, version: 'v1.1.2', auth_required: true, detail: marker })
      : Response.json({ ok: true, plugin: 'daydayos', version: marker })
  })
  assert.deepEqual(calls.map(call => call.url), [origin + '/api/health', origin + '/api/plugins/daydayos/health'])
  for (const { options } of calls) {
    assert.equal(options.credentials, 'omit')
    assert.equal(options.redirect, 'manual')
    assert.ok(options.signal instanceof AbortSignal)
  }
  assert.deepEqual(result, {
    backend: { state: 'ok', http: 200, version: 'v1.1.2', authRequired: true },
    plugin: { state: 'ok', http: 200 },
  })
})

test('auth, outages and redirects stop the backend probe, no raw details escape', async () => {
  for (const [status, state] of [[401, 'auth_or_access'], [403, 'auth_or_access'], [302, 'redirect'],
    [502, 'transient'], [503, 'transient'], [504, 'transient'], [500, 'http_error']]) {
    let calls = 0
    const result = await probe(origin, async () => {
      calls++
      return new Response(marker, { status, headers: { location: origin + '/' + marker } })
    })
    assert.equal(calls, 1)
    assert.deepEqual(result, { backend: { state, http: status }, plugin: { state: 'not_checked' } })
  }
})

test('separate plugin access, route absence and transient failure, reject false positives', async () => {
  for (const [response, state] of [
    [new Response(null, { status: 403 }), 'auth_or_access'],
    [new Response(null, { status: 404 }), 'route_unavailable'],
    [new Response(null, { status: 503 }), 'transient'],
    [new Response(null, { status: 204 }), 'unexpected'],
    [ok(), 'unexpected'], [Response.json({ ok: true, plugin: 'other' }), 'unexpected'],
    [Response.json({ ok: false, plugin: 'daydayos' }), 'unexpected'],
    [new Response('<html>Welcome</html>'), 'unexpected'], [new Response('x'.repeat(65537)), 'unexpected'],
  ]) {
    const result = await probe(origin, async url => url === origin + '/api/health' ? ok() : response)
    assert.equal(result.plugin.state, state)
  }
})

test('older backend without health route still allows a positive plugin check', async () => {
  const result = await probe(origin, async url => url.endsWith('/api/health')
    ? new Response(null, { status: 404 }) : Response.json({ ok: true, plugin: 'daydayos' }))
  assert.equal(result.backend.state, 'route_unavailable')
  assert.equal(result.plugin.state, 'ok')
})

test('transport errors do not expose exception messages', async () => {
  for (const [name, state] of [['TimeoutError', 'timeout'], ['TypeError', 'unreachable']]) {
    const result = await probe(origin, async () => { throw new DOMException(marker, name) })
    assert.deepEqual(result, { backend: { state }, plugin: { state: 'not_checked' } })
  }
})
