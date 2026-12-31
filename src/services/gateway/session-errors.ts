export function isSessionGoneError(cause: unknown): boolean {
  if (!cause || typeof cause !== 'object') return false
  const record = cause as { code?: unknown; message?: unknown }
  if (record.code === 4001 || record.code === 4040) return true
  const msg = typeof record.message === 'string' ? record.message.toLowerCase() : ''
  return msg.includes('session not found') || msg.includes('no live session')
}
