'use strict'
// 本地显示总线：PENS 主进程 ←→ 舞台页面（DivaVidol 显示模式）。
//
// 设计口径见 docs/research/pens-audio-bus-msp.md v0.2.0：
//   - 音频不过这条线；这里只传显示事件（state / perform / speech / mouth / caption / stop）。
//   - 只绑 127.0.0.1；启动生成一次性令牌；事件 schema 与 msp/stage 对齐，
//     下一轮 MSP stage 节点只需把 signal 翻译成同样的对象再 publish。
//   - 页面用 EventSource 读 GET /stage/events；发送器/面板/测试用 POST /stage/command。
//
// 这个文件不 require electron：可以 `node --test` 单独跑。

const http = require('node:http')
const crypto = require('node:crypto')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const DEFAULT_HEARTBEAT_MS = 25_000
const DEFAULT_MAX_BODY_BYTES = 64 * 1024
const DEFAULT_RATE_PER_SECOND = 200
const DEFAULT_CLIENT_QUEUE = 200
const MAX_MOUTH_VALUES = 200
const MAX_CAPTION_CHARS = 500
const MAX_ID_CHARS = 64

const EVENT_TYPES = new Set(['state', 'perform', 'speech', 'mouth', 'caption', 'stop'])
const STATES = new Set(['idle', 'listening', 'thinking', 'speaking'])
const PERFORM_NAMES = new Set(['expression', 'motion', 'gesture'])
const PHASES = new Set(['begin', 'end'])

const MIME_JSON = 'application/json; charset=utf-8'
const MIME_EVENTS = 'text/event-stream; charset=utf-8'

function isPlainObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isFiniteNumber(value) {
  return typeof value === 'number' && Number.isFinite(value)
}

function isShortString(value, max = MAX_ID_CHARS) {
  return typeof value === 'string' && value.length > 0 && value.length <= max
}

function optionalString(value, max = MAX_ID_CHARS) {
  if (value === undefined || value === null) return true
  return typeof value === 'string' && value.length <= max
}

function optionalNumber(value) {
  if (value === undefined || value === null) return true
  return isFiniteNumber(value)
}

/**
 * 事件校验：只认白名单类型与字段；未知字段保留（前向兼容），未知类型拒绝。
 * @returns {{ok:true,event:object}|{ok:false,error:string}}
 */
function validateEvent(raw) {
  if (!isPlainObject(raw)) return { ok: false, error: 'event must be an object' }
  const type = raw.type
  if (typeof type !== 'string' || !EVENT_TYPES.has(type)) {
    return { ok: false, error: `unknown event type: ${String(type)}` }
  }
  const event = { ...raw, type }

  if (type === 'state') {
    if (!STATES.has(event.state)) return { ok: false, error: 'state must be idle|listening|thinking|speaking' }
    if (!optionalNumber(event.since_epoch_ms)) return { ok: false, error: 'since_epoch_ms must be a finite number' }
    return { ok: true, event }
  }

  if (type === 'perform') {
    if (!PERFORM_NAMES.has(event.name)) return { ok: false, error: 'perform.name must be expression|motion|gesture' }
    if (!optionalString(event.id, MAX_ID_CHARS)) return { ok: false, error: 'perform.id is too long' }
    if (event.args !== undefined && !isPlainObject(event.args)) return { ok: false, error: 'perform.args must be an object' }
    if (!optionalNumber(event.duration_ms)) return { ok: false, error: 'perform.duration_ms must be a finite number' }
    if (!optionalNumber(event.priority)) return { ok: false, error: 'perform.priority must be a finite number' }
    return { ok: true, event }
  }

  if (type === 'speech') {
    if (!PHASES.has(event.phase)) return { ok: false, error: 'speech.phase must be begin|end' }
    if (!isShortString(event.utterance_id, MAX_ID_CHARS)) return { ok: false, error: 'speech.utterance_id is required' }
    if (!optionalNumber(event.t0_epoch_ms)) return { ok: false, error: 'speech.t0_epoch_ms must be a finite number' }
    if (!optionalNumber(event.output_latency_ms)) return { ok: false, error: 'speech.output_latency_ms must be a finite number' }
    if (!optionalNumber(event.duration_ms)) return { ok: false, error: 'speech.duration_ms must be a finite number' }
    if (!optionalString(event.reason, MAX_ID_CHARS)) return { ok: false, error: 'speech.reason is too long' }
    if (event.phase === 'begin' && !isFiniteNumber(event.t0_epoch_ms)) {
      return { ok: false, error: 'speech.begin requires t0_epoch_ms' }
    }
    return { ok: true, event }
  }

  if (type === 'mouth') {
    if (!isShortString(event.utterance_id, MAX_ID_CHARS)) return { ok: false, error: 'mouth.utterance_id is required' }
    if (!isFiniteNumber(event.t_audio_ms) || event.t_audio_ms < 0) return { ok: false, error: 'mouth.t_audio_ms must be >= 0' }
    if (!isFiniteNumber(event.step_ms) || event.step_ms <= 0 || event.step_ms > 200) {
      return { ok: false, error: 'mouth.step_ms must be in (0, 200]' }
    }
    if (!Array.isArray(event.values) || event.values.length === 0 || event.values.length > MAX_MOUTH_VALUES) {
      return { ok: false, error: `mouth.values must be 1..${MAX_MOUTH_VALUES} numbers` }
    }
    for (const value of event.values) {
      if (!isFiniteNumber(value) || value < 0 || value > 1) {
        return { ok: false, error: 'mouth.values must be numbers in [0, 1]' }
      }
    }
    return { ok: true, event }
  }

  if (type === 'caption') {
    if (typeof event.text !== 'string' || event.text.length === 0 || event.text.length > MAX_CAPTION_CHARS) {
      return { ok: false, error: `caption.text must be 1..${MAX_CAPTION_CHARS} chars` }
    }
    if (!optionalString(event.utterance_id, MAX_ID_CHARS)) return { ok: false, error: 'caption.utterance_id is too long' }
    if (event.final !== undefined && typeof event.final !== 'boolean') return { ok: false, error: 'caption.final must be a boolean' }
    if (!optionalNumber(event.t_audio_ms)) return { ok: false, error: 'caption.t_audio_ms must be a finite number' }
    return { ok: true, event }
  }

  if (type === 'stop') {
    if (!optionalString(event.utterance_id, MAX_ID_CHARS)) return { ok: false, error: 'stop.utterance_id is too long' }
    if (!optionalString(event.reason, MAX_ID_CHARS)) return { ok: false, error: 'stop.reason is too long' }
    return { ok: true, event }
  }

  return { ok: false, error: 'unreachable' }
}

function defaultDiscoveryFile() {
  const base = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local')
  return path.join(base, 'pens', 'stage-bus.json')
}

function safeEqual(given, expected) {
  const a = Buffer.from(String(given))
  const b = Buffer.from(String(expected))
  if (a.length !== b.length) return false
  try {
    return crypto.timingSafeEqual(a, b)
  } catch {
    return false
  }
}

function serialize(event) {
  return `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`
}

function writeJson(res, status, body) {
  const payload = JSON.stringify(body)
  res.writeHead(status, {
    'Content-Type': MIME_JSON,
    'Content-Length': Buffer.byteLength(payload),
    'Cache-Control': 'no-store',
    'Access-Control-Allow-Origin': '*',
  })
  res.end(payload)
}

/**
 * 建总线。返回 { token, port, url, publish, close, health, file }。
 * @param {object} [options]
 * @param {string} [options.token] 固定令牌（测试用）；缺省随机 32 hex
 * @param {string|false} [options.file] 发现文件路径；false 表示不写（测试用）
 * @param {number} [options.heartbeatMs]
 * @param {number} [options.maxBodyBytes]
 * @param {number} [options.ratePerSecond]
 * @param {number} [options.clientQueue]
 * @param {{info?:Function,warn?:Function,error?:Function}} [options.logger]
 */
async function createStageBus(options = {}) {
  const token = options.token || crypto.randomBytes(16).toString('hex')
  const heartbeatMs = options.heartbeatMs ?? DEFAULT_HEARTBEAT_MS
  const maxBodyBytes = options.maxBodyBytes ?? DEFAULT_MAX_BODY_BYTES
  const ratePerSecond = options.ratePerSecond ?? DEFAULT_RATE_PER_SECOND
  const clientQueueLimit = options.clientQueue ?? DEFAULT_CLIENT_QUEUE
  const filePath = options.file === undefined ? defaultDiscoveryFile() : options.file
  const logger = options.logger || console

  const clients = new Set()
  let received = 0
  let dropped = 0
  let lastEventAt = 0
  let lastState = 'idle'
  let lastUtterance = null
  let closed = false
  let rateWindowStart = Date.now()
  let rateWindowCount = 0

  const server = http.createServer((req, res) => {
    const url = new URL(req.url || '/', 'http://127.0.0.1')

    // CORS：只服务本机页面；令牌才是边界。
    res.setHeader('Access-Control-Allow-Origin', '*')
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization')
    res.setHeader('Access-Control-Max-Age', '600')
    if (req.method === 'OPTIONS') {
      res.writeHead(204)
      res.end()
      return
    }

    if (url.pathname !== '/stage/events' && url.pathname !== '/stage/command' && url.pathname !== '/stage/health') {
      writeJson(res, 404, { ok: false, error: 'not_found' })
      return
    }

    if (!safeEqual(url.searchParams.get('token') || '', token)) {
      writeJson(res, 401, { ok: false, error: 'unauthorized' })
      return
    }

    if (url.pathname === '/stage/health') {
      if (req.method !== 'GET') {
        writeJson(res, 405, { ok: false, error: 'method_not_allowed' })
        return
      }
      writeJson(res, 200, {
        ok: true,
        clients: clients.size,
        received,
        dropped,
        lastEventAt,
        lastState,
        lastUtterance,
        uptimeMs: Date.now() - startedAt,
      })
      return
    }

    if (url.pathname === '/stage/events') {
      if (req.method !== 'GET') {
        writeJson(res, 405, { ok: false, error: 'method_not_allowed' })
        return
      }
      res.writeHead(200, {
        'Content-Type': MIME_EVENTS,
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
        'X-Accel-Buffering': 'no',
        'Access-Control-Allow-Origin': '*',
      })
      res.write('retry: 3000\n\n')
      const client = { res, queue: [], writing: false }
      clients.add(client)
      enqueue(client, serialize({
        type: 'hello',
        state: lastState,
        last_utterance: lastUtterance,
        received,
      }), false)
      req.on('close', () => {
        clients.delete(client)
      })
      res.on('error', () => {
        clients.delete(client)
      })
      return
    }

    // POST /stage/command
    if (req.method !== 'POST') {
      writeJson(res, 405, { ok: false, error: 'method_not_allowed' })
      return
    }
    const chunks = []
    let size = 0
    let aborted = false
    req.on('data', (chunk) => {
      if (aborted) return
      size += chunk.length
      if (size > maxBodyBytes) {
        aborted = true
        writeJson(res, 413, { ok: false, error: 'payload_too_large' })
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => {
      if (aborted) return
      let raw
      try {
        raw = JSON.parse(Buffer.concat(chunks).toString('utf8'))
      } catch {
        writeJson(res, 400, { ok: false, error: 'invalid_json' })
        return
      }
      const validated = validateEvent(raw)
      if (!validated.ok) {
        writeJson(res, 400, { ok: false, error: validated.error })
        return
      }
      if (!allowRate()) {
        writeJson(res, 429, { ok: false, error: 'rate_limited' })
        return
      }
      const result = publishEvent(validated.event)
      writeJson(res, 200, { ok: true, clients: clients.size, received: result.received })
    })
  })

  const startedAt = Date.now()

  function allowRate() {
    const now = Date.now()
    if (now - rateWindowStart >= 1000) {
      rateWindowStart = now
      rateWindowCount = 0
    }
    if (rateWindowCount >= ratePerSecond) return false
    rateWindowCount += 1
    return true
  }

  function flush(client) {
    if (client.writing || closed) return
    client.writing = true
    while (client.queue.length > 0) {
      const frame = client.queue.shift()
      const ok = client.res.write(frame)
      if (!ok) {
        client.res.once('drain', () => {
          client.writing = false
          flush(client)
        })
        return
      }
    }
    client.writing = false
  }

  function enqueue(client, frame, countDropped = true) {
    client.queue.push(frame)
    while (client.queue.length > clientQueueLimit) {
      client.queue.shift()
      if (countDropped) dropped += 1
    }
    flush(client)
  }

  function publishEvent(event) {
    const e = { ...event }
    delete e.__validated
    received += 1
    lastEventAt = Date.now()
    if (e.type === 'state') lastState = e.state
    if (e.type === 'speech' && e.phase === 'begin' && typeof e.utterance_id === 'string') lastUtterance = e.utterance_id
    if (e.type === 'stop') lastUtterance = null
    const frame = serialize(e)
    for (const client of clients) enqueue(client, frame)
    return { received }
  }

  /** 校验并广播；返回 {ok,error?,clients,received}。 */
  function publish(raw) {
    if (closed) return { ok: false, error: 'bus_closed' }
    const validated = validateEvent(raw)
    if (!validated.ok) return { ok: false, error: validated.error }
    const { received: total } = publishEvent(validated.event)
    return { ok: true, clients: clients.size, received: total }
  }

  const heartbeat = setInterval(() => {
    for (const client of clients) {
      try {
        client.res.write(': ping\n\n')
      } catch {
        clients.delete(client)
      }
    }
  }, heartbeatMs)
  if (typeof heartbeat.unref === 'function') heartbeat.unref()

  await new Promise((resolve, reject) => {
    const onError = (error) => {
      server.removeListener('listening', onListening)
      reject(error)
    }
    const onListening = () => {
      server.removeListener('error', onError)
      resolve()
    }
    server.once('error', onError)
    server.once('listening', onListening)
    server.listen(0, '127.0.0.1')
  })

  const address = server.address()
  const port = typeof address === 'object' && address ? address.port : 0
  const url = `http://127.0.0.1:${port}`

  let writtenFile = false
  if (filePath) {
    try {
      fs.mkdirSync(path.dirname(filePath), { recursive: true })
      const payload = JSON.stringify({
        pid: process.pid,
        port,
        url,
        token,
        started_at: new Date(startedAt).toISOString(),
      })
      const temp = `${filePath}.${process.pid}.tmp`
      fs.writeFileSync(temp, payload, { encoding: 'utf8', mode: 0o600 })
      fs.renameSync(temp, filePath)
      writtenFile = true
    } catch (error) {
      logger.warn?.(`[stage-bus] 发现文件写不了（继续跑）：${error?.message ?? error}`)
    }
  }

  async function close() {
    if (closed) return
    closed = true
    clearInterval(heartbeat)
    for (const client of clients) {
      try {
        client.res.end()
      } catch {
        /* 已经断开 */
      }
    }
    clients.clear()
    try {
      server.closeAllConnections?.()
    } catch {
      /* 旧 Node 没有这个方法 */
    }
    await new Promise((resolve) => {
      try {
        server.close(() => resolve())
      } catch {
        resolve()
      }
    })
    if (writtenFile && filePath) {
      try {
        const current = JSON.parse(fs.readFileSync(filePath, 'utf8'))
        if (current.port === port && current.token === token) fs.rmSync(filePath, { force: true })
      } catch {
        /* 文件已经被删或换人写了 */
      }
    }
  }

  logger.info?.(`[stage-bus] listening ${url}`)

  return {
    token,
    port,
    url,
    file: writtenFile ? filePath : null,
    publish,
    close,
    health: () => ({
      ok: true,
      clients: clients.size,
      received,
      dropped,
      lastEventAt,
      lastState,
      lastUtterance,
      uptimeMs: Date.now() - startedAt,
    }),
  }
}

module.exports = {
  createStageBus,
  validateEvent,
  defaultDiscoveryFile,
  DEFAULT_MAX_BODY_BYTES,
  DEFAULT_RATE_PER_SECOND,
}
