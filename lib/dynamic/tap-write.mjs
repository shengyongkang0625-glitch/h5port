// The caller checks the catalog digest, version and the complete native method
// before binding. Discovering a new write in schema --json cannot opt it in.
import { readFileSync } from 'node:fs'
import { encode } from './encode.mjs'
import { tapVersion } from './tap.mjs'
import { tapForm } from './tap-form.mjs'
import { tapArtifact, verifyArtifact } from './tap-artifact.mjs'
import { validate } from './validate.mjs'

const permits = JSON.parse(readFileSync(new URL('tap-writes.json', import.meta.url)))
export const tapCompatible = (key) => Object.hasOwn(permits, key) && !permits[key].currentOnly

// Restrict native unions to forms understood by validate(). Never infer
// consent, supply an identity, read a local file or bypass a snapshot check.
function inputFor(key, native, permit) {
  const input = structuredClone(native)
  const p = input.properties
  for (const scope of ['developer_id', 'app_id']) {
    if (p[scope]) p[scope].minimum = 1
  }
  p.idempotency_key = {
    type: 'string',
    minLength: 1,
    maxLength: 255,
    pattern: '^[A-Za-z0-9][A-Za-z0-9._:-]*$',
    description: '原生 --idempotency-key。同一次操作的预演和执行用相同的键，新操作换键。结果不明时先回查。',
  }
  if (permit.requireKey) input.required.push('idempotency_key')
  if (p.release_schedule) {
    const schedule = p.release_schedule
    delete schedule.allOf // Duplicates the top-level properties in the pinned schema.
    schedule.properties.release_time.minimum = 1
    schedule.if = { properties: { kind: { const: 'scheduled_exact' } }, required: ['kind'] }
    schedule.then = { required: ['release_time'] }
  }
  if (p.file_name) p.file_name.pattern = '^[^./\\\\:\\x00-\\x1f][^/\\\\:\\x00-\\x1f]*$'
  delete p.author_user_id
  delete p.force
  delete p.user_ids
  delete p.is_paid
  if (p.reply_to_reply_id) p.reply_to_reply_id.type = 'string'
  if (p.confirm_irreversible) p.confirm_irreversible.enum = [true]
  if (p.clear_entire_period) {
    p.clear_entire_period.enum = [true]
    input.oneOf = [{ required: ['user_id'] }, { required: ['clear_entire_period'] }]
  }
  // Native pattern matches a substring. validate() matches the whole string.
  for (const field of Object.values(p)) {
    if (field.pattern === '\\S') field.pattern = '[\\s\\S]*\\S[\\s\\S]*'
  }
  if (key === 'app save-changes') {
    const { field_id } = p.changes.items.properties
    p.changes.items = {
      type: 'object',
      additionalProperties: false,
      description: '仅支持带旧值快照的字符串变更。',
      properties: { field_id, expected: { type: 'string' }, value: { type: 'string' } },
      required: ['field_id', 'expected', 'value'],
    }
  }
  if (key === 'test-plan create') {
    p.body = p.body.oneOf.find((item) => item.properties.test_type.const === 'closed')
    delete p.body.properties.is_paid
    p.body.properties.test_type.enum = ['closed']
    for (const field of Object.values(p.body.properties)) {
      if (field.exclusiveMinimum === 0) field.minimum = 1
    }
  }
  if (p.delivery_type) p.delivery_type.enum = p.delivery_type.enum.filter((v) => v !== 'give')
  if (p.launch_configs) {
    delete p.launch_configs
    p.inherit_launch_configs.enum = [true]
    input.required.push('inherit_launch_configs')
  }
  return input
}

// Check required fields before projecting. Native int64s can be strings
// and some mandatory fields explicitly permit null.
function present(rule, value) {
  if (rule?.enum && !rule.enum.includes(value)) return false
  if (rule?.const !== undefined && value !== rule.const) return false
  return [rule?.type].flat().some((type) => {
    if (type === 'null') return value === null
    if (type === 'array') return Array.isArray(value)
    if (type === 'object') return value !== null && typeof value === 'object' && !Array.isArray(value)
    if (type === 'integer')
      return Number.isSafeInteger(value) || (typeof value === 'string' && /^-?\d{1,19}$/.test(value))
    return typeof value === type
  })
}

export function tapWrite(method) {
  const key = method.path.join(' ')
  if (
    method.version !== tapVersion ||
    method.unsupported ||
    !Object.hasOwn(permits, key) ||
    !['write', 'high-risk-write'].includes(method.risk)
  ) return
  const permit = permits[key]
  const input = inputFor(key, method.input, permit)
  const upload = permit.operationId && tapArtifact(permit.operationId, input)
  const form = permit.form && tapForm(permit.form, input)
  const confirm = method.risk === 'high-risk-write'
  return {
    ...upload,
    ...form,
    input,
    http: { method: 'POST', path: permit.route },
    verify(body, args, artifact) {
      const result = method.output?.properties?.result
      return (result?.required ?? []).every((field) =>
        Object.hasOwn(body, field) && present(result.properties[field], body[field])) &&
        ['app_id', 'developer_id'].every((field) =>
          args[field] === undefined || !Object.hasOwn(body, field) || String(body[field]) === String(args[field])) &&
        (!form || form.verify(body, args)) &&
        (!upload || verifyArtifact(permit.operationId, body, args, artifact))
    },
    maySubmit: !!permit.maySubmit,
    argv(args) {
      const values = validate(input, args)
      const { developer_id, app_id, idempotency_key, ...data } = upload ? upload.data(values) : values
      const argv = [...key.split(' '), '--dev-id', String(developer_id)]
      if (app_id !== undefined) argv.push('--app-id', String(app_id))
      if (idempotency_key !== undefined) argv.push('--idempotency-key', idempotency_key)
      if (Object.keys(data).length) argv.push('--data', encode(input, data))
      if (confirm) argv.push('--yes')
      return [...argv, '--json']
    },
  }
}
