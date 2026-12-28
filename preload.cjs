// Only the local panel can request account operations. No raw IPC or stored secrets.
const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('pens', {
  embedded: false,
  vidolAvailable: process.argv.includes('--pens-vidol'),
  onTheme(listener) {
    const receive = (_event, palette) => { if (palette) listener(palette) }
    ipcRenderer.on('pens:theme-change', receive)
    ipcRenderer.invoke('pens:theme').then(value => receive(null,value)).catch(() => {})
    return () => ipcRenderer.removeListener('pens:theme-change', receive)
  },
  accounts: (operation, id, form) => ipcRenderer.invoke('pens:accounts', operation, id, form),
  openStage: () => ipcRenderer.invoke('stage:open'),
  closeStage: () => ipcRenderer.invoke('stage:close'),
  openVidol: () => ipcRenderer.invoke('vidol:open'),
  closeVidol: () => ipcRenderer.invoke('vidol:close'),
})
