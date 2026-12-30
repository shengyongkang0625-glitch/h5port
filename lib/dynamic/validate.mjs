import { types } from 'node:util'
import { validDay, fail } from './primitives.mjs'

const invalid = (path) => fail('INVALID_ARGUMENT', '参数不符合方法的输入约束，请查看 schema', [path || '$'])
const field = (path, key) => (path ? path + '.' + key : key)
const time = /^[Tt](?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d+)?(?:[Zz]|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/

function numeric(rule, value, path) {
  let n = value
  const int64 = rule.format === 'int64' && rule.type === 'integer'
  if (int64) {
    // Keep large IDs as decimal strings until the native JSON is encoded.
    if (typeof value === 'string' && /^(?:0|-?[1-9]\d{0,18})$/.test(value)) n = BigInt(value)
    else if (!Number.isSafeInteger(value)) invalid(path)
    if (n < -9223372036854775808n || n > 9223372036854775807n) invalid(path)
  } else {
    if (!Number.isFinite(n)) invalid(path)
    if ((rule.type === 'integer' || Number.isInteger(n)) && !Number.isSafeInteger(n)) invalid(path)
    if (rule.format === 'int32' && (n < -2147483648 || n > 2147483647)) invalid(path)
  }
  if (n < rule.minimum || n > rule.maximum) invalid(path)
  if (rule.enum && !rule.enum.some((v) => (int64 ? String(v) === String(n) : v === n))) invalid(path)
}

// Read own JSON data only, without evaluating getters or calling toJSON.
function data(object, key, path) {
  const desc = Object.getOwnPropertyDescriptor(object, key)
  if (!desc?.enumerable || !Object.hasOwn(desc, 'value')) invalid(path)
  return desc.value
}

// Schemas come from approved native methods. Even nested objects whose
// schema omits additionalProperties may only pass declared fields.
export function validate(schema, input) {
  let remaining = 4096,
    chars = 65536
  function visit(rule, value, path, depth) {
    if (--remaining < 0 || depth > 16 || types.isProxy(value)) invalid(path)
    if (rule?.type === 'object') {
      if (
        !value ||
        typeof value !== 'object' ||
        Array.isArray(value) ||
        ![null, Object.prototype].includes(Object.getPrototypeOf(value))
      )
        invalid(path)
      const out = {}
      for (const key of Reflect.ownKeys(value)) {
        if (typeof key !== 'string' || !/^[a-zA-Z_][\w-]{0,63}$/.test(key)) invalid(field(path, '*'))
        const child = field(path, key)
        if (
          Object.hasOwn(Object.prototype, key) ||
          key === 'prototype' ||
          !Object.hasOwn(rule.properties ?? {}, key)
        )
          invalid(child)
        out[key] = visit(rule.properties[key], data(value, key, child), child, depth + 1)
      }
      const missing = (rule.required ?? []).filter((k) => !Object.hasOwn(out, k))
      if (missing.length)
        fail(
          'INVALID_ARGUMENT',
          '缺少必填参数',
          missing.map((k) => field(path, k)),
        )
      if (
        rule.oneOf &&
        rule.oneOf.filter((branch) => branch.required?.every((k) => Object.hasOwn(out, k))).length !== 1
      )
        fail(
          'INVALID_ARGUMENT',
          '需要且只能提供一组参数',
          rule.oneOf.flatMap((branch) => branch.required ?? []),
        )
      // Reviewed bindings use required-only alternatives and single-key
      // const conditions. They never evaluate caller-provided predicates.
      if (rule.anyOf && !rule.anyOf.some((branch) => branch.required?.every((k) => Object.hasOwn(out, k))))
        fail('INVALID_ARGUMENT', '请至少提供一组可选参数',
          rule.anyOf.flatMap((branch) => (branch.required ?? []).map((k) => field(path, k))))
      if (rule.if && Object.entries(rule.if.properties).every(([k, v]) => out[k] === v.const)) {
        for (const k of rule.then.required) if (!Object.hasOwn(out, k)) invalid(field(path, k))
      }
      return out
    }
    if (rule?.type === 'array') {
      if (
        !Array.isArray(value) ||
        value.length < rule.minItems ||
        value.length > rule.maxItems ||
        value.length > remaining ||
        Reflect.ownKeys(value).length !== value.length + 1
      )
        invalid(path)
      const out = []
      for (let i = 0; i < value.length; i++) {
        const child = path + '[' + i + ']'
        out.push(visit(rule.items, data(value, i, child), child, depth + 1))
      }
      if (rule.uniqueItems && new Set(out).size !== out.length) invalid(path)
      return out
    }
    if (rule?.type === 'integer' || rule?.type === 'number') {
      numeric(rule, value, path)
      return value
    }
    if (rule?.type === 'string' && typeof value === 'string') {
      chars -= value.length
      if (chars < 0 || value.includes('\0')) invalid(path)
      const length = [...value].length
      if (length < rule.minLength || length > rule.maxLength) invalid(path)
      if (rule.minBytes !== undefined || rule.maxBytes !== undefined) {
        const bytes = Buffer.byteLength(value)
        if (bytes < rule.minBytes || bytes > rule.maxBytes) invalid(path)
      }
      if (rule.format === 'date' && !validDay(value)) invalid(path)
      if (rule.format === 'date-time' && (!validDay(value.slice(0, 10)) || !time.test(value.slice(10))))
        invalid(path)
      if (rule.pattern && !new RegExp('^(?:' + rule.pattern + ')$', 'u').test(value)) invalid(path)
    } else if (rule?.type !== 'boolean' || typeof value !== 'boolean') invalid(path)
    if (rule.enum && !rule.enum.includes(value)) invalid(path)
    return value
  }
  if (schema?.type !== 'object') invalid('')
  return visit(schema, input, '', 0)
}
