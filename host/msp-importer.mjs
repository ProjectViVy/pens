import { fork } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { readFileSync, realpathSync } from 'node:fs'
import { once } from 'node:events'
import { isAbsolute, relative } from 'node:path'
import { pathToFileURL } from 'node:url'
import { safeResolveInside, sha256Text } from './bundle-loader.mjs'
import { MspClient } from './msp-wire.mjs'

function invalid(code) {
  throw Object.assign(new Error(code), { code })
}

function bundleFile(dir, rel) {
  const path = safeResolveInside(dir, rel)
  if (!path) invalid('MSP_INVALID_PATH')
  const resolved = realpathSync(path)
  const within = relative(realpathSync(dir), resolved)
  if (!within || within.startsWith('..') || isAbsolute(within)) invalid('MSP_INVALID_PATH')
  return resolved
}

function launch(entry, token, credentials) {
  // Do not pass the DSH environment or the Host discovery token to a node.
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) =>
    /^(SystemRoot|TEMP|TMP|TMPDIR|https?_proxy|no_proxy|NODE_EXTRA_CA_CERTS)$/i.test(key)))
  if (process.versions.electron) env.ELECTRON_RUN_AS_NODE = '1'
  for (const key of Object.keys(env)) {
    if (/^https?_proxy$/i.test(key) && /^[\w.-]+:\d+$/.test(env[key])) env[key] = 'http://' + env[key]
  }
  const child = fork(new URL('./msp-node.mjs', import.meta.url), [], {
    env, execArgv: ['--use-env-proxy'], windowsHide: true, silent: true,
  })
  child.stdout.resume()
  child.stderr.resume()
  const ready = new Promise((resolve, reject) => {
    const failed = () => reject(Object.assign(new Error('Node startup failed'), { code: 'MSP_START_FAILED' }))
    const timer = setTimeout(failed, 20_000)
    child.once('error', failed)
    child.once('exit', () => { clearTimeout(timer); failed() })
    child.once('message', (msg) => {
      clearTimeout(timer)
      if (Number.isInteger(msg.port) && msg.port > 0 && msg.port <= 65535) resolve(msg.port)
      else failed()
    })
    child.send({ entry: pathToFileURL(entry).href, token, credentials })
  })
  return { ready, child }
}

export async function startMspAbility(bundle, def, credentialsFor, unavailable) {
  const config = readFileSync(bundleFile(bundle.dir, def.source.config ?? 'msp-node.json'), 'utf8')
  const { entry, schema } = JSON.parse(config)
  if (schema !== 'pens.msp-node/v1' || !def.id) invalid('MSP_INVALID_CONFIG')
  const file = bundleFile(bundle.dir, entry)
  const digest = sha256Text(bundle.digest + config + readFileSync(file, 'utf8'))
  const token = randomBytes(32).toString('hex')
  const { ready, child } = launch(file, token, await credentialsFor(bundle, def))
  let client, stopped = false
  async function stop() {
    stopped = true
    client?.close()
    if (child.exitCode === null && child.signalCode === null) {
      const exited = once(child, 'exit')
      child.kill()
      await exited
    }
  }
  try {
    client = new MspClient({ port: await ready, token, clientId: 'pens-host',
      onClose: () => { if (!stopped) unavailable('MSP_DISCONNECTED') },
    })
    const manifest = await client.connect()
    const meta = manifest?.patternMetadata?.['pens/ability']
    if (!manifest?.patterns?.includes('pens/ability') || meta?.schema !== 'pens.ability/v1' ||
        meta.id !== def.id || meta.observation?.mode !== 'result-only' || !Array.isArray(manifest.tools)) {
      invalid('MSP_INVALID_MANIFEST')
    }
    const actions = manifest.tools.map(t => ({
      id: t.name, description: t.description, input_schema: t.inputSchema,
      action_class: t.action_class,
      approval: t.action_class === 'observe' ? t.approval : 'required',
    }))
    if (actions.some(a => typeof a.id !== 'string' || !a.description)) invalid('MSP_INVALID_ACTION')
    return {
      stop,
      descriptor: {
        provider: 'pens-host:msp-importer', source: { type: 'msp', node: meta.id },
        provenance: { bundle_id: bundle.id, bundle_version: bundle.version, digest },
        observation: meta.observation, actions,
        status: meta.status === 'ready' ? 'ready' : 'unavailable', reason: meta.reason,
      },
      async executeAction(id, args, timeoutMs) {
        try {
          return await client.callTool(id, args, { timeoutMs })
        } catch (err) {
          if (err.code === 'AUTH_REQUIRED') unavailable(err.code)
          throw err
        }
      },
    }
  } catch (err) {
    await stop()
    throw err
  }
}
