// Exercise the uninstalled skill without touching a real user profile or network.
import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const scripts = fileURLToPath(new URL('../../skills/daydayos-doctor/scripts/', import.meta.url))
const windows = process.platform === 'win32'
const names = ['python3', 'python', 'node', 'npm', 'git', 'uv', 'hermes']
function inventory(t, withShims) {
  const dir = mkdtempSync(join(tmpdir(), 'doctor isolated '))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  if (withShims) {
    for (const name of names) {
      writeFileSync(join(dir, name + (windows ? '.cmd' : '')),
        windows ? '@echo started > launched.txt\r\n' : '#!/bin/sh\necho started > launched.txt\n', { mode: 0o755 })
    }
  }
  const shell = windows ? join(process.env.SystemRoot, 'System32/WindowsPowerShell/v1.0/powershell.exe') : '/bin/sh'
  const args = windows ? ['-NoProfile', '-NonInteractive', '-File', join(scripts, 'preflight.ps1')]
    : [join(scripts, 'preflight.sh')]
  const base = windows ? { SystemRoot: process.env.SystemRoot, TEMP: dir, TMP: dir, USERPROFILE: dir } : {}
  const run = spawnSync(shell, args, { cwd: dir, env: { ...base, PATH: dir, HOME: dir },
    encoding: 'utf8', timeout: 10000 })
  assert.equal(run.status, 0, run.error?.message || run.stderr)
  assert.equal(run.stderr, '')
  assert.equal(existsSync(join(dir, 'launched.txt')), false)
  assert.ok(!run.stdout.includes('doctor isolated'))
  const report = JSON.parse(run.stdout)
  assert.equal(report.platform, process.platform)
  assert.equal(report.hermesVerified, false)
  return report
}
test('OS preflight works before Python, Node, Git or Hermes are on PATH', t => {
  const report = inventory(t, false)
  for (const name of names) assert.equal(report.tools[name].state, 'not_seen', name)
})
test('discovered shims are never executed and never prove Hermes is installed', t => {
  const report = inventory(t, true)
  for (const name of names) assert.equal(report.tools[name].state, 'visible', name)
})

test('Windows PowerShell resolves the intended Agent before any CLI call', {
  skip: windows ? false : 'requires native Windows PowerShell',
}, () => {
  const shell = join(process.env.SystemRoot, 'System32/WindowsPowerShell/v1.0/powershell.exe')
  const cases = fileURLToPath(new URL('./windows-command.cases.ps1', import.meta.url))
  const run = spawnSync(shell, ['-NoProfile', '-NonInteractive', '-File', cases], {
    encoding: 'utf8', timeout: 20000,
  })
  assert.equal(run.status, 0, run.error?.message || run.stderr)
  assert.match(run.stdout, /Windows command resolution checks passed/)
})
