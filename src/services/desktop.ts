export type DesktopActionResult = { ok: boolean; native?: boolean; canceled?: boolean; error?: string }

export type LocalStep = 'inspect' | 'runtime' | 'plugin' | 'connect'
export type SetupInspection =
  | { state: 'skip' | 'missing' | 'needsSetup'; upgrade?: boolean }
  | { state: 'blocked'; step?: LocalStep; error: string }
  | { state: 'running' | 'stopped'; origin: string }
export type SetupProgress =
  | { type: 'stage'; id: LocalStep; status: 'running' | 'done' }
  | { type: 'log'; line: string }
export type DesktopSetupBridge = {
  required: () => Promise<boolean>
  managedRuntime?: () => Promise<boolean>
  inspect: () => Promise<SetupInspection>
  install: (approveUpgrade?: boolean) => Promise<SetupInspection>
  stop: () => Promise<{ ok: boolean }>
  complete: (origin: string) => Promise<{ ok: boolean }>
  onProgress: (listener: (update: SetupProgress) => void) => () => void
}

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
    portChecked?: boolean
    pid: number | null
    pidAlive?: boolean | null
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
  setup?: DesktopSetupBridge
  /** Electron main process platform (`darwin`, `win32`, `linux`). */
  platform?: string
  /** `native: false` when the connected Hermes is on another machine, which a system dialog cannot see. */
  pickFolder: (initial?: string) => Promise<{ native: boolean; path?: string }>
  getApiOrigin?: () => Promise<string>
  /** 仅主进程持有本机会话凭据。渲染端在完成后仍通过同源接口验证身份。 */
  authenticateLocal?: () => Promise<{ native: boolean; ok?: boolean; error?: string }>
  localConnection?: () => Promise<'stopped' | 'running' | 'unavailable'>
  startLocalConnection?: () => Promise<{ ok: boolean }>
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
  gatewayAction?: (action: 'start' | 'restart') => Promise<DesktopActionResult>
}

export const desktopBridge = (): DesktopBridge | undefined => (globalThis as { hermesLiteDesktop?: DesktopBridge }).hermesLiteDesktop
