'use strict'
const { existsSync } = require('node:fs')
const { setGlobalProxyFromEnv } = require('node:http')
const { join } = require('node:path')
const { pathToFileURL } = require('node:url')

async function manager(shell, packaged) {
  const { createAccounts, hostConnection } = await import('./host/accounts.mjs')
  const { resolveDefaultPensHome } = await import('./host/host.mjs')
  const scripts = join(__dirname, '..', '..', 'scripts')
  const launcher = join(scripts, 'pens.mjs')
  const local = !packaged && existsSync(launcher)
    ? await import(pathToFileURL(join(scripts, 'lib', 'pens.mjs')).href) : null
  const home = local?.pensHome || resolveDefaultPensHome()
  const proxy = { ...process.env }
  for (const key of Object.keys(proxy)) {
    if (/^https?_proxy$/i.test(key) && /^[\w.-]+:\d+$/.test(proxy[key])) proxy[key] = 'http://' + proxy[key]
  }
  setGlobalProxyFromEnv(proxy)
  return createAccounts({
    home, fallback: local?.localGoogle, connect: hostConnection(home, local && launcher),
    open: async href => {
      const url = new URL(href)
      if (url.protocol !== 'http:' || url.hostname !== '127.0.0.1' || !url.port ||
          url.pathname !== '/start' || url.search || url.hash || url.username || url.password) throw Error('Invalid auth URL')
      await shell.openExternal(url.href)
    },
  })
}

function registerAccounts({ app, ipcMain, shell }, panel) {
  const trusted = pathToFileURL(join(__dirname, 'index.html')).href
  let ready
  ipcMain.handle('pens:accounts', async (event, operation, id, form) => {
    if (event.sender !== panel() || !event.senderFrame ||
        event.senderFrame !== event.sender.mainFrame || ![trusted, trusted + '#accounts'].includes(event.senderFrame.url)) {
      throw Error('PENS panel required')
    }
    try {
      ready ??= manager(shell, app.isPackaged)
      return await (await ready)(operation, id, form)
    } catch {
      return { error: 'ACCOUNT_OPERATION_FAILED' }
    }
  })
}

module.exports = { registerAccounts }
