// PENS 显示总线单测：不依赖 Electron，直接 node --test。
// 运行：node --test tools/tests/stage-bus.test.mjs

import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, existsSync } from 'node:fs'
import http from 'node:http'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { test } from 'node:test'

import { createStageBus, validateEvent } from '../../stage-bus.cjs'

const TOKEN = 'test-token-0123456789abcdef01234567'

function startBus(options = {}) {
  return createStageBus({
    token: TOKEN,
    file: false,
    heartbeatMs: 60_000,
    ...options,
  })
}

function request(bus, { method = 'GET', pathname, body, token = TOKEN, headers = {} }) {
  return new Promise((resolve, reject) => {
    const payload = body === undefined ? undefined : Buffer.from(JSON.stringify(body))
    const req = http.request(
      {
        host: '127.0.0.1',
        port: bus.port,
        method,
        path: `${pathname}${token ? `?token=${encodeURIComponent(token)}` : ''}`,
        headers: {
          ...(payload ? { 'Content-Type': 'application/json', 'Content-Length': payload.length } : {}),
          ...headers,
        },
      },
      (res) => {
        const chunks = []
        res.on('data', (chunk) => chunks.push(chunk))
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8')
          let json = null
          try {
            json = text ? JSON.parse(text) : null
          } catch {
            json = null
          }
          resolve({ status: res.statusCode, headers: res.headers, text, json })
        })
      },
    )
    req.on('error', reject)
    if (payload) req.write(payload)
    req.end()
  })
}

function openSse(bus, token = TOKEN) {
  return new Promise((resolve, reject) => {
    const events = []
    const waiters = []
    const req = http.get(
      { host: '127.0.0.1', port: bus.port, path: `/stage/events?token=${encodeURIComponent(token)}` },
      (res) => {
        if (res.statusCode !== 200) {
          res.resume()
          resolve({ status: res.statusCode, events, close: () => req.destroy(), next: () => null })
          return
        }
        let buffer = ''
        res.on('data', (chunk) => {
          buffer += chunk.toString('utf8')
          let index = buffer.indexOf('\n\n')
          while (index !== -1) {
            const frame = buffer.slice(0, index)
            buffer = buffer.slice(index + 2)
            const event = parseFrame(frame)
            if (event) {
              events.push(event)
              const waiter = waiters.shift()
              if (waiter) waiter(event)
            }
            index = buffer.indexOf('\n\n')
          }
        })
        resolve({
          status: res.statusCode,
          headers: res.headers,
          events,
          close: () => req.destroy(),
          next: (timeoutMs = 1000) =>
            new Promise((resolveNext, rejectNext) => {
              const pending = events.shift()
              if (pending) return resolveNext(pending)
              const timer = setTimeout(() => rejectNext(new Error('SSE timeout')), timeoutMs)
              waiters.push((event) => {
                clearTimeout(timer)
                resolveNext(event)
              })
            }),
        })
      },
    )
    req.on('error', reject)
  })
}

function parseFrame(frame) {
  const lines = frame.split('\n')
  let event = null
  let data = null
  for (const line of lines) {
    if (line.startsWith('event: ')) event = line.slice(7)
    if (line.startsWith('data: ')) data = line.slice(6)
  }
  if (!event) return null
  if (event === 'hello') {
    try {
      return { event, data: JSON.parse(data) }
    } catch {
      return { event, data: null }
    }
  }
  try {
    return { event, data: JSON.parse(data) }
  } catch {
    return { event, data: null }
  }
}

test('拒绝无令牌 / 错令牌', async () => {
  const bus = await startBus()
  try {
    const missing = await request(bus, { pathname: '/stage/events', token: '' })
    assert.equal(missing.status, 401)
    const wrong = await request(bus, { pathname: '/stage/health', token: 'nope' })
    assert.equal(wrong.status, 401)
    const postWrong = await request(bus, {
      method: 'POST',
      pathname: '/stage/command',
      token: 'nope',
      body: { type: 'state', state: 'idle' },
    })
    assert.equal(postWrong.status, 401)
  } finally {
    await bus.close()
  }
})

test('连接即收到 hello，并带当前状态', async () => {
  const bus = await startBus()
  try {
    await request(bus, { method: 'POST', pathname: '/stage/command', body: { type: 'state', state: 'thinking' } })
    const sse = await openSse(bus)
    assert.equal(sse.status, 200)
    const hello = await sse.next()
    assert.equal(hello.event, 'hello')
    assert.equal(hello.data.state, 'thinking')
    sse.close()
  } finally {
    await bus.close()
  }
})

test('POST /stage/command 广播到 SSE 客户端', async () => {
  const bus = await startBus()
  try {
    const sse = await openSse(bus)
    await sse.next() // hello
    const response = await request(bus, {
      method: 'POST',
      pathname: '/stage/command',
      body: { type: 'state', state: 'listening', since_epoch_ms: Date.now() },
    })
    assert.equal(response.status, 200)
    assert.equal(response.json.ok, true)
    const event = await sse.next()
    assert.equal(event.event, 'state')
    assert.equal(event.data.state, 'listening')
    sse.close()
  } finally {
    await bus.close()
  }
})

test('坏包：未知类型 / 非法口型 / 超长字幕', async () => {
  const bus = await startBus()
  try {
    const unknown = await request(bus, { method: 'POST', pathname: '/stage/command', body: { type: 'nope' } })
    assert.equal(unknown.status, 400)
    assert.match(unknown.json.error, /unknown event type/)

    const badMouth = await request(bus, {
      method: 'POST',
      pathname: '/stage/command',
      body: { type: 'mouth', utterance_id: 'u1', t_audio_ms: 0, step_ms: 40, values: [0.5, 2] },
    })
    assert.equal(badMouth.status, 400)
    assert.match(badMouth.json.error, /\[0, 1\]/)

    const longCaption = await request(bus, {
      method: 'POST',
      pathname: '/stage/command',
      body: { type: 'caption', text: 'x'.repeat(501) },
    })
    assert.equal(longCaption.status, 400)
    assert.match(longCaption.json.error, /caption\.text/)
  } finally {
    await bus.close()
  }
})

test('speech.begin 必须带 t0_epoch_ms', async () => {
  const bad = validateEvent({ type: 'speech', phase: 'begin', utterance_id: 'u1' })
  assert.equal(bad.ok, false)
  assert.match(bad.error, /t0_epoch_ms/)
  const good = validateEvent({ type: 'speech', phase: 'end', utterance_id: 'u1', reason: 'eos' })
  assert.equal(good.ok, true)
})

test('非法 JSON 与超大 body 被拒绝', async () => {
  const bus = await startBus({ maxBodyBytes: 256 })
  try {
    const badJson = await new Promise((resolve, reject) => {
      const req = http.request(
        {
          host: '127.0.0.1',
          port: bus.port,
          method: 'POST',
          path: `/stage/command?token=${TOKEN}`,
          headers: { 'Content-Type': 'application/json' },
        },
        (res) => {
          const chunks = []
          res.on('data', (chunk) => chunks.push(chunk))
          res.on('end', () => resolve({ status: res.statusCode, text: Buffer.concat(chunks).toString('utf8') }))
        },
      )
      req.on('error', reject)
      req.write('{"type":')
      req.end()
    })
    assert.equal(badJson.status, 400)

    const huge = await new Promise((resolve, reject) => {
      const req = http.request(
        {
          host: '127.0.0.1',
          port: bus.port,
          method: 'POST',
          path: `/stage/command?token=${TOKEN}`,
          headers: { 'Content-Type': 'application/json' },
        },
        (res) => {
          const chunks = []
          res.on('data', (chunk) => chunks.push(chunk))
          res.on('end', () => resolve({ status: res.statusCode }))
        },
      )
      req.on('error', () => resolve({ status: 413 })) // 我们 server 端 destroy 时客户端可能拿不到响应
      req.write(Buffer.alloc(1024, 0x61))
      req.end()
    })
    assert.ok(huge.status === 413, `expected 413, got ${huge.status}`)
  } finally {
    await bus.close()
  }
})

test('限速：超过 ratePerSecond 返回 429', async () => {
  const bus = await startBus({ ratePerSecond: 3 })
  try {
    const statuses = []
    for (let i = 0; i < 5; i += 1) {
      const res = await request(bus, {
        method: 'POST',
        pathname: '/stage/command',
        body: { type: 'state', state: 'idle' },
      })
      statuses.push(res.status)
    }
    assert.deepEqual(statuses.slice(0, 3), [200, 200, 200])
    assert.equal(statuses[3], 429)
  } finally {
    await bus.close()
  }
})

test('health 反映连接数与计数', async () => {
  const bus = await startBus()
  try {
    const sse = await openSse(bus)
    await sse.next()
    await request(bus, {
      method: 'POST',
      pathname: '/stage/command',
      body: { type: 'state', state: 'speaking' },
    })
    const health = await request(bus, { pathname: '/stage/health' })
    assert.equal(health.status, 200)
    assert.equal(health.json.clients, 1)
    assert.equal(health.json.received, 1)
    assert.equal(health.json.lastState, 'speaking')
    sse.close()
  } finally {
    await bus.close()
  }
})

test('发现文件写入与清理', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'pens-stage-bus-'))
  const file = path.join(dir, 'stage-bus.json')
  const bus = await createStageBus({ token: TOKEN, file, heartbeatMs: 60_000 })
  try {
    assert.equal(bus.file, file)
    assert.ok(existsSync(file))
    const written = JSON.parse(readFileSync(file, 'utf8'))
    assert.equal(written.port, bus.port)
    assert.equal(written.token, TOKEN)
  } finally {
    await bus.close()
    assert.equal(existsSync(file), false)
    rmSync(dir, { recursive: true, force: true })
  }
})

test('close 幂等，且会断开 SSE', async () => {
  const bus = await startBus()
  const sse = await openSse(bus)
  await sse.next()
  await bus.close()
  await bus.close()
  assert.equal(bus.health().clients, 0)
  sse.close()
})
