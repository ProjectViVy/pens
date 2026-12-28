'use strict'
const { existsSync } = require('node:fs')
const { setGlobalProxyFromEnv } = require('node:http')
const { join } = require('node:path')
const { pathToFileURL } = require('node:url')

async function manager({ app, shell, dialog, BrowserWindow, session }, panel) {
  const { createSkillManager } = await import('./host/skill-manager.mjs')
  const { createAccounts, hostConnection } = await import('./host/accounts.mjs')
  const { resolveDefaultPensHome } = await import('./host/host.mjs')
  const scripts = join(__dirname, '..', '..', 'scripts')
  const launcher = join(scripts, 'pens.mjs')
  const local = !app.isPackaged && existsSync(launcher)
    ? await import(pathToFileURL(join(scripts, 'lib', 'pens.mjs')).href) : null
  const home = local?.pensHome || resolveDefaultPensHome()
  const proxy = { ...process.env }
  for (const key of Object.keys(proxy)) {
    if (/^https?_proxy$/i.test(key) && /^[\w.-]+:\d+$/.test(proxy[key])) proxy[key] = 'http://' + proxy[key]
  }
  setGlobalProxyFromEnv(proxy)
  const connect = hostConnection(home, local && launcher)
  const accounts = createAccounts({
    home, fallback: local?.localGoogle, connect,
    open: async href => {
      const url = new URL(href)
      if (url.protocol !== 'http:' || url.hostname !== '127.0.0.1' || !url.port ||
          url.pathname !== '/start' || url.search || url.hash || url.username || url.password) throw Error('Invalid auth URL')
      await shell.openExternal(url.href)
    },
  })
  const owner = () => BrowserWindow.fromWebContents(panel()) || BrowserWindow.getFocusedWindow()
  const skills = createSkillManager({
    home,
    connect: async () => {
      const client = await connect()
      client.onManifestUpdate = () => {
        const view = panel()
        if (view && !view.isDestroyed()) view.send('pens:skills-changed')
      }
      return client
    },
    async pick() {
      const result = await dialog.showOpenDialog(owner(), {
        title:'选择含 SKILL.md 或纯技能包清单的文件夹', buttonLabel:'导入并启用', properties:['openDirectory'],
      })
      if (!result.canceled) return result.filePaths[0]
    },
    async confirm(title,count) {
      const {response} = await dialog.showMessageBox(owner(), {
        type:'question', buttons:['取消','移除'], defaultId:0, cancelId:0, noLink:true,
        message:'移除「'+title+'」？',
        detail:'此包中的 '+count+' 个技能将从 PENS 移除。已安装的文件会移入 removed-skills 目录，导入来源保持不变。',
      })
      return response === 1
    },
    reveal: dir => shell.openPath(dir),
  })
  async function cloudhop(operation) {
    const { openAppWindow, closeAppWindow } = require('./app-window.cjs')
    if (operation === 'close') {
      closeAppWindow('cloudhop')
      return { ok: true }
    }
    if (operation !== 'open') return { ok: false }
    const { cloudhopUrl } = await import('./host/cloudhop.mjs')
    const source = join(app.isPackaged ? process.resourcesPath : join(__dirname, '..'), 'cloudhop')
    const url = await cloudhopUrl({ home, source, connect })
    await openAppWindow({
      id: 'cloudhop', title: '云端快递', url, partition: 'pens-cloudhop', width: 1100, height: 660,
      onClosed() {
        const view = panel()
        if (view && !view.isDestroyed()) view.send('pens:cloudhop-closed')
      },
    })
    return { ok: true }
  }
  async function buddyBrain(operation) {
    const { openAppWindow, closeAppWindow } = require('./app-window.cjs')
    const id = 'buddy-brain'
    if (operation === 'close') {
      closeAppWindow(id)
      return { ok: true }
    }
    if (operation !== 'open') return { ok: false }
    const source = app.isPackaged ? join(process.resourcesPath, id) : join(__dirname, '..', id, 'dist', id)
    if (!app.isPackaged && !existsSync(join(source, 'pens-bundle.json'))) {
      const build = join(scripts, 'setup-buddy-brain.mjs')
      const execute = require('node:util').promisify(require('node:child_process').execFile)
      await execute(process.env.DIVA_SHELL_NODE || 'node', [build, '--if-missing'], { windowsHide: true })
    }
    const { buddySurface } = await import('./host/buddy-brain.mjs')
    const { url, authorize, stop } = await buddySurface({ home, source, connect })
    const partition = 'pens-buddy-brain'
    const requests = session.fromPartition(partition).webRequest
    requests.onBeforeSendHeaders(authorize)
    await openAppWindow({
      id, title: 'Buddy Brain', url, partition, width: 1360, height: 900, minWidth: 880, minHeight: 630,
      onClosed() {
        requests.onBeforeSendHeaders(null)
        void stop()
        const view = panel()
        if (view && !view.isDestroyed()) view.send('pens:buddyBrain-closed')
      },
    })
    return { ok: true }
  }
  return {accounts,skills,cloudhop,buddyBrain}
}

function registerPanel(electron, panel) {
  const trusted = pathToFileURL(join(__dirname, 'index.html')).href
  let ready
  for (const key of ['accounts','skills','cloudhop','buddyBrain']) {
    electron.ipcMain.handle('pens:'+key, async (event, operation, id, form) => {
      if (event.sender !== panel() || !event.senderFrame ||
          event.senderFrame !== event.sender.mainFrame || ![trusted, trusted + '#accounts'].includes(event.senderFrame.url)) {
        throw Error('PENS panel required')
      }
      try {
        ready ??= manager(electron, panel)
        return await (await ready)[key](operation, id, form)
      } catch {
        if (key === 'cloudhop') return { ok: false, error: '请检查云端快递应用包和 PENS 连接' }
        if (key === 'buddyBrain') return { ok: false, error: '请检查 Buddy Brain 应用包、Node.js 和 PENS 连接' }
        return { error: key === 'accounts' ? 'ACCOUNT_OPERATION_FAILED' : 'UNAVAILABLE' }
      }
    })
  }
}

module.exports = { registerPanel }
