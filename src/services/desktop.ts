/** What the Electron shell (desktop/preload.cjs) offers the page; absent in a browser. */
export type DesktopBridge = {
  /** `native: false` when the connected Hermes is on another machine, which a system dialog cannot see. */
  pickFolder: (initial?: string) => Promise<{ native: boolean; path?: string }>
  getApiOrigin?: () => Promise<string>
  connectApi?: (url: string) => Promise<{ ok?: boolean; url?: string; error?: string }>
}

export const desktopBridge = (): DesktopBridge | undefined => (globalThis as { hermesLiteDesktop?: DesktopBridge }).hermesLiteDesktop
