/** A delivered relative path is relative to the conversation's working directory. */
export function resolveDeliveryPath(path: string, cwd?: string): string {
  if (path.startsWith('/') || path.startsWith('~/') || !cwd) return path
  return `${cwd.replace(/\/+$/, '')}/${path.replace(/^(?:\.\/)+/, '')}`
}
