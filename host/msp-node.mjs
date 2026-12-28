// A managed pens/ability node. IPC only carries bootstrap data. Calls use authenticated MSP.
import { createMspServer } from './msp-wire.mjs'
import * as kit from './service.mjs'

process.once('disconnect', () => process.exit(0))
process.once('message', async ({ entry, token, credentials }) => {
  const { createService } = await import(entry)
  const service = createService(credentials, kit)
  const tools = Object.entries(service.actions).map(([name, { run, ...tool }]) => ({ name, ...tool }))
  let reason
  try {
    await service.authorize()
  } catch (err) {
    reason = err.code || 'AUTH_REQUIRED'
  }
  const server = createMspServer({
    nodeId: service.id, token,
    getManifest: () => ({
      version: 0, patterns: ['msp/request-reply', 'pens/ability'], capabilities: ['req'],
      patternMetadata: { 'pens/ability': {
        schema: 'pens.ability/v1', id: service.id, observation: { mode: 'result-only' },
        status: reason ? 'unavailable' : 'ready', reason,
      } },
      tools, signals: [], resources: [], prompts: [],
    }),
    onToolCall: async ({ tool, args }) => {
      if (reason) throw Object.assign(new Error('Unavailable'), { code: reason })
      if (!Object.hasOwn(service.actions, tool)) throw new Error('Unknown action')
      return service.actions[tool].run(args)
    },
  })
  const { port } = await server.listen()
  process.send({ port })
})
