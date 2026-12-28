'use strict'

const fs = require('node:fs')
const path = require('node:path')
const { pathToFileURL } = require('node:url')

const local = pathToFileURL(path.join(__dirname,'index.html')).href
function valid(value) {
  return value && typeof value.skin === 'string' && /^[a-z0-9-]{1,64}$/.test(value.skin)
    && typeof value.dark === 'boolean' && Array.isArray(value.colors) && value.colors.length === 8
    && value.colors.every(color => typeof color === 'string' && /^#[0-9a-f]{8}$/.test(color))
}
function trusted(contents) {
  return contents && !contents.isDestroyed() && [local,local+'#accounts'].includes(contents.getURL())
}

// A local snapshot also lets separately launched PENS windows opt into the desktop palette.
function registerTheme({app,ipcMain}, panel, source) {
  const dir = process.env.PENS_HOME || path.join(app.getPath('appData'),'agent-diva-dsh')
  const name = 'pens-theme.json'
  const file = path.join(dir,name)
  let latest = null, sequence = 0
  function publish(value) {
    if (!valid(value)) return false
    const {skin,dark,colors} = value
    if (latest?.skin === skin && latest.dark === dark && colors.every((v,i)=>v===latest.colors[i])) return false
    latest = {skin,dark,colors,sequence:++sequence}
    const view = panel()
    if (trusted(view?.webContents)) view.webContents.send('pens:theme-change',latest)
    return true
  }
  ipcMain.handle('pens:theme', event => {
    if (event.sender !== panel()?.webContents || event.senderFrame !== event.sender.mainFrame || !trusted(event.sender)) return null
    return latest
  })

  function read() {
    try {
      if (fs.statSync(file).size <= 1024) publish(JSON.parse(fs.readFileSync(file,'utf8')))
    } catch { /* No desktop palette yet. Keep the local appearance. */ }
  }
  if (source) {
    ipcMain.on('shell:palette', async (event, value) => {
      const sender = event.sender, frame = event.senderFrame
      if (sender !== source.daily() || !frame || frame !== sender.mainFrame || !valid(value)) return
      try {
        const expected = new URL(await source.origin())
        if (!['http:','https:'].includes(expected.protocol) || sender.isDestroyed() ||
            frame !== sender.mainFrame || new URL(frame.url).origin !== expected.origin || !publish(value)) return
      } catch { return }
      const view = panel()
      if (view) view.setBackgroundColor(value.colors[0].slice(0,7))
      try {
        fs.mkdirSync(dir,{recursive:true})
        fs.writeFileSync(file+'.tmp',JSON.stringify(latest))
        fs.renameSync(file+'.tmp',file)
      } catch { console.warn('[PENS] 无法为独立窗口保存桌面配色') }
    })
  } else {
    try {
      fs.mkdirSync(dir,{recursive:true})
      const watcher = fs.watch(dir,{persistent:false},(_,changed)=>{ if (!changed || changed === name) read() })
      watcher.on('error',()=>watcher.close())
      app.once('before-quit',()=>watcher.close())
    } catch { /* Reading the last known palette still works on a read-only profile. */ }
    read()
  }
}
module.exports = {registerTheme,valid}
