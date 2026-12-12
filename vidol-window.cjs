'use strict'
// DivaVidol：lobe-vidol 作为独立服务跑，窗口同样交给 app-window.cjs。
// 显示模式：把 PENS 显示总线的地址与令牌放进 URL 的 hash（不进服务端日志），
// 页面里的 StageLink 据此连 SSE；没有总线时退回普通地址（页面照常渲染）。
const { registerAppIpc } = require('./app-window.cjs')
const { ensureVidol } = require('./vidol-session.cjs')

let registered = false

function displayUrl(baseUrl, bus) {
  if (!bus || !bus.url || !bus.token) return baseUrl
  const params = new URLSearchParams({
    display: '1',
    pensStage: bus.url,
    pensToken: bus.token,
  })
  return `${baseUrl}#${params.toString()}`
}

function registerVidolIpc(ipcMain, getStageBus) {
  if (registered) return
  registered = true
  registerAppIpc(ipcMain, {
    id: 'vidol',
    title: 'DivaVidol',
    partition: 'persist:pens-vidol',
    width: 1200,
    height: 840,
    load: async () => {
      const { url } = await ensureVidol()
      const bus = typeof getStageBus === 'function' ? getStageBus() : null
      return displayUrl(url, bus)
    },
  })
}

module.exports = { registerVidolIpc, displayUrl }

