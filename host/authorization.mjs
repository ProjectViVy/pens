import { randomBytes, createHash } from 'node:crypto'
import { createServer } from 'node:http'
import { mkdirSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { gzipSync } from 'node:zlib'
import { setTimeout as delay } from 'node:timers/promises'
import { fail, request } from './service.mjs'

const nonce = () => randomBytes(32).toString('base64url')
const registration = 'https://accounts.feishu.cn/oauth/v1/app/registration'

// Keep Feishu's verification parameters in the main process, including when
// the user needs to paste a link into a different local browser.
async function localLink(target, signal, onVisit) {
  const server = createServer((req, res) => {
    if (req.headers.host !== '127.0.0.1:' + server.address().port ||
        req.url !== '/start' || req.method !== 'GET') return res.writeHead(403).end()
    onVisit?.()
    res.writeHead(302, { Location: target, 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' }).end()
  })
  await new Promise((ready, error) => {
    server.once('error', error)
    server.listen(0, '127.0.0.1', ready)
  })
  if (signal.aborted) {
    server.close()
    signal.throwIfAborted()
  }
  const close = () => {
    signal.removeEventListener('abort', close)
    server.close()
  }
  signal.addEventListener('abort', close, { once: true })
  return { url: 'http://127.0.0.1:' + server.address().port + '/start', close }
}

export function saveCredentials(home, id, credentials) {
  if (!['google-workspace', 'feishu'].includes(id)) fail('INVALID_SERVICE')
  const dir = join(home, 'credentials')
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  const target = join(dir, id + '.json')
  const tmp = target + '.' + nonce() + '.tmp'
  writeFileSync(tmp, JSON.stringify(credentials), { mode: 0o600, flag: 'wx' })
  renameSync(tmp, target)
}

// The external browser only receives a loopback link. The redirect destination
// and PKCE verifier stay in the trusted process. One callback per attempt.
export async function googleGrant({ client_id, client_secret }, { signal, exchange = request, onVisit } = {}) {
  if (!client_id || !client_secret) fail('GOOGLE_CLIENT_REQUIRED')
  const state = nonce()
  const verifier = nonce()
  const scopes = ['gmail.modify', 'calendar.events', 'drive.readonly', 'contacts.readonly']
  let redirect_uri, consumed = false
  const { promise, resolve, reject } = Promise.withResolvers()
  const server = createServer(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('Referrer-Policy', 'no-referrer')
    res.setHeader('Content-Type', 'text/plain; charset=utf-8')
    if (req.headers.host !== new URL(redirect_uri).host || req.method !== 'GET' ||
        consumed || !/^\/(?!\/)/.test(req.url)) return res.writeHead(403).end()
    const url = new URL(req.url, redirect_uri)
    if (url.pathname === '/start') {
      onVisit?.()
      const params = new URLSearchParams({
        client_id, redirect_uri, response_type: 'code', access_type: 'offline', prompt: 'consent', state,
        scope: scopes.map(name => 'https://www.googleapis.com/auth/' + name).join(' '),
        code_challenge_method: 'S256', code_challenge: createHash('sha256').update(verifier).digest('base64url'),
      })
      res.writeHead(302, { Location: 'https://accounts.google.com/o/oauth2/v2/auth?' + params }).end()
      return
    }
    if (url.pathname !== '/' || url.searchParams.get('state') !== state) {
      return res.writeHead(400).end('此授权链接无效，请回到 PENS 重新连接。')
    }
    consumed = true
    try {
      const code = url.searchParams.get('code')
      if (!code) fail('DENIED')
      const { refresh_token } = await exchange('https://oauth2.googleapis.com/token', { form: {
        client_id, client_secret, code, redirect_uri, grant_type: 'authorization_code', code_verifier: verifier,
      } })
      if (!refresh_token) fail('AUTH_REQUIRED')
      signal?.throwIfAborted()
      resolve({ client_id, client_secret, refresh_token })
      res.end('Google 已返回授权，请回到 PENS 查看连接结果。')
    } catch (err) {
      reject(err)
      res.writeHead(400).end('授权未完成，请回到 PENS 重试。')
    }
  })
  await new Promise((ready, error) => {
    server.once('error', error)
    server.listen(0, '127.0.0.1', ready)
  })
  redirect_uri = 'http://127.0.0.1:' + server.address().port + '/'
  const cancel = () => reject(signal.reason)
  if (signal?.aborted) cancel()
  else signal?.addEventListener('abort', cancel, { once: true })
  return {
    url: redirect_uri + 'start',
    result: promise.finally(() => {
      signal?.removeEventListener('abort', cancel)
      server.close()
    }),
  }
}

async function deviceRequest(fields, signal) {
  try {
    const res = await fetch(registration, {
      method: 'POST', redirect: 'error', body: new URLSearchParams(fields),
      signal: AbortSignal.any([signal, AbortSignal.timeout(12_000)]),
    })
    // Feishu returns authorization_pending and slow_down as HTTP 400.
    if (!res.ok && res.status !== 400) fail('PROVIDER_UNREACHABLE')
    return await res.json()
  } catch {
    signal.throwIfAborted()
    fail('PROVIDER_UNREACHABLE')
  }
}

// Feishu PersonalAgent app registration. The device code never enters the web page.
export async function feishuGrant({ signal, send = deviceRequest, wait = delay, onVisit }) {
  const start = await send({ action: 'begin', archetype: 'PersonalAgent',
    auth_method: 'client_secret', request_user_info: 'open_id' }, signal)
  if (!start.device_code || !start.verification_uri_complete) fail('FEISHU_SETUP_FAILED')
  const link = new URL(start.verification_uri_complete)
  if (!['https://open.feishu.cn', 'https://accounts.feishu.cn'].includes(link.origin) ||
      link.username || link.password) fail('INVALID_AUTH_URL')
  const addons = { preset: false, scopes: { tenant: [
    'im:chat:readonly', 'im:message:readonly', 'im:message:send_as_bot', 'docx:document:readonly',
  ] } }
  link.searchParams.set('name', 'PENS')
  link.searchParams.set('addons', gzipSync(JSON.stringify(addons)).toString('base64url'))
  link.searchParams.set('from', 'sdk')
  link.searchParams.set('source', 'pens')
  link.searchParams.set('tp', 'sdk')
  async function poll() {
    let interval = Math.max(1, Number(start.interval) || 5) * 1000
    let failures = 0
    const deadline = Date.now() + (Number(start.expires_in) || 600) * 1000
    for (;;) {
      await wait(interval, undefined, { signal })
      if (Date.now() >= deadline) fail('EXPIRED')
      let data
      try {
        data = await send({ action: 'poll', device_code: start.device_code }, signal)
        failures = 0
      } catch (err) {
        signal.throwIfAborted()
        if (err.code !== 'PROVIDER_UNREACHABLE' || ++failures >= 5) throw err
        continue
      }
      signal.throwIfAborted()
      if (data.user_info?.tenant_brand === 'lark') fail('FEISHU_ONLY')
      if (typeof data.client_id === 'string' && data.client_id && typeof data.client_secret === 'string' && data.client_secret) {
        return { app_id: data.client_id, app_secret: data.client_secret }
      }
      if (data.error === 'slow_down') interval += 5000
      else if (data.error === 'access_denied') fail('DENIED')
      else if (data.error === 'expired_token') fail('EXPIRED')
      else if (data.error !== 'authorization_pending') fail('FEISHU_SETUP_FAILED')
    }
  }
  const local = await localLink(link.href, signal, onVisit)
  return { url: local.url, result: poll().finally(local.close) }
}
