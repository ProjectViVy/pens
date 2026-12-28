#!/usr/bin/env node
/**
 * Standalone CLI entry for PENS Host (docs/pens.md v0.2).
 * Usage: node desktop-shell/pens/host/cli.mjs [--port <n>] [--home <dir>]
 */
import { resolveDefaultPensHome } from './host.mjs'
import { createServiceHost } from './services.mjs'

function parseArgs(argv) {
  const opts = {}
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i]
    if (a === '--port' && argv[i + 1]) {
      opts.port = Number(argv[++i])
    } else if (a === '--home' && argv[i + 1]) {
      opts.pensHome = argv[++i]
    }
  }
  return opts
}

const opts = parseArgs(process.argv.slice(2))
const host = createServiceHost({
  pensHome: opts.pensHome || resolveDefaultPensHome(),
  port: Number.isFinite(opts.port) ? opts.port : 0,
})

const core = await host.start()
console.log(`[pens-host] listening on 127.0.0.1:${core.msp_port} (PENS_HOME=${host.pensHome})`)

const shutdown = async () => {
  await host.stop()
  process.exit(0)
}
process.on('SIGINT', () => { void shutdown() })
process.on('SIGTERM', () => { void shutdown() })
if (process.send) process.once('disconnect', shutdown)
