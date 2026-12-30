import { fail } from './primitives.mjs'

// Keep local project IDs as strings. int64 payloads travel as decimal JSON
// numbers without ever being coerced to a lossy JavaScript Number.
export function encode(schema, v) {
  if (schema?.format === 'int64' && schema.type === 'integer' && typeof v === 'string') {
    if (!/^-?(0|[1-9]\d*)$/.test(v)) fail('INVALID_ARGUMENT', '无效的 int64')
    return v
  }
  if (Array.isArray(v)) return '[' + v.map((x) => encode(schema?.items, x)).join(',') + ']'
  if (v && typeof v === 'object')
    return (
      '{' +
      Object.entries(v)
        .map(([k, x]) => JSON.stringify(k) + ':' + encode(schema?.properties?.[k], x))
        .join(',') +
      '}'
    )
  return JSON.stringify(v)
}
