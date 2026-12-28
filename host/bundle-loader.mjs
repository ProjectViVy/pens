/**
 * PENS Bundle folder scanner & Skill parser (docs/pens.md v0.2 §5).
 * Supports all 4 folder bundle forms:
 *   1. Pure MCP      (provides[].kind="ability", source.type="mcp")
 *   2. Pure MSP      (provides[].kind="ability", source.type="msp")
 *   3. Full-stack    (provides[] with backend ability + frontend surface)
 *   4. Pure SKILL    (provides[].kind="skill" or auto-discovered skills/<name>/SKILL.md)
 */
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

export const BUNDLE_SCHEMA = 'pens.bundle/v1'

export function sha256Text(text) {
  return 'sha256:' + crypto.createHash('sha256').update(text, 'utf8').digest('hex')
}

/**
 * Parse minimal YAML frontmatter from SKILL.md (name & description).
 */
export function parseSkillFrontmatter(content) {
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(content)
  if (!match) return { meta: {}, body: content }
  const raw = match[1]
  const meta = {}
  for (const line of raw.split(/\r?\n/)) {
    const m = /^([a-zA-Z0-9_-]+)\s*:\s*(.*)$/.exec(line.trim())
    if (!m) continue
    const key = m[1]
    let val = m[2].trim()
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1)
    }
    meta[key] = val
  }
  return { meta, body: content.slice(match[0].length) }
}

/**
 * Ensure a relative path resolves strictly inside `rootDir` (blocks path traversal).
 */
export function safeResolveInside(rootDir, relPath) {
  if (typeof relPath !== 'string' || relPath.length === 0 || path.isAbsolute(relPath)) {
    return null
  }
  const base = path.resolve(rootDir)
  const resolved = path.resolve(base, relPath)
  const relative = path.relative(base, resolved)
  if (relative.startsWith('..') || path.isAbsolute(relative)) {
    return null
  }
  return resolved
}

function listFilesRecursive(dir, baseDir = dir, skipDirs = new Set()) {
  const out = []
  let entries
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true })
  } catch {
    return out
  }
  for (const entry of entries) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      if (skipDirs.has(full)) continue
      out.push(...listFilesRecursive(full, baseDir, skipDirs))
    } else if (entry.isFile()) {
      out.push(path.relative(baseDir, full).replaceAll('\\', '/'))
    }
  }
  return out.sort()
}

function collectSkillDirsRecursive(dir, out = []) {
  let entries
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true })
  } catch {
    return out
  }
  const hasSkillMd = entries.some((e) => e.isFile() && e.name === 'SKILL.md')
  if (hasSkillMd) {
    out.push(dir)
  }
  for (const entry of entries) {
    if (!entry.isDirectory()) continue
    if (entry.name === 'node_modules' || entry.name === '.git' || entry.name === 'tests') continue
    collectSkillDirsRecursive(path.join(dir, entry.name), out)
  }
  return out
}

function discoverSkillsInDir({ bundleId, bundleVersion, bundleDir, skillsRelDir }) {
  const skillsRoot = safeResolveInside(bundleDir, skillsRelDir)
  if (!skillsRoot || !fs.existsSync(skillsRoot)) return []

  // A declared skills path can include intermediate junctions.
  const root = fs.realpathSync(bundleDir)
  if (fs.realpathSync(skillsRoot) !== path.resolve(root, skillsRelDir)) return []
  const candidateDirs = collectSkillDirsRecursive(skillsRoot)
  const candidateSet = new Set(candidateDirs)

  const skills = []
  for (const dir of candidateDirs) {
    const skillFile = path.join(dir, 'SKILL.md')
    const raw = fs.readFileSync(skillFile, 'utf8')
    const { meta } = parseSkillFrontmatter(raw)
    const folderName = path.basename(dir)
    const name = meta.name || folderName
    const id = `${bundleId}/${name}`
    const description = meta.description || `Skill ${name} from bundle ${bundleId}`
    // Exclude nested child skill directories from the parent skill's own resources
    const nestedSkip = new Set([...candidateSet].filter((d) => d !== dir))
    const resources = listFilesRecursive(dir, dir, nestedSkip).filter((f) => f !== 'SKILL.md')
    skills.push({
      id,
      name,
      description,
      version: bundleVersion,
      bundle_id: bundleId,
      digest: sha256Text(raw),
      dir,
      skillFile,
      resources,
    })
  }
  return skills
}

/**
 * Scan one or more bundle root directories and load valid `pens-bundle.json` descriptors.
 */
export function scanBundles(bundleDirs = []) {
  const bundles = []
  const skills = []
  const errors = []
  const seenBundleIds = new Set()

  for (const rootDir of bundleDirs) {
    if (!rootDir || !fs.existsSync(rootDir)) continue
    let entries
    try {
      entries = fs.readdirSync(rootDir, { withFileTypes: true })
    } catch (err) {
      errors.push({ dir: rootDir, error: err.message })
      continue
    }

    for (const entry of entries) {
      if (!entry.isDirectory()) continue
      const bundleDir = path.join(rootDir, entry.name)
      const manifestPath = path.join(bundleDir, 'pens-bundle.json')
      if (!fs.existsSync(manifestPath)) continue

      let raw
      let manifest
      try {
        raw = fs.readFileSync(manifestPath, 'utf8')
        manifest = JSON.parse(raw)
      } catch (err) {
        errors.push({ dir: bundleDir, error: `Invalid pens-bundle.json: ${err.message}` })
        continue
      }

      if (manifest?.schema !== BUNDLE_SCHEMA || !manifest.id || !manifest.version) {
        errors.push({
          dir: bundleDir,
          error: `pens-bundle.json must specify schema="${BUNDLE_SCHEMA}", id, and version`,
        })
        continue
      }
      if (seenBundleIds.has(manifest.id)) {
        errors.push({ dir: bundleDir, error: `Duplicate bundle id: ${manifest.id}` })
        continue
      }
      seenBundleIds.add(manifest.id)

      const provides = Array.isArray(manifest.provides) ? manifest.provides : []
      const abilities = provides.filter((p) => p && p.kind === 'ability')
      const surfaces = provides.filter((p) => p && p.kind === 'surface')
      const skillEntries = provides.filter((p) => p && p.kind === 'skill')

      // Collect skills from explicit provides[] entries + default `skills/` folder if present
      const skillPaths = new Set(skillEntries.map((s) => s.path || 'skills'))
      if (fs.existsSync(path.join(bundleDir, 'skills'))) {
        skillPaths.add('skills')
      }

      const bundleSkills = []
      const seenSkillIds = new Set()
      for (const rel of skillPaths) {
        for (const sk of discoverSkillsInDir({
          bundleId: manifest.id,
          bundleVersion: manifest.version,
          bundleDir,
          skillsRelDir: rel,
        })) {
          if (!seenSkillIds.has(sk.id)) {
            seenSkillIds.add(sk.id)
            bundleSkills.push(sk)
            skills.push(sk)
          }
        }
      }

      bundles.push({
        id: manifest.id,
        version: manifest.version,
        title: manifest.title || manifest.id,
        description: manifest.description || '',
        dir: bundleDir,
        digest: sha256Text(raw),
        manifest,
        abilities,
        surfaces,
        skills: bundleSkills,
      })
    }
  }

  return { bundles, skills, errors }
}

export function readSkillPayload(skill) {
  if (!fs.existsSync(skill.skillFile) || !fs.lstatSync(skill.skillFile).isFile()) {
    throw Object.assign(new Error('Skill no longer available'), { code:'SKILL_NOT_FOUND' })
  }
  const content = fs.readFileSync(skill.skillFile, 'utf8')
  return {
    id: skill.id,
    name: skill.name,
    description: skill.description,
    version: skill.version,
    bundle_id: skill.bundle_id,
    digest: skill.digest,
    content,
    resources: skill.resources,
  }
}

export function readSkillResourcePayload(skill, relPath) {
  const resolved = safeResolveInside(skill.dir, relPath)
  if (!resolved || !skill.resources.includes(relPath) || !fs.existsSync(resolved) ||
      fs.realpathSync(resolved) !== path.resolve(fs.realpathSync(skill.dir), relPath) ||
      !fs.statSync(resolved).isFile()) {
    const err = new Error(`Skill resource not found or forbidden: ${relPath}`)
    err.code = 'SKILL_RESOURCE_NOT_FOUND'
    throw err
  }
  return {
    id: skill.id,
    path: relPath,
    content: fs.readFileSync(resolved, 'utf8'),
  }
}
