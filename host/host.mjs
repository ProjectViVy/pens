/**
 * PENS Host core service (docs/pens.md v0.2).
 * Owns:
 *   - Bundle folder scanning (MCP / MSP / Native+Surface / pure SKILL)
 *   - Built-in MCP importer (1 MCP server -> 1 Ability)
 *   - Ability completeness evaluation, leases, action_class & approval guard
 *   - Skill auto-discovery index (`msp/skills`)
 *   - Authenticated loopback MSP universal exit (`pens/host` + `msp/skills`)
 */
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMspServer } from './msp-wire.mjs'
import { McpStdioClient } from './mcp-importer.mjs'
import { startMspAbility } from './msp-importer.mjs'
import {
  readSkillPayload,
  readSkillResourcePayload,
  safeResolveInside,
  scanBundles,
} from './bundle-loader.mjs'

export const HOST_VERSION = '0.2.0'
export const SPEC_VERSION = '0.2'
export const PENS_TOOLS = Object.freeze([
  'pens_catalog',
  'pens_attach',
  'pens_observe',
  'pens_act',
])

const VALID_ACTION_CLASSES = new Set(['observe', 'input', 'save', 'settings', 'network'])
const DEFAULT_APPROVAL_BY_CLASS = Object.freeze({
  observe: 'none',
  input: 'none',
  save: 'required',
  settings: 'required',
  network: 'required',
})

const PENS_TOOL_DEFINITIONS = Object.freeze([
  {
    name: 'pens_catalog',
    description: 'List all installed PENS Abilities with completeness, status, and action summaries.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'pens_attach',
    description: 'Acquire or renew a lease on a ready, complete PENS Ability and retrieve full action schemas.',
    inputSchema: {
      type: 'object',
      properties: { ability_id: { type: 'string', description: 'Target Ability id from pens_catalog' } },
      required: ['ability_id'],
      additionalProperties: false,
    },
  },
  {
    name: 'pens_observe',
    description: 'Observe current state or last action result of an attached Ability.',
    inputSchema: {
      type: 'object',
      properties: {
        lease_id: { type: 'string' },
        since: { type: 'string' },
      },
      required: ['lease_id'],
      additionalProperties: false,
    },
  },
  {
    name: 'pens_act',
    description: 'Execute a declared action on an attached Ability subject to PENS Host permissions and approval.',
    inputSchema: {
      type: 'object',
      properties: {
        lease_id: { type: 'string' },
        action: { type: 'string' },
        arguments: { type: 'object' },
        timeout_ms: { type: 'number' },
      },
      required: ['lease_id', 'action'],
      additionalProperties: false,
    },
  },
])

export function resolveDefaultPensHome() {
  if (process.env.PENS_HOME) return path.resolve(process.env.PENS_HOME)
  if (process.platform === 'win32') {
    const localAppData = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local')
    return path.join(localAppData, 'pens')
  }
  const xdg = process.env.XDG_DATA_HOME || path.join(os.homedir(), '.local', 'share')
  return path.join(xdg, 'pens')
}

function classifyMcpTool(tool, overrides = {}) {
  const explicitClass = overrides.action_classes?.[tool.name]
  let actionClass = VALID_ACTION_CLASSES.has(explicitClass) ? explicitClass : null
  if (!actionClass) {
    const hints = tool.annotations || {}
    if (hints.readOnlyHint === true) actionClass = 'observe'
    else if (hints.destructiveHint === true) actionClass = 'save'
    else actionClass = 'save' // conservative default
  }

  const explicitApproval = overrides.action_approvals?.[tool.name]
  let approval = explicitApproval === 'none' || explicitApproval === 'required'
    ? explicitApproval
    : DEFAULT_APPROVAL_BY_CLASS[actionClass]

  return { action_class: actionClass, approval }
}

function evaluateCompleteness(record) {
  const missing = []
  if (!record.id) missing.push('id')
  if (!record.version) missing.push('version')
  if (!record.source?.type) missing.push('source')
  if (!record.provenance?.bundle_id || !record.provenance?.digest) missing.push('provenance')
  if (!record.observation?.mode) missing.push('observation')

  if (!Array.isArray(record.actions) || record.actions.length === 0) {
    missing.push('actions')
  } else {
    const seen = new Set()
    for (const act of record.actions) {
      if (!act.id || seen.has(act.id)) {
        missing.push(`action:${act.id || 'unnamed'}.id`)
        continue
      }
      seen.add(act.id)
      if (!act.input_schema || typeof act.input_schema !== 'object' || act.input_schema.type !== 'object') {
        missing.push(`action:${act.id}.input_schema`)
      }
      if (!VALID_ACTION_CLASSES.has(act.action_class)) {
        missing.push(`action:${act.id}.action_class`)
      }
      if (act.approval !== 'none' && act.approval !== 'required') {
        missing.push(`action:${act.id}.approval`)
      }
    }
  }

  if (record.importError) {
    missing.push(`source:${record.importError}`)
  }

  return { complete: missing.length === 0, missing }
}

function makeError(code, message) {
  const err = new Error(message)
  err.code = code
  return err
}

export function createPensHost({
  pensHome = resolveDefaultPensHome(),
  bundleDirs,
  credentialsFor = () => ({}),
  port = 0,
  leaseTtlMs = 5 * 60_000,
  token = crypto.randomBytes(24).toString('hex'),
  watch = true,
  watchDebounceMs = 300,
} = {}) {
  const resolvedHome = path.resolve(pensHome)
  const defaultBundlesDir = path.join(resolvedHome, 'bundles')
  const scanDirs = Array.isArray(bundleDirs) && bundleDirs.length > 0
    ? bundleDirs.map((d) => path.resolve(d))
    : [defaultBundlesDir]

  const coreJsonPath = path.join(resolvedHome, 'core.json')
  const startedAt = new Date().toISOString()
  const startedEpochMs = Date.now()

  let catalogRevision = 0
  let skillRevision = 0
  let mspServer = null
  let listenPort = null
  let running = false
  const watchers = []
  let watchTimer = null
  let reloadInFlight = null
  let reloadQueued = false

  /** @type {Map<string, object>} */
  const abilities = new Map()
  /** @type {Map<string, object>} */
  const skills = new Map()
  /** @type {Map<string, object>} */
  const surfaces = new Map()
  const clients = new Set()
  /** @type {Map<string, object>} */
  const leases = new Map()
  /** @type {Map<string, object>} */
  const lastObservation = new Map()
  /** @type {Map<string, object>} */
  const pendingApprovals = new Map()
  let scanErrors = []
  let providerDirs = new Map()
  const changedDirs = new Set()

  const APPROVAL_TTL_MS = 10 * 60_000

  function pruneExpiredApprovals() {
    const now = Date.now()
    for (const [id, entry] of pendingApprovals) {
      if (now > entry.expiresAtMs) pendingApprovals.delete(id)
    }
  }

  function formatApprovalSummary(entry) {
    return {
      approval_id: entry.approvalId,
      ability_id: entry.abilityId,
      action: entry.actionId,
      action_class: entry.actionClass,
      arguments: entry.arguments,
      owner: entry.owner,
      created_at: entry.createdAt,
      expires_at: new Date(entry.expiresAtMs).toISOString(),
    }
  }

  function getSkillSummaries() {
    return [...skills.values()].map((s) => ({
      id: s.id,
      name: s.name,
      description: s.description,
      version: s.version,
      bundle_id: s.bundle_id,
      digest: s.digest,
    }))
  }

  function buildManifest() {
    return {
      version: 0,
      patterns: [
        'msp/request-reply',
        'msp/publish-subscribe',
        'pens/host',
        'msp/skills',
      ],
      patternMetadata: {
        'pens/host': {
          schema: 'pens.host/v1',
          specVersion: SPEC_VERSION,
          hostVersion: HOST_VERSION,
          catalogRevision,
          tools: [...PENS_TOOLS],
        },
        'msp/skills': {
          schema: 'msp.skills/v1',
          specVersion: '0.1',
          revision: skillRevision,
          skills: getSkillSummaries(),
        },
      },
      capabilities: ['req', 'pub', 'sub'],
      tools: PENS_TOOL_DEFINITIONS,
      signals: [
        { path: 'pens.catalog.changed', description: 'PENS Ability catalog updated' },
      ],
      resources: [],
      prompts: [],
    }
  }

  async function stopClients() {
    const list = [...clients]
    clients.clear()
    await Promise.all(list.map((c) => c.stop().catch(() => {})))
  }

  async function importMspAbility(bundle, def) {
    const rec = buildIncompleteAbility(bundle, def, null)
    const unavailable = (reason) => {
      rec.status = 'unavailable'
      rec.reason = reason
      if (running && abilities.get(rec.id) === rec) {
        catalogRevision++
        mspServer.broadcastManifestUpdate()
      }
    }
    try {
      const node = await startMspAbility(bundle, def, credentialsFor, unavailable)
      clients.add(node)
      Object.assign(rec, node.descriptor, { executeAction: node.executeAction, node })
      Object.assign(rec, evaluateCompleteness(rec))
      if (!rec.complete) rec.status = 'unavailable'
      return rec
    } catch (err) {
      return buildIncompleteAbility(bundle, def, err.code || 'MSP_IMPORT_FAILED')
    }
  }

  async function importMcpAbility(bundle, def) {
    const source = def.source || {}
    let mcpConfig = source.inline || null
    if (!mcpConfig && source.config) {
      const cfgPath = safeResolveInside(bundle.dir, source.config)
      if (!cfgPath || !fs.existsSync(cfgPath)) {
        return buildIncompleteAbility(bundle, def, `missing_mcp_config:${source.config}`)
      }
      try {
        mcpConfig = JSON.parse(fs.readFileSync(cfgPath, 'utf8'))
      } catch (err) {
        return buildIncompleteAbility(bundle, def, `invalid_mcp_config:${err.message}`)
      }
    }
    if (!mcpConfig || !mcpConfig.command) {
      return buildIncompleteAbility(bundle, def, 'mcp_command_missing')
    }

    const client = new McpStdioClient({
      command: mcpConfig.command,
      args: mcpConfig.args || [],
      env: { PENS_HOME: resolvedHome, ...(mcpConfig.env || {}) },
      cwd: mcpConfig.cwd ? safeResolveInside(bundle.dir, mcpConfig.cwd) || bundle.dir : bundle.dir,
      onToolsChanged: () => {
        void reloadBundles()
      },
    })

    try {
      await client.start()
      const tools = await client.listTools()
      const resources = await client.listResources()
      clients.add(client)

      const actions = tools.map((t) => {
        const { action_class, approval } = classifyMcpTool(t, source)
        const schema = t.inputSchema && typeof t.inputSchema === 'object'
          ? { type: 'object', ...t.inputSchema }
          : { type: 'object', properties: {} }
        return {
          id: t.name,
          description: t.description || '',
          input_schema: schema,
          action_class,
          approval,
        }
      })

      const observation = resources.length > 0
        ? { mode: 'snapshot', resources: resources.map((r) => ({ uri: r.uri, name: r.name })) }
        : { mode: 'result-only' }

      const record = {
        id: def.id,
        version: def.version || bundle.version,
        title: def.title || bundle.title || def.id,
        description: def.description || bundle.description || '',
        provider: 'pens-host:mcp-importer',
        source: {
          type: 'mcp',
          server: client.serverInfo?.name || def.id,
        },
        provenance: {
          bundle_id: bundle.id,
          bundle_version: bundle.version,
          digest: bundle.digest,
        },
        actions,
        observation,
        status: 'ready',
        importError: null,
        executeAction: async (actionId, args, timeoutMs) => {
          return client.callTool(actionId, args, timeoutMs)
        },
      }
      const { complete, missing } = evaluateCompleteness(record)
      record.complete = complete
      record.missing = missing
      return record
    } catch (err) {
      await client.stop().catch(() => {})
      return buildIncompleteAbility(bundle, def, `mcp_start_failed:${err.message}`)
    }
  }

  function buildIncompleteAbility(bundle, def, reason) {
    const record = {
      id: def.id || `${bundle.id}:unnamed`,
      version: def.version || bundle.version,
      title: def.title || bundle.title || def.id || bundle.id,
      description: def.description || bundle.description || '',
      provider: 'pens-host',
      source: { type: def.source?.type || 'unknown' },
      provenance: {
        bundle_id: bundle.id,
        bundle_version: bundle.version,
        digest: bundle.digest,
      },
      actions: [],
      observation: { mode: 'result-only' },
      status: 'unavailable',
      importError: reason,
    }
    const { complete, missing } = evaluateCompleteness(record)
    record.complete = complete
    record.missing = missing
    return record
  }

  async function refreshService(id) {
    const prev = abilities.get(id)
    if (!['google-workspace', 'feishu'].includes(id) || !prev?.reload) {
      throw makeError('ABILITY_NOT_FOUND', 'Unknown account service')
    }
    for (const [key, lease] of leases) {
      if (lease.abilityId === id) revokeLease(key)
    }
    prev.status = 'starting'
    if (prev.node) {
      clients.delete(prev.node)
      await prev.node.stop()
    }
    const next = await prev.reload()
    next.reload = prev.reload
    abilities.set(id, next)
    catalogRevision++
    mspServer?.broadcastManifestUpdate()
    return formatAbilityCard(next)
  }

  async function reloadBundles(serviceId) {
    if (reloadInFlight) {
      if (serviceId) {
        await reloadInFlight
        return reloadBundles(serviceId)
      }
      reloadQueued = true
      return reloadInFlight
    }
    reloadInFlight = (async () => {
      let summary
      do {
        reloadQueued = false
        summary = serviceId ? await refreshService(serviceId) : await performReloadBundles()
        serviceId = undefined
      } while (reloadQueued && running)
      return summary
    })().finally(() => {
      reloadInFlight = null
    })
    return reloadInFlight
  }

  function providers(scanned) {
    return new Map(scanned.bundles.filter(b => b.abilities.length || b.surfaces.length)
      .map(b => [b.dir, b.digest]))
  }

  function indexSkills(scanned) {
    skills.clear()
    for (const sk of scanned.skills) skills.set(sk.id, sk)
    skillRevision += 1
  }

  // A pure skill change must not close providers, revoke leases or drop pending approvals.
  async function refreshSkills(changed) {
    if (reloadInFlight) await reloadInFlight
    const scanned = scanBundles(scanDirs)
    if (changed) {
      const next = providers(scanned)
      if (changed.has(null) || next.size !== providerDirs.size ||
          [...next].some(([dir, digest]) => changed.has(dir) || providerDirs.get(dir) !== digest)) {
        return reloadBundles()
      }
    }
    indexSkills(scanned)
    if (mspServer && running) mspServer.broadcastManifestUpdate()
    return getSkillSummaries()
  }

  async function performReloadBundles() {
    const scanned = scanBundles(scanDirs)
    leases.clear()
    lastObservation.clear()
    pendingApprovals.clear()
    abilities.clear()
    await stopClients()
    surfaces.clear()
    scanErrors = scanned.errors
    providerDirs = providers(scanned)
    indexSkills(scanned)

    for (const bundle of scanned.bundles) {
      for (const surf of bundle.surfaces) {
        surfaces.set(surf.id || `${bundle.id}-surface`, {
          ...surf,
          bundle_id: bundle.id,
          bundle_dir: bundle.dir,
        })
      }
      for (const def of bundle.abilities) {
        if (abilities.has(def.id)) {
          scanErrors.push({ dir: bundle.dir, error: 'Duplicate ability id: ' + def.id })
          continue
        }
        const srcType = def.source?.type
        let record
        if (srcType === 'mcp') {
          record = await importMcpAbility(bundle, def)
        } else if (srcType === 'msp') {
          record = await importMspAbility(bundle, def)
          record.reload = () => importMspAbility(bundle, def)
        } else {
          record = buildIncompleteAbility(bundle, def, `source_type_${srcType || 'unknown'}_not_connected`)
        }
        abilities.set(record.id, record)
      }
    }

    catalogRevision += 1
    if (mspServer && running) {
      mspServer.broadcastManifestUpdate()
    }
    return {
      bundles: scanned.bundles.length,
      abilities: abilities.size,
      skills: skills.size,
      surfaces: surfaces.size,
      errors: scanErrors,
    }
  }

  function formatAbilityCard(rec) {
    return {
      id: rec.id,
      version: rec.version,
      title: rec.title,
      description: rec.description,
      provider: rec.provider,
      source: rec.source,
      action_count: rec.actions.length,
      action_ids: rec.actions.map((a) => a.id),
      observation: { mode: rec.observation.mode },
      complete: rec.complete,
      missing: rec.missing,
      status: rec.status,
      ...(rec.reason ? { reason: rec.reason } : {}),
      provenance: rec.provenance,
    }
  }

  function formatAbilityDescriptor(rec) {
    return {
      ...formatAbilityCard(rec),
      actions: rec.actions,
      observation: rec.observation,
    }
  }

  function revokeLease(leaseId) {
    leases.delete(leaseId)
    lastObservation.delete(leaseId)
    for (const [id, entry] of pendingApprovals) {
      if (entry.leaseId === leaseId) pendingApprovals.delete(id)
    }
  }

  function validateLease(leaseId, identity, peer) {
    const lease = leases.get(leaseId)
    if (!lease) throw makeError('LEASE_INVALID', `Unknown lease_id: ${leaseId}`)
    if (Date.now() > lease.expiresAtMs) {
      revokeLease(leaseId)
      throw makeError('LEASE_EXPIRED', `Lease expired: ${leaseId}`)
    }
    if ((peer && lease.peer !== peer) || lease.owner.harness !== identity.harness || lease.owner.sessionId !== identity.sessionId ||
        lease.owner.agentId !== identity.agentId) {
      throw makeError('LEASE_OWNER_MISMATCH', 'Lease belongs to a different caller')
    }
    return lease
  }

  async function handleToolCall({ tool, args, identity, peer }) {
    if (tool === 'pens_catalog') {
      return {
        schema: 'pens.catalog/v1',
        revision: catalogRevision,
        abilities: [...abilities.values()].map(formatAbilityCard),
      }
    }

    if (tool === 'pens_attach') {
      const abilityId = args?.ability_id
      if (!abilityId || typeof abilityId !== 'string') {
        throw makeError('INVALID_ARGUMENTS', 'ability_id is required')
      }
      const rec = abilities.get(abilityId)
      if (!rec) {
        throw makeError('ABILITY_NOT_FOUND', `Ability not found: ${abilityId}`)
      }
      if (!rec.complete) {
        throw makeError('ABILITY_INCOMPLETE', `Ability ${abilityId} is incomplete: ${rec.missing.join(', ')}`)
      }
      if (rec.status !== 'ready') {
        throw makeError('ABILITY_NOT_READY', `Ability ${abilityId} is not ready (status=${rec.status})`)
      }
      const leaseId = 'lease_' + crypto.randomBytes(12).toString('hex')
      for (const [id, lease] of leases) {
        if (Date.now() > lease.expiresAtMs) revokeLease(id)
      }
      const expiresAtMs = Date.now() + leaseTtlMs
      leases.set(leaseId, {
        peer,
        leaseId,
        abilityId,
        owner: {
          harness: identity.harness,
          sessionId: identity.sessionId || null,
          agentId: identity.agentId || null,
        },
        expiresAtMs,
      })
      return {
        lease_id: leaseId,
        expires_at: new Date(expiresAtMs).toISOString(),
        ability: formatAbilityDescriptor(rec),
      }
    }

    if (tool === 'pens_observe') {
      const lease = validateLease(args?.lease_id, identity, peer)
      const rec = abilities.get(lease.abilityId)
      if (!rec) throw makeError('ABILITY_NOT_FOUND', `Ability disappeared: ${lease.abilityId}`)
      const last = lastObservation.get(lease.leaseId) || null
      return {
        schema: 'pens.observe/v1',
        mode: rec.observation.mode,
        data: {
          ability_id: rec.id,
          status: rec.status,
          last_action: last,
        },
      }
    }

    if (tool === 'pens_act') {
      const lease = validateLease(args?.lease_id, identity, peer)
      const rec = abilities.get(lease.abilityId)
      if (!rec) throw makeError('ABILITY_NOT_FOUND', `Ability disappeared: ${lease.abilityId}`)
      if (rec.status !== 'ready') throw makeError('ABILITY_NOT_READY', 'Ability is offline')
      const actionId = args?.action
      const action = rec.actions.find((a) => a.id === actionId)
      if (!action) {
        throw makeError('ACTION_NOT_FOUND', `Unknown action "${actionId}" on ability "${rec.id}"`)
      }
      if (action.approval === 'required') {
        pruneExpiredApprovals()
        const approvalId = 'appr_' + crypto.randomBytes(10).toString('hex')
        const expiresAtMs = Math.min(lease.expiresAtMs, Date.now() + APPROVAL_TTL_MS)
        const entry = {
          approvalId,
          leaseId: lease.leaseId,
          abilityId: rec.id,
          actionId: action.id,
          actionClass: action.action_class,
          arguments: args?.arguments ?? {},
          timeoutMs: typeof args?.timeout_ms === 'number' && args.timeout_ms > 0 ? args.timeout_ms : 30_000,
          owner: lease.owner,
          createdAt: new Date().toISOString(),
          expiresAtMs,
        }
        pendingApprovals.set(approvalId, entry)
        return {
          ok: false,
          approval: {
            status: 'required',
            approval_id: approvalId,
            ability_id: rec.id,
            action: action.id,
            action_class: action.action_class,
            expires_at: new Date(expiresAtMs).toISOString(),
            reason: 'Action requires explicit human approval in PENS Host',
          },
        }
      }
      if (typeof rec.executeAction !== 'function') {
        throw makeError('ABILITY_NOT_EXECUTABLE', `Ability "${rec.id}" has no executor`)
      }
      const timeoutMs = typeof args?.timeout_ms === 'number' && args.timeout_ms > 0 ? args.timeout_ms : 30_000
      const result = await rec.executeAction(action.id, args?.arguments ?? {}, timeoutMs)
      if (leases.has(lease.leaseId)) lastObservation.set(lease.leaseId, {
        action: action.id,
        at: new Date().toISOString(),
        ok: true,
        result,
      })
      return { ok: true, result }
    }

    throw makeError('UNKNOWN_TOOL', `Unsupported PENS tool: ${tool}`)
  }

  async function handleSignalRequest({ pattern, path: signalPath, payload }) {
    if (pattern === 'pens/host') {
      if (signalPath === 'refresh_skills') return refreshSkills()
      if (signalPath === 'refresh_service') {
        if (!['google-workspace', 'feishu'].includes(payload?.id)) throw makeError('INVALID_ARGUMENTS', 'Unknown service')
        await reloadBundles(payload.id)
        return formatAbilityCard(abilities.get(payload.id))
      }
      if (signalPath === 'approvals_list') {
        pruneExpiredApprovals()
        return {
          approvals: [...pendingApprovals.values()].map(formatApprovalSummary),
        }
      }
      if (signalPath === 'approval_decide') {
        pruneExpiredApprovals()
        const approvalId = payload?.approval_id
        const decision = payload?.decision
        if (!approvalId || (decision !== 'approve' && decision !== 'deny')) {
          throw makeError('INVALID_ARGUMENTS', 'approval_id and decision ("approve" | "deny") are required')
        }
        const entry = pendingApprovals.get(approvalId)
        if (!entry) {
          throw makeError('APPROVAL_NOT_FOUND', `Approval not found or already decided: ${approvalId}`)
        }
        // Remove atomically before executing to prevent replay
        pendingApprovals.delete(approvalId)
        if (decision === 'deny') {
          return {
            ok: true,
            status: 'denied',
            approval_id: approvalId,
            ability_id: entry.abilityId,
            action: entry.actionId,
          }
        }
        const rec = abilities.get(entry.abilityId)
        validateLease(entry.leaseId, entry.owner)
        if (rec?.status !== 'ready' || typeof rec.executeAction !== 'function') {
          throw makeError('ABILITY_NOT_EXECUTABLE', `Ability "${entry.abilityId}" is no longer executable`)
        }
        const result = await rec.executeAction(entry.actionId, entry.arguments, entry.timeoutMs)
        if (leases.has(entry.leaseId)) lastObservation.set(entry.leaseId, {
          action: entry.actionId,
          at: new Date().toISOString(),
          ok: true,
          approved_by: 'human',
          approval_id: approvalId,
          result,
        })
        return {
          ok: true,
          status: 'approved',
          approval_id: approvalId,
          ability_id: entry.abilityId,
          action: entry.actionId,
          result,
        }
      }
      throw makeError('UNKNOWN_HOST_REQUEST', `Unsupported pens/host path: ${signalPath}`)
    }
    if (pattern === 'msp/skills') {
      if (signalPath === 'skill_get') {
        const sk = skills.get(payload?.id)
        if (!sk) throw makeError('SKILL_NOT_FOUND', `Skill not found: ${payload?.id}`)
        return readSkillPayload(sk)
      }
      if (signalPath === 'skill_resource') {
        const sk = skills.get(payload?.id)
        if (!sk) throw makeError('SKILL_NOT_FOUND', `Skill not found: ${payload?.id}`)
        return readSkillResourcePayload(sk, payload?.path)
      }
      throw makeError('UNKNOWN_SKILL_REQUEST', `Unsupported msp/skills path: ${signalPath}`)
    }
    throw makeError('UNKNOWN_PATTERN', `Unsupported signal pattern: ${pattern}`)
  }

  function writeCoreJson() {
    fs.mkdirSync(resolvedHome, { recursive: true })
    const core = {
      pid: process.pid,
      msp_port: listenPort,
      token,
      version: HOST_VERSION,
      spec_version: SPEC_VERSION,
      started_at: startedAt,
      uptime: Math.floor((Date.now() - startedEpochMs) / 1000),
    }
    const tmp = `${coreJsonPath}.${process.pid}.tmp`
    fs.writeFileSync(tmp, JSON.stringify(core, null, 2) + '\n', { mode: 0o600 })
    fs.renameSync(tmp, coreJsonPath)
    return core
  }

  function removeCoreJson() {
    try {
      if (fs.existsSync(coreJsonPath)) {
        const existing = JSON.parse(fs.readFileSync(coreJsonPath, 'utf8'))
        if (existing?.pid === process.pid) {
          fs.unlinkSync(coreJsonPath)
        }
      }
    } catch { /* ignore */ }
  }

  function startWatchers() {
    if (!watch) return
    for (const dir of scanDirs) {
      if (!fs.existsSync(dir)) continue
      try {
        const w = fs.watch(dir, { recursive: true }, (_event, file) => {
          if (!running) return
          changedDirs.add(file ? path.join(dir, file.split(path.sep)[0]) : null)
          if (watchTimer) clearTimeout(watchTimer)
          watchTimer = setTimeout(() => {
            watchTimer = null
            const changed = new Set(changedDirs)
            changedDirs.clear()
            if (running) void refreshSkills(changed).catch(() => {
              scanErrors = [{ error: 'Bundle scan failed, check folder permissions' }]
            })
          }, watchDebounceMs)
        })
        w.on('error', () => { /* ignore transient fs watch errors */ })
        watchers.push(w)
      } catch {
        /* fs.watch recursive unsupported or dir unavailable */
      }
    }
  }

  function stopWatchers() {
    if (watchTimer) {
      clearTimeout(watchTimer)
      watchTimer = null
    }
    while (watchers.length > 0) {
      const w = watchers.pop()
      try { w.close() } catch { /* ignore */ }
    }
  }

  return {
    pensHome: resolvedHome,
    coreJsonPath,
    token,
    get port() { return listenPort },
    async start() {
      fs.mkdirSync(defaultBundlesDir, { recursive: true })
      await reloadBundles()
      mspServer = createMspServer({
        nodeId: 'pens-host',
        token,
        getManifest: buildManifest,
        onToolCall: handleToolCall,
        onSignalRequest: handleSignalRequest,
        onDisconnect(peer) {
          for (const [id, lease] of leases) {
            if (lease.peer === peer) revokeLease(id)
          }
        },
      })
      const addr = await mspServer.listen(port, '127.0.0.1')
      listenPort = addr.port
      running = true
      startWatchers()
      const core = writeCoreJson()
      return core
    },
    reloadBundles,
    getStatus() {
      return {
        running,
        version: HOST_VERSION,
        specVersion: SPEC_VERSION,
        msp_port: listenPort,
        abilities: abilities.size,
        skills: skills.size,
        surfaces: surfaces.size,
        errors: scanErrors,
      }
    },
    async stop() {
      running = false
      stopWatchers()
      await reloadInFlight
      leases.clear()
      lastObservation.clear()
      pendingApprovals.clear()
      await stopClients()
      if (mspServer) {
        await mspServer.close()
        mspServer = null
      }
      removeCoreJson()
    },
  }
}
