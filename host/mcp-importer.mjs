/**
 * Lightweight MCP stdio client for PENS Host built-in MCP importer (zero dependencies).
 * Implements JSON-RPC 2.0 over newline-delimited stdio:
 *   initialize -> notifications/initialized -> tools/list (+ optional resources/list) -> tools/call
 */
import { spawn } from 'node:child_process'

export class McpStdioClient {
  constructor({ command, args = [], env = {}, cwd, onToolsChanged } = {}) {
    if (!command || typeof command !== 'string') {
      throw new Error('MCP server config requires a non-empty command')
    }
    this.command = command
    this.args = Array.isArray(args) ? args : []
    this.env = env && typeof env === 'object' ? env : {}
    this.cwd = cwd
    this.onToolsChanged = onToolsChanged
    this.proc = null
    this.serverInfo = null
    this.capabilities = null
    this.ready = false
    this._seq = 0
    this._pending = new Map()
    this._lineBuf = ''
    this._stderr = ''
  }

  _nextId() {
    this._seq += 1
    return this._seq
  }

  async start({ timeoutMs = 15_000 } = {}) {
    if (this.proc) return
    const child = spawn(this.command, this.args, {
      cwd: this.cwd,
      env: { ...process.env, ...this.env },
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
    })
    this.proc = child

    child.stdout.setEncoding('utf8')
    child.stdout.on('data', (chunk) => this._onStdout(chunk))
    child.stderr.setEncoding('utf8')
    child.stderr.on('data', (chunk) => {
      this._stderr = (this._stderr + chunk).slice(-4096)
    })

    const spawnPromise = new Promise((resolve, reject) => {
      child.once('spawn', resolve)
      child.once('error', reject)
    })
    child.on('exit', (code, signal) => {
      this.ready = false
      this.proc = null
      const err = new Error(`MCP server exited (code=${code}, signal=${signal})${this._stderr ? `: ${this._stderr.trim()}` : ''}`)
      err.code = 'MCP_PROCESS_EXITED'
      for (const [, entry] of this._pending) {
        clearTimeout(entry.timer)
        entry.reject(err)
      }
      this._pending.clear()
    })

    await spawnPromise

    const initResult = await this.request('initialize', {
      protocolVersion: '2025-03-26',
      capabilities: {},
      clientInfo: { name: 'pens-host', version: '0.2.0' },
    }, timeoutMs)

    this.serverInfo = initResult?.serverInfo ?? null
    this.capabilities = initResult?.capabilities ?? {}
    this.notify('notifications/initialized', {})
    this.ready = true
    return initResult
  }

  _onStdout(chunk) {
    this._lineBuf += chunk
    let idx
    while ((idx = this._lineBuf.indexOf('\n')) !== -1) {
      const line = this._lineBuf.slice(0, idx).trim()
      this._lineBuf = this._lineBuf.slice(idx + 1)
      if (!line) continue
      let msg
      try {
        msg = JSON.parse(line)
      } catch {
        continue
      }
      if (msg.id !== undefined && this._pending.has(msg.id)) {
        const entry = this._pending.get(msg.id)
        this._pending.delete(msg.id)
        clearTimeout(entry.timer)
        if (msg.error) {
          const err = new Error(msg.error.message || 'MCP RPC error')
          err.code = msg.error.code || 'MCP_RPC_ERROR'
          entry.reject(err)
        } else {
          entry.resolve(msg.result)
        }
      } else if (msg.method === 'notifications/tools/list_changed') {
        this.onToolsChanged?.()
      }
    }
  }

  notify(method, params = {}) {
    if (!this.proc || !this.proc.stdin.writable) return
    const payload = JSON.stringify({ jsonrpc: '2.0', method, params }) + '\n'
    this.proc.stdin.write(payload)
  }

  request(method, params = {}, timeoutMs = 15_000) {
    if (!this.proc || !this.proc.stdin.writable) {
      const err = new Error(`MCP server is not running (${method})`)
      err.code = 'MCP_NOT_RUNNING'
      return Promise.reject(err)
    }
    const id = this._nextId()
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this._pending.delete(id)
        const err = new Error(`MCP request timeout: ${method}`)
        err.code = 'MCP_TIMEOUT'
        reject(err)
      }, timeoutMs)
      this._pending.set(id, { resolve, reject, timer })
      const payload = JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n'
      this.proc.stdin.write(payload)
    })
  }

  async listTools(timeoutMs = 15_000) {
    const res = await this.request('tools/list', {}, timeoutMs)
    return Array.isArray(res?.tools) ? res.tools : []
  }

  async listResources(timeoutMs = 10_000) {
    if (!this.capabilities?.resources) return []
    try {
      const res = await this.request('resources/list', {}, timeoutMs)
      return Array.isArray(res?.resources) ? res.resources : []
    } catch {
      return []
    }
  }

  async callTool(name, args = {}, timeoutMs = 30_000) {
    return this.request('tools/call', { name, arguments: args ?? {} }, timeoutMs)
  }

  async stop() {
    this.ready = false
    const child = this.proc
    this.proc = null
    if (!child) return
    try {
      child.stdin.end()
    } catch { /* ignore */ }
    await new Promise((resolve) => {
      const timer = setTimeout(() => {
        try { child.kill('SIGKILL') } catch { /* ignore */ }
        resolve()
      }, 1500)
      child.once('exit', () => {
        clearTimeout(timer)
        resolve()
      })
      try { child.kill() } catch { /* ignore */ }
    })
  }
}
