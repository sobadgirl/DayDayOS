import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { Arch } from 'builder-util'
import { packageRuntime } from '../scripts/runtime.mjs'

// Marker read by main.mjs so lightweight builds fall back to local ~/.hermes
// while a broken full release (without this marker) still fails loudly.
const EXTERNAL_RUNTIME_MARKER = 'daydayos-external-runtime.json'

// Copy outside app.asar so the launchers, interpreter and native libraries run in place.
export default function afterPack({ appOutDir, arch, electronPlatformName, packager }) {
  const resources = electronPlatformName === 'darwin'
    ? join(appOutDir, packager.appInfo.productFilename + '.app', 'Contents', 'Resources')
    : join(appOutDir, 'resources')
  if (process.env.DAYDAYOS_SKIP_BUNDLED_RUNTIME === '1') {
    console.log('✓ 已跳过内置 Hermes 运行包（DAYDAYOS_SKIP_BUNDLED_RUNTIME=1），启动时使用本机 Hermes。')
    writeFileSync(join(resources, EXTERNAL_RUNTIME_MARKER), JSON.stringify({ schema: 1, mode: 'external' }) + '\n')
    return
  }
  packageRuntime(resources, electronPlatformName, Arch[arch])
}
