import { join } from 'node:path'
import { Arch } from 'builder-util'
import { packageRuntime } from '../scripts/runtime.mjs'

// Copy outside app.asar so the launchers, interpreter and native libraries run in place.
export default function afterPack({ appOutDir, arch, electronPlatformName, packager }) {
  const resources = electronPlatformName === 'darwin'
    ? join(appOutDir, packager.appInfo.productFilename + '.app', 'Contents', 'Resources')
    : join(appOutDir, 'resources')
  packageRuntime(resources, electronPlatformName, Arch[arch])
}
