#!/usr/bin/env node
/**
 * Re-copies the official Hermes code this app keeps its own copy of.
 *
 *   npm run sync:hermes              rewrite src/vendor/hermes-desktop and vendor/hermes-shared
 *   npm run sync:hermes -- --check   only list the files that differ; writes nothing
 *
 * The source is HERMES_AGENT_DIR (default ~/.hermes/hermes-agent) and is only read. Building and
 * running the app never needs it; only this script does. Everything is generated and checked in
 * memory first, so an upstream change this script cannot follow stops it before any file changes.
 */
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join, posix } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseAst } from 'rolldown/parseAst'

const project = fileURLToPath(new URL('..', import.meta.url))
const agent = process.env.HERMES_AGENT_DIR ?? join(homedir(), '.hermes/hermes-agent')
const checkOnly = process.argv.includes('--check')
const OUT_DESKTOP = 'src/vendor/hermes-desktop'
const OUT_SHARED = 'vendor/hermes-shared'

/** Desktop files copied whole, relative to apps/desktop/src. Only their import paths change. */
const DESKTOP_WHOLE = [
  'lib/transcript-directives', 'lib/preview-targets', 'lib/preview-markdown-links', 'lib/path-compare',
  'lib/markdown-code', 'lib/reasoning-blocks', 'lib/untrusted-tool-result', 'lib/markdown-html-depth', 'lib/markdown-blocks', 'lib/markdown-preprocess',
  'lib/remark-soft-breaks', 'lib/katex-memo', 'lib/lru-cache', 'lib/session-refs', 'lib/text', 'lib/desktop-slash-names',
  'components/assistant-ui/reference-kinds', 'app/chat/composer/slash-refs', 'app/chat/composer/rich-editor',
]
/** apps/shared modules in use, copied whole. */
const SHARED_WHOLE = [
  'ansi', 'file-url', 'format', 'gateway-contract.generated', 'gateway-events', 'gateway-failure', 'gateway-liveness-policy', 'json-rpc-channel',
  'json-rpc-gateway', 'reasoning-effort', 'skill-scaffold', 'slash', 'user-device', 'websocket-url',
]

if (!existsSync(join(agent, 'apps/desktop/src'))) {
  console.error(`No Hermes source at ${agent}. Set HERMES_AGENT_DIR. The app itself does not need it.`)
  process.exit(1)
}

const git = (...args) => {
  try { return execFileSync('git', ['-C', agent, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim() }
  catch { return '' }
}
const commit = git('rev-parse', '--short=10', 'HEAD') || 'unknown'
if (git('status', '--porcelain', '--', 'apps/desktop/src', 'apps/shared/src')) {
  console.warn('Warning: the official source has uncommitted changes; the commit in the headers will not describe them exactly.')
}

const fromDesktop = name => readFileSync(join(agent, 'apps/desktop/src', name), 'utf8')
const fromShared = name => readFileSync(join(agent, 'apps/shared/src', name), 'utf8')
const header = (origin, note) => `/*\n * Copied from hermes-agent ${origin} @ ${commit} (MIT, Nous Research; see LICENSE).\n * ${note}\n */\n`
const relativize = (text, at) => text.replace(/'@\/([^']+)'/g, (_, target) => {
  const path = posix.relative(posix.dirname(at), target)
  return `'${path.startsWith('.') ? path : `./${path}`}'`
})
const replaceOnce = (text, from, to) => {
  if (!text.includes(from)) throw new Error(`Upstream no longer contains: ${from.trim()}`)
  return text.replace(from, to)
}

/** The named top-level declarations plus everything in the same file they reference, byte for byte. */
function excerpt(source, roots, lang = 'ts') {
  const body = parseAst(source, { lang }).body
  const declared = statement => {
    const node = statement.type === 'ExportNamedDeclaration' ? statement.declaration : statement
    if (!node || statement.type === 'ImportDeclaration') return []
    if (node.type === 'VariableDeclaration') return node.declarations.map(item => item.id.name)
    return node.id ? [node.id.name] : []
  }
  const owner = new Map(body.flatMap((statement, index) => declared(statement).map(name => [name, index])))
  const references = (node, found) => {
    if (!node || typeof node !== 'object') return found
    if (Array.isArray(node)) { for (const item of node) references(item, found); return found }
    if (node.type === 'Identifier' && owner.has(node.name)) found.add(owner.get(node.name))
    for (const value of Object.values(node)) if (value && typeof value === 'object') references(value, found)
    return found
  }
  const queue = roots.map(name => {
    if (!owner.has(name)) throw new Error(`Upstream no longer declares ${name}`)
    return owner.get(name)
  })
  const wanted = new Set()
  while (queue.length) {
    const index = queue.pop()
    if (wanted.has(index)) continue
    wanted.add(index)
    queue.push(...references(body[index], new Set()))
  }
  return [...wanted].sort((a, b) => a - b)
    .map(index => source.slice(index ? body[index - 1].end : 0, body[index].end).replace(/^\s*\n/, ''))
    .join('\n\n') + '\n'
}

/** Project-relative path -> content. */
const outputs = new Map()
const desktopOut = (name, content) => outputs.set(`${OUT_DESKTOP}/${name}`, content)
const sharedOut = (name, content) => outputs.set(`${OUT_SHARED}/${name}`, content)

// ---- Desktop: whole files ----
for (const name of DESKTOP_WHOLE) {
  desktopOut(`${name}.ts`, header(`apps/desktop/src/${name}.ts`, 'Whole file. Local changes: import paths only.') + relativize(fromDesktop(`${name}.ts`), `${name}.ts`))
}
{
  const name = 'lib/desktop-slash-commands.ts'
  let source = fromDesktop(name)
  source = replaceOnce(source, "import { translateNow } from '@/i18n/runtime'\n", '')
  source = replaceOnce(source, "import { peekCachedSlashCompletion } from '@/lib/slash-completion-cache'\n",
    "// Local change: Desktop's translations and completion cache are app runtime. English fallbacks apply.\nconst translateNow = (key: string) => key\nconst peekCachedSlashCompletion = <T,>(_kind: string): T | undefined => undefined\n")
  desktopOut(name, header(`apps/desktop/src/${name}`, 'Whole file. Local changes: two app-runtime imports replaced.') + source)
  desktopOut('lib/desktop-slash-registry.json', fromDesktop('lib/desktop-slash-registry.json'))
}

// ---- Desktop: excerpts ----
desktopOut('lib/keybinds/combo.ts', header('apps/desktop/src/lib/keybinds/combo.ts', 'Excerpt: composer overlay focus guard, omitting Desktop runtime keybind registry.')
  + excerpt(fromDesktop('lib/keybinds/combo.ts'), ['overlayHoldsFocusFrom']))
desktopOut('components/assistant-ui/directive-text.ts', header('apps/desktop/src/components/assistant-ui/directive-text.tsx', 'Excerpt: reference chip serialization, labels and icons; the React renderers are left out.')
  + "import { parseSessionRefValue, sessionRefFallbackLabel } from '../../lib/session-refs'\nimport { referenceKind, referenceStyle } from './reference-kinds'\n\n"
  + excerpt(fromDesktop('components/assistant-ui/directive-text.tsx'), ['formatRefValue', 'refChipLabel', 'refAttrsHtml', 'directiveIconSvg', 'directiveIconElement', 'slashIconElement', 'SlashChipKind'], 'tsx'))
desktopOut('lib/media.ts', header('apps/desktop/src/lib/media.ts', 'Excerpt: pure path and href helpers. Local change: mediaExternalUrl keeps only its local branch.')
  + "import { fileUrlToNativePath } from '@hermes/shared'\nimport { capitalize } from './text'\n\n"
  + excerpt(fromDesktop('lib/media.ts'), ['MediaKind', 'mediaKind', 'isMarkdownDocumentPath', 'mediaMarkdownHref', 'mediaImageMarkdownHref', 'mediaPathFromMarkdownHref',
    'isLocalFilesystemImageTarget', 'isFileMediaPath', 'isArtifactFilePath', 'filePathFromMediaPath', 'mediaName', 'mediaDisplayLabel', 'pathToLocalFileUrl'])
  + "\nexport function mediaExternalUrl(path: string): string {\n  if (/^(?:https?|data|blob):/i.test(path)) {\n    return path\n  }\n\n  return /^file:/i.test(path) ? path : pathToLocalFileUrl(path)\n}\n")
desktopOut('lib/chat-messages/parts.ts', header('apps/desktop/src/lib/chat-messages/parts.ts', 'Excerpt: MEDIA tag parsing only.')
  + "import { mediaDisplayLabel, mediaMarkdownHref } from '../media'\n\n"
  + excerpt(fromDesktop('lib/chat-messages/parts.ts'), ['renderMediaTags', 'mediaTagValues']))
desktopOut('app/artifacts/artifact-utils.ts', header('apps/desktop/src/app/artifacts/artifact-utils.ts', 'Excerpt: artifact collection rules; loading/image resolution and user-device routing are left out (DayDayOS has no device execution bridge).')
  + "import { fileUrlToNativePath } from '@hermes/shared'\nimport { mediaTagValues } from '../../lib/chat-messages/parts'\nimport { untrustedToolPayload } from '../../lib/untrusted-tool-result'\nimport { isArtifactFilePath, mediaExternalUrl, mediaPathFromMarkdownHref } from '../../lib/media'\nimport type { SessionInfo, SessionMessage } from '../../types'\n\n"
  + excerpt(fromDesktop('app/artifacts/artifact-utils.ts').replace('  const calls = storedToolCalls(messages)\n', '').replace('        ...(isArtifactFilePath(value) && calledOnUserDevice(calls, value) ? { onUserDevice: true } : {})\n', ''), ['ArtifactKind', 'ArtifactRecord', 'collectArtifactsForSession']))
desktopOut('types.ts', `/** The session and message fields the copied artifact rules read. */
export type SessionInfo = {
  id: string
  profile?: string
  title?: string | null
  preview?: string | null
  last_active?: number | null
  started_at?: number | null
}
export type SessionMessage = {
  role: string
  content?: unknown
  text?: unknown
  context?: unknown
  tool_name?: string | null
  name?: string | null
  timestamp?: number | null
}
`)

// ---- Shared package: only the modules in use ----
for (const name of SHARED_WHOLE) {
  sharedOut(`src/${name}.ts`, header(`apps/shared/src/${name}.ts`, 'Whole file, unchanged.') + fromShared(`${name}.ts`))
}
sharedOut('src/session-http-mutations.ts', header('apps/shared/src/session-http-mutations.ts', 'Excerpt: randomUuid and rejection predicate.')
  + excerpt(fromShared('session-http-mutations.ts'), ['randomUuid', 'isDefinitiveSessionMutationRejection']))
{
  const included = new Set([...SHARED_WHOLE, 'session-http-mutations'])
  const statements = (fromShared('index.ts').match(/export\s+(?:type\s+)?(?:\*|\{[^}]*\})\s*from\s*'\.\/[^']+'/g) ?? [])
    .filter(statement => included.has(/'\.\/([^']+)'/.exec(statement)[1].replace(/\.js$/, '')))
  sharedOut('src/index.ts', header('apps/shared/src/index.ts', 'Excerpt: the export statements for the modules copied here.') + statements.join('\n') + '\n')
}
sharedOut('package.json', JSON.stringify({ name: '@hermes/shared', private: true, version: '0.0.0', type: 'module', exports: { '.': './src/index.ts', './slash': './src/slash.ts' }, types: './src/index.ts' }, null, 2) + '\n')
const license = readFileSync(join(agent, 'LICENSE'), 'utf8')
desktopOut('LICENSE', license)
sharedOut('LICENSE', license)

// ---- Every runtime import must resolve inside what was generated, or to a declared dependency ----
const dependencies = new Set(Object.keys(JSON.parse(readFileSync(join(project, 'package.json'), 'utf8')).dependencies))
const problems = []
for (const [file, content] of outputs) {
  if (!file.endsWith('.ts')) continue
  for (const node of parseAst(content, { lang: 'ts' }).body) {
    if (!node.source) continue
    const typeOnly = node.importKind === 'type' || node.exportKind === 'type'
      || Boolean(node.specifiers?.length) && node.specifiers.every(item => item.importKind === 'type' || item.exportKind === 'type')
    const specifier = node.source.value
    if (specifier.startsWith('.')) {
      const target = posix.join(posix.dirname(file), specifier)
      const candidates = [target, `${target}.ts`, target.replace(/\.js$/, '.ts')]
      if (!candidates.some(path => outputs.has(path))) problems.push(`${file} imports ${specifier}, which is not copied`)
    } else if (!typeOnly) {
      const name = specifier.split('/').slice(0, specifier.startsWith('@') ? 2 : 1).join('/')
      if (specifier.startsWith('@/') || !dependencies.has(name)) problems.push(`${file} imports ${specifier}, which package.json does not provide`)
    }
  }
}
if (problems.length) {
  console.error(`Nothing was written. Upstream needs changes to this script or package.json:\n- ${problems.join('\n- ')}`)
  process.exit(1)
}

// ---- Compare, then write ----
const ignoreCommit = text => text.replace(/ @ [0-9a-f]{7,40} \(MIT/, ' @ (MIT').replace(/ @ unknown \(MIT/, ' @ (MIT')
const changed = [...outputs].filter(([file, content]) => {
  const path = join(project, file)
  return !existsSync(path) || ignoreCommit(readFileSync(path, 'utf8')) !== ignoreCommit(content)
}).map(([file]) => file)
const listed = directory => existsSync(join(project, directory))
  ? readdirSync(join(project, directory), { recursive: true, withFileTypes: true })
    .filter(entry => entry.isFile()).map(entry => posix.relative(project, posix.join(entry.parentPath, entry.name)))
  : []
const stale = [...listed(OUT_DESKTOP), ...listed(OUT_SHARED)].filter(file => !outputs.has(file) && !file.includes('node_modules'))

console.log(`Hermes source ${commit}: ${outputs.size} files, ${changed.length} differ.`)
for (const file of changed) console.log(`  differs: ${file}`)
for (const file of stale) console.log(`  not produced by this script (left alone): ${file}`)

if (checkOnly) process.exit(changed.length ? 1 : 0)
for (const [file, content] of outputs) {
  const path = join(project, file)
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, content)
}
console.log('Written. Now run: npm run typecheck && npm test && npm run build')
