// Filesystem operations belong to the trusted desktop process. The renderer
// only passes an indexed bundle ID. Source paths come from the native picker.
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, realpathSync,
  renameSync, rmSync, writeFileSync } from 'node:fs'
import { cp } from 'node:fs/promises'
import { basename, dirname, join, relative } from 'node:path'
import { BUNDLE_SCHEMA, parseSkillFrontmatter, safeResolveInside, scanBundles, sha256Text } from './bundle-loader.mjs'
import { bundledServices } from './services.mjs'

function fail(code) { throw Object.assign(new Error(code), { code }) }

function directory(dir) {
  mkdirSync(dir, { recursive:true })
  if (!lstatSync(dir).isDirectory()) fail('UNSAFE_FOLDER')
  return dir
}

function pure(manifest) {
  return manifest?.schema === BUNDLE_SCHEMA && typeof manifest.id === 'string' && manifest.id &&
    typeof manifest.version === 'string' && manifest.version &&
    (!manifest.provides || (Array.isArray(manifest.provides) &&
      manifest.provides.every(p => p?.kind === 'skill' && safeResolveInside('.', p.path || 'skills'))))
}

function sourceManifest(source) {
  const file = join(source, 'pens-bundle.json')
  if (existsSync(file)) {
    if (!lstatSync(file).isFile()) fail('UNSAFE_FOLDER')
    let manifest
    try { manifest = JSON.parse(readFileSync(file, 'utf8')) } catch { fail('INVALID_BUNDLE') }
    if (!pure(manifest)) fail('INVALID_BUNDLE')
    return manifest
  }
  const skill = join(source, 'SKILL.md')
  if (!existsSync(skill) || !lstatSync(skill).isFile()) fail('NO_SKILL')
  const { meta } = parseSkillFrontmatter(readFileSync(skill, 'utf8'))
  const name = meta.name || basename(source)
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0,48)
  return { schema:BUNDLE_SCHEMA, id:'local-' + (slug || sha256Text(name).slice(7,19)),
    title:name, version:'1.0.0', provides:[{kind:'skill', path:'skills'}] }
}

// Stage outside the watched tree. Publish only a complete, revalidated, pure
// skill bundle. Never install a provider command from a selected directory.
async function install(home, selected, destination, ids) {
  if (!lstatSync(selected).isDirectory()) fail('UNSAFE_FOLDER')
  const source = realpathSync(selected)
  if (source === dirname(source) ||
      safeResolveInside(source, relative(source, home) || '.')) fail('UNSAFE_FOLDER')
  const manifest = sourceManifest(source)
  if (ids.has(manifest.id)) fail('DUPLICATE')
  const single = !existsSync(join(source, 'pens-bundle.json'))
  const key = 'skill-' + sha256Text(manifest.id).slice(7,27)
  const temp = mkdtempSync(join(home, '.skill-import-'))
  const staged = join(temp, key)
  try {
    const target = single ? join(staged,'skills',basename(source)) : staged
    await cp(source, target, {recursive:true, filter(file) {
      const name = basename(file)
      if (file !== source && (name.startsWith('.') || name === 'node_modules' ||
          /^(?:credentials|secrets?|id_rsa)(?:\.|$)/i.test(name))) return false
      const info = lstatSync(file)
      if (!info.isDirectory() && !info.isFile()) fail('UNSAFE_FOLDER')
      return true
    }})
    writeFileSync(join(staged,'pens-bundle.json'),JSON.stringify(manifest,null,2)+'\n')
    const bundle = scanBundles([temp]).bundles[0]
    if (!bundle?.skills.length || bundle.skills.some(s => !readFileSync(s.skillFile,'utf8').trim())) fail('NO_SKILL')
    move(staged, destination)
  } finally {
    // This transaction owns only the temporary copies, never the selected folder.
    if (dirname(temp) === home && basename(temp).startsWith('.skill-import-')) rmSync(temp,{recursive:true,force:true})
  }
}

function move(source, root) {
  const target = join(directory(root), basename(source))
  if (existsSync(target)) fail('DUPLICATE')
  renameSync(source, target)
}

export function createSkillManager({home, connect, pick, confirm, reveal}) {
  const enabled = join(home,'bundles')
  const disabled = join(home,'disabled-skills')
  let busy = false

  function inventory() {
    const active = scanBundles([bundledServices, directory(enabled)]).bundles
    const paused = scanBundles([directory(disabled)]).bundles
    const ids = new Set([...active,...paused].map(b => b.id))
    const external = new Map()
    for (const bundle of [...active,...paused]) {
      const root = dirname(bundle.dir)
      if (![enabled,disabled].includes(root) || !pure(bundle.manifest) || external.has(bundle.id)) continue
      if (root === disabled && active.some(b => b.id === bundle.id)) continue
      external.set(bundle.id,{bundle,enabled:root === enabled})
    }
    return {ids,external}
  }

  function snapshot(client) {
    const live = client.manifest.patternMetadata['msp/skills'].skills
    const { external } = inventory()
    const packs = []
    for (const {bundle,enabled} of external.values()) {
      const skills = bundle.skills.map(({id,name,description,digest,version,bundle_id}) =>
        ({id,name,description,digest,version,bundle_id}))
      const ready = enabled && skills.length > 0 && skills.every(sk=>live.some(s=>s.id===sk.id && s.digest===sk.digest))
      packs.push({id:bundle.id,title:bundle.title,version:bundle.version,enabled,ready,skills})
    }
    return { packs, provided:live.filter(sk=>!external.has(sk.bundle_id)) }
  }

  return async function manage(operation,id) {
    if (busy) return {error:'BUSY'}
    busy = true
    try {
      const client = await connect()
      if (operation === 'list') return snapshot(client)
      if (operation === 'read') {
        const {content,resources} = await client.requestSignal('msp/skills','skill_get',{id})
        return {content,resources}
      }
      if (operation === 'import') {
        const selected = await pick()
        if (!selected) return {cancelled:true}
        await install(home,selected,enabled,inventory().ids)
      } else if (operation !== 'refresh') {
        const item = inventory().external.get(id)
        if (!item) fail('NOT_MANAGED')
        const {bundle} = item
        if (operation === 'reveal') {
          if (await reveal(bundle.dir)) fail('OPEN_FAILED')
          return {opened:true}
        }
        if (operation === 'remove') {
          if (!await confirm(bundle.title,bundle.skills.length)) return {cancelled:true}
          const current = inventory().external.get(id)
          if (current?.bundle.dir !== bundle.dir || current.bundle.digest !== bundle.digest) fail('NOT_MANAGED')
          const archive = directory(join(home,'removed-skills'))
          move(bundle.dir,mkdtempSync(join(archive,'removed-')))
        } else if (operation === 'enable' && !item.enabled && bundle.skills.length) move(bundle.dir,enabled)
        else if (operation === 'disable' && item.enabled) move(bundle.dir,disabled)
        else fail('NOT_MANAGED')
      }
      try { await client.requestSignal('pens/host','refresh_skills') }
      catch { return {error:'SYNC_FAILED'} }
      return snapshot(client)
    } catch (error) {
      const known = ['UNSAFE_FOLDER','NO_SKILL','INVALID_BUNDLE','DUPLICATE','NOT_MANAGED','OPEN_FAILED',
        'EACCES','EPERM','EBUSY','ENOSPC','SKILL_NOT_FOUND']
      return { error:known.includes(error.code) ? error.code : 'UNAVAILABLE' }
    } finally { busy = false }
  }
}
