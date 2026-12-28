// Small schema subset for first-party nodes. Validate in the node even for direct MSP calls.
export const text = { type: 'string', minLength: 1 }
export const number = { type: 'integer', minimum: 1 }
export const strings = { type: 'array', items: text, minItems: 1, maxItems: 100 }
export const pageSize = { ...number, maximum: 100 }

export function fail(code, message = code) {
  throw Object.assign(new Error(message), { code })
}

export function segment(value) {
  if (!value || value === '.' || value === '..') fail('INVALID_ARGUMENTS')
  return encodeURIComponent(value)
}

function valid(value, schema) {
  if (schema.enum) return schema.enum.includes(value)
  if (schema.type === 'string') return typeof value === 'string' && value.trim() !== ''
  if (schema.type === 'integer') return Number.isSafeInteger(value) && value >= schema.minimum &&
    (schema.maximum === undefined || value <= schema.maximum)
  if (schema.type === 'array') return Array.isArray(value) && value.length >= schema.minItems &&
    value.length <= schema.maxItems && value.every(item => valid(item, schema.items))
  return false
}

export function action(description, required, optional, execute, action_class = 'observe') {
  const properties = { ...required, ...optional }
  return {
    description, action_class, approval: action_class === 'observe' ? 'none' : 'required',
    inputSchema: { type: 'object', properties, required: Object.keys(required), additionalProperties: false },
    run(args) {
      if (!args || typeof args !== 'object' || Array.isArray(args) ||
          Object.keys(required).some(key => !Object.hasOwn(args, key)) ||
          Object.entries(args).some(([k, v]) => !Object.hasOwn(properties, k) || !valid(v, properties[k]))) {
        fail('INVALID_ARGUMENTS', 'Check required fields, types and bounds in the action schema')
      }
      return execute(args)
    },
  }
}

// Never include an upstream body, credential, request URL or provider exception in an error.
export async function request(url, { token, query, body, method, form } = {}) {
  const target = new URL(url)
  for (const [key, value] of Object.entries(query || {})) {
    if (value !== undefined) target.searchParams.set(key, value)
  }
  let response
  try {
    response = await fetch(target, {
      method: method ?? (body || form ? 'POST' : 'GET'),
      redirect: 'error', signal: AbortSignal.timeout(12_000),
      headers: {
        ...(token && { authorization: 'Bearer ' + token }),
        ...(body && { 'content-type': 'application/json' }),
      },
      body: form ? new URLSearchParams(form) : body ? JSON.stringify(body) : undefined,
    })
  } catch (err) {
    fail(err.name === 'TimeoutError' ? 'PROVIDER_TIMEOUT' : 'PROVIDER_UNREACHABLE')
  }
  if (!response.ok) {
    if (response.status === 403 && target.hostname.endsWith('.googleapis.com')) {
      // The upstream message can include project IDs and console URLs. Expose
      // only the fixed diagnostic, so users don't keep redoing OAuth.
      const payload = await response.json().catch(() => null)
      if (Array.isArray(payload?.error?.details) &&
          payload.error.details.some(d => d?.reason === 'SERVICE_DISABLED')) fail('GOOGLE_API_DISABLED')
      fail('PROVIDER_FORBIDDEN')
    }
    await response.body?.cancel()
    if (response.status === 401 || (form && response.status === 400)) fail('AUTH_REQUIRED')
    if (response.status === 403) fail('PROVIDER_FORBIDDEN')
    fail('PROVIDER_HTTP_' + response.status)
  }
  if (response.status === 204) return { completed: true }
  const raw = await response.text()
  if (!raw) return { completed: true }
  if (raw.length > 2_000_000) fail('RESULT_TOO_LARGE', 'Narrow the result or use a smaller page')
  try { return JSON.parse(raw) } catch { fail('INVALID_PROVIDER_RESPONSE') }
}

export function accessToken(initial, refresh) {
  let token = initial, expires = Infinity
  return async () => {
    if (token && Date.now() < expires) return token
    const result = await refresh()
    if (!result.token) fail('AUTH_REQUIRED')
    token = result.token
    expires = Date.now() + (Number(result.expires || 3600) - 60) * 1000
    return token
  }
}
