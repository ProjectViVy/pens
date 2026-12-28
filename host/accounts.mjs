import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fork } from 'node:child_process'
import { setTimeout as delay } from 'node:timers/promises'
import { MspClient } from './msp-wire.mjs'
import { serviceCredentials } from './services.mjs'
import { googleGrant, feishuGrant, saveCredentials } from './authorization.mjs'
import { createService as feishu } from '../bundles/feishu/service.mjs'
import * as kit from './service.mjs'

const probes = {
  'google-workspace': ['gmail_labels', result => Array.isArray(result?.labels)],
  feishu: ['feishu_chats', result => Array.isArray(result?.items) || result?.has_more === false],
  github: ['github_user', result => Boolean(result?.login)],
}

function codeOf(err) {
  if (err.name === 'TimeoutError') return 'EXPIRED'
  return /^[A-Z][A-Z0-9_]{1,50}$/.test(err.code) ? err.code : 'CONNECT_FAILED'
}

// Launch only when no existing Host owns this home. Closing the panel disconnects
// an owned child via IPC. A separately launched Host always remains independent.
export function hostConnection(home, launcher) {
  const file = join(home, 'core.json')
  let child, connecting, connected
  async function connect() {
    for (let i = 0; i < 400; i++) {
      let core
      if (existsSync(file)) {
        try {
          const current = JSON.parse(readFileSync(file, 'utf8'))
          if (Number.isInteger(current.pid) && current.pid > 0) {
            process.kill(current.pid, 0)
            core = current
          }
        } catch { /* stale discovery file */ }
      }
      if (core) {
        const client = new MspClient({ port: core.msp_port, token: core.token, clientId: 'pens-accounts' })
        try {
          const manifest = await client.connect()
          if (!manifest.patterns?.includes('pens/host')) kit.fail('PENS_UNAVAILABLE')
          connected = client
          return client
        } catch (err) {
          client.close()
          throw err
        }
      }
      if (!child) {
        const env = { ...process.env }
        if (process.versions.electron && !env.DIVA_SHELL_NODE) env.ELECTRON_RUN_AS_NODE = '1'
        const entry = launcher || new URL('./cli.mjs', import.meta.url)
        child = fork(entry, launcher ? ['start'] : ['--home', home], {
          env, execPath: env.DIVA_SHELL_NODE || process.execPath, execArgv: [], windowsHide: true,
          stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
        })
        child.once('error', () => { child = null })
        child.once('exit', () => { child = null })
      }
      await delay(100)
      if (!child) kit.fail('PENS_UNAVAILABLE')
    }
    kit.fail('PENS_UNAVAILABLE')
  }
  return async () => {
    if (connected?.connected) return connected
    connecting ??= connect().finally(() => { connecting = null })
    return connecting
  }
}

export function createAccounts({ home, connect, open, fallback = () => ({}),
  google = googleGrant, device = feishuGrant, validateBot = c => feishu(c, kit).authorize() }) {
  const state = {}
  const pending = new Map()
  function googleClient() {
    const saved = serviceCredentials(home, 'google-workspace')
    if (saved?.client_id && saved?.client_secret) return saved
    if (process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET) {
      return { client_id: process.env.GOOGLE_CLIENT_ID, client_secret: process.env.GOOGLE_CLIENT_SECRET }
    }
    return fallback()
  }
  function snapshot() {
    let configured = false
    try {
      const config = googleClient()
      configured = Boolean(config.client_id && config.client_secret)
    } catch { /* an invalid file can be replaced using manual setup */ }
    return { configured, services: structuredClone(state) }
  }
  async function verify(id, refresh = false) {
    const client = await connect()
    const catalog = await client.callTool('pens_catalog')
    let card = catalog.abilities.find(c => c.id === id)
    if (refresh === 'connect' || (refresh === 'retry' && id !== 'github' && card?.status !== 'ready')) {
      card = await client.requestSignal('pens/host', 'refresh_service', { id }, 35_000)
    }
    if (!card?.complete || card.status !== 'ready') kit.fail(card?.reason || 'ABILITY_NOT_READY')
    const { lease_id } = await client.callTool('pens_attach', { ability_id: id })
    const [action, valid] = probes[id]
    const response = await client.callTool('pens_act', { lease_id, action, arguments: {} })
    if (!response.ok || !valid(response.result)) kit.fail('READ_CHECK_FAILED')
  }
  async function run(id, operation, form, task) {
    const { signal } = task
    try {
      if (operation === 'connect') {
        let credentials
        if (id === 'feishu' && form) {
          credentials = { app_id: field(form.id), app_secret: field(form.secret) }
          await validateBot(credentials)
        } else {
          const options = { signal, onVisit: () => {
            if (pending.get(id) === task && state[id].status === 'waiting') state[id].visited = true
          } }
          const grant = id === 'feishu' ? await device(options) :
            await google(form ? { client_id: field(form.id), client_secret: field(form.secret) } : googleClient(), options)
          grant.result.catch(() => {}) // cancellation may race opening the browser
          signal.throwIfAborted()
          state[id] = { status: 'waiting', link: grant.url, visited: false }
          task.url = grant.url
          void launch(id, task)
          // The provider only issues the grant once. Persist before the independent
          // read check, so a transient service error does not discard it.
          credentials = await grant.result
        }
        signal.throwIfAborted()
        saveCredentials(home, id, credentials)
        task.saved = true
      }
      state[id] = { status: 'checking' }
      await verify(id, operation)
      state[id] = { status: 'verified', checked: Date.now() }
    } catch (err) {
      const reason = signal.aborted ? (signal.reason?.name === 'TimeoutError' ? 'EXPIRED' : 'CANCELLED') : codeOf(err)
      state[id] = { status: 'failed', reason, saved: Boolean(task.saved) }
    } finally {
      task.controller.abort()
      pending.delete(id)
    }
  }
  async function launch(id, task) {
    const waiting = state[id]
    try { await open(task.url) } catch { waiting.openFailed = true }
  }
  function field(value) {
    if (typeof value !== 'string' || !value.trim() || value.length > 1024) kit.fail('INVALID_ARGUMENTS')
    return value.trim()
  }
  function begin(id, operation, form) {
    if (!Object.hasOwn(probes, id) || (id === 'github' && operation === 'connect')) kit.fail('INVALID_SERVICE')
    if (pending.has(id)) return
    const controller = new AbortController()
    // Feishu may involve scanning a QR code and a tenant approval. Also respect
    // the provider's earlier expires_in deadline in the device poller.
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(id === 'feishu' ? 3600_000 : 300_000)])
    const task = { controller, signal }
    pending.set(id, task)
    state[id] = { status: operation === 'connect' ? 'opening' : 'checking' }
    void run(id, operation, form, task)
  }
  return async (operation, id, form) => {
    if (operation === 'list') {
      for (const key of Object.keys(probes)) begin(key, state[key]?.status === 'failed' ? 'retry' : 'verify')
    } else if (operation === 'connect' || operation === 'retry') begin(id, operation, form)
    else if (operation === 'cancel' && state[id]?.status === 'waiting') pending.get(id)?.controller.abort()
    else if (operation === 'reopen' && state[id]?.status === 'waiting') {
      void launch(id, pending.get(id))
    }
    else if (operation !== 'status') kit.fail('INVALID_ARGUMENTS')
    return snapshot()
  }
}
