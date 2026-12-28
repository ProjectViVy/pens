// Only the local panel can request account and skill operations. No raw IPC or stored secrets.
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
  skills: (operation, id) => ipcRenderer.invoke('pens:skills', operation, id),
  onSkillsChanged(listener) {
    const changed = () => listener()
    ipcRenderer.on('pens:skills-changed', changed)
    return () => ipcRenderer.removeListener('pens:skills-changed', changed)
  },
  openStage: () => ipcRenderer.invoke('stage:open'),
  openBuddyBrain: () => ipcRenderer.invoke('pens:buddyBrain', 'open'),
  closeBuddyBrain: () => ipcRenderer.invoke('pens:buddyBrain', 'close'),
  onBuddyBrainClosed(listener) {
    ipcRenderer.on('pens:buddyBrain-closed', () => listener())
  },
  openCloudhop: () => ipcRenderer.invoke('pens:cloudhop', 'open'),
  closeCloudhop: () => ipcRenderer.invoke('pens:cloudhop', 'close'),
  onCloudhopClosed(listener) {
    ipcRenderer.on('pens:cloudhop-closed', () => listener())
  },
  closeStage: () => ipcRenderer.invoke('stage:close'),
  openVidol: () => ipcRenderer.invoke('vidol:open'),
  closeVidol: () => ipcRenderer.invoke('vidol:close'),
})
