#!/usr/bin/env node
/** Shared by the native CI runners, local builds and electron-builder. No npm dependencies. */
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  constants, copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync,
  readFileSync, renameSync, rmSync, writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { fingerprint } from '../desktop/bundled-fingerprint.mjs'
import { readPayload } from '../desktop/bundled-runtime.mjs'

const scripts = dirname(fileURLToPath(import.meta.url))
const base = join(scripts, '..', '.runtime')
const current = join(base, 'current')
const lock = JSON.parse(readFileSync(join(scripts, '../desktop/hermes-runtime.lock.json'), 'utf8'))
const target = process.platform + '-' + process.arch
const meta = 'daydayos-runtime.json'
const payload = 'agent-payload'
const recipe = createHash('sha256')
for (const input of ['../desktop/hermes-runtime.lock.json', 'stage-hermes-runtime.py', 'prepare-hermes-web.mjs', 'runtime.mjs', '../desktop/bundled-fingerprint.mjs']) {
  recipe.update(readFileSync(join(scripts, input)))
}
const key = ['hermes', lock.version, lock.commit, target, recipe.digest('hex').slice(0, 16)].join('-')
const cleanup = { recursive: true, force: true, maxRetries: 3, retryDelay: 250 }

function run(tool, args, options = {}) {
  const result = spawnSync(tool, args, { stdio: 'inherit', ...options })
  if (result.error) throw result.error
  if (result.status !== 0) throw new Error(tool + ' 运行失败 (' + (result.signal || result.status) + ')')
  return result.stdout?.toString().trim()
}

function validate(root, deep = true) {
  const { stamp } = readPayload(root, lock)
  if (stamp.key !== key || (deep && fingerprint(join(root, payload)) !== stamp.treeSha256)) {
    throw new Error('Hermes 版本、平台或文件校验不一致。请重新生成运行包。')
  }
  return stamp
}

// Only consume the completed official build contract, never an installed Python
// environment or the contents of a user's profile. The app owns runtime updates.
export function sealRuntime(root, source) {
  const dir = join(root, payload)
  const bytes = readFileSync(join(dir, 'manifest.json'))
  const manifest = JSON.parse(bytes)
  if (manifest.schema !== 1 || manifest.target !== target || manifest.ref !== lock.commit ||
      manifest.runtime?.repoDir !== 'hermes-agent' || !manifest.runtime?.commands?.hermes) {
    throw new Error('官方运行包的版本、平台或入口不匹配。')
  }
  const { version, commit } = lock
  // The official runtime excludes the source installer. Ship only its native
  // script, byte-for-byte from the pinned Git object (including PS1 line endings).
  const installer = process.platform === 'win32' ? 'install.ps1' : 'install.sh'
  const result = spawnSync('git', ['-C', source, 'show', commit + ':scripts/' + installer])
  if (result.status !== 0 || createHash('sha256').update(result.stdout).digest('hex') !== lock.installers[installer]) {
    throw new Error('官方初始化脚本校验失败。')
  }
  writeFileSync(join(dir, installer), result.stdout, { flag: 'wx' })
  const runtime = manifest.runtime
  const install = {
    schemaVersion: 1, commit, version, baseVersion: version, displayVersion: version, dirty: false,
    source: 'commit-build', payload: 'bundled', distribution: 'desktop-app', updateMechanism: 'external', runtime,
  }
  const json = value => JSON.stringify(value, null, 2) + '\n'
  writeFileSync(join(dir, runtime.repoDir, 'install-stamp.json'), json(install), { flag: 'wx' })
  const stamp = {
    schema: 1, key, version, commit, platform: process.platform, arch: process.arch, runtime,
    manifestSha256: createHash('sha256').update(bytes).digest('hex'), treeSha256: fingerprint(dir),
  }
  writeFileSync(join(root, meta), json(stamp), { flag: 'wx' })
  validate(root, false)
}

function python() {
  const choices = process.env.DAYDAYOS_PYTHON ? [process.env.DAYDAYOS_PYTHON]
    : process.platform === 'win32' ? ['python', 'python3'] : ['python3.14', 'python3.13', 'python3.12', 'python3', 'python']
  for (const bin of choices) {
    const result = spawnSync(bin, ['-I', '-B', '-c', 'import sys; sys.exit(sys.version_info < (3, 12))'], { stdio: 'ignore' })
    if (result.status === 0) return bin
  }
  throw new Error('首次构建需要 Python 3.12 或更高版本。可用 DAYDAYOS_PYTHON 指定解释器。')
}

function build(work, cache, dest) {
  const interpreter = python()
  const source = join(work, 'source')
  const repository = process.env.DAYDAYOS_HERMES_SOURCE
    ? pathToFileURL(resolve(process.env.DAYDAYOS_HERMES_SOURCE)).href : lock.repository
  const git = (...args) => run('git', ['-c', 'core.autocrlf=false', '-c', 'core.longpaths=true', ...args],
    { cwd: work, env: { ...process.env, GIT_NO_LAZY_FETCH: '1', GIT_TERMINAL_PROMPT: '0' }, stdio: ['ignore', 'pipe', 'inherit'] })
  git('init', '--quiet', source)
  git('-C', source, 'fetch', '--depth=1', '--no-tags', '--no-recurse-submodules', repository, lock.commit)
  git('-C', source, 'checkout', '--quiet', '--detach', 'FETCH_HEAD')
  if (git('-C', source, 'rev-parse', 'HEAD') !== lock.commit) throw new Error('Hermes commit mismatch')
  // Keep signing, provider and repository credentials out of the upstream worker.
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) =>
    !/^(HERMES_|DAYDAYOS_|CSC_|APPLE_|GH_|GITHUB_|NPM_CONFIG_)|TOKEN|PASSWORD|SECRET|API_KEY|PRIVATE_KEY/i.test(name)))
  run(interpreter, ['-I', '-B', join(scripts, 'stage-hermes-runtime.py'), source, join(work, 'job'),
    cache, join(dest, payload), lock.commit], { cwd: source, env: { ...env, TEMP: work, TMP: work, TMPDIR: work } })
  sealRuntime(dest, source)
}

function copyRuntime(from, dest) {
  // electron-builder's ordinary copy filters out empty directories and rewrites links.
  cpSync(join(from, payload), join(dest, payload), { recursive: true, verbatimSymlinks: true,
    mode: constants.COPYFILE_FICLONE, force: false, errorOnExist: true })
  copyFileSync(join(from, meta), join(dest, meta), constants.COPYFILE_EXCL)
}

export function packageRuntime(resources, platform, arch) {
  if (target !== platform + '-' + arch) throw new Error('请在目标系统和架构上构建 ' + platform + '-' + arch)
  validate(current, false)
  copyRuntime(current, resources)
  validate(resources)
  console.log('✓ 内置运行环境已核对 ' + key)
}

function prepare() {
  if (!['darwin-arm64', 'win32-x64', 'win32-arm64', 'linux-x64'].includes(target)) {
    throw new Error('当前没有为 ' + target + ' 配置内置运行包。')
  }
  if (existsSync(current) && !process.argv.includes('--force')) {
    try {
      validate(current)
      console.log('✓ 复用已核验的运行环境 ' + key)
      return
    } catch (error) { console.warn('运行包缓存失效，将重新生成。', error.message) }
  }
  const custom = process.env.DAYDAYOS_RUNTIME_WORKDIR
  const temp = resolve(custom || tmpdir())
  const cache = join(custom ? temp : base, 'cache', target)
  mkdirSync(temp, { recursive: true })
  mkdirSync(base, { recursive: true })
  const work = mkdtempSync(join(temp, 'ddrt-'))
  const scratch = mkdtempSync(join(base, 'stage-'))
  try {
    console.log('准备 ' + key)
    const output = join(work, 'output')
    build(work, cache, output)
    const next = join(scratch, 'next')
    mkdirSync(next)
    // The upstream preparation receipt contains absolute build paths and is
    // deliberately left in the disposable job directory with the job lock.
    try { renameSync(join(output, payload), join(next, payload)) } catch (error) {
      if (error.code !== 'EXDEV') throw error
      cpSync(join(output, payload), join(next, payload), { recursive: true, verbatimSymlinks: true })
    }
    copyFileSync(join(output, meta), join(next, meta))
    validate(next)
    // Publish only the runtime and its identity. Retain the previous cache on failure.
    const saved = join(scratch, 'previous')
    if (existsSync(current)) renameSync(current, saved)
    try { renameSync(next, current) } catch (error) {
      if (existsSync(saved)) renameSync(saved, current)
      throw error
    }
    console.log('✓ 已生成 ' + current)
  } finally {
    rmSync(work, cleanup)
    rmSync(scratch, cleanup)
  }
}

function main([action, file]) {
  if (action === 'key') return console.log(key)
  if (action === 'prepare') return prepare()
  if (action === 'verify') return console.log('✓ ' + validate(current).key)
  if (action === 'export' && file) {
    validate(current)
    run('tar', ['-czf', resolve(file), '-C', current, meta, payload], { env: { ...process.env, COPYFILE_DISABLE: '1' } })
    return
  }
  throw new Error('Usage: node scripts/runtime.mjs key | prepare [--force] | verify | export <file.tar.gz>')
}

const invoked = process.argv[1] && pathToFileURL(resolve(process.argv[1])).href
if (invoked === import.meta.url || (process.platform === 'win32' && invoked?.toLowerCase() === import.meta.url.toLowerCase())) {
  try { main(process.argv.slice(2)) } catch (error) {
    console.error(error.message)
    process.exitCode = 1
  }
}
