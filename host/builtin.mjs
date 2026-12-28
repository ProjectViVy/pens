import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync } from 'node:fs'
import { join, relative } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'

// Install on first launch only. Keep replaced files outside the Host's scan root.
function install(home, source, id) {
  const parent = join(home, 'bundles')
  const target = join(parent, id)
  if (!existsSync(join(source, 'pens-bundle.json'))) {
    if (existsSync(join(target, 'pens-bundle.json'))) return false
    throw Error('未找到内置应用包')
  }
  mkdirSync(parent, { recursive: true })
  if (existsSync(target)) {
    if (JSON.parse(readFileSync(join(target, 'pens-bundle.json'), 'utf8')).id !== id) {
      throw Error('内置应用的安装目录已被其他包占用')
    }
    const changed = readdirSync(source, { recursive: true, withFileTypes: true }).some(entry => {
      if (!entry.isFile()) return false
      const file = join(entry.parentPath, entry.name)
      const dest = join(target, relative(source, file))
      return !existsSync(dest) || !readFileSync(file).equals(readFileSync(dest))
    })
    if (!changed) return false
    // A running Windows process may hold the bundle as its working directory.
    const backup = mkdtempSync(join(home, id + '-install-'))
    cpSync(target, join(backup, 'previous'), { recursive: true })
    cpSync(source, target, { recursive: true })
  } else {
    const stage = mkdtempSync(join(home, id + '-install-'))
    cpSync(source, stage, { recursive: true })
    renameSync(stage, target)
  }
  return true
}

export async function openBuiltin({ home, source, connect }, id, action) {
  const changed = install(home, source, id)
  const client = await connect()
  // A live Host debounces changes to the bundle directory.
  if (changed) await delay(550)
  for (let i = 0; i < 30; i++) {
    const { abilities } = await client.callTool('pens_catalog', {})
    if (abilities.some(a => a.id === id && a.complete && a.status === 'ready')) {
      const { lease_id } = await client.callTool('pens_attach', { ability_id: id })
      const { result } = await client.callTool('pens_act', { lease_id, action })
      if (!result || result.isError) throw Error('应用未就绪')
      return result
    }
    await delay(300)
  }
  throw Error('PENS 尚未加载内置应用，请检查 Host 和 Node.js')
}
