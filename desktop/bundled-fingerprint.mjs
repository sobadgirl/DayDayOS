import { createHash } from 'node:crypto'
import { closeSync, lstatSync, openSync, readSync, readdirSync, readlinkSync } from 'node:fs'
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { parentPort, workerData } from 'node:worker_threads'

// The native build and the first AppImage extraction must agree on contents,
// executable bits, empty directories and relative links into the wheel cache.
export function fingerprint(root) {
  const hash = createHash('sha256')
  const buffer = Buffer.allocUnsafe(1024 * 1024)
  function scan(path, name) {
    const stat = lstatSync(path)
    const record = (...values) => hash.update(JSON.stringify([name, ...values]) + '\n')
    if (stat.isDirectory()) {
      record('directory')
      for (const file of readdirSync(path).sort()) {
        // uv marks its source-distribution cache with an empty .git sentinel.
        // Hash that file like every other input, but never ship a Git checkout.
        if (file.toLowerCase() === '.git') {
          const marker = lstatSync(join(path, file))
          if (!/^\/uv-cache\/sdists-v\d+$/.test(name) || !marker.isFile() || marker.size !== 0) {
            throw new Error('Unexpected checkout metadata: ' + name)
          }
        }
        scan(join(path, file), name + '/' + file)
      }
    } else if (stat.isSymbolicLink()) {
      const link = readlinkSync(path)
      const rel = relative(root, resolve(dirname(path), link))
      if (isAbsolute(link) || isAbsolute(rel) || rel === '..' || rel.startsWith('..' + sep)) {
        throw new Error('External runtime link: ' + name)
      }
      record('link', link)
    } else if (stat.isFile()) {
      record('file', stat.size, process.platform === 'win32' ? 0 : stat.mode & 0o111)
      const fd = openSync(path, 'r')
      try {
        let count
        while ((count = readSync(fd, buffer, 0, buffer.length, null))) hash.update(buffer.subarray(0, count))
      } finally { closeSync(fd) }
    } else {
      throw new Error('Unexpected runtime entry: ' + name)
    }
  }
  scan(root, '')
  return hash.digest('hex')
}

// Hashing a full AppImage payload must never block the main window or Stop.
if (parentPort && workerData?.type === 'daydayos-runtime-fingerprint') {
  parentPort.postMessage(fingerprint(workerData.root))
}
