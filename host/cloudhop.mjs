import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync } from 'node:fs'
import { join, relative } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'

// Install on first launch only. Keep replaced files outside the Host's scan root.
function install(home, source) {
  const parent = join(home, 'bundles')
  const target = join(parent, 'cloudhop')
  if (!existsSync(join(source, 'pens-bundle.json'))) {
    if (existsSync(join(target, 'pens-bundle.json'))) return false
    throw Error('未找到云端快递应用包')
  }
  mkdirSync(parent, { recursive: true })
  if (existsSync(target)) {
    if (JSON.parse(readFileSync(join(target, 'pens-bundle.json'), 'utf8')).id !== 'cloudhop') {
      throw Error('云端快递的安装目录已被其他包占用')
    }
    const changed = readdirSync(source, { recursive: true, withFileTypes: true }).some(entry => {
      if (!entry.isFile()) return false
      const file = join(entry.parentPath, entry.name)
      const dest = join(target, relative(source, file))
      return !existsSync(dest) || !readFileSync(file).equals(readFileSync(dest))
    })
    if (!changed) return false
    // A running Windows process may hold the bundle as its working directory.
    const backup = mkdtempSync(join(home, 'cloudhop-install-'))
    cpSync(target, join(backup, 'previous'), { recursive: true })
    cpSync(source, target, { recursive: true })
  } else {
    const stage = mkdtempSync(join(home, 'cloudhop-install-'))
    cpSync(source, stage, { recursive: true })
    renameSync(stage, target)
  }
  return true
}

export function gameOrigin(result) {
  const { url } = JSON.parse(result?.content?.[0]?.text ?? '{}')
  if (typeof url !== 'string' || !/^http:\/\/127\.0\.0\.1:[1-9]\d{0,4}$/.test(url) ||
      Number(url.split(':').at(-1)) > 65535) throw Error('无效的游戏地址')
  return url
}

export async function cloudhopUrl({ home, source, connect }) {
  const changed = install(home, source)
  const client = await connect()
  // A live Host debounces changes to the bundle directory.
  if (changed) await delay(550)
  for (let i = 0; i < 30; i++) {
    const { abilities } = await client.callTool('pens_catalog', {})
    if (abilities.some(a => a.id === 'cloudhop' && a.complete && a.status === 'ready')) {
      const { lease_id } = await client.callTool('pens_attach', { ability_id: 'cloudhop' })
      const { result } = await client.callTool('pens_act', { lease_id, action: 'get_state' })
      return gameOrigin(result)
    }
    await delay(300)
  }
  throw Error('PENS 尚未加载云端快递，请检查 Host 和 Node.js')
}
