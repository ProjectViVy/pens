import { execFile } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { createPensHost, resolveDefaultPensHome } from './host.mjs'

export const bundledServices = fileURLToPath(new URL('../bundles', import.meta.url))

export function serviceCredentials(home, id) {
  const path = join(home, 'credentials', id + '.json')
  if (!existsSync(path)) return null
  try {
    const config = JSON.parse(readFileSync(path, 'utf8'))
    if (config && typeof config === 'object' && !Array.isArray(config)) return config
  } catch { /* report the key only, never the parser's context */ }
  throw Object.assign(new Error('Invalid credential file for ' + id), { code: 'INVALID_CREDENTIAL_FILE' })
}

async function githubToken() {
  if (process.env.GH_TOKEN || process.env.GITHUB_TOKEN) return process.env.GH_TOKEN || process.env.GITHUB_TOKEN
  try {
    const { stdout } = await promisify(execFile)('gh', ['auth', 'token', '--hostname', 'github.com'],
      { windowsHide: true, timeout: 5000, env: { ...process.env, GH_PROMPT_DISABLED: '1' } })
    return stdout.trim()
  } catch { return null }
}

export function createServiceHost({ pensHome = resolveDefaultPensHome(), credentialHome = pensHome, googleFallback, port, watch } = {}) {
  const home = resolve(pensHome)
  return createPensHost({
    pensHome: home, port, watch,
    bundleDirs: [bundledServices, join(home, 'bundles')],
    async credentialsFor(bundle, def) {
      const id = def.id
      if (!['google-workspace', 'github', 'feishu'].includes(id) ||
          bundle.id !== id || bundle.dir !== join(bundledServices, id)) return {}
      const config = serviceCredentials(credentialHome, id)
      if (config) return config
      const env = process.env
      if (id === 'github') return { token: await githubToken() }
      if (id === 'feishu') return { app_id: env.FEISHU_APP_ID, app_secret: env.FEISHU_APP_SECRET,
        tenant_access_token: env.FEISHU_TENANT_ACCESS_TOKEN }
      if (env.GOOGLE_ACCESS_TOKEN || env.GOOGLE_REFRESH_TOKEN) return {
        access_token: env.GOOGLE_ACCESS_TOKEN, refresh_token: env.GOOGLE_REFRESH_TOKEN,
        client_id: env.GOOGLE_CLIENT_ID, client_secret: env.GOOGLE_CLIENT_SECRET,
      }
      return googleFallback?.() ?? {}
    },
  })
}
