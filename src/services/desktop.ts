export type DesktopActionResult = { ok: boolean; native?: boolean; canceled?: boolean; error?: string }

export type LocalDiagnosticsLog = {
  id: string
  label: string
  file: string
  path: string
  tail: string
}

export type LocalDiagnosticsSnapshot =
  | { available: false; reason?: string }
  | {
    available: true
    checkedAt: number
    home: string
    port: number
    pid: number | null
    listenerPid: number | null
    gatewayState: string | null
    startTime: number | null
    updatedAt: string | null
    activeAgents: number | null
    restartRequested: boolean | null
    exitReason: string | null
    launchdStatus: string | null
    logs: LocalDiagnosticsLog[]
  }

/** What the Electron shell (desktop/preload.cjs) offers the page; absent in a browser. */
export type DesktopBridge = {
  /** Electron main process platform (`darwin`, `win32`, `linux`). */
  platform?: string
  /** `native: false` when the connected Hermes is on another machine, which a system dialog cannot see. */
  pickFolder: (initial?: string) => Promise<{ native: boolean; path?: string }>
  getApiOrigin?: () => Promise<string>
  connectApi?: (url: string) => Promise<{ ok?: boolean; url?: string; error?: string }>
  onOpenBackendSwitch?: (listener: () => void) => () => void
  revealInFolder?: (filePath: string) => Promise<DesktopActionResult>
  openPath?: (filePath: string) => Promise<DesktopActionResult>
  openWithApp?: (filePath: string) => Promise<DesktopActionResult>
  readLocalFile?: (request: { path: string; profile: string; binary?: boolean }) => Promise<{
    native: boolean; ok?: boolean; error?: string; status?: number; text?: string; byteSize?: number
    connection?: string; binary?: boolean; bytes?: Uint8Array<ArrayBuffer>
  }>
  openLocalMedia?: (request: { path: string; profile: string }) => Promise<DesktopActionResult & { id?: string }>
  closeLocalMedia?: (id: string) => Promise<void>
  openPpt?: (request: { path: string; profile: string; sha256: string }) => Promise<DesktopActionResult & { token?: string }>
  savePpt?: (token: string, bytes: Uint8Array) => Promise<DesktopActionResult>
  closePpt?: (token: string) => Promise<void>
  getLocalDiagnostics?: () => Promise<LocalDiagnosticsSnapshot>
  openLogsFolder?: () => Promise<DesktopActionResult>
}

export const desktopBridge = (): DesktopBridge | undefined => (globalThis as { hermesLiteDesktop?: DesktopBridge }).hermesLiteDesktop
