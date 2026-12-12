#!/usr/bin/env node
// PENS 显示总线发送器：在没有 DIVA 的情况下驱动舞台（演示、联调、验收）。
//
// 用法：
//   node tools/stage-send.mjs demo
//   node tools/stage-send.mjs state speaking
//   node tools/stage-send.mjs caption "你好"
//   node tools/stage-send.mjs perform expression happy
//   node tools/stage-send.mjs perform motion greeting
//   node tools/stage-send.mjs speech begin <utteranceId>
//   node tools/stage-send.mjs stop user
//   node tools/stage-send.mjs health
//
// 发现文件默认 %LOCALAPPDATA%\pens\stage-bus.json；可用 PENS_STAGE_BUS_FILE 覆盖。
// 也可用 PENS_STAGE_URL / PENS_STAGE_TOKEN 直接指定。

import { readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import path from 'node:path'

function discoveryPath() {
  if (process.env.PENS_STAGE_BUS_FILE) return process.env.PENS_STAGE_BUS_FILE
  const base = process.env.LOCALAPPDATA || path.join(homedir(), 'AppData', 'Local')
  return path.join(base, 'pens', 'stage-bus.json')
}

function loadBus() {
  if (process.env.PENS_STAGE_URL && process.env.PENS_STAGE_TOKEN) {
    return { url: process.env.PENS_STAGE_URL, token: process.env.PENS_STAGE_TOKEN }
  }
  const file = discoveryPath()
  let raw
  try {
    raw = readFileSync(file, 'utf8')
  } catch {
    throw new Error(`找不到总线发现文件：${file}（PENS 面板在跑吗？）`)
  }
  let parsed
  try {
    parsed = JSON.parse(raw)
  } catch {
    throw new Error(`发现文件不是合法 JSON：${file}`)
  }
  const url = parsed.url || (parsed.port ? `http://127.0.0.1:${parsed.port}` : '')
  const token = parsed.token || ''
  if (!url || !token) throw new Error(`发现文件缺 url/token：${file}`)
  return { url, token }
}

async function post(bus, event) {
  const response = await fetch(`${bus.url}/stage/command?token=${encodeURIComponent(bus.token)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(event),
  })
  const text = await response.text()
  let json = null
  try {
    json = text ? JSON.parse(text) : null
  } catch {
    json = null
  }
  if (!response.ok) {
    throw new Error(`${event.type} 被拒绝（HTTP ${response.status}）：${json?.error ?? text}`)
  }
  return json
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

function demoEnvelope(durationMs = 3000, stepMs = 40) {
  const values = []
  const count = Math.floor(durationMs / stepMs)
  for (let i = 0; i < count; i += 1) {
    const t = i * stepMs
    // 三个音节一组，留一点静默，口型才看得出开合
    const gate = t % 1000 < 760 ? 1 : 0
    const wave = Math.abs(Math.sin((t / 120) * Math.PI))
    values.push(Math.min(1, wave * 0.85 * gate))
  }
  return { values, stepMs }
}

async function runDemo(bus, durationMs = 3000) {
  const utterance = `demo-${Date.now()}`
  const stepMs = 40
  const startAt = Date.now() + 500

  console.log(`[demo] utterance=${utterance} 预计 ${durationMs}ms`)

  await post(bus, { type: 'state', state: 'speaking' })
  await post(bus, { type: 'caption', text: '你好，我是 DIVA。这是 PENS 显示总线的演示。', final: true })
  await post(bus, { type: 'perform', name: 'expression', args: { expression: 'happy' } })
  await post(bus, { type: 'perform', name: 'motion', args: { motion: 'greeting' } })
  await post(bus, {
    type: 'speech',
    phase: 'begin',
    utterance_id: utterance,
    t0_epoch_ms: startAt,
    output_latency_ms: 0,
    duration_ms: durationMs,
  })

  const { values } = demoEnvelope(durationMs, stepMs)
  const batch = 10
  for (let index = 0; index < values.length; index += batch) {
    const slice = values.slice(index, index + batch)
    await post(bus, {
      type: 'mouth',
      utterance_id: utterance,
      t_audio_ms: index * stepMs,
      step_ms: stepMs,
      values: slice,
    })
  }
  console.log(`[demo] 已发送 ${values.length} 个口型采样`)

  await sleep(Math.max(0, startAt - Date.now()) + durationMs + 250)
  await post(bus, { type: 'speech', phase: 'end', utterance_id: utterance, reason: 'eos' })
  await post(bus, { type: 'caption', text: '', final: true }).catch(() => {
    // caption 不允许空串；演示结束时用 stop 清字幕
  })
  await post(bus, { type: 'stop', reason: 'demo-end' })
  await post(bus, { type: 'state', state: 'idle' })
  console.log('[demo] 结束')
}

async function runHold(bus, seconds = 30) {
  const utterance = `hold-${Date.now()}`
  const stepMs = 40
  const batchValues = 25
  const startAt = Date.now()

  console.log(`[hold] utterance=${utterance} ${seconds}s`)
  await post(bus, { type: 'state', state: 'speaking' })
  await post(bus, { type: 'caption', text: '显示总线连接正常。这是持续口型演示。', final: true })
  await post(bus, { type: 'perform', name: 'expression', args: { expression: 'happy' } })
  await post(bus, {
    type: 'speech',
    phase: 'begin',
    utterance_id: utterance,
    t0_epoch_ms: startAt,
    output_latency_ms: 0,
  })

  const deadline = Date.now() + seconds * 1000
  let cursor = 0
  let captionTick = 0
  while (Date.now() < deadline) {
    const values = []
    for (let i = 0; i < batchValues; i += 1) {
      const t = (cursor + i) * stepMs
      values.push(Math.min(1, Math.abs(Math.sin((t / 110) * Math.PI)) * 0.9))
    }
    await post(bus, {
      type: 'mouth',
      utterance_id: utterance,
      t_audio_ms: cursor * stepMs,
      step_ms: stepMs,
      values,
    })
    // 后连上的页面错过开头那条 caption，定期重发一次（幂等展示）
    if (captionTick % 3 === 0) {
      await post(bus, { type: 'caption', text: '显示总线连接正常。这是持续口型演示。', final: true })
    }
    captionTick += 1
    cursor += batchValues
    await sleep(900)
  }

  await post(bus, { type: 'speech', phase: 'end', utterance_id: utterance, reason: 'eos' })
  await post(bus, { type: 'stop', reason: 'hold-end' })
  await post(bus, { type: 'state', state: 'idle' })
  console.log('[hold] 结束')
}

async function main(argv) {
  const [command, ...rest] = argv
  const bus = loadBus()

  if (!command || command === 'help' || command === '--help') {
    console.log('用法: node tools/stage-send.mjs <demo|state|caption|perform|speech|mouth|stop|health> [参数]')
    return
  }

  if (command === 'demo') {
    await runDemo(bus, Number(rest[0]) || 3000)
    return
  }

  if (command === 'hold') {
    await runHold(bus, Number(rest[0]) || 30)
    return
  }

  if (command === 'state') {
    const state = rest[0]
    if (!state) throw new Error('用法: state <idle|listening|thinking|speaking>')
    console.log(await post(bus, { type: 'state', state }))
    return
  }

  if (command === 'caption') {
    const text = rest.join(' ').trim()
    if (!text) throw new Error('用法: caption <文本>')
    console.log(await post(bus, { type: 'caption', text, final: true }))
    return
  }

  if (command === 'perform') {
    const [name, value] = rest
    if (!name || !value) throw new Error('用法: perform <expression|motion|gesture> <值>')
    const args = name === 'expression' ? { expression: value } : { motion: value }
    console.log(await post(bus, { type: 'perform', name, args }))
    return
  }

  if (command === 'speech') {
    const [phase, utteranceId, t0] = rest
    if (!phase) throw new Error('用法: speech <begin|end> [utteranceId] [t0_epoch_ms]')
    const event = { type: 'speech', phase, utterance_id: utteranceId || `manual-${Date.now()}` }
    if (phase === 'begin') event.t0_epoch_ms = Number(t0) || Date.now() + 200
    console.log(await post(bus, event))
    return
  }

  if (command === 'mouth') {
    const utteranceId = rest[0] || `manual-${Date.now()}`
    const { values } = demoEnvelope()
    console.log(
      await post(bus, {
        type: 'mouth',
        utterance_id: utteranceId,
        t_audio_ms: 0,
        step_ms: 40,
        values,
      }),
    )
    return
  }

  if (command === 'stop') {
    console.log(await post(bus, { type: 'stop', reason: rest[0] || 'user' }))
    return
  }

  if (command === 'health') {
    const response = await fetch(`${bus.url}/stage/health?token=${encodeURIComponent(bus.token)}`)
    console.log(await response.text())
    return
  }

  throw new Error(`未知命令：${command}`)
}

main(process.argv.slice(2)).catch((error) => {
  console.error(`[stage-send] ${error.message}`)
  process.exitCode = 1
})
