import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

// A file entry keeps --input-type out of the upstream installer's worker threads.
const source = process.cwd()
const { prepareNodeDependencies } = await import(pathToFileURL(join(source, 'scripts/build/node-deps.mjs')))
prepareNodeDependencies({
  source, nativeToolchain: process.argv[2], electron: false,
  workspaces: ['ui-tui', 'web', 'apps/desktop'],
})
