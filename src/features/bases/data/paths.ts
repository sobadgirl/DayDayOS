import { comparisonPath, isWindowsAbsolutePath } from '../../../vendor/hermes-desktop/lib/path-compare'
import type { Vault } from './vault'

/** Hermes 返回本机绝对路径，数据库筛选器和清单里的相对路径统一用 /。 */
export function vaultPath(path: string) {
  return isWindowsAbsolutePath(path) || path.startsWith('//') ? path.replace(/\\/g, '/') : path
}

export function relativeToVault(root: string, path: string) {
  const file = vaultPath(path)
  const prefix = vaultPath(root).replace(/\/+$/, '') + '/'
  if (comparisonPath(file).startsWith(comparisonPath(prefix))) return file.slice(prefix.length)
  // 不把库外绝对路径降级为文件名，否则可能指向根目录下的同名数据库。
  return file.startsWith('/') || isWindowsAbsolutePath(file) ? '' : file
}

/** Windows 可用不同大小写打开同一文件，查询表达式按扫描结果的原始拼写匹配。 */
export function databasePathInVault(vault: Vault, path: string) {
  const relative = relativeToVault(vault.root, path)
  if (!relative || vault.file(relative) || !(isWindowsAbsolutePath(path) || path.startsWith('//'))) return relative
  const key = relative.toLowerCase()
  return vault.paths.find(candidate => candidate.toLowerCase() === key) ?? relative
}

export function databaseParent(path: string) {
  const file = vaultPath(path)
  const slash = file.lastIndexOf('/')
  if (slash < 0) return ''
  return file.slice(0, slash === 0 || (slash === 2 && isWindowsAbsolutePath(file)) ? slash + 1 : slash)
}
