import { fail } from './primitives.mjs'

// One allowlist generates both the public schema and the output filter.
// Paths traverse list items without requiring positional indices.
function select(schema, paths) {
  if (schema.type === 'array') return { type: 'array', items: select(schema.items, paths) }
  if (paths.includes('')) {
    if (schema.type !== 'object') {
      const leaf = structuredClone(schema)
      if (leaf.type === 'integer' && leaf.format === 'int64') {
        leaf.type = ['integer', 'string']
        leaf.pattern = '^-?[0-9]{1,19}$'
      }
      return leaf
    }
    if (schema.additionalProperties?.type === 'string')
      return { type: 'object', additionalProperties: { type: 'string' } }
    throw Error('Projection must select individual fields')
  }
  const properties = {}
  for (const key of new Set(paths.map((p) => p.split('.')[0]))) {
    if (!Object.hasOwn(schema.properties, key)) throw Error('Unknown projection field ' + key)
    properties[key] = select(
      schema.properties[key],
      paths.filter((p) => p === key || p.startsWith(key + '.')).map((p) => p.slice(key.length + 1)),
    )
  }
  return { type: 'object', properties, additionalProperties: false }
}

export function selectedOutput(output, fields) {
  return {
    type: 'object',
    properties: { status: { type: 'string', const: 'completed' }, result: select(output.properties.result, fields) },
    required: ['status', 'result'],
    additionalProperties: false,
  }
}

const safeKey = (key) => /^[a-zA-Z][a-zA-Z0-9_.:-]{0,127}$/.test(key) &&
  !/(?:constructor|prototype|secret|token|phone|email|password|credential|private_key|open_?id|union_?id|user_?id|mobile|nickname|avatar)/i.test(key)

// Apply the exact declared output fields at every level. Provider-specific
// normalization (e.g. Go nil slices) is opt-in, never a fallback for errors.
const malformed = () => fail('INVALID_RESPONSE', '官方响应与允许返回的字段结构不符')
export function projectOutput(rule, value, options = {}) {
  const { invalid = malformed, nilSlices, skipOptionalNull, redactText, gameId } = options
  const types = [rule.type].flat()
  if (Object.hasOwn(rule, 'const') && value !== rule.const) invalid()
  if (value === null && types.includes('null')) return null
  if (types.includes('array')) {
    if (nilSlices && value === null) return []
    if (!Array.isArray(value)) invalid()
    return value.map((item) => projectOutput(rule.items, item, options))
  }
  if (types.includes('object')) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) invalid()
    if (rule.required?.some((key) => !Object.hasOwn(value, key))) invalid()
    const out = {}
    for (const [key, entry] of Object.entries(value)) {
      if (Object.hasOwn(Object.prototype, key) || key === 'prototype') continue
      const declared = Object.hasOwn(rule.properties ?? {}, key)
      const child = declared ? rule.properties[key] : rule.additionalProperties
      if (!child || typeof child !== 'object') continue
      if (!declared && !safeKey(key)) continue
      if (rule.propertyNames && !new RegExp(rule.propertyNames.pattern).test(key)) continue
      if (!declared && child.type === 'string' && typeof entry !== 'string') continue
      if (skipOptionalNull && entry === null && ![child.type].flat().includes('null') &&
          !rule.required?.includes(key)) continue
      const item = projectOutput(child, entry, options)
      if (gameId !== undefined && item !== null && ['game_id', 'gameId'].includes(key) && item !== gameId)
        invalid()
      out[key] = item
    }
    return out
  }
  if (types.includes('integer') && Number.isSafeInteger(value) && !(value < rule.minimum)) return value
  if (types.includes('number') && Number.isFinite(value)) return value
  if (types.includes('boolean') && typeof value === 'boolean') return value
  if (types.includes('string') && typeof value === 'string') {
    if (value.length > rule.maxLength || (rule.pattern && !new RegExp(rule.pattern).test(value))) invalid()
    if (rule.format === 'int64' && (!/^-?[0-9]{1,19}$/.test(value) ||
      BigInt(value) < -9223372036854775808n || BigInt(value) > 9223372036854775807n)) invalid()
    if (redactText && /[\p{Cc}\p{Cf}]|:\/\/|^Bearer\s/iu.test(value)) return '[REDACTED]'
    return value
  }
  invalid()
}

export function selectedResult(schema, result) {
  const fields = projectOutput(schema.properties.result, result, { skipOptionalNull: true })
  if (!Object.keys(fields).length && Object.keys(result).length)
    fail('INVALID_RESPONSE', '官方未返回可识别的结果字段')
  return { ok: true, data: { status: 'completed', result: fields } }
}
