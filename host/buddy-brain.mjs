import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { openBuiltin } from './builtin.mjs'

export async function buddySurface(options) {
  await openBuiltin(options, 'buddy-brain', 'get_status')
  const file = join(options.home, 'buddy-brain', 'surface.json')
  const { port, token } = JSON.parse(readFileSync(file, 'utf8'))
  if (!Number.isInteger(port) || port < 1 || port > 65535 || typeof token !== 'string' ||
      !/^[a-f0-9]{64}$/.test(token)) throw Error('无效的 Buddy Brain 窗口配置')
  const url = 'http://127.0.0.1:' + port
  const authorization = 'Bearer ' + token
  return {
    url,
    authorize(details, callback) {
      if (new URL(details.url).origin !== url) return callback({ cancel: true })
      callback({ requestHeaders: { ...details.requestHeaders, Authorization: authorization } })
    },
    async stop() {
      // The Host can outlive the panel. End the user's sessions when their window closes.
      await fetch(url + '/pens/stop', {
        method: 'POST', headers: { authorization }, redirect: 'error', signal: AbortSignal.timeout(5000),
      }).catch(() => {})
    },
  }
}
