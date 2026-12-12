#!/usr/bin/env node
// 开发用：单独起一条 PENS 显示总线（不启动 Electron 面板），方便在浏览器里调舞台。
// 用法：node tools/dev-bus.mjs [--port 0]
// 打印 URL 与令牌；Ctrl-C 退出并清理发现文件。

import { createStageBus } from '../stage-bus.cjs'

const args = process.argv.slice(2)
const portIndex = args.indexOf('--port')
const port = portIndex >= 0 ? Number(args[portIndex + 1]) : 0

const bus = await createStageBus()
console.log(`[dev-bus] url=${bus.url}`)
console.log(`[dev-bus] token=${bus.token}`)
console.log(`[dev-bus] file=${bus.file ?? '(not written)'}`)
if (Number.isFinite(port) && port > 0) {
  console.log(`[dev-bus] 提示：--port 目前只做展示；总线固定用内核分配的端口`)
}

console.log('[dev-bus] 舞台地址示例：')
console.log(`  http://127.0.0.1:3100/#display=1&pensStage=${encodeURIComponent(bus.url)}&pensToken=${bus.token}`)

process.on('SIGINT', async () => {
  await bus.close()
  process.exit(0)
})
process.on('SIGTERM', async () => {
  await bus.close()
  process.exit(0)
})
