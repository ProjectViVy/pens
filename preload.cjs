// Only the local panel can request account operations. No raw IPC or stored secrets.
const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('pens', {
  accounts: (operation, id, form) => ipcRenderer.invoke('pens:accounts', operation, id, form),
  openStage: () => ipcRenderer.invoke('stage:open'),
  closeStage: () => ipcRenderer.invoke('stage:close'),
  openVidol: () => ipcRenderer.invoke('vidol:open'),
  closeVidol: () => ipcRenderer.invoke('vidol:close'),
})
