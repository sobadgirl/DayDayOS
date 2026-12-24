const { contextBridge, ipcRenderer } = require('electron')

// The app's own pages (served on loopback) may ask for a system folder dialog; checked again in main.
if (location.protocol === 'http:' && location.hostname === '127.0.0.1') {
  contextBridge.exposeInMainWorld('hermesLiteDesktop', {
    pickFolder: initial => ipcRenderer.invoke('desktop:pick-folder', initial),
    getApiOrigin: () => ipcRenderer.invoke('desktop:api-origin'),
    connectApi: url => ipcRenderer.invoke('desktop:connect-api', url),
    openConnectionChooser: () => ipcRenderer.invoke('desktop:open-connection-chooser'),
    revealInFolder: filePath => ipcRenderer.invoke('desktop:reveal-in-folder', filePath),
    openPath: filePath => ipcRenderer.invoke('desktop:open-path', filePath),
    openWithApp: filePath => ipcRenderer.invoke('desktop:open-with', filePath),
  })
}

// Only the local chooser page gets these; the main process checks the sender again.
if (location.protocol === 'file:') {
  contextBridge.exposeInMainWorld('hermesConnection', {
    state: () => ipcRenderer.invoke('connection:state'),
    local: () => ipcRenderer.invoke('connection:local'),
    install: () => ipcRenderer.invoke('connection:install'),
    remote: url => ipcRenderer.invoke('connection:remote', url),
    onProgress: listener => ipcRenderer.on('connection:progress', (_event, text) => listener(text)),
  })
}
