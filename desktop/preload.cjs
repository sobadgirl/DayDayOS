const { contextBridge, ipcRenderer } = require('electron')

// The app's own pages (served on loopback) may ask for a system folder dialog; checked again in main.
if (location.protocol === 'http:' && location.hostname === '127.0.0.1') {
  contextBridge.exposeInMainWorld('hermesLiteDesktop', {
    platform: process.platform,
    setup: {
      required: () => ipcRenderer.invoke('desktop:setup-required'),
      managedRuntime: () => ipcRenderer.invoke('desktop:setup-managed-runtime'),
      inspect: () => ipcRenderer.invoke('desktop:setup-state'),
      install: approveUpgrade => ipcRenderer.invoke('desktop:setup-install', approveUpgrade === true),
      stop: () => ipcRenderer.invoke('desktop:setup-stop'),
      complete: origin => ipcRenderer.invoke('desktop:setup-complete', origin),
      onProgress: listener => {
        const handler = (_event, update) => listener(update)
        ipcRenderer.on('desktop:setup-progress', handler)
        return () => ipcRenderer.removeListener('desktop:setup-progress', handler)
      },
    },
    pickFolder: initial => ipcRenderer.invoke('desktop:pick-folder', initial),
    getApiOrigin: () => ipcRenderer.invoke('desktop:api-origin'),
    authenticateLocal: () => ipcRenderer.invoke('desktop:authenticate-local'),
    localConnection: () => ipcRenderer.invoke('desktop:local-connection'),
    startLocalConnection: () => ipcRenderer.invoke('desktop:start-local-connection'),
    connectApi: url => ipcRenderer.invoke('desktop:connect-api', url),
    onOpenBackendSwitch: listener => {
      const handler = () => listener()
      ipcRenderer.on('desktop:open-backend-switch', handler)
      return () => ipcRenderer.removeListener('desktop:open-backend-switch', handler)
    },
    revealInFolder: filePath => ipcRenderer.invoke('desktop:reveal-in-folder', filePath),
    openPath: filePath => ipcRenderer.invoke('desktop:open-path', filePath),
    openWithApp: filePath => ipcRenderer.invoke('desktop:open-with', filePath),
    readLocalFile: async request => {
      const result = await ipcRenderer.invoke('desktop:file-read', request)
      if (!result.more) return result
      const bytes = request.binary ? new Uint8Array(result.byteSize) : undefined
      const text = []
      let part = result, offset = 0
      while (part.ok) {
        if (bytes) { bytes.set(part.bytes, offset); offset += part.bytes.length }
        else text.push(part.text)
        if (!part.more) break
        part = await ipcRenderer.invoke('desktop:file-next', part.more)
      }
      if (!part.ok) return part
      if (bytes) result.bytes = bytes
      else result.text = text.join('')
      delete result.more
      return result
    },
    openLocalMedia: request => ipcRenderer.invoke('desktop:media-open', request),
    closeLocalMedia: id => ipcRenderer.invoke('desktop:media-close', id),
    openPpt: request => ipcRenderer.invoke('desktop:ppt-open', request),
    savePpt: (token, bytes) => ipcRenderer.invoke('desktop:ppt-save', token, bytes),
    closePpt: token => ipcRenderer.invoke('desktop:ppt-close', token),
    getLocalDiagnostics: () => ipcRenderer.invoke('desktop:local-diagnostics'),
    openLogsFolder: () => ipcRenderer.invoke('desktop:open-logs-folder'),
    gatewayAction: action => ipcRenderer.invoke('desktop:gateway-action', action),
  })
}
