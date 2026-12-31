import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const windows = process.platform === 'win32'
const npm = windows ? 'npm.cmd' : 'npm'
const steps = []

if (process.env.DAYDAYOS_SKIP_BUNDLED_RUNTIME === '1') {
  console.log('✓ 已跳过 runtime:prepare（DAYDAYOS_SKIP_BUNDLED_RUNTIME=1）')
} else {
  steps.push('runtime:prepare')
}
steps.push('build', 'plugin')

for (const script of steps) {
  const result = spawnSync(npm, ['run', script], { cwd: root, stdio: 'inherit', shell: windows })
  if (result.status !== 0) process.exit(result.status ?? 1)
}
