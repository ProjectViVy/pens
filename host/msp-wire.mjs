/**
 * MSP wire protocol (server & client, zero dependencies).
 * Compatible with msp-py / msp-ts / dsh-msp:
 *   - 4-byte big-endian length prefix + UTF-8 JSON
 *   - 8 top-level fields: type, source, pattern, target, path, reqid, payload, timestamp
 *   - Auth extension (docs/pens.md v0.2 §6.1): HELLO carries payload.auth.token on loopback
 */
import net from 'node:net'

export const MSP_TYPES = Object.freeze({
  HELLO: 'hello',
  ACK: 'ack',
  SIGNAL: 'signal',
  TOOL_CALL: 'tool_call',
  TOOL_RESULT: 'tool_result',
  MANIFEST_UPDATE: 'manifest_update',
  PING: 'ping',
  PONG: 'pong',
  ERROR: 'error',
})

const MAX_FRAME_BYTES = 64 * 1024 * 1024

export function makeFrame(type, source, opts = {}) {
  return {
    type,
    source,
    pattern: opts.pattern ?? null,
    target: opts.target ?? null,
    path: opts.path ?? null,
    reqid: opts.reqid ?? null,
    payload: opts.payload ?? {},
    timestamp: Date.now() / 1000,
  }
}

export function encodeFrame(msg) {
  const body = Buffer.from(JSON.stringify(msg), 'utf8')
  const head = Buffer.allocUnsafe(4)
  head.writeUInt32BE(body.length, 0)
  return Buffer.concat([head, body])
}

export class FrameDecoder {
  constructor() {
    this.buf = Buffer.alloc(0)
  }

  push(chunk) {
    this.buf = this.buf.length ? Buffer.concat([this.buf, chunk]) : chunk
    const frames = []
    while (this.buf.length >= 4) {
      const len = this.buf.readUInt32BE(0)
      if (len > MAX_FRAME_BYTES) {
        throw new Error(`MSP frame too large: ${len}`)
      }
      if (this.buf.length < 4 + len) break
      const raw = this.buf.subarray(4, 4 + len)
      this.buf = this.buf.subarray(4 + len)
      frames.push(JSON.parse(raw.toString('utf8')))
    }
    return frames
  }
}

/**
 * Create a loopback-only MSP TCP server with mandatory HELLO token authentication.
 */
export function createMspServer({
  nodeId = 'pens-host',
  token,
  getManifest,
  onToolCall,
  onSignalRequest,
  onDisconnect,
}) {
  if (!token || typeof token !== 'string') {
    throw new Error('MSP server requires a non-empty auth token')
  }

  const clients = new Set()

  function send(socket, frame) {
    if (!socket.destroyed && socket.writable) {
      socket.write(encodeFrame(frame))
    }
  }

  const server = net.createServer((socket) => {
    const decoder = new FrameDecoder()
    const peer = {
      socket,
      authenticated: false,
      clientId: null,
      identity: {},
    }

    socket.on('data', (chunk) => {
      let messages
      try {
        messages = decoder.push(chunk)
      } catch (err) {
        send(socket, makeFrame(MSP_TYPES.ERROR, nodeId, {
          payload: { code: 'MSP_FRAME_ERROR', message: err.message },
        }))
        socket.destroy()
        return
      }
      for (const msg of messages) {
        void handleMessage(peer, msg)
      }
    })

    socket.on('close', () => {
      clients.delete(peer)
      if (peer.authenticated) onDisconnect?.(peer)
    })
    socket.on('error', () => {
      clients.delete(peer)
    })
  })

  async function handleMessage(peer, msg) {
    const { socket } = peer
    if (!peer.authenticated) {
      if (msg.type !== MSP_TYPES.HELLO) {
        send(socket, makeFrame(MSP_TYPES.ERROR, nodeId, {
          reqid: msg.reqid,
          payload: { code: 'MSP_AUTH_REQUIRED', message: 'First frame must be hello with auth token' },
        }))
        socket.end()
        return
      }
      const presented = msg.payload?.auth?.token
      if (presented !== token) {
        send(socket, makeFrame(MSP_TYPES.ERROR, nodeId, {
          reqid: msg.reqid,
          payload: { code: 'MSP_AUTH_FAILED', message: 'Invalid PENS Host token' },
        }))
        socket.end()
        return
      }
      peer.authenticated = true
      peer.clientId = String(msg.source || 'msp-client')
      peer.identity = {
        harness: String(msg.payload?.identity?.harness || peer.clientId),
        sessionId: msg.payload?.identity?.session_id ? String(msg.payload.identity.session_id) : null,
        agentId: msg.payload?.identity?.agent_id ? String(msg.payload.identity.agent_id) : null,
      }
      clients.add(peer)
      send(socket, makeFrame(MSP_TYPES.ACK, nodeId, {
        reqid: msg.reqid,
        target: peer.clientId,
        payload: { manifest: getManifest() },
      }))
      return
    }

    if (msg.type === MSP_TYPES.PING) {
      send(socket, makeFrame(MSP_TYPES.PONG, nodeId, { reqid: msg.reqid, target: peer.clientId }))
      return
    }

    if (msg.type === MSP_TYPES.TOOL_CALL) {
      const tool = msg.payload?.tool
      const args = msg.payload?.args ?? {}
      const callIdentity = {
        harness: String(msg.payload?.identity?.harness || peer.identity.harness || peer.clientId),
        sessionId: msg.payload?.identity?.session_id
          ? String(msg.payload.identity.session_id)
          : peer.identity.sessionId,
        agentId: msg.payload?.identity?.agent_id
          ? String(msg.payload.identity.agent_id)
          : peer.identity.agentId,
      }
      try {
        const result = await onToolCall({ tool, args, identity: callIdentity, peer })
        send(socket, makeFrame(MSP_TYPES.TOOL_RESULT, nodeId, {
          reqid: msg.reqid,
          target: peer.clientId,
          payload: { structuredContent: result, content: [{ type: 'text', text: JSON.stringify(result) }] },
        }))
      } catch (err) {
        send(socket, makeFrame(MSP_TYPES.TOOL_RESULT, nodeId, {
          reqid: msg.reqid,
          target: peer.clientId,
          payload: {
            error: {
              code: err?.code || 'PENS_INTERNAL_ERROR',
              message: err?.message || String(err),
            },
          },
        }))
      }
      return
    }

    if (msg.type === MSP_TYPES.SIGNAL && typeof onSignalRequest === 'function') {
      try {
        const result = await onSignalRequest({
          pattern: msg.pattern,
          path: msg.path,
          payload: msg.payload ?? {},
          identity: peer.identity,
          peer,
        })
        if (msg.reqid) {
          send(socket, makeFrame(MSP_TYPES.SIGNAL, nodeId, {
            reqid: msg.reqid,
            pattern: msg.pattern,
            path: msg.path ? `${msg.path}_result` : 'result',
            target: peer.clientId,
            payload: result ?? {},
          }))
        }
      } catch (err) {
        if (msg.reqid) {
          send(socket, makeFrame(MSP_TYPES.ERROR, nodeId, {
            reqid: msg.reqid,
            pattern: msg.pattern,
            target: peer.clientId,
            payload: { code: err?.code || 'MSP_SIGNAL_ERROR', message: err?.message || String(err) },
          }))
        }
      }
    }
  }

  return {
    listen(port = 0, host = '127.0.0.1') {
      return new Promise((resolve, reject) => {
        server.once('error', reject)
        server.listen(port, host, () => {
          server.off('error', reject)
          const addr = server.address()
          resolve({ host: addr.address, port: addr.port })
        })
      })
    },
    broadcastManifestUpdate() {
      const frame = makeFrame(MSP_TYPES.MANIFEST_UPDATE, nodeId, {
        payload: { manifest: getManifest() },
      })
      for (const peer of clients) {
        send(peer.socket, frame)
      }
    },
    broadcastSignal(pattern, signalPath, payload) {
      const frame = makeFrame(MSP_TYPES.SIGNAL, nodeId, {
        pattern,
        path: signalPath,
        payload,
      })
      for (const peer of clients) {
        send(peer.socket, frame)
      }
    },
    close() {
      for (const peer of clients) {
        peer.socket.destroy()
      }
      clients.clear()
      return new Promise((resolve) => server.close(() => resolve()))
    },
  }
}

/**
 * Minimal loopback MSP client supporting HELLO token auth, tool_call, signal requests, and manifest_update.
 */
export class MspClient {
  constructor({ host = '127.0.0.1', port, token, clientId = 'msp-client', identity = {}, onManifestUpdate, onSignal, onClose } = {}) {
    this.host = host
    this.port = port
    this.token = token
    this.clientId = clientId
    this.identity = identity
    this.onManifestUpdate = onManifestUpdate
    this.onSignal = onSignal
    this.onClose = onClose
    this.socket = null
    this.manifest = null
    this.connected = false
    this._decoder = new FrameDecoder()
    this._pending = new Map()
    this._seq = 0
  }

  _nextReqId() {
    this._seq += 1
    return `${this.clientId}-${this._seq}`
  }

  connect(timeoutMs = 5000) {
    return new Promise((resolve, reject) => {
      const socket = net.createConnection({ host: this.host, port: this.port })
      this.socket = socket
      const helloReqId = this._nextReqId()

      const timer = setTimeout(() => {
        socket.destroy()
        reject(new Error('MSP connect timeout'))
      }, timeoutMs)

      let settled = false
      const finish = (err, value) => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        if (err) reject(err)
        else resolve(value)
      }

      socket.on('connect', () => {
        socket.write(encodeFrame(makeFrame(MSP_TYPES.HELLO, this.clientId, {
          reqid: helloReqId,
          payload: {
            auth: { token: this.token },
            identity: this.identity,
            manifest: {
              version: 0,
              patterns: ['msp/request-reply', 'msp/publish-subscribe'],
              capabilities: ['req', 'sub'],
              tools: [],
              signals: [],
              resources: [],
              prompts: [],
            },
          },
        })))
      })

      socket.on('data', (chunk) => {
        let frames
        try {
          frames = this._decoder.push(chunk)
        } catch (err) {
          finish(err)
          socket.destroy()
          return
        }
        for (const msg of frames) {
          if (!settled) {
            if (msg.type === MSP_TYPES.ACK && msg.reqid === helloReqId) {
              this.connected = true
              this.manifest = msg.payload?.manifest ?? null
              finish(null, this.manifest)
              continue
            }
            if (msg.type === MSP_TYPES.ERROR) {
              const err = new Error(msg.payload?.message || 'MSP handshake rejected')
              err.code = msg.payload?.code || 'MSP_HANDSHAKE_ERROR'
              finish(err)
              socket.destroy()
              return
            }
          }
          this._handleFrame(msg)
        }
      })

      socket.on('error', (err) => {
        this.connected = false
        finish(err)
      })

      socket.on('close', () => {
        this.connected = false
        for (const [, entry] of this._pending) {
          clearTimeout(entry.timer)
          const err = new Error('MSP connection closed')
          err.code = 'PENS_UNAVAILABLE'
          entry.reject(err)
        }
        this._pending.clear()
        if (!settled) finish(new Error('MSP connection closed before ACK'))
        this.onClose?.()
      })
    })
  }

  _handleFrame(msg) {
    if (msg.type === MSP_TYPES.PING) {
      this.socket?.write(encodeFrame(makeFrame(MSP_TYPES.PONG, this.clientId, { reqid: msg.reqid })))
      return
    }
    if (msg.type === MSP_TYPES.MANIFEST_UPDATE) {
      this.manifest = msg.payload?.manifest ?? this.manifest
      this.onManifestUpdate?.(this.manifest)
      return
    }
    if (msg.reqid && this._pending.has(msg.reqid)) {
      const entry = this._pending.get(msg.reqid)
      this._pending.delete(msg.reqid)
      clearTimeout(entry.timer)
      if (msg.type === MSP_TYPES.ERROR) {
        const err = new Error(msg.payload?.message || 'MSP error')
        err.code = msg.payload?.code || 'MSP_ERROR'
        entry.reject(err)
        return
      }
      if (msg.type === MSP_TYPES.TOOL_RESULT) {
        if (msg.payload?.error) {
          const err = new Error(msg.payload.error.message || 'Tool call error')
          err.code = msg.payload.error.code || 'MSP_TOOL_ERROR'
          entry.reject(err)
        } else {
          entry.resolve(msg.payload?.structuredContent ?? msg.payload)
        }
        return
      }
      entry.resolve(msg.payload)
      return
    }
    if (msg.type === MSP_TYPES.SIGNAL) {
      this.onSignal?.(msg)
    }
  }

  callTool(tool, args = {}, { identity, timeoutMs = 30_000 } = {}) {
    if (!this.connected || !this.socket) {
      const err = new Error('PENS Host is not connected')
      err.code = 'PENS_UNAVAILABLE'
      return Promise.reject(err)
    }
    const reqid = this._nextReqId()
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this._pending.delete(reqid)
        const err = new Error(`MSP tool_call timeout: ${tool}`)
        err.code = 'PENS_TIMEOUT'
        reject(err)
      }, timeoutMs)
      this._pending.set(reqid, { resolve, reject, timer })
      this.socket.write(encodeFrame(makeFrame(MSP_TYPES.TOOL_CALL, this.clientId, {
        reqid,
        payload: { tool, args, ...(identity ? { identity } : {}) },
      })))
    })
  }

  requestSignal(pattern, signalPath, payload = {}, timeoutMs = 15_000) {
    if (!this.connected || !this.socket) {
      const err = new Error('PENS Host is not connected')
      err.code = 'PENS_UNAVAILABLE'
      return Promise.reject(err)
    }
    const reqid = this._nextReqId()
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this._pending.delete(reqid)
        const err = new Error(`MSP signal timeout: ${pattern}/${signalPath}`)
        err.code = 'PENS_TIMEOUT'
        reject(err)
      }, timeoutMs)
      this._pending.set(reqid, { resolve, reject, timer })
      this.socket.write(encodeFrame(makeFrame(MSP_TYPES.SIGNAL, this.clientId, {
        reqid,
        pattern,
        path: signalPath,
        payload,
      })))
    })
  }

  close() {
    this.connected = false
    if (this.socket && !this.socket.destroyed) {
      this.socket.destroy()
    }
  }
}
