/** The session and message fields the copied artifact rules read. */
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
